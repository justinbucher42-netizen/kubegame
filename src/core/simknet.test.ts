import { describe, it, expect } from 'vitest'
import { newSim, run, checkGoal } from './kubesim'
import type { LabSeed } from './types'

const NODES = [{ name: 'controlplane', role: 'control-plane' as const }, { name: 'node01' }, { name: 'node02' }]
const sim = (seed: LabSeed = {}) => newSim({ nodes: NODES, ...seed })
type S = ReturnType<typeof sim>
const out = (st: S, c: string) => run(st, c).out
const file = (st: S, name: string, text: string) => { st.files[name] = { text, kind: 'Object' } }
const WEAVE = `apiVersion: apps/v1\nkind: DaemonSet\nmetadata:\n  name: weave-net\n  namespace: kube-system\nspec:\n  selector:\n    matchLabels:\n      name: weave-net\n  template:\n    metadata:\n      labels:\n        name: weave-net\n    spec:\n      tolerations:\n      - key: node-role.kubernetes.io/control-plane\n        operator: Exists\n        effect: NoSchedule\n      containers:\n      - name: weave\n        image: weaveworks/weave-kube:2.8.1\n`
const WEB = { name: 'web', image: 'nginx', replicas: 2, labels: { app: 'web' } }

describe('CNI auf den Nodes', () => {
  it('ohne Plug-in bleiben Pods in ContainerCreating, mit Weave laufen sie; Dateien erscheinen auf dem Node', () => {
    const st = sim({ knet: { cni: 'none' }, deployments: [WEB] })
    run(st, 'kubectl get pods')
    expect(out(st, 'kubectl get pods')).toContain('ContainerCreating')
    expect(out(st, 'kubectl describe pod ' + st.pods[0].name)).toContain('cni config uninitialized')
    run(st, 'ssh node01'); expect(out(st, 'ls /etc/cni/net.d').trim()).toBe(''); run(st, 'exit')
    file(st, 'weave.yaml', WEAVE)
    expect(out(st, 'kubectl apply -f weave.yaml')).toContain('created')
    for (let i = 0; i < 3; i++) run(st, 'kubectl get pods')
    expect(out(st, 'kubectl get pods')).not.toContain('ContainerCreating')
    expect(checkGoal(st, { t: 'kcni' })).toBe(true)
    run(st, 'ssh node01'); expect(out(st, 'ls /opt/cni/bin')).toContain('weave-net'); expect(out(st, 'cat /etc/cni/net.d/10-weave.conflist')).toContain('weave-net')
  })
  it('Node ohne Plug-in-Pod (Taint) blockiert nur Pods auf diesem Node', () => {
    const st = sim({ knet: { cni: 'none' }, nodes: [{ name: 'cp', role: 'control-plane' }, { name: 'w1' }, { name: 'w2', taints: ['dedicated=gpu:NoSchedule'] }] })
    file(st, 'weave.yaml', WEAVE); run(st, 'kubectl apply -f weave.yaml'); run(st, 'kubectl get pods -n kube-system')
    expect(checkGoal(st, { t: 'kcni', node: 'w1' })).toBe(true); expect(checkGoal(st, { t: 'kcni', node: 'w2' })).toBe(false); expect(checkGoal(st, { t: 'kcni' })).toBe(false)
  })
})

