/**
 * Kleiner, deterministischer kubectl-Simulator für Labor-Aufgaben.
 * Bildet das *Verhalten* nach (Deployment → ReplicaSet → Pods, Selbstheilung, Label-Selektion, Services/Endpoints,
 * Namespaces, ResourceQuota), keinen echten Cluster. Unterstützt nur die Befehle, die im Spiel gelehrt werden.
 */
import type { LabGoal, LabSeed } from './types'

export interface SPod { name: string; ns: string; owner: string | null; node: string; image: string; labels: Record<string, string>; ip: string; created: number; restarts: number }
export interface SRs { name: string; ns: string; deploy: string | null; image: string; replicas: number; selector: Record<string, string>; labels: Record<string, string>; created: number }
export interface SDeploy { name: string; ns: string; image: string; container: string; replicas: number; labels: Record<string, string>; created: number; /** Last-applied-configuration (nur gesetzt durch apply bzw. create --save-config) */ applied?: { image: string; replicas?: number } }
export interface SSvc { name: string; ns: string; type: 'ClusterIP' | 'NodePort' | 'LoadBalancer'; port: number; targetPort: number; nodePort?: number; selector: Record<string, string>; clusterIP: string; created: number }
export interface SQuota { name: string; ns: string; pods: number }
export interface SimState {
  t: number; seq: number; curlSeq: number
  ctxNs: string; namespaces: string[]
  nodes: { name: string; role: string; ip: string }[]
  deploys: SDeploy[]; rs: SRs[]; pods: SPod[]; svcs: SSvc[]; quotas: SQuota[]
  deletedPods: number; peak: Record<string, number>; history: string[]; curlOk: string[]
  files: NonNullable<LabSeed['files']>
}

const ALNUM = 'bcdfghjklmnpqrstvwxz2456789'
function hashStr(s: string, len: number, salt = 0): string {
  let h = 2166136261 ^ salt
  let out = ''
  for (let i = 0; i < len; i++) { for (const c of s + i) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; out += ALNUM[h % ALNUM.length] }
  return out
}
/** Liest die wenigen Felder, die der Simulator kennt, aus dem Manifest-Text (Fallback: vorgegebene Felder). */
function parseFile(f: NonNullable<LabSeed['files']>[string]): { name: string; image: string; replicas: number | undefined } {
  const t = f.text ?? ''
  const name = /^\s{2}name:\s*(\S+)/m.exec(t)?.[1] ?? f.name ?? 'unnamed'
  const image = /image:\s*(\S+)/.exec(t)?.[1] ?? f.image ?? 'nginx'
  const r = /^\s*replicas:\s*(\d+)/m.exec(t)
  return { name, image, replicas: r ? Number(r[1]) : (t.includes('replicas') ? undefined : f.replicas) }
}
const baseName = (img: string) => img.split('/').pop()!.split(':')[0]
const SYS_NS = ['default', 'kube-node-lease', 'kube-public', 'kube-system']

export function newSim(seed: LabSeed = {}): SimState {
  const st: SimState = {
    t: 0, seq: 0, curlSeq: 0, ctxNs: seed.ctxNs ?? 'default', namespaces: [...SYS_NS, ...(seed.namespaces ?? [])],
    nodes: [{ name: 'minikube', role: 'control-plane', ip: '192.168.49.2' }, { name: 'minikube-m02', role: '<none>', ip: '192.168.49.3' }],
    deploys: [], rs: [], pods: [], svcs: [], quotas: [], deletedPods: 0, peak: {}, history: [], curlOk: [], files: seed.files ?? {},
  }
  for (const q of seed.quotas ?? []) st.quotas.push({ ...q })
  for (const d of seed.deployments ?? []) { const ns = d.ns ?? 'default'; if (!st.namespaces.includes(ns)) st.namespaces.push(ns); st.deploys.push({ name: d.name, ns, image: d.image, container: baseName(d.image), replicas: d.replicas, labels: d.labels ?? { app: d.name }, created: 0 }) }
  for (const p of seed.barePods ?? []) { const ns = p.ns ?? 'default'; st.pods.push({ name: p.name, ns, owner: null, node: pickNode(st), image: p.image, labels: p.labels ?? { run: p.name }, ip: ip(st), created: 0, restarts: 0 }) }
  for (const s of seed.services ?? []) st.svcs.push({ name: s.name, ns: s.ns ?? 'default', type: s.type ?? 'ClusterIP', port: s.port, targetPort: s.targetPort ?? s.port, nodePort: s.type && s.type !== 'ClusterIP' ? s.nodePort ?? 30000 + (st.svcs.length * 7) % 2000 : undefined, selector: s.selector, clusterIP: clusterIp(st), created: 0 })
  reconcile(st); st.deletedPods = 0; st.history = []
  return st
}
const ip = (st: SimState) => `10.244.${1 + (st.seq % 2)}.${2 + st.seq++ % 200}`
const clusterIp = (st: SimState) => `10.96.${10 + st.svcs.length}.${20 + st.svcs.length * 13 % 200}`
function pickNode(st: SimState) {
  const workers = st.nodes.filter(n => n.role !== 'control-plane').map(n => n.name)
  const cnt = (n: string) => st.pods.filter(p => p.node === n).length
  return workers.sort((a, b) => cnt(a) - cnt(b))[0] ?? 'minikube'
}
const matches = (labels: Record<string, string>, sel: Record<string, string>) => Object.keys(sel).length > 0 && Object.entries(sel).every(([k, v]) => labels[k] === v)
const rsName = (d: SDeploy) => `${d.name}-${hashStr(d.name + d.image, 10)}`
const rsOf = (st: SimState, p: SPod) => st.rs.find(r => r.name === p.owner && r.ns === p.ns)
const podsOfDeploy = (st: SimState, d: SDeploy) => st.pods.filter(p => p.ns === d.ns && rsOf(st, p)?.deploy === d.name)
export const endpointsOf = (st: SimState, s: SSvc) => st.pods.filter(p => p.ns === s.ns && matches(p.labels, s.selector))

