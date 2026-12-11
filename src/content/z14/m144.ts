import type { Mission } from '../../core/types'
import { NODES, POD_FILE, OBJ } from './shared'

const PODS: { name: string; image: string; ns?: string; labels?: Record<string, string> }[] = [
  { name: 'web', image: 'nginx', ns: 'prod', labels: { role: 'web' } },
  { name: 'api', image: 'nginx', ns: 'prod', labels: { name: 'api-pod' } },
  { name: 'db', image: 'mysql', ns: 'prod', labels: { role: 'db' } },
]
const SVC: { name: string; ns?: string; port: number; selector: Record<string, string> }[] = [{ name: 'db-svc', ns: 'prod', port: 3306, selector: { role: 'db' } }, { name: 'api-svc', ns: 'prod', port: 80, selector: { name: 'api-pod' } }]
const NP = 'apiVersion: networking.k8s.io/v1\nkind: NetworkPolicy\nmetadata:\n  name: allow-ingress-to-db\n  namespace: prod\nspec:\n  podSelector:\n    matchLabels:\n      role: db\n  policyTypes:\n  - Ingress\n  ingress:\n  - from:\n    - podSelector:\n        matchLabels:\n          name: api-pod\n    ports:\n    - protocol: TCP\n      port: 3306\n'
const DENY = 'apiVersion: networking.k8s.io/v1\nkind: NetworkPolicy\nmetadata:\n  name: default-deny-ingress\n  namespace: prod\nspec:\n  podSelector: {}\n  policyTypes:\n  - Ingress\n'
const WEB2API = 'apiVersion: networking.k8s.io/v1\nkind: NetworkPolicy\nmetadata:\n  name: allow-web-to-api\n  namespace: prod\nspec:\n  podSelector:\n    matchLabels:\n      name: api-pod\n  ingress:\n  - from:\n    - podSelector:\n        matchLabels:\n          role: web\n    ports:\n    - port: 80\n'
const BADNP = 'apiVersion: networking.k8s.io/v1\nkind: NetworkPolicy\nmetadata:\n  name: allow-ingress-to-db\n  namespace: prod\nspec:\n  podSelector:\n    matchLabels:\n      name: api-pod\n  policyTypes:\n  - Egress\n  ingress:\n  - from:\n    - podSelector:\n        matchLabels:\n          name: api-pod\n    ports:\n    - protocol: UDP\n      port: 3306\n'
void POD_FILE

