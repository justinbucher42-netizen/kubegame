import { describe, it, expect } from 'vitest'
import { newSim, run, checkGoal } from './kubesim'
import type { LabSeed } from './types'

const sim = (net: NonNullable<LabSeed['net']>, names: string[]) => newSim({ nodes: names.map(name => ({ name })), net })
const o = (st: ReturnType<typeof sim>, c: string) => run(st, c).out
const ROUTER = () => sim({ hosts: {
  'host-a': { ifaces: [{ name: 'eth0', ip: '192.168.1.5/24', seg: 'lan1' }] },
  'host-b': { ifaces: [{ name: 'eth0', ip: '192.168.1.6/24', seg: 'lan1' }, { name: 'eth1', ip: '192.168.2.6/24', seg: 'lan2' }] },
  'host-c': { ifaces: [{ name: 'eth0', ip: '192.168.2.5/24', seg: 'lan2' }] },
} }, ['host-a', 'host-b', 'host-c'])

describe('Switching & Routing', () => {
  it('gleiches Netz pingt, anderes Netz: unreachable → Route → Forwarding', () => {
    const st = ROUTER(); run(st, 'ssh host-a')
    expect(o(st, 'ping -c 1 192.168.1.6')).toMatch(/1 received/)
    expect(run(st, 'ping -c 1 192.168.2.5').out).toMatch(/Network is unreachable/)
    expect(o(st, 'ip route add 192.168.2.0/24 via 192.168.1.6')).toBe('')
    expect(run(st, 'ping -c 1 192.168.2.5').out).toMatch(/100% packet loss/)
    run(st, 'exit'); run(st, 'ssh host-c'); run(st, 'ip route add 192.168.1.0/24 via 192.168.2.6'); run(st, 'exit')
    run(st, 'ssh host-b'); expect(o(st, 'cat /proc/sys/net/ipv4/ip_forward')).toBe('0')
    run(st, 'ping -c 1 192.168.1.5')
    run(st, 'echo 1 > /proc/sys/net/ipv4/ip_forward'); run(st, 'exit'); run(st, 'ssh host-a')
    expect(o(st, 'ping -c 2 192.168.2.5')).toMatch(/2 received, 0% packet loss/)
    expect(checkGoal(st, { t: 'nping', from: 'host-a', to: '192.168.2.5' })).toBe(true)
    expect(o(st, 'ip route')).toContain('192.168.2.0/24 via 192.168.1.6 dev eth0')
    expect(run(st, 'ip route add 192.168.9.0/24 via 10.1.1.1').err).toBe(true)
  })
  it('Default-Gateway: unbekanntes Netz geht über default', () => {
    const st = sim({ hosts: { a: { ifaces: [{ name: 'eth0', ip: '192.168.1.10/24', seg: 's' }] }, gw: { fwd: true, ifaces: [{ name: 'eth0', ip: '192.168.1.1/24', seg: 's' }, { name: 'eth1', ip: '172.217.194.1/24', seg: 'net' }] }, g: { ifaces: [{ name: 'eth0', ip: '172.217.194.5/24', seg: 'net' }], routes: ['default via 172.217.194.1'] } } }, ['a', 'gw', 'g'])
    run(st, 'ssh a'); expect(run(st, 'ping -c 1 172.217.194.5').err).toBe(true)
    run(st, 'ip route add default via 192.168.1.1'); expect(o(st, 'ping -c 1 172.217.194.5')).toMatch(/1 received/)
    expect(o(st, 'route')).toContain('0.0.0.0         192.168.1.1')
  })
})

