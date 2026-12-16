import { describe, it, expect } from 'vitest'
import { ALL_EXAM_TASKS, PRESETS, buildExam, examPool, scoreExam, examTaskById } from './exam'
import { defaultState } from './storage'

describe('Prüfungsmodus', () => {
  it('Pool enthält alle Aufgaben mit eindeutiger ID', () => {
    expect(ALL_EXAM_TASKS.length).toBeGreaterThan(100)
    expect(new Set(ALL_EXAM_TASKS.map(e => e.task.id)).size).toBe(ALL_EXAM_TASKS.length)
    expect(examTaskById(ALL_EXAM_TASKS[0].task.id)).toBeTruthy()
  })
  it('Neuer Spielstand: gefilterter Pool leer, "alle" voll', () => {
    const s = defaultState()
    expect(examPool(s, false).length).toBe(0)
    expect(examPool(s, true).length).toBe(ALL_EXAM_TASKS.length)
  })
  it('buildExam: Größe, Duplikatfreiheit, Sektorstreuung, wenig Multiple Choice', () => {
    const pool = examPool(defaultState(), true)
    for (const p of PRESETS) {
      const ex = buildExam(pool, p.n)
      expect(ex.length).toBe(p.n)
      expect(new Set(ex.map(e => e.task.id)).size).toBe(p.n)
      expect(new Set(ex.map(e => e.zoneId)).size).toBeGreaterThanOrEqual(Math.min(p.n, 6))
      expect(ex.filter(e => e.task.kind === 'choice' || e.task.kind === 'multi').length).toBeLessThanOrEqual(Math.ceil(p.n * 0.2))
    }
  })
  it('scoreExam: Bestehensgrenze und Sektor-Aufschlüsselung', () => {
    const items = buildExam(examPool(defaultState(), true), 10)
    const all = Object.fromEntries(items.map(e => [e.task.id, true]))
    expect(scoreExam(items, all).passed).toBe(true)
    expect(scoreExam(items, {}).correct).toBe(0)
    expect(scoreExam(items, {}).passed).toBe(false)
    const six = Object.fromEntries(items.slice(0, 6).map(e => [e.task.id, true]))
    expect(scoreExam(items, six).passed).toBe(false)
    const sum = scoreExam(items, all).byZone.reduce((a, z) => a + z.total, 0)
    expect(sum).toBe(10)
  })
})
