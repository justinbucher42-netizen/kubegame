import type { Mission } from '../../core/types'

const NODES6 = [
  { name: 'cp-01', role: 'control-plane' as const },
  { name: 'node01', labels: { color: 'blue' }, taints: ['color=blue:NoSchedule'] },
  { name: 'node02' }, { name: 'node03' },
]
const BLUE = 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: blue-app\n  labels:\n    app: blue-app\nspec:\n  containers:\n  - name: app\n    image: nginx\n  tolerations:\n  - key: color\n    operator: Equal\n    value: blue\n    effect: NoSchedule\n  nodeSelector:\n    color: green\n'
const WEB = 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: web\n  labels:\n    app: web\nspec:\n  containers:\n  - name: nginx\n    image: nginx\n'

export const m56: Mission = {
  id: 'm-5-6', zoneId: 'z05', order: 6, title: 'Dedizierte Nodes: Taints + Affinity', sourceId: '2.6', difficulty: 3, minutes: 25,
  alert: 'ORBITAL-WERFT · Drei Teams, drei Farben, ein Cluster. Fremde Pods parken auf den blauen Docks, und blaue Pods landen auf fremden. Beides muss aufhören.',
  briefing: 'Taints halten fremde Pods fern, aber ziehen die eigenen nicht an. Node Affinity zieht Pods an, hält aber niemanden fern. Erst die **Kombination** reserviert Nodes wirklich für bestimmte Pods. Du baust genau das – und prüfst, was jede Hälfte allein leistet.',
  concepts: [
    { id: 'combo.halves', title: 'Taint = Abstoßen, Affinity = Anziehen', skill: 'scheduling', summary: 'Ein Taint (+Toleration) sagt: „Wer nicht tolerieren kann, bleibt draußen.“ nodeSelector/Affinity sagt: „Ich will nur dorthin.“ Jede Hälfte löst genau die **halbe** Aufgabe.' },
    { id: 'combo.dedicated', title: 'Dedizierte Nodes einrichten', skill: 'scheduling', summary: 'Vier Schritte: Nodes **labeln**, Nodes **tainten**, im Pod **tolerieren**, im Pod **selektieren** (nodeSelector oder Affinity). Danach: nur eigene Pods auf den Nodes, eigene Pods nur auf diesen Nodes.' },
    { id: 'combo.failures', title: 'Fehlerbilder erkennen', skill: 'troubleshooting', summary: 'Nur Toleration → Pod kann auf **beliebigem** Node landen. Nur Selector → Fremde Pods dürfen weiter auf die Nodes. Selector ohne Label am Node → Pending. Toleration vergessen → Pending (untolerated taint).' },
    { id: 'combo.choose', title: 'Das richtige Werkzeug wählen', skill: 'scheduling', summary: 'Fernhalten: Taints. Anziehen/Auswählen: Labels + nodeSelector/Affinity. Konkreten Node erzwingen: `nodeName` (umgeht den Scheduler). Dedizieren: Taint **und** Affinity.' },
  ],
  theory: [
    {
      title: 'Zwei Hälften, eine Lösung', level: 'basics',
      blocks: [
        { t: 'callout', kind: 'why', title: 'Das Szenario der Quelle', md: 'Drei Farben (Blue, Red, Green) und ein Cluster. Ziel: Blaue Pods **nur** auf blauen Nodes, und blaue Nodes **nur** für blaue Pods. Mit Taints allein kann ein blauer Pod auf einem neutralen Node landen; mit Affinity allein kann ein fremder Pod auf dem blauen Node landen.' },
        { t: 'compare', head: ['Mechanismus', 'Hält fremde Pods fern?', 'Zieht eigene Pods an?'], rows: [
          ['nur Taint + Toleration', 'ja', 'nein – eigene Pods dürfen auch woanders hin'],
          ['nur Label + nodeSelector/Affinity', 'nein – fremde Pods dürfen mit auf den Node', 'ja'],
          ['**beides**', 'ja', 'ja'],
        ] },
        { t: 'diagram', id: 'sched-sim', variant: 'combo', caption: 'Schalte Toleration, nodeSelector und Taints durch und beobachte, wo der Pod landen kann.' },
      ],
    },
    {
      title: 'Dedizierte Nodes einrichten', level: 'basics',
      blocks: [
        { t: 'steps', steps: [
          { title: '1 · Node labeln', md: '`kubectl label nodes node01 color=blue`' },
          { title: '2 · Node tainten', md: '`kubectl taint nodes node01 color=blue:NoSchedule`' },
          { title: '3 · Pod: tolerieren', md: '`tolerations:` mit `key: color`, `operator: Equal`, `value: blue`, `effect: NoSchedule`' },
          { title: '4 · Pod: auswählen', md: '`nodeSelector: {color: blue}` (oder Node Affinity mit `In [blue]`)' },
          { title: '5 · Prüfen', md: '`kubectl get pods -o wide` – und ein neutraler Test-Pod darf **nicht** auf `node01` landen.' },
        ] },
        { t: 'code', lang: 'yaml', code: 'spec:\n  containers:\n  - name: app\n    image: nginx\n  tolerations:\n  - key: color\n    operator: Equal\n    value: blue\n    effect: NoSchedule\n  nodeSelector:\n    color: blue' },
        { t: 'callout', kind: 'best', title: 'In der Praxis', md: 'Dedizierte Nodes (GPU, Teams, Compliance) setzt man oft mit **Admission-Mechanismen** oder Policies um, die Toleration und Selector automatisch in Pods einfügen – so vergisst niemand eine Hälfte. Der Taint-Schlüssel sollte einen Präfix tragen (z. B. `team.example.com/blue`).' },
      ],
    },
    {
      title: 'Welches Werkzeug wofür?', level: 'advanced',
      blocks: [
        { t: 'compare', head: ['Ziel', 'Werkzeug'], rows: [
          ['Pod auf **genau diesen** Node festnageln', '`nodeName` (umgeht Scheduler **und** NoSchedule-Taints)'],
          ['Pod auf Nodes mit bestimmter Eigenschaft', 'Label + `nodeSelector`'],
          ['ODER/NICHT/Zahlen/Präferenzen', 'Node Affinity'],
          ['Nodes für andere sperren', 'Taints'],
          ['Nodes **exklusiv** reservieren', 'Taint **+** Toleration **+** Label **+** Selector/Affinity'],
        ] },
        { t: 'callout', kind: 'pitfall', title: 'Wartung vs. Dedizieren', md: 'Für Wartung gibt es `kubectl cordon` und `kubectl drain` (Sektor „Cluster-Wartung“) – sie arbeiten mit dem Taint `node.kubernetes.io/unschedulable`. Dedizierte Nodes brauchen eigene Taints.' },
        { t: 'callout', kind: 'source', title: 'Hinweis zur Quelle', md: 'Die Quelle skizziert die Kombination nur als Idee (ohne Manifest). Die YAML-Beispiele hier sind eigene, getestete Ergänzungen. Außerdem: Eine harte `required`-Affinity statt `nodeSelector` funktioniert ebenso.' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm56-c1', kind: 'lab', concepts: ['combo.dedicated', 'combo.failures', 'combo.halves'],
      prompt: '`node01` ist **blau** reserviert (Label `color=blue` und Taint `color=blue:NoSchedule`). Lege `web.yml` (neutraler Pod) und `blue.yml` an. `blue-app` hängt in Pending – finde mit `describe` heraus, warum, und repariere die Datei per `sed -i`. Am Ende: `blue-app` auf `node01`, `web` **nicht** auf `node01`.',
      seed: { nodes: NODES6, files: { 'blue.yml': { text: BLUE, kind: 'Pod' }, 'web.yml': { text: WEB, kind: 'Pod' } } },
      goals: [
        { text: 'Du hast die Pending-Ursache gelesen', goal: { t: 'ran', re: '^kubectl describe pod blue-app$' } },
        { text: '`blue-app` läuft auf `node01`', goal: { t: 'podOn', pod: 'blue-app', node: 'node01' } },
        { text: 'Kein `web`-Pod läuft auf `node01`', goal: { t: 'noPodOn', node: 'node01', label: ['app', 'web'] } },
      ],
      solution: ['kubectl apply -f web.yml', 'kubectl apply -f blue.yml', 'kubectl describe pod blue-app', "sed -i 's/green/blue/' blue.yml", 'kubectl delete pod blue-app', 'kubectl apply -f blue.yml', 'kubectl get pods -o wide'],
      hint: 'Der nodeSelector verlangt `color=green` – das gibt es nicht. Pods sind unveränderlich: nach der Reparatur Pod löschen und neu anlegen.',
      explain: 'Der Taint hält `web` fern (keine Toleration), der Selector zieht `blue-app` an – aber mit dem falschen Wert (`green`). Nach `sed` und Neuanlage landen beide dort, wo sie hingehören.',
    },
    {
      id: 'm56-c2', kind: 'lab', concepts: ['combo.failures', 'combo.halves'],
      prompt: '`blue-lite.yml` hat **nur** den nodeSelector `color=blue` – ohne Toleration. Lege den Pod an und erkläre dir die Meldung. Löse die Blockade, indem du den Taint von `node01` entfernst – danach soll der Pod auf `node01` laufen. (Im Alltag würdest du stattdessen dem Pod die Toleration geben, damit der Node für andere gesperrt bleibt.)',
      seed: { nodes: NODES6, files: { 'blue-lite.yml': { text: 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: blue-lite\n  labels:\n    app: blue-lite\nspec:\n  containers:\n  - name: app\n    image: nginx\n  nodeSelector:\n    color: blue\n', kind: 'Pod' } } },
      goals: [
        { text: 'Du hast `describe pod blue-lite` gelesen', goal: { t: 'ran', re: '^kubectl describe pod blue-lite$' } },
        { text: 'Der Taint `color` ist von `node01` entfernt', goal: { t: 'nodeTaint', node: 'node01', key: 'color', has: false } },
        { text: '`blue-lite` läuft auf `node01`', goal: { t: 'podOn', pod: 'blue-lite', node: 'node01' } },
      ],
      solution: ['kubectl apply -f blue-lite.yml', 'kubectl describe pod blue-lite', 'kubectl taint nodes node01 color=blue:NoSchedule-', 'kubectl get pods -o wide'],
      hint: 'Selector ohne Toleration: Der Node passt, aber der Taint lässt den Pod nicht zu. Entfernen: Effekt mit `-` am Ende.',
      explain: 'Die Meldung lautet `1 node(s) had untolerated taint {color: blue}` plus `didn\'t match` für die anderen. Den Taint zu entfernen löst das Symptom – im Alltag würdest du stattdessen die Toleration im Pod ergänzen.',
    },
    {
      id: 'm56-c3', kind: 'order', concepts: ['combo.dedicated'],
      prompt: 'Bringe die Schritte zum Reservieren von `node01` für blaue Pods in eine sinnvolle Reihenfolge.',
      items: [
        '`kubectl label nodes node01 color=blue`',
        '`kubectl taint nodes node01 color=blue:NoSchedule`',
        'Pod-Manifest: `tolerations` für `color=blue` ergänzen',
        'Pod-Manifest: `nodeSelector: color: blue` ergänzen',
        'Pod anwenden und mit `kubectl get pods -o wide` den Node prüfen',
      ],
      hint: 'Erst Node vorbereiten (Label vor Taint), dann Pod, dann prüfen.',
      explain: 'Label und Taint am Node, dann die beiden Pod-Hälften, am Ende Verifikation. Reihenfolge Label/Taint ist egal, solange beides vor dem produktiven Pod steht.',
    },
    {
      id: 'm56-c4', kind: 'classify', concepts: ['combo.halves', 'combo.failures'],
      prompt: 'Was leistet welcher Mechanismus **allein**?',
      categories: ['Hält fremde Pods fern', 'Zieht eigene Pods an', 'Weder noch'],
      items: [
        { text: 'Taint auf dem Node', cat: 0, why: 'Pods ohne Toleration werden abgewiesen.' },
        { text: 'Toleration im Pod', cat: 2, why: 'Erlaubt nur – zieht nichts an und hält nichts fern.' },
        { text: 'Label am Node', cat: 2, why: 'Ein Label allein beeinflusst nichts.' },
        { text: 'nodeSelector im Pod', cat: 1, why: 'Der Pod will nur zu passenden Nodes.' },
        { text: 'Node Affinity (required)', cat: 1, why: 'Wie nodeSelector, nur ausdrucksstärker.' },
      ],
      hint: 'Taint wirkt am Node, Selector/Affinity am Pod, Toleration/Label sind Voraussetzungen.',
      explain: 'Fernhalten = Taint; Anziehen = Selector/Affinity; Toleration und Label sind passive Gegenstücke.',
    },
    {
      id: 'm56-c5', kind: 'terminal', concepts: ['combo.dedicated', 'combo.halves'],
      prompt: 'Reserviere `node01` per Taint für blaue Pods: Schlüssel `color`, Wert `blue`, Effekt `NoSchedule`.',
      accept: ['^kubectl taint nodes? node01 color=blue:NoSchedule$'],
      example: 'kubectl taint nodes node01 color=blue:NoSchedule',
      output: 'node/node01 tainted',
      near: [{ re: '^kubectl label', msg: 'Ein Label zieht an, aber der Taint stößt ab – gefragt ist `taint`.' }, { re: 'color=blue$', msg: 'Es fehlt der Effekt (`:NoSchedule`).' }],
      hint: '`kubectl taint nodes NODE key=value:Effect`.',
      explain: 'Der Taint ist die „Sperre“. Der Pod braucht anschließend die passende Toleration.',
    },
    {
      id: 'm56-c6', kind: 'yaml', concepts: ['combo.dedicated', 'combo.failures'],
      prompt: 'Dieser Pod soll **nur** auf die blauen Nodes und sie auch betreten dürfen. Finde drei Fehler (Taint: `color=blue:NoSchedule`, Node-Label: `color=blue`).',
      code: 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: blue-app\nspec:\n  containers:\n  - name: app\n    image: nginx\n  tolerations:\n  - key: color\n    operator: Equal\n    value: Blue\n    effect: NoExecute\n  nodeSelector:\n    colour: blue',
      bugs: [
        { line: 12, why: 'Label- und Taint-Werte sind case-sensitiv: Der Taint trägt `blue`, nicht `Blue`.', fixes: ['    value: Blue', '    value: blue', '    value: "*"'], fix: 1 },
        { line: 13, why: 'Der Taint hat den Effekt `NoSchedule`; die Toleration muss den Effekt treffen (oder `effect` weglassen).', fixes: ['    effect: NoExecute', '    effect: NoSchedule', '    effect: Block'], fix: 1 },
        { line: 15, why: 'Der Label-Schlüssel am Node heißt `color`, nicht `colour`.', fixes: ['    colour: blue', '    color: blue', '    Color: blue'], fix: 1 },
      ],
      hint: 'Vergleiche Effekt und Label-Schlüssel mit den Node-Einstellungen aus dieser Mission.',
      explain: 'Toleration muss zum Effekt des Taints passen (`NoSchedule`), und der nodeSelector muss den exakten Label-Schlüssel nennen (`color`).',
    },
  ],
  quiz: [
    {
      id: 'm56-q1', kind: 'diagnose', concepts: ['combo.failures', 'combo.halves'],
      prompt: 'Auf dem reservierten `node01` läuft ein fremder Pod. Wie kam er dorthin?',
      scenario: 'Du hast `node01` mit `color=blue` gelabelt und blaue Pods mit `nodeSelector: color=blue` versehen. Der Pod `report` (Team Rot) steht trotzdem auf `node01`.',
      needClues: 2,
      commands: [
        { label: 'kubectl describe node node01', re: '^kubectl describe nodes? node01$', out: 'Name:     node01\nLabels:   color=blue\nTaints:   <none>', clue: true },
        { label: 'kubectl get pod report -o yaml', re: '^kubectl get pods? report -o yaml$', out: 'spec:\n  containers:\n  - name: app\n  # keine nodeSelector, keine nodeName, keine Tolerations', clue: true },
        { label: 'kubectl get pods -o wide', re: '^kubectl get pods? -o wide$', out: 'NAME     READY  STATUS   NODE\nreport   1/1    Running  node01' },
        { label: 'kubectl get nodes', re: '^kubectl get nodes?$', out: 'NAME     STATUS\nnode01   Ready' },
      ],
      question: 'Warum darf `report` auf `node01` laufen?',
      options: [
        { text: 'Der Node trägt keinen Taint: Das Label zieht nur blaue Pods an, hält aber niemanden fern. Fehlt der Taint, kann jeder Pod dorthin.', why: '' },
        { text: 'Der Pod hat eine versteckte Toleration.', why: 'Das YAML zeigt keine.' },
        { text: 'Das Label `color=blue` erlaubt allen Pods den Zutritt.', why: 'Labels sperren nichts.' },
        { text: 'Der Scheduler ignoriert Labels.', why: 'Er wertet sie aus – aber nur für Pods, die einen Selector haben.' },
      ],
      correct: 0, hint: 'Suche nach der „Sperre“.', explain: 'Nur Taints halten fremde Pods ab. Ergänze `kubectl taint nodes node01 color=blue:NoSchedule` und die Toleration im blauen Pod; bereits laufende fremde Pods bleiben bei NoSchedule bestehen (nur NoExecute verdrängt).',
    },
    {
      id: 'm56-q2', kind: 'choice', concepts: ['combo.choose', 'combo.halves'],
      prompt: 'Welches Setup reserviert GPU-Nodes **exklusiv** für ML-Pods?',
      options: [
        { text: 'Label + Taint am Node; Toleration + nodeSelector/Affinity im ML-Pod.', why: '' },
        { text: 'Nur ein Taint am Node und eine Toleration im ML-Pod.', why: 'ML-Pods könnten auch auf normalen Nodes landen.' },
        { text: 'Nur ein Label und ein nodeSelector.', why: 'Andere Pods dürfen weiterhin auf die GPU-Nodes.' },
        { text: '`nodeName` in jedem Pod.', why: 'Umgeht den Scheduler und die Taints – fragil, kein Reservieren.' },
      ],
      correct: 0, hint: 'Beide Richtungen müssen abgedeckt sein.', explain: 'Fernhalten (Taint) und Anziehen (Selector/Affinity) zusammen ergeben echte Exklusivität.',
    },
    {
      id: 'm56-q3', kind: 'multi', concepts: ['combo.choose', 'combo.failures', 'combo.dedicated'],
      prompt: 'Welche Aussagen zu dedizierten Nodes stimmen?',
      options: [
        { text: 'Eine Toleration verhindert nicht, dass der Pod auch auf ungetainteten Nodes landet.', correct: true, why: 'Sie erlaubt nur.' },
        { text: 'Ein nodeSelector auf ein nicht vorhandenes Label führt zu Pending.', correct: true, why: 'Es ist eine harte Bedingung.' },
        { text: 'Bereits laufende Pods verlassen einen Node, sobald ein `NoSchedule`-Taint gesetzt wird.', correct: false, why: 'Nur `NoExecute` verdrängt laufende Pods.' },
        { text: '`nodeName` respektiert NoSchedule-Taints.', correct: false, why: 'Mit `nodeName` wird der Scheduler umgangen, NoSchedule greift nicht.' },
      ],
      hint: 'Zwei Aussagen stimmen.', explain: 'Toleration erlaubt nur; Selector ist hart; NoSchedule wirkt nur auf neue Platzierungen; nodeName umgeht den Scheduler.',
    },
  ],
  reward: { xp: 200, credits: 60, item: 'Farb-Schlüssel', lore: 'Jede Farbe hat ihr Dock, und kein Fremder parkt mehr auf fremdem Grund. Die Orbital-Werft ist ordentlich – doch ein eigener Lotse ist nötig, wenn die Standardregeln nicht genügen. Zuerst aber: das Abschlussgefecht um die Sperrzone.' },
  summary: [
    'Taint + Toleration **hält fern**, Label + nodeSelector/Affinity **zieht an** – dedizierte Nodes brauchen beides.',
    'Typische Fehler: nur Toleration (Pod kann überall hin), nur Selector (Fremde drängen mit auf den Node), falscher Label-Schlüssel/Wert (Pending).',
    '`nodeName` umgeht Scheduler und NoSchedule-Taints; NoSchedule verdrängt keine laufenden Pods, NoExecute schon.',
  ],
}
