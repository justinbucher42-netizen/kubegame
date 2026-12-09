import type { Mission } from '../../core/types'

const N = (cpu1: number, cpu2: number) => [{ name: 'cp-01', role: 'control-plane' as const }, { name: 'node01', cpu: cpu1, memory: '4Gi' }, { name: 'node02', cpu: cpu2, memory: '8Gi' }]
const BIG = 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: analytics\n  labels:\n    app: analytics\nspec:\n  containers:\n  - name: analytics\n    image: nginx\n    resources:\n      requests:\n        cpu: "6"\n        memory: 1Gi\n'
const WEB = 'apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: web\nspec:\n  replicas: 4\n  selector:\n    matchLabels:\n      app: web\n  template:\n    metadata:\n      labels:\n        app: web\n    spec:\n      containers:\n      - name: nginx\n        image: nginx\n        resources:\n          requests:\n            cpu: "1"\n            memory: 64Mi\n'
const QUOTA = 'apiVersion: v1\nkind: ResourceQuota\nmetadata:\n  name: team-quota\nspec:\n  hard:\n    requests.cpu: "1"\n    requests.memory: 1Gi\n'
const API = 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: api\n  labels:\n    app: api\nspec:\n  containers:\n  - name: api\n    image: nginx\n'
const LIMITS = 'apiVersion: v1\nkind: LimitRange\nmetadata:\n  name: defaults\nspec:\n  limits:\n  - type: Container\n    defaultRequest:\n      cpu: 200m\n      memory: 128Mi\n    default:\n      cpu: 500m\n      memory: 256Mi\n'

