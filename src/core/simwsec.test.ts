import { describe, it, expect } from 'vitest'
import { newSim, run, checkGoal } from './kubesim'
import type { LabSeed } from './types'

const NODES = [{ name: 'controlplane', role: 'control-plane' as const }, { name: 'node01' }]
const sim = (seed: LabSeed = {}) => newSim({ nodes: NODES, namespaces: ['prod', 'dev'], ...seed })
const go = (st: ReturnType<typeof sim>, ...cmds: string[]) => cmds.map(c => run(st, c))
const last = (st: ReturnType<typeof sim>, ...cmds: string[]) => go(st, ...cmds).pop()!
const file = (st: ReturnType<typeof sim>, name: string, text: string) => { st.files[name] = { text, kind: /^kind: Pod$/m.test(text) ? 'Pod' : /^kind: Deployment$/m.test(text) ? 'Deployment' : 'Object' } }
const pod = (name: string, extra = '', labels = '') => `apiVersion: v1\nkind: Pod\nmetadata:\n  name: ${name}\n${labels}spec:\n${extra}  containers:\n  - name: c\n    image: nginx\n`
const REG = { registries: [{ host: 'private-registry.io', user: 'ann', pass: 'pw' }] }

describe('Registry-Zugang', () => {
  const POD = (sec = '') => `apiVersion: v1\nkind: Pod\nmetadata:\n  name: app\nspec:\n${sec}  containers:\n  - name: c\n    image: private-registry.io/apps/internal-app\n`
  it('ohne imagePullSecrets: ImagePullBackOff mit Pull-Fehler; mit Secret läuft der Pod', () => {
    const st = sim({ wsec: REG }); file(st, 'p.yaml', POD()); file(st, 'p2.yaml', POD('  imagePullSecrets:\n  - name: regcred\n').replace('name: app', 'name: app2'))
    run(st, 'kubectl create -f p.yaml'); run(st, 'sleep 20')
    expect(last(st, 'kubectl get pods').out).toMatch(/app\s+0\/1\s+ImagePullBackOff/)
    expect(last(st, 'kubectl describe pod app').out).toMatch(/pull access denied|authorization failed/)
    expect(last(st, 'kubectl create secret docker-registry regcred --docker-server=private-registry.io --docker-username=ann --docker-password=pw --docker-email=a@b.c').out).toBe('secret/regcred created')
    run(st, 'kubectl create -f p2.yaml'); run(st, 'sleep 20')
    expect(last(st, 'kubectl get pod app2').out).toMatch(/app2\s+1\/1\s+Running/)
    expect(last(st, 'kubectl get pod app').out).toMatch(/ImagePullBackOff/) // app referenziert kein Secret
    expect(checkGoal(st, { t: 'regsecret', name: 'regcred', server: 'private-registry.io', user: 'ann' })).toBe(true)
  })
  it('falsches Passwort oder falsche Registry reicht nicht; Secret nachträglich erstellt heilt den Pod', () => {
    const st = sim({ wsec: REG }); file(st, 'p.yaml', POD('  imagePullSecrets:\n  - name: regcred\n'))
    run(st, 'kubectl create secret docker-registry regcred --docker-server=private-registry.io --docker-username=ann --docker-password=falsch')
    run(st, 'kubectl create -f p.yaml'); run(st, 'sleep 20')
    expect(last(st, 'kubectl get pod app').out).toMatch(/ImagePullBackOff/)
    run(st, 'kubectl delete secret regcred')
    run(st, 'kubectl create secret docker-registry regcred --docker-server=private-registry.io --docker-username=ann --docker-password=pw'); run(st, 'sleep 20')
    expect(last(st, 'kubectl get pod app').out).toMatch(/Running/)
  })
  it('Fehlerfälle von create secret docker-registry (Leerzeichen nach = , fehlende Flags) und patch serviceaccount', () => {
    const st = sim({ wsec: REG })
    expect(last(st, 'kubectl create secret docker-registry regcred --docker-server= private-registry.io --docker-username=ann --docker-password=pw').out).toMatch(/exactly one NAME is required, got 2/)
    expect(last(st, 'kubectl create secret docker-registry regcred --docker-server=private-registry.io').out).toMatch(/required flag\(s\) "docker-username", "docker-password" not set/)
    run(st, 'kubectl create secret docker-registry regcred --docker-server=private-registry.io --docker-username=ann --docker-password=pw')
    file(st, 'p.yaml', POD()); run(st, 'kubectl create -f p.yaml'); run(st, 'sleep 20'); expect(last(st, 'kubectl get pod app').out).toMatch(/ImagePullBackOff/)
    expect(last(st, `kubectl patch serviceaccount default -p '{"imagePullSecrets":[{"name":"regcred"}]}'`).out).toBe('serviceaccount/default patched')
    run(st, 'sleep 20'); expect(last(st, 'kubectl get pod app').out).toMatch(/Running/)
  })
  it('docker am Arbeitsplatz: login nötig, Tippfehler in Flags werden gemeldet', () => {
    const st = sim({ wsec: REG })
    expect(last(st, 'docker run private-registry.io/apps/internal-app').out).toMatch(/pull access denied/)
    expect(last(st, 'docker login private-registry.io -u ann -p falsch').out).toMatch(/unauthorized/)
    expect(last(st, 'docker login private-registry.io -u ann -p pw').out).toBe('Login Succeeded')
    expect(last(st, 'docker run -d private-registry.io/apps/internal-app').out).toMatch(/[0-9a-f]{20}/)
    expect(last(st, 'docker run --priviliged ubuntu id').out).toMatch(/unknown flag: --priviliged/)
    expect(last(st, 'docker run --user-1000 ubuntu id').out).toMatch(/unknown flag: --user-1000/)
  })
})

