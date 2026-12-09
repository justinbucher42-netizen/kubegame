import { describe, it, expect } from 'vitest'
import { newSim, run, checkGoal } from './kubesim'
import type { ImageDef } from './types'

type Sim = ReturnType<typeof newSim>
const out = (st: Sim, c: string) => run(st, c).out
const wait = (st: Sim, s: number) => run(st, `sleep ${s}`)
const file = (text: string) => ({ text, kind: 'Pod' as const })
const row = (st: Sim, name: string) => out(st, 'kubectl get pods').split('\n').find(l => l.startsWith(name))!.split(/\s+/)
const mk = (spec: string, name = 'p') => `apiVersion: v1\nkind: Pod\nmetadata:\n  name: ${name}\n  labels:\n    app: ${name}\nspec:\n${spec}`
const sim = (spec: string, images: Record<string, ImageDef> = {}, extra: Record<string, { text: string; kind: 'Pod' }> = {}) => { const st = newSim({ files: { 'p.yml': file(mk(spec)), ...extra }, images }); return st }

const WEB: ImageDef = { entrypoint: ['python', 'app.py'], server: true, http: { port: 8080, routes: { '/': { status: 200, body: 'hello' }, '/healthz': { status: 200, body: 'ok' }, '/ready': { status: 200, body: 'ok' } } } }

describe('Multi-Container-Pods', () => {
  const two = '  containers:\n  - name: web\n    image: nginx\n  - name: log-agent\n    image: log-agent'
  it('READY 2/2, describe listet beide Container, logs/exec mit -c', () => {
    const st = sim(two); out(st, 'kubectl apply -f p.yml')
    expect(row(st, 'p')[1]).toBe('2/2'); expect(row(st, 'p')[2]).toBe('Running')
    const d = out(st, 'kubectl describe pod p'); expect(d).toContain('  web:'); expect(d).toContain('  log-agent:')
    expect(out(st, 'kubectl logs p')).toContain('Defaulted container "web" out of: web, log-agent')
    expect(run(st, 'kubectl logs p -c nope').err).toBe(true)
    expect(out(st, 'kubectl exec -c web p -- hostname').length).toBeGreaterThanOrEqual(0)
    expect(checkGoal(st, { t: 'podReady', pod: 'p', ready: '2/2' })).toBe(true)
    expect(checkGoal(st, { t: 'podCs', pod: 'p', containers: 2, inits: 0 })).toBe(true)
  })
  it('gemeinsames Volume: Sidecar liest, was die App schreibt', () => {
    const spec = `  volumes:\n  - name: logs\n    emptyDir: {}\n  containers:\n  - name: app\n    image: busybox\n    command: ["sh", "-c", "echo started > /var/log/app.log; echo ready >> /var/log/app.log; sleep 3600"]\n    volumeMounts:\n    - name: logs\n      mountPath: /var/log\n  - name: shipper\n    image: busybox\n    command: ["sh", "-c", "tail -F /var/log/app.log"]\n    volumeMounts:\n    - name: logs\n      mountPath: /var/log`
    const st = sim(spec); out(st, 'kubectl apply -f p.yml'); wait(st, 5)
    expect(row(st, 'p')[1]).toBe('2/2')
    expect(out(st, 'kubectl logs p -c shipper')).toBe('started\nready')
    expect(checkGoal(st, { t: 'podFile', pod: 'p', container: 'shipper', path: '/var/log/app.log', value: 'started\nready' })).toBe(true)
    expect(out(st, 'kubectl exec p -c shipper -- cat /var/log/app.log')).toContain('ready')
    // Ohne gemeinsames Volume sieht der Sidecar nichts
    const spec2 = spec.replace('  - name: shipper\n    image: busybox\n    command: ["sh", "-c", "tail -F /var/log/app.log"]\n    volumeMounts:\n    - name: logs\n      mountPath: /var/log', '  - name: shipper\n    image: busybox\n    command: ["sh", "-c", "cat /var/log/app.log"]')
    const s2 = sim(spec2); out(s2, 'kubectl apply -f p.yml'); wait(s2, 20)
    expect(out(s2, 'kubectl logs p -c shipper -p')).toContain('app.log')
  })
  it('localhost: Container im Pod erreichen sich über 127.0.0.1', () => {
    const spec = `  containers:\n  - name: app\n    image: busybox\n    command: ["sh", "-c", "sleep 3600"]\n  - name: web\n    image: nginx`
    const st = sim(spec); out(st, 'kubectl apply -f p.yml')
    expect(out(st, 'kubectl exec -c app p -- wget -qO- http://localhost:80/')).toBe('Welcome to nginx!')
    expect(out(st, 'kubectl exec -c app p -- wget -qO- http://localhost:9999/')).toContain("can't connect")
  })
  it('Port-Konflikt: zwei Container wollen Port 80', () => {
    const st = sim('  containers:\n  - name: a\n    image: nginx\n  - name: b\n    image: nginx'); out(st, 'kubectl apply -f p.yml'); wait(st, 5)
    expect(row(st, 'p')[1]).toBe('1/2'); expect(['Error', 'NotReady', 'CrashLoopBackOff']).toContain(row(st, 'p')[2])
    expect(out(st, 'kubectl logs p -c b')).toContain('address already in use')
    wait(st, 60); expect(row(st, 'p')[2]).toBe('CrashLoopBackOff'); expect(Number(row(st, 'p')[3])).toBeGreaterThan(0)
  })
  it('Validierung: doppelte Containernamen, Probe ohne Handler', () => {
    const st = sim('  containers:\n  - name: a\n    image: nginx\n  - name: a\n    image: nginx')
    expect(out(st, 'kubectl apply -f p.yml')).toContain('Duplicate value: "a"')
    const s2 = sim('  containers:\n  - name: a\n    image: nginx\n    livenessProbe:\n      periodSeconds: 5')
    expect(out(s2, 'kubectl apply -f p.yml')).toContain('must specify a handler type')
    const s3 = sim('  containers:\n  - name: a\n    image: nginx\n    livenessProbe:\n      httpGet:\n        path: /\n        port: 80\n      successThreshold: 3')
    expect(out(s3, 'kubectl apply -f p.yml')).toContain('successThreshold: Invalid value: 3: must be 1')
  })
})

