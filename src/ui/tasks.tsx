import { useMemo, useRef, useState, useEffect, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowDown, ArrowUp, CheckCircle2, Lightbulb, XCircle, Eye, ChevronRight } from 'lucide-react'
import type { LabTask, ChoiceTask, ClassifyTask, DiagnoseTask, FillTask, FlowTask, MultiTask, OrderTask, ScheduleTask, Task, TerminalTask, YamlTask } from '../core/types'
import { shuffle, normCmd } from '../core/util'
import type { Grade } from '../core/srs'
import { sfx } from '../core/sound'
import { useGame } from '../core/store'
import { Md } from './common'
import ClusterDiagram, { COMP } from '../sims/ClusterDiagram'
import { newSim, run as simRun, checkGoal, expandSolution, type SimState } from '../core/kubesim'

export interface TaskResult { grade: Grade; attempts: number; hinted: boolean }
export interface Api {
  ok: (given: string) => void
  fail: (given: string, msg: ReactNode) => void
  locked: boolean
  attempts: number
  reveal: () => void
  /** Prüfungsmodus: kein Feedback, keine Hinweise, keine Lösung */
  exam?: boolean
}

const KIND_LABEL: Record<Task['kind'], string> = {
  choice: 'Entscheidung', multi: 'Mehrfachauswahl', order: 'Ablauf rekonstruieren', classify: 'Zuordnen', terminal: 'Terminal', yaml: 'YAML-Analyse',
  fill: 'Vervollständigen', flow: 'Request-Simulation', diagnose: 'Diagnose', schedule: 'Scheduling-Simulation', lab: 'kubectl-Labor',
}

export function solutionText(t: Task): string {
  switch (t.kind) {
    case 'choice': return t.options[t.correct].text
    case 'multi': return t.options.filter(o => o.correct).map(o => '• ' + o.text).join('\n')
    case 'order': return t.items.map((x, i) => `${i + 1}. ${x}`).join('\n')
    case 'classify': return t.items.map(i => `${i.text} → ${t.categories[i.cat]}`).join('\n')
    case 'terminal': return t.example
    case 'yaml': return t.bugs.map(b => `Zeile ${b.line}: ${b.fixes[b.fix]}`).join('\n')
    case 'fill': return t.blanks.map((b, i) => `Lücke ${i + 1}: ${b.options[b.correct]}`).join('\n')
    case 'flow': return t.steps.map((s, i) => `${i + 1}. ${COMP[s.actor].name}`).join('\n')
    case 'diagnose': return t.options[t.correct].text
    case 'schedule': return 'Siehe Erklärung.'
    case 'lab': return expandSolution(t.seed, t.solution).join('\n')
  }
}

