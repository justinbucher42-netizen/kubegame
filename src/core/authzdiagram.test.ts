import { describe, it, expect } from 'vitest'
import { apiGroupRun, rbacRun, authzRun, saTokRun } from '../sims/Authz'

describe('Sektor-13-Diagramme laufen auf dem echten Simulator', () => {
  it('API-Gruppen: Discovery-Pfade über kubectl proxy', () => {
    expect(apiGroupRun('/api').out).toMatch(/APIVersions/)
    expect(apiGroupRun('/apis').out).toMatch(/"name": "apps"/)
    expect(apiGroupRun('/apis/apps/v1').out).toMatch(/"name": "deployments"/)
    expect(apiGroupRun('/version').out).toMatch(/gitVersion/)
  })
  it('RBAC-Geltungsbereich: Role/RoleBinding/ClusterRole/ClusterRoleBinding', () => {
    const ok = (s: Parameters<typeof rbacRun>[0]) => rbacRun(s).cells.map(c => c.ok)
    expect(ok('none')).toEqual([false, false, false, false])
    expect(ok('role-rb')).toEqual([true, false, false, false]) // Role: nur Namespace dev, Nodes wirkungslos
    expect(ok('crole-rb')).toEqual([true, false, false, false])
    expect(ok('crole-crb')).toEqual([true, true, false, true])
  })
  it('Autorisierungsmodi', () => {
    const o = (m: Parameters<typeof authzRun>[0]) => authzRun(m).map(c => c.ok)
    expect(o('allow')).toEqual([true, true, true, true])
    expect(o('rbac')).toEqual([false, false, false, true])
    expect(o('rbac-bound')).toEqual([true, false, false, true])
    expect(o('deny')).toEqual([false, false, false, false])
    expect(o('deny-allow')).toEqual([true, true, true, true])
    expect(o('abac')).toEqual([true, false, false, false])
  })
  it('ServiceAccount-Tokens: TokenRequest läuft ab, Secret-Token nicht', () => {
    expect(saTokRun('request').cases.map(c => c.ok)).toEqual([true, false])
    expect(saTokRun('secret').cases.map(c => c.ok)).toEqual([true, true])
  })
})