describe('initContainers', () => {
  const app = '  containers:\n  - name: myapp\n    image: busybox\n    command: ["sh", "-c", "echo The app is running! && sleep 3600"]'
  const waitFor = (n: string) => `  - name: init-${n}\n    image: busybox\n    command: ['sh', '-c', 'until nslookup ${n}; do echo waiting for ${n}; sleep 2; done;']`
  it('warten nacheinander auf Dienste: Init:0/2 → Init:1/2 → Running', () => {
    const st = sim(`${app}\n  initContainers:\n${waitFor('myservice')}\n${waitFor('mydb')}`)
    out(st, 'kubectl apply -f p.yml'); wait(st, 20)
    expect(row(st, 'p')[1]).toBe('0/1'); expect(row(st, 'p')[2]).toBe('Init:0/2')
    expect(out(st, 'kubectl logs p -c init-myservice')).toContain("can't resolve 'myservice'")
    expect(run(st, 'kubectl logs p').out).toContain('waiting to start: PodInitializing')     // Standardcontainer ist myapp
    expect(run(st, 'kubectl logs p -c myapp').err).toBe(true)
    out(st, 'kubectl expose pod p --port=80 --name=myservice'); wait(st, 15)
    expect(row(st, 'p')[2]).toBe('Init:1/2')
    out(st, 'kubectl expose pod p --port=3306 --name=mydb'); wait(st, 15)
    expect(row(st, 'p')[2]).toBe('Running'); expect(row(st, 'p')[1]).toBe('1/1')
    expect(out(st, 'kubectl logs p -c myapp')).toBe('The app is running!')
    expect(checkGoal(st, { t: 'podCs', pod: 'p', containers: 1, inits: 2 })).toBe(true)
    expect(out(st, 'kubectl logs p -c init-myservice')).toContain('myservice.default.svc.cluster.local')
  })
  it('describe zeigt Init Containers und Zustand', () => {
    const st = sim(`${app}\n  initContainers:\n${waitFor('myservice')}`); out(st, 'kubectl apply -f p.yml'); wait(st, 10)
    const d = out(st, 'kubectl describe pod p')
    expect(d).toContain('Init Containers:'); expect(d).toMatch(/init-myservice:[\s\S]*State:\s+Running/); expect(d).toMatch(/myapp:[\s\S]*State:\s+Waiting\s+Reason:\s+PodInitializing/); expect(d).toMatch(/Initialized\s+False/)
  })
  it('fehlschlagender Init-Container: Init:Error → Init:CrashLoopBackOff; mit Never bleibt Init:Error', () => {
    const bad = `${app}\n  initContainers:\n  - name: setup\n    image: busybox\n    command: ["sh", "-c", "echo boom; exit 1"]`
    const st = sim(bad); out(st, 'kubectl apply -f p.yml')
    expect(row(st, 'p')[2]).toBe('Init:Error'); wait(st, 60)
    expect(row(st, 'p')[2]).toBe('Init:CrashLoopBackOff'); expect(row(st, 'p')[3]).toBe('0')
    expect(out(st, 'kubectl logs p -c setup')).toContain('boom')
    const s2 = sim(`  restartPolicy: Never\n${bad.slice(0)}`); out(s2, 'kubectl apply -f p.yml'); wait(s2, 120)
    expect(row(s2, 'p')[2]).toBe('Init:Error')
  })
  it('Init-Container bereitet gemeinsames Volume vor, die App liest es', () => {
    const spec = `  volumes:\n  - name: work\n    emptyDir: {}\n  containers:\n  - name: app\n    image: busybox\n    command: ["sh", "-c", "cat /work/data.txt; sleep 3600"]\n    volumeMounts:\n    - name: work\n      mountPath: /work\n  initContainers:\n  - name: fetch\n    image: busybox\n    command: ["sh", "-c", "echo payload > /work/data.txt"]\n    volumeMounts:\n    - name: work\n      mountPath: /work`
    const st = sim(spec); out(st, 'kubectl apply -f p.yml'); wait(st, 5)
    expect(row(st, 'p')[2]).toBe('Running'); expect(out(st, 'kubectl logs p -c app')).toBe('payload')
    expect(checkGoal(st, { t: 'podOut', pod: 'p', re: '^payload$' })).toBe(true)
  })
  it('Probe an Init-Container ohne restartPolicy: Always wird abgelehnt', () => {
    const st = sim(`${app}\n  initContainers:\n  - name: i\n    image: busybox\n    livenessProbe:\n      exec:\n        command: ["true"]`)
    expect(out(st, 'kubectl apply -f p.yml')).toContain('may not be set for init containers without restartPolicy=Always')
  })
  it('natives Sidecar (initContainer mit restartPolicy: Always) startet vor der App und läuft weiter', () => {
    const spec = `  containers:\n  - name: app\n    image: busybox\n    command: ["sh", "-c", "sleep 3600"]\n  initContainers:\n  - name: proxy\n    image: nginx\n    restartPolicy: Always`
    const st = sim(spec); out(st, 'kubectl apply -f p.yml'); wait(st, 5)
    expect(row(st, 'p')[2]).toBe('Running'); expect(row(st, 'p')[1]).toBe('2/2')
  })
})