export default function TaskRunner({ task, onResolved, context, onWrongAttempt, label }: {
  task: Task; onResolved: (r: TaskResult) => void; context: 'mission' | 'review' | 'boss' | 'exam'; onWrongAttempt?: (given: string) => void; label?: string
}) {
  const exam = context === 'exam'
  const [attempts, setAttempts] = useState(0)
  const [hinted, setHinted] = useState(false)
  const [status, setStatus] = useState<'open' | 'solved' | 'revealed'>('open')
  const [fb, setFb] = useState<{ ok: boolean; msg: ReactNode } | null>(null)
  const logMistake = useGame(g => g.logMistake)
  const done = status !== 'open'

  const reported = useRef(false)
  // Prüfung: Ergebnis sofort melden (ohne „Weiter“-Klick), ohne dem Prüfling zu verraten, ob es stimmte
  useEffect(() => { if (exam && status !== 'open' && !reported.current) { reported.current = true; onResolved({ grade: status === 'solved' ? 'good' : 'again', attempts, hinted: false }) } })
  const api: Api = {
    attempts, locked: done, exam, reveal: () => setStatus('revealed'),
    ok: () => { if (exam) { setStatus('solved'); return } sfx.ok(); setStatus('solved'); setFb({ ok: true, msg: attempts === 0 && !hinted ? 'Richtig – im ersten Versuch!' : 'Richtig.' }) },
    fail: (given, msg) => {
      if (exam) {
        // Terminal-Aufgaben: bis zu 3 Befehle; alles andere: die erste Abgabe zählt
        const n = attempts + 1; setAttempts(n)
        if (task.kind !== 'terminal' || n >= 3) { logMistake(task, given, 'exam'); setStatus('revealed') }
        return
      }
      sfx.bad(); const n = attempts + 1; setAttempts(n); setFb({ ok: false, msg })
      logMistake(task, given, context); onWrongAttempt?.(given)
      if (n === 1 && task.hint) setHinted(true) // Nach dem ersten Fehler wird der Hinweis angeboten
      if (n >= 3) setStatus('revealed')
    },
  }
  const grade: Grade = status === 'revealed' ? 'again' : attempts === 0 && !hinted ? 'good' : 'hard'

  return (
    <div className="panel p-5">
      <div className="flex items-center justify-between mb-3">
        <span className="label">{label ?? KIND_LABEL[task.kind]}</span>
        {task.concepts.length > 1 && <span className="text-[11px] text-info border border-info/40 bg-info/10 rounded-full px-2 py-0.5">Verknüpft {task.concepts.length} Konzepte</span>}
      </div>
      <div className="text-[15px] leading-relaxed mb-4"><Md text={task.prompt} /></div>

      {exam && done
        ? <div className="rounded-lg border border-line bg-black/20 p-3 text-sm text-dim" role="status">Antwort abgegeben. Die Auswertung (mit Lösung und Erklärung) siehst du nach der Prüfung.</div>
        : <Body task={task} api={api} />}

      {!exam && <AnimatePresence mode="popLayout">
        {fb && (
          <motion.div key={attempts + status} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className={`mt-4 rounded-lg border p-3 text-sm ${fb.ok ? 'border-ok/50 bg-ok/10' : 'border-bad/50 bg-bad/10'}`} role="status">
            <div className="flex gap-2 items-start">
              {fb.ok ? <CheckCircle2 size={18} className="text-ok shrink-0 mt-0.5" /> : <XCircle size={18} className="text-bad shrink-0 mt-0.5" />}
              <div className="min-w-0 whitespace-pre-line">{fb.msg}</div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>}

      {!exam && !done && task.hint && (hinted || attempts > 0) && hinted && (
        <div className="mt-3 flex gap-2 text-sm text-warn border border-warn/30 bg-warn/5 rounded-lg p-3"><Lightbulb size={16} className="shrink-0 mt-0.5" /><div><b>Hinweis:</b> <Md text={task.hint} /></div></div>
      )}
      {!exam && !done && (
        <div className="mt-3 flex gap-2 flex-wrap">
          {task.hint && !hinted && <button className="btn btn-ghost" onClick={() => setHinted(true)}><Lightbulb size={15} />Hinweis (macht die Aufgabe „mit Hilfe gelöst“)</button>}
          {attempts >= 2 && <button className="btn btn-ghost" onClick={() => setStatus('revealed')}><Eye size={15} />Lösung & Erklärung zeigen</button>}
        </div>
      )}

      {!exam && done && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mt-4 space-y-3">
          {status === 'revealed' && (
            <div className="rounded-lg border border-line bg-black/20 p-3 text-sm"><div className="label mb-1">Lösung</div><pre className="whitespace-pre-wrap font-sans text-ink">{solutionText(task)}</pre></div>
          )}
          <div className="rounded-lg border border-accent/30 bg-accent/5 p-3 text-sm"><div className="label mb-1">Das Wichtigste dazu</div><Md text={task.explain} /></div>
          {status === 'revealed' && <p className="text-xs text-faint">Dieses Konzept kommt bald in einer Wiederholung zurück – so wird es sicher.</p>}
          <button className="btn btn-primary" onClick={() => onResolved({ grade, attempts, hinted })} autoFocus>Weiter <ChevronRight size={16} /></button>
        </motion.div>
      )}
    </div>
  )
}

function Body({ task, api }: { task: Task; api: Api }) {
  switch (task.kind) {
    case 'choice': return <ChoiceBody t={task} api={api} />
    case 'multi': return <MultiBody t={task} api={api} />
    case 'order': return <OrderBody t={task} api={api} />
    case 'classify': return <ClassifyBody t={task} api={api} />
    case 'terminal': return <TerminalBody t={task} api={api} />
    case 'yaml': return <YamlBody t={task} api={api} />
    case 'fill': return <FillBody t={task} api={api} />
    case 'flow': return <FlowBody t={task} api={api} />
    case 'diagnose': return <DiagnoseBody t={task} api={api} />
    case 'schedule': return <ScheduleBody t={task} api={api} />
    case 'lab': return <LabBody t={task} api={api} />
  }
}

// ---------- Choice ----------
function ChoiceBody({ t, api }: { t: ChoiceTask; api: Api }) {
  const order = useMemo(() => shuffle(t.options.map((_, i) => i)), [t.id])
  const [sel, setSel] = useState<number | null>(null)
  const [bad, setBad] = useState<number[]>([])
  const submit = () => {
    if (sel == null) return
    if (sel === t.correct) api.ok(t.options[sel].text)
    else { setBad([...bad, sel]); api.fail(t.options[sel].text, <span><b>Nicht ganz.</b> <Md text={t.options[sel].why || 'Diese Antwort passt nicht.'} /></span>); setSel(null) }
  }
  return (
    <div>
      {t.code && <pre className="code mb-3">{t.code}</pre>}
      <div className="grid gap-2" role="radiogroup">
        {order.map(i => {
          const isBad = bad.includes(i); const isSel = sel === i; const solved = api.locked && i === t.correct
          return (
            <button key={i} role="radio" aria-checked={isSel} disabled={api.locked || isBad} onClick={() => setSel(i)}
              className={`text-left px-4 py-3 rounded-lg border text-sm transition ${solved ? 'border-ok bg-ok/10' : isBad ? 'border-bad/40 bg-bad/5 opacity-60 line-through' : isSel ? 'border-accent bg-accent/10' : 'border-line bg-raised hover:border-accent/50'}`}>
              <Md text={t.options[i].text} />
            </button>
          )
        })}
      </div>
      {!api.locked && <button className="btn btn-primary mt-3" disabled={sel == null} onClick={submit}>Antwort prüfen</button>}
    </div>
  )
}

// ---------- Multi ----------
function MultiBody({ t, api }: { t: MultiTask; api: Api }) {
  const order = useMemo(() => shuffle(t.options.map((_, i) => i)), [t.id])
  const [sel, setSel] = useState<number[]>([])
  const submit = () => {
    const wrongPicked = sel.filter(i => !t.options[i].correct)
    const missed = t.options.map((o, i) => o.correct && !sel.includes(i)).some(Boolean)
    if (!wrongPicked.length && !missed) return api.ok(sel.map(i => t.options[i].text).join(' | '))
    api.fail(sel.map(i => t.options[i].text).join(' | '), (
      <div className="space-y-1">
        {wrongPicked.map(i => <div key={i}>✗ „<Md text={t.options[i].text} />“ – <Md text={t.options[i].why} /></div>)}
        {missed && <div>Mindestens eine richtige Aussage fehlt noch.</div>}
      </div>))
    setSel(sel.filter(i => t.options[i].correct)) // falsche Auswahl wird entfernt, richtige bleiben stehen
  }
  return (
    <div>
      <div className="grid gap-2">
        {order.map(i => (
          <label key={i} className={`flex gap-3 items-start px-4 py-3 rounded-lg border text-sm cursor-pointer ${api.locked && t.options[i].correct ? 'border-ok bg-ok/10' : sel.includes(i) ? 'border-accent bg-accent/10' : 'border-line bg-raised hover:border-accent/50'}`}>
            <input type="checkbox" className="mt-1 accent-[rgb(var(--accent-rgb))]" disabled={api.locked} checked={sel.includes(i)} onChange={() => setSel(s => s.includes(i) ? s.filter(x => x !== i) : [...s, i])} />
            <Md text={t.options[i].text} />
          </label>
        ))}
      </div>
      {!api.locked && <button className="btn btn-primary mt-3" disabled={!sel.length} onClick={submit}>Antwort prüfen</button>}
    </div>
  )
}

// ---------- Order ----------
function OrderBody({ t, api }: { t: OrderTask; api: Api }) {
  const [list, setList] = useState<number[]>(() => {
    let s = shuffle(t.items.map((_, i) => i)); let guard = 0
    while (s.every((v, i) => v === i) && guard++ < 10) s = shuffle(s)
    return s
  })
  const move = (i: number, d: number) => setList(l => { const n = [...l]; const j = i + d; if (j < 0 || j >= n.length) return l; [n[i], n[j]] = [n[j], n[i]]; return n })
  const submit = () => {
    const correct = list.every((v, i) => v === i)
    if (correct) return api.ok(list.join(','))
    const right = list.filter((v, i) => v === i).length
    const firstWrong = list.findIndex((v, i) => v !== i)
    api.fail(list.map(i => t.items[i]).join(' > '), <span>{right} von {list.length} Schritten stehen an der richtigen Stelle. Prüfe besonders <b>Position {firstWrong + 1}</b>: Was muss unmittelbar davor passiert sein?</span>)
  }
  return (
    <div>
      <ol className="grid gap-2">
        {list.map((v, i) => (
          <motion.li layout key={v} className={`flex items-center gap-3 px-3 py-2.5 rounded-lg border text-sm ${api.locked && v === i ? 'border-ok bg-ok/10' : 'border-line bg-raised'}`}>
            <span className="mono text-faint w-5">{i + 1}</span>
            <span className="flex-1"><Md text={t.items[v]} /></span>
            {!api.locked && <span className="flex gap-1"><button aria-label="nach oben" className="btn px-2 py-1" onClick={() => move(i, -1)} disabled={i === 0}><ArrowUp size={14} /></button><button aria-label="nach unten" className="btn px-2 py-1" onClick={() => move(i, 1)} disabled={i === list.length - 1}><ArrowDown size={14} /></button></span>}
          </motion.li>
        ))}
      </ol>
      {!api.locked && <button className="btn btn-primary mt-3" onClick={submit}>Reihenfolge prüfen</button>}
    </div>
  )
}

// ---------- Classify ----------
function ClassifyBody({ t, api }: { t: ClassifyTask; api: Api }) {
  const order = useMemo(() => shuffle(t.items.map((_, i) => i)), [t.id])
  const [a, setA] = useState<Record<number, number>>({})
  const submit = () => {
    const wrong = t.items.map((it, i) => ({ it, i })).filter(({ it, i }) => a[i] !== it.cat)
    if (!wrong.length) return api.ok('ok')
    api.fail(wrong.map(w => w.it.text + '→' + t.categories[a[w.i]]).join('; '), (
      <div className="space-y-1"><div>{wrong.length} von {t.items.length} Zuordnungen stimmen nicht:</div>
        {wrong.map(({ it, i }) => <div key={i}>✗ „{it.text}“ gehört nicht zu <b>{t.categories[a[i]]}</b>. <Md text={it.why} /></div>)}</div>))
    setA(prev => Object.fromEntries(Object.entries(prev).filter(([k]) => t.items[+k].cat === prev[+k]))) // falsche Zuordnungen zurücksetzen
  }
  return (
    <div>
      <div className="grid gap-2">
        {order.map(i => (
          <div key={i} className={`flex flex-wrap items-center gap-2 px-3 py-2 rounded-lg border ${api.locked ? 'border-ok/50 bg-ok/5' : 'border-line bg-raised'}`}>
            <span className="flex-1 min-w-48 text-sm"><Md text={t.items[i].text} /></span>
            <div className="flex flex-wrap gap-1" role="group">
              {t.categories.map((c, ci) => (
                <button key={ci} disabled={api.locked} onClick={() => setA(p => ({ ...p, [i]: ci }))}
                  className={`px-2.5 py-1 rounded-md text-xs border ${(api.locked ? t.items[i].cat === ci : a[i] === ci) ? 'border-accent bg-accent/15 text-accent' : 'border-line text-dim hover:border-accent/40'}`}>{c}</button>
              ))}
            </div>
          </div>
        ))}
      </div>
      {!api.locked && <button className="btn btn-primary mt-3" disabled={Object.keys(a).length < t.items.length} onClick={submit}>Zuordnung prüfen</button>}
    </div>
  )
}

// ---------- Terminal ----------
export function Terminal({ lines, onCommand, disabled, placeholder }: { lines: { kind: 'in' | 'out' | 'err'; text: string }[]; onCommand: (c: string) => void; disabled?: boolean; placeholder?: string }) {
  const [v, setV] = useState('')
  const end = useRef<HTMLDivElement>(null)
  const prompt = useGame(g => ({ nexus: 'operator@nexus:~$', root: 'root@cluster:/#', k8s: 'k8s ❯' }[g.s.profile.prompt] ?? '$'))
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }) }, [lines.length])
  return (
    <div className="rounded-xl border border-line bg-[#050910] overflow-hidden relative scan">
      <div className="flex items-center gap-1.5 px-3 py-1.5 border-b border-line bg-black/30"><i className="w-2.5 h-2.5 rounded-full bg-bad/70" /><i className="w-2.5 h-2.5 rounded-full bg-warn/70" /><i className="w-2.5 h-2.5 rounded-full bg-ok/70" /><span className="label ml-2">nexus-shell</span></div>
      <div className="p-3 mono text-[12.5px] max-h-72 overflow-auto">
        {lines.map((l, i) => <div key={i} className={`whitespace-pre-wrap ${l.kind === 'in' ? 'text-ink' : l.kind === 'err' ? 'text-warn' : 'text-dim'}`}>{l.kind === 'in' ? <><span className="text-accent">{prompt}</span> {l.text}</> : l.text}</div>)}
        <form onSubmit={e => { e.preventDefault(); if (v.trim() && !disabled) { onCommand(v); setV('') } }} className="flex gap-2 items-center mt-1">
          <span className="text-accent shrink-0">{prompt}</span>
          <input aria-label="Terminal-Eingabe" value={v} onChange={e => setV(e.target.value)} disabled={disabled} spellCheck={false} autoComplete="off" autoCapitalize="off" placeholder={placeholder ?? 'Befehl eingeben und Enter drücken'}
            className="flex-1 bg-transparent outline-none text-ink placeholder:text-faint/60" />
        </form>
        <div ref={end} />
      </div>
    </div>
  )
}

