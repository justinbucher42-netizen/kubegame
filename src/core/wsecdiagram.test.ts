import { describe, it, expect } from 'vitest'
import { pullRun, ctxRun, netRun, NET_SRC } from '../sims/Wsec'

describe('Sektor-14-Diagramme laufen auf dem echten Simulator', () => {
  it('Registry-Zugang', () => {
    expect(pullRun('none').ok).toBe(false); expect(pullRun('none').status).toMatch(/ImagePullBackOff/)
    expect(pullRun('wrongpw').ok).toBe(false)
    expect(pullRun('secret').ok).toBe(true)
    expect(pullRun('sa').ok).toBe(true)
  })
  it('SecurityContext', () => {
    const d = ctxRun('default'); expect(d.id).toMatch(/^uid=0\(root\)/); expect(d.bnd).toHaveLength(14); expect(d.probes.map(p => p.ok)).toEqual([true, true, false, true])
    const u = ctxRun('user'); expect(u.id).toMatch(/^uid=1000/); expect(u.eff).toHaveLength(0); expect(u.probes.map(p => p.ok)).toEqual([false, false, false, false])
    expect(ctxRun('drop').probes[0].ok).toBe(false)
    expect(ctxRun('add').probes[2].ok).toBe(true)
    expect(ctxRun('priv').probes.every(p => p.ok)).toBe(true)
    expect(ctxRun('ro').probes[3].ok).toBe(false)
  })
  it('NetworkPolicy', () => {
    const grid = (v: Parameters<typeof netRun>[0]) => NET_SRC.map(s => netRun(v).cells.filter(c => c.src === s.label).map(c => c.ok))
    expect(grid('none')).toEqual([[true, true], [true, true], [true, true], [true, true]])
    expect(grid('db-ingress')).toEqual([[true, false], [false, false], [false, false], [false, false]])
    expect(grid('deny-all')).toEqual([[false, false], [false, false], [false, false], [false, false]])
    expect(grid('and')).toEqual([[false, false], [false, false], [true, true], [false, false]]) // nur der Pod, der Namespace-Label UND Pod-Label erfüllt
    expect(grid('or')).toEqual([[true, true], [false, false], [true, true], [false, false]]) // api (Pod-Label in prod) ODER jeder Pod im Namespace ops
    expect(grid('flannel')).toEqual([[true, true], [true, true], [true, true], [true, true]])
  })
})
