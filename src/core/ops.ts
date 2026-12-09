// Sektor 10: Cluster-Wartung – Node-Lebenszyklus (cordon/drain/Ausfall), PodDisruptionBudgets,
// Versionen/kubeadm-Upgrade (apt, systemctl) und etcd-Backup/Restore (etcdctl/etcdutl).
import type { SimState, SPod, SNode, Result } from './kubesim'
import type { LabGoal, LabSeed } from './types'
import { tolerates, taintStr, type Taint } from './sched'

export interface Hooks {
  reconcile(st: SimState): void
  tick(st: SimState): void
  table(rows: string[][]): string
  age(st: SimState, t: number): string
}
export interface SPdb { name: string; ns: string; selector: Record<string, string>; minAvailable?: string; maxUnavailable?: string; created: number }
export interface NodeOps {
  /** installierte Pakete (apt) */
  kubeadm: string; kubelet: string; kubectl: string
  /** laufender kubelet-Prozess (bis `systemctl restart kubelet`) */
  run: string
  /** `kubeadm upgrade node` ausgeführt (Konfiguration passend zur Control Plane) */
  cfg: boolean
  /** apt-mark hold (Standard nach kubeadm-Installation) */
  held: boolean
  downAt?: number; bootAt?: number
}
export interface Snap { objs: Objs; keys: number; rev: number; hash: string }
type Objs = Pick<SimState, 'namespaces' | 'deploys' | 'rs' | 'pods' | 'svcs' | 'cms' | 'secrets' | 'daemonsets' | 'quotas' | 'limitRanges' | 'priorityClasses' | 'pdbs'>
export interface OpsState {
  /** Version der Control-Plane-Komponenten (kube-apiserver, -controller-manager, -scheduler) */
  api: string
  nodes: Record<string, NodeOps>
  /** per apt installierbare Patchversionen (ohne Paket-Suffix) */
  avail: string[]
  etcd: { active: string; dirs: Record<string, Snap | 'live'>; modelled: boolean; rev: number }
}

export const DEFAULT_VERSION = 'v1.30.0'
const SNAP_KEYS: (keyof Objs)[] = ['namespaces', 'deploys', 'rs', 'pods', 'svcs', 'cms', 'secrets', 'daemonsets', 'quotas', 'limitRanges', 'priorityClasses', 'pdbs']
const minorOf = (v: string) => Number(/^v?\d+\.(\d+)/.exec(v)?.[1] ?? 0)
const patchOf = (v: string) => Number(/^v?\d+\.\d+\.(\d+)/.exec(v)?.[1] ?? 0)
const vv = (v: string) => (v.startsWith('v') ? v : 'v' + v)
const cmpV = (a: string, b: string) => minorOf(a) - minorOf(b) || patchOf(a) - patchOf(b)
export const ETCD_DIR = '/var/lib/etcd'
export const ETCD_MANIFEST = 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: etcd\n  namespace: kube-system\nspec:\n  containers:\n  - command:\n    - etcd\n    - --advertise-client-urls=https://192.168.49.2:2379\n    - --cert-file=/etc/kubernetes/pki/etcd/server.crt\n    - --data-dir=/var/lib/etcd\n    - --key-file=/etc/kubernetes/pki/etcd/server.key\n    - --listen-client-urls=https://127.0.0.1:2379,https://192.168.49.2:2379\n    - --trusted-ca-file=/etc/kubernetes/pki/etcd/ca.crt\n    image: registry.k8s.io/etcd:3.5.12-0\n    name: etcd\n    volumeMounts:\n    - mountPath: /var/lib/etcd\n      name: etcd-data\n    - mountPath: /etc/kubernetes/pki/etcd\n      name: etcd-certs\n  hostNetwork: true\n  volumes:\n  - hostPath:\n      path: /etc/kubernetes/pki/etcd\n      type: DirectoryOrCreate\n    name: etcd-certs\n  - hostPath:\n      path: /var/lib/etcd\n      type: DirectoryOrCreate\n    name: etcd-data\n'

export function initOps(seed: LabSeed, nodes: SNode[]): OpsState {
  const o = seed.ops ?? {}
  const api = vv(o.version ?? DEFAULT_VERSION)
  const map: Record<string, NodeOps> = {}
  for (const n of nodes) {
    const s = o.nodes?.[n.name]; const kl = vv(s?.kubelet ?? api); const kb = vv(s?.kubeadm ?? kl)
    map[n.name] = { kubeadm: kb, kubelet: kl, kubectl: kl, run: kl, cfg: true, held: o.held ?? true }
  }
  return { api, nodes: map, avail: (o.avail ?? []).map(v => vv(v).slice(1)), etcd: { active: ETCD_DIR, dirs: { [ETCD_DIR]: 'live' }, modelled: !!o.etcd, rev: 4180 } }
}
export const nodeOps = (st: SimState, n: SNode): NodeOps => (st.ops.nodes[n.name] ??= { kubeadm: st.ops.api, kubelet: st.ops.api, kubectl: st.ops.api, run: st.ops.api, cfg: true, held: true })
export const nodeVersion = (st: SimState, n: SNode) => nodeOps(st, n).run
export const nodeStatus = (n: SNode) => `${n.notReady ? 'NotReady' : 'Ready'}${n.unschedulable ? ',SchedulingDisabled' : ''}`
/** Taints, wie sie `describe node` zeigt: gespeicherte plus automatische Zustands-Taints */
export const shownTaints = (st: SimState, n: SNode): Taint[] => [
  ...n.taints,
  ...(n.unschedulable ? [{ key: 'node.kubernetes.io/unschedulable', effect: 'NoSchedule' as const }] : []),
]

// ---------- Hilfen ----------
const flag = (args: string[], name: string): string | undefined => {
  for (let i = 0; i < args.length; i++) {
    if (args[i] === `--${name}`) return args[i + 1]
    if (args[i].startsWith(`--${name}=`)) return args[i].slice(name.length + 3)
  }
  return undefined
}
const hasFlag = (args: string[], ...names: string[]) => args.some(a => names.some(n => a === n || a.startsWith(n + '=')))
const ok = (out: string): Result => ({ out })
const fail = (out: string): Result => ({ out, err: true })
const cpNode = (st: SimState) => st.nodes.find(n => n.role === 'control-plane')

