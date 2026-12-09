import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Brain, ChevronRight, Repeat, Shuffle, Target } from 'lucide-react'
import { useGame } from '../core/store'
import { buildReview, dueCards, conceptLabel, openMistakes, type ReviewMode } from '../core/review'
import { fmtInterval, knowledgeState, fmtDue } from '../core/srs'
import type { Card, Task } from '../core/types'
import TaskRunner, { type TaskResult } from './tasks'
import { KBadge, Panel, Bar } from './common'
import { useNow } from './hooks'

export default function Review() {
  const [sp, setSp] = useSearchParams()
  const mode = sp.get('mode') as ReviewMode | null
  const s = useGame(g => g.s); const now = useNow()
  const due = dueCards(s, now).length; const mistakes = openMistakes(s).length
  const learned = Object.keys(s.cards).length
  if (!mode) {
    const opts: { m: ReviewMode; title: string; icon: any; desc: string; n: string }[] = [
      { m: 'due', title: 'Fällige Wiederholung', icon: Repeat, desc: 'Konzepte, deren Wiederholungstermin erreicht ist – überfällige und schwächere zuerst.', n: `${due} fällig` },
      { m: 'weak', title: 'Schwächen trainieren', icon: Target, desc: 'Gezielt Aufgaben, die du falsch beantwortet hast, und Konzepte mit Rückfällen.', n: `${mistakes} offene Fehlerpunkte` },
      { m: 'mixed', title: 'Gemischte Prüfung', icon: Shuffle, desc: 'Kapitelübergreifende Aufgaben, die mehrere Konzepte verknüpfen (z. B. etcd + API-Server + Scheduler).', n: 'Querschnitt' },
    ]
    return (
      <div className="max-w-3xl">
        <div className="label">Wiederholung</div><h1 className="text-2xl font-bold mb-1">Wissen festigen</h1>
        <p className="text-dim text-sm mb-5">Eine Mission abzuschließen bedeutet noch nicht, ein Thema zu beherrschen. Erst richtige Antworten in späteren Wiederholungen machen aus „gerade gelernt“ → „sicher“ → „langfristig beherrscht“.</p>
        {learned === 0 && <Panel className="p-5 mb-4 text-sm"><Brain className="text-accent mb-2" />Du hast noch keine Konzepte gelernt. <Link to="/map" className="text-accent underline">Starte deine erste Mission</Link> – danach erscheinen hier Wiederholungen.</Panel>}
        <div className="grid gap-3">
          {opts.map(o => (
            <button key={o.m} disabled={learned === 0} onClick={() => setSp({ mode: o.m })} className="panel panel-hover p-5 text-left flex gap-4 items-center disabled:opacity-40">
              <o.icon className="text-accent shrink-0" size={26} /><div className="flex-1"><div className="font-semibold">{o.title}</div><div className="text-sm text-dim">{o.desc}</div></div><div className="text-xs text-warn font-semibold shrink-0">{o.n}</div><ChevronRight size={18} />
            </button>))}
        </div>
      </div>
    )
  }
  return <Session mode={mode} key={mode} onExit={() => setSp({})} />
}

function Session({ mode, onExit }: { mode: ReviewMode; onExit: () => void }) {
  const s0 = useGame(g => g.s); const nowFn = useGame(g => g.now)
  const reviewAnswer = useGame(g => g.reviewAnswer); const taskResult = useGame(g => g.taskResult); const finishReview = useGame(g => g.finishReview)
  const queue = useMemo<Task[]>(() => buildReview(s0, nowFn(), mode, 8), [])
  const before = useMemo(() => structuredClone(s0.cards), [])
  const [i, setI] = useState(0); const [ok, setOk] = useState(0); const [xp, setXp] = useState(0)
  const [done, setDone] = useState(false); const [bonus, setBonus] = useState(0)
  const s = useGame(g => g.s)

  if (!queue.length) return (
    <Panel className="p-6 max-w-xl"><h2 className="text-xl font-bold mb-2">Gerade nichts zu wiederholen</h2>
      <p className="text-dim text-sm mb-4">Es sind keine passenden Aufgaben fällig. Das ist gut – komm später wieder oder starte eine gemischte Prüfung.</p><button className="btn" onClick={onExit}>Zurück</button></Panel>)

  const resolved = (t: Task, r: TaskResult) => {
    taskResult(t, r.grade, 'review'); const res = reviewAnswer(t, r.grade); setXp(x => x + res.xp)
    const o = ok + (r.grade === 'again' ? 0 : 1); setOk(o)
    if (i + 1 < queue.length) setI(i + 1)
    else { const rw = finishReview(queue.length, o); setBonus(rw.xp); setDone(true) }
  }

  if (done) {
    const ids = Array.from(new Set(queue.flatMap(t => t.concepts))).filter(c => s.cards[c])
    return (
      <div className="max-w-3xl space-y-4">
        <Panel className="p-6 text-center"><h2 className="text-2xl font-bold">Wiederholung abgeschlossen</h2><p className="text-dim mt-1">{ok} von {queue.length} Aufgaben richtig · +{xp + bonus} XP</p></Panel>
        <Panel className="p-5"><div className="label mb-3">Wie sich dein Wissensstand verändert hat</div>
          <div className="grid gap-2">{ids.map(c => { const a = before[c] as Card | undefined; const b = s.cards[c]; return (
            <div key={c} className="flex items-center gap-3 text-sm flex-wrap"><span className="flex-1 min-w-40">{conceptLabel(c)}</span><KBadge state={knowledgeState(a)} /><span className="text-faint">→</span><KBadge state={knowledgeState(b)} /><span className="text-xs text-faint w-40 text-right">nächste in {fmtInterval(b.intervalMin)}</span></div>) })}</div></Panel>
        <div className="flex gap-3"><button className="btn" onClick={onExit}>Fertig</button><Link to="/plan" className="btn">Lernplan ansehen</Link></div>
      </div>)
  }
  const t = queue[i]
  return (
    <div className="max-w-3xl mx-auto">
      <div className="flex justify-between items-center mb-2"><div className="label">{mode === 'due' ? 'Fällige Wiederholung' : mode === 'weak' ? 'Schwächen trainieren' : 'Gemischte Prüfung'}</div><div className="text-xs text-faint">{i + 1} / {queue.length}</div></div>
      <Bar pct={i / queue.length} className="mb-4" />
      <div className="text-xs text-faint mb-2">Geprüfte Konzepte: {t.concepts.map(conceptLabel).join(' · ')}</div>
      <TaskRunner key={t.id + i} task={t} context="review" label={`Wiederholung ${i + 1}/${queue.length}`} onResolved={r => resolved(t, r)} />
      <button className="text-xs text-faint underline mt-4" onClick={onExit}>Session abbrechen (bisherige Antworten sind gespeichert)</button>
    </div>
  )
}
