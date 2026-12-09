import { useState } from 'react'
import { motion } from 'framer-motion'

const Chip = ({ on, children, onClick, tone }: { on: boolean; children: React.ReactNode; onClick: () => void; tone?: 'bad' }) => (
  <button onClick={onClick} className={`btn text-[11px] ${on ? (tone === 'bad' ? 'border-bad/60 text-bad' : 'btn-primary') : ''}`}>{children}</button>
)
const Box = ({ title, sub, tone = 'idle' }: { title: string; sub?: string; tone?: 'ok' | 'bad' | 'idle' | 'warn' }) => (
  <div className={`rounded-lg border px-2.5 py-2 text-center min-w-[6rem] ${tone === 'ok' ? 'border-ok/60 bg-ok/10' : tone === 'bad' ? 'border-bad/60 bg-bad/10' : tone === 'warn' ? 'border-warn/60 bg-warn/10' : 'border-line bg-black/30'}`}>
    <div className="font-mono text-[11px] text-ink">{title}</div>{sub && <div className="text-[10px] text-dim mt-0.5">{sub}</div>}
  </div>
)
const Arrow = ({ on, bad }: { on: boolean; bad?: boolean }) => (
  <div className="relative w-5 h-0.5 self-center bg-line shrink-0 hidden sm:block">
    {on && <motion.span className={`absolute -top-[3px] w-2 h-2 rounded-full ${bad ? 'bg-bad' : 'bg-accent'}`} animate={{ left: ['0%', '85%'] }} transition={{ repeat: Infinity, duration: 1.2, ease: 'linear' }} />}
  </div>
)

/** Metrics-Pipeline: cAdvisor → kubelet → Metrics Server → kubectl top. */
export function MetricsPipeline() {
  const [installed, setInstalled] = useState(false)
  const [tlsOk, setTlsOk] = useState(true)
  const [minutes, setMinutes] = useState(0)
  const ready = installed && tlsOk
  const out = !installed ? 'error: Metrics API not available' : !tlsOk ? 'error: Metrics API not available   (Pod metrics-server: 0/1 – x509: cannot validate certificate)' : 'NAME        CPU(cores)   MEMORY(bytes)\nweb-7d9c    12m          34Mi\nweb-4f2a    9m           31Mi'
  return (
    <div className="panel p-4 text-xs">
      <div className="flex flex-wrap gap-2 mb-3">
        <Chip on={installed} onClick={() => setInstalled(v => !v)}>{installed ? '✓ metrics-server installiert' : 'metrics-server installieren'}</Chip>
        <Chip on={!tlsOk} tone="bad" onClick={() => setTlsOk(v => !v)}>{tlsOk ? 'kubelet-Zertifikate gültig' : 'kubelet-Zertifikate ohne IP-SAN (minikube/kind)'}</Chip>
        <Chip on={minutes > 0} onClick={() => setMinutes(m => (m + 30) % 90)}>⏱ +30 min ({minutes} min)</Chip>
      </div>
      <div className="flex flex-wrap items-stretch gap-1.5 justify-center">
        <Box title="Container" sub="verbrauchen CPU/RAM" />
        <Arrow on />
        <Box title="cAdvisor" sub="im kubelet (liest cgroups)" tone="ok" />
        <Arrow on />
        <Box title="kubelet-API" sub="/metrics/resource" tone={tlsOk ? 'ok' : 'bad'} />
        <Arrow on={installed} bad={!tlsOk} />
        <Box title="Metrics Server" sub={installed ? (tlsOk ? 'nur im Speicher · ~15 s' : 'Scrape schlägt fehl') : 'nicht vorhanden'} tone={!installed ? 'idle' : tlsOk ? 'ok' : 'bad'} />
        <Arrow on={ready} />
        <Box title="metrics.k8s.io" sub="API-Aggregation" tone={ready ? 'ok' : 'idle'} />
        <Arrow on={ready} />
        <Box title="kubectl top / HPA" sub="aktueller Wert" tone={ready ? 'ok' : 'idle'} />
      </div>
      <pre className={`mt-3 rounded-lg border p-2.5 font-mono text-[11px] whitespace-pre-wrap ${ready ? 'border-ok/40' : 'border-bad/40 text-bad'}`}>$ kubectl top pod{'\n'}{out}</pre>
      <p className="mt-2 text-dim">{ready ? (minutes > 0 ? `Nach ${minutes} min zeigt \`kubectl top\` weiterhin nur den **aktuellen** Wert – der Metrics Server speichert keine Historie. Für Verläufe braucht man ein Monitoring-System (Prometheus, Dynatrace …).` : 'Der Metrics Server sammelt Werte von allen kubelets, aggregiert sie und hält sie im Speicher.') : installed ? 'Der Scrape der kubelets scheitert an den Zertifikaten – typischer Fehler in minikube/kind-Setups. Abhilfe in Testumgebungen: `--kubelet-insecure-tls` (nie in Produktion!).' : 'Ohne Metrics Server gibt es keine Metrics API – `kubectl top` und der HorizontalPodAutoscaler haben nichts zum Lesen.'}</p>
    </div>
  )
}

