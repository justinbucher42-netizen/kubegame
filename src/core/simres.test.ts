import { describe, it, expect } from 'vitest'
import { newSim, run, checkGoal, type SimState } from './kubesim'
import type { LabSeed } from './types'

const pod = (name: string, extra = '', res = '', labels = 'app: ' + name) => `apiVersion: v1\nkind: Pod\nmetadata:\n  name: ${name}\n  labels:\n    ${labels}\nspec:\n${extra}  containers:\n  - name: c\n    image: nginx\n${res}`
const RES = (cpu: string, mem: string, lc = '', lm = '') => `    resources:\n      requests:\n        cpu: "${cpu}"\n        memory: ${mem}\n${lc ? `      limits:\n        cpu: "${lc}"\n        memory: ${lm}\n` : ''}`
const NODES: LabSeed['nodes'] = [{ name: 'cp', role: 'control-plane' }, { name: 'n1', cpu: 2, memory: '4Gi' }, { name: 'n2', cpu: 4, memory: '8Gi' }]
const mk = (files: Record<string, string>, extra: Partial<LabSeed> = {}): SimState => newSim({ nodes: NODES, files: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, { text: v, kind: /^kind: (DaemonSet|PriorityClass|LimitRange|ResourceQuota)/m.test(v) ? 'Object' as const : /kind: Pod/.test(v) ? 'Pod' as const : 'Deployment' as const }])), ...extra })
const r = (st: SimState, c: string) => run(st, c)
const pd = (st: SimState, n: string) => st.pods.find(p => p.name === n || p.name.startsWith(n + '-'))!

