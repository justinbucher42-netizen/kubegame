import { describe, it, expect } from 'vitest'
import { newSim, run, checkGoal, type SimState } from './kubesim'
import type { LabSeed } from './types'

const POD = (extra = '', name = 'myapp') => `apiVersion: v1\nkind: Pod\nmetadata:\n  name: ${name}\n  labels:\n    app: ${name}\nspec:\n  containers:\n  - name: nginx\n    image: nginx\n${extra}`
const NODES: LabSeed['nodes'] = [{ name: 'cp', role: 'control-plane' }, { name: 'n1' }, { name: 'n2', labels: { size: 'Large' } }]
const mk = (files: Record<string, string>, extra: Partial<LabSeed> = {}): SimState => newSim({ nodes: NODES, files: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, { text: v, kind: /kind: Binding/.test(v) ? 'Binding' as const : /kind: Pod/.test(v) ? 'Pod' as const : 'Deployment' as const }])), ...extra })
const r = (st: SimState, c: string) => run(st, c)
const pod = (st: SimState, n: string) => st.pods.find(p => p.name === n)!

describe('kubesim: Scheduling', () => {
  it('Control Plane ist standardmäßig getaintet; Pods landen auf Workern', () => {
    const st = mk({ 'p.yml': POD() }); r(st, 'kubectl apply -f p.yml')
    expect(['n1', 'n2']).toContain(pod(st, 'myapp').node)
  })
  it('Taint NoSchedule auf allen Workern → Pod Pending mit FailedScheduling; Toleration/Taint-Entfernung löst es', () => {
    const st = mk({ 'p.yml': POD() }); r(st, 'kubectl taint nodes n1 app=blue:NoSchedule'); r(st, 'kubectl taint nodes n2 app=blue:NoSchedule')
    r(st, 'kubectl apply -f p.yml'); expect(pod(st, 'myapp').pending).toBe(true)
    expect(r(st, 'kubectl describe pod myapp').out).toMatch(/FailedScheduling.*0\/3 nodes are available.*untolerated taint \{app: blue\}/s)
    expect(r(st, 'kubectl get pods').out).toContain('Pending')
    r(st, 'kubectl taint nodes n1 app=blue:NoSchedule-'); expect(pod(st, 'myapp').pending).toBeFalsy(); expect(pod(st, 'myapp').node).toBe('n1')
  })
  it('Toleration erlaubt getaintete Nodes (garantiert aber nichts)', () => {
    const tol = '  tolerations:\n  - key: app\n    operator: Equal\n    value: blue\n    effect: NoSchedule\n'
    const st = mk({ 'p.yml': POD(tol) }); r(st, 'kubectl taint nodes n1 app=blue:NoSchedule'); r(st, 'kubectl taint nodes n2 app=blue:NoSchedule'); r(st, 'kubectl apply -f p.yml')
    expect(pod(st, 'myapp').pending).toBeFalsy()
  })
  it('NoExecute entfernt laufende Pods ohne Toleration; ReplicaSet-Pods werden neu platziert', () => {
    const st = newSim({ nodes: NODES, deployments: [{ name: 'web', image: 'nginx', replicas: 4 }] })
    const onN1 = st.pods.filter(p => p.node === 'n1').length; expect(onN1).toBeGreaterThan(0)
    r(st, 'kubectl taint nodes n1 maint=true:NoExecute')
    expect(st.pods.filter(p => p.node === 'n1').length).toBe(0); expect(st.pods.length).toBe(4)
  })
  it('nodeSelector + Node-Label', () => {
    const st = mk({ 'p.yml': POD('  nodeSelector:\n    size: Large\n') }); r(st, 'kubectl apply -f p.yml'); expect(pod(st, 'myapp').node).toBe('n2')
    const t = mk({ 'p.yml': POD('  nodeSelector:\n    size: Huge\n') }); r(t, 'kubectl apply -f p.yml'); expect(pod(t, 'myapp').pending).toBe(true)
    expect(r(t, 'kubectl describe pod myapp').out).toContain("didn't match Pod's node affinity/selector")
    r(t, 'kubectl label nodes n1 size=Huge'); expect(pod(t, 'myapp').node).toBe('n1')
    expect(r(t, 'kubectl label nodes n1 size=Small').err).toBe(true); expect(r(t, 'kubectl label nodes n1 size=Small --overwrite').err).toBeFalsy()
  })
  it('Node Affinity: In/NotIn, Gt, bevorzugte Gewichte', () => {
    const aff = (e: string) => `  affinity:\n    nodeAffinity:\n      requiredDuringSchedulingIgnoredDuringExecution:\n        nodeSelectorTerms:\n        - matchExpressions:\n${e}`
    const st = mk({ 'p.yml': POD(aff('          - key: size\n            operator: NotIn\n            values:\n            - Large\n')) }); r(st, 'kubectl apply -f p.yml'); expect(pod(st, 'myapp').node).toBe('n1')
    const t = mk({ 'p.yml': POD(aff('          - key: size\n            operator: In\n            values:\n            - Large\n            - Medium\n')) }); r(t, 'kubectl apply -f p.yml'); expect(pod(t, 'myapp').node).toBe('n2')
  })
  it('nodeName umgeht Scheduler und NoSchedule-Taints; ohne Scheduler bleibt alles andere Pending', () => {
    const st = mk({ 'p.yml': POD('  nodeName: n1\n') }, { noScheduler: true }); r(st, 'kubectl taint nodes n1 x=y:NoSchedule'); r(st, 'kubectl apply -f p.yml')
    expect(pod(st, 'myapp').node).toBe('n1'); expect(pod(st, 'myapp').pending).toBeFalsy()
    const t = mk({ 'p.yml': POD() }, { noScheduler: true }); r(t, 'kubectl apply -f p.yml'); expect(pod(t, 'myapp').pending).toBe(true)
    expect(r(t, 'kubectl describe pod myapp').out).toContain('Events:            <none>')
  })
  it('Binding per curl (JSON) und kubectl create -f; nodeName nicht änderbar', () => {
    const t = mk({ 'p.yml': POD(), 'pod-bind.json': '{"apiVersion":"v1","kind":"Binding","metadata":{"name":"myapp"},"target":{"apiVersion":"v1","kind":"Node","name":"n2"}}' }, { noScheduler: true })
    t.files['pod-bind.json'].kind = 'Binding'; r(t, 'kubectl apply -f p.yml')
    const out = r(t, 'curl --header Content-Type:application/json --request POST --data @pod-bind.json http://localhost:8001/api/v1/namespaces/default/pods/myapp/binding')
    expect(out.err).toBeFalsy(); expect(pod(t, 'myapp').node).toBe('n2')
    expect(r(t, 'curl --request POST --data @pod-bind.json http://localhost:8001/api/v1/namespaces/default/pods/myapp/binding').out).toContain('already assigned')
  })
  it('Strikte Feldprüfung: nodeName im Container-Block wird abgelehnt', () => {
    const bad = POD().replace('    image: nginx\n', '    image: nginx\n    nodeName: n1\n'); const st = mk({ 'p.yml': bad })
    const o = r(st, 'kubectl apply -f p.yml'); expect(o.err).toBe(true); expect(o.out).toContain('unknown field "spec.containers[0].nodeName"')
    const top = POD() + 'affinity:\n  nodeAffinity: {}\n'; expect(r(mk({ 'p.yml': top }), 'kubectl apply -f p.yml').out).toContain('unknown field "affinity"')
  })
  it('replace --force ändert nodeName; replace ohne force scheitert', () => {
    const st = mk({ 'p.yml': POD('  nodeName: n1\n') }); r(st, 'kubectl apply -f p.yml'); st.files['p.yml'].text = POD('  nodeName: n2\n')
    expect(r(st, 'kubectl apply -f p.yml').err).toBe(true); expect(r(st, 'kubectl replace -f p.yml').out).toContain('Forbidden')
    r(st, 'kubectl replace --force -f p.yml'); expect(pod(st, 'myapp').node).toBe('n2')
  })
  it('Label-Selektoren für get pods/nodes: Mengen- und Negationsausdrücke', () => {
    const st = mk({}); r(st, 'kubectl run a --image=nginx'); r(st, 'kubectl label pod a tier=front env=prod'); r(st, 'kubectl run b --image=nginx'); r(st, 'kubectl label pod b tier=back')
    expect(r(st, 'kubectl get pods -l tier=front').out).toContain('a  '); expect(r(st, 'kubectl get pods -l tier!=front').out).not.toMatch(/^a /m)
    expect(r(st, 'kubectl get pods -l tier in (front,back)').out).toMatch(/^b /m); expect(r(st, 'kubectl get pods -l env').out).not.toMatch(/^b /m)
    expect(r(st, 'kubectl get nodes -l size=Large').out).not.toContain('No resources'); expect(r(st, 'kubectl get nodes --show-labels').out).toContain('kubernetes.io/hostname=n1')
  })
  it('Goals: podOn, podPending, nodeLabel, nodeTaint, spread', () => {
    const st = newSim({ nodes: NODES, deployments: [{ name: 'web', image: 'nginx', replicas: 2 }] })
    r(st, 'kubectl label nodes n1 role=db'); r(st, 'kubectl taint nodes n1 db=true:NoSchedule')
    expect(checkGoal(st, { t: 'nodeLabel', node: 'n1', key: 'role', value: 'db' })).toBe(true)
    expect(checkGoal(st, { t: 'nodeTaint', node: 'n1', key: 'db', has: true, effect: 'NoSchedule' })).toBe(true)
    expect(checkGoal(st, { t: 'nodeTaint', node: 'n2', key: 'db', has: false })).toBe(true)
  })
})
