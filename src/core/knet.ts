// Sektor 17: Cluster-Netzwerk – CNI-Plug-ins auf den Nodes (Gate für Pods), kube-proxy-Regeln (iptables/IPVS),
// Cluster-DNS (CoreDNS/Corefile, Service- und Pod-Records) und Ingress (Regeln, Controller, Routing).
import type { SimState, Result, SPod, SSvc } from './kubesim'
import type { LabGoal, LabSeed } from './types'
import type { Hooks } from './ops'
import { asMap, asList, str, parseYaml } from './sched'
import { ensureSec } from './pki'
import { vx } from './vol'

type YM = Record<string, unknown>
export type KSeed = NonNullable<LabSeed['knet']>
type Emit = (st: SimState, type: 'Normal' | 'Warning', reason: string, obj: string, from: string, msg: string, once?: boolean) => void
let EMIT: Emit = () => {}
export const setKnetEmit = (e: Emit) => { EMIT = e }

export interface Ing { name: string; ns: string; text: string; created: number; rules: { host?: string; paths: { path: string; type: string; svc: string; port: string }[] }[]; def?: { svc: string; port: string } }
interface KX { seed: KSeed; core: number; gated: Record<string, boolean>; ings: Ing[] }
export const kx = (st: SimState): KX => {
  const s = ensureSec(st) as unknown as { k?: KX }
  return (s.k ??= { seed: {}, core: 2, gated: {}, ings: [] })
}
export const DEFAULT_COREFILE = `.:53 {
    errors
    health {
       lameduck 5s
    }
    ready
    kubernetes cluster.local in-addr.arpa ip6.arpa {
       pods insecure
       fallthrough in-addr.arpa ip6.arpa
       ttl 30
    }
    prometheus :9153
    forward . /etc/resolv.conf {
       max_concurrent 1000
    }
    cache 30
    loop
    reload
    loadbalance
}
`
const KDNS_IP = '10.96.0.10'
const words = (line: string) => (line.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? []).map(t => t.replace(/^(["'])(.*)\1$/, '$2'))
const h16 = (s: string) => { let h = 2166136261; let o = ''; for (let i = 0; i < 16; i++) { for (const c of s + i) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; o += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[h % 32] } return o }
const isUp = (p: SPod) => !p.pending && !p.status && !p.unready
const eps = (st: SimState, s: SSvc) => st.pods.filter(p => p.ns === s.ns && isUp(p) && Object.entries(s.selector).every(([k, v]) => p.labels[k] === v) && Object.keys(s.selector).length > 0)
const age = (st: SimState, t: number, h: Hooks) => h.age(st, t)

// ---------- Init ----------
export function knetInit(st: SimState, seed: KSeed) {
  const k = kx(st); k.seed = seed; k.core = seed.dns?.replicas ?? 2
  const v = vx(st)
  for (const n of st.nodes) { if (seed.cni === 'none') { (v.nodeDirs[n.name] ??= []).push('/etc/cni/net.d', '/opt/cni/bin'); v.nodeFs[n.name] ??= {} } }
  if (seed.dns) {
    if (!st.cms.some(c => c.name === 'coredns' && c.ns === 'kube-system')) st.cms.push({ name: 'coredns', ns: 'kube-system', data: { Corefile: seed.dns.corefile ?? DEFAULT_COREFILE }, created: 0 })
    if (!st.svcs.some(s => s.name === 'kube-dns')) st.svcs.push({ name: 'kube-dns', ns: 'kube-system', type: 'ClusterIP', port: 53, targetPort: 53, selector: { 'k8s-app': 'kube-dns' }, clusterIP: KDNS_IP, created: 0 })
  }
  cniFiles(st)
}

// ---------- CNI ----------
const CNI_DS = /^(weave-net|weave|kube-flannel(-ds)?|flannel|calico-node|cilium)$/
/** Name des Plug-ins, das auf dem Node arbeitet (installiert durch Seed oder durch ein laufendes DaemonSet-Pod). */
export function cniOn(st: SimState, node: string): string | null {
  const ds = st.pods.find(p => p.node === node && p.ds && p.ns === 'kube-system' && CNI_DS.test(p.ds) && isUp(p))
  if (ds) return ds.ds!.replace(/^kube-/, '').replace(/-ds$/, '').replace(/-net$/, '').replace(/-node$/, '')
  const s = kx(st).seed.cni
  return s && s !== 'none' ? s : null
}
const BIN: Record<string, string[]> = {
  bridge: ['bridge', 'dhcp', 'flannel', 'host-local', 'loopback', 'portmap', 'ptp', 'static', 'vlan'],
  weave: ['bridge', 'host-local', 'loopback', 'portmap', 'weave-ipam', 'weave-net', 'weave-plugin-2.8.1'],
  flannel: ['bridge', 'flannel', 'host-local', 'loopback', 'portmap'],
  calico: ['bridge', 'calico', 'calico-ipam', 'host-local', 'loopback', 'portmap'],
  cilium: ['cilium-cni', 'host-local', 'loopback'],
}
export const BRIDGE_CONF = `{
  "cniVersion": "0.3.1",
  "name": "mynet",
  "type": "bridge",
  "bridge": "cni0",
  "isGateway": true,
  "ipMasq": true,
  "ipam": {
    "type": "host-local",
    "subnet": "10.22.0.0/16",
    "routes": [
      { "dst": "0.0.0.0/0" }
    ]
  }
}
`
const WEAVE_CONF = `{
    "cniVersion": "0.3.0",
    "name": "weave",
    "plugins": [
        {
            "name": "weave",
            "type": "weave-net",
            "hairpinMode": true
        },
        {
            "type": "portmap",
            "capabilities": {"portMappings": true},
            "snat": true
        }
    ]
}
`
const CONF: Record<string, [string, string]> = {
  bridge: ['10-bridge.conf', BRIDGE_CONF], weave: ['10-weave.conflist', WEAVE_CONF],
  flannel: ['10-flannel.conflist', '{\n  "name": "cbr0",\n  "plugins": [ { "type": "flannel", "delegate": { "hairpinMode": true, "isDefaultGateway": true } }, { "type": "portmap" } ]\n}\n'],
  calico: ['10-calico.conflist', '{\n  "name": "k8s-pod-network",\n  "plugins": [ { "type": "calico", "ipam": { "type": "calico-ipam" } }, { "type": "portmap" } ]\n}\n'],
  cilium: ['05-cilium.conflist', '{\n  "name": "cilium",\n  "plugins": [ { "type": "cilium-cni" } ]\n}\n'],
}
/** Spiegelt die Plug-in-Dateien in `/opt/cni/bin` und `/etc/cni/net.d` der Nodes (für `ls`/`cat` per ssh). */
function cniFiles(st: SimState) {
  const v = vx(st)
  for (const n of st.nodes) {
    const fs = (v.nodeFs[n.name] ??= {}); const pl = cniOn(st, n.name)
    for (const k of Object.keys(fs)) if (k.startsWith('/opt/cni/bin/') || k.startsWith('/etc/cni/net.d/')) delete fs[k]
    if (!pl) continue
    for (const b of BIN[pl] ?? BIN.bridge) fs['/opt/cni/bin/' + b] = '(ausführbare Datei)'
    const [f, t] = CONF[pl] ?? CONF.bridge
    const custom = kx(st).seed.cniConf
    fs['/etc/cni/net.d/' + (custom ? custom.file : f)] = custom ? custom.text : t
  }
}
export function knetTick(st: SimState) {
  const k = kx(st); if (!k.seed.cni) return
  cniFiles(st)
  for (const p of st.pods) {
    if (p.pending || p.node === '' || p.static || p.ds || p.ns === 'kube-system') continue
    const key = `${p.ns}/${p.name}@${p.created}`
    if (!cniOn(st, p.node)) {
      if (!p.status) p.status = 'ContainerCreating'
      k.gated[key] = true
      EMIT(st, 'Warning', 'FailedCreatePodSandBox', `pod/${p.name}`, 'kubelet', `Failed to create pod sandbox: rpc error: code = Unknown desc = failed to setup network for sandbox: network plugin is not ready: cni config uninitialized (kein Plug-in in /etc/cni/net.d auf ${p.node})`, true)
    } else if (k.gated[key]) { delete k.gated[key]; if (p.status === 'ContainerCreating') p.status = undefined }
  }
}

// ---------- kube-proxy ----------
const svcs = (st: SimState) => st.svcs
const chainSvc = (s: SSvc) => 'KUBE-SVC-' + h16(`${s.ns}/${s.name}`)
const chainSep = (s: SSvc, ip: string) => 'KUBE-SEP-' + h16(`${s.ns}/${s.name}/${ip}`)
const mode = (st: SimState) => kx(st).seed.proxyMode ?? 'iptables'
export function natRules(st: SimState): string {
  const all = svcs(st)
  const L: string[] = []
  const hdr = (c: string, n: number, pol = '-') => L.push(`Chain ${c} (${pol === '-' ? `${n} references` : `policy ${pol}`})`, 'target     prot opt source               destination')
  hdr('PREROUTING', 0, 'ACCEPT'); L.push('KUBE-SERVICES  all  --  0.0.0.0/0            0.0.0.0/0            /* kubernetes service portals */', ''); 
  hdr('OUTPUT', 0, 'ACCEPT'); L.push('KUBE-SERVICES  all  --  0.0.0.0/0            0.0.0.0/0            /* kubernetes service portals */', '')
  hdr('KUBE-SERVICES', 2)
  if (mode(st) === 'iptables') {
    for (const s of all) L.push(`${chainSvc(s)}  tcp  --  0.0.0.0/0            ${s.clusterIP.padEnd(20)} /* ${s.ns}/${s.name} cluster IP */ tcp dpt:${s.port}`)
    L.push('KUBE-NODEPORTS  all  --  0.0.0.0/0            0.0.0.0/0            /* kubernetes service nodeports; NOTE: this must be the last rule in this chain */ ADDRTYPE match dst-type LOCAL', '')
    const np = all.filter(s => s.nodePort)
    hdr('KUBE-NODEPORTS', 1); for (const s of np) L.push(`${chainSvc(s)}  tcp  --  0.0.0.0/0            0.0.0.0/0            /* ${s.ns}/${s.name} */ tcp dpt:${s.nodePort}`); L.push('')
    for (const s of all) {
      const e = eps(st, s)
      hdr(chainSvc(s), 1)
      e.forEach((p, i) => L.push(`${chainSep(s, p.ip)}  all  --  0.0.0.0/0            0.0.0.0/0            /* ${s.ns}/${s.name} */${e.length > 1 && i < e.length - 1 ? ` statistic mode random probability ${(1 / (e.length - i)).toFixed(11)}` : ''}`))
      L.push('')
      for (const p of e) { hdr(chainSep(s, p.ip), 1); L.push(`KUBE-MARK-MASQ  all  --  ${p.ip.padEnd(20)} 0.0.0.0/0            /* ${s.ns}/${s.name} */`, `DNAT       tcp  --  0.0.0.0/0            0.0.0.0/0            /* ${s.ns}/${s.name} */ tcp to:${p.ip}:${s.targetPort}`, '') }
    }
  } else L.push('KUBE-MARK-MASQ  all  --  0.0.0.0/0            0.0.0.0/0            match-set KUBE-CLUSTER-IP dst,dst', '')
  return L.join('\n').replace(/\n+$/, '')
}
function ipvs(st: SimState): string {
  const L = ['IP Virtual Server version 1.2.1 (size=4096)', 'Prot LocalAddress:Port Scheduler Flags', '  -> RemoteAddress:Port           Forward Weight ActiveConn InActConn']
  for (const s of svcs(st)) { L.push(`TCP  ${s.clusterIP}:${s.port} rr`); for (const p of eps(st, s)) L.push(`  -> ${p.ip}:${s.targetPort}`.padEnd(40) + 'Masq    1      0          0') }
  return L.join('\n')
}
const proxyLog = (st: SimState) => {
  const m = mode(st)
  const prox = m === 'iptables' ? 'iptables' : m === 'ipvs' ? 'ipvs' : 'userspace'
  return `I0101 10:00:01.000000       1 server_others.go:72] "Using ${prox} Proxier"\nI0101 10:00:01.100000       1 server.go:661] "Version: v1.29.0"\nI0101 10:00:01.200000       1 proxier.go:262] "Setting route_localnet=1 to allow node-ports on localhost; to change this either disable iptables.localhostNodePorts (--iptables-localhost-nodeports) or set nodePortAddresses (--nodeport-addresses) to filter loopback addresses"\n` + svcs(st).map(s => `I0101 10:00:02.000000       1 proxier.go:795] "Syncing ${prox} rules" service="${s.ns}/${s.name}" clusterIP="${s.clusterIP}" port=${s.port}`).join('\n')
}

const ipn = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.')
function weaveLog(st: SimState, p: SPod): string {
  const nodes = st.nodes; const i = Math.max(0, nodes.findIndex(n => n.name === p.node)); const total = 2 ** 20; const part = Math.floor(total / nodes.length)
  const base = (10 << 24) + (32 << 16); const lo = base + i * part; const hi = lo + part - 1
  const mac = (n: number) => `7a:3f:${(n * 37 % 256).toString(16).padStart(2, '0')}:c1:0e:${(n * 91 % 256).toString(16).padStart(2, '0')}`
  const T = '2024/01/01 10:00:'
  return [
    `INFO: ${T}00.000000 Command line options: map[conn-limit:200 datapath:datapath db-prefix:/weavedb/weave-net docker-bridge:docker0 expect-npc:true host-root:/host http-addr:127.0.0.1:6784 ipalloc-init:consensus=${nodes.length} ipalloc-range:10.32.0.0/12 name:${mac(i)} nickname:${p.node} no-dns:true port:6783]`,
    `INFO: ${T}00.100000 weave  2.8.1`,
    `INFO: ${T}00.300000 Bridge type is bridged_fastdp`,
    `INFO: ${T}00.300000 Communication between peers is unencrypted.`,
    `INFO: ${T}00.400000 Our name is ${mac(i)}(${p.node})`,
    `INFO: ${T}00.400000 Launch detected - using supplied peer list: [${nodes.map(n => n.ip).join(' ')}]`,
    `INFO: ${T}00.500000 [allocator ${mac(i)}] Initialising with persisted data`,
    `INFO: ${T}01.000000 [allocator ${mac(i)}] Allocator (IPAM) range 10.32.0.0/12, ${nodes.length} Peers; dieser Node verwaltet ${ipn(lo)} – ${ipn(hi)} (${part} Adressen, vereinfachte Aufteilung)`,
    ...nodes.filter(n => n.name !== p.node).map((n, j) => `INFO: ${T}0${2 + j}.000000 ->[${n.ip}:6783] attempting connection`),
    `INFO: ${T}05.000000 Sniffing traffic on datapath (via ODP)`,
  ].join('\n')
}

// ---------- Cluster-DNS ----------
export interface CoreCfg { ok: boolean; err?: string; domain: string; kube: boolean; pods: 'disabled' | 'insecure' | 'verified'; forward: boolean }
export function corefile(st: SimState): CoreCfg {
  const cm = st.cms.find(c => c.name === 'coredns' && c.ns === 'kube-system')
  const text = (cm?.data.Corefile ?? '').replace(/#.*$/gm, '')
  const open = (text.match(/\{/g) ?? []).length, close = (text.match(/\}/g) ?? []).length
  if (!cm) return { ok: false, err: 'ConfigMap coredns fehlt', domain: 'cluster.local', kube: false, pods: 'disabled', forward: false }
  if (open !== close) return { ok: false, err: 'Corefile: Klammern unausgeglichen', domain: 'cluster.local', kube: false, pods: 'disabled', forward: false }
  const km = /^\s*kubernetes\s+([^\s{]+)/m.exec(text)
  const pm = /^\s*pods\s+(\w+)/m.exec(text)
  const unknown = text.split('\n').map(l => l.trim().split(/\s+/)[0]).filter(w => w && !['{', '}'].includes(w) && !/^(\.|[\w.-]+):\d+$/.test(w)).find(w => !['errors', 'health', 'ready', 'kubernetes', 'pods', 'fallthrough', 'ttl', 'prometheus', 'forward', 'max_concurrent', 'cache', 'loop', 'reload', 'loadbalance', 'lameduck', 'upstream', 'hosts', 'log', 'rewrite', 'template', 'file', 'endpoint_pod_names', 'transfer', 'to', 'denial', 'success', 'prefetch', 'policy', 'health_check', 'max_fails', 'expire', 'tls'].includes(w))
  if (pm && !['disabled', 'insecure', 'verified'].includes(pm[1])) return { ok: false, err: `Corefile: Error during parsing: unknown pods mode '${pm[1]}'`, domain: km?.[1] ?? 'cluster.local', kube: !!km, pods: 'disabled', forward: false }
  if (unknown) return { ok: false, err: `Corefile:  Unknown directive '${unknown}'`, domain: km?.[1] ?? 'cluster.local', kube: !!km, pods: 'disabled', forward: false }
  return { ok: true, domain: km?.[1] ?? 'cluster.local', kube: !!km, pods: (pm?.[1] as CoreCfg['pods']) ?? 'disabled', forward: /^\s*forward\s/m.test(text) }
}
const EXT: Record<string, string> = { 'www.google.com': '142.250.74.36', 'google.com': '142.250.74.36', 'kubernetes.io': '147.75.40.148', 'github.com': '140.82.121.3' }
export type DnsRes = { st: 'ok'; ip: string; fqdn: string } | { st: 'nx' } | { st: 'timeout' }
const dnsUp = (st: SimState) => kx(st).seed.dns !== undefined && kx(st).core > 0 && corefile(st).ok
export function podResolv(st: SimState, ns: string): string {
  const d = corefile(st).domain; const ip = st.svcs.find(s => s.name === 'kube-dns' && s.ns === 'kube-system')?.clusterIP ?? KDNS_IP
  return `search ${ns}.svc.${d} svc.${d} ${d}\nnameserver ${ip}\noptions ndots:5`
}
export function resolveIn(st: SimState, ns: string, name0: string): DnsRes {
  if (!dnsUp(st)) return { st: 'timeout' }
  const cf = corefile(st); const D = cf.domain; const name = name0.replace(/\.$/, '')
  const cands = name0.endsWith('.') || name.split('.').length > 4 ? [name, `${name}.${ns}.svc.${D}`, `${name}.svc.${D}`, `${name}.${D}`] : [`${name}.${ns}.svc.${D}`, `${name}.svc.${D}`, `${name}.${D}`, name]
  if (cf.kube) for (const c of cands) {
    const lab = c.split('.'); const dl = D.split('.')
    if (lab.slice(-dl.length).join('.') !== D) continue
    const rest = lab.slice(0, lab.length - dl.length)
    if (rest.length === 3 && rest[2] === 'svc') { const s = st.svcs.find(x => x.name === rest[0] && x.ns === rest[1]); if (s) return { st: 'ok', ip: s.clusterIP, fqdn: c } }
    if (rest.length === 3 && rest[2] === 'pod' && cf.pods !== 'disabled' && /^\d+-\d+-\d+-\d+$/.test(rest[0])) {
      const ip = rest[0].replace(/-/g, '.'); const p = st.pods.find(x => x.ip === ip && x.ns === rest[1])
      if (cf.pods === 'insecure' || p) return { st: 'ok', ip, fqdn: c }
    }
  }
  if (cf.forward && EXT[name]) return { st: 'ok', ip: EXT[name], fqdn: name }
  return { st: 'nx' }
}
const nslookup = (st: SimState, ns: string, n: string): Result => {
  const r = resolveIn(st, ns, n); const ip = st.svcs.find(s => s.name === 'kube-dns')?.clusterIP ?? KDNS_IP
  if (r.st === 'timeout') return { out: ';; connection timed out; no servers could be reached', err: true }
  const head = `Server:\t\t${ip}\nAddress:\t${ip}#53\n`
  return r.st === 'nx' ? { out: `${head}\n** server can't find ${n}: NXDOMAIN`, err: true } : { out: `${head}\nName:\t${r.fqdn}\nAddress: ${r.ip}` }
}

// ---------- Ingress ----------
const PHONY = /^(Exact|Prefix|ImplementationSpecific)$/
export function ingressApply(st: SimState, cmd: string, doc: YM, name: string, ns: string, fname: string, text: string): Result {
  const k = kx(st); const ver = str(doc.apiVersion as never) ?? ''; const spec = asMap(doc.spec as never) as YM
  if (cmd !== 'apply' && cmd !== 'create') return { out: 'Für Ingress werden im Labor nur apply/create unterstützt.', err: true }
  if (ver !== 'networking.k8s.io/v1') return { out: `error: resource mapping not found for name: "${name}" namespace: "${ns}" from "${fname}": no matches for kind "Ingress" in version "${ver}"\nensure CRDs are installed first (gültig ist \`networking.k8s.io/v1\`)`, err: true }
  const bad = (m: string): Result => ({ out: `The Ingress "${name}" is invalid: ${m}`, err: true })
  const rules: Ing['rules'] = []
  const parseBackend = (b: YM, path: string): { svc: string; port: string } | string => {
    const sv = asMap(b.service as never) as YM; const sn = str(sv.name as never)
    if (!sn) return `${path}.service.name: Required value`
    const pt = asMap(sv.port as never) as YM; const num = pt.number, nm = str(pt.name as never)
    if (num === undefined && !nm) return `${path}.service.port: Required value: port name or number is required`
    return { svc: sn, port: String(num ?? nm) }
  }
  const rs = asList(spec.rules as never)
  for (let i = 0; i < rs.length; i++) {
    const r = asMap(rs[i] as never) as YM; const host = str(r.host as never)
    const paths: Ing['rules'][0]['paths'] = []
    const ps = asList(asMap(r.http as never).paths as never)
    if (r.http !== undefined && !ps.length) return bad(`spec.rules[${i}].http.paths: Required value`)
    for (let j = 0; j < ps.length; j++) {
      const p = asMap(ps[j] as never) as YM; const pre = `spec.rules[${i}].http.paths[${j}]`
      const type = str(p.pathType as never); const path = str(p.path as never)
      if (!type) return bad(`${pre}.pathType: Required value: pathType must be specified`)
      if (!PHONY.test(type)) return bad(`${pre}.pathType: Unsupported value: "${type}": supported values: "Exact", "ImplementationSpecific", "Prefix"`)
      if (type !== 'ImplementationSpecific' && (!path || !path.startsWith('/'))) return bad(`${pre}.path: Invalid value: "${path ?? ''}": must be an absolute path`)
      const b = parseBackend(asMap(p.backend as never) as YM, `${pre}.backend`); if (typeof b === 'string') return bad(b)
      paths.push({ path: path ?? '/', type, ...b })
    }
    rules.push({ host, paths })
  }
  let def: Ing['def']
  if (spec.defaultBackend !== undefined) { const b = parseBackend(asMap(spec.defaultBackend as never) as YM, 'spec.defaultBackend'); if (typeof b === 'string') return bad(b); def = b }
  if (!rules.length && !def) return bad('spec: Invalid value: "null": either `defaultBackend` or `rules` must be specified')
  const ex = k.ings.find(x => x.name === name && x.ns === ns)
  if (ex && cmd === 'create') return { out: `Error from server (AlreadyExists): error when creating "${fname}": ingresses.networking.k8s.io "${name}" already exists`, err: true }
  if (ex) { const same = ex.text === text; ex.text = text; ex.rules = rules; ex.def = def; return { out: `ingress.networking.k8s.io/${name} ${same ? 'unchanged' : 'configured'}` } }
  k.ings.push({ name, ns, text, rules, def, created: st.t }); return { out: `ingress.networking.k8s.io/${name} created` }
}
const nextSvcIp = (st: SimState) => `10.96.${10 + st.svcs.length}.${20 + st.svcs.length * 13 % 200}`
export function serviceApply(st: SimState, cmd: string, doc: YM, name: string, ns: string, fname: string): Result {
  if (cmd !== 'apply' && cmd !== 'create') return { out: 'Für Service werden im Labor nur apply/create unterstützt.', err: true }
  const spec = asMap(doc.spec as never) as YM; const type = (str(spec.type as never) ?? 'ClusterIP') as SSvc['type']
  if (!['ClusterIP', 'NodePort', 'LoadBalancer'].includes(type)) return { out: `The Service "${name}" is invalid: spec.type: Unsupported value: "${type}": supported values: "ClusterIP", "ExternalName", "LoadBalancer", "NodePort"`, err: true }
  const ports = asList(spec.ports as never).map(p => asMap(p as never) as YM)
  if (!ports.length) return { out: `The Service "${name}" is invalid: spec.ports: Required value`, err: true }
  const p0 = ports[0]; const port = Number(p0.port); if (!Number.isFinite(port)) return { out: `The Service "${name}" is invalid: spec.ports[0].port: Required value`, err: true }
  const tp = p0.targetPort === undefined ? port : Number(p0.targetPort); const np = p0.nodePort !== undefined ? Number(p0.nodePort) : undefined
  if (np !== undefined && (np < 30000 || np > 32767)) return { out: `The Service "${name}" is invalid: spec.ports[0].nodePort: Invalid value: ${np}: provided port is not in the valid range. The range of valid ports is 30000-32767`, err: true }
  const sel = Object.fromEntries(Object.entries(asMap(spec.selector as never)).map(([k, v]) => [k, String(v)]))
  const ex = st.svcs.find(s => s.name === name && s.ns === ns)
  if (ex && cmd === 'create') return { out: `Error from server (AlreadyExists): error when creating "${fname}": services "${name}" already exists`, err: true }
  const nodePort = type === 'ClusterIP' ? undefined : np ?? ex?.nodePort ?? 30000 + (st.svcs.length * 7 + 8) % 2000
  if (ex) { Object.assign(ex, { type, port, targetPort: tp, nodePort, selector: sel }); return { out: `service/${name} configured` } }
  st.svcs.push({ name, ns, type, port, targetPort: tp, nodePort, selector: sel, clusterIP: nextSvcIp(st), created: st.t })
  return { out: `service/${name} created` }
}
/** Backend-Beschreibung wie `kubectl describe ingress`. */
const backendTxt = (st: SimState, ns: string, b: { svc: string; port: string }) => {
  const s = st.svcs.find(x => x.name === b.svc && x.ns === ns)
  if (!s) return `${b.svc}:${b.port} (<error: services "${b.svc}" not found>)`
  const e = eps(st, s); return `${b.svc}:${b.port} (${e.length ? e.map(p => `${p.ip}:${s.targetPort}`).join(',') : '<none>'})`
}
const hostsOf = (i: Ing) => [...new Set(i.rules.map(r => r.host ?? '*'))].join(',') || '*'
function ingDescribe(st: SimState, i: Ing, h: Hooks): string {
  const L = [`Name:             ${i.name}`, 'Labels:           <none>', `Namespace:        ${i.ns}`, 'Address:          ', 'Ingress Class:    <none>', `Default backend:  ${i.def ? backendTxt(st, i.ns, i.def) : '<default>'}`, 'Rules:', '  Host                 Path  Backends', '  ----                 ----  --------']
  for (const r of i.rules) { L.push(`  ${r.host ?? '*'}`); for (const p of r.paths) L.push(`                       ${p.path.padEnd(5)} ${backendTxt(st, i.ns, p)}`) }
  L.push('Annotations:      <none>', 'Events:            <none>')
  void h; return L.join('\n')
}
/** Controller-Pods: Image oder Label deuten auf einen Ingress-Controller hin. */
const isCtrl = (p: SPod) => /ingress-controller|ingress-nginx|traefik|haproxy-ingress/.test(p.image) || /ingress/.test(Object.values(p.labels).join(' '))
export function ingressRoute(st: SimState, host: string, path: string): { code: number; body: string } {
  const all = kx(st).ings
  type M = { len: number; b: { svc: string; port: string }; ns: string }
  let best: M | undefined
  for (const i of all) for (const r of i.rules) {
    if (r.host && r.host !== host) continue
    for (const p of r.paths) {
      const ok = p.type === 'Exact' ? path === p.path : p.path === '/' || path === p.path || path.startsWith(p.path.replace(/\/$/, '') + '/')
      if (ok) { const len = p.path.length + (r.host ? 1000 : 0) + (p.type === 'Exact' ? 5000 : 0); if (!best || len > best.len) best = { len, b: p, ns: i.ns } }
    }
  }
  if (!best) { const d = all.find(i => i.def); if (d) best = { len: 0, b: d.def!, ns: d.ns } }
  if (!best) return { code: 404, body: '404 page not found (default backend – no Ingress rule matches)' }
  const s = st.svcs.find(x => x.name === best!.b.svc && x.ns === best!.ns)
  if (!s) return { code: 503, body: `503 Service Temporarily Unavailable (Service ${best.b.svc} existiert nicht)` }
  const e = eps(st, s); if (!e.length) return { code: 503, body: `503 Service Temporarily Unavailable (Service ${s.name} hat keine Endpoints)` }
  if (String(s.port) !== best.b.port && best.b.port !== String(s.port)) return { code: 503, body: `503 Service Temporarily Unavailable (Service ${s.name} hat keinen Port ${best.b.port})` }
  const p = e[st.curlSeq++ % e.length]
  return { code: 200, body: `Antwort von Pod ${p.name} (${p.ip}:${s.targetPort}) – Service ${s.name}` }
}
/** `curl` gegen den Ingress-Controller (Node-IP + NodePort oder Hostname der Regeln + NodePort). */
function curlIngress(st: SimState, a: string[]): Result | null {
  const url = a.find(x => /^https?:\/\//.test(x)); if (!url) return null
  const m = /^https?:\/\/([^/:]+)(?::(\d+))?(\/[^\s?]*)?/.exec(url); if (!m) return null
  const port = m[2] ? Number(m[2]) : 80; const path = m[3] ?? '/'
  const hi = a.findIndex(x => x === '-H' || x === '--header'); const hh = hi >= 0 ? /^Host:\s*(\S+)/i.exec(a[hi + 1] ?? '')?.[1] : undefined
  const node = st.nodes.find(n => n.ip === m[1])
  const known = kx(st).ings.some(i => i.rules.some(r => r.host === m[1]))
  const svc = st.svcs.find(s => (node || known) ? s.nodePort === port : (s.clusterIP === m[1] && s.port === port))
  if (!svc || !st.pods.some(p => isCtrl(p) && isUp(p) && Object.entries(svc.selector).every(([k, v]) => p.labels[k] === v) && p.ns === svc.ns)) {
    if (node && !svc) return { out: `curl: (7) Failed to connect to ${m[1]} port ${port}: Connection refused`, err: true }
    return null
  }
  const r = ingressRoute(st, hh ?? (node ? '' : m[1]), path)
  return r.code === 200 ? { out: r.body } : { out: `HTTP ${r.body}`, err: true }
}

// ---------- Befehle ----------
const nsOf = (st: SimState, w: string[]) => { const i = w.findIndex(x => x === '-n' || x === '--namespace'); return i >= 0 ? w[i + 1] : st.ctxNs }
export function knetCmd(st: SimState, line: string, a: string[], h: Hooks): Result | null {
  const k = kx(st); if (!Object.keys(k.seed).length) return null
  if (a[0] === 'iptables' && st.host && (a.includes('nat') || a.includes('-t'))) {
    if (!a.includes('-L') && !a.includes('-S')) return null
    const full = natRules(st)
    if (a.includes('-S')) return { out: full.split('\n').filter(l => /^Chain/.test(l)).map(l => '-N ' + l.split(' ')[1]).join('\n') }
    const ci = a.indexOf('-L') + 1; const chain = a[ci] && !a[ci].startsWith('-') ? a[ci] : undefined
    if (chain) { const blocks = full.split(/\n\n/).filter(b => b.startsWith(`Chain ${chain} `)); if (!blocks.length) return { out: `iptables: No chain/target/match by that name.`, err: true }; return { out: blocks.join('\n\n') } }
    return { out: full }
  }
  if (a[0] === 'ipvsadm' && st.host) return mode(st) === 'ipvs' ? { out: ipvs(st) } : { out: 'Can\'t initialize ipvs: Protocol not available\nAre you sure that IP Virtual Server is built in the kernel or as module?', err: true }
  if (a[0] !== 'kubectl') return null
  const w = words(line); const ns = nsOf(st, w)
  const pos = w.slice(1).filter((x, i, l) => !x.startsWith('-') && !(i > 0 && ['-n', '--namespace', '-o', '--output', '-l', '--selector', '-c', '--replicas'].includes(l[i - 1])))
  const sub = pos[0]
  const all = w.includes('-A') || w.includes('--all-namespaces')
  const oi = w.findIndex(x => x === '-o' || x === '--output'); const ofmt = oi >= 0 ? w[oi + 1] : undefined
  const li = w.findIndex(x => x === '-l' || x === '--selector'); const sel = li >= 0 ? w[li + 1] : w.find(x => x.startsWith('--selector='))?.slice(11)
  // logs von kube-proxy
  if (sub === 'logs' && (sel === 'k8s-app=kube-proxy' || /^kube-proxy-/.test(pos[1] ?? ''))) return { out: proxyLog(st) }
  // Weave-Logs (vereinfachte Ausgabe)
  if (sub === 'logs') {
    const wp = st.pods.find(p => p.ds && CNI_DS.test(p.ds) && p.ns === ns && (pos[1] ? p.name === pos[1] : sel ? Object.entries(Object.fromEntries(sel.split(',').map(x => x.split('=')))).every(([k2, v2]) => p.labels[k2] === v2) : false))
    if (wp) return { out: weaveLog(st, wp) }
  }
  // Ingress
  const kind = (pos[1] ?? '').toLowerCase()
  if (['ingress', 'ingresses', 'ing'].includes(kind) || (pos[1] ?? '').startsWith('ingress.networking')) {
    const l = k.ings.filter(i => (all || i.ns === ns) && (!pos[2] || i.name === pos[2]))
    if (sub === 'get') {
      if (pos[2] && !l.length) return { out: `Error from server (NotFound): ingresses.networking.k8s.io "${pos[2]}" not found`, err: true }
      if (!l.length) return { out: `No resources found${all ? '' : ` in ${ns} namespace`}.` }
      if (ofmt === 'yaml') return { out: l.map(i => i.text.trimEnd()).join('\n---\n') }
      return { out: h.table([[...(all ? ['NAMESPACE'] : []), 'NAME', 'CLASS', 'HOSTS', 'ADDRESS', 'PORTS', 'AGE'], ...l.map(i => [...(all ? [i.ns] : []), i.name, '<none>', hostsOf(i), '', '80', age(st, i.created, h)])]) }
    }
    if (sub === 'describe') { if (!l.length) return { out: pos[2] ? `Error from server (NotFound): ingresses.networking.k8s.io "${pos[2]}" not found` : `No resources found in ${ns} namespace.`, err: !!pos[2] }; return { out: l.map(i => ingDescribe(st, i, h)).join('\n\n') } }
    if (sub === 'delete') { if (!pos[2]) return { out: 'error: ingress-Name fehlt', err: true }; const i = l[0]; if (!i) return { out: `Error from server (NotFound): ingresses.networking.k8s.io "${pos[2]}" not found`, err: true }; k.ings = k.ings.filter(x => x !== i); return { out: `ingress.networking.k8s.io "${i.name}" deleted` } }
  }
  // CoreDNS
  if (k.seed.dns) {
    if (sub === 'scale' && ['deploy', 'deployment', 'deployments', 'deployment.apps/coredns', 'deploy/coredns'].includes(pos[1] ?? '') && (pos[2] === 'coredns' || /\/coredns$/.test(pos[1] ?? ''))) {
      const ri = w.findIndex(x => x.startsWith('--replicas')); const v = ri >= 0 ? (w[ri].includes('=') ? w[ri].split('=')[1] : w[ri + 1]) : undefined
      if (v === undefined || !/^\d+$/.test(v)) return { out: 'error: required flag(s) "replicas" not set', err: true }
      if (ns !== 'kube-system') return { out: `Error from server (NotFound): deployments.apps "coredns" not found`, err: true }
      k.core = Number(v); return { out: 'deployment.apps/coredns scaled' }
    }
    if (sub === 'get' && ['deploy', 'deployment', 'deployments'].includes(pos[1] ?? '') && (ns === 'kube-system' || all) && !st.deploys.some(d => d.ns === 'kube-system')) {
      return { out: h.table([[...(all ? ['NAMESPACE'] : []), 'NAME', 'READY', 'UP-TO-DATE', 'AVAILABLE', 'AGE'], [...(all ? ['kube-system'] : []), 'coredns', `${k.core}/${k.core}`, String(k.core), String(k.core), '2d']]) }
    }
    if (sub === 'get' && ['pods', 'pod', 'po'].includes(pos[1] ?? '') && sel === 'k8s-app=kube-dns') {
      const bad = !corefile(st).ok
      const rows = Array.from({ length: k.core }, (_, i) => ['coredns-5dd5756b68-' + ['x7k2p', 'q9m4z', 'b2c8d'][i % 3], bad ? '0/1' : '1/1', bad ? 'CrashLoopBackOff' : 'Running', bad ? '5' : '0', '2d'])
      return rows.length ? { out: h.table([['NAME', 'READY', 'STATUS', 'RESTARTS', 'AGE'], ...rows]) } : { out: 'No resources found in kube-system namespace.' }
    }
    if (sub === 'logs' && (sel === 'k8s-app=kube-dns' || /^coredns-/.test(pos[1] ?? ''))) {
      const cf = corefile(st)
      return { out: cf.ok ? '.:53\n[INFO] plugin/reload: Running configuration SHA512 = 6a9d0f…\nCoreDNS-1.10.1\nlinux/amd64, go1.20' : `.:53\n[ERROR] Failed to start CoreDNS: ${cf.err}\nplugin/forward: no nameservers found`, err: !cf.ok }
    }
    if (sub === 'get' && ['endpoints', 'ep'].includes(pos[1] ?? '') && pos[2] === 'kube-dns') {
      const e = corefile(st).ok ? Array.from({ length: k.core }, (_, i) => `10.244.0.${2 + i}:53`).join(',') : ''
      return { out: h.table([['NAME', 'ENDPOINTS', 'AGE'], ['kube-dns', e || '<none>', '2d']]) }
    }
    if (sub === 'exec') {
      const di = w.indexOf('--'); if (di < 0) return null
      const pre = w.slice(2, di).filter((x, i, l) => !x.startsWith('-') && !(i > 0 && ['-n', '--namespace', '-c'].includes(l[i - 1])))
      const p = st.pods.find(x => x.name === pre[0] && x.ns === ns); if (!p) return null
      const c = w.slice(di + 1); const tool = c[0]
      if (tool === 'cat' && c[1] === '/etc/resolv.conf') return { out: podResolv(st, p.ns) }
      if (tool === 'nslookup' && c[1]) return nslookup(st, p.ns, c[1])
      if (tool === 'host' && c[1]) { const r = resolveIn(st, p.ns, c[1]); return r.st === 'ok' ? { out: `${r.fqdn} has address ${r.ip}` } : r.st === 'nx' ? { out: `Host ${c[1]} not found: 3(NXDOMAIN)`, err: true } : { out: ';; connection timed out; no servers could be reached', err: true } }
      if (tool === 'curl' || tool === 'wget') {
        const u = c.find(x => /^https?:\/\//.test(x)) ?? c.slice(1).find(x => !x.startsWith('-')) ?? ''
        const m = /^(?:https?:\/\/)?([^/:]+)(?::(\d+))?/.exec(u); if (!m) return null
        if (/^\d+\.\d+\.\d+\.\d+$/.test(m[1])) return null
        const r = resolveIn(st, p.ns, m[1])
        if (r.st !== 'ok') return { out: `curl: (6) Could not resolve host: ${m[1]}`, err: true }
        const s = st.svcs.find(x => x.clusterIP === r.ip); const port = m[2] ? Number(m[2]) : 80
        if (!s) return { out: `curl: (7) Failed to connect to ${m[1]} port ${port}: Connection refused (Pod-IP ${r.ip} antwortet im Labor nicht)`, err: true }
        if (s.port !== port) return { out: `curl: (7) Failed to connect to ${m[1]} port ${port}: Connection refused`, err: true }
        const e = eps(st, s); if (!e.length) return { out: `curl: (7) Failed to connect to ${m[1]} port ${port}: Connection refused (Service ${s.name} hat keine Endpoints)`, err: true }
        const t = e[st.curlSeq++ % e.length]; return { out: `Antwort von Pod ${t.name} (${t.ip}:${s.targetPort})` }
      }
    }
  }
  return null
}
/** curl am Arbeitsplatz/Node gegen den Ingress-Controller (läuft vor dem Standard-curl). */
export function knetCurl(st: SimState, a: string[]): Result | null { return kx(st).ings.length || kx(st).seed.ingress ? curlIngress(st, a) : null }

// ---------- Ziele ----------
export function knetGoal(st: SimState, g: LabGoal): boolean | undefined {
  const gg = g as unknown as Record<string, unknown>; const k = kx(st)
  switch (g.t as string) {
    case 'kcni': { const nodes = gg.node ? st.nodes.filter(n => n.name === gg.node) : st.nodes; return nodes.length > 0 && nodes.every(n => !!cniOn(st, n.name)) === (gg.on !== false) }
    case 'kdns': {
      const p = st.pods.find(x => x.name === gg.from && x.ns === ((gg.ns as string) ?? 'default')); if (!p) return false
      const r = resolveIn(st, p.ns, String(gg.name)); const ok = r.st === 'ok'
      if (gg.ip !== undefined) return r.st === 'ok' && r.ip === gg.ip
      if (gg.svc !== undefined) { const s = st.svcs.find(x => x.name === gg.svc && x.ns === ((gg.svcNs as string) ?? p.ns)); return !!s && r.st === 'ok' && r.ip === s.clusterIP }
      return ok === (gg.ok !== false)
    }
    case 'kcore': return (gg.replicas === undefined || k.core === gg.replicas) && (gg.ok === undefined || corefile(st).ok === gg.ok) && (gg.pods === undefined || corefile(st).pods === gg.pods)
    case 'king': {
      const i = k.ings.find(x => x.name === gg.name && x.ns === ((gg.ns as string) ?? 'default')); if (gg.absent) return !i; if (!i) return false
      if (gg.host === undefined && gg.path === undefined && gg.svc === undefined && gg.def === undefined) return true
      if (gg.def !== undefined) return i.def?.svc === gg.def
      return i.rules.some(r => (gg.host === undefined || r.host === gg.host) && r.paths.some(p => (gg.path === undefined || p.path === gg.path) && (gg.svc === undefined || p.svc === gg.svc)))
    }
    case 'kreq': {
      const r = knetCurl(st, words(String(gg.cmd))) ?? { out: '', err: true }
      return (gg.has === undefined || r.out.includes(String(gg.has))) && (!!r.err === (gg.ok === false))
    }
    case 'kmode': return mode(st) === gg.mode
  }
  return undefined
}
