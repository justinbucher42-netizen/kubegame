import type { Card, GameState, Task } from './types'
import { CONCEPTS, REVIEW_TASKS, isCrossTask, tasksForConcept, missionOfConcept } from '../content'
import { isDue, priority } from './srs'
import { shuffle } from './util'

export type ReviewMode = 'due' | 'weak' | 'mixed'

export function dueCards(s: GameState, now: number): Card[] {
  return Object.values(s.cards).filter(c => isDue(c, now) && CONCEPTS.some(k => k.id === c.conceptId)).sort((a, b) => priority(b, now) - priority(a, now))
}
export function upcoming(s: GameState, now: number, n = 6): Card[] {
  return Object.values(s.cards).filter(c => !isDue(c, now)).sort((a, b) => a.due - b.due).slice(0, n)
}
export function weakCards(s: GameState): Card[] {
  return Object.values(s.cards).filter(c => c.lapses > 0 || c.ease < 2.2 || (c.seen >= 2 && c.wrong / c.seen >= 0.3))
    .sort((a, b) => (b.lapses * 2 + b.wrong / Math.max(1, b.seen)) - (a.lapses * 2 + a.wrong / Math.max(1, a.seen)))
}
export function openMistakes(s: GameState) {
  return Object.values(s.mistakes).filter(m => m.resolved < m.count).sort((a, b) => b.count - a.count || b.lastAt - a.lastAt)
}

function pickTask(s: GameState, cid: string, used: Set<string>): Task | undefined {
  // Nur Aufgaben, deren sämtliche Konzepte schon gelernt wurden – sonst würde man Ungelerntes abgefragt bekommen
  const cand = tasksForConcept(cid).filter(t => !used.has(t.id) && t.concepts.every(c => s.cards[c]))
  if (!cand.length) return undefined
  // bevorzugt: einmal falsch beantwortete, danach am längsten nicht gestellte Aufgaben → Abwechslung
  const score = (t: Task) => (s.mistakes[t.id] && s.mistakes[t.id].resolved < s.mistakes[t.id].count ? -1e15 : 0) + (s.taskStats[t.id]?.last ?? 0)
  return [...cand].sort((a, b) => score(a) - score(b))[0]
}

export function buildReview(s: GameState, now: number, mode: ReviewMode, size = 8): Task[] {
  const used = new Set<string>()
  const out: Task[] = []
  const add = (t?: Task) => { if (t && !used.has(t.id) && out.length < size) { used.add(t.id); out.push(t) } }

  if (mode === 'mixed') {
    // Kapitelübergreifende Aufgaben, deren Konzepte alle schon gelernt wurden
    const cross = REVIEW_TASKS.filter(t => isCrossTask(t) && t.concepts.every(c => s.cards[c]))
    shuffle(cross).slice(0, Math.ceil(size / 2)).forEach(add)
  }
  if (mode === 'weak') {
    for (const m of openMistakes(s)) { const t = REVIEW_TASKS.find(t => t.id === m.taskId); if (t && t.concepts.every(c => s.cards[c])) add(t) }
    for (const c of weakCards(s)) add(pickTask(s, c.conceptId, used))
  }
  for (const c of dueCards(s, now)) add(pickTask(s, c.conceptId, used))
  if (mode !== 'due' || out.length < Math.min(size, 3)) {
    // Auffüllen mit den demnächst fälligen Karten, damit kurze Sessions sinnvoll bleiben
    if (mode !== 'due') for (const c of upcoming(s, now, size)) add(pickTask(s, c.conceptId, used))
  }
  return out
}

export function reviewCount(s: GameState, now: number) { return dueCards(s, now).length }

export function conceptLabel(cid: string) { return CONCEPTS.find(c => c.id === cid)?.title ?? cid }
export function conceptZone(cid: string) { return missionOfConcept(cid)?.zoneId }
