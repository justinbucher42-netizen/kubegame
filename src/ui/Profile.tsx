import { useState } from 'react'
import { Check, Lock, ShoppingBag } from 'lucide-react'
import { useGame } from '../core/store'
import { SHOP, type ShopKind } from '../core/shop'
import { ACHIEVEMENTS, TITLES } from '../core/achievements'
import { levelFromXp, levelProgress, rankName } from '../core/progression'
import { MISSIONS, BOSSES, missionById, zoneById } from '../content'
import { Bar, Icon, Panel } from './common'

export function Avatar({ size = 56 }: { size?: number }) {
  const p = useGame(g => g.s.profile)
  const frame = p.frame === 'glow' ? 'shadow-[0_0_18px_rgb(var(--accent-rgb)/0.55)] border-accent' : p.frame === 'double' ? 'border-accent ring-2 ring-accent/40 ring-offset-2 ring-offset-bg' : 'border-line'
  return <div style={{ width: size, height: size }} className={`rounded-2xl border bg-accent/10 text-accent flex items-center justify-center shrink-0 ${frame}`}><Icon name={p.avatar} size={size * 0.5} /></div>
}

const KIND_LABEL: Record<ShopKind, string> = { accent: 'Akzentfarbe', avatar: 'Avatar', frame: 'Rahmen', prompt: 'Terminal-Prompt' }

export default function Profile() {
  const s = useGame(g => g.s); const { buy, equip, setTitle, setName } = useGame()
  const [msg, setMsg] = useState<string | null>(null)
  const lp = levelProgress(s.xp)
  const equipped = (id: string) => { const it = SHOP.find(x => x.id === id)!; return it.kind === 'accent' ? s.profile.accent === id.split('.')[1] : it.kind === 'avatar' ? s.profile.avatar === it.value : it.kind === 'frame' ? s.profile.frame === it.value : s.profile.prompt === id.split('.')[1] }
  const gear = [...MISSIONS.filter(m => s.inventory.includes('gear.' + m.id) && m.reward.item).map(m => ({ name: m.reward.item!, from: m.title })), ...BOSSES.filter(b => s.inventory.includes('gear.boss.' + b.zoneId) && b.reward.item).map(b => ({ name: b.reward.item!, from: 'Boss: ' + b.name }))]
  return (
    <div className="max-w-5xl space-y-5">
      <div className="flex items-center gap-5">
        <Avatar size={80} />
        <div className="flex-1 min-w-0">
          <input aria-label="Name" value={s.profile.name} maxLength={24} onChange={e => setName(e.target.value)} className="text-2xl font-bold bg-transparent border-b border-transparent hover:border-line focus:border-accent outline-none w-full" />
          <div className="text-accent">{s.profile.title} · {rankName(lp.level)}</div>
          <div className="mt-2 flex items-center gap-3"><span className="text-sm">Level {lp.level}</span><Bar pct={lp.pct} className="flex-1 max-w-xs" /><span className="mono text-xs text-dim">{s.xp} XP</span></div>
        </div>
        <div className="text-right"><div className="label">Credits</div><div className="text-2xl font-bold text-warn">{s.credits}</div></div>
      </div>

      <Panel className="p-5">
        <div className="label mb-3">Titel – verdient durch Leistung</div>
        <div className="grid sm:grid-cols-2 gap-2">
          {TITLES.map(t => { const have = s.inventory.includes('title.' + t.id); const on = s.profile.title === t.id; return (
            <button key={t.id} disabled={!have} onClick={() => setTitle(t.id)} className={`text-left p-3 rounded-lg border ${on ? 'border-accent bg-accent/10' : have ? 'border-line hover:border-accent/50' : 'border-line/50 opacity-50'}`}>
              <div className="flex items-center gap-2 font-semibold text-sm">{have ? (on ? <Check size={14} className="text-accent" /> : null) : <Lock size={13} />}{t.id}</div><div className="text-xs text-faint mt-0.5">{t.desc}</div></button>) })}
        </div>
      </Panel>

      <Panel className="p-5">
        <div className="flex items-center justify-between mb-1"><div className="label flex items-center gap-2"><ShoppingBag size={13} />Kosmetik-Shop</div><div className="text-xs text-faint">Credits kaufen nur Optik – nie Hinweise, Lösungen oder XP.</div></div>
        {msg && <div className="text-sm text-warn my-2" role="alert">{msg}</div>}
        {(['accent', 'avatar', 'frame', 'prompt'] as ShopKind[]).map(k => (
          <div key={k} className="mt-4"><div className="text-xs text-dim mb-2">{KIND_LABEL[k]}</div>
            <div className="flex flex-wrap gap-2">{SHOP.filter(i => i.kind === k).map(i => { const own = s.inventory.includes(i.id); const on = own && equipped(i.id); return (
              <button key={i.id} onClick={() => { if (own) { equip(i.id); setMsg(null) } else setMsg(buy(i.id)) }} className={`px-3 py-2 rounded-lg border text-sm flex items-center gap-2 ${on ? 'border-accent bg-accent/10' : 'border-line hover:border-accent/50'}`}>
                {i.kind === 'accent' && <span className="w-3.5 h-3.5 rounded-full" style={{ background: `rgb(${i.value})` }} />}{i.kind === 'avatar' && <Icon name={i.value} size={15} />}
                <span>{i.name}</span>{on ? <Check size={14} className="text-accent" /> : !own && <span className="text-warn text-xs">{i.price}¢{i.minLevel ? ` · Lv ${i.minLevel}` : ''}</span>}</button>) })}</div></div>))}
      </Panel>

      <div className="grid md:grid-cols-2 gap-5">
        <Panel className="p-5"><div className="label mb-3">Erfolge ({Object.keys(s.achievements).length}/{ACHIEVEMENTS.length})</div>
          <div className="grid gap-2">{ACHIEVEMENTS.map(a => { const got = !!s.achievements[a.id]; return (
            <div key={a.id} className={`flex gap-3 items-center ${got ? '' : 'opacity-40'}`}><div className={`w-8 h-8 rounded-lg border flex items-center justify-center ${got ? 'border-warn/50 text-warn bg-warn/10' : 'border-line text-faint'}`}><Icon name={a.icon} size={16} /></div><div><div className="text-sm font-semibold">{a.name}</div><div className="text-xs text-faint">{a.desc}</div></div></div>) })}</div></Panel>
        <Panel className="p-5"><div className="label mb-3">Ausrüstung</div>
          {gear.length === 0 ? <p className="text-sm text-faint">Jede Mission und jeder Boss liefert ein Ausrüstungsstück (rein erzählerisch).</p> : <ul className="space-y-2">{gear.map((g, i) => <li key={i} className="text-sm"><span className="text-accent">◆</span> <b>{g.name}</b><span className="text-xs text-faint"> · {g.from}</span></li>)}</ul>}
          <div className="label mt-5 mb-2">Bilanz</div>
          <div className="text-sm text-dim space-y-1"><div>Missionen: {Object.keys(s.missions).length}/{MISSIONS.length} verfügbar</div><div>Bosse: {Object.keys(s.bosses).length}/{BOSSES.length} verfügbar</div><div>Wiederholungsantworten: {s.reviews.answered} ({s.reviews.answered ? Math.round((s.reviews.correct / s.reviews.answered) * 100) : 0} % richtig)</div></div></Panel>
      </div>
    </div>
  )
}
