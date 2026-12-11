import { describe, it, expect } from 'vitest'
import { healthRun, nodesOk, HEALTH, csrRun, csrCmds, kcRun, KC_CTX } from '../sims/Certs'

describe('Sektor-12-Diagramme laufen auf dem echten Simulator', () => {
  it('Zertifikats-Gesundheit: jedes Fehlerbild bricht den Cluster, die Reparatur heilt ihn', () => {
    expect(nodesOk(healthRun('ok', false).nodes)).toBe(true)
    for (const h of HEALTH.filter(x => x.id !== 'ok')) {
      expect(nodesOk(healthRun(h.id, false).nodes), `${h.id} kaputt`).toBe(false)
      expect(nodesOk(healthRun(h.id, true).nodes), `${h.id} repariert`).toBe(true)
    }
  })
  it('check-expiration zeigt <invalid> bei Ablauf', () => {
    expect(healthRun('expired', false).check).toMatch(/<invalid>/)
    expect(healthRun('ok', false).check).not.toMatch(/<invalid>/)
  })
  it('CSR-Ablauf: genehmigt → Zertifikat; abgelehnt → keins; falsche Usage → Failed', () => {
    const n = csrCmds('approve').length
    expect(csrRun('approve', n).per.flat().pop()!.out).toMatch(/subject=.*sally/)
    expect(csrRun('approve', 4).state).toMatch(/Approved,Issued/)
    expect(csrRun('deny', 4).state).toMatch(/Denied/)
    expect(csrRun('badusage', 4).state).toMatch(/Failed/)
    expect(csrRun('approve', 2).state).toMatch(/Pending/)
  })
  it('kubeconfig-Karte: jede Störung landet in der erwarteten Stufe', () => {
    const st = (c: string) => kcRun(c).stage
    expect(st('dev')).toBe('authz')
    expect(st('stale-token')).toBe('authn')
    expect(st('wrong-ca')).toBe('tls')
    expect(st('prod')).toBe('connect')
    expect(KC_CTX.length).toBe(5)
    expect(kcRun('dev').view).toMatch(/namespace: kube-system/)
  })
})