// ---------- Snapshots (etcd) ----------
const strHash = (s: string) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; return h.toString(16).padStart(8, '0') }
function snapOf(st: SimState): Snap {
  const objs = {} as Record<string, unknown>
  for (const k of SNAP_KEYS) objs[k] = structuredClone(st[k])
  const count = st.deploys.length + st.rs.length + st.pods.length + st.svcs.length + st.cms.length + st.secrets.length + st.daemonsets.length + st.nodes.length + st.namespaces.length
  const rev = st.ops.etcd.rev + st.history.length
  return { objs: objs as unknown as Objs, keys: 410 + count, rev, hash: strHash(JSON.stringify(objs)) }
}
const emptyObjs = (st: SimState): Objs => ({ namespaces: st.namespaces.filter(n => ['default', 'kube-node-lease', 'kube-public', 'kube-system'].includes(n)), deploys: [], rs: [], pods: st.pods.filter(p => p.static || p.ds), svcs: [], cms: [], secrets: [], daemonsets: [], quotas: [], limitRanges: [], priorityClasses: [], pdbs: [] })
function applyObjs(st: SimState, o: Objs) {
  const c = structuredClone(o)
  for (const k of SNAP_KEYS) (st[k] as unknown[]).splice(0, (st[k] as unknown[]).length, ...(c[k] as unknown[]))
}
/** kubelet startet den etcd-Static-Pod neu, sobald sich der Datenpfad im Manifest ändert. */
export function etcdWatch(st: SimState, h: Hooks): boolean {
  const cp = cpNode(st); const text = cp?.manifests['etcd.yaml']; if (!text || !st.ops.etcd.modelled) return false
  const host = /path:\s*(\S+)\s*\n\s*type:[^\n]*\n\s*name:\s*etcd-data/.exec(text)?.[1]
  const mount = /mountPath:\s*(\S+)\s*\n\s*name:\s*etcd-data/.exec(text)?.[1]; const flagDir = /--data-dir=(\S+)/.exec(text)?.[1]
  // etcd schreibt nach --data-dir; landet das nicht im gemounteten Pfad, bleibt es im flüchtigen Container-Dateisystem
  const path = !host ? undefined : (flagDir === mount ? host : '(container-lokal: --data-dir liegt nicht im gemounteten Volume)')
  if (!path || path === st.ops.etcd.active) return false
  const e = st.ops.etcd
  e.dirs[e.active] = snapOf(st)             // der alte Datenpfad behält seinen Stand
  const target = e.dirs[path]
  if (target && target !== 'live') applyObjs(st, target.objs)
  else applyObjs(st, emptyObjs(st))         // hostPath `DirectoryOrCreate`: ein fehlender Pfad wird LEER angelegt → etcd startet als neuer, leerer Cluster
  e.dirs[path] = 'live'; e.active = path
  h.reconcile(st); return true
}

// ---------- Zeitverlauf: Node-Ausfall und Eviction ----------
const NODE_GRACE = 40; const TOLERATION_S = 300
const UNREACH: Taint = { key: 'node.kubernetes.io/unreachable', effect: 'NoExecute' }
export function lifecycle(st: SimState, h: Hooks): boolean {
  let changed = false
  for (const n of st.nodes) {
    const o = nodeOps(st, n)
    if (o.downAt === undefined) continue
    if (o.bootAt !== undefined && st.t >= o.bootAt) {            // Node ist wieder da (Neustart)
      o.downAt = undefined; o.bootAt = undefined; o.run = o.kubelet; o.cfg = o.cfg || false
      if (n.notReady) { n.notReady = false; n.taints = n.taints.filter(t => !t.key.startsWith('node.kubernetes.io/unreachable')); for (const p of st.pods) if (p.node === n.name && !p.spec?.rich) p.unready = false }
      changed = true; continue
    }
    const dt = st.t - o.downAt
    if (dt >= NODE_GRACE && !n.notReady) {
      n.notReady = true
      n.taints = [...n.taints, { ...UNREACH }, { key: 'node.kubernetes.io/unreachable', effect: 'NoSchedule' }]
      for (const p of st.pods) if (p.node === n.name && !p.spec?.rich) p.unready = true
      changed = true
    }
    if (n.notReady && dt >= NODE_GRACE + TOLERATION_S) {         // tolerationSeconds=300 (DefaultTolerationSeconds) abgelaufen
      const before = st.pods.length
      st.pods = st.pods.filter(p => p.node !== n.name || p.static || p.ds || tolerates(p.spec?.tolerations, UNREACH))
      if (st.pods.length !== before) changed = true
    }
  }
  if (changed) h.reconcile(st)
  return changed
}
export function nodeDown(st: SimState, n: SNode, bootInS?: number) {
  const o = nodeOps(st, n); o.downAt = st.t; o.bootAt = bootInS ? st.t + bootInS : undefined
}
export function nodeUp(st: SimState, n: SNode) {
  const o = nodeOps(st, n); o.downAt = undefined; o.bootAt = undefined; o.run = o.kubelet
  n.notReady = false; n.taints = n.taints.filter(t => !t.key.startsWith('node.kubernetes.io/unreachable'))
  for (const p of st.pods) if (p.node === n.name && !p.spec?.rich) p.unready = false
}

// ---------- PodDisruptionBudgets ----------
const intOrPct = (v: string, total: number) => (v.endsWith('%') ? Math.ceil(total * parseInt(v) / 100) : parseInt(v))
const sel = (p: SPod, s: Record<string, string>) => Object.keys(s).length > 0 && Object.entries(s).every(([k, v]) => p.labels[k] === v)
const healthy = (p: SPod) => !p.pending && !p.status && !p.unready
export function pdbStatus(st: SimState, b: SPdb) {
  const mine = st.pods.filter(p => p.ns === b.ns && sel(p, b.selector))
  let expected = mine.length
  const owners = new Set(mine.map(p => p.owner)); if (owners.size === 1) { const rs = st.rs.find(r => r.name === [...owners][0] && r.ns === b.ns); const d = rs?.deploy ? st.deploys.find(x => x.name === rs.deploy && x.ns === b.ns) : undefined; if (d) expected = Math.max(expected, d.replicas) }
  const cur = mine.filter(healthy).length
  const desired = b.minAvailable !== undefined ? intOrPct(b.minAvailable, expected) : Math.max(0, expected - intOrPct(b.maxUnavailable ?? '0', expected))
  return { current: cur, desired, expected, allowed: Math.max(0, cur - desired), total: mine.length }
}
const pdbFor = (st: SimState, p: SPod) => st.pdbs.find(b => b.ns === p.ns && sel(p, b.selector))
export function pdbApply(st: SimState, cmd: string, doc: Record<string, unknown>, name: string, ns: string, fname: string, apiVersion: string): Result {
  if (apiVersion !== 'policy/v1') return fail(`error: resource mapping not found for name: "${name}" namespace: "${ns}" from "${fname}": no matches for kind "PodDisruptionBudget" in version "${apiVersion}"\nensure CRDs are installed first (Hinweis: policy/v1beta1 wurde in Kubernetes 1.25 entfernt – nutze policy/v1)`)
  const spec = (doc.spec ?? {}) as Record<string, unknown>
  const ml = ((spec.selector ?? {}) as Record<string, unknown>).matchLabels as Record<string, unknown> | undefined
  const min = spec.minAvailable, max = spec.maxUnavailable
  if (min !== undefined && max !== undefined) return fail(`The PodDisruptionBudget "${name}" is invalid: spec: Invalid value: minAvailable and maxUnavailable cannot be both set`)
  if (min === undefined && max === undefined) return fail(`error: error validating "${fname}": spec.minAvailable oder spec.maxUnavailable fehlt`)
  if (!ml || !Object.keys(ml).length) return fail(`error: error validating "${fname}": spec.selector.matchLabels fehlt`)
  const sl = Object.fromEntries(Object.entries(ml).map(([k, v]) => [k, String(v)]))
  const ex = st.pdbs.find(b => b.name === name && b.ns === ns)
  if (ex && cmd === 'create') return fail(`Error from server (AlreadyExists): error when creating "${fname}": poddisruptionbudgets.policy "${name}" already exists`)
  const nb: SPdb = { name, ns, selector: sl, minAvailable: min !== undefined ? String(min) : undefined, maxUnavailable: max !== undefined ? String(max) : undefined, created: st.t }
  if (ex) { Object.assign(ex, nb, { created: ex.created }); return ok(`poddisruptionbudget.policy/${name} configured`) }
  st.pdbs.push(nb); return ok(`poddisruptionbudget.policy/${name} created`)
}

