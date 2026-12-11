// Sektor 11: Authentifizierung am kube-apiserver (Token-Datei, Zertifikate, anonym), TLS-Prüfung von curl,
// Neustart des API-Servers über das Static-Pod-Manifest, minimales RBAC (wird in Sektor 13 ausgebaut).
import type { SimState, Result } from './kubesim'
import type { LabGoal } from './types'
import type { Hooks } from './ops'
import { parseYaml, asMap, asList, str } from './sched'
import { discovery } from './apigroups'
import { PKI_DIR, ensureSec, nodeFs, readFile, readPem, writeFile, openssl, verifyCert, hostMatches, dnOf, cnOf, dnStr, fromPem, nowMs, CLUSTER_IP, listDir, type CertObj, type SecState } from './pki'

// ---------- Standard-Manifest (kubeadm, v1.30) ----------
export interface ApiOpts { flags?: string[]; remove?: string[]; mounts?: { name: string; mountPath: string; hostPath: string }[] }
export const API_FLAGS: string[] = [
  '--advertise-address=192.168.49.2', '--allow-privileged=true', '--authorization-mode=Node,RBAC', '--client-ca-file=/etc/kubernetes/pki/ca.crt', '--enable-admission-plugins=NodeRestriction',
  '--enable-bootstrap-token-auth=true', '--etcd-cafile=/etc/kubernetes/pki/etcd/ca.crt', '--etcd-certfile=/etc/kubernetes/pki/apiserver-etcd-client.crt', '--etcd-keyfile=/etc/kubernetes/pki/apiserver-etcd-client.key',
  '--etcd-servers=https://127.0.0.1:2379', '--kubelet-client-certificate=/etc/kubernetes/pki/apiserver-kubelet-client.crt', '--kubelet-client-key=/etc/kubernetes/pki/apiserver-kubelet-client.key',
  '--kubelet-preferred-address-types=InternalIP,ExternalIP,Hostname', '--proxy-client-cert-file=/etc/kubernetes/pki/front-proxy-client.crt', '--proxy-client-key-file=/etc/kubernetes/pki/front-proxy-client.key',
  '--requestheader-allowed-names=front-proxy-client', '--requestheader-client-ca-file=/etc/kubernetes/pki/front-proxy-ca.crt', '--requestheader-extra-headers-prefix=X-Remote-Extra-', '--requestheader-group-headers=X-Remote-Group',
  '--requestheader-username-headers=X-Remote-User', '--secure-port=6443', '--service-account-issuer=https://kubernetes.default.svc.cluster.local', '--service-account-key-file=/etc/kubernetes/pki/sa.pub',
  '--service-account-signing-key-file=/etc/kubernetes/pki/sa.key', '--service-cluster-ip-range=10.96.0.0/12', '--tls-cert-file=/etc/kubernetes/pki/apiserver.crt', '--tls-private-key-file=/etc/kubernetes/pki/apiserver.key',
]
export function apiManifest(o: ApiOpts = {}): string {
  const drop = new Set(o.remove ?? [])
  const flags = [...API_FLAGS.filter(f => !drop.has(f.replace(/^--/, '').split('=')[0])), ...(o.flags ?? [])]
  const vols = [{ name: 'ca-certs', mountPath: '/etc/ssl/certs', hostPath: '/etc/ssl/certs' }, { name: 'k8s-certs', mountPath: '/etc/kubernetes/pki', hostPath: '/etc/kubernetes/pki' }, ...(o.mounts ?? [])]
  return `apiVersion: v1\nkind: Pod\nmetadata:\n  annotations:\n    kubeadm.kubernetes.io/kube-apiserver.advertise-address.endpoint: 192.168.49.2:6443\n  labels:\n    component: kube-apiserver\n    tier: control-plane\n  name: kube-apiserver\n  namespace: kube-system\nspec:\n  containers:\n  - command:\n    - kube-apiserver\n${flags.map(f => `    - ${f}`).join('\n')}\n    image: registry.k8s.io/kube-apiserver:v1.30.0\n    name: kube-apiserver\n    volumeMounts:\n${vols.map(v => `    - mountPath: ${v.mountPath}\n      name: ${v.name}\n      readOnly: true`).join('\n')}\n  hostNetwork: true\n  priorityClassName: system-node-critical\n  volumes:\n${vols.map(v => `  - hostPath:\n      path: ${v.hostPath}\n      type: DirectoryOrCreate\n    name: ${v.name}`).join('\n')}\n`
}
export const DEFAULT_API = apiManifest()

// ---------- Zustand ----------
export interface Rule { apiGroups: string[]; resources: string[]; verbs: string[]; resourceNames?: string[] }
export interface RRole { name: string; ns?: string; rules: Rule[]; created: number }
export interface Subject { kind: string; name: string; ns?: string }
export interface RBinding { name: string; ns?: string; subjects: Subject[]; roleRef: { kind: string; name: string }; created: number }
export interface ApiCfg { abac?: string; servedPem?: string; tokenFile?: string; anonymous: boolean; authz: string[]; clientCa: string; tlsCert: string; tlsKey: string; port: number }
export interface ApiRt { tokens?: string; man: string; cfg: ApiCfg; state: 'running' | 'starting' | 'crash'; upAt: number; err?: string; since: number; attempts: number }
export interface SAcct { name: string; ns: string; created: number; automount?: boolean }
export interface SaTok { ns: string; name: string; exp?: number; kind: 'request' | 'secret' }
export interface AuthExt { mat?: boolean; api?: ApiRt; roles: RRole[]; bindings: RBinding[]; sas?: SAcct[]; stoks?: Record<string, SaTok> }
type Sec = SecState & Partial<AuthExt>
export const sec = (st: SimState): SecState & AuthExt => {
  const s = ensureSec(st) as Sec
  if (!s.roles) { s.roles = builtinRoles(); s.bindings = [{ name: 'kubeadm:cluster-admins', subjects: [{ kind: 'Group', name: 'kubeadm:cluster-admins' }], roleRef: { kind: 'ClusterRole', name: 'cluster-admin' }, created: 0 }] }
  return s as SecState & AuthExt
}
const READ = ['get', 'list', 'watch']
const builtinRoles = (): RRole[] => [
  { name: 'cluster-admin', rules: [{ apiGroups: ['*'], resources: ['*'], verbs: ['*'] }], created: 0 },
  { name: 'admin', rules: [{ apiGroups: ['', 'apps', 'batch'], resources: ['*'], verbs: ['*'] }], created: 0 },
  { name: 'edit', rules: [{ apiGroups: ['', 'apps', 'batch'], resources: ['pods', 'pods/log', 'services', 'configmaps', 'secrets', 'deployments', 'replicasets', 'jobs', 'persistentvolumeclaims'], verbs: ['get', 'list', 'watch', 'create', 'update', 'patch', 'delete'] }], created: 0 },
  { name: 'view', rules: [{ apiGroups: ['', 'apps', 'batch'], resources: ['pods', 'pods/log', 'services', 'configmaps', 'deployments', 'replicasets', 'jobs', 'persistentvolumeclaims', 'namespaces', 'endpoints'], verbs: READ }], created: 0 },
]

/** Alle ServiceAccounts: der automatisch angelegte `default` je Namespace plus die angelegten. */
export const saList = (st: SimState): SAcct[] => { const s = sec(st); const ex = s.sas ?? []; const defs = st.namespaces.filter(n => !ex.some(x => x.ns === n && x.name === 'default')).map(n => ({ name: 'default', ns: n, created: 0 })); return [...defs, ...ex] }
export const cpNode = (st: SimState) => st.nodes.find(n => n.role === 'control-plane') ?? st.nodes[0]

