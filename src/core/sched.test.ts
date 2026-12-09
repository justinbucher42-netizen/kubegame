import { describe, it, expect } from 'vitest'
import { parseYaml, specFromYaml, asMap, pick, parseTaint, evaluate, failMessage, type NodeInfo } from './sched'

const POD = `apiVersion: v1
kind: Pod
metadata:
  name: myapp   # Kommentar
  labels:
    app: "web"
spec:
  containers:
  - name: c
    image: nginx
  nodeSelector:
    size: Large
  tolerations:
  - key: app
    operator: "Equal"
    value: blue
    effect: NoSchedule
  affinity:
    nodeAffinity:
      requiredDuringSchedulingIgnoredDuringExecution:
        nodeSelectorTerms:
        - matchExpressions:
          - key: size
            operator: In
            values:
            - Large
            - Medium
      preferredDuringSchedulingIgnoredDuringExecution:
      - weight: 20
        preference:
          matchExpressions:
          - key: disk
            operator: Exists
`
const nodes = (): NodeInfo[] => [
  { name: 'cp', labels: {}, taints: [parseTaint('node-role.kubernetes.io/control-plane:NoSchedule')!], podCount: 0 },
  { name: 'n1', labels: { size: 'Large' }, taints: [], podCount: 3 },
  { name: 'n2', labels: { size: 'Medium', disk: 'ssd' }, taints: [parseTaint('app=blue:NoSchedule')!], podCount: 0 },
  { name: 'n3', labels: { size: 'Small' }, taints: [], podCount: 0 },
]
describe('Mini-YAML & Scheduling-Kern', () => {
  it('parst Maps, Listen, Kommentare und Anführungszeichen', () => {
    const y = asMap(parseYaml(POD)); const meta = asMap(y.metadata)
    expect(meta.name).toBe('myapp'); expect(asMap(meta.labels).app).toBe('web')
    const c = (asMap(y.spec).containers as unknown[])[0] as Record<string, unknown>; expect(c.image).toBe('nginx')
  })
  it('leitet scheduling-relevante Felder ab', () => {
    const s = specFromYaml(asMap(asMap(parseYaml(POD)).spec))
    expect(s.nodeSelector).toEqual({ size: 'Large' }); expect(s.tolerations![0].value).toBe('blue')
    expect(s.required![0][0].values).toEqual(['Large', 'Medium']); expect(s.preferred![0].weight).toBe(20)
  })
  it('Filter: nodeSelector UND Affinity UND Taints; Score bevorzugt', () => {
    const s = specFromYaml(asMap(asMap(parseYaml(POD)).spec))
    const r = pick(s, nodes()); expect(r.node).toBe('n1') // n2 passt nicht zum nodeSelector (Medium ≠ Large)
    const s2 = { ...s, nodeSelector: undefined }
    expect(pick(s2, nodes()).node).toBe('n2')   // Medium + toleriert blue + disk bevorzugt
  })
  it('keine Toleration → Taint filtert; Pending-Meldung zählt Gründe', () => {
    const r = evaluate({ nodeSelector: { size: 'Medium' } }, nodes())
    expect(r.find(v => v.node === 'n2')!.reason).toBe('taint'); expect(r.find(v => v.node === 'cp')!.reason).toBe('taint')
    expect(failMessage(r)).toContain('0/4 nodes are available')
  })
  it('Exists ohne Schlüssel toleriert alles', () => {
    expect(pick({ tolerations: [{ operator: 'Exists' }] }, nodes().slice(0, 1)).node).toBe('cp')
  })
  it('taint-Syntax', () => {
    expect(parseTaint('app=blue:NoSchedule')).toEqual({ key: 'app', value: 'blue', effect: 'NoSchedule' }); expect(parseTaint('bad')).toBeNull()
  })
})