describe('Probes und Restart-Policy', () => {
  const probe = (kind: 'liveness' | 'readiness' | 'startup', body: string) => `    ${kind}Probe:\n${body}`
  const http = (path: string, extra = '') => `      httpGet:\n        path: ${path}\n        port: 8080\n${extra}`
  const pod1 = (probes: string) => `  containers:\n  - name: web\n    image: webapp\n${probes}`
  it('Liveness: Deadlock → Neustart; Ereignisse nennen Statuscode', () => {
    const st = sim(pod1(probe('liveness', http('/healthz', '      initialDelaySeconds: 5\n      periodSeconds: 5'))), { webapp: { ...WEB, http: { ...WEB.http!, breakAfter: 30 } } })
    out(st, 'kubectl apply -f p.yml'); wait(st, 20)
    expect(row(st, 'p')[3]).toBe('0'); expect(row(st, 'p')[1]).toBe('1/1')
    wait(st, 60)
    expect(Number(row(st, 'p')[3])).toBeGreaterThanOrEqual(1)
    const d = out(st, 'kubectl describe pod p'); expect(d).toContain('Liveness probe failed: HTTP probe failed with statuscode: 500'); expect(d).toContain('failed liveness probe, will be restarted')
    expect(d).toMatch(/Liveness:\s+http-get http:\/\/:8080\/healthz delay=5s timeout=1s period=5s #success=1 #failure=3/)
    expect(checkGoal(st, { t: 'podRestarts', pod: 'p', min: 1 })).toBe(true)
    expect(out(st, 'kubectl logs p --previous')).toContain('listening on :8080')
  })
  it('Readiness: Pod wird erst nach dem Start bereit und ist vorher nicht im Service', () => {
    const st = sim(pod1(probe('readiness', http('/ready', '      initialDelaySeconds: 2\n      periodSeconds: 5'))), { webapp: { ...WEB, http: { ...WEB.http!, startDelay: 60 } } })
    out(st, 'kubectl apply -f p.yml'); out(st, 'kubectl expose pod p --port=80 --target-port=8080 --name=svc')
    wait(st, 10)
    expect(row(st, 'p')[1]).toBe('0/1'); expect(row(st, 'p')[2]).toBe('Running'); expect(checkGoal(st, { t: 'endpoints', svc: 'svc', n: 0 })).toBe(true)
    wait(st, 60)
    expect(row(st, 'p')[1]).toBe('1/1'); expect(row(st, 'p')[3]).toBe('0'); expect(checkGoal(st, { t: 'endpoints', svc: 'svc', n: 1 })).toBe(true)
    expect(out(st, 'kubectl describe pod p')).toContain('Readiness probe failed')
  })
  it('Readiness-Ausfall entfernt den Pod aus dem Service, ohne Neustart', () => {
    const st = sim(pod1(probe('readiness', http('/healthz', '      periodSeconds: 5'))), { webapp: { ...WEB, http: { ...WEB.http!, breakAfter: 40 } } })
    out(st, 'kubectl apply -f p.yml'); wait(st, 20); expect(row(st, 'p')[1]).toBe('1/1')
    wait(st, 60); expect(row(st, 'p')[1]).toBe('0/1'); expect(row(st, 'p')[3]).toBe('0'); expect(row(st, 'p')[2]).toBe('Running')
  })
  it('Exec-Liveness wie in der Kubernetes-Doku: Datei verschwindet → Neustart', () => {
    const spec = `  containers:\n  - name: liveness\n    image: busybox\n    command: ["sh", "-c", "touch /tmp/healthy; sleep 30; rm -f /tmp/healthy; sleep 600"]\n    livenessProbe:\n      exec:\n        command: ["cat", "/tmp/healthy"]\n      initialDelaySeconds: 5\n      periodSeconds: 5`
    const st = sim(spec); out(st, 'kubectl apply -f p.yml'); wait(st, 20)
    expect(row(st, 'p')[3]).toBe('0'); expect(row(st, 'p')[1]).toBe('1/1')
    wait(st, 40); expect(Number(row(st, 'p')[3])).toBeGreaterThanOrEqual(1)
    expect(out(st, 'kubectl describe pod p')).toContain('Liveness probe failed: cat: /tmp/healthy: No such file or directory')
  })
  it('ps aux | grep findet sich selbst: die Probe schlägt nie fehl', () => {
    const spec = `  containers:\n  - name: c\n    image: busybox\n    command: ["sh", "-c", "sleep 3600"]\n    livenessProbe:\n      exec:\n        command: ["/bin/sh", "-c", "ps aux | grep my_application_process"]\n      periodSeconds: 5`
    const st = sim(spec); out(st, 'kubectl apply -f p.yml'); wait(st, 120)
    expect(row(st, 'p')[3]).toBe('0'); expect(row(st, 'p')[1]).toBe('1/1')
  })
  it('Startup-Probe schützt langsam startende Anwendungen', () => {
    const slow: ImageDef = { ...WEB, http: { ...WEB.http!, startDelay: 40 } }
    const live = probe('liveness', http('/healthz', '      periodSeconds: 5\n      failureThreshold: 3'))
    const st = sim(pod1(live), { webapp: slow }); out(st, 'kubectl apply -f p.yml'); wait(st, 120)
    expect(Number(row(st, 'p')[3])).toBeGreaterThanOrEqual(2)     // wird vor dem Start totgeprüft
    const startup = probe('startup', http('/healthz', '      periodSeconds: 5\n      failureThreshold: 30'))
    const s2 = sim(pod1(startup + '\n' + live), { webapp: slow }); out(s2, 'kubectl apply -f p.yml'); wait(s2, 120)
    expect(row(s2, 'p')[3]).toBe('0'); expect(row(s2, 'p')[1]).toBe('1/1')
  })
  it('tcpSocket-Probe', () => {
    const st = sim(`  containers:\n  - name: db\n    image: db\n    readinessProbe:\n      tcpSocket:\n        port: 3306\n      periodSeconds: 5`, { db: { entrypoint: ['mysqld'], server: true, tcp: [3306] } })
    out(st, 'kubectl apply -f p.yml'); wait(st, 15); expect(row(st, 'p')[1]).toBe('1/1')
    const s2 = sim(`  containers:\n  - name: db\n    image: db\n    readinessProbe:\n      tcpSocket:\n        port: 5432\n      periodSeconds: 5`, { db: { entrypoint: ['mysqld'], server: true, tcp: [3306] } })
    out(s2, 'kubectl apply -f p.yml'); wait(s2, 15); expect(row(s2, 'p')[1]).toBe('0/1')
    expect(out(s2, 'kubectl describe pod p')).toContain('connection refused')
  })
  it('restartPolicy: Never/OnFailure/Always bei beendeten Containern (Pod mit Probe → Laufzeit)', () => {
    const base = (pol: string, cmd: string) => `  restartPolicy: ${pol}\n  containers:\n  - name: c\n    image: busybox\n    command: ["sh", "-c", "${cmd}"]\n    readinessProbe:\n      exec:\n        command: ["true"]`
    const a = sim(base('Never', 'echo done')); out(a, 'kubectl apply -f p.yml'); wait(a, 30); expect(row(a, 'p')[2]).toBe('Completed'); expect(row(a, 'p')[3]).toBe('0')
    const b = sim(base('OnFailure', 'exit 3')); out(b, 'kubectl apply -f p.yml'); wait(b, 80); expect(row(b, 'p')[2]).toBe('CrashLoopBackOff'); expect(Number(row(b, 'p')[3])).toBeGreaterThan(0)
    const c = sim(base('OnFailure', 'echo ok')); out(c, 'kubectl apply -f p.yml'); wait(c, 80); expect(row(c, 'p')[2]).toBe('Completed')
    const d = sim(base('Always', 'echo ok')); out(d, 'kubectl apply -f p.yml'); wait(d, 80); expect(row(d, 'p')[2]).toBe('CrashLoopBackOff')
    const e = sim(base('Never', 'exit 2')); out(e, 'kubectl apply -f p.yml'); wait(e, 30); expect(row(e, 'p')[2]).toBe('Error')
  })
  it('Deployment mit Probes: Pods werden erst bereit, Rollout-Status wartet', () => {
    const dep = `apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: web\nspec:\n  replicas: 2\n  selector:\n    matchLabels:\n      app: web\n  template:\n    metadata:\n      labels:\n        app: web\n    spec:\n      containers:\n      - name: web\n        image: webapp\n        readinessProbe:\n          httpGet:\n            path: /ready\n            port: 8080\n          periodSeconds: 5\n`
    const st = newSim({ files: { 'd.yml': { text: dep, kind: 'Deployment' } }, images: { webapp: { ...WEB, http: { ...WEB.http!, startDelay: 20 } } } })
    out(st, 'kubectl apply -f d.yml'); wait(st, 5)
    expect(out(st, 'kubectl get pods')).toContain('0/1'); wait(st, 80)
    expect(out(st, 'kubectl get pods').split('\n').filter(l => l.includes('1/1')).length).toBe(2)
  })
})

describe('git im Init-Container, Probe-Ziele', () => {
  const mkp = (img: string) => `  volumes:\n  - name: work\n    emptyDir: {}\n  containers:\n  - name: app\n    image: busybox\n    command: ["sh", "-c", "cat /work/README.md; sleep 3600"]\n    volumeMounts:\n    - name: work\n      mountPath: /work\n  initContainers:\n  - name: clone\n    image: ${img}\n    command: ["sh", "-c", "git clone https://example.org/app.git /work"]\n    volumeMounts:\n    - name: work\n      mountPath: /work`
  it('busybox hat kein git (Init:Error), das git-Image klont in das gemeinsame Volume', () => {
    const st = sim(mkp('busybox:1.28')); out(st, 'kubectl apply -f p.yml')
    expect(row(st, 'p')[2]).toBe('Init:Error'); expect(out(st, 'kubectl logs p -c clone')).toContain('git: not found')
    const ok = sim(mkp('alpine/git')); out(ok, 'kubectl apply -f p.yml'); wait(ok, 5)
    expect(row(ok, 'p')[2]).toBe('Running'); expect(out(ok, 'kubectl logs p -c app')).toContain('repository https://example.org/app.git')
    expect(out(ok, 'kubectl logs p -c clone')).toContain("Cloning into '/work'")
  })
  it('Ziel probe prüft die Spezifikation', () => {
    const st = sim('  containers:\n  - name: a\n    image: nginx\n    readinessProbe:\n      httpGet:\n        path: /\n        port: 80'); out(st, 'kubectl apply -f p.yml')
    expect(checkGoal(st, { t: 'probe', pod: 'p', kind: 'readiness', path: '/' })).toBe(true)
    expect(checkGoal(st, { t: 'probe', pod: 'p', kind: 'liveness' })).toBe(false)
    expect(checkGoal(st, { t: 'probe', pod: 'p', kind: 'liveness', has: false })).toBe(true)
  })
})

describe('Zeit', () => {
  it('sleep N lässt die Simulationszeit vergehen', () => {
    const st = newSim(); const t0 = st.t; expect(out(st, 'sleep 30')).toContain('30 s'); expect(st.t - t0).toBeGreaterThanOrEqual(30)
  })
})
