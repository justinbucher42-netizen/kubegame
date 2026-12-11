// Sektor 11/12: Simulierte PKI – Schlüssel, CSRs, Zertifikate (openssl), Cluster-Zertifikate unter /etc/kubernetes/pki.
// Vereinfachung: Die Dateien tragen PEM-Rahmen, der Inhalt ist base64-kodiertes JSON (keine echte Kryptografie).
import type { SimState, Result } from './kubesim'

export type DN = [string, string][]
export interface KeyObj { t: 'key'; id: string; bits: number }
export interface PubObj { t: 'pub'; id: string; bits: number }
export interface CsrObj { t: 'csr'; subject: DN; keyId: string; bits: number; san: string[] }
export interface CertObj {
  t: 'cert'; serial: string; subject: DN; issuer: DN; keyId: string; issuerKeyId: string
  nb: number; na: number; san: string[]; ca: boolean; usage: string[]; bits: number; v3: boolean
}
export type PemObj = KeyObj | PubObj | CsrObj | CertObj
export interface PkiSeed { days?: Record<string, number>; wrongCa?: string[]; noSan?: string[]; noSigner?: boolean }
export interface SecState { fs: Record<string, Record<string, string>>; seq: number; ovr?: PkiSeed }

/** Simulierte Uhr: Tag 0 = 1. Juni 2026 09:00 UTC; `st.t` zählt Sekunden. */
export const BASE_MS = Date.UTC(2026, 5, 1, 9, 0, 0)
export const DAY = 86400000
export const nowMs = (st: SimState) => BASE_MS + st.t * 1000
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const fmtDate = (ms: number) => { const d = new Date(ms); return `${MON[d.getUTCMonth()]} ${String(d.getUTCDate()).padStart(2)} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}:${String(d.getUTCSeconds()).padStart(2, '0')} ${d.getUTCFullYear()} GMT` }

const hash = (s: string, n = 32) => {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0 }
  let out = ''
  for (let i = 0; out.length < n; i++) { h ^= (i * 2654435761) >>> 0; h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0; h = Math.imul(h ^ (h >>> 13), 3266489917) >>> 0; h = (h ^ (h >>> 16)) >>> 0; out += h.toString(16).padStart(8, '0') }
  return out.slice(0, n)
}
const enc = (o: unknown) => btoa(unescape(encodeURIComponent(JSON.stringify(o))))
const dec = (s: string) => JSON.parse(decodeURIComponent(escape(atob(s))))
const wrap = (b: string) => b.match(/.{1,64}/g)!.join('\n')
const HEAD: Record<PemObj['t'], string> = { key: 'PRIVATE KEY', pub: 'PUBLIC KEY', csr: 'CERTIFICATE REQUEST', cert: 'CERTIFICATE' }
export const toPem = (o: PemObj) => `-----BEGIN ${HEAD[o.t]}-----\n${wrap(enc(o))}\n-----END ${HEAD[o.t]}-----\n`
export function fromPem(text: string): PemObj | undefined {
  const m = /-----BEGIN ([A-Z ]+)-----\n([\s\S]*?)\n-----END \1-----/.exec(text)
  if (!m) return undefined
  try { const o = dec(m[2].replace(/\s+/g, '')); return o && o.t ? (o as PemObj) : undefined } catch { return undefined }
}

export const dnStr = (d: DN) => d.map(([k, v]) => `${k} = ${v}`).join(', ')
export const dnOf = (d: DN, k: string) => d.filter(x => x[0] === k).map(x => x[1])
export const cnOf = (d: DN) => dnOf(d, 'CN')[0] ?? ''
export const sameDn = (a: DN, b: DN) => dnStr(a) === dnStr(b)
export function parseSubj(s: string): DN | null {
  if (!s.startsWith('/')) return null
  const parts: DN = []
  // „/C=US/ST=CA/O=MyOrg, Inc./CN=host" – ein Feld beginnt bei „/KEY="
  const re = /\/([A-Za-z]+)=((?:(?!\/[A-Za-z]+=).)*)/g; let m: RegExpExecArray | null
  while ((m = re.exec(s))) parts.push([m[1], m[2]])
  return parts.length ? parts : null
}

