// Sektor 13: Diagramme zu API-Gruppen, Autorisierungsmodi, RBAC-Geltungsbereich und ServiceAccount-Tokens (echter Simulator).
import { useMemo, useState } from 'react'
import { apiManifest } from '../core/auth'
import { replay } from './Ops'
import type { LabSeed } from '../core/types'

const Pre = ({ s }: { s: string }) => <pre className="font-mono text-[11px] text-ink overflow-x-auto whitespace-pre">{s}</pre>
const Chip = ({ on, children, onClick }: { on?: boolean; children: React.ReactNode; onClick: () => void }) => (
  <button onClick={onClick} className={`btn text-[11px] ${on ? 'btn-primary' : ''}`}>{children}</button>
)
const NODES = [{ name: 'controlplane', role: 'control-plane' as const }, { name: 'node01' }]
const Cell = ({ ok }: { ok: boolean }) => <span className={ok ? 'text-ok font-semibold' : 'text-bad font-semibold'}>{ok ? 'yes' : 'no'}</span>

// ---------- API-Gruppen (kubectl proxy + curl) ----------
export const API_PATHS = ['/version', '/api', '/api/v1', '/apis', '/apis/apps', '/apis/apps/v1', '/apis/rbac.authorization.k8s.io/v1']
export const apiGroupRun = (path: string) => {
  const cmds = ['kubectl proxy', `curl -s http://localhost:8001${path}`]
  const r = replay({ nodes: NODES }, cmds, [])
  return { cmds, out: r.outs[1] }
}
export function ApiGroups() {
  const [p, setP] = useState('/apis')
  const r = useMemo(() => apiGroupRun(p), [p])
  return (
    <div className="panel p-4 text-xs">
      <div className="flex flex-wrap gap-2 mb-2 items-center"><span className="label">Pfad</span>{API_PATHS.map(x => <Chip key={x} on={p === x} onClick={() => setP(x)}>{x}</Chip>)}</div>
      <div className="label">$ {r.cmds[0]}</div>
      <div className="label mt-1">$ {r.cmds[1]}</div>
      <Pre s={r.out.split('\n').slice(0, 18).join('\n') + (r.out.split('\n').length > 18 ? '\n…' : '')} />
      <p className="text-[11px] text-mute mt-2"><code>/api</code> = die <b>Core-Gruppe</b> (Pods, Services, Nodes … ohne Gruppenname, <code>apiVersion: v1</code>); <code>/apis/NAME</code> = <b>benannte Gruppen</b> (<code>apps/v1</code>, <code>rbac.authorization.k8s.io/v1</code> …). Der Simulator führt <code>kubectl proxy</code> und <code>curl</code> wirklich aus – der Proxy nutzt die Anmeldung der kubeconfig, deshalb kein Zertifikat.</p>
    </div>
  )
}

// ---------- RBAC: Rolle × Bindung ----------
export type Scope = 'none' | 'role-rb' | 'crole-rb' | 'crole-crb'
export const SCOPES: { id: Scope; label: string }[] = [
  { id: 'none', label: 'keine Bindung' }, { id: 'role-rb', label: 'Role + RoleBinding (dev)' }, { id: 'crole-rb', label: 'ClusterRole + RoleBinding (dev)' }, { id: 'crole-crb', label: 'ClusterRole + ClusterRoleBinding' },
]
export const CHECKS = [['list pods', 'dev'], ['list pods', 'default'], ['delete pods', 'dev'], ['list nodes', '']] as const
export const rbacRun = (s: Scope) => {
  const setup = s === 'none' ? [] : s === 'role-rb' ? ['kubectl create role pr --verb=get,list --resource=pods,nodes -n dev', 'kubectl create rolebinding b --role=pr --user=ann -n dev']
    : s === 'crole-rb' ? ['kubectl create clusterrole pr --verb=get,list --resource=pods,nodes', 'kubectl create rolebinding b --clusterrole=pr --user=ann -n dev']
    : ['kubectl create clusterrole pr --verb=get,list --resource=pods,nodes', 'kubectl create clusterrolebinding b --clusterrole=pr --user=ann']
  const qs = CHECKS.map(([q, ns]) => `kubectl auth can-i ${q} --as ann${ns ? ` -n ${ns}` : ''}`)
  const r = replay({ nodes: NODES, namespaces: ['dev'] } as LabSeed, [...setup, ...qs], [])
  return { setup, cells: CHECKS.map((c, i) => ({ q: c[0], ns: c[1], ok: r.outs[setup.length + i].trim() === 'yes' })) }
}
export function RbacScope() {
  const [s, setS] = useState<Scope>('role-rb')
  const r = useMemo(() => rbacRun(s), [s])
  return (
    <div className="panel p-4 text-xs">
      <div className="flex flex-wrap gap-2 mb-2 items-center"><span className="label">Objekte</span>{SCOPES.map(x => <Chip key={x.id} on={s === x.id} onClick={() => setS(x.id)}>{x.label}</Chip>)}</div>
      {r.setup.length > 0 && <Pre s={r.setup.join('\n')} />}
      <table className="w-full mt-2 text-[11px]"><thead><tr className="text-mute text-left"><th className="py-1">kubectl auth can-i … --as ann</th><th>Namespace</th><th>Ergebnis</th></tr></thead>
        <tbody>{r.cells.map((c, i) => <tr key={i} className="border-t border-line"><td className="py-1 font-mono">{c.q}</td><td>{c.ns || 'clusterweit'}</td><td><Cell ok={c.ok} /></td></tr>)}</tbody></table>
      <p className="text-[11px] text-mute mt-2">Die Ergebnisse stammen vom Simulator. Ein <b>RoleBinding</b> gilt nur im Namespace – auch wenn es auf eine ClusterRole zeigt. Erst das <b>ClusterRoleBinding</b> gilt überall und für clusterweite Ressourcen (Nodes). Eine <b>Role</b> kann clusterweite Ressourcen nicht wirksam vergeben.</p>
    </div>
  )
}

