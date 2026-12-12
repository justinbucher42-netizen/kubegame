import type { Mission } from '../../core/types'
import { ABC, names } from './shared'

const TWO = { hosts: { 'host-a': { ifaces: [{ name: 'eth0', seg: 'lan' }] }, 'host-b': { ifaces: [{ name: 'eth0', seg: 'lan' }] } } }
const GW = { hosts: {
  'host-a': { ifaces: [{ name: 'eth0', ip: '192.168.1.10/24', seg: 'lan' }] },
  router: { fwd: true, ifaces: [{ name: 'eth0', ip: '192.168.1.1/24', seg: 'lan' }, { name: 'eth1', ip: '172.217.194.1/24', seg: 'net' }] },
  google: { ifaces: [{ name: 'eth0', ip: '172.217.194.5/24', seg: 'net' }], routes: ['default via 172.217.194.1'] },
} }

export const m161: Mission = {
  id: 'm-16-1', zoneId: 'z16', order: 1, title: 'Switching, Routing & Gateways', sourceId: '8.1', difficulty: 2, minutes: 45,
  alert: 'BACKBONE · Unter jedem Pod liegt ein Linux-Netzwerk. Wer Adressen, Routen und Forwarding versteht, entwirrt jedes Kubernetes-Netz.',
  briefing: 'Ein **Switch** verbindet Rechner **im selben Netz**. Für andere Netze braucht es einen **Router** – und jeder Rechner muss wissen, wo die Tür ist: das **Gateway**. Ein Linux-Host kann selbst Router sein, wenn er Pakete zwischen Interfaces **weiterleiten darf** (`ip_forward`).',
  concepts: [
    { id: 'nw.addr', title: 'IP-Adresse & Subnetz', skill: 'networking', summary: '`ip addr add 192.168.1.10/24 dev eth0` weist einem Interface eine Adresse zu. `/24` heißt: 24 Bit Netzanteil (`255.255.255.0`) – das Netz `192.168.1.0` mit 256 Adressen (.0 Netz, .255 Broadcast). Ein Switch verbindet nur **innerhalb** eines Netzes.' },
    { id: 'nw.route', title: 'Routen & Gateway', skill: 'networking', summary: '`ip route add 192.168.2.0/24 via 192.168.1.1`: Verkehr in dieses Netz geht über den Router `192.168.1.1`. Das Gateway muss im **eigenen** Netz erreichbar sein. Ohne Route: `Network is unreachable`. Anzeigen: `ip route` / `route`.' },
    { id: 'nw.gw', title: 'Default-Route', skill: 'networking', summary: '`ip route add default via 192.168.1.1` (= `0.0.0.0/0`): alles, wofür es keine spezifischere Route gibt, geht zu diesem Router – so erreicht man das Internet, ohne jedes Netz einzeln zu kennen. Bei Internetproblemen zuerst Routing-Tabelle und Default-Gateway prüfen.' },
    { id: 'nw.fwd', title: 'Linux als Router: ip_forward', skill: 'networking', summary: 'Ein Host mit zwei Interfaces leitet Pakete nur weiter, wenn `/proc/sys/net/ipv4/ip_forward` = `1` ist (Standard `0`). Dauerhaft: `net.ipv4.ip_forward = 1` in `/etc/sysctl.conf`. **Beide** Seiten brauchen außerdem eine Route zurück.' },
  ],
  theory: [
    {
      title: 'Switch, Netz und Adresse', level: 'basics',
      blocks: [
        { t: 'text', md: 'Zwei Computer A und B hängen an einem **Switch**. Jeder braucht ein Interface (`eth0`, physisch oder virtuell) und eine IP-Adresse im selben Netz:' },
        { t: 'code', lang: 'bash', code: 'ip addr add 192.168.1.10/24 dev eth0   # auf A\nip addr add 192.168.1.11/24 dev eth0   # auf B' },
        { t: 'text', md: '`/24` bedeutet: die ersten 24 Bit identifizieren das **Netz** (`255.255.255.0`), die restlichen 8 Bit die **Geräte**. Netzadresse `192.168.1.0`, Broadcast `192.168.1.255`, dazwischen die Hosts.' },
        { t: 'compare', head: ['Schreibweise', 'Maske', 'Adressen'], rows: [['/24', '255.255.255.0', '256 (254 für Hosts)'], ['/16', '255.255.0.0', '65 536'], ['/8', '255.0.0.0', '16 777 216'], ['/32', '255.255.255.255', '1 – ein einzelner Host']] },
        { t: 'callout', kind: 'pitfall', title: 'Ohne Maske', md: 'Lässt man das Präfix weg (`ip addr add 192.168.1.10 dev eth0`), wird `/32` angenommen – der Host kennt dann **kein** Netz um sich herum und erreicht seine Nachbarn nicht. Außerdem muss die Schnittstelle `up` sein; eine `down`-Schnittstelle bekommt keine Netz-Route.' },
      ],
    },
    {
      title: 'Router, Gateway, Default-Route', level: 'advanced',
      blocks: [
        { t: 'text', md: 'Zwei Netze (`192.168.1.0/24`, `192.168.2.0/24`) verbindet ein **Router** mit je einem Interface pro Netz. Damit A (Netz 1) das Netz 2 erreicht, braucht A eine **Route**: „für 192.168.2.0/24 nimm den Router 192.168.1.1“.' },
        { t: 'code', lang: 'bash', code: 'ip route add 192.168.2.0/24 via 192.168.1.1\nip route add default via 192.168.1.1        # = 0.0.0.0/0\nip route                                     # Tabelle anzeigen' },
        { t: 'compare', head: ['Symptom', 'Wahrscheinliche Ursache'], rows: [['`Network is unreachable`', 'keine passende Route (kein Gateway)'], ['Kein Fehler, aber **100 % Verlust**', 'Rückweg fehlt, Router leitet nicht weiter (`ip_forward`), oder fehlendes NAT'], ['`Destination Host Unreachable`', 'Netz bekannt, aber Nachbar/Gateway antwortet nicht (falsche IP, Interface down)']] },
        { t: 'callout', kind: 'debug', title: 'Reihenfolge der Fehlersuche', md: '1) `ip addr` – hat das Interface eine Adresse und ist es `UP`? 2) `ip route` – gibt es Route/Default-Gateway? 3) Router: `cat /proc/sys/net/ipv4/ip_forward`. 4) Rückweg: kennt das Ziel eine Route zurück?' },
      ],
    },
    {
      title: 'Linux-Host als Router', level: 'production',
      blocks: [
        { t: 'diagram', id: 'net-route', caption: 'A → C über B: die drei Bausteine (Route, Rückroute, ip_forward) einzeln ein- und ausschalten – der Simulator führt jeden Ping wirklich aus.' },
        { t: 'code', lang: 'bash', code: '# Host B hat zwei Interfaces: eth0 192.168.1.6, eth1 192.168.2.6\nip route add 192.168.2.0/24 via 192.168.1.6      # auf A\nip route add 192.168.1.0/24 via 192.168.2.6      # auf C\necho 1 > /proc/sys/net/ipv4/ip_forward           # auf B\n# dauerhaft: /etc/sysctl.conf  ->  net.ipv4.ip_forward = 1' },
        { t: 'callout', kind: 'source', title: 'Präzisierung zur Quelle', md: 'Die Quelle beschreibt „Ping-Versuch 2“ als erfolgreich, weil die Meldung „unreachable“ verschwindet – tatsächlich kommt dann **noch keine Antwort** zurück (Rückroute bzw. `ip_forward` fehlen noch); die Quelle erklärt das im nächsten Absatz korrekt. Das Beispiel „Multiple Routers“ nennt zudem die Zeile `ip route add 192.168.1.0/24 via 192.168.2.2` ein „internes Netz“-Beispiel – es ist lediglich eine Route zu einem weiteren Netz über einen zweiten Router. Dauerhaft wirkt `ip_forward` erst nach `sysctl -p` oder Neustart; `echo 1 > …` gilt nur bis zum Reboot.' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm161-c1', kind: 'lab', concepts: ['nw.addr'],
      prompt: '**Zwei Rechner, ein Switch.** `host-a` und `host-b` haben noch keine Adressen. Gib `host-a` die `192.168.1.10/24` und `host-b` die `192.168.1.11/24` (`ssh`, `ip addr add … dev eth0`) und teste von B aus.',
      seed: { nodes: names(TWO), net: TWO },
      goals: [
        { text: 'host-a hat 192.168.1.10/24', goal: { t: 'nif', host: 'host-a', name: 'eth0', ip: '192.168.1.10/24' } },
        { text: 'host-b hat 192.168.1.11/24', goal: { t: 'nif', host: 'host-b', name: 'eth0', ip: '192.168.1.11/24' } },
        { text: 'B erreicht A', goal: { t: 'nping', from: 'host-b', to: '192.168.1.10' } },
        { text: 'Du hast gepingt', goal: { t: 'ran', re: '^ping (-c \\d+ )?192\\.168\\.1\\.10' } },
      ],
      solution: ['ssh host-a', 'ip addr add 192.168.1.10/24 dev eth0', 'ip addr', 'exit', 'ssh host-b', 'ip addr add 192.168.1.11/24 dev eth0', 'ping -c 2 192.168.1.10', 'exit'],
      hint: '`ssh host-a`, `ip addr add 192.168.1.10/24 dev eth0`, `exit` – dasselbe auf B, dann `ping`.',
      explain: 'Beide Adressen liegen im Netz `192.168.1.0/24`; der Switch genügt, kein Router nötig.',
    },
    {
      id: 'm161-c2', kind: 'lab', concepts: ['nw.route', 'nw.fwd'],
      prompt: '**A → C über B.** A (`192.168.1.5`) soll C (`192.168.2.5`) erreichen; B (`.1.6`/`.2.6`) ist der Router. Versuche zuerst den Ping, lies die Meldung und richte dann Route, Rückroute und Forwarding ein.',
      seed: { nodes: names(ABC), net: ABC },
      goals: [
        { text: 'Route auf A', goal: { t: 'nroute', host: 'host-a', dst: '192.168.2.0/24', via: '192.168.1.6' } },
        { text: 'Rückroute auf C', goal: { t: 'nroute', host: 'host-c', dst: '192.168.1.0/24', via: '192.168.2.6' } },
        { text: '`ip_forward` auf B ist 1', goal: { t: 'nfwd', host: 'host-b', on: true } },
        { text: 'A erreicht C', goal: { t: 'nping', from: 'host-a', to: '192.168.2.5' } },
      ],
      solution: ['ssh host-a', 'ping -c 1 192.168.2.5', 'ip route add 192.168.2.0/24 via 192.168.1.6', 'exit', 'ssh host-c', 'ip route add 192.168.1.0/24 via 192.168.2.6', 'exit', 'ssh host-b', 'cat /proc/sys/net/ipv4/ip_forward', 'echo 1 > /proc/sys/net/ipv4/ip_forward', 'exit', 'ssh host-a', 'ping -c 2 192.168.2.5', 'exit'],
      hint: 'Drei Dinge: Route auf A, Rückroute auf C, `echo 1 > /proc/sys/net/ipv4/ip_forward` auf B.',
      explain: 'Erst wenn alle drei Bausteine stehen, kommt die Antwort zurück: Hinweg-Route, Rückweg-Route, Weiterleitung auf dem Router.',
    },
    {
      id: 'm161-c3', kind: 'lab', concepts: ['nw.gw', 'nw.route'],
      prompt: '**Ins Internet.** `host-a` soll `172.217.194.5` (Google) erreichen. Der Router `router` ist bei `192.168.1.1` und leitet bereits weiter. Statt für jedes Netz eine Route: setze die **Default-Route**.',
      seed: { nodes: names(GW), net: GW },
      goals: [
        { text: 'Default-Gateway auf host-a', goal: { t: 'nroute', host: 'host-a', dst: 'default', via: '192.168.1.1' } },
        { text: 'host-a erreicht 172.217.194.5', goal: { t: 'nping', from: 'host-a', to: '172.217.194.5' } },
      ],
      solution: ['ssh host-a', 'ip route', 'ping -c 1 172.217.194.5', 'ip route add default via 192.168.1.1', 'ip route', 'ping -c 2 172.217.194.5'],
      hint: '`ip route add default via 192.168.1.1`.',
      explain: 'Die Default-Route fängt alles ab, wofür es keine speziellere Route gibt – deshalb funktioniert eine einzige Zeile für das ganze Internet.',
    },
    {
      id: 'm161-c4', kind: 'terminal', concepts: ['nw.route'],
      prompt: 'Trage auf Host A eine Route ein: Das Netz `192.168.2.0/24` erreichst du über den Router `192.168.1.1`.',
      accept: ['^ip route add 192\\.168\\.2\\.0/24 via 192\\.168\\.1\\.1$'], example: 'ip route add 192.168.2.0/24 via 192.168.1.1',
      output: '(keine Ausgabe – die Route ist eingetragen)',
      near: [{ re: '^ip route add 192\\.168\\.2\\.0 via', msg: 'Ohne Präfixlänge (`/24`) gilt `/32` – nur ein einzelner Host. Das Zielnetz braucht die Maske.' }, { re: '^route add', msg: '`route` zeigt die Tabelle; zum Eintragen nutzt man `ip route add …`.' }],
      hint: '`ip route add NETZ/MASKE via GATEWAY`.',
      explain: 'Ziel-Netz mit Maske, `via` das Gateway im eigenen Netz.',
    },
    {
      id: 'm161-c5', kind: 'terminal', concepts: ['nw.fwd'],
      prompt: 'Schalte auf dem Router B das Weiterleiten von Paketen zwischen den Interfaces ein (nur bis zum nächsten Neustart).',
      accept: ['^echo 1 > /proc/sys/net/ipv4/ip_forward$', '^sysctl -w net\\.ipv4\\.ip_forward=1$'], example: 'echo 1 > /proc/sys/net/ipv4/ip_forward',
      output: '(keine Ausgabe) – B leitet jetzt Pakete weiter.',
      near: [{ re: 'sysctl\\.conf', msg: 'Die Datei `/etc/sysctl.conf` macht die Einstellung **dauerhaft**, aktiviert sie aber nicht sofort (dafür `sysctl -p`).' }],
      hint: 'Die Datei `/proc/sys/net/ipv4/ip_forward` auf `1` setzen.',
      explain: '`ip_forward` ist standardmäßig `0` – aus Sicherheitsgründen leitet ein Host nicht ungefragt zwischen Netzen weiter.',
    },
    {
      id: 'm161-c6', kind: 'fill', concepts: ['nw.addr', 'nw.gw'],
      prompt: 'Ergänze Adresse und Default-Route für einen Host im Netz `192.168.1.0/24` mit Router `192.168.1.1`.',
      template: 'ip addr add 192.168.1.10{0} dev eth0\nip route add {1} via 192.168.1.1',
      blanks: [
        { options: ['/24', '/32', '/8', ':24'], correct: 0, why: '`/24` = 255.255.255.0 – das ganze Netz 192.168.1.0.' },
        { options: ['default', 'gateway', '192.168.0.0', 'all'], correct: 0, why: '`default` (= `0.0.0.0/0`).' },
      ],
      hint: 'Maske · Schlüsselwort für „alles andere“.',
      explain: 'Adresse mit Präfixlänge; Default-Route mit `default via GATEWAY`.',
    },
    {
      id: 'm161-c7', kind: 'classify', concepts: ['nw.route', 'nw.fwd', 'nw.gw'],
      prompt: 'Welche Maßnahme behebt welches Symptom?',
      categories: ['Route/Gateway eintragen', 'ip_forward aktivieren', 'Rückroute auf dem Ziel eintragen'],
      items: [
        { text: '`ping: connect: Network is unreachable`', cat: 0, why: 'Der Absender kennt keinen Weg in das Zielnetz.' },
        { text: 'Hinweg-Route steht, Router hat 2 NICs, aber 100 % Verlust – `ip_forward` ist 0', cat: 1, why: 'Der Router verwirft fremde Pakete.' },
        { text: 'Router leitet weiter, Anfrage kommt an, Ziel kennt das Quellnetz nicht', cat: 2, why: 'Das Ziel weiß nicht, wohin es antworten soll.' },
        { text: 'Internet unerreichbar, aber das LAN geht', cat: 0, why: 'Meist fehlt die Default-Route.' },
        { text: '`cat /proc/sys/net/ipv4/ip_forward` liefert `0` auf dem Router', cat: 1, why: 'Genau diese Datei steuert die Weiterleitung.' },
      ],
      hint: 'Fehlt der Weg, die Weiterleitung oder der Rückweg?',
      explain: 'Drei klassische Ursachen: fehlende Route, fehlendes Forwarding, fehlender Rückweg.',
    },
    {
      id: 'm161-c8', kind: 'order', concepts: ['nw.route', 'nw.fwd', 'nw.addr'],
      prompt: 'Bringe die Fehlersuche „A erreicht C nicht“ in eine sinnvolle Reihenfolge.',
      items: ['`ip addr` – hat das Interface eine Adresse und ist es UP?', '`ip route` – gibt es Route oder Default-Gateway ins Zielnetz?', 'Auf dem Router: `cat /proc/sys/net/ipv4/ip_forward`', 'Auf dem Ziel: Gibt es eine Route zurück ins Quellnetz?'],
      hint: 'Von der lokalen Konfiguration zum entfernten Rückweg.',
      explain: 'Erst die eigene Seite (Adresse, Route), dann der Router (Forwarding), zuletzt der Rückweg.',
    },
  ],
  quiz: [
    {
      id: 'm161-q1', kind: 'choice', concepts: ['nw.addr'],
      prompt: 'Welche Netzadresse gehört zu `192.168.1.77/24`, und wie viele Bit sind der Host-Anteil?',
      options: [
        { text: '`192.168.1.0` – 8 Bit', why: '' },
        { text: '`192.168.0.0` – 16 Bit', why: 'Das wäre `/16`.' },
        { text: '`192.168.1.77` – 0 Bit', why: 'Das wäre `/32`.' },
        { text: '`192.168.1.255` – 8 Bit', why: 'Das ist die Broadcast-, nicht die Netzadresse.' },
      ],
      correct: 0,
      hint: '32 − 24 = ?',
      explain: 'Bei `/24` stehen die ersten drei Oktette für das Netz; das letzte (8 Bit) für Geräte.',
    },
    {
      id: 'm161-q2', kind: 'multi', concepts: ['nw.route', 'nw.gw', 'nw.fwd'],
      prompt: 'Welche Aussagen stimmen?',
      options: [
        { text: 'Das Gateway einer Route muss im selben Netz wie ein eigenes Interface liegen.', correct: true, why: 'Sonst wäre das Gateway nicht direkt erreichbar.' },
        { text: '`echo 1 > /proc/sys/net/ipv4/ip_forward` überlebt einen Neustart.', correct: false, why: 'Dauerhaft nur über `/etc/sysctl.conf`.' },
        { text: '`ip route add default via X` entspricht `ip route add 0.0.0.0/0 via X`.', correct: true, why: 'Beide Schreibweisen sind gleichwertig.' },
        { text: 'Ein Switch leitet Pakete zwischen verschiedenen IP-Netzen weiter.', correct: false, why: 'Das macht ein Router.' },
        { text: 'Der Rückweg braucht eine eigene Route – oder NAT.', correct: true, why: 'Antworten müssen den Weg zurück finden.' },
      ],
      hint: 'Switch vs. Router, Hin- und Rückweg.',
      explain: 'Router verbinden Netze; Switches nur Geräte innerhalb eines Netzes.',
    },
    {
      id: 'm161-q3', kind: 'diagnose', concepts: ['nw.route', 'nw.fwd', 'nw.gw'],
      prompt: 'Host A erreicht Host C (anderes Netz) nicht, obwohl Host B als Router bereitsteht.',
      scenario: 'A: `192.168.1.5/24`, B: `192.168.1.6` & `192.168.2.6`, C: `192.168.2.5/24`. Auf A steht `192.168.2.0/24 via 192.168.1.6`. A pingt C: kein Fehler, aber 100 % Paketverlust.',
      needClues: 2,
      commands: [
        { label: 'ip route (auf A)', re: '^ip route \\(auf A\\)$', out: '192.168.1.0/24 dev eth0 …\n192.168.2.0/24 via 192.168.1.6 dev eth0', clue: true },
        { label: 'cat /proc/sys/net/ipv4/ip_forward (auf B)', re: '^cat /proc/sys/net/ipv4/ip_forward \\(auf B\\)$', out: '0', clue: true },
        { label: 'ip route (auf C)', re: '^ip route \\(auf C\\)$', out: '192.168.2.0/24 dev eth0 …\n(keine Route zu 192.168.1.0/24)', clue: true },
        { label: 'ip addr (auf A)', re: '^ip addr \\(auf A\\)$', out: 'eth0 UP 192.168.1.5/24' },
      ],
      question: 'Was fehlt mindestens?',
      options: [
        { text: '`ip_forward=1` auf B **und** eine Rückroute auf C.', why: '' },
        { text: 'Nur eine Default-Route auf A.', why: 'Die Hin-Route steht bereits.' },
        { text: 'Eine neue IP-Adresse für A.', why: 'Die Adresse ist in Ordnung.' },
        { text: 'Ein weiterer Switch.', why: 'Switches verbinden keine Netze.' },
      ],
      correct: 0,
      hint: 'Kein „unreachable“ – also fehlt etwas auf dem Weg oder zurück.',
      explain: 'Ohne Forwarding auf B kommt nichts bei C an; ohne Rückroute auf C käme nie eine Antwort bei A an.',
    },
  ],
  reward: { xp: 500, credits: 140, item: 'Gateway-Schlüssel', lore: 'Du weißt jetzt, wo die Tür ist – und dass sie in beide Richtungen aufgehen muss.' },
  summary: [
    '`ip addr add IP/MASKE dev IF`: Adresse und Netz; ein Switch verbindet nur innerhalb des Netzes.',
    '`ip route add NETZ via GATEWAY`; `default` fängt alles Übrige ab. „Network is unreachable“ = keine Route.',
    'Linux als Router: `ip_forward=1` (dauerhaft in `/etc/sysctl.conf`) **und** Routen für Hin- und Rückweg.',
    '100 % Verlust ohne Fehlermeldung → Rückweg, Forwarding oder NAT prüfen.',
    'Quellkorrektur: Nach der Hinroute kommt noch keine Antwort; ohne Präfix gilt `/32`.',
  ],
}