describe('DNS', () => {
  const S = () => sim({
    hosts: { a: { ifaces: [{ name: 'eth0', ip: '192.168.1.10/24', seg: 's' }] }, db: { ifaces: [{ name: 'eth0', ip: '192.168.1.11/24', seg: 's' }] }, dns: { ifaces: [{ name: 'eth0', ip: '192.168.1.100/24', seg: 's' }] } },
    dns: { '192.168.1.100': { records: ['web.mycompany.com A 192.168.1.11', 'db.mycompany.com A 192.168.1.11', 'www.mycompany.com CNAME web.mycompany.com'], forward: '8.8.8.8' }, '8.8.8.8': { records: ['www.google.com A 142.250.1.1'] } },
  }, ['a', 'db', 'dns'])
  it('hosts, resolv.conf, search, nslookup ignoriert hosts, CNAME', () => {
    const st = S(); run(st, 'ssh a')
    expect(run(st, 'ping -c 1 db').out).toMatch(/Name or service not known/)
    run(st, 'echo "192.168.1.11 db" >> /etc/hosts'); expect(o(st, 'ping -c 1 db')).toMatch(/1 received/)
    expect(run(st, 'nslookup db').err).toBe(true)
    run(st, 'echo "nameserver 192.168.1.100" > /etc/resolv.conf')
    expect(o(st, 'nslookup web.mycompany.com')).toContain('Address: 192.168.1.11')
    expect(run(st, 'ping -c 1 web').err).toBe(true)
    run(st, 'echo "search mycompany.com" >> /etc/resolv.conf'); expect(o(st, 'ping -c 1 web')).toMatch(/1 received/)
    expect(o(st, 'nslookup www.mycompany.com')).toContain('canonical name')
    expect(o(st, 'dig web.mycompany.com')).toContain('ANSWER SECTION')
    expect(o(st, 'nslookup www.google.com')).toContain('142.250.1.1')
    run(st, 'echo "192.168.1.11 www.google.com" >> /etc/hosts')
    expect(checkGoal(st, { t: 'nres', from: 'a', name: 'www.google.com', ip: '192.168.1.11' })).toBe(true)
  })
})

describe('Namespaces, Bridge, NAT', () => {
  const S = () => sim({ hosts: { host: { fwd: false, ifaces: [{ name: 'eth0', ip: '192.168.1.2/24', seg: 'lan' }] }, lan: { ifaces: [{ name: 'eth0', ip: '192.168.1.3/24', seg: 'lan' }] } } }, ['host', 'lan'])
  it('veth zwischen zwei Namespaces, dann Bridge, Gateway, NAT', () => {
    const st = S(); run(st, 'ssh host')
    run(st, 'ip netns add red'); run(st, 'ip netns add blue'); expect(o(st, 'ip netns')).toContain('blue')
    expect(o(st, 'ip -n red link')).not.toContain('eth0')
    run(st, 'ip link add veth-red type veth peer name veth-blue'); run(st, 'ip link set veth-red netns red'); run(st, 'ip link set veth-blue netns blue')
    run(st, 'ip -n red addr add 192.168.15.1/24 dev veth-red'); run(st, 'ip -n blue addr add 192.168.15.2/24 dev veth-blue')
    expect(run(st, 'ip netns exec red ping -c 1 192.168.15.2').out).toMatch(/unreachable/)
    run(st, 'ip -n red link set veth-red up'); run(st, 'ip -n blue link set veth-blue up')
    expect(o(st, 'ip netns exec red ping -c 1 192.168.15.2')).toMatch(/1 received/)
    expect(o(st, 'ip netns exec red arp')).toContain('192.168.15.2')
    expect(o(st, 'arp')).toBe('')
  })
  it('Bridge + Host-Gateway + NAT + DNAT', () => {
    const st = S(); run(st, 'ssh host')
    run(st, 'ip link add v-net-0 type bridge'); run(st, 'ip link set dev v-net-0 up')
    for (const c of ['red', 'blue']) { run(st, `ip netns add ${c}`); run(st, `ip link add veth-${c} type veth peer name veth-${c}-br`); run(st, `ip link set veth-${c} netns ${c}`); run(st, `ip link set veth-${c}-br master v-net-0`); run(st, `ip link set veth-${c}-br up`); run(st, `ip -n ${c} link set veth-${c} up`) }
    run(st, 'ip -n red addr add 192.168.15.1/24 dev veth-red'); run(st, 'ip -n blue addr add 192.168.15.2/24 dev veth-blue')
    expect(o(st, 'ip netns exec red ping -c 1 192.168.15.2')).toMatch(/1 received/)
    expect(run(st, 'ping -c 1 192.168.15.1').err).toBe(true)
    run(st, 'ip addr add 192.168.15.5/24 dev v-net-0'); expect(o(st, 'ping -c 1 192.168.15.1')).toMatch(/1 received/)
    expect(run(st, 'ip netns exec blue ping -c 1 192.168.1.3').out).toMatch(/unreachable/)
    expect(run(st, 'ip netns exec blue ip route add 192.168.1.0/24 via 10.9.9.9').err).toBe(true)
    run(st, 'ip netns exec blue ip route add 192.168.1.0/24 via 192.168.15.5')
    expect(run(st, 'ip netns exec blue ping -c 1 192.168.1.3').out).toMatch(/100% packet loss/)
    run(st, 'sysctl -w net.ipv4.ip_forward=1'); expect(run(st, 'ip netns exec blue ping -c 1 192.168.1.3').out).toMatch(/100% packet loss/)
    expect(run(st, 'iptables -t nat -A PREROUTING -j MASQUERADE').err).toBe(true)
    run(st, 'iptables -t nat -A POSTROUTING -s 192.168.15.0/24 -j MASQUERADE')
    expect(o(st, 'ip netns exec blue ping -c 1 192.168.1.3')).toMatch(/1 received/)
    run(st, 'ip netns exec blue ip route add default via 192.168.15.5')
    expect(checkGoal(st, { t: 'nroute', host: 'host/blue', dst: 'default', via: '192.168.15.5' })).toBe(true)
    // Dienst im Namespace + DNAT
    run(st, 'ip netns exec blue python3 -m http.server 80')
    expect(o(st, 'curl 192.168.15.2')).toContain('Directory listing')
    run(st, 'exit'); run(st, 'ssh lan'); expect(run(st, 'curl 192.168.1.2:80').err).toBe(true); run(st, 'exit'); run(st, 'ssh host')
    run(st, 'iptables -t nat -A PREROUTING -p tcp --dport 80 -j DNAT --to-destination 192.168.15.2:80')
    run(st, 'exit'); run(st, 'ssh lan'); expect(o(st, 'curl 192.168.1.2:80')).toContain('Directory listing')
    run(st, 'exit'); run(st, 'ssh host'); expect(run(st, 'iptables -t nat -L').out).toContain('MASQUERADE')
  })
})