function TerminalBody({ t, api }: { t: TerminalTask; api: Api }) {
  const [lines, setLines] = useState<{ kind: 'in' | 'out' | 'err'; text: string }[]>([])
  const cmd = (raw: string) => {
    const c = normCmd(raw)
    const l = [...lines, { kind: 'in' as const, text: raw }]
    if (t.accept.some(re => new RegExp(re).test(c))) { setLines([...l, { kind: 'out', text: t.output }]); return api.ok(c) }
    const near = t.near?.find(n => new RegExp(n.re).test(c))
    setLines([...l, { kind: 'err', text: api.exam ? '✗ Der Befehl führt in dieser Situation nicht zum Ziel.' : near ? '✗ ' + near.msg : '✗ Der Befehl führt in dieser Situation nicht zum Ziel.' }])
    api.fail(c, near ? <Md text={near.msg} /> : 'Der Befehl entspricht nicht der Aufgabe. Lies die Aufgabe noch einmal genau: Welche Ressource, welcher Namespace, welche Option?')
  }
  return <Terminal lines={lines} onCommand={cmd} disabled={api.locked} />
}

// ---------- YAML ----------
function YamlBody({ t, api }: { t: YamlTask; api: Api }) {
  const lines = t.code.split('\n')
  const [marked, setMarked] = useState<number[]>([])
  const [phase, setPhase] = useState(0) // 0 = Fehler markieren, 1.. = Korrektur wählen
  const bugs = [...t.bugs].sort((a, b) => a.line - b.line)
  const [fixed, setFixed] = useState<number[]>([])
  const check = () => {
    const bl = bugs.map(b => b.line)
    const hit = marked.filter(m => bl.includes(m)).length
    if (hit === bl.length && marked.length === bl.length) { setPhase(1); return }
    api.fail(marked.join(','), <span>Du hast {hit} von {bl.length} Fehlern gefunden{marked.length > hit ? ` und ${marked.length - hit} korrekte Zeile(n) markiert` : ''}. {marked.length > bl.length ? 'Markiere nur die fehlerhaften Zeilen.' : 'Prüfe Einrückung, Feldnamen und Werte Zeile für Zeile.'}</span>)
  }
  const cur = phase >= 1 ? bugs[phase - 1] : null
  const choose = (i: number) => {
    if (!cur) return
    if (i === cur.fix) { setFixed([...fixed, cur.line]); if (phase >= bugs.length) api.ok('fixed'); else setPhase(phase + 1) }
    else api.fail(cur.fixes[i], <span><b>Diese Korrektur behebt den Fehler nicht.</b> Warum Zeile {cur.line} fehlerhaft ist: <Md text={cur.why} /></span>)
  }
  return (
    <div>
      <div className="code p-0 overflow-hidden">
        {lines.map((l, i) => {
          const n = i + 1; const m = marked.includes(n); const f = fixed.includes(n)
          return (
            <button key={i} disabled={phase !== 0 || api.locked} onClick={() => setMarked(s => s.includes(n) ? s.filter(x => x !== n) : [...s, n])}
              className={`flex w-full text-left px-3 ${f ? 'bg-ok/15' : m ? 'bg-bad/20' : 'hover:bg-white/5'}`}>
              <span className="w-8 shrink-0 text-faint select-none">{n}</span><span className="whitespace-pre">{l || ' '}</span>
            </button>
          )
        })}
      </div>
      {phase === 0 && !api.locked && <div className="mt-3 flex items-center gap-3"><button className="btn btn-primary" disabled={!marked.length} onClick={check}>Markierte Zeilen prüfen</button><span className="text-xs text-faint">Klicke fehlerhafte Zeilen an ({bugs.length} {bugs.length === 1 ? 'Fehler' : 'Fehler'} versteckt).</span></div>}
      {cur && !api.locked && (
        <div className="mt-3"><div className="text-sm mb-2">Gefunden! Wie lautet die korrekte Zeile {cur.line}?</div>
          <div className="grid gap-2">{cur.fixes.map((f, i) => <button key={i} className="btn justify-start mono text-xs whitespace-pre" onClick={() => choose(i)}>{f}</button>)}</div></div>
      )}
    </div>
  )
}