// ---------- kubectl: cordon / uncordon / drain / version / pdb / Backup-YAML ----------
const nodeArgs = (rest: string[]) => rest.filter((a, i) => !a.startsWith('-') && !(i > 0 && ['--grace-period', '--timeout', '--pod-selector', '-l', '--selector'].includes(rest[i - 1])))
export function kubectlOps(st: SimState, cmd: string, rest: string[], ns: string, all: boolean, h: Hooks): Result | null {
  if (cmd === 'cordon' || cmd === 'uncordon') {
    const names = nodeArgs(rest); if (!names.length) return fail(`error: expected resource, got none (Nutzung: kubectl ${cmd} NODE)`)
    const out: string[] = []
    for (const nm of names) {
      const n = st.nodes.find(x => x.name === nm); if (!n) return fail([...out, `Error from server (NotFound): nodes "${nm}" not found`].join('\n'))
      const want = cmd === 'cordon'
      if (!!n.unschedulable === want) out.push(`node/${n.name} already ${want ? 'cordoned' : 'uncordoned'}`)
      else { n.unschedulable = want ? true : undefined; out.push(`node/${n.name} ${want ? 'cordoned' : 'uncordoned'}`) }
    }
    h.reconcile(st); return ok(out.join('\n'))
  }
  if (cmd === 'drain') return drain(st, rest, h)
  if (cmd === 'version') {
    const cp = cpNode(st); const cli = cp ? nodeOps(st, cp).kubectl : st.ops.api
    return ok(`Client Version: ${cli}\nKustomize Version: v5.0.4-0.20230601165947-6ce0bf390ce3\nServer Version: ${st.ops.api}`)
  }
  const kind = rest[0] ?? ''
  const isPdb = ['pdb', 'poddisruptionbudget', 'poddisruptionbudgets'].includes(kind)
  if (isPdb && cmd === 'get') {
    const l = st.pdbs.filter(b => all || b.ns === ns); if (!l.length) return ok(`No resources found in ${ns} namespace.`)
    return ok(h.table([[...(all ? ['NAMESPACE'] : []), 'NAME', 'MIN AVAILABLE', 'MAX UNAVAILABLE', 'ALLOWED DISRUPTIONS', 'AGE'], ...l.map(b => [...(all ? [b.ns] : []), b.name, b.minAvailable ?? 'N/A', b.maxUnavailable ?? 'N/A', String(pdbStatus(st, b).allowed), h.age(st, b.created)])]))
  }
  if (isPdb && cmd === 'describe') {
    const b = st.pdbs.find(x => x.name === rest[1] && x.ns === ns); if (!b) return fail(`Error from server (NotFound): poddisruptionbudgets.policy "${rest[1] ?? ''}" not found`)
    const s = pdbStatus(st, b)
    return ok(`Name:           ${b.name}\nNamespace:      ${b.ns}\n${b.minAvailable !== undefined ? `Min available:  ${b.minAvailable}` : `Max unavailable:  ${b.maxUnavailable}`}\nSelector:       ${Object.entries(b.selector).map(([k, v]) => `${k}=${v}`).join(',')}\nStatus:\n    Allowed disruptions:  ${s.allowed}\n    Current:              ${s.current}\n    Desired:              ${s.desired}\n    Total:                ${s.expected}`)
  }
  if (isPdb && cmd === 'delete') {
    const i = st.pdbs.findIndex(x => x.name === rest[1] && x.ns === ns); if (i < 0) return fail(`Error from server (NotFound): poddisruptionbudgets.policy "${rest[1] ?? ''}" not found`)
    st.pdbs.splice(i, 1); return ok(`poddisruptionbudget.policy "${rest[1]}" deleted`)
  }
  if (isPdb && cmd === 'create') {
    const name = rest[1]; if (!name || name.startsWith('-')) return fail('error: NAME is required')
    const s = flag(rest, 'selector'); const min = flag(rest, 'min-available'); const max = flag(rest, 'max-unavailable')
    if (!s) return fail('error: --selector is required')
    if ((min === undefined) === (max === undefined)) return fail('error: exactly one of --min-available or --max-unavailable is required')
    if (st.pdbs.some(b => b.name === name && b.ns === ns)) return fail(`Error from server (AlreadyExists): poddisruptionbudgets.policy "${name}" already exists`)
    const sl: Record<string, string> = {}; for (const p of s.split(',')) { const [k, v] = p.split('='); if (!k || v === undefined) return fail(`error: ungültiger Selector "${s}" (erwartet key=value)`); sl[k] = v }
    st.pdbs.push({ name, ns, selector: sl, minAvailable: min, maxUnavailable: max, created: st.t }); return ok(`poddisruptionbudget.policy/${name} created`)
  }
  if (cmd === 'get' && (rest.includes('yaml') || rest.includes('-oyaml') || rest.includes('-o=yaml')) && (kind === 'all' || kind.includes(',')) && !rest.slice(1).some(x => !x.startsWith('-') && x !== 'yaml')) return backupYaml(st, rest, ns, all)
  return null
}