// ---------- Dateien ----------
/** Zusätzlich zu `st.files` gibt es pro Node ein virtuelles Dateisystem für Cluster-Zertifikate. */
export function ensureSec(st: SimState): SecState { const s = st as SimState & { sec?: SecState }; return (s.sec ??= { fs: {}, seq: 0 }) }
export function nodeFs(st: SimState, node: string): Record<string, string> {
  const sec = ensureSec(st)
  if (sec.fs[node]) return sec.fs[node]
  const n = st.nodes.find(x => x.name === node); const fs: Record<string, string> = {}
  sec.fs[node] = fs
  if (n) buildPki(st, n, fs)
  return fs
}
export const readFile = (st: SimState, path: string, node?: string): string | undefined => {
  if (node) { const f = nodeFs(st, node)[path]; if (f !== undefined) return f }
  const f = st.files[path] ?? st.files[path.split('/').pop()!]; return f?.text
}
export const writeFile = (st: SimState, path: string, text: string) => { st.files[path] = { text, kind: 'Object' } }
export const readPem = (st: SimState, path: string, node?: string) => { const t = readFile(st, path, node); return t === undefined ? undefined : fromPem(t) }

let seqId = 0
export const newKey = (st: SimState, bits: number): KeyObj => { const s = ensureSec(st); s.seq++; return { t: 'key', id: hash(`k${s.seq}-${seqId++}-${bits}`, 12), bits } }
const serial = (st: SimState) => { const s = ensureSec(st); s.seq++; return hash(`s${s.seq}-${seqId++}`, 20) }

