import { describe, it, expect } from 'vitest'
import { cniRun, svcRun, dnsKRun, ingressRun } from '../sims/Knet'

describe('Cluster-Netzwerk-Diagramme (echter Simulator)', () => {
  it('CNI: ohne Plug-in nichts bereit, mit Weave ohne Toleration fehlt der GPU-Node, mit Toleration alles', () => {
    expect(cniRun({ plugin: false, tol: false }).allReady).toBe(false)
    const a = cniRun({ plugin: true, tol: false }); expect(a.allReady).toBe(false); expect(a.rows.find(r => r.node === 'node02')!.cniPod).toBe(false); expect(a.rows.find(r => r.node === 'node01')!.cniPod).toBe(true)
    expect(cniRun({ plugin: true, tol: true }).allReady).toBe(true)
  })
  it('kube-proxy: je Endpoint eine DNAT-Regel; IPVS zeigt Ziele; NodePort-Kette', () => {
    expect(svcRun({ replicas: 0, nodePort: false, ipvs: false }).dnat).toBe(0)
    expect(svcRun({ replicas: 3, nodePort: false, ipvs: false }).dnat).toBe(3)
    expect(svcRun({ replicas: 2, nodePort: true, ipvs: false }).text).toContain('dpt:30379')
    expect(svcRun({ replicas: 2, nodePort: false, ipvs: true }).dnat).toBe(2)
  })
  it('Cluster-DNS: Namespace-Suffix, Pod-Records, CoreDNS-Ausfall', () => {
    const a = dnsKRun({ fromApps: false, pods: true, coredns: true }).rows
    expect(a.map(r => r.ok)).toEqual([false, true, true, true, true, true])
    expect(dnsKRun({ fromApps: true, pods: true, coredns: true }).rows[0].ok).toBe(true)
    expect(dnsKRun({ fromApps: false, pods: false, coredns: true }).rows[4].ok).toBe(false)
    expect(dnsKRun({ fromApps: false, pods: true, coredns: false }).rows.every(r => !r.ok)).toBe(true)
  })
  it('Ingress: Pfade, fehlender Service, Default-Backend', () => {
    const base = { host: 'myonlinestore.com', path: '/wear', watchSvc: true, defBackend: false }
    expect(ingressRun(base).out).toContain('wear-service')
    expect(ingressRun({ ...base, path: '/watch' }).out).toContain('watch-service')
    expect(ingressRun({ ...base, path: '/watch', watchSvc: false }).out).toContain('503')
    expect(ingressRun({ ...base, path: '/shop' }).out).toContain('404')
    expect(ingressRun({ ...base, path: '/shop', defBackend: true }).out).toContain('default-backend')
  })
})
