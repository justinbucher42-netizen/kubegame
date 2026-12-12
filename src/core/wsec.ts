// Sektor 14: Workload-Sicherheit – Registry-Zugang (imagePullSecrets), Linux-Benutzer/Capabilities/SecurityContext,
// NetworkPolicies mit Verbindungsprüfung, Mini-`docker` am Arbeitsplatz.
import type { SimState, Result, SPod } from './kubesim'
import type { LabGoal, LabSeed } from './types'
import type { Hooks } from './ops'
import { asMap, asList, str, parseYaml } from './sched'
import { b64enc, b64dec } from './config'
import { ensureSec } from './pki'
import { fsExec, dockerEnv, parseDockerMounts, type DMount } from './vol'

type YM = Record<string, unknown>
export type WSeed = NonNullable<LabSeed['wsec']>
export interface NPol { name: string; ns: string; spec: YM; text: string; created: number }
interface DCont { id: string; image: string; running: boolean; ctx: Ctx; cmd: string[]; name?: string; vm?: DMount[]; layer?: Record<string, string>; rm?: boolean }
interface WX { seed: WSeed; nsLabels: Record<string, Record<string, string>>; pols: NPol[]; fails: Record<string, 'pull' | 'cfg'>; saPull: Record<string, string[]>; docker: DCont[]; dseq: number; logins: string[] }
export const wx = (st: SimState): WX => {
  const s = ensureSec(st) as unknown as { w?: WX }
  return (s.w ??= { seed: {}, nsLabels: {}, pols: [], fails: {}, saPull: {}, docker: [], dseq: 0, logins: [] })
}
export const wsecInit = (st: SimState, seed: WSeed) => { wx(st).seed = seed }

// ---------- Capabilities ----------
export const CAPS = ['CHOWN', 'DAC_OVERRIDE', 'DAC_READ_SEARCH', 'FOWNER', 'FSETID', 'KILL', 'SETGID', 'SETUID', 'SETPCAP', 'LINUX_IMMUTABLE', 'NET_BIND_SERVICE', 'NET_BROADCAST', 'NET_ADMIN', 'NET_RAW', 'IPC_LOCK', 'IPC_OWNER', 'SYS_MODULE', 'SYS_RAWIO', 'SYS_CHROOT', 'SYS_PTRACE', 'SYS_PACCT', 'SYS_ADMIN', 'SYS_BOOT', 'SYS_NICE', 'SYS_RESOURCE', 'SYS_TIME', 'SYS_TTY_CONFIG', 'MKNOD', 'LEASE', 'AUDIT_WRITE', 'AUDIT_CONTROL', 'SETFCAP', 'MAC_OVERRIDE', 'MAC_ADMIN', 'SYSLOG', 'WAKE_ALARM', 'BLOCK_SUSPEND', 'AUDIT_READ', 'PERFMON', 'BPF', 'CHECKPOINT_RESTORE']
export const DEFAULT_CAPS = ['CHOWN', 'DAC_OVERRIDE', 'FSETID', 'FOWNER', 'MKNOD', 'NET_RAW', 'SETGID', 'SETUID', 'SETFCAP', 'SETPCAP', 'NET_BIND_SERVICE', 'SYS_CHROOT', 'KILL', 'AUDIT_WRITE']
const capHex = (s: Set<string>) => { let m = 0n; CAPS.forEach((c, i) => { if (s.has(c)) m |= 1n << BigInt(i) }); return m.toString(16).padStart(16, '0') }
const capNames = (hex: string) => { const m = BigInt('0x' + hex.replace(/^0x/i, '')); return CAPS.filter((_, i) => (m >> BigInt(i)) & 1n).map(c => 'cap_' + c.toLowerCase()) }
const normCap = (c: string) => c.toUpperCase().replace(/^CAP_/, '')
export const effectiveCaps = (caps: string[] | undefined, add: string[], drop: string[], priv: boolean): Set<string> => {
  if (priv) return new Set(CAPS)
  const s = new Set(caps ?? DEFAULT_CAPS)
  for (const d of drop.map(normCap)) { if (d === 'ALL') s.clear(); else s.delete(d) }
  for (const a of add.map(normCap)) { if (a === 'ALL') CAPS.forEach(c => s.add(c)); else s.add(a) }
  return s
}

