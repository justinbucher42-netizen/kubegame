// Sektor 18: Diagramme zu Cluster-Größe, HA-Control-Plane (Load Balancer, Leases) und etcd-Quorum – auf dem echten Simulator-Zustand.
import { useMemo, useState } from 'react'
import { newSim, run } from '../core/kubesim'
import { haView, sizingFor, LIMITS, quorumOf } from '../core/ha'

const Chip = ({ on, children, onClick }: { on?: boolean; children: React.ReactNode; onClick: () => void }) => (
  <button onClick={onClick} className={`btn text-[11px] ${on ? 'btn-primary' : ''}`}>{children}</button>
)
const Yes = ({ ok, y = 'ja', n = 'nein' }: { ok: boolean; y?: string; n?: string }) => <span className={ok ? 'text-ok font-semibold' : 'text-bad font-semibold'}>{ok ? y : n}</span>

// ---------- Cluster-Größe ----------
export const sizeRun = (nodes: number, podsPerNode: number) => {
  const pods = nodes * podsPerNode; const t = sizingFor(nodes)
  return { ...t, pods, nodesOk: nodes <= LIMITS.nodes, podsOk: pods <= LIMITS.pods, perNodeOk: podsPerNode <= 110 }
}
export function ClusterSize() {
  const [n, setN] = useState(8); const [ppn, setPpn] = useState(30)
  const r = sizeRun(n, ppn)
  return (
    <div className="panel p-4 text-xs">
      <div className="flex flex-wrap gap-2 mb-2 items-center"><span className="label">Worker-Nodes</span>
        {[3, 8, 50, 200, 400, 1000, 6000].map(x => <Chip key={x} on={n === x} onClick={() => setN(x)}>{x}</Chip>)}</div>
      <div className="flex flex-wrap gap-2 mb-3 items-center"><span className="label">Pods je Node</span>
        {[10, 30, 100, 150].map(x => <Chip key={x} on={ppn === x} onClick={() => setPpn(x)}>{x}</Chip>)}</div>
      <table className="w-full text-[11px]"><tbody>
        <tr className="border-t border-edge"><td className="py-1 text-mute">Empfohlener Knoten-Typ (Quelle: AWS-Beispiel)</td><td className="font-mono">{r.type} · {r.res}</td></tr>
        <tr className="border-t border-edge"><td className="py-1 text-mute">Knoten ≤ 5 000</td><td><Yes ok={r.nodesOk} /></td></tr>
        <tr className="border-t border-edge"><td className="py-1 text-mute">Pods gesamt ({r.pods.toLocaleString('de-DE')}) ≤ 150 000</td><td><Yes ok={r.podsOk} /></td></tr>
        <tr className="border-t border-edge"><td className="py-1 text-mute">Pods je Node ≤ 110 (Kubernetes-Standard; die Quelle nennt 100)</td><td><Yes ok={r.perNodeOk} /></td></tr>
      </tbody></table>
    </div>
  )
}

// ---------- HA-Control-Plane ----------
export interface HaOpts { down: string[]; lbAll: boolean }
export const haRun = (o: HaOpts) => {
  const st = newSim({ nodes: [{ name: 'cp1', role: 'control-plane' }, { name: 'cp2', role: 'control-plane' }, { name: 'cp3', role: 'control-plane' }, { name: 'w1' }],
    ha: { members: [{ name: 'cp1' }, { name: 'cp2' }, { name: 'cp3' }], lb: { name: 'lb01', backends: o.lbAll ? ['cp1', 'cp2', 'cp3'] : ['cp1'] } } })
  for (const d of o.down) { run(st, 'ssh ' + d); run(st, 'shutdown -h now') }
  for (let i = 0; i < 4; i++) run(st, 'kubectl get lease -n kube-system')
  const v = haView(st); const k = run(st, 'kubectl get nodes')
  return { ...v, kubectl: !k.err, kmsg: k.err ? k.out : 'kubectl antwortet', health: run(st, 'curl -k https://lb01:6443/healthz').out.split('\n')[0] }
}
export function HaControlPlane() {
  const [o, setO] = useState<HaOpts>({ down: [], lbAll: true })
  const r = useMemo(() => haRun(o), [o])
  const tog = (n: string) => setO({ ...o, down: o.down.includes(n) ? o.down.filter(x => x !== n) : [...o.down, n] })
  return (
    <div className="panel p-4 text-xs">
      <div className="flex flex-wrap gap-2 mb-2 items-center"><span className="label">Ausfall</span>
        {['cp1', 'cp2', 'cp3'].map(n => <Chip key={n} on={o.down.includes(n)} onClick={() => tog(n)}>{n} aus</Chip>)}
        <Chip on={!o.lbAll} onClick={() => setO({ ...o, lbAll: !o.lbAll })}>LB kennt nur cp1</Chip></div>
      <table className="w-full text-[11px]"><thead><tr className="text-mute text-left"><th>Node</th><th>API-Server</th><th>etcd</th><th>Controller-Manager</th><th>Scheduler</th></tr></thead><tbody>
        {r.members.map(m => <tr key={m.name} className="border-t border-edge"><td className="py-1 font-mono">{m.name}{!m.up ? ' (aus)' : ''}</td>
          <td><Yes ok={m.api} y="aktiv" n="–" /></td><td><Yes ok={m.etcd} y={r.leader === m.name ? 'Leader' : 'Follower'} n="–" /></td>
          <td>{r.leases.cm === m.name ? <span className="text-ok font-semibold">Leader (Lease)</span> : m.cm ? <span className="text-mute">Standby</span> : '–'}</td>
          <td>{r.leases.sch === m.name ? <span className="text-ok font-semibold">Leader (Lease)</span> : m.sch ? <span className="text-mute">Standby</span> : '–'}</td></tr>)}
      </tbody></table>
      <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1"><span className="label">Load Balancer <span className="font-mono normal-case">/healthz</span>: <span className="font-mono">{r.health}</span></span>
        <span className="label">kubectl: <Yes ok={r.kubectl} y="erreichbar" n="Fehler" /></span></div>
      {!r.kubectl && <div className="mt-1 text-mute font-mono">{r.kmsg}</div>}
    </div>
  )
}