/** Logs: Pfad der Log-Zeilen und Wirkung der kubectl-logs-Flags bei 1 oder 2 Containern. */
export function LogPaths() {
  const [multi, setMulti] = useState(true)
  const [c, setC] = useState<'' | 'event-simulation' | 'image-processor' | 'wrong'>('')
  const [all, setAll] = useState(false)
  const [prev, setPrev] = useState(false)
  const cmd = `kubectl logs${prev ? ' --previous' : ''} event-simulation-pod${all ? ' --all-containers' : c ? ` -c ${c === 'wrong' ? 'test-image-processor' : c}` : ''}`
  let res: { text: string; bad?: boolean }
  if (c === 'wrong' && !all) res = { text: 'Error from server (BadRequest): container test-image-processor is not valid for pod event-simulation-pod', bad: true }
  else if (prev) res = { text: 'Error from server (BadRequest): previous terminated container "event-simulation" in pod "event-simulation-pod" not found\n(--previous zeigt nur Logs eines bereits beendeten Containers – nach einem Neustart.)', bad: true }
  else if (all && multi) res = { text: '[event-simulation]  INFO event received id=1001\n[image-processor]   INFO processing image img-0042.png' }
  else if (multi && !c) res = { text: 'Defaulted container "event-simulation" out of: event-simulation, image-processor\nINFO event received id=1001 type=click   (nur der erste Container!)' }
  else if (c === 'image-processor') res = { text: 'INFO processing image img-0042.png (1.2 MB)' }
  else res = { text: 'INFO event received id=1001 type=click user=u-17' }
  return (
    <div className="panel p-4 text-xs">
      <div className="flex flex-wrap items-stretch gap-1.5 justify-center mb-3">
        <Box title="App im Container" sub="schreibt stdout/stderr" />
        <Arrow on />
        <Box title="Container-Runtime" sub="speichert unter /var/log/pods" tone="ok" />
        <Arrow on />
        <Box title="kubelet" sub="liefert Logdatei aus" tone="ok" />
        <Arrow on />
        <Box title="API-Server" sub="leitet die Anfrage weiter" tone="ok" />
        <Arrow on />
        <Box title="kubectl logs" sub="zeigt Zeilen" tone="ok" />
      </div>
      <div className="flex flex-wrap gap-2 mb-2">
        <Chip on={!multi} onClick={() => { setMulti(false); setC(''); setAll(false) }}>1 Container</Chip>
        <Chip on={multi} onClick={() => setMulti(true)}>2 Container</Chip>
        <span className="text-faint self-center">|</span>
        <Chip on={c === ''} onClick={() => setC('')}>ohne -c</Chip>
        <Chip on={c === 'event-simulation'} onClick={() => { setC('event-simulation'); setAll(false) }}>-c event-simulation</Chip>
        {multi && <Chip on={c === 'image-processor'} onClick={() => { setC('image-processor'); setAll(false) }}>-c image-processor</Chip>}
        {multi && <Chip on={c === 'wrong'} tone="bad" onClick={() => { setC('wrong'); setAll(false) }}>-c &lt;Image-Name&gt;</Chip>}
        <Chip on={all} onClick={() => setAll(v => !v)}>--all-containers</Chip>
        <Chip on={prev} onClick={() => setPrev(v => !v)}>--previous</Chip>
      </div>
      <pre className="rounded-lg border border-line p-2.5 font-mono text-[11px] whitespace-pre-wrap"><span className="text-accent">$ {cmd}</span>{'\n'}<span className={res.bad ? 'text-bad' : ''}>{res.text}</span></pre>
      <p className="mt-2 text-dim">Der Containername steht im Pod-Manifest unter <code>containers[].name</code> – nicht der Image-Name. Die Quelle nennt dagegen den Image-Namen und behauptet, ohne Angabe schlage der Befehl fehl: Aktuelle kubectl-Versionen wählen stillschweigend den ersten Container (Hinweis „Defaulted container“).</p>
    </div>
  )
}

