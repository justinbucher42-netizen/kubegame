import { useState } from 'react'
import { motion } from 'framer-motion'
import { Md } from '../ui/common'
import { evaluate, failMessage, parseTaint, taintStr, type NodeInfo, type PodSpec, type Expr } from '../core/sched'

type Variant = 'basic' | 'taints' | 'selector' | 'affinity' | 'combo'
const BASE_NODES: { name: string; cp?: boolean; labels: Record<string, string>; taints: string[]; pods: number }[] = [
  { name: 'cp-01', cp: true, labels: { 'node-role.kubernetes.io/control-plane': '' }, taints: ['node-role.kubernetes.io/control-plane:NoSchedule'], pods: 0 },
  { name: 'node-1', labels: { size: 'Large' }, taints: [], pods: 2 },
  { name: 'node-2', labels: { size: 'Medium', disk: 'ssd' }, taints: [], pods: 0 },
  { name: 'node-3', labels: { size: 'Small' }, taints: [], pods: 1 },
]
const SEL = ['keiner', 'size=Large', 'size=Medium']
const AFF = ['keine', 'size In (Large, Medium)', 'size NotIn (Small)', 'size Gt 0 (Zahl)'] as const
const AFFX: Record<string, Expr[][] | undefined> = {
  keine: undefined,
  'size In (Large, Medium)': [[{ key: 'size', op: 'In', values: ['Large', 'Medium'] }]],
  'size NotIn (Small)': [[{ key: 'size', op: 'NotIn', values: ['Small'] }]],
  'size Gt 0 (Zahl)': [[{ key: 'size', op: 'Gt', values: ['0'] }]],
}
const Chip = ({ on, children, onClick, tone }: { on: boolean; children: React.ReactNode; onClick: () => void; tone?: 'bad' }) => (
  <button onClick={onClick} className={`btn text-[11px] ${on ? (tone === 'bad' ? 'border-bad/60 text-bad' : 'btn-primary') : ''}`}>{children}</button>
)