// ---------- etcd-Quorum ----------
export const quorumRun = (total: number, failed: number) => {
  const members = Array.from({ length: total }, (_, i) => ({ name: 'etcd' + (i + 1), api: false, cm: false, sch: false }))
  const st = newSim({ nodes: [{ name: 'cp1', role: 'control-plane' }], ha: { members } })
  for (let i = 0; i < Math.min(failed, total); i++) { run(st, 'ssh etcd' + (total - i)); run(st, 'systemctl stop etcd'); run(st, 'exit') }
  const v = haView(st); st.host = undefined
  const alive = members.find((_, i) => i < total - failed)
  let put = ''; if (alive) { run(st, 'ssh ' + alive.name); const r = run(st, 'etcdctl put k v'); put = r.err ? 'Fehler: kein Quorum' : r.out; run(st, 'exit') }
  return { quorum: v.quorum, need: quorumOf(total), up: v.upCount, leader: v.leader, term: v.term, put, tolerates: total - quorumOf(total) }
}
export function RaftQuorum() {
  const [total, setTotal] = useState(3); const [failed, setFailed] = useState(1)
  const r = useMemo(() => quorumRun(total, failed), [total, failed])
  return (
    <div className="panel p-4 text-xs">
      <div className="flex flex-wrap gap-2 mb-2 items-center"><span className="label">etcd-Knoten</span>
        {[1, 2, 3, 4, 5, 7].map(x => <Chip key={x} on={total === x} onClick={() => { setTotal(x); setFailed(Math.min(failed, x)) }}>{x}</Chip>)}</div>
      <div className="flex flex-wrap gap-2 mb-3 items-center"><span className="label">ausgefallen</span>
        {Array.from({ length: total + 1 }, (_, i) => i).map(x => <Chip key={x} on={failed === x} onClick={() => setFailed(x)}>{x}</Chip>)}</div>
      <div className="flex gap-1 mb-3">{Array.from({ length: total }, (_, i) => <div key={i} className={`flex-1 h-8 rounded border text-center leading-8 font-mono ${i < total - failed ? (r.leader === 'etcd' + (i + 1) ? 'border-ok text-ok' : 'border-edge text-ink') : 'border-bad text-bad opacity-60'}`}>{i < total - failed ? (r.leader === 'etcd' + (i + 1) ? 'Leader' : 'up') : 'down'}</div>)}</div>
      <table className="w-full text-[11px]"><tbody>
        <tr className="border-t border-edge"><td className="py-1 text-mute">Quorum = ⌊{total}/2⌋ + 1</td><td className="font-mono">{r.need}</td></tr>
        <tr className="border-t border-edge"><td className="py-1 text-mute">Knoten erreichbar</td><td className="font-mono">{r.up} / {total}</td></tr>
        <tr className="border-t border-edge"><td className="py-1 text-mute">toleriert Ausfälle</td><td className="font-mono">{r.tolerates}</td></tr>
        <tr className="border-t border-edge"><td className="py-1 text-mute">Quorum vorhanden / Schreiben</td><td><Yes ok={r.quorum} y={'ja · etcdctl put → ' + r.put} n="nein – Cluster read-only/unbenutzbar" /></td></tr>
      </tbody></table>
    </div>
  )
}
