// Sektor 12: kubeadm-Zertifikatsverwaltung (check-expiration, renew, init phase certs) und die Certificates API (CertificateSigningRequest).
import type { SimState, Result } from './kubesim'
import { PKI_DIR, BASE_MS, DAY, nowMs, nodeFs, readFile, ensureSec, fromPem, toPem, makeCert, newKey, clusterSpecs, dnOf, type CertObj, type DN } from './pki'
import { sec, cpNode, type Ident } from './auth'
import type { Hooks } from './ops'
import { parseYaml, asMap, asList, str } from './sched'
import { b64enc, b64dec, b64err } from './config'

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const AGE = 42
const fmt = (ms: number) => { const d = new Date(ms); return `${MON[d.getUTCMonth()]} ${String(d.getUTCDate()).padStart(2, '0')}, ${d.getUTCFullYear()} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} UTC` }
const residual = (ms: number) => { const d = Math.floor(ms / DAY); if (ms <= 0) return '<invalid>'; return d >= 365 * 2 ? `${Math.floor(d / 365)}y` : d >= 1 ? `${d}d` : `${Math.floor(ms / 3600000)}h` }

// ---------- kubeadm certs ----------
/** Die in kubeadm-Clustern vorhandenen Zertifikate: Name → Datei (oder kubeconfig) und Aussteller. */
const ROWS: { name: string; file?: string; ca: string; label: string }[] = [
  { name: 'admin.conf', ca: 'ca', label: 'certificate embedded in the kubeconfig file for the admin to use and for kubeadm itself' },
  { name: 'apiserver', file: `${PKI_DIR}/apiserver`, ca: 'ca', label: 'certificate for serving the Kubernetes API' },
  { name: 'apiserver-etcd-client', file: `${PKI_DIR}/apiserver-etcd-client`, ca: 'etcd-ca', label: 'certificate the apiserver uses to access etcd' },
  { name: 'apiserver-kubelet-client', file: `${PKI_DIR}/apiserver-kubelet-client`, ca: 'ca', label: 'certificate for the API server to connect to kubelet' },
  { name: 'controller-manager.conf', ca: 'ca', label: 'certificate embedded in the kubeconfig file for the controller manager to use' },
  { name: 'etcd-healthcheck-client', file: `${PKI_DIR}/etcd/healthcheck-client`, ca: 'etcd-ca', label: 'certificate for liveness probes to healthcheck etcd' },
  { name: 'etcd-peer', file: `${PKI_DIR}/etcd/peer`, ca: 'etcd-ca', label: 'certificate for etcd nodes to communicate with each other' },
  { name: 'etcd-server', file: `${PKI_DIR}/etcd/server`, ca: 'etcd-ca', label: 'certificate for serving etcd' },
  { name: 'front-proxy-client', file: `${PKI_DIR}/front-proxy-client`, ca: 'front-proxy-ca', label: 'certificate for the front proxy client' },
  { name: 'scheduler.conf', ca: 'ca', label: 'certificate embedded in the kubeconfig file for the scheduler manager to use' },
  { name: 'super-admin.conf', ca: 'ca', label: 'certificate embedded in the kubeconfig file for the super-admin' },
]
const CAS = [{ name: 'ca', file: `${PKI_DIR}/ca` }, { name: 'etcd-ca', file: `${PKI_DIR}/etcd/ca` }, { name: 'front-proxy-ca', file: `${PKI_DIR}/front-proxy-ca` }]
interface Ex { sec: SecExt }
interface SecExt { renewed?: Record<string, number>; csrs?: Csr[] }
const ext = (st: SimState) => sec(st) as unknown as SecExt
/** Ablaufzeit eines Eintrags (Datei-Zertifikat oder in einer kubeconfig eingebettet). */
function expiryOf(st: SimState, r: { name: string; file?: string }): number | undefined {
  const cp = cpNode(st).name
  if (r.file) { const c = fromPem(nodeFs(st, cp)[`${r.file}.crt`] ?? '') as CertObj | undefined; return c?.t === 'cert' ? c.na : undefined }
  const nb = ext(st).renewed?.[r.name] ?? BASE_MS - AGE * DAY
  const days = ensureSec(st).ovr?.days?.[r.name] ?? 365
  return ext(st).renewed?.[r.name] !== undefined ? nb + 365 * DAY : nb + days * DAY
}
export function checkExpiration(st: SimState, table: Hooks['table']): string {
  const now = nowMs(st); const cp = cpNode(st).name
  const rows = ROWS.map(r => { const e = expiryOf(st, r); return e === undefined ? [r.name, '!MISSING!', '', r.ca, 'no'] : [r.name, fmt(e), residual(e - now), r.ca, 'no'] })
  const cas = CAS.map(c => { const x = fromPem(nodeFs(st, cp)[`${c.file}.crt`] ?? '') as CertObj | undefined; const e = x?.t === 'cert' ? x.na : undefined; return e === undefined ? [c.name, '!MISSING!', '', 'no'] : [c.name, fmt(e), residual(e - now), 'no'] })
  return `[check-expiration] Reading configuration from the cluster...\n[check-expiration] FYI: You can look at this config file with 'kubectl -n kube-system get cm kubeadm-config -o yaml'\n\n${table([['CERTIFICATE', 'EXPIRES', 'RESIDUAL TIME', 'CERTIFICATE AUTHORITY', 'EXTERNALLY MANAGED'], ...rows])}\n\n${table([['CERTIFICATE AUTHORITY', 'EXPIRES', 'RESIDUAL TIME', 'EXTERNALLY MANAGED'], ...cas])}`
}
function renewOne(st: SimState, r: typeof ROWS[number]) {
  const cp = cpNode(st).name; const fs = nodeFs(st, cp)
  if (!r.file) { const e = ext(st); (e.renewed ??= {})[r.name] = nowMs(st); return }
  const old = fromPem(fs[`${r.file}.crt`] ?? '') as CertObj | undefined; const key = fromPem(fs[`${r.file}.key`] ?? '')
  const ca = CAS.find(c => c.name === r.ca)!; const cac = fromPem(fs[`${ca.file}.crt`] ?? '') as CertObj | undefined
  if (!old || old.t !== 'cert' || !key || key.t !== 'key' || !cac || cac.t !== 'cert') return
  const spec = clusterSpecs(cp).find(s => s.path === r.file)
  const nc = makeCert(st, { subject: old.subject, issuer: cac.subject, keyId: key.id, issuerKeyId: cac.keyId, nb: nowMs(st), na: nowMs(st) + 365 * DAY, san: spec?.san ?? old.san, usage: old.usage, bits: old.bits, v3: true })
  fs[`${r.file}.crt`] = toPem(nc)
}
const SANS_SPEC = (st: SimState, extra: string[]) => {
  const cp = cpNode(st).name; const spec = clusterSpecs(cp).find(s => s.path === `${PKI_DIR}/apiserver`)!
  return [...(spec.san ?? []), ...extra.map(x => (/^\d+\.\d+\.\d+\.\d+$/.test(x) ? `IP Address:${x}` : `DNS:${x}`))]
}
export function certsCmd(st: SimState, line: string, args: string[], h: Hooks): Result | null {
  const a0 = args[0]
  if (a0 === 'base64' && args[1]) { // base64 [-w0] DATEI
    const f = args.slice(1).find(x => !x.startsWith('-')); if (!f) return null
    const t = st.files[f]?.text ?? readFile(st, f, st.host ?? cpNode(st).name); if (t === undefined) return { out: `base64: ${f}: No such file or directory`, err: true }
    const out = b64enc(t); return { out: args.includes('-w0') || args.includes('-w') ? out : out.replace(/(.{76})/g, '$1\n') }
  }
  if (a0 !== 'kubeadm') return null
  if (!st.host || st.nodes.find(n => n.name === st.host)?.role !== 'control-plane') return null
  if (args[1] === 'certs' && args[2] === 'check-expiration') return { out: checkExpiration(st, h.table) }
  if (args[1] === 'certs' && args[2] === 'renew') {
    const what = args[3]; if (!what) return { out: 'Usage: kubeadm certs renew [flags] / kubeadm certs renew all|apiserver|apiserver-etcd-client|apiserver-kubelet-client|etcd-healthcheck-client|etcd-peer|etcd-server|front-proxy-client|admin.conf|controller-manager.conf|scheduler.conf|super-admin.conf', err: true }
    const rows = what === 'all' ? ROWS : ROWS.filter(r => r.name === what)
    if (!rows.length) return { out: `error: unknown command "${what}" for "kubeadm certs renew"`, err: true }
    for (const r of rows) renewOne(st, r)
    return { out: `[renew] Reading configuration from the cluster...\n[renew] FYI: You can look at this config file with 'kubectl -n kube-system get cm kubeadm-config -o yaml'\n\n${rows.map(r => `${r.label} renewed`).join('\n')}\n\nDone renewing certificates. You must restart the kube-apiserver, kube-controller-manager, kube-scheduler and etcd, so that they can use the new certificates.` }
  }
  if (args[1] === 'init' && args[2] === 'phase' && args[3] === 'certs' && args[4] === 'apiserver') {
    const fs = nodeFs(st, st.host); const extras = args.filter(x => x.startsWith('--apiserver-cert-extra-sans=')).flatMap(x => x.split('=')[1].split(','))
    const hdr = '[certs] Generating "apiserver" certificate and key'
    if (fs[`${PKI_DIR}/apiserver.crt`] !== undefined && fs[`${PKI_DIR}/apiserver.key`] !== undefined) return { out: `[certs] Using existing apiserver certificate and key on disk\n(Hinweis: kubeadm überschreibt vorhandene Dateien nie – erst \`rm ${PKI_DIR}/apiserver.crt ${PKI_DIR}/apiserver.key\`, dann erneut ausführen.)` }
    const ca = fromPem(fs[`${PKI_DIR}/ca.crt`] ?? '') as CertObj | undefined; if (!ca) return { out: 'error: CA fehlt', err: true }
    const key = newKey(st, 2048)
    const nc = makeCert(st, { subject: [['CN', 'kube-apiserver']], issuer: ca.subject, keyId: key.id, issuerKeyId: ca.keyId, nb: nowMs(st), na: nowMs(st) + 365 * DAY, san: SANS_SPEC(st, extras), usage: ['TLS Web Server Authentication'], v3: true })
    fs[`${PKI_DIR}/apiserver.crt`] = toPem(nc); fs[`${PKI_DIR}/apiserver.key`] = toPem(key)
    return { out: `${hdr}\n[certs] apiserver serving cert is signed for DNS names [${nc.san.filter(s => s.startsWith('DNS:')).map(s => s.slice(4)).join(' ')}] and IPs [${nc.san.filter(s => s.startsWith('IP')).map(s => s.slice(11)).join(' ')}]` }
  }
  return null
}

