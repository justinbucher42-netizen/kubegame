import { expandSolution, newSim, run, checkGoal } from './kubesim'
import { describe, it, expect } from 'vitest'
import { MISSIONS, BOSSES, TASKS, CONCEPTS, ZONES, SOURCE_PAGES, missionsOfZone } from '../content'
import type { Task } from './types'

describe('Inhaltsintegrität', () => {
  it('Quellstruktur: 90 Seiten, 18 Zonen, jede Seite genau einer Zone zugeordnet', () => {
    expect(SOURCE_PAGES).toHaveLength(90)
    expect(ZONES).toHaveLength(18)
    const ids = new Set(SOURCE_PAGES.map(p => p.id)); expect(ids.size).toBe(90)
    for (const z of ZONES) for (const s of z.sources) expect(SOURCE_PAGES.find(p => p.id === s)?.zoneId).toBe(z.id)
    for (const p of SOURCE_PAGES) expect(p.slug, p.id).toBeTruthy()
  })
  it('eindeutige IDs', () => {
    const ids = TASKS.map(t => t.id); expect(new Set(ids).size).toBe(ids.length)
    expect(new Set(MISSIONS.map(m => m.id)).size).toBe(MISSIONS.length)
    expect(new Set(CONCEPTS.map(c => c.id)).size).toBe(CONCEPTS.length)
  })
  it('Missionen: Quellbezug, Phasen vollständig, Konzepte abgedeckt', () => {
    for (const m of MISSIONS) {
      expect(SOURCE_PAGES.find(p => p.id === m.sourceId), m.id).toBeTruthy()
      expect(m.theory.length, m.id).toBeGreaterThanOrEqual(1)
      expect(m.challenges.length, m.id).toBeGreaterThanOrEqual(2)
      expect(m.quiz.length, m.id).toBeGreaterThanOrEqual(2)
      expect(m.summary.length).toBeGreaterThan(0)
      for (const c of m.concepts) {
        const covered = [...m.challenges, ...m.quiz].filter(t => t.concepts.includes(c.id)).length
        expect(covered, `${m.id}/${c.id} braucht >=2 Aufgaben für Wiederholungsvarianten`).toBeGreaterThanOrEqual(2)
      }
    }
  })
  it('jede Zone mit Missionen hat einen Boss; Boss-Aufgaben referenzieren existierende Konzepte', () => {
    for (const z of ZONES) if (missionsOfZone(z.id).length) expect(BOSSES.find(b => b.zoneId === z.id), z.id).toBeTruthy()
    const known = new Set(CONCEPTS.map(c => c.id))
    for (const t of TASKS) for (const c of t.concepts) expect(known.has(c), `${t.id} -> ${c}`).toBe(true)
    for (const b of BOSSES) expect(b.stages.length).toBeGreaterThanOrEqual(4)
  })
  it('Aufgaben sind in sich konsistent (Lösbarkeit)', () => {
    for (const t of TASKS as Task[]) {
      switch (t.kind) {
        case 'choice': expect(t.correct).toBeLessThan(t.options.length); expect(t.options.length).toBeGreaterThanOrEqual(2); break
        case 'multi': expect(t.options.some(o => o.correct), t.id).toBe(true); expect(t.options.some(o => !o.correct), t.id).toBe(true); break
        case 'order': expect(t.items.length).toBeGreaterThanOrEqual(3); break
        case 'classify': for (const i of t.items) expect(i.cat).toBeLessThan(t.categories.length); break
        case 'terminal': expect(t.accept.some(re => new RegExp(re).test(t.example))).toBe(true); break
        case 'fill': { const n = (t.template.match(/\{\d+\}/g) ?? []).length; expect(n).toBe(t.blanks.length); t.blanks.forEach(b => expect(b.correct).toBeLessThan(b.options.length)); break }
        case 'flow': expect(t.steps.length).toBeGreaterThanOrEqual(3); break
        case 'diagnose': expect(t.commands.filter(c => c.clue).length).toBeGreaterThanOrEqual(t.needClues); expect(t.correct).toBeLessThan(t.options.length); t.commands.forEach(c => expect(() => new RegExp(c.re)).not.toThrow()); break
        case 'schedule': expect(t.nodes.some(n => n.cpu >= t.pod.cpu && n.mem >= t.pod.mem), t.id).toBe(true); break
        case 'lab': {
          const cmds = expandSolution(t.seed, t.solution)
          const st = newSim(t.seed)
          // vor der Lösung darf nicht schon alles erfüllt sein (sonst ist die Aufgabe trivial)
          expect(t.goals.every(g => checkGoal(st, g.goal)), t.id + ': Ziele schon zu Beginn erfüllt').toBe(false)
          for (const c of cmds) run(st, c)
          t.goals.forEach(g => expect(checkGoal(st, g.goal), `${t.id}: Ziel nicht erreicht: ${g.text}`).toBe(true))
          break
        }
        case 'yaml': t.bugs.forEach(b => { expect(b.fix).toBeLessThan(b.fixes.length); expect(b.line).toBeLessThanOrEqual(t.code.split('\n').length) }); break
      }
      expect(t.explain.length, t.id).toBeGreaterThan(10)
      expect(t.hint, `${t.id} ohne Hinweis`).toBeTruthy()
    }
  })
  it('Bossaufgaben: mindestens drei verschiedene Aufgabentypen (kein reines Multiple Choice)', () => {
    for (const b of BOSSES) expect(new Set(b.stages.map(s => s.task.kind)).size).toBeGreaterThanOrEqual(3)
  })
  it('Multiple-Choice-Anteil der Missionsaufgaben ist begrenzt', () => {
    const ch = MISSIONS.flatMap(m => m.challenges)
    expect(ch.filter(t => t.kind === 'choice').length / ch.length).toBeLessThan(0.3)
  })
})