// ---------- Manifest lesen und prüfen ----------
const KNOWN = new Set([...API_FLAGS.map(f => f.replace(/^--/, '').split('=')[0]),
  'token-auth-file', 'anonymous-auth', 'oidc-issuer-url', 'oidc-client-id', 'oidc-username-claim', 'oidc-groups-claim', 'audit-log-path', 'audit-policy-file', 'audit-log-maxage', 'encryption-provider-config', 'v', 'feature-gates',
  'disable-admission-plugins', 'authentication-token-webhook-config-file', 'authorization-webhook-config-file', 'authorization-policy-file', 'runtime-config', 'profiling', 'max-requests-inflight', 'bind-address', 'external-hostname', 'cloud-provider', 'tls-min-version'])
const FILE_FLAGS = ['token-auth-file', 'client-ca-file', 'tls-cert-file', 'tls-private-key-file', 'etcd-cafile', 'etcd-certfile', 'etcd-keyfile', 'kubelet-client-certificate', 'kubelet-client-key', 'service-account-key-file', 'service-account-signing-key-file', 'proxy-client-cert-file', 'proxy-client-key-file', 'requestheader-client-ca-file', 'authorization-policy-file', 'audit-policy-file', 'encryption-provider-config']
const MODES = ['Node', 'RBAC', 'ABAC', 'Webhook', 'AlwaysAllow', 'AlwaysDeny']
export function flagsOf(text: string): { flags: [string, string][]; mounts: { mountPath: string; name: string }[]; vols: Record<string, string>; ok: boolean } {
  try {
    const doc = asMap(parseYaml(text)); const spec = asMap(doc.spec as never); const c = asMap(asList(spec.containers as never)[0])
    const cmd = asList(c.command as never).map(x => String(str(x as never) ?? x)); const args = asList(c.args as never).map(x => String(str(x as never) ?? x))
    const flags = [...cmd.slice(1), ...args].filter(x => x.startsWith('--')).map(x => { const i = x.indexOf('='); return (i < 0 ? [x.slice(2), ''] : [x.slice(2, i), x.slice(i + 1)]) as [string, string] })
    const mounts = asList(c.volumeMounts as never).map(m => { const o = asMap(m as never); return { mountPath: str(o.mountPath as never) ?? '', name: str(o.name as never) ?? '' } })
    const vols: Record<string, string> = {}
    for (const v of asList(spec.volumes as never)) { const o = asMap(v as never); const hp = asMap(o.hostPath as never); if (str(o.name as never)) vols[str(o.name as never)!] = str(hp.path as never) ?? '' }
    return { flags, mounts, vols, ok: true }
  } catch { return { flags: [], mounts: [], vols: {}, ok: false } }
}
export const flagVal = (text: string, name: string) => flagsOf(text).flags.find(f => f[0] === name)?.[1]
/** Sieht der Container die Datei? Nur gemountete Pfade (hostPath-Volumes) existieren im Container. */
export function containerFile(st: SimState, f: ReturnType<typeof flagsOf>, path: string): string | undefined {
  const m = f.mounts.filter(x => path === x.mountPath || path.startsWith(x.mountPath.replace(/\/$/, '') + '/')).sort((a, b) => b.mountPath.length - a.mountPath.length)[0]
  if (!m) return undefined
  const host = f.vols[m.name]; if (host === undefined) return undefined
  const hostPath = host.replace(/\/$/, '') + path.slice(m.mountPath.replace(/\/$/, '').length)
  return readFile(st, hostPath, cpNode(st).name)
}
export function evaluate(st: SimState, text: string): { cfg?: ApiCfg; err?: string; tokens?: string } {
  const f = flagsOf(text); if (!f.ok) return { err: 'E0611 09:14:07.1 1 run.go:74] "command failed" err="Pod-Manifest nicht lesbar (YAML-Fehler)"' }
  for (const [k] of f.flags) if (!KNOWN.has(k)) return { err: `Error: unknown flag: --${k}\nUsage:\n  kube-apiserver [flags]\n(Hinweis: ${k === 'basic-auth-file' ? '`--basic-auth-file` wurde mit Kubernetes 1.19 entfernt' : 'dieses Flag kennt der kube-apiserver nicht'}.)` }
  const get = (n: string) => f.flags.find(x => x[0] === n)?.[1]
  const modes = (get('authorization-mode') ?? 'AlwaysAllow').split(',').map(x => x.trim()).filter(Boolean)
  for (const mo of modes) if (!MODES.includes(mo)) return { err: `E0611 09:14:07.2 1 run.go:74] "command failed" err="invalid authorization mode ${mo} specified"` }
  for (const n of FILE_FLAGS) {
    const v = get(n); if (v === undefined) continue
    const t = containerFile(st, f, v)
    if (t === undefined) return { err: `E0611 09:14:07.3 1 run.go:74] "command failed" err="--${n}: open ${v}: no such file or directory"\n(Hinweis: Im Container existiert nur, was per volumeMount eingehängt ist – prüfe Pfad, volumeMounts und hostPath.)` }
  }
  if (modes.includes('ABAC') && !get('authorization-policy-file')) return { err: 'E0611 09:14:07.3 1 run.go:74] "command failed" err="authorization-mode ABAC\'s behavior is defined by --authorization-policy-file"' }
  const tf = get('token-auth-file')
  if (tf) { const lines = (containerFile(st, f, tf) ?? '').split('\n').filter(l => l.trim()); for (const [i, l] of lines.entries()) if (l.split(',').length < 3) return { err: `E0611 09:14:07.4 1 run.go:74] "command failed" err="token file '${tf}' must have at least 3 columns (token, user name, user uid), found ${l.split(',').length}"\n(Zeile ${i + 1}; Wortlaut sinngemäß)` } }
  const cert = readPem(st, '', undefined)
  void cert
  const tc = fromPem(containerFile(st, f, get('tls-cert-file') ?? '') ?? ''); const tk = fromPem(containerFile(st, f, get('tls-private-key-file') ?? '') ?? '')
  if (tc && tk && tc.t === 'cert' && tk.t === 'key' && tc.keyId !== tk.id) return { err: 'E0611 09:14:07.5 1 run.go:74] "command failed" err="tls: private key does not match public key"' }
  const ca = fromPem(containerFile(st, f, get('client-ca-file') ?? '') ?? '')
  if (get('client-ca-file') && (!ca || ca.t !== 'cert')) return { err: 'E0611 09:14:07.6 1 run.go:74] "command failed" err="--client-ca-file: kein gültiges CA-Zertifikat (PEM)"' }
  { // etcd-Verbindung: Server-Zertifikat gegen --etcd-cafile, Client-Zertifikat gültig
    const ecaP = get('etcd-cafile'); const ecertP = get('etcd-certfile'); const cpn = cpNode(st).name
    const eca = ecaP ? fromPem(containerFile(st, f, ecaP) ?? '') as CertObj | undefined : undefined
    const esrv = fromPem(nodeFs(st, cpn)[`${PKI_DIR}/etcd/server.crt`] ?? '') as CertObj | undefined
    if (eca?.t === 'cert' && esrv?.t === 'cert') { const ev = verifyCert(esrv, eca, nowMs(st)); if (ev) return { err: `W0611 09:14:08.1 1 logging.go:59] [core] [Channel #1 SubChannel #2] grpc: addrConn.createTransport failed to connect to {Addr: "127.0.0.1:2379"}. Err: connection error: desc = "transport: authentication handshake failed: tls: failed to verify certificate: x509: ${ev.code === 10 ? 'certificate has expired or is not yet valid' : 'certificate signed by unknown authority'}"\nF0611 09:14:18.2 1 instance.go:291] Error creating leases: error creating storage factory: context deadline exceeded` } }
    const ecc = ecertP ? fromPem(containerFile(st, f, ecertP) ?? '') as CertObj | undefined : undefined
    if (ecc?.t === 'cert' && nowMs(st) > ecc.na) return { err: `W0611 09:14:08.1 1 logging.go:59] [core] grpc: addrConn.createTransport failed to connect to {Addr: "127.0.0.1:2379"}. Err: connection error: desc = "transport: authentication handshake failed: remote error: tls: expired certificate"\nF0611 09:14:18.2 1 instance.go:291] Error creating leases: error creating storage factory: context deadline exceeded` }
  }
  return { tokens: tf ? containerFile(st, f, tf) : undefined, cfg: { servedPem: containerFile(st, f, get('tls-cert-file') ?? ''), tokenFile: tf, anonymous: (get('anonymous-auth') ?? 'true') !== 'false', authz: modes, abac: modes.includes('ABAC') ? containerFile(st, f, get('authorization-policy-file') ?? '') : undefined, clientCa: get('client-ca-file') ?? '', tlsCert: get('tls-cert-file') ?? '', tlsKey: get('tls-private-key-file') ?? '', port: Number(get('secure-port') ?? 6443) } }
}
const defaultCfg: ApiCfg = { anonymous: true, authz: ['Node', 'RBAC'], clientCa: '/etc/kubernetes/pki/ca.crt', tlsCert: '/etc/kubernetes/pki/apiserver.crt', tlsKey: '/etc/kubernetes/pki/apiserver.key', port: 6443 }
const RESTART_S = 30
export function apiRt(st: SimState): ApiRt { secWatch(st); return sec(st).api! }
export function secWatch(st: SimState) {
  const s = sec(st); const cp = cpNode(st); if (!cp) return
  const present = 'kube-apiserver.yaml' in cp.manifests
  if (present) s.mat = true
  const text = present ? cp.manifests['kube-apiserver.yaml'] : s.mat ? '' : DEFAULT_API
  if (!s.api) {
    const r = text === DEFAULT_API ? { cfg: { ...defaultCfg }, tokens: undefined } : evaluate(st, text)
    s.api = { man: text, cfg: r.cfg ?? { ...defaultCfg }, state: r.err ? 'crash' : 'running', upAt: 0, err: r.err, since: st.t, attempts: 0, tokens: r.tokens }; return
  }
  const a = s.api
  if (!present && s.mat) { if (a.man !== '') { a.man = ''; a.since = st.t; a.attempts++ } a.state = 'crash'; a.err = '(Der Container wurde gestoppt: Das Static-Pod-Manifest wurde aus /etc/kubernetes/manifests entfernt.)'; return }
  if (text !== a.man) {
    const r = evaluate(st, text); a.man = text; a.since = st.t; a.attempts++
    if (r.err) { a.state = 'crash'; a.err = r.err } else { a.state = 'starting'; a.err = undefined; a.cfg = r.cfg!; a.tokens = r.tokens; a.upAt = st.t + RESTART_S }
  } else if (a.state === 'starting' && st.t >= a.upAt) a.state = 'running'
  else if (a.state === 'crash') {
    // Datei-Abhängigkeiten können sich ändern (z. B. neue Token-Datei) – das kubelet startet den Container mit Backoff neu
    const r = evaluate(st, text); if (!r.err) { a.state = 'starting'; a.err = undefined; a.cfg = r.cfg!; a.tokens = r.tokens; a.upAt = st.t + RESTART_S / 2 }
  }
}
/** Das Serverzertifikat, das der laufende API-Server tatsächlich präsentiert (beim Start eingelesen – eine erneuerte Datei wirkt erst nach Neustart). */
export function servedCert(st: SimState): CertObj | undefined {
  const rt = apiRt(st); const cp = cpNode(st).name
  if (rt.cfg.servedPem === undefined) rt.cfg.servedPem = nodeFs(st, cp)[rt.cfg.tlsCert] ?? readFile(st, rt.cfg.tlsCert, cp) ?? ''
  const c = fromPem(rt.cfg.servedPem); return c?.t === 'cert' ? c : undefined
}
export const apiRunning = (st: SimState) => apiRt(st).state === 'running'
export const apiGate = (st: SimState): Result | null => (apiRunning(st) ? null : { out: `The connection to the server ${CLUSTER_IP}:6443 was refused - did you specify the right host or port?`, err: true })
/** Materialisiert das Standard-Manifest, damit es per cat/sed bearbeitet werden kann. */
export function ensureApiManifest(st: SimState) { const cp = cpNode(st); if (cp && !cp.manifests['kube-apiserver.yaml']) { cp.manifests['kube-apiserver.yaml'] = DEFAULT_API; sec(st).mat = true } }

