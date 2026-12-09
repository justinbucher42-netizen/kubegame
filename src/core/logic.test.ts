import { describe, it, expect, beforeEach } from 'vitest'
import { newCard, review, knowledgeState, MIN, DAY, LADDER_MIN, priority } from './srs'
import { levelFromXp, xpForLevel } from './progression'
import { defaultState, exportBackup, parseBackup, migrate } from './storage'
import { buildReview } from './review'
import { missionStatus, bossStatus, zoneUnlocked } from './unlock'
import { MISSIONS, ZONES } from '../content'

const T0 = 1_700_000_000_000

describe('Spaced Repetition', () => {
  it('Neu gelernt → „Gerade gelernt“, erste Wiederholung nach 10 Minuten', () => {
    const c = newCard('x', T0, 'good')
    expect(knowledgeState(c)).toBe('learned'); expect(c.due - T0).toBe(10 * MIN)
  })
  it('Leiter bei durchgehend richtigen Antworten: 10 Min → 1 Tag → 3 Tage → 7 Tage → wachsend', () => {
    let c = newCard('x', T0, 'good'); let t = T0
    const iv: number[] = []
    for (let i = 0; i < 6; i++) { t = c.due; c = review(c, 'good', t); iv.push(c.intervalMin) }
    expect(iv[0]).toBeGreaterThanOrEqual(LADDER_MIN[1] * 0.95); expect(iv[0]).toBeLessThanOrEqual(LADDER_MIN[1] * 1.2)
    for (let i = 1; i < iv.length; i++) expect(iv[i]).toBeGreaterThan(iv[i - 1])
    expect(iv[5] / (24 * 60)).toBeGreaterThan(30)
  })
  it('Beherrschung erst durch wiederholte Erfolge – nicht durch einmaliges Lernen', () => {
    let c = newCard('x', T0, 'good'); expect(knowledgeState(c)).toBe('learned')
    const states: string[] = []; let t = T0
    for (let i = 0; i < 7; i++) { t = c.due; c = review(c, 'good', t); states.push(knowledgeState(c)) }
    expect(states[0]).toBe('reviewing'); expect(states).toContain('secure'); expect(states[states.length - 1]).toBe('mastered')
  })
  it('Fehler → Rückfall: Intervall zurück auf kurz, Ease sinkt, Lapse gezählt, Status fällt', () => {
    let c = newCard('x', T0, 'good'); let t = T0
    for (let i = 0; i < 6; i++) { t = c.due; c = review(c, 'good', t) }
    const before = c; c = review(c, 'again', c.due)
    expect(c.intervalMin).toBe(LADDER_MIN[0]); expect(c.lapses).toBe(1); expect(c.ease).toBeLessThan(before.ease); expect(c.streak).toBe(0)
    expect(['reviewing', 'learned']).toContain(knowledgeState(c))
  })
  it('Schwierige Konzepte kommen häufiger: schlechtere Leistung → kürzere Intervalle', () => {
    let good = newCard('a', T0, 'good'), weak = newCard('b', T0, 'hard'); let t = T0
    for (let i = 0; i < 4; i++) { t = good.due; good = review(good, 'good', t); weak = review(weak, i % 2 ? 'again' : 'hard', weak.due) }
    expect(weak.intervalMin).toBeLessThan(good.intervalMin)
  })
  it('„hard“ lässt das Intervall nur langsam wachsen', () => {
    let c = newCard('x', T0, 'good'); c = review(c, 'good', c.due); const a = c.intervalMin
    const h = review(c, 'hard', c.due); const g = review(c, 'good', c.due)
    expect(h.intervalMin).toBeLessThan(g.intervalMin); expect(h.intervalMin).toBeGreaterThanOrEqual(a)
  })
  it('Priorisierung: überfällig und schwach zuerst', () => {
    const a = newCard('a', T0, 'good'); let b = newCard('b', T0, 'good'); b = review(b, 'again', b.due)
    const now = T0 + 3 * DAY; expect(priority({ ...b, due: a.due }, now)).toBeGreaterThan(priority(a, now))
  })
})

describe('Progression', () => {
  it('Level-Kurve ist monoton und konsistent', () => {
    for (let l = 1; l < 30; l++) { expect(xpForLevel(l + 1)).toBeGreaterThan(xpForLevel(l)); expect(levelFromXp(xpForLevel(l + 1))).toBe(l + 1); expect(levelFromXp(xpForLevel(l + 1) - 1)).toBe(l) }
  })
})

