/**
 * Kleiner, deterministischer kubectl-Simulator für Labor-Aufgaben.
 * Bildet das *Verhalten* nach (Deployment → ReplicaSet → Pods, Selbstheilung, Label-Selektion, Adoption),
 * keinen echten Cluster. Unterstützt nur die Befehle, die im Spiel gelehrt werden.
 */
import type { LabGoal, LabSeed } from './types'

export interface SPod { name: string; owner: string | null; node: string; image: string; labels: Record<string, string>; ip: string; created: number; restarts: number }
export interface SRs { name: string; deploy: string | null; image: string; replicas: number; selector: Record<string, string>; labels: Record<string, string>; created: number }
export interface SDeploy { name: string; image: string; container: string; replicas: number; labels: Record<string, string>; created: number }
export interface SimState {
  t: number; seq: number
  nodes: { name: string; role: string }[]
  deploys: SDeploy[]; rs: SRs[]; pods: SPod[]
  deletedPods: number; peak: Record<string, number>; history: string[]
  files: NonNullable<LabSeed['files']>
}

const ALNUM = 'bcdfghjklmnpqrstvwxz2456789'
function hashStr(s: string, len: number, salt = 0): string {
  let h = 2166136261 ^ salt
  let out = ''
  for (let i = 0; i < len; i++) { for (const c of s + i) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; out += ALNUM[h % ALNUM.length] }
  return out
}
const baseName = (img: string) => img.split('/').pop()!.split(':')[0]

export function newSim(seed: LabSeed = {}): SimState {
  const st: SimState = { t: 0, seq: 0, nodes: [{ name: 'minikube', role: 'control-plane' }, { name: 'minikube-m02', role: '<none>' }], deploys: [], rs: [], pods: [], deletedPods: 0, peak: {}, history: [], files: seed.files ?? {} }
  for (const d of seed.deployments ?? []) st.deploys.push({ name: d.name, image: d.image, container: baseName(d.image), replicas: d.replicas, labels: { app: d.name }, created: 0 })
  for (const p of seed.barePods ?? []) st.pods.push({ name: p.name, owner: null, node: pickNode(st), image: p.image, labels: p.labels ?? { run: p.name }, ip: ip(st), created: 0, restarts: 0 })
  reconcile(st); st.deletedPods = 0; st.history = []
  return st
}
const ip = (st: SimState) => `10.244.${1 + (st.seq % 2)}.${2 + st.seq++ % 200}`
function pickNode(st: SimState) {
  const workers = st.nodes.filter(n => n.role !== 'control-plane').map(n => n.name)
  const cnt = (n: string) => st.pods.filter(p => p.node === n).length
  return workers.sort((a, b) => cnt(a) - cnt(b))[0] ?? 'minikube'
}
const matches = (labels: Record<string, string>, sel: Record<string, string>) => Object.entries(sel).every(([k, v]) => labels[k] === v)
const rsName = (d: SDeploy) => `${d.name}-${hashStr(d.name + d.image, 10)}`

