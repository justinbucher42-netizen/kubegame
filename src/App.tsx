import { useEffect, useState } from 'react'
import { NavLink, Route, Routes, Navigate, useLocation } from 'react-router-dom'
import { MotionConfig } from 'framer-motion'
import { BookOpen, Home, Map, Repeat, Settings as Cog, Sparkles, TrendingUp, User, ClipboardList, Cpu, GraduationCap } from 'lucide-react'
import { useGame } from './core/store'
import { SHOP } from './core/shop'
import { levelProgress } from './core/progression'
import { dueCards } from './core/review'
import { Bar } from './ui/common'
import { Avatar } from './ui/Profile'
import Dashboard from './ui/Dashboard'
import { WorldMap, ZonePage } from './ui/WorldMap'
import MissionPlayer from './ui/MissionPlayer'
import BossPlayer from './ui/BossPlayer'
import Review from './ui/Review'
import Plan from './ui/Plan'
import Exam from './ui/Exam'
import Skills from './ui/Skills'
import Profile from './ui/Profile'
import Codex, { CodexLesson } from './ui/Codex'
import Settings from './ui/Settings'
import { useNow } from './ui/hooks'

const NAV = [
  { to: '/', label: 'Dashboard', icon: Home, end: true }, { to: '/map', label: 'Weltkarte', icon: Map }, { to: '/review', label: 'Wiederholung', icon: Repeat },
  { to: '/plan', label: 'Lernplan', icon: ClipboardList }, { to: '/exam', label: 'Prüfung', icon: GraduationCap }, { to: '/skills', label: 'Skill Tree', icon: TrendingUp }, { to: '/codex', label: 'Codex', icon: BookOpen },
  { to: '/profile', label: 'Profil', icon: User }, { to: '/settings', label: 'Einstellungen', icon: Cog },
]

function Onboarding() {
  const finish = useGame(g => g.finishOnboarding); const [name, setName] = useState('')
  return (
    <div className="fixed inset-0 z-50 bg-bg/95 backdrop-blur flex items-center justify-center p-4 overflow-auto grid-bg">
      <div className="panel max-w-xl w-full p-7">
        <div className="w-14 h-14 rounded-2xl bg-accent/10 border border-accent/40 text-accent flex items-center justify-center mb-4"><Cpu size={28} /></div>
        <div className="label">Kubernetes Quest</div><h1 className="text-3xl font-bold mb-3">The Cluster Chronicles</h1>
        <p className="mono text-sm leading-relaxed text-dim">NEXUS, das riesige verteilte System, ist kollabiert. Anwendungen sind unerreichbar, Nodes fallen aus, Daten verschwinden. Du bist der neu rekrutierte Infrastructure Engineer. Stelle die Infrastruktur wieder her, verstehe Kubernetes wirklich – und übernimm Sektor für Sektor die Kontrolle.</p>
        <p className="text-sm text-dim mt-3">Jede Mission bringt echtes Fachwissen aus einer Kubernetes-Lernquelle. Wiederholungen sorgen dafür, dass es bleibt.</p>
        <label className="block mt-5 text-sm">Dein Rufzeichen<input autoFocus value={name} onChange={e => setName(e.target.value)} maxLength={24} placeholder="Operator" onKeyDown={e => e.key === 'Enter' && finish(name)} className="mt-1 w-full bg-raised border border-line rounded-lg px-3 py-2 outline-none focus:border-accent" /></label>
        <button className="btn btn-primary mt-4 w-full justify-center" onClick={() => finish(name)}><Sparkles size={16} />Verbindung aufbauen</button>
      </div>
    </div>
  )
}

export default function App() {
  const s = useGame(g => g.s); const now = useNow(); const loc = useLocation()
  const lp = levelProgress(s.xp); const due = dueCards(s, now).length
  useEffect(() => {
    const acc = SHOP.find(i => i.id === 'accent.' + s.profile.accent)?.value ?? '34 211 238'
    document.documentElement.style.setProperty('--accent-rgb', acc)
    document.documentElement.dataset.motion = s.settings.animations ? 'on' : 'off'
  }, [s.profile.accent, s.settings.animations])
  useEffect(() => { window.scrollTo({ top: 0 }) }, [loc.pathname])
  return (
    <MotionConfig reducedMotion={s.settings.animations ? 'user' : 'always'}>
      {!s.profile.onboarded && <Onboarding />}
      <div className="min-h-full flex flex-col md:flex-row">
        <aside className="md:w-60 md:h-screen md:sticky md:top-0 shrink-0 border-b md:border-b-0 md:border-r border-line bg-surface/80 backdrop-blur flex md:flex-col">
          <div className="hidden md:block p-5 pb-3"><div className="flex items-center gap-2 font-bold"><Cpu className="text-accent" size={20} />KUBERNETES QUEST</div><div className="label mt-0.5">The Cluster Chronicles</div></div>
          <nav aria-label="Hauptnavigation" className="flex md:flex-col gap-1 p-2 md:p-3 overflow-x-auto flex-1">
            {NAV.map(n => (
              <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => `flex items-center gap-3 px-3 py-2 rounded-lg text-sm whitespace-nowrap ${isActive ? 'bg-accent/12 text-accent font-semibold' : 'text-dim hover:text-ink hover:bg-white/5'}`}>
                <n.icon size={17} />{n.label}{n.to === '/review' && due > 0 && <span className="ml-auto text-[11px] bg-warn text-black rounded-full px-1.5 font-bold">{due}</span>}
              </NavLink>))}
          </nav>
          <NavLink to="/profile" className="hidden md:flex items-center gap-3 p-4 border-t border-line">
            <Avatar size={40} /><div className="min-w-0 flex-1"><div className="text-sm font-semibold truncate">{s.profile.name}</div><div className="text-[11px] text-faint">Level {lp.level} · {s.xp} XP</div><Bar pct={lp.pct} className="mt-1" /></div>
          </NavLink>
        </aside>
        <main className="flex-1 min-w-0 p-4 md:p-8 pb-16">
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/map" element={<WorldMap />} />
            <Route path="/zone/:id" element={<ZonePage />} />
            <Route path="/mission/:id" element={<MissionPlayer />} />
            <Route path="/boss/:zone" element={<BossPlayer />} />
            <Route path="/review" element={<Review />} />
            <Route path="/plan" element={<Plan />} />
            <Route path="/exam" element={<Exam />} />
            <Route path="/skills" element={<Skills />} />
            <Route path="/codex" element={<Codex />} />
            <Route path="/codex/:id" element={<CodexLesson />} />
            <Route path="/profile" element={<Profile />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
      </div>
    </MotionConfig>
  )
}
