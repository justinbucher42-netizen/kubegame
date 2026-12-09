import type { Mission } from '../../core/types'

/** components.yaml (stark gekürzt): metrics-server als Deployment in kube-system. */
const MS = (args: string) => `apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: metrics-server\n  namespace: kube-system\nspec:\n  replicas: 1\n  selector:\n    matchLabels:\n      app: metrics-server\n  template:\n    metadata:\n      labels:\n        app: metrics-server\n    spec:\n      containers:\n      - name: metrics-server\n        image: registry.k8s.io/metrics-server/metrics-server:v0.7.1\n        args:\n${args}`
const ARGS_PLAIN = '        - --cert-dir=/tmp\n        - --kubelet-preferred-address-types=InternalIP\n        - --metric-resolution=15s\n'
const MS_PRESET = { name: 'metrics-server', ns: 'kube-system', image: 'registry.k8s.io/metrics-server/metrics-server:v0.7.1', replicas: 1 }
const APPS = [{ name: 'web', image: 'nginx', replicas: 2 }, { name: 'batch-worker', image: 'busybox', replicas: 1 }, { name: 'cache', image: 'redis', replicas: 1 }]

export const m71: Mission = {
  id: 'm-7-1', zoneId: 'z07', order: 1, title: 'Cluster-Komponenten überwachen', sourceId: '3.1', difficulty: 2, minutes: 25,
  alert: 'SIGNAL-TURM · Die Anzeigen im Turm sind dunkel. Irgendwo im Netz frisst ein Prozess alle Rechenleistung – aber niemand sieht, welcher.',
  briefing: 'Du richtest die **Messgeräte** des Clusters ein. Containerwerte sammelt **cAdvisor** im **kubelet**, der **Metrics Server** holt sie bei allen Nodes ab und stellt sie als **Metrics API** bereit – `kubectl top` liest daraus. Du lernst, was dieser Weg kann (aktuelle Werte), was er **nicht** kann (Verlauf) und was typischerweise schiefgeht (**Metrics API not available**).',
  concepts: [
    { id: 'mon.why', title: 'Metrics Server vs. Monitoring-Lösung', skill: 'operations', summary: 'Der **Metrics Server** (Nachfolger des veralteten **Heapster**) liefert **aktuelle** CPU-/Speicherwerte, hält sie nur **im Speicher** und speichert keine Historie. Für Verläufe, Alarme und Dashboards braucht es ein Monitoring-System (Prometheus, Dynatrace …). Er dient vor allem `kubectl top` und der automatischen Skalierung.' },
    { id: 'mon.pipeline', title: 'Messweg: cAdvisor → kubelet → Metrics Server', skill: 'architecture', summary: '**cAdvisor** (im **kubelet** eingebettet) liest die Verbrauchswerte der Container (cgroups) und stellt sie über die kubelet-API bereit. Der **Metrics Server** fragt alle kubelets regelmäßig ab (Standard ca. 15 s), aggregiert und bietet sie als **Metrics API** `metrics.k8s.io` an – eingebunden per **APIService** im API-Server.' },
    { id: 'mon.install', title: 'Metrics Server installieren und prüfen', skill: 'operations', summary: 'Installation per Manifest (`kubectl apply -f …/components.yaml`), Helm oder – in minikube – `minikube addons enable metrics-server`. Prüfen: Deployment `metrics-server` in `kube-system` bereit (READY 1/1) und APIService `v1beta1.metrics.k8s.io` **Available**. In Testclustern fehlen oft gültige kubelet-Zertifikate (`--kubelet-insecure-tls` – **nie in Produktion**).' },
    { id: 'mon.top', title: 'kubectl top', skill: 'operations', summary: '`kubectl top node` zeigt CPU (Millicores, %) und Speicher (Working Set, %) je Node, `kubectl top pod` je Pod (`-A`, `--containers`, `--sort-by=cpu|memory`, `-l`). Es sind **tatsächliche aktuelle Verbrauchswerte** – nicht Requests oder Limits.' },
    { id: 'mon.limits', title: 'Grenzen und Fehlerbilder', skill: 'troubleshooting', summary: '`error: Metrics API not available` = kein Metrics Server, APIService nicht verfügbar oder Pod nicht bereit (z. B. kubelet-TLS). Kurz nach der Installation dauert es ein, zwei Minuten bis Werte da sind. Kein Verlauf, keine Alarme, keine Container-Details über Zeit.' },
  ],
  theory: [
    {
      title: 'Warum messen – und womit?', level: 'basics',
      blocks: [
        { t: 'callout', kind: 'why', title: 'Das Problem', md: 'Ohne Messwerte rätst du: Ein Pod ist langsam, ein Node „fühlt sich voll“ an – aber **welcher** Pod verbraucht wie viel? Kubernetes braucht diese Zahlen auch selbst: für **Autoscaling** und für fundierte Requests/Limits.' },
        { t: 'diagram', id: 'metrics-pipeline', caption: 'Schalte den Metrics Server ein und aus, lass die kubelet-Zertifikate scheitern – und beobachte, was `kubectl top` ausgibt.' },
        { t: 'text', md: 'Früher war **Heapster** die Standardlösung; sie wurde ab Kubernetes 1.11 als veraltet markiert und später eingestellt. Der **Metrics Server** ist die schlankere Nachfolgerin: Er hält nur den **letzten** Messwert je Pod und Node **im Arbeitsspeicher**.' },
        { t: 'compare', head: ['', 'Metrics Server', 'Monitoring-Lösung (Prometheus, Dynatrace …)'], rows: [
          ['Daten', 'aktueller Wert', 'Zeitreihen mit **Historie**'],
          ['Speicherung', 'nur im RAM, geht bei Neustart verloren', 'Datenbank auf Platte'],
          ['Zweck', '`kubectl top`, Autoscaling', 'Dashboards, Alarme, Kapazitätsplanung'],
          ['Installation', 'ein Deployment in `kube-system`', 'eigene Plattform / Agenten'],
        ] },
        { t: 'callout', kind: 'source', title: 'Einordnung der Quelle', md: 'Die Quelle sagt, es gebe „1 Metrics Server pro Cluster“. Das stimmt als Faustregel (ein Deployment, das alle Nodes abfragt). Für Hochverfügbarkeit bietet das Projekt zusätzlich ein Manifest mit **zwei Replikas** an. Dass er keine Historie speichert, stimmt – dafür ist er nicht gedacht.' },
      ],
    },
    {
      title: 'Der Messweg im Detail', level: 'basics',
      blocks: [
        { t: 'steps', steps: [
          { title: '① cAdvisor', md: 'Läuft **im kubelet** jedes Nodes. Liest aus den cgroups, wie viel CPU und Speicher jeder Container verbraucht.' },
          { title: '② kubelet-API', md: 'Das kubelet stellt die Werte unter einem Endpunkt (Port 10250, Pfad `/metrics/resource`) bereit.' },
          { title: '③ Metrics Server', md: 'Fragt **alle** kubelets in festem Takt ab, aggregiert und hält die letzten Werte im Speicher.' },
          { title: '④ Metrics API', md: 'Über einen **APIService** meldet sich der Metrics Server beim API-Server an: `metrics.k8s.io/v1beta1`. Clients (`kubectl top`, Autoscaler) sprechen den API-Server an – nicht den Metrics Server direkt.' },
        ] },
        { t: 'callout', kind: 'internal', title: 'Was „Speicher“ in `kubectl top` heißt', md: 'Angezeigt wird der **Working Set** (genutzter, nicht ohne Weiteres freigebbarer Speicher). Das ist die Größe, die auch für das Beenden per OOM-Kill zählt – nicht die Summe aller gecachten Seiten.' },
      ],
    },
    {
      title: 'Installieren, prüfen, abfragen', level: 'advanced',
      blocks: [
        { t: 'code', lang: 'bash', code: '# Installation per Manifest (offizielle Release-Datei des Projekts)\nkubectl apply -f https://github.com/kubernetes-sigs/metrics-server/releases/latest/download/components.yaml\n\n# minikube: fertiges Addon\nminikube addons enable metrics-server\n\n# Prüfen\nkubectl get deployment metrics-server -n kube-system\nkubectl get apiservice v1beta1.metrics.k8s.io\nkubectl get --raw "/apis/metrics.k8s.io/v1beta1/nodes"', caption: 'Installation und Gesundheitscheck' },
        { t: 'callout', kind: 'source', title: 'Fehler in der Quelle', md: 'Der Installationsbefehl in der Quelle ist **unlesbar** („`kubectl create of deplay/1.84/`“) – vermutlich ein beschädigter Link. Verlässlich ist das Manifest des Projekts (oben) oder das Addon der jeweiligen Plattform. Auch die Angabe „CPU **Memory** consumption“ meint CPU **und** Speicher.' },
        { t: 'code', lang: 'bash', code: 'kubectl top node\nkubectl top pod\nkubectl top pod -A --sort-by=cpu\nkubectl top pod --containers -l app=web\n# NAME        CPU(cores)   MEMORY(bytes)\n# web-7d9c    12m          34Mi', caption: 'Abfragen' },
        { t: 'callout', kind: 'pitfall', title: 'Typische Stolperfalle: kubelet-Zertifikate', md: 'In **minikube/kind/kubeadm-Testclustern** haben die kubelets oft Zertifikate **ohne IP-SANs** – der Metrics Server meldet dann `x509: cannot validate certificate …`, sein Pod bleibt `0/1`, `kubectl top` antwortet `Metrics API not available`. In Testumgebungen hilft das Argument `--kubelet-insecure-tls`. In Produktion die Zertifikate **richtig ausstellen** (z. B. kubelet-Serving-Zertifikate per CSR signieren), nicht die Prüfung abschalten.' },
        { t: 'callout', kind: 'debug', title: 'Wenn `kubectl top` nichts liefert', md: '1) `kubectl get deployment metrics-server -n kube-system` – existiert und bereit? 2) `kubectl get apiservice v1beta1.metrics.k8s.io` – **Available**? 3) `kubectl logs -n kube-system deploy/metrics-server` – Scrape-/TLS-Fehler? 4) Direkt nach der Installation ein bis zwei Minuten warten.' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm71-c1', kind: 'order', concepts: ['mon.pipeline', 'mon.top'],
      prompt: 'Bringe den Weg eines CPU-Messwerts bis zur Ausgabe von `kubectl top pod` in die richtige Reihenfolge.',
      items: ['Der Container verbraucht CPU (cgroup-Zähler im Node)', 'cAdvisor im kubelet liest die Werte aus', 'Das kubelet stellt sie über seine API bereit (`/metrics/resource`)', 'Der Metrics Server fragt alle kubelets ab und aggregiert im Speicher', 'Die Metrics API (`metrics.k8s.io`) liefert sie über den API-Server aus', '`kubectl top pod` zeigt den aktuellen Wert an'],
      hint: 'Von unten nach oben: Container → cAdvisor → kubelet → Metrics Server → API → kubectl.',
      explain: 'Clients sprechen immer mit dem **API-Server**; der leitet Anfragen an `metrics.k8s.io` per APIService an den Metrics Server weiter, der wiederum bei den kubelets sammelt.',
    },
    {
      id: 'm71-c2', kind: 'lab', concepts: ['mon.install', 'mon.top', 'mon.limits'],
      prompt: 'Im Cluster läuft `web`, aber `kubectl top pod` meldet einen Fehler. Probiere es aus, installiere den Metrics Server (`components.yaml`), prüfe, dass sein Pod in `kube-system` läuft, und frage dann Pods **und** Nodes ab.',
      seed: { deployments: APPS, files: { 'components.yaml': { text: MS(ARGS_PLAIN), kind: 'Deployment' } } },
      goals: [
        { text: 'Du hast den Fehler ohne Metrics Server gesehen', goal: { t: 'ran', re: '^kubectl top pods?$' } },
        { text: 'Metrics API ist verfügbar', goal: { t: 'metrics', ready: true } },
        { text: 'Du hast die Node-Werte abgefragt', goal: { t: 'ran', re: '^kubectl top nodes?$' } },
        { text: 'Du hast den Metrics-Server-Pod geprüft', goal: { t: 'ran', re: '^kubectl get pods? -n kube-system$' } },
      ],
      solution: ['kubectl top pod', 'kubectl apply -f components.yaml', 'kubectl get pods -n kube-system', 'kubectl top pod', 'kubectl top node'],
      hint: 'Erst den Fehler sehen, dann `kubectl apply -f components.yaml`, dann Pods in `kube-system` prüfen.',
      explain: 'Ohne Metrics Server gibt es keine Metrics API: `error: Metrics API not available`. Nach der Installation liefert `kubectl top` aktuelle Werte (im echten Cluster ggf. erst nach ein bis zwei Minuten).',
    },
    {
      id: 'm71-c3', kind: 'lab', concepts: ['mon.limits', 'mon.install', 'mon.pipeline'],
      prompt: 'Dieser Cluster ist ein **Testcluster**: Die kubelet-Zertifikate haben keine IP-SANs. Installiere den Metrics Server (`components.yaml`). Sein Pod bleibt `0/1` und `kubectl top` schlägt fehl. Lies das **Log** des Metrics-Server-Pods (`kubectl logs -n kube-system …`), ergänze das Argument `--kubelet-insecure-tls` (per `sed -i` – die Zeile `- --metric-resolution=15s` ist ein guter Anker) und wende die Datei erneut an.',
      seed: { strictKubeletTls: true, deployments: APPS, files: { 'components.yaml': { text: MS(ARGS_PLAIN), kind: 'Deployment' } } },
      goals: [
        { text: 'Du hast das Log des Metrics Servers gelesen', goal: { t: 'ran', re: '^kubectl logs -n kube-system metrics-server-' } },
        { text: 'Metrics API ist verfügbar', goal: { t: 'metrics', ready: true } },
        { text: '`kubectl top pod` liefert Werte', goal: { t: 'ran', re: '^kubectl top pods?$' } },
      ],
      solution: ['kubectl apply -f components.yaml', 'kubectl get pods -n kube-system', 'kubectl top pod', 'kubectl logs -n kube-system <pod:metrics-server>', "sed -i 's/- --metric-resolution=15s/- --metric-resolution=15s\\n        - --kubelet-insecure-tls/' components.yaml", 'kubectl apply -f components.yaml', 'kubectl top pod'],
      hint: 'Das Log nennt `x509: cannot validate certificate … doesn\'t contain any IP SANs`. Das Argument gehört in die `args`-Liste des Containers.',
      explain: 'Der Metrics Server kann die kubelets nicht abfragen, weil deren Zertifikate keine IP-SANs enthalten. `--kubelet-insecure-tls` schaltet die Prüfung ab – nur im Testcluster akzeptabel. In Produktion stellt man gültige kubelet-Zertifikate aus.',
    },
    {
      id: 'm71-c4', kind: 'lab', concepts: ['mon.top', 'mon.why'],
      prompt: 'Der Cluster ist träge. Der Metrics Server läuft bereits. Finde mit `kubectl top pod` (sortiert nach **CPU** und nach **Speicher**) heraus, welches Deployment die Ressourcen frisst, und **skaliere es auf 0 Replikas**. Rate nicht – lies die Werte.',
      seed: { deployments: [...APPS, MS_PRESET], usage: { 'batch-worker': { cpu: 880, mem: '640Mi' }, cache: { cpu: 14, mem: '210Mi' } } },
      goals: [
        { text: 'Du hast nach CPU sortiert', goal: { t: 'ran', re: '^kubectl top pods? --sort-by=cpu$' } },
        { text: 'Du hast nach Speicher sortiert', goal: { t: 'ran', re: '^kubectl top pods? --sort-by=memory$' } },
        { text: 'Der Verursacher läuft nicht mehr (Replikas 0)', goal: { t: 'deploy', name: 'batch-worker', replicas: 0 } },
        { text: 'Die übrigen Deployments laufen weiter', goal: { t: 'deploy', name: 'web', replicas: 2 } },
      ],
      solution: ['kubectl top pod --sort-by=cpu', 'kubectl top pod --sort-by=memory', 'kubectl scale deployment batch-worker --replicas=0', 'kubectl top pod'],
      hint: 'Die oberste Zeile der sortierten Ausgabe ist der Verursacher.',
      explain: '`--sort-by=cpu|memory` sortiert absteigend. `batch-worker` führt in beiden Rankings – er ist der Verursacher. Eine Skalierung auf 0 stoppt ihn, ohne das Deployment zu löschen.',
    },
    {
      id: 'm71-c5', kind: 'classify', concepts: ['mon.why', 'mon.top', 'mon.limits'],
      prompt: 'Woher bekommst du diese Information?',
      categories: ['`kubectl top` (Metrics Server)', 'Monitoring-System mit Historie', 'Weder noch (steht in der Spezifikation)'],
      items: [
        { text: 'CPU-Verbrauch eines Pods in diesem Moment', cat: 0, why: 'Aktueller Wert – genau dafür gibt es `kubectl top`.' },
        { text: 'CPU-Verlauf der letzten sieben Tage', cat: 1, why: 'Der Metrics Server hält nur den letzten Wert im Speicher.' },
        { text: 'Alarm, wenn der Speicher nachts um 3 Uhr stieg', cat: 1, why: 'Alarme und Zeitreihen sind Aufgabe eines Monitoring-Systems.' },
        { text: 'Speicherauslastung der Nodes in Prozent', cat: 0, why: '`kubectl top node` zeigt CPU% und MEMORY%.' },
        { text: 'Der konfigurierte Speicher-**Request** eines Pods', cat: 2, why: 'Requests stehen im Manifest/`describe pod` – nicht in den Messwerten.' },
        { text: 'Datenquelle für die automatische Skalierung (HPA)', cat: 0, why: 'Der Autoscaler liest die Metrics API.' },
      ],
      hint: 'Aktuell → Metrics Server; Verlauf/Alarm → Monitoring; Konfiguriertes → Spezifikation.',
      explain: '`kubectl top` zeigt Ist-Werte **jetzt**. Verläufe und Alarme braucht ein Monitoring-System. Requests/Limits sind Soll-Werte aus dem Manifest.',
    },
    {
      id: 'm71-c6', kind: 'yaml', concepts: ['mon.install', 'mon.limits'],
      prompt: 'Dieses Metrics-Server-Manifest wird abgelehnt bzw. verhält sich falsch. Finde die drei Fehler.',
      code: 'apiVersion: extensions/v1beta1\nkind: Deployment\nmetadata:\n  name: metrics-server\n  namespace: kube-system\nspec:\n  replicas: 1\n  selector:\n    matchLabels:\n      app: metrics-server\n  template:\n    metadata:\n      labels:\n        app: metrics-server\n    spec:\n      containers:\n      - name: metrics-server\n        image: registry.k8s.io/metrics-server/metrics-server:v0.7.1\n        args:\n        - --cert-dir=/tmp\n        - --metric-resolution=15\n        - kubelet-insecure-tls',
      bugs: [
        { line: 1, why: '`extensions/v1beta1` für Deployments wurde in Kubernetes 1.16 **entfernt**; richtig ist `apps/v1`.', fixes: ['apiVersion: extensions/v1beta1', 'apiVersion: apps/v1', 'apiVersion: v1'], fix: 1 },
        { line: 21, why: 'Dauer-Werte brauchen eine **Einheit**: `15s`. Ohne Einheit lässt sich der Wert nicht als Dauer lesen.', fixes: ['        - --metric-resolution=15', '        - --metric-resolution=15s', '        - --metric-resolution=fifteen'], fix: 1 },
        { line: 22, why: 'Argumente beginnen mit **zwei Bindestrichen**: `--kubelet-insecure-tls`.', fixes: ['        - kubelet-insecure-tls', '        - --kubelet-insecure-tls', '        - -kubelet-insecure-tls=true'], fix: 1 },
      ],
      hint: 'API-Version, Einheit der Dauer, Schreibweise des Flags.',
      explain: 'Veraltete API-Gruppen sind nach der Abkündigung wirklich **weg** (nicht nur verpönt). Go-Flags für Dauern erwarten Einheiten (`15s`). Flags müssen mit `--` angegeben werden.',
    },
    {
      id: 'm71-c7', kind: 'terminal', concepts: ['mon.top'],
      prompt: 'Zeige die CPU- und Speicherauslastung **aller Pods in allen Namespaces**, sortiert nach Speicher.',
      accept: ['^kubectl top pods? (-A|--all-namespaces) --sort-by=memory$', '^kubectl top pods? --sort-by=memory (-A|--all-namespaces)$'],
      example: 'kubectl top pod -A --sort-by=memory',
      output: 'NAMESPACE     NAME                       CPU(cores)   MEMORY(bytes)\ndefault       cache-6d8f9c-x2kq1         14m          210Mi\nkube-system   metrics-server-7b9c-p4fz   6m           24Mi\ndefault       web-7d9c-4kq2m             3m           9Mi',
      near: [{ re: '^kubectl top node', msg: 'Hier sind Pods gefragt, nicht Nodes.' }, { re: '^kubectl get pods', msg: '`get pods` zeigt keine Verbrauchswerte – dafür gibt es `top`.' }],
      hint: '`-A` für alle Namespaces, `--sort-by=memory`.',
      explain: '`-A` (`--all-namespaces`) und `--sort-by=cpu|memory` lassen sich kombinieren; die Spalte NAMESPACE erscheint automatisch.',
    },
  ],
  quiz: [
    {
      id: 'm71-q1', kind: 'diagnose', concepts: ['mon.limits', 'mon.install', 'mon.pipeline'],
      prompt: 'Nach der Installation des Metrics Servers antwortet `kubectl top node` mit `error: Metrics API not available`. Finde die Ursache.',
      scenario: 'Ein frisch aufgesetzter kubeadm-Testcluster. Der Metrics Server wurde mit dem Standardmanifest installiert.',
      needClues: 2,
      commands: [
        { label: 'kubectl get deployment metrics-server -n kube-system', re: '^kubectl get (deployment|deploy) metrics-server -n kube-system$', out: 'NAME             READY   UP-TO-DATE   AVAILABLE   AGE\nmetrics-server   0/1     1            0           6m', clue: true },
        { label: 'kubectl get apiservice v1beta1.metrics.k8s.io', re: '^kubectl get apiservices? v1beta1\\.metrics\\.k8s\\.io$', out: 'NAME                     SERVICE                      AVAILABLE                  AGE\nv1beta1.metrics.k8s.io   kube-system/metrics-server   False (MissingEndpoints)   6m', clue: true },
        { label: 'kubectl logs -n kube-system deploy/metrics-server', re: '^kubectl logs -n kube-system (deploy|deployment)/metrics-server$', out: 'E1209 10:02:11 scraper.go:140] "Failed to scrape node" err="Get \\"https://10.0.0.11:10250/metrics/resource\\": tls: failed to verify certificate: x509: cannot validate certificate for 10.0.0.11 because it doesn\'t contain any IP SANs" node="worker1"', clue: true },
        { label: 'kubectl get nodes', re: '^kubectl get nodes?$', out: 'NAME      STATUS   ROLES           AGE\ncontrol   Ready    control-plane   2d\nworker1   Ready    <none>          2d' },
      ],
      question: 'Was ist die Ursache, und was ist der richtige Umgang?',
      options: [
        { text: 'Der Metrics Server kann die kubelets wegen deren Zertifikaten (keine IP-SANs) nicht abfragen und wird nie bereit. Im Testcluster `--kubelet-insecure-tls`; in Produktion gültige kubelet-Zertifikate ausstellen.', why: '' },
        { text: 'Der Metrics Server wurde nicht installiert – `kubectl apply` fehlt.', why: 'Das Deployment existiert (READY 0/1); es wird nur nicht bereit.' },
        { text: 'Die Nodes sind NotReady, deshalb gibt es keine Werte.', why: 'Alle Nodes sind Ready.' },
        { text: 'Der API-Server ist ausgefallen.', why: 'Sonst würden auch `get`-Befehle scheitern.' },
      ],
      correct: 0, hint: 'Drei Befunde passen zusammen: Deployment 0/1, APIService False, Log mit x509.',
      explain: 'Kette: Zertifikat nicht prüfbar → Scrape scheitert → Pod nie bereit → kein Endpoint → APIService `MissingEndpoints` → `Metrics API not available`.',
    },
    {
      id: 'm71-q2', kind: 'choice', concepts: ['mon.why', 'mon.limits'],
      prompt: 'Ein Kollege will mit dem Metrics Server nachweisen, dass der Speicherverbrauch von `cache` seit dem Release vor drei Tagen gewachsen ist. Was stimmt?',
      options: [
        { text: 'Das geht nicht: Der Metrics Server hält nur den aktuellen Wert im Speicher – für Vergleiche über Tage braucht es ein Monitoring-System mit Zeitreihen.', why: '' },
        { text: '`kubectl top pod --since=3d` zeigt den Verlauf.', why: 'Diese Option gibt es nicht.' },
        { text: 'Der Verlauf steht in `kubectl describe pod`.', why: '`describe` zeigt Spezifikation und Events, keine Messreihen.' },
        { text: 'Nach einem Neustart des Metrics Servers sind die alten Werte vollständig wieder da.', why: 'Das Gegenteil: Neustart leert den Speicher.' },
      ],
      correct: 0, hint: 'Wo speichert der Metrics Server?',
      explain: 'Er ist ein reiner In-Memory-Dienst für den **aktuellen** Zustand (Autoscaling, `kubectl top`). Historie ist nicht sein Auftrag.',
    },
    {
      id: 'm71-q3', kind: 'multi', concepts: ['mon.pipeline', 'mon.top', 'mon.install', 'mon.why'],
      prompt: 'Welche Aussagen sind richtig?',
      options: [
        { text: 'cAdvisor ist Teil des kubelet und liefert die Container-Verbrauchswerte.', correct: true, why: 'Es ist im kubelet eingebettet.' },
        { text: '`kubectl top pod` zeigt die konfigurierten **Requests**.', correct: false, why: 'Es zeigt tatsächlichen Verbrauch.' },
        { text: 'Heapster ist die aktuelle Standardlösung, der Metrics Server ist veraltet.', correct: false, why: 'Umgekehrt: Heapster ist veraltet.' },
        { text: 'Der Metrics Server wird über einen APIService in den API-Server eingebunden (`metrics.k8s.io`).', correct: true, why: 'So sprechen Clients ihn über den API-Server an.' },
        { text: '`--kubelet-insecure-tls` ist für Produktivcluster die empfohlene Dauerlösung.', correct: false, why: 'Nur für Testumgebungen; produktiv gültige Zertifikate nutzen.' },
      ],
      hint: 'Drei Aussagen stimmen nicht.',
      explain: 'cAdvisor im kubelet → Metrics Server → APIService. Top zeigt Ist-Werte. Heapster ist abgelöst. Unsichere TLS-Einstellungen gehören nicht in Produktion.',
    },
  ],
  reward: { xp: 220, credits: 70, item: 'Messgerät-Kit', lore: 'Die Anzeigen im Turm leuchten wieder: Du siehst jetzt, wer die Leistung frisst. Doch Zahlen allein sagen nicht, **was** ein Prozess tut – dafür liest du als Nächstes seine Logs.' },
  summary: [
    '**Messweg:** Container → **cAdvisor** (im kubelet) → kubelet-API → **Metrics Server** → **Metrics API** (`metrics.k8s.io`, per APIService) → `kubectl top` / Autoscaler.',
    '**Metrics Server** = aktuelle Werte, nur im RAM, **keine Historie** (dafür Prometheus, Dynatrace …). Nachfolger des veralteten Heapster.',
    '`kubectl top node|pod` (`-A`, `--sort-by=cpu|memory`, `--containers`): Ist-Verbrauch, Speicher = Working Set.',
    '`Metrics API not available` → Deployment/APIService/Logs prüfen; im Testcluster oft kubelet-TLS (`--kubelet-insecure-tls`, nie in Produktion).',
  ],
}