type PodS = 'old' | 'new' | 'bad' | 'gone'
/** Rollout-Strategien: RollingUpdate (surge/unavailable) vs. Recreate, optional mit defektem neuem Image. */
export function RolloutStrategy() {
  const [strategy, setStrategy] = useState<'Rolling' | 'Recreate'>('Rolling')
  const [R, setR] = useState(4)
  const [surge, setSurge] = useState(1)
  const [unavail, setUnavail] = useState(1)
  const [broken, setBroken] = useState(false)
  const [step, setStep] = useState(0)
  // Schritte berechnen
  const steps: { old: number; neu: number }[] = [{ old: R, neu: 0 }]
  if (strategy === 'Recreate') { steps.push({ old: 0, neu: 0 }, { old: 0, neu: R }) }
  else {
    const eff = surge === 0 && unavail === 0 ? 1 : unavail
    let o = R, n = 0
    for (let i = 0; i < 40 && (n < R || o > 0); i++) {
      const up = Math.min(R - n, R + surge - (o + n)); if (up > 0) { n += up; steps.push({ old: o, neu: n }) }
      const avail = (broken ? 0 : n) + o; const down = Math.min(o, Math.max(0, avail - (R - eff))); if (down > 0) { o -= down; steps.push({ old: o, neu: n }) }
      if (up <= 0 && down <= 0) break
    }
  }
  const s = steps[Math.min(step, steps.length - 1)]
  const atEnd = step >= steps.length - 1
  const pods: PodS[] = [...Array(s.old).fill('old'), ...Array(s.neu).fill(broken ? 'bad' : 'new')]
  const avail = s.old + (broken ? 0 : s.neu)
  const stuck = broken && atEnd && strategy === 'Rolling' && s.neu < R
  const down = avail === 0
  const reset = () => setStep(0)
  return (
    <div className="panel p-4 text-xs">
      <div className="flex flex-wrap gap-2 items-center mb-3">
        <Chip on={strategy === 'Rolling'} onClick={() => { setStrategy('Rolling'); reset() }}>RollingUpdate</Chip>
        <Chip on={strategy === 'Recreate'} onClick={() => { setStrategy('Recreate'); reset() }}>Recreate</Chip>
        <Chip on={broken} tone="bad" onClick={() => { setBroken(v => !v); reset() }}>{broken ? '✗ neues Image defekt' : 'neues Image defekt?'}</Chip>
        <label className="flex items-center gap-1.5"><span className="label">replicas {R}</span><input type="range" min={2} max={8} value={R} onChange={e => { setR(+e.target.value); reset() }} className="accent-cyan-400 w-24" /></label>
      </div>
      {strategy === 'Rolling' && <div className="flex flex-wrap gap-4 mb-3">
        <label className="flex items-center gap-1.5"><span className="label">maxSurge {surge}</span><input type="range" min={0} max={3} value={surge} onChange={e => { setSurge(+e.target.value); reset() }} className="accent-cyan-400 w-24" /></label>
        <label className="flex items-center gap-1.5"><span className="label">maxUnavailable {unavail}</span><input type="range" min={0} max={3} value={unavail} onChange={e => { setUnavail(+e.target.value); reset() }} className="accent-cyan-400 w-24" /></label>
        {surge === 0 && unavail === 0 && <span className="text-warn">Beide 0 sind in der API ungültig – der Simulator rechnet mit maxUnavailable=1.</span>}
      </div>}
      <div className="rounded-xl border border-line p-3 min-h-[5.5rem]">
        <div className="label mb-2">Pods (Schritt {Math.min(step, steps.length - 1)} / {steps.length - 1})</div>
        <div className="flex flex-wrap gap-2">
          {pods.length === 0 && <span className="text-bad">keine Pods – Ausfall</span>}
          {pods.map((p, i) => <motion.div key={i} layout initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className={`w-12 h-9 rounded-md border flex items-center justify-center font-mono text-[10px] ${p === 'old' ? 'border-sky-400/60 bg-sky-400/10 text-sky-300' : p === 'new' ? 'border-ok/60 bg-ok/10 text-ok' : 'border-bad/60 bg-bad/10 text-bad'}`}>{p === 'old' ? 'v1' : broken ? 'v2 ✗' : 'v2'}</motion.div>)}
        </div>
        <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-dim"><span>verfügbar: <b className={down ? 'text-bad' : 'text-ink'}>{avail}/{R}</b></span><span>gesamt: <b className="text-ink">{pods.length}</b> (max {strategy === 'Rolling' ? R + surge : R})</span><span>{down ? <b className="text-bad">⚠ Ausfall: kein Pod bedient Anfragen</b> : <span className="text-ok">Dienst erreichbar</span>}</span></div>
      </div>
      <div className="flex gap-2 mt-3">
        <button className="btn btn-primary text-[11px]" disabled={atEnd} onClick={() => setStep(x => x + 1)}>Nächster Schritt ▶</button>
        <button className="btn text-[11px]" onClick={reset}>Zurücksetzen</button>
      </div>
      <p className="mt-2 text-dim">{stuck ? `Der Rollout steckt fest: Neue Pods werden nie bereit, alte dürfen nicht unter ${R - (surge === 0 && unavail === 0 ? 1 : unavail)} verfügbare fallen. Beim Rolling Update bleibt der Dienst erreichbar – \`kubectl rollout undo\` stellt den Zustand her.` : broken && strategy === 'Recreate' && step > 0 ? 'Recreate hat alle alten Pods vor dem Start der neuen beendet – das neue Image ist defekt, der Dienst steht komplett.' : strategy === 'Recreate' ? 'Recreate: erst alles herunter, dann alles hoch – mit kurzer Downtime, aber nie zwei Versionen gleichzeitig.' : 'RollingUpdate: zusätzlich bis zu maxSurge Pods, mindestens replicas − maxUnavailable verfügbar. Standard: je 25 % (aufgerundet bzw. abgerundet).'}</p>
    </div>
  )
}