// ---------- Ausführungskontext (Pod-Container oder docker-Container) ----------
interface Ctx { uid: number; gid: number; groups: number[]; caps: Set<string>; priv: boolean; ro: boolean; mounts: string[]; ape: boolean; nonRoot?: boolean; argv: string[]; image: string; host: string }
const imageBase = (img: string) => img.replace(/^[^/]*\.[^/]*\//, '').replace(/:[^/:]*$/, '').split('/').pop() ?? img
const imageUser = (st: SimState, img: string) => wx(st).seed.imageUsers?.[imageBase(img)] ?? wx(st).seed.imageUsers?.[img] ?? 0
const defCmd = (img: string) => imageBase(img) === 'nginx' ? ['nginx:', 'master', 'process', 'nginx', '-g', 'daemon', 'off;'] : ['sleep', '3600']
export function podCtx(st: SimState, p: SPod, cn?: string): Ctx {
  const raw = (p.spec?.raw ?? {}) as YM; const cs = asList(raw.containers as never).map(c => asMap(c as never) as YM)
  const c = (cn ? cs.find(x => str(x.name as never) === cn) : cs[0]) ?? {}
  const psc = asMap(raw.securityContext as never) as YM; const csc = asMap(c.securityContext as never) as YM; const cap = asMap(csc.capabilities as never) as YM
  const image = (cn ? p.spec?.cnames?.find(x => x.name === cn)?.image : p.spec?.cnames?.[0]?.image) ?? p.image
  const num = (v: unknown) => (typeof v === 'number' ? v : undefined)
  const uid = num(csc.runAsUser) ?? num(psc.runAsUser) ?? imageUser(st, image)
  const gid = num(csc.runAsGroup) ?? num(psc.runAsGroup) ?? 0
  const priv = csc.privileged === true
  const lst = (v: unknown) => asList(v as never).map(x => String(x))
  const fsg = num(psc.fsGroup); const sup = asList(psc.supplementalGroups as never).filter(x => typeof x === 'number') as number[]
  const cmd = lst(c.command).concat(lst(c.args))
  return { uid, gid, groups: [...new Set([gid, ...(fsg !== undefined ? [fsg] : []), ...sup])], caps: effectiveCaps(undefined, lst(cap.add), lst(cap.drop), priv), priv, ro: csc.readOnlyRootFilesystem === true, ape: csc.allowPrivilegeEscalation !== false && !priv ? true : csc.allowPrivilegeEscalation !== false, mounts: asList(c.volumeMounts as never).map(m => str(asMap(m as never).mountPath as never) ?? '').filter(Boolean), nonRoot: (csc.runAsNonRoot ?? psc.runAsNonRoot) as boolean | undefined, argv: cmd.length ? cmd : defCmd(image), image, host: p.name }
}
const gname = (n: number) => (n === 0 ? `${n}(root)` : String(n))
const effSet = (c: Ctx) => (c.uid === 0 ? c.caps : new Set<string>())
const NOPERM = 'Operation not permitted'
/** Führt einen Befehl im Container aus. `undefined` = Befehl unbekannt (soll der übliche Pfad behandeln). */
function inContainer(c: Ctx, argv: string[]): Result | undefined {
  const [cmd, ...a] = argv; const eff = effSet(c)
  const need = (cap: string, msg: string): Result | null => (eff.has(cap) ? null : { out: msg, err: true })
  switch (cmd) {
    case 'id': return { out: `uid=${gname(c.uid)} gid=${gname(c.gid)} groups=${c.groups.map(gname).join(',')}` }
    case 'whoami': return c.uid === 0 ? { out: 'root' } : { out: `whoami: cannot find name for user ID ${c.uid}`, err: true }
    case 'ps': { const u = c.uid === 0 ? 'root' : String(c.uid); const cm = c.argv.join(' '); return { out: `USER  PID %CPU %MEM    VSZ   RSS TTY   STAT START TIME COMMAND\n${u.padEnd(5)} 1  0.0  0.0   2792  1024 ?     Ss   09:00 0:00 ${cm}\n${u.padEnd(5)} 17  0.0  0.0   7640  3328 ?     Rs   09:01 0:00 ps ${a.join(' ')}`.trimEnd() } }
    case 'cat': case 'grep': {
      if (!argv.some(x => x === '/proc/1/status')) return undefined
      const lines = [`Name:\t${c.argv[0].replace(/^.*\//, '').replace(/:$/, '')}`, `Uid:\t${c.uid}\t${c.uid}\t${c.uid}\t${c.uid}`, `Gid:\t${c.gid}\t${c.gid}\t${c.gid}\t${c.gid}`, `NoNewPrivs:\t${c.ape ? 0 : 1}`, `CapInh:\t${'0'.repeat(16)}`, `CapPrm:\t${capHex(eff)}`, `CapEff:\t${capHex(eff)}`, `CapBnd:\t${capHex(c.caps)}`, `CapAmb:\t${'0'.repeat(16)}`]
      if (cmd === 'cat') return { out: lines.join('\n') }
      const pat = a.filter(x => !x.startsWith('-') && x !== '/proc/1/status')[0] ?? ''; const ic = a.includes('-i') || a.includes('-i')
      const out = lines.filter(l => (ic ? l.toLowerCase().includes(pat.toLowerCase()) : l.includes(pat))); return out.length ? { out: out.join('\n') } : { out: '', err: true }
    }
    case 'capsh': { const d = a.find(x => x.startsWith('--decode=')); if (!d) return { out: 'capsh: nur --decode=HEX wird im Labor unterstützt', err: true }; const hex = d.slice(9); if (!/^(0x)?[0-9a-fA-F]+$/.test(hex)) return { out: `capsh: ungültiger Wert ${hex}`, err: true }; return { out: `0x${hex.replace(/^0x/i, '').padStart(16, '0')}=${capNames(hex).join(',')}` } }
    case 'ping': return need('NET_RAW', 'ping: socket: Operation not permitted') ?? { out: `PING ${a.filter(x => !x.startsWith('-') && !/^\d+$/.test(x))[0] ?? 'localhost'}: 56 data bytes\n64 bytes: icmp_seq=0 ttl=64 time=0.1 ms` }
    case 'chown': return need('CHOWN', `chown: changing ownership of '${a[a.length - 1]}': ${NOPERM}`) ?? { out: '' }
    case 'date': return a.includes('-s') ? need('SYS_TIME', `date: cannot set date: ${NOPERM}`) ?? { out: '' } : undefined
    case 'ip': return a.includes('add') ? need('NET_ADMIN', `RTNETLINK answers: ${NOPERM}`) ?? { out: '' } : undefined
    case 'mount': return need('SYS_ADMIN', `mount: /mnt: permission denied.`) ?? { out: '' }
    case 'touch': { const f = a.filter(x => !x.startsWith('-'))[0] ?? ''; if (c.ro && !c.mounts.some(m => f.startsWith(m + '/'))) return { out: `touch: cannot touch '${f}': Read-only file system`, err: true }; if (c.uid !== 0 && !f.startsWith('/tmp') && !c.mounts.some(m => f.startsWith(m + '/'))) return { out: `touch: cannot touch '${f}': Permission denied`, err: true }; return { out: '' } }
    case 'sleep': return { out: '' }
  }
  return undefined
}
const EXEC_CMDS = ['id', 'whoami', 'ps', 'cat', 'grep', 'capsh', 'ping', 'chown', 'date', 'ip', 'mount', 'touch']

// ---------- Registry & Pull ----------
const regHost = (img: string): string | undefined => { const f = img.split('/')[0]; return img.includes('/') && (f.includes('.') || f.includes(':') || f === 'localhost') ? f : undefined }
export const fullImage = (img: string) => (/:[^/:]+$/.test(img) ? img : img + ':latest')
interface Auth { host: string; user: string; pass: string }
function podAuths(st: SimState, p: SPod): Auth[] {
  const w = wx(st); const raw = (p.spec?.raw ?? {}) as YM
  const names = new Set(asList(raw.imagePullSecrets as never).map(x => str(asMap(x as never).name as never) ?? ''))
  const sa = str(raw.serviceAccountName as never) ?? str(raw.serviceAccount as never) ?? 'default'
  for (const n of w.saPull[`${p.ns}/${sa}`] ?? []) names.add(n)
  const out: Auth[] = []
  for (const n of names) {
    const s = st.secrets.find(x => x.name === n && x.ns === p.ns); if (!s || s.type !== 'kubernetes.io/dockerconfigjson') continue
    try { const j = JSON.parse(b64dec(s.data['.dockerconfigjson'] ?? '')) as { auths?: Record<string, { username?: string; password?: string }> }; for (const [h, v] of Object.entries(j.auths ?? {})) out.push({ host: h.replace(/^https?:\/\//, '').replace(/\/.*$/, ''), user: v.username ?? '', pass: v.password ?? '' }) } catch { /* ungültiges Secret */ }
  }
  return out
}
const pullOk = (st: SimState, image: string, auths: Auth[]): boolean => { const h = regHost(image); const reg = h ? wx(st).seed.registries?.find(r => r.host === h) : undefined; return !reg || auths.some(a => a.host === reg.host && a.user === reg.user && a.pass === reg.pass) }
const pullMsg = (image: string) => `Failed to pull image "${image}": failed to pull and unpack image "${fullImage(image)}": failed to resolve reference "${fullImage(image)}": pull access denied, repository does not exist or may require authorization: server message: insufficient_scope: authorization failed`
type Emit = (st: SimState, type: 'Normal' | 'Warning', reason: string, obj: string, from: string, msg: string, once?: boolean) => void
/** Wird von der Gesundheitsprüfung aufgerufen: Pull-Zugang und runAsNonRoot. */
export function wsecTick(st: SimState, emit: Emit) {
  const w = wx(st)
  for (const p of st.pods) {
    if (p.pending || p.node === '' || !p.spec?.raw) continue
    const key = `${p.ns}/${p.name}`; const raw = p.spec.raw as YM
    const imgs = p.spec.cnames?.map(c => c.image) ?? [p.image]
    const bad = imgs.find(i => !pullOk(st, i, podAuths(st, p)))
    if (bad && !p.status) { p.status = 'ImagePullBackOff'; w.fails[key] = 'pull'; emit(st, 'Warning', 'Failed', `pod/${p.name}`, 'kubelet', pullMsg(bad), true); emit(st, 'Warning', 'BackOff', `pod/${p.name}`, 'kubelet', `Back-off pulling image "${bad}"`, true) }
    else if (!bad && w.fails[key] === 'pull') { delete w.fails[key]; p.status = undefined; emit(st, 'Normal', 'Pulled', `pod/${p.name}`, 'kubelet', `Successfully pulled image "${imgs[0]}"`, true) }
    if (!p.status && !w.fails[key]) {
      const cs = asList(raw.containers as never).map(c => asMap(c as never) as YM)
      for (const c of cs) {
        const x = podCtx(st, p, str(c.name as never))
        if (x.nonRoot && x.uid === 0) { const explicit = typeof (asMap(c.securityContext as never) as YM).runAsUser === 'number' || typeof (asMap(raw.securityContext as never) as YM).runAsUser === 'number'; p.status = 'CreateContainerConfigError'; w.fails[key] = 'cfg'; emit(st, 'Warning', 'Failed', `pod/${p.name}`, 'kubelet', explicit ? `Error: container's runAsUser breaks non-root policy (pod: "${p.name}_${p.ns}(${p.name})", container: ${str(c.name as never)})` : `Error: container has runAsNonRoot and image will run as root (pod: "${p.name}_${p.ns}", container: ${str(c.name as never)})`, true); break }
      }
    }
  }
}

// ---------- Hilfen ----------
const words = (line: string) => (line.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? []).map(t => t.replace(/^(["'])(.*)\1$/, '$2'))
const fl = (a: string[], name: string): string | undefined => { for (let i = 0; i < a.length; i++) { if (a[i] === `--${name}`) return a[i + 1]; if (a[i].startsWith(`--${name}=`)) return a[i].slice(name.length + 3) } return undefined }
const nsOf = (a: string[], st: SimState) => { const i = a.findIndex(x => x === '-n' || x === '--namespace'); return i >= 0 ? a[i + 1] : (fl(a, 'namespace') ?? st.ctxNs) }
const isUp = (p: SPod) => !p.pending && !p.status && !p.unready && p.node !== ''

// ---------- NetworkPolicy ----------
const sel = (s: unknown, labels: Record<string, string>): boolean => {
  const m = asMap(s as never) as YM; const ml = asMap(m.matchLabels as never) as YM
  for (const [k, v] of Object.entries(ml)) if (labels[k] !== String(v)) return false
  for (const e of asList(m.matchExpressions as never)) { const x = asMap(e as never) as YM; const k = str(x.key as never) ?? ''; const vals = asList(x.values as never).map(v => String(v)); const has = labels[k] !== undefined
    switch (str(x.operator as never)) { case 'In': if (!has || !vals.includes(labels[k])) return false; break; case 'NotIn': if (has && vals.includes(labels[k])) return false; break; case 'Exists': if (!has) return false; break; case 'DoesNotExist': if (has) return false; break } }
  return true
}
const ipNum = (s: string) => { const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(s); return m ? ((+m[1] << 24) >>> 0) + (+m[2] << 16) + (+m[3] << 8) + +m[4] : NaN }
const inCidr = (ip: string, cidr: string) => { const [b, l] = cidr.split('/'); const len = Number(l); if (!(len >= 0 && len <= 32)) return false; const mask = len === 0 ? 0 : (~0 << (32 - len)) >>> 0; return (ipNum(ip) & mask) >>> 0 === (ipNum(b) & mask) >>> 0 }
const validCidr = (c: string) => /^\d+\.\d+\.\d+\.\d+\/\d+$/.test(c) && !isNaN(ipNum(c.split('/')[0])) && Number(c.split('/')[1]) <= 32
export const nsLabels = (st: SimState, ns: string): Record<string, string> => ({ 'kubernetes.io/metadata.name': ns, ...(wx(st).nsLabels[ns] ?? {}) })
export interface Peer { ns?: string; labels: Record<string, string>; ip: string; ports: { name?: string; port: number; proto: string }[]; pod?: SPod; label: string }
const types = (p: NPol): string[] => { const t = asList(p.spec.policyTypes as never).map(x => String(x)); return t.length ? t : ['Ingress', ...(p.spec.egress !== undefined ? ['Egress'] : [])] }
const peerMatch = (st: SimState, pol: NPol, q: YM, peer: Peer): boolean => {
  const ib = asMap(q.ipBlock as never) as YM
  if (Object.keys(ib).length) { const cidr = str(ib.cidr as never) ?? ''; if (!validCidr(cidr) || !inCidr(peer.ip, cidr)) return false; return !asList(ib.except as never).some(e => inCidr(peer.ip, String(e))) }
  if (peer.ns === undefined) return false
  const hasP = q.podSelector !== undefined, hasN = q.namespaceSelector !== undefined
  if (hasN && !sel(q.namespaceSelector, nsLabels(st, peer.ns))) return false
  if (hasP && !sel(q.podSelector, peer.labels)) return false
  if (!hasN && peer.ns !== pol.ns) return false
  return hasP || hasN
}
const portMatch = (ports: unknown, proto: string, port: number, peerPorts: Peer['ports']): boolean => {
  const l = asList(ports as never); if (!l.length) return true
  return l.some(x => { const m = asMap(x as never) as YM; if ((str(m.protocol as never) ?? 'TCP') !== proto) return false; const p = m.port
    if (p === undefined || p === null) return true
    const num = typeof p === 'number' ? p : peerPorts.find(pp => pp.name === String(p))?.port; if (num === undefined) return false
    const end = typeof m.endPort === 'number' ? m.endPort : num; return port >= num && port <= end })
}
const selectsPod = (st: SimState, pol: NPol, p: SPod) => pol.ns === p.ns && sel(pol.spec.podSelector, p.labels)
const enforced = (st: SimState) => (wx(st).seed.cni ?? 'calico') !== 'flannel'
/** Prüft eine Richtung. `at` ist der isolierte Pod, `other` die Gegenseite. */
function dirAllows(st: SimState, dir: 'Ingress' | 'Egress', at: SPod, other: Peer, proto: string, port: number, atPorts: Peer['ports']): boolean {
  if (!enforced(st)) return true
  const pols = wx(st).pols.filter(p => selectsPod(st, p, at) && types(p).includes(dir)); if (!pols.length) return true
  return pols.some(pol => asList((dir === 'Ingress' ? pol.spec.ingress : pol.spec.egress) as never).some(r => {
    const m = asMap(r as never) as YM; const peers = asList((dir === 'Ingress' ? m.from : m.to) as never)
    const pm = !peers.length || peers.some(q => peerMatch(st, pol, asMap(q as never) as YM, other))
    return pm && portMatch(m.ports, proto, port, dir === 'Ingress' ? atPorts : other.ports)
  }))
}
export const podPeer = (p: SPod): Peer => { const raw = (p.spec?.raw ?? {}) as YM; const ports = asList(raw.containers as never).flatMap(c => asList(asMap(c as never).ports as never).map(x => { const m = asMap(x as never) as YM; return { name: str(m.name as never), port: Number(m.containerPort), proto: str(m.protocol as never) ?? 'TCP' } })); return { ns: p.ns, labels: p.labels, ip: p.ip, ports, pod: p, label: `${p.ns}/${p.name}` } }
export function netCheck(st: SimState, src: SPod, dst: Peer, proto: string, port: number): { ok: boolean; by?: 'egress' | 'ingress' } {
  if (!dirAllows(st, 'Egress', src, dst, proto, port, [])) return { ok: false, by: 'egress' }
  if (dst.pod && !dirAllows(st, 'Ingress', dst.pod, podPeer(src), proto, port, dst.ports)) return { ok: false, by: 'ingress' }
  return { ok: true }
}
const DNS: Peer = { ns: 'kube-system', labels: { 'k8s-app': 'kube-dns' }, ip: '10.96.0.10', ports: [{ port: 53, proto: 'UDP' }], label: 'kube-dns' }
type Conn = { r: 'ok'; body: string; to: string } | { r: 'timeout' | 'refused' | 'dns' | 'noroute'; why?: string }
const BODY = (img: string, name: string) => (imageBase(img) === 'nginx' ? '<!DOCTYPE html>\n<html><head><title>Welcome to nginx!</title></head>\n<body><h1>Welcome to nginx!</h1></body></html>' : `OK (${name})`)
/** Verbindungsaufbau von einem Pod zu `host:port` (Pod-IP, Service-Name/-IP oder externe Adresse). */
export function connect(st: SimState, src: SPod, host: string, port: number, proto = 'TCP'): Conn {
  const w = wx(st); const isIp = /^\d+\.\d+\.\d+\.\d+$/.test(host)
  let svcPort = port; let target: Peer | undefined; let name = host
  const ext = w.seed.externals?.find(e => e.ip === host || e.name === host)
  if (!isIp) { // DNS-Auflösung braucht Egress nach kube-dns (UDP 53)
    if (!dirAllows(st, 'Egress', src, DNS, 'UDP', 53, DNS.ports)) return { r: 'dns', why: 'Egress-Regel erlaubt kein DNS (UDP 53)' }
    if (!ext) {
      const m = /^([^.]+)(?:\.([^.]+))?(?:\.svc(?:\.cluster\.local)?)?$/.exec(host); const sv = m && st.svcs.find(s => s.name === m[1] && s.ns === (m[2] ?? src.ns))
      if (!sv) return { r: 'dns' }
      if (port !== sv.port) return { r: 'refused' }
      const ep = st.pods.find(p => p.ns === sv.ns && isUp(p) && Object.entries(sv.selector).every(([k, v]) => p.labels[k] === v)); if (!ep) return { r: 'refused', why: 'Service ohne Endpunkte' }
      target = podPeer(ep); svcPort = sv.targetPort; name = ep.name
    }
  } else if (!ext) {
    const sv = st.svcs.find(s => s.clusterIP === host)
    if (sv) { const ep = st.pods.find(p => p.ns === sv.ns && isUp(p) && Object.entries(sv.selector).every(([k, v]) => p.labels[k] === v)); if (!ep || port !== sv.port) return { r: 'refused' }; target = podPeer(ep); svcPort = sv.targetPort; name = ep.name }
    else { const pp = st.pods.find(p => p.ip === host); if (!pp) return { r: 'noroute' }; target = podPeer(pp); name = pp.name }
  }
  if (ext) {
    const peer: Peer = { labels: {}, ip: ext.ip, ports: [], label: ext.name ?? ext.ip }
    if (!dirAllows(st, 'Egress', src, peer, proto, port, [])) return { r: 'timeout', why: 'Egress-Regel blockiert' }
    return ext.ports.includes(port) ? { r: 'ok', body: `OK (${ext.name ?? ext.ip})`, to: ext.ip } : { r: 'refused' }
  }
  const t = target!; if (t.pod && !isUp(t.pod)) return { r: 'timeout' }
  const chk = netCheck(st, src, t, proto, svcPort); if (!chk.ok) return { r: 'timeout', why: chk.by === 'egress' ? 'Egress-Regel blockiert' : 'Ingress-Regel blockiert' }
  const declared = t.ports.length ? t.ports.some(p => p.port === svcPort) : (imageBase(t.pod!.image) === 'nginx' ? svcPort === 80 : true)
  return declared ? { r: 'ok', body: BODY(t.pod!.image, name), to: t.ip } : { r: 'refused' }
}

// ---------- NetworkPolicy-Objekte ----------
function validatePol(doc: YM, name: string, fname: string): string | null {
  const inv = (m: string) => `The NetworkPolicy "${name}" is invalid: ${m}`
  const spec = asMap(doc.spec as never) as YM
  if (spec.podSelector === undefined) return inv('spec.podSelector: Required value')
  const bad = (dir: 'ingress' | 'egress', fld: 'from' | 'to') => {
    const rules = spec[dir]; if (rules === undefined || rules === null) return null
    if (!Array.isArray(rules)) return `Error from server (BadRequest): error when creating "${fname}": NetworkPolicy in version "v1" cannot be handled as a NetworkPolicy: json: cannot unmarshal ${typeof rules} into Go struct field NetworkPolicySpec.spec.${dir} of type []v1.NetworkPolicy${dir === 'ingress' ? 'Ingress' : 'Egress'}Rule`
    for (let i = 0; i < rules.length; i++) {
      const r = asMap(rules[i] as never) as YM
      if (r.ports !== undefined && !Array.isArray(r.ports)) return `Error from server (BadRequest): error when creating "${fname}": NetworkPolicy in version "v1" cannot be handled as a NetworkPolicy: json: cannot unmarshal ${typeof r.ports} into Go struct field NetworkPolicy${dir === 'ingress' ? 'Ingress' : 'Egress'}Rule.spec.${dir}.ports of type []v1.NetworkPolicyPort`
      const peers = asList(r[fld] as never)
      for (let j = 0; j < peers.length; j++) {
        const q = asMap(peers[j] as never) as YM; const n = ['podSelector', 'namespaceSelector', 'ipBlock'].filter(k => q[k] !== undefined).length
        if (n === 0) return inv(`spec.${dir}[${i}].${fld}[${j}]: Required value: must specify a peer`)
        const ib = asMap(q.ipBlock as never) as YM
        if (q.ipBlock !== undefined && n > 1) return inv(`spec.${dir}[${i}].${fld}[${j}]: Forbidden: may not specify more than 1 peer when using ipBlock`)
        if (q.ipBlock !== undefined && !validCidr(str(ib.cidr as never) ?? '')) return inv(`spec.${dir}[${i}].${fld}[${j}].ipBlock.cidr: Invalid value: "${str(ib.cidr as never) ?? ''}": must be a valid CIDR block, (e.g. 10.100.0.0/16)`)
      }
    }
    return null
  }
  const pt = asList(spec.policyTypes as never).map(x => String(x)).find(x => x !== 'Ingress' && x !== 'Egress'); if (pt) return inv(`spec.policyTypes[0]: Unsupported value: "${pt}": supported values: "Ingress", "Egress"`)
  return bad('ingress', 'from') ?? bad('egress', 'to')
}
export function netpolApply(st: SimState, cmd: string, doc: YM, name: string | undefined, ns: string, fname: string, text: string): Result {
  if (!name) return { out: `error: error validating "${fname}": metadata.name fehlt`, err: true }
  if (cmd !== 'apply' && cmd !== 'create') return { out: 'Für NetworkPolicy werden im Labor nur apply/create unterstützt.', err: true }
  if (!st.namespaces.includes(ns)) return { out: `Error from server (NotFound): error when creating "${fname}": namespaces "${ns}" not found`, err: true }
  const e = validatePol(doc, name, fname); if (e) return { out: e, err: true }
  const w = wx(st); const ex = w.pols.find(p => p.name === name && p.ns === ns)
  if (ex && cmd === 'create') return { out: `Error from server (AlreadyExists): error when creating "${fname}": networkpolicies.networking.k8s.io "${name}" already exists`, err: true }
  const spec = JSON.parse(JSON.stringify(asMap(doc.spec as never))) as YM
  if (ex) { const same = JSON.stringify(ex.spec) === JSON.stringify(spec); ex.spec = spec; ex.text = text; return { out: `networkpolicy.networking.k8s.io/${name} ${same ? 'unchanged' : 'configured'}` } }
  w.pols.push({ name, ns, spec, text, created: st.t }); return { out: `networkpolicy.networking.k8s.io/${name} created` }
}
const selTxt = (s: unknown) => { const m = asMap(s as never) as YM; const parts = [...Object.entries(asMap(m.matchLabels as never) as YM).map(([k, v]) => `${k}=${v}`), ...asList(m.matchExpressions as never).map(e => { const x = asMap(e as never) as YM; return `${str(x.key as never)} ${String(str(x.operator as never)).toLowerCase()} (${asList(x.values as never).join(',')})` })]; return parts.length ? parts.join(',') : '<none>' }
const peerTxt = (q: YM): string[] => { const out: string[] = []; if (q.ipBlock) { const ib = asMap(q.ipBlock as never) as YM; out.push(`IPBlock:\n        CIDR: ${str(ib.cidr as never)}\n        Except: ${asList(ib.except as never).join(', ')}`) }
  if (q.namespaceSelector !== undefined) out.push(`NamespaceSelector: ${selTxt(q.namespaceSelector)}`); if (q.podSelector !== undefined) out.push(`PodSelector: ${selTxt(q.podSelector)}`); return out }
function describePol(st: SimState, p: NPol, h: Hooks): string {
  const ports = (l: unknown) => { const x = asList(l as never); return x.length ? x.map(q => { const m = asMap(q as never) as YM; return `${m.port ?? '<any>'}/${str(m.protocol as never) ?? 'TCP'}${m.endPort ? `-${m.endPort}` : ''}` }) : ['<any> (traffic allowed to all ports)'] }
  const sect = (dir: 'Ingress' | 'Egress') => {
    const key = dir === 'Ingress' ? 'ingress' : 'egress'; const fld = dir === 'Ingress' ? 'from' : 'to'; const word = dir === 'Ingress' ? 'ingress' : 'egress'
    if (!types(p).includes(dir)) return `  Not affecting ${word} traffic`
    const rules = asList(p.spec[key] as never); if (!rules.length) return `  Not allowing any ${word} traffic`
    return `  Allowing ${word} traffic:\n` + rules.map(r => { const m = asMap(r as never) as YM; const peers = asList(m[fld] as never); return `${ports(m.ports).map(x => `    ${dir === 'Ingress' ? 'To' : 'To'} Port: ${x}`).join('\n')}\n    ${dir === 'Ingress' ? 'From' : 'To'}:${peers.length ? '\n' + peers.map(q => peerTxt(asMap(q as never) as YM).map(s => `      ${s}`).join('\n')).join('\n      ----------\n') : ' <any> (traffic not restricted by source)'}\n    ----------` }).join('\n')
  }
  return `Name:         ${p.name}\nNamespace:    ${p.ns}\nCreated on:   2026-06-01 09:00:00 +0000 UTC\nLabels:       <none>\nAnnotations:  <none>\nSpec:\n  PodSelector:     ${selTxt(p.spec.podSelector)}\n${sect('Ingress')}\n${sect('Egress')}\n  Policy Types: ${types(p).join(', ')}`.replace(/\n    ----------\n(\n  Not|\n  Policy)/g, '\n$1')
  void h
}

// ---------- Docker (Arbeitsplatz) ----------
const DFLAGS_VAL = ['--user', '-u', '--cap-add', '--cap-drop', '--name', '-e', '--env', '-p', '--publish', '-v', '--volume', '--entrypoint', '--hostname', '-h', '--memory', '-m', '--restart', '--security-opt', '--network', '--mount', '--volume-driver']
const DFLAGS_BOOL = ['-d', '--detach', '-i', '-t', '-it', '--rm', '--privileged', '--read-only', '--init']
function dockerCmd(st: SimState, a: string[]): Result {
  const w = wx(st); const sub = a[1]
  const hex = () => { w.dseq++; let h = ''; for (let i = 0; i < 64; i++) h += ((w.dseq * 2654435761 + i * 40503) >>> 0).toString(16).slice(-1); return h }
  if (sub === 'login') { const h = a.slice(2).filter(x => !x.startsWith('-') && !/^\S+$/.test('') && x !== fl(a, 'username') && x !== fl(a, 'password'))[0]; const ui = a.findIndex(x => x === '-u' || x === '--username'), pi = a.findIndex(x => x === '-p' || x === '--password')
    const host = a.slice(2).filter((x, i, l) => !x.startsWith('-') && (i === 0 || !['-u', '-p', '--username', '--password'].includes(l[i - 1])))[0] ?? h
    if (ui < 0 || pi < 0) return { out: `Im Labor kann \`docker login\` nicht nachfragen – gib Zugangsdaten an: docker login ${host ?? 'HOST'} -u USER -p PASS`, err: true }
    const reg = w.seed.registries?.find(r => r.host === host); if (reg && (reg.user !== a[ui + 1] || reg.pass !== a[pi + 1])) return { out: `Error response from daemon: Get "https://${host}/v2/": unauthorized: incorrect username or password`, err: true }
    if (!w.logins.includes(host!)) w.logins.push(host!); return { out: 'Login Succeeded' } }
  if (sub === 'ps') { const rows = [['CONTAINER ID', 'IMAGE', 'COMMAND', 'STATUS', 'NAMES'], ...w.docker.filter(d => d.running || a.includes('-a') || a.includes('--all')).map(d => [d.id.slice(0, 12), d.image, `"${d.cmd.join(' ')}"`, d.running ? 'Up 1 second' : 'Exited (137) 1 second ago', d.name ?? 'quirky_ada'])]; const wd = rows[0].map((_, i) => Math.max(...rows.map(r => r[i].length))); return { out: rows.map(r => r.map((c, i) => c.padEnd(wd[i])).join('  ').trimEnd()).join('\n') } }
  if (sub === 'exec') { const ci = a.findIndex((x, i) => i >= 2 && !x.startsWith('-') && !['-u', '-w', '-e', '--user', '--workdir', '--env'].includes(a[i - 1])); const rest = ci < 0 ? [] : a.slice(ci); const d = w.docker.find(x => x.id.startsWith(rest[0]) || x.name === rest[0]); if (!d) return { out: `Error response from daemon: No such container: ${rest[0] ?? ''}`, err: true }
    if (!d.running) return { out: `Error response from daemon: container ${d.id} is not running`, err: true }
    const fr = fsExec(dockerEnv(st, d.layer ??= {}, d.vm ?? [], d.ctx.ro), rest.slice(1)); if (fr) return fr
    return inContainer(d.ctx, rest.slice(1)) ?? { out: `OCI runtime exec failed: exec failed: unable to start container process: exec: "${rest[1] ?? ''}": executable file not found in $PATH: unknown`, err: true } }
  if (sub === 'rm' || sub === 'stop' || sub === 'kill') {
    const ids = a.slice(2).filter(x => !x.startsWith('-')); const force = a.includes('-f') || a.includes('--force'); const outs: string[] = []
    for (const id of ids) {
      const d = w.docker.find(x => x.id.startsWith(id) || x.name === id); if (!d) return { out: `Error response from daemon: No such container: ${id}`, err: true }
      if (sub === 'rm') { if (d.running && !force) return { out: `Error response from daemon: You cannot remove a running container ${d.id}. Stop the container before attempting removal or force remove`, err: true }; w.docker = w.docker.filter(x => x !== d) }
      else { d.running = false; if (d.rm) w.docker = w.docker.filter(x => x !== d) }
      outs.push(id)
    }
    return { out: outs.join('\n') }
  }
  if (sub === 'start') { const d = w.docker.find(x => x.id.startsWith(a[2] ?? '#') || x.name === a[2]); if (!d) return { out: `Error response from daemon: No such container: ${a[2] ?? ''}`, err: true }; d.running = true; return { out: a[2] } }
  if (sub !== 'run') return { out: `docker ${sub ?? ''}: Im Labor werden nur \`docker login|run|ps|exec|stop\` unterstützt.`, err: true }
  let i = 2; const vspecs: string[] = []; let vdriver: string | undefined; const o = { user: undefined as string | undefined, add: [] as string[], drop: [] as string[], priv: false, ro: false, detach: false, name: undefined as string | undefined, rm: false }
  for (; i < a.length; i++) {
    const x = a[i]; if (!x.startsWith('-')) break
    const [k, ev] = x.includes('=') ? [x.slice(0, x.indexOf('=')), x.slice(x.indexOf('=') + 1)] : [x, undefined]
    if (DFLAGS_BOOL.includes(k)) { if (k === '--privileged') o.priv = true; if (k === '--read-only') o.ro = true; if (k === '-d' || k === '--detach') o.detach = true; if (k === '--rm') o.rm = true; continue }
    if (DFLAGS_VAL.includes(k)) { const v = ev ?? a[++i]; if (v === undefined) return { out: `flag needs an argument: ${k}\nSee 'docker run --help'.`, err: true }; if (k === '--user' || k === '-u') o.user = v; if (k === '--cap-add') o.add.push(v); if (k === '--cap-drop') o.drop.push(v); if (k === '--name') o.name = v; if (k === '-v' || k === '--volume' || k === '--mount') vspecs.push(v); if (k === '--volume-driver') vdriver = v; continue }
    return { out: `unknown flag: ${k}\nSee 'docker run --help'.`, err: true }
  }
  const image = a[i]; if (!image) return { out: `"docker run" requires at least 1 argument.\nSee 'docker run --help'.`, err: true }
  const badCap = [...o.add, ...o.drop].find(c => normCap(c) !== 'ALL' && !CAPS.includes(normCap(c))); if (badCap) return { out: `docker: Error response from daemon: unknown capability: "CAP_${normCap(badCap)}".`, err: true }
  const h = regHost(image); const reg = h ? w.seed.registries?.find(r => r.host === h) : undefined
  if (reg && !w.logins.includes(reg.host)) return { out: `Unable to find image '${image}:latest' locally\ndocker: Error response from daemon: pull access denied for ${image}, repository does not exist or may require 'docker login': denied: requested access to the resource is denied.\nSee 'docker run --help'.`, err: true }
  const cmd = a.slice(i + 1); const uidTxt = o.user?.split(':')[0]; if (uidTxt !== undefined && !/^\d+$/.test(uidTxt) && !['root', 'nobody', 'daemon'].includes(uidTxt)) return { out: `docker: Error response from daemon: unable to find user ${uidTxt}: no matching entries in passwd file.`, err: true }
  const uid = uidTxt === undefined ? imageUser(st, image) : /^\d+$/.test(uidTxt) ? Number(uidTxt) : uidTxt === 'root' ? 0 : 65534
  const ctx: Ctx = { uid, gid: o.user?.includes(':') ? Number(o.user.split(':')[1]) || 0 : 0, groups: [0], caps: effectiveCaps(undefined, o.add, o.drop, o.priv), priv: o.priv, ro: o.ro, mounts: [], ape: !o.priv, argv: cmd.length ? cmd : defCmd(image), image, host: 'ab12cd34' }
  const pm = parseDockerMounts(st, vspecs, vdriver); if (pm.err) return { out: pm.err, err: true }
  const first = o.detach || pm.mounts.length ? undefined : inContainer(ctx, cmd)
  const pull = w.docker.every(d => d.image !== image) ? `Unable to find image '${fullImage(image)}' locally\n${fullImage(image)}: Pulling from library/${imageBase(image)}\nStatus: Downloaded newer image for ${fullImage(image)}\n` : ''
  if (first) return { out: pull + first.out, err: first.err }
  const id = hex(); if (o.name && w.docker.some(d => d.name === o.name)) return { out: `docker: Error response from daemon: Conflict. The container name "/${o.name}" is already in use by container "${w.docker.find(d => d.name === o.name)!.id}". You have to remove (or rename) that container to be able to reuse that name.`, err: true }
  w.docker.push({ id, image, running: true, ctx, cmd: ctx.argv, name: o.name, vm: pm.mounts, layer: {}, rm: o.rm })
  return { out: o.detach ? pull + id : `${pull}(Container „${ctx.argv.join(' ')}“ läuft im Vordergrund – im Labor mit -d starten und per \`docker exec ID …\` untersuchen)` }
}

// ---------- Befehle ----------
export function wsecCmd(st: SimState, line: string, args: string[], h: Hooks): Result | null {
  const a = args.length ? args : words(line)
  if (a[0] === 'docker' && !st.host) return dockerCmd(st, words(line))
  if (a[0] !== 'kubectl') return null
  const w = wx(st); const ns = nsOf(a, st)
  const pos = a.slice(1).filter((x, i, l) => !x.startsWith('-') && !(i > 0 && ['-n', '--namespace', '-o', '--output', '-p', '--patch', '-c', '--container'].includes(l[i - 1])))
  // --- Secret docker-registry ---
  if (a[1] === 'create' && a[2] === 'secret' && a[3] === 'docker-registry') {
    const rest = a.slice(4).filter(x => !x.startsWith('-')); const name = rest[0]
    if (!name) return { out: 'error: exactly one NAME is required, got 0', err: true }
    if (rest.length > 1) return { out: `error: exactly one NAME is required, got ${rest.length}`, err: true }
    const user = fl(a, 'docker-username'), pass = fl(a, 'docker-password'), server = fl(a, 'docker-server') ?? 'https://index.docker.io/v1/', email = fl(a, 'docker-email')
    const miss = [!user && 'docker-username', !pass && 'docker-password'].filter(Boolean)
    if (miss.length) return { out: `error: required flag(s) ${miss.map(m => `"${m}"`).join(', ')} not set`, err: true }
    if (!st.namespaces.includes(ns)) return { out: `Error from server (NotFound): namespaces "${ns}" not found`, err: true }
    if (st.secrets.some(s => s.name === name && s.ns === ns)) return { out: `Error from server (AlreadyExists): secrets "${name}" already exists`, err: true }
    const auth = b64enc(`${user}:${pass}`)
    const json = JSON.stringify({ auths: { [server]: { username: user, password: pass, ...(email ? { email } : {}), auth } } })
    if (a.includes('--dry-run=client')) return { out: `apiVersion: v1\nkind: Secret\nmetadata:\n  name: ${name}\ntype: kubernetes.io/dockerconfigjson\ndata:\n  .dockerconfigjson: ${b64enc(json)}` }
    st.secrets.push({ name, ns, type: 'kubernetes.io/dockerconfigjson', data: { '.dockerconfigjson': b64enc(json) }, created: st.t }); return { out: `secret/${name} created` }
  }
  // --- ServiceAccount: imagePullSecrets per patch ---
  if (a[1] === 'patch' && ['serviceaccount', 'sa', 'serviceaccounts'].includes(a[2] ?? '')) {
    const name = pos[2]; const pm = /(?:\s-p|\s--patch)[ =]\s*(?:'([^']*)'|"((?:[^"\\]|\\.)*)"|(\S+))/.exec(line); const pj = pm ? (pm[1] ?? pm[2]?.replace(/\\"/g, '"') ?? pm[3]) : undefined
    if (!name || !pj) return null
    const fix = (t: string) => (/"/.test(t) ? t : t.replace(/([A-Za-z_][\w.-]*)/g, '"$1"'))   // der Befehlszeilen-Parser entfernt Anführungszeichen
    let j: YM; try { j = JSON.parse(fix(pj)) as YM } catch { return { out: `error: unable to parse "${pj}": invalid JSON`, err: true } }
    const refs = asList(j.imagePullSecrets as never).map(x => str(asMap(x as never).name as never) ?? '').filter(Boolean)
    if (name !== 'default' && !(ensureSec(st) as unknown as { sas?: { name: string; ns: string }[] }).sas?.some(s => s.name === name && s.ns === ns)) return { out: `Error from server (NotFound): serviceaccounts "${name}" not found`, err: true }
    if (!refs.length) return null
    w.saPull[`${ns}/${name}`] = refs; return { out: `serviceaccount/${name} patched` }
  }
  // --- Namespace-Labels ---
  if (a[1] === 'label' && ['namespace', 'namespaces', 'ns'].includes(a[2] ?? '')) {
    const name = a[3]; const ops = a.slice(4).filter(x => !x.startsWith('--') && (x.includes('=') || x.endsWith('-')))
    if (!name || !st.namespaces.includes(name)) return { out: `Error from server (NotFound): namespaces "${name ?? ''}" not found`, err: true }
    if (!ops.length) return { out: 'error: at least one label update is required', err: true }
    const l = (w.nsLabels[name] ??= {})
    for (const op of ops) { if (op.endsWith('-') && !op.includes('=')) { delete l[op.slice(0, -1)]; continue } const [k, ...v] = op.split('='); if (l[k] !== undefined && l[k] !== v.join('=') && !a.includes('--overwrite')) return { out: `error: '${k}' already has a value (${l[k]}), and --overwrite is false`, err: true }; l[k] = v.join('=') }
    return { out: `namespace/${name} ${ops.every(o => o.endsWith('-')) ? 'unlabeled' : 'labeled'}` }
  }
  if (a[1] === 'get' && ['namespace', 'namespaces', 'ns'].includes(a[2] ?? '') && a.includes('--show-labels')) {
    const rows = [['NAME', 'STATUS', 'AGE', 'LABELS'], ...st.namespaces.filter(n => !pos[2] || n === pos[2]).map(n => [n, 'Active', '2d', Object.entries(nsLabels(st, n)).map(([k, v]) => `${k}=${v}`).join(',')])]
    return { out: h.table(rows) }
  }
  // --- NetworkPolicy ---
  if (['get', 'describe', 'delete'].includes(a[1]) && /^(networkpolic(y|ies)|netpol)(\.networking\.k8s\.io)?$/.test(a[2] ?? '')) {
    const all = a.includes('-A') || a.includes('--all-namespaces'); const name = pos[2]
    const list = w.pols.filter(p => (all || p.ns === ns) && (!name || p.name === name))
    if (name && !list.length) return { out: `Error from server (NotFound): networkpolicies.networking.k8s.io "${name}" not found`, err: true }
    if (a[1] === 'delete') { if (!name) return { out: 'error: resource(s) were provided, but no name was specified', err: true }; w.pols = w.pols.filter(p => !(p.name === name && p.ns === ns)); return { out: `networkpolicy.networking.k8s.io "${name}" deleted` } }
    if (a[1] === 'describe') return list.length ? { out: list.map(p => describePol(st, p, h)).join('\n\n') } : { out: `No resources found in ${ns} namespace.` }
    const o = a.findIndex(x => x === '-o' || x === '--output'); const ofmt = o >= 0 ? a[o + 1] : fl(a, 'output')
    if (ofmt === 'yaml') return list.length ? { out: list.map(p => `apiVersion: networking.k8s.io/v1\nkind: NetworkPolicy\nmetadata:\n  name: ${p.name}\n  namespace: ${p.ns}\n${p.text.replace(/^[\s\S]*?^spec:/m, 'spec:')}`.trimEnd()).join('\n---\n') } : { out: `No resources found in ${ns} namespace.` }
    if (!list.length) return { out: all ? 'No resources found' : `No resources found in ${ns} namespace.` }
    return { out: h.table([all ? ['NAMESPACE', 'NAME', 'POD-SELECTOR', 'AGE'] : ['NAME', 'POD-SELECTOR', 'AGE'], ...list.map(p => [...(all ? [p.ns] : []), p.name, selTxt(p.spec.podSelector), h.age(st, p.created)])]) }
  }
  // --- exec ---
  if (a[1] === 'exec') {
    const di = a.indexOf('--'); if (di < 0) return null
    const pn = a.slice(2, di).find((x, i, l) => !x.startsWith('-') && !(i > 0 && ['-n', '--namespace', '-c', '--container'].includes(l[i - 1])))
    const p = st.pods.find(x => x.name === pn && x.ns === ns); if (!p || !isUp(p)) return null
    const argv = a.slice(di + 1); const cn = (() => { const i = a.findIndex(x => x === '-c' || x === '--container'); return i >= 0 && i < di ? a[i + 1] : undefined })()
    const cmd = argv[0]
    if (['curl', 'wget', 'nc'].includes(cmd)) return netExec(st, p, argv)
    if (EXEC_CMDS.includes(cmd)) { const r = inContainer(podCtx(st, p, cn), argv); if (r) return { ...r, out: r.err && /^(touch|chown|ping|date|ip|mount)/.test(cmd) ? r.out + `\ncommand terminated with exit code 1` : r.err ? r.out + `\ncommand terminated with exit code 1` : r.out } }
  }
  return null
}
function netExec(st: SimState, p: SPod, argv: string[]): Result | null {
  const [cmd, ...a] = argv; const t0 = st.t
  const mt = (() => { const i = a.findIndex(x => x === '--max-time' || x === '-m' || x === '-w' || x === '--timeout' || x === '-T'); if (i >= 0) return Number(a[i + 1]); const e = a.find(x => /^--(max-time|timeout)=/.test(x)); return e ? Number(e.split('=')[1]) : undefined })()
  let host = '', port = 80
  if (cmd === 'nc') { const v = a.filter((x, i, l) => !x.startsWith('-') && !(i > 0 && ['-w'].includes(l[i - 1]))); host = v[0] ?? ''; port = Number(v[1] ?? 0) }
  else { const u = a.find(x => /^https?:\/\//.test(x)) ?? a.filter(x => !x.startsWith('-') && !/^\d+$/.test(x))[0] ?? ''; const m = /^(?:https?:\/\/)?([^/:]+)(?::(\d+))?/.exec(u); host = m?.[1] ?? ''; port = m?.[2] ? Number(m[2]) : u.startsWith('https') ? 443 : 80 }
  if (!host) return { out: `${cmd}: no URL specified`, err: true }
  if (/^(localhost$|127\.)/.test(host)) return null
  const c = connect(st, p, host, port); const wait = mt ?? 130; const showUrl = host + (port !== 80 ? ':' + port : '')
  const fail = (m: string) => ({ out: m + '\ncommand terminated with exit code 1', err: true })
  if (c.r === 'ok') return { out: cmd === 'nc' ? `${host} (${c.to}:${port}) open` : c.body }
  if (c.r === 'dns') return fail(cmd === 'curl' ? `curl: (6) Could not resolve host: ${host}` : cmd === 'wget' ? `wget: bad address '${host}'` : `nc: getaddrinfo for host "${host}" port ${port}: Name or service not known`)
  if (c.r === 'refused') return fail(cmd === 'curl' ? `curl: (7) Failed to connect to ${host} port ${port} after 1 ms: Couldn't connect to server` : cmd === 'wget' ? `wget: can't connect to remote host (${host}): Connection refused` : `nc: connect to ${host} port ${port} (tcp) failed: Connection refused`)
  st.t = t0 + wait
  return fail(cmd === 'curl' ? `curl: (28) Connection timed out after ${wait * 1000 + 1} milliseconds` : cmd === 'wget' ? `wget: download timed out` : `nc: connect to ${showUrl.split(':')[0]} port ${port} (tcp) timed out: Operation in progress`)
}

// ---------- Ziele ----------
export function wsecGoal(st: SimState, g: LabGoal): boolean | undefined {
  const gg = g as unknown as Record<string, unknown>; const w = wx(st)
  const findPod = (name: string, ns: string) => st.pods.find(p => p.ns === ns && (p.name === name || p.name.startsWith(name + '-')))
  switch (g.t as string) {
    case 'netpol': return w.pols.some(p => p.name === gg.name && p.ns === ((gg.ns as string) ?? 'default')) === (gg.absent !== true)
    case 'regsecret': { const s = st.secrets.find(x => x.name === gg.name && x.ns === ((gg.ns as string) ?? 'default') && x.type === 'kubernetes.io/dockerconfigjson'); if (!s) return false; try { const j = JSON.parse(b64dec(s.data['.dockerconfigjson'] ?? '')) as { auths: Record<string, { username: string }> }; return Object.entries(j.auths).some(([h, v]) => (!gg.server || h.replace(/^https?:\/\//, '') === gg.server) && (!gg.user || v.username === gg.user)) } catch { return false } }
    case 'nslabel': return (wx(st).nsLabels[gg.ns as string] ?? {})[gg.key as string] === gg.value
    case 'podup': { const p = findPod(gg.name as string, (gg.ns as string) ?? 'default'); return (!!p && isUp(p)) === (gg.absent !== true) }
    case 'secctx': {
      const p = findPod(gg.pod as string, (gg.ns as string) ?? 'default'); if (!p) return false; const c = podCtx(st, p, gg.container as string | undefined)
      if (gg.uid !== undefined && c.uid !== gg.uid) return false
      if (gg.hasCap && !c.caps.has(normCap(gg.hasCap as string))) return false
      if (gg.noCap && c.caps.has(normCap(gg.noCap as string))) return false
      if (gg.priv !== undefined && c.priv !== gg.priv) return false
      if (gg.ro !== undefined && c.ro !== gg.ro) return false
      if (gg.nonRoot !== undefined && (c.nonRoot === true) !== gg.nonRoot) return false
      if (gg.ape !== undefined && c.ape !== gg.ape) return false
      return isUp(p)
    }
    case 'net': { const f = findPod(gg.from as string, (gg.fromNs as string) ?? 'default'); if (!f) return false; const c = connect(st, f, gg.to as string, gg.port as number); return (c.r === 'ok') === (gg.yes !== false) }
  }
  return undefined
}
