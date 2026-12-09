import type { Mission } from '../../core/types'

export const m24: Mission = {
  id: 'm-2-4', zoneId: 'z02', order: 4, title: 'Deployments: Updates ohne Stillstand', sourceId: '1.11', difficulty: 3, minutes: 20,
  alert: 'FERTIGUNGSBAND 3 · Version 2 der Kapsel ist fertig. Wer das Band anhält und alles auf einmal austauscht, legt die Foundry lahm – und kann bei Fehlern nicht zurück.',
  briefing: 'Ein Deployment verwaltet ReplicaSets und damit ganze Versionsstände. Du lernst die Schichtung Deployment → ReplicaSet → Pod, das richtige Manifest (mit den Fehlern der Quelle behoben) und den Ablauf eines Rolling Updates.',
  concepts: [
    { id: 'dep.layers', title: 'Schichtung: Deployment → ReplicaSet → Pod', skill: 'workloads', summary: 'Ein Deployment verwaltet ReplicaSets, ein ReplicaSet seine Pods. `kubectl get all` zeigt alle Schichten. Bei jedem geänderten Pod-Template entsteht ein neues ReplicaSet; nur `replicas` zu ändern erzeugt keins.' },
    { id: 'dep.yaml', title: 'Deployment-Manifest', skill: 'workloads', summary: 'Wie ein ReplicaSet, nur mit `kind: Deployment` (`apps/v1`): `replicas`, `selector` und `template` gehören alle **unter spec**. Erzeugen mit `kubectl create -f` oder `apply -f`; Selektor muss zu den Template-Labels passen.' },
    { id: 'dep.rollout', title: 'Rolling Update und Rollback', skill: 'workloads', summary: 'Ein Rolling Update ersetzt Pods schrittweise (neues ReplicaSet wächst, altes schrumpft), damit die Anwendung erreichbar bleibt. Das alte ReplicaSet bleibt mit 0 Replikas erhalten – Grundlage für Rollbacks.' },
  ],
  theory: [
    {
      title: 'Warum nicht einfach ein ReplicaSet?', level: 'basics',
      blocks: [
        { t: 'callout', kind: 'why', title: 'Das Problem', md: 'Neue Versionen willst du **nicht alle Pods auf einmal** austauschen, sondern **einen nach dem anderen** – damit Nutzer währenddessen Zugriff behalten (**Rolling Update**). Scheitert ein Update, willst du **zurückrollen** können. Außerdem willst du Updates, Skalierung und Ressourcenänderungen **nicht alle gleichzeitig** und unkontrolliert durchführen. Genau dafür gibt es das **Deployment**.' },
        { t: 'text', md: 'Ein Deployment-Manifest sieht aus wie ein ReplicaSet-Manifest, nur mit **kind: Deployment**. Es erzeugt und verwaltet ReplicaSets für dich.' },
        { t: 'diagram', id: 'yaml-anatomy', variant: 'deploy', caption: 'Ein korrektes Deployment-Manifest (ähnlich dem Beispiel aus der Quelle).' },
        { t: 'callout', kind: 'source', title: 'Korrekturen am Quell-Manifest', md: 'Im Beispiel der Quelle stehen `replicas: 3` und `selector:` **ganz links am Rand, außerhalb von spec** (und das Kommentar „Start of the pod template“ steht an `spec:`). So ist das Manifest **ungültig**: replicas, selector und template sind **Geschwister unter `spec`**. Außerdem muss der Selektor zu den **Template-Labels** passen (in der Quelle tut er das: beide `type: front-end`) – beim Abschreiben ist das ein häufiger Fehlerpunkt.' },
      ],
    },
    {
      title: 'Die Schichten im Betrieb', level: 'basics',
      blocks: [
        { t: 'code', lang: 'bash', code: 'kubectl create -f deployment-definition.yaml\nkubectl get deployments\nkubectl get replicasets\nkubectl get pods\nkubectl get all' },
        { t: 'text', md: '`get deployments` zeigt das Deployment, `get replicasets` die dadurch entstandenen ReplicaSets, `get pods` deren Pods. **kubectl get all** zeigt alles auf einmal (Pods, Services, Deployments, ReplicaSets …).' },
        { t: 'diagram', id: 'kubectl-lab', caption: 'Labor mit einem Deployment `nginx-depl`. Probiere `kubectl get all` und `kubectl scale deployment nginx-depl --replicas=3`.' },
        { t: 'callout', kind: 'internal', title: 'Wer legt was an?', md: 'Du legst das Deployment an. Der **Deployment-Controller** legt ein ReplicaSet an, der **ReplicaSet-Controller** die Pods, der **Scheduler** platziert sie, das **kubelet** startet sie. Mehrere Controller aus Sektor 1 arbeiten hintereinander.' },
        { t: 'callout', kind: 'source', title: 'Präzisierung zur Quelle', md: 'Die Einführungsseite sagt, ein Deployment könne „nicht benötigte Pods anhand von Metriken wie CPU-Auslastung herunterfahren“. Das stimmt so **nicht**: Ein Deployment hat eine **feste** replicas-Zahl. Nach Metriken skaliert der **Horizontal Pod Autoscaler (HPA)**, der die Replikazahl des Deployments verändert. Die Aufgabe des Deployments ist es, **Updates und Versionen** zu verwalten und die Zahl **aufrechtzuerhalten**.' },
      ],
    },
    {
      title: 'Rolling Update und Rollback', level: 'advanced',
      blocks: [
        { t: 'diagram', id: 'rollout-sim', caption: 'Spiele ein Rolling Update ab: Das neue ReplicaSet wächst, das alte schrumpft.' },
        { t: 'steps', steps: [{ title: 'Schritt 1', md: 'Du änderst das **Pod-Template** (z. B. das Image).' }, { title: 'Schritt 2', md: 'Der Deployment-Controller legt ein **neues ReplicaSet** an (neuer Hash) und skaliert es **schrittweise hoch**, das alte **herunter**.' }, { title: 'Schritt 3', md: 'Zu jedem Zeitpunkt sind genug Pods erreichbar; wie viele zusätzlich bzw. ausfallen dürfen, regeln maxSurge und maxUnavailable (Standard je 25 %).' }, { title: 'Schritt 4', md: 'Das **alte ReplicaSet bleibt mit 0 Replikas** erhalten – so kann ein Rollback es wieder hochskalieren.' }] },
        { t: 'callout', kind: 'pitfall', title: 'Nicht jede Änderung ist ein Update', md: 'Nur Änderungen am **Pod-Template** (`spec.template`) lösen einen Rollout aus. Änderst du bloß `replicas`, bleibt es beim selben ReplicaSet: Es wird nur skaliert.' },
        { t: 'callout', kind: 'best', title: 'Ergänzung (über die Quelle hinaus)', md: 'Der Verlauf lässt sich mit `kubectl rollout status deployment/NAME` verfolgen, mit `kubectl rollout history …` ansehen und mit `kubectl rollout undo deployment/NAME` zurücknehmen. Ein Image ändern geht auch ohne Editor: `kubectl set image deployment/NAME CONTAINER=IMAGE`. Die Standard-Strategie heißt `RollingUpdate`; `Recreate` stoppt erst alle alten Pods (mit Ausfallzeit).' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm24-c1', kind: 'yaml', concepts: ['dep.yaml'],
      prompt: 'Dieses Deployment-Manifest ähnelt dem aus der Quelle und ist **ungültig**. Finde die drei fehlerhaften Zeilen und wähle jeweils die richtige Zeile.',
      code: 'apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: myapp-deployment\n  labels:\n    app: myapp\nspec:\n  template:\n    metadata:\n      labels:\n        type: front-end\n    spec:\n      containers:\n      - name: myapp-container\n        image: myapp:v1\nreplicas: 3\nselector:\n    matchLabels:\n      type: backend',
      bugs: [
        { line: 16, why: '`replicas` steht am linken Rand, also **außerhalb von spec**. Es muss unter `spec` stehen (zwei Leerzeichen eingerückt).', fixes: ['replicas: 3', '  replicas: 3', '    replicas: 3'], fix: 1 },
        { line: 17, why: '`selector` gehört als Geschwister von `template` unter `spec` (zwei Leerzeichen eingerückt).', fixes: ['selector:', '  selector:', '    selector:'], fix: 1 },
        { line: 19, why: 'Der Selektor muss die Template-Labels erfüllen. Das Template trägt `type: front-end`, der Selektor sucht aber `type: backend` – die API lehnt das Deployment ab.', fixes: ['      type: backend', '      type: front-end', '      type-front-end'], fix: 1 },
      ],
      hint: 'Zwei Zeilen stehen auf dem falschen Einrückungslevel (was gehört alles unter `spec`?), eine passt nicht zu den Template-Labels.',
      explain: '`replicas`, `selector` und `template` sind gleichrangig **unter spec**, und der Selektor muss zu den Template-Labels passen.',
    },
    {
      id: 'm24-c2', kind: 'lab', concepts: ['dep.layers', 'deploy.create'],
      prompt: 'Erzeuge das Deployment `myapp` mit dem Image `nginx` und **3 Replikas** (`kubectl create deployment … --replicas=3`). Prüfe danach mit `kubectl get all`, welche Objekte entstanden sind.',
      seed: {},
      goals: [
        { text: 'Deployment `myapp` mit 3 laufenden Replikas', goal: { t: 'deploy', name: 'myapp', image: 'nginx', replicas: 3 } },
        { text: 'Du hast `kubectl get all` ausgeführt', goal: { t: 'ran', re: '^kubectl get all$' } },
      ],
      solution: ['kubectl create deployment myapp --image=nginx --replicas=3', 'kubectl get all'],
      hint: 'Mit `--replicas=N` bestimmst du die Zahl beim Erzeugen (ab Kubernetes 1.19). Danach `kubectl get all`.',
      explain: 'Ergebnis: 1 Deployment, 1 ReplicaSet und 3 Pods. `get all` zeigt die gesamte Schichtung auf einmal.',
    },
    {
      id: 'm24-c3', kind: 'lab', concepts: ['dep.rollout', 'dep.layers'],
      prompt: 'Das Deployment `web` läuft mit `nginx:1.16`. Rolle **nginx:1.17** aus: `kubectl set image deployment/web nginx=nginx:1.17`. Danach existieren zwei ReplicaSets – das alte bleibt (mit 0 Replikas) für Rollbacks erhalten. Alle 3 Replikas sollen weiterlaufen.',
      seed: { deployments: [{ name: 'web', image: 'nginx:1.16', replicas: 3 }] },
      goals: [
        { text: 'Deployment `web` nutzt `nginx:1.17` mit 3 laufenden Replikas', goal: { t: 'deploy', name: 'web', image: 'nginx:1.17', replicas: 3 } },
        { text: 'Es gibt zwei ReplicaSets für `web` (neu + alt)', goal: { t: 'rsCount', deploy: 'web', n: 2 } },
      ],
      solution: ['kubectl get replicasets', 'kubectl set image deployment/web nginx=nginx:1.17', 'kubectl get replicasets'],
      hint: 'Der Container heißt wie das Image (hier `nginx`). Syntax: `set image deployment/NAME CONTAINER=IMAGE`.',
      explain: 'Das geänderte Pod-Template erzeugte ein neues ReplicaSet; das alte wurde auf 0 skaliert, aber nicht gelöscht – daher ist ein Rollback schnell möglich.',
    },
    {
      id: 'm24-c4', kind: 'flow', concepts: ['dep.layers', 'ctrl.loop', 'sched.role', 'kubelet.role', 'api.flow'],
      prompt: 'Verknüpfe mit Sektor 1: `kubectl create deployment web --image=nginx` – klicke bei jedem Schritt die zuständige Komponente an.',
      steps: [
        { text: 'Wer nimmt das Deployment-Objekt entgegen und speichert es (über etcd)?', actor: 'api', why: 'Der API-Server ist das Gateway; nur er schreibt nach etcd.' },
        { text: 'Wer bemerkt das neue Deployment und legt das passende ReplicaSet an?', actor: 'cm', why: 'Der Deployment-Controller läuft im kube-controller-manager.' },
        { text: 'Wer legt daraufhin die Pod-Objekte des ReplicaSets an?', actor: 'cm', why: 'Der ReplicaSet-Controller – ebenfalls im Controller-Manager.' },
        { text: 'Wer weist den neuen Pods Nodes zu?', actor: 'sched', why: 'Der Scheduler platziert Pods ohne Node.' },
        { text: 'Wer startet die Container auf dem Node?', actor: 'kubelet', why: 'Das kubelet über die Container Runtime.' },
      ],
      hint: 'Zwei Controller-Schritte kommen direkt nacheinander – beide im Controller-Manager.',
      explain: 'API-Server → Deployment-Controller → ReplicaSet-Controller (beide im Controller-Manager) → Scheduler → kubelet.',
    },
    {
      id: 'm24-c5', kind: 'terminal', concepts: ['dep.yaml', 'dep.layers'],
      prompt: 'Erzeuge das Deployment aus der Datei `deployment-definition.yaml`.',
      accept: ['^kubectl (create|apply) -f[ =]deployment-definition\\.ya?ml$'],
      example: 'kubectl create -f deployment-definition.yaml',
      output: 'deployment.apps/myapp-deployment created',
      near: [{ re: '^kubectl get', msg: '`get` zeigt nur Vorhandenes an. Erzeugen aus einer Datei geht mit `-f`.' }, { re: '^kubectl create deployment', msg: 'Das ist der imperative Weg ohne Datei. Hier soll die Datei benutzt werden.' }],
      hint: '`-f` = Datei.',
      explain: '`kubectl create -f` (oder `apply -f`) legt das Objekt aus dem Manifest an. Danach zeigen `get deployments`, `get replicasets` und `get pods` die Schichten.',
    },
    {
      id: 'm24-c6', kind: 'classify', concepts: ['dep.rollout'],
      prompt: 'Welche Änderung löst ein **neues ReplicaSet** (Rollout) aus, welche nicht?',
      categories: ['Neues ReplicaSet (Rollout)', 'Gleiches ReplicaSet'],
      items: [
        { text: 'Image von `nginx:1.16` auf `nginx:1.17` ändern', cat: 0, why: 'Das Pod-Template ändert sich.' },
        { text: 'Ein Label im Pod-Template ändern', cat: 0, why: 'Labels im Template gehören zum Pod-Template.' },
        { text: '`replicas` von 3 auf 5 erhöhen', cat: 1, why: 'Nur die Anzahl ändert sich; das bestehende ReplicaSet wird skaliert.' },
        { text: '`kubectl scale deployment web --replicas=1`', cat: 1, why: 'Skalieren ändert nur die Zahl.' },
      ],
      hint: 'Wird etwas im Pod-Template (`spec.template`) geändert?',
      explain: 'Nur Template-Änderungen starten einen Rollout. Skalierung bleibt im selben ReplicaSet.',
    },
  ],
  quiz: [
    {
      id: 'm24-q1', kind: 'order', concepts: ['dep.rollout'],
      prompt: 'Bringe das Rolling Update in die richtige Reihenfolge.',
      items: ['Pod-Template des Deployments wird geändert', 'Ein neues ReplicaSet entsteht und startet erste Pods', 'Altes ReplicaSet wird schrittweise verkleinert, das neue wächst', 'Alle Pods stammen vom neuen ReplicaSet', 'Das alte ReplicaSet bleibt mit 0 Replikas bestehen'],
      hint: 'Ändern → Neues anlegen → Austauschen → Ergebnis → Altes bleibt.',
      explain: 'Das neue ReplicaSet wächst, während das alte schrumpft. Das alte bleibt (0 Replikas) für Rollbacks.',
    },
    {
      id: 'm24-q2', kind: 'multi', concepts: ['dep.layers', 'dep.yaml'],
      prompt: 'Welche Aussagen sind korrekt?',
      options: [
        { text: 'Ein Deployment verwaltet ReplicaSets, diese verwalten Pods.', correct: true, why: 'So ist die Schichtung.' },
        { text: '`replicas`, `selector` und `template` stehen unter `spec`.', correct: true, why: 'Sie sind gleichrangig.' },
        { text: '`kubectl get all` zeigt Deployments, ReplicaSets und Pods.', correct: true, why: 'Auch Services.' },
        { text: 'Ein Deployment skaliert die Pods automatisch nach CPU-Last.', correct: false, why: 'Das macht der Horizontal Pod Autoscaler.' },
      ],
      hint: 'Eine Aussage verwechselt Deployment und HPA.',
      explain: 'Deployment: Versionen/Updates + feste Replikazahl. Nach Metriken skaliert der HPA.',
    },
    {
      id: 'm24-q3', kind: 'choice', concepts: ['dep.rollout', 'rs.selfheal'],
      prompt: 'Ein Update bricht ab, weil die neue Version nicht startet. Warum ist ein schneller Rückschritt möglich?',
      options: [
        { text: 'Das alte ReplicaSet existiert weiter (mit 0 Replikas) und kann wieder hochskaliert werden.', why: '' },
        { text: 'Kubernetes speichert Kopien aller Pods auf dem Control Plane.', why: 'Es werden keine Pod-Kopien gespeichert, sondern ReplicaSet-Objekte mit ihrem Template.' },
        { text: 'Der Scheduler merkt sich die alten Nodes.', why: 'Der Scheduler hat damit nichts zu tun.' },
        { text: 'Weil beim Update erst alle Pods gelöscht werden und dann neu gestartet.', why: 'Das wäre die Strategie `Recreate` – mit Ausfallzeit, nicht der Normalfall.' },
      ],
      correct: 0, hint: 'Was bleibt vom alten Stand erhalten?', explain: 'Das alte ReplicaSet enthält das alte Pod-Template. Ein Rollback skaliert es hoch und das neue herunter.',
    },
  ],
  reward: { xp: 150, credits: 45, item: 'Rollout-Hebel', lore: 'Der Hebel rastet ein, und über der Halle gleitet eine Kapselwelle sanft in die nächste: Version 1 verschwindet Pod um Pod, Version 2 füllt die Lücken. Kein Stillstand. Aber das System meldet Auffälligkeiten – du sollst es auch unter Druck beherrschen.' },
  summary: [
    'Deployment → ReplicaSet → Pod. `kubectl get all` zeigt alle Schichten.',
    'Manifest wie beim ReplicaSet, aber `kind: Deployment`; `replicas`/`selector`/`template` alle unter `spec`; Selektor muss zu den Template-Labels passen.',
    'Template-Änderung = neues ReplicaSet + Rolling Update; altes ReplicaSet bleibt (0 Replikas) für Rollbacks. Nach Last skaliert der HPA, nicht das Deployment.',
  ],
}
