import { describe, it, expect } from 'vitest'
import { newSim, run, checkGoal } from './kubesim'
import type { LabSeed } from './types'

const NODES = [{ name: 'cp1', role: 'control-plane' as const }, { name: 'cp2', role: 'control-plane' as const }, { name: 'cp3', role: 'control-plane' as const }, { name: 'w1' }]
const HA: LabSeed['ha'] = { members: [{ name: 'cp1' }, { name: 'cp2' }, { name: 'cp3' }], lb: { name: 'lb01' } }
const sim = (ha: LabSeed['ha'] = HA, extra: LabSeed = {}) => newSim({ nodes: NODES, ha, ...extra })
type S = ReturnType<typeof sim>
const out = (st: S, c: string) => run(st, c).out

describe('etcd-Raft & Quorum', () => {
  it('3 Knoten: Quorum 2, ein Ausfall → Leader-Wechsel, zwei Ausfälle → kein Schreiben', () => {
    const st = sim()
    run(st, 'ssh cp1')
    expect(out(st, 'etcdctl member list')).toContain('cp2')
    expect(out(st, 'etcdctl put greeting hello')).toBe('OK')
    expect(out(st, 'etcdctl endpoint status --cluster -w table')).toContain('true')
    expect(checkGoal(st, { t: 'hetcd', leader: 'cp1' })).toBe(true)
    run(st, 'systemctl stop etcd')
    expect(checkGoal(st, { t: 'hetcd', up: 2, quorum: true, leader: 'cp2' })).toBe(true)
    run(st, 'exit'); run(st, 'ssh cp2')
    expect(out(st, 'etcdctl get greeting')).toContain('hello')
    expect(out(st, 'etcdctl endpoint health --cluster')).toContain('unhealthy')
    run(st, 'systemctl stop etcd')
    expect(checkGoal(st, { t: 'hetcd', quorum: false, leader: 'none' })).toBe(true)
    run(st, 'exit'); run(st, 'ssh cp3')
    const w = run(st, 'etcdctl put a b'); expect(w.err).toBe(true); expect(w.out).toContain('kein Quorum')
    run(st, 'exit'); run(st, 'ssh cp1'); run(st, 'systemctl start etcd')
    expect(checkGoal(st, { t: 'hetcd', quorum: true, up: 2 })).toBe(true)
    expect(out(st, 'etcdctl get greeting')).toContain('hello')
  })
  it('gerade Anzahl toleriert nicht mehr Ausfälle (4 Knoten → Quorum 3)', () => {
    const st = sim({ members: ['a', 'b', 'c', 'd'].map(name => ({ name, api: false, cm: false, sch: false })) }, { nodes: [{ name: 'cp1', role: 'control-plane' }] })
    run(st, 'ssh a'); run(st, 'systemctl stop etcd'); expect(checkGoal(st, { t: 'hetcd', quorum: true })).toBe(true)
    run(st, 'exit'); run(st, 'ssh b'); run(st, 'systemctl stop etcd'); expect(checkGoal(st, { t: 'hetcd', quorum: false })).toBe(true)
  })
})

