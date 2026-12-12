import type { LabSeed } from '../../core/types'
export const OBJ = (text: string) => ({ text, kind: 'Object' as const })
export const NODES = [{ name: 'controlplane', role: 'control-plane' as const }, { name: 'node01' }, { name: 'node02' }]
/** Weave-DaemonSet (verkürzt); `tol`: tolerierte Taints (control-plane und gpu) */
export const WEAVE = (tol = true) => `apiVersion: apps/v1
kind: DaemonSet
metadata:
  name: weave-net
  namespace: kube-system
spec:
  selector:
    matchLabels:
      name: weave-net
  template:
    metadata:
      labels:
        name: weave-net
    spec:
${tol ? '      tolerations:\n      - operator: Exists\n' : ''}      containers:
      - name: weave
        image: weaveworks/weave-kube:2.8.1
`
export const POD = (name: string, extra = '', ns = '') => `apiVersion: v1\nkind: Pod\nmetadata:\n  name: ${name}\n${ns ? `  namespace: ${ns}\n` : ''}spec:\n${extra}  containers:\n  - name: c\n    image: nginx\n`
export const files = (o: Record<string, string>): NonNullable<LabSeed['files']> => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { text: v, kind: /^kind: Deployment$/m.test(v) ? 'Deployment' as const : /^kind: Pod$/m.test(v) ? 'Pod' as const : 'Object' as const }]))