// ---------- Certificates API ----------
export interface Csr { name: string; requestPem: string; signer: string; usages: string[]; expirationSeconds?: number; requestor: string; groups: string[]; created: number; state: 'Pending' | 'Approved' | 'Denied'; failed?: string; cert?: string; reason?: string }
const SIGNERS = ['kubernetes.io/kube-apiserver-client', 'kubernetes.io/kube-apiserver-client-kubelet', 'kubernetes.io/kubelet-serving', 'kubernetes.io/legacy-unknown']
const csrs = (st: SimState) => (ext(st).csrs ??= [])
export function csrApply(st: SimState, cmd: string, doc: Record<string, unknown>, fname: string, who: Ident): Result {
  const meta = asMap(doc.metadata as never); const spec = asMap(doc.spec as never); const name = str(meta.name as never) ?? ''
  const api = str(doc.apiVersion as never) ?? ''
  if (api !== 'certificates.k8s.io/v1') return { out: `error: resource mapping not found for name: "${name}" namespace: "" from "${fname}": no matches for kind "CertificateSigningRequest" in version "${api}"\nensure CRDs are installed first (certificates.k8s.io/v1beta1 wurde in Kubernetes 1.22 entfernt – verwende certificates.k8s.io/v1)`, err: true }
  const inv = (field: string, msg: string) => ({ out: `The CertificateSigningRequest "${name}" is invalid: spec.${field}: ${msg}`, err: true })
  if (csrs(st).some(c => c.name === name)) return { out: `Error from server (AlreadyExists): error when creating "${fname}": certificatesigningrequests.certificates.k8s.io "${name}" already exists`, err: true }
  let reqRaw = str(spec.request as never) ?? ''
  // Laborvereinfachung: `request: $(cat DATEI | base64 | tr -d '\n')` wird wie in der echten Shell aufgelöst (dort per Heredoc/Befehlsersetzung)
  const sub = /^\$\(cat (\S+) \| base64(?: -w ?0)?(?: \| tr -d ['"]?\\n['"]?)?\)$/.exec(reqRaw.trim())
  if (sub) { const f = st.files[sub[1]]; if (!f) return { out: `error: Datei ${sub[1]} nicht gefunden (Befehlsersetzung in "request" konnte nicht aufgelöst werden)`, err: true }; reqRaw = b64enc(f.text) }
  if (!reqRaw) return inv('request', 'Required value')
  let reqPem = ''
  try { const clean = reqRaw.replace(/\s+/g, ''); if (b64err(clean) !== null) throw new Error('b64'); reqPem = b64dec(clean) } catch { return inv('request', 'Invalid value: "…": base64-Dekodierung fehlgeschlagen (die Datei muss base64-kodiert und ohne Zeilenumbrüche im YAML stehen)') }
  const csr = fromPem(reqPem); if (!csr || csr.t !== 'csr') return inv('request', 'Invalid value: "…": PEM block type must be CERTIFICATE REQUEST')
  const signer = str(spec.signerName as never) ?? ''
  if (!signer) return inv('signerName', 'Required value')
  if (!SIGNERS.includes(signer) && !signer.includes('/')) return inv('signerName', `Invalid value: "${signer}": must be a fully qualified domain and path of the form 'example.com/signer-name'`)
  const usages = asList(spec.usages as never).map(u => String(str(u as never) ?? u))
  if (!usages.length) return inv('usages', 'Required value')
  const es = spec.expirationSeconds !== undefined ? Number(spec.expirationSeconds) : undefined
  if (es !== undefined && es < 600) return inv('expirationSeconds', `Invalid value: ${es}: may not specify a duration less than 600 seconds (10 minutes)`)
  csrs(st).push({ name, requestPem: reqPem, signer, usages, expirationSeconds: es, requestor: who.user, groups: who.groups, created: st.t, state: 'Pending' })
  return { out: `certificatesigningrequest.certificates.k8s.io/${name} created` }
}
const CLIENT_OK = ['client auth', 'digital signature', 'key encipherment']
function sign(st: SimState, c: Csr) {
  const cp = cpNode(st).name; const fs = nodeFs(st, cp)
  const cacrt = fromPem(fs[`${PKI_DIR}/ca.crt`] ?? '') as CertObj | undefined; if (!cacrt) return
  if (ensureSec(st).ovr?.noSigner) { c.reason = 'signing key missing'; return }
  if (c.signer === 'kubernetes.io/kube-apiserver-client') { const bad = c.usages.find(u => !CLIENT_OK.includes(u)); if (bad) { c.failed = `usages "${bad}" not permitted for signer kubernetes.io/kube-apiserver-client (nur client auth, digital signature, key encipherment)`; return } }
  const csr = fromPem(c.requestPem); if (!csr || csr.t !== 'csr') return
  const days = c.expirationSeconds ? c.expirationSeconds / 86400 : 365
  const cert = makeCert(st, { subject: csr.subject, issuer: cacrt.subject, keyId: csr.keyId, issuerKeyId: cacrt.keyId, nb: nowMs(st), na: nowMs(st) + days * DAY, usage: c.usages.includes('client auth') ? ['TLS Web Client Authentication'] : c.usages.includes('server auth') ? ['TLS Web Server Authentication'] : [], bits: csr.bits, san: csr.san, v3: true })
  c.cert = toPem(cert)
}
const cond = (c: Csr) => c.failed ? 'Approved,Failed' : c.state === 'Approved' ? (c.cert ? 'Approved,Issued' : 'Approved') : c.state === 'Denied' ? 'Denied' : 'Pending'
const dur = (c: Csr) => (c.expirationSeconds ? `${Math.round(c.expirationSeconds / 60)}m` : '<none>')
const ageOf = (st: SimState, t: number) => { const s = Math.max(1, st.t - t); return s < 120 ? `${s}s` : s < 7200 ? `${Math.floor(s / 60)}m` : `${Math.floor(s / 3600)}h` }
const KINDS = ['csr', 'certificatesigningrequest', 'certificatesigningrequests']
export function kubectlCsr(st: SimState, cmd: string, rest: string[], h: Hooks): Result | null {
  if (cmd === 'certificate') {
    const verb = rest[0]; const name = rest.slice(1).find(x => !x.startsWith('-'))
    if (verb !== 'approve' && verb !== 'deny') return { out: 'error: Verwendung: kubectl certificate approve|deny NAME', err: true }
    if (!name) return { out: 'error: must specify one of -f and NAME', err: true }
    const c = csrs(st).find(x => x.name === name); if (!c) return { out: `Error from server (NotFound): certificatesigningrequests.certificates.k8s.io "${name}" not found`, err: true }
    if (verb === 'deny') { c.state = 'Denied'; return { out: `certificatesigningrequest.certificates.k8s.io/${name} denied` } }
    if (c.state === 'Denied') return { out: `error: Warning: CertificateSigningRequest "${name}" is already denied (Denied-Zustand lässt sich nicht in Approved ändern)`, err: true }
    c.state = 'Approved'; sign(st, c); return { out: `certificatesigningrequest.certificates.k8s.io/${name} approved` }
  }
  if (!KINDS.includes((rest[0] ?? '').toLowerCase())) return null
  if (cmd !== 'get' && cmd !== 'delete' && cmd !== 'describe') return null
  const name = rest.slice(1).find(x => !x.startsWith('-') && !/^(yaml|json|wide|jsonpath)/.test(x) && !x.startsWith('jsonpath'))
  const nameClean = name && !/^\{/.test(name) ? name : undefined
  if (cmd === 'delete') { if (!nameClean) return { out: 'error: resource(s) were provided, but no name was specified', err: true }; const i = csrs(st).findIndex(c => c.name === nameClean); if (i < 0) return { out: `Error from server (NotFound): certificatesigningrequests.certificates.k8s.io "${nameClean}" not found`, err: true }; csrs(st).splice(i, 1); return { out: `certificatesigningrequest.certificates.k8s.io "${nameClean}" deleted` } }
  if (nameClean && !csrs(st).some(c => c.name === nameClean)) return { out: `Error from server (NotFound): certificatesigningrequests.certificates.k8s.io "${nameClean}" not found`, err: true }
  const list = csrs(st).filter(c => !nameClean || c.name === nameClean)
  const o = rest.findIndex(x => x === '-o' || x === '--output'); const fmtO = o >= 0 ? rest[o + 1] : rest.find(x => x.startsWith('-o'))?.slice(2) ?? rest.find(x => x.startsWith('--output='))?.slice(9) ?? ''
  if (cmd === 'describe') {
    if (!list.length) return { out: 'No resources found.' }
    return { out: list.map(c => `Name:               ${c.name}\nLabels:             <none>\nAnnotations:        <none>\nCreationTimestamp:  ${new Date(BASE_MS + c.created * 1000).toUTCString()}\nRequesting User:    ${c.requestor}\nSigner:             ${c.signer}\nStatus:             ${c.failed ? 'Failed' : c.state}\nSubject:\n         Common Name:    ${dnOf((fromPem(c.requestPem) as { subject: DN }).subject, 'CN')[0] ?? ''}${dnOf((fromPem(c.requestPem) as { subject: DN }).subject, 'O').length ? `\n         Organization:   ${dnOf((fromPem(c.requestPem) as { subject: DN }).subject, 'O').join(', ')}` : ''}\nEvents:  <none>${c.failed ? `\nFailed: ${c.failed}` : ''}`).join('\n\n') }
  }
  if (fmtO.startsWith('jsonpath')) {
    const p = /\{([^}]*)\}/.exec(fmtO)?.[1] ?? ''; const c = list[0]; if (!c) return { out: '' }
    if (p === '.status.certificate') return { out: c.cert ? b64enc(c.cert) : '' }
    if (p === '.metadata.name') return { out: c.name }
    if (p === '.spec.username') return { out: c.requestor }
    return { out: '' }
  }
  if (fmtO === 'yaml' || fmtO === 'json') {
    const y = (c: Csr) => `apiVersion: certificates.k8s.io/v1\nkind: CertificateSigningRequest\nmetadata:\n  creationTimestamp: "${new Date(BASE_MS + c.created * 1000).toISOString().replace('.000', '')}"\n  name: ${c.name}\nspec:\n  extra: {}\n  groups:\n${c.groups.map(g => `  - ${g}`).join('\n')}\n  request: ${b64enc(c.requestPem)}\n  signerName: ${c.signer}\n${c.expirationSeconds ? `  expirationSeconds: ${c.expirationSeconds}\n` : ''}  usages:\n${c.usages.map(u => `  - ${u}`).join('\n')}\n  username: ${c.requestor}\nstatus:${c.state === 'Pending' ? ' {}' : `\n  ${c.cert ? `certificate: ${b64enc(c.cert)}\n  ` : ''}conditions:\n  - lastTransitionTime: "${new Date(BASE_MS + st.t * 1000).toISOString().replace('.000', '')}"\n    lastUpdateTime: "${new Date(BASE_MS + st.t * 1000).toISOString().replace('.000', '')}"\n    message: This CSR was ${c.state === 'Denied' ? 'denied' : 'approved'} by kubectl certificate ${c.state === 'Denied' ? 'deny' : 'approve'}.\n    reason: Kubectl${c.state === 'Denied' ? 'Deny' : 'Approve'}\n    status: "True"\n    type: ${c.state}${c.failed ? `\n  - message: ${c.failed}\n    reason: SignerValidationFailure\n    status: "True"\n    type: Failed` : ''}`}`
    return { out: nameClean ? y(list[0]) : list.map(y).join('\n---\n') }
  }
  if (!list.length) return { out: 'No resources found' }
  return { out: h.table([['NAME', 'AGE', 'SIGNERNAME', 'REQUESTOR', 'REQUESTEDDURATION', 'CONDITION'], ...list.map(c => [c.name, ageOf(st, c.created), c.signer, c.requestor, dur(c), cond(c)])]) }
}
export const csrCount = (st: SimState) => csrs(st).length
export const csrOf = (st: SimState, name: string) => csrs(st).find(c => c.name === name)
export const csrCond = (c: Csr) => cond(c)
void (null as unknown as Ex)