const KINDS: Record<string, string> = { pods: 'pod', pod: 'pod', po: 'pod', deploy: 'deploy', deployment: 'deploy', deployments: 'deploy', svc: 'svc', service: 'svc', services: 'svc', rs: 'rs', replicasets: 'rs', cm: 'cm', configmap: 'cm', configmaps: 'cm', secret: 'secret', secrets: 'secret', ds: 'ds', daemonsets: 'ds', namespaces: 'ns', namespace: 'ns', ns: 'ns', pdb: 'pdb' }
/** `kubectl get all|KIND[,KIND] -A -o yaml`: knappe YAML-Liste (für die Backup-Methode „API-Server abfragen“). `all` umfasst nur Pods, Services, Deployments, ReplicaSets (und DaemonSets) – KEINE ConfigMaps/Secrets/PVCs/CRDs. */
function backupYaml(st: SimState, rest: string[], ns: string, all: boolean): Result | null {
  const what = rest[0]; if (!what || what.startsWith('-')) return null
  const kinds = what === 'all' ? ['pod', 'svc', 'deploy', 'rs', 'ds'] : what.split(',').map(k => KINDS[k])
  if (kinds.some(k => !k)) return null
  const inNs = <T extends { ns: string }>(l: T[]) => all ? l : l.filter(x => x.ns === ns)
  const items: string[] = []
  const item = (api: string, kind: string, name: string, ins: string, extra = '') => items.push(`- apiVersion: ${api}\n  kind: ${kind}\n  metadata:\n    name: ${name}\n    namespace: ${ins}\n${extra}`.trimEnd())
  for (const k of kinds) {
    if (k === 'pod') for (const p of inNs(st.pods)) item('v1', 'Pod', p.name, p.ns, `  spec:\n    containers:\n    - image: ${p.image}\n      name: ${p.image.split('/').pop()!.split(':')[0]}`)
    if (k === 'svc') for (const s of inNs(st.svcs)) item('v1', 'Service', s.name, s.ns, `  spec:\n    ports:\n    - port: ${s.port}\n    type: ${s.type}`)
    if (k === 'deploy') for (const d of inNs(st.deploys)) item('apps/v1', 'Deployment', d.name, d.ns, `  spec:\n    replicas: ${d.replicas}`)
    if (k === 'rs') for (const r of inNs(st.rs)) item('apps/v1', 'ReplicaSet', r.name, r.ns, `  spec:\n    replicas: ${r.replicas}`)
    if (k === 'ds') for (const d of inNs(st.daemonsets)) item('apps/v1', 'DaemonSet', d.name, d.ns)
    if (k === 'cm') for (const c of inNs(st.cms)) item('v1', 'ConfigMap', c.name, c.ns, `  data:\n${Object.keys(c.data).map(x => `    ${x}: ${JSON.stringify(c.data[x])}`).join('\n')}`)
    if (k === 'secret') for (const c of inNs(st.secrets)) item('v1', 'Secret', c.name, c.ns, `  type: ${c.type ?? 'Opaque'}\n  data: {…base64…}`)
    if (k === 'pdb') for (const b of inNs(st.pdbs)) item('policy/v1', 'PodDisruptionBudget', b.name, b.ns)
    if (k === 'ns') for (const n of st.namespaces) item('v1', 'Namespace', n, '').valueOf()
  }
  return ok(`apiVersion: v1\nitems:\n${items.join('\n')}\nkind: List\nmetadata:\n  resourceVersion: ""`)
}

// ---------- drain ----------
function drain(st: SimState, rest: string[], h: Hooks): Result {
  const names = nodeArgs(rest); if (!names.length) return fail('error: USAGE: drain NODE [flags]')
  const n = st.nodes.find(x => x.name === names[0]); if (!n) return fail(`Error from server (NotFound): nodes "${names[0]}" not found`)
  const ignoreDs = rest.includes('--ignore-daemonsets'); const force = rest.includes('--force'); const emptyOk = rest.includes('--delete-emptydir-data') || rest.includes('--delete-local-data')
  const timeoutS = (() => { const t = flag(rest, 'timeout'); if (!t) return 0; const m = /^(\d+)(s|m)?$/.exec(t); return m ? Number(m[1]) * (m[2] === 'm' ? 60 : 1) : 0 })()
  const out: string[] = []
  if (!n.unschedulable) { n.unschedulable = true; out.push(`node/${n.name} cordoned`) } else out.push(`node/${n.name} already cordoned`)
  const here = st.pods.filter(p => p.node === n.name && !p.static)
  const dsPods = here.filter(p => p.ds)
  const bare = here.filter(p => !p.ds && !p.owner)
  const local = here.filter(p => !p.ds && p.spec?.emptyDir && (p.owner || force))
  const problems: string[] = []
  const id = (p: SPod) => `${p.ns}/${p.name}`
  if (dsPods.length && !ignoreDs) problems.push(`cannot delete DaemonSet-managed Pods (use --ignore-daemonsets to ignore): ${dsPods.map(id).join(', ')}`)
  if (bare.length && !force) problems.push(`cannot delete Pods declare no controller (use --force to override): ${bare.map(id).join(', ')}`)
  if (local.length && !emptyOk) problems.push(`cannot delete Pods with local storage (use --delete-emptydir-data to override): ${local.map(id).join(', ')}`)
  if (problems.length) {
    out.push(`error: unable to drain node "${n.name}" due to error: ${problems.join(', ')}, continuing command...`, 'There are pending nodes to be drained:', ` ${n.name}`, ...problems)
    h.reconcile(st); return fail(out.join('\n'))                    // der Node bleibt cordoned!
  }
  if (dsPods.length) out.push(`Warning: ignoring DaemonSet-managed Pods: ${dsPods.map(id).join(', ')}`)
  if (bare.length) out.push(`Warning: deleting Pods that declare no controller: ${bare.map(id).join(', ')}`)
  const todo = here.filter(p => !p.ds)
  for (const p of todo) out.push(`evicting pod ${id(p)}`)
  let waited = 0; const warned = new Set<SPod>()
  let pending = [...todo]
  while (pending.length) {
    for (const p of [...pending]) {
      const b = p.owner || force ? pdbFor(st, p) : undefined
      if (b && pdbStatus(st, b).allowed < 1) { if (!warned.has(p)) { warned.add(p); out.push(`error when evicting pods/"${p.name}" -n "${p.ns}" (will retry after 5s): Cannot evict pod as it would violate the pod's disruption budget.`) }; continue }
      st.pods = st.pods.filter(x => x !== p); st.deletedPods++
      out.push(`pod/${p.name} evicted`); pending = pending.filter(x => x !== p); h.reconcile(st)
    }
    if (!pending.length) break
    st.t += 5; waited += 5; h.tick(st); lifecycle(st, h); h.reconcile(st)
    if (timeoutS && waited >= timeoutS) { out.push(`error: global timeout reached: ${timeoutS}s`); return fail(out.join('\n')) }
    if (waited >= 120) { out.push(`(Simulator: Der Befehl würde endlos weiter versuchen – im Terminal bricht man mit Strg+C ab. Der Node bleibt cordoned; ${pending.length} Pod(s) sind durch ein PodDisruptionBudget blockiert.)`); return fail(out.join('\n')) }
  }
  out.push(`node/${n.name} drained`); h.reconcile(st); return ok(out.join('\n'))
}

