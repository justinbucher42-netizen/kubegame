// Sektor 12: kubeconfig (clusters / users / contexts), `kubectl config …`, `--kubeconfig`, `--context`, KUBECONFIG
// und die Anmeldung von kubectl am API-Server mit der Identität des gewählten Kontexts.
import type { SimState, Result } from './kubesim'
import type { LabGoal } from './types'
import type { Hooks } from './ops'
import { parseYaml, asMap, asList, str } from './sched'
import { b64enc, b64dec } from './config'
import { PKI_DIR, BASE_MS, DAY, nowMs, nodeFs, readFile, ensureSec, fromPem, toPem, makeCert, newKey, verifyCert, dnOf, cnOf, CLUSTER_IP, type CertObj } from './pki'
import { sec, cpNode, apiRt, apiGate, servedCert, containerFile, flagsOf, tokenUser, certIdent, can, API_HOSTS, kubectlAs, type Ident } from './auth'

export const DEFAULT_KC = '/root/.kube/config'
interface KCluster { name: string; server: string; ca?: string; caData?: string; insecure?: boolean }
interface KUser { name: string; cert?: string; key?: string; certData?: string; keyData?: string; token?: string }
interface KContext { name: string; cluster: string; user: string; namespace?: string }
export interface Kc { clusters: KCluster[]; users: KUser[]; contexts: KContext[]; current: string }
interface KcExt { kcEnv?: string; inKc?: boolean }
const kx = (st: SimState) => sec(st) as unknown as KcExt
const expand = (p: string) => p.replace(/^~\//, '/root/').replace(/^\$HOME\//, '/root/')

// ---------- Lesen / Schreiben ----------
export function parseKc(text: string): Kc | string {
  let y: Record<string, unknown>; try { y = asMap(parseYaml(text)) } catch (e) { return `error: error loading config file: ${(e as Error).message}` }
  const g = (m: Record<string, unknown>, k: string) => str(m[k] as never)
  const clusters = asList(y.clusters as never).map(c => { const o = asMap(c as never); const cl = asMap(o.cluster as never); return { name: g(o, 'name') ?? '', server: g(cl, 'server') ?? '', ca: g(cl, 'certificate-authority'), caData: g(cl, 'certificate-authority-data'), insecure: cl['insecure-skip-tls-verify'] === true || g(cl, 'insecure-skip-tls-verify') === 'true' } })
  const users = asList(y.users as never).map(c => { const o = asMap(c as never); const u = asMap(o.user as never); return { name: g(o, 'name') ?? '', cert: g(u, 'client-certificate'), key: g(u, 'client-key'), certData: g(u, 'client-certificate-data'), keyData: g(u, 'client-key-data'), token: g(u, 'token') } })
  const contexts = asList(y.contexts as never).map(c => { const o = asMap(c as never); const x = asMap(o.context as never); return { name: g(o, 'name') ?? '', cluster: g(x, 'cluster') ?? '', user: g(x, 'user') ?? '', namespace: g(x, 'namespace') } })
  return { clusters, users, contexts, current: g(y, 'current-context') ?? '' }
}
export function serializeKc(kc: Kc, redact = false): string {
  const L: string[] = ['apiVersion: v1', 'clusters:']
  if (!kc.clusters.length) L[1] = 'clusters: null'
  for (const c of kc.clusters) { L.push('- cluster:'); if (c.ca) L.push(`    certificate-authority: ${c.ca}`); if (c.caData) L.push(`    certificate-authority-data: ${redact ? 'DATA+OMITTED' : c.caData}`); if (c.insecure) L.push('    insecure-skip-tls-verify: true'); L.push(`    server: ${c.server}`, `  name: ${c.name}`) }
  L.push(kc.contexts.length ? 'contexts:' : 'contexts: null')
  for (const c of kc.contexts) { L.push('- context:', `    cluster: ${c.cluster}`); if (c.namespace) L.push(`    namespace: ${c.namespace}`); L.push(`    user: ${c.user}`, `  name: ${c.name}`) }
  L.push(`current-context: ${kc.current ? kc.current : '""'}`, 'kind: Config', 'preferences: {}', kc.users.length ? 'users:' : 'users: null')
  for (const u of kc.users) { L.push(`- name: ${u.name}`, '  user:'); if (u.cert) L.push(`    client-certificate: ${u.cert}`); if (u.certData) L.push(`    client-certificate-data: ${redact ? 'REDACTED' : u.certData}`); if (u.key) L.push(`    client-key: ${u.key}`); if (u.keyData) L.push(`    client-key-data: ${redact ? 'REDACTED' : u.keyData}`); if (u.token) L.push(`    token: ${redact ? 'REDACTED' : u.token}`); if (!u.cert && !u.certData && !u.key && !u.keyData && !u.token) L[L.length - 1] = '  user: {}' }
  return L.join('\n')
}
/** Die Standard-kubeconfig des kubeadm-Clusters (admin.conf): Admin-Zertifikat der Cluster-CA, eingebettet. */
function defaultKc(st: SimState): Kc {
  const cp = cpNode(st).name; const fs = nodeFs(st, cp)
  const ca = fromPem(fs[`${PKI_DIR}/ca.crt`] ?? '') as CertObj | undefined
  const k = newKey(st, 2048)
  const nb = BASE_MS - 42 * DAY; const days = ensureSec(st).ovr?.days?.['admin.conf'] ?? 365
  const cert = makeCert(st, { subject: [['O', 'kubeadm:cluster-admins'], ['CN', 'kubernetes-admin']], issuer: ca?.subject, keyId: k.id, issuerKeyId: ca?.keyId, nb, na: nb + days * DAY, usage: ['TLS Web Client Authentication'], v3: true })
  return { clusters: [{ name: 'kubernetes', server: `https://${CLUSTER_IP}:6443`, caData: b64enc(fs[`${PKI_DIR}/ca.crt`] ?? '') }], users: [{ name: 'kubernetes-admin', certData: b64enc(toPem(cert)), keyData: b64enc(toPem(k)) }], contexts: [{ name: 'kubernetes-admin@kubernetes', cluster: 'kubernetes', user: 'kubernetes-admin', namespace: st.ctxNs !== 'default' ? st.ctxNs : undefined }], current: 'kubernetes-admin@kubernetes' }
}
const load = (st: SimState, path: string): Kc | string | null => {
  if (path === DEFAULT_KC && !st.files[path]) { st.files[path] = { text: serializeKc(defaultKc(st)), kind: 'Object' } }
  const f = st.files[path]; if (!f) return null
  return parseKc(f.text)
}
const save = (st: SimState, path: string, kc: Kc) => { st.files[path] = { text: serializeKc(kc), kind: 'Object' } }

// ---------- kubectl config ----------
const flagOf = (args: string[], name: string): string | undefined => { for (let i = 0; i < args.length; i++) { if (args[i] === `--${name}`) return args[i + 1]; if (args[i].startsWith(`--${name}=`)) return args[i].slice(name.length + 3) } return undefined }
function embed(st: SimState, p: string, what: string): string | Result { const t = readFile(st, expand(p), cpNode(st).name); if (t === undefined) return { out: `error: error reading ${what} ${p}: open ${p}: no such file or directory`, err: true }; return b64enc(t) }
function configCmd(st: SimState, sub: string, a: string[], path: string, h: Hooks): Result {
  let loaded = load(st, path)
  if (typeof loaded === 'string') return { out: loaded, err: true }
  const kc: Kc = loaded ?? { clusters: [], users: [], contexts: [], current: '' }
  const pos = a.filter(x => !x.startsWith('-')); const name = pos[0]
  const emb = flagOf(a, 'embed-certs') === 'true' || a.includes('--embed-certs')
  const needName = () => (name ? null : ({ out: `error: Verwendung: kubectl config ${sub} NAME [flags]`, err: true } as Result))
  switch (sub) {
    case 'view': {
      if (!loaded && path !== DEFAULT_KC) return { out: `error: error loading config file "${path}": open ${path}: no such file or directory`, err: true }
      const o = flagOf(a, 'output') ?? (a.indexOf('-o') >= 0 ? a[a.indexOf('-o') + 1] : '') ?? ''
      let v = kc
      if (a.includes('--minify')) { const cx = kc.contexts.find(c => c.name === kc.current); v = cx ? { clusters: kc.clusters.filter(c => c.name === cx.cluster), users: kc.users.filter(u => u.name === cx.user), contexts: [cx], current: kc.current } : { ...kc, clusters: [], users: [], contexts: [] } }
      const jp = /\{([^}]*)\}/.exec(o)?.[1]
      if (jp === '.current-context') return { out: kc.current }
      if (jp === '.contexts[*].name') return { out: kc.contexts.map(c => c.name).join(' ') }
      if (jp === '.clusters[0].cluster.server') return { out: v.clusters[0]?.server ?? '' }
      return { out: serializeKc(v, !a.includes('--raw')) }
    }
    case 'current-context': return kc.current ? { out: kc.current } : { out: 'error: current-context is not set', err: true }
    case 'get-contexts': {
      const list = name ? kc.contexts.filter(c => c.name === name) : kc.contexts
      return { out: h.table([['CURRENT', 'NAME', 'CLUSTER', 'AUTHINFO', 'NAMESPACE'], ...list.map(c => [c.name === kc.current ? '*' : '', c.name, c.cluster, c.user, c.namespace ?? ''])]) }
    }
    case 'get-clusters': return { out: ['NAME', ...kc.clusters.map(c => c.name)].join('\n') }
    case 'get-users': return { out: ['NAME', ...kc.users.map(c => c.name)].join('\n') }
    case 'use-context': { const e = needName(); if (e) return e; if (!kc.contexts.some(c => c.name === name)) return { out: `error: no context exists with the name: "${name}"`, err: true }; kc.current = name!; save(st, path, kc); syncNs(st, kc, path); return { out: `Switched to context "${name}".` } }
    case 'set-cluster': {
      const e = needName(); if (e) return e
      let c = kc.clusters.find(x => x.name === name); const isNew = !c; if (!c) { c = { name: name!, server: '' }; kc.clusters.push(c) }
      const srv = flagOf(a, 'server'); if (srv) c.server = srv; else if (isNew) { return { out: 'error: --server fehlt: ein neuer Cluster braucht eine API-Server-Adresse (--server=https://HOST:6443)', err: true } }
      const ca = flagOf(a, 'certificate-authority'); if (ca) { if (emb) { const d = embed(st, ca, 'certificate-authority'); if (typeof d !== 'string') return d; c.caData = d; c.ca = undefined } else { c.ca = ca.startsWith('/') ? ca : `/root/${ca}`; c.caData = undefined } }
      if (flagOf(a, 'insecure-skip-tls-verify') === 'true' || a.includes('--insecure-skip-tls-verify')) { c.insecure = true; c.ca = undefined; c.caData = undefined }
      save(st, path, kc); return { out: `Cluster "${name}" set.` }
    }
    case 'set-credentials': {
      const e = needName(); if (e) return e
      let u = kc.users.find(x => x.name === name); if (!u) { u = { name: name! }; kc.users.push(u) }
      const cc = flagOf(a, 'client-certificate'); const ck = flagOf(a, 'client-key'); const tk = flagOf(a, 'token')
      if (tk) { if (cc || ck) return { out: 'error: you cannot specify more than one authentication method at the same time: --token, --client-certificate/--client-key', err: true }; u.token = tk }
      if (cc) { if (emb) { const d = embed(st, cc, 'client-certificate'); if (typeof d !== 'string') return d; u.certData = d; u.cert = undefined } else { u.cert = cc.startsWith('/') ? cc : `/root/${cc}`; u.certData = undefined } }
      if (ck) { if (emb) { const d = embed(st, ck, 'client-key'); if (typeof d !== 'string') return d; u.keyData = d; u.key = undefined } else { u.key = ck.startsWith('/') ? ck : `/root/${ck}`; u.keyData = undefined } }
      save(st, path, kc); return { out: `User "${name}" set.` }
    }
    case 'set-context': {
      const cur = a.includes('--current'); const nm = cur ? kc.current : name
      if (!nm) return { out: cur ? 'error: current-context is not set' : `error: Verwendung: kubectl config set-context NAME [--cluster=…] [--user=…] [--namespace=…]`, err: true }
      let c = kc.contexts.find(x => x.name === nm); const isNew = !c
      if (!c) { if (cur) return { out: `error: no context exists with the name: "${nm}"`, err: true }; c = { name: nm, cluster: '', user: '' }; kc.contexts.push(c) }
      const cl = flagOf(a, 'cluster'); const us = flagOf(a, 'user'); const ns = flagOf(a, 'namespace')
      if (cl) c.cluster = cl; if (us) c.user = us; if (ns !== undefined) c.namespace = ns || undefined
      save(st, path, kc); syncNs(st, kc, path); return { out: `Context "${nm}" ${isNew ? 'created' : 'modified'}.` }
    }
    case 'delete-context': { const e = needName(); if (e) return e; const i = kc.contexts.findIndex(c => c.name === name); if (i < 0) return { out: `error: cannot delete context ${name}, not in ${path}`, err: true }; kc.contexts.splice(i, 1); if (kc.current === name) kc.current = ''; save(st, path, kc); return { out: `deleted context ${name} from ${path}` } }
    case 'delete-cluster': { const e = needName(); if (e) return e; const i = kc.clusters.findIndex(c => c.name === name); if (i < 0) return { out: `error: cannot delete cluster ${name}, not in ${path}`, err: true }; kc.clusters.splice(i, 1); save(st, path, kc); return { out: `deleted cluster ${name} from ${path}` } }
    case 'delete-user': { const e = needName(); if (e) return e; const i = kc.users.findIndex(c => c.name === name); if (i < 0) return { out: `error: cannot delete user ${name}, not in ${path}`, err: true }; kc.users.splice(i, 1); save(st, path, kc); return { out: `deleted user ${name} from ${path}` } }
    case 'rename-context': { const c = kc.contexts.find(x => x.name === pos[0]); if (!c || !pos[1]) return { out: `error: cannot rename the context "${pos[0] ?? ''}", it's not in ${path}`, err: true }; if (kc.contexts.some(x => x.name === pos[1])) return { out: `error: cannot rename the context "${pos[0]}", the context "${pos[1]}" already exists in ${path}`, err: true }; if (kc.current === c.name) kc.current = pos[1]; c.name = pos[1]; save(st, path, kc); return { out: `Context "${pos[0]}" renamed to "${pos[1]}".` } }
  }
  return { out: `Der config-Befehl „${sub}“ ist im Labor nicht verfügbar (verfügbar: view, current-context, get-contexts, get-clusters, get-users, use-context, set-cluster, set-credentials, set-context, delete-context/-cluster/-user, rename-context).`, err: true }
}
function syncNs(st: SimState, kc: Kc, path: string) { if (path === DEFAULT_KC) st.ctxNs = kc.contexts.find(c => c.name === kc.current)?.namespace ?? 'default' }

