// Sektor 16: Linux-Netzwerk – Interfaces, Routen, ip_forward, Network Namespaces, veth/Bridge, iptables (NAT), DNS, Docker-Netzwerke.
// Ein Paket-Walker (`walk`) folgt Routen und L2-Domänen über Hosts/Namespaces hinweg; Ziele werden live aus dem Zustand berechnet.
import type { SimState, Result } from './kubesim'
import type { LabGoal, LabSeed } from './types'
import { ensureSec } from './pki'

export type NSeed = NonNullable<LabSeed['net']>
interface If { name: string; ip?: string; plen?: number; up: boolean; type: 'phys' | 'veth' | 'bridge' | 'lo'; seg?: string; peer?: string; master?: string; mac: string }
interface Rt { dst: string; via?: string; dev?: string }
interface Rule { table: 'nat' | 'filter'; chain: string; proto?: string; src?: string; dst?: string; dport?: number; action: string; to?: string; oif?: string; oifNot?: boolean; raw: string }
interface Ns { ifs: If[]; routes: Rt[]; fwd: boolean; rules: Rule[]; arp: Record<string, string> }
interface Listen { ns: string; port: number; text: string; cid?: string }
interface Cont { id: string; name: string; image: string; ns: string; mode: string; running: boolean; ip?: string; ports: string[] }
interface Cfg { hosts?: string; fall: boolean; forward?: string }
interface Cni { name: string; bridge: string; subnet: string; masq: boolean; used: string[] }
interface Host { cni?: Cni; name: string; ns: Record<string, Ns>; etcHosts: string; resolv: string; nss: string; listen: Listen[]; docker: boolean; dseq: number; conts: Cont[]; coredns?: Cfg; hostname: string }
interface DnsSrv { records: { name: string; type: string; value: string }[]; forward?: string }
interface NX { hosts: Record<string, Host>; dns: Record<string, DnsSrv>; macs: number; seq: number }
export const nx = (st: SimState): NX | undefined => (ensureSec(st) as unknown as { n?: NX }).n
const WS = 'workstation'
const words = (line: string) => (line.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? []).map(t => t.replace(/^(["'])(.*)\1$/, '$2'))

// ---------- IP-Helfer ----------
const ip2n = (ip: string) => ip.split('.').reduce((a, o) => a * 256 + Number(o), 0)
const validIp = (s: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(s) && s.split('.').every(o => Number(o) <= 255)
const mask = (p: number) => p === 0 ? 0 : (0xffffffff << (32 - p)) >>> 0
const inNet = (ip: string, cidr: string) => { if (cidr === 'default' || cidr === '0.0.0.0/0') return true; const [n, p] = cidr.split('/'); const pl = p === undefined ? 32 : Number(p); return (ip2n(ip) & mask(pl)) === (ip2n(n) & mask(pl)) }
const netOf = (ip: string, p: number) => { const n = (ip2n(ip) & mask(p)) >>> 0; return [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.') }
const plenOf = (r: Rt) => r.dst === 'default' ? 0 : Number(r.dst.split('/')[1] ?? 32)

function mac(n: NX) { n.macs++; const h = (x: number) => (x & 255).toString(16).padStart(2, '0'); return `52:54:00:${h(n.macs >> 8)}:${h(n.macs * 7)}:${h(n.macs * 13 + 5)}` }
const newNs = (fwd = false): Ns => ({ ifs: [], routes: [], fwd, rules: [], arp: {} })
const mkIf = (n: NX, name: string, type: If['type'], extra: Partial<If> = {}): If => ({ name, type, up: type === 'lo', mac: type === 'lo' ? '00:00:00:00:00:00' : mac(n), ...extra })

export function netInit(st: SimState, seed: NSeed) {
  const n: NX = { hosts: {}, dns: {}, macs: 0, seq: 0 }; (ensureSec(st) as unknown as { n?: NX }).n = n
  for (const [name, h] of Object.entries(seed.hosts)) {
    const root = newNs(h.fwd ?? false); root.ifs.push(mkIf(n, 'lo', 'lo', { ip: '127.0.0.1', plen: 8 }))
    for (const i of h.ifaces ?? []) { const [ip, p] = (i.ip ?? '').split('/'); root.ifs.push(mkIf(n, i.name, i.type ?? 'phys', { ip: ip || undefined, plen: ip ? Number(p ?? 32) : undefined, up: i.up ?? true, seg: i.seg })) }
    const ho: Host = { name, ns: { '': root }, etcHosts: h.hosts ?? '127.0.0.1 localhost\n', resolv: h.resolv ?? '', nss: h.nss ?? 'hosts: files dns\n', listen: (h.listen ?? []).map(l => ({ ns: '', port: l.port, text: l.text ?? 'ok' })), docker: !!h.docker, dseq: 1, conts: [], hostname: name }
    n.hosts[name] = ho
    for (const r of h.routes ?? []) addRoute(root, r.split(/\s+/))
    for (const nsn of h.netns ?? []) ho.ns[nsn] = newNs()
    for (const r of h.rules ?? []) applyIpt(ho, root, words(r))
    if (h.docker) dockerBridge(n, ho)
    if (h.cni) ho.cni = { name: h.cni.name, bridge: h.cni.bridge, subnet: h.cni.subnet, masq: h.cni.ipMasq ?? false, used: [] }
  }
  for (const [name, h] of Object.entries(seed.hosts)) for (const c of h.setup ?? []) exec(n, n.hosts[name], { h: name, n: '' }, words(c), c)
  for (const [ip, d] of Object.entries(seed.dns ?? {})) n.dns[ip] = { forward: d.forward, records: d.records.map(r => { const [name, type, value] = r.split(/\s+/); return { name: name.replace(/\.$/, ''), type, value } }) }
}
function dockerBridge(n: NX, h: Host) {
  const r = h.ns['']; r.ifs.push(mkIf(n, 'docker0', 'bridge', { ip: '172.17.0.1', plen: 16, up: true })); r.fwd = true
  r.rules.push({ table: 'nat', chain: 'POSTROUTING', src: '172.17.0.0/16', oif: 'docker0', oifNot: true, action: 'MASQUERADE', raw: '' })
}

// ---------- Routing / L2 ----------
interface Loc { h: string; n: string }
const getNs = (n: NX, l: Loc) => n.hosts[l.h]?.ns[l.n]
const allLocs = (n: NX): Loc[] => Object.values(n.hosts).flatMap(h => Object.keys(h.ns).map(ns => ({ h: h.name, n: ns })))
const key = (l: Loc, i: string) => `${l.h}|${l.n}|${i}`
function connected(ns: Ns): Rt[] { return ns.ifs.filter(i => i.ip && i.plen !== undefined && i.up && i.type !== 'lo').map(i => ({ dst: `${netOf(i.ip!, i.plen!)}/${i.plen}`, dev: i.name })) }
function lookup(ns: Ns, dst: string): { ifc: If; via?: string } | null {
  const rs = [...connected(ns), ...ns.routes].filter(r => inNet(dst, r.dst)).sort((a, b) => plenOf(b) - plenOf(a))
  for (const r of rs) {
    if (r.dev) { const ifc = ns.ifs.find(i => i.name === r.dev && i.up); if (ifc) return { ifc, via: r.via } }
    else if (r.via) { const c = connected(ns).find(c => inNet(r.via!, c.dst)); const ifc = c && ns.ifs.find(i => i.name === c.dev); if (ifc) return { ifc, via: r.via } }
  }
  return null
}
/** Alle Interfaces (als Schlüssel) in derselben L2-Domäne wie (loc, ifc). */
function domain(n: NX, l: Loc, ifc: If): Set<string> {
  const seen = new Set<string>(); const stack = [key(l, ifc.name)]
  const all: { l: Loc; i: If }[] = allLocs(n).flatMap(lc => getNs(n, lc)!.ifs.map(i => ({ l: lc, i })))
  const by = new Map(all.map(x => [key(x.l, x.i.name), x]))
  while (stack.length) {
    const k = stack.pop()!; if (seen.has(k)) continue; seen.add(k); const x = by.get(k); if (!x || !x.i.up) continue
    const nb: string[] = []
    if (x.i.peer) nb.push(x.i.peer)
    if (x.i.master) nb.push(key(x.l, x.i.master))
    if (x.i.type === 'bridge') for (const y of getNs(n, x.l)!.ifs) if (y.master === x.i.name) nb.push(key(x.l, y.name))
    if (x.i.seg) for (const y of all) if (y.i.seg === x.i.seg && y.i.up) nb.push(key(y.l, y.i.name))
    for (const b of nb) if (!seen.has(b)) stack.push(b)
  }
  return seen
}
const own = (n: NX, l: Loc, ip: string) => getNs(n, l)!.ifs.some(i => i.ip === ip && (i.up || i.type === 'lo')) || (ip.startsWith('127.') && true)
function ruleMatch(r: Rule, p: { proto?: string; src: string; dst: string; dport?: number }) {
  if (r.proto && r.proto !== 'all' && p.proto && r.proto !== p.proto) return false
  if (r.src && !inNet(p.src, r.src)) return false
  if (r.dst && !inNet(p.dst, r.dst)) return false
  if (r.dport !== undefined && r.dport !== p.dport) return false
  return true
}
interface Pkt { proto: string; src: string; dst: string; dport?: number }
interface Walk { ok: boolean; at?: Loc; reason?: string; hops: number; pkt: Pkt; nats: { loc: Loc; now: string; orig: string }[]; silent?: boolean; hostUnreach?: string }
function walk(n: NX, from: Loc, pkt0: Pkt): Walk {
  const pkt = { ...pkt0 }; let cur = from; const nats: Walk['nats'] = []
  for (let hop = 0; hop < 24; hop++) {
    const ns = getNs(n, cur)!
    for (const r of ns.rules) if (r.table === 'nat' && r.action === 'DNAT' && ['PREROUTING', 'DOCKER'].includes(r.chain) || (hop === 0 && r.chain === 'OUTPUT' && r.action === 'DNAT')) if (ruleMatch(r, pkt) && r.to) { const [ip, pt] = r.to.split(':'); pkt.dst = ip; if (pt) pkt.dport = Number(pt); break }
    if (own(n, cur, pkt.dst)) return { ok: true, at: cur, hops: hop, pkt, nats }
    if (hop > 0 && !ns.fwd) return { ok: false, reason: 'ip_forward ist 0: der Host leitet fremde Pakete nicht weiter', hops: hop, pkt, nats, silent: true, at: cur }
    if (hop > 0 && ns.rules.some(r => r.table === 'filter' && r.chain === 'FORWARD' && r.action !== 'ACCEPT' && ruleMatch(r, pkt))) return { ok: false, reason: 'FORWARD-Regel verwirft das Paket', hops: hop, pkt, nats, silent: true, at: cur }
    const rt = lookup(ns, pkt.dst)
    if (!rt) return { ok: false, reason: 'Network is unreachable', hops: hop, pkt, nats, at: cur }
    const nh = rt.via ?? pkt.dst
    if (hop === 0 && rt.ifc.ip) pkt.src = pkt.src || rt.ifc.ip
    for (const r of ns.rules) if (r.table === 'nat' && r.chain === 'POSTROUTING' && (r.action === 'MASQUERADE' || r.action === 'SNAT') && ruleMatch(r, pkt) && (!r.oif || ((r.oif === rt.ifc.name) !== !!r.oifNot)) && rt.ifc.ip) { nats.push({ loc: cur, now: r.to ?? rt.ifc.ip, orig: pkt.src }); pkt.src = r.to ?? rt.ifc.ip; break }
    const dom = domain(n, cur, rt.ifc); let next: Loc | null = null
    for (const lc of allLocs(n)) { const x = getNs(n, lc)!; for (const i of x.ifs) if (i.ip === nh && i.type !== 'lo' && dom.has(key(lc, i.name)) && !(lc.h === cur.h && lc.n === cur.n)) next = lc }
    if (!next) return { ok: false, reason: 'Destination Host Unreachable', hops: hop, pkt, nats, hostUnreach: rt.ifc.ip ?? '', at: cur }
    ns.arp[nh] = Object.values(getNs(n, next)!.ifs).find(i => i.ip === nh)!.mac
    cur = next
  }
  return { ok: false, reason: 'TTL exceeded', hops: 24, pkt, nats }
}
/** Hin- und Rückweg; Ergebnis nach Quellrichtung. */
function roundTrip(n: NX, from: Loc, dst: string, dport?: number, proto = 'icmp'): { ok: boolean; why: string; fw: Walk; hops: number; filtered?: boolean } {
  const fw = walk(n, from, { proto, src: '', dst, dport })
  if (!fw.ok) return { ok: false, why: fw.reason ?? '', fw, hops: fw.hops }
  let cur = fw.at!; let tgt = fw.pkt.src || fw.pkt.dst
  const rev = [...fw.nats].reverse()
  for (const nt of rev) { const r = walk(n, cur, { proto, src: fw.pkt.dst, dst: nt.now }); if (!r.ok) return { ok: false, why: 'Antwort kommt nicht zurück: ' + (r.reason ?? ''), fw, hops: fw.hops }; cur = r.at!; if (!getNs(n, cur)!.fwd) return { ok: false, why: 'Antwort kommt nicht zurück', fw, hops: fw.hops }; tgt = nt.orig }
  const back = walk(n, cur, { proto, src: fw.pkt.dst, dst: tgt })
  if (!back.ok) return { ok: false, why: 'Antwort kommt nicht zurück: ' + (back.reason ?? ''), fw, hops: fw.hops }
  return { ok: true, why: '', fw, hops: fw.hops }
}

// ---------- Namensauflösung ----------
const parseEtc = (t: string) => t.split('\n').map(l => l.replace(/#.*/, '').trim().split(/\s+/)).filter(p => p.length >= 2 && validIp(p[0]))
const resolvCfg = (h: Host) => { const L = h.resolv.split('\n').map(l => l.trim().split(/\s+/)); return { ns: L.filter(p => p[0] === 'nameserver' && p[1]).map(p => p[1]), search: L.filter(p => p[0] === 'search').flatMap(p => p.slice(1)) } }
function srvRecords(n: NX, ip: string): DnsSrv | null {
  if (n.dns[ip]) return n.dns[ip]
  for (const h of Object.values(n.hosts)) { if (h.coredns && Object.values(h.ns).some(ns => ns.ifs.some(i => i.ip === ip))) { const c = h.coredns; const recs = c.hosts === '/etc/hosts' ? parseEtc(h.etcHosts).flatMap(p => p.slice(1).map(nm => ({ name: nm, type: 'A', value: p[0] }))) : []; return { records: recs, forward: c.fall ? c.forward : undefined } } }
  return null
}
interface Ans { status: 'ok' | 'nx' | 'timeout' | 'noserver'; ip?: string; chain: string[]; server?: string }
function dnsQuery(n: NX, from: Loc, h: Host, name: string, type = 'A'): Ans {
  const cfg = resolvCfg(h); if (!cfg.ns.length) return { status: 'noserver', chain: [] }
  const cands = name.includes('.') ? [name, ...cfg.search.map(s => `${name}.${s}`)] : [...cfg.search.map(s => `${name}.${s}`), name]
  let anyAnswered = false
  for (const srvIp of cfg.ns) {
    const rt = roundTrip(n, from, srvIp, 53, 'udp'); if (!rt.ok) continue
    const srv = srvRecords(n, srvIp); if (!srv) continue; anyAnswered = true
    for (const c of cands) {
      let cur = c; const chain: string[] = []
      const recs = (s: DnsSrv | null) => s?.records ?? []
      for (let k = 0; k < 6; k++) {
        const find = (s: DnsSrv | null) => recs(s).find(r => r.name === cur && (r.type === type || r.type === 'CNAME')) ?? (s?.forward ? recs(srvRecords(n, s.forward)).find(r => r.name === cur && (r.type === type || r.type === 'CNAME')) : undefined)
        const r = find(srv); if (!r) { cur = ''; break }
        if (r.type === 'CNAME') { chain.push(`${cur} CNAME ${r.value}`); cur = r.value; continue }
        return { status: 'ok', ip: r.value, chain: [...chain, `${cur} ${type} ${r.value}`], server: srvIp }
      }
    }
    return { status: 'nx', chain: [], server: srvIp }
  }
  return { status: anyAnswered ? 'nx' : 'timeout', chain: [] }
}
function resolveName(n: NX, from: Loc, h: Host, name: string): { ip?: string; err?: string } {
  if (validIp(name)) return { ip: name }
  const order = (/^hosts:\s*(.*)$/m.exec(h.nss)?.[1] ?? 'files dns').split(/\s+/)
  for (const o of order) {
    if (o === 'files') { const e = parseEtc(h.etcHosts).find(p => p.slice(1).includes(name)); if (e) return { ip: e[0] } }
    if (o === 'dns') { const a = dnsQuery(n, from, h, name); if (a.status === 'ok') return { ip: a.ip } }
  }
  return { err: `${name}: Name or service not known` }
}

// ---------- iptables ----------
function applyIpt(h: Host, ns: Ns, a: string[]): Result {
  let table: Rule['table'] = 'filter'; const o: Rule = { table: 'filter', chain: '', action: '', raw: '' }
  let op = '', not = false; const rest: string[] = []
  for (let i = 0; i < a.length; i++) {
    const x = a[i]; const v = a[i + 1]
    if (x === '-t') { table = v === 'nat' ? 'nat' : 'filter'; i++ }
    else if (x === '-A' || x === '-I' || x === '-D') { op = x; o.chain = v; i++ }
    else if (x === '-F') op = '-F'
    else if (x === '-s') { o.src = v; i++ } else if (x === '-d') { o.dst = v; i++ }
    else if (x === '-p') { o.proto = v; i++ } else if (x === '--dport' || x === '--destination-port') { o.dport = Number(v); i++ }
    else if (x === '-o') { o.oif = v; o.oifNot = not; not = false; i++ } else if (x === '!') not = true
    else if (x === '-j') { o.action = v; i++ } else if (x === '--to-destination' || x === '--to-source') { o.to = v; i++ }
    else if (x === '-m' || x === '--state' || x === '--dst-type') i++
    else rest.push(x)
  }
  o.table = table
  if (op === '-F') { ns.rules = ns.rules.filter(r => r.table !== table); return { out: '' } }
  if (!op) return { out: 'iptables v1.8.7: no command specified', err: true }
  if (o.dport !== undefined && !o.proto) return { out: `iptables v1.8.7 (nf_tables): unknown option "--dport"\nTry \`iptables -h' or 'iptables --help' for more information.`, err: true }
  if (!o.action) return { out: 'iptables: Bad rule (does a matching rule exist in that chain?).', err: true }
  if (['DNAT'].includes(o.action) && !o.to) return { out: "iptables v1.8.7 (nf_tables): --to-destination is required for DNAT", err: true }
  if (table === 'nat' && o.action === 'DNAT' && !['PREROUTING', 'OUTPUT', 'DOCKER'].includes(o.chain)) return { out: "iptables v1.8.7: DNAT is only valid in the PREROUTING/OUTPUT chains of the nat table", err: true }
  if (o.action === 'MASQUERADE' && !(table === 'nat' && o.chain === 'POSTROUTING')) return { out: 'iptables v1.8.7: MASQUERADE ist nur in der POSTROUTING-Kette der nat-Tabelle gültig (-t nat -A POSTROUTING)', err: true }
  if (o.to && o.action === 'DNAT' && !/^\d+\.\d+\.\d+\.\d+(:\d+)?$/.test(o.to)) o.to = `${o.dst ?? ''}:${o.to}`
  o.raw = a.join(' ')
  if (op === '-A') ns.rules.push(o); else if (op === '-I') ns.rules.unshift(o)
  else { const i = ns.rules.findIndex(r => r.table === o.table && r.chain === o.chain && r.action === o.action && r.dport === o.dport && r.src === o.src && r.dst === o.dst && r.to === o.to); if (i < 0) return { out: 'iptables: Bad rule (does a matching rule exist in that chain?).', err: true }; ns.rules.splice(i, 1) }
  void h; return { out: '' }
}
function iptList(h: Host, ns: Ns, a: string[]): Result {
  const table = a.includes('nat') ? 'nat' : 'filter'
  const chains = table === 'nat' ? ['PREROUTING', 'INPUT', 'OUTPUT', 'POSTROUTING', ...(h.docker ? ['DOCKER'] : [])] : ['INPUT', 'FORWARD', 'OUTPUT']
  const fmt = (r: Rule) => `${r.action.padEnd(10)} ${(r.proto ?? 'all').padEnd(4)} --  ${(r.src ?? '0.0.0.0/0').padEnd(18)} ${(r.dst ?? '0.0.0.0/0').padEnd(18)} ${r.proto && r.dport !== undefined ? `${r.proto} dpt:${r.dport} ` : ''}${r.action === 'DNAT' ? `to:${r.to}` : ''}${r.oif ? ` ${r.oifNot ? '!' : ''}out:${r.oif}` : ''}`.trimEnd()
  const out: string[] = []
  for (const c of chains) {
    out.push(`Chain ${c} (policy ACCEPT)`, 'target     prot opt source               destination')
    if (table === 'nat' && h.docker && (c === 'PREROUTING' || c === 'OUTPUT')) out.push('DOCKER     all  --  0.0.0.0/0            0.0.0.0/0            ADDRTYPE match dst-type LOCAL')
    for (const r of ns.rules.filter(r => r.table === table && r.chain === c)) out.push(fmt(r))
    out.push('')
  }
  return { out: out.join('\n').trimEnd() }
}

// ---------- ip ----------
function addRoute(ns: Ns, t: string[]): string | null {
  const dst = t[0] === 'default' ? 'default' : t[0]
  if (dst !== 'default' && !/^\d+\.\d+\.\d+\.\d+(\/\d+)?$/.test(dst)) return `Error: inet prefix is expected rather than "${dst}".`
  const vi = t.indexOf('via'); const di = t.indexOf('dev')
  const via = vi >= 0 ? t[vi + 1] : undefined; const dev = di >= 0 ? t[di + 1] : undefined
  if (via && !validIp(via)) return `Error: inet address is expected rather than "${via}".`
  if (via && !connected(ns).some(c => inNet(via, c.dst))) return 'Error: Nexthop has invalid gateway.'
  if (dev && !ns.ifs.some(i => i.name === dev)) return `Cannot find device "${dev}"`
  if (ns.routes.some(r => r.dst === dst && r.via === via && r.dev === dev)) return 'RTNETLINK answers: File exists'
  ns.routes.push({ dst: dst === '0.0.0.0/0' ? 'default' : dst, via, dev }); return null
}
const flags = (i: If) => i.type === 'lo' ? '<LOOPBACK,UP,LOWER_UP>' : `<BROADCAST,MULTICAST${i.up ? ',UP,LOWER_UP' : ''}>`
function ipLink(n: NX, h: Host, l: Loc, a: string[], idxOf: (i: If) => number): Result {
  const ns = getNs(n, l)!
  if (!a[0] || a[0] === 'show' || a[0] === 'list') {
    const only = a[1] === 'dev' ? a[2] : a[1]; const ls = only ? ns.ifs.filter(i => i.name === only) : ns.ifs
    if (only && !ls.length) return { out: `Device "${only}" does not exist.`, err: true }
    return { out: ls.map(i => `${idxOf(i)}: ${i.name}${i.peer ? '@' + i.peer.split('|')[2] : ''}: ${flags(i)} mtu ${i.type === 'lo' ? 65536 : 1500} qdisc noqueue ${i.master ? 'master ' + i.master + ' ' : ''}state ${i.type === 'lo' ? 'UNKNOWN' : i.up ? 'UP' : 'DOWN'}\n    link/${i.type === 'lo' ? 'loopback' : 'ether'} ${i.mac} brd ${i.type === 'lo' ? '00:00:00:00:00:00' : 'ff:ff:ff:ff:ff:ff'}`).join('\n') }
  }
  if (a[0] === 'add') {
    const name = a[1]; const ti = a.indexOf('type'); const type = ti >= 0 ? a[ti + 1] : ''
    if (!name || type === '') return { out: 'Error: either "dev" is duplicate, or "type" is missing', err: true }
    if (ns.ifs.some(i => i.name === name)) return { out: 'RTNETLINK answers: File exists', err: true }
    if (type === 'bridge') { ns.ifs.push(mkIf(n, name, 'bridge')); return { out: '' } }
    if (type === 'veth') {
      const pi = a.indexOf('peer'); const pn = pi >= 0 ? (a[pi + 1] === 'name' ? a[pi + 2] : a[pi + 1]) : undefined
      if (!pn) return { out: 'Error: veth needs a peer: ip link add NAME type veth peer name PEER', err: true }
      if (ns.ifs.some(i => i.name === pn)) return { out: 'RTNETLINK answers: File exists', err: true }
      ns.ifs.push(mkIf(n, name, 'veth', { peer: key(l, pn) }), mkIf(n, pn, 'veth', { peer: key(l, name) })); return { out: '' }
    }
    return { out: `Error: Unknown device type "${type}" (im Simulator: bridge, veth).`, err: true }
  }
  const dev = a[0] === 'set' ? (a[1] === 'dev' ? a[2] : a[1]) : undefined
  if (a[0] === 'set' && dev) {
    const i = ns.ifs.find(x => x.name === dev); if (!i) return { out: `Cannot find device "${dev}"`, err: true }
    const rest = a.slice(a[1] === 'dev' ? 3 : 2)
    for (let k = 0; k < rest.length; k++) {
      const x = rest[k]
      if (x === 'up') i.up = true; else if (x === 'down') i.up = false
      else if (x === 'master') { const br = ns.ifs.find(y => y.name === rest[k + 1] && y.type === 'bridge'); if (!br) return { out: `Error: Device does not exist or is not a bridge.`, err: true }; i.master = br.name; k++ }
      else if (x === 'nomaster') i.master = undefined
      else if (x === 'netns') {
        const to = rest[k + 1]; const dst = h.ns[to]; if (!dst) return { out: `Cannot open network namespace "${to}": No such file or directory`, err: true }
        if (i.type === 'bridge') return { out: 'RTNETLINK answers: Invalid argument', err: true }
        if (dst.ifs.some(y => y.name === i.name)) return { out: 'RTNETLINK answers: File exists', err: true }
        ns.ifs = ns.ifs.filter(y => y !== i); i.master = undefined; i.up = false; i.ip = undefined; i.plen = undefined
        ns.routes = ns.routes.filter(r => r.dev !== i.name); dst.ifs.push(i)
        const old = key(l, i.name); const nw = key({ h: l.h, n: to }, i.name)
        for (const lc of allLocs(n)) for (const y of getNs(n, lc)!.ifs) if (y.peer === old) y.peer = nw
        i.peer = i.peer && i.peer
        k++
      } else if (x === 'name') { i.name = rest[k + 1]; k++ }
    }
    return { out: '' }
  }
  if (a[0] === 'del' || a[0] === 'delete') {
    const nm = a[1] === 'dev' ? a[2] : a[1]; const i = ns.ifs.find(x => x.name === nm); if (!i) return { out: `Cannot find device "${nm}"`, err: true }
    ns.ifs = ns.ifs.filter(x => x !== i)
    if (i.peer) { const [ph, pn, pi] = i.peer.split('|'); const pns = n.hosts[ph]?.ns[pn]; if (pns) pns.ifs = pns.ifs.filter(x => x.name !== pi) }
    return { out: '' }
  }
  return { out: `Command "${a[0]}" is unknown, try "ip link help".`, err: true }
}
function ipAddr(n: NX, l: Loc, a: string[], idxOf: (i: If) => number): Result {
  const ns = getNs(n, l)!
  if (!a[0] || a[0] === 'show' || a[0] === 'list') {
    const only = a[1] === 'dev' ? a[2] : a[1]; const ls = only ? ns.ifs.filter(i => i.name === only) : ns.ifs
    if (only && !ls.length) return { out: `Device "${only}" does not exist.`, err: true }
    return { out: ls.map(i => `${idxOf(i)}: ${i.name}: ${flags(i)} mtu ${i.type === 'lo' ? 65536 : 1500} state ${i.type === 'lo' ? 'UNKNOWN' : i.up ? 'UP' : 'DOWN'}\n    link/${i.type === 'lo' ? 'loopback' : 'ether'} ${i.mac}${i.ip ? `\n    inet ${i.ip}/${i.plen ?? 32} scope ${i.type === 'lo' ? 'host' : 'global'} ${i.name}` : ''}`).join('\n') }
  }
  if (a[0] === 'add' || a[0] === 'del') {
    const cidr = a[1]; const di = a.indexOf('dev'); const dev = di >= 0 ? a[di + 1] : undefined
    if (!cidr || !/^\d+\.\d+\.\d+\.\d+(\/\d+)?$/.test(cidr) || !validIp(cidr.split('/')[0])) return { out: `Error: any valid prefix is expected rather than "${cidr ?? ''}".`, err: true }
    if (!dev) return { out: 'Error: Device not specified (dev …).', err: true }
    const i = ns.ifs.find(x => x.name === dev); if (!i) return { out: `Cannot find device "${dev}"`, err: true }
    const [ip, p] = cidr.split('/')
    if (a[0] === 'del') { if (i.ip !== ip) return { out: 'RTNETLINK answers: Cannot assign requested address', err: true }; i.ip = undefined; i.plen = undefined; return { out: '' } }
    if (i.ip) return { out: 'RTNETLINK answers: File exists', err: true }
    i.ip = ip; i.plen = p === undefined ? 32 : Number(p); return { out: '' }
  }
  return { out: `Command "${a[0]}" is unknown, try "ip addr help".`, err: true }
}
function ipRoute(n: NX, l: Loc, a: string[]): Result {
  const ns = getNs(n, l)!
  if (!a[0] || a[0] === 'show' || a[0] === 'list') {
    const lines = [...ns.routes.filter(r => r.dst === 'default').map(r => `default via ${r.via} dev ${lookup(ns, r.via ?? '')?.ifc.name ?? r.dev ?? '?'}`), ...ns.ifs.filter(i => i.ip && i.plen !== undefined && i.up && i.type !== 'lo').map(i => `${netOf(i.ip!, i.plen!)}/${i.plen} dev ${i.name} proto kernel scope link src ${i.ip}`), ...ns.routes.filter(r => r.dst !== 'default').map(r => `${r.dst} ${r.via ? `via ${r.via} ` : ''}dev ${r.dev ?? lookup(ns, r.via ?? '')?.ifc.name ?? '?'}`)]
    return { out: lines.join('\n') }
  }
  if (a[0] === 'add') { const e = addRoute(ns, a.slice(1)); return e ? { out: e, err: true } : { out: '' } }
  if (a[0] === 'del' || a[0] === 'delete') { const d = a[1] === '0.0.0.0/0' ? 'default' : a[1]; const k = ns.routes.findIndex(r => r.dst === d); if (k < 0) return { out: 'RTNETLINK answers: No such process', err: true }; ns.routes.splice(k, 1); return { out: '' } }
  return { out: `Command "${a[0]}" is unknown, try "ip route help".`, err: true }
}
function routeTable(n: NX, l: Loc): Result {
  const ns = getNs(n, l)!; const rows = [['Destination', 'Gateway', 'Genmask', 'Flags', 'Metric', 'Ref', 'Use', 'Iface']]
  const gm = (p: number) => { const m = mask(p); return [m >>> 24, (m >>> 16) & 255, (m >>> 8) & 255, m & 255].join('.') }
  for (const r of ns.routes.filter(r => r.dst === 'default')) rows.push(['0.0.0.0', r.via ?? '0.0.0.0', '0.0.0.0', 'UG', '0', '0', '0', lookup(ns, r.via ?? '')?.ifc.name ?? r.dev ?? '?'])
  for (const c of connected(ns)) { const [nn, p] = c.dst.split('/'); rows.push([nn, '0.0.0.0', gm(Number(p)), 'U', '0', '0', '0', c.dev!]) }
  for (const r of ns.routes.filter(r => r.dst !== 'default')) { const [nn, p] = r.dst.split('/'); rows.push([nn, r.via ?? '0.0.0.0', gm(Number(p ?? 32)), r.via ? 'UG' : 'U', '0', '0', '0', r.dev ?? lookup(ns, r.via ?? '')?.ifc.name ?? '?']) }
  return { out: 'Kernel IP routing table\n' + rows.map(r => `${r[0].padEnd(15)} ${r[1].padEnd(15)} ${r[2].padEnd(15)} ${r[3].padEnd(5)} ${r[4].padEnd(6)} ${r[5].padEnd(6)} ${r[6].padEnd(5)} ${r[7]}`).join('\n') }
}

// ---------- Docker (nur Netzwerk) ----------
const IMG_PORT: Record<string, number> = { nginx: 80, httpd: 80, apache: 80, redis: 6379, mysql: 3306, postgres: 5432, 'python-app': 5000 }
function docker(n: NX, h: Host, a: string[]): Result {
  const root = h.ns['']
  if (a[1] === 'network') {
    if (a[2] === 'ls') return { out: 'NETWORK ID     NAME      DRIVER    SCOPE\n3a1b2c3d4e5f   bridge    bridge    local\n9f8e7d6c5b4a   host      host      local\n1a2b3c4d5e6f   none      null      local' }
    if (a[2] === 'inspect') return { out: `[ { "Name": "${a[3]}", "Driver": "${a[3] === 'bridge' ? 'bridge' : a[3] === 'host' ? 'host' : 'null'}", "IPAM": { "Config": [ { "Subnet": "${a[3] === 'bridge' ? '172.17.0.0/16' : ''}", "Gateway": "${a[3] === 'bridge' ? '172.17.0.1' : ''}" } ] }, "Containers": { ${h.conts.filter(c => c.mode === a[3]).map(c => `"${c.id}": { "Name": "${c.name}", "IPv4Address": "${c.ip ? c.ip + '/16' : ''}" }`).join(', ')} } } ]` }
    return { out: 'docker network: nur `ls` und `inspect` im Simulator.', err: true }
  }
  if (a[1] === 'ps') { const all = a.includes('-a'); const rows = h.conts.filter(c => all || c.running).map(c => `${c.id}   ${c.image.padEnd(8)} ${(c.running ? 'Up 1 minute' : 'Exited (1)').padEnd(12)} ${c.ports.join(', ').padEnd(26)} ${c.name}`); return { out: 'CONTAINER ID   IMAGE    STATUS       PORTS                      NAMES' + (rows.length ? '\n' + rows.join('\n') : '') } }
  if (a[1] === 'rm' || a[1] === 'stop') {
    const nm = a.slice(2).filter(x => !x.startsWith('-')); const out: string[] = []
    for (const x of nm) { const c = h.conts.find(y => y.name === x || y.id.startsWith(x)); if (!c) return { out: `Error: No such container: ${x}`, err: true }; c.running = false; if (a[1] === 'rm') { h.conts = h.conts.filter(y => y !== c); destroyCont(n, h, c) } else root.rules = root.rules.filter(r => !(r.chain === 'DOCKER' && r.to?.startsWith(c.ip + ':'))); out.push(x) }
    return { out: out.join('\n') }
  }
  if (a[1] === 'inspect') { const c = h.conts.find(y => y.name === a[2] || y.id.startsWith(a[2])); if (!c) return { out: `Error: No such object: ${a[2]}`, err: true }; return { out: `[ { "Id": "${c.id}", "Name": "/${c.name}", "HostConfig": { "NetworkMode": "${c.mode}" }, "NetworkSettings": { "SandboxKey": "/var/run/docker/netns/${c.ns}", "IPAddress": "${c.ip ?? ''}", "Gateway": "${c.ip ? '172.17.0.1' : ''}" } } ]` } }
  if (a[1] === 'run') {
    let name = '', mode = 'bridge', image = ''; const pubs: string[] = []
    for (let i = 2; i < a.length; i++) { const x = a[i]; if (x === '--name') name = a[++i]; else if (x === '--network' || x === '--net') mode = a[++i]; else if (x.startsWith('--network=')) mode = x.slice(10); else if (x === '-p' || x === '--publish') pubs.push(a[++i]); else if (x.startsWith('-')) continue; else { image = x; break } }
    if (!image) return { out: '"docker run" requires at least 1 argument.', err: true }
    if (!['bridge', 'host', 'none'].includes(mode)) return { out: `docker: Error response from daemon: network ${mode} not found.`, err: true }
    const id = Math.abs(Array.from(`${image}${h.dseq}${name}`).reduce((x, c) => (x * 31 + c.charCodeAt(0)) | 0, 7)).toString(16).padStart(12, 'a').slice(0, 12)
    if (!name) name = ['quirky_hopper', 'bold_turing', 'calm_ritchie'][h.dseq % 3]
    if (h.conts.some(c => c.name === name)) return { out: `docker: Error response from daemon: Conflict. The container name "/${name}" is already in use.`, err: true }
    const port = IMG_PORT[image.split(':')[0]] ?? 80; h.dseq++
    const c: Cont = { id, name, image: image.split(':')[0], ns: id.slice(0, 12), mode, running: true, ports: [] }
    if (mode === 'host') {
      if (h.listen.some(x => x.ns === '' && x.port === port)) { c.running = false; h.conts.push(c); return { out: `docker: Error response from daemon: driver failed programming external connectivity: listen tcp 0.0.0.0:${port}: bind: address already in use.\n${id}`, err: true } }
      h.listen.push({ ns: '', port, text: `${c.image}: Welcome`, cid: id }); h.conts.push(c); return { out: id }
    }
    const cn = newNs(); cn.ifs.push(mkIf(n, 'lo', 'lo', { ip: '127.0.0.1', plen: 8 })); h.ns[c.ns] = cn
    if (mode === 'bridge') {
      const used = new Set(h.conts.map(x => x.ip)); let last = 1; while (used.has(`172.17.0.${last + 1}`)) last++
      c.ip = `172.17.0.${last + 1}`; const ve = `veth${id.slice(0, 7)}`
      root.ifs.push(mkIf(n, ve, 'veth', { master: 'docker0', up: true, peer: key({ h: h.name, n: c.ns }, 'eth0') }))
      cn.ifs.push(mkIf(n, 'eth0', 'veth', { ip: c.ip, plen: 16, up: true, peer: key({ h: h.name, n: '' }, ve) })); cn.routes.push({ dst: 'default', via: '172.17.0.1' })
      h.listen.push({ ns: c.ns, port, text: `<h1>Welcome to ${c.image}!</h1>` })
      for (const p of pubs) { const [hp, cp] = p.split(':'); if (!cp) continue; root.rules.push({ table: 'nat', chain: 'DOCKER', proto: 'tcp', dport: Number(hp), action: 'DNAT', to: `${c.ip}:${cp}`, raw: '' }); c.ports.push(`0.0.0.0:${hp}->${cp}/tcp`) }
    } else h.listen.push({ ns: c.ns, port, text: `${c.image}: Welcome` })
    h.conts.push(c); return { out: id }
  }
  return { out: `docker ${a[1] ?? ''}: im Netzwerk-Labor nur run/ps/rm/stop/inspect/network/exec.`, err: true }
}
function destroyCont(n: NX, h: Host, c: Cont) {
  const root = h.ns['']; root.ifs = root.ifs.filter(i => i.peer !== key({ h: h.name, n: c.ns }, 'eth0')); delete h.ns[c.ns]; h.listen = h.listen.filter(l => l.ns !== c.ns && l.cid !== c.id)
  root.rules = root.rules.filter(r => !(r.chain === 'DOCKER' && r.to?.startsWith(c.ip + ':'))); void n
}

// ---------- Befehle ----------
const dnsOut = (a: Ans, name: string, server: string) => a.status === 'ok' ? `Server:\t\t${a.server}\nAddress:\t${a.server}#53\n\n${a.chain.length > 1 ? a.chain.slice(0, -1).map(c => { const [f, , t] = c.split(' '); return `${f}\tcanonical name = ${t}.` }).join('\n') + '\n' : ''}Name:\t${a.chain[a.chain.length - 1].split(' ')[0]}\nAddress: ${a.ip}` : a.status === 'nx' ? `Server:\t\t${a.server}\nAddress:\t${a.server}#53\n\n** server can't find ${name}: NXDOMAIN` : a.status === 'timeout' ? ';; connection timed out; no servers could be reached' : `;; No nameservers configured in /etc/resolv.conf (${server})`

export function netCmd(st: SimState, line: string, args: string[]): Result | null {
  const n = nx(st); if (!n) return null
  const hn = st.host ?? WS; const h = n.hosts[hn]; if (!h) return null
  const raw = line.trim(); const a = args.length ? args : words(raw)
  if (a[0] === 'coredns' || a[0] === './coredns') {
    const f = a[a.indexOf('-conf') + 1] ?? 'Corefile'; const file = st.files[f]; if (!file) return { out: `[ERROR] Failed to read Corefile: open ${f}: no such file or directory`, err: true }
    const t = file.text.replace(/#.*$/gm, ''); const hp = /hosts\s+(\S+)/.exec(t)?.[1]; const fw = /forward\s+\.\s+(\d+\.\d+\.\d+\.\d+)/.exec(t)?.[1]
    if (!/^\.\s*\{/m.test(t) && !/\.:53\s*\{/m.test(t)) return { out: `[ERROR] Corefile: kein Server-Block "." { … } gefunden`, err: true }
    h.coredns = { hosts: hp, fall: /fallthrough/.test(t), forward: fw }; if (!h.listen.some(x => x.ns === '' && x.port === 53)) h.listen.push({ ns: '', port: 53, text: 'coredns' })
    return { out: '.:53\nCoreDNS-1.11.1\nlinux/amd64, go1.21' }
  }
  return exec(n, h, { h: hn, n: '' }, a, raw)
}
function exec(n: NX, h: Host, l: Loc, a: string[], raw: string): Result | null {
  const ns = getNs(n, l)!; const c = a[0]
  const idxOf = (i: If) => ns.ifs.indexOf(i) + 1
  // Dateien (/etc, /proc)
  const rd = /^echo\s+(?:-n\s+)?(["']?)(.*?)\1\s*(>>?)\s*(\/\S+)\s*$/.exec(raw)
  if (rd && (l.n === '' || rd[4].startsWith('/proc'))) {
    const [, , txt, op, path] = rd; const t = txt.replace(/\\n/g, '\n')
    if (path === '/etc/hosts') { h.etcHosts = op === '>>' ? h.etcHosts.replace(/\n?$/, '\n') + t + '\n' : t + '\n'; return { out: '' } }
    if (path === '/etc/resolv.conf') { h.resolv = op === '>>' ? h.resolv.replace(/\n?$/, '\n') + t + '\n' : t + '\n'; return { out: '' } }
    if (path === '/etc/nsswitch.conf') { h.nss = t + '\n'; return { out: '' } }
    if (path === '/proc/sys/net/ipv4/ip_forward') { if (t !== '0' && t !== '1') return { out: 'bash: echo: write error: Invalid argument', err: true }; ns.fwd = t === '1'; return { out: '' } }
  }
  if (c === 'cat' && a[1]) {
    if (a[1] === '/etc/hosts') return { out: h.etcHosts.trimEnd() }
    if (a[1] === '/etc/resolv.conf') return { out: h.resolv.trimEnd() }
    if (a[1] === '/etc/nsswitch.conf') return { out: h.nss.trimEnd() }
    if (a[1] === '/proc/sys/net/ipv4/ip_forward') return { out: ns.fwd ? '1' : '0' }
  }
  if (c === 'sysctl') { const k = a.find(x => x.startsWith('net.ipv4.ip_forward')); if (!k) return null; if (a.includes('-w')) { const v = k.split('=')[1]; if (v !== '0' && v !== '1') return { out: 'sysctl: setting key "net.ipv4.ip_forward": Invalid argument', err: true }; ns.fwd = v === '1'; return { out: `net.ipv4.ip_forward = ${v}` } } return { out: `net.ipv4.ip_forward = ${ns.fwd ? 1 : 0}` } }
  if ((c === 'python3' || c === 'python') && a[1] === '-m' && a[2] === 'http.server') { const port = Number(a[3] ?? 8000); if (h.listen.some(x => x.ns === l.n && x.port === port)) return { out: 'OSError: [Errno 98] Address already in use', err: true }; h.listen.push({ ns: l.n, port, text: 'Directory listing for /' }); return { out: `Serving HTTP on 0.0.0.0 port ${port} (http://0.0.0.0:${port}/) ...` } }
  if (c === 'bridge' && (a[1] === 'add' || a[1] === 'del')) {
    const cn = h.cni; if (!cn) return { out: 'bridge: kein CNI-Plugin konfiguriert (/etc/cni/net.d fehlt)', err: true }
    const id = a[2]; const cont = h.conts.find(x => x.name === id || (id && x.id.startsWith(id))); const nsn = cont ? cont.ns : (a[3] ?? '').split('/').pop() ?? ''; if (!id || !a[3]) return { out: 'bridge: usage: bridge add|del <container-id> <netns-path>', err: true }
    if (!h.ns[nsn]) return { out: `{"code": 103, "msg": "failed to open netns \"${a[3]}\": no such file or directory"}`, err: true }
    const cx = h.ns[nsn]; const root = h.ns['']
    if (a[1] === 'del') { const e = cx.ifs.find(i => i.name === 'eth0'); if (e) { cn.used = cn.used.filter(x => x !== e.ip); cx.ifs = cx.ifs.filter(i => i !== e); cx.routes = []; if (e.peer) { const pn = e.peer.split('|')[2]; root.ifs = root.ifs.filter(i => i.name !== pn) } } return { out: '' } }
    if (cx.ifs.some(i => i.name === 'eth0')) return { out: '{"code": 999, "msg": "failed to create veth: eth0 exists in namespace"}', err: true }
    const [net, pl] = cn.subnet.split('/'); const base = ip2n(net); const gw = `${net.replace(/\.\d+$/, '')}.1`
    if (!root.ifs.some(i => i.name === cn.bridge)) { root.ifs.push(mkIf(n, cn.bridge, 'bridge', { ip: gw, plen: Number(pl), up: true })); root.fwd = true }
    let k = 2; let ip = ''; do { const v = base + k; ip = [v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255].join('.'); k++ } while (cn.used.includes(ip)); cn.used.push(ip)
    const hv = `veth${n.seq++}${id.slice(0, 4)}`
    root.ifs.push(mkIf(n, hv, 'veth', { master: cn.bridge, up: true, peer: key({ h: h.name, n: nsn }, 'eth0') })); cx.ifs.push(mkIf(n, 'eth0', 'veth', { ip, plen: Number(pl), up: true, peer: key({ h: h.name, n: '' }, hv) })); cx.routes.push({ dst: 'default', via: gw })
    if (cn.masq && !root.rules.some(r => r.chain === 'POSTROUTING' && r.src === cn.subnet)) root.rules.push({ table: 'nat', chain: 'POSTROUTING', src: cn.subnet, oif: cn.bridge, oifNot: true, action: 'MASQUERADE', raw: '' })
    return { out: `{ "cniVersion": "1.0.0", "interfaces": [ { "name": "${hv}" }, { "name": "eth0", "sandbox": "${a[3]}" } ], "ips": [ { "address": "${ip}/${pl}", "gateway": "${gw}" } ] }` }
  }
  if (c === 'hostname') return { out: h.hostname }
  if (c === 'ip') {
    let b = a.slice(1); let loc = l
    if (b[0] === '-n' || b[0] === '-netns') { const t = b[1]; if (!h.ns[t]) return { out: `Cannot open network namespace "${t}": No such file or directory`, err: true }; loc = { h: l.h, n: t }; b = b.slice(2) }
    while (b.length && ['-4', '-s', '-br', '-brief', '-c', '-o'].includes(b[0])) b = b.slice(1)
    const o = b[0]; const rest = b.slice(1); const lns = getNs(n, loc)!
    const idx = (i: If) => lns.ifs.indexOf(i) + 1
    if (o === 'netns' || o === 'netns') {
      if (loc.n !== '' ) return { out: 'ip netns: im Namespace nicht verfügbar', err: true }
      const sub = rest[0]
      if (!sub || sub === 'list' || sub === 'ls') return { out: Object.keys(h.ns).filter(x => x).map(x => x + (h.ns[x].ifs.some(i => i.type === 'veth' && i.ip) && h.conts.every(cc => cc.ns !== x) ? ' (id: 0)' : '')).join('\n') }
      if (sub === 'add') { if (!rest[1]) return { out: 'Command "add" requires a namespace name', err: true }; if (h.ns[rest[1]]) return { out: `Cannot create namespace file "/var/run/netns/${rest[1]}": File exists`, err: true }; const nn = newNs(); nn.ifs.push(mkIf(n, 'lo', 'lo', { ip: '127.0.0.1', plen: 8 })); h.ns[rest[1]] = nn; return { out: '' } }
      if (sub === 'delete' || sub === 'del') { if (!h.ns[rest[1]]) return { out: `Cannot remove namespace file "/var/run/netns/${rest[1]}": No such file or directory`, err: true }; for (const i of h.ns[rest[1]].ifs) if (i.peer) { const [ph, pn, pi] = i.peer.split('|'); const pns = n.hosts[ph]?.ns[pn]; if (pns) pns.ifs = pns.ifs.filter(x => x.name !== pi) } delete h.ns[rest[1]]; return { out: '' } }
      if (sub === 'exec') { const t = rest[1]; if (!h.ns[t]) return { out: `Cannot open network namespace "${t}": No such file or directory`, err: true }; if (!rest[2]) return { out: 'Command "exec" requires a command', err: true }; return exec(n, h, { h: l.h, n: t }, rest.slice(2), rest.slice(2).join(' ')) ?? { out: `exec of "${rest[2]}" failed: im Simulator nicht verfügbar`, err: true } }
      return { out: `Command "${sub}" is unknown, try "ip netns help".`, err: true }
    }
    if (o === 'netns') return null
    if (o === 'link' || o === 'l') return ipLink(n, h, loc, rest, idx)
    if (o === 'addr' || o === 'address' || o === 'a') return ipAddr(n, loc, rest, idx)
    if (o === 'route' || o === 'r') return ipRoute(n, loc, rest)
    if (o === 'neigh' || o === 'n') return arpOut(n, loc)
    return { out: `Object "${o ?? ''}" is unknown, try "ip help".`, err: true }
  }
  if (c === 'route') return routeTable(n, l)
  if (c === 'arp') return arpOut(n, l)
  if (c === 'iptables') { const b = a.slice(1); if (b.some(x => /^-[nvL]+$/.test(x) && x.includes('L')) || b.includes('-L') || b.includes('-S')) return iptList(h, ns, b); return applyIpt(h, ns, b) }
  if (c === 'ping') {
    const target = a.slice(1).filter((x, i, arr) => !x.startsWith('-') && !(i > 0 && ['-c', '-W', '-i'].includes(arr[i - 1])))[0]; const ci = a.indexOf('-c'); const cnt = ci >= 0 ? Math.max(1, Math.min(10, Number(a[ci + 1]) || 1)) : 3
    if (!target) return { out: 'ping: usage error: Destination address required', err: true }
    const r = resolveName(n, l, h, target); if (!r.ip) return { out: `ping: ${target}: Name or service not known`, err: true }
    const rt = roundTrip(n, l, r.ip); const head = `PING ${target} (${r.ip}) 56(84) bytes of data.`
    if (!rt.ok && rt.fw.reason === 'Network is unreachable' && !rt.fw.ok) return { out: 'ping: connect: Network is unreachable', err: true }
    if (!rt.ok && rt.fw.hostUnreach !== undefined && !rt.fw.ok) { const src = rt.fw.hostUnreach || '127.0.0.1'; return { out: head + '\n' + Array.from({ length: cnt }, (_, k) => `From ${src} icmp_seq=${k + 1} Destination Host Unreachable`).join('\n') + `\n\n--- ${target} ping statistics ---\n${cnt} packets transmitted, 0 received, +${cnt} errors, 100% packet loss`, err: true } }
    if (!rt.ok) return { out: head + `\n\n--- ${target} ping statistics ---\n${cnt} packets transmitted, 0 received, 100% packet loss, time ${cnt * 1000}ms`, err: true }
    return { out: head + '\n' + Array.from({ length: cnt }, (_, k) => `64 bytes from ${r.ip}: icmp_seq=${k + 1} ttl=${64 - rt.hops} time=0.${40 + k * 7} ms`).join('\n') + `\n\n--- ${target} ping statistics ---\n${cnt} packets transmitted, ${cnt} received, 0% packet loss, time ${(cnt - 1) * 1001}ms` }
  }
  if (c === 'nslookup' || c === 'host' || c === 'dig') {
    const tail = a.slice(1).filter(x => !x.startsWith('-') && !x.startsWith('+')); const name = tail.find(x => !x.startsWith('@') && !/^(A|AAAA|CNAME)$/.test(x)); const type = tail.find(x => /^(A|AAAA|CNAME)$/.test(x)) ?? 'A'
    if (!name) return { out: `${c}: Hostname erforderlich`, err: true }
    const hh = h; const a2 = dnsQuery(n, l, hh, name, type)
    if (c === 'dig') return { out: a2.status === 'ok' ? `; <<>> DiG 9.18 <<>> ${name}\n;; ->>HEADER<<- opcode: QUERY, status: NOERROR\n;; QUESTION SECTION:\n;${name}.\t\tIN\t${type}\n\n;; ANSWER SECTION:\n${a2.chain.map(x => { const [f, t, v] = x.split(' '); return `${f}.\t300\tIN\t${t}\t${v}` }).join('\n')}\n\n;; SERVER: ${a2.server}#53(${a2.server})` : a2.status === 'nx' ? `;; ->>HEADER<<- opcode: QUERY, status: NXDOMAIN\n;; SERVER: ${a2.server}#53(${a2.server})` : ';; communications error: timed out; no servers could be reached', err: a2.status !== 'ok' }
    if (c === 'host') return a2.status === 'ok' ? { out: `${name} has address ${a2.ip}` } : { out: `Host ${name} not found: 3(NXDOMAIN)`, err: true }
    return { out: dnsOut(a2, name, ''), err: a2.status !== 'ok' }
  }
  if (c === 'curl' || c === 'wget') {
    const u = a.slice(1).find(x => !x.startsWith('-')); if (!u) return { out: 'curl: try \'curl --help\'', err: true }
    const m = /^(?:https?:\/\/)?([^/:]+)(?::(\d+))?(\/.*)?$/.exec(u); if (!m) return { out: `curl: (3) URL rejected: ${u}`, err: true }
    const rr = resolveName(n, l, h, m[1]); if (!rr.ip) return { out: `curl: (6) Could not resolve host: ${m[1]}`, err: true }
    const port = Number(m[2] ?? 80); return conn(n, l, rr.ip, port, 'curl', m[1])
  }
  if (c === 'nc' || c === 'telnet') {
    const t = a.slice(1).filter(x => !x.startsWith('-')); if (t.length < 2) return { out: 'usage: nc -zv HOST PORT', err: true }
    const rr = resolveName(n, l, h, t[0]); if (!rr.ip) return { out: `nc: getaddrinfo for host "${t[0]}" port ${t[1]}: Name or service not known`, err: true }
    return conn(n, l, rr.ip, Number(t[1]), 'nc', t[0])
  }
  if (c === 'ss' || c === 'netstat') { const ls = h.listen.filter(x => x.ns === l.n); return { out: 'Netid State  Recv-Q Send-Q Local Address:Port  Process\n' + (ls.length ? ls.map(x => `tcp   LISTEN 0      4096   0.0.0.0:${x.port}        users:(("${x.text.startsWith('<') ? 'nginx' : (x.text.split(':')[0] || 'app')}",pid=${1000 + x.port % 997}))`).join('\n') : '(keine lauschenden Ports)') } }
  if (c === 'docker') { if (!h.docker) return null; if (a[1] === 'exec') { const cn = h.conts.find(x => x.name === a[2] || x.id.startsWith(a[2])); if (!cn) return { out: `Error response from daemon: No such container: ${a[2]}`, err: true }; if (!cn.running) return { out: `Error response from daemon: container ${cn.id} is not running`, err: true }; const loc: Loc = cn.mode === 'host' ? { h: l.h, n: '' } : { h: l.h, n: cn.ns }; return exec(n, h, loc, a.slice(3), a.slice(3).join(' ')) ?? { out: `OCI runtime exec failed: "${a[3]}": executable file not found in $PATH`, err: true } } return docker(n, h, a) }
  return null
}
function arpOut(n: NX, l: Loc): Result {
  const ns = getNs(n, l)!; const e = Object.entries(ns.arp)
  return { out: e.length ? 'Address                  HWtype  HWaddress           Flags Mask            Iface\n' + e.map(([ip, m]) => `${ip.padEnd(24)} ether   ${m}   C                     ${lookup(ns, ip)?.ifc.name ?? '?'}`).join('\n') : '' }
}
function conn(n: NX, l: Loc, ip: string, port: number, tool: 'curl' | 'nc', name: string): Result {
  const rt = roundTrip(n, l, ip, port, 'tcp')
  const fail = (m: string): Result => tool === 'curl' ? { out: m, err: true } : { out: `nc: connect to ${name} port ${port} (tcp) failed: ${m}`, err: true }
  if (!rt.ok) { if (rt.fw.reason === 'Network is unreachable' && !rt.fw.ok) return fail(tool === 'curl' ? 'curl: (7) Failed to connect to ' + name + ' port ' + port + ': Network is unreachable' : 'Network is unreachable'); if (rt.fw.hostUnreach !== undefined && !rt.fw.ok) return fail(tool === 'curl' ? `curl: (7) Failed to connect to ${name} port ${port}: No route to host` : 'No route to host'); return fail(tool === 'curl' ? `curl: (28) Failed to connect to ${name} port ${port}: Connection timed out` : 'Connection timed out') }
  const at = rt.fw.at!; const dport = rt.fw.pkt.dport ?? port; const h = n.hosts[at.h]; const ns = getNs(n, at)!
  const block = ns.rules.find(r => r.table === 'filter' && r.chain === 'INPUT' && ruleMatch(r, { proto: 'tcp', src: rt.fw.pkt.src, dst: rt.fw.pkt.dst, dport }))
  if (block && block.action !== 'ACCEPT') return fail(block.action === 'REJECT' ? (tool === 'curl' ? `curl: (7) Failed to connect to ${name} port ${port}: Connection refused` : 'Connection refused') : (tool === 'curl' ? `curl: (28) Failed to connect to ${name} port ${port}: Connection timed out` : 'Connection timed out'))
  const ls = h.listen.find(x => x.ns === at.n && x.port === dport)
  if (!ls) return fail(tool === 'curl' ? `curl: (7) Failed to connect to ${name} port ${port}: Connection refused` : 'Connection refused')
  return tool === 'curl' ? { out: ls.text } : { out: `Connection to ${name} ${port} port [tcp/*] succeeded!` }
}

// ---------- Ziele ----------
const locOf = (n: NX, s: string): Loc | null => { const [h, ns] = s.split('/'); return n.hosts[h] && n.hosts[h].ns[ns ?? ''] ? { h, n: ns ?? '' } : null }
export function netGoal(st: SimState, g: LabGoal): boolean | undefined {
  const n = nx(st); const gg = g as unknown as Record<string, unknown>; if (!n) return false
  switch (g.t as string) {
    case 'nping': { const l = locOf(n, String(gg.from)); if (!l) return gg.ok === false; const hh = n.hosts[l.h]; const r = resolveName(n, l, hh, String(gg.to)); if (!r.ip) return gg.ok === false; return roundTrip(n, l, r.ip).ok === (gg.ok !== false) }
    case 'nconn': { const l = locOf(n, String(gg.from)); if (!l) return gg.ok === false; const hh = n.hosts[l.h]; const r = resolveName(n, l, hh, String(gg.to)); if (!r.ip) return gg.ok === false; const res = conn(n, l, r.ip, Number(gg.port ?? 80), 'nc', String(gg.to)); return !res.err === (gg.ok !== false) }
    case 'nres': { const l = locOf(n, String(gg.from)); if (!l) return false; const r = resolveName(n, l, n.hosts[l.h], String(gg.name)); return gg.ip === undefined ? !!r.ip === (gg.ok !== false) : r.ip === gg.ip }
    case 'nfwd': { const l = locOf(n, String(gg.host)); return !!l && getNs(n, l)!.fwd === (gg.on !== false) }
    case 'nns': { const h = n.hosts[String(gg.host)]; return !!h && (String(gg.name) in h.ns) === (gg.absent !== true) }
    case 'nroute': { const l = locOf(n, String(gg.host)); if (!l) return false; const r = getNs(n, l)!.routes.find(x => x.dst === (gg.dst === '0.0.0.0/0' ? 'default' : gg.dst)); return gg.absent ? !r : !!r && (gg.via === undefined || r.via === gg.via) }
    case 'nrule': { const l = locOf(n, String(gg.host)); if (!l) return false; return getNs(n, l)!.rules.some(r => r.action === gg.action && (gg.chain === undefined || r.chain === gg.chain) && (gg.dport === undefined || r.dport === gg.dport)) === (gg.absent !== true) }
    case 'nif': { const l = locOf(n, String(gg.host)); if (!l) return false; const i = getNs(n, l)!.ifs.find(x => x.name === gg.name); if (!i) return gg.absent === true; return (gg.ip === undefined || `${i.ip}/${i.plen}` === gg.ip) && (gg.up === undefined || i.up === gg.up) && (gg.master === undefined || i.master === gg.master) }
    case 'ncont': { const h = n.hosts[String(gg.host)]; const c = h?.conts.find(x => x.name === gg.name); return gg.absent ? !c : !!c && c.running && (gg.mode === undefined || c.mode === gg.mode) }
    case 'ncontping': { const h = n.hosts[String(gg.host)]; const c = h?.conts.find(x => x.name === gg.name); if (!c) return false; const l: Loc = { h: h.name, n: c.mode === 'host' ? '' : c.ns }; return roundTrip(n, l, String(gg.to)).ok === (gg.ok !== false) }
    case 'nlisten': { const h = n.hosts[String(gg.host)]; return !!h && h.listen.some(x => x.port === gg.port) }
  }
  return undefined
}
