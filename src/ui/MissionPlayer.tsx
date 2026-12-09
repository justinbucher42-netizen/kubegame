import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowLeft, BookOpen, ChevronRight, Gift, Scroll, Swords, Trophy, X, Zap, RotateCcw, Award } from 'lucide-react'
import { missionById, missionsOfZone, zoneById, sourcePagesOfZone } from '../content'
import { sourceUrl } from '../content/sourceMap'
import { useGame, type Reward } from '../core/store'
import { missionStatus } from '../core/unlock'
import { ACHIEVEMENTS } from '../core/achievements'
import type { Grade } from '../core/srs'
import type { Mission, Task } from '../core/types'
import TaskRunner, { type TaskResult } from './tasks'
import { Block } from './theory'
import { Bar, Diff, Icon, LevelBadge, Md, Panel } from './common'
import { sfx } from '../core/sound'

type Phase = 'story' | 'theory' | 'challenge' | 'quiz' | 'quizfail' | 'reward'
const PHASES: { id: Phase | 'x'; label: string; letter: string }[] = [
  { id: 'story', label: 'Auftrag', letter: 'A' }, { id: 'theory', label: 'Wissen', letter: 'B' }, { id: 'challenge', label: 'Herausforderung', letter: 'C' }, { id: 'quiz', label: 'Wissenstest', letter: 'D' }, { id: 'reward', label: 'Belohnung', letter: 'E' },
]
export const gradeScore = (g: Grade) => (g === 'good' ? 1 : g === 'hard' ? 0.5 : 0)

export function aggregateGrades(concepts: string[], results: { task: Task; r: TaskResult }[]): Record<string, Grade> {
  const out: Record<string, Grade> = {}
  for (const c of concepts) {
    const rs = results.filter(x => x.task.concepts.includes(c))
    if (!rs.length) { out[c] = 'hard'; continue }
    const avg = rs.reduce((n, x) => n + gradeScore(x.r.grade), 0) / rs.length
    out[c] = avg >= 0.75 ? 'good' : avg >= 0.4 ? 'hard' : 'again'
  }
  return out
}

export default function MissionPlayer() {
  const { id } = useParams()
  const m = missionById(id ?? '')
  const s = useGame(g => g.s)
  if (!m) return <Panel className="p-6">Mission nicht gefunden. <Link to="/map" className="text-accent underline">Zur Weltkarte</Link></Panel>
  if (missionStatus(s, m) === 'locked') return <Panel className="p-6">Diese Mission ist noch gesperrt. Schließe zuerst die vorherige Mission ab. <Link to="/map" className="text-accent underline">Zur Weltkarte</Link></Panel>
  return <Player key={m.id} m={m} />
}