// ---------- Anmeldung von kubectl ----------
const readCred = (st: SimState, path?: string, data?: string): string | undefined => { if (data) { try { return b64dec(data) } catch { return undefined } } if (path) return readFile(st, expand(path), cpNode(st).name); return undefined }
const fmtT = (ms: number) => new Date(ms).toISOString().replace('.000', '').replace('T', ' ').replace('Z', ' +0000 UTC')
function connect(st: SimState, kc: Kc, ctxName: string): { res?: Result; id?: Ident; ns?: string } {
  const cx = kc.contexts.find(c => c.name === ctxName)
  if (!cx) return { res: { out: `error: context "${ctxName}" does not exist`, err: true } }
  const cl = kc.clusters.find(c => c.name === cx.cluster); const us = kc.users.find(u => u.name === cx.user)
  if (!cl) return { res: { out: `error: cluster "${cx.cluster}" does not exist (Kontext "${cx.name}")`, err: true } }
  const ns = cx.namespace ?? 'default'
  const m = /^(https?):\/\/([^/:]+)(?::(\d+))?\/?$/.exec(cl.server)
  if (!m) return { res: { out: `error: Die Server-Adresse "${cl.server}" ist ungültig – erwartet wird SCHEMA://HOST:PORT (z. B. https://${CLUSTER_IP}:6443). (Meldung sinngemäß)`, err: true } }
  const host = m[2]; const port = Number(m[3] ?? (m[1] === 'https' ? 443 : 80))
  const known = API_HOSTS(st).includes(host)
  if (!known) return { res: { out: /^\d+\.\d+\.\d+\.\d+$/.test(host) ? `Unable to connect to the server: dial tcp ${host}:${port}: i/o timeout` : `Unable to connect to the server: dial tcp: lookup ${host} on 10.96.0.10:53: no such host`, err: true } }
  const rt = apiRt(st)
  const viaSvc = host !== 'localhost' && host !== '127.0.0.1' && host !== CLUSTER_IP && host !== cpNode(st).name && host !== cpNode(st).ip
  if (!(port === rt.cfg.port || (viaSvc && port === 443))) return { res: { out: `Unable to connect to the server: dial tcp ${host}:${port}: connect: connection refused`, err: true } }
  const g = apiGate(st); if (g) return { res: g }
  if (m[1] === 'http') return { res: { out: 'Unable to connect to the server: net/http: HTTP/1.x transport connection broken: malformed HTTP response "\\x15\\x03\\x01\\x00\\x02\\x02"', err: true } }
  // --- Serverzertifikat prüfen ---
  const served = servedCert(st)
  if (!cl.insecure) {
    const caTxt = readCred(st, cl.ca, cl.caData); const ca = caTxt ? fromPem(caTxt) : undefined
    if (cl.ca && caTxt === undefined) return { res: { out: `error: unable to read certificate-authority ${cl.ca} for ${cl.name} due to open ${cl.ca}: no such file or directory`, err: true } }
    if (!served) return { res: { out: 'Unable to connect to the server: EOF', err: true } }
    const v = verifyCert(served, ca?.t === 'cert' ? ca : undefined, nowMs(st), host, true)
    if (v) {
      let why = ''
      if (v.code === 18 || v.code === 20) why = 'x509: certificate signed by unknown authority' + (ca?.t === 'cert' && cnOf(ca.subject) === cnOf(served.issuer) ? ' (possibly because of "crypto/rsa: verification error" while trying to verify candidate authority certificate "' + cnOf(ca.subject) + '")' : '')
      else if (v.code === 10 || v.code === 9) why = `x509: certificate has expired or is not yet valid: current time ${fmtT(nowMs(st))} is ${v.code === 10 ? 'after ' + fmtT(served.na) : 'before ' + fmtT(served.nb)}`
      else if (v.code === 62) { const isIp = /^\d+\.\d+\.\d+\.\d+$/.test(host); const names = served.san.map(s => s.replace(/^(IP Address|DNS):/, '')); why = !served.san.length ? `x509: certificate relies on legacy Common Name field, use SANs instead` : isIp && !served.san.some(s => s.startsWith('IP Address:')) ? `x509: cannot validate certificate for ${host} because it doesn't contain any IP SANs` : `x509: certificate is valid for ${names.join(', ')}, not ${host}` }
      else why = `x509: ${v.msg}`
      return { res: { out: `Unable to connect to the server: tls: failed to verify certificate: ${why}`, err: true } }
    }
  }
  // --- Clientidentität ---
  if (us?.token) { const id = tokenUser(st, us.token); if (!id) return { res: { out: 'error: You must be logged in to the server (Unauthorized)', err: true } }; return { id, ns } }
  const ctxt = us ? readCred(st, us.cert, us.certData) : undefined; const ktxt = us ? readCred(st, us.key, us.keyData) : undefined
  if (us && (us.cert || us.certData)) {
    if (ctxt === undefined) return { res: { out: `error: unable to read client-cert ${us.cert} for ${us.name} due to open ${us.cert}: no such file or directory`, err: true } }
    if (ktxt === undefined) return { res: { out: `error: unable to read client-key ${us.key ?? ''} for ${us.name} due to open ${us.key ?? ''}: no such file or directory`, err: true } }
    const c = fromPem(ctxt); const k = fromPem(ktxt)
    if (!c || c.t !== 'cert' || !k || k.t !== 'key') return { res: { out: 'error: tls: failed to find any PEM data in certificate input', err: true } }
    if (k.id !== c.keyId) return { res: { out: 'error: tls: private key does not match public key', err: true } }
    const ca = fromPem(containerFile(st, flagsOf(rt.man), rt.cfg.clientCa) ?? '') as CertObj | undefined
    const cv = verifyCert(c, ca, nowMs(st))
    if (cv) return { res: { out: `Unable to connect to the server: remote error: tls: ${cv.code === 10 || cv.code === 9 ? 'bad certificate' : 'unknown certificate authority'}`, err: true } }
    return { id: certIdent(c), ns }
  }
  if (!rt.cfg.anonymous) return { res: { out: 'error: You must be logged in to the server (Unauthorized)', err: true } }
  return { id: { user: 'system:anonymous', groups: ['system:unauthenticated'], kind: 'anonymous' }, ns }
}