// ---------- Fill ----------
function FillBody({ t, api }: { t: FillTask; api: Api }) {
  const parts = t.template.split(/\{(\d+)\}/)
  const [v, setV] = useState<Record<number, number>>({})
  const submit = () => {
    const wrong = t.blanks.map((b, i) => ({ b, i })).filter(({ b, i }) => v[i] !== b.correct)
    if (!wrong.length) return api.ok('ok')
    api.fail(JSON.stringify(v), <div className="space-y-1">{wrong.map(({ b, i }) => <div key={i}>✗ Lücke {i + 1}: „{b.options[v[i]]}“ passt nicht. <Md text={b.why} /></div>)}</div>)
    setV(p => Object.fromEntries(Object.entries(p).filter(([k, val]) => t.blanks[+k].correct === val)))
  }
  return (
    <div>
      <p className="leading-9 text-[15px]">
        {parts.map((p, i) => i % 2 === 0 ? <span key={i}>{p}</span> : (
          <select key={i} disabled={api.locked} aria-label={`Lücke ${+p + 1}`} value={v[+p] ?? ''} onChange={e => setV(s => ({ ...s, [+p]: +e.target.value }))}
            className={`mx-1 mono text-sm bg-raised border rounded-md px-2 py-1 ${api.locked ? 'border-ok' : 'border-accent/50'}`}>
            <option value="" disabled>wählen …</option>
            {t.blanks[+p].options.map((o, k) => <option key={k} value={k}>{o}</option>)}
          </select>
        ))}
      </p>
      {!api.locked && <button className="btn btn-primary mt-3" disabled={Object.keys(v).length < t.blanks.length} onClick={submit}>Prüfen</button>}
    </div>
  )
}