/** Scheduler-Spielwiese: Filter- und Score-Phase für einen Pod über vier Nodes. */
export function SchedSim({ variant = 'combo' }: { variant?: string }) {
  const v = variant as Variant
  const show = (g: 'basic' | 'taints' | 'selector' | 'affinity') => v === 'combo' || v === g || (g === 'basic' && v === 'basic')
  const [scheduler, setScheduler] = useState(true)
  const [nodeName, setNodeName] = useState<string>('')
  const [tolerate, setTolerate] = useState(false)
  const [sel, setSel] = useState('keiner')
  const [aff, setAff] = useState<string>('keine')
  const [prefer, setPrefer] = useState(false)
  const [extraTaint, setExtraTaint] = useState<Record<string, boolean>>({ 'node-2': v === 'taints' || v === 'combo' })
  const [prefTaint, setPrefTaint] = useState(false)

  const nodes: NodeInfo[] = BASE_NODES.map(n => ({
    name: n.name, labels: n.labels, podCount: n.pods,
    taints: [...n.taints.map(t => parseTaint(t)!), ...(extraTaint[n.name] ? [parseTaint('app=blue:NoSchedule')!] : []), ...(prefTaint && n.name === 'node-1' ? [parseTaint('app=blue:PreferNoSchedule')!] : [])],
  }))
  const spec: PodSpec = {
    ...(nodeName && show('basic') ? { nodeName } : {}),
    ...(tolerate ? { tolerations: [{ key: 'app', operator: 'Equal' as const, value: 'blue', effect: 'NoSchedule' }] } : {}),
    ...(sel !== 'keiner' ? { nodeSelector: Object.fromEntries([sel.split('=')]) } : {}),
    ...(AFFX[aff] ? { required: AFFX[aff] } : {}),
    ...(prefer ? { preferred: [{ weight: 50, exprs: [{ key: 'disk', op: 'Exists' as const, values: [] }] }] } : {}),
  }
  const verdicts = evaluate(spec, nodes)
  const bypass = !!spec.nodeName
  const best = verdicts.filter(x => x.ok).sort((a, b) => b.score - a.score)[0]
  const chosen = bypass ? nodes.find(n => n.name === spec.nodeName)?.name : scheduler ? best?.node : undefined
  const pendingMsg = !scheduler && !bypass ? 'Pending – es läuft **kein Scheduler**, der den Pod einem Node zuweist (`nodeName` bleibt leer).' : !chosen ? (bypass ? 'Pending – der Node existiert nicht.' : `Pending – \`${failMessage(verdicts)}\``) : ''

  return (
    <div className="panel p-4">
      <div className="grid sm:grid-cols-2 gap-x-6 gap-y-3 text-xs mb-3">
        {show('basic') && <div><div className="label mb-1">Scheduler</div><div className="flex gap-1"><Chip on={scheduler} onClick={() => setScheduler(true)}>läuft</Chip><Chip on={!scheduler} tone="bad" onClick={() => setScheduler(false)}>fehlt</Chip></div></div>}
        {show('basic') && <div><div className="label mb-1">spec.nodeName im Pod</div><div className="flex flex-wrap gap-1">{['', 'node-1', 'node-3', 'cp-01'].map(n => <Chip key={n} on={nodeName === n} onClick={() => setNodeName(n)}>{n || 'nicht gesetzt'}</Chip>)}</div></div>}
        {show('taints') && <div><div className="label mb-1">Pod toleriert app=blue:NoSchedule</div><div className="flex gap-1"><Chip on={tolerate} onClick={() => setTolerate(true)}>ja</Chip><Chip on={!tolerate} onClick={() => setTolerate(false)}>nein</Chip></div></div>}
        {show('taints') && <div><div className="label mb-1">Taint auf Node (klicken zum Umschalten)</div><div className="flex flex-wrap gap-1">{['node-1', 'node-2', 'node-3'].map(n => <Chip key={n} on={!!extraTaint[n]} tone="bad" onClick={() => setExtraTaint({ ...extraTaint, [n]: !extraTaint[n] })}>{n}: app=blue:NoSchedule</Chip>)}<Chip on={prefTaint} onClick={() => setPrefTaint(!prefTaint)}>node-1: …:PreferNoSchedule</Chip></div></div>}
        {show('selector') && <div><div className="label mb-1">nodeSelector</div><div className="flex flex-wrap gap-1">{SEL.map(x => <Chip key={x} on={sel === x} onClick={() => setSel(x)}>{x}</Chip>)}</div></div>}
        {show('affinity') && <div><div className="label mb-1">required Node Affinity (matchExpressions)</div><div className="flex flex-wrap gap-1">{AFF.map(x => <Chip key={x} on={aff === x} onClick={() => setAff(x)}>{x}</Chip>)}</div></div>}
        {show('affinity') && <div><div className="label mb-1">preferred Affinity: disk Exists (Gewicht 50)</div><div className="flex gap-1"><Chip on={prefer} onClick={() => setPrefer(true)}>an</Chip><Chip on={!prefer} onClick={() => setPrefer(false)}>aus</Chip></div></div>}
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        {nodes.map((n, i) => {
          const vd = verdicts[i]; const isChosen = chosen === n.name
          return (
            <motion.div key={n.name} layout className={`rounded-xl border p-2.5 text-[11px] ${isChosen ? 'border-ok bg-ok/10 shadow-[0_0_12px_rgba(52,211,153,.25)]' : bypass && spec.nodeName === n.name ? 'border-ok/50' : vd.ok ? 'border-accent/40' : 'border-line opacity-80'}`}>
              <div className="flex justify-between items-center mb-1"><span className="mono text-[12px] font-semibold">{n.name}</span><span className={vd.ok || (bypass && spec.nodeName === n.name) ? 'text-ok' : 'text-bad'}>{isChosen ? '● gewählt' : bypass ? (spec.nodeName === n.name ? 'direkt' : 'übergangen') : vd.ok ? '✓ passt' : '✗'}</span></div>
              <div className="text-faint mb-1">{Object.entries(n.labels).filter(([k]) => !k.startsWith('node-role')).map(([k, x]) => `${k}=${x}`).join(' · ') || 'keine eigenen Labels'}</div>
              {n.taints.map(t => <div key={taintStr(t)} className="mono text-warn break-all">⚑ {taintStr(t)}</div>)}
              {!bypass && !vd.ok && <div className="text-bad mt-1">{vd.detail}</div>}
              {!bypass && vd.ok && <div className="text-dim mt-1">Score {vd.score}{vd.scoreNotes.length > 1 ? ` (${vd.scoreNotes.slice(1).join(', ')})` : ''}</div>}
              <div className="text-faint mt-1">{n.podCount} Pods</div>
            </motion.div>
          )
        })}
      </div>
      <div className={`rounded-lg border p-3 text-sm mt-3 ${chosen ? 'border-ok/50 bg-ok/10' : 'border-bad/50 bg-bad/10'}`}>
        {chosen ? <Md text={bypass ? `Der Pod trägt **nodeName: ${chosen}** – der Scheduler wird **umgangen**, das kubelet auf ${chosen} startet ihn (Taints vom Typ NoSchedule und Selektoren werden nicht geprüft).` : `Filter: nur Nodes mit ✓ bleiben übrig. Score: der höchste Wert gewinnt (hier **${chosen}**). Bei Gleichstand wählt der Scheduler zufällig.`} /> : <Md text={pendingMsg} />}
      </div>
    </div>
  )
}
