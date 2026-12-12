// Sektor 16: Diagramme zu Routing/Forwarding, Namespaces+Bridge+NAT, DNS-Auflösung und Docker-Netzwerken (echter Netzwerk-Simulator).
import { useMemo, useState } from 'react'
import { newSim, run } from '../core/kubesim'
import type { LabSeed } from '../core/types'

const Pre = ({ s }: { s: string }) => <pre className="font-mono text-[11px] text-ink overflow-x-auto whitespace-pre">{s}</pre>
const Chip = ({ on, children, onClick }: { on?: boolean; children: React.ReactNode; onClick: () => void }) => (
  <button onClick={onClick} className={`btn text-[11px] ${on ? 'btn-primary' : ''}`}>{children}</button>
)
const Yes = ({ ok, y = 'ja', n = 'nein' }: { ok: boolean; y?: string; n?: string }) => <span className={ok ? 'text-ok font-semibold' : 'text-bad font-semibold'}>{ok ? y : n}</span>
type Net = NonNullable<LabSeed['net']>
const mk = (net: Net) => newSim({ nodes: Object.keys(net.hosts).map(name => ({ name })), net })
const on = (st: ReturnType<typeof mk>, host: string, cmds: string[]) => { st.host = host; const outs = cmds.map(c => run(st, c)); st.host = undefined; return outs }
const lastLine = (o: string) => o.split('\n').filter(Boolean).pop() ?? ''

// ---------- Routing & ip_forward ----------
export interface RouteOpts { routeA: boolean; routeC: boolean; fwd: boolean }
export const routeRun = (o: RouteOpts) => {
  const st = mk({ hosts: {
    A: { ifaces: [{ name: 'eth0', ip: '192.168.1.5/24', seg: 'lan1' }] },
    B: { ifaces: [{ name: 'eth0', ip: '192.168.1.6/24', seg: 'lan1' }, { name: 'eth1', ip: '192.168.2.6/24', seg: 'lan2' }] },
    C: { ifaces: [{ name: 'eth0', ip: '192.168.2.5/24', seg: 'lan2' }] } } })
  const steps: string[] = []
  if (o.routeA) { on(st, 'A', ['ip route add 192.168.2.0/24 via 192.168.1.6']); steps.push('A: ip route add 192.168.2.0/24 via 192.168.1.6') }
  if (o.routeC) { on(st, 'C', ['ip route add 192.168.1.0/24 via 192.168.2.6']); steps.push('C: ip route add 192.168.1.0/24 via 192.168.2.6') }
  if (o.fwd) { on(st, 'B', ['echo 1 > /proc/sys/net/ipv4/ip_forward']); steps.push('B: echo 1 > /proc/sys/net/ipv4/ip_forward') }
  const p = on(st, 'A', ['ping -c 2 192.168.2.5'])[0]
  const state = /Network is unreachable/.test(p.out) ? 'A kennt keinen Weg ins Netz 192.168.2.0/24 (keine Route).' : /100% packet loss/.test(p.out) ? (o.routeC ? (o.fwd ? '?' : 'B leitet Pakete nicht weiter (ip_forward = 0).') : 'Die Anfrage kommt an, aber C kennt den Rückweg nicht (keine Route zu 192.168.1.0/24).') : 'Hin- und Rückweg funktionieren.'
  return { steps, out: p.out, ok: !p.err, state, last: lastLine(p.out) }
}
export function NetRoute() {
  const [o, setO] = useState<RouteOpts>({ routeA: false, routeC: false, fwd: false })
  const r = useMemo(() => routeRun(o), [o])
  return (
    <div className="panel p-4 text-xs">
      <div className="flex flex-wrap gap-2 mb-2 items-center"><span className="label">Konfiguration</span>
        <Chip on={o.routeA} onClick={() => setO({ ...o, routeA: !o.routeA })}>Route auf A</Chip><Chip on={o.routeC} onClick={() => setO({ ...o, routeC: !o.routeC })}>Rückroute auf C</Chip><Chip on={o.fwd} onClick={() => setO({ ...o, fwd: !o.fwd })}>ip_forward auf B</Chip></div>
      <div className="font-mono text-[11px] text-mute mb-2">A 192.168.1.5 ─ [lan1] ─ B (eth0 .1.6 | eth1 .2.6) ─ [lan2] ─ C 192.168.2.5</div>
      <Pre s={(r.steps.length ? r.steps.map(s => '# ' + s).join('\n') + '\n' : '# (noch nichts konfiguriert)\n') + '$ ping -c 2 192.168.2.5   (auf A)\n' + r.out} />
      <div className="label mt-2">Ping A → C <Yes ok={r.ok} y="erreichbar" n="nicht erreichbar" /></div>
      <p className="text-[11px] text-mute mt-1">{r.state}</p>
    </div>
  )
}