export const m144: Mission = {
  id: 'm-14-4', zoneId: 'z14', order: 4, title: 'NetworkPolicies: Der Firewall-Wall', sourceId: '6.17', difficulty: 4, minutes: 60,
  alert: 'FIREWALL-WALL · Standardmäßig sprechen im Cluster alle Pods mit allen. Eine NetworkPolicy ist die Wand, die du dazwischen ziehst – aber nur, wenn jemand sie auch durchsetzt.',
  briefing: 'Eine **NetworkPolicy** beschreibt, welcher Netzwerkverkehr zu bzw. von bestimmten Pods erlaubt ist – per **Label-Selektoren**. Ohne Policy sind alle Pods untereinander erreichbar („alle erlauben“); sobald ein Pod von einer Policy **ausgewählt** wird, ist nur noch erlaubt, was eine Regel nennt. Durchgesetzt wird das vom **Netzwerk-Plugin (CNI)** – nicht vom API-Server.',
  concepts: [
    { id: 'np.default', title: 'Standard: alles erlaubt', skill: 'security', summary: 'Ohne NetworkPolicy erreichen sich **alle Pods im Cluster** (über Namespaces hinweg). Eine Policy schränkt ein; sie **erlaubt** nur, es gibt keine Verbotsregeln – Regeln mehrerer Policies **addieren** sich.' },
    { id: 'np.select', title: 'Welche Pods? podSelector', skill: 'security', summary: '`spec.podSelector.matchLabels` wählt die **geschützten Pods** im Namespace der Policy (`{}` = alle Pods des Namespace). Nur ausgewählte Pods werden isoliert; der Rest bleibt offen.' },
    { id: 'np.dir', title: 'Richtung: Ingress und Egress', skill: 'security', summary: '**Ingress** = eingehend zum Pod, **Egress** = ausgehend vom Pod; maßgeblich ist, **wer die Verbindung aufbaut** (die Antwort ist automatisch erlaubt). Für Web→API→DB braucht es Egress am Sender **und** Ingress am Empfänger – wenn beide isoliert sind. `policyTypes` bestimmt, welche Richtung isoliert wird; ohne Angabe ist es **Ingress** (und Egress, wenn `egress:` vorkommt).' },
    { id: 'np.rules', title: 'Regeln: from/to und ports', skill: 'security', summary: '`ingress: - from: [...] ports: [{protocol: TCP, port: 3306}]`. Ohne `ports` sind alle Ports erlaubt, ohne `from` alle Quellen; `ingress: [{}]` erlaubt alles, **keine Regeln** bei `policyTypes: [Ingress]` verbieten alles (Default Deny).' },
    { id: 'np.cni', title: 'Nur mit passendem Netzwerk-Plugin', skill: 'security', summary: 'NetworkPolicies setzt das **CNI-Plugin** durch (z. B. **Calico**, **Cilium**, Kube-router). Plugins ohne Unterstützung (z. B. **flannel**, das Standard-kindnet von Minikube/kind) **akzeptieren** das Objekt **ohne Fehler und ohne Wirkung**.' },
  ],
  theory: [
    {
      title: 'Eine Wand um die Datenbank', level: 'basics',
      blocks: [
        { t: 'text', md: 'Szenario: Ein **Web-Server** (Port 80), ein **API-Server** (Port 5000) und eine **Datenbank** (Port 3306). Nur die API darf mit der Datenbank sprechen. Ohne Policy erreichen aber *alle* Pods *alle*. Du wählst die Datenbank per Label und erlaubst Verkehr **nur** von der API:' },
        { t: 'code', lang: 'yaml', code: 'apiVersion: networking.k8s.io/v1\nkind: NetworkPolicy\nmetadata:\n  name: allow-ingress-to-db\n  namespace: prod\nspec:\n  podSelector:          # WER wird geschützt?\n    matchLabels:\n      role: db\n  policyTypes:\n  - Ingress             # Richtung\n  ingress:\n  - from:               # WER darf?\n    - podSelector:\n        matchLabels:\n          name: api-pod\n    ports:              # WOHIN?\n    - protocol: TCP\n      port: 3306' },
        { t: 'diagram', id: 'netpol-flow', caption: 'Der Simulator prüft Verbindungen aus vier Pods zur Datenbank – für sechs Policy-Varianten.' },
      ],
    },
    {
      title: 'Isolation, Richtung, Plugin', level: 'advanced',
      blocks: [
        { t: 'steps', title: 'So wertet Kubernetes aus', steps: [
          { title: '1 · Wird der Pod ausgewählt?', md: 'Wählt **keine** Policy den Ziel-Pod (für diese Richtung), ist alles erlaubt.' },
          { title: '2 · Isoliert', md: 'Wählt mindestens eine Policy den Pod mit `policyTypes: [Ingress]`, ist **nur noch** erlaubt, was **irgendeine** Regel nennt.' },
          { title: '3 · Regel passt?', md: 'Peer (`from`/`to`) **und** Port müssen passen. Mehrere Regeln und Policies sind **ODER**.' },
          { title: '4 · Antwortpakete', md: 'Antworten auf erlaubte Verbindungen sind automatisch erlaubt.' },
        ] },
        { t: 'callout', kind: 'internal', title: 'Egress und DNS', md: 'Isolierst du **Egress** eines Pods, braucht er für Namensauflösung eine **Egress-Regel zu kube-dns (UDP/TCP 53)** – sonst scheitert `curl db-svc` mit „Could not resolve host“, obwohl die IP erreichbar wäre. (Mehr in 6.18.)' },
        { t: 'callout', kind: 'pitfall', title: 'Kein Fehler, keine Wirkung', md: 'Auf einem Cluster ohne durchsetzendes CNI (flannel, Standard bei Minikube/kind) meldet `kubectl create -f` brav **created** – und der Verkehr fließt weiter. Prüfe immer **die Wirkung** (`nc -zv`, `curl --max-time 2`) aus einem Pod.' },
        { t: 'callout', kind: 'source', title: 'Fehler und Veraltetes in der Quelle', md: '(1) Der Text nennt die Labels „`role: db` und `role: api`“, das **API-Pod-Beispiel trägt aber `name: api-pod`** – in der Policy muss das Label stehen, das der Pod wirklich hat (`kubectl get pods --show-labels`). (2) Die Liste der unterstützten Lösungen (Kube-router, Calico, Romana, Weave Net) ist **veraltet**: Romana und Weave Net sind eingestellt; **Cilium** fehlt. (3) „they can all **by** default reach each other“ ist ein Satzfehler. (4) Dass flannel/kindnet Policies nicht erzwingen, ist der Normalfall in Lern-Clustern – die Quelle erwähnt nur „no error“. (5) Netzwerkrichtung: maßgeblich ist der **Verbindungsaufbau**, nicht der Datenfluss.' },
      ],
    },
    {
      title: 'Praxis: Default Deny und gezielte Öffnungen', level: 'production',
      blocks: [
        { t: 'code', lang: 'bash', code: 'kubectl create -f network-policy.yaml\nkubectl get netpol -n prod\nkubectl describe netpol allow-ingress-to-db -n prod\nkubectl exec web -n prod -- nc -zv -w 2 db-svc 3306   # blockiert\nkubectl exec api -n prod -- nc -zv -w 2 db-svc 3306   # offen' },
        { t: 'callout', kind: 'best', title: 'Default Deny zuerst', md: 'Lege je Namespace eine Policy mit `podSelector: {}` und leerem `ingress` an (alles verboten) und öffne dann **gezielt** pro Anwendung. Das ist besser als „alles offen“ mit Ausnahmen. Teste jede Regel aus beiden Richtungen.' },
        { t: 'callout', kind: 'source', title: 'Vereinfachung im Simulator', md: 'Der Simulator wertet Policies für Pod-zu-Pod-Verkehr, Services (nach Weiterleitung auf den Pod-Port) und externe Hosts aus. Er kennt TCP/UDP, Ports, `endPort` und benannte Ports; SCTP, `kubectl port-forward`, NodePort/Ingress von außen und Policy-Ereignisse in CNI-Logs sind nicht modelliert.' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm144-c1', kind: 'classify', concepts: ['np.dir'],
      prompt: 'Der **web**-Pod ruft den **api**-Pod auf (Verbindungsaufbau von web nach api). Welche Regel ist nötig, **wenn beide isoliert sind**?',
      categories: ['Egress am web-Pod', 'Ingress am api-Pod', 'nicht nötig'],
      items: [
        { text: 'web darf nach api senden (ausgehend)', cat: 0, why: 'Der Sender braucht eine Egress-Erlaubnis.' },
        { text: 'api darf von web annehmen (eingehend)', cat: 1, why: 'Der Empfänger braucht eine Ingress-Erlaubnis.' },
        { text: 'api darf die Antwort an web zurücksenden', cat: 2, why: 'Antworten auf erlaubte Verbindungen sind automatisch erlaubt.' },
      ],
      hint: 'Maßgeblich ist, wer die Verbindung aufbaut.',
      explain: 'Ingress und Egress sind Richtungen aus Sicht des **Pods**, auf den die Policy zielt – Antworten brauchen keine eigene Regel.',
    },
    {
      id: 'm144-c2', kind: 'lab', concepts: ['np.default', 'np.select', 'np.rules'],
      prompt: '**Nur die API darf zur Datenbank.** Im Namespace `prod` laufen `web`, `api` und `db` (Service `db-svc:3306`). Teste zuerst, ob `web` die Datenbank erreicht (`kubectl exec web -n prod -- nc -zv -w 2 db-svc 3306`). Lege dann `network-policy.yaml` an und teste erneut – web blockiert, api erlaubt (`kubectl exec api -n prod -- nc …`).',
      seed: { nodes: NODES, namespaces: ['prod'], barePods: PODS, services: SVC, files: { 'network-policy.yaml': OBJ(NP) } },
      goals: [
        { text: 'Vorher getestet (web → db)', goal: { t: 'ran', re: '^kubectl exec web -n prod -- nc -zv -w 2 db-svc 3306' } },
        { text: 'Policy `allow-ingress-to-db` existiert', goal: { t: 'netpol', name: 'allow-ingress-to-db', ns: 'prod' } },
        { text: 'web erreicht die DB nicht mehr', goal: { t: 'net', from: 'web', fromNs: 'prod', to: 'db-svc', port: 3306, yes: false } },
        { text: 'api erreicht die DB', goal: { t: 'net', from: 'api', fromNs: 'prod', to: 'db-svc', port: 3306 } },
        { text: 'api im Test geprüft', goal: { t: 'ran', re: '^kubectl exec api -n prod -- nc -zv -w 2 db-svc 3306' } },
      ],
      solution: ['kubectl exec web -n prod -- nc -zv -w 2 db-svc 3306', 'kubectl create -f network-policy.yaml', 'kubectl exec web -n prod -- nc -zv -w 2 db-svc 3306', 'kubectl exec api -n prod -- nc -zv -w 2 db-svc 3306'],
      hint: 'Die Policy steht in `network-policy.yaml` (Namespace ist darin gesetzt). Teste vorher und nachher mit demselben `nc`-Befehl.',
      explain: 'Vorher: alle erreichen die DB („alle erlauben“). Nachher ist `db` isoliert: nur Pods mit `name: api-pod` dürfen auf Port 3306.',
    },
    {
      id: 'm144-c3', kind: 'lab', concepts: ['np.rules', 'np.select', 'np.default'],
      prompt: '**Default Deny, dann gezielt öffnen.** Wende `deny.yaml` an (alle Pods in `prod` isoliert, keine Ingress-Regeln) – `web → api-svc:80` schlägt fehl. Wende dann `allow-web-to-api.yaml` an: `web → api` muss gehen, `api → db-svc` bleibt gesperrt.',
      seed: { nodes: NODES, namespaces: ['prod'], barePods: PODS, services: SVC, files: { 'deny.yaml': OBJ(DENY), 'allow-web-to-api.yaml': OBJ(WEB2API) } },
      goals: [
        { text: 'Default-Deny-Policy aktiv', goal: { t: 'netpol', name: 'default-deny-ingress', ns: 'prod' } },
        { text: 'web → api im Test geprüft', goal: { t: 'ran', re: '^kubectl exec web -n prod -- nc -zv -w 2 api-svc 80' } },
        { text: 'web erreicht api', goal: { t: 'net', from: 'web', fromNs: 'prod', to: 'api-svc', port: 80 } },
        { text: 'api erreicht die DB nicht', goal: { t: 'net', from: 'api', fromNs: 'prod', to: 'db-svc', port: 3306, yes: false } },
      ],
      solution: ['kubectl create -f deny.yaml', 'kubectl exec web -n prod -- nc -zv -w 2 api-svc 80', 'kubectl create -f allow-web-to-api.yaml', 'kubectl exec web -n prod -- nc -zv -w 2 api-svc 80', 'kubectl exec api -n prod -- nc -zv -w 2 db-svc 3306'],
      hint: 'Beide Dateien liegen im Verzeichnis. Teste nach jeder Änderung mit `nc -zv -w 2`.',
      explain: 'Policies addieren sich: `deny` isoliert alles, `allow-web-to-api` öffnet genau eine Strecke. Alles andere (api → db) bleibt zu.',
    },
    {
      id: 'm144-c4', kind: 'terminal', concepts: ['np.select', 'np.rules'],
      prompt: 'Zeige Details der Policy `allow-ingress-to-db` im Namespace `prod` an.',
      accept: ['^kubectl describe (networkpolicy|netpol|networkpolicies) allow-ingress-to-db -n prod$', '^kubectl describe (networkpolicy|netpol) -n prod allow-ingress-to-db$'],
      example: 'kubectl describe networkpolicy allow-ingress-to-db -n prod',
      output: 'Name:         allow-ingress-to-db\nNamespace:    prod\nSpec:\n  PodSelector:     role=db\n  Allowing ingress traffic:\n    To Port: 3306/TCP\n    From:\n      PodSelector: name=api-pod\n  Not affecting egress traffic\n  Policy Types: Ingress',
      near: [{ re: 'get netpol', msg: '`get` listet nur; Details und Regeln zeigt `describe`.' }],
      hint: '`kubectl describe networkpolicy NAME -n NAMESPACE` (Kurzform `netpol`).',
      explain: '`describe` zeigt `PodSelector` (wer geschützt wird), die erlaubten Quellen und Ports und „Not affecting egress traffic“.',
    },
    {
      id: 'm144-c5', kind: 'yaml', concepts: ['np.select', 'np.dir', 'np.rules'],
      prompt: 'Die Datenbank (`role: db`) soll nur Verkehr der API auf **TCP 3306** annehmen. Finde die **drei** Fehler.',
      code: BADNP,
      bugs: [
        { line: 9, why: '`spec.podSelector` wählt die **geschützten** Pods – hier die DB (`role: db`), nicht die API.', fixes: ['      name: api-pod', '      role: db', '      role: api'], fix: 1 },
        { line: 11, why: 'Die Regel ist eine **Ingress**-Regel: `policyTypes` muss `Ingress` enthalten (mit `Egress` wäre nur ausgehender Verkehr isoliert, und ohne `egress:` verbietet er alles Ausgehende).', fixes: ['  - Egress', '  - Ingress', '  - Both'], fix: 1 },
        { line: 18, why: 'MySQL spricht **TCP**, nicht UDP.', fixes: ['    - protocol: UDP', '    - protocol: TCP', '    - protocol: HTTP'], fix: 1 },
      ],
      hint: 'Wer wird geschützt, welche Richtung, welches Protokoll?',
      explain: 'Schema: **podSelector** (Ziel) + **policyTypes** (Richtung) + **from** (Quelle) + **ports**.',
    },
  ],
  quiz: [
    {
      id: 'm144-q1', kind: 'choice', concepts: ['np.default', 'np.dir'],
      prompt: 'In einem Namespace gibt es **keine** NetworkPolicy. Was gilt?',
      options: [
        { text: 'Alle Pods erreichen alle anderen Pods (auch in anderen Namespaces).', why: '' },
        { text: 'Pods erreichen nur Pods im selben Namespace.', why: 'Namespaces sind keine Netzwerkgrenze.' },
        { text: 'Aller Verkehr ist verboten, bis eine Policy ihn erlaubt.', why: 'Das gilt erst, sobald eine Policy den Pod auswählt.' },
        { text: 'Nur eingehender Verkehr ist offen.', why: 'Ausgehender auch.' },
      ],
      correct: 0,
      hint: '„All Allow“.',
      explain: 'Kubernetes-Netzwerke sind standardmäßig flach – Isolation ist Opt-in durch Policies.',
    },
    {
      id: 'm144-q2', kind: 'diagnose', concepts: ['np.cni', 'np.select'],
      prompt: 'Die Policy `allow-ingress-to-db` wurde angelegt – trotzdem erreicht `web` die Datenbank.',
      scenario: 'Der Cluster ist ein lokales Lernsystem. `kubectl create -f network-policy.yaml` meldet `created`. `kubectl describe netpol` zeigt die richtigen Selektoren (`role=db`, `name=api-pod`). Pod-Labels sind korrekt.',
      needClues: 2,
      commands: [
        { label: 'kubectl describe netpol allow-ingress-to-db -n prod', re: '^kubectl describe netpol allow-ingress-to-db -n prod$', out: 'PodSelector: role=db\nAllowing ingress traffic: From PodSelector name=api-pod, To Port 3306/TCP', clue: true },
        { label: 'kubectl get pods --show-labels -n prod', re: '^kubectl get pods --show-labels -n prod$', out: 'db   role=db\napi  name=api-pod\nweb  role=web', clue: true },
        { label: 'kubectl get pods -n kube-system', re: '^kubectl get pods -n kube-system$', out: 'kube-flannel-ds-abc12   1/1 Running\n(kein calico-node, cilium oder kube-router)', clue: true },
        { label: 'kubectl get nodes', re: '^kubectl get nodes$', out: 'alle Ready' },
      ],
      question: 'Was ist die Ursache?',
      options: [
        { text: 'Das CNI-Plugin (flannel) setzt NetworkPolicies nicht durch – das Objekt wird ohne Fehler akzeptiert, aber ignoriert.', why: '' },
        { text: 'Das Label `role: db` darf nicht verwendet werden.', why: 'Die Selektoren stimmen.' },
        { text: 'Policies wirken erst nach einem Neustart der Pods.', why: 'Das gilt für Plugins, die sie erzwingen, nicht.' },
        { text: 'Der API-Server ist zu alt.', why: 'NetworkPolicy ist seit Kubernetes 1.7 stabil.' },
      ],
      correct: 0,
      hint: 'Wer setzt die Regeln durch?',
      explain: 'NetworkPolicies sind eine API; die Durchsetzung liegt beim Netzwerk-Plugin. Ersetze flannel durch Calico/Cilium (oder ergänze Calico im Policy-only-Modus).',
    },
    {
      id: 'm144-q3', kind: 'multi', concepts: ['np.dir', 'np.rules', 'np.cni', 'np.default'],
      prompt: 'Welche Aussagen zu NetworkPolicies sind richtig?',
      options: [
        { text: 'Policies erlauben nur; es gibt keine Verbotsregel.', correct: true, why: 'Verboten ist, was nicht erlaubt ist (für ausgewählte Pods).' },
        { text: 'Antwortpakete einer erlaubten Verbindung brauchen eine eigene Regel.', correct: false, why: 'Sie sind automatisch erlaubt.' },
        { text: 'Ohne `policyTypes` isoliert eine Policy standardmäßig die Ingress-Richtung.', correct: true, why: 'Egress nur, wenn `egress:` vorkommt oder angegeben ist.' },
        { text: 'Ein leerer `podSelector: {}` wählt alle Pods des Namespace.', correct: true, why: 'Daher die Default-Deny-Policy.' },
        { text: 'Der API-Server meldet einen Fehler, wenn das CNI Policies nicht unterstützt.', correct: false, why: 'Es gibt keinen Fehler – die Policy wirkt nur nicht.' },
      ],
      hint: 'Erlauben, Antworten, Standard-Richtung, Selektor, Plugin.',
      explain: 'Das Modell ist additiv und opt-in: Auswahl isoliert, Regeln öffnen, das Plugin setzt durch.',
    },
  ],
  reward: { xp: 640, credits: 200, item: 'Wall-Architekt', lore: 'Du ziehst Mauern aus Labels: unsichtbar, wirksam – solange jemand sie baut.' },
  summary: [
    'Ohne Policy: **alle Pods erreichen alle**. Eine Policy wählt Pods (`podSelector`), isoliert sie in einer Richtung (`policyTypes`) und **erlaubt** nur Genanntes; Regeln addieren sich.',
    '**Ingress** (eingehend zum Pod) und **Egress** (ausgehend); maßgeblich ist der Verbindungsaufbau, Antworten sind automatisch erlaubt.',
    '`ingress: - from: [...] ports: [{protocol: TCP, port: 3306}]`; `podSelector: {}` = alle Pods; leere Regelliste = alles verboten.',
    'Durchsetzung durch das **CNI** (Calico, Cilium, Kube-router); flannel/kindnet akzeptieren Policies **ohne Wirkung**.',
    'Quellkorrekturen: Label-Widerspruch `role: api` vs. `name: api-pod`, veraltete Plugin-Liste (Romana/Weave Net eingestellt, Cilium fehlt), fehlender Hinweis auf wirkungslose Policies.',
  ],
}
