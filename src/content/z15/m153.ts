import type { Mission } from '../../core/types'
import { NODES, OBJ, PV } from './shared'

const BUGGY = 'apiVersion: v1\nkind: PersistantVolume\nmetadata:\n  name: pv-vol1\nspec:\n  accessModes:\n    - ReadWriteOnce\n  capacity:\n    storage: 1 GB\n  hostPath:\n    path: "/tmp/data\n'

export const m153: Mission = {
  id: 'm-15-3', zoneId: 'z15', order: 3, title: 'PersistentVolumes: der zentrale Speicher-Pool', sourceId: '7.5', difficulty: 2, minutes: 40,
  alert: 'DATEN-ARCHIV · Jeder Pod mit eigener Speicher-Konfiguration – das skaliert nicht. Der Archivar legt einen Pool an.',
  briefing: 'Bisher stand die Speicherquelle in **jedem** Pod. Bei hunderten Pods und Teams ist das mühsam und fehleranfällig. Ein **PersistentVolume (PV)** ist ein **clusterweites** Speicherstück, das ein Administrator einmal beschreibt. Nutzer „ziehen“ davon später per Claim (Mission 4).',
  concepts: [
    { id: 'pv.pool', title: 'PV: zentraler Pool', skill: 'storage', summary: 'Ein **PersistentVolume** ist ein clusterweites Objekt (**ohne Namespace**), das ein Administrator anlegt. Es beschreibt Größe, Zugriffsmodi und Quelle – **unabhängig von Pods**. Nutzer bedienen sich per PVC.' },
    { id: 'pv.modes', title: 'accessModes', skill: 'storage', summary: '`ReadWriteOnce` (RWO): von **einem Node** lesend/schreibend; `ReadOnlyMany` (ROX): von vielen Nodes lesend; `ReadWriteMany` (RWX): von vielen Nodes lesend/schreibend; `ReadWriteOncePod` (RWOP): von genau **einem Pod**. Welche Modi gehen, bestimmt das Backend.' },
    { id: 'pv.capacity', title: 'capacity', skill: 'storage', summary: '`spec.capacity.storage` nennt die Größe als Kubernetes-Quantity: `1Gi` (Gibibyte, 1024³), `500Mi`, `1G` (Gigabyte, 1000³). `1 GB` mit Leerzeichen/„GB“ ist **keine gültige** Quantity.' },
    { id: 'pv.source', title: 'Quelle: hostPath vs. produktiv', skill: 'storage', summary: '`hostPath` nutzt ein Node-Verzeichnis und ist nur für Tests. Produktiv steht dort NFS, CSI (EBS, Ceph …) o. Ä. – das Pod-/PVC-Manifest bleibt dabei identisch.' },
  ],
  theory: [
    {
      title: 'Vom Pod-Volume zum PersistentVolume', level: 'basics',
      blocks: [
        { t: 'text', md: 'In Mission 2 stand die Quelle (`awsElasticBlockStore`, `hostPath` …) **im Pod**. Jede Änderung musste in **jeder** Pod-Datei erfolgen. Ein **PersistentVolume** trennt zwei Rollen:' },
        { t: 'compare', head: ['Rolle', 'Macht', 'Objekt'], rows: [['**Administrator**', 'baut den Pool: legt Speicher an und beschreibt ihn', 'PersistentVolume'], ['**Nutzer/Entwickler**', 'fordert Speicher an, ohne die Quelle zu kennen', 'PersistentVolumeClaim'], ['**Pod**', 'bindet den Claim als Volume ein', '`persistentVolumeClaim.claimName`']] },
        { t: 'code', lang: 'yaml', code: 'apiVersion: v1\nkind: PersistentVolume\nmetadata:\n  name: pv-vol1\nspec:\n  accessModes:\n    - ReadWriteOnce\n  capacity:\n    storage: 1Gi\n  hostPath:\n    path: /tmp/data', caption: 'pv-definition.yaml (korrigiert)' },
        { t: 'code', lang: 'bash', code: 'kubectl create -f pv-definition.yaml\nkubectl get persistentvolumes     # kurz: kubectl get pv' },
        { t: 'callout', kind: 'source', title: 'Fehler in der Quelle', md: 'Im YAML der Quelle ist `path: "/tmp/data` **nicht abgeschlossen** (fehlendes schließendes Anführungszeichen) – so lässt sich die Datei nicht parsen. Im Text steht außerdem „z. B. 1 GB“, im YAML aber `1Gi` – das sind **verschiedene Einheiten** (1 GB = `1G` = 10⁹ Byte; `1Gi` = 2³⁰ Byte). Zudem sagt die Quelle „ReadWriteOnce: *one node* can read/write“; das ist korrekt (Node, nicht Pod) – einen echten Ein-Pod-Modus gibt es seit neueren Versionen als `ReadWriteOncePod` (Quelle nennt ihn nicht).' },
      ],
    },
    {
      title: 'Zugriffsmodi und Kapazität', level: 'advanced',
      blocks: [
        { t: 'compare', head: ['Modus', 'Kürzel', 'Nodes', 'Schreiben'], rows: [['ReadWriteOnce', 'RWO', 'einer', 'ja'], ['ReadOnlyMany', 'ROX', 'viele', 'nein'], ['ReadWriteMany', 'RWX', 'viele', 'ja'], ['ReadWriteOncePod', 'RWOP', 'ein Pod', 'ja']] },
        { t: 'text', md: 'Der Modus gilt für den **Node**, nicht für den Pod: Mit RWO dürfen mehrere Pods **auf demselben Node** dasselbe Volume nutzen. Block-Speicher wie EBS kann typischerweise nur RWO; Datei-Speicher wie NFS/CephFS kann RWX. Hängt ein zweiter Pod auf einem **anderen Node** an einem RWO-Volume, bleibt er in `ContainerCreating` (**Multi-Attach error**).' },
        { t: 'callout', kind: 'pitfall', title: 'Quantity-Fallen', md: '`1Gi` ≠ `1G`. `1 GB`, `1gb`, `1Gb` sind ungültig (Gültig: `E, P, T, G, M, k` und `Ei, Pi, Ti, Gi, Mi, Ki`). Beim Lesen von `kubectl get pv` steht `CAPACITY 1Gi`.' },
        { t: 'callout', kind: 'best', title: 'hostPath nur zum Üben', md: 'Die Quelle nennt `hostPath` ausdrücklich als **nicht für Produktion** geeignet: Der Pfad liegt auf einem Node, Daten folgen dem Pod nicht. Produktiv: NFS, CSI-Treiber, Cloud-Datenträger.' },
      ],
    },
    {
      title: 'Spalten von `kubectl get pv`', level: 'production',
      blocks: [
        { t: 'code', lang: 'text', code: 'NAME      CAPACITY  ACCESS MODES  RECLAIM POLICY  STATUS     CLAIM  STORAGECLASS\npv-vol1   1Gi       RWO           Retain          Available' },
        { t: 'text', md: '**STATUS** zeigt den Lebenszyklus: `Available` (frei) → `Bound` (an einen Claim gebunden) → `Released` (Claim weg, Daten noch da, nicht wiederverwendbar) → `Failed` (Aufräumen fehlgeschlagen). Mehr dazu in Mission 4. PVs haben **keinen Namespace**.' },
        { t: 'diagram', id: 'pvc-bind', caption: 'PV-Pool und Claim: der Simulator zeigt, welches PV ein Claim bekommt.' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm153-c1', kind: 'yaml', concepts: ['pv.pool', 'pv.capacity', 'pv.source'],
      prompt: 'Diese PV-Datei lässt sich nicht anlegen. Finde die **drei** Fehler.',
      code: BUGGY,
      bugs: [
        { line: 2, why: '`PersistantVolume` ist falsch geschrieben: die Kind heißt `PersistentVolume`.', fixes: ['kind: PersistantVolume', 'kind: PersistentVolume', 'kind: PVolume'], fix: 1 },
        { line: 9, why: '`1 GB` ist keine gültige Quantity; richtig ist z. B. `1Gi` (oder `1G`).', fixes: ['    storage: 1 GB', '    storage: 1Gi', '    storage: 1gb'], fix: 1 },
        { line: 11, why: 'Das Anführungszeichen vor `/tmp/data` wird nie geschlossen.', fixes: ['    path: "/tmp/data', '    path: "/tmp/data"', '    path: /tmp/data"'], fix: 1 },
      ],
      hint: 'Rechtschreibung · Einheit · Anführungszeichen.',
      explain: 'Kind-Namen sind exakt; Größen sind Quantities (`Gi`, `Mi`); Strings müssen sauber abgeschlossen sein.',
    },
    {
      id: 'm153-c2', kind: 'lab', concepts: ['pv.pool', 'pv.source'],
      prompt: '**Der erste Pool-Eintrag.** Lege `pv-definition.yaml` an und prüfe mit `kubectl get pv`, dass das PV `Available` ist.',
      seed: { nodes: NODES, files: { 'pv-definition.yaml': OBJ(PV('pv-vol1', '1Gi', { path: '/tmp/data' })) } },
      goals: [
        { text: 'PV `pv-vol1` ist `Available`', goal: { t: 'pv', name: 'pv-vol1', phase: 'Available' } },
        { text: 'Du hast den Pool angesehen', goal: { t: 'ran', re: '^kubectl get (pv|persistentvolumes?)( |$)' } },
      ],
      solution: ['kubectl create -f pv-definition.yaml', 'kubectl get pv'],
      hint: '`kubectl create -f pv-definition.yaml`, dann `kubectl get pv`.',
      explain: 'Ein PV ist clusterweit (kein Namespace) und zunächst `Available`, bis ein Claim es bindet.',
    },
    {
      id: 'm153-c3', kind: 'lab', concepts: ['pv.modes', 'pv.capacity', 'pv.pool'],
      prompt: '**Ein Pool mit mehreren Stücken.** Lege `pv-small.yaml` (1Gi, RWO), `pv-shared.yaml` (5Gi, **RWX**) und `pv-archive.yaml` (10Gi, ROX) an. Sieh dir mit `kubectl describe pv pv-shared` die Zugriffsmodi an.',
      seed: { nodes: NODES, files: { 'pv-small.yaml': OBJ(PV('pv-small', '1Gi')), 'pv-shared.yaml': OBJ(PV('pv-shared', '5Gi', { modes: 'ReadWriteMany' })), 'pv-archive.yaml': OBJ(PV('pv-archive', '10Gi', { modes: 'ReadOnlyMany' })) } },
      goals: [
        { text: '`pv-archive` ist angelegt', goal: { t: 'pv', name: 'pv-archive', phase: 'Available' } },
        { text: '`pv-shared` ist angelegt', goal: { t: 'pv', name: 'pv-shared', phase: 'Available' } },
        { text: '`pv-small` ist angelegt', goal: { t: 'pv', name: 'pv-small', phase: 'Available' } },
        { text: 'Du hast `pv-shared` beschrieben', goal: { t: 'ran', re: '^kubectl describe pv pv-shared' } },
      ],
      solution: ['kubectl create -f pv-small.yaml', 'kubectl create -f pv-shared.yaml', 'kubectl create -f pv-archive.yaml', 'kubectl get pv', 'kubectl describe pv pv-shared'],
      hint: 'Drei `kubectl create -f …`, dann `describe`.',
      explain: 'Die Spalte ACCESS MODES zeigt `RWO`, `RWX`, `ROX`. Der Administrator bietet bewusst verschiedene Stücke an.',
    },
    {
      id: 'm153-c4', kind: 'classify', concepts: ['pv.modes'],
      prompt: 'Welcher Zugriffsmodus passt zum Szenario?',
      categories: ['ReadWriteOnce', 'ReadOnlyMany', 'ReadWriteMany'],
      items: [
        { text: 'Datenbank-Pod auf einem Node mit Block-Speicher (EBS)', cat: 0, why: 'Ein Node schreibt: RWO.' },
        { text: 'Mehrere Webserver-Pods auf verschiedenen Nodes lesen dieselben statischen Assets', cat: 1, why: 'Viele Leser, kein Schreiben: ROX.' },
        { text: 'Mehrere Replikate laden Dateien auf einen gemeinsamen NFS-Speicher hoch', cat: 2, why: 'Viele Nodes schreiben: RWX.' },
        { text: 'Ein Batch-Job auf einem Node schreibt Ergebnisse auf eine Platte', cat: 0, why: 'Ein Node genügt.' },
        { text: 'Ein Dokumentenarchiv, das nur noch gelesen wird, von vielen Nodes', cat: 1, why: 'Nur lesen, viele Nodes.' },
      ],
      hint: 'Wie viele Nodes, lesen oder schreiben?',
      explain: 'RWO: ein Node; ROX: viele Nodes lesen; RWX: viele Nodes schreiben.',
    },
    {
      id: 'm153-c5', kind: 'terminal', concepts: ['pv.pool'],
      prompt: 'Liste alle PersistentVolumes des Clusters auf (Kurzform).',
      accept: ['^kubectl get (pv|persistentvolumes?)$'], example: 'kubectl get pv',
      output: 'NAME      CAPACITY   ACCESS MODES   RECLAIM POLICY   STATUS      CLAIM   STORAGECLASS   AGE\npv-vol1   1Gi        RWO            Retain           Available                           5s',
      near: [{ re: '^kubectl get (pv|persistentvolumes?) -n', msg: 'PVs liegen im Cluster, nicht im Namespace – `-n` ist unnötig.' }],
      hint: '`pv` ist die Kurzform von `persistentvolumes`.',
      explain: '`kubectl get pv` zeigt Größe, Modi, Reclaim-Policy, Status und den gebundenen Claim.',
    },
    {
      id: 'm153-c6', kind: 'fill', concepts: ['pv.modes', 'pv.capacity'],
      prompt: 'Ergänze das PV: Es soll 5 Gibibyte groß sein und von **vielen Nodes beschreibbar** sein.',
      template: 'spec:\n  accessModes:\n    - {0}\n  capacity:\n    storage: {1}',
      blanks: [
        { options: ['ReadWriteMany', 'ReadWriteOnce', 'ReadOnlyMany', 'WriteMany'], correct: 0, why: 'RWX = viele Nodes lesen und schreiben.' },
        { options: ['5Gi', '5 GB', '5gb', '5G B'], correct: 0, why: '`Gi` ist Gibibyte; `5 GB` ist ungültig.' },
      ],
      hint: 'Viele Nodes schreiben · Gi.',
      explain: 'accessModes ist eine Liste; die Größe eine Quantity.',
    },
  ],
  quiz: [
    {
      id: 'm153-q1', kind: 'choice', concepts: ['pv.modes'],
      prompt: 'Zwei Pods auf **demselben Node** nutzen ein `ReadWriteOnce`-Volume gleichzeitig. Geht das?',
      options: [
        { text: 'Ja – RWO beschränkt auf einen **Node**, nicht auf einen Pod.', why: '' },
        { text: 'Nein – RWO erlaubt nur einen Pod.', why: 'Das wäre `ReadWriteOncePod`.' },
        { text: 'Nein – dafür braucht man immer RWX.', why: 'RWX wird nur für mehrere Nodes nötig.' },
        { text: 'Nur mit hostPath.', why: 'Der Modus hängt nicht am Quelltyp.' },
      ],
      correct: 0,
      hint: 'Einheit des Modus?',
      explain: 'RWO = ein Node; mehrere Pods dort dürfen es teilen. `ReadWriteOncePod` beschränkt auf einen Pod.',
    },
    {
      id: 'm153-q2', kind: 'multi', concepts: ['pv.pool', 'pv.source', 'pv.capacity'],
      prompt: 'Welche Aussagen über PersistentVolumes stimmen?',
      options: [
        { text: 'Ein PV gehört keinem Namespace.', correct: true, why: 'PVs sind clusterweit.' },
        { text: 'Ein PV legt in der Regel der Administrator an.', correct: true, why: 'Er beschreibt den Pool.' },
        { text: '`hostPath` ist für Produktion empfohlen.', correct: false, why: 'Die Quelle rät ausdrücklich ab.' },
        { text: '`1Gi` und `1G` sind dieselbe Größe.', correct: false, why: '1Gi = 1024³ Byte, 1G = 1000³ Byte.' },
        { text: 'Ändert man die Speicherquelle im PV, muss man keine Pod-Dateien ändern.', correct: true, why: 'Die Pods kennen nur den Claim.' },
      ],
      hint: 'Rollen, Namespace, Einheit.',
      explain: 'Die Entkopplung ist der Gewinn: Admin ändert PV, Pods bleiben gleich.',
    },
    {
      id: 'm153-q3', kind: 'diagnose', concepts: ['pv.modes', 'pv.source'],
      prompt: 'Zwei Pods nutzen denselben RWO-Claim (EBS-ähnlicher CSI-Speicher). Einer läuft, der andere hängt.',
      scenario: 'Pod `writer-a` läuft auf `node01`, `writer-b` hängt auf `node02` in `ContainerCreating`.',
      needClues: 2,
      commands: [
        { label: 'kubectl get pods -o wide', re: '^kubectl get pods -o wide$', out: 'writer-a  Running            node01\nwriter-b  ContainerCreating  node02', clue: true },
        { label: 'kubectl describe pod writer-b', re: '^kubectl describe pod writer-b$', out: 'Warning  FailedAttachVolume  Multi-Attach error for volume "pvc-1" Volume is already used by pod(s) writer-a', clue: true },
        { label: 'kubectl get pv', re: '^kubectl get pv$', out: 'pvc-1  10Gi  RWO  Delete  Bound  default/shared', clue: true },
        { label: 'kubectl get nodes', re: '^kubectl get nodes$', out: 'alle Ready' },
      ],
      question: 'Was ist die Ursache?',
      options: [
        { text: 'Das Volume ist RWO und hängt am Node `node01`; `node02` darf es nicht gleichzeitig nutzen.', why: '' },
        { text: '`node02` ist nicht Ready.', why: 'Alle Nodes sind Ready.' },
        { text: 'Das PV ist zu klein.', why: 'Die Kapazität ist nicht das Problem.' },
        { text: 'Die Reclaim-Policy ist `Delete`.', why: 'Sie spielt beim Mounten keine Rolle.' },
      ],
      correct: 0,
      hint: 'Multi-Attach error.',
      explain: 'Lösung: beide Pods auf denselben Node (Affinity) oder RWX-fähiger Speicher.',
    },
  ],
  reward: { xp: 480, credits: 140, item: 'Pool-Siegel', lore: 'Der Archivar öffnet das Magazin: Regale, Größen, Zugriffsregeln – und niemand muss mehr einzeln verhandeln.' },
  summary: [
    'PV = clusterweiter Speicher-Pool, vom Admin beschrieben; Pods kennen nur Claims.',
    'accessModes: RWO (ein Node), ROX (viele lesen), RWX (viele schreiben), RWOP (ein Pod).',
    'Größen sind Quantities: `1Gi` ≠ `1G`; `1 GB` ist ungültig.',
    '`hostPath` ist nur zum Üben; produktiv NFS/CSI/Cloud.',
    'Quellkorrekturen: nicht abgeschlossene Quotes, GB vs. Gi, RWO bezieht sich auf einen Node.',
  ],
}