export const m61: Mission = {
  id: 'm-6-1', zoneId: 'z06', order: 1, title: 'Requests, Limits und Quotas: Platz im Dock', sourceId: '2.7', difficulty: 3, minutes: 30,
  alert: 'ORBITAL-WERFT · Die Lagerhalle läuft über: Ein Pod frisst den ganzen Node, ein anderer steckt in Pending, weil „kein Platz“ ist – und niemand weiß, wer wie viel braucht.',
  briefing: 'Der Scheduler plant mit **Requests**, nicht mit dem echten Verbrauch. **Limits** greifen erst zur Laufzeit: CPU wird gedrosselt, Speicher führt zum Kill. Dazu kommen **LimitRange** (Standardwerte und Grenzen pro Container) und **ResourceQuota** (Summen pro Namespace). Du lernst Einheiten, QoS-Klassen, die typischen Fehlerbilder – und wo die Quelle ungenau ist.',
  concepts: [
    { id: 'res.requests', title: 'Requests: Planungsgrundlage des Schedulers', skill: 'scheduling', summary: 'Ein Pod passt auf einen Node, wenn die Summe der **Requests** aller dort laufenden Pods plus sein eigener Request ≤ **allocatable** des Nodes ist. Der tatsächliche Verbrauch zählt nicht. Passt der Pod nirgends: Pending, Event `Insufficient cpu`/`Insufficient memory`.' },
    { id: 'res.units', title: 'Einheiten: Millicores, Mi vs. M', skill: 'configuration', summary: 'CPU: `1` = ein Kern/vCPU, `500m` = 0,5, kleinster Wert `1m`. Speicher: `Mi`/`Gi` (Zweierpotenzen) vs. `M`/`G` (Zehnerpotenzen), kilo = kleines `k`. Achtung: `128m` bei Speicher bedeutet 0,128 Byte – fast immer ein Tippfehler für `128Mi`.' },
    { id: 'res.limits', title: 'Limits: Throttling und OOM-Kill', skill: 'workloads', summary: 'Über dem CPU-Limit wird der Container **gedrosselt** (läuft langsamer). Über dem Speicher-Limit wird er **beendet** (`OOMKilled`, Exit-Code 137) und neu gestartet. Limits beeinflussen die Platzierung nicht – nur Requests. Limit ≥ Request ist Pflicht.' },
    { id: 'res.qos', title: 'Kombinationen und QoS-Klassen', skill: 'workloads', summary: 'Nur Limits → Requests = Limits (API-Default). Guaranteed: Request = Limit für CPU **und** Speicher in jedem Container. Burstable: irgendetwas gesetzt. BestEffort: nichts – bei Speicherdruck als Erste verdrängt. Ob CPU-Limits sinnvoll sind, ist umstritten (Throttling vs. Fairness).' },
    { id: 'res.limitrange', title: 'LimitRange: Defaults und Grenzen pro Container', skill: 'configuration', summary: 'Ein LimitRange liefert Standard-Requests (`defaultRequest`) und -Limits (`default`) sowie `min`/`max` pro Container im Namespace. Wirkt **nur auf neu erzeugte Pods**; Verstöße gegen min/max lehnt der API-Server ab (`Forbidden`).' },
    { id: 'res.quota', title: 'ResourceQuota: Summen pro Namespace', skill: 'configuration', summary: 'Eine ResourceQuota begrenzt die **Summe** von `requests.cpu`, `requests.memory`, `limits.*`, Pod-Anzahl u. a. je Namespace. Ist ein Ressourcentyp in der Quota gedeckelt, **muss** jeder Pod ihn angeben (sonst `must specify …`) – oft löst ein LimitRange das.' },
  ],
  theory: [
    {
      title: 'Requests: Wie der Scheduler rechnet', level: 'basics',
      blocks: [
        { t: 'callout', kind: 'why', title: 'Das Problem', md: 'Jeder Node hat endlich CPU und Speicher. Ohne Angaben weiß der Scheduler nicht, wie viel ein Pod braucht, und kann Nodes überbuchen. Mit **Requests** deklarierst du den Bedarf – der Scheduler rechnet damit wie mit Buchungen in einem Kalender.' },
        { t: 'code', lang: 'yaml', code: 'spec:\n  containers:\n  - name: app\n    image: nginx\n    resources:\n      requests:\n        cpu: "500m"      # 0,5 Kern\n        memory: 256Mi\n      limits:\n        cpu: "1"\n        memory: 512Mi' },
        { t: 'diagram', id: 'res-sim', caption: 'Verändere Requests, Limits und den tatsächlichen Bedarf. Links entscheidet der Scheduler (nur Requests), rechts die Laufzeit (Limits).' },
        { t: 'text', md: 'Ein Node bietet **allocatable** Ressourcen (Gesamtkapazität minus Reserven für System und kubelet). Der Scheduler summiert die **Requests** aller Pods auf dem Node. Passt der neue Pod nicht mehr hinein, wird der Node im Filter verworfen – und wenn kein Node bleibt, steht der Pod auf `Pending` mit `Insufficient cpu` bzw. `Insufficient memory`.' },
        { t: 'callout', kind: 'debug', title: 'Das siehst du', md: '`kubectl describe pod NAME` → `FailedScheduling … 0/3 nodes are available: 3 Insufficient cpu.` · `kubectl describe node NAME` → Abschnitt **Allocated resources** zeigt, wie viel von `allocatable` schon durch Requests gebucht ist (nicht, wie viel tatsächlich verbraucht wird – das zeigt `kubectl top`, falls der Metrics Server läuft).' },
      ],
    },
    {
      title: 'Einheiten – und was die Quelle ungenau sagt', level: 'basics',
      blocks: [
        { t: 'compare', head: ['Schreibweise', 'Bedeutung'], rows: [
          ['`cpu: "2"` · `cpu: 2`', '2 Kerne (vCPU/Hyperthread)'],
          ['`cpu: 500m` · `cpu: 0.5`', '0,5 Kern („500 Millicores“); kleinster Wert `1m`'],
          ['`memory: 128Mi`', '128 × 1024² Byte (Mebibyte)'],
          ['`memory: 128M`', '128 × 1000² Byte (Megabyte) – kleiner als 128Mi'],
          ['`memory: 1Gi` vs `1G`', '1.073.741.824 vs. 1.000.000.000 Byte'],
          ['`memory: 128m` ⚠', '**0,128 Byte** – fast immer ein Tippfehler'],
        ] },
        { t: 'callout', kind: 'source', title: 'Korrekturen zur Quelle', md: 'Die Quelle schreibt „1 Gi (Gigabyte)“ – richtig ist **Gibibyte** (1024³ Byte). Außerdem verwendet sie „1 K (Kilobyte)“: In Kubernetes ist das **Kilo-Suffix kleingeschrieben (`k`)**, ein großes `K` wird nicht akzeptiert; üblich sind ohnehin `Ki`, `Mi`, `Gi`.' },
        { t: 'callout', kind: 'pitfall', title: 'Requests ≤ Limits', md: 'Ein Limit **unter** dem Request ist ungültig – der API-Server lehnt das Manifest ab. Fehlen Requests, aber es gibt Limits, setzt Kubernetes den Request automatisch **gleich dem Limit** (so beschreibt es auch die Quelle).' },
      ],
    },
    {
      title: 'Limits: Throttling vs. OOM-Kill', level: 'advanced',
      blocks: [
        { t: 'compare', head: ['Ressource', 'Über dem Limit', 'Folge'], rows: [
          ['CPU (komprimierbar)', 'Container wird **gedrosselt** (CFS-Quota)', 'läuft langsamer, wird nicht beendet'],
          ['Speicher (nicht komprimierbar)', 'Kernel beendet den Prozess (**OOM-Kill**)', '`OOMKilled`, Exit-Code **137**, Neustart durch kubelet, bei Wiederholung `CrashLoopBackOff`'],
        ] },
        { t: 'code', lang: 'bash', code: 'kubectl describe pod NAME | grep -A4 "Last State"\n#   Last State:  Terminated\n#     Reason:    OOMKilled\n#     Exit Code: 137' },
        { t: 'text', md: 'Die **QoS-Klasse** entsteht aus den Angaben: **Guaranteed** (Request = Limit für CPU und Speicher in jedem Container), **Burstable** (mindestens ein Request oder Limit), **BestEffort** (gar nichts). Unter Speicherdruck wirft das kubelet zuerst BestEffort-, dann Burstable-Pods hinaus, Guaranteed zuletzt.' },
        { t: 'callout', kind: 'source', title: 'Die vier Fälle der Quelle', md: '(1) nichts gesetzt: ein Pod kann den Node leerfressen. (2) nur Limits: Requests = Limits. (3) Requests und Limits: garantierter Anteil, Obergrenze. (4) nur Requests: garantiert und darf mehr nehmen, wenn frei. Die Quelle nennt Fall 4 „ideal“ für CPU. **Das ist eine Meinung, kein Gesetz**: Viele Teams setzen CPU-Limits bewusst nicht (Throttling kann Latenz erhöhen), **Speicher-Limits** gelten dagegen als sinnvoll, weil Speicher nicht teilbar ist. In Multi-Tenant-Clustern (Quelle: Missbrauchsschutz) braucht man Limits bzw. Quotas.' },
      ],
    },
    {
      title: 'LimitRange und ResourceQuota', level: 'advanced',
      blocks: [
        { t: 'code', lang: 'yaml', code: 'apiVersion: v1\nkind: LimitRange\nmetadata:\n  name: defaults\nspec:\n  limits:\n  - type: Container\n    defaultRequest:      # Standard-Request\n      cpu: 200m\n    default:             # Standard-Limit\n      cpu: 500m\n    min:\n      cpu: 100m\n    max:\n      cpu: "1"' },
        { t: 'code', lang: 'yaml', code: 'apiVersion: v1\nkind: ResourceQuota\nmetadata:\n  name: team-quota\nspec:\n  hard:\n    requests.cpu: "4"\n    requests.memory: 4Gi\n    limits.cpu: "10"\n    limits.memory: 10Gi\n    pods: "20"' },
        { t: 'compare', head: ['', 'LimitRange', 'ResourceQuota'], rows: [
          ['Bezugsgröße', 'ein **Container**/Pod', 'die **Summe** im Namespace'],
          ['Zweck', 'Defaults + min/max', 'Obergrenze für Teams/Namespaces'],
          ['Wirkung', 'nur beim **Anlegen** neuer Pods', 'nur beim Anlegen/Skalieren (laufende Pods bleiben)'],
          ['Fehlerbild', '`maximum cpu usage per Container is 1, but limit is 2`', '`exceeded quota: …` / `must specify requests.cpu`'],
        ] },
        { t: 'callout', kind: 'pitfall', title: 'Quota ohne Defaults = Stolperfalle', md: 'Deckelt eine ResourceQuota `requests.cpu`, **muss** jeder Pod einen CPU-Request angeben – sonst wird er abgelehnt. Ein **LimitRange mit `defaultRequest`** liefert die Werte automatisch. Bei **Deployments** erscheint der Fehler nicht beim `apply`, sondern als Event `FailedCreate` am **ReplicaSet** – die Pods entstehen einfach nicht.' },
        { t: 'callout', kind: 'source', title: 'min und max', md: 'Die Quelle sagt „`max` bezieht sich auf das Limit, `min` auf den Request“. Das ist die Faustregel; genau genommen gilt `max` für Limits (und Requests), `min` für Requests (und Limits). Eine Änderung am LimitRange betrifft nur **neue** Pods, wie die Quelle zu Recht anmerkt.' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm61-c1', kind: 'lab', concepts: ['res.requests', 'res.units'],
      prompt: 'Der Pod `analytics` (`big.yml`) verlangt **6 CPU**, aber `node01` hat 2 und `node02` 4 Kerne. Lege ihn an und lies die Begründung (`kubectl describe pod analytics`). Setze den Request in der Datei auf **3** CPU (`sed -i`), lösche den Pod (Ressourcen sind bei laufenden Pods unveränderlich) und lege ihn neu an – er soll auf `node02` laufen.',
      seed: { nodes: N(2, 4), files: { 'big.yml': { text: BIG, kind: 'Pod' } } },
      goals: [
        { text: 'Du hast die Pending-Ursache gelesen', goal: { t: 'ran', re: '^kubectl describe pod analytics$' } },
        { text: '`analytics` fordert 3 CPU an', goal: { t: 'podRes', pod: 'analytics', cpu: 3000 } },
        { text: '`analytics` läuft auf `node02`', goal: { t: 'podOn', pod: 'analytics', node: 'node02' } },
      ],
      solution: ['kubectl apply -f big.yml', 'kubectl describe pod analytics', 'sed -i \'s/"6"/"3"/\' big.yml', 'kubectl delete pod analytics', 'kubectl apply -f big.yml', 'kubectl get pods -o wide'],
      hint: 'Die Meldung nennt `Insufficient cpu`. Der Wert in der Datei steht in Anführungszeichen: `"6"`.',
      explain: 'Kein Node kann 6 CPU **buchen** → `Insufficient cpu`. Mit 3 CPU passt der Pod auf `node02` (4 Kerne). Bei Pods sind die Ressourcen nicht änderbar – deshalb löschen und neu anlegen (bei Deployments ersetzt der Rollout die Pods).',
    },
    {
      id: 'm61-c2', kind: 'lab', concepts: ['res.requests', 'res.qos'],
      prompt: 'Das Deployment `web` (`web.yml`) fordert für **4 Replikas je 1 CPU** an – im Cluster sind aber nur 3 CPU frei (`node01`: 2, `node02`: 1). Wende die Datei an: Ein Pod bleibt Pending. Senke die Requests **imperativ** auf `500m` (`kubectl set resources`), sodass alle 4 Pods laufen.',
      seed: { nodes: N(2, 1), files: { 'web.yml': { text: WEB, kind: 'Deployment' } } },
      goals: [
        { text: 'Das Deployment wurde per `set resources` angepasst', goal: { t: 'ran', re: '^kubectl set resources (deployment|deploy)[/ ]web --requests=' } },
        { text: 'Alle 4 `web`-Pods laufen', goal: { t: 'pods', label: ['app', 'web'], n: 4 } },
      ],
      solution: ['kubectl apply -f web.yml', 'kubectl get pods', 'kubectl set resources deployment web --requests=cpu=500m', 'kubectl get pods'],
      hint: 'Syntax: `kubectl set resources deployment NAME --requests=cpu=500m`.',
      explain: '4 × 1 CPU > 3 freie CPU → ein Pod bleibt Pending. Mit 4 × 500m = 2 CPU passt alles. Hinweis: `set resources` ändert die Pod-Vorlage und löst – wie jede Vorlagenänderung – einen Rollout aus. Dauerhaft gehört der Wert ins Manifest (sonst überschreibt das nächste `apply` ihn wieder).',
    },
    {
      id: 'm61-c3', kind: 'lab', concepts: ['res.quota', 'res.limitrange'],
      prompt: 'Im Namespace gilt die Quota in `quota.yml` (`requests.cpu: 1`, `requests.memory: 1Gi`). Lege die Quota an und versuche dann den Pod `api` (`api.yml`, **ohne** Ressourcenangaben) – er wird abgelehnt. Behebe das, **ohne** `api.yml` zu ändern: Wende `limits.yml` (LimitRange mit Defaults) an und lege den Pod erneut an.',
      seed: { nodes: N(2, 4), files: { 'quota.yml': { text: QUOTA, kind: 'Object' }, 'api.yml': { text: API, kind: 'Pod' }, 'limits.yml': { text: LIMITS, kind: 'Object' } } },
      goals: [
        { text: 'ResourceQuota `team-quota` existiert', goal: { t: 'exists', kind: 'resourcequota', name: 'team-quota' } },
        { text: 'LimitRange `defaults` existiert', goal: { t: 'exists', kind: 'limitrange', name: 'defaults' } },
        { text: '`api` läuft mit Request 200m CPU', goal: { t: 'podRes', pod: 'api', cpu: 200 } },
      ],
      solution: ['kubectl apply -f quota.yml', 'kubectl apply -f api.yml', 'kubectl apply -f limits.yml', 'kubectl apply -f api.yml', 'kubectl describe quota team-quota'],
      hint: 'Fehlermeldung beachten: `must specify requests.cpu`. Der LimitRange setzt `defaultRequest`.',
      explain: 'Weil die Quota `requests.cpu` deckelt, muss jeder Pod einen Request haben. Der LimitRange ergänzt Standardwerte für **neu angelegte** Pods – so bleibt das Manifest unverändert.',
    },
    {
      id: 'm61-c4', kind: 'yaml', concepts: ['res.units', 'res.limits', 'res.requests'],
      prompt: 'Diese Ressourcendefinition wird abgelehnt. Finde die drei Fehler.',
      code: 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: pod-name\nspec:\n  containers:\n  - name: app\n    image: nginx\n    resources:\n      request:\n        memory: "4GB"\n        cpu: "2"\n      limits:\n        memory: "8Gi"\n        cpu: "1"',
      bugs: [
        { line: 10, why: 'Das Feld heißt `requests` (Plural).', fixes: ['      request:', '      requests:', '      required:'], fix: 1 },
        { line: 11, why: '`GB` ist kein gültiges Kubernetes-Suffix. Erlaubt sind `G`, `Gi`, `M`, `Mi`, `k`, `Ki` … – hier `4Gi`.', fixes: ['        memory: "4GB"', '        memory: "4Gi"', '        memory: "4g"'], fix: 1 },
        { line: 15, why: 'Das CPU-Limit (1) liegt unter dem Request (2) – ungültig. Limit muss ≥ Request sein.', fixes: ['        cpu: "1"', '        cpu: "4"', '        cpu: "0"'], fix: 1 },
      ],
      hint: 'Feldname, Einheit, Verhältnis Limit/Request.',
      explain: '`requests` (Plural), `4Gi` statt `4GB`, und ein Limit, das mindestens so groß ist wie der Request.',
    },
    {
      id: 'm61-c5', kind: 'classify', concepts: ['res.limits', 'res.requests', 'res.quota', 'res.limitrange'],
      prompt: 'Was passiert in welcher Situation? Ordne die Fehlerbilder zu.',
      categories: ['Pending (Scheduler)', 'Gedrosselt', 'OOMKilled / Neustart', 'Forbidden (API-Server)'],
      items: [
        { text: 'Pod fordert 8 CPU an, kein Node hat so viel frei', cat: 0, why: 'Der Scheduler findet keinen Node (`Insufficient cpu`).' },
        { text: 'Container nutzt 2 CPU bei einem Limit von 1 CPU', cat: 1, why: 'CPU lässt sich drosseln.' },
        { text: 'Container belegt 600Mi bei einem Limit von 512Mi', cat: 2, why: 'Speicher ist nicht komprimierbar → Kill, Exit-Code 137.' },
        { text: 'Pod-Limit 2 CPU, LimitRange-max 1 CPU', cat: 3, why: 'Der LimitRange wird beim Anlegen geprüft.' },
        { text: 'Pod ohne `requests.cpu` in einem Namespace mit CPU-Quota', cat: 3, why: '`must specify requests.cpu`.' },
        { text: 'Summe aller Requests im Namespace überschreitet die Quota', cat: 3, why: '`exceeded quota`.' },
      ],
      hint: 'Wer entscheidet? Scheduler (Requests), kubelet/Kernel (Limits) oder API-Server (Admission)?',
      explain: 'Scheduler → Pending; Laufzeit → Throttling/OOM-Kill; Admission (LimitRange/ResourceQuota) → `Forbidden` direkt beim Anlegen.',
    },
    {
      id: 'm61-c6', kind: 'terminal', concepts: ['res.requests', 'res.qos'],
      prompt: 'Setze für das Deployment `web` die Requests auf **250m CPU** und **64Mi Speicher** (imperativ, ein Befehl).',
      accept: ['^kubectl set resources (deployment|deploy)[/ ]web --requests=(cpu=250m,memory=64Mi|memory=64Mi,cpu=250m)$'],
      example: 'kubectl set resources deployment web --requests=cpu=250m,memory=64Mi',
      output: 'deployment.apps/web resource requirements updated',
      near: [{ re: '--limits', msg: 'Gefragt sind **Requests**, nicht Limits.' }, { re: 'memory=64M(\\s|$)', msg: '`64M` sind Megabyte – gemeint ist `64Mi`.' }],
      hint: '`kubectl set resources deployment NAME --requests=cpu=…,memory=…`',
      explain: '`set resources` ändert die Pod-Vorlage; es folgt ein Rollout. Für Dauerhaftes: Manifest anpassen.',
    },
    {
      id: 'm61-c7', kind: 'fill', concepts: ['res.units', 'res.qos'],
      prompt: 'Vervollständige.',
      template: '`500m` CPU sind {0} Kern. Ein Pod, bei dem Request und Limit für CPU **und** Speicher gleich sind, hat die QoS-Klasse {1}. Ohne jede Angabe lautet sie {2}.',
      blanks: [
        { options: ['0,5', '5', '0,05'], correct: 0, why: '1000m = 1 Kern.' },
        { options: ['Guaranteed', 'Burstable', 'BestEffort'], correct: 0, why: 'Request = Limit → Guaranteed.' },
        { options: ['BestEffort', 'Burstable', 'Guaranteed'], correct: 0, why: 'Nichts gesetzt → BestEffort.' },
      ],
      hint: 'Drei Klassen, geordnet nach Verlässlichkeit.',
      explain: '500m = 0,5 CPU; Guaranteed = Request = Limit; BestEffort = nichts gesetzt.',
    },
  ],
  quiz: [
    {
      id: 'm61-q1', kind: 'diagnose', concepts: ['res.limits', 'res.qos', 'res.units'],
      prompt: 'Der Pod `report` startet immer wieder neu. Finde die Ursache.',
      scenario: 'Die Anwendung läuft kurz und wird dann ohne eigene Fehlermeldung neu gestartet. `RESTARTS` steigt, der Status wechselt zu `CrashLoopBackOff`.',
      needClues: 2,
      commands: [
        { label: 'kubectl describe pod report', re: '^kubectl describe pods? report$', out: 'Containers:\n  report:\n    State:          Waiting (Reason: CrashLoopBackOff)\n    Last State:     Terminated\n      Reason:       OOMKilled\n      Exit Code:    137\n    Restart Count:  6\n    Limits:\n      memory:  128Mi\n    Requests:\n      memory:  128Mi', clue: true },
        { label: 'kubectl logs report --previous', re: '^kubectl logs report --previous$', out: 'Loading dataset (2.1 GiB) …\n(abgebrochen – keine Fehlermeldung der Anwendung)', clue: true },
        { label: 'kubectl get pods', re: '^kubectl get pods?$', out: 'NAME     READY   STATUS             RESTARTS   AGE\nreport   0/1     CrashLoopBackOff   6          9m' },
        { label: 'kubectl get nodes', re: '^kubectl get nodes?$', out: 'NAME     STATUS   ROLES    AGE\nnode01   Ready    <none>   9d' },
      ],
      question: 'Was ist die Ursache?',
      options: [
        { text: 'Der Container überschreitet sein Speicher-Limit (128Mi) und wird vom Kernel beendet (OOMKilled, Exit 137). Limit an den Bedarf anpassen oder den Verbrauch senken.', why: '' },
        { text: 'Das CPU-Limit drosselt den Pod, bis er abstürzt.', why: 'CPU-Throttling beendet keine Container.' },
        { text: 'Der Scheduler hat den Pod falsch platziert.', why: 'Der Pod läuft ja – er wird erst danach beendet.' },
        { text: 'Der Node hat zu wenig CPU frei.', why: 'Dann wäre der Pod Pending und nicht gestartet.' },
      ],
      correct: 0, hint: 'Suche in `Last State` nach Reason und Exit Code.', explain: '`OOMKilled` + Exit-Code 137 = Speicher-Limit überschritten. Die Anwendung lädt 2,1 GiB bei 128Mi Limit.',
    },
    {
      id: 'm61-q2', kind: 'choice', concepts: ['res.requests', 'res.limits'],
      prompt: 'Ein Node hat 4 CPU. Auf ihm laufen Pods mit Requests von insgesamt 3,5 CPU, die aber nur 0,5 CPU tatsächlich nutzen. Ein neuer Pod fordert 1 CPU an. Was passiert?',
      options: [
        { text: 'Er passt nicht auf diesen Node (3,5 + 1 > 4): Der Scheduler rechnet mit Requests, nicht mit dem echten Verbrauch.', why: '' },
        { text: 'Er wird platziert, weil der Node real fast leer ist.', why: 'Verbrauch wird beim Scheduling nicht betrachtet.' },
        { text: 'Er wird platziert und gedrosselt.', why: 'Throttling betrifft Limits zur Laufzeit.' },
        { text: 'Der Scheduler verdrängt die anderen Pods.', why: 'Das geschieht nur bei höherer Priorität (Preemption).' },
      ],
      correct: 0, hint: 'Womit rechnet der Scheduler?', explain: 'Requests sind „Buchungen“. Überbuchung per Request führt zu Pending, auch wenn der Node real leer ist – deshalb sollten Requests realistisch sein.',
    },
    {
      id: 'm61-q3', kind: 'multi', concepts: ['res.quota', 'res.limitrange', 'res.limits', 'res.units'],
      prompt: 'Welche Aussagen sind richtig?',
      options: [
        { text: 'Ein geänderter LimitRange wirkt nur auf neu erzeugte Pods.', correct: true, why: 'Laufende Pods bleiben unverändert.' },
        { text: '`memory: 128m` bedeutet 128 Mebibyte.', correct: false, why: 'Es sind 0,128 Byte; gemeint ist `128Mi`.' },
        { text: 'Deckelt eine Quota `requests.cpu`, muss jeder Pod einen CPU-Request angeben.', correct: true, why: 'Sonst `must specify requests.cpu`.' },
        { text: 'Ein CPU-Limit führt bei Überschreitung zum Beenden des Containers.', correct: false, why: 'CPU wird nur gedrosselt.' },
        { text: 'Setzt man nur Limits, übernimmt Kubernetes sie als Requests.', correct: true, why: 'API-Server-Defaulting.' },
      ],
      hint: 'Drei Aussagen stimmen.', explain: 'LimitRange nur für Neue, Quota verlangt Requests, nur Limits ⇒ Requests = Limits. `128m` ist ein Tippfehler, CPU-Überschreitung drosselt.',
    },
  ],
  reward: { xp: 220, credits: 70, item: 'Frachtwaage', lore: 'Jedes Dock weiß jetzt, wie viel es tragen kann – und jeder Frachter, wie viel er braucht. Doch manche Aufgaben brauchen auf **jedem** Dock einen Helfer: Zeit für die Wachroboter.' },
  summary: [
    'Scheduler rechnet mit **Requests** (Summe ≤ allocatable) – sonst `Pending: Insufficient cpu/memory`. Limits greifen zur Laufzeit: CPU → Throttling, Speicher → OOMKilled (137).',
    'Einheiten: `500m`, `Mi` vs `M`, `128m` ist ein Fallstrick; nur Limits ⇒ Requests = Limits; QoS: Guaranteed / Burstable / BestEffort.',
    'LimitRange: Defaults + min/max pro Container (nur neue Pods). ResourceQuota: Summen pro Namespace; deckelt sie Requests, braucht jeder Pod welche – Deployments zeigen `FailedCreate` am ReplicaSet.',
  ],
}
