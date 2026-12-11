// Sektor 13: RBAC-Befehle (create role/binding, auth can-i, --as), ServiceAccounts (+ TokenRequest), API-Gruppen, kubectl proxy.
import type { SimState, Result } from './kubesim'
import type { LabGoal } from './types'
import type { Hooks } from './ops'
import { asMap, asList, str } from './sched'
import { b64enc } from './config'
import { sec, saList, can, kubectlAs, tokenUser, apiRt, apiGate, mapPath, listJson, forbidden, STATUS, type Ident, type Req, type Rule, type RRole, type RBinding, type SAcct } from './auth'
import { API_RESOURCES, resolveRes, discovery } from './apigroups'

interface RbacExt { proxy?: { port: number }; tokSeq?: number; satoks?: { name: string; ns: string; sa: string }[] }
const rx = (st: SimState) => sec(st) as unknown as RbacExt
const words = (line: string) => (line.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? []).map(t => t.replace(/^(["'])(.*)\1$/, '$2'))
/** Wert von `--name=x` oder `--name x`; mehrere Angaben werden gesammelt. */
const flagAll = (a: string[], name: string): string[] => { const out: string[] = []; for (let i = 0; i < a.length; i++) { if (a[i] === `--${name}`) { if (a[i + 1] !== undefined) out.push(a[i + 1]) } else if (a[i].startsWith(`--${name}=`)) out.push(a[i].slice(name.length + 3)) } return out }
const flag = (a: string[], name: string) => flagAll(a, name)[0]
const nsOf = (a: string[], st: SimState) => { const i = a.findIndex(x => x === '-n' || x === '--namespace'); return i >= 0 ? a[i + 1] : (flag(a, 'namespace') ?? st.ctxNs) }
const positional = (a: string[]) => { const out: string[] = []; const VAL = new Set(['-n', '--namespace', '-o', '--output', '--as', '--as-group', '-l', '--selector', '--token']); for (let i = 0; i < a.length; i++) { if (VAL.has(a[i])) { i++; continue } if (a[i].startsWith('-')) continue; out.push(a[i]) } return out }
const VERBS = ['get', 'list', 'watch', 'create', 'update', 'patch', 'delete', 'deletecollection', 'exec', 'proxy', 'impersonate', 'bind', 'escalate', 'approve', 'sign', 'use', '*']
const yamlList = (l: string[]) => l.map(x => `- ${x === '' ? '""' : x}`).join('\n')

// ---------- Hilfen ----------
export const idOf = (user: string, groups: string[]): Ident => {
  const m = /^system:serviceaccount:([^:]+):([^:]+)$/.exec(user)
  const base = m ? ['system:serviceaccounts', `system:serviceaccounts:${m[1]}`] : []
  return { user, groups: [...new Set([...groups, ...base, 'system:authenticated'])], kind: 'token' }
}
function toRule(verbs: string[], resources: string[], names: string[]): { rule: Rule } | { err: string } {
  const bad = verbs.find(v => !VERBS.includes(v)); void bad
  const rule: Rule = { apiGroups: [], resources: [], verbs, ...(names.length ? { resourceNames: names } : {}) }
  const groups = new Set<string>()
  for (const r of resources) {
    const [res, sub] = r.split('/'); const rr = resolveRes(res); const explicit = res.includes('.')
    if (res !== '*' && !rr) return { err: `error: the server doesn't have a resource type "${res}"` }
    groups.add(res === '*' ? '*' : rr!.group); rule.resources.push(rr ? rr.name + (sub ? '/' + sub : '') : r)
    void explicit
  }
  rule.apiGroups = [...groups]
  return { rule }
}
const roleYaml = (r: RRole, kind: string) => `apiVersion: rbac.authorization.k8s.io/v1\nkind: ${kind}\nmetadata:\n  creationTimestamp: null\n  name: ${r.name}\n${r.ns ? `  namespace: ${r.ns}\n` : ''}rules:\n${r.rules.map(x => `- apiGroups:\n${x.apiGroups.map(g => `  - ${g === '' ? '""' : g}`).join('\n')}\n  resources:\n${x.resources.map(g => `  - ${g}`).join('\n')}\n${x.resourceNames ? `  resourceNames:\n${x.resourceNames.map(g => `  - ${g}`).join('\n')}\n` : ''}  verbs:\n${x.verbs.map(g => `  - ${g}`).join('\n')}`).join('\n')}`
const bindYaml = (b: RBinding, kind: string) => `apiVersion: rbac.authorization.k8s.io/v1\nkind: ${kind}\nmetadata:\n  creationTimestamp: null\n  name: ${b.name}\n${b.ns ? `  namespace: ${b.ns}\n` : ''}roleRef:\n  apiGroup: rbac.authorization.k8s.io\n  kind: ${b.roleRef.kind}\n  name: ${b.roleRef.name}\nsubjects:\n${b.subjects.map(s => `- ${s.kind === 'ServiceAccount' ? '' : 'apiGroup: rbac.authorization.k8s.io\n  '}kind: ${s.kind}\n  name: ${s.name}${s.ns ? `\n  namespace: ${s.ns}` : ''}`).join('\n')}`
const saYaml = (s: SAcct) => `apiVersion: v1\nkind: ServiceAccount\nmetadata:\n  creationTimestamp: "2026-06-01T09:00:00Z"\n  name: ${s.name}\n  namespace: ${s.ns}`
const fmtRule = (r: Rule) => [r.resources.join(', ') || '*', r.resourceNames?.join(', ') ?? '[]', '[]', `[${r.verbs.join(' ')}]`]
const tab = (rows: string[][]) => { const w = rows[0].map((_, i) => Math.max(...rows.map(r => (r[i] ?? '').length))); return rows.map(r => r.map((c, i) => c.padEnd(w[i])).join('  ').trimEnd()).join('\n') }
const rolesDescribe = (r: RRole, kind: string) => `Name:         ${r.name}\nLabels:       <none>\nAnnotations:  <none>\n${r.ns ? `PolicyRule:\n` : 'PolicyRule:\n'}${tab([['  Resources', 'Non-Resource URLs', 'Resource Names', 'Verbs'], ...r.rules.map(x => [`  ${x.resources.join(', ')}${x.apiGroups.some(g => g && g !== '*') ? '.' + x.apiGroups.filter(g => g && g !== '*').join(',') : ''}`, '[]', x.resourceNames ? `[${x.resourceNames.join(' ')}]` : '[]', `[${x.verbs.join(' ')}]`])])}`.replace('PolicyRule:\nPolicyRule:', 'PolicyRule:') + (kind === 'x' ? '' : '')
void fmtRule

// ---------- kubectl auth can-i ----------
function canI(st: SimState, a: string[], id: Ident, ns: string): Result {
  const rt = apiRt(st); if (rt.state !== 'running') return apiGate(st) ?? { out: 'error', err: true }
  const asAdmin = id.user === 'kubernetes-admin' && !id.groups.includes('x')
  if (a.includes('--list')) {
    const s = sec(st); const rules: Rule[] = []
    for (const b of s.bindings) {
      if (b.ns !== undefined && b.ns !== ns) continue
      const all = id.groups
      if (!b.subjects.some(x => (x.kind === 'User' && x.name === id.user) || (x.kind === 'Group' && all.includes(x.name)) || (x.kind === 'ServiceAccount' && id.user === `system:serviceaccount:${x.ns ?? b.ns}:${x.name}`))) continue
      const role = s.roles.find(r => r.name === b.roleRef.name && (b.roleRef.kind === 'ClusterRole' ? r.ns === undefined : r.ns === b.ns)); if (role) rules.push(...role.rules)
    }
    const rows = [['Resources', 'Non-Resource URLs', 'Resource Names', 'Verbs'], ['selfsubjectreviews.authentication.k8s.io', '[]', '[]', '[create]'], ['selfsubjectaccessreviews.authorization.k8s.io', '[]', '[]', '[create]'], ['selfsubjectrulesreviews.authorization.k8s.io', '[]', '[]', '[create]'], ['', '[/api/*]', '[]', '[get]'], ['', '[/apis/*]', '[]', '[get]'], ['', '[/healthz]', '[]', '[get]'], ['', '[/version]', '[]', '[get]']]
    for (const r of rules) rows.push([r.resources.join(', ') + (r.apiGroups.some(g => g && g !== '*') ? '.' + r.apiGroups.filter(g => g && g !== '*').join(',') : ''), '[]', r.resourceNames ? `[${r.resourceNames.join(' ')}]` : '[]', `[${r.verbs.join(' ')}]`])
    return { out: tab(rows) }
  }
  const pos = positional(a.slice(a.indexOf('can-i') + 1))
  if (pos.length < 1) return { out: 'error: you must specify two or three arguments: verb, resource, and optional resourceName', err: true }
  const verb = pos[0]; let res = pos[1]
  if (res === undefined) return { out: 'error: you must specify two or three arguments: verb, resource, and optional resourceName', err: true }
  let name = pos[2]
  if (res.includes('/') && !res.startsWith('/') && !name && !/\/(log|status|exec|scale|portforward|proxy|eviction)$/.test(res)) { [res, name] = res.split('/') }
  let q: Req
  if (res.startsWith('/')) q = { verb, group: '', resource: '', path: res }
  else {
    const [base, sub] = res.split('/'); const rr = resolveRes(base)
    const group = base.includes('.') ? base.slice(base.indexOf('.') + 1) : rr?.group ?? ''
    const resource = rr ? rr.name + (sub ? '/' + sub : '') : base
    q = { verb, group, resource, ns: a.includes('-A') || a.includes('--all-namespaces') || (rr && !rr.ns) ? undefined : ns, name }
    if (!rr && !API_RESOURCES.some(x => x.name === base.split('.')[0])) return { out: `Warning: the server doesn't have a resource type '${base}'\nno`, err: false }
  }
  void asAdmin
  return { out: can(st, id, q) ? 'yes' : 'no' }
}

// ---------- create ----------
function createRbac(st: SimState, a: string[], line: string, kind: string, ns: string): Result {
  const s = sec(st); const name = positional(a.slice(a.indexOf(kind.toLowerCase()) + 1))[0]
  const dry = a.some(x => x.startsWith('--dry-run')); const out = flag(a, 'output') ?? (a.includes('-o') ? a[a.indexOf('-o') + 1] : undefined)
  if (!name) return { out: `error: exactly one NAME is required, got 0`, err: true }
  const cluster = kind.startsWith('Cluster'); const plural = kind.toLowerCase() + 's'; const lbl = `${kind.toLowerCase()}.rbac.authorization.k8s.io/${name}`
  if (kind === 'Role' || kind === 'ClusterRole') {
    const verbs = flagAll(a, 'verb').flatMap(x => x.split(',')); const resources = flagAll(a, 'resource').flatMap(x => x.split(',')); const names = flagAll(a, 'resource-name').flatMap(x => x.split(','))
    if (!verbs.length) return { out: 'error: at least one verb must be specified', err: true }
    if (!resources.length) return { out: 'error: at least one resource or non-resource URL must be specified', err: true }
    for (const v of verbs) if (!VERBS.includes(v)) return { out: `error: unable to create ${kind.toLowerCase()}: verb "${v}" is not valid (Beispiele: ${VERBS.slice(0, 8).join(', ')})`, err: true }
    const t = toRule(verbs, resources, names); if ('err' in t) return { out: t.err, err: true }
    const role: RRole = { name, ns: cluster ? undefined : ns, rules: [t.rule], created: st.t }
    if (dry) return { out: out === 'yaml' ? roleYaml(role, kind) : `${lbl} created (dry run)` }
    if (s.roles.some(r => r.name === name && r.ns === role.ns)) return { out: `Error from server (AlreadyExists): ${plural}.rbac.authorization.k8s.io "${name}" already exists`, err: true }
    s.roles.push(role); return { out: `${lbl} created` }
  }
  // Bindings
  const role = flag(a, 'role'); const crole = flag(a, 'clusterrole')
  if (!role && !crole) return { out: 'error: exactly one of clusterrole or role must be specified', err: true }
  if (role && crole) return { out: 'error: exactly one of clusterrole or role must be specified', err: true }
  if (cluster && role) return { out: 'error: unknown flag: --role\n(Eine ClusterRoleBinding verweist nur auf eine ClusterRole: --clusterrole)', err: true }
  const subjects = [...flagAll(a, 'user').map(n => ({ kind: 'User', name: n })), ...flagAll(a, 'group').map(n => ({ kind: 'Group', name: n })), ...flagAll(a, 'serviceaccount').map(v => { const [n1, n2] = v.split(':'); return { kind: 'ServiceAccount', name: n2, ns: n1 } })]
  for (const x of subjects) if (x.kind === 'ServiceAccount' && !x.name) return { out: 'error: serviceaccount must be in the format <namespace>:<name>', err: true }
  const b: RBinding = { name, ns: cluster ? undefined : ns, subjects, roleRef: { kind: role ? 'Role' : 'ClusterRole', name: (role ?? crole)! }, created: st.t }
  if (dry) return { out: out === 'yaml' ? bindYaml(b, kind) : `${lbl} created (dry run)` }
  if (s.bindings.some(x => x.name === name && x.ns === b.ns)) return { out: `Error from server (AlreadyExists): ${plural}.rbac.authorization.k8s.io "${name}" already exists`, err: true }
  const refExists = s.roles.some(r => r.name === b.roleRef.name && (b.roleRef.kind === 'ClusterRole' ? r.ns === undefined : r.ns === ns))
  s.bindings.push(b)
  return { out: `${lbl} created${refExists ? '' : `\n(Warnung: ${b.roleRef.kind} "${b.roleRef.name}" existiert noch nicht – die Bindung wirkt erst, wenn sie angelegt wird.)`}` }
}

// ---------- ServiceAccounts ----------
const jwt = (st: SimState, ns: string, name: string, exp: number | undefined) => {
  const x = rx(st); x.tokSeq = (x.tokSeq ?? 0) + 1
  const h = b64enc(JSON.stringify({ alg: 'RS256', kid: 'sim' })).replace(/=+$/, '')
  const p = b64enc(JSON.stringify({ iss: 'https://kubernetes.default.svc.cluster.local', sub: `system:serviceaccount:${ns}:${name}`, 'kubernetes.io': { namespace: ns, serviceaccount: { name }, jti: x.tokSeq }, ...(exp !== undefined ? { exp: 1780304400 + exp } : {}) })).replace(/=+$/, '')
  return `${h}.${p}.sig${x.tokSeq}`
}
export function saApply(st: SimState, cmd: string, doc: Record<string, unknown>, name: string, ns: string, fname: string): Result {
  const s = sec(st); s.sas ??= []; void doc
  const ex = saList(st).find(x => x.name === name && x.ns === ns)
  if (ex && cmd === 'create') return { out: `Error from server (AlreadyExists): error when creating "${fname}": serviceaccounts "${name}" already exists`, err: true }
  if (ex) return { out: `serviceaccount/${name} ${cmd === 'apply' ? 'unchanged' : 'configured'}` }
  if (!st.namespaces.includes(ns)) return { out: `Error from server (NotFound): error when creating "${fname}": namespaces "${ns}" not found`, err: true }
  s.sas.push({ name, ns, created: st.t }); return { out: `serviceaccount/${name} created` }
}
/** Secret vom Typ `kubernetes.io/service-account-token` (nach 1.24 von Hand): der Token-Controller füllt es. */
export function saSecretHook(st: SimState, doc: Record<string, unknown>, name: string, ns: string): void {
  if (str(doc.type as never) !== 'kubernetes.io/service-account-token') return
  const ann = asMap(asMap(doc.metadata as never).annotations as never); const sa = str(ann['kubernetes.io/service-account.name'] as never)
  if (!sa || !saList(st).some(x => x.name === sa && x.ns === ns)) return
  const s = sec(st); const token = jwt(st, ns, sa, undefined); s.stoks ??= {}; s.stoks[token] = { ns, name: sa, kind: 'secret' }
  rx(st).satoks ??= []; rx(st).satoks!.push({ name, ns, sa })
  const sec1 = st.secrets.find(x => x.name === name && x.ns === ns); if (sec1) { sec1.data = { ...sec1.data, token: b64enc(token), 'ca.crt': b64enc('-----BEGIN CERTIFICATE-----…'), namespace: b64enc(ns) } }
}
function saCmd(st: SimState, a: string[], kind: 'create' | 'get' | 'describe' | 'delete', h: Hooks, line: string): Result | null {
  const s = sec(st); s.sas ??= []
  const ns = nsOf(a, st); const all = a.includes('-A') || a.includes('--all-namespaces'); const out = flag(a, 'output') ?? (a.includes('-o') ? a[a.indexOf('-o') + 1] : undefined)
  const pos = positional(a.slice(2)).slice(1); const name = pos[0]
  if (kind === 'create') {
    if (!name) return { out: 'error: exactly one NAME is required, got 0', err: true }
    if (!st.namespaces.includes(ns)) return { out: `Error from server (NotFound): namespaces "${ns}" not found`, err: true }
    if (a.some(x => x.startsWith('--dry-run'))) return { out: out === 'yaml' ? `apiVersion: v1\nkind: ServiceAccount\nmetadata:\n  creationTimestamp: null\n  name: ${name}` : `serviceaccount/${name} created (dry run)` }
    if (saList(st).some(x => x.name === name && x.ns === ns)) return { out: `Error from server (AlreadyExists): serviceaccounts "${name}" already exists`, err: true }
    s.sas.push({ name, ns, created: st.t }); return { out: `serviceaccount/${name} created` }
  }
  const list = saList(st).filter(x => (all || x.ns === ns) && (!name || x.name === name))
  if (kind === 'delete') {
    if (!name) return { out: 'error: resource(s) were provided, but no name was specified', err: true }
    const i = s.sas.findIndex(x => x.name === name && x.ns === ns)
    if (i < 0) return name === 'default' && saList(st).some(x => x.name === 'default' && x.ns === ns) ? { out: `serviceaccount "default" deleted\n(Der Controller legt den ServiceAccount „default“ sofort neu an.)` } : { out: `Error from server (NotFound): serviceaccounts "${name}" not found`, err: true }
    s.sas.splice(i, 1)
    for (const [t, v] of Object.entries(s.stoks ?? {})) if (v.ns === ns && v.name === name) delete s.stoks![t]
    return { out: `serviceaccount "${name}" deleted` }
  }
  if (name && !list.length) return { out: `Error from server (NotFound): serviceaccounts "${name}" not found`, err: true }
  if (kind === 'describe') {
    return { out: list.map(x => `Name:                ${x.name}\nNamespace:           ${x.ns}\nLabels:              <none>\nAnnotations:         <none>\nImage pull secrets:  <none>\nMountable secrets:   <none>\nTokens:              ${(rx(st).satoks ?? []).filter(t => t.sa === x.name && t.ns === x.ns).map(t => t.name).join(', ') || '<none>'}\nEvents:              <none>`).join('\n\n') }
  }
  if (out === 'yaml') return { out: list.map(saYaml).join('\n---\n') }
  if (!list.length) return { out: `No resources found in ${ns} namespace.` }
  const cnt = (x: SAcct) => String((rx(st).satoks ?? []).filter(t => t.sa === x.name && t.ns === x.ns).length)
  void line
  return { out: h.table([[...(all ? ['NAMESPACE'] : []), 'NAME', 'SECRETS', 'AGE'], ...list.map(x => [...(all ? [x.ns] : []), x.name, cnt(x), h.age(st, x.created)])]) }
}
function tokenCmd(st: SimState, a: string[]): Result {
  const ns = nsOf(a, st); const name = positional(a.slice(2)).slice(1)[0]
  if (!name) return { out: 'error: exactly one NAME is required, got 0', err: true }
  const sa = saList(st).find(x => x.name === name && x.ns === ns)
  if (!sa) return { out: `Error from server (NotFound): serviceaccounts "${name}" not found`, err: true }
  const dur = flag(a, 'duration') ?? '1h'; const m = /^(\d+)(s|m|h)$/.exec(dur)
  if (!m) return { out: `error: invalid duration "${dur}": erwartet z. B. 10m, 1h`, err: true }
  const secs = Number(m[1]) * (m[2] === 'h' ? 3600 : m[2] === 'm' ? 60 : 1)
  if (secs < 600) return { out: `error: failed to create token: Token request is invalid: spec.expirationSeconds: Invalid value: ${secs}: may not specify a duration less than 10 minutes`, err: true }
  const s = sec(st); s.stoks ??= {}; const exp = st.t + secs; const t = jwt(st, ns, name, exp); s.stoks[t] = { ns, name, exp, kind: 'request' }
  return { out: t }
}

// ---------- describe / get für Rollen ----------
const KIND_OF: Record<string, string> = { role: 'Role', roles: 'Role', rolebinding: 'RoleBinding', rolebindings: 'RoleBinding', clusterrole: 'ClusterRole', clusterroles: 'ClusterRole', clusterrolebinding: 'ClusterRoleBinding', clusterrolebindings: 'ClusterRoleBinding' }
function rbacShow(st: SimState, a: string[], cmd: 'describe' | 'get', h: Hooks): Result | null {
  const kind = KIND_OF[(a[2] ?? '').toLowerCase()]; if (!kind) return null
  const s = sec(st); const cluster = kind.startsWith('Cluster'); const ns = nsOf(a, st); const name = positional(a.slice(3))[0]
  const out = flag(a, 'output') ?? (a.includes('-o') ? a[a.indexOf('-o') + 1] : undefined)
  const isB = kind.endsWith('Binding')
  const items = (isB ? s.bindings : s.roles).filter(x => (cluster ? x.ns === undefined : x.ns === ns) && (!name || x.name === name))
  if (name && !items.length) return { out: `Error from server (NotFound): ${kind.toLowerCase()}s.rbac.authorization.k8s.io "${name}" not found`, err: true }
  if (cmd === 'get' && !(out === 'yaml' || out === 'wide')) return null
  if (cmd === 'get' && out === 'wide' && isB) return { out: h.table([['NAME', 'ROLE', 'AGE', 'USERS', 'GROUPS', 'SERVICEACCOUNTS'], ...(items as RBinding[]).map(b => [b.name, `${b.roleRef.kind}/${b.roleRef.name}`, h.age(st, b.created), b.subjects.filter(x => x.kind === 'User').map(x => x.name).join(',') , b.subjects.filter(x => x.kind === 'Group').map(x => x.name).join(','), b.subjects.filter(x => x.kind === 'ServiceAccount').map(x => `${x.ns ?? b.ns}/${x.name}`).join(',')])]) }
  if (cmd === 'get' && out === 'yaml') return { out: items.map(x => isB ? bindYaml(x as RBinding, kind) : roleYaml(x as RRole, kind)).join('\n---\n') }
  if (cmd === 'get') return null
  if (!name) return { out: 'error: im Labor bitte einen Namen angeben (kubectl describe ' + kind.toLowerCase() + ' NAME)', err: true }
  const x = items[0]
  if (!isB) { const r = x as RRole; return { out: `Name:         ${r.name}\nLabels:       <none>\nAnnotations:  <none>\nPolicyRule:\n${tab([['  Resources', 'Non-Resource URLs', 'Resource Names', 'Verbs'], ['  ---------', '-----------------', '--------------', '-----'], ...r.rules.map(q => [`  ${q.resources.join(', ')}${q.apiGroups.some(g => g && g !== '*') ? '.' + q.apiGroups.filter(g => g && g !== '*').join(',') : ''}`, '[]', q.resourceNames ? `[${q.resourceNames.join(' ')}]` : '[]', `[${q.verbs.join(' ')}]`])])}` } }
  const b = x as RBinding
  return { out: `Name:         ${b.name}\nLabels:       <none>\nAnnotations:  <none>\nRole:\n  Kind:  ${b.roleRef.kind}\n  Name:  ${b.roleRef.name}\nSubjects:\n${tab([['  Kind', 'Name', 'Namespace'], ['  ----', '----', '---------'], ...b.subjects.map(q => [`  ${q.kind}`, q.name, q.ns ?? ''])])}` }
}

// ---------- api-resources / proxy ----------
function apiResources(a: string[], h: Hooks): Result {
  const ns = flag(a, 'namespaced'); const grp = flag(a, 'api-group'); const out = flag(a, 'output') ?? (a.includes('-o') ? a[a.indexOf('-o') + 1] : undefined)
  let l = API_RESOURCES.filter(x => (ns === undefined || x.ns === (ns === 'true')) && (grp === undefined || x.group === grp))
  if (!l.length) return { out: 'No resources found' }
  if (out === 'name') return { out: l.map(x => x.name + (x.group ? '.' + x.group : '')).join('\n') }
  l = [...l].sort((x, y) => x.group.localeCompare(y.group) || x.name.localeCompare(y.name)); l = [...l.filter(x => x.group === ''), ...l.filter(x => x.group !== '')]
  const wide = out === 'wide'
  return { out: h.table([['NAME', 'SHORTNAMES', 'APIVERSION', 'NAMESPACED', 'KIND', ...(wide ? ['VERBS'] : [])], ...l.map(x => [x.name, x.short, x.group ? `${x.group}/${x.version}` : x.version, String(x.ns), x.kind, ...(wide ? [`[${x.verbs.join(' ')}]`] : [])])]) }
}
function proxyCurl(st: SimState, line: string): Result | null {
  const a = words(line).slice(1); const url = a.find(x => /^(https?:\/\/)?(localhost|127\.0\.0\.1):\d+/.test(x)); if (!url) return null
  const m = /^(?:https?:\/\/)?(?:localhost|127\.0\.0\.1):(\d+)(\/[^#]*)?/.exec(url)!; const port = Number(m[1]); const full = m[2] ?? '/'
  const px = rx(st).proxy
  if (!px || px.port !== port || a.some(x => /^(-X|--request|-d|--data|--data-binary)$/.test(x))) return null
  const rt = apiRt(st); if (rt.state !== 'running') return apiGate(st)
  const admin: Ident = { user: 'kubernetes-admin', groups: ['kubeadm:cluster-admins', 'system:authenticated'], kind: 'cert' }
  const path = full.split('?')[0]; const method = (a[a.indexOf('-X') + 1] ?? 'GET').toUpperCase()
  const q = mapPath(path, a.includes('-X') ? method : 'GET', false)
  if (q.path !== undefined) { const d = discovery(q.path, 'v1.30.0'); return { out: d ?? STATUS(404, 'NotFound', 'the server could not find the requested resource') } }
  void forbidden
  if (!can(st, admin, q)) return { out: forbidden(admin, q) }
  return { out: listJson(st, q) ?? '{}' }
}

// ---------- Haupteinstieg ----------
export function rbacCmd(st: SimState, line: string, args: string[], rerun: (l: string) => Result, h: Hooks): Result | null {
  if (args[0] === 'curl') return proxyCurl(st, line)
  if (args[0] !== 'kubectl') return null
  const a = words(line); const sub = a[1]
  // Identität per --as (Impersonation) – nur für Admins (die kubectl-Sitzung ist Admin)
  const asI = a.findIndex(x => x === '--as' || x.startsWith('--as=')); const asU = asI >= 0 ? (a[asI].includes('=') ? a[asI].slice(5) : a[asI + 1]) : undefined
  const groups = flagAll(a, 'as-group')
  if (asU !== undefined && !(sub === 'auth' && a[2] === 'can-i')) {
    const g = apiGate(st); if (g) return g
    const rest = a.filter((x, j) => !(x === '--as' || x.startsWith('--as=') || (asI >= 0 && a[asI] === '--as' && j === asI + 1) || x === '--as-group' || x.startsWith('--as-group=') || (j > 0 && a[j - 1] === '--as-group')))
    return kubectlAs(st, idOf(asU, groups), rest, rerun)
  }
  if (sub === 'auth' && a[2] === 'can-i') {
    const id = asU !== undefined ? idOf(asU, groups) : { user: 'kubernetes-admin', groups: ['kubeadm:cluster-admins', 'system:authenticated'], kind: 'cert' as const }
    return canI(st, a, id, nsOf(a, st))
  }
  if (sub === 'auth') return { out: `Im Labor ist nur \`kubectl auth can-i\` verfügbar.`, err: true }
  if (sub === 'api-resources') return apiResources(a, h)
  if (sub === 'api-versions') return { out: ['admissionregistration.k8s.io/v1', 'apps/v1', 'authentication.k8s.io/v1', 'authorization.k8s.io/v1', 'autoscaling/v2', 'batch/v1', 'certificates.k8s.io/v1', 'coordination.k8s.io/v1', 'networking.k8s.io/v1', 'policy/v1', 'rbac.authorization.k8s.io/v1', 'scheduling.k8s.io/v1', 'storage.k8s.io/v1', 'v1'].join('\n') }
  if (sub === 'proxy') {
    const g = apiGate(st); if (g) return g
    const port = Number(flag(a, 'port') ?? (a.includes('-p') ? a[a.indexOf('-p') + 1] : 8001)); rx(st).proxy = { port }
    return { out: `Starting to serve on 127.0.0.1:${port}\n(Im Labor läuft der Proxy danach im Hintergrund weiter – in einem echten Terminal blockiert er, bis du Strg+C drückst.)` }
  }
  if (sub === 'create') {
    const what = (a[2] ?? '').toLowerCase()
    const ns = nsOf(a, st)
    if (KIND_OF[what] && !what.endsWith('s')) { const g = apiGate(st); if (g) return g; return createRbac(st, a, line, KIND_OF[what], ns) }
    if (what === 'serviceaccount' || what === 'sa') return saCmd(st, a, 'create', h, line)
    if (what === 'token') { const g = apiGate(st); if (g) return g; return tokenCmd(st, a) }
  }
  if (['get', 'describe', 'delete'].includes(sub)) {
    const what = (a[2] ?? '').toLowerCase()
    if (['serviceaccount', 'serviceaccounts', 'sa'].includes(what)) { const g = apiGate(st); if (g) return g; return saCmd(st, a, sub as 'get', h, line) }
    if (sub !== 'delete') { const r = rbacShow(st, a, sub as 'get', h); if (r) return r }
    if (sub === 'describe' && what === 'secret') {
      const nm = positional(a.slice(3))[0]; const ns = nsOf(a, st); const sk = (rx(st).satoks ?? []).find(x => x.name === nm && x.ns === ns)
      if (sk) { const tkn = Object.entries(sec(st).stoks ?? {}).find(([, v]) => v.name === sk.sa && v.ns === ns && v.kind === 'secret')?.[0] ?? ''; return { out: `Name:         ${nm}\nNamespace:    ${ns}\nLabels:       <none>\nAnnotations:  kubernetes.io/service-account.name: ${sk.sa}\n\nType:  kubernetes.io/service-account-token\n\nData\n====\nca.crt:     1107 bytes\nnamespace:  ${ns.length} bytes\ntoken:      ${tkn}` } }
    }
  }
  return null
}

// ---------- Ziele ----------
export function rbacGoal(st: SimState, g: LabGoal): boolean | undefined {
  const gg = g as unknown as Record<string, unknown>
  switch (g.t as string) {
    case 'sa': return saList(st).some(x => x.name === gg.name && x.ns === ((gg.ns as string) ?? 'default')) === (gg.absent !== true)
    case 'rbacobj': { const s = sec(st); const l = gg.kind === 'binding' ? s.bindings : s.roles; return l.some(x => x.name === gg.name && x.ns === (gg.cluster ? undefined : ((gg.ns as string) ?? 'default'))) === (gg.absent !== true) }
    case 'satoken': { // Es existiert ein gültiges Token des ServiceAccounts (nicht abgelaufen)
      const e = Object.entries(sec(st).stoks ?? {}).filter(([, v]) => v.name === gg.name && v.ns === ((gg.ns as string) ?? 'default'))
      return e.some(([t, v]) => (gg.kind === undefined || v.kind === gg.kind) && !!tokenUser(st, t)) 
    }
  }
  return undefined
}
