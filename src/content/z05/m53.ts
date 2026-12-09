import type { Mission } from '../../core/types'

const NODES = [{ name: 'cp-01', role: 'control-plane' as const }, { name: 'node01' }, { name: 'node02' }]
const GPU_POD = 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: gpu-job\n  labels:\n    app: gpu-job\nspec:\n  containers:\n  - name: trainer\n    image: trainer\n'

export const m53: Mission = {
  id: 'm-5-3', zoneId: 'z05', order: 3, title: 'Taints und Tolerations: Dock-Sperren', sourceId: '2.3', difficulty: 3, minutes: 25,
  alert: 'ORBITAL-WERFT · Die GPU-Docks gehören dem KI-Team. Jemand hat dort einen Webserver geparkt – und die Trainingsjobs finden keinen Platz mehr.',
  briefing: 'Mit Taints markierst du Nodes als „nicht für jeden“. Nur Pods mit passender Toleration dürfen dort landen. Du lernst die drei Effekte, die kubectl-Befehle, das Schreiben von Tolerations und – wichtig – was Taints **nicht** leisten.',
  concepts: [
    { id: 'taint.concept', title: 'Taints stoßen ab, Tolerations erlauben', skill: 'scheduling', summary: 'Ein Taint am Node weist Pods ab, die ihn nicht tolerieren. Eine Toleration am Pod erlaubt (nicht erzwingt!) die Platzierung auf einem getainteten Node. Pods ohne Toleration dürfen weiterhin auf ungetainteten Nodes laufen.' },
    { id: 'taint.effects', title: 'NoSchedule, PreferNoSchedule, NoExecute', skill: 'scheduling', summary: 'NoSchedule: keine neuen Pods ohne Toleration. PreferNoSchedule: möglichst nicht (weiche Regel). NoExecute: zusätzlich werden bereits laufende Pods ohne Toleration verdrängt.' },
    { id: 'taint.cli', title: 'Taints verwalten mit kubectl', skill: 'operations', summary: '`kubectl taint nodes NODE key=value:Effect` setzt, `…Effect-` entfernt einen Taint. `kubectl describe node` zeigt `Taints:`.' },
    { id: 'taint.tolerations', title: 'Tolerations im Pod schreiben', skill: 'scheduling', summary: 'Unter `spec.tolerations`: `key`, `operator` (`Equal` mit `value`, oder `Exists`), `effect`. Eine Toleration passt nur, wenn Schlüssel, Wert (bei Equal) und Effekt zum Taint passen; ohne Schlüssel + `Exists` toleriert sie alles.' },
    { id: 'taint.limits', title: 'Grenzen und Sonderfälle', skill: 'scheduling', summary: 'Taints garantieren nicht, dass ein Pod auf „seinem“ Node landet (dafür Node Affinity). Der Control Plane trägt standardmäßig `node-role.kubernetes.io/control-plane:NoSchedule`; Kubernetes setzt bei Problemen automatisch Taints (`not-ready`, `unreachable`); `tolerationSeconds` begrenzt die Duldung bei NoExecute.' },
  ],
  theory: [
    {
      title: 'Das Prinzip: Taint am Node, Toleration am Pod', level: 'basics',
      blocks: [
        { t: 'callout', kind: 'why', title: 'Das Problem', md: 'Nicht jeder Node soll jeden Pod aufnehmen: GPU-Maschinen für KI-Jobs, Nodes eines Teams, Maschinen in Wartung, der Control Plane. Der Scheduler braucht eine Möglichkeit, Nodes **abzuschirmen**. Ein **Taint** ist eine Markierung am Node, die jeden Pod abweist, der sie nicht ausdrücklich **toleriert**.' },
        { t: 'diagram', id: 'sched-sim', variant: 'taints', caption: 'Schalte Taints auf den Nodes und die Toleration des Pods um. Beachte: Ohne Taint auf einem Node bleibt er für alle Pods offen.' },
        { t: 'text', md: 'Wichtig ist die **Richtung**: Der Node **stößt ab**, der Pod **darf trotzdem**. Eine Toleration ist eine Eintrittskarte, kein Befehl. Ein Pod mit Toleration kann ebenso auf einem **ungetainteten** Node landen – der Scheduler entscheidet unter allen erlaubten Nodes. Wer einen Pod **auf** bestimmte Nodes **zwingen** will, braucht zusätzlich Node Affinity (Mission 5 und 6).' },
        { t: 'callout', kind: 'source', title: 'Zur Quelle', md: 'Die Quelle nennt als Beispiel Pods A–E auf fünf Nodes und stellt fest, dass Tolerations „nicht garantieren“, wo ein Pod landet. Genau das ist der Kern: **Taints/Tolerations steuern, wer nicht darf – nicht, wohin jemand muss.**' },
      ],
    },
    {
      title: 'Die drei Effekte und kubectl taint', level: 'basics',
      blocks: [
        { t: 'compare', head: ['Effekt', 'Neue Pods ohne Toleration', 'Laufende Pods ohne Toleration'], rows: [
          ['`NoSchedule`', '**nicht** auf diesen Node', 'bleiben unberührt'],
          ['`PreferNoSchedule`', 'möglichst nicht (weiche Regel, Scheduler darf trotzdem)', 'bleiben unberührt'],
          ['`NoExecute`', '**nicht** auf diesen Node', '**werden verdrängt** (evicted)'],
        ] },
        { t: 'code', lang: 'bash', code: 'kubectl taint nodes node01 app=blue:NoSchedule      # setzen: key=value:Effekt\nkubectl taint nodes node01 app=blue:NoSchedule-     # entfernen: Minus am Ende\nkubectl taint nodes node01 gpu:NoSchedule           # Wert ist optional\nkubectl describe node node01 | grep Taints\nkubectl describe node node01                        # Zeile "Taints:"' },
        { t: 'callout', kind: 'pitfall', title: 'NoExecute wirkt sofort', md: 'Ein `NoExecute`-Taint wirft **sofort** alle Pods ohne passende Toleration vom Node (Controller-gesteuerte Pods werden auf anderen Nodes neu erstellt; **Einzel-Pods ohne Controller sind weg**). Bei `NoSchedule` bleibt alles Laufende unangetastet – nur Neues wird abgewiesen.' },
        { t: 'diagram', id: 'kubectl-lab', variant: 'empty', caption: 'Das freie Labor kennt keine Nodes mit Taints – die Aufgaben dieser Mission stellen dir passende Umgebungen bereit.' },
      ],
    },
    {
      title: 'Tolerations im Pod', level: 'basics',
      blocks: [
        { t: 'code', lang: 'yaml', code: 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: myapp-pod\nspec:\n  containers:\n  - name: nginx-container\n    image: nginx\n  tolerations:\n  - key: "app"\n    operator: "Equal"\n    value: "blue"\n    effect: "NoSchedule"' },
        { t: 'compare', head: ['Feld', 'Bedeutung'], rows: [
          ['`key`', 'Schlüssel des Taints (leer + `Exists` = alles tolerieren)'],
          ['`operator`', '`Equal` (Standard): Wert muss übereinstimmen · `Exists`: Schlüssel genügt, **kein** `value`'],
          ['`value`', 'Wert des Taints (nur bei `Equal`)'],
          ['`effect`', 'Effekt des Taints; leer = alle Effekte dieses Schlüssels'],
          ['`tolerationSeconds`', 'nur für `NoExecute`: so lange darf der Pod noch bleiben'],
        ] },
        { t: 'callout', kind: 'source', title: 'Präzisierung zur Quelle', md: 'Die Quelle sagt, alle Toleration-Felder stünden „in Anführungszeichen“. Nötig sind Anführungszeichen nur für Werte, die YAML sonst missversteht (z. B. `"true"`, `"1.5"`); `key: app` und `value: blue` funktionieren genauso. Ein Taint wird erst toleriert, wenn **Schlüssel, Wert (bei Equal) und Effekt** passen – eine Toleration für `app=green:NoSchedule` hilft gegen einen Taint `app=blue:NoSchedule` nicht.' },
        { t: 'callout', kind: 'best', title: 'Toleration für alle Effekte eines Schlüssels', md: 'Lässt du `effect` weg, gilt die Toleration für **alle** Effekte des Schlüssels. `operator: Exists` ohne Schlüssel toleriert **jeden** Taint – das nutzen z. B. Cluster-Dienste wie DaemonSets für Netzwerk oder Logging, die überall laufen müssen (Mission in Sektor 6).' },
      ],
    },
    {
      title: 'Grenzen, Control Plane und automatische Taints', level: 'advanced',
      blocks: [
        { t: 'text', md: 'Der **Control-Plane-Node** trägt standardmäßig den Taint `node-role.kubernetes.io/control-plane:NoSchedule` – deshalb laufen normale Pods nur auf Workern. Die Komponenten des Control Planes tolerieren ihn. In Single-Node-Clustern (minikube, Entwicklung) wird er oft entfernt.' },
        { t: 'callout', kind: 'source', title: 'Präzisierung zur Quelle', md: 'Die Quelle spricht vom „Master-Node“. Der heutige Taint heißt **`node-role.kubernetes.io/control-plane:NoSchedule`**; der ältere Schlüssel `node-role.kubernetes.io/master` ist veraltet (Begriff „master“ ersetzt).' },
        { t: 'callout', kind: 'internal', title: 'Automatische Taints', md: 'Der Node-Controller setzt bei Problemen selbst Taints, z. B. `node.kubernetes.io/not-ready` oder `node.kubernetes.io/unreachable` (Effekt `NoExecute`), `…/memory-pressure`, `…/disk-pressure`. Jeder Pod erhält standardmäßig Tolerations für `not-ready` und `unreachable` mit **`tolerationSeconds: 300`** – deshalb werden Pods eines ausgefallenen Nodes erst nach rund fünf Minuten verdrängt (daher auch die Dauer in Sektor 1).' },
        { t: 'callout', kind: 'pitfall', title: 'Taint allein reicht für „dedizierte Nodes“ nicht', md: 'Wenn die GPU-Nodes **nur** dem KI-Team gehören sollen, genügt der Taint nicht: Er hält **fremde** Pods fern, zwingt aber die **eigenen** Pods nicht auf diese Nodes. Dafür kommt noch Node Affinity oder ein nodeSelector dazu (Mission 6).' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm53-c1', kind: 'classify', concepts: ['taint.effects', 'taint.concept'],
      prompt: 'Welcher Effekt passt zur Anforderung?',
      categories: ['NoSchedule', 'PreferNoSchedule', 'NoExecute'],
      items: [
        { text: 'Node für Wartung sperren, aber laufende Pods in Ruhe lassen', cat: 0, why: 'Nur Neues wird abgewiesen.' },
        { text: 'Node möglichst meiden, aber bei Engpass notfalls nutzen', cat: 1, why: 'Weiche Präferenz.' },
        { text: 'Alle nicht berechtigten Pods sofort vom Node entfernen', cat: 2, why: 'Verdrängt Laufende.' },
        { text: 'Dedizierte GPU-Nodes: fremde Pods sollen gar nicht erst starten', cat: 0, why: 'Klassischer NoSchedule-Einsatz.' },
        { text: 'Node ist unerreichbar: Pods sollen nach Frist woanders neu starten', cat: 2, why: 'Der automatische `unreachable`-Taint nutzt NoExecute.' },
      ],
      hint: 'Frage dich, ob Laufendes betroffen sein soll und wie strikt.',
      explain: 'NoSchedule betrifft nur neue Pods, PreferNoSchedule ist weich, NoExecute verdrängt auch laufende Pods.',
    },
    {
      id: 'm53-c2', kind: 'terminal', concepts: ['taint.cli'],
      prompt: 'Der Node `node01` soll nur noch Pods aufnehmen, die `app=blue` tolerieren. Setze den Taint `app=blue` mit dem Effekt `NoSchedule`.',
      accept: ['^kubectl taint nodes? node01 app=blue:NoSchedule$'],
      example: 'kubectl taint nodes node01 app=blue:NoSchedule',
      output: 'node/node01 tainted',
      near: [{ re: 'app=blue:NoSchedule-', msg: 'Das Minus am Ende **entfernt** den Taint. Zum Setzen lässt du es weg.' }, { re: 'app=blue NoSchedule|app=blue,NoSchedule', msg: 'Schlüssel=Wert und Effekt werden durch einen Doppelpunkt getrennt: `app=blue:NoSchedule`.' }, { re: 'kubectl (label|annotate)', msg: 'Labels und Annotations sind etwas anderes. Taints setzt man mit `kubectl taint`.' }],
      hint: 'Format: key=value:Effekt.',
      explain: '`kubectl taint nodes NODE key=value:Effekt` – hier `app=blue:NoSchedule`.',
    },
    {
      id: 'm53-c3', kind: 'terminal', concepts: ['taint.cli'],
      prompt: 'Die Wartung ist vorbei. Entferne den Taint `app=blue:NoSchedule` von `node01` wieder.',
      accept: ['^kubectl taint nodes? node01 app=blue:NoSchedule-$', '^kubectl taint nodes? node01 app:NoSchedule-$', '^kubectl taint nodes? node01 app-$'],
      example: 'kubectl taint nodes node01 app=blue:NoSchedule-',
      output: 'node/node01 untainted',
      near: [{ re: '^kubectl taint nodes? node01 app=blue:NoSchedule$', msg: 'Ohne Minus am Ende setzt du den Taint erneut.' }, { re: 'delete|remove|untaint', msg: 'Es gibt keinen `untaint`-Befehl: Der Taint wird mit `kubectl taint … -` (Minus am Ende) entfernt.' }],
      hint: 'Ein Minuszeichen hinter der Taint-Angabe.',
      explain: '`kubectl taint nodes node01 app=blue:NoSchedule-` entfernt den Taint (auch `app-` entfernt alle Taints mit diesem Schlüssel).',
    },
    {
      id: 'm53-c4', kind: 'lab', concepts: ['taint.effects', 'taint.cli', 'taint.concept'],
      prompt: '`node01` und `node02` führen je 2 Pods von `web`. `node01` geht in Wartung: Es sollen **keine neuen Pods** mehr dorthin – die laufenden dürfen bleiben. Setze `maint=true:NoSchedule` auf `node01`, skaliere `web` auf 6 Replikas und prüfe mit `kubectl get pods -o wide`, wo die neuen Pods liegen.',
      seed: { nodes: NODES, deployments: [{ name: 'web', image: 'nginx', replicas: 4 }] },
      goals: [
        { text: '`node01` trägt den Taint `maint:NoSchedule`', goal: { t: 'nodeTaint', node: 'node01', key: 'maint', has: true, effect: 'NoSchedule' } },
        { text: '`web` läuft mit 6 Replikas', goal: { t: 'deploy', name: 'web', image: 'nginx', replicas: 6 } },
        { text: 'Du hast die Verteilung geprüft (`get pods -o wide`)', goal: { t: 'ran', re: '^kubectl get pods? -o wide$' } },
      ],
      solution: ['kubectl get pods -o wide', 'kubectl taint nodes node01 maint=true:NoSchedule', 'kubectl scale deployment web --replicas=6', 'kubectl get pods -o wide'],
      hint: 'Erst den Taint setzen, dann skalieren. Danach siehst du in der Spalte NODE, dass die neuen Pods nur auf `node02` landen.',
      explain: 'NoSchedule wirkt nur auf **neue** Pods: Die 2 alten Pods bleiben auf `node01`, alle 2 zusätzlichen landen auf `node02`.',
    },
    {
      id: 'm53-c5', kind: 'lab', concepts: ['taint.effects', 'taint.cli'],
      prompt: 'Diesmal ist `node01` defekt: Alle Pods müssen **sofort** von dort verschwinden. Setze auf `node01` einen Taint mit dem Effekt, der laufende Pods verdrängt (`maint=true:NoExecute`) und prüfe, dass `web` weiterhin mit 4 Pods läuft – nun alle auf `node02`.',
      seed: { nodes: NODES, deployments: [{ name: 'web', image: 'nginx', replicas: 4 }] },
      goals: [
        { text: 'Kein Pod läuft mehr auf `node01`', goal: { t: 'noPodOn', node: 'node01' } },
        { text: '`web` läuft weiterhin mit 4 Replikas', goal: { t: 'deploy', name: 'web', image: 'nginx', replicas: 4 } },
      ],
      solution: ['kubectl get pods -o wide', 'kubectl taint nodes node01 maint=true:NoExecute', 'kubectl get pods -o wide'],
      hint: 'Der verdrängende Effekt heißt `NoExecute`.',
      explain: 'NoExecute löscht Pods ohne Toleration vom Node; das ReplicaSet erstellt Ersatz, den der Scheduler auf `node02` platziert. Ein einzelner Pod ohne Controller wäre dagegen endgültig weg.',
    },
    {
      id: 'm53-c6', kind: 'lab', concepts: ['taint.cli', 'taint.limits'],
      prompt: 'Beide Worker tragen noch den Taint `maint=true:NoSchedule` – das neue Deployment `web` hängt deshalb in Pending (`kubectl get pods`, `kubectl describe pod …`: `FailedScheduling … untolerated taint`). Gib `node01` wieder frei und lass `node02` in Wartung.',
      seed: { nodes: [{ name: 'cp-01', role: 'control-plane' }, { name: 'node01', taints: ['maint=true:NoSchedule'] }, { name: 'node02', taints: ['maint=true:NoSchedule'] }], deployments: [{ name: 'web', image: 'nginx', replicas: 2 }] },
      goals: [
        { text: 'Der Taint `maint` ist von `node01` entfernt', goal: { t: 'nodeTaint', node: 'node01', key: 'maint', has: false } },
        { text: '`node02` trägt den Taint weiterhin', goal: { t: 'nodeTaint', node: 'node02', key: 'maint', has: true } },
        { text: '`web` läuft mit 2 Replikas', goal: { t: 'deploy', name: 'web', image: 'nginx', replicas: 2 } },
      ],
      solution: ['kubectl get pods', 'kubectl taint nodes node01 maint=true:NoSchedule-', 'kubectl get pods -o wide'],
      hint: 'Entfernen: derselbe Befehl wie beim Setzen, aber mit Minus am Ende. Pending-Pods starten automatisch, sobald ein Node frei ist.',
      explain: 'Sobald der Taint verschwindet, versucht der Scheduler die wartenden Pods erneut und platziert sie auf `node01`.',
    },
    {
      id: 'm53-c7', kind: 'yaml', concepts: ['taint.tolerations'],
      prompt: 'Dieser Pod soll den Taint `app=green:NoSchedule` tolerieren, aber das Manifest wird abgelehnt bzw. wirkt nicht. Finde die drei Fehler.',
      code: 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: myapp-pod\nspec:\n  containers:\n  - name: nginx-container\n    image: nginx\n  toleration:\n  - key: "app"\n    operator: "Equals"\n    value: "green"\n    effect: "NoSchedules"',
      bugs: [
        { line: 9, why: 'Das Feld heißt `tolerations` (Plural).', fixes: ['  toleration:', '  tolerations:', '  taints:'], fix: 1 },
        { line: 11, why: 'Gültige Operatoren sind `Equal` und `Exists`.', fixes: ['    operator: "Equals"', '    operator: "Equal"', '    operator: "=="'], fix: 1 },
        { line: 13, why: 'Der Effekt heißt `NoSchedule` (kein „s“).', fixes: ['    effect: "NoSchedules"', '    effect: "NoSchedule"', '    effect: "Schedule"'], fix: 1 },
      ],
      hint: 'Feldname, Operator, Effekt – jeweils exakt die Kubernetes-Schreibweise.',
      explain: '`tolerations`, `operator: Equal`, `effect: NoSchedule`.',
    },
    {
      id: 'm53-c8', kind: 'lab', concepts: ['taint.tolerations', 'taint.concept'],
      prompt: 'Beide Worker sind für das KI-Team reserviert (`dedicated=gpu:NoSchedule`). Der Pod `gpu-job` aus `pod.yml` hat keine Toleration und hängt in Pending. Ergänze sie (`sed -i \'s/containers:/tolerations:\\n  - key: dedicated\\n    operator: Equal\\n    value: gpu\\n    effect: NoSchedule\\n  containers:/\' pod.yml`), lösche den Pod und lege ihn neu an – dann läuft er.',
      seed: { nodes: [{ name: 'cp-01', role: 'control-plane' }, { name: 'node01', taints: ['dedicated=gpu:NoSchedule'] }, { name: 'node02', taints: ['dedicated=gpu:NoSchedule'] }], files: { 'pod.yml': { text: GPU_POD, kind: 'Pod' } } },
      goals: [
        { text: 'Du hast den Pod zuerst ohne Toleration angelegt und in Pending gesehen (`describe pod`)', goal: { t: 'ran', re: '^kubectl describe pod gpu-job$' } },
        { text: 'Der Pod `gpu-job` läuft auf einem der GPU-Nodes', goal: { t: 'spread', label: ['app', 'gpu-job'], nodes: ['node01', 'node02'], n: 1 } },
      ],
      solution: ['kubectl apply -f pod.yml', 'kubectl describe pod gpu-job', "sed -i 's/containers:/tolerations:\\n  - key: dedicated\\n    operator: Equal\\n    value: gpu\\n    effect: NoSchedule\\n  containers:/' pod.yml", 'kubectl replace --force -f pod.yml', 'kubectl get pods -o wide'],
      hint: 'Pods sind kaum änderbar (nur Tolerations dürfen ergänzt werden) – am einfachsten `kubectl replace --force -f pod.yml`.',
      explain: 'Ohne Toleration bleibt der Pod Pending (`untolerated taint {dedicated: gpu}`). Mit passender Toleration (Schlüssel, Wert, Effekt) darf der Scheduler die Nodes nutzen.',
    },
  ],
  quiz: [
    {
      id: 'm53-q1', kind: 'diagnose', concepts: ['taint.concept', 'taint.limits', 'taint.cli'],
      prompt: 'Neue Pods des Deployments `report` bleiben `Pending`. Finde die Ursache.',
      scenario: 'Der Cluster hat einen Control-Plane-Node und zwei Worker. Die Worker wurden gestern für das KI-Team reserviert.',
      needClues: 2,
      commands: [
        { label: 'kubectl describe pod report-7c9d8f6b5-xk2mn', re: '^kubectl describe pods? report-7c9d8f6b5-xk2mn$', out: 'Status:  Pending\nEvents:\n  Warning  FailedScheduling  default-scheduler  0/3 nodes are available: 1 node(s) had untolerated taint {node-role.kubernetes.io/control-plane: }, 2 node(s) had untolerated taint {dedicated: gpu}.', clue: true },
        { label: 'kubectl describe node node01', re: '^kubectl describe nodes? node01$', out: 'Name:     node01\nTaints:   dedicated=gpu:NoSchedule\nUnschedulable: false', clue: true },
        { label: 'kubectl get pods -A', re: '^kubectl get pods? (-A|--all-namespaces)$', out: 'NAMESPACE   NAME          READY   STATUS    AGE\nai          trainer-1     1/1     Running   1d\ndefault     report-…      0/1     Pending   3m' },
        { label: 'kubectl get nodes', re: '^kubectl get nodes?$', out: 'NAME      STATUS   ROLES           AGE\ncp-01     Ready    control-plane   9d\nnode01    Ready    <none>          9d\nnode02    Ready    <none>          9d', clue: false },
      ],
      question: 'Was ist die Ursache und wie löst du sie am besten?',
      options: [
        { text: 'Alle drei Nodes sind per Taint abgeschirmt, `report` toleriert keinen davon. Entweder einen Node ohne Taint bereitstellen oder gezielt eine passende Toleration/einen freien Worker einplanen.', why: '' },
        { text: 'Die Worker haben zu wenig CPU.', why: 'Dann stünde „Insufficient cpu“ in der Meldung.' },
        { text: 'Die Pods müssen mit `nodeName: node01` erstellt werden.', why: 'Das würde den Scheduler umgehen und die Reservierung des KI-Teams unterlaufen.' },
        { text: 'Der Scheduler ist ausgefallen.', why: 'Dann gäbe es keine `FailedScheduling`-Meldung mit Begründung.' },
      ],
      correct: 0, hint: 'Lies die FailedScheduling-Meldung Node für Node.', explain: '„untolerated taint“ nennt Schlüssel und Wert. Die Meldung zählt pro Grund die Nodes auf. Reservierte Nodes sollten nicht per nodeName umgangen werden.',
    },
    {
      id: 'm53-q2', kind: 'choice', concepts: ['taint.limits', 'taint.concept'],
      prompt: 'Du taintest `node01` mit `dedicated=gpu:NoSchedule` und gibst deinen GPU-Pods die passende Toleration. Garantiert das, dass die GPU-Pods auf `node01` landen?',
      options: [
        { text: 'Nein – sie dürfen dorthin, können aber auch auf ungetainteten Nodes laufen. Zusätzlich braucht es Node Affinity/nodeSelector.', why: '' },
        { text: 'Ja – eine Toleration zieht den Pod auf den Node.', why: 'Eine Toleration erlaubt nur, sie lenkt nicht.' },
        { text: 'Ja, aber nur bei NoExecute.', why: 'Der Effekt ändert nichts an der fehlenden Lenkung.' },
        { text: 'Nein – Tolerations funktionieren nur für Systempods.', why: 'Jeder Pod kann Tolerations haben.' },
      ],
      correct: 0, hint: 'Abstoßen ≠ Anziehen.', explain: 'Taints/Tolerations steuern, wer nicht darf. „Wer wohin muss“ regeln nodeSelector und Node Affinity.',
    },
    {
      id: 'm53-q3', kind: 'multi', concepts: ['taint.effects', 'taint.tolerations', 'taint.limits'],
      prompt: 'Welche Aussagen sind richtig?',
      options: [
        { text: 'Ein NoSchedule-Taint verdrängt bereits laufende Pods nicht.', correct: true, why: 'Nur NoExecute verdrängt.' },
        { text: '`operator: Exists` ohne Schlüssel toleriert jeden Taint.', correct: true, why: 'Wird z. B. von Cluster-Diensten genutzt.' },
        { text: 'Der Control-Plane-Node trägt standardmäßig `node-role.kubernetes.io/control-plane:NoSchedule`.', correct: true, why: 'Deshalb laufen normale Pods auf Workern.' },
        { text: 'Eine Toleration für `app=green:NoSchedule` toleriert auch `app=blue:NoSchedule`.', correct: false, why: 'Wert und Effekt müssen passen.' },
      ],
      hint: 'Drei Aussagen stimmen.',
      explain: 'NoSchedule wirkt nur auf Neues, Exists ohne Schlüssel ist ein Joker, Control-Plane-Taint ist Standard, und Tolerations müssen exakt passen.',
    },
  ],
  reward: { xp: 200, credits: 60, item: 'Taint-Siegel', lore: 'Die GPU-Docks sind gesperrt – nur wer die richtige Plakette trägt, darf ein. Aber jemand schleicht trotzdem rein: Ein fremder Pod hat sich auf Dock 2 geschmuggelt, weil er eine Toleration trägt – und gar nicht dort hingehört. Zeit, die Gegenrichtung zu lernen.' },
  summary: [
    'Taint am Node (stößt ab), Toleration am Pod (erlaubt). Beides **lenkt nicht**: Eine Toleration garantiert keine Platzierung.',
    'Effekte: **NoSchedule** (nur Neues), **PreferNoSchedule** (weich), **NoExecute** (verdrängt auch Laufendes; `tolerationSeconds`).',
    '`kubectl taint nodes N k=v:Effekt` / `…-`; Toleration: `key`, `operator` (Equal/Exists), `value`, `effect` müssen zum Taint passen. Control Plane: `node-role.kubernetes.io/control-plane:NoSchedule`.',
  ],
}