/** Haupteinstieg: Wird vor dem normalen kubectl aufgerufen. */
export function kubeconfigCmd(st: SimState, line: string, args: string[], rerun: (l: string) => Result, h: Hooks): Result | null {
  const x = kx(st)
  if (args[0] === 'export' && /^KUBECONFIG=/.test(args[1] ?? '')) { x.kcEnv = expand(args[1].slice(11)); return { out: '' } }
  if (args[0] === 'unset' && args[1] === 'KUBECONFIG') { x.kcEnv = undefined; return { out: '' } }
  if (args[0] === 'cat' && args[1] && expand(args[1]) === DEFAULT_KC && !st.host) { load(st, DEFAULT_KC) }
  let a = args; let envPath: string | undefined
  while (a[0] && /^[A-Z_]+=/.test(a[0])) { if (a[0].startsWith('KUBECONFIG=')) envPath = expand(a[0].slice(11)); a = a.slice(1) }
  if (a[0] !== 'kubectl' || x.inKc) return null
  if (st.host && st.nodes.find(n => n.name === st.host)?.role !== 'control-plane') return null
  const kcFlag = flagOf(a, 'kubeconfig'); const ctxFlag = flagOf(a, 'context')
  const path = expand(kcFlag ?? envPath ?? x.kcEnv ?? DEFAULT_KC)
  const clean = a.filter((t, i) => !/^--(kubeconfig|context)(=|$)/.test(t) && !(i > 0 && /^--(kubeconfig|context)$/.test(a[i - 1])))
  if (clean[1] === 'config') return configCmd(st, clean[2] ?? '', clean.slice(3), path, h)
  if (clean[1] === 'version' && clean.includes('--client')) return null
  if (clean[1] === 'auth' || clean[1] === 'api-resources') return null
  if (clean.some(t => t === '--token' || t.startsWith('--token='))) return null // --token überschreibt die Anmeldung der kubeconfig (secCmd)
  const kc = load(st, path)
  if (typeof kc === 'string') return { out: kc, err: true }
  if (!kc || !(ctxFlag ?? kc.current)) return { out: 'The connection to the server localhost:8080 was refused - did you specify the right host or port?', err: true }
  const c = connect(st, kc, ctxFlag ?? kc.current)
  if (c.res) return c.res
  const id = c.id!; const cleanLine = clean.map(t => (/\s/.test(t) ? `"${t}"` : t)).join(' ')
  const saved = st.ctxNs; x.inKc = true
  try {
    st.ctxNs = c.ns!
    if (can(st, id, { verb: '*', group: '*', resource: '*' })) return rerun(cleanLine)
    return kubectlAs(st, id, clean, rerun)
  } finally { st.ctxNs = saved; x.inKc = false }
}