// ---------- Node-Shell: apt, kubeadm, systemctl, etcdctl ----------
const NODE_CMDS = ['kubeadm', 'etcdctl', 'etcdutl', 'apt-get', 'apt', 'apt-mark', 'apt-cache', 'systemctl', 'reboot', 'shutdown', 'export']
export const needsNode = (a0: string) => NODE_CMDS.includes(a0) && a0 !== 'export'
const pkgVer = (spec: string | undefined, avail: string[]): { ver?: string; bad?: string } => {
  if (!spec) return { ver: avail[avail.length - 1] }
  const m = /^(\d+\.\d+\.\d+)-(1\.1|\*)$/.exec(spec)
  return m && avail.includes(m[1]) ? { ver: m[1] } : { bad: spec }
}
export function hostOps(st: SimState, n: SNode, line0: string, args0: string[], h: Hooks): Result | null {
  let args = args0; let env: Record<string, string> = {}
  while (args.length && /^[A-Z_]+=\S*$/.test(args[0])) { const [k, ...v] = args[0].split('='); env[k] = v.join('='); args = args.slice(1) }
  const a0 = args[0]; if (!a0) return null
  const o = nodeOps(st, n); const isCp = n.role === 'control-plane'
  if (a0 === 'export') return ok('')
  // --- apt ---
  if (a0 === 'apt-mark' && (args[1] === 'hold' || args[1] === 'unhold')) {
    const pk = args.slice(2).filter(a => !a.startsWith('-')); if (!pk.length) return fail('E: No packages specified')
    for (const p of pk) if (!['kubeadm', 'kubelet', 'kubectl'].includes(p)) return fail(`E: Unable to locate package ${p}`)
    o.held = args[1] === 'hold'
    return ok(pk.map(p => (args[1] === 'hold' ? `${p} set on hold.` : `Canceled hold on ${p}.`)).join('\n'))
  }
  if (a0 === 'apt-get' && args[1] === 'update') return ok('Hit:1 http://archive.ubuntu.com/ubuntu jammy InRelease\nGet:2 https://pkgs.k8s.io/core:/stable:/v1.30/deb  InRelease [1,186 B]\nReading package lists... Done')
  if (a0 === 'apt-cache' && args[1] === 'madison') {
    const p = args[2]; if (!['kubeadm', 'kubelet', 'kubectl'].includes(p)) return fail(`E: No packages found`)
    const vs = [...new Set([...st.ops.avail, o[p as 'kubeadm'].slice(1)])].sort((a, b) => cmpV(b, a))
    return ok(vs.map(v => `${p.padStart(7)} | ${v}-1.1 | https://pkgs.k8s.io/core:/stable:/v1.${minorOf(v)}/deb  Packages`).join('\n'))
  }
  if ((a0 === 'apt-get' || a0 === 'apt') && args[1] === 'upgrade') {
    if (args.slice(2).some(a => !a.startsWith('-'))) return fail('E: `apt-get upgrade` nimmt keine Paket=Version-Angabe an – es aktualisiert ALLE Pakete (und kann kubelet/kubeadm ungewollt anheben). Zum gezielten Installieren einer Version: `apt-get install -y kubeadm=1.30.0-1.1` (vorher `apt-mark unhold`).')
    return ok('Reading package lists... Done\n0 upgraded, 0 newly installed, 0 to remove and 0 not upgraded.')
  }
  if ((a0 === 'apt-get' || a0 === 'apt') && args[1] === 'install') {
    const specs = args.slice(2).filter(a => !a.startsWith('-')); if (!specs.length) return fail('E: No packages specified')
    const allow = args.includes('--allow-change-held-packages'); const out: string[] = ['Reading package lists... Done']
    const plan: [string, string][] = []
    for (const s of specs) {
      const [p, v] = s.split('=')
      if (!['kubeadm', 'kubelet', 'kubectl'].includes(p)) return fail(`E: Unable to locate package ${p}`)
      const r = pkgVer(v, st.ops.avail); if (r.bad) return fail(`E: Version '${r.bad}' for '${p}' was not found${/-00$/.test(r.bad) ? "\n(Hinweis: Das Suffix -00 stammt aus dem alten, eingefrorenen Repository apt.kubernetes.io. Das aktuelle pkgs.k8s.io nutzt -1.1 – `apt-cache madison kubeadm` zeigt die gültigen Versionen.)" : ''}`)
      plan.push([p, r.ver ?? st.ops.api.slice(1)])
    }
    if (o.held && !allow && plan.some(([p, v]) => v !== o[p as 'kubeadm'].slice(1))) return fail('E: Held packages were changed and -y was used without --allow-change-held-packages.')
    for (const [p, v] of plan) { o[p as 'kubeadm'] = 'v' + v; out.push(`Setting up ${p} (${v}-1.1) ...`) }
    return ok(out.join('\n'))
  }
  // --- systemctl / reboot ---
  if (a0 === 'systemctl' && args[1] === 'daemon-reload') return ok('')
  if (a0 === 'systemctl' && args[1] === 'restart' && args[2] === 'kubelet') {
    o.run = o.kubelet; if (o.downAt !== undefined && o.bootAt === undefined) nodeUp(st, n)
    h.reconcile(st); return ok('')
  }
  if (a0 === 'systemctl' && args[1] === 'stop' && args[2] === 'kubelet') { nodeDown(st, n); return ok('') }
  if (a0 === 'systemctl' && args[1] === 'start' && args[2] === 'kubelet') { if (o.downAt !== undefined) nodeUp(st, n); h.reconcile(st); return ok('') }
  if (a0 === 'reboot' || (a0 === 'shutdown' && args.includes('-r'))) { nodeDown(st, n, 60); st.host = undefined; return ok(`Connection to ${n.name} closed by remote host.\n(Simulator: Der Node ist etwa 60 s offline und startet dann mit seinen Paketen neu.)`) }
  if (a0 === 'shutdown') { nodeDown(st, n); st.host = undefined; return ok(`Connection to ${n.name} closed by remote host.\n(Simulator: Der Node ist ausgeschaltet – er bleibt weg, bis du ihn wieder einschaltest: im Labor mit \`ssh ${n.name}\` und \`systemctl start kubelet\`.)`) }
  // --- kubeadm ---
  if (a0 === 'kubeadm') return kubeadm(st, n, o, args.slice(1), isCp)
  // --- etcd ---
  if (a0 === 'etcdctl' || a0 === 'etcdutl') return etcd(st, n, args, env, isCp, h)
  return null
}

