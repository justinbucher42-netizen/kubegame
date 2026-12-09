import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import { ChevronRight, Skull, Star, X, Zap, Shield } from 'lucide-react'
import { bossByZone, zoneById } from '../content'
import { useGame, type Reward } from '../core/store'
import { bossStatus } from '../core/unlock'
import type { Boss, Task } from '../core/types'
import TaskRunner, { type TaskResult } from './tasks'
import { aggregateGrades } from './MissionPlayer'
import { Bar, Panel } from './common'
import { sfx } from '../core/sound'

export default function BossPlayer() {
  const { zone } = useParams()
  const boss = bossByZone(zone ?? '')
  const s = useGame(g => g.s)
  if (!boss) return <Panel className="p-6">Für diese Zone gibt es noch keinen Bosskampf. <Link to="/map" className="text-accent underline">Zur Weltkarte</Link></Panel>
  const st = bossStatus(s, boss.zoneId)
  if (st === 'locked') return <Panel className="p-6">Der Boss ist noch versiegelt: Schließe zuerst alle Missionen dieser Zone ab. <Link to={`/zone/${boss.zoneId}`} className="text-accent underline">Zur Zone</Link></Panel>
  return <Fight key={boss.zoneId} boss={boss} />
}

function Fight({ boss }: { boss: Boss }) {
  const nav = useNavigate()
  const defeatBoss = useGame(g => g.defeatBoss)
  const taskResult = useGame(g => g.taskResult)
  const [stage, setStage] = useState(-1) // -1 Intro
  const [wrong, setWrong] = useState(0)
  const [res, setRes] = useState<{ task: Task; r: TaskResult }[]>([])
  const [reward, setReward] = useState<Reward | null>(null)
  const zone = zoneById(boss.zoneId)
  const n = boss.stages.length
  const integrity = Math.max(0, 100 - wrong * 9)
  const bossHp = Math.max(0, 1 - Math.max(0, stage) / n)

  const resolved = (t: Task, r: TaskResult) => {
    taskResult(t, r.grade, 'boss')
    const all = [...res, { task: t, r }]; setRes(all)
    if (stage + 1 < n) { sfx.boss(); setStage(stage + 1); window.scrollTo({ top: 0 }) }
    else {
      const concepts = Array.from(new Set(all.flatMap(x => x.task.concepts)))
      const grades = aggregateGrades(concepts, all)
      setReward(defeatBoss(boss, { wrong: all.reduce((a, x) => a + x.r.attempts, 0), grades }))
      setStage(n)
    }
  }

  return (
    <div className="max-w-4xl mx-auto">
      <div className="flex items-center gap-3 mb-4">
        <Link to={`/zone/${zone.id}`} className="btn btn-ghost px-2" aria-label="Kampf verlassen"><X size={18} /></Link>
        <div><div className="label text-bad">BOSSKAMPF · {zone.sector}</div><h1 className="text-xl font-bold">{boss.name}</h1></div>
      </div>

      {stage >= 0 && stage < n && (
        <div className="grid sm:grid-cols-2 gap-3 mb-5">
          <div><div className="flex justify-between text-xs mb-1"><span className="text-bad font-semibold flex items-center gap-1"><Skull size={13} />{boss.name}</span><span className="text-faint">Phase {stage + 1}/{n}</span></div><Bar pct={bossHp} color="bg-bad" /></div>
          <div><div className="flex justify-between text-xs mb-1"><span className="text-ok font-semibold flex items-center gap-1"><Shield size={13} />Cluster-Integrität</span><span className="text-faint">{integrity} %</span></div><Bar pct={integrity / 100} color="bg-ok" /></div>
        </div>
      )}

      {stage === -1 && (
        <Panel className="p-6 border-bad/40 relative overflow-hidden">
          <div className="absolute inset-0 grid-bg opacity-40" />
          <div className="relative">
            <motion.div initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="w-16 h-16 rounded-2xl bg-bad/15 border border-bad/50 text-bad flex items-center justify-center mb-4"><Skull size={32} /></motion.div>
            <h2 className="text-2xl font-bold text-bad">{boss.name}</h2>
            <p className="text-dim italic mb-3">{boss.tagline}</p>
            <p className="mono text-sm leading-relaxed">{boss.intro}</p>
            <ul className="text-sm text-dim mt-4 space-y-1 list-disc pl-5"><li>{n} Phasen – verschiedene Aufgabentypen, die Wissen aus der ganzen Zone kombinieren.</li><li>Fehler senken die Cluster-Integrität, beenden den Kampf aber nie. Du bekommst Hinweise und Erklärungen.</li><li>Weniger Fehlversuche = mehr Sterne und XP.</li></ul>
            <button className="btn btn-primary mt-5" onClick={() => { sfx.boss(); setStage(0) }}>Kampf beginnen <ChevronRight size={16} /></button>
          </div>
        </Panel>
      )}

      {stage >= 0 && stage < n && (
        <div>
          <Panel className="p-4 mb-3"><div className="label mb-1">{boss.stages[stage].title}</div><p className="mono text-sm text-dim">{boss.stages[stage].story}</p></Panel>
          <TaskRunner key={boss.stages[stage].task.id} task={boss.stages[stage].task} context="boss" label={`Phase ${stage + 1} · Boss-Herausforderung`} onWrongAttempt={() => setWrong(w => w + 1)} onResolved={r => resolved(boss.stages[stage].task, r)} />
        </div>
      )}

      {stage === n && reward && (
        <div className="space-y-4">
          <Panel className="p-6 text-center border-ok/40">
            <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring' }} className="flex justify-center gap-2 mb-3">
              {[1, 2, 3].map(i => <Star key={i} size={36} className={i <= (reward.stars ?? 1) ? 'text-warn fill-warn' : 'text-faint'} />)}
            </motion.div>
            <h2 className="text-2xl font-bold">Boss besiegt!</h2>
            <p className="text-sm text-dim mt-1">{wrong === 0 ? 'Makellos – keine Fehlversuche.' : `${wrong} Fehlversuche – jeder davon ist als Lernpunkt vorgemerkt.`}</p>
            <div className="flex justify-center gap-8 mt-4"><div><div className="text-3xl font-bold text-accent flex items-center gap-1"><Zap size={22} />+{reward.xp}</div><div className="label">XP</div></div><div><div className="text-3xl font-bold text-warn">+{reward.credits}</div><div className="label">Credits</div></div></div>
            {reward.replay && <p className="text-xs text-faint mt-2">Wiederholter Kampf: reduzierte XP.</p>}
            {reward.levelAfter > reward.levelBefore && <div className="mt-3 text-accent font-semibold">Level-Up! Level {reward.levelAfter}</div>}
            {reward.newTitles.length > 0 && <div className="mt-2 text-ok text-sm">Neuer Titel: <b>{reward.newTitles.join(', ')}</b></div>}
          </Panel>
          <Panel className="p-5"><div className="label mb-2">Story</div><p className="mono text-sm text-dim leading-relaxed">{boss.victory}</p></Panel>
          <div className="flex gap-3"><button className="btn" onClick={() => nav(`/zone/${zone.id}`)}>Zur Zone</button><button className="btn btn-primary" onClick={() => nav('/map')}>Weltkarte – neuer Sektor <ChevronRight size={16} /></button></div>
        </div>
      )}
    </div>
  )
}