// ---------- Ziele ----------
export function kcGoal(st: SimState, g: LabGoal): boolean | undefined {
  const gg = g as unknown as Record<string, unknown>
  switch (g.t as string) {
    case 'kc': {
      const kc = load(st, expand((gg.path as string) ?? DEFAULT_KC)); if (!kc || typeof kc === 'string') return false
      if (gg.current !== undefined && kc.current !== gg.current) return false
      const cx = gg.context as { name: string; cluster?: string; user?: string; namespace?: string } | undefined
      if (cx) { const c = kc.contexts.find(x => x.name === cx.name); if (!c) return false; if (cx.cluster !== undefined && c.cluster !== cx.cluster) return false; if (cx.user !== undefined && c.user !== cx.user) return false; if (cx.namespace !== undefined && (c.namespace ?? '') !== cx.namespace) return false }
      const cl = gg.cluster as { name: string; server?: string; ca?: boolean } | undefined
      if (cl) { const c = kc.clusters.find(x => x.name === cl.name); if (!c) return false; if (cl.server !== undefined && c.server !== cl.server) return false; if (cl.ca !== undefined && !!(c.ca || c.caData) !== cl.ca) return false }
      const us = gg.user as { name: string; cert?: boolean; token?: string; embedded?: boolean } | undefined
      if (us) { const u = kc.users.find(x => x.name === us.name); if (!u) return false; if (us.cert !== undefined && !!(u.cert || u.certData) !== us.cert) return false; if (us.token !== undefined && u.token !== us.token) return false; if (us.embedded !== undefined && !!u.certData !== us.embedded) return false }
      return true
    }
    case 'whoami': { // Identität des (aktuellen) Kontexts einer kubeconfig
      const kc = load(st, expand((gg.path as string) ?? DEFAULT_KC)); if (!kc || typeof kc === 'string') return false
      const r = connect(st, kc, (gg.context as string) ?? kc.current); return !!r.id && r.id.user === gg.user
    }
    case 'tls': { // Der laufende API-Server präsentiert ein Zertifikat, dem die Cluster-CA vertraut (für Host `host`)
      const rt = apiRt(st); if (rt.state !== 'running') return gg.ok === false
      const served = servedCert(st); const ca = fromPem(nodeFs(st, cpNode(st).name)[`${PKI_DIR}/ca.crt`] ?? '') as CertObj | undefined
      const ok = !!served && !verifyCert(served, ca?.t === 'cert' ? ca : undefined, nowMs(st), (gg.host as string) ?? CLUSTER_IP, true)
      return ok === (gg.ok !== false)
    }
    case 'csr': {
      const c = (sec(st) as unknown as { csrs?: { name: string; state: string; cert?: string; failed?: string }[] }).csrs?.find(x => x.name === gg.name)
      if (gg.absent) return !c
      if (!c) return false
      if (gg.state !== undefined && c.state !== gg.state) return false
      if (gg.issued !== undefined && !!c.cert !== gg.issued) return false
      return true
    }
  }
  return undefined
}
void dnOf