/** Controller-Schleife: bringt Ist- an Soll-Zustand heran (Deployment-, ReplicaSet-Controller) */
export function reconcile(st: SimState) {
  // 1) Deployment-Controller: ReplicaSet für aktuelles Template sicherstellen, andere auf 0
  for (const d of st.deploys) {
    const name = rsName(d)
    let cur = st.rs.find(r => r.name === name)
    if (!cur) { cur = { name, deploy: d.name, image: d.image, replicas: d.replicas, selector: { app: d.name }, labels: { app: d.name }, created: st.t }; st.rs.push(cur) }
    for (const r of st.rs.filter(r => r.deploy === d.name)) r.replicas = r.name === name ? d.replicas : 0
    st.peak[d.name] = Math.max(st.peak[d.name] ?? 0, d.replicas)
  }
  // ReplicaSets verwaister Deployments entfernen (Garbage Collection)
  st.rs = st.rs.filter(r => !r.deploy || st.deploys.some(d => d.name === r.deploy))
  // 2) ReplicaSet-Controller: Adoption / Freigabe über Selektor, dann Replikazahl herstellen
  for (const r of st.rs) {
    for (const p of st.pods) {
      if (p.owner === r.name && !matches(p.labels, r.selector)) p.owner = null           // Label passt nicht mehr → freigegeben
      else if (p.owner === null && matches(p.labels, r.selector)) p.owner = r.name        // Waisen mit passenden Labels werden übernommen
    }
    let mine = st.pods.filter(p => p.owner === r.name)
    while (mine.length > r.replicas) { const victim = mine.sort((a, b) => b.created - a.created)[0]; st.pods = st.pods.filter(p => p !== victim); mine = mine.filter(p => p !== victim) }
    while (mine.length < r.replicas) {
      const p: SPod = { name: `${r.name}-${hashStr(String(st.seq), 5, st.seq)}`, owner: r.name, node: pickNode(st), image: r.image, labels: { ...r.labels }, ip: ip(st), created: st.t, restarts: 0 }
      st.seq++; st.pods.push(p); mine.push(p)
    }
  }
  // Pods von nicht mehr existierenden ReplicaSets entfernen
  st.pods = st.pods.filter(p => !p.owner || st.rs.some(r => r.name === p.owner))
}