// ---------- Identität ----------
export interface Ident { user: string; groups: string[]; kind: 'cert' | 'token' | 'anonymous' }
export function tokenUser(st: SimState, token: string): Ident | null {
  const sat = sec(st).stoks?.[token]
  if (sat) { if (sat.exp !== undefined && st.t >= sat.exp) return null; if (!saList(st).some(x => x.name === sat.name && x.ns === sat.ns)) return null; return { user: `system:serviceaccount:${sat.ns}:${sat.name}`, groups: ['system:serviceaccounts', `system:serviceaccounts:${sat.ns}`, 'system:authenticated'], kind: 'token' } }
  const rt = apiRt(st); if (!rt.cfg.tokenFile) return null
  const text = rt.tokens; if (!text) return null   // die Token-Datei wird nur beim Start des API-Servers gelesen
  for (const l of text.split('\n')) {
    if (!l.trim()) continue
    const cols = parseCsvLine(l); if (cols.length < 3 || cols[0] !== token) continue
    return { user: cols[1], groups: [...(cols[3] ? cols[3].split(',') : []), 'system:authenticated'], kind: 'token' }
  }
  return null
}
function parseCsvLine(l: string): string[] { // Go encoding/csv: Leerzeichen nach dem Komma bleiben Teil des Feldes
  const out: string[] = []; let cur = ''; let q = false
  for (let i = 0; i < l.length; i++) { const ch = l[i]; if (q) { if (ch === '"') { if (l[i + 1] === '"') { cur += '"'; i++ } else q = false } else cur += ch } else if (ch === '"') q = true; else if (ch === ',') { out.push(cur); cur = '' } else cur += ch }
  out.push(cur); return out
}
export const certIdent = (c: CertObj): Ident => ({ user: cnOf(c.subject), groups: [...dnOf(c.subject, 'O'), 'system:authenticated'], kind: 'cert' })

