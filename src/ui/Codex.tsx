import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ExternalLink, Lock, Play, Search } from 'lucide-react'
import { MISSIONS, ZONES, CONCEPTS, SOURCE_PAGES, missionForSource, missionById, zoneById, missionOfConcept, sourcePagesOfZone } from '../content'
import { sourceUrl } from '../content/sourceMap'
import { useGame } from '../core/store'
import { missionStatus } from '../core/unlock'
import { knowledgeState } from '../core/srs'
import { Block } from './theory'
import { Diff, KBadge, LevelBadge, Md, Panel } from './common'

export default function Codex() {
  const [tab, setTab] = useState<'lessons' | 'concepts' | 'atlas'>('lessons')
  const [q, setQ] = useState('')
  const s = useGame(g => g.s)
  const ql = q.trim().toLowerCase()
  return (
    <div className="max-w-5xl">
      <div className="label">Codex</div><h1 className="text-2xl font-bold mb-1">Lerninhalte nachschlagen</h1>
      <p className="text-sm text-dim mb-4">Hier rufst du abgeschlossene oder freigeschaltete Lerninhalte jederzeit erneut auf – ohne Aufgaben und ohne XP. Der Quellenatlas zeigt, wie jede der 90 Seiten der Originalquelle ins Spiel übertragen wird.</p>
      <div className="flex gap-2 mb-4 flex-wrap items-center">
        {([['lessons', 'Lektionen'], ['concepts', 'Konzepte'], ['atlas', 'Quellenatlas (90 Seiten)']] as const).map(([k, l]) => <button key={k} onClick={() => setTab(k)} className={`btn ${tab === k ? 'btn-primary' : ''}`}>{l}</button>)}
        <div className="ml-auto relative"><Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-faint" /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Suchen …" aria-label="Suchen" className="bg-raised border border-line rounded-lg pl-8 pr-3 py-2 text-sm outline-none focus:border-accent" /></div>
      </div>

      {tab === 'lessons' && <div className="grid gap-2">{MISSIONS.filter(m => !ql || (m.title + m.concepts.map(c => c.title).join(' ')).toLowerCase().includes(ql)).map(m => { const st = missionStatus(s, m); const z = zoneById(m.zoneId); return (
        st === 'locked' ? <div key={m.id} className="panel p-4 opacity-50 flex gap-3 items-center"><Lock size={16} /><span>{m.sourceId} · {m.title}</span><span className="text-xs text-faint ml-auto">noch gesperrt</span></div> :
        <Link key={m.id} to={`/codex/${m.id}`} className="panel panel-hover p-4 flex gap-3 items-center"><span className="mono text-accent w-10">{m.sourceId}</span><div className="flex-1"><div className="font-semibold">{m.title}</div><div className="text-xs text-faint">{z.sector}</div></div><span className="text-xs text-dim">{st === 'completed' ? 'abgeschlossen' : 'verfügbar'}</span></Link>) })}</div>}

      {tab === 'concepts' && <div className="grid gap-2">{CONCEPTS.filter(c => !ql || (c.title + c.summary).toLowerCase().includes(ql)).map(c => { const m = missionOfConcept(c.id)!; const st = knowledgeState(s.cards[c.id]); const learned = !!s.cards[c.id]; return (
        <Panel key={c.id} className="p-4"><div className="flex items-center gap-3 mb-1"><span className="font-semibold flex-1">{c.title}</span><KBadge state={st} /></div>
          {learned ? <p className="text-sm text-dim"><Md text={c.summary} /></p> : <p className="text-sm text-faint">Wird in Mission „{m.title}“ gelernt.</p>}</Panel>) })}</div>}

      {tab === 'atlas' && <div className="space-y-5">
        <Panel className="p-4 text-sm text-dim">Die Quelle (smcgown.com/blog/kubernetes) umfasst <b className="text-ink">10 Kapitel mit insgesamt 90 Seiten</b> (89 nummerierte plus „Kubernetes für Einsteiger“). Alle 90 Seiten waren beim Abruf erreichbar. Zur Strukturierung wurden die Kapitel an Themengrenzen auf 18 Sektoren verteilt.</Panel>
        {ZONES.map(z => { const pages = sourcePagesOfZone(z.id).filter(p => !ql || (p.title + p.goals + p.concepts.join(' ')).toLowerCase().includes(ql)); if (!pages.length) return null; return (
          <div key={z.id}><div className="label mb-2">Sektor {z.index} · {z.title}</div>
            <div className="grid gap-1.5">{pages.map(p => { const m = missionForSource(p.id); const st = m ? missionStatus(s, m) : 'sealed'; return (
              <div key={p.id} className="panel p-3 flex gap-3 items-start text-sm"><span className="mono text-accent w-10 shrink-0">{p.id}</span>
                <div className="flex-1 min-w-0"><div className="font-semibold">{p.title}</div><div className="text-xs text-dim">{p.goals}</div><div className="text-[11px] text-faint mt-1">Konzepte: {p.concepts.join(' · ')}{p.needs.length ? ` · Voraussetzung: ${p.needs.join(', ')}` : ''}</div></div>
                <div className="flex flex-col items-end gap-1 shrink-0"><LevelBadge level={p.level} /><Diff n={p.difficulty} /><span className={`text-[11px] ${st === 'completed' ? 'text-ok' : st === 'sealed' ? 'text-faint' : 'text-accent'}`}>{st === 'completed' ? 'abgeschlossen' : st === 'available' ? 'spielbar' : st === 'locked' ? 'gesperrt' : 'versiegelt (noch nicht rekonstruiert)'}</span>
                  <a href={sourceUrl(p.id)} target="_blank" rel="noreferrer" className="text-faint hover:text-accent"><ExternalLink size={12} /></a></div></div>) })}</div></div>) })}</div>}
    </div>
  )
}

export function CodexLesson() {
  const { id } = useParams(); const m = missionById(id ?? ''); const s = useGame(g => g.s)
  if (!m || missionStatus(s, m) === 'locked') return <Panel className="p-6">Nicht verfügbar. <Link to="/codex" className="text-accent underline">Zum Codex</Link></Panel>
  return (
    <div className="max-w-4xl">
      <Link to="/codex" className="text-xs text-faint hover:text-ink">← Codex</Link>
      <div className="flex flex-wrap items-start gap-3 mt-2 mb-4"><div className="flex-1 min-w-[12rem]"><div className="label">Quelle {m.sourceId} · Lesemodus</div><h1 className="text-2xl font-bold">{m.title}</h1></div>
        <a className="btn btn-ghost" href={sourceUrl(m.sourceId)} target="_blank" rel="noreferrer"><ExternalLink size={14} />Original</a><Link className="btn btn-primary" to={`/mission/${m.id}`}><Play size={14} />Mission spielen</Link></div>
      {m.theory.map((p, i) => <Panel key={i} className="p-6 mb-4"><div className="flex justify-between items-center"><h2 className="text-xl font-bold">{p.title}</h2><LevelBadge level={p.level} /></div>{p.blocks.map((b, k) => <Block key={k} b={b} />)}</Panel>)}
      <Panel className="p-5"><div className="label mb-2">Zusammenfassung</div><ul className="space-y-1.5 text-sm">{m.summary.map((x, i) => <li key={i} className="flex gap-2"><span className="text-accent">▸</span><Md text={x} /></li>)}</ul></Panel>
    </div>
  )
}
