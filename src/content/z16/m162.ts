import type { Mission } from '../../core/types'
import { OBJ, OFFICE, names } from './shared'
import type { NetSeed } from './shared'

const withA = (resolv: string, hosts = '127.0.0.1 localhost\n'): NetSeed => ({ ...OFFICE, hosts: { ...OFFICE.hosts, 'host-a': { ifaces: [{ name: 'eth0', ip: '192.168.1.10/24', seg: 'lan' }], resolv, hosts } } })
const COREDNS: NetSeed = {
  hosts: {
    'host-a': { ifaces: [{ name: 'eth0', ip: '192.168.1.10/24', seg: 'lan' }], resolv: 'nameserver 192.168.1.100\n' },
    'dns-server': { ifaces: [{ name: 'eth0', ip: '192.168.1.100/24', seg: 'lan' }], hosts: '127.0.0.1 localhost\n192.168.1.10 web\n192.168.1.11 db\n192.168.1.12 file\n' },
  },
  dns: { '8.8.8.8': { records: ['www.google.com A 142.250.1.1'] } },
}
// CoreDNS-Netz: 8.8.8.8 muss erreichbar sein -> eigener Host
const COREDNS_NET: NetSeed = { hosts: { ...COREDNS.hosts, google: { ifaces: [{ name: 'eth0', ip: '8.8.8.8/24', seg: 'lan' }] } }, dns: COREDNS.dns }
const CF_PLAIN = '. {\n    hosts /etc/hosts\n}\n'
const CF_FWD = '. {\n    hosts /etc/hosts {\n        # fallthrough\n    }\n    forward . 8.8.8.8\n}\n'