describe('Control-Plane-HA', () => {
  it('Load Balancer verteilt, Leases wandern beim Ausfall', () => {
    const st = sim()
    expect(out(st, 'curl -k https://lb01:6443/healthz')).toContain('ok')
    expect(out(st, 'kubectl get lease -n kube-system')).toContain('cp1_')
    run(st, 'ssh cp1'); run(st, 'shutdown -h now')
    expect(out(st, 'kubectl get nodes')).toContain('cp1')
    run(st, 'kubectl get lease -n kube-system'); for (let i = 0; i < 3; i++) run(st, 'kubectl get lease -n kube-system')
    expect(checkGoal(st, { t: 'hlease', name: 'kube-scheduler', notHolder: 'cp1', any: true })).toBe(true)
    expect(checkGoal(st, { t: 'hkube', ok: true })).toBe(true)
  })
  it('LB mit nur einem Backend: Ausfall dieses API-Servers → ServiceUnavailable; Konfiguration reparieren', () => {
    const st = sim({ ...HA, lb: { name: 'lb01', backends: ['cp1'] } })
    run(st, 'ssh cp1'); run(st, 'systemctl stop kube-apiserver'); run(st, 'exit')
    expect(out(st, 'kubectl get nodes')).toContain('ServiceUnavailable')
    run(st, 'ssh lb01')
    expect(out(st, 'cat /etc/haproxy/haproxy.cfg')).toContain('server cp1 192.168.56.11:6443 check')
    run(st, "echo '    server cp2 192.168.56.12:6443 check' >> /etc/haproxy/haproxy.cfg")
    expect(out(st, 'kubectl get nodes')).toContain('command not found')
    expect(checkGoal(st, { t: 'hlb', backends: 1 })).toBe(true)
    run(st, 'systemctl restart haproxy'); expect(checkGoal(st, { t: 'hlb', backends: 2, ok: true })).toBe(true)
    run(st, 'exit'); expect(out(st, 'kubectl get nodes')).toContain('cp1')
  })
  it('API-Server kennt nur ein etcd, das ausfällt → 500 bei healthz; Fix per sed + restart', () => {
    const st = sim({ members: ['e1', 'e2', 'e3'].map(name => ({ name, api: false, cm: false, sch: false })).concat([{ name: 'cp1', api: true, cm: true, sch: true, etcd: false } as never]) as never, etcdServers: { cp1: ['e1'] } }, { nodes: [{ name: 'cp1', role: 'control-plane' }] })
    expect(checkGoal(st, { t: 'hapi', host: 'cp1', ok: true })).toBe(true)
    run(st, 'ssh e1'); run(st, 'systemctl stop etcd'); run(st, 'exit')
    expect(checkGoal(st, { t: 'hetcd', quorum: true })).toBe(true)
    expect(checkGoal(st, { t: 'hapi', host: 'cp1', ok: false })).toBe(true)
    expect(out(st, 'kubectl get nodes')).toContain('Timeout')
    run(st, 'ssh cp1'); expect(out(st, 'curl -k https://cp1:6443/healthz')).toContain('etcd failed')
    const ip = (n: string) => out(st, 'cat /etc/systemd/system/kube-apiserver.service').match(/--etcd-servers=(\S+)/)![1]
    expect(ip('x')).toBe('https://192.168.56.11:2379')
    run(st, "sed -i 's|--etcd-servers=https://192.168.56.11:2379|--etcd-servers=https://192.168.56.11:2379,https://192.168.56.12:2379,https://192.168.56.13:2379|' /etc/systemd/system/kube-apiserver.service")
    expect(checkGoal(st, { t: 'hapi', host: 'cp1', ok: false })).toBe(true)
    run(st, 'systemctl restart kube-apiserver')
    expect(checkGoal(st, { t: 'hapi', host: 'cp1', etcd: 3, ok: true })).toBe(true)
  })
})

describe('Vagrant', () => {
  it('status/up/halt/ssh', () => {
    const st = newSim({ nodes: NODES.slice(0, 1).concat([{ name: 'node01' } as never]), ha: { vagrant: { vms: ['controlplane', 'node01'], created: false } } })
    expect(out(st, 'vagrant status')).toContain('not created')
    expect(out(st, 'vagrant up')).toContain('Machine booted and ready')
    expect(checkGoal(st, { t: 'hvm', name: 'node01', state: 'running' })).toBe(true)
    expect(out(st, 'vagrant halt node01')).toContain('Halting')
    expect(out(st, 'vagrant status')).toContain('poweroff')
    expect(run(st, 'vagrant ssh node01').err).toBe(true)
    run(st, 'vagrant up node01'); expect(run(st, 'vagrant ssh node01').out).toContain('Welcome')
  })
})