/** Controller-Schleife: bringt Ist- an Soll-Zustand heran (Deployment-, ReplicaSet-Controller) */
export function reconcile(st: SimState) {
  for (const d of st.deploys) {
    const name = rsName(d)
    let cur = st.rs.find(r => r.name === name && r.ns === d.ns)
    if (!cur) { cur = { name, ns: d.ns, deploy: d.name, image: d.image, replicas: d.replicas, selector: { ...d.labels }, labels: { ...d.labels }, created: st.t }; st.rs.push(cur) }
    for (const r of st.rs.filter(r => r.deploy === d.name && r.ns === d.ns)) r.replicas = r.name === name ? d.replicas : 0
    st.peak[d.name] = Math.max(st.peak[d.name] ?? 0, d.replicas)
  }
  st.rs = st.rs.filter(r => !r.deploy || st.deploys.some(d => d.name === r.deploy && d.ns === r.ns))
  for (const r of st.rs) {
    for (const p of st.pods) {
      if (p.ns !== r.ns) continue
      if (p.owner === r.name && !matches(p.labels, r.selector)) p.owner = null
      else if (p.owner === null && matches(p.labels, r.selector)) p.owner = r.name
    }
    let mine = st.pods.filter(p => p.ns === r.ns && p.owner === r.name)
    while (mine.length > r.replicas) { const victim = mine.sort((a, b) => b.created - a.created)[0]; st.pods = st.pods.filter(p => p !== victim); mine = mine.filter(p => p !== victim) }
    const quota = st.quotas.filter(q => q.ns === r.ns).reduce((m, q) => Math.min(m, q.pods), Infinity)
    while (mine.length < r.replicas) {
      if (st.pods.filter(p => p.ns === r.ns).length >= quota) break          // ResourceQuota: „forbidden: exceeded quota“
      const p: SPod = { name: `${r.name}-${hashStr(String(st.seq), 5, st.seq)}`, ns: r.ns, owner: r.name, node: pickNode(st), image: r.image, labels: { ...r.labels }, ip: ip(st), created: st.t, restarts: 0 }
      st.seq++; st.pods.push(p); mine.push(p)
    }
  }
  st.pods = st.pods.filter(p => !p.owner || st.rs.some(r => r.name === p.owner && r.ns === p.ns))
}

function age(st: SimState, created: number) { const s = Math.max(1, st.t - created); return s < 120 ? `${s}s` : `${Math.floor(s / 60)}m` }
function table(rows: string[][]) {
  const w = rows[0].map((_, i) => Math.max(...rows.map(r => r[i].length)))
  return rows.map(r => r.map((c, i) => c.padEnd(w[i] + 3)).join('').trimEnd()).join('\n')
}
const SYSTEM = ['coredns-5dd5756b68-x7k2p', 'etcd-minikube', 'kube-apiserver-minikube', 'kube-controller-manager-minikube', 'kube-proxy-8qzvt', 'kube-scheduler-minikube', 'storage-provisioner']
const lbl = (l: Record<string, string>) => Object.entries(l).map(([k, v]) => `${k}=${v}`).join(',')

function parseSelector(args: string[]): Record<string, string> | null {
  const i = args.findIndex(a => a === '-l' || a === '--selector' || a.startsWith('--selector=') || a.startsWith('-l='))
  if (i < 0) return null
  const v = args[i].includes('=') && (args[i].startsWith('--selector=') || args[i].startsWith('-l=')) ? args[i].split('=').slice(1).join('=') : args[i + 1]
  const sel: Record<string, string> = {}
  for (const part of (v ?? '').split(',')) { const [k, val] = part.split('='); if (k && val !== undefined) sel[k] = val }
  return sel
}
const flagVal = (args: string[], name: string) => {
  const i = args.findIndex(a => a === `--${name}` || a.startsWith(`--${name}=`))
  if (i < 0) return undefined
  return args[i].includes('=') ? args[i].split('=').slice(1).join('=') : args[i + 1]
}
const kindOf = (s: string) => (s ?? '').replace(/\/.*$/, '').replace(/s$/, '')

export interface Result { out: string; err?: boolean }

