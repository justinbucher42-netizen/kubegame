import type { Mission } from '../../core/types'

const EVENT_POD = 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: event-simulation-pod\n  labels:\n    app: event-simulation\nspec:\n  containers:\n  - name: event-simulation\n    image: testing/event-simulation\n  - name: image-processor\n    image: test-image-processor\n'
const EVENT_POD1 = 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: event-simulation-pod\nspec:\n  containers:\n  - name: event-simulation\n    image: testing/event-simulation\n'

export const m72: Mission = {
  id: 'm-7-2', zoneId: 'z07', order: 2, title: 'Anwendungs-Logs lesen', sourceId: '3.2', difficulty: 1, minutes: 25,
  alert: 'SIGNAL-TURM · Ein Frachter funkt Störungen – aber nur der Container selbst weiß, was er gesagt hat. Du musst das Funkprotokoll abrufen.',
  briefing: 'Jede Anwendung schreibt ihre Meldungen nach **stdout/stderr**. Kubernetes legt sie auf dem Node ab, und `kubectl logs` holt sie zurück. Du lernst **Container wählen** (`-c`), **Abstürze untersuchen** (`--previous`), **Logs eingrenzen** (`--tail`, `-l`) – und erkennst, wo `kubectl logs` endet und **Cluster-Logging** beginnen muss.',
  concepts: [
    { id: 'log.basics', title: 'Container-Logs mit kubectl logs', skill: 'troubleshooting', summary: 'Container schreiben nach **stdout/stderr**; die Runtime speichert das auf dem Node, das kubelet liefert es aus. `kubectl logs POD` zeigt es, `-f` folgt live. Das Prinzip entspricht `docker logs`, nur über die Kubernetes-API.' },
    { id: 'log.multi', title: 'Pods mit mehreren Containern', skill: 'workloads', summary: 'Mit mehreren Containern wählt man mit `-c NAME` (Name aus `containers[].name`, **nicht** der Image-Name). Aktuelle kubectl-Versionen nehmen ohne `-c` den **ersten** Container („Defaulted container“); ältere brechen mit einer Fehlermeldung ab. `--all-containers` zeigt alle.' },
    { id: 'log.flags', title: 'Nützliche Flags', skill: 'operations', summary: '`-f` (folgen), `--tail=N`, `--since=5m`, `--timestamps`, `-l app=x` (mehrere Pods per Label), `deploy/NAME` (ein Pod des Deployments), `--prefix`, `--previous`/`-p` (vorheriger, abgestürzter Container).' },
    { id: 'log.debug', title: 'Fehlersuche nach Reihenfolge', skill: 'troubleshooting', summary: 'Erst `get pods` (Status), dann `describe pod` (Events), dann `logs`. Bei **CrashLoopBackOff** ist `logs --previous` der Schlüssel; bei **ImagePullBackOff/Pending** gibt es (noch) keine Logs – die Antwort steht in den **Events**. Init-Container haben eigene Logs (`-c <init-name>`).' },
    { id: 'log.limits', title: 'Grenzen von kubectl logs', skill: 'operations', summary: 'Logs liegen als Dateien auf dem Node: Das kubelet **rotiert** sie (Standard 10 Mi, 5 Dateien), mit dem Pod **verschwinden** sie, Anwendungen, die nur in **Dateien** schreiben, erscheinen gar nicht (→ Sidecar, das die Datei nach stdout kopiert). Dauerhaftes Logging braucht ein **Cluster-Logging** (z. B. DaemonSet mit Fluent Bit → Loki/Elasticsearch).' },
  ],
  theory: [
    {
      title: 'Vom Container zum Terminal', level: 'basics',
      blocks: [
        { t: 'callout', kind: 'why', title: 'Das Problem', md: 'Der Container läuft irgendwo auf irgendeinem Node – du kannst nicht „mal eben“ in eine Logdatei schauen. Kubernetes liefert die Ausgabe über die **API** an dein Terminal.' },
        { t: 'diagram', id: 'log-paths', caption: 'Wechsle zwischen einem und zwei Containern und probiere die Flags aus – achte auf Fehlermeldungen.' },
        { t: 'text', md: 'Wie bei Docker gilt: Was eine Anwendung auf **stdout/stderr** schreibt, wird protokolliert. Der Docker-Befehl der Quelle (`docker logs -f ecf`) entspricht auf Kubernetes `kubectl logs -f POD`. `-f` („follow“) hält die Verbindung offen und zeigt neue Zeilen live.' },
        { t: 'code', lang: 'yaml', code: 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: event-simulation-pod\nspec:\n  containers:\n  - name: event-simulation\n    image: testing/event-simulation', caption: 'Pod mit einem Container (aus der Quelle)' },
        { t: 'code', lang: 'bash', code: 'kubectl create -f event-simulation.yaml     # (oder apply -f)\nkubectl logs -f event-simulation-pod', caption: 'Live-Logs' },
      ],
    },
    {
      title: 'Mehrere Container im Pod', level: 'basics',
      blocks: [
        { t: 'code', lang: 'yaml', code: 'spec:\n  containers:\n  - name: event-simulation\n    image: testing/event-simulation\n  - name: image-processor\n    image: test-image-processor', caption: 'Zwei Container im selben Pod' },
        { t: 'callout', kind: 'source', title: 'Fehler in der Quelle', md: 'Die Quelle sagt, man müsse bei mehreren Containern „den Namen des **Pods**“ angeben, sonst schlage der Befehl fehl, und zeigt `kubectl logs -f test-image-processor`. Das ist in mehrfacher Hinsicht verwechselt: **(1)** Der Pod-Name steht immer im Befehl. Gesucht ist der **Containername** – per `-c`. **(2)** `test-image-processor` ist der **Image**-Name, nicht der Containername (`image-processor`). **(3)** Ein Befehl `kubectl logs test-image-processor` sucht einen **Pod** dieses Namens und meldet `pods "test-image-processor" not found`. **(4)** Ob ohne `-c` ein Fehler kommt, hängt von der kubectl-Version ab: Ältere brechen ab, aktuelle nehmen den ersten Container („Defaulted container …“) – verlass dich nicht darauf.' },
        { t: 'code', lang: 'bash', code: 'kubectl logs event-simulation-pod -c image-processor\nkubectl logs event-simulation-pod --all-containers --prefix\nkubectl logs -f event-simulation-pod -c event-simulation', caption: 'Richtig: Container mit -c wählen' },
        { t: 'callout', kind: 'best', title: 'Standardcontainer festlegen', md: 'Mit der Annotation `kubectl.kubernetes.io/default-container: image-processor` am Pod bestimmst du, welchen Container `kubectl logs`/`exec` ohne `-c` wählen.' },
      ],
    },
    {
      title: 'Flags und Fehlersuche', level: 'advanced',
      blocks: [
        { t: 'compare', head: ['Situation', 'Befehl'], rows: [
          ['Live mitlesen', '`kubectl logs -f POD`'],
          ['Nur die letzten Zeilen / letzten Minuten', '`--tail=50` · `--since=10m`'],
          ['Container gestürzt und neu gestartet', '`--previous` (kurz `-p`)'],
          ['Alle Pods einer App', '`-l app=web` (max. 5 parallele Streams bei `-f`)'],
          ['Irgendein Pod eines Deployments', '`kubectl logs deploy/web`'],
          ['Mit Zeitstempel / Pod-Präfix', '`--timestamps` · `--prefix`'],
        ] },
        { t: 'steps', title: 'Fehlersuche nach Reihenfolge', steps: [
          { title: '① Status', md: '`kubectl get pods` – `CrashLoopBackOff`, `ImagePullBackOff`, `Pending`, `0/1 Running`?' },
          { title: '② Events', md: '`kubectl describe pod POD` – warum nicht gestartet (Image, Scheduling, Probes)?' },
          { title: '③ Logs', md: '`kubectl logs POD [-c NAME]` – was sagt die Anwendung?' },
          { title: '④ Vorheriger Lauf', md: 'Bei Abstürzen `kubectl logs POD --previous` – der aktuelle Container ist oft gerade erst neu gestartet und noch still.' },
        ] },
        { t: 'callout', kind: 'pitfall', title: 'Keine Logs bei ImagePullBackOff', md: 'Ein Container, der nie gestartet ist, hat keine Logs: `container … is waiting to start: trying and failing to pull image`. Die Ursache steht in den **Events** (`describe pod`), nicht in den Logs.' },
      ],
    },
    {
      title: 'Wo kubectl logs endet', level: 'production',
      blocks: [
        { t: 'text', md: 'Logs sind **Dateien auf dem Node** (unter `/var/log/pods`). Das hat Folgen: Das kubelet **rotiert** sie (Standard `containerLogMaxSize` 10 Mi, `containerLogMaxFiles` 5), beim Löschen des Pods **verschwinden** sie, beim Ausfall des Nodes sind sie nicht erreichbar, und gesucht wird nur der **letzte** Neustart (`--previous`).' },
        { t: 'callout', kind: 'best', title: 'Cluster-Logging', md: 'Für Produktion sammelt ein **Log-Agent als DaemonSet** (z. B. Fluent Bit – siehe Sektor 06) die Dateien jedes Nodes und schickt sie an ein zentrales System (Loki, Elasticsearch …). So bleiben Logs nach dem Löschen eines Pods erhalten und sind durchsuchbar.' },
        { t: 'code', lang: 'yaml', code: 'spec:\n  containers:\n  - name: app\n    image: legacy/app            # schreibt nur nach /var/log/app.log\n    volumeMounts:\n    - name: logs\n      mountPath: /var/log\n  - name: log-sidecar\n    image: busybox\n    command: ["sh", "-c", "tail -n+1 -F /var/log/app.log"]   # kopiert nach stdout\n    volumeMounts:\n    - name: logs\n      mountPath: /var/log\n  volumes:\n  - name: logs\n    emptyDir: {}', caption: 'Sidecar-Muster: Datei-Logs sichtbar machen' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm72-c1', kind: 'terminal', concepts: ['log.basics', 'log.flags'],
      prompt: 'Folge den Logs des Pods `event-simulation-pod` **live**.',
      accept: ['^kubectl logs (-f|--follow) event-simulation-pod$', '^kubectl logs event-simulation-pod (-f|--follow)$'],
      example: 'kubectl logs -f event-simulation-pod',
      output: 'INFO  event received id=1001 type=click user=u-17\nINFO  event received id=1002 type=view  user=u-04\nWARN  slow consumer, queue=12\n… (Live-Ausgabe, Abbruch mit Strg+C)',
      near: [{ re: '^kubectl logs event-simulation-pod$', msg: 'Das zeigt den aktuellen Stand und beendet sich – für Live-Mitlesen fehlt `-f`.' }, { re: '^docker logs', msg: 'Im Cluster gibt es dafür `kubectl logs`, nicht `docker logs`.' }],
      hint: '`-f` = follow.',
      explain: '`kubectl logs -f POD` entspricht `docker logs -f CONTAINER`, geht aber über die Kubernetes-API.',
    },
    {
      id: 'm72-c2', kind: 'lab', concepts: ['log.multi', 'log.basics'],
      prompt: 'Der Pod `event-simulation-pod` hat **zwei Container** (`event-simulation`, `image-processor`). Lege ihn an (`event.yml`). Probiere zuerst den Befehl der **Quelle** (`kubectl logs -f test-image-processor`) und lies die Fehlermeldung. Hole dann das Log **nur des Containers `image-processor`**.',
      seed: { files: { 'event.yml': { text: EVENT_POD, kind: 'Pod' } } },
      goals: [
        { text: 'Du hast den Quell-Befehl ausprobiert', goal: { t: 'ran', re: '^kubectl logs -f test-image-processor$' } },
        { text: 'Du hast das Log des Containers `image-processor` abgerufen', goal: { t: 'ran', re: '^kubectl logs event-simulation-pod -c image-processor$' } },
        { text: 'Der Pod läuft', goal: { t: 'pods', label: ['app', 'event-simulation'], n: 1 } },
      ],
      solution: ['kubectl apply -f event.yml', 'kubectl logs -f test-image-processor', 'kubectl logs event-simulation-pod', 'kubectl logs event-simulation-pod -c image-processor'],
      hint: 'Der Container wird mit `-c` gewählt, der Pod-Name steht im Befehl.',
      explain: '`test-image-processor` ist ein Image-Name; `kubectl logs` sucht einen **Pod** dieses Namens (`not found`). Richtig: `kubectl logs POD -c CONTAINER`.',
    },
    {
      id: 'm72-c3', kind: 'lab', concepts: ['log.debug', 'log.flags', 'log.basics'],
      prompt: 'Nach dem Release **2.0** startet `api` im Kreis (CrashLoopBackOff). Finde mit den Logs des **vorherigen** Containers die Ursache (`kubectl logs <pod> --previous`) und stelle den Dienst wieder her, indem du das Image von `api` auf `shop/api:1.9` zurücksetzt. Zwei Pods müssen wieder laufen.',
      seed: {
        deployments: [{ name: 'api', image: 'shop/api:2.0-crash', replicas: 2, labels: { app: 'api' } }],
        logs: { 'api': 'FATAL: migration v7 failed: column "currency" does not exist\n(Release 2.0 erwartet ein neueres Datenbankschema)\nexit code 1', 'api:previous': 'FATAL: migration v7 failed: column "currency" does not exist\n(Release 2.0 erwartet ein neueres Datenbankschema)\nexit code 1' },
      },
      goals: [
        { text: 'Du hast den Status geprüft', goal: { t: 'ran', re: '^kubectl get pods?$' } },
        { text: 'Du hast die Logs des vorherigen Laufs gelesen', goal: { t: 'ran', re: '^kubectl logs \\S+ (--previous|-p)$' } },
        { text: '`api` nutzt wieder `shop/api:1.9`', goal: { t: 'deploy', name: 'api', image: 'shop/api:1.9' } },
        { text: 'Zwei `api`-Pods laufen', goal: { t: 'pods', label: ['app', 'api'], n: 2 } },
      ],
      solution: ['kubectl get pods', 'kubectl logs <pod:api> --previous', 'kubectl set image deployment/api api=shop/api:1.9', 'kubectl get pods'],
      hint: 'Bei CrashLoopBackOff zeigt `--previous` den letzten abgestürzten Lauf. Der Containername von `api` ist `api`.',
      explain: 'Das Log nennt die Ursache: Das Release braucht ein neueres Datenbankschema. Als Sofortmaßnahme setzt du das Image zurück (im nächsten Sektor lernst du `rollout undo`). Dauerhaft: Migration **vor** dem Release ausführen.',
    },
    {
      id: 'm72-c4', kind: 'classify', concepts: ['log.debug', 'log.multi', 'log.flags'],
      prompt: 'Welches Werkzeug passt zur Situation?',
      categories: ['`kubectl logs POD`', '`kubectl logs POD -c NAME`', '`kubectl logs POD --previous`', '`kubectl describe pod` / Events'],
      items: [
        { text: 'Pod mit einem Container meldet Fehler im laufenden Betrieb', cat: 0, why: 'Ein Container, ein Log – kein `-c` nötig.' },
        { text: 'Pod mit Sidecar: Du willst den **Haupt**container prüfen', cat: 1, why: 'Mehrere Container: gezielt mit `-c` wählen.' },
        { text: 'Container ist abgestürzt und wurde neu gestartet', cat: 2, why: '`--previous` zeigt den vorherigen Lauf; der aktuelle ist oft noch still.' },
        { text: 'Status `ImagePullBackOff`: Image wird nicht gefunden', cat: 3, why: 'Der Container ist nie gestartet – die Ursache steht in den Events.' },
        { text: 'Pod bleibt `Pending`', cat: 3, why: 'Noch kein Container: Scheduling-Gründe stehen in den Events.' },
        { text: 'Init-Container ist fehlgeschlagen', cat: 1, why: 'Init-Container sind Container mit eigenem Namen: `-c <init-name>`.' },
      ],
      hint: 'Gibt es überhaupt schon einen laufenden/gelaufenen Container?',
      explain: 'Ohne gestarteten Container gibt es keine Logs – dann sind Events der Weg. Bei mehreren Containern wählt man mit `-c`, bei Abstürzen hilft `--previous`.',
    },
    {
      id: 'm72-c5', kind: 'yaml', concepts: ['log.limits', 'log.multi'],
      prompt: 'Dieser Pod soll eine Datei-Logging-Anwendung per Sidecar sichtbar machen, wird aber abgelehnt. Finde die drei Fehler.',
      code: 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: legacy\nspec:\n  containers:\n  - name: app\n    image: legacy/app\n    volumeMounts:\n    - name: logs\n      mountPath: /var/log\n  - name: app\n    image: busybox\n    command: tail -n+1 -F /var/log/app.log\n    volumeMounts:\n    - name: logs\n      mountPath: /var/log\n  volumes:\n  - name: log\n    emptyDir: {}',
      bugs: [
        { line: 12, why: 'Containernamen müssen **eindeutig** sein (`Duplicate value: "app"`); außerdem braucht `-c` einen eindeutigen Namen.', fixes: ['  - name: app', '  - name: log-sidecar', '  - name: legacy'], fix: 1 },
        { line: 14, why: '`command` ist eine **Liste**, kein String: `["sh", "-c", "tail …"]`.', fixes: ['    command: tail -n+1 -F /var/log/app.log', '    command: ["sh", "-c", "tail -n+1 -F /var/log/app.log"]', '    command: "tail"'], fix: 1 },
        { line: 19, why: 'Die Mounts verweisen auf das Volume `logs`, das Volume heißt aber `log` – dann meldet der API-Server `volumeMounts[0].name: Not found: "logs"`.', fixes: ['  - name: log', '  - name: logs', '  - name: emptyDir'], fix: 1 },
      ],
      hint: 'Namen, Typ von `command`, Name des Volumes.',
      explain: 'Eindeutige Containernamen, `command` als Liste, und ein Volume, dessen Name zu den Mounts passt (`emptyDir` als gemeinsame Ablage) – dann kann das Sidecar die Datei nach stdout kopieren und `kubectl logs -c log-sidecar` sie zeigen.',
    },
    {
      id: 'm72-c6', kind: 'fill', concepts: ['log.multi', 'log.flags'],
      prompt: 'Vervollständige die Befehle.',
      template: 'Log eines bestimmten Containers: `kubectl logs POD {0} NAME` · Abgestürzter Lauf: `kubectl logs POD {1}` · Letzte 20 Zeilen: `kubectl logs POD {2}` · Alle Pods mit Label: `kubectl logs {3} app=web`',
      blanks: [
        { options: ['-c', '-n', '-p'], correct: 0, why: '`-c` (`--container`) wählt den Container.' },
        { options: ['--previous', '--before', '--last'], correct: 0, why: '`--previous` (kurz `-p`) zeigt den vorherigen Lauf.' },
        { options: ['--tail=20', '--limit=20', '--head=20'], correct: 0, why: '`--tail=N` begrenzt auf die letzten N Zeilen.' },
        { options: ['-l', '-L', '--filter'], correct: 0, why: '`-l` (Label-Selektor).' },
      ],
      hint: 'Merke: -c Container, --previous, --tail, -l Label.',
      explain: 'Diese vier Flags decken den Alltag ab. `-n` wäre der Namespace, `-p` ist die Kurzform von `--previous`, nicht von Container.',
    },
    {
      id: 'm72-c7', kind: 'lab', concepts: ['log.limits', 'log.multi', 'log.flags'],
      prompt: 'Zwei Container, zwei Logs: Lies im Pod `event-simulation-pod` mit **einem** Befehl die Logs **beider** Container, jede Zeile mit ihrem Pod-/Containernamen als Präfix (`--all-containers --prefix`). Beschränke danach das Log des Containers `event-simulation` auf die **letzte Zeile**.',
      seed: { files: { 'event.yml': { text: EVENT_POD, kind: 'Pod' } } },
      goals: [
        { text: 'Beide Container mit Präfix gelesen', goal: { t: 'ran', re: '^kubectl logs event-simulation-pod (--all-containers --prefix|--prefix --all-containers)$' } },
        { text: 'Letzte Zeile des Containers `event-simulation`', goal: { t: 'ran', re: '^kubectl logs event-simulation-pod -c event-simulation --tail=1$' } },
        { text: 'Der Pod läuft', goal: { t: 'pods', label: ['app', 'event-simulation'], n: 1 } },
      ],
      solution: ['kubectl apply -f event.yml', 'kubectl logs event-simulation-pod --all-containers --prefix', 'kubectl logs event-simulation-pod -c event-simulation --tail=1'],
      hint: '`--prefix` stellt `[pod/NAME/CONTAINER]` voran.',
      explain: '`--all-containers` liest alle Container nacheinander; `--prefix` macht die Herkunft sichtbar; `--tail=1` begrenzt jeweils auf die letzte Zeile.',
    },
  ],
  quiz: [
    {
      id: 'm72-q1', kind: 'diagnose', concepts: ['log.debug', 'log.flags', 'log.limits'],
      prompt: 'Der Pod `checkout-7d9c` zeigt `CrashLoopBackOff`. `kubectl logs checkout-7d9c` liefert fast nichts. Was ist die Ursache?',
      scenario: 'Die App startet, bricht nach einer Sekunde ab und wird neu gestartet. Du arbeitest dich per Befehlen vor.',
      needClues: 2,
      commands: [
        { label: 'kubectl get pods', re: '^kubectl get pods?$', out: 'NAME            READY   STATUS             RESTARTS      AGE\ncheckout-7d9c   0/1     CrashLoopBackOff   6 (45s ago)   8m', clue: true },
        { label: 'kubectl logs checkout-7d9c', re: '^kubectl logs checkout-7d9c$', out: '(leer – der Container wurde gerade neu gestartet)' },
        { label: 'kubectl logs checkout-7d9c --previous', re: '^kubectl logs checkout-7d9c (--previous|-p)$', out: 'Error: environment variable PAYMENT_API_URL is required\nexit status 1', clue: true },
        { label: 'kubectl describe pod checkout-7d9c', re: '^kubectl describe pods? checkout-7d9c$', out: 'Last State:  Terminated\n  Reason:    Error\n  Exit Code: 1\nRestart Count: 6', clue: true },
      ],
      question: 'Was folgt daraus?',
      options: [
        { text: 'Die App bricht beim Start ab, weil die Variable `PAYMENT_API_URL` fehlt. Der vorherige Lauf (`--previous`) zeigt es; die Variable muss im Pod-Template gesetzt werden.', why: '' },
        { text: 'Das Image fehlt auf dem Node (ImagePullBackOff).', why: 'Der Container startet ja – sonst gäbe es keinen Exit Code und Neustarts.' },
        { text: 'Der Node hat zu wenig Speicher; der Container wird per OOM-Kill beendet.', why: 'Der Grund wäre `OOMKilled` (Exit Code 137), hier Exit Code 1 mit klarer Fehlermeldung.' },
        { text: 'Der Pod ist noch `Pending` und wird bald geplant.', why: 'Er läuft bereits und startet im Kreis.' },
      ],
      correct: 0, hint: 'Aktuelles Log leer, vorheriges Log aussagekräftig.',
      explain: 'Bei `CrashLoopBackOff` ist der aktuelle Container oft frisch und stumm – `--previous` zeigt den abgestürzten Lauf. Exit Code 1 + Meldung = Anwendungsfehler, kein OOM (137).',
    },
    {
      id: 'm72-q2', kind: 'choice', concepts: ['log.limits', 'log.basics'],
      prompt: 'Ein Pod wurde gestern gelöscht; heute willst du seine Logs vom Vormittag ansehen. Was gilt?',
      options: [
        { text: 'Mit dem Pod sind auch seine Logdateien auf dem Node verschwunden; ohne Cluster-Logging (z. B. Fluent Bit → Loki) sind sie weg.', why: '' },
        { text: '`kubectl logs --since=24h POD` holt sie aus dem etcd.', why: 'Logs liegen nicht im etcd und der Pod existiert nicht mehr.' },
        { text: '`kubectl logs --previous` zeigt auch gelöschte Pods.', why: '`--previous` meint den vorherigen **Container** desselben Pods.' },
        { text: 'Das kubelet bewahrt Logs aller Pods unbegrenzt auf.', why: 'Es rotiert und löscht sie mit dem Pod.' },
      ],
      correct: 0, hint: 'Wo liegen die Logdateien?',
      explain: '`kubectl logs` liest Dateien auf dem Node. Für Nachvollziehbarkeit nach Pod-Löschung braucht man eine zentrale Sammlung.',
    },
    {
      id: 'm72-q3', kind: 'multi', concepts: ['log.multi', 'log.flags', 'log.basics', 'log.debug'],
      prompt: 'Welche Aussagen sind richtig?',
      options: [
        { text: 'Der Name für `-c` steht im Pod-Manifest unter `containers[].name`.', correct: true, why: 'Nicht der Image-Name.' },
        { text: '`kubectl logs deploy/web` zeigt die Logs **aller** Pods des Deployments zusammen.', correct: false, why: 'Es wählt einen Pod; für alle: `-l app=web`.' },
        { text: 'Ein Container im Zustand `ImagePullBackOff` hat Logs, die du mit `--previous` abrufen kannst.', correct: false, why: 'Er ist nie gestartet – es gibt keine Logs; Events nutzen.' },
        { text: '`--all-containers` zeigt die Logs aller Container eines Pods.', correct: true, why: 'Optional mit `--prefix`.' },
        { text: '`kubectl logs -f` entspricht `docker logs -f`: es folgt dem Log live.', correct: true, why: 'Gleiches Prinzip, nur über die API.' },
      ],
      hint: 'Zwei Aussagen sind falsch.',
      explain: '`-c` braucht den Containernamen, `deploy/NAME` greift einen Pod heraus, und ohne gestarteten Container gibt es keine Logs.',
    },
  ],
  reward: { xp: 220, credits: 70, item: 'Funkprotokoll-Kristall', lore: 'Das Funkprotokoll liegt offen: Du kannst Störungen jetzt bis zu ihrer Quelle verfolgen. Jetzt gilt es, Neuerungen auszurollen, ohne dass der Turm erneut dunkel wird – Updates und Rollbacks.' },
  summary: [
    '**`kubectl logs POD`** zeigt stdout/stderr eines Containers, `-f` folgt live. Bei mehreren Containern: **`-c NAME`** (Containername, nicht Image-Name); `--all-containers`.',
    '**Flags:** `--tail`, `--since`, `--timestamps`, `-l app=x`, `deploy/NAME`, `--prefix`, **`--previous`** für abgestürzte Container.',
    '**Reihenfolge:** `get pods` → `describe pod` (Events) → `logs` → `logs --previous`. Ohne gestarteten Container (ImagePullBackOff, Pending) gibt es keine Logs.',
    'Logs liegen auf dem **Node**, werden rotiert und verschwinden mit dem Pod – für Produktion: Cluster-Logging (DaemonSet-Agent) und bei Datei-Logging ein **Sidecar**.',
  ],
}
