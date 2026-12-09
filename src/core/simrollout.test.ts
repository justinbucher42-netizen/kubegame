import { describe, it, expect } from 'vitest'
import { newSim, run } from './kubesim'
import { planRollout, resolveStrategy, strategyOf, DEFAULT_STRATEGY } from './rollout'
import { parseYaml, asMap } from './sched'

const web = (extra = {}) => newSim({ deployments: [{ name: 'web', image: 'nginx:1.7.1', replicas: 3, ...extra }] })
const out = (st: ReturnType<typeof newSim>, c: string) => run(st, c).out

describe('Rollout-Planung', () => {
  it('Standard 25 %/25 % bei 3 Replikas: surge 1, unavailable 0', () => { expect(resolveStrategy(DEFAULT_STRATEGY, 3)).toEqual({ surge: 1, unavail: 0 }) })
  it('0/0 wird zu unavailable=1', () => { expect(resolveStrategy({ type: 'RollingUpdate', maxSurge: '0', maxUnavailable: '0%' }, 3).unavail).toBe(1) })
  it('Recreate: erst alles runter, dann hoch', () => { const p = planRollout(3, 3, { type: 'Recreate', maxSurge: '0', maxUnavailable: '0' }, true); expect(p.steps).toEqual([{ rs: 'old', from: 3, to: 0 }, { rs: 'new', from: 0, to: 3 }]) })
  it('RollingUpdate ohne Ausfall: nie weniger als replicas-unavailable verfügbar', () => {
    const p = planRollout(3, 3, DEFAULT_STRATEGY, true); expect(p.newN).toBe(3); expect(p.oldN).toBe(0)
    let o = 3, n = 0; for (const s of p.steps) { if (s.rs === 'new') n = s.to; else o = s.to; expect(o + n).toBeGreaterThanOrEqual(3); expect(o + n).toBeLessThanOrEqual(4) }
  })
  it('defektes Image: bleibt bei surge+unavailable neuen Pods stecken', () => { const p = planRollout(3, 3, DEFAULT_STRATEGY, false); expect(p.newN).toBe(1); expect(p.oldN).toBe(3) })
  it('Validierung: Recreate + rollingUpdate verboten; 0/0 verboten', () => {
    const y = (t: string) => asMap(asMap(parseYaml(t)).spec)
    expect(strategyOf(y('spec:\n  strategy:\n    type: Recreate\n    rollingUpdate:\n      maxSurge: 1\n'), 'web')).toContain('may not be specified when strategy `type` is \'Recreate\'')
    expect(strategyOf(y('spec:\n  strategy:\n    rollingUpdate:\n      maxSurge: 0\n      maxUnavailable: 0\n'), 'web')).toContain('may not be 0 when `maxSurge` is 0')
    expect(typeof strategyOf(y('spec:\n  strategy:\n    type: Recreate\n'), 'web')).toBe('object')
  })
})

describe('kubectl rollout', () => {
  it('Revisionen, history, undo und Revision-Verschiebung', () => {
    const st = web(); expect(out(st, 'kubectl rollout history deployment/web')).toMatch(/1\s+<none>/)
    out(st, 'kubectl set image deployment/web nginx=nginx:1.9.1')
    expect(out(st, 'kubectl rollout status deployment/web')).toContain('successfully rolled out')
    expect(out(st, 'kubectl get rs').split('\n').length).toBe(3)
    out(st, 'kubectl rollout undo deployment/web')
    const h = out(st, 'kubectl rollout history deployment/web'); expect(h).toMatch(/2 .*\n3 /); expect(h).not.toMatch(/^1 /m)   // Revision 1 wurde zu 3
    expect(st.deploys[0].image).toBe('nginx:1.7.1')
    expect(out(st, 'kubectl rollout undo deployment/web --to-revision=9')).toContain('unable to find specified revision 9')
  })
  it('change-cause: annotate + Fallstrick (alter Text wird übernommen)', () => {
    const st = web(); out(st, 'kubectl annotate deployment web kubernetes.io/change-cause="Start mit 1.7.1"')
    expect(out(st, 'kubectl annotate deployment web kubernetes.io/change-cause="x"')).toContain('--overwrite is false')
    out(st, 'kubectl set image deployment/web nginx=nginx:1.9.1')
    expect(out(st, 'kubectl rollout history deployment/web')).toMatch(/2 +Start mit 1\.7\.1/)
    out(st, 'kubectl set image deployment/web nginx=nginx:1.9.2 --record')
    expect(out(st, 'kubectl rollout history deployment/web')).toContain('--record=true')
  })
  it('defektes Image: Rollout bleibt stecken, Pods ImagePullBackOff, alte Pods bleiben', () => {
    const st = web(); out(st, 'kubectl set image deployment/web nginx=nginx:1.99-nonexistent')
    const g = out(st, 'kubectl get deploy'); expect(g).toMatch(/web\s+3\/3\s+1\s+3/)
    expect(out(st, 'kubectl get pods')).toContain('ImagePullBackOff')
    const r = run(st, 'kubectl rollout status deployment/web'); expect(r.err).toBe(true); expect(r.out).toContain('exceeded its progress deadline')
    expect(run(st, 'kubectl logs ' + st.pods.find(p => p.status)!.name).out).toContain('waiting to start')
    out(st, 'kubectl rollout undo deployment/web')
    expect(out(st, 'kubectl rollout status deployment/web')).toContain('successfully rolled out')
    expect(st.pods.filter(p => p.status).length).toBe(0)
  })
  it('Recreate + defektes Image: Totalausfall; describe zeigt Strategie', () => {
    const st = web({ strategy: 'Recreate' }); expect(out(st, 'kubectl describe deployment web')).toContain('StrategyType:           Recreate')
    out(st, 'kubectl set image deployment/web nginx=nginx:broken')
    expect(out(st, 'kubectl get deploy')).toMatch(/web\s+0\/3/)
    expect(out(st, 'kubectl describe deployment web')).toContain('Scaled down replica set')
  })
  it('apply lehnt Recreate mit rollingUpdate ab', () => {
    const st = newSim({ files: { 'w.yml': { kind: 'Deployment', text: 'apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: web\nspec:\n  replicas: 2\n  strategy:\n    type: Recreate\n    rollingUpdate:\n      maxSurge: 1\n  selector:\n    matchLabels:\n      app: web\n  template:\n    metadata:\n      labels:\n        app: web\n    spec:\n      containers:\n      - name: nginx\n        image: nginx\n' } } })
    expect(run(st, 'kubectl apply -f w.yml').out).toContain("may not be specified when strategy `type` is 'Recreate'")
  })
  it('Seed-Historie erzeugt Revisionen ohne Ereignisse', () => {
    const st = web({ history: [{ image: 'nginx:1.5', cause: 'v1' }], image: 'nginx:1.7.1', cause: 'v2' })
    expect(out(st, 'kubectl rollout history deployment/web')).toMatch(/1\s+v1\n2\s+v2/); expect(st.events.some(e => e.reason === 'ScalingReplicaSet')).toBe(false)
  })
})

