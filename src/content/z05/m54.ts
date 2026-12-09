import type { Mission } from '../../core/types'

const NODES4 = [{ name: 'cp-01', role: 'control-plane' as const }, { name: 'node01' }, { name: 'node02' }, { name: 'node03' }]
const DATA_POD = 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: data-processor\n  labels:\n    app: data-processor\nspec:\n  containers:\n  - name: data-processor\n    image: data-processor\n  nodeSelector:\n    size: Large\n'

export const m54: Mission = {
  id: 'm-5-4', zoneId: 'z05', order: 4, title: 'nodeSelector: Der Pod wünscht sich einen Node', sourceId: '2.4', difficulty: 2, minutes: 20,
  alert: 'ORBITAL-WERFT · Der Datenverarbeiter braucht viel Arbeitsspeicher – und läuft auf dem kleinsten Dock. Er kriecht, die Queue läuft über.',
  briefing: 'Taints halten Pods fern. Jetzt geht es um die Gegenrichtung: Du lässt Pods ausdrücklich nur auf Nodes mit bestimmten Eigenschaften laufen. Der einfachste Weg ist der nodeSelector. Du lernst, Nodes zu labeln, Selektoren zu schreiben, Pending-Pods zu debuggen – und die Grenzen des Mechanismus.',
  concepts: [
    { id: 'nsel.basics', title: 'nodeSelector: Pods auf Nodes mit bestimmten Labels', skill: 'scheduling', summary: '`spec.nodeSelector` ist eine Map von Node-Labels. Der Pod läuft nur auf Nodes, die **alle** genannten Labels exakt tragen (UND). Es ist eine harte Bedingung.' },
    { id: 'nsel.label', title: 'Nodes labeln', skill: 'scheduling', summary: '`kubectl label nodes NODE key=value`, prüfen mit `kubectl get nodes --show-labels` oder `-l`. Labels beschreiben echte Eigenschaften (Größe, Disk, Zone). Es gibt Standard-Labels wie `kubernetes.io/hostname` und `topology.kubernetes.io/zone`.' },
    { id: 'nsel.pending', title: 'Kein passender Node → Pending', skill: 'troubleshooting', summary: 'Findet der Scheduler keinen Node mit allen Labels, bleibt der Pod Pending; `kubectl describe pod` zeigt `FailedScheduling … didn\'t match Pod\'s node affinity/selector`. Sobald ein Node passende Labels bekommt, wird der Pod platziert.' },
    { id: 'nsel.limits', title: 'Grenzen des nodeSelector', skill: 'scheduling', summary: 'Nur exakte Gleichheit und UND: kein ODER („Large oder Medium“), kein NICHT („nicht Small“), keine Vorlieben. Dafür gibt es Node Affinity. Die Bedingung gilt nur beim Scheduling – spätere Label-Änderungen verdrängen laufende Pods nicht.' },
  ],
  theory: [
    {
      title: 'Ein Wunsch an den Node', level: 'basics',
      blocks: [
        { t: 'callout', kind: 'why', title: 'Das Problem', md: 'Ein Cluster mit drei Workern, einer davon **größer** ausgestattet. Datenintensive Pods sollen **nur dort** laufen – sonst starten sie zufällig auf dem kleinen Node und werden langsam oder werden wegen Speichermangel beendet. Der Scheduler weiß nichts über deine Absicht, solange du sie nicht angibst.' },
        { t: 'code', lang: 'yaml', code: 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: myapp-prod\nspec:\n  containers:\n  - name: data-processor\n    image: data-processor\n  nodeSelector:\n    size: Large          # Node muss das Label size=Large tragen' },
        { t: 'diagram', id: 'sched-sim', variant: 'selector', caption: 'Wähle einen nodeSelector und beobachte die Filter-Phase: Welche Nodes bleiben übrig?' },
        { t: 'text', md: 'Der Scheduler **filtert** alle Nodes weg, die das Label nicht (mit genau diesem Wert) tragen. Mehrere Einträge im `nodeSelector` sind **UND-verknüpft**: Der Node muss **alle** Labels haben. Es ist eine **harte** Bedingung – wird sie von keinem Node erfüllt, bleibt der Pod `Pending`.' },
        { t: 'callout', kind: 'source', title: 'Zur Quelle', md: 'Die Quelle spricht von „Tags“ an Nodes – in Kubernetes heißen sie **Labels**. Beachte: Wert und Schlüssel sind **case-sensitiv** (`size=Large` ≠ `size=large`).' },
      ],
    },
    {
      title: 'Nodes labeln und finden', level: 'basics',
      blocks: [
        { t: 'code', lang: 'bash', code: 'kubectl label nodes node02 size=Large         # Label setzen\nkubectl label nodes node02 size=Medium --overwrite   # ändern\nkubectl label nodes node02 size-               # entfernen\nkubectl get nodes --show-labels\nkubectl get nodes -l size=Large                # Nodes filtern' },
        { t: 'compare', head: ['Standard-Label (Beispiele)', 'Bedeutung'], rows: [
          ['`kubernetes.io/hostname`', 'Hostname des Nodes (eindeutig – für „genau dieser Node“ geeignet, aber fragil)'],
          ['`kubernetes.io/os`, `kubernetes.io/arch`', 'Betriebssystem (linux/windows), CPU-Architektur (amd64/arm64)'],
          ['`topology.kubernetes.io/zone` und `…/region`', 'Zone/Region – oft vom Cloud-Provider gesetzt'],
          ['`node-role.kubernetes.io/control-plane`', 'Markiert Control-Plane-Nodes'],
        ] },
        { t: 'callout', kind: 'best', title: 'Gute Label-Namen', md: 'Labels sollten **echte Eigenschaften** beschreiben (`disk=ssd`, `gpu=nvidia-a100`, `zone=eu-west-1a`), nicht Pod-Namen oder Wünsche. Mit Präfix (z. B. `example.com/gpu`) vermeidest du Kollisionen. In Cloud-Clustern setzen Node-Pools oft Labels automatisch.' },
        { t: 'callout', kind: 'pitfall', title: 'Typische Fehler', md: '(1) Groß-/Kleinschreibung (`Large` vs `large`). (2) Label am falschen Node. (3) Label vergessen, weil der Pod früher auf einem anderen Cluster lief. (4) `kubectl label` ohne `--overwrite` auf einen schon vorhandenen Schlüssel.' },
      ],
    },
    {
      title: 'Wenn nichts passt: Pending debuggen', level: 'basics',
      blocks: [
        { t: 'steps', steps: [
          { title: 'Status sehen', md: '`kubectl get pods` → `Pending`.' },
          { title: 'Events lesen', md: '`kubectl describe pod NAME` → `FailedScheduling … 0/3 nodes are available: 3 node(s) didn\'t match Pod\'s node affinity/selector.`' },
          { title: 'Pod-Wunsch prüfen', md: '`nodeSelector` im Pod (`kubectl get pod NAME -o yaml`) bzw. in der Datei.' },
          { title: 'Node-Labels prüfen', md: '`kubectl get nodes --show-labels`: Existiert das Label? Stimmt die Schreibweise?' },
          { title: 'Korrigieren', md: 'Label am Node setzen/korrigieren **oder** den nodeSelector anpassen. Pending-Pods werden danach automatisch erneut betrachtet.' },
        ] },
        { t: 'callout', kind: 'internal', title: 'Gilt nur beim Scheduling', md: 'Der nodeSelector wird **nur bei der Platzierung** ausgewertet. Entfernst du das Label später vom Node, läuft der Pod dort weiter (er wird **nicht** verdrängt) – anders als bei NoExecute-Taints. Neustarts des Pods (z. B. durch das ReplicaSet) werden aber wieder neu bewertet.' },
      ],
    },
    {
      title: 'Wo der nodeSelector endet', level: 'advanced',
      blocks: [
        { t: 'text', md: 'Der nodeSelector kennt nur **„Label X hat genau Wert Y“**, verknüpft mit **UND**. Was er nicht kann:' },
        { t: 'compare', head: ['Wunsch', 'nodeSelector?'], rows: [
          ['`size=Large`', 'ja'],
          ['`size=Large` **oder** `size=Medium`', 'nein (kein ODER)'],
          ['jeder Node, der **nicht** `size=Small` hat', 'nein (kein NICHT)'],
          ['„am liebsten SSD, notfalls egal“', 'nein (keine Präferenz)'],
          ['Label-Wert größer als 4', 'nein (kein Vergleich)'],
        ] },
        { t: 'callout', kind: 'source', title: 'Überleitung (Quelle)', md: 'Die Quelle nennt genau diese Grenzen („Large OR Medium? Any node that is NOT small?“) und verweist auf **Node Affinity** – die nächste Mission. Node Affinity ist die ausdrucksstärkere Nachfolgerin des nodeSelector (der nodeSelector selbst ist **nicht veraltet** und bleibt für einfache Fälle die klarere Wahl).' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm54-c1', kind: 'lab', concepts: ['nsel.basics', 'nsel.label', 'nsel.pending'],
      prompt: 'Der Pod in `pod.yml` verlangt `nodeSelector: size: Large`, aber kein Node trägt dieses Label. Lege den Pod an (`kubectl apply -f pod.yml`) und sieh dir die Begründung für `Pending` an (`kubectl describe pod data-processor`). Gib dann `node02` das Label `size=Large` – der Pod soll **automatisch** dorthin ziehen.',
      seed: { nodes: NODES4, files: { 'pod.yml': { text: DATA_POD, kind: 'Pod' } } },
      goals: [
        { text: 'Du hast die Begründung gelesen (`describe pod`)', goal: { t: 'ran', re: '^kubectl describe pod data-processor$' } },
        { text: '`node02` trägt das Label `size=Large`', goal: { t: 'nodeLabel', node: 'node02', key: 'size', value: 'Large' } },
        { text: 'Der Pod `data-processor` läuft auf `node02`', goal: { t: 'podOn', pod: 'data-processor', node: 'node02' } },
      ],
      solution: ['kubectl apply -f pod.yml', 'kubectl get pods', 'kubectl describe pod data-processor', 'kubectl label nodes node02 size=Large', 'kubectl get pods -o wide'],
      hint: 'Erst anlegen und die Meldung lesen, dann das Label setzen: `kubectl label nodes node02 size=Large`.',
      explain: 'Die Meldung `didn\'t match Pod\'s node affinity/selector` zeigt: Kein Node trägt das Label. Nach dem Labeln bewertet der Scheduler den wartenden Pod erneut und platziert ihn.',
    },
    {
      id: 'm54-c2', kind: 'lab', concepts: ['nsel.pending', 'nsel.label'],
      prompt: 'Der Pod `data-processor` hängt in Pending, obwohl `node03` „groß“ ist. Untersuche die Node-Labels (`kubectl get nodes --show-labels`) und behebe die Ursache – **ohne** den Pod zu verändern.',
      seed: { nodes: [{ name: 'cp-01', role: 'control-plane' }, { name: 'node01', labels: { size: 'Small' } }, { name: 'node02', labels: { size: 'Medium' } }, { name: 'node03', labels: { size: 'large' } }], files: { 'pod.yml': { text: DATA_POD, kind: 'Pod' } } },
      goals: [
        { text: '`node03` trägt `size=Large` (korrekte Schreibweise)', goal: { t: 'nodeLabel', node: 'node03', key: 'size', value: 'Large' } },
        { text: 'Der Pod läuft auf `node03`', goal: { t: 'podOn', pod: 'data-processor', node: 'node03' } },
      ],
      solution: ['kubectl apply -f pod.yml', 'kubectl get nodes --show-labels', 'kubectl label nodes node03 size=Large --overwrite', 'kubectl get pods -o wide'],
      hint: 'Vergleiche die Schreibweise der Labels. Ein vorhandener Wert lässt sich nur mit `--overwrite` ändern.',
      explain: 'Labels sind case-sensitiv: `large` ≠ `Large`. Mit `--overwrite` wird der Wert korrigiert.',
    },
    {
      id: 'm54-c3', kind: 'terminal', concepts: ['nsel.label'],
      prompt: 'Zeige alle Nodes **zusammen mit ihren Labels** an.',
      accept: ['^kubectl get nodes? --show-labels$', '^kubectl get no --show-labels$', '^kubectl get nodes? -o wide --show-labels$'],
      example: 'kubectl get nodes --show-labels',
      output: 'NAME     STATUS   ROLES           AGE   VERSION   LABELS\ncp-01    Ready    control-plane   9d    v1.31.0   kubernetes.io/hostname=cp-01,node-role.kubernetes.io/control-plane=\nnode01   Ready    <none>          9d    v1.31.0   kubernetes.io/hostname=node01,size=Small',
      near: [{ re: '^kubectl describe nodes?$', msg: '`describe nodes` zeigt sehr viel – für eine kompakte Label-Liste ist `--show-labels` bequemer.' }, { re: '^kubectl get nodes?$', msg: 'Ohne `--show-labels` fehlt die Label-Spalte.' }],
      hint: 'Flag mit „show“ und „labels“.',
      explain: '`--show-labels` hängt die Spalte LABELS an. Alternativ filtert `-l` direkt.',
    },
    {
      id: 'm54-c4', kind: 'terminal', concepts: ['nsel.label', 'nsel.basics'],
      prompt: 'Liste nur die Nodes, die das Label `size=Large` tragen.',
      accept: ['^kubectl get nodes? (-l|--selector)[= ]size=Large$', '^kubectl get nodes? (-l|--selector)[= ]["\']size=Large["\']$'],
      example: 'kubectl get nodes -l size=Large',
      output: 'NAME     STATUS   ROLES    AGE   VERSION\nnode02   Ready    <none>   9d    v1.31.0',
      near: [{ re: 'size=large', msg: 'Achte auf die Groß-/Kleinschreibung: Das Label heißt `size=Large`.' }, { re: '^kubectl get pods?', msg: 'Gefragt sind Nodes, nicht Pods.' }],
      hint: 'Selektor mit `-l`.',
      explain: '`-l size=Large` filtert Nodes nach dem Label – dieselbe Syntax wie bei Pods.',
    },
    {
      id: 'm54-c5', kind: 'yaml', concepts: ['nsel.basics'],
      prompt: 'Dieser Pod soll nur auf Nodes mit `size=Large` laufen, das Manifest ist aber fehlerhaft. Finde die drei Fehler.',
      code: 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: myapp-prod\nspec:\n  container:\n  - name: data-processor\n    image: data-processor\n  nodeselector:\n    - size: Large',
      bugs: [
        { line: 6, why: 'Das Feld heißt `containers` (Plural).', fixes: ['  container:', '  containers:', '  pods:'], fix: 1 },
        { line: 9, why: 'Kubernetes-Felder sind case-sensitiv: `nodeSelector` (großes S).', fixes: ['  nodeselector:', '  nodeSelector:', '  node-selector:'], fix: 1 },
        { line: 10, why: 'nodeSelector ist eine **Map** (`key: value`), keine Liste.', fixes: ['    - size: Large', '    size: Large', '    size = Large'], fix: 1 },
      ],
      hint: 'Pluralform, Schreibweise des Feldnamens, Map statt Liste.',
      explain: '`containers`, `nodeSelector`, und darunter `size: Large` als Map-Eintrag.',
    },
    {
      id: 'm54-c6', kind: 'classify', concepts: ['nsel.limits', 'nsel.basics'],
      prompt: 'Welche Wünsche lassen sich mit einem nodeSelector ausdrücken – und welche brauchen Node Affinity?',
      categories: ['Mit nodeSelector möglich', 'Braucht Node Affinity'],
      items: [
        { text: 'Nur Nodes mit `disk=ssd`', cat: 0, why: 'Einfache Gleichheit.' },
        { text: 'Nodes mit `disk=ssd` UND `zone=a`', cat: 0, why: 'Mehrere Einträge sind UND-verknüpft.' },
        { text: 'Nodes mit `size=Large` ODER `size=Medium`', cat: 1, why: 'Ein ODER gibt es im nodeSelector nicht.' },
        { text: 'Alle Nodes außer `size=Small`', cat: 1, why: 'Kein NICHT.' },
        { text: 'Bevorzugt SSD, notfalls auch andere Nodes', cat: 1, why: 'Keine weiche Präferenz.' },
        { text: 'Nur Nodes, die das Label `gpu` besitzen (egal welcher Wert)', cat: 1, why: 'Existenz ohne Wert: Affinity (`Exists`).' },
      ],
      hint: 'Der nodeSelector kennt nur „Schlüssel = Wert“ mit UND.',
      explain: 'Alles, was über exakte Gleichheit hinausgeht (ODER, NICHT, Existenz, Vorlieben), erledigt Node Affinity.',
    },
    {
      id: 'm54-c7', kind: 'fill', concepts: ['nsel.basics', 'nsel.pending'],
      prompt: 'Vervollständige die Aussagen zum nodeSelector.',
      template: 'Mehrere Einträge im nodeSelector sind {0} verknüpft. Passt kein Node, bleibt der Pod {1}. Die Begründung steht in den Events von {2}.',
      blanks: [
        { options: ['UND', 'ODER', 'XOR'], correct: 0, why: 'Der Node muss alle Labels tragen.' },
        { options: ['Pending', 'Failed', 'Completed'], correct: 0, why: 'Er wird nicht platziert.' },
        { options: ['kubectl describe pod', 'kubectl logs', 'kubectl get nodes'], correct: 0, why: 'Dort steht `FailedScheduling` mit Begründung.' },
      ],
      hint: 'Harte Bedingung – und der Befehl für Details eines Pods.',
      explain: 'UND-Verknüpfung, Pending bei fehlendem Treffer, Details via `describe pod`.',
    },
  ],
  quiz: [
    {
      id: 'm54-q1', kind: 'diagnose', concepts: ['nsel.pending', 'nsel.label', 'nsel.basics'],
      prompt: 'Der Pod `report-job` hängt seit dem Deployment in Pending. Finde die Ursache.',
      scenario: 'Du hast `nodeSelector: {disk: ssd}` in die Vorlage geschrieben. Der Cluster hat drei Worker, die „sicher alle SSD haben“.',
      needClues: 2,
      commands: [
        { label: 'kubectl describe pod report-job', re: '^kubectl describe pods? report-job$', out: 'Status:           Pending\nNode-Selectors:   disk=ssd\nEvents:\n  Warning  FailedScheduling  default-scheduler  0/4 nodes are available: 1 node(s) had untolerated taint {node-role.kubernetes.io/control-plane: }, 3 node(s) didn\'t match Pod\'s node affinity/selector.', clue: true },
        { label: 'kubectl get nodes --show-labels', re: '^kubectl get nodes? --show-labels$', out: 'NAME     LABELS\ncp-01    kubernetes.io/hostname=cp-01,node-role.kubernetes.io/control-plane=\nnode01   kubernetes.io/hostname=node01,storage=ssd\nnode02   kubernetes.io/hostname=node02,storage=ssd\nnode03   kubernetes.io/hostname=node03,storage=nvme', clue: true },
        { label: 'kubectl get pods', re: '^kubectl get pods?$', out: 'NAME         READY   STATUS    AGE\nreport-job   0/1     Pending   4m' },
        { label: 'kubectl get nodes', re: '^kubectl get nodes?$', out: 'NAME     STATUS   ROLES           AGE\ncp-01    Ready    control-plane   9d\nnode01   Ready    <none>          9d' },
      ],
      question: 'Was ist die Ursache?',
      options: [
        { text: 'Die Nodes tragen das Label `storage=ssd`, der Pod verlangt `disk=ssd` – falscher Schlüssel. Pod oder Node-Labels anpassen.', why: '' },
        { text: 'Alle Nodes sind überlastet.', why: 'Dann stünde „Insufficient …“ in der Meldung.' },
        { text: 'Der Pod toleriert den Control-Plane-Taint nicht.', why: 'Das betrifft nur `cp-01`; die drei Worker scheitern am Selektor.' },
        { text: 'Der Scheduler ist ausgefallen.', why: 'Er hat die Begründung geliefert.' },
      ],
      correct: 0, hint: 'Vergleiche `Node-Selectors:` mit den Labels der Nodes.', explain: 'Die Meldung nennt den Grund („didn\'t match Pod\'s node affinity/selector“); der Vergleich mit den Labels zeigt den Schlüssel-Unterschied (`storage` statt `disk`).',
    },
    {
      id: 'm54-q2', kind: 'choice', concepts: ['nsel.limits', 'nsel.basics'],
      prompt: 'Ein Pod läuft auf `node02` (Label `size=Large`). Später entfernst du das Label von `node02`. Was geschieht mit dem laufenden Pod?',
      options: [
        { text: 'Nichts – der nodeSelector gilt nur beim Scheduling; der Pod läuft weiter (ein Neustart durch einen Controller würde aber neu bewerten).', why: '' },
        { text: 'Der Pod wird sofort verdrängt.', why: 'Das gilt für NoExecute-Taints, nicht für Selektoren.' },
        { text: 'Der Pod wechselt automatisch auf einen anderen Node.', why: 'Kubernetes verschiebt laufende Pods nicht.' },
        { text: 'Der API-Server verhindert das Entfernen des Labels.', why: 'Labels lassen sich frei ändern.' },
      ],
      correct: 0, hint: 'Auswertung nur beim Platzieren.', explain: 'Bedingungen wie nodeSelector sind „IgnoredDuringExecution“: Sie gelten nur zum Zeitpunkt des Schedulings.',
    },
    {
      id: 'm54-q3', kind: 'multi', concepts: ['nsel.limits', 'nsel.basics', 'nsel.label'],
      prompt: 'Welche Aussagen sind richtig?',
      options: [
        { text: 'Der nodeSelector ist eine harte Bedingung: Ohne passenden Node bleibt der Pod Pending.', correct: true, why: 'Es gibt keinen Fallback.' },
        { text: 'Label-Schlüssel und -Werte sind case-sensitiv.', correct: true, why: '`Large` ≠ `large`.' },
        { text: 'Mit nodeSelector lässt sich „size=Large ODER size=Medium“ ausdrücken.', correct: false, why: 'Dafür braucht es Node Affinity (`In`).' },
        { text: 'Der nodeSelector ist in Kubernetes veraltet.', correct: false, why: 'Er ist nicht veraltet – für einfache Fälle weiterhin üblich.' },
      ],
      hint: 'Zwei Aussagen zur Wirkungsweise stimmen, zwei nicht.',
      explain: 'Harte, case-sensitive UND-Bedingung; ODER/NICHT erfordern Node Affinity; nodeSelector bleibt gültig.',
    },
  ],
  reward: { xp: 150, credits: 45, item: 'Dock-Plakette', lore: 'Der Datenverarbeiter hat seinen Platz auf dem großen Dock gefunden. Aber ein anderer Pod will „groß oder mittel – nur nicht klein“, und der Selektor versagt. Dafür gibt es ein mächtigeres Werkzeug.' },
  summary: [
    '`spec.nodeSelector` = Map von Node-Labels, **UND**-verknüpft, **hart**, nur beim Scheduling ausgewertet.',
    'Nodes labeln: `kubectl label nodes N k=v [--overwrite]`, `k-` entfernt; prüfen mit `--show-labels` / `-l`.',
    'Kein passender Node → Pending (`FailedScheduling … didn\'t match Pod\'s node affinity/selector`). Grenzen: kein ODER/NICHT/Existenz/Präferenz → Node Affinity.',
  ],
}
