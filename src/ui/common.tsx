import { type ReactNode } from 'react'
import {
  Cpu, Boxes, Network, FileCode, Target, Gauge, Activity, SlidersHorizontal, Layers, Wrench, Key, BadgeCheck, Shield, Lock, Database, Cable, Waypoints, Crown,
  Terminal, Rocket, Ghost, Atom, Flag, Zap, Sparkles, Skull, Star, Repeat, Repeat2, Flame, CalendarCheck, ShieldCheck, Brain, RotateCcw, TrendingUp, Bug, Lightbulb,
  Info, AlertTriangle, BookOpen, Bug as BugIcon, CheckCircle2, Circle, LockKeyhole, Swords,
} from 'lucide-react'
import { STATE_LABEL } from '../core/srs'
import type { KState, Level } from '../core/types'

const ICONS: Record<string, any> = {
  cpu: Cpu, boxes: Boxes, network: Network, 'file-code': FileCode, target: Target, gauge: Gauge, activity: Activity, sliders: SlidersHorizontal, layers: Layers,
  wrench: Wrench, key: Key, 'badge-check': BadgeCheck, shield: Shield, lock: Lock, database: Database, cable: Cable, waypoints: Waypoints, crown: Crown,
  terminal: Terminal, rocket: Rocket, ghost: Ghost, atom: Atom, flag: Flag, zap: Zap, sparkles: Sparkles, skull: Skull, star: Star, repeat: Repeat, 'repeat-2': Repeat2,
  flame: Flame, 'calendar-check': CalendarCheck, 'shield-check': ShieldCheck, brain: Brain, 'rotate-ccw': RotateCcw, 'trending-up': TrendingUp, bug: Bug,
}
export function Icon({ name, size = 18, className = '' }: { name: string; size?: number; className?: string }) {
  const C = ICONS[name] ?? Cpu
  return <C size={size} className={className} />
}

export function Panel({ children, className = '', ...rest }: { children: ReactNode; className?: string } & React.HTMLAttributes<HTMLDivElement>) {
  return <div className={`panel ${className}`} {...rest}>{children}</div>
}

export function Bar({ pct, className = '', color = 'bg-accent' }: { pct: number; className?: string; color?: string }) {
  return (
    <div className={`h-1.5 rounded-full bg-white/5 overflow-hidden ${className}`}>
      <div className={`h-full rounded-full ${color} transition-all duration-700`} style={{ width: `${Math.max(0, Math.min(1, pct)) * 100}%` }} />
    </div>
  )
}

const KCOL: Record<KState, string> = {
  new: 'text-faint border-line bg-white/5',
  learned: 'text-info border-info/40 bg-info/10',
  reviewing: 'text-warn border-warn/40 bg-warn/10',
  secure: 'text-ok border-ok/40 bg-ok/10',
  mastered: 'text-accent border-accent/50 bg-accent/10',
}
export function KBadge({ state }: { state: KState }) {
  return <span className={`inline-block text-[11px] px-2 py-0.5 rounded-full border font-semibold ${KCOL[state]}`}>{STATE_LABEL[state]}</span>
}

export const LEVEL_LABEL: Record<Level, string> = { basics: 'Grundlagen', advanced: 'Fortgeschritten', production: 'Produktion' }
const LCOL: Record<Level, string> = { basics: 'text-ok border-ok/40 bg-ok/10', advanced: 'text-warn border-warn/40 bg-warn/10', production: 'text-bad border-bad/40 bg-bad/10' }
export function LevelBadge({ level }: { level: Level }) {
  return <span className={`inline-block text-[11px] px-2 py-0.5 rounded-full border font-semibold ${LCOL[level]}`}>{LEVEL_LABEL[level]}</span>
}

export function Diff({ n }: { n: number }) {
  return <span className="inline-flex gap-0.5" title={`Schwierigkeit ${n}/5`}>{[1, 2, 3, 4, 5].map(i => <span key={i} className={`w-1.5 h-3 rounded-sm ${i <= n ? 'bg-accent' : 'bg-white/10'}`} />)}</span>
}

/** Minimales Inline-Markdown: **fett**, `code`, *kursiv* */
export function Md({ text, className = '' }: { text: string; className?: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g).filter(Boolean)
  return (
    <span className={className}>
      {parts.map((p, i) => {
        if (p.startsWith('**')) return <strong key={i} className="text-white font-semibold">{p.slice(2, -2)}</strong>
        if (p.startsWith('`')) return <code key={i} className="mono text-[0.86em] px-1.5 py-0.5 rounded bg-white/7 border border-line text-accent">{p.slice(1, -1)}</code>
        if (p.startsWith('*')) return <em key={i}>{p.slice(1, -1)}</em>
        return <span key={i}>{p}</span>
      })}
    </span>
  )
}

export function Code({ code, lang, caption }: { code: string; lang?: string; caption?: string }) {
  return (
    <figure className="my-3">
      {caption && <figcaption className="label mb-1.5 flex justify-between"><span>{caption}</span>{lang && <span>{lang}</span>}</figcaption>}
      <pre className="code">{code}</pre>
    </figure>
  )
}

export const CALLOUT: Record<string, { icon: any; cls: string; label: string }> = {
  why: { icon: Lightbulb, cls: 'border-accent/40 bg-accent/5', label: 'Warum es das gibt' },
  internal: { icon: Info, cls: 'border-info/40 bg-info/5', label: 'Was intern passiert' },
  pitfall: { icon: AlertTriangle, cls: 'border-warn/40 bg-warn/5', label: 'Typischer Fehler' },
  best: { icon: CheckCircle2, cls: 'border-ok/40 bg-ok/5', label: 'Best Practice' },
  source: { icon: BookOpen, cls: 'border-white/15 bg-white/3', label: 'Quelle & Einordnung' },
  debug: { icon: BugIcon, cls: 'border-bad/40 bg-bad/5', label: 'Diagnose' },
}
export { Circle, CheckCircle2, LockKeyhole, Swords }