describe('Docker-Netzwerk', () => {
  const S = () => sim({ hosts: { dh: { docker: true, ifaces: [{ name: 'eth0', ip: '192.168.1.10/24', seg: 'lan' }] }, ext: { ifaces: [{ name: 'eth0', ip: '192.168.1.3/24', seg: 'lan' }] } } }, ['dh', 'ext'])
  it('bridge, -p Portmapping, host, none', () => {
    const st = S(); run(st, 'ssh dh')
    const id = o(st, 'docker run -d --name web nginx'); expect(id).toMatch(/^[0-9a-f]{12}$/)
    expect(o(st, 'curl http://172.17.0.2:80')).toContain('Welcome to nginx')
    expect(o(st, 'docker inspect web')).toContain('"IPAddress": "172.17.0.2"')
    run(st, 'exit'); run(st, 'ssh ext'); expect(run(st, 'curl 192.168.1.10:8080').err).toBe(true); run(st, 'exit'); run(st, 'ssh dh')
    run(st, 'docker run -d --name web2 -p 8080:80 nginx'); run(st, 'exit'); run(st, 'ssh ext')
    expect(o(st, 'curl 192.168.1.10:8080')).toContain('nginx'); run(st, 'exit'); run(st, 'ssh dh')
    expect(o(st, 'iptables -t nat -L -n')).toContain('to:172.17.0.3:80')
    expect(o(st, 'docker exec web ip addr')).toContain('172.17.0.2')
    run(st, 'docker run -d --name none1 --network none nginx')
    expect(o(st, 'docker exec none1 ip addr')).not.toContain('172.17')
    expect(run(st, 'docker run -d --name h1 --network host nginx').err).toBeFalsy()
    expect(run(st, 'docker run -d --name h2 --network host nginx').out).toMatch(/address already in use/)
    expect(checkGoal(st, { t: 'ncont', host: 'dh', name: 'web2', mode: 'bridge' })).toBe(true)
  })
})

describe('Pod-Netzwerk zwischen Nodes', () => {
  it('Bridges je Node, Cross-Node nur mit Routen', () => {
    const st = sim({ hosts: { n1: { fwd: true, ifaces: [{ name: 'eth0', ip: '192.168.1.11/24', seg: 'lan' }] }, n2: { fwd: true, ifaces: [{ name: 'eth0', ip: '192.168.1.12/24', seg: 'lan' }] } } }, ['n1', 'n2'])
    const pod = (node: string, sub: string, ip: string) => { run(st, `ssh ${node}`); if (!/v-net-0/.test(o(st, 'ip link'))) { run(st, 'ip link add v-net-0 type bridge'); run(st, 'ip link set dev v-net-0 up'); run(st, `ip addr add 10.244.${sub}.1/24 dev v-net-0`) } run(st, 'ip netns add blue'); run(st, 'ip link add veth0 type veth peer name veth1'); run(st, 'ip link set veth0 master v-net-0'); run(st, 'ip link set veth0 up'); run(st, 'ip link set veth1 netns blue'); run(st, `ip -n blue addr add ${ip}/24 dev veth1`); run(st, 'ip -n blue link set veth1 up'); run(st, `ip -n blue route add default via 10.244.${sub}.1`); run(st, 'exit') }
    pod('n1', '1', '10.244.1.2'); pod('n2', '2', '10.244.2.2')
    expect(checkGoal(st, { t: 'nping', from: 'n1/blue', to: '10.244.2.2' })).toBe(false)
    run(st, 'ssh n1'); run(st, 'ip route add 10.244.2.0/24 via 192.168.1.12'); run(st, 'exit'); run(st, 'ssh n2'); run(st, 'ip route add 10.244.1.0/24 via 192.168.1.11'); run(st, 'exit')
    expect(checkGoal(st, { t: 'nping', from: 'n1/blue', to: '10.244.2.2' })).toBe(true)
  })
})

