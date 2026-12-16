// Prüfungsmodus (CKA-Stil): gemischte, überwiegend praktische Aufgaben aus allen Sektoren auf Zeit, ohne Hinweise und Lösungen bis zur Abgabe.
import type { GameState, Task } from './types'
import { MISSIONS, BOSSES, ZONES } from '../content'
import { shuffle } from './util'

export interface ExamTask { task: Task; zoneId: string }
export interface ExamPreset { id: string; label: string; n: number; minutes: number; desc: string }
export const PRESETS: ExamPreset[] = [
  { id: 'short', label: 'Kurzprüfung', n: 8, minutes: 50, desc: '8 Aufgaben · 50 Minuten' },
  { id: 'full', label: 'Vollprüfung (wie CKA)', n: 17, minutes: 120, desc: '17 Aufgaben · 120 Minuten' },
]
/** Bestehensgrenze wie bei der CKA (ca. 66 %) */
export const PASS_RATIO = 0.66
export interface ExamRecord { at: number; preset: string; correct: number; total: number; pct: number; minutes: number; passed: boolean }

const PRACTICAL = new Set(['lab', 'terminal', 'yaml', 'diagnose', 'fill', 'order', 'classify', 'schedule', 'flow'])
const HANDS_ON = new Set(['lab', 'terminal', 'yaml', 'diagnose'])

/** Alle Aufgaben mit Sektor-Zuordnung (Missionen und Boss-Phasen). */
export const ALL_EXAM_TASKS: ExamTask[] = [
  ...MISSIONS.flatMap(m => [...m.challenges, ...m.quiz].map(task => ({ task, zoneId: m.zoneId }))),
  ...BOSSES.flatMap(b => b.stages.map(st => ({ task: st.task, zoneId: b.zoneId }))),
]

/** Aufgabenpool: nur aus abgeschlossenen Missionen/besiegten Bossen – oder alle Sektoren. */
export function examPool(s: GameState, all: boolean): ExamTask[] {
  if (all) return ALL_EXAM_TASKS
  const ids = new Set<string>()
  for (const m of MISSIONS) if (s.missions[m.id]) for (const t of [...m.challenges, ...m.quiz]) ids.add(t.id)
  for (const b of BOSSES) if (s.bosses[b.zoneId]) for (const st of b.stages) ids.add(st.task.id)
  return ALL_EXAM_TASKS.filter(e => ids.has(e.task.id))
}

/**
 * Stellt eine Prüfung zusammen: gleichmäßig über die Sektoren verteilt, überwiegend praktisch (Labor/Terminal/YAML/Diagnose),
 * höchstens 20 % Multiple-Choice-Aufgaben; früher falsch gelöste Aufgaben werden bevorzugt.
 */
export function buildExam(pool: ExamTask[], n: number, s?: GameState, rnd: () => number = Math.random): ExamTask[] {
  const open = (t: Task) => !!s && !!s.mistakes[t.id] && s.mistakes[t.id].resolved < s.mistakes[t.id].count
  const byZone = new Map<string, ExamTask[]>()
  for (const e of shuffle(pool, rnd)) (byZone.get(e.zoneId) ?? byZone.set(e.zoneId, []).get(e.zoneId)!).push(e)
  const rank = (e: ExamTask) => (open(e.task) ? 0 : 1) * 2 + (HANDS_ON.has(e.task.kind) ? 0 : PRACTICAL.has(e.task.kind) ? 1 : 3)
  const queues = shuffle([...byZone.keys()], rnd).map(z => byZone.get(z)!.sort((a, b) => rank(a) - rank(b)))
  const maxMc = Math.floor(n * 0.2); let mc = 0
  const out: ExamTask[] = []
  let progressed = true
  while (out.length < n && progressed) {
    progressed = false
    for (const q of queues) {
      if (out.length >= n) break
      const i = q.findIndex(e => PRACTICAL.has(e.task.kind) || mc < maxMc)
      if (i < 0) continue
      const [e] = q.splice(i, 1); if (!PRACTICAL.has(e.task.kind)) mc++
      out.push(e); progressed = true
    }
  }
  return shuffle(out, rnd)
}

export interface ExamScore { correct: number; total: number; pct: number; passed: boolean; byZone: { zoneId: string; title: string; correct: number; total: number }[] }
export function scoreExam(items: ExamTask[], answers: Record<string, boolean>): ExamScore {
  const correct = items.filter(e => answers[e.task.id]).length; const total = items.length
  const zs = [...new Set(items.map(e => e.zoneId))].sort()
  const byZone = zs.map(z => { const l = items.filter(e => e.zoneId === z); return { zoneId: z, title: ZONES.find(x => x.id === z)?.title ?? z, correct: l.filter(e => answers[e.task.id]).length, total: l.length } })
  const pct = total ? correct / total : 0
  return { correct, total, pct, passed: pct >= PASS_RATIO, byZone }
}

// Laufende Prüfung (übersteht ein Neuladen der Seite)
export interface ExamRun { ids: string[]; startedAt: number; durationMs: number; preset: string; answers: Record<string, boolean>; flags: string[] }
const KEY = 'kq.exam'
export const loadRun = (): ExamRun | null => { try { const r = JSON.parse(localStorage.getItem(KEY) ?? 'null'); return r && Array.isArray(r.ids) ? r : null } catch { return null } }
export const saveRun = (r: ExamRun) => localStorage.setItem(KEY, JSON.stringify(r))
export const clearRun = () => localStorage.removeItem(KEY)
export const examTaskById = (id: string) => ALL_EXAM_TASKS.find(e => e.task.id === id)