// ---------- Cluster-PKI (kubeadm-Layout) ----------
export interface CertSpec { path: string; cn: string; o?: string; issuer: string; san?: string[]; ca?: boolean; usage: ('server' | 'client')[]; days: number }
export const CLUSTER_IP = '192.168.49.2'
const SERVER_SAN = (host: string) => [`DNS:${host}`, 'DNS:kubernetes', 'DNS:kubernetes.default', 'DNS:kubernetes.default.svc', 'DNS:kubernetes.default.svc.cluster.local', 'IP Address:10.96.0.1', `IP Address:${CLUSTER_IP}`]
export const PKI_DIR = '/etc/kubernetes/pki'
export function clusterSpecs(host: string): CertSpec[] {
  const P = PKI_DIR
  return [
    { path: `${P}/ca`, cn: 'kubernetes', issuer: 'self', ca: true, usage: [], days: 3650 },
    { path: `${P}/apiserver`, cn: 'kube-apiserver', issuer: `${P}/ca`, san: SERVER_SAN(host), usage: ['server'], days: 365 },
    { path: `${P}/apiserver-kubelet-client`, cn: 'kube-apiserver-kubelet-client', o: 'kubeadm:cluster-admins', issuer: `${P}/ca`, usage: ['client'], days: 365 },
    { path: `${P}/front-proxy-ca`, cn: 'front-proxy-ca', issuer: 'self', ca: true, usage: [], days: 3650 },
    { path: `${P}/front-proxy-client`, cn: 'front-proxy-client', issuer: `${P}/front-proxy-ca`, usage: ['client'], days: 365 },
    { path: `${P}/etcd/ca`, cn: 'etcd-ca', issuer: 'self', ca: true, usage: [], days: 3650 },
    { path: `${P}/apiserver-etcd-client`, cn: 'kube-apiserver-etcd-client', o: 'system:masters', issuer: `${P}/etcd/ca`, usage: ['client'], days: 365 },
    { path: `${P}/etcd/server`, cn: host, issuer: `${P}/etcd/ca`, san: [`DNS:${host}`, 'DNS:localhost', `IP Address:${CLUSTER_IP}`, 'IP Address:127.0.0.1', 'IP Address:0:0:0:0:0:0:0:1'], usage: ['server', 'client'], days: 365 },
    { path: `${P}/etcd/peer`, cn: host, issuer: `${P}/etcd/ca`, san: [`DNS:${host}`, 'DNS:localhost', `IP Address:${CLUSTER_IP}`, 'IP Address:127.0.0.1', 'IP Address:0:0:0:0:0:0:0:1'], usage: ['server', 'client'], days: 365 },
    { path: `${P}/etcd/healthcheck-client`, cn: 'kube-etcd-healthcheck-client', o: 'system:masters', issuer: `${P}/etcd/ca`, usage: ['client'], days: 365 },
  ]
}
const AGE_DAYS = 42 // der Cluster ist „42 Tage alt" – Zertifikate gelten ab diesem Zeitpunkt
export function makeCert(st: SimState, o: { subject: DN; issuer?: DN; keyId: string; issuerKeyId?: string; nb: number; na: number; san?: string[]; ca?: boolean; usage?: string[]; bits?: number; v3?: boolean }): CertObj {
  return { t: 'cert', serial: serial(st), subject: o.subject, issuer: o.issuer ?? o.subject, keyId: o.keyId, issuerKeyId: o.issuerKeyId ?? o.keyId, nb: o.nb, na: o.na, san: o.san ?? [], ca: !!o.ca, usage: o.usage ?? [], bits: o.bits ?? 2048, v3: o.v3 ?? true }
}
function buildPki(st: SimState, n: { name: string; role: string }, fs: Record<string, string>) {
  const nb = BASE_MS - AGE_DAYS * DAY; const host = n.name
  // Kubelet-Zertifikate gibt es auf jedem Node, die übrigen nur auf der Control Plane (ca.crt auch auf Workern)
  const certs: Record<string, CertObj> = {}; const keys: Record<string, KeyObj> = {}
  const mk = (path: string, spec: CertSpec) => {
    const key = newKey(st, 2048); keys[path] = key
    const ov = ensureSec(st).ovr; const short = path.replace(`${PKI_DIR}/`, '')
    if (ov?.days?.[short] !== undefined) spec = { ...spec, days: ov.days[short] }
    if (ov?.noSan?.includes(short)) spec = { ...spec, san: undefined }
    let issuerPath = spec.issuer
    if (ov?.wrongCa?.includes(short)) { const rk = newKey(st, 2048); certs['rogue-ca'] = makeCert(st, { subject: [['CN', 'kubernetes']], keyId: rk.id, nb, na: nb + 3650 * DAY, ca: true }); issuerPath = 'rogue-ca' }
    const issuer = issuerPath === 'self' ? null : certs[issuerPath]
    const subject: DN = [...(spec.o ? [['O', spec.o] as [string, string]] : []), ['CN', spec.cn]]
    certs[path] = makeCert(st, { subject, issuer: issuer?.subject, keyId: key.id, issuerKeyId: issuer ? issuer.keyId : key.id, nb, na: nb + spec.days * DAY, san: spec.san, ca: spec.ca, usage: spec.usage.map(u => (u === 'server' ? 'TLS Web Server Authentication' : 'TLS Web Client Authentication')), v3: true })
  }
  if (n.role === 'control-plane') {
    for (const s of clusterSpecs(host)) mk(s.path, s)
    for (const p of Object.keys(certs)) { if (p === 'rogue-ca') continue; fs[`${p}.crt`] = toPem(certs[p]); if (keys[p]) fs[`${p}.key`] = toPem(keys[p]) }
    const sa = newKey(st, 2048); fs[`${PKI_DIR}/sa.key`] = toPem(sa); fs[`${PKI_DIR}/sa.pub`] = toPem({ t: 'pub', id: sa.id, bits: 2048 })
  } else {
    // Worker: nur ca.crt (aus dem Join) – der Schlüssel der CA bleibt auf der Control Plane
    const cpName = st.nodes.find(x => x.role === 'control-plane')?.name ?? 'controlplane'
    const cp = nodeFs(st, cpName); if (cp[`${PKI_DIR}/ca.crt`]) fs[`${PKI_DIR}/ca.crt`] = cp[`${PKI_DIR}/ca.crt`]
  }
  // kubelet: eigenes Serving-Zertifikat (selbstsigniert) und Client-Zertifikat (von der Cluster-CA)
  const caKey = n.role === 'control-plane' ? certs[`${PKI_DIR}/ca`] : (fromPem(nodeFs(st, st.nodes.find(x => x.role === 'control-plane')?.name ?? 'controlplane')[`${PKI_DIR}/ca.crt`] ?? '') as CertObj | undefined)
  const ks = newKey(st, 2048)
  fs['/var/lib/kubelet/pki/kubelet.key'] = toPem(ks)
  fs['/var/lib/kubelet/pki/kubelet.crt'] = toPem(makeCert(st, { subject: [['CN', `${host}-ca@1717233600`]], keyId: ks.id, nb, na: nb + 365 * DAY, san: [`DNS:${host}`], usage: ['TLS Web Server Authentication'] }))
  const kc = newKey(st, 2048)
  const ccrt = makeCert(st, { subject: [['O', 'system:nodes'], ['CN', `system:node:${host}`]], issuer: caKey?.subject, keyId: kc.id, issuerKeyId: caKey?.keyId, nb, na: nb + 365 * DAY, usage: ['TLS Web Client Authentication'] })
  fs['/var/lib/kubelet/pki/kubelet-client-current.pem'] = toPem(ccrt) + toPem(kc)
}
export const listDir = (fs: Record<string, string>, dir: string): string[] | null => {
  const d = dir.replace(/\/$/, '') + '/'; const names = new Set<string>()
  for (const k of Object.keys(fs)) if (k.startsWith(d)) names.add(k.slice(d.length).split('/')[0])
  return names.size ? [...names].sort() : null
}