export const m162: Mission = {
  id: 'm-16-2', zoneId: 'z16', order: 2, title: 'DNS & CoreDNS: Namen auflösen', sourceId: '8.2', alsoSources: ['8.3'], difficulty: 2, minutes: 50,
  alert: 'BACKBONE · Niemand merkt sich IP-Adressen. Doch wer löst „db“ auf – und in welcher Reihenfolge?',
  briefing: 'Ein Host kennt Namen aus **`/etc/hosts`** (lokal) und aus **DNS** (Server aus **`/etc/resolv.conf`**). Die **Reihenfolge** steht in **`/etc/nsswitch.conf`** (`files dns`). **CoreDNS** ist ein DNS-Server, den man mit einer **Corefile** konfiguriert – und der später als Cluster-DNS in Kubernetes dient.',
  concepts: [
    { id: 'dns.hosts', title: '/etc/hosts', skill: 'networking', summary: 'Lokale Zuordnung `IP Name`. Gilt nur auf **diesem** Host und ist die „Wahrheit“ für diesen Host – unabhängig vom echten Hostnamen des Ziels. Praktisch für Tests, unpraktisch in großen Umgebungen.' },
    { id: 'dns.server', title: 'DNS-Server (resolv.conf)', skill: 'networking', summary: '`nameserver 192.168.1.100` in `/etc/resolv.conf` sagt dem Host, wen er fragt. Mehrere Server sind möglich; ein interner Server kann unbekannte Namen an einen öffentlichen (z. B. `8.8.8.8`) **weiterleiten**.' },
    { id: 'dns.order', title: 'Auflösungsreihenfolge & Werkzeuge', skill: 'networking', summary: '`/etc/nsswitch.conf`: `hosts: files dns` – erst Datei, dann DNS. `ping` folgt dieser Reihenfolge; `nslookup`/`dig` fragen **nur** den DNS-Server und ignorieren `/etc/hosts`.' },
    { id: 'dns.search', title: 'search-Domäne', skill: 'networking', summary: '`search mycompany.com` hängt das Suffix an kurze Namen an: `web` → `web.mycompany.com`. Ohne `search` löst nur der volle Name (FQDN) auf.' },
    { id: 'dns.records', title: 'Record-Typen', skill: 'networking', summary: '**A**: Name → IPv4. **AAAA**: Name → IPv6. **CNAME**: Name → anderer Name (Alias; wird weiter aufgelöst). Hierarchie: Root `.` → TLD (`.com`) → Domain → Subdomains.' },
    { id: 'dns.coredns', title: 'CoreDNS & Corefile', skill: 'networking', summary: 'CoreDNS lauscht auf Port 53 und lädt `Corefile`. Mit `hosts /etc/hosts { fallthrough }` liefert es Einträge aus der Hosts-Datei des Servers; ohne `fallthrough` bekommen unbekannte Namen sofort NXDOMAIN, statt an `forward` weitergereicht zu werden.' },
  ],
  theory: [
    {
      title: '/etc/hosts und der Weg zu DNS', level: 'basics',
      blocks: [
        { t: 'text', md: 'Host A pingt `db` – A kennt den Namen nicht. Ein Eintrag in `/etc/hosts` genügt:' },
        { t: 'code', lang: 'text', code: '# /etc/hosts auf A\n192.168.1.11 db', caption: 'Lokale Namenszuordnung' },
        { t: 'text', md: 'Die Hosts-Datei ist die Wahrheit **dieses** Hosts. A ist egal, dass B in Wirklichkeit `host-2` heißt – und man kann A sogar vorgaukeln, `www.google.com` sei B (`192.168.1.11 www.google.com`). In großen Netzen müsste man jede Datei auf jedem Host pflegen – deshalb gibt es **DNS-Server**: ein zentraler Ort, `nameserver 192.168.1.100` in `/etc/resolv.conf`.' },
        { t: 'diagram', id: 'dns-flow', caption: 'Hosts-Datei, nameserver, search und Reihenfolge ein- und ausschalten – ping und nslookup zeigen unterschiedliche Antworten.' },
        { t: 'callout', kind: 'pitfall', title: 'ping ≠ nslookup', md: '`ping db` funktioniert (Hosts-Datei), `nslookup db` schlägt fehl (kein DNS-Eintrag)? Genau das ist ein typisches Anzeichen für einen **lokalen** Eintrag. `nslookup` und `dig` kennen `/etc/hosts` nicht.' },
      ],
    },
    {
      title: 'search, Reihenfolge, Record-Typen', level: 'advanced',
      blocks: [
        { t: 'code', lang: 'text', code: '# /etc/nsswitch.conf\nhosts: files dns\n\n# /etc/resolv.conf\nnameserver 192.168.1.100\nsearch mycompany.com prod.mycompany.com' },
        { t: 'text', md: 'Steht ein Name in **beiden**, gewinnt die **Hosts-Datei** (`files` zuerst). Mit `hosts: dns files` kehrt man das um. Mit `search` löst `web` zu `web.mycompany.com` auf; mehrere Suffixe werden der Reihe nach probiert.' },
        { t: 'compare', head: ['Record', 'Bedeutung', 'Beispiel'], rows: [['A', 'Name → IPv4', '`web.mycompany.com → 192.168.1.10`'], ['AAAA', 'Name → IPv6', '`example.com → 2001:db8::1`'], ['CNAME', 'Alias auf anderen Namen', '`www.example.com → example.com`']] },
        { t: 'text', md: 'Auflösung im Internet: Dein interner DNS-Server kennt nur eigene Namen und **leitet** den Rest an einen öffentlichen Server (`8.8.8.8`) weiter, der bei Root → `.com`-TLD → Google-Server nachfragt. Antworten werden eine Weile **gecacht**. `nslookup` und `dig` (ausführlicher) fragen einen Server direkt.' },
        { t: 'callout', kind: 'source', title: 'Anmerkung zur Quelle', md: 'Die Quelle zeigt im Beispiel unter „Forward All to 8.8.8.8“ eine Zeile in der **Hosts-Liste** des DNS-Servers – das ist kein Dateiinhalt, sondern eine Beschreibung der Weiterleitungs-Konfiguration (in CoreDNS: das `forward`-Plugin). Außerdem wird der Begriff „`.` = Root“ gezeigt, aber nicht gesagt, dass jede FQDN eigentlich mit einem Punkt endet (`www.google.com.`).' },
      ],
    },
    {
      title: 'CoreDNS einrichten', level: 'production',
      blocks: [
        { t: 'text', md: 'CoreDNS gibt es als Binary (GitHub-Releases) oder Docker-Image; gestartet lauscht es auf **Port 53**. Die Konfiguration steht in der **Corefile**. Das `hosts`-Plugin liest Zuordnungen aus der Hosts-Datei des Servers:' },
        { t: 'code', lang: 'text', code: '. {\n    hosts /etc/hosts {\n        fallthrough\n    }\n    forward . 8.8.8.8\n}', caption: 'Corefile: Einträge aus /etc/hosts, Rest an 8.8.8.8' },
        { t: 'callout', kind: 'internal', title: 'fallthrough', md: 'Ohne `fallthrough` beantwortet das `hosts`-Plugin **alles** abschließend – auch Namen, die es nicht kennt (NXDOMAIN). Erst `fallthrough` reicht unbekannte Namen an das nächste Plugin (`forward`) weiter. Die Quelle zeigt `fallthrough` im Minimalbeispiel; im nächsten Kapitel ersetzt das `kubernetes`-Plugin die Hosts-Datei.' },
        { t: 'code', lang: 'bash', code: 'coredns -conf Corefile\nnslookup web 192.168.1.100' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm162-c1', kind: 'lab', concepts: ['dns.hosts'],
      prompt: '**Ein Name für B.** Auf `host-a` ist `db` unbekannt. Trage `192.168.1.11 db` in `/etc/hosts` ein (`echo "…" >> /etc/hosts`) und pinge `db`.',
      seed: { nodes: names(OFFICE), net: OFFICE },
      goals: [
        { text: '`db` löst auf host-a zu 192.168.1.11 auf', goal: { t: 'nres', from: 'host-a', name: 'db', ip: '192.168.1.11' } },
        { text: '`ping db` erfolgreich', goal: { t: 'nping', from: 'host-a', to: 'db' } },
        { text: 'Du hast gepingt', goal: { t: 'ran', re: '^ping (-c \\d+ )?db' } },
      ],
      solution: ['ssh host-a', 'ping -c 1 db', 'echo "192.168.1.11 db" >> /etc/hosts', 'cat /etc/hosts', 'ping -c 1 db'],
      hint: '`echo "192.168.1.11 db" >> /etc/hosts` – zwei Spitzklammern hängen an.',
      explain: 'Die Hosts-Datei ist die lokale Wahrheit: ab jetzt weiß A, dass `db` die 192.168.1.11 ist.',
    },
    {
      id: 'm162-c2', kind: 'lab', concepts: ['dns.server'],
      prompt: '**Ein zentraler DNS-Server.** `host-a` hat keine Namensserver. Trage `nameserver 192.168.1.100` in `/etc/resolv.conf` ein und frage mit `nslookup web.mycompany.com` ab.',
      seed: { nodes: names(OFFICE), net: withA('') },
      goals: [
        { text: 'host-a löst `web.mycompany.com` zu 192.168.1.10 auf', goal: { t: 'nres', from: 'host-a', name: 'web.mycompany.com', ip: '192.168.1.10' } },
        { text: '`nslookup` ausgeführt', goal: { t: 'ran', re: '^nslookup web\\.mycompany\\.com' } },
      ],
      solution: ['ssh host-a', 'nslookup web.mycompany.com', 'echo "nameserver 192.168.1.100" > /etc/resolv.conf', 'cat /etc/resolv.conf', 'nslookup web.mycompany.com'],
      hint: '`echo "nameserver 192.168.1.100" > /etc/resolv.conf` (ein `>` überschreibt).',
      explain: 'Ohne nameserver gibt es keine DNS-Auflösung; danach fragt der Host den Server `192.168.1.100`.',
    },
    {
      id: 'm162-c3', kind: 'lab', concepts: ['dns.search'],
      prompt: '**Kurznamen.** `host-a` nutzt den DNS-Server, aber `ping web` scheitert, nur `web.mycompany.com` geht. Ergänze `search mycompany.com` in `/etc/resolv.conf` (anhängen, nicht überschreiben).',
      seed: { nodes: names(OFFICE), net: withA('nameserver 192.168.1.100\n') },
      goals: [
        { text: '`web` löst zu 192.168.1.10 auf', goal: { t: 'nres', from: 'host-a', name: 'web', ip: '192.168.1.10' } },
        { text: 'nameserver bleibt erhalten (`db.mycompany.com` geht noch)', goal: { t: 'nres', from: 'host-a', name: 'db.mycompany.com', ip: '192.168.1.11' } },
        { text: '`ping web` erfolgreich', goal: { t: 'nping', from: 'host-a', to: 'web' } },
      ],
      solution: ['ssh host-a', 'ping -c 1 web', 'echo "search mycompany.com" >> /etc/resolv.conf', 'cat /etc/resolv.conf', 'ping -c 1 web'],
      hint: '`>>` hängt an; `>` würde die Zeile `nameserver` löschen.',
      explain: '`search` ergänzt `.mycompany.com` an einfache Namen.',
    },
    {
      id: 'm162-c4', kind: 'lab', concepts: ['dns.order', 'dns.hosts'],
      prompt: '**Veralteter Eintrag.** Auf `host-a` steht in `/etc/hosts` noch `192.168.1.99 db` – der echte Server ist `192.168.1.11`, so steht es im DNS (`db.mycompany.com`, `search` ist gesetzt). `ping db` geht ins Leere. Behebe das – entweder die Datei bereinigen **oder** die Reihenfolge ändern (`hosts: dns files`).',
      seed: { nodes: names(OFFICE), net: withA('nameserver 192.168.1.100\nsearch mycompany.com\n', '127.0.0.1 localhost\n192.168.1.99 db\n') },
      goals: [
        { text: '`db` löst zu 192.168.1.11 auf', goal: { t: 'nres', from: 'host-a', name: 'db', ip: '192.168.1.11' } },
        { text: '`ping db` erfolgreich', goal: { t: 'nping', from: 'host-a', to: 'db' } },
        { text: 'Ursache angesehen (`nslookup`/`cat /etc/hosts`)', goal: { t: 'ran', re: '^(nslookup db|cat /etc/hosts|cat /etc/nsswitch\\.conf)' } },
      ],
      solution: ['ssh host-a', 'ping -c 1 db', 'nslookup db', 'cat /etc/hosts', 'echo "127.0.0.1 localhost" > /etc/hosts', 'ping -c 1 db'],
      hint: 'Vergleiche `nslookup db` (DNS) mit `cat /etc/hosts`.',
      explain: 'Die Hosts-Datei hat Vorrang (`files dns`). Der falsche Eintrag überdeckt den richtigen DNS-Eintrag – `nslookup` sieht ihn nicht, `ping` schon.',
    },
    {
      id: 'm162-c5', kind: 'lab', concepts: ['dns.coredns', 'dns.server'],
      prompt: '**CoreDNS starten.** Auf `dns-server` liegen die Namen in `/etc/hosts`; `host-a` fragt `192.168.1.100`, aber dort läuft noch nichts. Prüfe die `Corefile` (`cat Corefile`) und starte CoreDNS: `coredns -conf Corefile` (auf `dns-server`).',
      seed: { nodes: names(COREDNS_NET), net: COREDNS_NET, files: { Corefile: OBJ(CF_PLAIN) } },
      goals: [
        { text: 'CoreDNS lauscht auf Port 53', goal: { t: 'nlisten', host: 'dns-server', port: 53 } },
        { text: '`web` löst auf host-a zu 192.168.1.10 auf', goal: { t: 'nres', from: 'host-a', name: 'web', ip: '192.168.1.10' } },
        { text: 'Corefile gelesen', goal: { t: 'ran', re: '^cat Corefile' } },
      ],
      solution: ['cat Corefile', 'ssh dns-server', 'coredns -conf Corefile', 'exit', 'ssh host-a', 'nslookup web'],
      hint: 'Erst `ssh dns-server`, dann `coredns -conf Corefile`.',
      explain: 'Das `hosts`-Plugin liest `/etc/hosts` des Servers; CoreDNS beantwortet danach DNS-Anfragen auf Port 53.',
    },
    {
      id: 'm162-c6', kind: 'lab', concepts: ['dns.coredns', 'dns.records'],
      prompt: '**Weiterleiten.** CoreDNS soll Namen aus `/etc/hosts` liefern **und** den Rest (`www.google.com`) an `8.8.8.8` weiterreichen. In der `Corefile` ist `fallthrough` auskommentiert. Aktiviere es mit `sed -i`, starte CoreDNS neu.',
      seed: { nodes: names(COREDNS_NET), net: COREDNS_NET, files: { Corefile: OBJ(CF_FWD) } },
      goals: [
        { text: '`fallthrough` aktiv', goal: { t: 'ran', re: '^sed -i .*fallthrough' } },
        { text: '`web` bleibt auflösbar', goal: { t: 'nres', from: 'host-a', name: 'web', ip: '192.168.1.10' } },
        { text: '`www.google.com` wird weitergeleitet', goal: { t: 'nres', from: 'host-a', name: 'www.google.com', ip: '142.250.1.1' } },
      ],
      solution: ["sed -i 's/# fallthrough/fallthrough/' Corefile", 'cat Corefile', 'ssh dns-server', 'coredns -conf Corefile', 'exit', 'ssh host-a', 'nslookup www.google.com'],
      hint: '`sed -i \'s/# fallthrough/fallthrough/\' Corefile`, dann CoreDNS (auf `dns-server`) starten.',
      explain: 'Ohne `fallthrough` ist das `hosts`-Plugin abschließend – `forward` wird nie erreicht.',
    },
    {
      id: 'm162-c7', kind: 'terminal', concepts: ['dns.order', 'dns.records'],
      prompt: 'Frage den DNS-Server direkt nach `web.mycompany.com` – ohne dass `/etc/hosts` eine Rolle spielt.',
      accept: ['^nslookup web\\.mycompany\\.com$', '^dig web\\.mycompany\\.com( A)?$'], example: 'nslookup web.mycompany.com',
      output: 'Server:\t\t192.168.1.100\nAddress:\t192.168.1.100#53\n\nName:\tweb.mycompany.com\nAddress: 192.168.1.10',
      near: [{ re: '^ping', msg: '`ping` liest zuerst `/etc/hosts`. Für eine reine DNS-Abfrage nimm `nslookup` oder `dig`.' }],
      hint: '`nslookup NAME` oder `dig NAME`.',
      explain: '`nslookup` und `dig` ignorieren `/etc/hosts` – so erkennt man, ob ein Name im DNS steht.',
    },
    {
      id: 'm162-c8', kind: 'classify', concepts: ['dns.order'],
      prompt: 'Wer nutzt `/etc/hosts` – wer nur DNS?',
      categories: ['nutzt /etc/hosts (nsswitch)', 'fragt nur den DNS-Server'],
      items: [
        { text: '`ping db`', cat: 0, why: 'ping löst über den Resolver auf: files, dann dns.' },
        { text: '`curl http://web`', cat: 0, why: 'Programme nutzen den System-Resolver.' },
        { text: '`nslookup web.mycompany.com`', cat: 1, why: 'Fragt direkt den DNS-Server.' },
        { text: '`dig web.mycompany.com`', cat: 1, why: 'Wie nslookup, mit ausführlicherer Antwort.' },
        { text: '`ssh host-b`', cat: 0, why: 'Ebenfalls über den System-Resolver.' },
      ],
      hint: 'Programme → Resolver (files dns); nslookup/dig → direkt DNS.',
      explain: 'Nur die DNS-Tools umgehen die Hosts-Datei.',
    },
    {
      id: 'm162-c9', kind: 'fill', concepts: ['dns.server', 'dns.search'],
      prompt: 'Ergänze die `/etc/resolv.conf`: Server `192.168.1.100`, Kurznamen sollen zu `…mycompany.com` werden.',
      template: '{0} 192.168.1.100\n{1} mycompany.com',
      blanks: [
        { options: ['nameserver', 'dns', 'server', 'resolver'], correct: 0, why: 'Schlüsselwort für den DNS-Server.' },
        { options: ['search', 'domain-add', 'suffix', 'append'], correct: 0, why: '`search` hängt Suffixe an.' },
      ],
      hint: 'Zwei Schlüsselwörter.',
      explain: '`nameserver` und `search` sind die zwei wichtigsten Direktiven.',
    },
    {
      id: 'm162-c10', kind: 'classify', concepts: ['dns.records'],
      prompt: 'Welcher Record-Typ?',
      categories: ['A', 'AAAA', 'CNAME'],
      items: [
        { text: '`example.com → 192.168.1.1`', cat: 0, why: 'Name → IPv4.' },
        { text: '`example.com → 2001:db8::1`', cat: 1, why: 'Name → IPv6.' },
        { text: '`www.example.com → example.com`', cat: 2, why: 'Alias auf einen Namen.' },
        { text: '`web.mycompany.com → 192.168.1.10`', cat: 0, why: 'Name → IPv4.' },
        { text: '`mail.example.com → mx1.example.net`', cat: 2, why: 'Der Wert ist wieder ein Name.' },
      ],
      hint: 'IPv4, IPv6 oder Name?',
      explain: 'A und AAAA liefern Adressen, CNAME liefert einen Namen, der weiter aufgelöst wird.',
    },
  ],
  quiz: [
    {
      id: 'm162-q1', kind: 'choice', concepts: ['dns.order', 'dns.hosts'],
      prompt: 'Der Name `db` steht in `/etc/hosts` (→ .99) **und** im DNS (→ .11). `/etc/nsswitch.conf`: `hosts: files dns`. Was liefert `ping db`?',
      options: [
        { text: '192.168.1.99 – die Hosts-Datei hat Vorrang.', why: '' },
        { text: '192.168.1.11 – DNS gewinnt immer.', why: 'Nur, wenn `dns` vor `files` stünde.' },
        { text: 'Beide Adressen abwechselnd.', why: 'Es wird die erste Quelle mit Treffer verwendet.' },
        { text: 'Einen Fehler wegen des Konflikts.', why: 'Es gibt keinen Konfliktfehler.' },
      ],
      correct: 0,
      hint: 'Reihenfolge `files dns`.',
      explain: 'Die erste Quelle mit einem Treffer gewinnt.',
    },
    {
      id: 'm162-q2', kind: 'multi', concepts: ['dns.coredns', 'dns.server', 'dns.records'],
      prompt: 'Welche Aussagen stimmen?',
      options: [
        { text: 'CoreDNS lauscht standardmäßig auf Port 53.', correct: true, why: 'Der DNS-Standardport.' },
        { text: 'Ohne `fallthrough` im `hosts`-Plugin wird `forward` nie erreicht.', correct: true, why: 'Das Plugin antwortet abschließend.' },
        { text: 'Ein CNAME zeigt direkt auf eine IP-Adresse.', correct: false, why: 'Auf einen anderen Namen; erst der A-Record liefert die IP.' },
        { text: 'Die Corefile wird von CoreDNS aus der Hosts-Datei erzeugt.', correct: false, why: 'Die Corefile ist die Konfiguration; die Hosts-Datei liefert nur Daten.' },
        { text: 'Ein interner DNS-Server darf unbekannte Namen an `8.8.8.8` weiterleiten.', correct: true, why: 'Dafür gibt es das `forward`-Plugin.' },
      ],
      hint: 'Port, Plugin-Kette, Record-Typen.',
      explain: 'CoreDNS ist eine Kette von Plugins; `fallthrough` reicht Anfragen weiter.',
    },
    {
      id: 'm162-q3', kind: 'diagnose', concepts: ['dns.hosts', 'dns.order', 'dns.server'],
      prompt: '`ping db` klappt auf Host A, aber `nslookup db` meldet NXDOMAIN. Auf Host B klappt beides nicht.',
      scenario: 'Der DNS-Server kennt `db.mycompany.com`, aber nicht `db`. Auf A: `search` fehlt; auf B ebenfalls.',
      needClues: 2,
      commands: [
        { label: 'cat /etc/hosts (auf A)', re: '^cat /etc/hosts \\(auf A\\)$', out: '192.168.1.11 db', clue: true },
        { label: 'cat /etc/hosts (auf B)', re: '^cat /etc/hosts \\(auf B\\)$', out: '127.0.0.1 localhost', clue: true },
        { label: 'cat /etc/resolv.conf', re: '^cat /etc/resolv\\.conf$', out: 'nameserver 192.168.1.100', clue: true },
        { label: 'nslookup db.mycompany.com', re: '^nslookup db\\.mycompany\\.com$', out: 'Address: 192.168.1.11' },
      ],
      question: 'Was erklärt das Verhalten?',
      options: [
        { text: 'A hat einen lokalen Hosts-Eintrag; DNS kennt nur den vollen Namen `db.mycompany.com`, ein `search`-Eintrag fehlt.', why: '' },
        { text: 'Der DNS-Server ist auf A kaputt.', why: 'Er beantwortet die volle Abfrage.' },
        { text: 'ping nutzt immer DNS, nslookup immer Hosts.', why: 'Es ist genau umgekehrt.' },
        { text: 'B hat die falsche IP-Adresse.', why: 'Das Symptom betrifft die Namensauflösung.' },
      ],
      correct: 0,
      hint: 'Wer kennt den Namen – Datei oder DNS?',
      explain: 'Die Hosts-Datei erklärt, warum ping auf A geht; fehlendes `search` erklärt, warum der Kurzname im DNS nicht auflöst.',
    },
  ],
  reward: { xp: 560, credits: 160, item: 'Namens-Siegel', lore: 'Du hast Namen in Adressen verwandelt – lokal, zentral und mit eigener Hand am Corefile.' },
  summary: [
    '`/etc/hosts` = lokale Zuordnung; `/etc/resolv.conf` = nameserver & search; `/etc/nsswitch.conf` = Reihenfolge (`files dns`).',
    '`ping` & Programme folgen nsswitch; `nslookup`/`dig` fragen nur DNS.',
    '`search` ergänzt Suffixe an Kurznamen; DNS-Server können unbekannte Namen weiterleiten.',
    'A/AAAA liefern Adressen; CNAME ist ein Alias (Name → Name).',
    'CoreDNS: Port 53, `Corefile`, Plugin `hosts` (+ `fallthrough`) und `forward`.',
  ],
}
