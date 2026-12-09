import type { Card, KState } from './types'

export const MIN = 60_000
export const DAY = 24 * 60 * MIN

/** Leiter der ersten Wiederholungen: kurz → 1 Tag → 3 Tage → 1 Woche. Danach multiplikativ über den Ease-Faktor. */
export const LADDER_MIN = [10, 1 * 24 * 60, 3 * 24 * 60, 7 * 24 * 60]
export const START_EASE = 2.5
export const MIN_EASE = 1.3

export type Grade = 'again' | 'hard' | 'good'

export function newCard(conceptId: string, now: number, quality: Grade): Card {
  // Erstes Lernen innerhalb einer Mission: Konzept ist "gerade gelernt", erste Wiederholung nach kurzer Zeit.
  const ease = quality === 'good' ? START_EASE : quality === 'hard' ? 2.35 : 2.2
  return {
    conceptId, step: 0, ease, intervalMin: LADDER_MIN[0], due: now + LADDER_MIN[0] * MIN,
    reps: 0, lapses: 0, streak: 0, seen: 1,
    correct: quality === 'again' ? 0 : 1, wrong: quality === 'again' ? 1 : 0,
    firstLearned: now, lastReview: null,
  }
}

/**
 * Wiederholung bewerten – Intervalle orientieren sich an der tatsächlichen Leistung:
 *  again: Rückfall (Lapse) → zurück an den Anfang der Leiter, Ease sinkt
 *  hard : richtig, aber mit Hilfe/Fehlversuch → Intervall wächst kaum, Ease sinkt leicht
 *  good : richtig im ersten Versuch → nächste Stufe bzw. Intervall × Ease
 */
export function review(card: Card, grade: Grade, now: number): Card {
  const c: Card = { ...card, seen: card.seen + 1, lastReview: now }
  if (grade === 'again') {
    c.wrong += 1
    c.lapses += 1
    c.streak = 0
    c.ease = Math.max(MIN_EASE, c.ease - 0.2)
    c.step = 0
    c.intervalMin = LADDER_MIN[0]
  } else {
    c.correct += 1
    c.reps += 1
    c.streak += 1
    if (grade === 'hard') {
      c.ease = Math.max(MIN_EASE, c.ease - 0.15)
      c.intervalMin = Math.max(LADDER_MIN[Math.min(c.step, LADDER_MIN.length - 1)], Math.round(c.intervalMin * 1.2))
    } else {
      c.ease = Math.min(3.0, c.ease + 0.05)
      const f = c.ease / START_EASE
      if (c.step + 1 < LADDER_MIN.length) {
        c.step += 1
        c.intervalMin = Math.max(LADDER_MIN[0], Math.round(LADDER_MIN[c.step] * f))
      } else {
        c.step = LADDER_MIN.length
        c.intervalMin = Math.round(Math.max(c.intervalMin, LADDER_MIN[LADDER_MIN.length - 1]) * c.ease)
      }
    }
  }
  c.due = now + c.intervalMin * MIN
  return c
}

/** Wissensstatus – wird ausschließlich aus Wiederholungsleistung abgeleitet, nie aus „Mission abgeschlossen“. */
export function knowledgeState(card: Card | undefined): KState {
  if (!card) return 'new'
  const days = card.intervalMin / (24 * 60)
  if (card.reps === 0) return 'learned'
  if (days >= 30 && card.streak >= 4) return 'mastered'
  if (days >= 7 && card.streak >= 3) return 'secure'
  return 'reviewing'
}

export const STATE_LABEL: Record<KState, string> = {
  new: 'Neu', learned: 'Gerade gelernt', reviewing: 'In Wiederholung', secure: 'Sicher', mastered: 'Langfristig beherrscht',
}
export const STATE_RANK: Record<KState, number> = { new: 0, learned: 1, reviewing: 2, secure: 3, mastered: 4 }

export function isDue(card: Card, now: number) { return card.due <= now }

/** Priorität: überfällig × Schwäche. Höher = früher wiederholen. */
export function priority(card: Card, now: number): number {
  const overdue = Math.max(0, now - card.due) / Math.max(MIN, card.intervalMin * MIN)
  const weakness = 1 + card.lapses * 0.5 + (card.seen > 0 ? card.wrong / card.seen : 0) * 2 + (card.ease < 2 ? 0.5 : 0)
  return (1 + overdue) * weakness
}

export function fmtInterval(min: number): string {
  if (min < 60) return `${Math.round(min)} Min.`
  if (min < 24 * 60) return `${Math.round(min / 60)} Std.`
  const d = min / (24 * 60)
  return d < 60 ? `${Math.round(d)} Tage` : `${Math.round(d / 30)} Monate`
}

export function fmtDue(due: number, now: number): string {
  const diff = due - now
  if (diff <= 0) return 'fällig'
  return 'in ' + fmtInterval(diff / MIN)
}
