import type { Mission } from '../../core/types'
import { names, podSetup } from './shared'
import type { NetSeed } from './shared'

const PORTS = [{ port: 6443 }, { port: 10250 }, { port: 10259 }, { port: 10257 }, { port: 2379 }, { port: 2380 }]
const FW: NetSeed = { hosts: {
  controlplane: { ifaces: [{ name: 'eth0', ip: '192.168.1.11/24', seg: 'lan' }], listen: PORTS, rules: ['-A INPUT -p tcp --dport 6443 -j DROP', '-A INPUT -p tcp --dport 10250 -j DROP'] },
  node01: { ifaces: [{ name: 'eth0', ip: '192.168.1.12/24', seg: 'lan' }], listen: [{ port: 10250 }] },
} }
const HA: NetSeed = { hosts: {
  'cp-1': { ifaces: [{ name: 'eth0', ip: '192.168.1.11/24', seg: 'lan' }], listen: PORTS },
  'cp-2': { ifaces: [{ name: 'eth0', ip: '192.168.1.12/24', seg: 'lan' }], listen: PORTS, rules: ['-A INPUT -p tcp --dport 2380 -j DROP'] },
} }
const SAME: NetSeed = { hosts: { node1: { fwd: true, ifaces: [{ name: 'eth0', ip: '192.168.1.11/24', seg: 'lan' }], setup: [...podSetup(1, '10.244.1.2'), 'ip netns add red'] } } }
const TWO: NetSeed = { hosts: {
  node1: { fwd: true, ifaces: [{ name: 'eth0', ip: '192.168.1.11/24', seg: 'lan' }], setup: podSetup(1, '10.244.1.2') },
  node2: { fwd: true, ifaces: [{ name: 'eth0', ip: '192.168.1.12/24', seg: 'lan' }], setup: podSetup(2, '10.244.2.2') },
} }
const THREE: NetSeed = { hosts: {
  node1: { fwd: true, ifaces: [{ name: 'eth0', ip: '192.168.1.11/24', seg: 'lan' }], routes: ['default via 192.168.1.1'], setup: podSetup(1, '10.244.1.2') },
  node2: { fwd: true, ifaces: [{ name: 'eth0', ip: '192.168.1.12/24', seg: 'lan' }], routes: ['default via 192.168.1.1'], setup: podSetup(2, '10.244.2.2') },
  node3: { fwd: true, ifaces: [{ name: 'eth0', ip: '192.168.1.13/24', seg: 'lan' }], routes: ['default via 192.168.1.1'], setup: podSetup(3, '10.244.3.2') },
  router: { fwd: true, ifaces: [{ name: 'eth0', ip: '192.168.1.1/24', seg: 'lan' }] },
} }

