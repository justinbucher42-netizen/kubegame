import { describe, it, expect } from 'vitest'
import { routeRun, nsRun, dnsRun, dockerNetRun } from '../sims/Net'

describe('Netzwerk-Diagramme (echter Simulator)', () => {
  it('Routing: erst alle drei Bausteine ergeben einen Ping', () => {
    expect(routeRun({ routeA: false, routeC: false, fwd: false }).state).toMatch(/keine Route/)
    expect(routeRun({ routeA: true, routeC: false, fwd: true }).state).toMatch(/Rückweg/)
    expect(routeRun({ routeA: true, routeC: true, fwd: false }).state).toMatch(/ip_forward/)
    expect(routeRun({ routeA: true, routeC: true, fwd: true }).ok).toBe(true)
  })
  it('Namespaces: Bridge allein verbindet nur untereinander; NAT öffnet das LAN', () => {
    const a = nsRun({ bridgeIp: false, route: false, fwd: false, nat: false }).res
    expect(a.map(x => x.ok)).toEqual([true, false, false])
    const b = nsRun({ bridgeIp: true, route: true, fwd: true, nat: true }).res
    expect(b.map(x => x.ok)).toEqual([true, true, true])
    expect(nsRun({ bridgeIp: true, route: true, fwd: true, nat: false }).res[2].ok).toBe(false)
  })
  it('DNS: hosts vor DNS, search-Suffix', () => {
    const r0 = dnsRun({ hostsDb: false, resolv: false, search: false, dnsFirst: false }).rows
    expect(r0[0].pingOk).toBe(false)
    const r1 = dnsRun({ hostsDb: true, resolv: true, search: true, dnsFirst: false }).rows
    expect(r1[0].ping).toBe('192.168.1.99'); expect(r1[0].ns).toBe('192.168.1.11')
    const r2 = dnsRun({ hostsDb: true, resolv: true, search: true, dnsFirst: true }).rows
    expect(r2[0].ping).toBe('192.168.1.11')
    expect(dnsRun({ hostsDb: false, resolv: true, search: false, dnsFirst: false }).rows[2].ns).toBe('192.168.1.12')
  })
  it('Docker: none/host/bridge/-p', () => {
    expect(dockerNetRun('none').cip).toBe('')
    expect(dockerNetRun('bridge').checks.find(c => c.label.startsWith('Extern → 192.168.1.10:8080'))!.ok).toBe(false)
    expect(dockerNetRun('publish').checks.find(c => c.label.startsWith('Extern → 192.168.1.10:8080'))!.ok).toBe(true)
    expect(dockerNetRun('host').checks.find(c => c.label === 'Extern → 192.168.1.10:80')!.ok).toBe(true)
  })
})
