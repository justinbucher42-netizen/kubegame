import { useEffect, useMemo, useRef, useState } from 'react'
import { Flag, GraduationCap, Timer, ChevronLeft, ChevronRight, CheckCircle2, XCircle } from 'lucide-react'
import { useGame } from '../core/store'
import { PRESETS, PASS_RATIO, buildExam, clearRun, examPool, examTaskById, loadRun, saveRun, scoreExam, type ExamPreset, type ExamRun, type ExamTask } from '../core/exam'
import TaskRunner, { solutionText } from './tasks'
import { Md, Panel } from './common'

const fmt = (ms: number) => { const t = Math.max(0, Math.ceil(ms / 1000)); const h = Math.floor(t / 3600); const m = Math.floor((t % 3600) / 60); const s = t % 60; return `${h > 0 ? h + ':' : ''}${String(m).padStart(h > 0 ? 2 : 1, '0')}:${String(s).padStart(2, '0')}` }

export default function Exam() {
  const [run, setRun] = useState<ExamRun | null>(() => loadRun())
  const [result, setResult] = useState<{ items: ExamTask[]; answers: Record<string, boolean>; minutes: number; preset: string } | null>(null)
  if (result) return <Result {...result} onDone={() => setResult(null)} />
  if (run) return <Running run={run} setRun={setRun} onFinish={r => { clearRun(); setRun(null); setResult(r) }} />
  return <Start onStart={setRun} />
}

function Start({ onStart }: { onStart: (r: ExamRun) => void }) {
  const s = useGame(g => g.s)
  const [all, setAll] = useState(!!s.settings.skipUnlocked)
  const pool = useMemo(() => examPool(s, all), [s, all])
  const start = (p: ExamPreset) => {
    const items = buildExam(pool, p.n, s)
    const r: ExamRun = { ids: items.map(e => e.task.id), startedAt: Date.now(), durationMs: p.minutes * 60_000, preset: p.id, answers: {}, flags: [] }
    saveRun(r); onStart(r)
  }
  const hist = [...(s.exams ?? [])].reverse()
  return (
    <div className="max-w-3xl space-y-5">
      <div><div className="label">Prüfungsmodus</div><h1 className="text-2xl font-bold flex items-center gap-2"><GraduationCap />Prüfung wie bei der CKA</h1></div>
      <Panel className="p-5 space-y-3 text-sm">
        <p>Gemischte, überwiegend <b>praktische</b> Aufgaben aus verschiedenen Sektoren – <b>auf Zeit</b>. Wie in der echten Prüfung gibt es <b>keine Hinweise</b>, <b>keine Lösungen</b> und <b>kein Feedback</b>, bis du abgibst.</p>
        <ul className="list-disc pl-5 text-dim space-y-1">
          <li>Jede Aufgabe zählt <b>einmal</b>: Die erste Abgabe ist endgültig. Terminal-Aufgaben erlauben bis zu 3 Befehle; Labore gibst du mit „Ziele abgeben“ ab.</li>
          <li>Du darfst Aufgaben überspringen, markieren und zurückkehren. Unbeantwortete Aufgaben zählen als falsch.</li>
          <li>Bestanden ab <b>{Math.round(PASS_RATIO * 100)} %</b>. Prüfungen geben keine XP; falsche Antworten landen in deiner Fehlerliste und kommen in Wiederholungen zurück.</li>
          <li>Die Prüfung läuft in Echtzeit weiter (auch nach einem Neuladen der Seite).</li>
        </ul>
        <label className="flex items-center gap-2"><input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)} className="accent-[rgb(var(--accent-rgb))]" />Aufgaben aus <b>allen</b> Sektoren (auch noch nicht gespielte) – sonst nur aus abgeschlossenen Missionen und besiegten Bossen</label>
        <div className="text-xs text-faint">Verfügbare Aufgaben im Pool: {pool.length}</div>
      </Panel>
      <div className="grid sm:grid-cols-2 gap-3">
        {PRESETS.map(p => {
          const ok = pool.length >= p.n
          return (
            <Panel key={p.id} className="p-5">
              <div className="font-semibold">{p.label}</div><div className="text-sm text-dim mb-3">{p.desc}</div>
              <button className="btn btn-primary" disabled={!ok} onClick={() => start(p)}><Timer size={16} />Prüfung starten</button>
              {!ok && <div className="text-xs text-warn mt-2">Zu wenige Aufgaben im Pool ({pool.length}/{p.n}). Spiele mehr Missionen oder wähle „alle Sektoren“.</div>}
            </Panel>
          )
        })}
      </div>
      {hist.length > 0 && (
        <Panel className="p-5">
          <div className="label mb-2">Bisherige Prüfungen</div>
          <table className="w-full text-sm"><thead><tr className="text-faint text-left text-xs"><th>Datum</th><th>Art</th><th>Ergebnis</th><th>Dauer</th></tr></thead><tbody>
            {hist.map((h, i) => <tr key={i} className="border-t border-line"><td className="py-1.5">{new Date(h.at).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}</td><td>{PRESETS.find(p => p.id === h.preset)?.label ?? h.preset}</td>
              <td><span className={h.passed ? 'text-ok font-semibold' : 'text-bad font-semibold'}>{Math.round(h.pct * 100)} % · {h.correct}/{h.total} {h.passed ? 'bestanden' : 'nicht bestanden'}</span></td><td>{h.minutes} min</td></tr>)}
          </tbody></table>
        </Panel>
      )}
    </div>
  )
}

