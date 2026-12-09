import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import { ArrowRight, Flame, Repeat, Skull, Play, Zap, Coins, Trophy, Map, Sparkles } from 'lucide-react'
import { useGame } from '../core/store'
import { levelProgress, rankName } from '../core/progression'
import { dueCards, upcoming, conceptLabel, openMistakes } from '../core/review'
import { nextMission, nextBossZone, zoneProgress, zoneUnlocked } from '../core/unlock'
import { fmtDue, STATE_LABEL, knowledgeState } from '../core/srs'
import { ACHIEVEMENTS, conceptCounts } from '../core/achievements'
import { SKILLS, skillProgress } from '../core/skills'
import { ZONES, zoneById, CONCEPTS } from '../content'
import { Avatar } from './Profile'
import { Bar, Icon, KBadge, Panel, Md } from './common'
import { useNow } from './hooks'

export default function Dashboard() {
  const s = useGame(g => g.s); const now = useNow()
  const lp = levelProgress(s.xp)
  const due = dueCards(s, now); const up = upcoming(s, now, 4)
  const nm = nextMission(s); const nb = nextBossZone(s)
  const counts = conceptCounts(s)
  const recentAch = Object.entries(s.achievements).sort((a, b) => b[1] - a[1]).slice(0, 4)
  const mistakes = openMistakes(s)

  const next = due.length >= 3 || (!nm && !nb && due.length > 0)
    ? { kind: 'review' as const, title: `${due.length} Wiederholung${due.length > 1 ? 'en' : ''} fällig`, text: 'Wissen festigt sich nur durch Wiederholen – das Fällige zuerst, solange es noch frisch ist.', to: '/review', cta: 'Wiederholung starten' }
    : nb ? { kind: 'boss' as const, title: `Bosskampf bereit: ${zoneById(nb).title}`, text: 'Alle Missionen des Sektors sind abgeschlossen. Kombiniere dein Wissen im Bosskampf.', to: `/boss/${nb}`, cta: 'Kampf beginnen' }
    : nm ? { kind: 'mission' as const, title: nm.title, text: nm.alert, to: `/mission/${nm.id}`, cta: s.missions[nm.id] ? 'Erneut spielen' : 'Mission starten' }
    : due.length ? { kind: 'review' as const, title: `${due.length} Wiederholung${due.length > 1 ? 'en' : ''} fällig`, text: 'Neue Sektoren werden mit weiteren Kapiteln freigeschaltet. Bis dahin: Wissen festigen.', to: '/review', cta: 'Wiederholung starten' }
    : { kind: 'done' as const, title: 'Alle verfügbaren Missionen abgeschlossen', text: 'Weitere Sektoren sind erfasst, aber noch nicht rekonstruiert. Nutze Wiederholungen und gemischte Prüfungen, um das Wissen langfristig zu festigen.', to: '/review', cta: 'Gemischte Prüfung' }

  return (
    <div className="space-y-5 max-w-6xl">
      <div className="grid lg:grid-cols-3 gap-5">
        <Panel className="p-5 lg:col-span-1">
          <div className="flex items-center gap-4">
            <Avatar size={64} />
            <div className="min-w-0"><div className="text-lg font-bold truncate">{s.profile.name}</div><div className="text-sm text-accent">{s.profile.title}</div><div className="text-xs text-faint">{rankName(lp.level)}</div></div>
          </div>
          <div className="mt-4 flex items-end justify-between"><div><div className="label">Level</div><div className="text-3xl font-bold">{lp.level}</div></div><div className="text-right text-xs text-dim mono">{lp.into} / {lp.span} XP</div></div>
          <Bar pct={lp.pct} className="mt-1.5 h-2" />
          <div className="grid grid-cols-3 gap-2 mt-4 text-center">
            <div className="rounded-lg bg-white/4 py-2"><Zap size={14} className="mx-auto text-accent" /><div className="font-bold mt-0.5">{s.xp}</div><div className="label !text-[9px]">XP</div></div>
            <div className="rounded-lg bg-white/4 py-2"><Coins size={14} className="mx-auto text-warn" /><div className="font-bold mt-0.5">{s.credits}</div><div className="label !text-[9px]">Credits</div></div>
            <div className="rounded-lg bg-white/4 py-2"><Flame size={14} className="mx-auto text-bad" /><div className="font-bold mt-0.5">{s.streak.days}</div><div className="label !text-[9px]">Tage-Serie</div></div>
          </div>
        </Panel>

        <Panel className="p-5 lg:col-span-2 relative overflow-hidden flex flex-col">
          <div className="absolute inset-0 grid-bg opacity-40" />
          <div className="relative flex-1 flex flex-col">
            <div className="label flex items-center gap-2"><Sparkles size={13} />Dein nächster Schritt</div>
            <h2 className="text-2xl font-bold mt-2">{next.title}</h2>
            <p className="mono text-sm text-dim mt-2 leading-relaxed line-clamp-4">{next.text}</p>
            <div className="mt-auto pt-5 flex gap-3 flex-wrap items-center">
              <Link to={next.to} className="btn btn-primary">{next.kind === 'review' ? <Repeat size={16} /> : next.kind === 'boss' ? <Skull size={16} /> : <Play size={16} />}{next.cta}</Link>
              {next.kind !== 'review' && due.length > 0 && <Link to="/review" className="btn"><Repeat size={16} />{due.length} Wiederholung{due.length > 1 ? 'en' : ''} fällig</Link>}
              <Link to="/map" className="btn btn-ghost"><Map size={16} />Weltkarte</Link>
            </div>
          </div>
        </Panel>
      </div>

      <div className="grid lg:grid-cols-3 gap-5">
        <Panel className="p-5">
          <div className="flex items-center justify-between mb-3"><div className="label">Nächste Wiederholungen</div><Link to="/plan" className="text-xs text-accent">Lernplan →</Link></div>
          {due.length === 0 && up.length === 0 && <p className="text-sm text-faint">Noch keine Konzepte gelernt. Schließe deine erste Mission ab – danach beginnt dein Wiederholungsplan.</p>}
          <ul className="space-y-2">
            {due.slice(0, 3).map(c => <li key={c.conceptId} className="flex items-center gap-2 text-sm"><span className="w-2 h-2 rounded-full bg-warn" /><span className="flex-1 truncate">{conceptLabel(c.conceptId)}</span><span className="text-warn text-xs font-semibold">fällig</span></li>)}
            {up.map(c => <li key={c.conceptId} className="flex items-center gap-2 text-sm"><span className="w-2 h-2 rounded-full bg-white/20" /><span className="flex-1 truncate text-dim">{conceptLabel(c.conceptId)}</span><span className="text-faint text-xs">{fmtDue(c.due, now)}</span></li>)}
          </ul>
          {due.length > 0 && <Link to="/review" className="btn mt-4 w-full justify-center">Jetzt wiederholen<ArrowRight size={15} /></Link>}
          {mistakes.length > 0 && <div className="text-xs text-faint mt-3">{mistakes.length} offene Fehlerpunkte im <Link className="underline" to="/plan">Lernplan</Link></div>}
        </Panel>

        <Panel className="p-5">
          <div className="label mb-3">Wissensstatus ({CONCEPTS.length} Konzepte)</div>
          {(['mastered', 'secure', 'reviewing', 'learned', 'new'] as const).map(k => (
            <div key={k} className="flex items-center gap-3 mb-2"><div className="w-36"><KBadge state={k} /></div><Bar pct={CONCEPTS.length ? counts[k] / CONCEPTS.length : 0} className="flex-1" color={k === 'mastered' ? 'bg-accent' : k === 'secure' ? 'bg-ok' : k === 'reviewing' ? 'bg-warn' : k === 'learned' ? 'bg-info' : 'bg-white/20'} /><span className="mono text-xs w-5 text-right">{counts[k]}</span></div>
          ))}
          <p className="text-[11px] text-faint mt-3">„Sicher“ und „Langfristig“ erreichst du nur durch erfolgreiche Wiederholungen – nicht durch das Abschließen einer Mission.</p>
        </Panel>

        <Panel className="p-5">
          <div className="flex items-center justify-between mb-3"><div className="label">Skill Tree</div><Link to="/skills" className="text-xs text-accent">Öffnen →</Link></div>
          <div className="space-y-2">
            {SKILLS.map(sk => { const p = skillProgress(s, sk.id); return (
              <div key={sk.id} className="flex items-center gap-2 text-xs"><Icon name={sk.icon} size={14} className="text-accent shrink-0" /><span className="w-40 truncate">{sk.name.replace('Kubernetes ', '')}</span><div className="flex gap-0.5 flex-1">{p.nodesUnlocked.map((u, i) => <span key={i} className={`h-1.5 flex-1 rounded-sm ${u ? 'bg-accent' : 'bg-white/10'}`} />)}</div></div>
            ) })}
          </div>
        </Panel>
      </div>

      <div className="grid lg:grid-cols-3 gap-5">
        <Panel className="p-5 lg:col-span-2">
          <div className="flex items-center justify-between mb-3"><div className="label">Freigeschaltete Kapitel</div><Link to="/map" className="text-xs text-accent">Weltkarte →</Link></div>
          <div className="grid sm:grid-cols-3 gap-2">
            {ZONES.map(z => { const un = zoneUnlocked(s, z); const pr = zoneProgress(s, z.id); return (
              <Link key={z.id} to={`/zone/${z.id}`} className={`rounded-lg border p-2.5 text-xs ${un ? 'border-line hover:border-accent/50' : 'border-line/50 opacity-45'} ${pr.bossDone ? 'bg-ok/5' : ''}`}>
                <div className="flex items-center gap-2"><Icon name={z.icon} size={14} className={pr.bossDone ? 'text-ok' : un ? 'text-accent' : 'text-faint'} /><span className="font-semibold truncate">{z.index}. {z.title}</span></div>
                <Bar pct={pr.pct} className="mt-2" color={pr.bossDone ? 'bg-ok' : 'bg-accent'} />
              </Link>) })}
          </div>
        </Panel>
        <Panel className="p-5">
          <div className="label mb-3 flex items-center gap-2"><Trophy size={13} />Letzte Erfolge</div>
          {recentAch.length === 0 && <p className="text-sm text-faint">Noch keine Erfolge. Der erste wartet nach deiner ersten Mission.</p>}
          <ul className="space-y-2">{recentAch.map(([id]) => { const a = ACHIEVEMENTS.find(x => x.id === id)!; return <li key={id} className="flex gap-3 items-center"><div className="w-8 h-8 rounded-lg bg-warn/10 border border-warn/40 text-warn flex items-center justify-center"><Icon name={a.icon} size={16} /></div><div className="min-w-0"><div className="text-sm font-semibold truncate">{a.name}</div><div className="text-xs text-faint truncate">{a.desc}</div></div></li> })}</ul>
          {s.log.length > 0 && <div className="mt-4 pt-3 border-t border-line"><div className="label mb-1.5">Aktivität</div>{s.log.slice(-3).reverse().map((l, i) => <div key={i} className="text-xs text-dim truncate">• {l.text}</div>)}</div>}
        </Panel>
      </div>
    </div>
  )
}
