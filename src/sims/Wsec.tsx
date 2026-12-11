// Sektor 14: Diagramme zu Registry-Zugang, SecurityContext/Capabilities und NetworkPolicies (echter Simulator).
import { useMemo, useState } from 'react'
import { newSim, run } from '../core/kubesim'
import type { LabSeed } from '../core/types'

const Pre = ({ s }: { s: string }) => <pre className="font-mono text-[11px] text-ink overflow-x-auto whitespace-pre">{s}</pre>
const Chip = ({ on, children, onClick }: { on?: boolean; children: React.ReactNode; onClick: () => void }) => (
  <button onClick={onClick} className={`btn text-[11px] ${on ? 'btn-primary' : ''}`}>{children}</button>
)
const NODES = [{ name: 'controlplane', role: 'control-plane' as const }, { name: 'node01' }]
const Yes = ({ ok, y = 'ja', n = 'nein' }: { ok: boolean; y?: string; n?: string }) => <span className={ok ? 'text-ok font-semibold' : 'text-bad font-semibold'}>{ok ? y : n}</span>
const sim = (seed: LabSeed, files: Record<string, string>) => { const st = newSim({ nodes: NODES, ...seed }); for (const [k, v] of Object.entries(files)) st.files[k] = { text: v, kind: /^kind: Pod$/m.test(v) ? 'Pod' : 'Object' }; return st }

// ---------- Registry-Zugang ----------
export type PullVariant = 'none' | 'wrongpw' | 'secret' | 'sa'
export const PULL_VARIANTS: { id: PullVariant; label: string }[] = [
  { id: 'none', label: 'ohne imagePullSecrets' }, { id: 'wrongpw', label: 'Secret mit falschem Passwort' }, { id: 'secret', label: 'Secret + imagePullSecrets im Pod' }, { id: 'sa', label: 'Secret am ServiceAccount „default“' },
]
const IMG = 'private-registry.io/apps/internal-app'
const podYaml = (withRef: boolean) => `apiVersion: v1\nkind: Pod\nmetadata:\n  name: app\nspec:\n${withRef ? '  imagePullSecrets:\n  - name: regcred\n' : ''}  containers:\n  - name: app\n    image: ${IMG}\n`
const SECRET = (pw: string) => `kubectl create secret docker-registry regcred --docker-server=private-registry.io --docker-username=ann --docker-password=${pw}`
export const pullRun = (v: PullVariant) => {
  const cmds = v === 'none' ? ['kubectl create -f pod.yaml'] : v === 'wrongpw' ? [SECRET('falsch'), 'kubectl create -f pod.yaml'] : v === 'secret' ? [SECRET('geheim'), 'kubectl create -f pod.yaml'] : [SECRET('geheim'), `kubectl patch serviceaccount default -p '{"imagePullSecrets":[{"name":"regcred"}]}'`, 'kubectl create -f pod.yaml']
  const st = sim({ wsec: { registries: [{ host: 'private-registry.io', user: 'ann', pass: 'geheim' }] } }, { 'pod.yaml': podYaml(v === 'secret' || v === 'wrongpw') })
  for (const c of cmds) run(st, c)
  run(st, 'sleep 30')
  const status = run(st, 'kubectl get pod app').out; const ev = run(st, 'kubectl describe pod app').out.split('\n').filter(l => /Failed|Pulled|BackOff/.test(l)).map(l => l.replace(/\s+/g, ' ').slice(0, 150))
  return { cmds, status, events: ev, ok: /Running/.test(status) }
}
export function ImgPull() {
  const [v, setV] = useState<PullVariant>('none')
  const r = useMemo(() => pullRun(v), [v])
  return (
    <div className="panel p-4 text-xs">
      <div className="flex flex-wrap gap-2 mb-2 items-center"><span className="label">Zugang</span>{PULL_VARIANTS.map(x => <Chip key={x.id} on={v === x.id} onClick={() => setV(x.id)}>{x.label}</Chip>)}</div>
      <div className="label">Befehle (Registry <code>private-registry.io</code>, Benutzer ann)</div><Pre s={r.cmds.map(c => '$ ' + c).join('\n')} />
      <div className="label mt-2">Ergebnis nach 30 s <Yes ok={r.ok} y="Pod läuft" n="Pod bleibt hängen" /></div><Pre s={r.status} />
      {r.events.length > 0 && <><div className="label mt-1">Events</div><Pre s={r.events.join('\n')} /></>}
      <p className="text-[11px] text-mute mt-2">Der Pod braucht <b>Zugangsdaten</b> für die private Registry: ein Secret vom Typ <code>kubernetes.io/dockerconfigjson</code>, das über <code>imagePullSecrets</code> (im Pod oder am ServiceAccount) eingebunden wird. Das Secret allein genügt nicht, und ein falsches Passwort wirkt wie gar kein Secret.</p>
    </div>
  )
}