// ---------- RBAC ----------
export interface Req { verb: string; group: string; resource: string; ns?: string; name?: string; path?: string }
const ruleOk = (r: Rule, q: Req) => (r.apiGroups.includes('*') || r.apiGroups.includes(q.group)) && (r.resources.includes('*') || r.resources.includes(q.resource)) && (r.verbs.includes('*') || r.verbs.includes(q.verb)) && (!r.resourceNames?.length || (q.name !== undefined && r.resourceNames.includes(q.name)))
const abacOk = (text: string | undefined, id: Ident, q: Req): boolean => {
  for (const l of (text ?? '').split('\n')) {
    if (!l.trim()) continue
    let p: { spec?: { user?: string; group?: string; namespace?: string; resource?: string; apiGroup?: string; readonly?: boolean; nonResourcePath?: string } }
    try { p = JSON.parse(l) } catch { continue }
    const sp = p.spec; if (!sp) continue
    if (sp.user && sp.user !== id.user && sp.user !== '*') continue
    if (sp.group && !id.groups.includes(sp.group)) continue
    if (!sp.user && !sp.group) continue
    if (sp.readonly && !['get', 'list', 'watch'].includes(q.verb)) continue
    if (q.path !== undefined) { if (sp.nonResourcePath && (sp.nonResourcePath === '*' || q.path.startsWith(sp.nonResourcePath.replace(/\*$/, '')))) return true; continue }
    if (sp.namespace && sp.namespace !== '*' && sp.namespace !== q.ns) continue
    if (sp.resource && sp.resource !== '*' && sp.resource !== q.resource) continue
    if (sp.apiGroup && sp.apiGroup !== '*' && sp.apiGroup !== q.group) continue
    return true
  }
  return false
}
const NODE_OK = new Set(['pods', 'nodes', 'services', 'endpoints', 'configmaps', 'secrets', 'persistentvolumes', 'persistentvolumeclaims', 'events', 'nodes/status', 'pods/status'])
const rbacOk = (st: SimState, id: Ident, q: Req): boolean => {
  const s = sec(st); const all = id.kind === 'anonymous' ? [...id.groups, 'system:unauthenticated'] : id.groups
  for (const b of s.bindings) {
    if (b.ns !== undefined && b.ns !== q.ns) continue
    const hit = b.subjects.some(x => (x.kind === 'User' && x.name === id.user) || (x.kind === 'Group' && all.includes(x.name)) || (x.kind === 'ServiceAccount' && id.user === `system:serviceaccount:${x.ns ?? b.ns}:${x.name}`))
    if (!hit) continue
    const role = s.roles.find(r => r.name === b.roleRef.name && (b.roleRef.kind === 'ClusterRole' ? r.ns === undefined : r.ns === b.ns))
    if (role?.rules.some(r => ruleOk(r, q))) return true
  }
  return false
}
/** Autorisierung: die Module der Reihenfolge nach; die erste Zustimmung beendet die Prüfung (Ablehnung → nächstes Modul). */
export function can(st: SimState, id: Ident, q: Req, modes?: string[]): boolean {
  if (id.groups.includes('system:masters')) return true
  const rt = apiRt(st); const m = modes ?? rt.cfg.authz
  for (const mode of m) {
    if (mode === 'AlwaysAllow') return true
    if (mode === 'ABAC' && abacOk(rt.cfg.abac, id, q)) return true
    if (mode === 'Node' && id.groups.includes('system:nodes') && id.user.startsWith('system:node:') && q.path === undefined && NODE_OK.has(q.resource) && ['get', 'list', 'watch', 'update', 'patch', 'create'].includes(q.verb)) return true
    if (mode === 'RBAC' && (q.path !== undefined ? (/^\/(version|healthz|livez|readyz)(\/.*)?$/.test(q.path) || (id.kind !== 'anonymous' && /^\/(api|apis|openapi|version)/.test(q.path))) : rbacOk(st, id, q))) return true
  }
  return false
}
export function rbacApply(st: SimState, cmd: string, doc: Record<string, unknown>, name: string, ns: string, fname: string, apiVersion: string): Result {
  const kind = str(doc.kind as never) ?? ''; const cluster = kind.startsWith('Cluster')
  if (apiVersion !== 'rbac.authorization.k8s.io/v1') return { out: `error: resource mapping not found for name: "${name}" namespace: "${ns}" from "${fname}": no matches for kind "${kind}" in version "${apiVersion}"\nensure CRDs are installed first${apiVersion.includes('beta') ? '\n(Die Version v1beta1 der RBAC-API wurde mit Kubernetes 1.22 entfernt – nutze rbac.authorization.k8s.io/v1.)' : ''}`, err: true }
  const s = sec(st); const plural = kind.toLowerCase() + 's'; const lbl = `${kind.toLowerCase()}.rbac.authorization.k8s.io/${name}`
  const mns = cluster ? undefined : ns
  if (kind === 'Role' || kind === 'ClusterRole') {
    const rules = asList(doc.rules as never).map(r => { const o = asMap(r as never); const l = (k: string) => asList(o[k] as never).map(x => String(str(x as never) ?? x)); return { apiGroups: l('apiGroups'), resources: l('resources'), verbs: l('verbs'), ...(o.resourceNames ? { resourceNames: l('resourceNames') } : {}) } })
    for (const [i, r] of rules.entries()) { if (!r.verbs.length) return { out: `The ${kind} "${name}" is invalid: rules[${i}].verbs: Required value: verbs must contain at least one value`, err: true }; if (!r.resources.length) return { out: `The ${kind} "${name}" is invalid: rules[${i}].resources: Required value: resources must contain at least one value`, err: true } }
    const ex = s.roles.find(r => r.name === name && r.ns === mns)
    if (ex && cmd === 'create') return { out: `Error from server (AlreadyExists): error when creating "${fname}": ${plural}.rbac.authorization.k8s.io "${name}" already exists`, err: true }
    if (ex) { ex.rules = rules; return { out: `${lbl} configured` } }
    s.roles.push({ name, ns: mns, rules, created: st.t }); return { out: `${lbl} created` }
  }
  const rr = asMap(doc.roleRef as never); const roleRef = { kind: str(rr.kind as never) ?? '', name: str(rr.name as never) ?? '' }
  if (!roleRef.name || !['Role', 'ClusterRole'].includes(roleRef.kind)) return { out: `The ${kind} "${name}" is invalid: roleRef: Invalid value: ${JSON.stringify(roleRef)}: roleRef.kind muss Role oder ClusterRole sein`, err: true }
  if (cluster && roleRef.kind === 'Role') return { out: `The ClusterRoleBinding "${name}" is invalid: roleRef.kind: Unsupported value: "Role": supported values: "ClusterRole"`, err: true }
  const subjects = asList(doc.subjects as never).map(x => { const o = asMap(x as never); return { kind: str(o.kind as never) ?? '', name: str(o.name as never) ?? '', ns: str(o.namespace as never) } })
  if (!subjects.length) return { out: `Warning: ${kind} "${name}" hat keine subjects – die Bindung wirkt für niemanden.` }
  const ex = s.bindings.find(b => b.name === name && b.ns === mns)
  if (ex && cmd === 'create') return { out: `Error from server (AlreadyExists): error when creating "${fname}": ${plural}.rbac.authorization.k8s.io "${name}" already exists`, err: true }
  if (ex && (ex.roleRef.kind !== roleRef.kind || ex.roleRef.name !== roleRef.name)) return { out: `The ${kind} "${name}" is invalid: roleRef: Invalid value: ${JSON.stringify(roleRef)}: cannot change roleRef\n(Eine Bindung kann ihre Rolle nicht wechseln – löschen und neu anlegen.)`, err: true }
  if (ex) { ex.subjects = subjects; return { out: `${lbl} configured` } }
  s.bindings.push({ name, ns: mns, subjects, roleRef, created: st.t }); return { out: `${lbl} created` }
}
const RBAC_KINDS: Record<string, string> = { role: 'Role', roles: 'Role', rolebinding: 'RoleBinding', rolebindings: 'RoleBinding', clusterrole: 'ClusterRole', clusterroles: 'ClusterRole', clusterrolebinding: 'ClusterRoleBinding', clusterrolebindings: 'ClusterRoleBinding' }
/** `kubectl get|delete role|rolebinding|clusterrole|clusterrolebinding` (Grundfunktionen; Ausbau in Sektor 13) */
export function kubectlRbac(st: SimState, cmd: string, rest: string[], ns: string, all: boolean, h: Hooks): Result | null {
  const kind = RBAC_KINDS[(rest[0] ?? '').toLowerCase()]; if (!kind || (cmd !== 'get' && cmd !== 'delete')) return null
  const s = sec(st); const cluster = kind.startsWith('Cluster'); const name = rest.slice(1).find(x => !x.startsWith('-'))
  const age = (t: number) => h.age(st, t)
  if (cmd === 'delete') {
    if (!name) return { out: 'error: resource(s) were provided, but no name was specified', err: true }
    const list = kind.endsWith('Binding') ? s.bindings : s.roles; const i = list.findIndex(x => x.name === name && x.ns === (cluster ? undefined : ns) && (kind.endsWith('Binding') ? true : true))
    if (i < 0) return { out: `Error from server (NotFound): ${kind.toLowerCase()}s.rbac.authorization.k8s.io "${name}" not found`, err: true }
    list.splice(i, 1); return { out: `${kind.toLowerCase()}.rbac.authorization.k8s.io "${name}" deleted` }
  }
  const pick = <T extends { name: string; ns?: string }>(l: T[]) => l.filter(x => (cluster ? x.ns === undefined : all || x.ns === ns) && (!name || x.name === name))
  if (kind.endsWith('Binding')) {
    const l = pick(s.bindings); if (name && !l.length) return { out: `Error from server (NotFound): ${kind.toLowerCase()}s.rbac.authorization.k8s.io "${name}" not found`, err: true }
    if (!l.length) return { out: `No resources found${cluster ? '' : ` in ${ns} namespace`}.` }
    return { out: h.table([[...(all && !cluster ? ['NAMESPACE'] : []), 'NAME', 'ROLE', 'AGE'], ...l.map(b => [...(all && !cluster ? [b.ns ?? ''] : []), b.name, `${b.roleRef.kind}/${b.roleRef.name}`, age(b.created)])]) }
  }
  const l = pick(s.roles); if (name && !l.length) return { out: `Error from server (NotFound): ${kind.toLowerCase()}s.rbac.authorization.k8s.io "${name}" not found`, err: true }
  if (!l.length) return { out: `No resources found${cluster ? '' : ` in ${ns} namespace`}.` }
  return { out: h.table([[...(all && !cluster ? ['NAMESPACE'] : []), 'NAME', 'CREATED AT'], ...l.map(r => [...(all && !cluster ? [r.ns ?? ''] : []), r.name, `2026-06-0${1 + Math.floor(r.created / 86400)}T09:00:00Z`])]) }
}

