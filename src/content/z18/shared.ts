import type { LabSeed } from '../../core/types'
export const OBJ = (text: string) => ({ text, kind: 'Object' as const })
/** Drei Control-Plane-Nodes (stacked etcd) hinter einem Load Balancer `lb01` plus ein Worker */
export const CP3 = [{ name: 'cp1', role: 'control-plane' as const }, { name: 'cp2', role: 'control-plane' as const }, { name: 'cp3', role: 'control-plane' as const }, { name: 'w1' }]
export const HA3: NonNullable<LabSeed['ha']> = { members: [{ name: 'cp1' }, { name: 'cp2' }, { name: 'cp3' }], lb: { name: 'lb01' } }
/** Externe etcd-Knoten (Hosts ohne Kubernetes-Node) */
export const ext = (n: number) => Array.from({ length: n }, (_, i) => ({ name: 'etcd' + (i + 1), api: false, cm: false, sch: false }))
/** Vagrant-Lab der Quelle: ein Control Plane, zwei Worker */
export const VNODES = [{ name: 'controlplane', role: 'control-plane' as const }, { name: 'node01' }, { name: 'node02' }]