// ---------- Flow ----------
function FlowBody({ t, api }: { t: FlowTask; api: Api }) {
  const [i, setI] = useState(0)
  const [wrong, setWrong] = useState<string | null>(null)
  const [done, setDone] = useState<string[]>([])
  const pick = (c: string) => {
    if (api.locked || i >= t.steps.length) return
    const s = t.steps[i]
    if (c === s.actor) { setWrong(null); setDone([...done, c]); sfx.click(); if (i + 1 >= t.steps.length) { setI(i + 1); api.ok('flow') } else setI(i + 1) }
    else { setWrong(c); api.fail(c, <span><b>{COMP[c as keyof typeof COMP].name}</b> ist hier nicht zuständig: <Md text={COMP[c as keyof typeof COMP].role} /> Überlege, welche Komponente diesen Schritt ausführt.</span>) }
  }
  const cur = t.steps[Math.min(i, t.steps.length - 1)]
  return (
    <div>
      <div className="flex gap-1 mb-3">{t.steps.map((_, k) => <span key={k} className={`h-1 flex-1 rounded ${k < i ? 'bg-ok' : k === i ? 'bg-accent' : 'bg-white/10'}`} />)}</div>
      <div className="mb-2 text-sm"><span className="label mr-2">Schritt {Math.min(i + 1, t.steps.length)} / {t.steps.length}</span><Md text={api.locked && i >= t.steps.length ? 'Alle Schritte korrekt!' : cur.text} /></div>
      <div className="panel p-2"><ClusterDiagram onPick={pick} wrong={wrong as any} correct={done[done.length - 1] as any} active={[]} /></div>
    </div>
  )
}