function Player({ m }: { m: Mission }) {
  const nav = useNavigate()
  const completeMission = useGame(g => g.completeMission)
  const taskResult = useGame(g => g.taskResult)
  const replay = useGame(g => !!g.s.missions[m.id])
  const [phase, setPhase] = useState<Phase>('story')
  const [tp, setTp] = useState(0)
  const [ci, setCi] = useState(0)
  const [qi, setQi] = useState(0)
  const [chRes, setChRes] = useState<{ task: Task; r: TaskResult }[]>([])
  const [qzRes, setQzRes] = useState<{ task: Task; r: TaskResult }[]>([])
  const [qzRuns, setQzRuns] = useState(0)
  const [reward, setReward] = useState<Reward | null>(null)
  const zone = zoneById(m.zoneId)
  useEffect(() => { window.scrollTo({ top: 0 }) }, [phase, tp, ci, qi])

  const resolved = (t: Task, r: TaskResult, list: 'ch' | 'qz') => {
    taskResult(t, r.grade, 'mission')
    if (list === 'ch') { setChRes(x => [...x, { task: t, r }]); if (ci + 1 < m.challenges.length) setCi(ci + 1); else { setPhase('quiz'); setQi(0) } }
    else {
      const all = [...qzRes, { task: t, r }]; setQzRes(all)
      if (qi + 1 < m.quiz.length) setQi(qi + 1)
      else {
        const score = all.reduce((n, x) => n + gradeScore(x.r.grade), 0) / all.length
        if (score >= 0.6) finish(all); else setPhase('quizfail')
      }
    }
  }
  const finish = (quiz: { task: Task; r: TaskResult }[]) => {
    const all = [...chRes, ...quiz]
    const grades = aggregateGrades(m.concepts.map(c => c.id), all)
    const wrong = all.reduce((n, x) => n + x.r.attempts, 0)
    const firstTry = all.filter(x => x.r.attempts === 0 && !x.r.hinted).length
    setReward(completeMission(m, { firstTry, total: all.length, wrong, grades }))
    setPhase('reward')
  }

  const idx = phase === 'quizfail' ? 3 : PHASES.findIndex(p => p.id === phase)
  const next = missionsOfZone(m.zoneId).find(x => x.order === m.order + 1)

  return (
    <div className="max-w-4xl mx-auto">
      <div className="flex items-center gap-3 mb-4">
        <Link to={`/zone/${zone.id}`} className="btn btn-ghost px-2" aria-label="Mission verlassen"><X size={18} /></Link>
        <div className="min-w-0">
          <div className="label truncate">{zone.sector} · Quelle {m.sourceId}{replay ? ' · Wiederholung (reduzierte XP)' : ''}</div>
          <h1 className="text-xl font-bold truncate">{m.title}</h1>
        </div>
      </div>
      <div className="flex gap-1.5 mb-6" aria-label="Missionsphasen">
        {PHASES.map((p, i) => (
          <div key={p.id} className="flex-1"><div className={`h-1 rounded ${i <= idx ? 'bg-accent' : 'bg-white/10'}`} /><div className={`text-[11px] mt-1 ${i === idx ? 'text-accent' : 'text-faint'}`}>{p.letter} · {p.label}</div></div>
        ))}
      </div>

      <AnimatePresence mode="wait">
        <motion.div key={phase + tp + ci + qi + qzRuns} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}>
          {phase === 'story' && (
            <Panel className="p-6 relative overflow-hidden">
              <div className="absolute inset-0 grid-bg opacity-50" />
              <div className="relative">
                <div className="flex items-center gap-2 text-bad text-xs font-bold tracking-widest mb-3"><span className="w-2 h-2 rounded-full bg-bad pulse" />EINGEHENDE MELDUNG</div>
                <p className="text-lg leading-relaxed mono text-ink">{m.alert}</p>
                <p className="mt-4 text-dim leading-relaxed">{m.briefing}</p>
                <div className="flex gap-4 mt-5 text-xs text-faint items-center flex-wrap"><span>Schwierigkeit <Diff n={m.difficulty} /></span><span>≈ {m.minutes} Min.</span><span>{m.theory.length} Wissens-Karten · {m.challenges.length} Aufgaben · {m.quiz.length} Testfragen</span></div>
                <div className="mt-6 flex gap-3 items-center"><button className="btn btn-primary" onClick={() => { sfx.click(); setPhase('theory') }}>Auftrag annehmen <ChevronRight size={16} /></button>
                  <a className="text-xs text-faint underline" href={sourceUrl(m.sourceId)} target="_blank" rel="noreferrer">Originalquelle {m.sourceId}</a></div>
              </div>
            </Panel>
          )}

          {phase === 'theory' && (
            <div>
              <Panel className="p-6">
                <div className="flex items-center justify-between gap-3 mb-1"><div className="label">Wissenskarte {tp + 1} / {m.theory.length}</div><LevelBadge level={m.theory[tp].level} /></div>
                <h2 className="text-2xl font-bold mb-2">{m.theory[tp].title}</h2>
                {m.theory[tp].blocks.map((b, i) => <Block key={i} b={b} />)}
              </Panel>
              <div className="flex justify-between mt-4">
                <button className="btn" onClick={() => tp === 0 ? setPhase('story') : setTp(tp - 1)}><ArrowLeft size={16} />Zurück</button>
                <button className="btn btn-primary" onClick={() => tp + 1 < m.theory.length ? setTp(tp + 1) : (setPhase('challenge'), setCi(0))}>{tp + 1 < m.theory.length ? 'Weiter' : 'Zur Herausforderung'} <ChevronRight size={16} /></button>
              </div>
            </div>
          )}

          {phase === 'challenge' && <TaskRunner key={m.challenges[ci].id + chRes.length} task={m.challenges[ci]} context="mission" label={`Herausforderung ${ci + 1}/${m.challenges.length}`} onResolved={r => resolved(m.challenges[ci], r, 'ch')} />}
          {phase === 'quiz' && <TaskRunner key={m.quiz[qi].id + qzRuns} task={m.quiz[qi]} context="mission" label={`Wissenstest ${qi + 1}/${m.quiz.length}`} onResolved={r => resolved(m.quiz[qi], r, 'qz')} />}

          {phase === 'quizfail' && (
            <Panel className="p-6">
              <h2 className="text-xl font-bold mb-2">Noch nicht sicher genug</h2>
              <p className="text-dim mb-4">Du hast weniger als 60 % des Tests sicher gelöst. Das ist okay – Fehler gehören zum Lernen. Sieh dir die Theorie noch einmal an und versuche es erneut. Die betroffenen Konzepte wurden für deine Wiederholungsplanung markiert.</p>
              <div className="flex gap-3 flex-wrap">
                <button className="btn" onClick={() => { setPhase('theory'); setTp(0) }}><BookOpen size={16} />Theorie wiederholen</button>
                <button className="btn btn-primary" onClick={() => { setQzRes([]); setQi(0); setQzRuns(n => n + 1); setPhase('quiz') }}><RotateCcw size={16} />Test erneut versuchen</button>
              </div>
            </Panel>
          )}

          {phase === 'reward' && reward && <RewardView m={m} reward={reward} nextId={next?.id} onMap={() => nav(`/zone/${zone.id}`)} onNext={() => next && nav(`/mission/${next.id}`)} onBoss={() => nav(`/boss/${zone.id}`)} />}
        </motion.div>
      </AnimatePresence>
    </div>
  )
}