// ---------- Namespaces, Bridge, NAT ----------
export interface NsOpts { bridgeIp: boolean; route: boolean; fwd: boolean; nat: boolean }
export const nsRun = (o: NsOpts) => {
  const st = mk({ hosts: { host: { ifaces: [{ name: 'eth0', ip: '192.168.1.2/24', seg: 'lan' }] }, lan: { ifaces: [{ name: 'eth0', ip: '192.168.1.3/24', seg: 'lan' }] } } })
  const cmds = ['ip link add v-net-0 type bridge', 'ip link set dev v-net-0 up', 'ip netns add red', 'ip netns add blue']
  for (const c of ['red', 'blue']) cmds.push(`ip link add veth-${c} type veth peer name veth-${c}-br`, `ip link set veth-${c} netns ${c}`, `ip link set veth-${c}-br master v-net-0`, `ip link set veth-${c}-br up`, `ip -n ${c} link set veth-${c} up`)
  cmds.push('ip -n red addr add 192.168.15.1/24 dev veth-red', 'ip -n blue addr add 192.168.15.2/24 dev veth-blue')
  if (o.bridgeIp) cmds.push('ip addr add 192.168.15.5/24 dev v-net-0')
  if (o.route) cmds.push('ip netns exec blue ip route add 192.168.1.0/24 via 192.168.15.5')
  if (o.fwd) cmds.push('sysctl -w net.ipv4.ip_forward=1')
  if (o.nat) cmds.push('iptables -t nat -A POSTROUTING -s 192.168.15.0/24 -j MASQUERADE')
  on(st, 'host', cmds)
  const tests: [string, string][] = [['red → blue (über die Bridge)', 'ip netns exec red ping -c 1 192.168.15.2'], ['Host → red', 'ping -c 1 192.168.15.1'], ['blue → LAN-Host 192.168.1.3', 'ip netns exec blue ping -c 1 192.168.1.3']]
  const res = tests.map(([label, c]) => { const r = on(st, 'host', [c])[0]; return { label, cmd: c, ok: !r.err, last: lastLine(r.out) } })
  return { cmds: cmds.slice(-([o.bridgeIp, o.route, o.fwd, o.nat].filter(Boolean).length)), res }
}
export function NsBridge() {
  const [o, setO] = useState<NsOpts>({ bridgeIp: false, route: false, fwd: false, nat: false })
  const r = useMemo(() => nsRun(o), [o])
  const t = (k: keyof NsOpts) => setO({ ...o, [k]: !o[k] })
  return (
    <div className="panel p-4 text-xs">
      <div className="flex flex-wrap gap-2 mb-2 items-center"><span className="label">Bridge-Netz 192.168.15.0/24</span>
        <Chip on={o.bridgeIp} onClick={() => t('bridgeIp')}>Host-IP an der Bridge</Chip><Chip on={o.route} onClick={() => t('route')}>Route in blue</Chip><Chip on={o.fwd} onClick={() => t('fwd')}>ip_forward</Chip><Chip on={o.nat} onClick={() => t('nat')}>MASQUERADE</Chip></div>
      <div className="font-mono text-[11px] text-mute mb-2">red .15.1 ─┐<br />blue .15.2 ─┴─ v-net-0 (Bridge) ─ Host ─ eth0 192.168.1.2 ─ LAN ─ 192.168.1.3</div>
      <table className="w-full text-[11px]"><tbody>{r.res.map(x => <tr key={x.label} className="border-t border-edge"><td className="py-1">{x.label}</td><td><Yes ok={x.ok} y="ok" n="kein Erfolg" /></td><td className="font-mono text-mute">{x.last}</td></tr>)}</tbody></table>
      <p className="text-[11px] text-mute mt-2">Ohne Gateway-Route kennt blue das LAN nicht („unreachable“); ohne ip_forward oder NAT kommt zwar etwas hin, aber keine Antwort zurück.</p>
    </div>
  )
}