export const m165: Mission = {
  id: 'm-16-5', zoneId: 'z16', order: 5, title: 'Cluster- & Pod-Netzwerk: Ports, Bridges, Routen', sourceId: '8.7', alsoSources: ['8.8'], difficulty: 3, minutes: 55,
  alert: 'BACKBONE · Die Nodes sehen sich, aber die Pods noch nicht. Zuerst die Ports der Control Plane, dann das Pod-Netz zwischen den Nodes.',
  briefing: 'Ein Kubernetes-Cluster braucht **Node-Netzwerk** (Interfaces, eindeutige Hostnamen/MACs, offene **Ports**) und ein **Pod-Netzwerk** nach drei Regeln: eigene IP je Pod, Pods eines Nodes sehen sich, Pods anderer Nodes **ohne NAT**. Kubernetes liefert das nicht selbst – ein **CNI-Plug-in** übernimmt es; hier siehst du, was es automatisiert.',
  concepts: [
    { id: 'cn.nodes', title: 'Node-Voraussetzungen', skill: 'networking', summary: 'Jeder Node braucht mindestens ein Interface mit konfigurierter Adresse, einen **eindeutigen Hostnamen** und eine **eindeutige MAC-Adresse** (wichtig bei geklonten VMs).' },
    { id: 'cn.ports', title: 'Ports der Control Plane', skill: 'networking', summary: 'API-Server **6443**; kubelet **10250** (alle Nodes); kube-scheduler **10259**; kube-controller-manager **10257**; etcd-Clients **2379**; etcd-Peers (mehrere Master) **2380**; NodePort-Services **30000–32767**. Firewalls, iptables-Regeln und Cloud-Security-Groups müssen sie erlauben.' },
    { id: 'pn.reqs', title: 'Die drei Pod-Netz-Regeln', skill: 'networking', summary: '1) Jeder Pod hat eine **eigene IP**. 2) Pods auf **demselben Node** erreichen sich per IP. 3) Pods auf **anderen Nodes** erreichen sich per IP **ohne NAT**. Kubernetes selbst setzt das nicht um – dafür gibt es CNI-Lösungen.' },
    { id: 'pn.bridge', title: 'Bridge & Subnetz je Node', skill: 'networking', summary: 'Jeder Node bekommt eine Bridge (z. B. `v-net-0`) mit **eigenem Pod-Subnetz** (`10.244.1.0/24`, `10.244.2.0/24` …). Pro Pod: Namespace, veth-Paar (ein Ende an der Bridge), IP aus dem Subnetz, Default-Route über die Bridge-Adresse.' },
    { id: 'pn.routes', title: 'Routen zwischen Nodes', skill: 'networking', summary: 'Node 1 kennt `10.244.2.0/24` nicht: `ip route add 10.244.2.0/24 via 192.168.1.12` (und umgekehrt). Skalierbarer: ein **zentraler Router** hält die Routen aller Pod-Subnetze (`10.244.0.0/16`), die Nodes nutzen ihn als Default-Gateway. Die Subnetze bilden dann ein großes Pod-Netz.' },
    { id: 'pn.cni', title: 'Automatisierung per CNI-Skript', skill: 'networking', summary: 'Das manuelle Skript wird zum CNI-Plug-in mit den Abschnitten **add** (veth, Bridge-Anschluss, IP, Route, up) und **delete** (aufräumen). Die Runtime ruft es auf, sobald ein Pod entsteht oder endet.' },
  ],
  theory: [
    {
      title: 'Node-Netzwerk und Ports', level: 'basics',
      blocks: [
        { t: 'compare', head: ['Komponente', 'Port', 'Wer spricht damit?'], rows: [['kube-apiserver', '6443', 'Worker, kubectl, externe Nutzer, alle Control-Plane-Komponenten'], ['kubelet', '10250', 'API-Server und Control Plane (auf **allen** Nodes)'], ['kube-scheduler', '10259', 'Control Plane (lokal)'], ['kube-controller-manager', '10257', 'Control Plane (lokal)'], ['etcd (Clients)', '2379', 'API-Server'], ['etcd (Peers, bei mehreren Mastern)', '2380', 'andere etcd-Mitglieder'], ['NodePort-Services', '30000–32767', 'Clients von außen']] },
        { t: 'text', md: 'Bei **mehreren Master-Nodes** gelten dieselben Ports; zusätzlich muss **2380** zwischen den etcd-Mitgliedern offen sein. Prüfen mit `nc -zv HOST PORT`: *succeeded* (offen), *Connection refused* (nichts lauscht), *timed out* (Firewall verwirft).' },
        { t: 'callout', kind: 'source', title: 'Korrektur zur Quelle', md: 'Die Quelle nennt Port **2380** „für etcd-Clients“. Falsch: **2379** ist der Client-Port (den der API-Server nutzt); **2380** dient der Kommunikation der **etcd-Mitglieder untereinander** (Peer-Port). Auch das Bild der Quelle ist für alle Abschnitte dasselbe (`Docker Networking`). Vollständige Liste: kubernetes.io › Ports and Protocols.' },
        { t: 'callout', kind: 'debug', title: 'refused vs. timed out', md: '**refused**: Der Host antwortet, aber kein Dienst lauscht – Dienst nicht gestartet oder falscher Port. **timed out**: Pakete verschwinden – Firewall, Security Group oder fehlende Route.' },
      ],
    },
    {
      title: 'Pod-Netz nach den drei Regeln', level: 'advanced',
      blocks: [
        { t: 'text', md: 'Kubernetes **verlangt**: (1) jeder Pod eine eigene IP, (2) alle Pods eines Nodes erreichen sich, (3) Pods verschiedener Nodes erreichen sich **ohne NAT**. Es **liefert** das nicht – du (oder ein Plug-in) baust es. Pro Node: Bridge, Subnetz, Skript je Pod.' },
        { t: 'code', lang: 'bash', code: '# je Node, anderes Subnetz (10.244.1.0/24, 10.244.2.0/24 …)\nip link add v-net-0 type bridge\nip link set dev v-net-0 up\nip addr add 10.244.1.1/24 dev v-net-0\n\n# je Pod\nip netns add blue\nip link add veth0 type veth peer name veth1\nip link set veth0 master v-net-0\nip link set veth0 up\nip link set veth1 netns blue\nip -n blue addr add 10.244.1.2/24 dev veth1\nip -n blue link set veth1 up\nip -n blue route add default via 10.244.1.1' },
        { t: 'callout', kind: 'source', title: 'Fehler in der Quelle', md: '**1)** Die Subnetze heißen erst `10.240.1/2/3`, später `10.244.x` – das Beispiel springt. Kubernetes-Pod-Netze sind üblicherweise `10.244.0.0/16` (Flannel) o. ä. **2)** Im Skript steht `ip -n NS route add default via …` **vor** `link set … up`: Auf einem `down`-Interface lehnt Linux das ab (*Nexthop has invalid gateway*) – erst `up`, dann die Route. **3)** Der Name `veth0`/`veth1` darf je Node nur einmal vergeben sein – bei mehreren Pods braucht jedes Paar eigene Namen. **4)** Das „Cross-Node“-Beispiel ergänzt nur Routen auf Node 1 und 2, nennt aber nicht, dass auch **`ip_forward`** auf den Nodes aktiv sein muss.' },
      ],
    },
    {
      title: 'Zwischen den Nodes und der CNI-Automatik', level: 'production',
      blocks: [
        { t: 'text', md: 'Der blaue Pod (`10.244.1.2`, Node 1) will den lila (`10.244.2.2`, Node 2) erreichen. Er schickt über sein Default-Gateway (Bridge `10.244.1.1`) – Node 1 kennt aber das Netz `10.244.2.0/24` nicht. Lösung: **statische Routen** (über die Node-Adresse des anderen Nodes):' },
        { t: 'code', lang: 'bash', code: '# Node 1 (192.168.1.11)\nip route add 10.244.2.0/24 via 192.168.1.12\n# Node 2 (192.168.1.12)\nip route add 10.244.1.0/24 via 192.168.1.11' },
        { t: 'text', md: 'Bei vielen Nodes wird das unübersichtlich: Ein **zentraler Router** hält alle Pod-Subnetze (`10.244.0.0/16`); die Nodes bekommen den Router als **Default-Gateway**. Die einzelnen /24-Netze verschmelzen logisch zu **einem** Pod-Netz.' },
        { t: 'callout', kind: 'internal', title: 'Von Hand → CNI', md: 'Das Skript muss bei **jedem Pod-Start** laufen und beim Ende aufräumen. CNI standardisiert genau das: `add` (veth, Bridge, IP, Route) und `delete`. Die Runtime ruft es auf; Plug-ins wie Weave, Flannel oder Calico erledigen auch die Cross-Node-Routen (nächster Sektor).' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm165-c1', kind: 'lab', concepts: ['cn.ports'],
      prompt: '**Port zu.** `node01` erreicht den API-Server (`controlplane:6443`) und den kubelet (`:10250`) nicht – es hängt (timed out). Prüfe mit `nc -zv 192.168.1.11 6443` und `10250`, suche die Ursache auf dem Control Plane (`iptables -L`) und öffne die Ports wieder (Regeln entfernen).',
      seed: { nodes: names(FW), net: FW },
      goals: [
        { text: 'node01 erreicht 6443', goal: { t: 'nconn', from: 'node01', to: '192.168.1.11', port: 6443 } },
        { text: 'node01 erreicht 10250', goal: { t: 'nconn', from: 'node01', to: '192.168.1.11', port: 10250 } },
        { text: 'Mit `nc` geprüft', goal: { t: 'ran', re: '^nc -zv 192\\.168\\.1\\.11 6443' } },
      ],
      solution: ['ssh node01', 'nc -zv 192.168.1.11 6443', 'nc -zv 192.168.1.11 10250', 'exit', 'ssh controlplane', 'iptables -L', 'iptables -D INPUT -p tcp --dport 6443 -j DROP', 'iptables -D INPUT -p tcp --dport 10250 -j DROP', 'exit', 'ssh node01', 'nc -zv 192.168.1.11 6443', 'nc -zv 192.168.1.11 10250'],
      hint: '`iptables -L` auf `controlplane`; `iptables -D INPUT -p tcp --dport PORT -j DROP`.',
      explain: '„timed out“ weist auf eine Firewall hin (verworfene Pakete) – „refused“ wäre ein fehlender Dienst gewesen.',
    },
    {
      id: 'm165-c2', kind: 'lab', concepts: ['cn.ports'],
      prompt: '**Zweiter Master.** `cp-2` soll dem etcd-Cluster von `cp-1` beitreten, scheitert aber. Ports 6443/2379 sind offen. Teste von `cp-1` aus `nc -zv 192.168.1.12 2380`, finde die Regel auf `cp-2` und entferne sie.',
      seed: { nodes: names(HA), net: HA },
      goals: [
        { text: 'cp-1 erreicht cp-2:2380', goal: { t: 'nconn', from: 'cp-1', to: '192.168.1.12', port: 2380 } },
        { text: 'Peer-Port getestet', goal: { t: 'ran', re: '^nc -zv 192\\.168\\.1\\.12 2380' } },
      ],
      solution: ['ssh cp-1', 'nc -zv 192.168.1.12 2379', 'nc -zv 192.168.1.12 2380', 'exit', 'ssh cp-2', 'iptables -L', 'iptables -D INPUT -p tcp --dport 2380 -j DROP', 'exit', 'ssh cp-1', 'nc -zv 192.168.1.12 2380'],
      hint: '2380 ist der Peer-Port; die DROP-Regel steht auf `cp-2`.',
      explain: 'Bei mehreren Mastern muss zusätzlich **2380** zwischen den etcd-Mitgliedern offen sein.',
    },
    {
      id: 'm165-c3', kind: 'lab', concepts: ['pn.bridge', 'pn.reqs'],
      prompt: '**Zweiter Pod auf demselben Node.** `node1` hat die Bridge `v-net-0` (10.244.1.1/24) und den Pod `blue` (10.244.1.2). Der leere Namespace `red` soll als zweiter Pod angeschlossen werden: veth-Paar `veth2`/`veth3`, `veth2` an die Bridge, `veth3` nach `red` mit `10.244.1.3/24`, Default-Route über `10.244.1.1`. Danach soll `red` den Pod `blue` anpingen.',
      seed: { nodes: names(SAME), net: SAME },
      goals: [
        { text: 'red hat 10.244.1.3/24 an veth3 (up)', goal: { t: 'nif', host: 'node1/red', name: 'veth3', ip: '10.244.1.3/24', up: true } },
        { text: 'Default-Route in red', goal: { t: 'nroute', host: 'node1/red', dst: 'default', via: '10.244.1.1' } },
        { text: 'red erreicht blue', goal: { t: 'nping', from: 'node1/red', to: '10.244.1.2' } },
      ],
      solution: ['ssh node1', 'ip link add veth2 type veth peer name veth3', 'ip link set veth2 master v-net-0', 'ip link set veth2 up', 'ip link set veth3 netns red', 'ip -n red addr add 10.244.1.3/24 dev veth3', 'ip -n red link set veth3 up', 'ip -n red route add default via 10.244.1.1', 'ip netns exec red ping -c 1 10.244.1.2'],
      hint: 'Wie in Mission 3: Kabel, Bridge-Ende, Namespace-Ende, Adresse, **up**, dann Route.',
      explain: 'Die Route kommt erst nach `up` – sonst lehnt Linux das Gateway ab. Das ist der Ablauf jedes CNI-`add`.',
    },
    {
      id: 'm165-c4', kind: 'lab', concepts: ['pn.routes', 'pn.reqs'],
      prompt: '**Pods auf zwei Nodes.** Pod `blue` auf `node1` (10.244.1.2) und auf `node2` (10.244.2.2). Prüfe, dass der Ping `node1/blue → 10.244.2.2` nicht geht (`ip netns exec blue ping …` auf node1), und trage auf **beiden** Nodes die Route zum jeweils anderen Pod-Netz ein.',
      seed: { nodes: names(TWO), net: TWO },
      goals: [
        { text: 'Route auf node1 zu 10.244.2.0/24', goal: { t: 'nroute', host: 'node1', dst: '10.244.2.0/24', via: '192.168.1.12' } },
        { text: 'Route auf node2 zu 10.244.1.0/24', goal: { t: 'nroute', host: 'node2', dst: '10.244.1.0/24', via: '192.168.1.11' } },
        { text: 'blue (node1) erreicht blue (node2)', goal: { t: 'nping', from: 'node1/blue', to: '10.244.2.2' } },
      ],
      solution: ['ssh node1', 'ip netns exec blue ping -c 1 10.244.2.2', 'ip route add 10.244.2.0/24 via 192.168.1.12', 'exit', 'ssh node2', 'ip route add 10.244.1.0/24 via 192.168.1.11', 'exit', 'ssh node1', 'ip netns exec blue ping -c 1 10.244.2.2'],
      hint: 'Je Node: `ip route add <anderes Pod-Netz> via <Node-IP des anderen>`.',
      explain: 'Ohne die Route weiß Node 1 nicht, wo `10.244.2.0/24` liegt; ohne Rückroute käme nie eine Antwort zurück.',
    },
    {
      id: 'm165-c5', kind: 'lab', concepts: ['pn.routes'],
      prompt: '**Zentraler Router.** Drei Nodes, alle mit Default-Gateway `192.168.1.1` (`router`). Statt 6 Routen auf den Nodes: Trage auf dem **Router** die drei Pod-Subnetze ein (`10.244.N.0/24 via 192.168.1.1N`). Dann soll `node1/blue` den Pod auf `node3` (10.244.3.2) erreichen.',
      seed: { nodes: names(THREE), net: THREE },
      goals: [
        { text: 'Router kennt 10.244.1.0/24', goal: { t: 'nroute', host: 'router', dst: '10.244.1.0/24', via: '192.168.1.11' } },
        { text: 'Router kennt 10.244.2.0/24', goal: { t: 'nroute', host: 'router', dst: '10.244.2.0/24', via: '192.168.1.12' } },
        { text: 'Router kennt 10.244.3.0/24', goal: { t: 'nroute', host: 'router', dst: '10.244.3.0/24', via: '192.168.1.13' } },
        { text: 'node1/blue erreicht node3/blue', goal: { t: 'nping', from: 'node1/blue', to: '10.244.3.2' } },
      ],
      solution: ['ssh router', 'ip route add 10.244.1.0/24 via 192.168.1.11', 'ip route add 10.244.2.0/24 via 192.168.1.12', 'ip route add 10.244.3.0/24 via 192.168.1.13', 'ip route', 'exit', 'ssh node1', 'ip netns exec blue ping -c 1 10.244.3.2'],
      hint: 'Auf `router`: drei `ip route add 10.244.N.0/24 via 192.168.1.1N`.',
      explain: 'Der Router kennt alle Pod-Subnetze; die Nodes schicken unbekannte Ziele per Default-Route dorthin – das Pod-Netz verhält sich wie **ein** Netz.',
    },
    {
      id: 'm165-c6', kind: 'terminal', concepts: ['pn.routes'],
      prompt: 'Auf Node 1 (`192.168.1.11`): Das Pod-Netz von Node 2 (`10.244.2.0/24`) liegt hinter dem Node `192.168.1.12`. Trage die Route ein.',
      accept: ['^ip route add 10\\.244\\.2\\.0/24 via 192\\.168\\.1\\.12$'], example: 'ip route add 10.244.2.0/24 via 192.168.1.12',
      output: '(keine Ausgabe – Route eingetragen)',
      near: [{ re: 'via 10\\.244\\.2\\.', msg: 'Das Gateway ist die **Node-Adresse** des anderen Nodes (192.168.1.12), nicht eine Pod-Adresse.' }],
      hint: 'Ziel: Pod-Subnetz; `via`: Node-IP des anderen Nodes.',
      explain: 'Node 1 reicht die Pakete an Node 2 weiter, der sie über seine Bridge zustellt.',
    },
    {
      id: 'm165-c7', kind: 'classify', concepts: ['cn.ports'],
      prompt: 'Welcher Port gehört zu welcher Komponente?',
      categories: ['6443', '10250', '2379 / 2380', '30000–32767'],
      items: [
        { text: 'kube-apiserver (Worker und kubectl sprechen ihn an)', cat: 0, why: 'API-Server: 6443.' },
        { text: 'kubelet auf jedem Node', cat: 1, why: 'kubelet-API: 10250.' },
        { text: 'etcd-Client-Port (API-Server → etcd)', cat: 2, why: '2379.' },
        { text: 'etcd-Peer-Verkehr zwischen Master-Nodes', cat: 2, why: '2380.' },
        { text: 'NodePort-Services', cat: 3, why: 'Bereich 30000–32767.' },
        { text: '`kubectl` aus dem Büro-Netz muss ihn erreichen', cat: 0, why: 'API-Server.' },
      ],
      hint: 'API · kubelet · etcd · NodePort.',
      explain: 'Diese Ports gehören in jede Firewall-/Security-Group-Regel eines Clusters.',
    },
    {
      id: 'm165-c8', kind: 'order', concepts: ['pn.routes', 'pn.reqs', 'pn.bridge'],
      prompt: 'Bringe den Weg eines Pakets von Pod `blue` (Node 1) zu Pod `purple` (Node 2) in die richtige Reihenfolge.',
      items: ['`blue` sendet an `10.244.2.2` über sein Default-Gateway `10.244.1.1` (Bridge)', 'Node 1 findet die Route `10.244.2.0/24 via 192.168.1.12`', 'Das Paket geht über das Node-Netz `192.168.1.0/24` an Node 2', 'Node 2 erkennt `10.244.2.0/24` als lokales Subnetz an seiner Bridge', 'Die Bridge stellt das Paket an `purple` zu'],
      hint: 'Pod → eigene Bridge → Node-Netz → fremde Bridge → Pod.',
      explain: 'Kein NAT: Quelle und Ziel behalten ihre Pod-IPs – genau Regel 3.',
    },
    {
      id: 'm165-c9', kind: 'classify', concepts: ['cn.nodes', 'pn.reqs'],
      prompt: 'Anforderung an den **Node** – oder an das **Pod-Netz**?',
      categories: ['Node-Netzwerk', 'Pod-Netzwerk'],
      items: [
        { text: 'Jeder Node hat einen eindeutigen Hostnamen', cat: 0, why: 'Besonders bei geklonten VMs.' },
        { text: 'Jeder Node hat eine eindeutige MAC-Adresse', cat: 0, why: 'Doppelte MACs stören das Netz.' },
        { text: 'Jeder Pod hat eine eigene IP', cat: 1, why: 'Regel 1.' },
        { text: 'Pods auf anderen Nodes sind ohne NAT erreichbar', cat: 1, why: 'Regel 3.' },
        { text: 'Mindestens ein Interface mit konfigurierter Adresse', cat: 0, why: 'Grundvoraussetzung.' },
        { text: 'Pods auf demselben Node erreichen sich per IP', cat: 1, why: 'Regel 2.' },
      ],
      hint: 'Wem gehört die Eigenschaft: dem Node oder dem Pod?',
      explain: 'Node-Netz: Hosts im Cluster. Pod-Netz: das darüberliegende Netz der Pods.',
    },
    {
      id: 'm165-c10', kind: 'fill', concepts: ['pn.cni', 'pn.bridge'],
      prompt: 'Ergänze das CNI-Skript (Abschnitt `add`): Das Kabel hängt mit einem Ende an der Bridge, das andere kommt in den Pod-Namespace.',
      template: 'ip link add veth0 type veth peer name veth1\nip link set veth0 {0} $BRIDGE\nip link set veth1 {1} $NAMESPACE\nip -n $NAMESPACE route add {2} via $GATEWAY',
      blanks: [
        { options: ['master', 'netns', 'peer', 'bridge'], correct: 0, why: '`master` hängt das Ende an die Bridge.' },
        { options: ['netns', 'master', 'name', 'set'], correct: 0, why: '`netns` verschiebt es in den Namespace.' },
        { options: ['default', 'gateway', '0.0.0.0', 'all'], correct: 0, why: 'Default-Route über die Bridge-Adresse.' },
      ],
      hint: 'master · netns · default.',
      explain: 'Das ist der `add`-Block; `delete` entfernt das veth-Paar wieder.',
    },
  ],
  quiz: [
    {
      id: 'm165-q1', kind: 'choice', concepts: ['cn.ports'],
      prompt: 'Ein zweiter Control-Plane-Node tritt dem Cluster nicht bei; 2379 ist offen. Welcher Port fehlt vermutlich?',
      options: [
        { text: '2380 – der etcd-Peer-Port für die Kommunikation der etcd-Mitglieder.', why: '' },
        { text: '10250 – der kubelet-Port.', why: 'Der betrifft kubelet-Zugriffe, nicht etcd-Peers.' },
        { text: '6443 – der etcd-Client-Port.', why: '6443 ist der API-Server.' },
        { text: '30000 – der NodePort.', why: 'NodePorts sind für Services.' },
      ],
      correct: 0,
      hint: 'Peer vs. Client.',
      explain: 'Die Quelle verwechselt Clients und Peers: 2379 = Clients, 2380 = Peers.',
    },
    {
      id: 'm165-q2', kind: 'multi', concepts: ['pn.reqs', 'cn.nodes', 'pn.cni'],
      prompt: 'Welche Aussagen stimmen?',
      options: [
        { text: 'Kubernetes liefert von Haus aus keine Pod-Netz-Lösung – es stellt nur Anforderungen.', correct: true, why: 'Ein CNI-Plug-in ist nötig.' },
        { text: 'Pods anderer Nodes dürfen nur über NAT erreichbar sein.', correct: false, why: 'Gefordert ist: ohne NAT.' },
        { text: 'Das CNI-Skript braucht Abschnitte für `add` und `delete`.', correct: true, why: 'Anlegen und Aufräumen.' },
        { text: 'Doppelte MAC-Adressen sind bei geklonten VMs unkritisch.', correct: false, why: 'Eindeutigkeit ist Pflicht.' },
        { text: 'Ein zentraler Router spart Routen auf jedem einzelnen Node.', correct: true, why: 'Die Nodes brauchen nur Default-Route.' },
      ],
      hint: 'Anforderung vs. Umsetzung.',
      explain: 'Drei Regeln, ein Plug-in, das sie umsetzt.',
    },
    {
      id: 'm165-q3', kind: 'diagnose', concepts: ['pn.routes', 'pn.reqs', 'pn.bridge'],
      prompt: 'Pods auf demselben Node erreichen sich, Pods auf verschiedenen Nodes nicht.',
      scenario: 'Node 1: `192.168.1.11`, Pod-Netz `10.244.1.0/24`. Node 2: `192.168.1.12`, Pod-Netz `10.244.2.0/24`. Die Nodes pingen sich gegenseitig. Pod `10.244.1.2` pingt `10.244.2.2`: keine Antwort, kein Fehler.',
      needClues: 2,
      commands: [
        { label: 'ip route (Node 1)', re: '^ip route \\(Node 1\\)$', out: '192.168.1.0/24 dev eth0\n10.244.1.0/24 dev v-net-0\n(keine Route zu 10.244.2.0/24)', clue: true },
        { label: 'ip route (Node 2)', re: '^ip route \\(Node 2\\)$', out: '192.168.1.0/24 dev eth0\n10.244.2.0/24 dev v-net-0\n(keine Route zu 10.244.1.0/24)', clue: true },
        { label: 'cat /proc/sys/net/ipv4/ip_forward', re: '^cat /proc/sys/net/ipv4/ip_forward$', out: '1', clue: true },
        { label: 'ip -n blue route (Pod)', re: '^ip -n blue route \\(Pod\\)$', out: 'default via 10.244.1.1' },
      ],
      question: 'Was fehlt?',
      options: [
        { text: 'Routen zwischen den Pod-Subnetzen – auf beiden Nodes (oder ein zentraler Router).', why: '' },
        { text: 'Eine neue Bridge auf jedem Node.', why: 'Die Bridges sind vorhanden.' },
        { text: 'DNS-Einträge für die Pods.', why: 'Es wird per IP gepingt.' },
        { text: 'IP-Forwarding.', why: 'Es steht auf 1.' },
      ],
      correct: 0,
      hint: 'Wer kennt 10.244.2.0/24?',
      explain: 'Die Nodes brauchen Wegweiser ins jeweils andere Pod-Subnetz – genau das automatisiert ein CNI-Plug-in.',
    },
  ],
  reward: { xp: 640, credits: 190, item: 'Pod-Netz-Karte', lore: 'Du hast das Netz unter den Pods gebaut. Jetzt weißt du, was ein CNI-Plug-in dir abnimmt.' },
  summary: [
    'Nodes: Adresse, eindeutiger Hostname und MAC. Ports: 6443 API, 10250 kubelet, 10259 scheduler, 10257 controller-manager, 2379 etcd-Clients, 2380 etcd-Peers, 30000–32767 NodePorts.',
    'Pod-Netz: eigene IP je Pod; Pods eines Nodes sehen sich; Pods anderer Nodes **ohne NAT**.',
    'Je Node: Bridge + eigenes Pod-Subnetz; je Pod: Namespace + veth + IP + Default-Route (erst `up`, dann Route).',
    'Zwischen Nodes: Routen in die fremden Pod-Subnetze – oder ein zentraler Router mit `10.244.0.0/16`.',
    'CNI-Skript: `add` und `delete`; Quellkorrekturen: 2380 = Peers, Subnetz-Sprung 10.240/10.244, Route erst nach `up`.',
  ],
}