describe('Persistenz', () => {
  it('Export → Import ist verlustfrei', () => {
    const s = defaultState(T0); s.xp = 321; s.credits = 77; s.missions['m-1-1'] = { completedAt: T0, plays: 2, bestScore: 1, perfect: true }
    s.cards['arch.planes'] = newCard('arch.planes', T0, 'good'); s.mistakes['t'] = { taskId: 't', prompt: 'p', concepts: ['c'], count: 2, lastAt: T0, lastAnswer: 'x', resolved: 0 }
    const r = parseBackup(exportBackup(s)); expect(r.ok).toBe(true)
    if (r.ok) { expect(r.state.xp).toBe(321); expect(r.state.cards['arch.planes']).toEqual(s.cards['arch.planes']); expect(r.state.mistakes).toEqual(s.mistakes); expect(r.state.missions).toEqual(s.missions) }
  })
  it('weist ungültige Dateien ab', () => {
    expect(parseBackup('kein json').ok).toBe(false); expect(parseBackup('{"app":"x"}').ok).toBe(false)
    expect(parseBackup(JSON.stringify({ app: 'kubernetes-quest', data: { xp: 'a' } })).ok).toBe(false)
    expect(parseBackup(JSON.stringify({ app: 'kubernetes-quest', data: { ...defaultState(), schema: 99 } })).ok).toBe(false)
  })
  it('Migration füllt fehlende Felder auf (ältere Saves)', () => {
    const m = migrate({ schema: 1, xp: 5, credits: 1, missions: {}, cards: {} }); expect(m.settings.animations).toBe(true); expect(m.log).toEqual([])
  })
})

describe('Freischaltung & Reviews', () => {
  it('Missionen und Zonen schalten der Reihe nach frei', () => {
    const s = defaultState(T0); const z1 = MISSIONS.filter(m => m.zoneId === 'z01')
    expect(missionStatus(s, z1[0])).toBe('available'); expect(missionStatus(s, z1[1])).toBe('locked')
    s.missions[z1[0].id] = { completedAt: T0, plays: 1, bestScore: 1, perfect: true }; expect(missionStatus(s, z1[1])).toBe('available')
    expect(bossStatus(s, 'z01')).toBe('locked'); z1.forEach(m => (s.missions[m.id] = { completedAt: T0, plays: 1, bestScore: 1, perfect: true }))
    expect(bossStatus(s, 'z01')).toBe('available'); expect(zoneUnlocked(s, ZONES[1])).toBe(false)
    s.bosses.z01 = { defeatedAt: T0, attempts: 1, bestStars: 3 }; expect(zoneUnlocked(s, ZONES[1])).toBe(true)
  })
  it('Review-Queue: fällige Konzepte, abwechslungsreiche Aufgaben, gemischte Prüfung verknüpft Konzepte', () => {
    const s = defaultState(T0)
    for (const m of MISSIONS) for (const c of m.concepts) s.cards[c.id] = newCard(c.id, T0, 'good')
    const now = T0 + DAY
    const q = buildReview(s, now, 'due', 8); expect(q.length).toBe(8); expect(new Set(q.map(t => t.id)).size).toBe(8)
    const mixed = buildReview(s, now, 'mixed', 8); expect(mixed.some(t => t.concepts.length > 1)).toBe(true)
    expect(buildReview(s, T0, 'due', 8)).toHaveLength(0) // nichts fällig
  })
  it('Review fragt nie Konzepte ab, die noch nicht gelernt wurden', () => {
    const s = defaultState(T0); const first = MISSIONS[0]
    for (const c of first.concepts) s.cards[c.id] = newCard(c.id, T0, 'good')
    for (const mode of ['due', 'weak', 'mixed'] as const) for (const t of buildReview(s, T0 + 3 * DAY, mode, 20)) for (const c of t.concepts) expect(s.cards[c], `${mode}: ${t.id} -> ${c}`).toBeTruthy()
  })
  it('Falsch beantwortete Aufgaben werden in „Schwächen“ bevorzugt', () => {
    const s = defaultState(T0); for (const m of MISSIONS) for (const c of m.concepts) s.cards[c.id] = newCard(c.id, T0, 'good')
    const t = MISSIONS[0].quiz[0]; s.mistakes[t.id] = { taskId: t.id, prompt: t.prompt, concepts: t.concepts, count: 2, lastAt: T0, lastAnswer: 'x', resolved: 0 }
    expect(buildReview(s, T0 + DAY, 'weak', 8)[0].id).toBe(t.id)
  })
})
