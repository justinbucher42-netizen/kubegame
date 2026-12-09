import { Link, useNavigate, useParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import { ArrowRight, BookMarked, CheckCircle2, Lock, Play, Repeat, Skull, ExternalLink, Swords, Circle } from 'lucide-react'
import { ZONES, missionsOfZone, sourcePagesOfZone, bossByZone, zoneById, missionForSource } from '../content'
import { sourceUrl } from '../content/sourceMap'
import { useGame } from '../core/store'
import { bossStatus, missionStatus, zoneProgress, zoneUnlocked } from '../core/unlock'
import { dueCards, conceptZone } from '../core/review'
import { Bar, Diff, Icon, LevelBadge, Panel } from './common'
import { useNow } from './hooks'

const COLS = 6
function pos(i: number) {
  const row = Math.floor(i / COLS); const c = i % COLS; const col = row % 2 === 0 ? c : COLS - 1 - c
  return { x: 80 + col * 150, y: 80 + row * 190 }
}

export function WorldMap() {
  const s = useGame(g => g.s); const nav = useNavigate(); const now = useNow()
  const due = dueCards(s, now)
  const dueByZone: Record<string, number> = {}
  due.forEach(c => { const z = conceptZone(c.conceptId); if (z) dueByZone[z] = (dueByZone[z] ?? 0) + 1 })
  const cur = ZONES.find(z => zoneUnlocked(s, z) && !s.bosses[z.id] && missionsOfZone(z.id).length > 0)
  return (
    <div>
      <div className="mb-4"><div className="label">Weltkarte</div><h1 className="text-2xl font-bold">NEXUS · 18 Sektoren</h1>
        <p className="text-sm text-dim mt-1">Jeder Sektor ist ein Kapitel der Lernquelle. Besiege den Boss eines Sektors, um den nächsten zu öffnen.</p></div>
      <Panel className="p-3 overflow-x-auto">
        <svg viewBox="0 0 980 600" className="min-w-[760px] w-full" role="img" aria-label="Weltkarte mit 18 Sektoren">
          {ZONES.slice(0, -1).map((z, i) => { const a = pos(i), b = pos(i + 1); const open = !!s.bosses[z.id]
            return <line key={z.id} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={open ? 'rgb(var(--accent-rgb))' : '#243955'} strokeWidth={open ? 2.5 : 1.5} strokeDasharray={open ? '' : '5 6'} className={open ? '' : ''} /> })}
          {ZONES.map((z, i) => {
            const p = pos(i); const un = zoneUnlocked(s, z); const pr = zoneProgress(s, z.id); const isCur = cur?.id === z.id
            const r = 38; const circ = 2 * Math.PI * (r + 6)
            const stroke = pr.bossDone ? '#34d399' : un && !pr.sealed ? 'rgb(var(--accent-rgb))' : '#2a4262'
            const d = dueByZone[z.id]
            return (
              <g key={z.id} transform={`translate(${p.x},${p.y})`} style={{ cursor: 'pointer' }} onClick={() => nav(`/zone/${z.id}`)} tabIndex={0} role="link" aria-label={`Sektor ${z.index}: ${z.title}`} onKeyDown={e => e.key === 'Enter' && nav(`/zone/${z.id}`)} opacity={un ? 1 : 0.55}>
                <circle r={r + 6} fill="none" stroke="#14233a" strokeWidth="4" />
                <circle r={r + 6} fill="none" stroke={stroke} strokeWidth="4" strokeLinecap="round" strokeDasharray={`${circ * pr.pct} ${circ}`} transform="rotate(-90)" />
                <motion.circle r={r} fill="#0c1522" stroke={isCur ? 'rgb(var(--accent-rgb))' : '#1f3350'} strokeWidth={isCur ? 2 : 1.2} animate={isCur ? { r: [r, r + 3, r] } : {}} transition={{ repeat: Infinity, duration: 2 }} />
                <foreignObject x={-14} y={-24} width={28} height={28}><div className={`flex items-center justify-center ${pr.bossDone ? 'text-ok' : un ? 'text-accent' : 'text-faint'}`}><Icon name={z.icon} size={26} /></div></foreignObject>
                <text y={20} textAnchor="middle" fontSize="11" className="fill-dim" fontWeight="700" letterSpacing="1">{String(z.index).padStart(2, '0')}</text>
                <text y={r + 28} textAnchor="middle" fontSize="12" className="fill-ink" fontWeight="600">{z.title}</text>
                <text y={r + 43} textAnchor="middle" fontSize="10" className="fill-faint">{pr.sealed ? 'Quelle erfasst · versiegelt' : `${pr.done}/${pr.authored} Missionen${pr.bossDone ? ' · Boss ✓' : ''}`}</text>
                {!un && <foreignObject x={r - 22} y={-r - 2} width={22} height={22}><div className="text-faint"><Lock size={16} /></div></foreignObject>}
                {d ? <g transform={`translate(${r - 6},${-r + 4})`}><circle r="10" fill="#fbbf24" /><text y="4" textAnchor="middle" fontSize="11" fontWeight="800" fill="#1a1204">{d}</text></g> : null}
                {bossStatus(s, z.id) === 'available' && <g transform={`translate(${-r + 6},${-r + 4})`}><circle r="11" fill="#fb7185" className="pulse" /><text y="4" textAnchor="middle" fontSize="11">☠</text></g>}
              </g>
            )
          })}
        </svg>
      </Panel>
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-faint mt-3">
        <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-ok" />Boss besiegt</span>
        <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-accent" />Aktiv</span>
        <span className="flex items-center gap-1.5"><Lock size={12} />Gesperrt</span>
        <span className="flex items-center gap-1.5"><span className="w-3.5 h-3.5 rounded-full bg-warn text-[9px] text-black font-bold flex items-center justify-center">3</span>Wiederholungen fällig</span>
        <span className="flex items-center gap-1.5"><span className="w-3.5 h-3.5 rounded-full bg-bad text-[9px] flex items-center justify-center">☠</span>Bosskampf bereit</span>
        <span>„versiegelt“ = Quellseiten erfasst, Missionen noch nicht rekonstruiert (siehe Codex › Quellenatlas)</span>
      </div>
    </div>
  )
}

export function ZonePage() {
  const { id } = useParams(); const z = ZONES.find(x => x.id === id)
  const s = useGame(g => g.s); const now = useNow()
  if (!z) return <Panel className="p-6">Zone nicht gefunden. <Link to="/map" className="text-accent underline">Weltkarte</Link></Panel>
  const ms = missionsOfZone(z.id); const boss = bossByZone(z.id); const un = zoneUnlocked(s, z)
  const pages = sourcePagesOfZone(z.id); const sealed = pages.filter(p => !missionForSource(p.id))
  const pr = zoneProgress(s, z.id); const bs = bossStatus(s, z.id)
  const due = dueCards(s, now).filter(c => conceptZone(c.conceptId) === z.id).length
  const prev = z.index > 1 ? ZONES[z.index - 2] : null
  return (
    <div className="max-w-4xl">
      <Link to="/map" className="text-xs text-faint hover:text-ink">← Weltkarte</Link>
      <div className="flex items-start gap-4 mt-2 mb-5">
        <div className="w-14 h-14 rounded-2xl bg-accent/10 border border-accent/40 text-accent flex items-center justify-center shrink-0"><Icon name={z.icon} size={28} /></div>
        <div><div className="label">{z.sector}</div><h1 className="text-2xl font-bold">{z.title}</h1><p className="text-dim">{z.subtitle}</p></div>
      </div>
      <Panel className="p-5 mb-5"><p className="mono text-sm leading-relaxed text-dim">{z.story}</p><div className="mt-3"><Bar pct={pr.pct} /></div></Panel>
      {!un && <Panel className="p-5 mb-5 border-warn/40 text-sm flex gap-3"><Lock className="text-warn shrink-0" size={18} /><span>Dieser Sektor ist gesperrt. Besiege zuerst den Boss von <Link className="text-accent underline" to={`/zone/${prev!.id}`}>Sektor {prev!.index} · {prev!.title}</Link>.</span></Panel>}
      {due > 0 && <Link to="/review" className="panel panel-hover p-4 mb-5 flex items-center gap-3 border-warn/40"><Repeat className="text-warn" size={20} /><span className="text-sm"><b>{due} Konzept{due > 1 ? 'e' : ''}</b> aus diesem Sektor {due > 1 ? 'sind' : 'ist'} zur Wiederholung fällig.</span><ArrowRight size={16} className="ml-auto" /></Link>}

      <div className="label mb-2">Missionen</div>
      <div className="grid gap-2.5">
        {ms.map(m => {
          const st = missionStatus(s, m); const rec = s.missions[m.id]
          const body = (
            <div className={`panel p-4 flex items-center gap-4 ${st === 'locked' ? 'opacity-50' : 'panel-hover'}`}>
              <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border ${st === 'completed' ? 'border-ok/50 text-ok bg-ok/10' : st === 'available' ? 'border-accent/60 text-accent bg-accent/10 pulse' : 'border-line text-faint'}`}>
                {st === 'completed' ? <CheckCircle2 size={18} /> : st === 'available' ? <Play size={16} /> : <Lock size={16} />}
              </div>
              <div className="min-w-0 flex-1"><div className="font-semibold truncate">{m.order}. {m.title}</div>
                <div className="text-xs text-faint flex gap-3 mt-0.5 items-center flex-wrap"><span>Quelle {m.sourceId}</span><span>≈ {m.minutes} Min.</span><Diff n={m.difficulty} />{rec && <span className="text-ok">{rec.perfect ? 'fehlerfrei · ' : ''}{rec.plays}× gespielt</span>}</div></div>
              <span className="text-xs text-dim shrink-0">{st === 'completed' ? 'Erneut spielen' : st === 'available' ? 'Starten' : 'Gesperrt'}</span>
            </div>
          )
          return st === 'locked' ? <div key={m.id} aria-disabled>{body}</div> : <Link key={m.id} to={`/mission/${m.id}`}>{body}</Link>
        })}
        {boss && (() => {
          const body = (
            <div className={`panel p-4 flex items-center gap-4 border-bad/30 ${bs === 'locked' ? 'opacity-50' : 'panel-hover'}`}>
              <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border ${bs === 'defeated' ? 'border-ok/50 text-ok bg-ok/10' : bs === 'available' ? 'border-bad text-bad bg-bad/10 pulse' : 'border-line text-faint'}`}>{bs === 'locked' ? <Lock size={16} /> : <Skull size={18} />}</div>
              <div className="flex-1"><div className="font-semibold text-bad">BOSS · {boss.name}</div><div className="text-xs text-faint">{boss.stages.length} Phasen · kombiniert alle Konzepte dieser Zone{s.bosses[z.id] ? ` · beste Wertung ${'★'.repeat(s.bosses[z.id].bestStars)}` : ''}</div></div>
              <span className="text-xs text-dim">{bs === 'defeated' ? 'Erneut kämpfen' : bs === 'available' ? 'Kämpfen' : 'Alle Missionen nötig'}</span>
            </div>)
          return bs === 'locked' ? <div key="boss">{body}</div> : <Link key="boss" to={`/boss/${z.id}`}>{body}</Link>
        })()}
      </div>

      {sealed.length > 0 && (
        <div className="mt-6">
          <div className="label mb-2 flex items-center gap-2"><BookMarked size={13} />Noch nicht rekonstruiert ({sealed.length} Quellseiten)</div>
          <Panel className="p-4 mb-3 text-sm text-dim">Die Quellseiten dieses Sektors sind erfasst und analysiert, die zugehörigen Missionen aber noch nicht ins Spiel übertragen. Bis dahin findest du hier Lernziele und Originalverweis – es werden keine erfundenen Inhalte angezeigt.</Panel>
          <div className="grid gap-2">{sealed.map(p => (
            <div key={p.id} className="panel p-3 flex items-start gap-3">
              <Circle size={14} className="text-faint mt-1 shrink-0" strokeDasharray="3 3" />
              <div className="min-w-0 flex-1"><div className="text-sm font-semibold">{p.id} · {p.title}</div><div className="text-xs text-dim mt-0.5">{p.goals}</div><div className="flex gap-2 mt-1.5 items-center"><LevelBadge level={p.level} /><Diff n={p.difficulty} /></div></div>
              <a href={sourceUrl(p.id)} target="_blank" rel="noreferrer" className="text-xs text-faint hover:text-accent flex items-center gap-1 shrink-0"><ExternalLink size={12} />Quelle</a>
            </div>))}</div>
        </div>
      )}
    </div>
  )
}