// ---------- Diagnose ----------
function DiagnoseBody({ t, api }: { t: DiagnoseTask; api: Api }) {
  const [lines, setLines] = useState<{ kind: 'in' | 'out' | 'err'; text: string }[]>([{ kind: 'out', text: t.scenario }])
  const [clues, setClues] = useState<string[]>([])
  const [showCmds, setShowCmds] = useState(false)
  const [bad, setBad] = useState<number[]>([])
  const order = useMemo(() => shuffle(t.options.map((_, i) => i)), [t.id])
  const cmd = (raw: string) => {
    const c = normCmd(raw); const l = [...lines, { kind: 'in' as const, text: raw }]
    const m = t.commands.find(x => new RegExp(x.re).test(c))
    if (m) { setLines([...l, { kind: 'out', text: m.out }]); if (m.clue && !clues.includes(m.label)) setClues([...clues, m.label]) }
    else setLines([...l, { kind: 'err', text: 'Keine Ausgabe verfügbar. Dieser Befehl bringt dich in diesem Szenario nicht weiter (oder ist falsch geschrieben).' }])
  }
  const ready = clues.length >= t.needClues
  return (
    <div>
      <Terminal lines={lines} onCommand={cmd} disabled={api.locked} />
      <div className="flex items-center gap-3 mt-2 text-xs text-faint">
        <span>Befunde: <b className={ready ? 'text-ok' : 'text-warn'}>{Math.min(clues.length, t.needClues)}/{t.needClues}</b> (relevante Ausgaben)</span>
        {!api.exam && <button className="underline hover:text-ink" onClick={() => setShowCmds(!showCmds)}>{showCmds ? 'Befehlsliste ausblenden' : 'Brauchst du Ideen? Befehlsliste'}</button>}
      </div>
      {showCmds && <div className="mt-2 flex flex-wrap gap-1.5">{t.commands.map(c => <button key={c.label} className="mono text-[11px] px-2 py-1 rounded border border-line hover:border-accent/50" onClick={() => cmd(c.label)} disabled={api.locked}>{c.label}</button>)}</div>}
      <div className="mt-4">
        <div className="text-sm font-semibold mb-2">{t.question}</div>
        {!ready && <p className="text-xs text-faint mb-2">Sammle zuerst genug Befunde, bevor du eine Diagnose stellst.</p>}
        <div className="grid gap-2">
          {order.map(i => (
            <button key={i} disabled={!ready || api.locked || bad.includes(i)} onClick={() => {
              if (i === t.correct) api.ok(t.options[i].text)
              else { setBad([...bad, i]); api.fail(t.options[i].text, <span><b>Nicht die Ursache.</b> <Md text={t.options[i].why} /></span>) }
            }} className={`text-left px-4 py-3 rounded-lg border text-sm ${api.locked && i === t.correct ? 'border-ok bg-ok/10' : bad.includes(i) ? 'border-bad/40 opacity-50 line-through' : 'border-line bg-raised hover:border-accent/50 disabled:opacity-40'}`}><Md text={t.options[i].text} /></button>
          ))}
        </div>
      </div>
    </div>
  )
}

