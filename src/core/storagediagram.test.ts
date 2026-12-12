import { describe, it, expect } from 'vitest'
import { dockerRun, volRun, bindRun, scRun } from '../sims/Storage'

describe('Sektor-15-Diagramme laufen auf dem echten Simulator', () => {
  it('Docker: nur Volume und Bind-Mount überleben das Löschen des Containers', () => {
    expect(dockerRun('layer').found).toBe(false); expect(dockerRun('volume').found).toBe(true); expect(dockerRun('bind').found).toBe(true)
    expect(dockerRun('volume').volumes).toContain('data_volume')
  })
  it('Pod-Volumes: Lebensdauer-Matrix', () => {
    const m = (k: Parameters<typeof volRun>[0]) => (['restart', 'recreate', 'move'] as const).map(e => volRun(k, e).found)
    expect(m('layer')).toEqual([false, false, false]); expect(m('emptydir')).toEqual([true, false, false])
    expect(m('hostpath')).toEqual([true, true, false]); expect(m('pvc')).toEqual([true, true, false])
  })
  it('PVC-Bindung: kleinstes passendes PV, RWX, Selektor, zu groß → Pending bis spätes PV', () => {
    expect(bindRun('small', false).pvc).toMatch(/Bound\s+pv-medium/); expect(bindRun('rwx', false).pvc).toMatch(/Bound\s+pv-shared/)
    expect(bindRun('fast', false).pvc).toMatch(/Bound\s+pv-fast/); expect(bindRun('huge', false).bound).toBe(false)
    expect(bindRun('huge', false).why).toMatch(/no persistent volumes available/); expect(bindRun('huge', true).pvc).toMatch(/Bound\s+pv-late/)
  })
  it('StorageClass: statisch Pending, Immediate gebunden, WFFC erst nach dem Pod, Cloud ohne Treiber Pending', () => {
    expect(scRun('static').bound).toBe(false); expect(scRun('immediate').bound).toBe(true)
    const w = scRun('wffc'); expect(w.before).toMatch(/Pending/); expect(w.bound).toBe(true)
    const c = scRun('cloud'); expect(c.bound).toBe(false); expect(c.why).toMatch(/external provisioner/)
  })
})
