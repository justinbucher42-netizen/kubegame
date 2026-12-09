import { it, expect } from 'vitest'
import { newSim, run, checkGoal, expandSolution } from './kubesim'
import { MISSIONS, BOSSES } from '../content'
it('labs z06', () => {
  const bad: string[] = []
  const tasks = [...MISSIONS.filter(m => m.zoneId === 'z06').flatMap(m => [...m.challenges, ...m.quiz]), ...BOSSES.filter(b => b.zoneId === 'z06').flatMap(b => b.stages.map(s => s.task))]
  for (const t of tasks as any[]) if (t.kind === 'lab') {
    const st = newSim(t.seed)
    const outs: string[] = []
    for (const c of expandSolution(t.seed, t.solution) as string[]) { const r = run(st, c); outs.push(`$ ${c}\n${r.out}`) }
    for (const g of t.goals) if (!checkGoal(st, g.goal)) bad.push(`${t.id}: ${g.text}\n${outs.join('\n').slice(0, 2200)}`)
  }
  expect(bad.join('\n---\n')).toBe('')
})
