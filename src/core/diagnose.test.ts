import { describe, it, expect } from 'vitest'
import { TASKS } from '../content'

describe('diagnose-Aufgaben', () => {
  it('jedes Befehls-Label wird von der eigenen Regex akzeptiert (Spieler tippt das Label)', () => {
    for (const t of TASKS) if (t.kind === 'diagnose') for (const c of t.commands) expect(new RegExp(c.re).test(c.label), `${t.id}: ${c.label}`).toBe(true)
  })
})
