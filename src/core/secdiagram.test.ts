import { describe, it, expect } from 'vitest'
import { authRun, pkiRun, tlsRun, CONNS, CAS } from '../sims/Security'

describe('Sektor-11-Diagramme laufen auf dem echten Simulator', () => {
  it('Auth-Pipeline: Stufe hängt von Zugangsdaten, anonym und Bindung ab', () => {
    expect(authRun('none', false, false).stage).toBe('authn')
    expect(authRun('none', true, false).stage).toBe('authz')
    expect(authRun('bad', true, false).stage).toBe('authn')
    expect(authRun('token', false, false).stage).toBe('authz')
    expect(authRun('token', false, true).stage).toBe('ok')
    expect(authRun('cert', false, false).stage).toBe('authz')
    expect(authRun('cert', false, true).stage).toBe('ok')
    expect(authRun('evil', false, true).stage).toBe('tls')
  })
  it('PKI-Kette: nur die echte Kette mit SAN und Zeitraum besteht', () => {
    expect(pkiRun('good').verifyOut).toMatch(/: OK/)
    expect(pkiRun('good-other').verifyOut).toMatch(/Hostname mismatch/)
    expect(pkiRun('self').verifyOut).toMatch(/error (18|20)/)
    expect(pkiRun('nosan').verifyOut).toMatch(/: OK/) // openssl: CN-Fallback
    expect(pkiRun('nosan').showOut).toMatch(/keine SANs/)
    expect(pkiRun('expired').verifyOut).toMatch(/expired/)
  })
  it('TLS-Matrix: jede Verbindung besteht genau mit der passenden CA', () => {
    const ok = (c: string, ca: string) => /: OK\s*$/.test(tlsRun(c, ca).verify.trim())
    expect(ok('admin', 'ca')).toBe(true); expect(ok('admin', 'etcd')).toBe(false)
    expect(ok('etcd', 'etcd')).toBe(true); expect(ok('etcd', 'ca')).toBe(false)
    expect(ok('peer', 'etcd')).toBe(true)
    expect(CONNS.length).toBe(5); expect(CAS.length).toBe(3)
    for (const c of CONNS) for (const a of CAS) expect(tlsRun(c.id, a.id).verify.length).toBeGreaterThan(0)
  })
})
