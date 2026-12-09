import type { Mission } from '../../core/types'

const NODES = [{ name: 'cp-01', role: 'control-plane' as const }, { name: 'node01' }, { name: 'node02' }]
const POD = 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: nginx\n  labels:\n    app: nginx\nspec:\n  containers:\n  - name: nginx\n    image: nginx\n'
const BIND = '{\n  "apiVersion": "v1",\n  "kind": "Binding",\n  "metadata": { "name": "nginx" },\n  "target": { "apiVersion": "v1", "kind": "Node", "name": "node02" }\n}\n'

export const m51: Mission = {
  id: 'm-5-1', zoneId: 'z05', order: 1, title: 'Manuelles Scheduling: Wenn der Scheduler fehlt', sourceId: '2.1', difficulty: 3, minutes: 25,
  alert: 'ORBITAL-WERFT · Der Scheduler ist ausgefallen. Neue Pods stehen im Hangar – alle im Status „Pending“. Die Produktion muss trotzdem weiterlaufen.',
  briefing: 'Du hast den Scheduler in Sektor 1 kennengelernt. Jetzt schaust du darunter: Woran erkennt er einen Pod, den er platzieren soll? Was genau schreibt er dabei in das Pod-Objekt? Und wie platzierst du Pods von Hand, wenn er nicht arbeitet?',
  concepts: [
    { id: 'sched.nodename', title: 'nodeName: das Ergebnis des Schedulings', skill: 'scheduling', summary: 'Jeder Pod hat das Feld `spec.nodeName`, anfangs leer. Der Scheduler sucht Pods ohne nodeName, wählt per Filter + Score einen Node und trägt ihn über ein Binding ein. Danach startet das kubelet des Nodes den Pod.' },
    { id: 'sched.pending', title: 'Pending ohne Scheduler', skill: 'scheduling', summary: 'Gibt es keinen laufenden Scheduler, bleiben neue Pods ohne nodeName im Status Pending – ohne Scheduling-Events. Gibt es einen, aber keinen passenden Node, sieht man `FailedScheduling` in `kubectl describe pod`.' },
    { id: 'sched.manual', title: 'Pods von Hand platzieren', skill: 'scheduling', summary: 'Beim Erstellen kann man `spec.nodeName` selbst setzen – der Scheduler wird dann umgangen. Nachträglich ändert Kubernetes den Wert nicht: Dafür gibt es das Binding-Objekt (POST an `…/pods/NAME/binding`) oder Löschen und Neuanlegen (`kubectl replace --force`).' },
    { id: 'sched.bypass', title: 'Folgen des Umgehens', skill: 'scheduling', summary: 'Mit gesetztem nodeName prüft der Scheduler weder Taints (NoSchedule) noch Selektoren oder freie Ressourcen. Passt der Pod nicht auf den Node, schlägt er dort fehl (z. B. wegen fehlender CPU). Die Methode ist für Notfälle und Sonderfälle, nicht für den Alltag.' },
  ],
  theory: [
    {
      title: 'Was der Scheduler wirklich tut', level: 'basics',
      blocks: [
        { t: 'callout', kind: 'why', title: 'Das Problem', md: 'Ein Pod ist zuerst nur ein Eintrag in etcd. Irgendjemand muss entscheiden, **auf welcher Maschine** er laufen soll – unter Beachtung von freien Ressourcen, Einschränkungen und Wünschen. Diese Aufgabe gehört dem **kube-scheduler**; er startet aber **selbst nichts**.' },
        { t: 'steps', steps: [
          { title: 'Beobachten', md: 'Der Scheduler schaut (über den API-Server) auf alle Pods, deren Feld **`spec.nodeName` leer** ist – das sind die Kandidaten.' },
          { title: 'Filtern', md: 'Aus allen Nodes bleiben nur diejenigen übrig, auf die der Pod **passt** (genug Ressourcen, Taints toleriert, Selektoren erfüllt …).' },
          { title: 'Bewerten', md: 'Die verbleibenden Nodes erhalten **Punkte** (z. B. weniger ausgelastet = besser). Der beste gewinnt.' },
          { title: 'Binden', md: 'Der Scheduler legt ein **Binding** an: Er schreibt den gewählten Node in `spec.nodeName` des Pods. Das ist sein einziges Ergebnis.' },
          { title: 'Starten', md: 'Das **kubelet** auf dem Node sieht „ein Pod gehört mir“ und startet ihn über die Runtime.' },
        ] },
        { t: 'diagram', id: 'sched-sim', variant: 'basic', caption: 'Schalte den Scheduler aus oder setze nodeName von Hand – beobachte, was mit dem Pod passiert.' },
        { t: 'callout', kind: 'source', title: 'Präzisierung zur Quelle', md: 'Die Quelle sagt, der Scheduler „gehe alle Pods durch“. Technisch **beobachtet** er die API (Watch) und bekommt Änderungen gemeldet. Und: Das Feld `nodeName` wird nicht „von Kubernetes automatisch hinzugefügt“, sondern **vom Scheduler** (per Binding) gesetzt – oder von dir, wenn du es im Manifest angibst.' },
      ],
    },
    {
      title: 'Ohne Scheduler: Pending', level: 'basics',
      blocks: [
        { t: 'text', md: 'Fehlt der Scheduler (abgestürzt, nie gestartet, falsch konfiguriert), bleibt **jeder neue Pod ohne `nodeName`** im Status **Pending**. Typisch dabei: `kubectl describe pod` zeigt **keinerlei Scheduling-Events** – niemand hat sich um den Pod gekümmert. Das unterscheidet diesen Fall von „Scheduler läuft, findet aber keinen Node“ (dort steht `FailedScheduling` mit einer Begründung).' },
        { t: 'compare', head: ['Beobachtung', 'Wahrscheinliche Ursache'], rows: [
          ['Pending, **keine** Events', 'Kein Scheduler aktiv bzw. Pod bezieht sich auf einen nicht vorhandenen Scheduler (`schedulerName`)'],
          ['Pending, Event `FailedScheduling: 0/3 nodes are available …`', 'Scheduler arbeitet, aber kein Node passt (Taints, Selektoren, Ressourcen)'],
          ['Pending, `Insufficient cpu/memory`', 'Zu wenig freie Ressourcen (Sektor 6)'],
        ] },
        { t: 'code', lang: 'bash', code: 'kubectl get pods                       # STATUS Pending\nkubectl describe pod nginx             # Events: <none>  → Scheduler?\nkubectl get pods -n kube-system        # läuft kube-scheduler-… ?' },
      ],
    },
    {
      title: 'nodeName von Hand setzen', level: 'basics',
      blocks: [
        { t: 'text', md: 'Beim **Erstellen** eines Pods kannst du `spec.nodeName` selbst angeben. Der Scheduler ignoriert Pods, bei denen das Feld bereits gesetzt ist – das kubelet des genannten Nodes startet den Pod direkt.' },
        { t: 'code', lang: 'yaml', caption: 'pod-definition.yaml', code: 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: nginx\n  labels:\n    name: nginx\nspec:\n  nodeName: node02        # Feld von `spec`, nicht des Containers\n  containers:\n  - name: nginx\n    image: nginx\n    ports:\n    - containerPort: 80' },
        { t: 'callout', kind: 'source', title: 'Präzisierung zur Quelle', md: 'In der Quelle steht `nodeName` **eingerückt unter dem Container** (neben `ports`). Dort gehört es nicht hin: `nodeName` ist ein Feld von **`spec`**, auf einer Ebene mit `containers`. Im Container-Block lehnt der API-Server das Manifest als unbekanntes Feld ab (je nach Version in unterschiedlicher Formulierung, z. B. *strict decoding error: unknown field "spec.containers[0].nodeName"*). Auch `containerPort: 8080` ist in der Quelle ein Beispielwert; er muss zu dem Port passen, auf dem die App lauscht.' },
        { t: 'callout', kind: 'pitfall', title: 'Folgen des Umgehens', md: 'Der Scheduler prüft dann **nichts**: weder **NoSchedule-Taints**, noch **Selektoren**, noch ob der Node genug **CPU/Speicher** frei hat. Passt der Pod nicht, schlägt er **auf dem Node** fehl (z. B. `OutOfcpu`). Ein Node, der nicht existiert, lässt den Pod **Pending** zurück. Und: Fällt der Node aus, wird der Pod nicht neu platziert (ohne Controller wie ReplicaSet/Deployment ohnehin nicht).' },
      ],
    },
    {
      title: 'Nachträglich zuweisen: das Binding', level: 'advanced',
      blocks: [
        { t: 'text', md: '`spec.nodeName` lässt sich bei einem **bestehenden** Pod nicht per `kubectl edit` oder `apply` ändern – der API-Server verbietet es. Der Weg des Schedulers ist das **Binding**: ein Objekt, das Pod und Ziel-Node verbindet, an den Unterpfad **`/binding`** des Pods gesendet (POST, **JSON**).' },
        { t: 'code', lang: 'yaml', caption: 'pod-bind-definition.yaml – die YAML-Form des Binding-Objekts', code: 'apiVersion: v1\nkind: Binding\nmetadata:\n  name: nginx        # Name des Pods\ntarget:\n  apiVersion: v1\n  kind: Node\n  name: node02       # Ziel-Node' },
        { t: 'code', lang: 'bash', code: '# der API-Endpunkt erwartet JSON; kubectl proxy stellt ihn lokal ohne Zugangsdaten bereit\nkubectl proxy &\ncurl --header "Content-Type: application/json" --request POST \\\n  --data @pod-bind.json \\\n  http://localhost:8001/api/v1/namespaces/default/pods/nginx/binding' },
        { t: 'callout', kind: 'source', title: 'Präzisierung zur Quelle', md: 'Die Quelle enthält drei Fehler im Beispiel: (1) Der Ziel-Node heißt im YAML `podbind`, im JSON `node02` – beide müssen **derselbe, existierende Node** sein. (2) Der Header ist falsch geschrieben (`applicatoin/json`). (3) Die YAML-Datei **muss in JSON umgewandelt** werden, weil der Endpunkt JSON erwartet (YAML wird hier nicht akzeptiert). Außerdem fehlt der Hinweis, wie die Anfrage authentifiziert wird: `kubectl proxy` übernimmt das für dich, oder du übergibst Zertifikate bzw. ein Token.' },
        { t: 'callout', kind: 'best', title: 'Der einfachere Weg im Alltag', md: 'Meistens genügt: Pod löschen und mit gesetztem `nodeName` neu anlegen – oder `kubectl replace --force -f pod.yml` (löscht und legt neu an). Das Binding ist vor allem lehrreich: Es zeigt, **was der Scheduler technisch tut**. Wiederkehrende Platzierungswünsche löst man mit **nodeSelector, Affinity und Taints** (die nächsten Missionen), nicht mit nodeName.' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm51-c1', kind: 'order', concepts: ['sched.nodename'],
      prompt: 'Bringe die Schritte vom neuen Pod bis zum laufenden Container in die richtige Reihenfolge.',
      items: ['Der Pod wird ohne `nodeName` im API-Server gespeichert', 'Der Scheduler bemerkt den Pod ohne Node', 'Filter und Score wählen den besten Node', 'Der Scheduler trägt den Node per Binding in `spec.nodeName` ein', 'Das kubelet des Nodes startet den Pod'],
      hint: 'Zuerst Pod anlegen, dann bemerken, wählen, eintragen – und erst am Ende startet etwas.',
      explain: 'Der Scheduler **entscheidet** nur und schreibt `nodeName`. Gestartet wird der Pod vom kubelet.',
    },
    {
      id: 'm51-c2', kind: 'lab', concepts: ['sched.pending', 'sched.manual', 'sched.nodename'],
      prompt: 'Im Cluster läuft kein Scheduler. Lege den Pod aus `pod.yml` an (`kubectl apply -f pod.yml`) und beobachte `Pending` (`kubectl get pods`, `kubectl describe pod nginx` – keine Events!). Weise ihn dann dem Node `node01` zu: Füge `nodeName: node01` in die Datei ein (`sed -i \'s/containers:/nodeName: node01\\n  containers:/\' pod.yml`) und ersetze den Pod mit `kubectl replace --force -f pod.yml`.',
      seed: { nodes: NODES, noScheduler: true, files: { 'pod.yml': { text: POD, kind: 'Pod' } } },
      goals: [
        { text: 'Der Pod `nginx` war Pending und hatte keine Scheduling-Events (du hast `describe pod` ausgeführt)', goal: { t: 'ran', re: '^kubectl describe pod nginx$' } },
        { text: 'Der Pod `nginx` läuft auf `node01`', goal: { t: 'podOn', pod: 'nginx', node: 'node01' } },
      ],
      solution: ['kubectl apply -f pod.yml', 'kubectl get pods', 'kubectl describe pod nginx', "sed -i 's/containers:/nodeName: node01\\n  containers:/' pod.yml", 'kubectl replace --force -f pod.yml', 'kubectl get pods -o wide'],
      hint: 'Erst mit `apply` anlegen. Danach die Datei ändern – und weil `nodeName` nicht nachträglich änderbar ist, mit `replace --force` ersetzen.',
      explain: 'Ohne Scheduler bleibt der Pod ohne Node (Pending, keine Events). `nodeName` ist am bestehenden Pod unveränderlich – `replace --force` löscht und legt neu an. Mit gesetztem `nodeName` startet das kubelet von `node01` den Pod direkt.',
    },
    {
      id: 'm51-c3', kind: 'lab', concepts: ['sched.manual', 'sched.nodename'],
      prompt: 'Der Pod `nginx` hängt in Pending (kein Scheduler). Löse ihn per **Binding** auf `node02`, **ohne** ihn zu löschen: Sende `pod-bind.json` per POST an den `binding`-Endpunkt des Pods (`curl --header "Content-Type: application/json" --request POST --data @pod-bind.json http://localhost:8001/api/v1/namespaces/default/pods/nginx/binding`).',
      seed: { nodes: NODES, noScheduler: true, barePods: [{ name: 'nginx', image: 'nginx', labels: { app: 'nginx' } }], files: { 'pod-bind.json': { text: BIND, kind: 'Binding' } } },
      goals: [{ text: 'Der Pod `nginx` läuft auf `node02`', goal: { t: 'podOn', pod: 'nginx', node: 'node02' } }],
      solution: ['kubectl get pods', 'cat pod-bind.json', 'curl --header "Content-Type: application/json" --request POST --data @pod-bind.json http://localhost:8001/api/v1/namespaces/default/pods/nginx/binding', 'kubectl get pods -o wide'],
      hint: 'Der Endpunkt endet auf `/pods/nginx/binding`; die Methode ist POST, die Daten kommen aus der JSON-Datei (`@pod-bind.json`).',
      explain: 'Genau das tut der Scheduler: Er sendet ein Binding an den Pod. Danach ist `nodeName` gesetzt und das kubelet von `node02` startet den Pod.',
    },
    {
      id: 'm51-c4', kind: 'yaml', concepts: ['sched.manual', 'sched.nodename'],
      prompt: 'Dieser Pod soll direkt auf dem Node `node02` starten, wird aber abgelehnt. Finde die drei Fehler.',
      code: 'apiVersion: apps/v1\nkind: Pods\nmetadata:\n  name: nginx\nspec:\n  containers:\n  - name: nginx\n    image: nginx\n    nodename: node02',
      bugs: [
        { line: 1, why: 'Pods gehören zur Core-Gruppe: `apiVersion: v1`.', fixes: ['apiVersion: apps/v1', 'apiVersion: v1', 'apiVersion: batch/v1'], fix: 1 },
        { line: 2, why: 'Der Typ heißt `Pod` (Singular).', fixes: ['kind: Pods', 'kind: Pod', 'kind: PodSpec'], fix: 1 },
        { line: 9, why: '`nodeName` (camelCase, Groß-/Kleinschreibung zählt!) ist ein Feld von `spec` – auf der Ebene von `containers`, nicht im Container.', fixes: ['    nodename: node02', '  nodeName: node02', '    nodeName: node02'], fix: 1 },
      ],
      hint: 'API-Gruppe, Typname und die Position/Schreibweise von nodeName.',
      explain: '`v1`, `kind: Pod` und `spec.nodeName: node02` (zwei Leerzeichen, camelCase). Im Container-Block wäre das Feld unbekannt.',
    },
    {
      id: 'm51-c5', kind: 'classify', concepts: ['sched.nodename', 'sched.bypass'],
      prompt: 'Wer ist wofür zuständig, wenn ein Pod ohne gesetztes nodeName erstellt wird – und was gilt, wenn man nodeName selbst setzt?',
      categories: ['Scheduler', 'kubelet', 'API-Server', 'Du selbst (bei gesetztem nodeName)'],
      items: [
        { text: 'Beobachtet Pods ohne nodeName', cat: 0, why: 'Das ist die Kandidatenliste des Schedulers.' },
        { text: 'Wählt den Node per Filter + Score', cat: 0, why: 'Die eigentliche Scheduling-Entscheidung.' },
        { text: 'Startet den Container über die Runtime', cat: 1, why: 'Der Scheduler startet nichts.' },
        { text: 'Speichert Pod und Binding in etcd (validiert Anfragen)', cat: 2, why: 'Der API-Server ist das zentrale Gateway.' },
        { text: 'Prüft Taints und freie Ressourcen vor dem Platzieren', cat: 0, why: 'Teil der Filter-Phase – entfällt bei gesetztem nodeName.' },
        { text: 'Übernimmt die Verantwortung, dass der Node geeignet ist', cat: 3, why: 'Mit `nodeName` umgehst du die Prüfungen.' },
      ],
      hint: 'Entscheiden ≠ Ausführen ≠ Speichern.',
      explain: 'Scheduler: beobachten, filtern, bewerten, binden. kubelet: starten. API-Server: speichern/validieren. Mit gesetztem nodeName liegt die Eignungsprüfung bei dir.',
    },
    {
      id: 'm51-c6', kind: 'terminal', concepts: ['sched.pending'],
      prompt: 'Ein neuer Pod `nginx` steht auf Pending. Welcher Befehl zeigt dir die **Events** des Pods (z. B. `FailedScheduling` oder deren Fehlen)?',
      accept: ['^kubectl describe pods? nginx$', '^kubectl describe po nginx$', '^kubectl describe pod/nginx$'],
      example: 'kubectl describe pod nginx',
      output: 'Name:     nginx\nStatus:   Pending\nNode:     <none>\n…\nEvents:   <none>',
      near: [{ re: '^kubectl get pods? nginx$', msg: '`get` zeigt nur den Status, nicht die Ereignisse.' }, { re: '^kubectl logs', msg: 'Ein Pending-Pod hat keinen Container gestartet – es gibt noch keine Logs. Die Ursache steht in den Events von `describe`.' }],
      hint: 'Ein Befehl, der ein einzelnes Objekt ausführlich beschreibt.',
      explain: '`kubectl describe pod` listet Events: `FailedScheduling` mit Begründung (Scheduler läuft) oder keine (Scheduler fehlt).',
    },
  ],
  quiz: [
    {
      id: 'm51-q1', kind: 'diagnose', concepts: ['sched.pending', 'sched.nodename'],
      prompt: 'Seit einem Rollout stehen alle neuen Pods auf Pending. Finde die Ursache.',
      scenario: 'Bestehende Pods laufen weiter. Neue Pods des Deployments `shop` bleiben `Pending`.',
      needClues: 2,
      commands: [
        { label: 'kubectl describe pod shop-6d4cf56db6-abc12', re: '^kubectl describe pods? shop-6d4cf56db6-abc12$', out: 'Status:  Pending\nNode:    <none>\nEvents:  <none>', clue: true },
        { label: 'kubectl get pods -n kube-system', re: '^kubectl get pods? -n kube-system$', out: 'NAME                          READY   STATUS             RESTARTS   AGE\ncoredns-5dd5756b68-x7k2p      1/1     Running            0          2d\netcd-cp-01                    1/1     Running            0          2d\nkube-apiserver-cp-01          1/1     Running            0          2d\nkube-scheduler-cp-01          0/1     CrashLoopBackOff   14         40m', clue: true },
        { label: 'kubectl logs -n kube-system kube-scheduler-cp-01', re: '^kubectl logs -n kube-system kube-scheduler-cp-01$', out: 'E1209 invalid configuration: no kind "KubeSchedulerConfiguration" is registered for version "kubescheduler.config.k8s.io/v1beta1"', clue: true },
        { label: 'kubectl get nodes', re: '^kubectl get nodes?$', out: 'NAME      STATUS   ROLES           AGE   VERSION\ncp-01     Ready    control-plane   2d    v1.31.0\nnode01    Ready    <none>          2d    v1.31.0' },
      ],
      question: 'Was ist die Wurzel – und was ist der sinnvolle erste Schritt?',
      options: [
        { text: 'Der kube-scheduler stürzt wegen einer ungültigen Konfiguration ab; Konfiguration korrigieren (Static-Pod-Manifest), bis dahin dringende Pods per nodeName/Binding platzieren.', why: '' },
        { text: 'Die Worker-Nodes haben zu wenig Speicher.', why: 'Dann gäbe es `FailedScheduling`-Events mit „Insufficient memory“ – hier gibt es gar keine.' },
        { text: 'Das Deployment ist fehlerhaft und muss neu erstellt werden.', why: 'Die Pods existieren ja; ihnen fehlt nur ein Scheduler.' },
        { text: 'etcd ist ausgefallen.', why: '`etcd-cp-01` läuft; sonst würde auch der API-Server leiden.' },
      ],
      correct: 0, hint: 'Keine Events + Pending: Wer vergibt Nodes? Läuft er?', explain: 'Pending ohne Events weist auf einen fehlenden/kaputten Scheduler hin. Der Control-Plane-Pod `kube-scheduler-cp-01` crasht; die Konfiguration liegt (kubeadm-Cluster) im Manifest unter `/etc/kubernetes/manifests`.',
    },
    {
      id: 'm51-q2', kind: 'choice', concepts: ['sched.bypass', 'sched.manual'],
      prompt: 'Der Node `node01` trägt den Taint `dedicated=gpu:NoSchedule`. Dein Pod setzt `spec.nodeName: node01`, hat aber keine passende Toleration. Was passiert?',
      options: [
        { text: 'Der Pod wird gestartet – der Scheduler wird umgangen, NoSchedule wirkt nur beim Scheduling.', why: '' },
        { text: 'Der Pod bleibt Pending, weil der Taint ihn abweist.', why: 'NoSchedule wird vom Scheduler ausgewertet, und der ist hier außen vor.' },
        { text: 'Der Pod wird auf einen anderen Node verschoben.', why: 'Mit nodeName findet kein Scheduling statt.' },
        { text: 'Der API-Server lehnt das Manifest ab.', why: 'Das Manifest ist gültig.' },
      ],
      correct: 0, hint: 'Wer wertet NoSchedule-Taints aus?', explain: 'NoSchedule betrifft nur die Platzierungsentscheidung. Mit nodeName gibt es keine. (NoExecute dagegen würde einen laufenden Pod ohne Toleration auch wieder verdrängen.)',
    },
    {
      id: 'm51-q3', kind: 'multi', concepts: ['sched.manual', 'sched.nodename', 'sched.bypass'],
      prompt: 'Welche Aussagen sind richtig?',
      options: [
        { text: '`spec.nodeName` kann bei einem existierenden Pod nicht einfach per apply geändert werden.', correct: true, why: 'Die Pod-Spezifikation ist weitgehend unveränderlich.' },
        { text: 'Das Binding-Objekt wird per POST (JSON) an `…/pods/NAME/binding` gesendet.', correct: true, why: 'So legt es auch der Scheduler an.' },
        { text: 'Mit gesetztem nodeName prüft der Scheduler trotzdem Taints und Ressourcen.', correct: false, why: 'Er ignoriert den Pod komplett.' },
        { text: 'Für wiederkehrende Platzierungswünsche ist nodeName die empfohlene Methode.', correct: false, why: 'Dafür dienen nodeSelector, Affinity und Taints/Tolerations.' },
      ],
      hint: 'Zwei Aussagen beschreiben den technischen Weg, zwei überschätzen nodeName.',
      explain: 'nodeName ist ein Notbehelf; der saubere Weg sind Selektoren, Affinity und Taints.',
    },
  ],
  reward: { xp: 200, credits: 55, item: 'Binding-Siegel', lore: 'Der Scheduler ist wieder online – und du weißt jetzt, dass „Scheduling“ nur ein Eintrag in `nodeName` ist. Auf der Werftkarte leuchten drei Docks in unterschiedlichen Farben: Manche Pods dürfen nur dorthin, manche gar nicht. Etwas muss sie kennzeichnen.' },
  summary: [
    'Scheduler: Pods ohne `nodeName` beobachten → filtern → bewerten → per **Binding** `nodeName` eintragen. Gestartet wird vom kubelet.',
    'Ohne Scheduler bleiben Pods **Pending ohne Events**; mit Scheduler, aber ohne passenden Node: `FailedScheduling` mit Begründung.',
    '`nodeName` im Manifest umgeht den Scheduler (keine Taint-/Selektor-/Ressourcenprüfung); nachträglich per Binding (POST/JSON) oder `replace --force`.',
  ],
}