function kubeadm(st: SimState, n: SNode, o: NodeOps, a: string[], isCp: boolean): Result {
  if (a[0] === 'version') {
    const v = o.kubeadm
    return ok(a.includes('short') || a.join(' ').includes('-o short') ? v : `kubeadm version: &version.Info{Major:"1", Minor:"${minorOf(v)}", GitVersion:"${v}", GitTreeState:"clean", GoVersion:"go1.22.2", Compiler:"gc", Platform:"linux/amd64"}`)
  }
  if (a[0] !== 'upgrade') return fail(`Dieser kubeadm-Befehl ist im Labor nicht verfügbar (verfügbar: version, upgrade plan|apply|node).`)
  const sub = a[1]; const api = st.ops.api
  if (sub === 'plan') {
    if (!isCp) return fail('[upgrade/config] FATAL: kubeadm upgrade plan muss auf einem Control-Plane-Node laufen (hier: Worker). Mit `exit` zurück und `ssh` auf den Control-Plane-Node.')
    const target = o.kubeadm
    const head = '[preflight] Running pre-flight checks.\n[upgrade/config] Reading configuration from the cluster...\n[upgrade] Running cluster health checks'
    if (cmpV(target, api) <= 0) return ok(`${head}\n[upgrade/versions] Cluster version: ${api}\n[upgrade/versions] kubeadm version: ${target}\n\nAwesome, you're up-to-date! Enjoy!\n\n(Hinweis: kubeadm hat dieselbe Version wie die Control Plane. Für ein Upgrade zuerst das Paket kubeadm auf die Zielversion bringen.)`)
    const rows = st.nodes.map(x => ['kubelet', x.name, nodeOps(st, x).run, target])
    const w = (cols: string[][]) => { const wd = cols[0].map((_, i) => Math.max(...cols.map(r => r[i].length))); return cols.map(r => r.map((c, i) => c.padEnd(wd[i] + 3)).join('').trimEnd()).join('\n') }
    return ok(`${head}\n[upgrade/versions] Cluster version: ${api}\n[upgrade/versions] kubeadm version: ${target}\n\nComponents that must be upgraded manually after you have upgraded the control plane with 'kubeadm upgrade apply':\n${w([['COMPONENT', 'NODE', 'CURRENT', 'TARGET'], ...rows])}\n\nUpgrade to the latest stable version:\n\n${w([['COMPONENT', 'CURRENT', 'TARGET'], ['kube-apiserver', api, target], ['kube-controller-manager', api, target], ['kube-scheduler', api, target], ['kube-proxy', api, target], ['CoreDNS', 'v1.10.1', 'v1.11.1'], ['etcd', '3.5.10-0', '3.5.12-0']])}\n\nYou can now apply the upgrade by executing the following command:\n\n\tkubeadm upgrade apply ${target}\n\n_____________________________________________________________________`)
  }
  if (sub === 'apply') {
    if (!isCp) return fail('[upgrade/config] FATAL: kubeadm upgrade apply läuft nur auf dem ersten Control-Plane-Node – auf Workern nutzt man `kubeadm upgrade node`.')
    const t = a.find((x, i) => i > 1 && /^v?\d+\.\d+\.\d+$/.test(x)); if (!t) return fail('[upgrade/version] FATAL: the version argument is required: kubeadm upgrade apply v1.x.y')
    const target = vv(t)
    if (cmpV(target, o.kubeadm) > 0) return fail(`[upgrade/version] FATAL: the --version argument is invalid due to these errors:\n\t- Specified version to upgrade to "${target}" is higher than the kubeadm version "${o.kubeadm}". Upgrade kubeadm first!\n\nCan be bypassed if you pass the --force flag`)
    if (minorOf(target) > minorOf(api) + 1) return fail(`[upgrade/version] FATAL: the --version argument is invalid due to these errors:\n\t- Specified version to upgrade to "${target}" is at least one minor release higher than the kubeadm minor release (${minorOf(api)} != ${minorOf(target)}). Such an upgrade is not supported`)
    if (cmpV(target, api) < 0) return fail(`[upgrade/version] FATAL: the --version argument is invalid due to these errors:\n\t- Specified version to upgrade to "${target}" is lower than the cluster version "${api}". Downgrades are not supported`)
    st.ops.api = target; o.cfg = true
    return ok(`[preflight] Running pre-flight checks.\n[upgrade/version] You have chosen to change the cluster version to "${target}"\n[upgrade/prepull] Pulling images required for setting up a Kubernetes cluster\n[upgrade/apply] Upgrading your Static Pod-hosted control plane to version "${target}" (timeout: 5m0s)...\n[upgrade/staticpods] Renewing certificates, upgrading kube-apiserver, kube-controller-manager, kube-scheduler (etcd bei Bedarf)\n[addons] Applied essential addon: CoreDNS\n[addons] Applied essential addon: kube-proxy\n\n[upgrade/successful] SUCCESS! Your cluster was upgraded to "${target}". Enjoy!\n\n[upgrade/kubelet] Now that your control plane is upgraded, please proceed with upgrading your kubelets if you haven't already done so.`)
  }
  if (sub === 'node') {
    if (a[2] === 'config' || hasFlag(a, '--kubelet-version')) return fail('Error: unknown command "config" for "kubeadm upgrade node"\nRun \'kubeadm upgrade node --help\' for usage.\n(Hinweis: `kubeadm upgrade node config --kubelet-version` stammt aus alten Releases (≈1.12) und existiert nicht mehr – heute genügt `kubeadm upgrade node`.)')
    if (minorOf(o.kubeadm) < minorOf(api)) return fail(`[upgrade] FATAL: this version of kubeadm (${o.kubeadm}) is older than the cluster version (${api}). Upgrade the kubeadm package first.`)
    if (minorOf(o.kubeadm) > minorOf(api)) return fail(`[upgrade] FATAL: the control plane is still at ${api}. Run \`kubeadm upgrade apply ${o.kubeadm}\` on the first control plane node first.`)
    o.cfg = true
    return ok(`[upgrade] Reading configuration from the cluster...\n[preflight] Running pre-flight checks\n[upgrade] Upgrading your Static Pod-hosted control plane instance to version "${o.kubeadm}"...`.replace(/\[upgrade\] Upgrading your Static Pod-hosted control plane instance[^\n]*/, isCp ? `[upgrade] Upgrading your Static Pod-hosted control plane instance to version "${o.kubeadm}"...` : '[upgrade] Skipping phase. Not a control plane node.') + `\n[upgrade] The configuration for this node was successfully updated!\n[upgrade] Now you should go ahead and upgrade the kubelet package using your package manager.`)
  }
  return fail('Unbekannter kubeadm-upgrade-Befehl (verfügbar: plan, apply, node).')
}