function age(st: SimState, created: number) { const s = Math.max(1, st.t - created); return s < 120 ? `${s}s` : `${Math.floor(s / 60)}m` }
function table(rows: string[][]) {
  const w = rows[0].map((_, i) => Math.max(...rows.map(r => r[i].length)))
  return rows.map(r => r.map((c, i) => c.padEnd(w[i] + 3)).join('').trimEnd()).join('\n')
}
const SYSTEM = ['coredns-5dd5756b68-x7k2p', 'etcd-minikube', 'kube-apiserver-minikube', 'kube-controller-manager-minikube', 'kube-proxy-8qzvt', 'kube-scheduler-minikube', 'storage-provisioner']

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
    return { out: 'Dieser minikube-Befehl ist im Simulator nicht verfügbar.', err: true }
  }
  if (args[0] === 'cat' && args[1]) { const f = st.files[args[1]]; return f ? { out: f.text } : { out: `cat: ${args[1]}: No such file or directory`, err: true } }
  if (args[0] === 'ls') return { out: Object.keys(st.files).join('  ') }
  if (args[0] !== 'kubectl') return { out: `${args[0]}: Befehl nicht verfügbar. In diesem Labor nutzt du kubectl.`, err: true }
  const cmd = args[1]; const rest = args.slice(2)
  const ns = flagVal(rest, 'namespace') ?? (rest.includes('-n') ? rest[rest.indexOf('-n') + 1] : undefined)
  const all = rest.includes('-A') || rest.includes('--all-namespaces')
  const wide = rest.includes('wide') && (rest.includes('-o') || rest.includes('--output') || rest.some(a => a.startsWith('-o=') || a.startsWith('--output=')) || rest.includes('-owide'))
  const showLabels = rest.includes('--show-labels')

  // ---------- get ----------
  if (cmd === 'get') {
    const kind = (rest[0] ?? '').replace(/s$/, '').replace(/\/.*$/, '')
    const sel = parseSelector(rest)
    const podRows = () => {
      const list = st.pods.filter(p => !sel || matches(p.labels, sel))
      if (!list.length && !all) return null
      const hdr = [...(all ? ['NAMESPACE'] : []), 'NAME', 'READY', 'STATUS', 'RESTARTS', 'AGE', ...(wide ? ['IP', 'NODE'] : []), ...(showLabels ? ['LABELS'] : [])]
      const sys = all || ns === 'kube-system' ? SYSTEM.map(n => [...(all ? ['kube-system'] : []), n, '1/1', 'Running', '0', '2d', ...(wide ? ['10.244.0.2', 'minikube'] : [])]) : []
      const usr = ns === 'kube-system' ? [] : list.map(p => [...(all ? ['default'] : []), p.name, '1/1', 'Running', String(p.restarts), age(st, p.created), ...(wide ? [p.ip, p.node] : []), ...(showLabels ? [Object.entries(p.labels).map(([k, v]) => `${k}=${v}`).join(',')] : [])])
      return table([hdr, ...usr, ...sys])
    }
    if (kind === 'pod' || kind === 'po') {
      if (rest[1] && !rest[1].startsWith('-')) { const p = st.pods.find(p => p.name === rest[1]); if (!p) return { out: `Error from server (NotFound): pods "${rest[1]}" not found`, err: true } }
      return { out: podRows() ?? 'No resources found in default namespace.' }
    }
    if (kind === 'deployment' || kind === 'deploy') {
      if (!st.deploys.length) return { out: 'No resources found in default namespace.' }
      return { out: table([['NAME', 'READY', 'UP-TO-DATE', 'AVAILABLE', 'AGE'], ...st.deploys.map(d => { const n = st.pods.filter(p => st.rs.find(r => r.name === p.owner)?.deploy === d.name).length; return [d.name, `${n}/${d.replicas}`, String(n), String(n), age(st, d.created)] })]) }
    }
    if (kind === 'replicaset' || kind === 'rs') {
      if (!st.rs.length) return { out: 'No resources found in default namespace.' }
      return { out: table([['NAME', 'DESIRED', 'CURRENT', 'READY', 'AGE'], ...st.rs.map(r => { const n = st.pods.filter(p => p.owner === r.name).length; return [r.name, String(r.replicas), String(n), String(n), age(st, r.created)] })]) }
    }
    if (kind === 'node' || kind === 'no') return { out: table([['NAME', 'STATUS', 'ROLES', 'AGE', 'VERSION'], ...st.nodes.map(n => [n.name, 'Ready', n.role, '2d', 'v1.30.0'])]) }
    if (kind === 'all') {
      const pods = st.pods.map(p => [`pod/${p.name}`, '1/1', 'Running', String(p.restarts), age(st, p.created)])
      const parts = [table([['NAME', 'READY', 'STATUS', 'RESTARTS', 'AGE'], ...pods])]
      parts.push(table([['NAME', 'TYPE', 'CLUSTER-IP', 'EXTERNAL-IP', 'PORT(S)', 'AGE'], ['service/kubernetes', 'ClusterIP', '10.96.0.1', '<none>', '443/TCP', '2d']]))
      if (st.deploys.length) parts.push(table([['NAME', 'READY', 'UP-TO-DATE', 'AVAILABLE', 'AGE'], ...st.deploys.map(d => { const n = st.pods.filter(p => st.rs.find(r => r.name === p.owner)?.deploy === d.name).length; return [`deployment.apps/${d.name}`, `${n}/${d.replicas}`, String(n), String(n), age(st, d.created)] })]))
      if (st.rs.length) parts.push(table([['NAME', 'DESIRED', 'CURRENT', 'READY', 'AGE'], ...st.rs.map(r => { const n = st.pods.filter(p => p.owner === r.name).length; return [`replicaset.apps/${r.name}`, String(r.replicas), String(n), String(n), age(st, r.created)] })]))
      return { out: parts.join('\n\n') }
    }
    return { out: `error: the server doesn't have a resource type "${rest[0] ?? ''}"`, err: true }
  }

  // ---------- create / run ----------
  if (cmd === 'create' && rest[0] === 'deployment') {
    const name = rest[1]; const image = flagVal(rest, 'image'); const replicas = Number(flagVal(rest, 'replicas') ?? 1)
    if (!name || name.startsWith('-')) return { out: 'error: NAME is required for create deployment', err: true }
    if (!image) return { out: 'error: required flag(s) "image" not set', err: true }
    if (rest.some(a => a.startsWith('--dry-run'))) return { out: `apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  labels:\n    app: ${name}\n  name: ${name}\nspec:\n  replicas: ${replicas}\n  selector:\n    matchLabels:\n      app: ${name}\n  template:\n    metadata:\n      labels:\n        app: ${name}\n    spec:\n      containers:\n      - image: ${image}\n        name: ${baseName(image)}` }
    if (st.deploys.some(d => d.name === name)) return { out: `error: failed to create deployment: deployments.apps "${name}" already exists`, err: true }
    st.deploys.push({ name, image, container: baseName(image), replicas, labels: { app: name }, created: st.t }); reconcile(st)
    return { out: `deployment.apps/${name} created` }
  }
  if (cmd === 'run') {
    const name = rest[0]; const image = flagVal(rest, 'image')
    if (!name || !image) return { out: 'error: required flag(s) "image" not set', err: true }
    if (rest.some(a => a.startsWith('--dry-run'))) return { out: `apiVersion: v1\nkind: Pod\nmetadata:\n  labels:\n    run: ${name}\n  name: ${name}\nspec:\n  containers:\n  - image: ${image}\n    name: ${name}\n  restartPolicy: Always` }
    if (st.pods.some(p => p.name === name)) return { out: `Error from server (AlreadyExists): pods "${name}" already exists`, err: true }
    st.pods.push({ name, owner: null, node: pickNode(st), image, labels: { run: name }, ip: ip(st), created: st.t, restarts: 0 }); reconcile(st)
    return { out: `pod/${name} created` }
  }
  if ((cmd === 'apply' || cmd === 'create') && (rest[0] === '-f' || rest[0] === '--filename')) {
    const f = st.files[rest[1]]
    if (!f) return { out: `error: the path "${rest[1]}" does not exist`, err: true }
    const ex = st.deploys.find(d => d.name === f.name)
    if (ex) {
      if (cmd === 'create') return { out: `Error from server (AlreadyExists): error when creating "${rest[1]}": deployments.apps "${f.name}" already exists`, err: true }
      const same = ex.image === f.image && ex.replicas === f.replicas
      ex.image = f.image; ex.container = baseName(f.image); ex.replicas = f.replicas; reconcile(st)
      return { out: `deployment.apps/${f.name} ${same ? 'unchanged' : 'configured'}` }
    }
    st.deploys.push({ name: f.name, image: f.image, container: baseName(f.image), replicas: f.replicas, labels: { app: f.name }, created: st.t }); reconcile(st)
    return { out: `deployment.apps/${f.name} created` }
  }

  // ---------- scale ----------
  if (cmd === 'scale') {
    const n = flagVal(rest, 'replicas'); if (n === undefined || isNaN(Number(n))) return { out: 'error: required flag(s) "replicas" not set', err: true }
    const target = rest.filter(a => !a.startsWith('-') && a !== n)
    let [k, name] = target[0]?.includes('/') ? target[0].split('/') : [target[0], target[1]]
    k = (k ?? '').replace(/s$/, '')
    if (rest.includes('-f')) { const f = st.files[rest[rest.indexOf('-f') + 1]]; if (!f) return { out: 'error: the path does not exist', err: true }; k = 'deployment'; name = f.name }
    if (k === 'deployment' || k === 'deploy') {
      const d = st.deploys.find(d => d.name === name); if (!d) return { out: `Error from server (NotFound): deployments.apps "${name}" not found`, err: true }
      d.replicas = Number(n); reconcile(st); return { out: `deployment.apps/${name} scaled` }
    }
    if (k === 'replicaset' || k === 'rs') {
      const r = st.rs.find(r => r.name === name); if (!r) return { out: `Error from server (NotFound): replicasets.apps "${name}" not found`, err: true }
      r.replicas = Number(n); reconcile(st)
      // Gehört das ReplicaSet einem Deployment, setzt dessen Controller die Replikazahl zurück
      if (r.deploy) { const d = st.deploys.find(d => d.name === r.deploy)!; reconcile(st); return { out: `replicaset.apps/${name} scaled\n(Hinweis: Das ReplicaSet gehört zum Deployment "${d.name}" – dessen Controller stellt ${d.replicas} Replikate wieder her. Skaliere das Deployment.)` } }
      return { out: `replicaset.apps/${name} scaled` }
    }
    return { out: `error: cannot scale "${target[0] ?? ''}"`, err: true }
  }

  // ---------- set image ----------
  if (cmd === 'set' && rest[0] === 'image') {
    const target = rest[1] ?? ''; const [k, name] = target.includes('/') ? target.split('/') : [rest[1], rest[2]]
    const spec = rest.find(a => a.includes('=') && !a.startsWith('-') && !a.includes('/') || /^[\w-]+=/.test(a))
    const d = st.deploys.find(d => d.name === name)
    if (!k?.startsWith('deploy') || !d) return { out: `Error from server (NotFound): deployments.apps "${name ?? ''}" not found`, err: true }
    if (!spec) return { out: 'error: at least one image update is required', err: true }
    const [c, img] = spec.split('=')
    if (c !== d.container && c !== '*') return { out: `error: unable to find container named "${c}"`, err: true }
    d.image = img; d.container = baseName(img); reconcile(st)
    return { out: `deployment.apps/${name} image updated` }
  }

  // ---------- delete ----------
  if (cmd === 'delete') {
    const k = (rest[0] ?? '').replace(/s$/, '').replace(/\/.*$/, ''); const name = rest[0]?.includes('/') ? rest[0].split('/')[1] : rest[1]
    if (rest.includes('--all') && !name?.startsWith('-')) return { out: 'Im Labor gesperrt: „--all“ ist zu gefährlich. In echten Clustern löscht es alles Passende im Namespace.', err: true }
    if (k === 'pod' || k === 'po') {
      const p = st.pods.find(p => p.name === name); if (!p) return { out: `Error from server (NotFound): pods "${name ?? ''}" not found`, err: true }
      st.pods = st.pods.filter(x => x !== p); st.deletedPods++; reconcile(st); return { out: `pod "${name}" deleted` }
    }
    if (k === 'deployment' || k === 'deploy') {
      if (!st.deploys.some(d => d.name === name)) return { out: `Error from server (NotFound): deployments.apps "${name ?? ''}" not found`, err: true }
      st.deploys = st.deploys.filter(d => d.name !== name); reconcile(st); return { out: `deployment.apps "${name}" deleted` }
    }
    if (k === 'replicaset' || k === 'rs') {
      const r = st.rs.find(r => r.name === name); if (!r) return { out: `Error from server (NotFound): replicasets.apps "${name ?? ''}" not found`, err: true }
      st.rs = st.rs.filter(x => x !== r); st.pods = st.pods.filter(p => p.owner !== r.name); reconcile(st); return { out: `replicaset.apps "${name}" deleted` }
    }
    return { out: `error: unsupported resource "${rest[0] ?? ''}"`, err: true }
  }

  // ---------- label ----------
  if (cmd === 'label') {
    const k = (rest[0] ?? '').replace(/s$/, ''); const name = rest[1]; const kv = rest.find((a, i) => i >= 2 && a.includes('=') && !a.startsWith('-'))
    const p = st.pods.find(p => p.name === name)
    if (k !== 'pod' || !p) return { out: `Error from server (NotFound): pods "${name ?? ''}" not found`, err: true }
    if (!kv) return { out: 'error: at least one label update is required', err: true }
    const [key, val] = kv.split('=')
    if (p.labels[key] !== undefined && p.labels[key] !== val && !rest.includes('--overwrite')) return { out: `error: 'app' already has a value (${p.labels[key]}), and --overwrite is false`.replace("'app'", `'${key}'`), err: true }
    p.labels[key] = val; reconcile(st); return { out: `pod/${name} labeled` }
  }

  // ---------- describe / logs / exec ----------
  if (cmd === 'describe' && (rest[0] === 'pod' || rest[0] === 'pods' || rest[0] === 'po')) {
    const p = st.pods.find(p => p.name === rest[1]); if (!p) return { out: `Error from server (NotFound): pods "${rest[1] ?? ''}" not found`, err: true }
    const o = p.owner ? `ReplicaSet/${p.owner}` : '<none>'
    return { out: `Name:             ${p.name}\nNamespace:        default\nNode:             ${p.node}\nLabels:           ${Object.entries(p.labels).map(([k, v]) => `${k}=${v}`).join(', ')}\nStatus:           Running\nIP:               ${p.ip}\nControlled By:    ${o}\nContainers:\n  ${baseName(p.image)}:\n    Image:          ${p.image}\n    State:          Running\n    Restart Count:  ${p.restarts}\nEvents:\n  Type    Reason     Message\n  Normal  Scheduled  Successfully assigned default/${p.name} to ${p.node}\n  Normal  Pulled     Container image "${p.image}" already present on machine\n  Normal  Created    Created container ${baseName(p.image)}\n  Normal  Started    Started container ${baseName(p.image)}` }
  }
  if (cmd === 'logs') {
    const p = st.pods.find(p => p.name === rest[0]); if (!p) return { out: `Error from server (NotFound): pods "${rest[0] ?? ''}" not found`, err: true }
    return { out: baseName(p.image) === 'mongo' ? '{"t":"…","s":"I","c":"NETWORK","msg":"Waiting for connections","attr":{"port":27017}}' : baseName(p.image) === 'nginx' ? '/docker-entrypoint.sh: Configuration complete; ready for start up' : `(Logs von ${p.image})` }
  }
  if (cmd === 'exec') {
    const i = rest.indexOf('--'); const p = st.pods.find(p => p.name === rest.find(a => !a.startsWith('-')))
    if (!p) return { out: `Error from server (NotFound): pods "${rest.find(a => !a.startsWith('-')) ?? ''}" not found`, err: true }
    if (i < 0) return { out: 'error: you must specify at least one command for the container (nach `--`)', err: true }
    const c = rest.slice(i + 1).join(' ')
    if (/^\/?(bin\/)?(ba)?sh$/.test(c)) return { out: `root@${p.name}:/#  (interaktive Shell – im Simulator nur angedeutet; mit "exit" verlässt du sie)` }
    if (c === 'ls') return { out: 'bin  boot  dev  etc  home  lib  proc  root  run  sbin  tmp  usr  var' }
    return { out: `(Befehl "${c}" im Container ausgeführt)` }
  }
  return { out: `Befehl "${line}" wird in diesem Labor nicht unterstützt.`, err: true }
}