// ---------- DNS ----------
export interface DnsOpts { hostsDb: boolean; resolv: boolean; search: boolean; dnsFirst: boolean }
export const dnsRun = (o: DnsOpts) => {
  const st = mk({ hosts: { a: { ifaces: [{ name: 'eth0', ip: '192.168.1.10/24', seg: 's' }] }, db: { ifaces: [{ name: 'eth0', ip: '192.168.1.11/24', seg: 's' }] }, dns: { ifaces: [{ name: 'eth0', ip: '192.168.1.100/24', seg: 's' }] } },
    dns: { '192.168.1.100': { records: ['db.mycompany.com A 192.168.1.11', 'web.mycompany.com A 192.168.1.12', 'www.mycompany.com CNAME web.mycompany.com'], forward: '8.8.8.8' }, '8.8.8.8': { records: ['www.google.com A 142.250.1.1'] } } })
  const cmds: string[] = []
  if (o.hostsDb) cmds.push('echo "192.168.1.99 db" >> /etc/hosts')
  if (o.resolv) cmds.push('echo "nameserver 192.168.1.100" > /etc/resolv.conf')
  if (o.search) cmds.push('echo "search mycompany.com" >> /etc/resolv.conf')
  if (o.dnsFirst) cmds.push('echo "hosts: dns files" > /etc/nsswitch.conf')
  on(st, 'a', cmds)
  const names = ['db', 'db.mycompany.com', 'www.mycompany.com', 'www.google.com']
  const rows = names.map(n => { const p = on(st, 'a', [`ping -c 1 ${n}`])[0]; const m = /\((\d+\.\d+\.\d+\.\d+)\)/.exec(p.out); const ns = on(st, 'a', [`nslookup ${n}`])[0]; return { n, ping: m?.[1] ?? '—', pingOk: !p.err, ns: ns.err ? '—' : (/Address: (\S+)$/m.exec(ns.out)?.[1] ?? '—') } })
  return { cmds, rows }
}
export function DnsFlow() {
  const [o, setO] = useState<DnsOpts>({ hostsDb: false, resolv: false, search: false, dnsFirst: false })
  const r = useMemo(() => dnsRun(o), [o])
  const t = (k: keyof DnsOpts) => setO({ ...o, [k]: !o[k] })
  return (
    <div className="panel p-4 text-xs">
      <div className="flex flex-wrap gap-2 mb-2 items-center"><span className="label">Host A</span>
        <Chip on={o.hostsDb} onClick={() => t('hostsDb')}>/etc/hosts: 192.168.1.99 db</Chip><Chip on={o.resolv} onClick={() => t('resolv')}>nameserver 192.168.1.100</Chip><Chip on={o.search} onClick={() => t('search')}>search mycompany.com</Chip><Chip on={o.dnsFirst} onClick={() => t('dnsFirst')}>nsswitch: dns files</Chip></div>
      <table className="w-full text-[11px]"><thead><tr className="text-mute text-left"><th>Name</th><th>ping löst auf zu</th><th>nslookup (nur DNS)</th></tr></thead><tbody>{r.rows.map(x => <tr key={x.n} className="border-t border-edge"><td className="py-1 font-mono">{x.n}</td><td><Yes ok={x.pingOk} y={x.ping} n={x.ping} /></td><td className="font-mono">{x.ns}</td></tr>)}</tbody></table>
      <p className="text-[11px] text-mute mt-2"><code>ping</code> folgt <code>/etc/nsswitch.conf</code> (Standard: erst Datei, dann DNS); <code>nslookup</code> fragt nur den DNS-Server und ignoriert <code>/etc/hosts</code>. Das <code>search</code>-Suffix macht aus <code>db</code> den Namen <code>db.mycompany.com</code>.</p>
    </div>
  )
}