// ---------- Autorisierungsmodi ----------
export type Mode = 'allow' | 'rbac' | 'rbac-bound' | 'deny' | 'deny-allow' | 'abac'
export const MODES: { id: Mode; label: string; flag: string }[] = [
  { id: 'allow', label: 'kein Flag (AlwaysAllow)', flag: '' }, { id: 'rbac', label: 'Node,RBAC (ohne Bindung)', flag: '--authorization-mode=Node,RBAC' }, { id: 'rbac-bound', label: 'Node,RBAC (Rolle gebunden)', flag: '--authorization-mode=Node,RBAC' },
  { id: 'deny', label: 'AlwaysDeny', flag: '--authorization-mode=AlwaysDeny' }, { id: 'deny-allow', label: 'AlwaysDeny,AlwaysAllow', flag: '--authorization-mode=AlwaysDeny,AlwaysAllow' }, { id: 'abac', label: 'ABAC (Policy: u1 liest Pods)', flag: '--authorization-mode=ABAC' },
]
const POL = '{"apiVersion":"abac.authorization.kubernetes.io/v1beta1","kind":"Policy","spec":{"user":"u1","namespace":"*","resource":"pods","apiGroup":"*","readonly":true}}\n'
export const authzSeed = (m: Mode): LabSeed => {
  const mounts = [{ name: 'auth', mountPath: '/opt/auth', hostPath: '/opt/auth' }]
  const flag = MODES.find(x => x.id === m)!.flag
  const flags = ['--token-auth-file=/opt/auth/tokens.csv', ...(flag ? [flag] : []), ...(m === 'abac' ? ['--authorization-policy-file=/opt/auth/abac.json'] : [])]
  return { nodes: [{ name: 'controlplane', role: 'control-plane', manifests: { 'kube-apiserver.yaml': apiManifest({ remove: ['authorization-mode'], flags, mounts }) } }, { name: 'node01' }], deployments: [{ name: 'web', image: 'nginx', replicas: 2 }], files: { '/opt/auth/tokens.csv': { text: 'tok-u,u1,id1\n', kind: 'Object' }, '/opt/auth/abac.json': { text: POL, kind: 'Object' } } } as LabSeed
}
export const REQS = [['u1 liest Pods', 'kubectl --token tok-u get pods'], ['u1 liest Nodes', 'kubectl --token tok-u get nodes'], ['u1 löscht einen Pod', 'kubectl --token tok-u delete pod nope'], ['Admin liest Pods', 'kubectl get pods']] as const
export const authzRun = (m: Mode) => {
  const setup = m === 'rbac-bound' ? ['kubectl create role r --verb=get,list --resource=pods', 'kubectl create rolebinding b --role=r --user=u1'] : []
  const r = replay(authzSeed(m), [...setup, ...REQS.map(x => x[1])], [])
  return REQS.map((q, i) => { const out = r.outs[setup.length + i]; return { who: q[0], cmd: q[1], ok: !/Forbidden|Unauthorized|refused/.test(out), out } })
}
export function AuthzModes() {
  const [m, setM] = useState<Mode>('rbac')
  const r = useMemo(() => authzRun(m), [m])
  return (
    <div className="panel p-4 text-xs">
      <div className="flex flex-wrap gap-2 mb-2 items-center"><span className="label">API-Server</span>{MODES.map(x => <Chip key={x.id} on={m === x.id} onClick={() => setM(x.id)}>{x.label}</Chip>)}</div>
      <table className="w-full text-[11px]"><thead><tr className="text-mute text-left"><th className="py-1">Anfrage</th><th>erlaubt?</th><th>Antwort</th></tr></thead>
        <tbody>{r.map((c, i) => <tr key={i} className="border-t border-line align-top"><td className="py-1">{c.who}</td><td><Cell ok={c.ok} /></td><td className="font-mono text-mute">{c.out.split('\n')[0].slice(0, 90)}</td></tr>)}</tbody></table>
      <p className="text-[11px] text-mute mt-2">Die Module laufen in der Reihenfolge des Flags; <b>die erste Zustimmung beendet die Prüfung</b>. Ohne Flag gilt AlwaysAllow (nicht verwenden!). Beachte: Mit <code>AlwaysDeny</code> fällt auch <code>kubernetes-admin</code> durch – seine Rechte kommen ab 1.29 aus einem ClusterRoleBinding (RBAC); nur <code>super-admin.conf</code> (Gruppe <code>system:masters</code>) umgeht die Autorisierung.</p>
    </div>
  )
}