// ---------- x509-Ausgabe ----------
const hex = (s: string) => s.match(/.{2}/g)!.join(':')
function extSan(c: CertObj): string[] { return c.san.length ? ['            X509v3 Subject Alternative Name: ', `                ${c.san.join(', ')}`] : [] }
export function certText(c: CertObj): string {
  const ext: string[] = []
  if (c.v3) {
    if (c.ca) ext.push('            X509v3 Basic Constraints: critical', '                CA:TRUE', '            X509v3 Key Usage: critical', '                Digital Signature, Key Encipherment, Certificate Sign')
    else { ext.push('            X509v3 Key Usage: critical', '                Digital Signature, Key Encipherment'); if (c.usage.length) ext.push('            X509v3 Extended Key Usage: ', `                ${c.usage.join(', ')}`); ext.push('            X509v3 Basic Constraints: critical', '                CA:FALSE') }
    ext.push(...extSan(c))
  }
  return [
    'Certificate:', '    Data:', `        Version: ${c.v3 ? '3 (0x2)' : '1 (0x0)'}`, '        Serial Number:', `            ${hex(c.serial)}`,
    '        Signature Algorithm: sha256WithRSAEncryption', `        Issuer: ${dnStr(c.issuer)}`, '        Validity', `            Not Before: ${fmtDate(c.nb)}`, `            Not After : ${fmtDate(c.na)}`,
    `        Subject: ${dnStr(c.subject)}`, '        Subject Public Key Info:', '            Public Key Algorithm: rsaEncryption', `                Public-Key: (${c.bits} bit)`, '                Exponent: 65537 (0x10001)',
    ...(ext.length ? ['        X509v3 extensions:', ...ext] : []), '    Signature Algorithm: sha256WithRSAEncryption', '    Signature Value:', `        ${hex(hash(c.serial + c.issuerKeyId, 24))}:...`,
  ].join('\n')
}
export const modulusOf = (id: string) => `Modulus=${hash(id, 64).toUpperCase()}`

