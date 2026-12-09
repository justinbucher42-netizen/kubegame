import { describe, it, expect } from 'vitest'
import { replay, drainSeed, upgradeRun, etcdRun } from '../sims/Ops'

describe('Ops-Diagramme (echter Simulator)', () => {
  it('drain mit PDB 4 scheitert, mit PDB 3 gelingt', () => {
    const a = replay(drainSeed('4'), ['kubectl apply -f agent.yml', 'kubectl drain node01 --ignore-daemonsets --timeout=20s'], ['kubectl get nodes'])
    expect(a.outs[1]).toMatch(/disrupt|budget|timed out|Timeout/i)
    expect(a.view[0]).toMatch(/node01\s+Ready,SchedulingDisabled/)
    const b = replay(drainSeed('3'), ['kubectl apply -f agent.yml', 'kubectl drain node01 --ignore-daemonsets --timeout=20s'], ['kubectl get pods -o wide'])
    expect(b.outs[1]).toMatch(/drained/)
    expect(b.view[0]).not.toMatch(/web-\S+\s+\S+\s+Running\s+\d+\s+\S+\s+\S+\s+node01/)
  })
  it('Worker-Upgrade: Version v1.30.0 erst nach kubelet-Schritt, uncordon am Ende', () => {
    expect(upgradeRun(2).view[0]).toMatch(/node01\s+Ready,SchedulingDisabled\s+<none>\s+\S+\s+v1\.29\.6/)
    const r = upgradeRun(5).view[0]
    expect(r).toMatch(/node01\s+Ready\s+<none>\s+\S+\s+v1\.30\.0/)
  })
  it('etcd: Restore ohne hostPath ändert nichts, mit Tippfehler leer, korrekt zurück', () => {
    const base = ['backup', 'accident', 'restore']
    expect(etcdRun(base).view[0]).not.toMatch(/payments/)
    expect(etcdRun([...base, 'good']).view[0]).toMatch(/payments\s+2\/2/)
    expect(etcdRun([...base, 'good']).view[1]).toMatch(/app-config/)
    expect(etcdRun([...base, 'typo']).view[0]).not.toMatch(/payments/)
  })
})
