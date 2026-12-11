import type { Mission } from '../../core/types'
import { NODES, OBJ } from './shared'

const PODS: { name: string; image: string; ns?: string; labels?: Record<string, string> }[] = [
  { name: 'db', image: 'mysql', ns: 'prod', labels: { role: 'db' } },
  { name: 'api', image: 'nginx', ns: 'prod', labels: { name: 'api-pod' } },
  { name: 'web', image: 'nginx', ns: 'prod', labels: { role: 'web' } },
  { name: 'api-dev', image: 'nginx', ns: 'dev', labels: { name: 'api-pod' } },
]
const SVC: { name: string; ns?: string; port: number; selector: Record<string, string> }[] = [{ name: 'db-svc', ns: 'prod', port: 3306, selector: { role: 'db' } }, { name: 'api-svc', ns: 'prod', port: 80, selector: { name: 'api-pod' } }]
const HEAD = (n: string) => `apiVersion: networking.k8s.io/v1\nkind: NetworkPolicy\nmetadata:\n  name: ${n}\n  namespace: prod\nspec:\n  podSelector:\n    matchLabels:\n      role: db\n`
const NSPOL = HEAD('db-from-prod-api') + '  policyTypes:\n  - Ingress\n  ingress:\n  - from:\n    - namespaceSelector:\n        matchLabels:\n          name: prod\n      podSelector:\n        matchLabels:\n          name: api-pod\n    ports:\n    - protocol: TCP\n      port: 3306\n'
const ORPOL = HEAD('db-or') + '  policyTypes:\n  - Ingress\n  ingress:\n  - from:\n    - namespaceSelector:\n        matchLabels:\n          name: prod\n    - podSelector:\n        matchLabels:\n          name: api-pod\n    ports:\n    - protocol: TCP\n      port: 3306\n'
const EGR = HEAD('db-egress') + '  policyTypes:\n  - Egress\n  egress:\n  - to:\n    - ipBlock:\n        cidr: 192.168.5.10/32\n    ports:\n    - protocol: TCP\n      port: 80\n'
const EGR_DNS = HEAD('db-egress') + '  policyTypes:\n  - Egress\n  egress:\n  - to:\n    - ipBlock:\n        cidr: 192.168.5.10/32\n    ports:\n    - protocol: TCP\n      port: 80\n  - to:\n    - namespaceSelector:\n        matchLabels:\n          kubernetes.io/metadata.name: kube-system\n      podSelector:\n        matchLabels:\n          k8s-app: kube-dns\n    ports:\n    - protocol: UDP\n      port: 53\n    - protocol: TCP\n      port: 53\n'
const EGR_BAD = HEAD('db-egress') + '  policyTypes:\n  - Egress\n  egress:\n  - to:\n    - ipBlock:\n        cidr: 192.168.5.10/32\n    ports: 80\n'
const BADIP = HEAD('db-backup') + '  policyTypes:\n  - Egress\n  egress:\n  - to:\n    - ipBlock:\n        cidr: 192.168.5.10\n    - namespaceSelector:\n        matchLabels:\n          name: backup\n      ipBlock:\n        cidr: 10.0.0.0/8\n    ports:\n    - port: 80\n'
const EXT = { externals: [{ name: 'backup', ip: '192.168.5.10', ports: [80] }] }