// ---------- Schedule ----------
function ScheduleBody({ t, api }: { t: ScheduleTask; api: Api }) {
  const fails = (n: ScheduleTask['nodes'][number]) => n.cpu < t.pod.cpu || n.mem < t.pod.mem
  const eligible = t.nodes.filter(n => !fails(n)).sort((a, b) => (b.cpu - t.pod.cpu) - (a.cpu - t.pod.cpu))
  const best = eligible[0]
  const [phase, setPhase] = useState<1 | 2>(1)
  const [out, setOut] = useState<string[]>([])
  const [pick, setPick] = useState<string | null>(null)
  const checkFilter = () => {
    const should = t.nodes.filter(fails).map(n => n.name)
    const falsePos = out.filter(o => !should.includes(o)); const miss = should.filter(s => !out.includes(s))
    if (!falsePos.length && !miss.length) { setPhase(2); return }
    api.fail(out.join(','), <span>{falsePos.length ? <>✗ „{falsePos.join(', ')}“ erfüllt die Anforderung (CPU <b>und</b> Speicher). </> : null}{miss.length ? <>Mindestens ein Node reicht nicht aus – vergleiche CPU <b>und</b> Speicher mit der Anforderung ({t.pod.cpu} CPU, {t.pod.mem} GiB).</> : null}</span>)
  }
  const choose = () => {
    if (pick === best.name) return api.ok(pick)
    const n = t.nodes.find(x => x.name === pick)!
    api.fail(pick!, <span>„{pick}“ hat nach der Platzierung nur <b>{n.cpu - t.pod.cpu}</b> CPU übrig. Das Kriterium: möglichst <b>viel Reserve</b> nach der Platzierung.</span>)
  }
  return (
    <div>
      <div className="panel p-3 mb-3 text-sm flex gap-4 flex-wrap"><span className="label">Pod {t.pod.name}</span><span>Anforderung: <b>{t.pod.cpu} CPU</b>, <b>{t.pod.mem} GiB</b> Speicher</span><span className="text-faint">Phase {phase}/2: {phase === 1 ? 'Ungeeignete Nodes herausfiltern' : 'Besten verbleibenden Node wählen'}</span></div>
      <div className="grid sm:grid-cols-2 gap-2">
        {t.nodes.map(n => {
          const isOut = out.includes(n.name); const gone = phase === 2 && fails(n)
          return (
            <button key={n.name} disabled={api.locked || gone} onClick={() => phase === 1 ? setOut(s => s.includes(n.name) ? s.filter(x => x !== n.name) : [...s, n.name]) : setPick(n.name)}
              className={`text-left p-3 rounded-lg border ${gone ? 'opacity-30 border-line' : api.locked && n.name === best.name ? 'border-ok bg-ok/10' : phase === 1 && isOut ? 'border-bad bg-bad/10' : pick === n.name ? 'border-accent bg-accent/10' : 'border-line bg-raised hover:border-accent/50'}`}>
              <div className="mono font-semibold">{n.name}</div>
              <div className="text-xs text-dim mt-1">{n.cpu} CPU frei · {n.mem} GiB frei</div>
              {phase === 1 && isOut && <div className="text-xs text-bad mt-1">herausgefiltert</div>}
              {phase === 2 && !gone && <div className="text-xs text-faint mt-1">nach Platzierung: {n.cpu - t.pod.cpu} CPU frei</div>}
            </button>
          )
        })}
      </div>
      {!api.locked && (phase === 1
        ? <button className="btn btn-primary mt-3" onClick={checkFilter}>Filter prüfen</button>
        : <button className="btn btn-primary mt-3" disabled={!pick} onClick={choose}>Node wählen</button>)}
    </div>
  )
}