describe('Ressourcen und Scheduler', () => {
  it('Requests: Insufficient cpu, Platzierung auf dem passenden Node', () => {
    const st = mk({ 'big.yml': pod('big', '', RES('3', '1Gi')), 'huge.yml': pod('huge', '', RES('8', '1Gi')) })
    r(st, 'kubectl apply -f big.yml'); expect(pd(st, 'big').node).toBe('n2')
    r(st, 'kubectl apply -f huge.yml'); expect(pd(st, 'huge').pending).toBe(true)
    expect(r(st, 'kubectl describe pod huge').out).toMatch(/0\/3 nodes are available:.*2 Insufficient cpu/)
    expect(r(st, 'kubectl describe node n2').out).toMatch(/cpu\s+3 \(75%\)/)
  })
  it('Limits ohne Requests → Requests = Limits (QoS Guaranteed bei gleichen Werten)', () => {
    const st = mk({ 'p.yml': pod('p', '', '    resources:\n      limits:\n        cpu: "1"\n        memory: 1Gi\n') }); r(st, 'kubectl apply -f p.yml')
    expect(pd(st, 'p').spec?.req?.cpu).toBe(1000); expect(r(st, 'kubectl describe pod p').out).toContain('QoS Class:       Guaranteed')
    const t = mk({ 'p.yml': pod('p') }); r(t, 'kubectl apply -f p.yml'); expect(r(t, 'kubectl describe pod p').out).toContain('BestEffort')
  })
  it('LimitRange setzt Defaults und prüft Maximum; ResourceQuota verlangt Requests und begrenzt die Summe', () => {
    const lr = 'apiVersion: v1\nkind: LimitRange\nmetadata:\n  name: lr\nspec:\n  limits:\n  - default:\n      cpu: 500m\n    defaultRequest:\n      cpu: 250m\n    max:\n      cpu: "1"\n    type: Container\n'
    const st = mk({ 'lr.yml': lr, 'a.yml': pod('a'), 'b.yml': pod('b', '', RES('500m', '64Mi', '2', '128Mi')) })
    r(st, 'kubectl apply -f lr.yml'); r(st, 'kubectl apply -f a.yml'); expect(pd(st, 'a').spec?.req?.cpu).toBe(250); expect(pd(st, 'a').spec?.lim?.cpu).toBe(500)
    expect(r(st, 'kubectl apply -f b.yml').out).toContain('maximum cpu usage per Container is 1, but limit is 2')
    const q = 'apiVersion: v1\nkind: ResourceQuota\nmetadata:\n  name: q\nspec:\n  hard:\n    requests.cpu: "1"\n    requests.memory: 1Gi\n'
    const t = mk({ 'q.yml': q, 'c.yml': pod('c'), 'd.yml': pod('d', '', RES('600m', '256Mi')), 'e.yml': pod('e', '', RES('600m', '256Mi')) }); r(t, 'kubectl apply -f q.yml')
    expect(r(t, 'kubectl apply -f c.yml').out).toContain('must specify requests.cpu')
    r(t, 'kubectl apply -f d.yml'); expect(r(t, 'kubectl apply -f e.yml').out).toMatch(/exceeded quota: q, requested: requests.cpu=600m, used: requests.cpu=600m, limited: requests.cpu=1/)
    expect(r(t, 'kubectl describe quota q').out).toMatch(/requests.cpu\s+600m\s+1/)
  })
  it('Deployment + Quota: Pods fehlen, Events nennen FailedCreate', () => {
    const q = 'apiVersion: v1\nkind: ResourceQuota\nmetadata:\n  name: q\nspec:\n  hard:\n    requests.cpu: "1"\n'
    const dep = 'apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: web\nspec:\n  replicas: 3\n  selector:\n    matchLabels:\n      app: web\n  template:\n    metadata:\n      labels:\n        app: web\n    spec:\n      containers:\n      - name: nginx\n        image: nginx\n        resources:\n          requests:\n            cpu: 400m\n'
    const st = mk({ 'q.yml': q, 'web.yml': dep }); r(st, 'kubectl apply -f q.yml'); r(st, 'kubectl apply -f web.yml')
    expect(st.pods.length).toBe(2); expect(r(st, 'kubectl get events').out).toContain('FailedCreate')
  })
  it('Priorität: hohe zuerst; Preemption verdrängt niedrige Pods', () => {
    const pc = (n: string, v: number) => `apiVersion: scheduling.k8s.io/v1\nkind: PriorityClass\nmetadata:\n  name: ${n}\nvalue: ${v}\n`
    const st = newSim({ nodes: [{ name: 'cp', role: 'control-plane' }, { name: 'n1', cpu: 2, memory: '4Gi' }], files: {
      'hi.yml': { text: pc('high', 1000000), kind: 'Object' }, 'lo.yml': { text: pod('lo', '', RES('1500m', '1Gi')), kind: 'Pod' }, 'hp.yml': { text: pod('hp', '  priorityClassName: high\n', RES('1500m', '1Gi')), kind: 'Pod' },
      'bad.yml': { text: pod('bad', '  priorityClassName: nope\n'), kind: 'Pod' } } })
    r(st, 'kubectl apply -f hi.yml'); r(st, 'kubectl apply -f lo.yml'); expect(pd(st, 'lo').node).toBe('n1')
    expect(r(st, 'kubectl apply -f bad.yml').out).toContain('no PriorityClass with name nope was found')
    r(st, 'kubectl apply -f hp.yml'); expect(pd(st, 'hp').node).toBe('n1'); expect(st.pods.some(p => p.name === 'lo')).toBe(false)
    expect(r(st, 'kubectl get events').out).toContain('Preempted')
    // PrioritySort
    const t = newSim({ nodes: [{ name: 'cp', role: 'control-plane' }, { name: 'n1', cpu: 2, memory: '4Gi', taints: ['x=y:NoSchedule'] }], files: { 'hi.yml': { text: pc('high', 1000), kind: 'Object' }, 'lo.yml': { text: pod('lo', '', RES('1500m', '1Gi')), kind: 'Pod' }, 'hp.yml': { text: pod('hp', '  priorityClassName: high\n', RES('1500m', '1Gi')), kind: 'Pod' } } })
    r(t, 'kubectl apply -f hi.yml'); r(t, 'kubectl apply -f lo.yml'); r(t, 'kubectl apply -f hp.yml'); r(t, 'kubectl taint nodes n1 x=y:NoSchedule-')
    expect(pd(t, 'hp').node).toBe('n1'); expect(pd(t, 'lo').pending).toBe(true)
  })
  it('PriorityClass: `spec.value` aus der Quelle ist ungültig', () => {
    const st = mk({ 'pc.yml': 'apiVersion: scheduling.k8s.io/v1\nkind: PriorityClass\nmetadata:\n  name: high-priority\nspec:\n  value: 1000000\n  globalDefault: false\n' })
    expect(r(st, 'kubectl apply -f pc.yml').out).toContain('unknown field "spec"')
  })
  it('DaemonSet: ein Pod je Worker, Taint schließt aus, Entfernen fügt hinzu, Löschen wird neu erzeugt', () => {
    const ds = 'apiVersion: apps/v1\nkind: DaemonSet\nmetadata:\n  name: agent\nspec:\n  selector:\n    matchLabels:\n      app: agent\n  template:\n    metadata:\n      labels:\n        app: agent\n    spec:\n      containers:\n      - name: agent\n        image: agent\n'
    const st = mk({ 'ds.yml': ds }); r(st, 'kubectl taint nodes n1 x=y:NoSchedule'); r(st, 'kubectl apply -f ds.yml')
    expect(checkGoal(st, { t: 'dsOn', ds: 'agent', nodes: ['n2'] })).toBe(true)
    r(st, 'kubectl taint nodes n1 x=y:NoSchedule-'); expect(checkGoal(st, { t: 'dsOn', ds: 'agent', nodes: ['n1', 'n2'] })).toBe(true)
    const victim = st.pods.find(p => p.ds === 'agent')!; r(st, `kubectl delete pod ${victim.name}`); expect(st.pods.filter(p => p.ds === 'agent').length).toBe(2)
    expect(r(st, 'kubectl get ds').out).toMatch(/agent\s+2\s+2/)
    const bad = ds.replace('        image: agent', '        image: agent\n        description: x')
    expect(mk({ 'ds.yml': bad }) && r(mk({ 'ds.yml': bad }), 'kubectl apply -f ds.yml').out).toContain('unknown field')
  })
  it('Static Pods: Manifest auf dem Node, Mirror-Pod mit Node-Suffix, nicht per kubectl löschbar, eigener staticPodPath', () => {
    const SP = pod('static-web', '', '')
    const st = newSim({ nodes: [{ name: 'cp', role: 'control-plane' }, { name: 'n1' }, { name: 'n3', staticPodPath: '/etc/kubelet.d' }], files: { 'static-web.yml': { text: SP, kind: 'Pod' } } })
    expect(r(st, 'kubectl get pods').out).not.toContain('static-web')
    expect(r(st, 'kubectl get nodes').err).toBeFalsy()
    r(st, 'ssh n1'); expect(r(st, 'kubectl get pods').err).toBe(true)
    r(st, 'cp static-web.yml /etc/kubernetes/manifests/'); r(st, 'exit')
    expect(pd(st, 'static-web').name).toBe('static-web-n1'); expect(pd(st, 'static-web').node).toBe('n1')
    r(st, 'kubectl delete pod static-web-n1'); expect(st.pods.some(p => p.name === 'static-web-n1')).toBe(true)
    r(st, 'ssh n3'); expect(r(st, 'cat /var/lib/kubelet/config.yaml').out).toContain('staticPodPath: /etc/kubelet.d')
    r(st, 'cp static-web.yml /etc/kubernetes/manifests/'); expect(st.pods.some(p => p.name === 'static-web-n3')).toBe(false)
    r(st, 'cp static-web.yml /etc/kubelet.d/'); expect(st.pods.some(p => p.name === 'static-web-n3')).toBe(true); r(st, 'exit')
    r(st, 'ssh n1'); expect(r(st, 'crictl ps').out).toContain('static-web-n1'); r(st, 'rm /etc/kubernetes/manifests/static-web.yml'); r(st, 'exit')
    expect(st.pods.some(p => p.name === 'static-web-n1')).toBe(false)
    r(st, 'ssh cp'); expect(r(st, 'ls /etc/kubernetes/manifests').out).toContain('kube-apiserver.yaml')
  })
  it('Mehrere Scheduler: Pending ohne Events, Scheduler-Pod startet, Konfigurationsfehler → CrashLoopBackOff', () => {
    const CFG = (api = 'kubescheduler.config.k8s.io/v1') => `apiVersion: ${api}\nkind: KubeSchedulerConfiguration\nprofiles:\n- schedulerName: my-scheduler\n`
    const SCHED = (flag = '--kubeconfig=/etc/kubernetes/scheduler.conf') => `apiVersion: v1\nkind: Pod\nmetadata:\n  name: my-scheduler\n  namespace: kube-system\nspec:\n  containers:\n  - name: kube-scheduler\n    image: registry.k8s.io/kube-scheduler:v1.30.0\n    command:\n    - kube-scheduler\n    - ${flag}\n    - --config=/etc/kubernetes/my-scheduler-config.yaml\n`
    const app = pod('app', '  schedulerName: my-scheduler\n')
    const run1 = (api: string, flag?: string) => { const st = mk({ 'app.yml': app, 'cfg.yml': CFG(api), 'my-scheduler-config.yaml': CFG(api), 'sched.yml': SCHED(flag) }); r(st, 'kubectl apply -f app.yml'); r(st, 'kubectl apply -f sched.yml'); return st }
    const st0 = mk({ 'app.yml': app }); r(st0, 'kubectl apply -f app.yml'); expect(pd(st0, 'app').pending).toBe(true); expect(r(st0, 'kubectl describe pod app').out).toContain('Events:            <none>')
    const ok = run1('kubescheduler.config.k8s.io/v1'); expect(pd(ok, 'app').pending).toBeFalsy(); expect(checkGoal(ok, { t: 'schedBy', pod: 'app', by: 'my-scheduler' })).toBe(true)
    expect(r(ok, 'kubectl get events').out).toContain('Scheduled'); expect(r(ok, 'kubectl logs my-scheduler -n kube-system').out).toContain('default/app')
    const bad = run1('kube-scheduler.k8s.io/v1'); expect(pd(bad, 'app').pending).toBe(true); expect(r(bad, 'kubectl get pods -n kube-system').out).toContain('CrashLoopBackOff'); expect(r(bad, 'kubectl logs my-scheduler -n kube-system').out).toContain('no kind "KubeSchedulerConfiguration" is registered for version "kube-scheduler.k8s.io/v1"')
    const flag = run1('kubescheduler.config.k8s.io/v1', '--kube-config=/etc/kubernetes/scheduler.conf'); expect(r(flag, 'kubectl logs my-scheduler -n kube-system').out).toContain('unknown flag: --kube-config')
  })
})