// ---------- SecurityContext ----------
export type CtxVariant = 'default' | 'user' | 'drop' | 'add' | 'priv' | 'ro'
export const CTX_VARIANTS: { id: CtxVariant; label: string; sc: string }[] = [
  { id: 'default', label: 'Standard (kein securityContext)', sc: '' },
  { id: 'user', label: 'runAsUser: 1000', sc: '    securityContext:\n      runAsUser: 1000\n' },
  { id: 'drop', label: 'capabilities drop: [NET_RAW]', sc: '    securityContext:\n      capabilities:\n        drop: ["NET_RAW"]\n' },
  { id: 'add', label: 'capabilities add: [SYS_ADMIN]', sc: '    securityContext:\n      capabilities:\n        add: ["SYS_ADMIN"]\n' },
  { id: 'priv', label: 'privileged: true', sc: '    securityContext:\n      privileged: true\n' },
  { id: 'ro', label: 'readOnlyRootFilesystem', sc: '    securityContext:\n      readOnlyRootFilesystem: true\n      allowPrivilegeEscalation: false\n' },
]
export const ctxRun = (v: CtxVariant) => {
  const d = CTX_VARIANTS.find(x => x.id === v)!
  const yaml = `apiVersion: v1\nkind: Pod\nmetadata:\n  name: web-pod\nspec:\n  containers:\n  - name: web\n    image: ubuntu\n    command: ["sleep", "3600"]\n${d.sc}`
  const st = sim({}, { 'pod.yaml': yaml }); run(st, 'kubectl create -f pod.yaml'); run(st, 'sleep 20')
  const x = (c: string) => run(st, `kubectl exec web-pod -- ${c}`)
  const bnd = (/CapBnd:\s+(\S+)/.exec(x('grep CapBnd /proc/1/status').out) ?? [])[1] ?? '0'
  const eff = (/CapEff:\s+(\S+)/.exec(x('grep CapEff /proc/1/status').out) ?? [])[1] ?? '0'
  const names = (h: string) => x(`capsh --decode=${h}`).out.split('=')[1]?.split(',').filter(Boolean).map(s => s.replace('cap_', '')) ?? []
  const probes = [['ping -c1 1.1.1.1', 'ping (NET_RAW)'], ['chown 1000 /tmp', 'chown (CHOWN)'], ['mount -t tmpfs none /mnt', 'mount (SYS_ADMIN)'], ['touch /data.txt', 'Datei im Wurzelverzeichnis schreiben']].map(([c, l]) => ({ label: l, ok: !x(c).err }))
  return { yaml, id: x('id').out, bnd: names(bnd), eff: names(eff), probes }
}
export function SecCtx() {
  const [v, setV] = useState<CtxVariant>('default')
  const r = useMemo(() => ctxRun(v), [v])
  return (
    <div className="panel p-4 text-xs">
      <div className="flex flex-wrap gap-2 mb-2 items-center"><span className="label">Container-securityContext</span>{CTX_VARIANTS.map(x => <Chip key={x.id} on={v === x.id} onClick={() => setV(x.id)}>{x.label}</Chip>)}</div>
      <div className="label">$ kubectl exec web-pod -- id</div><Pre s={r.id} />
      <div className="label mt-1">Erlaubte Capabilities (Bounding Set, {r.bnd.length}) · tatsächlich wirksam für diesen Prozess ({r.eff.length})</div>
      <Pre s={`Bounding: ${r.bnd.join(' ') || '–'}\nEffektiv: ${r.eff.join(' ') || '– (Nicht-Root-Prozesse haben keine wirksamen Capabilities)'}`} />
      <table className="w-full mt-2 text-[11px]"><thead><tr className="text-mute text-left"><th className="py-1">Aktion</th><th>funktioniert?</th></tr></thead>
        <tbody>{r.probes.map(p => <tr key={p.label} className="border-t border-line"><td className="py-1">{p.label}</td><td><Yes ok={p.ok} /></td></tr>)}</tbody></table>
      <p className="text-[11px] text-mute mt-2">Root im Container ist nicht Root auf dem Host: Er hat nur den <b>Standard-Satz</b> von 14 Capabilities (hier gelesen aus <code>/proc/1/status</code>). Mit <code>drop</code>/<code>add</code> verengst oder erweiterst du ihn, <code>privileged</code> gibt alle. Ein Prozess mit UID ≠ 0 hat keine wirksamen Capabilities.</p>
    </div>
  )
}