// ---------- Verifikation ----------
export interface VerifyErr { code: number; msg: string }
/** Prüft `cert` gegen die vertrauenswürdige CA (eine Ebene). */
export function verifyCert(c: CertObj, ca: CertObj | undefined, now: number, host?: string, goClient = false): VerifyErr | null {
  const selfSigned = c.keyId === c.issuerKeyId && sameDn(c.subject, c.issuer)
  if (!ca) return selfSigned ? { code: 18, msg: 'self-signed certificate' } : { code: 20, msg: 'unable to get local issuer certificate' }
  if (!(c.issuerKeyId === ca.keyId)) return selfSigned ? { code: 18, msg: 'self-signed certificate' } : { code: 20, msg: 'unable to get local issuer certificate' }
  if (!ca.ca && !(c.keyId === ca.keyId)) return { code: 24, msg: 'invalid CA certificate' }
  if (now < c.nb) return { code: 9, msg: 'certificate is not yet valid' }
  if (now > c.na) return { code: 10, msg: 'certificate has expired' }
  if (now > ca.na) return { code: 10, msg: 'certificate has expired' }
  if (host && !hostMatches(c, host, goClient)) return { code: 62, msg: 'Hostname mismatch' }
  return null
}
export function hostMatches(c: CertObj, host: string, goClient = false): boolean {
  const isIp = /^[\d.]+$/.test(host) || host.includes(':')
  const names = c.san.filter(s => (isIp ? s.startsWith('IP Address:') : s.startsWith('DNS:'))).map(s => s.replace(/^(IP Address|DNS):/, ''))
  if (c.san.length || goClient) return names.some(n => n === host || (n.startsWith('*.') && host.endsWith(n.slice(1)) && host.split('.').length === n.split('.').length))
  return !isIp && cnOf(c.subject) === host // curl/OpenSSL: Fallback auf CN, solange es gar keine SANs gibt (Go-Clients tun das nicht mehr)
}