function Running({ run, setRun, onFinish }: { run: ExamRun; setRun: (r: ExamRun) => void; onFinish: (r: { items: ExamTask[]; answers: Record<string, boolean>; minutes: number; preset: string }) => void }) {
  const addExam = useGame(g => g.addExam); const taskResult = useGame(g => g.taskResult)
  const items = useMemo(() => run.ids.map(id => examTaskById(id)).filter((e): e is ExamTask => !!e), [run.ids])
  const [cur, setCur] = useState(() => Math.max(0, items.findIndex(e => run.answers[e.task.id] === undefined)))
  const [left, setLeft] = useState(() => run.startedAt + run.durationMs - Date.now())
  const [confirm, setConfirm] = useState(false)
  const restored = useRef(new Set(Object.keys(run.answers))) // schon vor einem Neuladen beantwortet → nicht erneut lösbar
  const runRef = useRef(run); runRef.current = run
  const finished = useRef(false)
  const finish = () => {
    if (finished.current) return; finished.current = true
    const r = runRef.current; const answers = r.answers
    const sc = scoreExam(items, answers); const minutes = Math.min(Math.round(r.durationMs / 60000), Math.max(1, Math.round((Date.now() - r.startedAt) / 60000)))
    for (const e of items) taskResult(e.task, answers[e.task.id] ? 'good' : 'again', 'exam')
    addExam({ at: Date.now(), preset: r.preset, correct: sc.correct, total: sc.total, pct: sc.pct, minutes, passed: sc.passed })
    onFinish({ items, answers: Object.fromEntries(items.map(e => [e.task.id, !!answers[e.task.id]])), minutes, preset: r.preset })
  }
  useEffect(() => {
    const i = setInterval(() => { const l = run.startedAt + run.durationMs - Date.now(); setLeft(l); if (l <= 0) finish() }, 1000)
    return () => clearInterval(i)
  }, [run.startedAt, run.durationMs]) // eslint-disable-line react-hooks/exhaustive-deps
  const record = (id: string, ok: boolean) => { const n = { ...runRef.current, answers: { ...runRef.current.answers, [id]: ok } }; runRef.current = n; saveRun(n); setRun(n) }
  const flag = (id: string) => { const n = { ...run, flags: run.flags.includes(id) ? run.flags.filter(x => x !== id) : [...run.flags, id] }; saveRun(n); setRun(n) }
  const answered = items.filter(e => run.answers[e.task.id] !== undefined).length
  const cls = left < 120_000 ? 'text-bad' : left < 600_000 ? 'text-warn' : 'text-ink'
  return (
    <div className="max-w-4xl space-y-4">
      <div className="panel p-3 flex items-center gap-4 flex-wrap sticky top-0 z-10 bg-surface/95 backdrop-blur">
        <span className={`mono text-xl font-bold flex items-center gap-2 ${cls}`} role="timer" aria-label="Verbleibende Zeit"><Timer size={18} />{fmt(left)}</span>
        <span className="text-sm text-dim">{answered}/{items.length} beantwortet</span>
        <button className="btn btn-primary ml-auto" onClick={() => setConfirm(true)}>Prüfung abgeben</button>
      </div>
      {confirm && (
        <Panel className="p-4 border-warn/50">
          <p className="text-sm mb-3">{answered < items.length ? <>Noch <b>{items.length - answered}</b> Aufgabe(n) unbeantwortet – sie zählen als falsch. </> : null}Jetzt abgeben und auswerten?</p>
          <div className="flex gap-2"><button className="btn btn-primary" onClick={finish}>Ja, abgeben</button><button className="btn" onClick={() => setConfirm(false)}>Weiter arbeiten</button></div>
        </Panel>
      )}
      <nav aria-label="Aufgabenübersicht" className="flex flex-wrap gap-1.5">
        {items.map((e, i) => {
          const a = run.answers[e.task.id] !== undefined; const f = run.flags.includes(e.task.id)
          return <button key={e.task.id} onClick={() => setCur(i)} aria-label={`Aufgabe ${i + 1}${a ? ' (beantwortet)' : ''}${f ? ' (markiert)' : ''}`} aria-current={cur === i}
            className={`w-9 h-9 rounded-lg border text-sm relative ${cur === i ? 'border-accent bg-accent/15 text-accent' : a ? 'border-ok/50 bg-ok/10 text-ok' : 'border-line bg-raised'}`}>{i + 1}{f && <Flag size={10} className="absolute -top-1 -right-1 text-warn" />}</button>
        })}
      </nav>
      {items.map((e, i) => (
        <div key={e.task.id} hidden={cur !== i} data-q={i + 1}>
          <div className="flex items-center gap-2 mb-2"><span className="label">Aufgabe {i + 1} von {items.length}</span>
            <button className={`btn btn-ghost ml-auto text-xs ${run.flags.includes(e.task.id) ? 'text-warn' : ''}`} onClick={() => flag(e.task.id)}><Flag size={14} />{run.flags.includes(e.task.id) ? 'Markierung entfernen' : 'Zur Kontrolle markieren'}</button></div>
          {restored.current.has(e.task.id)
            ? <Panel className="p-5 text-sm text-dim">Diese Aufgabe wurde bereits abgegeben.</Panel>
            : <TaskRunner task={e.task} context="exam" label={`Aufgabe ${i + 1}/${items.length}`} onResolved={r => record(e.task.id, r.grade !== 'again')} />}
        </div>
      ))}
      <div className="flex gap-2"><button className="btn" disabled={cur === 0} onClick={() => setCur(cur - 1)}><ChevronLeft size={16} />Zurück</button><button className="btn" disabled={cur >= items.length - 1} onClick={() => setCur(cur + 1)}>Weiter<ChevronRight size={16} /></button></div>
    </div>
  )
}