export function run(st: SimState, raw: string): Result {
  st.t += 9
  const line = raw.trim().replace(/^\$\s*/, '')
  st.history.push(line)
  if (!line) return { out: '' }
  const args = line.split(/\s+/)
  if (args[0] === 'minikube') {
    if (args[1] === 'status') return { out: st.nodes.map(n => `${n.name}\ntype: ${n.role === 'control-plane' ? 'Control Plane\nhost: Running\nkubelet: Running\napiserver: Running\nkubeconfig: Configured' : 'Worker\nhost: Running\nkubelet: Running'}\n`).join('\n') }
    if (args[1] === 'start') return { out: '😄  minikube v1.x auf Linux\n✨  Docker-Treiber wird verwendet\n🏄  Fertig! kubectl ist jetzt für "minikube" konfiguriert' }
    if (args[1] === 'ip') return { out: st.nodes[0].ip }
    if (args[1] === 'tunnel') return { out: '✅  Tunnel erfolgreich gestartet – LoadBalancer-Services erhalten nun eine EXTERNAL-IP (minikube-Eigenheit; in der Cloud übernimmt das der Cloud Controller).' }
    return { out: 'Dieser minikube-Befehl ist im Simulator nicht verfügbar.', err: true }
  }
  if (args[0] === 'cat' && args[1]) { const f = st.files[args[1]]; return f ? { out: f.text } : { out: `cat: ${args[1]}: No such file or directory`, err: true } }
  if (args[0] === 'sed' && args[1] === '-i') {
    const m = /^s\/(.+?)\/(.*?)\/g?$/.exec((args[2] ?? '').replace(/^['"]|['"]$/g, '')); const f = st.files[args[3]]
    if (!m || !f) return { out: 'Nutzung im Labor: sed -i \'s/ALT/NEU/\' DATEI', err: true }
    if (!f.text.includes(m[1])) return { out: `sed: "${m[1]}" kommt in ${args[3]} nicht vor (Datei unverändert)`, err: true }
    f.text = f.text.split(m[1]).join(m[2]); return { out: '' }
  }
  if (args[0] === 'ls') return { out: Object.keys(st.files).join('  ') }
  if (args[0] === 'curl') return curl(st, args.slice(1))
  if (args[0] !== 'kubectl') return { out: `${args[0]}: Befehl nicht verfügbar. In diesem Labor nutzt du kubectl (und curl).`, err: true }
  const cmd = args[1]; const rest = args.slice(2)
  const nsFlag = flagVal(rest, 'namespace') ?? (rest.includes('-n') ? rest[rest.indexOf('-n') + 1] : undefined)
  const all = rest.includes('-A') || rest.includes('--all-namespaces')
  const ns = nsFlag ?? st.ctxNs
  if (nsFlag && !st.namespaces.includes(nsFlag) && cmd !== 'create' && cmd !== 'config') return { out: `Error from server (NotFound): namespaces "${nsFlag}" not found`, err: true }
  if (nsFlag && /[A-Z]/.test(nsFlag)) return { out: `Error: invalid namespace "${nsFlag}": Namespace-Namen sind DNS-Labels (nur Kleinbuchstaben, Ziffern, "-").`, err: true }
  const wide = rest.includes('wide') && (rest.includes('-o') || rest.includes('--output') || rest.some(a => a.startsWith('-o=') || a.startsWith('--output=')) || rest.includes('-owide'))
  const showLabels = rest.includes('--show-labels')
  const dry = rest.some(a => a.startsWith('--dry-run'))
  const inNs = <T extends { ns: string }>(l: T[]) => all ? l : l.filter(x => x.ns === ns)
  const nsCol = (x: { ns: string }) => all ? [x.ns] : []
  const nsHdr = all ? ['NAMESPACE'] : []

  // ---------- config ----------
  if (cmd === 'config') {
    if (rest[0] === 'set-context') {
      const n = flagVal(rest, 'namespace'); if (!n) return { out: 'error: --namespace fehlt', err: true }
      if (!st.namespaces.includes(n)) return { out: `Context "minikube" modified. (Hinweis: Namespace "${n}" existiert nicht – er wird nicht geprüft.)` }
      st.ctxNs = n; return { out: 'Context "minikube" modified.' }
    }
    if (rest[0] === 'view') return { out: `contexts:\n- context:\n    cluster: minikube\n    namespace: ${st.ctxNs}\n    user: minikube\n  name: minikube\ncurrent-context: minikube` }
    if (rest[0] === 'current-context') return { out: 'minikube' }
    return { out: 'Dieser config-Befehl ist im Simulator nicht verfügbar.', err: true }
  }

  // ---------- get ----------
  if (cmd === 'get') {
    const kind = kindOf(rest[0] ?? '')
    const sel = parseSelector(rest)
    if (kind === 'pod' || kind === 'po') {
      if (rest[1] && !rest[1].startsWith('-')) { const p = inNs(st.pods).find(p => p.name === rest[1]); if (!p) return { out: `Error from server (NotFound): pods "${rest[1]}" not found`, err: true } }
      const list = inNs(st.pods).filter(p => !sel || matches(p.labels, sel))
      const sys = all || ns === 'kube-system'
      if (!list.length && !sys) return { out: `No resources found in ${ns} namespace.` }
      const hdr = [...nsHdr, 'NAME', 'READY', 'STATUS', 'RESTARTS', 'AGE', ...(wide ? ['IP', 'NODE'] : []), ...(showLabels ? ['LABELS'] : [])]
      const sysRows = sys ? SYSTEM.map(n => [...(all ? ['kube-system'] : []), n, '1/1', 'Running', '0', '2d', ...(wide ? ['10.244.0.2', 'minikube'] : [])]) : []
      const usr = ns === 'kube-system' && !all ? [] : list.map(p => [...nsCol(p), p.name, '1/1', 'Running', String(p.restarts), age(st, p.created), ...(wide ? [p.ip, p.node] : []), ...(showLabels ? [lbl(p.labels)] : [])])
      return { out: table([hdr, ...usr, ...sysRows]) }
    }
    if ((kind === 'deployment' || kind === 'deploy') && /(^|\s)(-o|--output)(=|\s)?yaml(\s|$)/.test(rest.join(' '))) {
      const d = inNs(st.deploys).find(d => d.name === rest[1]); if (!d) return { out: `Error from server (NotFound): deployments.apps "${rest[1] ?? ''}" not found`, err: true }
      const ann = d.applied ? `\n  annotations:\n    kubectl.kubernetes.io/last-applied-configuration: |\n      {"spec":{${d.applied.replicas !== undefined ? `"replicas":${d.applied.replicas},` : ''}"template":{"spec":{"containers":[{"image":"${d.applied.image}","name":"${d.container}"}]}}}}` : ''
      return { out: `apiVersion: apps/v1\nkind: Deployment\nmetadata:${ann}\n  name: ${d.name}\n  namespace: ${d.ns}\nspec:\n  replicas: ${d.replicas}\n  template:\n    spec:\n      containers:\n      - image: ${d.image}\n        name: ${d.container}\nstatus:\n  availableReplicas: ${podsOfDeploy(st, d).length}` }
    }
    if (kind === 'deployment' || kind === 'deploy') {
      const l = inNs(st.deploys); if (!l.length) return { out: `No resources found in ${ns} namespace.` }
      return { out: table([[...nsHdr, 'NAME', 'READY', 'UP-TO-DATE', 'AVAILABLE', 'AGE'], ...l.map(d => { const n = podsOfDeploy(st, d).length; return [...nsCol(d), d.name, `${n}/${d.replicas}`, String(n), String(n), age(st, d.created)] })]) }
    }
    if (kind === 'replicaset' || kind === 'rs') {
      const l = inNs(st.rs); if (!l.length) return { out: `No resources found in ${ns} namespace.` }
      return { out: table([[...nsHdr, 'NAME', 'DESIRED', 'CURRENT', 'READY', 'AGE'], ...l.map(r => { const n = st.pods.filter(p => p.ns === r.ns && p.owner === r.name).length; return [...nsCol(r), r.name, String(r.replicas), String(n), String(n), age(st, r.created)] })]) }
    }
    if (kind === 'service' || kind === 'svc') {
      const l = inNs(st.svcs)
      const k8s = (all || ns === 'default') ? [[...(all ? ['default'] : []), 'kubernetes', 'ClusterIP', '10.96.0.1', '<none>', '443/TCP', '2d']] : []
      if (!l.length && !k8s.length) return { out: `No resources found in ${ns} namespace.` }
      const ext = (s: SSvc) => s.type === 'LoadBalancer' ? (st.history.some(h => /^minikube tunnel/.test(h)) ? '10.109.20.5' : '<pending>') : '<none>'
      const ports = (s: SSvc) => s.type === 'ClusterIP' ? `${s.port}/TCP` : `${s.port}:${s.nodePort}/TCP`
      return { out: table([[...nsHdr, 'NAME', 'TYPE', 'CLUSTER-IP', 'EXTERNAL-IP', 'PORT(S)', 'AGE'], ...k8s, ...l.map(s => [...nsCol(s), s.name, s.type, s.clusterIP, ext(s), ports(s), age(st, s.created)])]) }
    }
    if (kind === 'endpoint' || kind === 'ep' || kind === 'endpointslice') {
      const l = inNs(st.svcs); if (!l.length) return { out: `No resources found in ${ns} namespace.` }
      return { out: table([[...nsHdr, 'NAME', 'ENDPOINTS', 'AGE'], ...l.map(s => { const e = endpointsOf(st, s); return [...nsCol(s), s.name, e.length ? e.map(p => `${p.ip}:${s.targetPort}`).join(',') : '<none>', age(st, s.created)] })]) }
    }
    if (kind === 'namespace' || kind === 'ns') return { out: table([['NAME', 'STATUS', 'AGE'], ...st.namespaces.map(n => [n, 'Active', SYS_NS.includes(n) ? '2d' : '1m'])]) }
    if (kind === 'node' || kind === 'no') return { out: table([['NAME', 'STATUS', 'ROLES', 'AGE', 'VERSION'], ...st.nodes.map(n => [n.name, 'Ready', n.role, '2d', 'v1.30.0'])]) }
    if (kind === 'resourcequota' || kind === 'quota') {
      const l = inNs(st.quotas); if (!l.length) return { out: `No resources found in ${ns} namespace.` }
      return { out: table([[...nsHdr, 'NAME', 'AGE', 'REQUEST'], ...l.map(q => [...nsCol(q), q.name, '1m', `pods: ${st.pods.filter(p => p.ns === q.ns).length}/${q.pods}`])]) }
    }
    if (kind === 'all') {
      const pods = inNs(st.pods).map(p => [`pod/${p.name}`, '1/1', 'Running', String(p.restarts), age(st, p.created)])
      const parts: string[] = []
      if (pods.length) parts.push(table([['NAME', 'READY', 'STATUS', 'RESTARTS', 'AGE'], ...pods]))
      const svcs = inNs(st.svcs)
      const svcRows = [...(ns === 'default' ? [['service/kubernetes', 'ClusterIP', '10.96.0.1', '<none>', '443/TCP', '2d']] : []), ...svcs.map(s => [`service/${s.name}`, s.type, s.clusterIP, '<none>', s.type === 'ClusterIP' ? `${s.port}/TCP` : `${s.port}:${s.nodePort}/TCP`, age(st, s.created)])]
      if (svcRows.length) parts.push(table([['NAME', 'TYPE', 'CLUSTER-IP', 'EXTERNAL-IP', 'PORT(S)', 'AGE'], ...svcRows]))
      const ds = inNs(st.deploys)
      if (ds.length) parts.push(table([['NAME', 'READY', 'UP-TO-DATE', 'AVAILABLE', 'AGE'], ...ds.map(d => { const n = podsOfDeploy(st, d).length; return [`deployment.apps/${d.name}`, `${n}/${d.replicas}`, String(n), String(n), age(st, d.created)] })]))
      const rs = inNs(st.rs)
      if (rs.length) parts.push(table([['NAME', 'DESIRED', 'CURRENT', 'READY', 'AGE'], ...rs.map(r => { const n = st.pods.filter(p => p.ns === r.ns && p.owner === r.name).length; return [`replicaset.apps/${r.name}`, String(r.replicas), String(n), String(n), age(st, r.created)] })]))
      return { out: parts.join('\n\n') }
    }
    return { out: `error: the server doesn't have a resource type "${rest[0] ?? ''}"`, err: true }
  }

  // ---------- create namespace / quota / deployment ----------
  if (cmd === 'create' && (rest[0] === 'namespace' || rest[0] === 'ns')) {
    const name = rest[1]; if (!name || name.startsWith('-')) return { out: 'error: NAME is required', err: true }
    if (/[A-Z_]/.test(name)) return { out: `The Namespace "${name}" is invalid: metadata.name: a lowercase RFC 1123 label must consist of lower case alphanumeric characters or '-'`, err: true }
    if (dry) return { out: `apiVersion: v1\nkind: Namespace\nmetadata:\n  name: ${name}` }
    if (st.namespaces.includes(name)) return { out: `Error from server (AlreadyExists): namespaces "${name}" already exists`, err: true }
    st.namespaces.push(name); return { out: `namespace/${name} created` }
  }
  if (cmd === 'create' && (rest[0] === 'quota' || rest[0] === 'resourcequota')) {
    const name = rest[1]; const hard = flagVal(rest, 'hard') ?? ''
    const m = /pods=(\d+)/.exec(hard)
    if (!name || !m) return { out: 'error: im Labor wird `--hard=pods=N` unterstützt', err: true }
    st.quotas.push({ name, ns, pods: Number(m[1]) }); reconcile(st); return { out: `resourcequota/${name} created` }
  }
  if (cmd === 'create' && rest[0] === 'deployment') {
    const name = rest[1]; const image = flagVal(rest, 'image'); const replicas = Number(flagVal(rest, 'replicas') ?? 1)
    if (!name || name.startsWith('-')) return { out: 'error: NAME is required for create deployment', err: true }
    if (!image) return { out: 'error: required flag(s) "image" not set', err: true }
    if (dry) return { out: `apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  labels:\n    app: ${name}\n  name: ${name}\nspec:\n  replicas: ${replicas}\n  selector:\n    matchLabels:\n      app: ${name}\n  template:\n    metadata:\n      labels:\n        app: ${name}\n    spec:\n      containers:\n      - image: ${image}\n        name: ${baseName(image)}` }
    if (st.deploys.some(d => d.name === name && d.ns === ns)) return { out: `error: failed to create deployment: deployments.apps "${name}" already exists`, err: true }
    st.deploys.push({ name, ns, image, container: baseName(image), replicas, labels: { app: name }, created: st.t }); reconcile(st)
    return { out: `deployment.apps/${name} created` }
  }
  if (cmd === 'run') {
    const name = rest[0]; const image = flagVal(rest, 'image')
    if (!name || !image) return { out: 'error: required flag(s) "image" not set', err: true }
    if (dry) return { out: `apiVersion: v1\nkind: Pod\nmetadata:\n  labels:\n    run: ${name}\n  name: ${name}\nspec:\n  containers:\n  - image: ${image}\n    name: ${name}\n  restartPolicy: Always` }
    if (st.pods.some(p => p.name === name && p.ns === ns)) return { out: `Error from server (AlreadyExists): pods "${name}" already exists`, err: true }
    const q = st.quotas.find(q => q.ns === ns)
    if (q && st.pods.filter(p => p.ns === ns).length >= q.pods) return { out: `Error from server (Forbidden): pods "${name}" is forbidden: exceeded quota: ${q.name}, requested: pods=1, used: pods=${q.pods}, limited: pods=${q.pods}`, err: true }
    st.pods.push({ name, ns, owner: null, node: pickNode(st), image, labels: { run: name }, ip: ip(st), created: st.t, restarts: 0 }); reconcile(st)
    return { out: `pod/${name} created` }
  }
  if (cmd === 'expose') {
    const k = kindOf(rest[0] ?? ''); const name = rest[1]
    const d = st.deploys.find(d => d.name === name && d.ns === ns); const p = st.pods.find(p => p.name === name && p.ns === ns)
    const port = Number(flagVal(rest, 'port')); if (!port) return { out: 'error: --port ist erforderlich', err: true }
    const typ = (flagVal(rest, 'type') ?? 'ClusterIP') as SSvc['type']
    if (!['ClusterIP', 'NodePort', 'LoadBalancer'].includes(typ)) return { out: `error: unbekannter Typ "${typ}"`, err: true }
    if ((k === 'deployment' || k === 'deploy') && !d) return { out: `Error from server (NotFound): deployments.apps "${name}" not found`, err: true }
    if (k === 'pod' && !p) return { out: `Error from server (NotFound): pods "${name}" not found`, err: true }
    const sname = flagVal(rest, 'name') ?? name
    if (st.svcs.some(s => s.name === sname && s.ns === ns)) return { out: `Error from server (AlreadyExists): services "${sname}" already exists`, err: true }
    const sel = d ? { ...d.labels } : { ...(p?.labels ?? {}) }
    const targetPort = Number(flagVal(rest, 'target-port') ?? port)
    st.svcs.push({ name: sname, ns, type: typ, port, targetPort, nodePort: typ === 'ClusterIP' ? undefined : 30000 + (st.svcs.length * 7 + 8) % 2000, selector: sel, clusterIP: clusterIp(st), created: st.t })
    return { out: `service/${sname} exposed` }
  }
  if ((cmd === 'apply' || cmd === 'create' || cmd === 'replace' || cmd === 'diff') && (rest.includes('-f') || rest.includes('--filename'))) {
    const fname = rest[(rest.includes('-f') ? rest.indexOf('-f') : rest.indexOf('--filename')) + 1]
    const f = st.files[fname]
    if (!f) return { out: `error: the path "${fname}" does not exist`, err: true }
    const pf = parseFile(f)
    const ex = st.deploys.find(d => d.name === pf.name && d.ns === ns)
    const saveCfg = rest.includes('--save-config')
    if (cmd === 'diff') {
      if (!ex) return { out: `-  (Objekt existiert noch nicht)\n+  deployment ${pf.name}: image ${pf.image}, replicas ${pf.replicas ?? '(nicht gesetzt)'}`, err: false }
      const lines: string[] = []
      if (ex.image !== pf.image) lines.push(`-        image: ${ex.image}`, `+        image: ${pf.image}`)
      if (pf.replicas !== undefined && ex.replicas !== pf.replicas) lines.push(`-  replicas: ${ex.replicas}`, `+  replicas: ${pf.replicas}`)
      return { out: lines.length ? `diff -u -N live/apps.v1.Deployment.${ns}.${pf.name} merged/apps.v1.Deployment.${ns}.${pf.name}\n${lines.join('\n')}` : '' }
    }
    if (cmd === 'replace') {
      if (!ex) return { out: `Error from server (NotFound): error when replacing "${fname}": deployments.apps "${pf.name}" not found`, err: true }
      ex.image = pf.image; ex.container = baseName(pf.image); ex.replicas = pf.replicas ?? 1; reconcile(st)
      return { out: `deployment.apps/${pf.name} replaced` }
    }
    if (ex) {
      if (cmd === 'create') return { out: `Error from server (AlreadyExists): error when creating "${fname}": deployments.apps "${pf.name}" already exists`, err: true }
      // --- kubectl apply: Drei-Wege-Vergleich (lokal / live / last-applied) ---
      const warn = ex.applied ? '' : `Warning: resource deployments/${pf.name} is missing the kubectl.kubernetes.io/last-applied-configuration annotation which is required by kubectl apply. kubectl apply should only be used on resources created declaratively by either kubectl create --save-config or kubectl apply. The missing annotation will be patched automatically.\n`
      const before = { image: ex.image, replicas: ex.replicas }
      ex.image = pf.image; ex.container = baseName(pf.image)
      if (pf.replicas !== undefined) ex.replicas = pf.replicas
      else if (ex.applied?.replicas !== undefined) ex.replicas = 1   // im Manifest entfernt, zuvor angewendet → aus Live gelöscht → Standardwert 1
      // (nicht im Manifest, nie angewendet → Live-Wert bleibt)
      ex.applied = { image: pf.image, replicas: pf.replicas }
      reconcile(st)
      const same = before.image === ex.image && before.replicas === ex.replicas
      return { out: `${warn}deployment.apps/${pf.name} ${same ? 'unchanged' : 'configured'}` }
    }
    st.deploys.push({ name: pf.name, ns, image: pf.image, container: baseName(pf.image), replicas: pf.replicas ?? 1, labels: { app: pf.name }, created: st.t, applied: cmd === 'apply' || saveCfg ? { image: pf.image, replicas: pf.replicas } : undefined }); reconcile(st)
    return { out: `deployment.apps/${pf.name} created` }
  }
  if (cmd === 'edit') return { out: 'kubectl edit öffnet einen Editor (vi/nano) mit dem Live-Objekt – im Browser-Labor nicht verfügbar. Nutze stattdessen `kubectl scale`/`kubectl set image` (imperativ) oder ändere die lokale Datei (`sed -i`) und wende sie an.', err: true }

  // ---------- scale ----------
  if (cmd === 'scale') {
    const n = flagVal(rest, 'replicas'); if (n === undefined || isNaN(Number(n))) return { out: 'error: required flag(s) "replicas" not set', err: true }
    const target = rest.filter(a => !a.startsWith('-') && a !== n && a !== nsFlag)
    let [k, name] = target[0]?.includes('/') ? target[0].split('/') : [target[0], target[1]]
    k = (k ?? '').replace(/s$/, '')
    if (rest.includes('-f')) { const f = st.files[rest[rest.indexOf('-f') + 1]]; if (!f) return { out: 'error: the path does not exist', err: true }; k = 'deployment'; name = parseFile(f).name }
    if (k === 'deployment' || k === 'deploy') {
      const d = st.deploys.find(d => d.name === name && d.ns === ns); if (!d) return { out: `Error from server (NotFound): deployments.apps "${name}" not found`, err: true }
      d.replicas = Number(n); reconcile(st); return { out: `deployment.apps/${name} scaled` }
    }
    if (k === 'replicaset' || k === 'rs') {
      const r = st.rs.find(r => r.name === name && r.ns === ns); if (!r) return { out: `Error from server (NotFound): replicasets.apps "${name}" not found`, err: true }
      r.replicas = Number(n); reconcile(st)
      if (r.deploy) { const d = st.deploys.find(d => d.name === r.deploy && d.ns === ns)!; reconcile(st); return { out: `replicaset.apps/${name} scaled\n(Hinweis: Das ReplicaSet gehört zum Deployment "${d.name}" – dessen Controller stellt ${d.replicas} Replikate wieder her. Skaliere das Deployment.)` } }
      return { out: `replicaset.apps/${name} scaled` }
    }
    return { out: `error: cannot scale "${target[0] ?? ''}"`, err: true }
  }

  // ---------- set image ----------
  if (cmd === 'set' && rest[0] === 'image') {
    const target = rest[1] ?? ''; const [k, name] = target.includes('/') ? target.split('/') : [rest[1], rest[2]]
    const spec = rest.find(a => a.includes('=') && !a.startsWith('-') && !a.includes('/') || /^[\w-]+=/.test(a))
    const d = st.deploys.find(d => d.name === name && d.ns === ns)
    if (!k?.startsWith('deploy') || !d) return { out: `Error from server (NotFound): deployments.apps "${name ?? ''}" not found`, err: true }
    if (!spec) return { out: 'error: at least one image update is required', err: true }
    const [c, img] = spec.split('=')
    if (c !== d.container && c !== '*') return { out: `error: unable to find container named "${c}"`, err: true }
    d.image = img; d.container = baseName(img); reconcile(st)
    return { out: `deployment.apps/${name} image updated` }
  }

  // ---------- delete ----------
  if (cmd === 'delete') {
    const k = kindOf(rest[0] ?? ''); const name = rest[0]?.includes('/') ? rest[0].split('/')[1] : rest[1]
    if (rest.includes('--all') && !name?.startsWith('-')) return { out: 'Im Labor gesperrt: „--all“ ist zu gefährlich. In echten Clustern löscht es alles Passende im Namespace.', err: true }
    if (k === 'pod' || k === 'po') {
      const p = st.pods.find(p => p.name === name && p.ns === ns); if (!p) return { out: `Error from server (NotFound): pods "${name ?? ''}" not found`, err: true }
      st.pods = st.pods.filter(x => x !== p); st.deletedPods++; reconcile(st); return { out: `pod "${name}" deleted` }
    }
    if (k === 'deployment' || k === 'deploy') {
      if (!st.deploys.some(d => d.name === name && d.ns === ns)) return { out: `Error from server (NotFound): deployments.apps "${name ?? ''}" not found`, err: true }
      st.deploys = st.deploys.filter(d => !(d.name === name && d.ns === ns)); reconcile(st); return { out: `deployment.apps "${name}" deleted` }
    }
    if (k === 'replicaset' || k === 'rs') {
      const r = st.rs.find(r => r.name === name && r.ns === ns); if (!r) return { out: `Error from server (NotFound): replicasets.apps "${name ?? ''}" not found`, err: true }
      st.rs = st.rs.filter(x => x !== r); st.pods = st.pods.filter(p => !(p.owner === r.name && p.ns === ns)); reconcile(st); return { out: `replicaset.apps "${name}" deleted` }
    }
    if (k === 'service' || k === 'svc') {
      if (!st.svcs.some(s => s.name === name && s.ns === ns)) return { out: `Error from server (NotFound): services "${name ?? ''}" not found`, err: true }
      st.svcs = st.svcs.filter(s => !(s.name === name && s.ns === ns)); return { out: `service "${name}" deleted` }
    }
    if (k === 'resourcequota' || k === 'quota') {
      if (!st.quotas.some(q => q.name === name && q.ns === ns)) return { out: `Error from server (NotFound): resourcequotas "${name ?? ''}" not found`, err: true }
      st.quotas = st.quotas.filter(q => !(q.name === name && q.ns === ns)); reconcile(st); return { out: `resourcequota "${name}" deleted` }
    }
    if (k === 'namespace' || k === 'ns') {
      if (SYS_NS.includes(name ?? '')) return { out: `Error from server (Forbidden): namespace "${name}" ist ein geschützter System-Namespace und kann nicht gelöscht werden.`, err: true }
      if (!st.namespaces.includes(name ?? '')) return { out: `Error from server (NotFound): namespaces "${name ?? ''}" not found`, err: true }
      st.namespaces = st.namespaces.filter(n => n !== name); st.deploys = st.deploys.filter(d => d.ns !== name); st.rs = st.rs.filter(r => r.ns !== name)
      st.pods = st.pods.filter(p => p.ns !== name); st.svcs = st.svcs.filter(s => s.ns !== name); st.quotas = st.quotas.filter(q => q.ns !== name)
      if (st.ctxNs === name) st.ctxNs = 'default'
      return { out: `namespace "${name}" deleted (inklusive aller Objekte darin)` }
    }
    return { out: `error: unsupported resource "${rest[0] ?? ''}"`, err: true }
  }

  // ---------- label ----------
  if (cmd === 'label') {
    const k = kindOf(rest[0] ?? ''); const name = rest[1]; const kv = rest.find((a, i) => i >= 2 && a.includes('=') && !a.startsWith('-'))
    const p = st.pods.find(p => p.name === name && p.ns === ns)
    if (k !== 'pod' || !p) return { out: `Error from server (NotFound): pods "${name ?? ''}" not found`, err: true }
    if (!kv) return { out: 'error: at least one label update is required', err: true }
    const [key, val] = kv.split('=')
    if (p.labels[key] !== undefined && p.labels[key] !== val && !rest.includes('--overwrite')) return { out: `error: '${key}' already has a value (${p.labels[key]}), and --overwrite is false`, err: true }
    p.labels[key] = val; reconcile(st); return { out: `pod/${name} labeled` }
  }

  // ---------- describe / logs / exec ----------
  if (cmd === 'describe' && (rest[0] === 'service' || rest[0] === 'svc' || rest[0] === 'services')) {
    const s = st.svcs.find(s => s.name === rest[1] && s.ns === ns); if (!s) return { out: `Error from server (NotFound): services "${rest[1] ?? ''}" not found`, err: true }
    const e = endpointsOf(st, s)
    return { out: `Name:              ${s.name}\nNamespace:         ${s.ns}\nSelector:          ${lbl(s.selector)}\nType:              ${s.type}\nIP:                ${s.clusterIP}\nPort:              <unset>  ${s.port}/TCP\nTargetPort:        ${s.targetPort}/TCP\n${s.nodePort ? `NodePort:          <unset>  ${s.nodePort}/TCP\n` : ''}Endpoints:         ${e.length ? e.map(p => `${p.ip}:${s.targetPort}`).join(',') : '<none>'}` }
  }
  if (cmd === 'describe' && (rest[0] === 'quota' || rest[0] === 'resourcequota')) {
    const q = st.quotas.find(q => q.name === rest[1] && q.ns === ns); if (!q) return { out: `Error from server (NotFound): resourcequotas "${rest[1] ?? ''}" not found`, err: true }
    return { out: `Name:       ${q.name}\nNamespace:  ${q.ns}\nResource    Used  Hard\n--------    ----  ----\npods        ${st.pods.filter(p => p.ns === q.ns).length}     ${q.pods}` }
  }
  if (cmd === 'describe' && (rest[0] === 'pod' || rest[0] === 'pods' || rest[0] === 'po')) {
    const p = st.pods.find(p => p.name === rest[1] && p.ns === ns); if (!p) return { out: `Error from server (NotFound): pods "${rest[1] ?? ''}" not found`, err: true }
    const o = p.owner ? `ReplicaSet/${p.owner}` : '<none>'
    return { out: `Name:             ${p.name}\nNamespace:        ${p.ns}\nNode:             ${p.node}\nLabels:           ${lbl(p.labels).replace(/,/g, ', ')}\nStatus:           Running\nIP:               ${p.ip}\nControlled By:    ${o}\nContainers:\n  ${baseName(p.image)}:\n    Image:          ${p.image}\n    State:          Running\n    Restart Count:  ${p.restarts}\nEvents:\n  Type    Reason     Message\n  Normal  Scheduled  Successfully assigned ${p.ns}/${p.name} to ${p.node}\n  Normal  Pulled     Container image "${p.image}" already present on machine\n  Normal  Created    Created container ${baseName(p.image)}\n  Normal  Started    Started container ${baseName(p.image)}` }
  }
  if (cmd === 'logs') {
    const p = st.pods.find(p => p.name === rest[0] && p.ns === ns); if (!p) return { out: `Error from server (NotFound): pods "${rest[0] ?? ''}" not found`, err: true }
    return { out: baseName(p.image) === 'mongo' ? '{"t":"…","s":"I","c":"NETWORK","msg":"Waiting for connections","attr":{"port":27017}}' : baseName(p.image) === 'nginx' ? '/docker-entrypoint.sh: Configuration complete; ready for start up' : `(Logs von ${p.image})` }
  }
  if (cmd === 'exec') {
    const i = rest.indexOf('--'); const pn = rest.find(a => !a.startsWith('-')); const p = st.pods.find(p => p.name === pn && p.ns === ns)
    if (!p) return { out: `Error from server (NotFound): pods "${pn ?? ''}" not found`, err: true }
    if (i < 0) return { out: 'error: you must specify at least one command for the container (nach `--`)', err: true }
    const c = rest.slice(i + 1).join(' ')
    if (/^\/?(bin\/)?(ba)?sh$/.test(c)) return { out: `root@${p.name}:/#  (interaktive Shell – im Simulator nur angedeutet; mit "exit" verlässt du sie)` }
    if (c === 'ls') return { out: 'bin  boot  dev  etc  home  lib  proc  root  run  sbin  tmp  usr  var' }
    return { out: `(Befehl "${c}" im Container ausgeführt)` }
  }
  return { out: `Befehl "${line}" wird in diesem Labor nicht unterstützt.`, err: true }
}

/** Simulierter HTTP-Client. Läuft „aus einem Pod im Namespace des Kontexts“ bzw. „von deinem Rechner“ für Node-IP:NodePort. */
function curl(st: SimState, a: string[]): Result {
  const url = a.find(x => !x.startsWith('-')) ?? ''
  const m = /^(?:https?:\/\/)?([^/:]+)(?::(\d+))?/.exec(url)
  if (!m) return { out: 'curl: no URL specified', err: true }
  const host = m[1]; const port = m[2] ? Number(m[2]) : 80
  let svc: SSvc | undefined
  const node = st.nodes.find(n => n.ip === host)
  if (node) svc = st.svcs.find(s => s.nodePort === port)
  else {
    const parts = host.split('.')
    const [n, ns] = [parts[0], parts[1] ?? st.ctxNs]
    const okSuffix = parts.length <= 2 || (parts[2] === 'svc' && (parts.length === 3 || parts.slice(3).join('.') === 'cluster.local'))
    if (okSuffix) svc = st.svcs.find(s => s.name === n && s.ns === ns && s.port === port)
  }
  if (!svc) return { out: `curl: (6) Could not resolve host / (7) Failed to connect to ${host} port ${port}: Connection refused`, err: true }
  const eps = endpointsOf(st, svc)
  if (!eps.length) return { out: `curl: (7) Failed to connect – der Service ${svc.name} hat keine Endpoints (kein Pod passt zum Selektor oder keiner ist bereit)`, err: true }
  const p = eps[st.curlSeq++ % eps.length]
  st.curlOk.push(host)
  return { out: `Antwort von Pod ${p.name} (${p.ip}:${svc.targetPort})` }
}

// ---------- Zielprüfung ----------
export function checkGoal(st: SimState, g: LabGoal): boolean {
  switch (g.t) {
    case 'deploy': { const ns = g.ns ?? 'default'; const d = st.deploys.find(d => d.name === g.name && d.ns === ns); if (!d) return false
      const running = podsOfDeploy(st, d).length
      return (g.image === undefined || d.image === g.image) && (g.replicas === undefined || (d.replicas === g.replicas && running === g.replicas)) }
    case 'noDeploy': return !st.deploys.some(d => d.name === g.name && d.ns === (g.ns ?? 'default'))
    case 'pods': return st.pods.filter(p => p.ns === (g.ns ?? 'default') && p.labels[g.label[0]] === g.label[1]).length === g.n
    case 'noPod': return !st.pods.some(p => p.name === g.name)
    case 'deleted': return st.deletedPods >= g.n
    case 'peak': return (st.peak[g.deploy] ?? 0) >= g.n
    case 'orphans': return st.pods.filter(p => p.owner === null).length === g.n
    case 'rsCount': return st.rs.filter(r => r.deploy === g.deploy).length === g.n
    case 'ran': return st.history.some(h => new RegExp(g.re).test(h))
    case 'svc': { const s = st.svcs.find(s => s.name === g.name && s.ns === (g.ns ?? 'default')); return !!s && (!g.type || s.type === g.type) && (g.port === undefined || s.port === g.port) && (g.targetPort === undefined || s.targetPort === g.targetPort) && (g.nodePort === undefined || s.nodePort === g.nodePort) }
    case 'noSvc': return !st.svcs.some(s => s.name === g.name && s.ns === (g.ns ?? 'default'))
    case 'endpoints': { const s = st.svcs.find(s => s.name === g.svc && s.ns === (g.ns ?? 'default')); return !!s && endpointsOf(st, s).length === g.n }
    case 'ns': return st.namespaces.includes(g.name)
    case 'noNs': return !st.namespaces.includes(g.name)
    case 'ctx': return st.ctxNs === g.ns
    case 'podsIn': return st.pods.filter(p => p.ns === g.ns).length === g.n
    case 'quota': return st.quotas.some(q => q.ns === g.ns && q.pods === g.pods)
    case 'annotated': { const d = st.deploys.find(d => d.name === g.name && d.ns === (g.ns ?? 'default')); return !!d && (!!d.applied) === g.has }
    case 'curlOk': return st.curlOk.some(h => h.includes(g.host))
  }
}

/** Ersetzt `<pod:NAME>` in einer Musterlösung durch echte (deterministische) Pod-Namen des Simulators. */
export function expandSolution(seed: LabSeed, cmds: string[]): string[] {
  const st = newSim(seed)
  return cmds.map(c => {
    const out = c.replace(/<pod:([\w-]+)>/g, (_, d) => st.pods.find(p => rsOf(st, p)?.deploy === d)?.name ?? d)
    run(st, out)
    return out
  })
}