// ---------- openssl ----------
const shq = (s: string) => s
function opt(a: string[], name: string): string | undefined { const i = a.indexOf(name); return i >= 0 ? a[i + 1] : undefined }
function parseSanExt(text: string): string[] {
  const m = /subjectAltName\s*=\s*([^\n]+)/i.exec(text); if (!m) return []
  const v = m[1].trim()
  if (v.startsWith('@')) { // Abschnitt [alt_names] mit DNS.1 = … / IP.1 = …
    const sec = new RegExp(`\\[\\s*${v.slice(1).trim()}\\s*\\]([\\s\\S]*?)(?=\\n\\[|$)`).exec(text); const out: string[] = []
    for (const l of (sec?.[1] ?? '').split('\n')) { const q = /^\s*(DNS|IP)(?:\.\d+)?\s*=\s*(\S+)/i.exec(l); if (q) out.push(q[1].toUpperCase() === 'IP' ? 'IP Address:' + q[2] : 'DNS:' + q[2]) }
    return out
  }
  return v.split(',').map(x => x.trim()).filter(Boolean).map(x => (/^IP:/i.test(x) ? 'IP Address:' + x.slice(3) : /^DNS:/i.test(x) ? 'DNS:' + x.slice(4) : x))
}
/** `openssl …` – gibt null zurück, wenn die Zeile kein openssl-Aufruf ist. `line` enthält die Rohzeile (für Umleitungen). */
export function openssl(st: SimState, line: string, node?: string): Result | null {
  const redir = /\s>\s*(\S+)\s*$/.exec(line); const body = redir ? line.slice(0, redir.index) : line
  const a = (body.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? []).map(t => t.replace(/^(["'])(.*)\1$/, '$2'))
  if (a[0] !== 'openssl') return null
  for (let i = 1; i < a.length; i++) if (/^--[a-zA-Z]/.test(a[i])) a[i] = a[i].slice(1)
  const sub = a[1]; const args = a.slice(2)
  const put = (path: string, text: string) => writeFile(st, path, text)
  const out = opt(args, '-out') ?? redir?.[1]
  const err = (m: string): Result => ({ out: m, err: true })
  const need = (path: string | undefined, what: string) => { if (!path) return err(`openssl ${sub}: Option fehlt (${what}).`); const t = readFile(st, path, node); if (t === undefined) return err(`Could not open file or uri for loading ${what} from ${path}\n(Fehler: ${path}: No such file or directory)`); return null }
  if (sub === 'version') return { out: 'OpenSSL 3.0.13 30 Jan 2024 (Library: OpenSSL 3.0.13 30 Jan 2024)' }
  if (sub === 'genrsa') {
    const bitsArg = args.filter((x, i) => /^\d+$/.test(x) && args[i - 1] !== '-out').pop(); const bits = bitsArg ? Number(bitsArg) : 2048
    if (bits < 512) return err('genrsa: Error: key size too small (mindestens 512 Bit; sinnvoll sind 2048 oder mehr)')
    const k = newKey(st, bits); const note = bits < 2048 ? `(Simulator-Hinweis: ${bits} Bit gelten heute als unsicher – verwende mindestens 2048 Bit.)` : ''
    if (out) { put(out, toPem(k)); return { out: note } }
    return { out: toPem(k).trimEnd() + (note ? '\n' + note : '') }
  }
  if (sub === 'rsa') {
    const inp = opt(args, '-in'); const e = need(inp, 'key'); if (e) return e
    const k = readPem(st, inp!, node)
    if (!k || (k.t !== 'key' && k.t !== 'pub')) return err(`Could not read private key from ${inp}\n(Die Datei enthält keinen privaten Schlüssel)`)
    if (args.includes('-modulus')) return { out: modulusOf(k.id) }
    if (args.includes('-pubout')) { const pub = toPem({ t: 'pub', id: k.id, bits: k.bits }); if (out) { put(out, pub); return { out: 'writing RSA key' } } return { out: 'writing RSA key\n' + pub.trimEnd() } }
    if (args.includes('-check')) return { out: 'RSA key ok' }
    return { out: toPem(k).trimEnd() }
  }
  if (sub === 'req') {
    if (args.includes('-in') && !args.includes('-new')) {
      const inp = opt(args, '-in'); const e = need(inp, 'CSR'); if (e) return e
      const c = readPem(st, inp!, node); if (!c || c.t !== 'csr') return err(`Could not read certificate request from ${inp}`)
      if (args.includes('-subject')) return { out: `subject=${dnStr(c.subject)}` }
      return { out: ['Certificate Request:', '    Data:', '        Version: 1 (0x0)', `        Subject: ${dnStr(c.subject)}`, '        Subject Public Key Info:', '            Public Key Algorithm: rsaEncryption', `                Public-Key: (${c.bits} bit)`, ...(c.san.length ? ['        Requested Extensions:', '            X509v3 Subject Alternative Name: ', `                ${c.san.join(', ')}`] : []), '    Signature Algorithm: sha256WithRSAEncryption'].join('\n') }
    }
    if (!args.includes('-new') && !args.includes('-x509')) return err('Nutzung im Labor: openssl req -new -key KEY -out CSR -subj "/CN=…"  (oder -x509 für ein selbstsigniertes Zertifikat)')
    const keyP = opt(args, '-key'); const e = need(keyP, 'key'); if (e) return e
    const k = readPem(st, keyP!, node); if (!k || k.t !== 'key') return err(`Could not read private key from ${keyP}`)
    const subjS = opt(args, '-subj'); if (!subjS) return err('Ohne `-subj` fragt openssl interaktiv nach Land, Organisation usw. – im Labor gibst du es direkt an: -subj "/C=US/ST=CA/O=MyOrg, Inc./CN=mydomain.com"')
    const subject = parseSubj(subjS); if (!subject) return err(`subject name is expected to be in the format /type0=value0/type1=value1/type2=... where characters may be escaped by \\. This name is not in that format: '${subjS}'`)
    const addext = args.map((x, i) => (args[i - 1] === '-addext' ? x : '')).filter(Boolean).join(',')
    const cfgP = opt(args, '-config'); let cfgSan = ''
    if (cfgP) { const t = readFile(st, cfgP, node); if (t === undefined) return err(`Can't open ${cfgP} for reading, No such file or directory`); cfgSan = t }
    if (!out) return err('openssl req: -out fehlt (im Labor wird die Datei immer geschrieben).')
    if (args.includes('-x509')) {
      const days = Number(opt(args, '-days') ?? 30)
      const c = makeCert(st, { subject, keyId: k.id, nb: nowMs(st), na: nowMs(st) + days * DAY, ca: true, bits: k.bits, san: parseSanExt(addext + '\n' + cfgSan) })
      put(out, toPem(c)); return { out: '' }
    }
    put(out, toPem({ t: 'csr', subject, keyId: k.id, bits: k.bits, san: parseSanExt(addext + '\n' + cfgSan) })); return { out: '' }
  }
  if (sub === 'x509') {
    if (args.includes('-req')) {
      const csrP = opt(args, '-in'); let e = need(csrP, 'CSR'); if (e) return e
      const csr = readPem(st, csrP!, node); if (!csr || csr.t !== 'csr') return err(`Could not read certificate request from ${csrP}`)
      const skP = opt(args, '-signkey')
      if (skP) { // selbstsigniert aus der CSR (so baut die Quelle die CA): v1-Zertifikat ohne basicConstraints
        const sk = readPem(st, skP, node); if (!sk || sk.t !== 'key') return err(`Could not read private key from ${skP}`)
        if (sk.id !== csr.keyId) return err('Error: private key does not match the public key of the request')
        const o1 = opt(args, '-out'); if (!o1) return err('openssl x509: -out fehlt (im Labor wird die Datei immer geschrieben).')
        const d1 = Number(opt(args, '-days') ?? 30)
        put(o1, toPem(makeCert(st, { subject: csr.subject, keyId: csr.keyId, nb: nowMs(st), na: nowMs(st) + d1 * DAY, ca: true, bits: csr.bits, v3: false })))
        return { out: `Certificate request self-signature ok\nsubject=${dnStr(csr.subject)}` }
      }
      const caP = opt(args, '-CA'); const ckP = opt(args, '-CAkey'); e = need(caP, 'CA certificate') ?? need(ckP, 'CA key'); if (e) return e
      const ca = readPem(st, caP!, node); const ck = readPem(st, ckP!, node)
      if (!ca || ca.t !== 'cert') return err(`Could not read certificate from ${caP}`)
      if (!ck || ck.t !== 'key') return err(`Could not read private key from ${ckP}`)
      if (ck.id !== ca.keyId) return err('Error: CA certificate and CA private key do not match')
      const base = (caP!.split('/').pop() ?? 'ca').replace(/\.[^.]+$/, '')
      if (!args.includes('-CAcreateserial') && !opt(args, '-CAserial') && !st.files[`${base}.srl`]) return err(`${base}.srl: No such file or directory\n(Simulator-Hinweis: beim ersten Signieren mit dieser CA gib -CAcreateserial an – openssl legt dann die Seriennummern-Datei an.)`)
      if (args.includes('-CAcreateserial')) put(`${base}.srl`, '01\n')
      if (!out) return err('openssl x509: -out fehlt (im Labor wird die Datei immer geschrieben).')
      if (now0(st) > ca.na) { /* die CA selbst ist abgelaufen – openssl signiert trotzdem, die Prüfung scheitert später */ }
      const days = Number(opt(args, '-days') ?? 30)
      const ef = opt(args, '-extfile'); let extText = ''
      if (ef) { const t = readFile(st, ef, node); if (t === undefined) return err(`Could not open file or uri for loading extfile from ${ef}\n(${ef}: No such file or directory)`); extText = t }
      const usage = /extendedKeyUsage\s*=\s*([^\n]+)/i.exec(extText)?.[1].split(',').map(s => s.trim()).map(s => (/server/i.test(s) ? 'TLS Web Server Authentication' : /client/i.test(s) ? 'TLS Web Client Authentication' : s)) ?? []
      const copy = opt(args, '-copy_extensions') === 'copy'
      const san = [...parseSanExt(extText), ...(copy ? csr.san : [])]
      const isCa = /basicConstraints\s*=\s*[^\n]*CA:TRUE/i.test(extText)
      const v3 = !!(ef || copy)
      const c = makeCert(st, { subject: csr.subject, issuer: ca.subject, keyId: csr.keyId, issuerKeyId: ca.keyId, nb: nowMs(st), na: nowMs(st) + days * DAY, san, usage, ca: isCa, bits: csr.bits, v3 })
      put(out, toPem(c)); return { out: `Certificate request self-signature ok\nsubject=${dnStr(csr.subject)}` }
    }
    const inp = opt(args, '-in'); const e = need(inp, 'certificate'); if (e) return e
    const c = readPem(st, inp!, node); if (!c || c.t !== 'cert') return err(`Could not read certificate from ${inp}\n(Die Datei enthält kein Zertifikat – vielleicht ein Schlüssel oder eine CSR?)`)
    const lines: string[] = []
    if (args.includes('-text')) lines.push(certText(c))
    if (args.includes('-subject')) lines.push(`subject=${dnStr(c.subject)}`)
    if (args.includes('-issuer')) lines.push(`issuer=${dnStr(c.issuer)}`)
    if (args.includes('-serial')) lines.push(`serial=${c.serial.toUpperCase()}`)
    if (args.includes('-dates') || args.includes('-startdate')) lines.push(`notBefore=${fmtDate(c.nb)}`)
    if (args.includes('-dates') || args.includes('-enddate')) lines.push(`notAfter=${fmtDate(c.na)}`)
    if (args.includes('-modulus')) lines.push(modulusOf(c.keyId))
    if (args.includes('-ext') && /subjectAltName/.test(opt(args, '-ext') ?? '')) lines.push(c.san.length ? `X509v3 Subject Alternative Name: \n    ${c.san.join(', ')}` : '(keine SANs vorhanden)')
    const ce = opt(args, '-checkend'); if (ce !== undefined) lines.push(nowMs(st) + Number(ce) * 1000 > c.na ? 'Certificate will expire' : 'Certificate will not expire')
    if (!lines.length) lines.push(toPem(c).trimEnd())
    else if (!args.includes('-noout') && !args.includes('-text')) lines.push(toPem(c).trimEnd())
    return { out: lines.join('\n') }
  }
  if (sub === 'verify') {
    const caF = opt(args, '-CAfile'); const files = args.filter((x, i) => !x.startsWith('-') && !['-CAfile', '-verify_hostname', '-verify_ip'].includes(args[i - 1] ?? ''))
    const target = files[files.length - 1]; const e = need(target, 'certificate'); if (e) return e
    const c = readPem(st, target, node); if (!c || c.t !== 'cert') return err(`Could not read certificate from ${target}`)
    let ca: CertObj | undefined
    if (caF) { const ee = need(caF, 'CA'); if (ee) return ee; const p = readPem(st, caF, node); if (p?.t === 'cert') ca = p }
    const hn = opt(args, '-verify_hostname') ?? opt(args, '-verify_ip')
    const v = verifyCert(c, ca, nowMs(st), hn)
    if (!v) return { out: `${target}: OK` }
    return { out: `${dnStr(c.subject)}\nerror ${v.code} at 0 depth lookup: ${v.msg}\nerror ${target}: verification failed`, err: true }
  }
  void shq
  return err(`openssl: Unterbefehl "${sub ?? ''}" ist im Labor nicht verfügbar. Verfügbar: version, genrsa, rsa, req, x509, verify.`)
}
const now0 = (st: SimState) => nowMs(st)
