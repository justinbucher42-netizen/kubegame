import type { LabSeed } from '../../core/types'
export type NetSeed = NonNullable<LabSeed['net']>
export const names = (net: NetSeed) => Object.keys(net.hosts).map(name => ({ name }))
/** Drei Hosts: A – B (Router mit zwei NICs) – C */
export const ABC: NetSeed = { hosts: {
  'host-a': { ifaces: [{ name: 'eth0', ip: '192.168.1.5/24', seg: 'lan1' }] },
  'host-b': { ifaces: [{ name: 'eth0', ip: '192.168.1.6/24', seg: 'lan1' }, { name: 'eth1', ip: '192.168.2.6/24', seg: 'lan2' }] },
  'host-c': { ifaces: [{ name: 'eth0', ip: '192.168.2.5/24', seg: 'lan2' }] },
} }
/** Büro-Netz mit DNS-Server 192.168.1.100 */
export const OFFICE: NetSeed = {
  hosts: {
    'host-a': { ifaces: [{ name: 'eth0', ip: '192.168.1.10/24', seg: 'lan' }] },
    'host-b': { ifaces: [{ name: 'eth0', ip: '192.168.1.11/24', seg: 'lan' }] },
    'dns-server': { ifaces: [{ name: 'eth0', ip: '192.168.1.100/24', seg: 'lan' }], hosts: '127.0.0.1 localhost\n192.168.1.10 web\n192.168.1.11 db\n192.168.1.12 file\n' },
  },
  dns: {
    '192.168.1.100': { records: ['web.mycompany.com A 192.168.1.10', 'db.mycompany.com A 192.168.1.11', 'www.mycompany.com CNAME web.mycompany.com'], forward: '8.8.8.8' },
    '8.8.8.8': { records: ['www.google.com A 142.250.1.1'] },
  },
}
/** Host mit Bridge-/Namespace-Aufbau (Sektor 16, Mission 3) */
export const NSHOST: NetSeed = { hosts: {
  host: { ifaces: [{ name: 'eth0', ip: '192.168.1.2/24', seg: 'lan' }] },
  'lan-host': { ifaces: [{ name: 'eth0', ip: '192.168.1.3/24', seg: 'lan' }] },
} }
/** Zwei Nodes mit je einem Pod-Namespace `blue` an der Node-Bridge `v-net-0` (Mission 5) */
export const podSetup = (sub: number, ip: string) => [
  'ip link add v-net-0 type bridge', 'ip link set dev v-net-0 up', `ip addr add 10.244.${sub}.1/24 dev v-net-0`, 'ip netns add blue',
  'ip link add veth0 type veth peer name veth1', 'ip link set veth0 master v-net-0', 'ip link set veth0 up', 'ip link set veth1 netns blue',
  `ip -n blue addr add ${ip}/24 dev veth1`, 'ip -n blue link set veth1 up', `ip -n blue route add default via 10.244.${sub}.1`,
]
export const OBJ = (text: string) => ({ text, kind: 'Object' as const })
/** Bridge v-net-0 mit den Namespaces red/blue (192.168.15.1/.2), alles aktiv; `hostIp`: Bridge bekommt 192.168.15.5/24 */
export const nsSetup = (hostIp = false, ns: string[] = ['red', 'blue']) => {
  const c = ['ip link add v-net-0 type bridge', 'ip link set dev v-net-0 up']
  ns.forEach((n, i) => c.push(`ip netns add ${n}`, `ip link add veth-${n} type veth peer name veth-${n}-br`, `ip link set veth-${n} netns ${n}`, `ip link set veth-${n}-br master v-net-0`, `ip link set veth-${n}-br up`, `ip -n ${n} addr add 192.168.15.${i + 1}/24 dev veth-${n}`, `ip -n ${n} link set veth-${n} up`))
  if (hostIp) c.push('ip addr add 192.168.15.5/24 dev v-net-0')
  return c
}
