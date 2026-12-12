import type { Mission } from '../../core/types'
import { NSHOST, names, nsSetup } from './shared'
import type { NetSeed } from './shared'

const withSetup = (setup: string[], extra: Partial<NetSeed['hosts'][string]> = {}): NetSeed => ({ hosts: { ...NSHOST.hosts, host: { ...NSHOST.hosts.host, setup, ...extra } } })
const BASE = withSetup(nsSetup(false))
const WITHIP = withSetup(nsSetup(true))
const SERVICE = withSetup([...nsSetup(true), 'ip -n blue route add 192.168.1.0/24 via 192.168.15.5', 'ip -n blue route add default via 192.168.15.5', 'sysctl -w net.ipv4.ip_forward=1', 'iptables -t nat -A POSTROUTING -s 192.168.15.0/24 -j MASQUERADE', 'ip netns exec blue python3 -m http.server 80'])

export const m163: Mission = {
  id: 'm-16-3', zoneId: 'z16', order: 3, title: 'Network Namespaces: Container-Netze von Hand', sourceId: '8.4', difficulty: 3, minutes: 55,
  alert: 'BACKBONE · Jeder Container lebt in einem eigenen Netzwerk-Raum. Du baust ihn mit den Händen: Namespace, Kabel, Switch, Tür nach draußen.',
  briefing: 'Ein **Network Namespace** ist ein isolierter Netzwerk-Stack mit eigenen Interfaces, Routen und ARP-Tabelle. Mit **veth-Paaren** (virtuelle Kabel) und einer **Bridge** (virtueller Switch) verbindest du sie; **Routen**, **ip_forward** und **NAT** öffnen die Tür zum LAN. Genau das macht Docker – und später Kubernetes.',
  concepts: [
    { id: 'ns.iso', title: 'Isolation durch Namespaces', skill: 'networking', summary: '`ip netns add red` legt einen Namespace an. Darin sieht man nur ein `lo` – keine Interfaces, Routen und ARP-Einträge des Hosts. `ip netns exec red CMD` (oder `ip -n red …` nur für `ip`) arbeitet darin. Nicht zu verwechseln mit Kubernetes-Namespaces.' },
    { id: 'ns.veth', title: 'veth-Paare als virtuelle Kabel', skill: 'networking', summary: '`ip link add veth-red type veth peer name veth-blue` erzeugt zwei verbundene Enden; mit `ip link set … netns …` steckt man jedes Ende in einen Namespace, vergibt Adressen (**mit Maske**) und schaltet beide **up**.' },
    { id: 'ns.bridge', title: 'Bridge als virtueller Switch', skill: 'networking', summary: 'Für mehr als zwei Namespaces: `ip link add v-net-0 type bridge`, `up`; je Namespace ein veth-Paar, ein Ende im Namespace, das andere per `master v-net-0` an der Bridge. Für den Host ist die Bridge ein normales Interface (bekommt eine IP), für die Namespaces ein Switch.' },
    { id: 'ns.gw', title: 'Gateway aus dem Namespace', skill: 'networking', summary: 'Ein Namespace kennt nur sein Netz. Für das LAN braucht er eine Route über den Host: `ip netns exec blue ip route add 192.168.1.0/24 via 192.168.15.5` – das Gateway ist die **Bridge-Adresse** des Hosts (im selben Netz!). Für alles Übrige: `default via 192.168.15.5`.' },
    { id: 'ns.nat', title: 'NAT: MASQUERADE & DNAT', skill: 'networking', summary: 'Das LAN kennt `192.168.15.0/24` nicht: `iptables -t nat -A POSTROUTING -s 192.168.15.0/24 -j MASQUERADE` ersetzt die Quelle durch die Host-Adresse. Umgekehrt leitet `iptables -t nat -A PREROUTING -p tcp --dport 80 -j DNAT --to-destination 192.168.15.2:80` Verkehr auf Port 80 des Hosts in den Namespace – das **Port-Forwarding**. Beides braucht `ip_forward=1`.' },
  ],
  theory: [
    {
      title: 'Räume im Gebäude', level: 'basics',
      blocks: [
        { t: 'text', md: 'Stell dir den Host als **Bürogebäude** vor: Jeder Namespace ist ein Büro mit eigenen Wänden und Türen. Wer drin ist, sieht nur sein Büro; der Hausmeister (Host) hat den Generalschlüssel. Prozesse im Container sehen sich als PID 1 – dieselben Prozesse haben auf dem Host eine andere PID. Beim Netzwerk gilt dasselbe: Der Namespace hat **kein** `eth0` des Hosts, **keine** Routen, **keine** ARP-Einträge.' },
        { t: 'code', lang: 'bash', code: 'ip netns add red\nip netns add blue\nip netns                       # Liste\nip netns exec red ip link      # nur lo\nip -n red link                 # gleichwertig, nur für ip\nip netns exec red route        # leer\nip netns exec red arp          # leer' },
        { t: 'callout', kind: 'internal', title: 'Zwei Arten von Namespaces', md: '**Linux-Netzwerk-Namespaces** isolieren den Netzwerk-Stack auf Kernel-Ebene. **Kubernetes-Namespaces** gruppieren API-Objekte. Sie haben nichts miteinander zu tun – ein Pod bekommt aber **einen** Linux-Netzwerk-Namespace für alle seine Container.' },
      ],
    },
    {
      title: 'Kabel und Switch: veth & Bridge', level: 'advanced',
      blocks: [
        { t: 'steps', title: 'Zwei Namespaces direkt verbinden', steps: [
          { title: '1 · Kabel erzeugen', md: '`ip link add veth-red type veth peer name veth-blue`' },
          { title: '2 · Enden einstecken', md: '`ip link set veth-red netns red` und `ip link set veth-blue netns blue`' },
          { title: '3 · Adressen (mit Maske)', md: '`ip -n red addr add 192.168.15.1/24 dev veth-red`, `ip -n blue addr add 192.168.15.2/24 dev veth-blue`' },
          { title: '4 · Hochfahren', md: '`ip -n red link set veth-red up`, `ip -n blue link set veth-blue up` – erst jetzt klappt `ip netns exec red ping 192.168.15.2`; die ARP-Tabelle der Namespaces kennt danach den Nachbarn, die des Hosts nicht.' },
        ] },
        { t: 'text', md: 'Bei vielen Namespaces wären Direktkabel unpraktisch – man legt einen **virtuellen Switch** an: eine **Bridge** (`ip link add v-net-0 type bridge`; alternativ Open vSwitch). Je Namespace ein neues Kabel (`veth-red` ↔ `veth-red-br`), das Bridge-Ende wird mit `master v-net-0` an die Bridge gehängt.' },
        { t: 'diagram', id: 'ns-bridge', caption: 'Der echte Aufbau aus dem Simulator: Bridge-IP, Route, ip_forward und MASQUERADE einzeln zuschalten – und sehen, welcher Ping wann klappt.' },
        { t: 'callout', kind: 'source', title: 'Fehler in der Quelle', md: '**1)** `ip -n red addr add 192.168.15.1 dev veth red` – ohne Maske (`/32`!) und mit Leerzeichen im Namen (`veth-red`); die Namen im Text sind inkonsistent (`veth red`, `veth blue`). **2)** „`ip link set <namespace> up`“ meint `ip -n NS link set DEV up`. **3)** Der Befehl `ip netns blue ip route add …` gibt es so nicht – richtig: `ip netns exec blue ip route add …` (oder `ip -n blue route add …`). **4)** Der Bridge-IP `192.168.15.5/25` (statt `/24`) passt nicht zur `/24`-Konfiguration der Namespaces. **5)** „Interface 80“ ist ein Textfehler; gemeint ist `eth0`. **6)** Beim Port-Forwarding fehlt in der DNAT-Regel des nächsten Kapitels `-p tcp` – ohne Protokoll ist `--dport` ungültig.' },
      ],
    },
    {
      title: 'Das Tor nach draußen: Gateway, NAT, Port-Forwarding', level: 'production',
      blocks: [
        { t: 'text', md: 'Der Host hat zwei Gesichter: `192.168.1.2` im LAN und `192.168.15.5` an der Bridge. Ein Namespace kann nur das **Gateway im eigenen Netz** erreichen – also `192.168.15.5`, nicht `192.168.1.2`.' },
        { t: 'code', lang: 'bash', code: 'ip addr add 192.168.15.5/24 dev v-net-0                    # Host an der Bridge\nip netns exec blue ip route add 192.168.1.0/24 via 192.168.15.5\nsysctl -w net.ipv4.ip_forward=1                            # Host leitet weiter\niptables -t nat -A POSTROUTING -s 192.168.15.0/24 -j MASQUERADE\nip netns exec blue ip route add default via 192.168.15.5   # auch das Internet' },
        { t: 'text', md: 'Ohne **MASQUERADE** kommen Pakete mit der Quelle `192.168.15.2` im LAN an – das LAN weiß nicht, wohin es antworten soll. Umgekehrt (Dienst in `blue`, Port 80) gibt es zwei Wege: eine Route im LAN auf `192.168.15.0/24` (legt das private Netz offen) oder **Port-Forwarding**:' },
        { t: 'code', lang: 'bash', code: 'iptables -t nat -A PREROUTING -p tcp --dport 80 -j DNAT --to-destination 192.168.15.2:80' },
        { t: 'callout', kind: 'best', title: 'Genau das macht Docker', md: 'Docker legt je Container einen Namespace, ein veth-Paar und einen Bridge-Anschluss an – und für `-p 8080:80` eine DNAT-Regel. Mehr dazu in der nächsten Mission.' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm163-c1', kind: 'lab', concepts: ['ns.iso'],
      prompt: '**Isolation beobachten.** Auf `host` existieren die Namespaces `red` und `blue` (mit Bridge). Vergleiche `ip link` auf dem Host mit `ip -n red link`, sieh dir `ip netns exec red route` und `ip netns exec red arp` an. Was sieht `red` vom Host?',
      seed: { nodes: names(BASE), net: BASE },
      goals: [
        { text: 'Host-Interfaces angesehen', goal: { t: 'ran', re: '^ip link' } },
        { text: 'Namespace-Interfaces angesehen', goal: { t: 'ran', re: '^ip (-n red link|netns exec red ip link)' } },
        { text: 'Routen im Namespace angesehen', goal: { t: 'ran', re: '^ip netns exec red (route|ip route)' } },
        { text: 'red hat kein `eth0` des Hosts', goal: { t: 'nif', host: 'host/red', name: 'eth0', absent: true } },
      ],
      solution: ['ssh host', 'ip link', 'ip -n red link', 'ip netns exec red route', 'ip netns exec red arp'],
      hint: '`ssh host`, dann die vier Befehle.',
      explain: 'Im Namespace gibt es nur das, was dort angelegt wurde – `eth0` des Hosts, seine Routen und seine ARP-Tabelle sind unsichtbar.',
    },
    {
      id: 'm163-c2', kind: 'lab', concepts: ['ns.veth', 'ns.iso'],
      prompt: '**Zwei Namespaces, ein Kabel.** Lege `red` und `blue` an, verbinde sie mit `veth-red` ↔ `veth-blue`, gib ihnen `192.168.15.1/24` und `192.168.15.2/24`, fahre beide Seiten hoch und pinge von `red` nach `blue`.',
      seed: { nodes: names(NSHOST), net: NSHOST },
      goals: [
        { text: 'Namespaces `red` und `blue`', goal: { t: 'nns', host: 'host', name: 'blue' } },
        { text: 'veth-red hat 192.168.15.1/24 und ist up', goal: { t: 'nif', host: 'host/red', name: 'veth-red', ip: '192.168.15.1/24', up: true } },
        { text: 'red erreicht blue', goal: { t: 'nping', from: 'host/red', to: '192.168.15.2' } },
      ],
      solution: ['ssh host', 'ip netns add red', 'ip netns add blue', 'ip link add veth-red type veth peer name veth-blue', 'ip link set veth-red netns red', 'ip link set veth-blue netns blue', 'ip -n red addr add 192.168.15.1/24 dev veth-red', 'ip -n blue addr add 192.168.15.2/24 dev veth-blue', 'ip -n red link set veth-red up', 'ip -n blue link set veth-blue up', 'ip netns exec red ping -c 1 192.168.15.2', 'ip netns exec red arp'],
      hint: 'Namespaces → veth-Paar → Enden verschieben → Adressen mit `/24` → beide `up`.',
      explain: 'Ohne `up` bleibt das Interface „down“ – dann gibt es nicht einmal eine Netzroute („Network is unreachable“).',
    },
    {
      id: 'm163-c3', kind: 'lab', concepts: ['ns.bridge', 'ns.veth'],
      prompt: '**Die Bridge baut sich nicht selbst.** `host` hat die Namespaces `red`, `blue`, aber noch keine Verbindung. Lege die Bridge `v-net-0` an (up), und verbinde beide per veth-Paar (`veth-red` ↔ `veth-red-br`, `veth-blue` ↔ `veth-blue-br`) mit der Bridge. Adressen: `192.168.15.1/24` und `192.168.15.2/24`. Teste `red` → `blue`.',
      seed: { nodes: names(NSHOST), net: withSetup(['ip netns add red', 'ip netns add blue']) },
      goals: [
        { text: 'Bridge `v-net-0` ist up', goal: { t: 'nif', host: 'host', name: 'v-net-0', up: true } },
        { text: '`veth-red-br` hängt an der Bridge', goal: { t: 'nif', host: 'host', name: 'veth-red-br', master: 'v-net-0' } },
        { text: '`veth-blue-br` hängt an der Bridge', goal: { t: 'nif', host: 'host', name: 'veth-blue-br', master: 'v-net-0' } },
        { text: 'red erreicht blue', goal: { t: 'nping', from: 'host/red', to: '192.168.15.2' } },
      ],
      solution: ['ssh host', 'ip link add v-net-0 type bridge', 'ip link set dev v-net-0 up', 'ip link add veth-red type veth peer name veth-red-br', 'ip link set veth-red netns red', 'ip link set veth-red-br master v-net-0', 'ip link add veth-blue type veth peer name veth-blue-br', 'ip link set veth-blue netns blue', 'ip link set veth-blue-br master v-net-0', 'ip link set veth-red-br up', 'ip link set veth-blue-br up', 'ip -n red addr add 192.168.15.1/24 dev veth-red', 'ip -n blue addr add 192.168.15.2/24 dev veth-blue', 'ip -n red link set veth-red up', 'ip -n blue link set veth-blue up', 'ip netns exec red ping -c 1 192.168.15.2'],
      hint: 'Je Namespace: veth-Paar anlegen, ein Ende `netns`, das andere `master v-net-0`, alle Enden `up`.',
      explain: 'Die Bridge ist der Switch; jedes Namespace-Kabel endet an ihr. Alle vier Enden müssen `up` sein.',
    },
    {
      id: 'm163-c4', kind: 'lab', concepts: ['ns.gw', 'ns.nat'],
      prompt: '**Ins LAN.** Der Aufbau steht (Bridge, `red`, `blue`). Der Host hat `192.168.1.2` im LAN; im LAN gibt es `192.168.1.3`. Ziel: `blue` pingt `192.168.1.3`. Du brauchst: eine Adresse für den Host an der Bridge (`192.168.15.5/24`), die Route in `blue`, Forwarding und MASQUERADE.',
      seed: { nodes: names(BASE), net: BASE },
      goals: [
        { text: 'Host hat 192.168.15.5/24 an der Bridge', goal: { t: 'nif', host: 'host', name: 'v-net-0', ip: '192.168.15.5/24' } },
        { text: 'Route in blue über 192.168.15.5', goal: { t: 'nroute', host: 'host/blue', dst: '192.168.1.0/24', via: '192.168.15.5' } },
        { text: '`ip_forward` ist 1', goal: { t: 'nfwd', host: 'host', on: true } },
        { text: 'MASQUERADE-Regel', goal: { t: 'nrule', host: 'host', action: 'MASQUERADE' } },
        { text: 'blue erreicht 192.168.1.3', goal: { t: 'nping', from: 'host/blue', to: '192.168.1.3' } },
      ],
      solution: ['ssh host', 'ip netns exec blue ping -c 1 192.168.1.3', 'ip addr add 192.168.15.5/24 dev v-net-0', 'ip netns exec blue ip route add 192.168.1.0/24 via 192.168.15.5', 'ip netns exec blue ping -c 1 192.168.1.3', 'sysctl -w net.ipv4.ip_forward=1', 'iptables -t nat -A POSTROUTING -s 192.168.15.0/24 -j MASQUERADE', 'ip netns exec blue ping -c 1 192.168.1.3'],
      hint: 'Vier Bausteine: Bridge-Adresse, Route, Forwarding, MASQUERADE. Teste nach jedem Schritt.',
      explain: 'Erst „unreachable“ (keine Route), dann 100 % Verlust (ohne Forwarding/NAT kommt keine Antwort), zuletzt Erfolg.',
    },
    {
      id: 'm163-c5', kind: 'lab', concepts: ['ns.nat', 'ns.gw'],
      prompt: '**Port-Forwarding.** In `blue` läuft ein Webserver (Port 80), `blue` erreicht das LAN bereits. Das LAN soll ihn über den Host erreichen: `curl 192.168.1.2:80` von `lan-host` aus. Prüfe erst, dass es nicht geht, und füge dann die DNAT-Regel hinzu.',
      seed: { nodes: names(SERVICE), net: SERVICE },
      goals: [
        { text: 'DNAT-Regel auf dem Host', goal: { t: 'nrule', host: 'host', action: 'DNAT', dport: 80 } },
        { text: 'lan-host erreicht den Webserver über 192.168.1.2:80', goal: { t: 'nconn', from: 'lan-host', to: '192.168.1.2', port: 80 } },
      ],
      solution: ['ssh lan-host', 'curl 192.168.1.2:80', 'exit', 'ssh host', 'iptables -t nat -A PREROUTING -p tcp --dport 80 -j DNAT --to-destination 192.168.15.2:80', 'exit', 'ssh lan-host', 'curl 192.168.1.2:80'],
      hint: '`iptables -t nat -A PREROUTING -p tcp --dport 80 -j DNAT --to-destination 192.168.15.2:80`.',
      explain: 'Das LAN spricht nur die Host-Adresse an; PREROUTING tauscht das Ziel gegen die private Adresse von `blue`.',
    },
    {
      id: 'm163-c6', kind: 'terminal', concepts: ['ns.iso', 'ns.gw'],
      prompt: 'Füge in `blue` eine Route ins Netz `192.168.1.0/24` über `192.168.15.5` ein – mit `ip netns exec`.',
      accept: ['^ip netns exec blue ip route add 192\\.168\\.1\\.0/24 via 192\\.168\\.15\\.5$', '^ip -n blue route add 192\\.168\\.1\\.0/24 via 192\\.168\\.15\\.5$'], example: 'ip netns exec blue ip route add 192.168.1.0/24 via 192.168.15.5',
      output: '(keine Ausgabe – Route in blue gesetzt)',
      near: [{ re: '^ip netns blue', msg: 'Es fehlt `exec`: `ip netns exec blue …` (der Befehl `ip netns blue …` aus der Quelle existiert nicht).' }, { re: 'via 192\\.168\\.1\\.2', msg: 'Das Gateway muss im **Netz von blue** liegen: die Bridge-Adresse `192.168.15.5`, nicht die LAN-Adresse des Hosts.' }],
      hint: '`ip netns exec NS ip route add …` oder kurz `ip -n NS route add …`.',
      explain: 'Der Namespace kann nur Gateways im eigenen Netz ansprechen.',
    },
    {
      id: 'm163-c7', kind: 'terminal', concepts: ['ns.nat'],
      prompt: 'Richte die NAT-Regel ein, die Pakete aus `192.168.15.0/24` beim Verlassen des Hosts mit der Host-Adresse maskiert.',
      accept: ['^iptables -t nat -A POSTROUTING -s 192\\.168\\.15\\.0/24 -j MASQUERADE$'], example: 'iptables -t nat -A POSTROUTING -s 192.168.15.0/24 -j MASQUERADE',
      output: '(keine Ausgabe – Regel angelegt)',
      near: [{ re: 'PREROUTING', msg: 'MASQUERADE gehört in **POSTROUTING** – die Quelladresse wird nach der Routing-Entscheidung ersetzt.' }, { re: 'DNAT', msg: 'DNAT ändert das **Ziel**; für die Quelladresse brauchst du MASQUERADE (oder SNAT).' }],
      hint: 'Tabelle `nat`, Kette `POSTROUTING`, Quelle `-s`, Aktion `-j MASQUERADE`.',
      explain: 'POSTROUTING = kurz vor dem Versand; MASQUERADE setzt die Adresse des Ausgangs-Interfaces ein.',
    },
    {
      id: 'm163-c8', kind: 'order', concepts: ['ns.veth', 'ns.bridge'],
      prompt: 'Bringe die Schritte, um einen **Namespace an die Bridge** zu hängen, in die richtige Reihenfolge.',
      items: ['`ip netns add red`', '`ip link add veth-red type veth peer name veth-red-br`', '`ip link set veth-red netns red`', '`ip link set veth-red-br master v-net-0`', '`ip -n red addr add 192.168.15.1/24 dev veth-red`', 'Alle Enden mit `ip link set … up` aktivieren'],
      hint: 'Raum → Kabel → Enden einstecken → Adresse → hochfahren.',
      explain: 'Ohne Namespace kein `netns`-Ziel; ohne Kabel nichts zum Einstecken; ohne `up` kein Verkehr.',
    },
    {
      id: 'm163-c9', kind: 'classify', concepts: ['ns.nat', 'ns.gw', 'ns.iso'],
      prompt: 'Was ist das passende Mittel?',
      categories: ['Route / Gateway', 'MASQUERADE (SNAT)', 'DNAT (Port-Forwarding)', 'Namespace-Isolation'],
      items: [
        { text: 'blue soll das LAN `192.168.1.0/24` überhaupt ansprechen können', cat: 0, why: 'Ohne Route: „Network is unreachable“.' },
        { text: 'Pakete von `192.168.15.2` kommen im LAN an, aber keine Antwort', cat: 1, why: 'Das LAN kennt das Quellnetz nicht – Quelle ersetzen.' },
        { text: 'Das LAN soll den Webserver in blue über die Host-IP auf Port 80 erreichen', cat: 2, why: 'Ziel von Host:80 auf blue:80 umschreiben.' },
        { text: 'Der Container soll weder Host-Interfaces noch -Routen sehen', cat: 3, why: 'Genau dafür gibt es Namespaces.' },
        { text: 'Namespace nutzt die Bridge-Adresse des Hosts als Next Hop', cat: 0, why: 'Das Gateway liegt im eigenen Netz.' },
      ],
      hint: 'Wer sieht was – und wer kennt wessen Adresse?',
      explain: 'Route = Weg, SNAT = Absender umschreiben, DNAT = Empfänger umschreiben, Namespace = Isolation.',
    },
    {
      id: 'm163-c10', kind: 'fill', concepts: ['ns.veth', 'ns.bridge'],
      prompt: 'Ergänze die Befehle, die ein Kabel erzeugen und die Gegenseite an die Bridge hängen.',
      template: 'ip link add veth-red type {0} peer name veth-red-br\nip link set veth-red-br {1} v-net-0',
      blanks: [
        { options: ['veth', 'bridge', 'tap', 'pipe'], correct: 0, why: '`veth` = virtuelles Ethernet-Paar.' },
        { options: ['master', 'netns', 'parent', 'attach'], correct: 0, why: '`master` hängt ein Interface an eine Bridge.' },
      ],
      hint: 'Typ des Kabels · Schlüsselwort für den Bridge-Anschluss.',
      explain: '`type veth peer name …` erzeugt zwei Enden; `master BRIDGE` verbindet eines mit dem Switch.',
    },
  ],
  quiz: [
    {
      id: 'm163-q1', kind: 'choice', concepts: ['ns.gw'],
      prompt: 'Der Host hat `192.168.1.2` (LAN) und `192.168.15.5` (Bridge). Welche Adresse trägt `blue` als Gateway ins LAN ein?',
      options: [
        { text: '`192.168.15.5` – die Adresse des Hosts im Netz von blue.', why: '' },
        { text: '`192.168.1.2` – die LAN-Adresse des Hosts.', why: 'Das liegt nicht im Netz von blue, also nicht direkt erreichbar.' },
        { text: '`192.168.1.3` – der LAN-Rechner.', why: 'Der ist für blue nicht direkt erreichbar.' },
        { text: '`127.0.0.1`.', why: 'Das ist blue selbst.' },
      ],
      correct: 0,
      hint: 'Ein Gateway muss im eigenen Netz liegen.',
      explain: 'Der Host ist auf der Bridge-Seite `192.168.15.5` – das ist die Tür zu den anderen Netzen.',
    },
    {
      id: 'm163-q2', kind: 'multi', concepts: ['ns.iso', 'ns.veth', 'ns.bridge', 'ns.nat'],
      prompt: 'Welche Aussagen stimmen?',
      options: [
        { text: 'Für den Host ist die Bridge ein Interface (mit eigener IP), für die Namespaces ein Switch.', correct: true, why: 'Doppelrolle der Bridge.' },
        { text: 'Ein Linux-Netzwerk-Namespace ist dasselbe wie ein Kubernetes-Namespace.', correct: false, why: 'Völlig verschiedene Konzepte.' },
        { text: 'Ohne `up` auf beiden veth-Enden funktioniert die Verbindung nicht.', correct: true, why: 'Down-Interfaces haben keine Netzroute.' },
        { text: 'Die Host-ARP-Tabelle enthält die Nachbarn der Namespaces.', correct: false, why: 'Jeder Namespace hat seine eigene ARP-Tabelle.' },
        { text: 'MASQUERADE gehört in die Kette `POSTROUTING` der `nat`-Tabelle.', correct: true, why: 'Quelladresse wird erst beim Verlassen ersetzt.' },
      ],
      hint: 'Doppelrolle, Isolation, up, Ketten.',
      explain: 'Namespace = Isolation, veth = Kabel, Bridge = Switch, NAT = Adress-Übersetzung.',
    },
    {
      id: 'm163-q3', kind: 'diagnose', concepts: ['ns.nat', 'ns.gw'],
      prompt: '`ip netns exec blue ping 192.168.1.3` läuft ohne Fehlermeldung, aber 100 % Paketverlust.',
      scenario: 'Route `192.168.1.0/24 via 192.168.15.5` steht in blue. `ip_forward` auf dem Host ist 1. Auf dem LAN-Host (192.168.1.3) zeigt tcpdump: Anfragen kommen mit Quelladresse `192.168.15.2` an.',
      needClues: 2,
      commands: [
        { label: 'iptables -t nat -L -n (Host)', re: '^iptables -t nat -L -n \\(Host\\)$', out: '(keine MASQUERADE-Regel)', clue: true },
        { label: 'ip route (LAN-Host)', re: '^ip route \\(LAN-Host\\)$', out: '192.168.1.0/24 dev eth0\n(keine Route zu 192.168.15.0/24)', clue: true },
        { label: 'cat /proc/sys/net/ipv4/ip_forward (Host)', re: '^cat /proc/sys/net/ipv4/ip_forward \\(Host\\)$', out: '1', clue: true },
        { label: 'ip -n blue addr', re: '^ip -n blue addr$', out: 'veth-blue 192.168.15.2/24 UP' },
      ],
      question: 'Was fehlt?',
      options: [
        { text: 'NAT: Die Quelladresse muss auf dem Host durch `192.168.1.2` ersetzt werden (MASQUERADE).', why: '' },
        { text: 'Eine neue veth-Verbindung.', why: 'Die Anfragen kommen ja an.' },
        { text: 'Ein weiterer Namespace.', why: 'Hat keinen Einfluss.' },
        { text: 'Ein DNS-Eintrag.', why: 'Es wird per IP gepingt.' },
      ],
      correct: 0,
      hint: 'Wer kennt das Netz 192.168.15.0/24?',
      explain: 'Anfragen kommen an, aber das LAN weiß nicht, wohin es `192.168.15.2` antworten soll.',
    },
  ],
  reward: { xp: 620, credits: 180, item: 'Namespace-Schlüssel', lore: 'Räume, Kabel, Schalter, Tore – du hast ein Container-Netz gebaut, ohne dass ein Container lief.' },
  summary: [
    'Netzwerk-Namespace = isolierter Stack (Interfaces, Routen, ARP); `ip netns exec NS CMD`, `ip -n NS …`.',
    'veth = Kabel (`type veth peer name …`), Bridge = Switch (`type bridge`, `master`); alles `up`, Adressen mit Maske.',
    'Gateway muss im eigenen Netz liegen: Bridge-Adresse des Hosts (`192.168.15.5`).',
    'Raus: Route + `ip_forward` + `MASQUERADE` (POSTROUTING). Rein: `DNAT` (PREROUTING, `-p tcp --dport`).',
    'Quellkorrekturen: fehlende Masken/Leerzeichen in Namen, `ip netns exec`, `-p tcp`, `/25` vs. `/24`.',
  ],
}
