// Sektor 13: API-Gruppen, Ressourcenliste (`kubectl api-resources`) und Discovery-Antworten (`/api`, `/apis`, `/apis/GRUPPE/VERSION`).
export interface ApiRes { name: string; short: string; group: string; version: string; ns: boolean; kind: string; verbs: string[] }
const V_ALL = ['create', 'delete', 'deletecollection', 'get', 'list', 'patch', 'update', 'watch']
const V_RO = ['get', 'list', 'watch']
const r = (name: string, short: string, group: string, version: string, ns: boolean, kind: string, verbs = V_ALL): ApiRes => ({ name, short, group, version, ns, kind, verbs })
export const API_RESOURCES: ApiRes[] = [
  r('configmaps', 'cm', '', 'v1', true, 'ConfigMap'), r('endpoints', 'ep', '', 'v1', true, 'Endpoints'), r('events', 'ev', '', 'v1', true, 'Event'),
  r('namespaces', 'ns', '', 'v1', false, 'Namespace', ['create', 'delete', 'get', 'list', 'patch', 'update', 'watch']), r('nodes', 'no', '', 'v1', false, 'Node'),
  r('persistentvolumeclaims', 'pvc', '', 'v1', true, 'PersistentVolumeClaim'), r('persistentvolumes', 'pv', '', 'v1', false, 'PersistentVolume'),
  r('pods', 'po', '', 'v1', true, 'Pod'), r('resourcequotas', 'quota', '', 'v1', true, 'ResourceQuota'), r('secrets', '', '', 'v1', true, 'Secret'),
  r('serviceaccounts', 'sa', '', 'v1', true, 'ServiceAccount'), r('services', 'svc', '', 'v1', true, 'Service'),
  r('daemonsets', 'ds', 'apps', 'v1', true, 'DaemonSet'), r('deployments', 'deploy', 'apps', 'v1', true, 'Deployment'), r('replicasets', 'rs', 'apps', 'v1', true, 'ReplicaSet'), r('statefulsets', 'sts', 'apps', 'v1', true, 'StatefulSet'),
  r('cronjobs', 'cj', 'batch', 'v1', true, 'CronJob'), r('jobs', '', 'batch', 'v1', true, 'Job'),
  r('certificatesigningrequests', 'csr', 'certificates.k8s.io', 'v1', false, 'CertificateSigningRequest'),
  r('ingresses', 'ing', 'networking.k8s.io', 'v1', true, 'Ingress'), r('networkpolicies', 'netpol', 'networking.k8s.io', 'v1', true, 'NetworkPolicy'),
  r('clusterrolebindings', '', 'rbac.authorization.k8s.io', 'v1', false, 'ClusterRoleBinding'), r('clusterroles', '', 'rbac.authorization.k8s.io', 'v1', false, 'ClusterRole'),
  r('rolebindings', '', 'rbac.authorization.k8s.io', 'v1', true, 'RoleBinding'), r('roles', '', 'rbac.authorization.k8s.io', 'v1', true, 'Role'),
  r('priorityclasses', 'pc', 'scheduling.k8s.io', 'v1', false, 'PriorityClass'), r('storageclasses', 'sc', 'storage.k8s.io', 'v1', false, 'StorageClass'),
  r('poddisruptionbudgets', 'pdb', 'policy', 'v1', true, 'PodDisruptionBudget'), r('horizontalpodautoscalers', 'hpa', 'autoscaling', 'v2', true, 'HorizontalPodAutoscaler'),
  r('leases', '', 'coordination.k8s.io', 'v1', true, 'Lease', V_ALL),
]
void V_RO
/** Gruppe zu einem Ressourcennamen (für `auth can-i`): `pods` → '', `deployments` → apps. */
export const groupOf = (resource: string): string | undefined => API_RESOURCES.find(x => x.name === resource || x.short === resource || x.kind.toLowerCase() === resource.toLowerCase())?.group
export const resolveRes = (word: string): ApiRes | undefined => {
  const [base, grp] = [word.split('.')[0], word.includes('.') ? word.slice(word.indexOf('.') + 1) : undefined]
  return API_RESOURCES.find(x => (x.name === base || x.short === base || x.kind.toLowerCase() === base.toLowerCase()) && (grp === undefined || x.group === grp))
}
export const groupNames = () => [...new Set(API_RESOURCES.map(x => x.group).filter(Boolean))]
const json = (o: unknown) => JSON.stringify(o, null, 2)
/** Antwort auf Discovery-Pfade; undefined, wenn der Pfad keine Discovery-Anfrage ist. */
export function discovery(path: string, gitVersion: string): string | undefined {
  const p = path.replace(/\/$/, '')
  if (p === '/api') return json({ kind: 'APIVersions', versions: ['v1'], serverAddressByClientCIDRs: [{ clientCIDR: '0.0.0.0/0', serverAddress: '192.168.49.2:6443' }] })
  if (p === '/apis') return json({ kind: 'APIGroupList', apiVersion: 'v1', groups: groupNames().map(g => { const v = API_RESOURCES.find(x => x.group === g)!.version; return { name: g, versions: [{ groupVersion: `${g}/${v}`, version: v }], preferredVersion: { groupVersion: `${g}/${v}`, version: v } } }) })
  let m = /^\/apis\/([^/]+)$/.exec(p)
  if (m && groupNames().includes(m[1])) { const v = API_RESOURCES.find(x => x.group === m![1])!.version; return json({ kind: 'APIGroup', apiVersion: 'v1', name: m[1], versions: [{ groupVersion: `${m[1]}/${v}`, version: v }], preferredVersion: { groupVersion: `${m[1]}/${v}`, version: v } }) }
  m = /^\/apis?\/(?:([^/]+)\/)?([^/]+)$/.exec(p)
  const isCore = p === '/api/v1'; const g = isCore ? '' : /^\/apis\/([^/]+)\/([^/]+)$/.exec(p)?.[1]
  if (isCore || (g !== undefined && groupNames().includes(g))) { const list = API_RESOURCES.filter(x => x.group === (g ?? '')); return json({ kind: 'APIResourceList', groupVersion: isCore ? 'v1' : `${g}/${list[0].version}`, resources: list.map(x => ({ name: x.name, singularName: '', namespaced: x.ns, kind: x.kind, verbs: x.verbs, ...(x.short ? { shortNames: [x.short] } : {}) })) }) }
  if (p === '/version') return json({ major: '1', minor: '30', gitVersion, platform: 'linux/amd64' })
  if (/^\/(healthz|livez|readyz)(\/.*)?$/.test(p)) return 'ok'
  return undefined
}