/** Revisionen: ReplicaSets als Verlauf; Rollback verschiebt die alte Revision ans Ende. */
export function RolloutHistory() {
  type Rev = { n: number; image: string; cause: string }
  const [revs, setRevs] = useState<Rev[]>([{ n: 1, image: 'nginx:1.7.1', cause: '<none>' }])
  const [log, setLog] = useState('Start: Deployment mit nginx:1.7.1 angelegt.')
  const cur = revs[revs.length - 1]
  const setImage = (image: string) => {
    if (cur.image === image) { setLog(`deployment.apps/myapp-deployment image unchanged (gleiche Vorlage = keine neue Revision)`); return }
    const old = revs.find(r => r.image === image)
    const rest = revs.filter(r => r !== old); const n = Math.max(...revs.map(r => r.n)) + 1
    setRevs([...rest, { n, image, cause: old ? old.cause : '<none>' }]); setLog(`kubectl set image deployment/myapp-deployment nginx-container=${image}\n→ ${old ? `bekanntes ReplicaSet (alte Revision ${old.n}) wird wiederverwendet und erhält Revision ${n}` : `neues ReplicaSet, Revision ${n}`}`)
  }
  const undo = (to?: number) => {
    const t = to ? revs.find(r => r.n === to) : revs[revs.length - 2]
    if (!t) { setLog('error: no rollout history found'); return }
    if (t === cur) { setLog(`skipped rollback (current template already matches revision ${t.n})`); return }
    const n = Math.max(...revs.map(r => r.n)) + 1
    setRevs([...revs.filter(r => r !== t), { ...t, n }]); setLog(`kubectl rollout undo deployment/myapp-deployment${to ? ` --to-revision=${to}` : ''}\n→ Revision ${t.n} wird zu Revision ${n} (die Nummer ${t.n} verschwindet aus der Liste)`)
  }
  return (
    <div className="panel p-4 text-xs">
      <div className="flex flex-wrap gap-2 mb-3">
        {['nginx:1.9.1', 'nginx:1.14.2', 'nginx:1.7.1'].map(i => <Chip key={i} on={false} onClick={() => setImage(i)}>set image → {i}</Chip>)}
        <Chip on={false} onClick={() => undo()}>rollout undo</Chip>
        <Chip on={false} onClick={() => undo(1)}>undo --to-revision=1</Chip>
        <Chip on={false} onClick={() => { setRevs([{ n: 1, image: 'nginx:1.7.1', cause: '<none>' }]); setLog('Zurückgesetzt.') }}>Zurücksetzen</Chip>
      </div>
      <div className="grid sm:grid-cols-2 gap-4">
        <div className="rounded-xl border border-line p-3"><div className="label mb-2">ReplicaSets</div>
          {[...revs].reverse().map(r => <motion.div key={r.image + r.n} layout className={`flex justify-between rounded-md border px-2 py-1.5 mb-1.5 font-mono text-[11px] ${r === cur ? 'border-ok/60 bg-ok/10' : 'border-line text-dim'}`}><span>myapp-{r.image.replace(/\D/g, '').slice(0, 5)}</span><span>{r.image}</span><span>{r === cur ? '3/3' : '0/0'}</span></motion.div>)}
        </div>
        <div className="rounded-xl border border-line p-3"><div className="label mb-2">kubectl rollout history</div>
          <pre className="font-mono text-[11px] whitespace-pre-wrap">REVISION  CHANGE-CAUSE{'\n'}{revs.map(r => `${String(r.n).padEnd(9)} ${r.cause}`).join('\n')}</pre>
        </div>
      </div>
      <pre className="mt-3 rounded-lg border border-line p-2.5 font-mono text-[11px] whitespace-pre-wrap text-dim">{log}</pre>
    </div>
  )
}