describe('kube-proxy / Services', () => {
  it('Service per YAML, iptables-Regeln, Modi', () => {
    const st = sim({ knet: { cni: 'bridge' }, deployments: [{ name: 'redis', image: 'redis', replicas: 1, labels: { app: 'redis' } }] })
    file(st, 's.yaml', 'apiVersion: v1\nkind: Service\nmetadata:\n  name: redis-service\nspec:\n  selector:\n    app: redis\n  ports:\n  - port: 6379\n    targetPort: 6379\n')
    expect(out(st, 'kubectl apply -f s.yaml')).toContain('created')
    const svc = st.svcs.find(s => s.name === 'redis-service')!
    run(st, 'ssh node01'); const rules = out(st, 'iptables -t nat -L -n -v')
    expect(rules).toContain('KUBE-SERVICES'); expect(rules).toContain(`default/redis-service cluster IP`); expect(rules).toContain(svc.clusterIP); expect(rules).toMatch(/DNAT .*to:10\.244\.\d+\.\d+:6379/)
    expect(out(st, 'iptables -t nat -L -n | grep redis-service')).toContain('redis-service')
    expect(out(st, 'ipvsadm -Ln')).toContain('Protocol not available'); run(st, 'exit')
    expect(out(st, 'kubectl logs -n kube-system -l k8s-app=kube-proxy')).toContain('Using iptables Proxier')
    const st2 = sim({ knet: { cni: 'bridge', proxyMode: 'ipvs' }, deployments: [{ name: 'redis', image: 'redis', replicas: 1, labels: { app: 'redis' } }], services: [{ name: 'redis-service', port: 6379, selector: { app: 'redis' } }] })
    run(st2, 'ssh node01'); expect(out(st2, 'ipvsadm -Ln')).toContain(':6379 rr'); expect(checkGoal(st2, { t: 'kmode', mode: 'ipvs' })).toBe(true)
  })
})

describe('Cluster-DNS', () => {
  const seed = (): LabSeed => ({ namespaces: ['apps'], knet: { cni: 'bridge', dns: {} }, barePods: [{ name: 'test', image: 'busybox' }, { name: 'web', image: 'nginx', ns: 'apps', labels: { app: 'web' } }], services: [{ name: 'web-service', ns: 'apps', port: 80, selector: { app: 'web' } }, { name: 'db', port: 3306, selector: { app: 'none' } }] })
  it('Namen, Namespaces, FQDN, Pod-Records, Suchdomänen', () => {
    const st = sim(seed()); const ip = st.svcs.find(s => s.name === 'web-service')!.clusterIP
    expect(out(st, 'kubectl exec test -- cat /etc/resolv.conf')).toContain('search default.svc.cluster.local svc.cluster.local cluster.local')
    expect(run(st, 'kubectl exec test -- nslookup web-service').err).toBe(true)
    expect(out(st, 'kubectl exec test -- nslookup web-service.apps')).toContain(`Address: ${ip}`)
    expect(out(st, 'kubectl exec test -- nslookup web-service.apps.svc.cluster.local')).toContain('Name:\tweb-service.apps.svc.cluster.local')
    expect(out(st, 'kubectl exec test -- nslookup db')).toContain('db.default.svc.cluster.local')
    const pip = st.pods.find(p => p.name === 'web')!.ip
    expect(out(st, `kubectl exec test -- host ${pip.replace(/\./g, '-')}.apps.pod.cluster.local`)).toContain(pip)
    expect(out(st, 'kubectl exec test -- nslookup www.google.com')).toContain('Address:')
    expect(checkGoal(st, { t: 'kdns', from: 'test', name: 'web-service.apps', svc: 'web-service', svcNs: 'apps' })).toBe(true)
    expect(checkGoal(st, { t: 'kdns', from: 'test', name: 'web-service', ok: false })).toBe(true)
  })
  it('CoreDNS: ConfigMap steuert Pod-Records; replicas 0 = Timeout; Syntaxfehler', () => {
    const st = sim(seed()); const pip = st.pods.find(p => p.name === 'web')!.ip; const n = `${pip.replace(/\./g, '-')}.apps.pod.cluster.local`
    expect(checkGoal(st, { t: 'kdns', from: 'test', name: n })).toBe(true)
    st.cms.find(c => c.name === 'coredns')!.data.Corefile = st.cms.find(c => c.name === 'coredns')!.data.Corefile.replace('pods insecure', 'pods disabled')
    expect(checkGoal(st, { t: 'kdns', from: 'test', name: n })).toBe(false)
    expect(out(st, 'kubectl -n kube-system scale deployment coredns --replicas=0')).toContain('scaled')
    expect(out(st, 'kubectl exec test -- nslookup web-service.apps')).toContain('timed out')
    run(st, 'kubectl -n kube-system scale deployment coredns --replicas=2')
    expect(out(st, 'kubectl exec test -- nslookup web-service.apps')).toContain('Address:')
    st.cms.find(c => c.name === 'coredns')!.data.Corefile = '.:53 {\n    errors\n    kubernetess cluster.local\n}\n'
    expect(checkGoal(st, { t: 'kcore', ok: true })).toBe(false)
  })
})