// ---------- Zielprüfung ----------
export function checkGoal(st: SimState, g: LabGoal): boolean {
  switch (g.t) {
    case 'deploy': { const d = st.deploys.find(d => d.name === g.name); if (!d) return false
      const running = st.pods.filter(p => st.rs.find(r => r.name === p.owner)?.deploy === d.name).length
      return (g.image === undefined || d.image === g.image) && (g.replicas === undefined || (d.replicas === g.replicas && running === g.replicas)) }
    case 'noDeploy': return !st.deploys.some(d => d.name === g.name)
    case 'pods': return st.pods.filter(p => p.labels[g.label[0]] === g.label[1]).length === g.n
    case 'noPod': return !st.pods.some(p => p.name === g.name)
    case 'deleted': return st.deletedPods >= g.n
    case 'peak': return (st.peak[g.deploy] ?? 0) >= g.n
    case 'orphans': return st.pods.filter(p => p.owner === null).length === g.n
    case 'rsCount': return st.rs.filter(r => r.deploy === g.deploy).length === g.n
    case 'ran': return st.history.some(h => new RegExp(g.re).test(h))
  }
}

/** Ersetzt `<pod:NAME>` in einer Musterlösung durch echte (deterministische) Pod-Namen des Simulators. */
export function expandSolution(seed: LabSeed, cmds: string[]): string[] {
  const st = newSim(seed)
  return cmds.map(c => {
    const out = c.replace(/<pod:([\w-]+)>/g, (_, d) => st.pods.find(p => st.rs.find(r => r.name === p.owner)?.deploy === d)?.name ?? d)
    run(st, out)
    return out
  })
}