// ---------- Docker-Netzwerke ----------
export type DMode = 'none' | 'host' | 'bridge' | 'publish'
export const DMODES: { id: DMode; label: string; run: string }[] = [
  { id: 'none', label: '--network none', run: 'docker run -d --name web --network none nginx' },
  { id: 'host', label: '--network host', run: 'docker run -d --name web --network host nginx' },
  { id: 'bridge', label: 'bridge (Standard)', run: 'docker run -d --name web nginx' },
  { id: 'publish', label: 'bridge + -p 8080:80', run: 'docker run -d --name web -p 8080:80 nginx' },
]
export const dockerNetRun = (m: DMode) => {
  const st = mk({ hosts: { dh: { docker: true, ifaces: [{ name: 'eth0', ip: '192.168.1.10/24', seg: 'lan' }] }, ext: { ifaces: [{ name: 'eth0', ip: '192.168.1.3/24', seg: 'lan' }] } } })
  const d = DMODES.find(x => x.id === m)!; on(st, 'dh', [d.run])
  const cip = /"IPAddress": "([^"]*)"/.exec(on(st, 'dh', ['docker inspect web'])[0].out)?.[1] ?? ''
  const checks: { label: string; ok: boolean; out: string }[] = []
  const add = (label: string, host: string, c: string) => { const r = on(st, host, [c])[0]; checks.push({ label, ok: !r.err, out: lastLine(r.out) }) }
  add('Container-IP im Namespace (docker exec web ip addr)', 'dh', 'docker exec web ip addr')
  if (cip) add(`Host → Container ${cip}:80`, 'dh', `curl ${cip}:80`)
  add('Host → localhost:80 (Host-Netz)', 'dh', 'curl 192.168.1.10:80')
  add('Extern → 192.168.1.10:8080 (veröffentlicht)', 'ext', 'curl 192.168.1.10:8080')
  add('Extern → 192.168.1.10:80', 'ext', 'curl 192.168.1.10:80')
  return { cmd: d.run, cip, checks, nat: on(st, 'dh', ['iptables -t nat -L -n'])[0].out.split('\n').filter(l => /DNAT|MASQ/.test(l)).join('\n') }
}
export function DockerNet() {
  const [m, setM] = useState<DMode>('bridge')
  const r = useMemo(() => dockerNetRun(m), [m])
  return (
    <div className="panel p-4 text-xs">
      <div className="flex flex-wrap gap-2 mb-2 items-center"><span className="label">Netzwerk</span>{DMODES.map(x => <Chip key={x.id} on={m === x.id} onClick={() => setM(x.id)}>{x.label}</Chip>)}</div>
      <Pre s={'$ ' + r.cmd + '\nContainer-IP: ' + (r.cip || '(keine – kein eigener Netzwerk-Stack mit IP)')} />
      <table className="w-full text-[11px] mt-2"><tbody>{r.checks.map(x => <tr key={x.label} className="border-t border-edge"><td className="py-1">{x.label}</td><td><Yes ok={x.ok} y="ok" n="nein" /></td><td className="font-mono text-mute">{x.out.slice(0, 60)}</td></tr>)}</tbody></table>
      <div className="label mt-2">iptables nat (Docker)</div><Pre s={r.nat || '(keine DNAT-Regel)'} />
    </div>
  )
}