function RewardView({ m, reward, nextId, onMap, onNext, onBoss }: { m: Mission; reward: Reward; nextId?: string; onMap: () => void; onNext: () => void; onBoss: () => void }) {
  const s = useGame(g => g.s)
  const allDone = missionsOfZone(m.zoneId).every(x => s.missions[x.id])
  return (
    <div className="space-y-4">
      <Panel className="p-6 text-center relative overflow-hidden">
        <div className="absolute inset-0 grid-bg opacity-40" />
        <div className="relative">
          <motion.div initial={{ scale: 0.5, rotate: -20 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring' }} className="inline-flex w-16 h-16 rounded-2xl bg-accent/15 border border-accent/50 items-center justify-center text-accent mb-3"><Trophy size={32} /></motion.div>
          <h2 className="text-2xl font-bold">Mission abgeschlossen</h2>
          <div className="flex justify-center gap-8 mt-4">
            <div><div className="text-3xl font-bold text-accent flex items-center gap-1 justify-center"><Zap size={22} />+{reward.xp}</div><div className="label">XP</div></div>
            <div><div className="text-3xl font-bold text-warn">+{reward.credits}</div><div className="label">Credits</div></div>
          </div>
          {reward.replay && <p className="text-xs text-faint mt-2">Wiederholte Mission: reduzierte XP, keine Credits – echtes Wissen kommt durch Wiederholungen im Lernplan.</p>}
          {reward.levelAfter > reward.levelBefore && <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mt-4 inline-block px-4 py-1.5 rounded-full bg-accent/15 border border-accent text-accent font-semibold">Level-Up! Du bist jetzt Level {reward.levelAfter}</motion.div>}
          {m.reward.item && !reward.replay && <div className="mt-4 text-sm flex justify-center items-center gap-2 text-ink"><Gift size={16} className="text-accent" />Neue Ausrüstung: <b>{m.reward.item}</b></div>}
          {reward.newTitles.length > 0 && <div className="mt-2 text-sm text-ok"><Award size={14} className="inline mr-1" />Neuer Titel: <b>{reward.newTitles.join(', ')}</b></div>}
          {reward.newAchievements.map(a => <div key={a} className="mt-2 text-sm text-warn flex gap-2 items-center justify-center"><Icon name={ACHIEVEMENTS.find(x => x.id === a)?.icon ?? 'star'} size={16} />Erfolg: {ACHIEVEMENTS.find(x => x.id === a)?.name}</div>)}
        </div>
      </Panel>
      <Panel className="p-5">
        <div className="label mb-2 flex items-center gap-2"><Scroll size={14} />Story</div>
        <p className="mono text-sm text-dim leading-relaxed">{m.reward.lore}</p>
      </Panel>
      <Panel className="p-5">
        <div className="label mb-2">Zusammenfassung des Gelernten</div>
        <ul className="space-y-1.5 text-sm">{m.summary.map((x, i) => <li key={i} className="flex gap-2"><span className="text-accent">▸</span><Md text={x} /></li>)}</ul>
        <div className="mt-4 pt-3 border-t border-line text-xs text-faint">Wissensstatus: „Gerade gelernt“. Erst in Wiederholungen (erste in ca. 10 Minuten, dann 1 Tag, 3 Tage, 1 Woche …) wird daraus gesichertes Wissen.</div>
      </Panel>
      <div className="flex gap-3 flex-wrap">
        <button className="btn" onClick={onMap}>Zur Zone</button>
        {nextId ? <button className="btn btn-primary" onClick={onNext}>Nächste Mission <ChevronRight size={16} /></button>
          : allDone && !reward.replay ? <button className="btn btn-primary" onClick={onBoss}><Swords size={16} />Zum Bosskampf</button> : null}
      </div>
    </div>
  )
}
