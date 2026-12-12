import { describe, it, expect } from 'vitest'
import { sizeRun, haRun, quorumRun } from '../sims/Ha'

describe('HA-Diagramme (echter Simulator)', () => {
  it('Größe: Knoten-Typ und Grenzen', () => {
    expect(sizeRun(3, 30).type).toBe('m3.medium'); expect(sizeRun(50, 30).type).toBe('m3.xlarge'); expect(sizeRun(700, 30).type).toBe('c4.8xlarge')
    expect(sizeRun(6000, 10).nodesOk).toBe(false); expect(sizeRun(2000, 100).podsOk).toBe(false); expect(sizeRun(8, 150).perNodeOk).toBe(false)
  })
  it('Control-Plane: Ausfall von cp1 verschiebt Leases; LB mit einem Backend scheitert', () => {
    const a = haRun({ down: [], lbAll: true }); expect(a.kubectl).toBe(true); expect(a.leases.sch).toBe('cp1')
    const b = haRun({ down: ['cp1'], lbAll: true }); expect(b.kubectl).toBe(true); expect(b.leases.sch).toBe('cp2'); expect(b.leader).toBe('cp2')
    const c = haRun({ down: ['cp1'], lbAll: false }); expect(c.kubectl).toBe(false)
    const d = haRun({ down: ['cp1', 'cp2'], lbAll: true }); expect(d.quorum).toBe(false); expect(d.kubectl).toBe(false)
  })
  it('Quorum: 3→1 Ausfall ok, 4→2 Ausfälle nicht, 5→2 ok', () => {
    expect(quorumRun(3, 1).quorum).toBe(true); expect(quorumRun(3, 2).quorum).toBe(false)
    expect(quorumRun(4, 1).quorum).toBe(true); expect(quorumRun(4, 2).quorum).toBe(false); expect(quorumRun(5, 2).quorum).toBe(true); expect(quorumRun(5, 3).quorum).toBe(false)
    expect(quorumRun(3, 1).put).toBe('OK'); expect(quorumRun(4, 2).tolerates).toBe(1)
  })
})
