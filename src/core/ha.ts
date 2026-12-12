// Sektor 18: Hochverfügbarkeit – mehrere Control-Plane-Knoten (API-Server aktiv/aktiv hinter einem Load Balancer,
// Controller-Manager/Scheduler per Leader Election), etcd-Cluster mit Raft/Quorum (stacked oder extern),
// Konfigurationsdateien (haproxy.cfg, kube-apiserver.service) und ein Vagrant-Lab (vagrant up/halt/ssh/status).
import type { SimState, Result } from './kubesim'
import type { LabGoal, LabSeed } from './types'
import type { Hooks } from './ops'
import { nodeDown, nodeUp } from './ops'
import { ensureSec } from './pki'

export type HSeed = NonNullable<LabSeed['ha']>
export interface HMember { name: string; ip: string; up: boolean; etcd: boolean; api: boolean; cm: boolean; sch: boolean; kube: boolean; run: { etcd: boolean; api: boolean; cm: boolean; sch: boolean } }
interface HX {
  seed: HSeed; members: HMember[]; lb?: { name: string; ip: string; up: boolean; ha: boolean; live: string[] }
  files: Record<string, Record<string, string>>; live: Record<string, string[]>
  leader: string; term: number; kv: Record<string, string>
  lease: Record<'kube-controller-manager' | 'kube-scheduler', { holder: string; lostAt?: number; since: number }>
  vms: { name: string; state: 'not created' | 'running' | 'poweroff' }[]
  rr: number; started: boolean
}
const hx = (st: SimState): HX => {
  const s = ensureSec(st) as unknown as { h?: HX }
  return (s.h ??= { seed: {}, members: [], files: {}, live: {}, leader: '', term: 1, kv: {}, lease: { 'kube-controller-manager': { holder: '', since: 0 }, 'kube-scheduler': { holder: '', since: 0 } }, vms: [], rr: 0, started: false })
}
export const haOn = (st: SimState) => { const h = hx(st); return h.members.length > 0 || h.vms.length > 0 || !!h.lb }
const words = (line: string) => (line.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? []).map(t => t.replace(/^(["'])(.*)\1$/, '$2'))
const ok = (out: string): Result => ({ out })
const fail = (out: string): Result => ({ out, err: true })
const uid = (s: string) => { let h = 2166136261; let o = ''; for (let i = 0; i < 32; i++) { for (const c of s + i) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; o += '0123456789abcdef'[h % 16]; if ([7, 11, 15, 19].includes(i)) o += '-' } return o }
const mid = (name: string) => { let h = 2166136261; let o = ''; for (let i = 0; i < 16; i++) { for (const c of name + i) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; o += '0123456789abcdef'[h % 16] } return o }

// ---------- Init ----------
export function haInit(st: SimState, seed: HSeed) {
  const h = hx(st); h.seed = seed
  seed.members?.forEach((m, i) => {
    const isNode = st.nodes.some(n => n.name === m.name)
    h.members.push({ name: m.name, ip: m.ip ?? `192.168.56.${11 + i}`, up: !seed.down?.includes(m.name), etcd: m.etcd ?? true, api: m.api ?? true, cm: m.cm ?? true, sch: m.sch ?? true, kube: isNode, run: { etcd: m.etcd ?? true, api: m.api ?? true, cm: m.cm ?? true, sch: m.sch ?? true } })
  })
  if (seed.lb) h.lb = { name: seed.lb.name ?? 'lb01', ip: '192.168.56.10', up: true, ha: true, live: [] }
  h.vms = (seed.vagrant?.vms ?? []).map(name => ({ name, state: seed.vagrant?.created === false ? 'not created' : (seed.down?.includes(name) ? 'poweroff' : 'running') }))
  for (const m of h.members) {
    if (m.api) h.files[m.name] = { '/etc/systemd/system/kube-apiserver.service': apiUnit(h, m, seed.etcdServers?.[m.name]) }
    if (m.etcd && !m.api) h.files[m.name] = { '/etc/systemd/system/etcd.service': '' }
  }
  for (const m of h.members) if (m.etcd) (h.files[m.name] ??= {})['/etc/systemd/system/etcd.service'] = etcdUnit(h, m)
  if (h.lb) {
    const be = seed.lb!.backends ?? h.members.filter(m => m.api).map(m => m.name)
    h.files[h.lb.name] = { '/etc/haproxy/haproxy.cfg': haproxyCfg(h, be) }
    h.lb.live = backends(h)
  }
  for (const m of h.members) h.live[m.name] = etcdServers(h, m)
  h.lease['kube-controller-manager'] = { holder: '', since: st.t }; h.lease['kube-scheduler'] = { holder: '', since: st.t }
  for (const m of h.members) if (!m.up && m.kube) { const n = st.nodes.find(x => x.name === m.name); if (n) nodeDown(st, n) }
  for (const e of seed.stopped ?? []) { const [n, u] = e.split(':'); const m = h.members.find(x => x.name === n); if (m) setSvc(m, u, false) }
  raft(h); elect(st, true)
}
const etcdMembers = (h: HX) => h.members.filter(m => m.etcd)
const apiUnit = (h: HX, m: HMember, servers?: string[]) => {
  const eps = (servers ?? h.members.filter(x => x.etcd).map(x => x.name)).map(n => { const mm = h.members.find(x => x.name === n); return `https://${mm?.ip ?? n}:2379` }).join(',')
  return `[Service]\nExecStart=/usr/local/bin/kube-apiserver \\\\\n   --advertise-address=${m.ip} \\\\\n   --allow-privileged=true \\\\\n   --apiserver-count=${h.members.filter(x => x.api).length} \\\\\n   --etcd-cafile=/var/lib/kubernetes/ca.pem \\\\\n   --etcd-keyfile=/var/lib/kubernetes/kubernetes-key.pem \\\\\n   --etcd-servers=${eps}\n`
}
const etcdUnit = (h: HX, m: HMember) => `[Unit]\nDescription=etcd key-value store\n\n[Service]\nExecStart=/usr/local/bin/etcd \\\\\n--name ${m.name} \\\\\n--data-dir /var/lib/etcd \\\\\n--listen-client-urls https://${m.ip}:2379,https://127.0.0.1:2379 \\\\\n--advertise-client-urls https://${m.ip}:2379 \\\\\n--listen-peer-urls https://${m.ip}:2380 \\\\\n--initial-advertise-peer-urls https://${m.ip}:2380 \\\\\n--initial-cluster "${etcdMembers(h).map(x => `${x.name}=https://${x.ip}:2380`).join(',')}" \\\\\n--initial-cluster-state new\nRestart=on-failure\n`
const haproxyCfg = (h: HX, be: string[]) => `frontend kubernetes\n    bind ${h.lb!.ip}:6443\n    mode tcp\n    default_backend kube-apiservers\n\nbackend kube-apiservers\n    mode tcp\n    balance roundrobin\n${be.map(n => `    server ${n} ${h.members.find(m => m.name === n)?.ip ?? n}:6443 check`).join('\n')}\n`
const parseBackends = (text: string) => [...text.matchAll(/^\s*server\s+(\S+)\s+\S+:6443/gm)].map(m => m[1])
const backends = (h: HX) => parseBackends(h.files[h.lb!.name]?.['/etc/haproxy/haproxy.cfg'] ?? '')
function etcdServers(h: HX, m: HMember): string[] {
  const t = h.files[m.name]?.['/etc/systemd/system/kube-apiserver.service'] ?? ''
  const mm = /--etcd-servers=(\S+)/.exec(t); if (!mm) return []
  return mm[1].replace(/\\+$/, '').split(',').map(u => { const ip = /https?:\/\/([^:/]+)/.exec(u)?.[1] ?? u; return h.members.find(x => x.ip === ip || x.name === ip)?.name ?? ip })
}

// ---------- Raft & Leases ----------
export const quorumOf = (n: number) => Math.floor(n / 2) + 1
const etcdUp = (h: HX) => etcdMembers(h).filter(m => m.up && m.run.etcd)
export const hasQuorum = (h: HX) => { const n = etcdMembers(h).length; return n === 0 || etcdUp(h).length >= quorumOf(n) }
function raft(h: HX) {
  const up = etcdUp(h)
  if (!hasQuorum(h) || !up.length) { h.leader = ''; return }
  if (!h.leader || !up.some(m => m.name === h.leader)) { h.leader = up[0].name; h.term++ }
}
const apiAlive = (m: HMember) => m.up && m.api && m.run.api
const apiFunctional = (h: HX, m: HMember) => apiAlive(m) && hasQuorum(h) && (h.live[m.name] ?? []).some(n => h.members.find(x => x.name === n)?.up && h.members.find(x => x.name === n)?.run.etcd)
const lbBackends = (h: HX) => h.lb ? (h.lb.live ?? []).map(n => h.members.find(m => m.name === n)).filter((m): m is HMember => !!m) : []
/** Welcher API-Server beantwortet kubectl? */
function entry(h: HX): { m?: HMember; res?: Result } {
  if (h.lb) {
    if (!h.lb.up) return { res: fail(`Unable to connect to the server: dial tcp ${h.lb.ip}:6443: i/o timeout`) }
    if (!h.lb.ha) return { res: fail(`The connection to the server ${h.lb.name}:6443 was refused - did you specify the right host or port?`) }
    const be = lbBackends(h).filter(apiAlive)
    if (!be.length) return { res: fail('Error from server (ServiceUnavailable): the server is currently unable to handle the request') }
    const f = be.filter(m => apiFunctional(h, m)); if (!f.length) return { res: fail('Error from server (Timeout): the server was unable to return a response in the time allotted by the timeout parameter (etcdserver: request timed out)') }
    return { m: f[h.rr % f.length] }
  }
  const m = h.members.find(x => x.api); if (!m) return {}
  if (!m.up) return { res: fail(`Unable to connect to the server: dial tcp ${m.ip}:6443: i/o timeout`) }
  if (!m.api) return { res: fail(`The connection to the server ${m.ip}:6443 was refused - did you specify the right host or port?`) }
  if (!apiFunctional(h, m)) return { res: fail('Error from server (Timeout): the server was unable to return a response in the time allotted by the timeout parameter (etcdserver: request timed out)') }
  return { m }
}
export function haGate(st: SimState): Result | null {
  const h = hx(st); if (!h.members.some(m => m.api)) return null
  return entry(h).res ?? null
}
const svcOf = (m: HMember, u: string) => u === 'etcd' ? m.run.etcd : u === 'kube-apiserver' ? m.run.api : u === 'kube-controller-manager' ? m.run.cm : m.run.sch
function elect(st: SimState, init = false) {
  const h = hx(st)
  for (const name of ['kube-controller-manager', 'kube-scheduler'] as const) {
    const l = h.lease[name]; const key = name === 'kube-scheduler' ? 'sch' : 'cm'
    const cur = h.members.find(m => m.name === l.holder)
    const alive = !!cur && cur.up && cur.run[key]
    const writable = hasQuorum(h) && h.members.some(m => apiFunctional(h, m))
    if (alive) { l.lostAt = undefined; continue }
    if (!writable) continue
    if (l.holder && !init) { if (l.lostAt === undefined) l.lostAt = st.t; if (st.t - l.lostAt < 15) continue }
    const next = h.members.find(m => m.up && m[key] && m.run[key]); l.holder = next?.name ?? ''; l.lostAt = undefined; l.since = st.t
  }
}
export function haTick(st: SimState) { const h = hx(st); if (!haOn(st)) return; raft(h); elect(st) }

// ---------- Befehle ----------
const hostOf = (h: HX, st: SimState) => st.host ? (h.members.find(m => m.name === st.host) ?? (h.lb && h.lb.name === st.host ? h.lb : undefined)) : undefined
const UNITS = ['etcd', 'kube-apiserver', 'kube-controller-manager', 'kube-scheduler']
function setDown(st: SimState, h: HX, name: string) {
  const m = h.members.find(x => x.name === name)
  if (m) m.up = false; else if (h.lb && h.lb.name === name) h.lb.up = false
  const nd = st.nodes.find(x => x.name === name); if (nd) nodeDown(st, nd)
  const v = h.vms.find(x => x.name === name); if (v && v.state === 'running') v.state = 'poweroff'
}
function setUp(st: SimState, h: HX, name: string) {
  const m = h.members.find(x => x.name === name)
  if (m) m.up = true; else if (h.lb && h.lb.name === name) h.lb.up = true
  const nd = st.nodes.find(x => x.name === name); if (nd) nodeUp(st, nd)
  const v = h.vms.find(x => x.name === name); if (v) v.state = 'running'
  if (m) h.live[m.name] = etcdServers(h, m)
  if (h.lb && h.lb.name === name) h.lb.live = backends(h)
  raft(h); elect(st)
}
const unitText = (st: SimState, h: HX, host: string, u: string) => {
  const m = h.members.find(x => x.name === host); const lb = h.lb && h.lb.name === host
  const on = u === 'haproxy' ? !!lb && h.lb!.ha : !!m && svcOf(m, u)
  const desc: Record<string, string> = { etcd: 'etcd key-value store', 'kube-apiserver': 'Kubernetes API Server', 'kube-controller-manager': 'Kubernetes Controller Manager', 'kube-scheduler': 'Kubernetes Scheduler', haproxy: 'HAProxy Load Balancer' }
  return `● ${u}.service - ${desc[u]}\n     Loaded: loaded (/etc/systemd/system/${u}.service; enabled)\n     Active: ${on ? 'active (running) since Thu 2025-01-09 10:00:00 UTC; ' + Math.max(1, Math.round(st.t / 60)) + 'min ago' : 'inactive (dead)'}`
}
function fileCmd(st: SimState, h: HX, host: string, line: string, a: string[]): Result | null {
  const f = h.files[host]; if (!f) return null
  if (a[0] === 'cat' && a[1] && f[a[1]] !== undefined) return ok(f[a[1]].replace(/\\\\/g, '\\').trimEnd())
  if (a[0] === 'cat' && a[1] && /^\/(etc|var)\//.test(a[1])) return fail(`cat: ${a[1]}: No such file or directory`)
  if (a[0] === 'sed' && a[1] === '-i') {
    const raw = /^sed\s+-i\s+(['"])(.*)\1\s+(\S+)\s*$/.exec(line); const fname = raw ? raw[3] : a[3]
    if (!fname || f[fname] === undefined) return fail(`sed: can't read ${fname ?? ''}: No such file or directory`)
    const mm = /^s([/#|,])(.+?)\1(.*?)\1g?$/.exec(raw ? raw[2] : (a[2] ?? '')); if (!mm) return fail('Nutzung im Labor: sed -i \'s/ALT/NEU/\' DATEI')
    const [, , from, to] = mm; if (!f[fname].includes(from)) return fail(`sed: "${from}" kommt in ${fname} nicht vor (Datei unverändert)`)
    f[fname] = f[fname].split(from).join(to); return ok('')
  }
  const ap = /^(?:echo|printf)\s+(['"])(.*)\1\s*>>\s*(\S+)\s*$/.exec(line) ?? /^(?:echo|printf)\s+(['"])(.*)\1\s*\|\s*tee\s+-a\s+(\S+)\s*$/.exec(line)
  if (ap) {
    const fname = ap[3]; if (f[fname] === undefined) return fail(`bash: ${fname}: No such file or directory`)
    const txt = ap[2].replace(/\\n/g, '\n'); f[fname] = f[fname].replace(/\n*$/, '\n') + txt + '\n'; return ok('')
  }
  return null
}
const flagv = (a: string[], k: string) => { const i = a.findIndex(x => x === k || x.startsWith(k + '=')); if (i < 0) return undefined; return a[i].includes('=') ? a[i].split('=').slice(1).join('=') : a[i + 1] }

export function haCmd(st: SimState, line0: string, a0: string[], H: Hooks): Result | null {
  const h = hx(st); if (!haOn(st)) return null
  let a = a0[0] === 'sudo' ? a0.slice(1) : a0; const line = line0.replace(/^sudo\s+/, '')
  const env: Record<string, string> = {}
  while (a.length && /^[A-Z_]+=\S*$/.test(a[0])) { const [k, ...v] = a[0].split('='); env[k] = v.join('='); a = a.slice(1) }
  const cmd = a[0]; if (!cmd) return null
  const host = hostOf(h, st); const mem = host && 'etcd' in host ? host as HMember : undefined
  const names = [...h.members.map(m => m.name), ...(h.lb ? [h.lb.name] : [])]
  // vagrant / virsh (auf dem Host-Rechner)
  if ((cmd === 'vagrant' || cmd === 'virsh') && h.vms.length) {
    if (st.host) return fail(`${cmd}: command not found (läuft auf deinem Rechner, nicht in einer VM – erst \`exit\`)`)
    if (cmd === 'virsh') return a[1] === 'list' ? ok(H.table([['Id', 'Name', 'State'], ...h.vms.filter(v => v.state !== 'not created').map((v, i) => [v.state === 'running' ? String(i + 1) : '-', `vagrant-kubeadm-kubernetes_${v.name}`, v.state === 'running' ? 'running' : 'shut off'])])) : fail('Dieser virsh-Befehl ist im Labor nicht verfügbar (virsh list --all).')
    const sub = a[1]; const tgt = a.slice(2).filter(x => !x.startsWith('-')); const sel = tgt.length ? tgt : h.vms.map(v => v.name)
    if (sub === '--version' || sub === 'version') return ok('Vagrant 2.4.1')
    if (sub === 'plugin') return ok('Installed the plugin \'vagrant-libvirt (0.12.2)\'!')
    if (['status', 'up', 'halt', 'destroy', 'ssh', 'reload'].includes(sub)) {
      for (const n of sel) if (!h.vms.some(v => v.name === n)) return fail(`The machine with the name '${n}' was not found configured for this Vagrant environment.`)
      if (sub === 'status') return ok(`Current machine states:\n\n${h.vms.map(v => `${v.name.padEnd(26)}${v.state} (libvirt)`).join('\n')}\n\n${h.vms.some(v => v.state === 'not created') ? 'The environment has not yet been created. Run `vagrant up` to\ncreate the environment. ' : 'This environment represents multiple VMs. The VMs are all listed\nabove with their current state. '}For more information about a specific\nVM, run \`vagrant status NAME\`.`)
      if (sub === 'ssh') {
        if (tgt.length !== 1) return fail('This command requires a specific VM name to target in a multi-VM environment.')
        const v = h.vms.find(x => x.name === tgt[0])!; if (v.state !== 'running') return fail(`The VM is not running. Run \`vagrant up ${v.name}\` first.`)
        st.host = v.name; return ok(`Welcome to Ubuntu 22.04 (${v.name}). Mit \`logout\` bzw. \`exit\` kehrst du auf deinen Rechner zurück.`)
      }
      const out: string[] = []
      for (const n of sel) {
        const v = h.vms.find(x => x.name === n)!
        if (sub === 'up' || sub === 'reload') { if (v.state === 'running' && sub === 'up') out.push(`==> ${n}: Domain is already running.`); else { out.push(`==> ${n}: Starting domain.`, `==> ${n}: Waiting for domain to get an IP address...`, `==> ${n}: Machine booted and ready!`); setUp(st, h, n) } }
        else if (sub === 'halt') { if (v.state === 'running') { out.push(`==> ${n}: Halting domain...`); setDown(st, h, n) } else out.push(`==> ${n}: Domain is not running.`) }
        else if (sub === 'destroy') { if (!a.includes('-f') && !a.includes('--force')) return fail('Destroy würde nachfragen (Bestätigung): im Labor `vagrant destroy -f` verwenden.'); if (v.state !== 'not created') { setDown(st, h, n); v.state = 'not created'; out.push(`==> ${n}: Removing domain...`) } }
      }
      st.t += 20; return ok(out.join('\n'))
    }
    return fail('Dieser vagrant-Befehl ist im Labor nicht verfügbar (status, up, halt, ssh, reload, destroy -f).')
  }
  // ssh zu HA-Hosts
  if (cmd === 'ssh' && a[1] && names.includes(a[1])) {
    const m = h.members.find(x => x.name === a[1]); if (m && !m.up) return fail(`ssh: connect to host ${a[1]} port 22: Connection timed out`)
    if (h.lb && h.lb.name === a[1] && !h.lb.up) return fail(`ssh: connect to host ${a[1]} port 22: Connection timed out`)
    if (m?.kube) return null
    st.host = a[1]; return ok(`Welcome to ${a[1]} (Ubuntu 22.04). Mit \`exit\` kehrst du zurück.`)
  }
  if (st.host && !host) return null
  const onlyHost = host && !(host as HMember).kube && !('etcd' in host && (host as HMember).kube)   // Host ohne Kubernetes-Node (lb, externes etcd)
  const hostName = host?.name
  if (cmd === 'exit' || cmd === 'logout') return null
  // curl gegen API-Server / Load Balancer
  if (cmd === 'curl') {
    const url = a.find(x => /^https?:\/\//.test(x)); const um = url && /^https?:\/\/([^:/]+):6443(\/\S*)?$/.exec(url)
    if (um) {
      const tgt = um[1]; const path = um[2] ?? '/'; const lbHit = h.lb && (tgt === h.lb.name || tgt === h.lb.ip); const mm = h.members.find(m => m.name === tgt || m.ip === tgt)
      if (!lbHit && !mm) return null
      let m: HMember | undefined = mm
      if (lbHit) {
        if (!h.lb!.up) return fail(`curl: (28) Failed to connect to ${tgt} port 6443 after 130000 ms: Connection timed out`)
        if (!h.lb!.ha) return fail(`curl: (7) Failed to connect to ${tgt} port 6443 after 2 ms: Couldn't connect to server`)
        const be = lbBackends(h).filter(apiAlive); if (!be.length) return ok('<html><body><h1>503 Service Unavailable</h1>\nNo server is available to handle this request.\n</body></html>')
        m = be[h.rr++ % be.length]
      }
      if (!m || !apiAlive(m)) return fail(`curl: (7) Failed to connect to ${tgt} port 6443 after 2 ms: Couldn't connect to server`)
      const via = lbHit ? `\n(Simulator: Antwort vom API-Server ${m.name} – der Load Balancer verteilt reihum.)` : ''
      if (/^\/(healthz|livez|readyz)/.test(path)) return apiFunctional(h, m) ? ok('ok' + via) : ok(`[+]ping ok\n[-]etcd failed: reason withheld\nhealthz check failed${via}`)
      if (path === '/version') return ok('{\n  "major": "1",\n  "minor": "30",\n  "gitVersion": "v1.30.0"\n}' + via)
      return ok('{"kind":"Status","status":"Failure","message":"Unauthorized","code":401}' + via)
    }
  }
  // kubectl: Leases
  if (cmd === 'kubectl' && onlyHost) return fail('kubectl: command not found (auf diesem Host ist es nicht installiert – melde dich auf einem Control-Plane-Node an)')
  if (cmd === 'kubectl') {
    const w = a.slice(1); const pos = w.filter((x, i) => !x.startsWith('-') && !(i > 0 && ['-n', '--namespace'].includes(w[i - 1]))); const all = w.includes('-A')
    const nsI = w.findIndex(x => x === '-n' || x === '--namespace'); const ns = nsI >= 0 ? w[nsI + 1] : 'default'
    if ((pos[0] === 'get' || pos[0] === 'describe') && /^leases?$/.test(pos[1] ?? '')) {
      const g = haGate(st); if (g) return g
      const rows = (Object.keys(h.lease) as (keyof HX['lease'])[]).filter(k => !pos[2] || pos[2] === k).map(k => [k, h.lease[k].holder ? `${h.lease[k].holder}_${uid(k + h.lease[k].holder)}` : '', H.age(st, h.lease[k].since)])
      if (!rows.length) return fail(`Error from server (NotFound): leases.coordination.k8s.io "${pos[2]}" not found`)
      if (!(ns === 'kube-system' || all)) return ok(`No resources found in ${ns} namespace.`)
      return ok(H.table([['NAME', 'HOLDER', 'AGE'], ...rows]))
    }
    return null
  }
  if (!host) return null
  // systemctl auf HA-Hosts
  if (cmd === 'systemctl') {
    const op = a[1]; const u = (a[2] ?? '').replace(/\.service$/, '')
    if (op === 'daemon-reload') return ok('')
    const known = [...UNITS, 'haproxy']
    if (!known.includes(u)) return onlyHost ? fail(`Failed to ${op} ${u}.service: Unit ${u}.service not found.`) : null
    const m = mem; const lb = h.lb && h.lb.name === host.name ? h.lb : undefined
    const nf = fail(`Failed to ${op} ${u}.service: Unit ${u}.service not found.`)
    if (u === 'haproxy') { if (!lb) return nf }
    else {
      if (!m) return nf
      const fl = h.files[m.name] ?? {}
      const present = u === 'etcd' ? fl['/etc/systemd/system/etcd.service'] !== undefined : fl['/etc/systemd/system/kube-apiserver.service'] !== undefined
      if (!present) return nf
    }
    if (op === 'status') return ok(unitText(st, h, host.name, u))
    if (op === 'is-active') return ok(lb ? (lb.ha ? 'active' : 'inactive') : svcOf(m!, u) ? 'active' : 'inactive')
    if (op === 'stop' || op === 'disable') { if (lb) lb.ha = false; else setSvc(m!, u, false) }
    else if (op === 'start' || op === 'restart' || op === 'reload' || op === 'enable') {
      if (op !== 'enable') {
        if (lb) { lb.ha = true; lb.live = backends(h) } else { setSvc(m!, u, true); if (u === 'kube-apiserver') h.live[m!.name] = etcdServers(h, m!) }
      }
    } else return fail(`Unknown operation ${op}.`)
    raft(h); elect(st); return ok('')
  }
  if ((cmd === 'shutdown' && !a.includes('-r')) || cmd === 'poweroff' || cmd === 'halt') {
    setDown(st, h, host.name); st.host = undefined
    return ok(`Connection to ${host.name} closed by remote host.\n(Simulator: Der Host ist ausgeschaltet.${h.vms.length ? ' Mit `vagrant up` startest du ihn wieder.' : ''})`)
  }
  const fc = fileCmd(st, h, host.name, line, a); if (fc) return fc
  // etcdctl
  if (cmd === 'etcdctl') {
    if (!mem || !mem.etcd) return fail('etcdctl: command not found (etcd läuft hier nicht – melde dich per `ssh` auf einem etcd-Host an)')
    if (!mem.up || !mem.run.etcd) return fail('{"level":"warn","msg":"retrying of unary invoker failed"}\nError: context deadline exceeded  (der etcd-Dienst läuft hier nicht)')
    if (env.ETCDCTL_API && env.ETCDCTL_API !== '3') return fail('Error: etcdctl im v2-Modus – setze ETCDCTL_API=3.')
    const w = a.slice(1); const sub = w[0]; const rest = w.slice(1); const pos = rest.filter((x, i) => !x.startsWith('-') && !(i > 0 && ['-w', '--write-out', '--endpoints'].includes(rest[i - 1])))
    const table = flagv(rest, '-w') === 'table' || flagv(rest, '--write-out') === 'table'
    const mem2 = etcdMembers(h); const q = quorumOf(mem2.length)
    if (sub === 'version') return ok('etcdctl version: 3.5.12\nAPI version: 3.5')
    if (sub === 'export') return null
    if (sub === 'member' && rest[0] === 'list') {
      const rows = mem2.map(m => [mid(m.name), 'started', m.name, `https://${m.ip}:2380`, `https://${m.ip}:2379`, 'false'])
      if (!hasQuorum(h)) return fail('Error: context deadline exceeded')
      return ok(table ? H.table([['ID', 'STATUS', 'NAME', 'PEER ADDRS', 'CLIENT ADDRS', 'IS LEARNER'], ...rows]) : rows.map(r => r.join(', ')).join('\n'))
    }
    if (sub === 'endpoint' && (rest[0] === 'health' || rest[0] === 'status')) {
      const cl = rest.includes('--cluster'); const ep = flagv(rest, '--endpoints')
      const list = cl ? mem2 : ep ? ep.split(',').map(u => mem2.find(m => u.includes(m.ip))).filter((m): m is HMember => !!m) : [mem]
      if (rest[0] === 'health') {
        const lines = list.map(m => m.up && m.run.etcd && hasQuorum(h) ? `https://${m.ip}:2379 is healthy: successfully committed proposal: took = ${(2 + (m.name.length % 5) * 0.7).toFixed(1)}ms` : `https://${m.ip}:2379 is unhealthy: failed to commit proposal: context deadline exceeded`)
        const bad = list.some(m => !(m.up && m.run.etcd && hasQuorum(h))); return bad ? { out: lines.join('\n') + '\nError: unhealthy cluster', err: true } : ok(lines.join('\n'))
      }
      const rows = list.filter(m => m.up && m.run.etcd).map(m => [`https://${m.ip}:2379`, mid(m.name), '3.5.12', '4.6 MB', String(h.leader === m.name), 'false', String(h.term), String(1200 + Math.round(st.t / 9))])
      if (!rows.length) return fail('Error: context deadline exceeded')
      return ok(H.table([['ENDPOINT', 'ID', 'VERSION', 'DB SIZE', 'IS LEADER', 'IS LEARNER', 'RAFT TERM', 'RAFT INDEX'], ...rows]))
    }
    if (sub === 'put') { if (!pos[1]) return fail('Error: etcdctl put braucht Schlüssel und Wert'); if (!hasQuorum(h) || !h.leader) return fail(`{"level":"warn","msg":"retrying of unary invoker failed","error":"rpc error: code = DeadlineExceeded desc = context deadline exceeded"}\nError: context deadline exceeded  (kein Quorum: ${etcdUp(h).length} von ${mem2.length} Knoten erreichbar, nötig sind ${q})`); h.kv[pos[0]] = pos.slice(1).join(' '); return ok('OK') }
    if (sub === 'get') {
      if (!hasQuorum(h) || !h.leader) return fail(`Error: context deadline exceeded  (kein Quorum: ${etcdUp(h).length} von ${mem2.length} Knoten erreichbar, nötig sind ${q})`)
      const key = pos[0]; if (!key) return fail('Error: etcdctl get braucht einen Schlüssel')
      const keys = Object.keys(h.kv).filter(k => rest.includes('--prefix') ? k.startsWith(key) : k === key).sort()
      return ok(rest.includes('--keys-only') ? keys.join('\n') : keys.map(k => `${k}\n${h.kv[k]}`).join('\n'))
    }
    return fail('Dieser etcdctl-Befehl ist im Labor nicht verfügbar (version, member list, endpoint health|status [--cluster] [-w table], put, get).')
  }
  if (onlyHost && ['kubectl', 'kubeadm', 'kubelet', 'crictl'].includes(cmd)) return fail(`${cmd}: command not found (auf diesem Host ist es nicht installiert)`)
  void hostName
  if (onlyHost) return fail(`${cmd}: Befehl nicht verfügbar. Auf diesem Host (${host.name}) gibt es im Labor: systemctl, etcdctl, cat, sed -i, echo >>, curl, exit.`)
  return null
}
function setSvc(m: HMember, u: string, on: boolean) { if (u === 'etcd') m.run.etcd = on; else if (u === 'kube-apiserver') m.run.api = on; else if (u === 'kube-controller-manager') m.run.cm = on; else if (u === 'kube-scheduler') m.run.sch = on }

// ---------- Ziele ----------
export function haGoal(st: SimState, g: LabGoal): boolean | undefined {
  const gg = g as unknown as Record<string, unknown>; const h = hx(st)
  switch (g.t as string) {
    case 'hetcd': {
      const up = etcdUp(h).length
      if (gg.up !== undefined && up !== gg.up) return false
      if (gg.quorum !== undefined && hasQuorum(h) !== gg.quorum) return false
      if (gg.leader !== undefined && (gg.leader === 'any' ? !h.leader : gg.leader === 'none' ? !!h.leader : h.leader !== gg.leader)) return false
      if (gg.members !== undefined && etcdMembers(h).length !== gg.members) return false
      return true
    }
    case 'hsvc': { const m = h.members.find(x => x.name === gg.host); if (gg.unit === 'haproxy') return !!h.lb && h.lb.name === gg.host && h.lb.ha === (gg.active !== false) && h.lb.up; return !!m && (m.up && svcOf(m, String(gg.unit))) === (gg.active !== false) }
    case 'hlease': {
      const l = h.lease[gg.name as 'kube-scheduler']; if (!l) return false
      if (gg.holder !== undefined && l.holder !== gg.holder) return false
      if (gg.notHolder !== undefined && l.holder === gg.notHolder) return false
      return gg.any === true ? !!l.holder : true
    }
    case 'hlb': {
      if (!h.lb) return false
      if (gg.backends !== undefined && (h.lb.live?.length ?? 0) !== gg.backends) return false
      if (gg.ok !== undefined) { const e = entry(h); if (!!e.m !== gg.ok) return false }
      if (gg.up !== undefined && (h.lb.up && h.lb.ha) !== gg.up) return false
      return true
    }
    case 'hapi': { const m = h.members.find(x => x.name === gg.host); if (!m) return false; if (gg.etcd !== undefined && (h.live[m.name] ?? []).length !== gg.etcd) return false; if (gg.ok !== undefined && apiFunctional(h, m) !== gg.ok) return false; return true }
    case 'hvm': { const v = h.vms.find(x => x.name === gg.name); return !!v && v.state === gg.state }
    case 'hkube': { const e = entry(h); return (!!e.m || (!e.res && !h.members.some(m => m.api))) === (gg.ok !== false) }
    case 'hkv': return h.kv[String(gg.key)] !== undefined && (gg.value === undefined || h.kv[String(gg.key)] === gg.value)
  }
  return undefined
}

// ---------- Ansicht für Diagramme ----------
export function haView(st: SimState) {
  const h = hx(st)
  return {
    members: h.members.map(m => ({ name: m.name, up: m.up, etcd: m.up && m.run.etcd, api: m.up && m.run.api, cm: m.up && m.run.cm, sch: m.up && m.run.sch })),
    leader: h.leader, term: h.term, quorum: hasQuorum(h), total: etcdMembers(h).length, upCount: etcdUp(h).length,
    leases: { cm: h.lease['kube-controller-manager'].holder, sch: h.lease['kube-scheduler'].holder },
    entry: entry(h),
  }
}
/** Größenempfehlung laut Quelle 9.1 (AWS-Beispiel, gilt laut Quelle auch On-Prem) */
export const SIZING: { max: number; type: string; res: string }[] = [
  { max: 5, type: 'm3.medium', res: '1 vCPU, 3,75 GB RAM' }, { max: 10, type: 'm3.large', res: '2 vCPU, 7,5 GB RAM' }, { max: 100, type: 'm3.xlarge', res: '4 vCPU, 15 GB RAM' },
  { max: 250, type: 'm3.2xlarge', res: '8 vCPU, 30 GB RAM' }, { max: 500, type: 'c4.4xlarge', res: '16 vCPU, 30 GB RAM' }, { max: Infinity, type: 'c4.8xlarge', res: '36 vCPU, 60 GB RAM' },
]
export const sizingFor = (nodes: number) => SIZING.find(s => nodes <= s.max)!
export const LIMITS = { nodes: 5000, pods: 150000, containers: 300000 }