// ---------- curl gegen den API-Server ----------
const tok = (line: string) => (line.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? []).map(t => t.replace(/^(["'])(.*)\1$/, '$2'))
export const STATUS = (code: number, reason: string, message: string, details?: Record<string, unknown>) => JSON.stringify({ kind: 'Status', apiVersion: 'v1', metadata: {}, status: 'Failure', message, reason, ...(details ? { details } : {}), code }, null, 2)
export const API_HOSTS = (st: SimState) => ['localhost', '127.0.0.1', CLUSTER_IP, cpNode(st).ip, 'kubernetes', 'kubernetes.default', 'kubernetes.default.svc', 'kubernetes.default.svc.cluster.local', '10.96.0.1', cpNode(st).name]
const NS_RES = /^\/api\/v1\/namespaces\/([^/]+)\/([^/]+)(?:\/([^/?]+))?(?:\/([^/?]+))?$/
export function mapPath(path: string, method: string, watch: boolean): Req {
  let m = NS_RES.exec(path); const verbOf = (name?: string) => (method === 'GET' ? (watch ? 'watch' : name ? 'get' : 'list') : method === 'POST' ? 'create' : method === 'DELETE' ? (name ? 'delete' : 'deletecollection') : method === 'PUT' ? 'update' : method === 'PATCH' ? 'patch' : 'get')
  if (m && !['pods', 'services', 'configmaps', 'secrets', 'serviceaccounts', 'persistentvolumeclaims', 'events', 'endpoints', 'resourcequotas', 'limitranges'].includes(m[2]) && !m[3]) { /* z. B. /api/v1/namespaces/default/finalize */ }
  if (m) return { verb: verbOf(m[3]), group: '', resource: m[3] ? m[2] + (m[4] ? '/' + m[4] : '') : m[2], ns: m[1], name: undefined, ...(m[3] ? { name: m[3] } : {}) } as Req
  m = /^\/api\/v1\/namespaces(?:\/([^/?]+))?$/.exec(path); if (m) return { verb: verbOf(m[1]), group: '', resource: 'namespaces', name: m[1] }
  m = /^\/api\/v1\/([^/?]+)(?:\/([^/?]+))?$/.exec(path); if (m) return { verb: verbOf(m[2]), group: '', resource: m[1], name: m[2] }
  m = /^\/apis\/([^/]+)\/([^/]+)\/namespaces\/([^/]+)\/([^/]+)(?:\/([^/?]+))?$/.exec(path); if (m) return { verb: verbOf(m[5]), group: m[1], resource: m[4], ns: m[3], name: m[5] }
  m = /^\/apis\/([^/]+)\/([^/]+)\/([^/?]+)(?:\/([^/?]+))?$/.exec(path); if (m) return { verb: verbOf(m[4]), group: m[1], resource: m[3], name: m[4] }
  return { verb: 'get', group: '', resource: '', path }
}
export function listJson(st: SimState, q: Req): string | null {
  const ns = q.ns; const meta = (n: string, x?: string) => ({ metadata: { name: n, ...(x ? { namespace: x } : {}) } })
  const L = (kind: string, ver: string, items: object[]) => JSON.stringify({ kind, apiVersion: ver, metadata: { resourceVersion: String(1000 + st.t) }, items }, null, 2)
  const nsf = <T extends { ns: string }>(l: T[]) => l.filter(x => !ns || x.ns === ns)
  if (q.group === '' && q.resource === 'pods') return L('PodList', 'v1', nsf(st.pods).map(p => ({ ...meta(p.name, p.ns), status: { phase: p.pending ? 'Pending' : 'Running' } })))
  if (q.group === '' && q.resource === 'nodes') return L('NodeList', 'v1', st.nodes.map(n => meta(n.name)))
  if (q.group === '' && q.resource === 'namespaces') return L('NamespaceList', 'v1', st.namespaces.map(n => meta(n)))
  if (q.group === '' && q.resource === 'services') return L('ServiceList', 'v1', nsf(st.svcs).map(s => meta(s.name, s.ns)))
  if (q.group === '' && q.resource === 'configmaps') return L('ConfigMapList', 'v1', nsf(st.cms).map(c => meta(c.name, c.ns)))
  if (q.group === '' && q.resource === 'secrets') return L('SecretList', 'v1', nsf(st.secrets).map(c => meta(c.name, c.ns)))
  if (q.group === 'apps' && q.resource === 'deployments') return L('DeploymentList', 'apps/v1', nsf(st.deploys).map(d => meta(d.name, d.ns)))
  return L('List', 'v1', [])
}
export const forbidden = (id: Ident, q: Req): string => {
  if (q.path !== undefined) return STATUS(403, 'Forbidden', `forbidden: User "${id.user}" cannot ${q.verb} path "${q.path}"`, undefined)
  const res = q.resource + (q.group ? '.' + q.group : '')
  const scope = q.ns ? `in the namespace "${q.ns}"` : 'at the cluster scope'
  return STATUS(403, 'Forbidden', `${res} is forbidden: User "${id.user}" cannot ${q.verb} resource "${q.resource}" in API group "${q.group}" ${scope}`, { kind: q.resource, ...(q.group ? { group: q.group } : {}) })
}
const CURL_VAL = ['-u', '--user', '-H', '--header', '-X', '--request', '--cacert', '--cert', '--key', '-o', '--output', '-w', '--write-out', '-d', '--data', '--max-time', '-m', '--connect-timeout']
/** Gibt null zurück, wenn die URL nicht der API-Server ist (dann übernimmt das Service-curl). */
export function curlApi(st: SimState, line: string, node?: string): Result | null {
  const a = tok(line).slice(1); const flags = new Set(a.filter(x => x.startsWith('-')))
  const val = (...names: string[]) => { for (const n of names) { const i = a.indexOf(n); if (i >= 0) return a[i + 1] } return undefined }
  const url = a.find((x, i) => /^https?:\/\//.test(x) && !CURL_VAL.includes(a[i - 1] ?? '')) ?? a.find((x, i) => !x.startsWith('-') && !CURL_VAL.includes(a[i - 1] ?? ''))
  if (!url) return null
  const um = /^(https?):\/\/(\[[^\]]+\]|[^/:?]+)(?::(\d+))?(\/[^#]*)?/.exec(url) ?? /^()([^/:?]+)(?::(\d+))?(\/[^#]*)?/.exec(url); if (!um) return null
  const scheme = um[1] || 'http'; const host = um[2]; const port = um[3] ? Number(um[3]) : scheme === 'https' ? 443 : 80; const full = um[4] ?? '/'
  if (!API_HOSTS(st).includes(host)) return null
  const rt = apiRt(st)
  const viaSvc = host !== 'localhost' && host !== '127.0.0.1' && host !== CLUSTER_IP && host !== cpNode(st).name && host !== cpNode(st).ip
  const okPort = port === rt.cfg.port || (viaSvc && port === 443)
  if (!okPort) return null
  if (rt.state !== 'running') return { out: `curl: (7) Failed to connect to ${host} port ${port} after 0 ms: Couldn't connect to server\n(Der kube-apiserver läuft gerade nicht – ${rt.state === 'starting' ? 'er startet nach einer Manifest-Änderung neu, warte kurz' : 'er stürzt ab: `crictl ps -a` und `crictl logs` auf der Control Plane zeigen den Grund'}.)`, err: true }
  if (scheme === 'http') return { out: 'Client sent an HTTP request to an HTTPS server.', err: false }
  const verbose = flags.has('-v') || flags.has('--verbose'); const silent = flags.has('-s') || flags.has('--silent') || flags.has('-sS') || flags.has('-sk') || flags.has('-ks')
  const cpFs = nodeFs(st, cpNode(st).name)
  const served = servedCert(st)
  const insecure = flags.has('-k') || flags.has('--insecure') || [...flags].some(f => /^-[a-zA-Z]*k[a-zA-Z]*$/.test(f))
  const log: string[] = []
  const v = (l: string) => { if (verbose) log.push(l) }
  v(`*   Trying ${host === 'localhost' ? '127.0.0.1' : host}:${port}...`); v(`* Connected to ${host} (${host === 'localhost' ? '127.0.0.1' : host}) port ${port}`)
  // --- TLS: Serverzertifikat ---
  const cacertP = val('--cacert'); let trust: CertObj | undefined
  if (cacertP) { const t = readFile(st, cacertP, node); if (t === undefined) return { out: `curl: (77) error setting certificate file: ${cacertP}`, err: true }; const p = fromPem(t); trust = p?.t === 'cert' ? p : undefined }
  if (!served) return { out: 'curl: (35) error:0A000126:SSL routines::unexpected eof while reading', err: true }
  v('* SSL connection using TLSv1.3 / TLS_AES_128_GCM_SHA256'); v('* Server certificate:'); v(`*  subject: ${dnStr(served.subject).replace(/ = /g, '=').replace(/, /g, ', ')}`); v(`*  issuer: ${dnStr(served.issuer).replace(/ = /g, '=')}`)
  const ver = verifyCert(served, trust, nowMs(st), host)
  if (ver && !insecure) {
    const why = ver.code === 62 ? `SSL: no alternative certificate subject name matches target host name '${host}'` : `SSL certificate problem: ${ver.msg}`
    const hint = ver.code === 62 ? `Das Serverzertifikat nennt nur diese Namen: ${served.san.join(', ') || cnOf(served.subject)}` : ver.code === 20 || ver.code === 18 ? 'Das System vertraut der Cluster-CA nicht: mit --cacert /etc/kubernetes/pki/ca.crt angeben (oder zu Testzwecken -k).' : ver.code === 10 ? 'Das Serverzertifikat ist abgelaufen.' : ''
    return { out: `curl: (60) ${why}\nMore details here: https://curl.se/docs/sslcerts.html${hint ? `\n(${hint})` : ''}`, err: true }
  }
  v(ver ? `*  SSL certificate verify result: ${ver.msg} (${ver.code}), continuing anyway.` : '*  SSL certificate verify ok.')
  // --- TLS: Client-Zertifikat ---
  let id: Ident | undefined; const certP = val('--cert', '-E')
  if (certP) {
    const ct = readFile(st, certP, node); if (ct === undefined) return { out: `curl: (58) could not load PEM client certificate, ${certP}: No such file or directory`, err: true }
    const c = fromPem(ct); const keyP = val('--key'); if (!c || c.t !== 'cert') return { out: `curl: (58) could not load PEM client certificate from ${certP} (keine Zertifikatsdatei)`, err: true }
    if (!keyP) return { out: `curl: (58) unable to set private key file: '${certP}' type PEM\n(Zertifikat und Schlüssel liegen getrennt – gib --key DATEI an.)`, err: true }
    const kt = readFile(st, keyP, node); if (kt === undefined) return { out: `curl: (58) unable to set private key file: '${keyP}' type PEM: No such file or directory`, err: true }
    const k = fromPem(kt); if (!k || k.t !== 'key') return { out: `curl: (58) unable to set private key file: '${keyP}' type PEM`, err: true }
    if (k.id !== c.keyId) return { out: `curl: (58) unable to set private key file: '${keyP}' type PEM (key values mismatch: Schlüssel und Zertifikat gehören nicht zusammen)`, err: true }
    const ca = fromPem(containerFile(st, flagsOf(rt.man), rt.cfg.clientCa) ?? '') as CertObj | undefined
    const cv = verifyCert(c, ca, nowMs(st))
    if (cv) return { out: `curl: (56) OpenSSL SSL_read: error:0A000418:SSL routines::tlsv1 alert ${cv.code === 10 || cv.code === 9 ? 'bad certificate' : 'unknown ca'}, errno 0\n(Der API-Server prüft Client-Zertifikate gegen --client-ca-file: ${cv.msg}.)`, err: true }
    id = certIdent(c)
  }
  // --- Authentifizierung ---
  const headers = a.map((x, i) => (['-H', '--header'].includes(a[i - 1] ?? '') ? x : '')).filter(Boolean)
  const auth = headers.find(h => /^authorization:/i.test(h)); const basic = val('-u', '--user')
  const bearer = auth && /^authorization:\s*bearer\s+(\S+)/i.exec(auth)?.[1]
  if (!id && bearer) { const t = tokenUser(st, bearer); if (!t) return respond(401, STATUS(401, 'Unauthorized', 'Unauthorized')); id = t }
  if (!id) { if (!rt.cfg.anonymous) return respond(401, STATUS(401, 'Unauthorized', 'Unauthorized')); id = { user: 'system:anonymous', groups: ['system:unauthenticated'], kind: 'anonymous' } }
  const method = (val('-X', '--request') ?? 'GET').toUpperCase(); const path = full.split('?')[0]; const watch = /[?&]watch=(true|1)/.test(full)
  const q = mapPath(path, method, watch)
  v(`> ${method} ${full} HTTP/2`); v(`> Host: ${host}:${port}`); if (basic) v(`> Authorization: Basic ${btoa(basic)}`); if (auth) v(`> ${auth.replace(/(bearer\s+)(\S+)/i, '$1***')}`)
  if (!can(st, id, q)) return respond(403, forbidden(id, q))
  if (q.path !== undefined) { const d = discovery(q.path, st.ops?.api ?? 'v1.30.0'); return d === undefined ? respond(404, STATUS(404, 'NotFound', 'the server could not find the requested resource')) : respond(200, d) }
  if (method === 'GET') return respond(200, listJson(st, q) ?? '{}')
  return respond(method === 'POST' ? 201 : 200, JSON.stringify({ kind: 'Status', apiVersion: 'v1', status: 'Success', code: method === 'POST' ? 201 : 200 }, null, 2))
  function respond(code: number, body: string): Result {
    v(`< HTTP/2 ${code}`)
    const outFile = val('-o', '--output'); const wfmt = val('-w', '--write-out')
    const parts: string[] = []
    if (verbose) parts.push(log.join('\n'))
    if (flags.has('-i') || flags.has('--include')) parts.push(`HTTP/2 ${code}\ncontent-type: ${typeof body === 'string' && body.startsWith('{') ? 'application/json' : 'text/plain'}\n`)
    if (outFile && outFile !== '/dev/null') writeFile(st, outFile, body); else if (!outFile) parts.push(body)
    if (wfmt) parts.push(wfmt.replace('%{http_code}', String(code)).replace(/\\n/g, '\n'))
    void silent
    return { out: parts.filter(x => x !== '').join('\n') }
  }
}

// ---------- kubectl --token ----------
export function kubectlToken(st: SimState, line: string, rerun: (l: string) => Result): Result | null {
  const a = tok(line); const i = a.findIndex(x => x === '--token' || x.startsWith('--token=')); if (i < 0 || a[0] !== 'kubectl') return null
  const token = a[i].includes('=') ? a[i].slice(8) : a[i + 1]; const rest = a.filter((_, j) => j !== i && !(a[i] === '--token' && j === i + 1))
  const rt = apiRt(st); if (rt.state !== 'running') return apiGate(st)
  const id = token ? tokenUser(st, token) : null
  if (!id) return { out: 'error: You must be logged in to the server (Unauthorized)', err: true }
  return kubectlAs(st, id, rest, rerun)
}
/** Führt einen kubectl-Befehl mit der Identität `id` aus (Autorisierung für get/describe/delete der Standard-Ressourcen). */
export function kubectlAs(st: SimState, id: Ident, rest: string[], rerun: (l: string) => Result): Result {
  const cmd = rest[1]; const res = rest[2] ?? ''
  const nsI = rest.findIndex(x => x === '-n' || x === '--namespace'); const ns = nsI >= 0 ? rest[nsI + 1] : st.ctxNs; const all = rest.includes('-A') || rest.includes('--all-namespaces')
  if (!['get', 'describe', 'delete'].includes(cmd)) return { out: 'Im Labor unterstützen --token/--as die Befehle get, describe und delete.', err: true }
  const kinds: Record<string, [string, string]> = { pod: ['', 'pods'], pods: ['', 'pods'], po: ['', 'pods'], node: ['', 'nodes'], nodes: ['', 'nodes'], ns: ['', 'namespaces'], namespace: ['', 'namespaces'], namespaces: ['', 'namespaces'], svc: ['', 'services'], service: ['', 'services'], services: ['', 'services'], deploy: ['apps', 'deployments'], deployment: ['apps', 'deployments'], deployments: ['apps', 'deployments'], cm: ['', 'configmaps'], configmap: ['', 'configmaps'], configmaps: ['', 'configmaps'], secret: ['', 'secrets'], secrets: ['', 'secrets'], sa: ['', 'serviceaccounts'], serviceaccount: ['', 'serviceaccounts'], serviceaccounts: ['', 'serviceaccounts'], role: ['rbac.authorization.k8s.io', 'roles'], roles: ['rbac.authorization.k8s.io', 'roles'], rolebinding: ['rbac.authorization.k8s.io', 'rolebindings'], rolebindings: ['rbac.authorization.k8s.io', 'rolebindings'], clusterrole: ['rbac.authorization.k8s.io', 'clusterroles'], clusterroles: ['rbac.authorization.k8s.io', 'clusterroles'], clusterrolebinding: ['rbac.authorization.k8s.io', 'clusterrolebindings'], clusterrolebindings: ['rbac.authorization.k8s.io', 'clusterrolebindings'], csr: ['certificates.k8s.io', 'certificatesigningrequests'], pv: ['', 'persistentvolumes'], job: ['batch', 'jobs'], jobs: ['batch', 'jobs'], ds: ['apps', 'daemonsets'], rs: ['apps', 'replicasets'] }
  const kk = kinds[res.split('/')[0]]; if (!kk) return { out: `Im Labor unterstützt --token/--as nur: pods, nodes, namespaces, services, deployments, configmaps, secrets, serviceaccounts, roles, rolebindings, clusterroles, clusterrolebindings, jobs (nicht „${res}“).`, err: true }
  const name = rest.slice(3).find(x => !x.startsWith('-'))
  const cluster = ['nodes', 'namespaces', 'clusterroles', 'clusterrolebindings', 'certificatesigningrequests', 'persistentvolumes'].includes(kk[1])
  const verb = cmd === 'delete' ? 'delete' : name ? 'get' : 'list'
  const q: Req = { verb, group: kk[0], resource: kk[1], ns: cluster || all ? undefined : ns, name }
  if (!can(st, id, q)) {
    const scope = cluster || all ? 'at the cluster scope' : `in the namespace "${ns}"`
    return { out: `Error from server (Forbidden): ${kk[1]}${kk[0] ? '.' + kk[0] : ''} is forbidden: User "${id.user}" cannot ${verb} resource "${kk[1]}" in API group "${kk[0]}" ${scope}`, err: true }
  }
  // Die bereits autorisierte Anfrage läuft ohne erneute kubeconfig-Prüfung (sonst würde der Admin-Kontext sie wieder durch die Autorisierung schicken).
  const x = sec(st) as unknown as { inKc?: boolean }; const was = x.inKc; x.inKc = true
  try { return rerun(rest.join(' ')) } finally { x.inKc = was }
}

// ---------- Host-/Arbeitsplatz-Befehle ----------
const hexId = (n: number) => `${'a1b2c3d4e5f6'.slice(0, 11 - String(n).length)}${n}`
function echoRedirect(st: SimState, line: string): Result | null {
  const m = /^echo\s+(?:(-[ne]+)\s+)?(.*?)\s*(>>?)\s*(\S+)$/.exec(line); if (!m) return null
  let text = m[2]; const q = /^(["'])([\s\S]*)\1$/.exec(text); if (q) text = q[2]
  if (m[1]?.includes('e')) text = text.replace(/\\n/g, '\n')
  const body = m[1]?.includes('n') ? text : text + '\n'; const path = m[4]
  const old = st.files[path]
  writeFile(st, path, m[3] === '>>' && old ? old.text + body : body); return { out: '' }
}
export function secCmd(st: SimState, line: string, args: string[], rerun: (l: string) => Result, h: Hooks): Result | null {
  const host = st.host; const n = host ? st.nodes.find(x => x.name === host) : undefined
  const a0 = args[0]
  if (a0 === 'openssl') return openssl(st, line, host)
  if (a0 === 'echo' && />/.test(line)) { const r = echoRedirect(st, line); if (r) return r }
  if (a0 === 'curl') { const r = curlApi(st, line, host); if (r) return r }
  if (a0 === 'kubectl') { const r = kubectlToken(st, line, rerun); if (r) return r }
  if (['chmod', 'chown', 'mkdir', 'touch'].includes(a0)) return { out: '' }
  if (!n) return null
  if (n.role === 'control-plane' && args.some(x => x.endsWith('kube-apiserver.yaml'))) ensureApiManifest(st)
  const fs = nodeFs(st, n.name)
  if (a0 === 'cat' && args[1] && fs[args[1]] !== undefined) return { out: fs[args[1]].trimEnd() }
  if (a0 === 'ls') {
    const path = (args.filter(x => !x.startsWith('-'))[1] ?? '').replace(/\/$/, '')
    if (path.startsWith('/')) {
      const merged: Record<string, string> = { ...fs }; for (const k of Object.keys(st.files)) if (k.startsWith('/')) merged[k] = ''
      const l = listDir(merged, path); if (l) return { out: l.join('  ') }
    }
  }
  if (a0 === 'mv' && args[1] && args[2]) {
    const [src, dst] = args.filter(x => !x.startsWith('-')).slice(1); const inMan = (p: string) => p.replace(/\/[^/]*$/, '') === n.staticPath
    if (inMan(src)) {
      const fn = src.split('/').pop()!; const t = n.manifests[fn]; if (t === undefined) return { out: `mv: cannot stat '${src}': No such file or directory`, err: true }
      delete n.manifests[fn]; if (inMan(dst)) n.manifests[dst.split('/').pop()!] = t; else st.files[dst.endsWith('/') ? dst + fn : dst] = { text: t, kind: 'Object' }
      h.reconcile(st); return { out: '' }
    }
    if (inMan(dst)) { const f = st.files[src]; if (!f) return { out: `mv: cannot stat '${src}': No such file or directory`, err: true }; n.manifests[dst.endsWith('/') ? src.split('/').pop()! : dst.split('/').pop()!] = f.text; delete st.files[src]; h.reconcile(st); return { out: '' } }
    if (st.files[src]) { st.files[dst] = st.files[src]; delete st.files[src]; return { out: '' } }
  }
  if (a0 === 'rm' && args[1]) { const t = args.filter(x => !x.startsWith('-'))[1]; if (fs[t] !== undefined) { delete fs[t]; return { out: '' } } }
  if (a0 === 'cp' && args[1] && args[2] && fs[args[1]] !== undefined) { fs[args[2]] = fs[args[1]]; return { out: '' } }
  if (a0 === 'crictl' && n.role === 'control-plane' && (args[1] === 'logs' || (args[1] === 'ps' && args.includes('-a')))) {
    const rt = apiRt(st); const sys = ['etcd', 'kube-apiserver', 'kube-controller-manager', 'kube-scheduler']
    if (args[1] === 'ps') {
      const rows = sys.map((x, i) => { const api = x === 'kube-apiserver'; const att = api ? rt.attempts + (rt.state === 'crash' ? Math.floor((st.t - rt.since) / 40) : 0) : 0; return [hexId(i + 1 + (0)), `registry.k8s.io/${x}:v1.30.0`, '2 days ago', api && rt.state === 'crash' ? 'Exited' : 'Running', x, String(att), `p${String(i + 1).padStart(11, '0')}`, `${x}-${n.name}`] })
      return { out: h.table([['CONTAINER', 'IMAGE', 'CREATED', 'STATE', 'NAME', 'ATTEMPT', 'POD ID', 'POD'], ...rows]) }
    }
    const id = args[2] ?? ''
    if (id === hexId(2)) return { out: rt.state === 'crash' ? (rt.err ?? '') : `I0611 09:14:07.0 1 secure_serving.go:213] Serving securely on [::]:${rt.cfg.port}` }
    if (/^a1b2c3d4e5\d$/.test(id) || /^a1b2c3d4e5f\d$/.test(id)) return { out: 'I0611 09:14:07.0 1 main.go:1] (Log dieses Containers: im Labor ohne Besonderheiten)' }
    return { out: `E0611 rpc error: code = NotFound desc = an error occurred when try to find container "${id}": not found`, err: true }
  }
  return null
}

// ---------- Ziele ----------
export function authGoal(st: SimState, g: LabGoal): boolean | undefined {
  const gg = g as unknown as Record<string, unknown>
  switch (g.t as string) {
    case 'tok': return tokenUser(st, gg.token as string)?.user === (gg.user as string)
    case 'apiup': return (apiRt(st).state === 'running') === (gg.up as boolean)
    case 'flag': { const t = cpNode(st).manifests['kube-apiserver.yaml'] ?? DEFAULT_API; const v = flagVal(t, gg.name as string); if (v === undefined) return gg.absent === true; return gg.absent === true ? false : gg.re ? new RegExp(gg.re as string).test(v) : true }
    case 'can': { const id: Ident = { user: gg.user as string, groups: [...((gg.groups as string[]) ?? []), 'system:authenticated'], kind: 'token' }; return can(st, id, { verb: gg.verb as string, group: (gg.group as string) ?? '', resource: gg.resource as string, ns: gg.ns as string | undefined, name: gg.name as string | undefined }, gg.live ? undefined : ['Node', 'RBAC']) === (gg.yes !== false) }
    case 'pki': {
      const cpn = cpNode(st).name; const t = readFile(st, gg.path as string, cpn); if (t === undefined) return false
      const o = fromPem(t); if (!o || o.t !== (gg.kind as string)) return false
      if (o.t === 'cert') {
        if (gg.cn !== undefined && cnOf(o.subject) !== gg.cn) return false
        if (gg.issuerCn !== undefined && cnOf(o.issuer) !== gg.issuerCn) return false
        if (gg.self !== undefined && (o.keyId === o.issuerKeyId) !== gg.self) return false
        if (gg.ca !== undefined && o.ca !== gg.ca) return false
        if (gg.san && !(gg.san as string[]).every(s => o.san.includes(s))) return false
        if (gg.org !== undefined && !dnOf(o.subject, 'O').includes(gg.org as string)) return false
        if (gg.verifies) { const ca = readPem(st, gg.verifies as string, cpn); if (ca?.t !== 'cert' || verifyCert(o, ca, nowMs(st))) return false }
      }
      if (o.t === 'csr') { if (gg.cn !== undefined && cnOf(o.subject) !== gg.cn) return false }
      if (gg.valid !== undefined && o.t === 'cert' && ((nowMs(st) <= o.na && nowMs(st) >= o.nb) !== gg.valid)) return false
      if (gg.bitsMin !== undefined && ((o as { bits?: number }).bits ?? 0) < (gg.bitsMin as number)) return false
      return true
    }
  }
  return undefined
}
void hostMatches