describe('kubectl top und logs', () => {
  it('ohne metrics-server: Metrics API not available; Addon schaltet frei', () => {
    const st = web(); const r = run(st, 'kubectl top pod'); expect(r.err).toBe(true); expect(r.out).toBe('error: Metrics API not available')
    out(st, 'minikube addons enable metrics-server'); expect(out(st, 'kubectl top node')).toContain('CPU%')
    expect(out(st, 'kubectl top pod')).toMatch(/web-.* \d+m +\d+Mi/)
  })
  it('--sort-by=cpu zeigt den Hog zuerst; strict TLS ohne --kubelet-insecure-tls bleibt unready', () => {
    const st = newSim({ deployments: [{ name: 'api', image: 'nginx', replicas: 2 }, { name: 'hog', image: 'busybox', replicas: 1 }], usage: { hog: { cpu: 900, mem: '700Mi' } }, strictKubeletTls: true,
      files: { 'ms.yml': { kind: 'Deployment', text: 'apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: metrics-server\n  namespace: kube-system\nspec:\n  replicas: 1\n  selector:\n    matchLabels:\n      app: metrics-server\n  template:\n    metadata:\n      labels:\n        app: metrics-server\n    spec:\n      containers:\n      - name: metrics-server\n        image: registry.k8s.io/metrics-server/metrics-server:v0.7.1\n        args:\n        - --metric-resolution=15s\n' } } })
    out(st, 'kubectl apply -f ms.yml'); expect(run(st, 'kubectl top pod').out).toContain('Metrics API not available')
    expect(out(st, 'kubectl get pods -n kube-system')).toMatch(/metrics-server\S+\s+0\/1\s+Running/)
    expect(out(st, 'kubectl logs -n kube-system ' + st.pods.find(p => p.name.startsWith('metrics-server'))!.name)).toContain('x509')
    out(st, "sed -i 's/--metric-resolution=15s/--metric-resolution=15s\\n        - --kubelet-insecure-tls/' ms.yml"); out(st, 'kubectl apply -f ms.yml')
    expect(out(st, 'kubectl top pod --sort-by=cpu').split('\n')[1]).toMatch(/^hog-/)
  })
  it('logs: Mehr-Container-Pods, -c, --all-containers, --previous, --tail', () => {
    const st = newSim({ files: { 'e.yml': { kind: 'Pod', text: 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: event-simulation-pod\nspec:\n  containers:\n  - name: event-simulation\n    image: testing/event-simulation\n  - name: image-processor\n    image: test-image-processor\n' } } })
    out(st, 'kubectl apply -f e.yml')
    expect(out(st, 'kubectl logs event-simulation-pod')).toContain('Defaulted container "event-simulation" out of: event-simulation, image-processor')
    expect(out(st, 'kubectl logs event-simulation-pod -c image-processor')).toContain('processing image')
    expect(run(st, 'kubectl logs event-simulation-pod -c test-image-processor').out).toContain('is not valid for pod')
    expect(out(st, 'kubectl logs event-simulation-pod --all-containers --prefix')).toContain('[pod/event-simulation-pod/image-processor]')
    expect(out(st, 'kubectl logs event-simulation-pod -c event-simulation --tail=1').split('\n').length).toBe(1)
    expect(run(st, 'kubectl logs event-simulation-pod -p').out).toContain('previous terminated container')
  })
})