describe('Ports & CoreDNS', () => {
  it('INPUT-DROP blockiert Port, Corefile mit fallthrough', () => {
    const st = sim({ hosts: { cp: { ifaces: [{ name: 'eth0', ip: '192.168.1.11/24', seg: 'l' }], listen: [{ port: 6443 }, { port: 10250 }] }, w: { ifaces: [{ name: 'eth0', ip: '192.168.1.12/24', seg: 'l' }], resolv: 'nameserver 192.168.1.100\n' }, d: { ifaces: [{ name: 'eth0', ip: '192.168.1.100/24', seg: 'l' }], hosts: '192.168.1.11 cp\n' } } }, ['cp', 'w', 'd'])
    st.files['Corefile'] = { text: '. {\n    hosts /etc/hosts\n}\n', kind: 'Object' }
    run(st, 'ssh w'); expect(o(st, 'nc -zv 192.168.1.11 6443')).toContain('succeeded'); expect(run(st, 'nc -zv 192.168.1.11 2379').out).toMatch(/refused/); run(st, 'exit')
    run(st, 'ssh cp'); run(st, 'iptables -A INPUT -p tcp --dport 6443 -j DROP'); run(st, 'exit'); run(st, 'ssh w')
    expect(run(st, 'nc -zv 192.168.1.11 6443').out).toMatch(/timed out/); run(st, 'exit')
    expect(checkGoal(st, { t: 'nres', from: 'w', name: 'cp', ip: '192.168.1.11' })).toBe(false)
    run(st, 'ssh d'); run(st, 'coredns -conf Corefile'); run(st, 'exit')
    expect(checkGoal(st, { t: 'nres', from: 'w', name: 'cp', ip: '192.168.1.11' })).toBe(true)
  })
})

describe('CNI-Bridge-Plugin & Seeds', () => {
  it('docker --network none + bridge add; setup-Befehle', () => {
    const st = sim({ hosts: { dh: { docker: true, cni: { name: 'mynet', bridge: 'cni0', subnet: '10.22.0.0/16', ipMasq: true }, ifaces: [{ name: 'eth0', ip: '192.168.1.10/24', seg: 'l' }] } } }, ['dh'])
    run(st, 'ssh dh'); const id = o(st, 'docker run -d --name web --network none nginx')
    expect(checkGoal(st, { t: 'ncontping', host: 'dh', name: 'web', to: '10.22.0.1' })).toBe(false)
    expect(o(st, `bridge add ${id} /var/run/netns/${id}`)).toContain('10.22.0.2/16')
    expect(checkGoal(st, { t: 'ncontping', host: 'dh', name: 'web', to: '10.22.0.1' })).toBe(true)
    expect(run(st, `bridge add ${id} /var/run/netns/${id}`).err).toBe(true)
    run(st, `bridge del ${id} /var/run/netns/${id}`); expect(checkGoal(st, { t: 'ncontping', host: 'dh', name: 'web', to: '10.22.0.1' })).toBe(false)
  })
  it('--dport ohne -p ist ein Fehler (Quellenfehler)', () => {
    const st = sim({ hosts: { h: { ifaces: [{ name: 'eth0', ip: '10.0.0.1/24' }], setup: ['ip link add b0 type bridge'] } } }, ['h'])
    run(st, 'ssh h'); expect(o(st, 'ip link')).toContain('b0')
    expect(run(st, 'iptables -t nat -A PREROUTING -j DNAT --dport 8080 --to-destination 10.0.0.2:80').out).toMatch(/unknown option "--dport"/)
  })
})
