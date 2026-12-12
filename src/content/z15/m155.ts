import type { Mission } from '../../core/types'
import { NODES, OBJ, POD_FILE, PVC, SC, claimVol, podV } from './shared'

const DEF = '  annotations:\n    storageclass.kubernetes.io/is-default-class: "true"\n'

export const m155: Mission = {
  id: 'm-15-5', zoneId: 'z15', order: 5, title: 'StorageClasses: dynamische Bereitstellung', sourceId: '7.7', difficulty: 3, minutes: 50,
  alert: 'DATEN-ARCHIV · Niemand legt mehr Platten von Hand an. Der Archivar baut eine Fabrik: Claim rein, Volume raus.',
  briefing: 'Bei **statischer Bereitstellung** legt jemand erst den Datenträger beim Anbieter an und dann ein PV dafür. Eine **StorageClass** automatisiert das: Ein **Provisioner** erzeugt Speicher **und** PV **genau dann**, wenn ein Claim danach fragt.',
  concepts: [
    { id: 'sc.static', title: 'Statisch vs. dynamisch', skill: 'storage', summary: '**Statisch:** Admin legt Datenträger + PV von Hand an. **Dynamisch:** ein Claim mit `storageClassName` löst aus, dass der **Provisioner** Datenträger und PV selbst erzeugt – kein PV-Manifest nötig.' },
    { id: 'sc.class', title: 'StorageClass: provisioner & parameters', skill: 'storage', summary: 'API `storage.k8s.io/v1`. `provisioner` nennt den Treiber (heute CSI, z. B. `ebs.csi.aws.com`); `parameters` sind treiberspezifisch (Disk-Typ …); `reclaimPolicy` (Standard `Delete`), `volumeBindingMode`, `allowVolumeExpansion`.' },
    { id: 'sc.use', title: 'storageClassName im PVC', skill: 'storage', summary: 'Das PVC nennt die Klasse beim **exakten** Namen. Kubernetes legt **beim Anlegen des PVC** (nicht beim Anlegen der Klasse) ein PV an und bindet es. Passt der Name nicht → `Pending`.' },
    { id: 'sc.default', title: 'Default-Klasse', skill: 'storage', summary: 'Trägt eine Klasse die Annotation `storageclass.kubernetes.io/is-default-class: "true"`, bekommt jedes PVC **ohne** `storageClassName` diese Klasse. `storageClassName: ""` schaltet das ab (nur statische PVs ohne Klasse passen).' },
    { id: 'sc.bind', title: 'volumeBindingMode', skill: 'storage', summary: '`Immediate`: PV wird gleich beim Claim angelegt/gebunden (evtl. auf dem falschen Node/Zone). `WaitForFirstConsumer`: erst wenn ein **Pod** den Claim nutzt – dann am passenden Node. Bis dahin ist `Pending` **normal**.' },
    { id: 'sc.expand', title: 'Volume erweitern', skill: 'storage', summary: 'Mit `allowVolumeExpansion: true` darf man `spec.resources.requests.storage` eines gebundenen PVC **erhöhen** (nie verkleinern); das PV wächst nach.' },
  ],
  theory: [
    {
      title: 'Statisch → dynamisch', level: 'basics',
      blocks: [
        { t: 'text', md: 'Statisch: erst `aws ec2 create-volume --size 20 …`, dann ein PV-Manifest mit derselben Volume-ID. Das ist bei jeder Anforderung Handarbeit. Mit einer **StorageClass** übernimmt der Provisioner beides.' },
        { t: 'diagram', id: 'sc-dynamic', caption: 'Claim anlegen: Simulator zeigt, wann das PV entsteht – je nach Klasse sofort oder erst mit dem Pod.' },
        { t: 'code', lang: 'yaml', code: 'apiVersion: storage.k8s.io/v1\nkind: StorageClass\nmetadata:\n  name: ebs-storage-class\nprovisioner: ebs.csi.aws.com\nparameters:\n  type: gp2', caption: 'sc-definition.yaml (mit CSI-Treiber)' },
        { t: 'code', lang: 'yaml', code: 'apiVersion: v1\nkind: PersistentVolumeClaim\nmetadata:\n  name: my-claim\nspec:\n  accessModes:\n    - ReadWriteOnce\n  storageClassName: ebs-storage-class\n  resources:\n    requests:\n      storage: 500Mi', caption: 'pvc-definition.yaml' },
        { t: 'callout', kind: 'source', title: 'Fehler und Veraltetes in der Quelle', md: '**1.** Die Quelle sagt, PVs würden „automatisch erstellt, **wenn die StorageClass erstellt wird**“. Falsch: Sie entstehen, wenn ein **PVC** die Klasse nutzt. **2.** Der Text nennt die Klasse `ebs-storage`, das YAML `ebs-storage-class` – `storageClassName` muss exakt stimmen. **3.** `kubernetes.io/aws-ebs` ist der **entfernte In-Tree-Provisioner** (seit 1.27); heute `ebs.csi.aws.com`. Auch der Parameter `zones` gehört zum alten Provisioner – beim CSI-Treiber gibt man Zonen über `allowedTopologies` vor (hier nicht im Simulator geprüft). **4.** „Bereitgestellt wird die Platte beim Cloud-Anbieter“ gilt nur, wo der Provisioner das kann – im Simulator nutzen wir `rancher.io/local-path`, einen lokalen Provisioner.' },
      ],
    },
    {
      title: 'Default-Klasse, Bindungsmodus, Erweiterung', level: 'advanced',
      blocks: [
        { t: 'compare', head: ['Feld', 'Werte', 'Wirkung'], rows: [['`reclaimPolicy`', '`Delete` (Standard) / `Retain`', 'Schicksal des PV nach `delete pvc`'], ['`volumeBindingMode`', '`Immediate` / `WaitForFirstConsumer`', 'wann PV angelegt/gebunden wird'], ['`allowVolumeExpansion`', '`true` / `false`', 'darf ein PVC wachsen?'], ['Annotation `is-default-class`', '`"true"`', 'PVCs ohne Klasse bekommen sie']] },
        { t: 'code', lang: 'bash', code: 'kubectl get sc\nNAME            PROVISIONER             RECLAIMPOLICY  VOLUMEBINDINGMODE     ALLOWVOLUMEEXPANSION\nstd (default)   rancher.io/local-path   Delete         WaitForFirstConsumer  true' },
        { t: 'callout', kind: 'pitfall', title: 'Die Falle: Pending ist manchmal richtig', md: 'Bei `WaitForFirstConsumer` bleibt ein PVC `Pending`, bis ein Pod ihn nutzt (*waiting for first consumer to be created before binding*). Das ist **kein Fehler**. Ein PVC mit Klasse, die es nicht gibt, ist dagegen einer.' },
        { t: 'callout', kind: 'internal', title: 'Cloud-Falle', md: 'Ein Provisioner wie EBS funktioniert nur, wo das Cluster Zugriff auf die Cloud hat. Auf Bare Metal braucht man NFS-/Ceph-/local-path-Provisioner; in-tree Cloud-Typen scheitern dort.' },
        { t: 'callout', kind: 'best', title: 'Klassen als Dienstgüte', md: 'Mehrere Klassen bilden Tiers: `basic` (HDD), `performance` (SSD), `resilient` (SSD + Replikation). Entwickler wählen per Name, ohne die Technik zu kennen.' },
      ],
    },
    {
      title: 'Betrieb: Löschen, Erweitern, Wechsel', level: 'production',
      blocks: [
        { t: 'text', md: 'Dynamische PVs erben `reclaimPolicy` der Klasse: Meist **Delete** – `kubectl delete pvc` entfernt PV **und** Speicher. Für wichtige Daten setzt man `reclaimPolicy: Retain` an der Klasse. Vergrößern: `kubectl patch pvc my-claim -p \'{"spec":{"resources":{"requests":{"storage":"2Gi"}}}}\'` – nur mit `allowVolumeExpansion: true`, nur nach oben. Provisioner, Parameter, `reclaimPolicy` und Bindungsmodus einer bestehenden Klasse sind **unveränderlich**.' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm155-c1', kind: 'lab', concepts: ['sc.static', 'sc.use', 'sc.class'],
      prompt: '**Ohne PV-Datei.** Die Klasse `local-sc` existiert bereits, es gibt **kein** PV. Lege `pvc-definition.yaml` an – der Provisioner erzeugt das PV. Prüfe mit `kubectl get pv`.',
      seed: { nodes: NODES, vol: { apply: [SC('local-sc')] }, files: { 'pvc-definition.yaml': OBJ(PVC('my-claim', '500Mi', { sc: 'local-sc' })) } },
      goals: [
        { text: 'Claim `my-claim` ist `Bound`', goal: { t: 'pvc', name: 'my-claim', phase: 'Bound', sc: 'local-sc' } },
        { text: 'Du hast das erzeugte PV gesehen', goal: { t: 'ran', re: '^kubectl get pv' } },
      ],
      solution: ['kubectl create -f pvc-definition.yaml', 'kubectl get pvc', 'kubectl get pv'],
      hint: 'Nur den Claim anlegen.',
      explain: 'Der Provisioner legt ein PV mit Namen `pvc-<uid>` an und bindet es – ganz ohne Admin-Handarbeit.',
    },
    {
      id: 'm155-c2', kind: 'lab', concepts: ['sc.bind', 'sc.use'],
      prompt: '**Warten auf den ersten Konsumenten.** Klasse `wait-sc` hat `WaitForFirstConsumer`. Lege den Claim `my-claim` an und beobachte `Pending`. Lege dann den Pod an, der ihn nutzt – jetzt wird er gebunden.',
      seed: { nodes: NODES, vol: { apply: [SC('wait-sc', 'rancher.io/local-path', 'volumeBindingMode: WaitForFirstConsumer\n')] }, files: { 'pvc.yaml': OBJ(PVC('my-claim', '500Mi', { sc: 'wait-sc' })), 'pod.yaml': POD_FILE(podV('app', claimVol('my-claim'), '/opt')) } },
      goals: [
        { text: 'Claim war Pending (angesehen)', goal: { t: 'ran', re: '^kubectl get pvc' } },
        { text: 'Claim ist `Bound`', goal: { t: 'pvc', name: 'my-claim', phase: 'Bound' } },
        { text: 'Der Pod läuft', goal: { t: 'podup', name: 'app' } },
      ],
      solution: ['kubectl create -f pvc.yaml', 'kubectl get pvc', 'kubectl create -f pod.yaml', 'sleep 20', 'kubectl get pvc', 'kubectl get pod app'],
      hint: 'Erst der Claim, dann der Pod – und dazwischen `kubectl get pvc`.',
      explain: 'Bei `WaitForFirstConsumer` ist `Pending` bis zum ersten Pod normal; das PV entsteht dann auf dem Node des Pods.',
    },
    {
      id: 'm155-c3', kind: 'lab', concepts: ['sc.default', 'sc.use'],
      prompt: '**Default-Klasse.** `std` ist Default. Lege `a.yaml` (ohne `storageClassName`) und `b.yaml` (`storageClassName: ""`) an. Was passiert mit jedem?',
      seed: { nodes: NODES, vol: { apply: [SC('std', 'rancher.io/local-path', '', DEF)] }, files: { 'a.yaml': OBJ(PVC('claim-a', '500Mi')), 'b.yaml': OBJ(PVC('claim-b', '500Mi', { sc: '' })) } },
      goals: [
        { text: '`claim-a` bekommt automatisch `std`', goal: { t: 'pvc', name: 'claim-a', phase: 'Bound', sc: 'std' } },
        { text: '`claim-b` (leere Klasse) bleibt `Pending`', goal: { t: 'pvc', name: 'claim-b', phase: 'Pending', sc: '' } },
        { text: 'Beide verglichen', goal: { t: 'ran', re: '^kubectl get pvc' } },
      ],
      solution: ['kubectl create -f a.yaml', 'kubectl create -f b.yaml', 'kubectl get pvc'],
      hint: '`""` heißt: bewusst keine Klasse.',
      explain: 'Ohne Feld → Default-Klasse. Mit `""` → keine Klasse, also nur statische PVs ohne Klasse; hier gibt es keins → Pending.',
    },
    {
      id: 'm155-c4', kind: 'lab', concepts: ['sc.expand'],
      prompt: '**Mehr Platz.** `my-claim` (1Gi) ist gebunden an eine Klasse mit `allowVolumeExpansion: true`. Vergrößere auf `2Gi` per `kubectl patch pvc`.',
      seed: { nodes: NODES, vol: { apply: [SC('grow', 'rancher.io/local-path', 'allowVolumeExpansion: true\n'), PVC('my-claim', '1Gi', { sc: 'grow' })] } },
      goals: [
        { text: 'Der Claim hat 2Gi', goal: { t: 'pvc', name: 'my-claim', cap: '2Gi' } },
      ],
      solution: ['kubectl get pvc', 'kubectl patch pvc my-claim -p \'{"spec":{"resources":{"requests":{"storage":"2Gi"}}}}\'', 'kubectl get pvc'],
      hint: '`kubectl patch pvc my-claim -p \'{"spec":{"resources":{"requests":{"storage":"2Gi"}}}}\'`.',
      explain: 'Erhöhen geht nur mit `allowVolumeExpansion: true` und nur nach oben.',
    },
    {
      id: 'm155-c5', kind: 'yaml', concepts: ['sc.class', 'sc.static'],
      prompt: 'Eine StorageClass für AWS EBS – finde die **zwei** Fehler.',
      code: 'apiVersion: v1\nkind: StorageClass\nmetadata:\n  name: ebs-storage-class\nprovisioner: kubernetes.io/aws-ebs\nparameters:\n  type: gp2\n',
      bugs: [
        { line: 1, why: 'StorageClass gehört zu `storage.k8s.io/v1`.', fixes: ['apiVersion: v1', 'apiVersion: storage.k8s.io/v1', 'apiVersion: apps/v1'], fix: 1 },
        { line: 5, why: '`kubernetes.io/aws-ebs` ist der entfernte In-Tree-Provisioner; heute der CSI-Treiber `ebs.csi.aws.com`.', fixes: ['provisioner: kubernetes.io/aws-ebs', 'provisioner: ebs.csi.aws.com', 'provisioner: aws'], fix: 1 },
      ],
      hint: 'API-Gruppe · Provisioner-Name.',
      explain: 'StorageClass lebt in `storage.k8s.io/v1`; moderne Provisioner sind CSI-Treiber.',
    },
    {
      id: 'm155-c6', kind: 'yaml', concepts: ['sc.use'],
      prompt: 'Der Claim bleibt `Pending`, obwohl die Klasse `ebs-storage-class` existiert. Finde die **zwei** Fehler.',
      code: 'apiVersion: v1\nkind: PersistentVolumeClaim\nmetadata:\n  name: my-claim\nspec:\n  accessModes:\n    - ReadWriteOnce\n  resources:\n    requests:\n      storage: 500mb\n  storageClassName: ebs-storage\n',
      bugs: [
        { line: 10, why: '`500mb` ist keine gültige Quantity: `500Mi`.', fixes: ['      storage: 500mb', '      storage: 500Mi', '      storage: 500 MB'], fix: 1 },
        { line: 11, why: 'Der Klassenname muss **exakt** stimmen: `ebs-storage-class`.', fixes: ['  storageClassName: ebs-storage', '  storageClassName: ebs-storage-class', '  storageClass: ebs-storage-class'], fix: 1 },
      ],
      hint: 'Einheit und Klassenname.',
      explain: 'Genau die Uneinheitlichkeit der Quelle (`ebs-storage` vs. `ebs-storage-class`).',
    },
    {
      id: 'm155-c7', kind: 'order', concepts: ['sc.static', 'sc.use', 'sc.class'],
      prompt: 'Bringe die **dynamische Bereitstellung** in die richtige Reihenfolge.',
      items: ['Der Admin legt die StorageClass mit Provisioner an', 'Ein Entwickler legt ein PVC mit `storageClassName` an', 'Der Provisioner erzeugt Speicher und PV', 'Das PV wird an das PVC gebunden', 'Ein Pod bindet das PVC als Volume ein'],
      hint: 'Klasse → Claim → Speicher → Bindung → Pod.',
      explain: 'Das PV entsteht erst, wenn jemand einen Claim stellt – nicht beim Anlegen der Klasse.',
    },
    {
      id: 'm155-c8', kind: 'classify', concepts: ['sc.static', 'sc.class'],
      prompt: '**Statisch** oder **dynamisch** bereitgestellt?',
      categories: ['Statisch', 'Dynamisch'],
      items: [
        { text: 'Admin legt EBS-Volume per `aws ec2 create-volume` an und schreibt ein PV dazu', cat: 0, why: 'Handarbeit pro Volume.' },
        { text: 'PVC mit `storageClassName: fast` erzeugt automatisch ein PV', cat: 1, why: 'Provisioner übernimmt.' },
        { text: 'PV mit `hostPath` aus einer YAML-Datei', cat: 0, why: 'Vom Admin vorab beschrieben.' },
        { text: 'Beim Löschen des PVC verschwindet auch der Datenträger (Delete)', cat: 1, why: 'Dynamische PVs erben `Delete` von der Klasse.' },
        { text: 'Skaliert auch bei hunderten Claims ohne Admin-Eingriff', cat: 1, why: 'Das ist der Vorteil.' },
      ],
      hint: 'Wer legt den Speicher an?',
      explain: 'Statisch: Mensch legt Speicher+PV an. Dynamisch: Provisioner auf Anforderung.',
    },
    {
      id: 'm155-c9', kind: 'terminal', concepts: ['sc.class', 'sc.default'],
      prompt: 'Liste alle StorageClasses auf (Kurzform).',
      accept: ['^kubectl get (sc|storageclass(es)?)$'], example: 'kubectl get sc',
      output: 'NAME            PROVISIONER             RECLAIMPOLICY   VOLUMEBINDINGMODE      ALLOWVOLUMEEXPANSION   AGE\nstd (default)   rancher.io/local-path   Delete          WaitForFirstConsumer   true                   1m',
      hint: '`sc` ist die Kurzform von `storageclass`.',
      explain: 'Die Klasse mit `(default)` bekommt PVCs ohne Klassenangabe.',
    },
    {
      id: 'm155-c10', kind: 'fill', concepts: ['sc.use', 'sc.bind'],
      prompt: 'Ergänze Klasse und PVC: Das Volume soll erst entstehen, wenn ein Pod es nutzt.',
      template: 'kind: StorageClass\nmetadata:\n  name: fast\nprovisioner: ebs.csi.aws.com\nvolumeBindingMode: {0}\n---\nkind: PersistentVolumeClaim\nspec:\n  {1}: fast',
      blanks: [
        { options: ['WaitForFirstConsumer', 'Immediate', 'Lazy', 'OnDemand'], correct: 0, why: 'Erst mit dem Pod.' },
        { options: ['storageClassName', 'storageClass', 'class', 'provisioner'], correct: 0, why: 'Das Feld im PVC.' },
      ],
      hint: 'Zwei feste Bezeichner.',
      explain: '`volumeBindingMode: WaitForFirstConsumer` an der Klasse; `storageClassName` am Claim.',
    },
  ],
  quiz: [
    {
      id: 'm155-q1', kind: 'choice', concepts: ['sc.default', 'sc.use'],
      prompt: 'Ein PVC hat **kein** `storageClassName`, es gibt eine Default-Klasse `std`. Was passiert?',
      options: [
        { text: 'Das PVC bekommt `std` und wird dynamisch bereitgestellt.', why: '' },
        { text: 'Es bleibt immer Pending, bis ein PV ohne Klasse existiert.', why: 'Nur bei `storageClassName: ""`.' },
        { text: 'Kubernetes wählt zufällig eine Klasse.', why: 'Es nutzt die markierte Default-Klasse.' },
        { text: 'Der API-Server lehnt das PVC ab.', why: 'Das Feld ist optional.' },
      ],
      correct: 0,
      hint: 'Admission setzt die Default-Klasse ein.',
      explain: 'Fehlt das Feld → Default; `""` → bewusst keine Klasse.',
    },
    {
      id: 'm155-q2', kind: 'multi', concepts: ['sc.bind', 'sc.expand', 'sc.class'],
      prompt: 'Welche Aussagen stimmen?',
      options: [
        { text: 'Bei `WaitForFirstConsumer` ist ein Pending-PVC ohne Pod normal.', correct: true, why: 'Es wartet auf den ersten Konsumenten.' },
        { text: 'Man kann ein PVC verkleinern, wenn `allowVolumeExpansion: true` ist.', correct: false, why: 'Nur vergrößern.' },
        { text: 'Das PV entsteht, sobald die StorageClass angelegt wird.', correct: false, why: 'Erst wenn ein PVC sie nutzt.' },
        { text: 'Dynamische PVs erben die `reclaimPolicy` der Klasse (Standard `Delete`).', correct: true, why: 'Daher verschwindet der Speicher mit dem PVC.' },
        { text: 'Der Provisioner einer bestehenden Klasse lässt sich per `apply` ändern.', correct: false, why: 'Unveränderlich.' },
      ],
      hint: 'Zeitpunkte, Policy, Unveränderlichkeit.',
      explain: 'Die Quelle verwechselt Klasse und Claim als Auslöser – in Wahrheit ist es der Claim.',
    },
    {
      id: 'm155-q3', kind: 'diagnose', concepts: ['sc.bind', 'sc.use', 'sc.default'],
      prompt: 'Ein Entwickler meldet: „Mein PVC ist seit 10 Minuten Pending.“',
      scenario: 'Klasse `std` (Default, `WaitForFirstConsumer`). PVC `data` nutzt sie; es gibt noch **keinen Pod**, der `data` einbindet.',
      needClues: 2,
      commands: [
        { label: 'kubectl describe pvc data', re: '^kubectl describe pvc data$', out: 'Normal  WaitForFirstConsumer  waiting for first consumer to be created before binding', clue: true },
        { label: 'kubectl get sc', re: '^kubectl get sc$', out: 'std (default)  rancher.io/local-path  Delete  WaitForFirstConsumer', clue: true },
        { label: 'kubectl get pods', re: '^kubectl get pods$', out: 'No resources found in default namespace.', clue: true },
        { label: 'kubectl get nodes', re: '^kubectl get nodes$', out: 'alle Ready' },
      ],
      question: 'Was ist zu tun?',
      options: [
        { text: 'Nichts am PVC – einen Pod anlegen, der ihn einbindet; dann entsteht das PV.', why: '' },
        { text: 'Das PVC löschen und neu anlegen.', why: 'Es wartet bewusst.' },
        { text: 'Den Provisioner neu installieren.', why: 'Er ist in Ordnung.' },
        { text: 'Die Default-Klasse entfernen.', why: 'Würde das Verhalten nur ändern, nicht „reparieren“.' },
      ],
      correct: 0,
      hint: 'Lies das Event.',
      explain: 'Pending ist hier gewollt: WaitForFirstConsumer bindet erst mit dem ersten Pod.',
    },
  ],
  reward: { xp: 640, credits: 180, item: 'Fabrik-Schlüssel', lore: 'Aus einem Anspruch wird ein Volume – ohne dass jemand die Hände schmutzig macht.' },
  summary: [
    'Dynamisch: PVC nennt `storageClassName` → Provisioner erzeugt Speicher + PV und bindet (nicht schon beim Anlegen der Klasse).',
    'Klasse: `provisioner`, `parameters`, `reclaimPolicy` (Standard Delete), `volumeBindingMode`, `allowVolumeExpansion`.',
    'Default-Klasse per Annotation; `storageClassName: ""` schaltet sie ab.',
    '`WaitForFirstConsumer`: Pending ohne Pod ist normal. Erweitern nur nach oben.',
    'Quellkorrekturen: Auslöser ist der Claim; Namen `ebs-storage`/`-class`; `aws-ebs` In-Tree entfernt → CSI.',
  ],
}