function Result({ items, answers, minutes, onDone }: { items: ExamTask[]; answers: Record<string, boolean>; minutes: number; preset: string; onDone: () => void }) {
  const sc = scoreExam(items, answers)
  const wrong = items.filter(e => !answers[e.task.id])
  return (
    <div className="max-w-3xl space-y-5">
      <div><div className="label">Prüfungsergebnis</div><h1 className="text-2xl font-bold">{sc.passed ? 'Bestanden!' : 'Nicht bestanden'}</h1></div>
      <Panel className={`p-5 ${sc.passed ? 'border-ok/50' : 'border-bad/50'}`}>
        <div className="flex items-center gap-4 flex-wrap"><span className={`text-4xl font-bold ${sc.passed ? 'text-ok' : 'text-bad'}`}>{Math.round(sc.pct * 100)} %</span>
          <span className="text-dim">{sc.correct} von {sc.total} Aufgaben richtig · {minutes} Min. · Bestehensgrenze {Math.round(PASS_RATIO * 100)} %</span></div>
        <div className="mt-4 space-y-1.5">{sc.byZone.map(z => (
          <div key={z.zoneId} className="flex items-center gap-3 text-sm"><span className="w-56 truncate">{z.title}</span>
            <span className="flex-1 h-2 rounded bg-white/10 overflow-hidden"><span className={`block h-full ${z.correct === z.total ? 'bg-ok' : z.correct === 0 ? 'bg-bad' : 'bg-warn'}`} style={{ width: `${(z.correct / z.total) * 100}%` }} /></span><span className="mono text-xs w-10 text-right">{z.correct}/{z.total}</span></div>))}</div>
      </Panel>
      {wrong.length > 0 && <div className="label">Falsch oder unbeantwortet ({wrong.length}) – mit Lösung</div>}
      {wrong.map(e => (
        <Panel key={e.task.id} className="p-4 space-y-2">
          <div className="flex gap-2 items-start text-sm"><XCircle size={16} className="text-bad shrink-0 mt-0.5" /><div><Md text={e.task.prompt} /></div></div>
          <div className="rounded-lg border border-line bg-black/20 p-3 text-sm"><div className="label mb-1">Lösung</div><pre className="whitespace-pre-wrap font-sans text-ink">{solutionText(e.task)}</pre></div>
          <div className="rounded-lg border border-accent/30 bg-accent/5 p-3 text-sm"><div className="label mb-1">Das Wichtigste dazu</div><Md text={e.task.explain} /></div>
        </Panel>))}
      {wrong.length === 0 && <Panel className="p-4 text-sm flex gap-2 items-center"><CheckCircle2 className="text-ok" size={18} />Alles richtig – stark!</Panel>}
      <p className="text-xs text-faint">Falsche Antworten stehen jetzt in deiner Fehlerliste und kommen in Wiederholungen zurück. Prüfungen geben keine XP.</p>
      <button className="btn btn-primary" onClick={onDone}>Zurück zur Prüfungsübersicht</button>
    </div>
  )
}