describe('Linux-Benutzer, Capabilities, SecurityContext', () => {
  it('Standard: root mit den 14 Docker/containerd-Capabilities (a80425fb); runAsUser ändert Benutzer', () => {
    const st = sim(); file(st, 'a.yaml', pod('a')); file(st, 'b.yaml', pod('b', '  securityContext:\n    runAsUser: 1000\n'))
    run(st, 'kubectl create -f a.yaml'); run(st, 'kubectl create -f b.yaml'); run(st, 'sleep 20')
    expect(last(st, 'kubectl exec a -- id').out).toBe('uid=0(root) gid=0(root) groups=0(root)')
    expect(last(st, 'kubectl exec a -- whoami').out).toBe('root')
    expect(last(st, 'kubectl exec a -- grep CapBnd /proc/1/status').out).toMatch(/00000000a80425fb/)
    expect(last(st, 'kubectl exec b -- id').out).toBe('uid=1000 gid=0(root) groups=0(root)')
    expect(last(st, 'kubectl exec b -- whoami').out).toMatch(/cannot find name for user ID 1000/)
    expect(last(st, 'kubectl exec b -- ps aux').out).toMatch(/\n1000\s+1 /)
    expect(last(st, 'kubectl exec b -- grep CapEff /proc/1/status').out).toMatch(/0000000000000000/) // Nicht-Root: effektiv leer
  })
  it('Container-Ebene überschreibt Pod-Ebene; capabilities add/drop, privileged', () => {
    const st = sim()
    file(st, 'c.yaml', 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: c\nspec:\n  securityContext:\n    runAsUser: 1000\n  containers:\n  - name: x\n    image: ubuntu\n    command: ["sleep", "3600"]\n    securityContext:\n      runAsUser: 0\n      capabilities:\n        add: ["MAC_ADMIN"]\n        drop: ["KILL", "NET_RAW"]\n')
    file(st, 'p.yaml', 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: p\nspec:\n  containers:\n  - name: x\n    image: ubuntu\n    command: ["sleep", "3600"]\n    securityContext:\n      privileged: true\n')
    run(st, 'kubectl create -f c.yaml'); run(st, 'kubectl create -f p.yaml'); run(st, 'sleep 20')
    expect(last(st, 'kubectl exec c -- id').out).toMatch(/^uid=0\(root\)/)
    const bnd = last(st, 'kubectl exec c -- grep CapBnd /proc/1/status').out.split('\t')[1].trim()
    const dec = last(st, `kubectl exec c -- capsh --decode=${bnd}`).out
    expect(dec).toContain('cap_mac_admin'); expect(dec).not.toContain('cap_kill'); expect(dec).not.toContain('cap_net_raw'); expect(dec).toContain('cap_chown')
    expect(last(st, 'kubectl exec c -- ping -c1 8.8.8.8').out).toMatch(/Operation not permitted/)
    expect(last(st, 'kubectl exec p -- ping -c1 8.8.8.8').err).not.toBe(true)
    expect(last(st, 'kubectl exec p -- mount -t tmpfs none /mnt').err).not.toBe(true)
    expect(last(st, 'kubectl exec c -- mount -t tmpfs none /mnt').out).toMatch(/permission denied/)
    expect(checkGoal(st, { t: 'secctx', pod: 'c', uid: 0, hasCap: 'MAC_ADMIN', noCap: 'KILL' })).toBe(true)
    expect(checkGoal(st, { t: 'secctx', pod: 'p', priv: true })).toBe(true)
    expect(checkGoal(st, { t: 'secctx', pod: 'p', priv: false })).toBe(false)
  })
  it('Capabilities auf Pod-Ebene sind ein unbekanntes Feld? (securityContext des Pods) – readOnlyRootFilesystem, runAsNonRoot', () => {
    const st = sim({ wsec: { imageUsers: { 'my-ubuntu-image': 1000 } } })
    file(st, 'r.yaml', 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: r\nspec:\n  containers:\n  - name: x\n    image: ubuntu\n    command: ["sleep", "3600"]\n    securityContext:\n      readOnlyRootFilesystem: true\n      allowPrivilegeEscalation: false\n')
    file(st, 'n.yaml', 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: n\nspec:\n  securityContext:\n    runAsNonRoot: true\n  containers:\n  - name: x\n    image: ubuntu\n    command: ["sleep", "3600"]\n')
    file(st, 'ok.yaml', 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: ok\nspec:\n  containers:\n  - name: x\n    image: my-ubuntu-image\n    securityContext:\n      runAsNonRoot: true\n')
    go(st, 'kubectl create -f r.yaml', 'kubectl create -f n.yaml', 'kubectl create -f ok.yaml', 'sleep 20')
    expect(last(st, 'kubectl exec r -- touch /x').out).toMatch(/Read-only file system/)
    expect(last(st, 'kubectl exec r -- grep NoNewPrivs /proc/1/status').out).toMatch(/NoNewPrivs:\s+1/)
    expect(last(st, 'kubectl get pod n').out).toMatch(/CreateContainerConfigError/)
    expect(last(st, 'kubectl describe pod n').out).toMatch(/runAsNonRoot and image will run as root/)
    expect(last(st, 'kubectl get pod ok').out).toMatch(/Running/)
    expect(last(st, 'kubectl exec ok -- id').out).toMatch(/^uid=1000/)
  })
  it('Deployment-Pods tragen den SecurityContext des Templates', () => {
    const st = sim()
    file(st, 'd.yaml', 'apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: web\nspec:\n  replicas: 1\n  selector:\n    matchLabels:\n      app: web\n  template:\n    metadata:\n      labels:\n        app: web\n    spec:\n      securityContext:\n        runAsUser: 2000\n      containers:\n      - name: web\n        image: nginx\n')
    run(st, 'kubectl create -f d.yaml'); run(st, 'sleep 20')
    expect(checkGoal(st, { t: 'secctx', pod: 'web', uid: 2000 })).toBe(true)
  })
  it('docker run: --user, --cap-add/--cap-drop, --privileged', () => {
    const st = sim()
    expect(last(st, 'docker run --user 1000 ubuntu id').out).toMatch(/uid=1000 gid=0\(root\)/)
    expect(last(st, 'docker run ubuntu ping -c1 x').out).not.toMatch(/not permitted/)
    expect(last(st, 'docker run --cap-drop NET_RAW ubuntu ping -c1 x').out).toMatch(/not permitted/)
    expect(last(st, 'docker run --cap-add FOO ubuntu id').out).toMatch(/unknown capability/)
    const id = last(st, 'docker run -d --privileged --name p1 ubuntu sleep 3600').out
    expect(id).toMatch(/[0-9a-f]{12}/)
    expect(last(st, 'docker exec p1 grep CapEff /proc/1/status').out).toMatch(/000001ffffffffff/)
    expect(last(st, 'docker ps').out).toMatch(/p1/)
  })
})

describe('NetworkPolicies', () => {
  const LAB = (extra: Partial<LabSeed> = {}): LabSeed => ({
    barePods: [{ name: 'web', image: 'nginx', labels: { role: 'web' } }, { name: 'api', image: 'nginx', labels: { 'name': 'api-pod' } }, { name: 'db', image: 'mysql', labels: { role: 'db' } }, { name: 'api-dev', image: 'nginx', labels: { name: 'api-pod' }, ns: 'dev' }],
    services: [{ name: 'db-svc', port: 3306, selector: { role: 'db' } }],
    ...extra,
  })
  const DB = 'apiVersion: networking.k8s.io/v1\nkind: NetworkPolicy\nmetadata:\n  name: db-policy\nspec:\n  podSelector:\n    matchLabels:\n      role: db\n  policyTypes:\n  - Ingress\n  ingress:\n  - from:\n    - podSelector:\n        matchLabels:\n          name: api-pod\n    ports:\n    - protocol: TCP\n      port: 3306\n'
  const ip = (st: ReturnType<typeof sim>, n: string) => st.pods.find(p => p.name === n)!.ip
  const nc = (st: ReturnType<typeof sim>, from: string, host: string, port: number, ns = 'default') => run(st, `kubectl exec ${from} -n ${ns} -- nc -zv -w 2 ${host} ${port}`)
  it('Standard: alles erreichbar; Ingress-Policy sperrt alle außer api-pod (nur Port 3306)', () => {
    const st = sim(LAB()); run(st, 'sleep 20')
    // db lauscht auf dem Pod-Port 3306? Ohne ports-Angabe: jeder Port erreichbar
    expect(nc(st, 'web', ip(st, 'db'), 3306).err).not.toBe(true)
    file(st, 'db.yaml', DB); expect(last(st, 'kubectl create -f db.yaml').out).toBe('networkpolicy.networking.k8s.io/db-policy created')
    const blocked = nc(st, 'web', ip(st, 'db'), 3306); expect(blocked.err).toBe(true); expect(blocked.out).toMatch(/timed out/)
    expect(nc(st, 'api', ip(st, 'db'), 3306).err).not.toBe(true)
    expect(nc(st, 'api', ip(st, 'db'), 22).out).toMatch(/timed out/) // falscher Port
    expect(nc(st, 'api-dev', ip(st, 'db'), 3306, 'dev').out).toMatch(/timed out/) // anderer Namespace
    expect(nc(st, 'db', ip(st, 'web'), 80).err).not.toBe(true) // Egress war nie isoliert
    expect(checkGoal(st, { t: 'net', from: 'web', to: ip(st, 'db'), port: 3306, yes: false })).toBe(true)
  })
  it('leere podSelector-Policy ohne Regeln = Default Deny (Ingress); ingress: [{}] erlaubt alles', () => {
    const st = sim(LAB()); run(st, 'sleep 20')
    file(st, 'dd.yaml', 'apiVersion: networking.k8s.io/v1\nkind: NetworkPolicy\nmetadata:\n  name: default-deny\nspec:\n  podSelector: {}\n')
    run(st, 'kubectl create -f dd.yaml')
    expect(nc(st, 'web', ip(st, 'api'), 80).out).toMatch(/timed out/)
    expect(nc(st, 'web', ip(st, 'api-dev'), 80).err).not.toBe(true) // anderer Namespace nicht betroffen
    file(st, 'all.yaml', 'apiVersion: networking.k8s.io/v1\nkind: NetworkPolicy\nmetadata:\n  name: allow-all\nspec:\n  podSelector:\n    matchLabels:\n      name: api-pod\n  ingress:\n  - {}\n')
    run(st, 'kubectl create -f all.yaml'); expect(nc(st, 'web', ip(st, 'api'), 80).err).not.toBe(true)
  })
  it('namespaceSelector + podSelector (UND) gegenüber getrennten Elementen (ODER)', () => {
    const st = sim(LAB({ namespaces: ['prod', 'dev'] })); run(st, 'sleep 20')
    const pol = (sep: string) => `apiVersion: networking.k8s.io/v1\nkind: NetworkPolicy\nmetadata:\n  name: p\nspec:\n  podSelector:\n    matchLabels:\n      role: db\n  ingress:\n  - from:\n    - namespaceSelector:\n        matchLabels:\n          kubernetes.io/metadata.name: default\n${sep}podSelector:\n        matchLabels:\n          name: api-pod\n`
    file(st, 'and.yaml', pol('      ')); run(st, 'kubectl create -f and.yaml')
    expect(nc(st, 'api', ip(st, 'db'), 3306).err).not.toBe(true); expect(nc(st, 'web', ip(st, 'db'), 3306).out).toMatch(/timed out/)
    run(st, 'kubectl delete networkpolicy p'); file(st, 'or.yaml', pol('    - ')); run(st, 'kubectl create -f or.yaml')
    expect(nc(st, 'web', ip(st, 'db'), 3306).err).not.toBe(true) // ganzer Namespace „default“ erlaubt
    expect(nc(st, 'api-dev', ip(st, 'db'), 3306, 'dev').out).toMatch(/timed out/) // podSelector ohne namespaceSelector gilt nur im Namespace der Policy
  })
  it('Namespace-Labels per kubectl label; ipBlock und Egress mit DNS-Falle', () => {
    const st = sim(LAB({ wsec: { externals: [{ name: 'backup', ip: '192.168.5.10', ports: [80] }] } })); run(st, 'sleep 20')
    expect(last(st, 'kubectl label namespace dev team=x').out).toBe('namespace/dev labeled')
    expect(last(st, 'kubectl get ns --show-labels').out).toMatch(/dev\s+Active\s+\S+\s+kubernetes.io\/metadata.name=dev,team=x/)
    const eg = 'apiVersion: networking.k8s.io/v1\nkind: NetworkPolicy\nmetadata:\n  name: egress\nspec:\n  podSelector:\n    matchLabels:\n      role: db\n  policyTypes:\n  - Egress\n  egress:\n  - to:\n    - ipBlock:\n        cidr: 192.168.5.10/32\n    ports:\n    - protocol: TCP\n      port: 80\n'
    file(st, 'eg.yaml', eg); run(st, 'kubectl create -f eg.yaml')
    expect(last(st, 'kubectl exec db -- nc -zv -w 2 192.168.5.10 80').out).toMatch(/open/)
    expect(last(st, 'kubectl exec db -- nc -zv -w 2 192.168.5.10 22').out).toMatch(/timed out/)
    expect(last(st, `kubectl exec db -- nc -zv -w 2 ${ip(st, 'web')} 80`).out).toMatch(/timed out/) // Egress zu Pods gesperrt
    expect(last(st, 'kubectl exec db -- nc -zv -w 2 backup 80').out).toMatch(/getaddrinfo/) // der Name braucht DNS – und Egress nach kube-dns ist gesperrt
    expect(last(st, 'kubectl exec db -- curl -s --max-time 2 db-svc:3306').out).toMatch(/Could not resolve host/) // DNS (UDP 53) nicht erlaubt
  })
  it('Service-Zugriff: Policy gilt für den Ziel-Pod; flannel erzwingt keine Policies', () => {
    const st = sim(LAB()); run(st, 'sleep 20')
    file(st, 'db.yaml', DB); run(st, 'kubectl create -f db.yaml')
    expect(last(st, 'kubectl exec web -- nc -zv -w 2 db-svc 3306').out).toMatch(/timed out/)
    expect(last(st, 'kubectl exec api -- nc -zv -w 2 db-svc 3306').out).toMatch(/open/)
    const fl = sim(LAB({ wsec: { cni: 'flannel' } })); run(fl, 'sleep 20'); file(fl, 'db.yaml', DB)
    expect(last(fl, 'kubectl create -f db.yaml').out).toMatch(/created/) // kein Fehler
    expect(last(fl, 'kubectl exec web -- nc -zv -w 2 db-svc 3306').out).toMatch(/open/) // …aber auch keine Wirkung
  })
  it('get/describe/delete und Validierung', () => {
    const st = sim(LAB()); file(st, 'db.yaml', DB); run(st, 'kubectl create -f db.yaml')
    expect(last(st, 'kubectl get netpol').out).toMatch(/db-policy\s+role=db/)
    const d = last(st, 'kubectl describe networkpolicy db-policy').out
    expect(d).toMatch(/PodSelector:\s+role=db/); expect(d).toMatch(/To Port: 3306\/TCP/); expect(d).toMatch(/PodSelector: name=api-pod/); expect(d).toMatch(/Not affecting egress traffic/); expect(d).toMatch(/Policy Types: Ingress/)
    expect(last(st, 'kubectl create -f db.yaml').out).toMatch(/AlreadyExists/)
    expect(last(st, 'kubectl apply -f db.yaml').out).toMatch(/unchanged/)
    file(st, 'bad.yaml', 'apiVersion: networking.k8s.io/v1\nkind: NetworkPolicy\nmetadata:\n  name: bad\nspec:\n  podSelector: {}\n  policyTypes: [Egress]\n  egress:\n  - to:\n    - ipBlock:\n        cidr: 192.168.5.10/32\n    ports: 80\n')
    expect(last(st, 'kubectl create -f bad.yaml').out).toMatch(/cannot unmarshal number into Go struct field/)
    file(st, 'bad2.yaml', 'apiVersion: networking.k8s.io/v1\nkind: NetworkPolicy\nmetadata:\n  name: bad2\nspec:\n  podSelector: {}\n  ingress:\n  - from:\n    - ipBlock:\n        cidr: 192.168.5.10\n')
    expect(last(st, 'kubectl create -f bad2.yaml').out).toMatch(/must be a valid CIDR/)
    expect(last(st, 'kubectl delete netpol db-policy').out).toMatch(/deleted/)
    expect(checkGoal(st, { t: 'netpol', name: 'db-policy', absent: true })).toBe(true)
  })
  it('Quell-Fehler 6.18: Policy nur mit podSelector sperrt nur Ingress, nicht Egress', () => {
    const st = sim(LAB()); run(st, 'sleep 20'); file(st, 'x.yaml', 'apiVersion: networking.k8s.io/v1\nkind: NetworkPolicy\nmetadata:\n  name: db-policy\nspec:\n  podSelector:\n    matchLabels:\n      role: db\n'); run(st, 'kubectl create -f x.yaml')
    expect(nc(st, 'web', ip(st, 'db'), 3306).out).toMatch(/timed out/)
    expect(nc(st, 'db', ip(st, 'web'), 80).err).not.toBe(true)
    expect(last(st, 'kubectl describe netpol db-policy').out).toMatch(/Not allowing any ingress traffic/)
  })
})