// ---------- Labor (simulierter Cluster) ----------
function LabBody({ t, api }: { t: LabTask; api: Api }) {
  const sim = useRef<SimState>(newSim(t.seed))
  const [lines, setLines] = useState<{ kind: 'in' | 'out' | 'err'; text: string }[]>([{ kind: 'out', text: 'Simulierter Cluster (minikube, 2 Nodes). Alle Befehle wirken nur hier.' }])
  const [tick, setTick] = useState(0)
  const [ok, setOk] = useState<boolean[]>(t.goals.map(() => false))
  const cmd = (raw: string) => {
    const r = simRun(sim.current, raw)
    setLines(l => [...l, { kind: 'in', text: raw }, { kind: r.err ? 'err' : 'out', text: r.out }])
    setOk(t.goals.map(g => checkGoal(sim.current, g.goal))); setTick(x => x + 1)
  }
  const allOk = ok.every(Boolean)
  const pods = sim.current.pods
  return (
    <div>
      <ul className="mb-3 space-y-1 text-sm" aria-label="Ziele">
        {t.goals.map((g, i) => <li key={i} className={`flex gap-2 items-start ${!api.exam && ok[i] ? 'text-ok' : 'text-dim'}`}><span aria-hidden>{!api.exam && ok[i] ? '☑' : '☐'}</span><span><Md text={g.text} /></span></li>)}
      </ul>
      <Terminal lines={lines} onCommand={cmd} disabled={api.locked} placeholder="kubectl … eingeben" />
      {!api.exam && <div className="mt-2 flex flex-wrap gap-1.5 items-center" data-tick={tick}>
        <span className="label mr-1">Pods live:</span>
        {pods.length === 0 && <span className="text-xs text-faint">keine</span>}
        {pods.map(p => <span key={p.name} title={`${p.node} · ${Object.entries(p.labels).map(([k, v]) => `${k}=${v}`).join(',')}`} className={`mono text-[10.5px] px-1.5 py-0.5 rounded border ${p.owner ? 'border-accent/40 text-accent' : 'border-warn/50 text-warn'}`}>{p.ns !== 'default' ? p.ns + '/' : ''}{p.name}{p.owner ? '' : ' ⚠ ohne Besitzer'}</span>)}
      </div>}
      {api.exam && !api.locked && <div className="mt-3 flex items-center gap-3"><button className="btn btn-primary" onClick={() => (allOk ? api.ok('lab') : api.fail('lab', ''))}>Ziele abgeben (endgültig)</button><span className="text-xs text-faint">Prüfung: Es gibt keine Zwischenanzeige – gib ab, wenn du fertig bist.</span></div>}
      {!api.exam && !api.locked && <div className="mt-3 flex items-center gap-3"><button className="btn btn-primary" disabled={!allOk} onClick={() => api.ok('lab')}>Ziele abgeben</button>{!allOk && <span className="text-xs text-faint">Erfülle alle Ziele ({ok.filter(Boolean).length}/{ok.length}).</span>}<button className="btn btn-ghost ml-auto" onClick={api.reveal}><Eye size={15} />Ich komme nicht weiter – Lösung zeigen</button></div>}
    </div>
  )
}