const ING = `apiVersion: networking.k8s.io/v1\nkind: Ingress\nmetadata:\n  name: shop\nspec:\n  rules:\n  - host: myonlinestore.com\n    http:\n      paths:\n      - path: /wear\n        pathType: Prefix\n        backend:\n          service:\n            name: wear-service\n            port:\n              number: 80\n      - path: /watch\n        pathType: Prefix\n        backend:\n          service:\n            name: watch-service\n            port:\n              number: 80\n`
describe('Ingress', () => {
  const seed = (): LabSeed => ({ knet: { cni: 'bridge', ingress: true }, deployments: [{ name: 'wear', image: 'nginx', replicas: 1, labels: { app: 'wear' } }, { name: 'watch', image: 'nginx', replicas: 1, labels: { app: 'watch' } }, { name: 'ingress-ctl', image: 'nginx-ingress-controller', replicas: 1, labels: { name: 'nginx-ingress' } }], services: [{ name: 'wear-service', port: 80, selector: { app: 'wear' } }, { name: 'nginx-ingress', type: 'NodePort', port: 80, nodePort: 30080, selector: { name: 'nginx-ingress' } }] })
  it('Regeln, describe-Fehler, Routing, Default-Backend', () => {
    const st = sim(seed()); const ip = st.nodes[1].ip
    expect(run(st, `curl http://${ip}:30080/wear`).err).toBe(true)
    file(st, 'i.yaml', ING); expect(out(st, 'kubectl apply -f i.yaml')).toContain('ingress.networking.k8s.io/shop created')
    expect(out(st, 'kubectl get ingress')).toContain('myonlinestore.com')
    const d = out(st, 'kubectl describe ingress shop'); expect(d).toContain('wear-service:80 (10.244.'); expect(d).toContain('<error: services "watch-service" not found>')
    expect(out(st, `curl -H "Host: myonlinestore.com" http://${ip}:30080/wear`)).toContain('Service wear-service')
    expect(run(st, `curl -H "Host: myonlinestore.com" http://${ip}:30080/watch`).out).toContain('503')
    expect(run(st, `curl -H "Host: myonlinestore.com" http://${ip}:30080/other`).out).toContain('404')
    expect(out(st, `curl http://myonlinestore.com:30080/wear/x`)).toContain('wear-service')
    expect(checkGoal(st, { t: 'king', name: 'shop', host: 'myonlinestore.com', path: '/watch', svc: 'watch-service' })).toBe(true)
    expect(checkGoal(st, { t: 'kreq', cmd: `curl -H "Host: myonlinestore.com" http://${ip}:30080/wear`, has: 'wear-service' })).toBe(true)
    run(st, 'kubectl apply -f i.yaml'); expect(out(st, 'kubectl apply -f i.yaml')).toContain('unchanged')
    expect(out(st, 'kubectl delete ingress shop')).toContain('deleted')
  })
  it('Validierung: pathType, alte apiVersion, Backend', () => {
    const st = sim(seed())
    file(st, 'a.yaml', ING.replace('        pathType: Prefix\n', '').replace('        pathType: Prefix\n', '')); expect(out(st, 'kubectl apply -f a.yaml')).toContain('pathType: Required value')
    file(st, 'b.yaml', ING.replace('networking.k8s.io/v1', 'extensions/v1beta1')); expect(out(st, 'kubectl apply -f b.yaml')).toContain('no matches for kind')
    file(st, 'c.yaml', ING.replace('            name: wear-service\n', '')); expect(out(st, 'kubectl apply -f c.yaml')).toContain('service.name: Required value')
  })
})