// ---------- etcdctl / etcdutl ----------
const CA = '/etc/kubernetes/pki/etcd/ca.crt'
const CERTS = ['/etc/kubernetes/pki/etcd/server.crt', '/etc/kubernetes/pki/etcd/healthcheck-client.crt', '/etc/kubernetes/pki/apiserver-etcd-client.crt']
const KEYS = ['/etc/kubernetes/pki/etcd/server.key', '/etc/kubernetes/pki/etcd/healthcheck-client.key', '/etc/kubernetes/pki/apiserver-etcd-client.key']
const PKI_FILES = new Set([CA, ...CERTS, ...KEYS])
function etcd(st: SimState, n: SNode, args: string[], env: Record<string, string>, isCp: boolean, h: Hooks): Result {
  const tool = args[0]
  if (!isCp) return fail(`${tool}: command not found (etcd läuft nur auf dem Control-Plane-Node)`)
  if (!st.ops.etcd.modelled) return fail(`${tool}: In diesem Labor läuft kein etcd-Static-Pod.`)
  if (env.ETCDCTL_API && env.ETCDCTL_API !== '3') return fail('Error: etcdctl im v2-Modus kennt „snapshot“ nicht – setze ETCDCTL_API=3 (ab etcdctl 3.4 ist v3 der Standard).')
  const sub = args[1]; const rest = args.slice(2)
  const pos = rest.filter((a, i) => !a.startsWith('-') && !['--endpoints', '--cacert', '--cert', '--key', '--data-dir', '-w', '--write-out', '--limit'].includes(rest[i - 1] ?? ''))
  const dep = tool === 'etcdctl' && (sub === 'snapshot') && (rest[0] === 'status' || rest[0] === 'restore') ? `Deprecated: Use \`etcdutl snapshot ${rest[0]}\` instead.\n` : ''
  const e = st.ops.etcd
  const tls = (): Result | null => {
    const ep = flag(args, 'endpoints') ?? 'https://127.0.0.1:2379'
    if (!/^https?:\/\//.test(ep) && !/^\d+\.\d+\.\d+\.\d+:\d+$/.test(ep) && !/^localhost:\d+$/.test(ep)) return fail(`Error: unknown scheme in endpoint "${ep}"`)
    if (ep.startsWith('http://') || !ep.startsWith('https://') && !/^(127\.0\.0\.1|192\.168\.49\.\d+|localhost):2379$/.test(ep)) return fail('{"level":"warn","msg":"retrying of unary invoker failed","error":"rpc error: code = DeadlineExceeded desc = context deadline exceeded"}\nError: context deadline exceeded\n(Hinweis: etcd lauscht per HTTPS auf 127.0.0.1:2379 – mit http:// oder dem falschen Port gibt es keine Antwort.)')
    const ca = flag(args, 'cacert'), ce = flag(args, 'cert'), ke = flag(args, 'key')
    if (!ca && !ce && !ke) return fail('{"level":"warn","msg":"retrying of unary invoker failed","error":"rpc error: code = DeadlineExceeded desc = latest balancer error: connection error: desc = \\"transport: authentication handshake failed: tls: failed to verify certificate: x509: certificate signed by unknown authority\\""}\nError: context deadline exceeded\n(Hinweis: etcd ist TLS-geschützt mit Client-Zertifikat-Pflicht – setze --cacert, --cert und --key.)')
    for (const [f, v] of [['cacert', ca], ['cert', ce], ['key', ke]] as const) {
      if (!v) return fail(`Error: --${f} fehlt – für den TLS-geschützten etcd sind --cacert, --cert und --key alle drei Pflicht.`)
      if (!PKI_FILES.has(v)) return fail(`Error: open ${v}: no such file or directory\n(Hinweis: bei kubeadm liegen die etcd-Zertifikate unter /etc/kubernetes/pki/etcd/ – ca.crt, server.crt/.key bzw. healthcheck-client.crt/.key. Pfade aus \`cat /etc/kubernetes/manifests/etcd.yaml\` ablesen.)`)
    }
    if (ca !== CA) return fail(`Error: --cacert ${ca} ist nicht die CA des etcd (${CA}) – Zertifikatsprüfung scheitert.`)
    if (!CERTS.includes(flag(args, 'cert')!) || !KEYS.includes(flag(args, 'key')!)) return fail('Error: --cert und --key müssen zusammengehören (z. B. server.crt + server.key).')
    if (CERTS.indexOf(flag(args, 'cert')!) !== KEYS.indexOf(flag(args, 'key')!)) return fail('Error: tls: private key does not match public key (--cert und --key gehören nicht zusammen).')
    return null
  }
  if (sub === 'snapshot') {
    const act = rest[0]
    if (act === 'save') {
      const path = pos[1]; if (!path) return fail('Error: snapshot save braucht einen Dateinamen: etcdctl snapshot save snapshot.db …')
      if (tool === 'etcdutl') return fail('etcdutl kann nur mit Dateien arbeiten (status/restore) – `snapshot save` spricht mit dem laufenden etcd und gehört zu etcdctl.')
      const bad = tls(); if (bad) return bad
      const s = snapOf(st); e.dirs['@snap:' + path] = s
      st.files[path] = { text: `<etcd-snapshot rev=${s.rev} keys=${s.keys} hash=${s.hash}>`, kind: 'Object' }
      return ok(`{"level":"info","msg":"created temporary db file","path":"${path}.part"}\n{"level":"info","msg":"saved","path":"${path}"}\nSnapshot saved at ${path}`)
    }
    if (act === 'status') {
      const path = pos[1]; const s = path ? e.dirs['@snap:' + path] : undefined
      if (!path || !s || s === 'live') return fail(`Error: open ${path ?? ''}: no such file or directory`)
      const tbl = h.table([['HASH', 'REVISION', 'TOTAL KEYS', 'TOTAL SIZE'], [s.hash, String(s.rev), String(s.keys), `${(s.keys * 4.6 / 1024).toFixed(1)} MB`]])
      const w = flag(args, 'write-out') ?? flag(args, 'w') ?? (args.includes('-w') ? args[args.indexOf('-w') + 1] : '')
      return ok(`${dep}${w === 'table' ? tbl.split('\n').map((l, i, all) => (i === 0 ? '+----------+----------+------------+------------+\n| ' + l.trim().split(/\s{2,}/).join(' | ') + ' |\n+----------+----------+------------+------------+' : '| ' + l.trim().split(/\s{2,}/).join(' | ') + ' |' + (i === all.length - 1 ? '\n+----------+----------+------------+------------+' : ''))).join('\n') : `${s.hash}, ${s.rev}, ${s.keys}, ${(s.keys * 4.6 / 1024).toFixed(1)} MB`}`)
    }
    if (act === 'restore') {
      const path = pos[1]; const dir = flag(args, 'data-dir')
      const s = path ? e.dirs['@snap:' + path] : undefined
      if (!path || !s || s === 'live') return fail(`Error: open ${path ?? ''}: no such file or directory`)
      if (!dir) return fail(`Error: --data-dir fehlt: Der Restore legt immer ein NEUES Datenverzeichnis an (z. B. --data-dir /var/lib/etcd-from-backup).`)
      if (e.dirs[dir]) return fail(`Error: data-dir "${dir}" exists (ein Restore überschreibt kein bestehendes Verzeichnis – wähle einen neuen Pfad)`)
      e.dirs[dir] = s
      return ok(`${dep}{"level":"info","msg":"restoring snapshot","path":"${path}","wal-dir":"${dir}/member/wal","data-dir":"${dir}","snap-dir":"${dir}/member/snap"}\n{"level":"info","msg":"restored snapshot","path":"${path}","wal-dir":"${dir}/member/wal","data-dir":"${dir}","snap-dir":"${dir}/member/snap"}\n(Das Verzeichnis ist angelegt – etcd nutzt es erst, wenn das Static-Pod-Manifest darauf zeigt.)`)
    }
    return fail('Error: unbekannter snapshot-Befehl (save | status | restore). Optionen: `etcdctl snapshot save -h`.')
  }
  if (tool === 'etcdutl') return fail('Dieser etcdutl-Befehl ist im Labor nicht verfügbar (snapshot status|restore).')
  const bad = tls(); if (bad && sub !== 'version') return bad
  if (sub === 'version') return ok('etcdctl version: 3.5.12\nAPI version: 3.5')
  if (sub === 'member' && rest[0] === 'list') return ok(`8e9e05c52164694d, started, ${n.name}, https://${n.ip}:2380, https://${n.ip}:2379, false`)
  if (sub === 'endpoint' && (rest[0] === 'health' || rest[0] === 'status')) {
    const ep = flag(args, 'endpoints') ?? 'https://127.0.0.1:2379'
    return ok(rest[0] === 'health' ? `${ep} is healthy: successfully committed proposal: took = 2.1ms` : h.table([['ENDPOINT', 'ID', 'VERSION', 'DB SIZE', 'IS LEADER', 'RAFT TERM', 'RAFT INDEX'], [ep, '8e9e05c52164694d', '3.5.12', '4.6 MB', 'true', '2', String(e.rev)]]))
  }
  if (sub === 'get') {
    const key = pos[0]; if (!key) return fail('Error: etcdctl get braucht einen Schlüssel (z. B. /registry/ --prefix --keys-only)')
    const keys = etcdKeys(st).filter(k => (rest.includes('--prefix') ? k.startsWith(key) : k === key))
    if (!keys.length) return ok('')
    if (rest.includes('--keys-only')) return ok(keys.join('\n\n'))
    return ok(keys.map(k => `${k}\n<binär: protobuf-kodiertes Objekt – Secrets liegen hier ohne Encryption at Rest im Klartext (base64)>`).join('\n'))
  }
  return fail('Dieser etcdctl-Befehl ist im Labor nicht verfügbar (snapshot, member list, endpoint health|status, get, version).')
}
function etcdKeys(st: SimState): string[] {
  const k: string[] = []
  for (const x of st.namespaces) k.push(`/registry/namespaces/${x}`)
  for (const x of st.nodes) k.push(`/registry/minions/${x.name}`)
  for (const x of st.deploys) k.push(`/registry/deployments/${x.ns}/${x.name}`)
  for (const x of st.rs) k.push(`/registry/replicasets/${x.ns}/${x.name}`)
  for (const x of st.pods) k.push(`/registry/pods/${x.ns}/${x.name}`)
  for (const x of st.svcs) k.push(`/registry/services/specs/${x.ns}/${x.name}`)
  for (const x of st.cms) k.push(`/registry/configmaps/${x.ns}/${x.name}`)
  for (const x of st.secrets) k.push(`/registry/secrets/${x.ns}/${x.name}`)
  for (const x of st.daemonsets) k.push(`/registry/daemonsets/${x.ns}/${x.name}`)
  return k.sort()
}

// ---------- Ziele ----------
export function opsGoal(st: SimState, g: LabGoal): boolean | undefined {
  switch (g.t) {
    case 'node': {
      const n = st.nodes.find(x => x.name === g.name); if (!n) return false; const o = nodeOps(st, n)
      return (g.ver === undefined || o.run === vv(g.ver)) && (g.unschedulable === undefined || !!n.unschedulable === g.unschedulable) && (g.ready === undefined || !n.notReady === g.ready) && (g.cfg === undefined || o.cfg === g.cfg) && (g.kubeadm === undefined || o.kubeadm === vv(g.kubeadm)) && (g.pkgKubelet === undefined || o.kubelet === vv(g.pkgKubelet))
    }
    case 'api': return st.ops.api === vv(g.ver)
    case 'nodePods': { const c = st.pods.filter(p => p.node === g.node && !p.ds && !p.static).length; return (g.min === undefined || c >= g.min) && (g.max === undefined || c <= g.max) }
    case 'file': { const f = st.files[g.path]; return !!f && (g.re === undefined || new RegExp(g.re).test(f.text)) }
    case 'etcd': return (g.active === undefined || st.ops.etcd.active === g.active)
    case 'pdb': { const b = st.pdbs.find(x => x.name === g.name && x.ns === (g.ns ?? 'default')); return !!b && (g.min === undefined || b.minAvailable === g.min) && (g.max === undefined || b.maxUnavailable === g.max) }
    default: return undefined
  }
}
export { taintStr }

// ---------- Version-Skew-Richtlinie (Kubernetes ≥ 1.28; kubelet früher n-2) ----------
export const SKEW: Record<string, { older: number; newer: number }> = {
  'kube-apiserver (weitere HA-Instanz)': { older: 1, newer: 0 },
  'kube-controller-manager': { older: 1, newer: 0 },
  'kube-scheduler': { older: 1, newer: 0 },
  kubelet: { older: 3, newer: 0 },
  'kube-proxy': { older: 3, newer: 0 },
  kubectl: { older: 1, newer: 1 },
}
/** Erlaubter Minor-Bereich einer Komponente für einen kube-apiserver in Minor `api`. */
export const skewRange = (component: string, api: number): [number, number] => [api - SKEW[component].older, api + SKEW[component].newer]
export const skewOk = (component: string, api: number, minor: number) => { const [a, b] = skewRange(component, api); return minor >= a && minor <= b }
