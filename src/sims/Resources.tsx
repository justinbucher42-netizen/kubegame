import { useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import { Md } from '../ui/common'

const Chip = ({ on, children, onClick, tone }: { on: boolean; children: React.ReactNode; onClick: () => void; tone?: 'bad' }) => (
  <button onClick={onClick} className={`btn text-[11px] ${on ? (tone === 'bad' ? 'border-bad/60 text-bad' : 'btn-primary') : ''}`}>{children}</button>
)
const Bar = ({ value, max, limit, req, tone }: { value: number; max: number; limit?: number; req?: number; tone: string }) => (
  <div className="relative h-5 rounded bg-black/40 border border-line overflow-hidden">
    <motion.div className={`absolute inset-y-0 left-0 ${tone}`} animate={{ width: `${Math.min(100, (Math.min(value, limit ?? value) / max) * 100)}%` }} />
    {req !== undefined && <div className="absolute inset-y-0 border-l-2 border-accent" style={{ left: `${(req / max) * 100}%` }} title="Request" />}
    {limit !== undefined && <div className="absolute inset-y-0 border-l-2 border-bad" style={{ left: `${(limit / max) * 100}%` }} title="Limit" />}
  </div>
)

/** Requests & Limits: Node-Passung (Scheduler) und Laufzeitverhalten (CPU-Throttling vs. OOM-Kill). */
export function ResourceSim() {
  const [reqCpu, setReqCpu] = useState(500); const [limCpu, setLimCpu] = useState<number | null>(1000)
  const [reqMem, setReqMem] = useState(256); const [limMem, setLimMem] = useState<number | null>(512)
  const [useCpu, setUseCpu] = useState(1500); const [useMem, setUseMem] = useState(400)
  const free = { cpu: 1000, mem: 1024 }                       // Node: Rest nach den anderen Pods (Requests)
  const fitsCpu = reqCpu <= free.cpu, fitsMem = reqMem <= free.mem
  const qos = limCpu !== null && limMem !== null && limCpu === reqCpu && limMem === reqMem ? 'Guaranteed' : reqCpu === 0 && reqMem === 0 && limCpu === null && limMem === null ? 'BestEffort' : 'Burstable'
  const throttled = limCpu !== null && useCpu > limCpu
  const oom = limMem !== null && useMem > limMem
  return (
    <div className="panel p-4 text-xs">
      <div className="grid sm:grid-cols-2 gap-x-6 gap-y-3">
        <label className="block"><span className="label">CPU-Request: {reqCpu}m</span><input type="range" min={0} max={2000} step={100} value={reqCpu} onChange={e => setReqCpu(+e.target.value)} className="w-full accent-cyan-400" /></label>
        <label className="block"><span className="label">Speicher-Request: {reqMem}Mi</span><input type="range" min={0} max={2048} step={128} value={reqMem} onChange={e => setReqMem(+e.target.value)} className="w-full accent-cyan-400" /></label>
        <div><span className="label">CPU-Limit</span><div className="flex gap-1 mt-1">{[null, 500, 1000, 2000].map(v => <Chip key={String(v)} on={limCpu === v} onClick={() => setLimCpu(v)}>{v === null ? 'keins' : `${v}m`}</Chip>)}</div></div>
        <div><span className="label">Speicher-Limit</span><div className="flex gap-1 mt-1">{[null, 256, 512, 1024].map(v => <Chip key={String(v)} on={limMem === v} onClick={() => setLimMem(v)}>{v === null ? 'keins' : `${v}Mi`}</Chip>)}</div></div>
        <label className="block"><span className="label">Tatsächlicher CPU-Bedarf der App: {useCpu}m</span><input type="range" min={100} max={3000} step={100} value={useCpu} onChange={e => setUseCpu(+e.target.value)} className="w-full accent-amber-400" /></label>
        <label className="block"><span className="label">Tatsächlicher Speicherbedarf: {useMem}Mi</span><input type="range" min={64} max={2048} step={64} value={useMem} onChange={e => setUseMem(+e.target.value)} className="w-full accent-amber-400" /></label>
      </div>
      <div className="grid sm:grid-cols-2 gap-4 mt-4">
        <div className="rounded-xl border border-line p-3">
          <div className="label mb-2">1 · Scheduler: passt der Pod auf den Node? <span className="text-faint normal-case">(frei: {free.cpu}m CPU, {free.mem}Mi)</span></div>
          <div className="mb-1 text-dim">CPU-Request {reqCpu}m</div><Bar value={reqCpu} max={2000} limit={free.cpu} tone={fitsCpu ? 'bg-ok/70' : 'bg-bad/70'} />
          <div className="mt-2 mb-1 text-dim">Speicher-Request {reqMem}Mi</div><Bar value={reqMem} max={2048} limit={free.mem} tone={fitsMem ? 'bg-ok/70' : 'bg-bad/70'} />
          <div className={`mt-2 ${fitsCpu && fitsMem ? 'text-ok' : 'text-bad'}`}>{fitsCpu && fitsMem ? '✓ Der Node hat genug freie Requests – Pod wird platziert.' : `✗ Pending: 0/1 nodes are available: 1 Insufficient ${!fitsCpu ? 'cpu' : 'memory'}.`}</div>
          <div className="text-faint mt-1">Der Scheduler rechnet nur mit <b>Requests</b> – nicht mit dem tatsächlichen Verbrauch und nicht mit Limits.</div>
        </div>
        <div className="rounded-xl border border-line p-3">
          <div className="label mb-2">2 · Laufzeit: was passiert bei Verbrauch? <span className="text-faint normal-case">(QoS: <b className="text-accent">{qos}</b>)</span></div>
          <div className="mb-1 text-dim">CPU: Bedarf {useCpu}m <span className="text-accent">| Request</span> <span className="text-bad">| Limit</span></div><Bar value={useCpu} max={3000} limit={limCpu ?? undefined} req={reqCpu || undefined} tone={throttled ? 'bg-warn/70' : 'bg-ok/70'} />
          <div className={`mt-1 ${throttled ? 'text-warn' : 'text-dim'}`}>{throttled ? `⏱ Gedrosselt (Throttling) auf ${limCpu}m – Pod läuft weiter, nur langsamer.` : 'Kein Eingriff.'}</div>
          <div className="mt-2 mb-1 text-dim">Speicher: Bedarf {useMem}Mi</div><Bar value={useMem} max={2048} limit={limMem ?? undefined} req={reqMem || undefined} tone={oom ? 'bg-bad/70' : 'bg-ok/70'} />
          <div className={`mt-1 ${oom ? 'text-bad' : 'text-dim'}`}>{oom ? '💥 OOMKilled (Exit-Code 137) – Speicher lässt sich nicht drosseln; der Container wird beendet und neu gestartet.' : 'Kein Eingriff.'}</div>
        </div>
      </div>
      <div className="mt-3 text-faint"><Md text="Merke: **CPU ist komprimierbar** (Throttling), **Speicher nicht** (Kill). QoS-Klasse: Guaranteed (Request = Limit für CPU **und** Speicher), Burstable (irgendetwas gesetzt), BestEffort (nichts gesetzt – bei Speicherdruck als Erste dran)." /></div>
    </div>
  )
}

const NODES = ['node-1', 'node-2', 'node-3']
/** DaemonSet / Static Pod: wer startet den Pod – und wo taucht er auf? */
export function NodeAgents({ variant = 'ds' }: { variant?: string }) {
  const [extra, setExtra] = useState(false); const [taint, setTaint] = useState(false); const [sel, setSel] = useState(false)
  const [manifest, setManifest] = useState(true); const [deleted, setDeleted] = useState(0)
  const nodes = [...NODES, ...(extra ? ['node-4'] : [])]
  const ssd = new Set(['node-1', 'node-3', 'node-4'])
  const dsOn = (n: string) => !(taint && n === 'node-2') && (!sel || ssd.has(n))
  if (variant === 'static') {
    return (
      <div className="panel p-4 text-xs">
        <div className="flex flex-wrap gap-2 mb-3">
          <Chip on={manifest} onClick={() => setManifest(!manifest)}>{manifest ? 'Manifest liegt in /etc/kubernetes/manifests' : 'Manifest entfernt'}</Chip>
          <button className="btn text-[11px]" onClick={() => setDeleted(deleted + 1)}>kubectl delete pod web-node-1</button>
        </div>
        <div className="grid sm:grid-cols-[1fr_auto_1fr] gap-3 items-stretch">
          <div className="rounded-xl border border-line p-3"><div className="label mb-1">API-Server (Control Plane)</div><div className="text-dim">kubectl get pods</div>
            <div className={`mono mt-1 ${manifest ? 'text-ok' : 'text-faint'}`}>{manifest ? 'web-node-1   1/1   Running   (Mirror-Pod, schreibgeschützt)' : '(kein Pod)'}</div>
            <div className="mt-2 text-faint">Scheduler &amp; Controller sind <b>nicht beteiligt</b>.</div></div>
          <div className="self-center text-accent text-center">◀ Mirror-Objekt<br />(kubelet → API)</div>
          <div className="rounded-xl border border-accent/40 p-3"><div className="label mb-1">node-1 · kubelet</div><div className="text-dim">liest alle paar Sekunden das Verzeichnis</div>
            <div className="mono mt-1">{manifest ? '📄 web.yaml → Container läuft (containerd)' : '— Verzeichnis leer → Container wird gestoppt'}</div></div>
        </div>
        {deleted > 0 && <div className="mt-3 rounded-lg border border-warn/50 bg-warn/10 p-2">`kubectl delete` hat den Mirror-Pod nur aus dem API-Server entfernt – {manifest ? 'das kubelet legt ihn sofort neu an, solange das Manifest existiert.' : 'ohne Manifest ist der Pod ohnehin weg.'}</div>}
        <div className="mt-3 text-faint"><Md text="Ändern oder löschen kannst du Static Pods nur über die **Datei auf dem Node**. Kubeadm legt so `etcd`, `kube-apiserver`, `kube-controller-manager` und `kube-scheduler` an." /></div>
      </div>
    )
  }
  return (
    <div className="panel p-4 text-xs">
      <div className="flex flex-wrap gap-2 mb-3">
        <Chip on={extra} onClick={() => setExtra(!extra)}>{extra ? 'node-4 ist beigetreten' : '+ Node hinzufügen'}</Chip>
        <Chip on={taint} tone="bad" onClick={() => setTaint(!taint)}>Taint auf node-2 (ohne Toleration)</Chip>
        <Chip on={sel} onClick={() => setSel(!sel)}>nodeSelector disk=ssd im DaemonSet</Chip>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-2">
        <div className="rounded-xl border border-line p-2.5 opacity-80"><div className="mono text-[12px] font-semibold">cp-01</div><div className="text-warn mono">⚑ control-plane:NoSchedule</div><div className="text-faint mt-1">kein Agent (nicht toleriert)</div></div>
        {nodes.map(n => (
          <motion.div layout key={n} className={`rounded-xl border p-2.5 ${dsOn(n) ? 'border-ok/60 bg-ok/5' : 'border-line opacity-80'}`}>
            <div className="mono text-[12px] font-semibold">{n}</div>
            <div className="text-faint">{ssd.has(n) ? 'disk=ssd' : 'disk=hdd'}{taint && n === 'node-2' ? ' · ⚑ taint' : ''}</div>
            <div className={`mt-1 ${dsOn(n) ? 'text-ok' : 'text-faint'}`}>{dsOn(n) ? '● agent-xxxxx' : '— kein Agent'}</div>
          </motion.div>
        ))}
      </div>
      <div className="mt-3 text-faint"><Md text="Der **DaemonSet-Controller** hält genau **einen Pod pro passendem Node**: Neue Nodes bekommen automatisch einen, entfernte verlieren ihn. Seit Kubernetes 1.12 platziert der **Standard-Scheduler** diese Pods (per Node-Affinity auf den Node-Namen) – DaemonSet-Pods werden also **nicht** am Scheduler vorbei erzeugt." /></div>
    </div>
  )
}

interface QPod { name: string; prio: number; cpu: number }
const QUEUE: QPod[] = [{ name: 'batch-job', prio: 0, cpu: 2 }, { name: 'web', prio: 1000, cpu: 2 }, { name: 'payments', prio: 1000000, cpu: 4 }]
const FREE0: Record<string, number> = { 'node-1': 2, 'node-2': 4, 'node-3': 4 }
/** Scheduling-Zyklus: Queue-Sortierung, Filter, Score, Bind – mit Profil-Optionen. */
export function SchedPipeline() {
  const [queue, setQueue] = useState<QPod[]>(QUEUE); const [free, setFree] = useState(FREE0); const [log, setLog] = useState<string[]>([])
  const [byPrio, setByPrio] = useState(true); const [strategy, setStrategy] = useState<'Least' | 'Most'>('Least'); const [last, setLast] = useState<{ pod: QPod; rows: { n: string; ok: boolean; score: number }[]; chosen?: string } | null>(null)
  const ordered = useMemo(() => (byPrio ? [...queue].sort((a, b) => b.prio - a.prio) : queue), [queue, byPrio])
  const step = () => {
    const pod = ordered[0]; if (!pod) return
    const rows = Object.entries(free).map(([n, f]) => ({ n, ok: f >= pod.cpu, score: Math.round(((strategy === 'Least' ? f - pod.cpu : -(f - pod.cpu)) / 4) * 100) }))
    const best = rows.filter(r => r.ok).sort((a, b) => b.score - a.score)[0]
    setLast({ pod, rows, chosen: best?.n })
    if (best) { setFree({ ...free, [best.n]: free[best.n] - pod.cpu }); setQueue(queue.filter(q => q !== pod)); setLog([...log, `${pod.name} → ${best.n}`]) }
    else { setQueue(queue.filter(q => q !== pod)); setLog([...log, `${pod.name} → Pending (Insufficient cpu)`]) }
  }
  const reset = () => { setQueue(QUEUE); setFree(FREE0); setLog([]); setLast(null) }
  return (
    <div className="panel p-4 text-xs">
      <div className="flex flex-wrap gap-x-6 gap-y-2 mb-3">
        <div><div className="label mb-1">Queue-Plugin</div><div className="flex gap-1"><Chip on={byPrio} onClick={() => { setByPrio(true); reset() }}>PrioritySort</Chip><Chip on={!byPrio} onClick={() => { setByPrio(false); reset() }}>nur Eingangsreihenfolge</Chip></div></div>
        <div><div className="label mb-1">Score-Strategie (NodeResourcesFit)</div><div className="flex gap-1"><Chip on={strategy === 'Least'} onClick={() => { setStrategy('Least'); reset() }}>LeastAllocated (verteilen)</Chip><Chip on={strategy === 'Most'} onClick={() => { setStrategy('Most'); reset() }}>MostAllocated (packen)</Chip></div></div>
      </div>
      <div className="grid sm:grid-cols-[1fr_1.4fr] gap-4">
        <div className="rounded-xl border border-line p-3">
          <div className="label mb-1">① Scheduling-Queue</div>
          {ordered.length ? ordered.map((q, i) => <div key={q.name} className={`flex justify-between py-0.5 ${i === 0 ? 'text-accent' : 'text-dim'}`}><span className="mono">{q.name}</span><span>Prio {q.prio} · {q.cpu} CPU</span></div>) : <div className="text-faint">(leer)</div>}
          <div className="mt-3 flex gap-2"><button className="btn btn-primary text-[11px]" onClick={step} disabled={!ordered.length}>Nächster Zyklus ▶</button><button className="btn text-[11px]" onClick={reset}>Zurücksetzen</button></div>
        </div>
        <div className="rounded-xl border border-line p-3">
          <div className="label mb-1">② Filter → ③ Score → ④ Bind {last && <span className="text-accent normal-case">· Pod {last.pod.name} ({last.pod.cpu} CPU)</span>}</div>
          <div className="grid grid-cols-3 gap-2">
            {Object.entries(free).map(([n, f]) => {
              const row = last?.rows.find(r => r.n === n)
              return <div key={n} className={`rounded-lg border p-2 ${last?.chosen === n ? 'border-ok bg-ok/10' : row && !row.ok ? 'border-bad/40 opacity-70' : 'border-line'}`}>
                <div className="mono font-semibold">{n}</div><div className="text-dim">frei: {f} CPU</div>
                {row && <div className={row.ok ? 'text-ok' : 'text-bad'}>{row.ok ? `✓ Score ${row.score}` : '✗ Insufficient cpu'}</div>}
              </div>
            })}
          </div>
          <div className="mt-2 text-faint">{last ? (last.chosen ? `Bind: ${last.pod.name} → ${last.chosen}` : `${last.pod.name} bleibt Pending.`) : 'Starte einen Zyklus: der Scheduler nimmt immer den Pod an der Spitze der Queue.'}</div>
        </div>
      </div>
      {log.length > 0 && <div className="mt-3 mono text-[11px] text-dim">{log.map((l, i) => <div key={i}>{i + 1}. {l}</div>)}</div>}
      <div className="mt-3 text-faint"><Md text="Die Reihenfolge ist entscheidend: Ohne PrioritySort kommt `batch-job` zuerst dran und belegt den großen Node, `payments` (4 CPU) findet danach vielleicht keinen Platz mehr. In echten Clustern kann der Scheduler dann niedrigere Pods **verdrängen (Preemption)** – das ist hier nicht abgebildet." /></div>
    </div>
  )
}