// ---------- NetworkPolicy ----------
export type NetVariant = 'none' | 'db-ingress' | 'deny-all' | 'and' | 'or' | 'flannel'
export const NET_VARIANTS: { id: NetVariant; label: string }[] = [
  { id: 'none', label: 'keine Policy' }, { id: 'db-ingress', label: 'Ingress: podSelector name=api-pod, Port 3306' }, { id: 'deny-all', label: 'Default Deny (leerer podSelector)' },
  { id: 'and', label: 'namespaceSelector UND podSelector' }, { id: 'or', label: 'namespaceSelector ODER podSelector' }, { id: 'flannel', label: 'db-Policy auf flannel (ohne Durchsetzung)' },
]
const POLHEAD = 'apiVersion: networking.k8s.io/v1\nkind: NetworkPolicy\nmetadata:\n  name: p\n  namespace: prod\n'
const NP: Record<NetVariant, string> = {
  none: '',
  'db-ingress': POLHEAD + 'spec:\n  podSelector:\n    matchLabels:\n      role: db\n  policyTypes:\n  - Ingress\n  ingress:\n  - from:\n    - podSelector:\n        matchLabels:\n          name: api-pod\n    ports:\n    - protocol: TCP\n      port: 3306\n',
  'deny-all': POLHEAD + 'spec:\n  podSelector: {}\n  policyTypes:\n  - Ingress\n',
  and: POLHEAD + 'spec:\n  podSelector:\n    matchLabels:\n      role: db\n  ingress:\n  - from:\n    - namespaceSelector:\n        matchLabels:\n          team: backend\n      podSelector:\n        matchLabels:\n          name: api-pod\n',
  or: POLHEAD + 'spec:\n  podSelector:\n    matchLabels:\n      role: db\n  ingress:\n  - from:\n    - namespaceSelector:\n        matchLabels:\n          team: backend\n    - podSelector:\n        matchLabels:\n          name: api-pod\n',
  flannel: '',
}
NP.flannel = NP['db-ingress']
export const NET_SRC = [{ pod: 'api', ns: 'prod', label: 'api-pod (prod)' }, { pod: 'web', ns: 'prod', label: 'web (prod)' }, { pod: 'api-b', ns: 'ops', label: 'api-pod (Namespace ops, team=backend)' }, { pod: 'api-c', ns: 'dev', label: 'api-pod (Namespace dev)' }]
export const netRun = (v: NetVariant) => {
  const seed: LabSeed = { namespaces: ['prod', 'ops', 'dev'], barePods: [
    { name: 'db', image: 'mysql', ns: 'prod', labels: { role: 'db' } }, { name: 'api', image: 'nginx', ns: 'prod', labels: { name: 'api-pod' } }, { name: 'web', image: 'nginx', ns: 'prod', labels: { role: 'web' } },
    { name: 'api-b', image: 'nginx', ns: 'ops', labels: { name: 'api-pod' } }, { name: 'api-c', image: 'nginx', ns: 'dev', labels: { name: 'api-pod' } }], ...(v === 'flannel' ? { wsec: { cni: 'flannel' as const } } : {}) }
  const st = sim(seed, { 'np.yaml': NP[v] })
  run(st, 'sleep 20'); run(st, 'kubectl label namespace ops team=backend')
  if (NP[v]) run(st, 'kubectl apply -f np.yaml')
  const dbip = st.pods.find(p => p.name === 'db')!.ip
  const cells = NET_SRC.flatMap(s => [3306, 22].map(port => ({ src: s.label, port, ok: !run(st, `kubectl exec ${s.pod} -n ${s.ns} -- nc -zv -w 2 ${dbip} ${port}`).err })))
  return { yaml: NP[v], cells }
}
export function NetPol() {
  const [v, setV] = useState<NetVariant>('db-ingress')
  const r = useMemo(() => netRun(v), [v])
  return (
    <div className="panel p-4 text-xs">
      <div className="flex flex-wrap gap-2 mb-2 items-center"><span className="label">Policy für Pod <code>db</code> (Namespace prod)</span>{NET_VARIANTS.map(x => <Chip key={x.id} on={v === x.id} onClick={() => setV(x.id)}>{x.label}</Chip>)}</div>
      <Pre s={r.yaml ? r.yaml.split('\n').slice(4).join('\n') : '# keine NetworkPolicy – alle Pods erreichen sich'} />
      <table className="w-full mt-2 text-[11px]"><thead><tr className="text-mute text-left"><th className="py-1">Quelle → db</th><th>Port 3306</th><th>Port 22</th></tr></thead>
        <tbody>{NET_SRC.map(s => { const c = r.cells.filter(x => x.src === s.label); return <tr key={s.label} className="border-t border-line"><td className="py-1">{s.label}</td>{c.map(x => <td key={x.port}><Yes ok={x.ok} y="erreichbar" n="blockiert" /></td>)}</tr> })}</tbody></table>
      <p className="text-[11px] text-mute mt-2">Der Simulator führt <code>nc -zv</code> aus jedem Pod aus und wertet die Policy aus. Regeln wirken nur dort, wo ein Pod von einer Policy <b>ausgewählt</b> wird; mehrere Elemente unter <code>from</code> sind <b>ODER</b>, Selektoren im <b>selben</b> Element <b>UND</b>. Ohne ein Netzwerk-Plugin, das Policies durchsetzt (Calico, Cilium …), bleibt die Policy wirkungslos.</p>
    </div>
  )
}
