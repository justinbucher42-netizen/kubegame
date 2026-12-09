import { describe, it, expect } from 'vitest'
import { MISSIONS, BOSSES, ZONES, missionsOfZone } from '../content'

describe('Sektor-übergreifende Qualitätsregeln', () => {
  it('der Boss jedes Sektors prüft Konzepte aus jeder Mission des Sektors', () => {
    const miss: string[] = []
    for (const z of ZONES) {
      const ms = missionsOfZone(z.id); const b = BOSSES.find(b => b.zoneId === z.id)
      if (!ms.length || !b) continue
      const bossConcepts = new Set(b.stages.flatMap(s => s.task.concepts))
      for (const m of ms) if (!m.concepts.some(c => bossConcepts.has(c.id))) miss.push(`${m.id} [${m.concepts.map(c => c.id).join(',')}]`)
    }
    expect(miss, 'Missionen ohne Bosskonzept').toEqual([])
  })
  it('jeder Boss hat mindestens vier Phasen mit je Geschichte und Aufgabe', () => {
    for (const b of BOSSES) { expect(b.stages.length).toBeGreaterThanOrEqual(4); for (const s of b.stages) { expect(s.story.length).toBeGreaterThan(20); expect(s.task.explain.length).toBeGreaterThan(20) } }
  })
  it('Quellseiten: jede Mission verweist auf eine existierende Quellseite ihres Sektors', () => {
    for (const m of MISSIONS) expect(ZONES.find(z => z.id === m.zoneId)!.sources.includes(m.sourceId), `${m.id} → ${m.sourceId}`).toBe(true)
  })
})