export const m145: Mission = {
  id: 'm-14-5', zoneId: 'z14', order: 5, title: 'NetworkPolicies entwickeln: Namespaces, IP-Blöcke, Egress', sourceId: '6.18', difficulty: 4, minutes: 65,
  alert: 'FIREWALL-WALL · Die Wand steht – jetzt wird sie fein justiert: andere Namespaces, externe Server, ausgehender Verkehr. Ein falscher Gedankenstrich öffnet das ganze Tor.',
  briefing: 'Du entwickelst eine Policy **in Schritten**: erst nur den Zielpod (`podSelector`), dann Richtung und Quelle, dann **Namespace** (`namespaceSelector`) und **externe IP** (`ipBlock`) und schließlich **Egress**. Dabei entscheidet die **YAML-Struktur** über UND/ODER – und beim Egress hängt die **Namensauflösung** an einer eigenen Regel.',
  concepts: [
    { id: 'np.ns', title: 'namespaceSelector und Namespace-Labels', skill: 'security', summary: '`namespaceSelector` wählt Namespaces per **Label**. Seit Kubernetes 1.21 trägt jeder Namespace automatisch `kubernetes.io/metadata.name=NAME` – eigene Labels setzt du mit `kubectl label namespace prod name=prod`. Ohne Namespace-Selektor gilt `podSelector` nur im **Namespace der Policy**.' },
    { id: 'np.and', title: 'UND und ODER in from/to', skill: 'security', summary: 'Selektoren im **selben** Listenelement (ein `-`) sind **UND**: `- namespaceSelector: … podSelector: …` = Pod mit Label **in** passendem Namespace. **Zwei** Elemente (`-` vor jedem) sind **ODER**: „jeder Pod im Namespace **oder** jeder Pod mit dem Label im eigenen Namespace“ – oft viel zu weit.' },
    { id: 'np.ip', title: 'ipBlock', skill: 'security', summary: '`ipBlock: {cidr: 192.168.5.10/32, except: […]}` erlaubt **Adressen außerhalb des Clusters** (z. B. einen Backup-Server). CIDR **mit Präfixlänge** (`/32` für einen Host). `ipBlock` darf **nicht** mit anderen Selektoren im selben Element kombiniert werden.' },
    { id: 'np.egress', title: 'Egress-Regeln und DNS', skill: 'security', summary: '`policyTypes: [Egress]` + `egress: - to: […] ports: […]`. `ports` ist eine **Liste** (`- port: 80`), nicht `ports: 80`. Isolierter Egress blockiert auch **DNS**: Erlaube UDP/TCP **53** zu kube-dns, sonst scheitern Namen („Could not resolve host“).' },
    { id: 'np.build', title: 'Schrittweise entwickeln und testen', skill: 'security', summary: 'Von eng nach weit: Zielpod → Richtung → Quelle (Pod, Namespace, IP) → Ports; nach **jedem** Schritt aus Sicht eines erlaubten **und** eines verbotenen Pods testen (`kubectl exec … -- nc -zv -w 2 HOST PORT`). Prüfe außerdem `kubectl describe netpol` und den Effekt, nicht nur das `created`.' },
  ],
  theory: [
    {
      title: 'Schritt für Schritt zur Policy', level: 'basics',
      blocks: [
        { t: 'steps', title: 'Vier Schritte (Datenbank nur für die API)', steps: [
          { title: '1 · Zielpod', md: '`spec.podSelector.matchLabels: {role: db}` – diese Pods werden **isoliert** (gesperrt, bis Regeln öffnen).' },
          { title: '2 · Richtung und Quelle', md: '`policyTypes: [Ingress]`, `ingress.from.podSelector.matchLabels: {name: api-pod}` – nur API-Pods dürfen. Antworten auf erlaubte Verbindungen sind automatisch erlaubt; die DB darf aber **keine** Verbindung zur API aufbauen.' },
          { title: '3 · Namespace', md: 'Es gibt `api-pod`-Pods in mehreren Namespaces? Ergänze `namespaceSelector` **im selben Element**, sonst bleibt es beim Namespace der Policy – oder wird (mit eigenem Strich) zu weit.' },
          { title: '4 · Externe Quelle/Ziel', md: '`ipBlock.cidr: 192.168.5.10/32` für den Backup-Server; für Verkehr **von** der DB dorthin ist es eine **Egress**-Regel.' },
        ] },
        { t: 'diagram', id: 'netpol-flow', caption: 'Wähle „UND“ und „ODER“: derselbe Selektor, anderer Strich, völlig anderes Ergebnis.' },
      ],
    },
    {
      title: 'UND, ODER und die Stolperfallen', level: 'advanced',
      blocks: [
        { t: 'code', lang: 'yaml', code: '# UND – ein Element: Pod "api-pod" im Namespace mit Label name=prod\n- from:\n  - namespaceSelector:\n      matchLabels:\n        name: prod\n    podSelector:\n      matchLabels:\n        name: api-pod\n\n# ODER – zwei Elemente: ALLE Pods in prod  ODER  Pods "api-pod" im eigenen Namespace\n- from:\n  - namespaceSelector:\n      matchLabels:\n        name: prod\n  - podSelector:\n      matchLabels:\n        name: api-pod' },
        { t: 'callout', kind: 'pitfall', title: 'Ein Strich zu viel', md: 'Der Unterschied zwischen UND und ODER ist **ein einziges `-`** vor `podSelector`. Das Ergebnis im ODER-Fall: Jeder Pod im Namespace `prod` darf zur Datenbank – genau das, was die Policy verhindern sollte.' },
        { t: 'callout', kind: 'source', title: 'Fehler und Veraltetes in der Quelle', md: '(1) Die **erste Policy** (nur `podSelector: role: db`, ohne `policyTypes` und ohne Regeln) soll laut Text „alles ein- und ausgehende“ sperren – tatsächlich sperrt sie **nur Ingress** (ohne `policyTypes` ist der Standard `Ingress`; **Egress bleibt offen**). (2) Das Egress-Beispiel verwendet `ports: 80` – **ungültig**: `ports` ist eine **Liste von Objekten** (`- protocol: TCP` / `port: 80`); kubectl meldet `cannot unmarshal number into … of type []v1.NetworkPolicyPort`. (3) Im Egress-Beispiel bleibt die **Ingress-Regel von der API** stehen – der Text erwähnt es nicht, es ist aber nötig. (4) „Der Namespace muss erst ein Label bekommen“: Seit 1.21 setzt Kubernetes `kubernetes.io/metadata.name` selbst – die manuelle Beschriftung ist nur für eigene Schlüssel nötig. (5) Beim Egress fehlt der Hinweis auf **DNS**. (6) „almost traffic from anywhere“ meint „fast jeder Verkehr“ (Tippfehler).' },
      ],
    },
    {
      title: 'Egress: Backup-Server und DNS', level: 'production',
      blocks: [
        { t: 'code', lang: 'yaml', code: 'spec:\n  podSelector:\n    matchLabels:\n      role: db\n  policyTypes:\n  - Egress\n  egress:\n  - to:\n    - ipBlock:\n        cidr: 192.168.5.10/32      # Backup-Server\n    ports:\n    - protocol: TCP\n      port: 80\n  - to:                         # …und DNS, sonst funktionieren Namen nicht\n    - namespaceSelector:\n        matchLabels:\n          kubernetes.io/metadata.name: kube-system\n      podSelector:\n        matchLabels:\n          k8s-app: kube-dns\n    ports:\n    - protocol: UDP\n      port: 53\n    - protocol: TCP\n      port: 53' },
        { t: 'callout', kind: 'best', title: 'Egress nur mit Plan', md: 'Egress-Default-Deny bricht schnell Metriken, DNS, Image-Pulls und Health-Checks. Beginne mit **Ingress**, ergänze Egress für besonders sensible Pods und erlaube **immer DNS** explizit. Dokumentiere jede Regel mit dem, was sie schützt.' },
        { t: 'callout', kind: 'source', title: 'Vereinfachung im Simulator', md: '`ipBlock` wird gegen Pod-IPs und externe Hosts (`externals` im Labor, z. B. `backup` = 192.168.5.10) geprüft. DNS wird als Egress zu `kube-system` + `k8s-app: kube-dns` auf Port 53 modelliert. Echte CNIs unterscheiden sich in Randfällen (Node-IPs, Hairpin-Traffic, `endPort`-Unterstützung).' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm145-c1', kind: 'lab', concepts: ['np.ns', 'np.and', 'np.build'],
      prompt: '**Nur die API in `prod`.** Im Cluster gibt es `api-pod`-Pods in `prod` **und** in `dev`. Die Policy `ns-policy.yaml` lässt nur `api-pod` im Namespace mit Label `name: prod` zur Datenbank (UND). Der Namespace hat das Label noch nicht: setze es (`kubectl label namespace prod name=prod`), wende die Policy an und teste `api` (prod) → `db-svc:3306` (erlaubt) und `api-dev` (dev) → `db-svc.prod:3306` (blockiert).',
      seed: { nodes: NODES, namespaces: ['prod', 'dev'], barePods: PODS, services: SVC, files: { 'ns-policy.yaml': OBJ(NSPOL) } },
      goals: [
        { text: 'Namespace `prod` trägt `name=prod`', goal: { t: 'nslabel', ns: 'prod', key: 'name', value: 'prod' } },
        { text: 'Policy angelegt', goal: { t: 'netpol', name: 'db-from-prod-api', ns: 'prod' } },
        { text: '`api` (prod) erreicht die DB', goal: { t: 'net', from: 'api', fromNs: 'prod', to: 'db-svc', port: 3306 } },
        { text: '`api-dev` (dev) erreicht die DB nicht', goal: { t: 'net', from: 'api-dev', fromNs: 'dev', to: 'db-svc.prod', port: 3306, yes: false } },
        { text: '`web` (prod) erreicht die DB nicht', goal: { t: 'net', from: 'web', fromNs: 'prod', to: 'db-svc', port: 3306, yes: false } },
        { text: 'Test aus `dev` ausgeführt', goal: { t: 'ran', re: '^kubectl exec api-dev -n dev -- nc -zv -w 2 db-svc\\.prod 3306' } },
      ],
      solution: ['kubectl label namespace prod name=prod', 'kubectl create -f ns-policy.yaml', 'kubectl exec api -n prod -- nc -zv -w 2 db-svc 3306', 'kubectl exec api-dev -n dev -- nc -zv -w 2 db-svc.prod 3306'],
      hint: 'Ohne das Namespace-Label trifft `namespaceSelector` keinen Namespace – und die Policy lässt niemanden durch. Dienst im anderen Namespace: `db-svc.prod`.',
      explain: 'UND aus Namespace-Label **und** Pod-Label. `api-dev` hat zwar das Pod-Label, liegt aber im falschen Namespace.',
    },
    {
      id: 'm145-c2', kind: 'lab', concepts: ['np.and', 'np.build', 'np.ns'],
      prompt: '**Ein Strich zu viel.** `or.yaml` soll wie `ns-policy.yaml` nur die API zulassen, enthält aber zwei getrennte Listenelemente (ODER). Setze das Namespace-Label, wende `or.yaml` an und teste: `web` kommt zur DB durch (**falsch!**). Behebe es mit `sed -i \'s/    - podSelector:/      podSelector:/\' or.yaml`, wende die Datei erneut an (`kubectl apply -f or.yaml`) und teste, dass `web` blockiert ist, `api` aber nicht.',
      seed: { nodes: NODES, namespaces: ['prod', 'dev'], barePods: PODS, services: SVC, files: { 'or.yaml': OBJ(ORPOL) } },
      goals: [
        { text: 'Vorher: web kam durch (getestet)', goal: { t: 'ran', re: '^kubectl exec web -n prod -- nc -zv -w 2 db-svc 3306' } },
        { text: 'Policy aktiv', goal: { t: 'netpol', name: 'db-or', ns: 'prod' } },
        { text: '`web` blockiert', goal: { t: 'net', from: 'web', fromNs: 'prod', to: 'db-svc', port: 3306, yes: false } },
        { text: '`api` erlaubt', goal: { t: 'net', from: 'api', fromNs: 'prod', to: 'db-svc', port: 3306 } },
      ],
      solution: ['kubectl label namespace prod name=prod', 'kubectl apply -f or.yaml', 'kubectl exec web -n prod -- nc -zv -w 2 db-svc 3306', "sed -i 's/    - podSelector:/      podSelector:/' or.yaml", 'kubectl apply -f or.yaml', 'kubectl exec web -n prod -- nc -zv -w 2 db-svc 3306', 'kubectl exec api -n prod -- nc -zv -w 2 db-svc 3306'],
      hint: 'Erst anwenden und den Fehler erleben, dann `sed`, dann `kubectl apply -f or.yaml` (aktualisiert die vorhandene Policy).',
      explain: 'Aus `- namespaceSelector` + `- podSelector` (ODER: alle Pods in prod ODER api-pod im eigenen Namespace) wurde `- namespaceSelector` + `  podSelector` (UND).',
    },
    {
      id: 'm145-c3', kind: 'lab', concepts: ['np.ip', 'np.egress', 'np.build'],
      prompt: '**Backup-Server.** Die DB (`db` in `prod`) soll nur noch zum Backup-Server `192.168.5.10:80` verbinden dürfen (Egress). `egress.yaml` stammt aus der Quelle und enthält `ports: 80`. Wende sie an – lies den Fehler –, korrigiere mit `sed -i \'s/    ports: 80/    ports:\\n    - port: 80/\' egress.yaml` und wende sie erneut an. Teste: `kubectl exec db -n prod -- nc -zv -w 2 192.168.5.10 80` (offen) und Port 22 (blockiert).',
      seed: { nodes: NODES, namespaces: ['prod'], barePods: PODS, services: SVC, wsec: EXT, files: { 'egress.yaml': OBJ(EGR_BAD) } },
      goals: [
        { text: 'Egress-Policy aktiv', goal: { t: 'netpol', name: 'db-egress', ns: 'prod' } },
        { text: 'DB erreicht den Backup-Server (80)', goal: { t: 'net', from: 'db', fromNs: 'prod', to: '192.168.5.10', port: 80 } },
        { text: 'Port 22 ist blockiert', goal: { t: 'net', from: 'db', fromNs: 'prod', to: '192.168.5.10', port: 22, yes: false } },
        { text: 'DB erreicht keine anderen Pods mehr', goal: { t: 'net', from: 'db', fromNs: 'prod', to: 'api-svc', port: 80, yes: false } },
      ],
      solution: ['kubectl apply -f egress.yaml', "sed -i 's/    ports: 80/    ports:\\n    - port: 80/' egress.yaml", 'kubectl apply -f egress.yaml', 'kubectl exec db -n prod -- nc -zv -w 2 192.168.5.10 80', 'kubectl exec db -n prod -- nc -zv -w 2 192.168.5.10 22'],
      hint: 'Der erste `apply` meldet `cannot unmarshal number into … NetworkPolicyPort`. Nach dem `sed` ist `ports` eine Liste.',
      explain: '`ipBlock` erlaubt Adressen außerhalb des Clusters. Mit isoliertem Egress sind alle anderen Ziele – auch Pods und DNS – gesperrt.',
    },
    {
      id: 'm145-c4', kind: 'lab', concepts: ['np.egress', 'np.build', 'np.ip'],
      prompt: '**Der Name geht nicht.** `egress.yaml` (nur ipBlock) ist angewendet: `nc -zv -w 2 192.168.5.10 80` klappt, aber `nc -zv -w 2 backup 80` scheitert mit *Name or service not known* – DNS ist mit blockiert. `egress-dns.yaml` ergänzt eine Egress-Regel zu kube-dns (UDP/TCP 53). Wende erst `egress.yaml`, dann `egress-dns.yaml` an (gleiche Policy `db-egress`) und prüfe den Namen erneut.',
      seed: { nodes: NODES, namespaces: ['prod'], barePods: PODS, services: SVC, wsec: EXT, files: { 'egress.yaml': OBJ(EGR), 'egress-dns.yaml': OBJ(EGR_DNS) } },
      goals: [
        { text: 'Der Namenstest ohne DNS-Regel wurde gemacht', goal: { t: 'ran', re: '^kubectl exec db -n prod -- nc -zv -w 2 backup 80' } },
        { text: 'DB erreicht `backup` per Namen', goal: { t: 'net', from: 'db', fromNs: 'prod', to: 'backup', port: 80 } },
        { text: 'DB erreicht trotzdem keinen Pod', goal: { t: 'net', from: 'db', fromNs: 'prod', to: 'api-svc', port: 80, yes: false } },
      ],
      solution: ['kubectl apply -f egress.yaml', 'kubectl exec db -n prod -- nc -zv -w 2 backup 80', 'kubectl apply -f egress-dns.yaml', 'kubectl exec db -n prod -- nc -zv -w 2 backup 80'],
      hint: 'Reihenfolge: `egress.yaml` → Test (scheitert) → `egress-dns.yaml` → Test (klappt).',
      explain: 'Egress-Isolation sperrt auch DNS-Anfragen an kube-dns. Wer Namen nutzt, muss Port 53 zu kube-dns freigeben.',
    },
    {
      id: 'm145-c5', kind: 'yaml', concepts: ['np.ip', 'np.ns', 'np.egress'],
      prompt: 'Die Policy soll den Backup-Server `192.168.5.10` per Egress erlauben **und** Pods im Namespace `backup`. Finde die **zwei** Fehler.',
      code: BADIP,
      bugs: [
        { line: 15, why: '`cidr` braucht eine Präfixlänge: `192.168.5.10/32` für einen einzelnen Host (sonst: `must be a valid CIDR block`).', fixes: ['        cidr: 192.168.5.10', '        cidr: 192.168.5.10/32', '        cidr: 192.168.5.10/0'], fix: 1 },
        { line: 19, why: '`ipBlock` darf **nicht** im selben Listenelement wie `namespaceSelector` stehen (API-Fehler: „may not specify more than 1 peer when using ipBlock“). Entweder entfernen oder als **eigenen** Eintrag (`- ipBlock:`) anlegen.', fixes: ['      ipBlock:', '    - ipBlock:', '      podSelector:'], fix: 1 },
      ],
      hint: 'Ein Peer = genau einer von podSelector/namespaceSelector (kombinierbar) ODER ipBlock; CIDR mit Präfix.',
      explain: '`ipBlock` steht allein in seinem Listenelement; Pod- und Namespace-Selektoren dürfen im selben Element kombiniert werden.',
    },
  ],
  quiz: [
    {
      id: 'm145-q1', kind: 'choice', concepts: ['np.and', 'np.ns'],
      prompt: 'Welche Wirkung hat dieses `from`?\n```\n- from:\n  - namespaceSelector: {matchLabels: {name: prod}}\n  - podSelector: {matchLabels: {name: api-pod}}\n```',
      options: [
        { text: 'Jeder Pod im Namespace `prod` **oder** ein `api-pod` im Namespace der Policy.', why: '' },
        { text: 'Nur ein `api-pod` im Namespace `prod`.', why: 'Das wäre das UND mit nur einem Strich.' },
        { text: 'Niemand – zwei Selektoren heben sich auf.', why: 'Mehrere Elemente addieren sich (ODER).' },
        { text: 'Alle Pods des Clusters.', why: 'Die Selektoren schränken ein.' },
      ],
      correct: 0,
      hint: 'Wie viele Striche?',
      explain: 'Zwei Elemente sind ODER. Für UND gehören beide Selektoren in dasselbe Element.',
    },
    {
      id: 'm145-q2', kind: 'diagnose', concepts: ['np.ns', 'np.build', 'np.and'],
      prompt: 'Die Policy sperrt die API, obwohl sie erlaubt sein sollte.',
      scenario: 'Die Policy erlaubt `namespaceSelector: {matchLabels: {name: prod}}` UND `podSelector: {matchLabels: {name: api-pod}}`. `api` in `prod` kommt nicht zur Datenbank. Der Pod trägt das Label `name=api-pod`.',
      needClues: 2,
      commands: [
        { label: 'kubectl get ns --show-labels', re: '^kubectl get ns --show-labels$', out: 'prod   Active   2d   kubernetes.io/metadata.name=prod', clue: true },
        { label: 'kubectl describe netpol db-from-prod-api -n prod', re: '^kubectl describe netpol db-from-prod-api -n prod$', out: 'From: NamespaceSelector: name=prod, PodSelector: name=api-pod', clue: true },
        { label: 'kubectl get pods --show-labels -n prod', re: '^kubectl get pods --show-labels -n prod$', out: 'api  name=api-pod', clue: true },
        { label: 'kubectl get nodes', re: '^kubectl get nodes$', out: 'alle Ready' },
      ],
      question: 'Was fehlt?',
      options: [
        { text: 'Der Namespace `prod` hat kein Label `name=prod`: `kubectl label namespace prod name=prod` oder den Selektor auf `kubernetes.io/metadata.name: prod` umstellen.', why: '' },
        { text: 'Das Pod-Label muss `role: api` lauten.', why: 'Die Pod-Labels passen.' },
        { text: 'Policies wirken nur in `default`.', why: 'Namespaced – die Policy liegt in `prod`.' },
        { text: 'Ports dürfen nicht angegeben werden.', why: 'Ports sind erlaubt und üblich.' },
      ],
      correct: 0,
      hint: 'Welche Labels trägt der Namespace?',
      explain: 'Die Quelle verlangt ein manuelles Namespace-Label; heute reicht das automatische `kubernetes.io/metadata.name`.',
    },
    {
      id: 'm145-q3', kind: 'multi', concepts: ['np.ip', 'np.egress', 'np.ns', 'np.build'],
      prompt: 'Welche Aussagen sind richtig?',
      options: [
        { text: '`ipBlock` eignet sich für Adressen außerhalb des Clusters.', correct: true, why: 'Pod-IPs ändern sich – für Pods nimm Selektoren.' },
        { text: 'Isolierter Egress erlaubt DNS automatisch.', correct: false, why: 'Port 53 zu kube-dns muss ausdrücklich erlaubt werden.' },
        { text: '`ports: 80` ist gültige Kurzschreibweise.', correct: false, why: '`ports` ist eine Liste von Objekten.' },
        { text: 'Seit 1.21 hat jeder Namespace das Label `kubernetes.io/metadata.name`.', correct: true, why: 'So kommst du ohne manuelles Label aus.' },
        { text: 'Nach dem Anlegen einer Policy testet man mit einem erlaubten und einem verbotenen Pod.', correct: true, why: 'Nur so siehst du die Wirkung.' },
      ],
      hint: 'ipBlock, DNS, Ports, Namespace-Label, Testen.',
      explain: 'Entwickle Policies in kleinen Schritten, prüfe beides – das Erlaubte und das Verbotene.',
    },
  ],
  reward: { xp: 680, credits: 210, item: 'Wall-Meister-Siegel', lore: 'Du beherrschst UND und ODER, Namespaces und Netze – und weißt, dass ein einziger Strich eine Mauer in ein Tor verwandelt.' },
  summary: [
    'Policy in Schritten: Zielpod → Richtung → Quelle/Ziel (Pod, Namespace, IP) → Ports; nach jedem Schritt mit erlaubtem und verbotenem Pod testen.',
    '`namespaceSelector` + `podSelector` im **selben Element = UND**; **zwei Elemente = ODER**. `podSelector` allein gilt nur im Namespace der Policy.',
    'Namespaces tragen automatisch `kubernetes.io/metadata.name`; eigene Labels mit `kubectl label namespace`.',
    '`ipBlock` (CIDR mit Präfix) für externe Adressen, nicht mit anderen Selektoren im selben Element. Egress: `ports` ist eine **Liste**; **DNS** (Port 53 zu kube-dns) separat erlauben.',
    'Quellkorrekturen: erste Policy sperrt nur Ingress; `ports: 80` ungültig; manuelle Namespace-Beschriftung nicht mehr nötig; fehlender DNS-Hinweis.',
  ],
}