// ---------- ServiceAccount-Tokens ----------
export type TokKind = 'request' | 'secret'
export const saTokRun = (k: TokKind) => {
  const SECRET = 'apiVersion: v1\nkind: Secret\ntype: kubernetes.io/service-account-token\nmetadata:\n  name: bot-token\n  annotations:\n    kubernetes.io/service-account.name: bot\n'
  const setup = ['kubectl create sa bot', 'kubectl create role r --verb=list --resource=pods', 'kubectl create rolebinding b --role=r --serviceaccount=default:bot']
  const mk = k === 'request' ? ['kubectl create token bot'] : ['kubectl apply -f tok.yaml']
  const seed = { nodes: NODES, files: { 'tok.yaml': { text: SECRET, kind: 'Object' } } } as LabSeed
  const first = replay(seed, [...setup, ...mk], [])
  const token = k === 'request' ? first.outs[setup.length].trim() : ''
  const cmdAt = (tok: string) => `kubectl --token ${tok} get pods`
  const getTok = k === 'request' ? token : 'secret'
  const cmds = [...setup, ...mk, ...(k === 'secret' ? ['kubectl describe secret bot-token'] : [])]
  const probe = (wait: number) => {
    const r = replay(seed, [...cmds, ...(wait ? Array(Math.ceil(wait / 900)).fill('sleep 900') : [])], [])
    const t = k === 'request' ? r.outs[setup.length].trim() : (/token:\s+(\S+)/.exec(r.outs[setup.length + 1])?.[1] ?? '')
    const r2 = replay(seed, [...cmds, ...(wait ? Array(Math.ceil(wait / 900)).fill('sleep 900') : []), cmdAt(t)], [])
    return r2.outs[r2.outs.length - 1]
  }
  void getTok
  const cases = [{ label: 'sofort', wait: 0 }, { label: 'nach ~65 Minuten', wait: 3900 }].map(c => { const out = probe(c.wait); return { ...c, out, ok: !/Unauthorized|Forbidden/.test(out) } })
  return { cmd: mk[0], cases }
}
export function SaTokens() {
  const [k, setK] = useState<TokKind>('request')
  const r = useMemo(() => saTokRun(k), [k])
  return (
    <div className="panel p-4 text-xs">
      <div className="flex flex-wrap gap-2 mb-2 items-center"><span className="label">Tokenart</span>
        <Chip on={k === 'request'} onClick={() => setK('request')}>kubectl create token (TokenRequest, ab 1.24)</Chip>
        <Chip on={k === 'secret'} onClick={() => setK('secret')}>von Hand: Secret vom Typ service-account-token</Chip></div>
      <div className="label">Erzeugt mit</div><Pre s={r.cmd} />
      <table className="w-full mt-2 text-[11px]"><thead><tr className="text-mute text-left"><th className="py-1">Zeitpunkt</th><th>kubectl --token … get pods</th><th>Antwort</th></tr></thead>
        <tbody>{r.cases.map((c, i) => <tr key={i} className="border-t border-line align-top"><td className="py-1">{c.label}</td><td><Cell ok={c.ok} /></td><td className="font-mono text-mute">{c.out.split('\n')[0].slice(0, 80)}</td></tr>)}</tbody></table>
      <p className="text-[11px] text-mute mt-2">Der Simulator rechnet die Zeit wirklich vor (<code>sleep</code>). Ein per <b>TokenRequest</b> erzeugtes Token ist <b>zeitlich begrenzt</b> (hier Standard: 1 Stunde); das von Hand angelegte Secret-Token <b>läuft nie ab</b> – bequem, aber ein dauerhaftes Sicherheitsrisiko, solange das Secret existiert.</p>
    </div>
  )
}
