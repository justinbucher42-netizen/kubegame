import type { Boss } from '../../core/types'
import { names, OBJ, nsSetup, podSetup } from './shared'
import type { NetSeed } from './shared'

const GW: NetSeed = { hosts: {
  'host-a': { ifaces: [{ name: 'eth0', ip: '192.168.1.10/24', seg: 'lan1' }] },
  router: { fwd: false, ifaces: [{ name: 'eth0', ip: '192.168.1.1/24', seg: 'lan1' }, { name: 'eth1', ip: '192.168.2.1/24', seg: 'lan2' }] },
  'host-b': { ifaces: [{ name: 'eth0', ip: '192.168.2.10/24', seg: 'lan2' }] },
} }
const TWO: NetSeed = { hosts: {
  node1: { fwd: true, ifaces: [{ name: 'eth0', ip: '192.168.1.11/24', seg: 'lan' }], setup: podSetup(1, '10.244.1.2') },
  node2: { fwd: true, ifaces: [{ name: 'eth0', ip: '192.168.1.12/24', seg: 'lan' }], setup: podSetup(2, '10.244.2.2') },
} }
void OBJ; void nsSetup

export const boss16: Boss = {
  zoneId: 'z16',
  name: 'BACKBONE-WÄCHTER ROUTER-0',
  tagline: 'Pakete kennen den Weg – wenn du ihn ihnen zeigst.',
  intro: 'Im Backbone-Kern wacht **Router-0**. Er prüft, ob du Pakete **vom Kabel bis zum Pod-Netz** begleiten kannst: Routing und Gateway, Namensauflösung, Namespaces, Docker-Ports und die Routen zwischen Nodes.',
  stages: [
    {
      title: 'Phase 1 · Zwei Netze, ein Router',
      story: '`host-a` (192.168.1.10) will `host-b` (192.168.2.10) erreichen. Der Router steht dazwischen, leitet aber nichts weiter.',
      task: {
        id: 'b16-s1', kind: 'lab', bossOnly: true, concepts: ['nw.route', 'nw.gw', 'nw.fwd'],
        prompt: 'Gib `host-a` und `host-b` den Router als Gateway und aktiviere das Forwarding auf dem Router. `host-a` soll `host-b` erreichen.',
        seed: { nodes: names(GW), net: GW },
        goals: [
          { text: 'Router leitet weiter', goal: { t: 'nfwd', host: 'router', on: true } },
          { text: 'host-b hat Route via Router', goal: { t: 'nroute', host: 'host-b', dst: '192.168.1.0/24', via: '192.168.2.1' } },
          { text: 'host-a erreicht host-b', goal: { t: 'nping', from: 'host-a', to: '192.168.2.10' } },
        ],
        solution: ['ssh host-a', 'ip route add 192.168.2.0/24 via 192.168.1.1', 'exit', 'ssh host-b', 'ip route add 192.168.1.0/24 via 192.168.2.1', 'exit', 'ssh router', 'echo 1 > /proc/sys/net/ipv4/ip_forward', 'exit', 'ssh host-a', 'ping -c 1 192.168.2.10'],
        hint: 'Routen auf beiden Hosts; `ip_forward` auf dem Router.',
        explain: 'Ein Linux-Host leitet nur weiter, wenn `ip_forward=1`; beide Seiten brauchen Hin- und Rückweg.',
      },
    },
    {
      title: 'Phase 2 · Wer löst auf?',
      story: 'Ein Pod findet `db-service` nicht, obwohl der Dienst läuft. Der Wächter zeigt dir die Befunde.',
      task: {
        id: 'b16-s2', kind: 'diagnose', bossOnly: true, concepts: ['dns.order', 'dns.hosts', 'dns.server', 'dns.search'],
        prompt: 'Finde die Ursache.',
        scenario: 'Auf einem Host lautet `/etc/hosts`: `192.168.1.50 web`. `ping web` geht, `ping db` meldet *Name or service not known*. `nslookup db` gegen den DNS-Server liefert `10.0.0.9`.',
        needClues: 2,
        commands: [
          { label: 'cat /etc/resolv.conf', re: '^cat /etc/resolv\\.conf$', out: '(leer – kein nameserver-Eintrag)', clue: true },
          { label: 'cat /etc/hosts', re: '^cat /etc/hosts$', out: '192.168.1.50 web', clue: true },
          { label: 'nslookup db 10.0.0.2', re: '^nslookup db 10\\.0\\.0\\.2$', out: 'Name: db\nAddress: 10.0.0.9', clue: true },
          { label: 'ip addr', re: '^ip addr$', out: 'eth0 192.168.1.10/24 UP' },
        ],
        question: 'Was fehlt?',
        options: [
          { text: 'Ein `nameserver 10.0.0.2` in `/etc/resolv.conf` – lokal steht nur `web`, der DNS-Server ist nicht eingetragen.', why: '' },
          { text: 'Ein neuer A-Record für `web`.', why: '`web` löst lokal auf.' },
          { text: 'IP-Forwarding.', why: 'Es geht um Namensauflösung.' },
          { text: 'Eine neue Bridge.', why: 'Kein Bridge-Problem.' },
        ],
        correct: 0,
        hint: 'Wo kommt die Auflösung von `db` her?',
        explain: 'Reihenfolge: `/etc/hosts`, dann DNS-Server aus `/etc/resolv.conf`. Der Server funktioniert, ist aber nicht eingetragen.',
      },
    },
    {
      title: 'Phase 3 · Der isolierte Namespace',
      story: 'Der Namespace `blue` soll mit der Bridge `v-net-0` und der Außenwelt reden.',
      task: {
        id: 'b16-s3', kind: 'lab', bossOnly: true, concepts: ['ns.iso', 'ns.veth', 'ns.bridge', 'ns.gw'],
        prompt: 'Baue die Verbindung: veth-Paar `veth-b`/`veth-br`, `veth-br` an `v-net-0`, `veth-b` nach `blue` mit `192.168.15.2/24`, Default-Route über `192.168.15.1`; `blue` soll `192.168.15.1` anpingen.',
        seed: { nodes: [{ name: 'host' }], net: { hosts: { host: { fwd: true, ifaces: [{ name: 'eth0', ip: '192.168.1.2/24', seg: 'lan' }], setup: ['ip link add v-net-0 type bridge', 'ip link set dev v-net-0 up', 'ip addr add 192.168.15.1/24 dev v-net-0', 'ip netns add blue'] } } } },
        goals: [
          { text: 'blue hat 192.168.15.2/24 (up)', goal: { t: 'nif', host: 'host/blue', name: 'veth-b', ip: '192.168.15.2/24', up: true } },
          { text: 'Default-Route in blue', goal: { t: 'nroute', host: 'host/blue', dst: 'default', via: '192.168.15.1' } },
          { text: 'blue erreicht die Bridge', goal: { t: 'nping', from: 'host/blue', to: '192.168.15.1' } },
        ],
        solution: ['ssh host', 'ip link add veth-b type veth peer name veth-br', 'ip link set veth-br master v-net-0', 'ip link set veth-br up', 'ip link set veth-b netns blue', 'ip -n blue addr add 192.168.15.2/24 dev veth-b', 'ip -n blue link set veth-b up', 'ip -n blue route add default via 192.168.15.1', 'ip netns exec blue ping -c 1 192.168.15.1'],
        hint: 'Kabel · Bridge-Ende · Namespace-Ende · Adresse · up · Route.',
        explain: 'Das ist der Grundablauf jedes CNI-`add`: veth, master, netns, Adresse, up, Route.',
      },
    },
    {
      title: 'Phase 4 · Port-Zuordnung',
      story: 'Welche Aussage über Docker-Netzwerke und veröffentlichte Ports stimmt?',
      task: {
        id: 'b16-s4', kind: 'classify', bossOnly: true, concepts: ['dn.modes', 'dn.port', 'dn.bridge'],
        prompt: 'Ordne zu: Welcher Netzwerkmodus beschreibt die Aussage?',
        categories: ['none', 'host', 'bridge'],
        items: [
          { text: 'Container ist komplett vom Netz getrennt', cat: 0, why: 'Modus `none`.' },
          { text: 'Container teilt sich das Netz des Hosts – kein Port-Mapping nötig', cat: 1, why: 'Modus `host`.' },
          { text: 'Standard: privates Netz `172.17.0.0/16` hinter `docker0`', cat: 2, why: 'Modus `bridge`.' },
          { text: 'Zugriff von außen nur über `-p 8080:80` (DNAT)', cat: 2, why: 'Bridge braucht Port-Veröffentlichung.' },
          { text: 'Zwei Container können nicht denselben Port belegen', cat: 1, why: 'Gemeinsames Host-Netz.' },
        ],
        hint: 'none · host · bridge.',
        explain: '`-p` erzeugt eine DNAT-Regel im Namespace des Hosts – nur beim Bridge-Modus nötig.',
      },
    },
    {
      title: 'Phase 5 · Pods auf zwei Nodes',
      story: 'Die Pods `10.244.1.2` (node1) und `10.244.2.2` (node2) müssen sich ohne NAT erreichen.',
      task: {
        id: 'b16-s5', kind: 'lab', bossOnly: true, concepts: ['pn.routes', 'pn.reqs', 'pn.bridge'],
        prompt: 'Trage auf beiden Nodes die Route zum Pod-Netz des anderen ein. `node1/blue` soll `10.244.2.2` anpingen.',
        seed: { nodes: names(TWO), net: TWO },
        goals: [
          { text: 'Route auf node1', goal: { t: 'nroute', host: 'node1', dst: '10.244.2.0/24', via: '192.168.1.12' } },
          { text: 'Route auf node2', goal: { t: 'nroute', host: 'node2', dst: '10.244.1.0/24', via: '192.168.1.11' } },
          { text: 'Pod-zu-Pod-Ping', goal: { t: 'nping', from: 'node1/blue', to: '10.244.2.2' } },
        ],
        solution: ['ssh node1', 'ip route add 10.244.2.0/24 via 192.168.1.12', 'exit', 'ssh node2', 'ip route add 10.244.1.0/24 via 192.168.1.11', 'exit', 'ssh node1', 'ip netns exec blue ping -c 1 10.244.2.2'],
        hint: 'Je Node eine Route ins fremde Pod-Netz.',
        explain: 'Ohne Routen kennt kein Node das Pod-Subnetz des anderen – ein CNI-Plug-in nimmt dir das ab.',
      },
    },
  ],
  victory: 'Router-0 verstummt, die Leitungen glühen. Du hast Pakete vom Kabel über Gateway, Namensauflösung, Namespaces und Docker-Ports bis in das Pod-Netz begleitet – das Backbone steht.',
  reward: { xp: 1100, credits: 320, item: 'Backbone-Siegel' },
}
