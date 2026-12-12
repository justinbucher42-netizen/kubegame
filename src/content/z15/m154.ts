import type { Mission } from '../../core/types'
import { NODES, OBJ, POD_FILE, PV, PVC, claimVol, podV } from './shared'

const BUGGY_POD = 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: mypod\nspec:\n  containers:\n    - name: myfrontend\n      image: nginx\n      volumeMounts:\n        - mountPath: "/var/www/html"\n          name: mypd\n  volumes:\n    - name: mypd\n      persistentVolumeClaim:\n        claimName: myclaim\n'

export const m154: Mission = {
  id: 'm-15-4', zoneId: 'z15', order: 4, title: 'PersistentVolumeClaims: Speicher anfordern & freigeben', sourceId: '7.6', difficulty: 3, minutes: 50,
  alert: 'DATEN-ARCHIV · Ein Claim hängt auf Pending, ein anderer klebt an einem Volume, das niemand mehr kennt. Der Archivar verlangt: Bindung verstehen.',
  briefing: 'Administratoren legen **PersistentVolumes** an, Nutzer stellen **PersistentVolumeClaims (PVC)**. Kubernetes **bindet** jeden Claim an **genau ein** passendes PV. Findet es keins, bleibt der Claim **`Pending`** – bis eins auftaucht.',
  concepts: [
    { id: 'pvc.bind', title: 'Bindung PVC ↔ PV', skill: 'storage', summary: 'Jeder PVC wird an **genau ein** PV gebunden (1:1). Gesucht wird ein PV mit **ausreichender Kapazität** und passenden **accessModes**, `volumeMode`, `storageClassName` (und ggf. `selector`). Ein kleinerer Claim darf an ein größeres PV; der Rest bleibt **ungenutzt** und ist für andere gesperrt.' },
    { id: 'pvc.pending', title: 'Pending-Claims', skill: 'storage', summary: 'Passt kein PV, bleibt der PVC `Pending` und bindet **automatisch**, sobald ein passendes PV erscheint. Ursachen: zu klein, falsche Modi, falsche StorageClass, selector ohne Treffer.' },
    { id: 'pvc.use', title: 'Claim im Pod nutzen', skill: 'storage', summary: 'Im Pod: `volumes[].persistentVolumeClaim.claimName: <PVC-Name>` plus `volumeMounts`. Der PVC muss im **selben Namespace** liegen. Für Deployments/ReplicaSets gehört der Block in `spec.template.spec`.' },
    { id: 'pvc.select', title: 'selector & Labels', skill: 'storage', summary: 'Gibt es mehrere passende PVs, wählt `spec.selector.matchLabels` im PVC ein bestimmtes anhand der **Labels des PV**. Ohne selector wird das kleinste passende PV gewählt.' },
    { id: 'pvc.reclaim', title: 'Reclaim-Policy', skill: 'storage', summary: 'Beim Löschen des PVC entscheidet `persistentVolumeReclaimPolicy` am PV: **Retain** (Standard für manuelle PVs: PV bleibt, Status `Released`, nicht wiederverwendbar bis Admin eingreift), **Delete** (PV und Speicher werden gelöscht), **Recycle** (veraltet: Daten löschen und frei geben).' },
    { id: 'pvc.protect', title: 'PVC-Schutz', skill: 'storage', summary: 'Ein PVC, das noch von einem Pod genutzt wird, wird beim Löschen nur `Terminating` (Finalizer `kubernetes.io/pvc-protection`), bis der Pod weg ist – Schutz vor Datenverlust.' },
  ],
  theory: [
    {
      title: 'Bindung: wie ein Claim sein Volume findet', level: 'basics',
      blocks: [
        { t: 'code', lang: 'yaml', code: 'apiVersion: v1\nkind: PersistentVolumeClaim\nmetadata:\n  name: my-claim\nspec:\n  accessModes:\n    - ReadWriteOnce\n  resources:\n    requests:\n      storage: 500Mi', caption: 'pvc-definition.yaml' },
        { t: 'text', md: 'Der Claim fragt **mindestens 500Mi** mit RWO an. Ein PV mit `1Gi` und RWO passt; der Claim zeigt danach `CAPACITY 1Gi` – er bekommt das **ganze** PV.' },
        { t: 'diagram', id: 'pvc-bind', caption: 'Claim anpassen und beobachten, welches PV gewählt wird (Simulator).' },
        { t: 'compare', head: ['Kriterium', 'Muss passen'], rows: [['Kapazität', 'PV ≥ Claim'], ['accessModes', 'PV bietet alle vom Claim verlangten Modi'], ['volumeMode', 'gleich (Filesystem/Block)'], ['storageClassName', 'gleich (auch leer = „kein Class“)'], ['selector', 'Labels des PV, wenn angegeben']] },
        { t: 'callout', kind: 'pitfall', title: 'Verschwendung durch 1:1', md: 'Ein 500Mi-Claim auf einem 100Gi-PV blockiert das **ganze** PV. Der Rest ist verloren – deshalb wählt Kubernetes das **kleinste passende** PV.' },
      ],
    },
    {
      title: 'Claim im Pod, Deployment und Löschen', level: 'advanced',
      blocks: [
        { t: 'code', lang: 'yaml', code: BUGGY_POD.replace('myclaim', 'my-claim'), caption: 'Pod mit Claim (korrigiert: claimName = my-claim)' },
        { t: 'callout', kind: 'source', title: 'Inkonsistenz in der Quelle', md: 'Die Quelle legt den Claim `my-claim` an, der Pod referenziert aber `claimName: myclaim` (ohne Bindestrich) – so hängt der Pod in `Pending`: *persistentvolumeclaim "myclaim" not found*. Außerdem: Das EBS-PV-Beispiel der Quelle nutzt das entfernte In-Tree-Plug-in (seit 1.27 weg, → CSI). Und: Das Beispiel „Retain“ heißt in der Quelle, das PV sei „nicht wiederverwendbar bis manuell gelöscht“ – tatsächlich ist es danach `Released` und bleibt samt Daten stehen, bis der Admin **claimRef** löscht oder das PV neu anlegt.' },
        { t: 'steps', title: 'Das Löschen eines PVC', steps: [
          { title: '1 · `kubectl delete pvc my-claim`', md: 'Nutzt noch ein Pod den Claim, wird er `Terminating` (pvc-protection) bis der Pod weg ist.' },
          { title: '2 · PV reagiert auf die Policy', md: '**Retain**: PV `Released`, Daten bleiben. **Delete**: PV und Speicher verschwinden (nur wenn das Plug-in löschen kann). **Recycle**: veraltet.' },
          { title: '3 · Wiederverwenden (Retain)', md: 'Admin kopiert ggf. die Daten und entfernt die Bindung: `kubectl patch pv NAME -p \'{"spec":{"claimRef":null}}\'` → `Available`.' },
        ] },
        { t: 'callout', kind: 'best', title: 'Retain für wertvolle Daten', md: 'Das Löschen eines versehentlich angelegten PVC darf keine Datenbank vernichten: **Retain** ist die sichere Wahl; **Delete** ist für Wegwerf-/Dev-Umgebungen.' },
      ],
    },
    {
      title: 'Selector und Fehlersuche', level: 'production',
      blocks: [
        { t: 'code', lang: 'yaml', code: 'spec:\n  accessModes:\n    - ReadWriteOnce\n  resources:\n    requests:\n      storage: 500Mi\n  selector:\n    matchLabels:\n      tier: fast', caption: 'PVC mit selector: nur PVs mit Label `tier=fast`' },
        { t: 'callout', kind: 'debug', title: 'PVC bleibt Pending – Checkliste', md: '`kubectl describe pvc NAME` nennt den Grund (`no persistent volumes available for this claim and no storage class is set`). Dann: `kubectl get pv` – Größe, **ACCESS MODES**, **STORAGECLASS**, Labels, Status `Available`? Ein bereits `Bound`/`Released` PV zählt nicht.' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm154-c1', kind: 'lab', concepts: ['pvc.bind'],
      prompt: '**Erste Bindung.** Im Cluster liegt das PV `pv-vol1` (1Gi, RWO). Lege `pvc-definition.yaml` (500Mi) an und prüfe, dass der Claim `Bound` ist.',
      seed: { nodes: NODES, vol: { apply: [PV('pv-vol1', '1Gi')] }, files: { 'pvc-definition.yaml': OBJ(PVC('my-claim', '500Mi')) } },
      goals: [
        { text: 'Claim `my-claim` ist an `pv-vol1` gebunden', goal: { t: 'pvc', name: 'my-claim', phase: 'Bound', vol: 'pv-vol1' } },
        { text: 'Du hast die Bindung angesehen', goal: { t: 'ran', re: '^kubectl get (pvc|persistentvolumeclaims?)' } },
      ],
      solution: ['kubectl create -f pvc-definition.yaml', 'kubectl get pvc', 'kubectl get pv'],
      hint: '`kubectl create -f …` und `kubectl get pvc`.',
      explain: 'Der Claim bekommt das ganze 1Gi-PV (CAPACITY 1Gi), obwohl er nur 500Mi angefragt hat.',
    },
    {
      id: 'm154-c2', kind: 'lab', concepts: ['pvc.pending', 'pvc.bind'],
      prompt: '**Pending.** Der Claim `big-claim` will 3Gi, es gibt nur ein 1Gi-PV. Lege den Claim an, lies mit `describe` die Ursache und füge dann `pv-big.yaml` (5Gi) hinzu – der Claim bindet **automatisch**.',
      seed: { nodes: NODES, vol: { apply: [PV('pv-small', '1Gi')] }, files: { 'big-claim.yaml': OBJ(PVC('big-claim', '3Gi')), 'pv-big.yaml': OBJ(PV('pv-big', '5Gi')) } },
      goals: [
        { text: 'Ursache gelesen', goal: { t: 'ran', re: '^kubectl describe (pvc|persistentvolumeclaims?) big-claim' } },
        { text: 'Claim bindet an `pv-big`', goal: { t: 'pvc', name: 'big-claim', phase: 'Bound', vol: 'pv-big' } },
      ],
      solution: ['kubectl create -f big-claim.yaml', 'kubectl get pvc', 'kubectl describe pvc big-claim', 'kubectl create -f pv-big.yaml', 'kubectl get pvc'],
      hint: 'Ein PV kann auch **nach** dem Claim erscheinen.',
      explain: 'Ein Pending-Claim wartet, bis ein passendes PV existiert. Das 1Gi-PV bleibt frei – zu klein.',
    },
    {
      id: 'm154-c3', kind: 'lab', concepts: ['pvc.use', 'pvc.bind'],
      prompt: '**Daten, die bleiben.** PV `pv-vol1` und der Claim `my-claim` sind vorbereitet; `pod.yaml` nutzt den Claim unter `/opt`. Starte den Pod, schreibe `kubectl exec mypod -- sh -c "echo hallo > /opt/f"`, lösche den Pod, starte ihn neu und lies die Datei wieder.',
      seed: { nodes: NODES, vol: { apply: [PV('pv-vol1', '1Gi'), PVC('my-claim', '500Mi')] }, files: { 'pod.yaml': POD_FILE(podV('mypod', claimVol('my-claim'), '/opt')) } },
      goals: [
        { text: 'Die Datei liegt auf dem PV', goal: { t: 'vfile', store: 'pv:pv-vol1', path: '/f', has: 'hallo' } },
        { text: 'Der Pod wurde gelöscht und neu gestartet', goal: { t: 'ran', re: '^kubectl delete pod mypod' } },
        { text: 'Datei im neuen Pod gelesen', goal: { t: 'ran', re: '^kubectl exec mypod -- cat /opt/f' } },
      ],
      solution: ['kubectl create -f pod.yaml', 'sleep 15', 'kubectl exec mypod -- sh -c "echo hallo > /opt/f"', 'kubectl delete pod mypod', 'kubectl create -f pod.yaml', 'sleep 15', 'kubectl exec mypod -- cat /opt/f'],
      hint: 'Pod zweimal aus derselben Datei anlegen; der PVC bleibt.',
      explain: 'Der Pod ist ersetzbar, das PV nicht. Die Daten liegen auf dem Volume, nicht im Container.',
    },
    {
      id: 'm154-c4', kind: 'yaml', concepts: ['pvc.use'],
      prompt: 'Der Pod soll den Claim `my-claim` unter `/var/www/html` einhängen – bleibt aber `Pending`. Finde die **zwei** Fehler.',
      code: 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: mypod\nspec:\n  containers:\n    - name: myfrontend\n      image: nginx\n      volumeMounts:\n        - mountPath: "/var/www/html"\n          name: mypd\n  volumes:\n    - name: my-pd\n      persistentVolumeClaim:\n        claimName: myclaim\n',
      bugs: [
        { line: 13, why: 'Der Volume-Name `my-pd` passt nicht zum `volumeMount` (`mypd`).', fixes: ['    - name: my-pd', '    - name: mypd', '    - name: pd'], fix: 1 },
        { line: 15, why: 'Der Claim heißt `my-claim`; `myclaim` existiert nicht (der Pod bleibt Pending).', fixes: ['        claimName: myclaim', '        claimName: my-claim', '        claimName: my-claim.yaml'], fix: 1 },
      ],
      hint: 'Vergleiche beide Namen.',
      explain: 'Zwei Namen müssen stimmen: Volume-Name (mount ↔ volume) und `claimName` (volume ↔ PVC).',
    },
    {
      id: 'm154-c5', kind: 'lab', concepts: ['pvc.reclaim', 'pvc.bind'],
      prompt: '**Datenrettung mit Retain.** `pv-vol1` (Retain) ist an `my-claim` gebunden. Lösche den Claim, beobachte `Released`, gib das PV frei (`claimRef` entfernen) und binde es mit `new-claim.yaml` neu.',
      seed: { nodes: NODES, vol: { apply: [PV('pv-vol1', '1Gi', { reclaim: 'Retain' }), PVC('my-claim', '500Mi')] }, files: { 'new-claim.yaml': OBJ(PVC('new-claim', '500Mi')) } },
      goals: [
        { text: 'PV war `Released` (angesehen)', goal: { t: 'ran', re: '^kubectl get pv' } },
        { text: 'claimRef entfernt', goal: { t: 'ran', re: '^kubectl patch pv pv-vol1 .*claimRef' } },
        { text: '`pv-vol1` ist an `new-claim` gebunden', goal: { t: 'pv', name: 'pv-vol1', phase: 'Bound', claim: 'default/new-claim' } },
      ],
      solution: ['kubectl delete pvc my-claim', 'kubectl get pv', 'kubectl create -f new-claim.yaml', 'kubectl get pvc', 'kubectl patch pv pv-vol1 -p \'{"spec":{"claimRef":null}}\'', 'kubectl get pvc'],
      hint: 'Ein `Released`-PV bindet nicht von selbst neu. `kubectl patch pv pv-vol1 -p \'{"spec":{"claimRef":null}}\'`.',
      explain: '**Retain**: PV und Daten bleiben, aber `Released` – erst nach Entfernen des `claimRef` wird es wieder `Available`.',
    },
    {
      id: 'm154-c6', kind: 'classify', concepts: ['pvc.reclaim'],
      prompt: 'Welche Reclaim-Policy beschreibt das Verhalten?',
      categories: ['Retain', 'Delete', 'Recycle (veraltet)'],
      items: [
        { text: 'PV und Daten bleiben, PV wartet auf den Admin', cat: 0, why: 'Standard für manuell angelegte PVs.' },
        { text: 'Der Speicher auf dem Backend wird zusammen mit dem PV entfernt', cat: 1, why: 'Üblich bei dynamischer Bereitstellung.' },
        { text: 'Daten werden gelöscht (`rm -rf`), das PV wieder frei', cat: 2, why: 'Veraltet; heute dynamische Bereitstellung.' },
        { text: 'Status `Released` nach dem Löschen des Claims', cat: 0, why: 'Das PV existiert noch, hat aber keinen Claim mehr.' },
        { text: 'Gut für Wegwerf-Entwicklungsumgebungen', cat: 1, why: 'Nichts bleibt liegen.' },
      ],
      hint: 'Was passiert mit dem PV nach `delete pvc`?',
      explain: 'Retain = behalten (Admin entscheidet), Delete = wegwerfen, Recycle = veraltet.',
    },
    {
      id: 'm154-c8', kind: 'lab', concepts: ['pvc.select', 'pvc.bind'],
      prompt: '**Gezielt wählen.** Zwei PVs sind frei: `pv-slow` (1Gi, Label `tier=slow`) und `pv-fast` (2Gi, Label `tier=fast`). Ohne selector bekäme der Claim das kleinere `pv-slow`. `claim.yaml` hat einen `selector` auf `tier: fast`. Lege ihn an.',
      seed: { nodes: NODES, vol: { apply: [PV('pv-slow', '1Gi', { labels: '    tier: slow\n' }), PV('pv-fast', '2Gi', { labels: '    tier: fast\n' })] }, files: { 'claim.yaml': OBJ(PVC('fast-claim', '500Mi', { extra: '  selector:\n    matchLabels:\n      tier: fast\n' })) } },
      goals: [
        { text: 'Claim bindet an `pv-fast`', goal: { t: 'pvc', name: 'fast-claim', phase: 'Bound', vol: 'pv-fast' } },
        { text: '`pv-slow` bleibt frei', goal: { t: 'pv', name: 'pv-slow', phase: 'Available' } },
      ],
      solution: ['kubectl create -f claim.yaml', 'kubectl get pvc', 'kubectl get pv'],
      hint: 'Der selector vergleicht Labels des **PV**.',
      explain: '`selector.matchLabels` zwingt die Bindung auf das PV mit passendem Label – auch wenn ein kleineres frei wäre.',
    },
    {
      id: 'm154-c9', kind: 'lab', concepts: ['pvc.protect', 'pvc.use'],
      prompt: '**Schutz vor Datenverlust.** Der Pod `mypod` nutzt den Claim `my-claim`. Versuche, den Claim zu löschen – er bleibt `Terminating`. Entferne den Pod, danach verschwindet der Claim.',
      seed: { nodes: NODES, vol: { apply: [PV('pv-vol1', '1Gi'), PVC('my-claim', '500Mi')] }, files: { 'pod.yaml': POD_FILE(podV('mypod', claimVol('my-claim'), '/opt')) } },
      goals: [
        { text: 'Claim-Löschung versucht', goal: { t: 'ran', re: '^kubectl delete (pvc|persistentvolumeclaims?) my-claim' } },
        { text: 'Der Pod ist weg', goal: { t: 'podup', name: 'mypod', absent: true } },
        { text: 'Der Claim ist weg', goal: { t: 'pvc', name: 'my-claim', absent: true } },
      ],
      solution: ['kubectl create -f pod.yaml', 'sleep 15', 'kubectl delete pvc my-claim', 'kubectl get pvc', 'kubectl delete pod mypod', 'kubectl get pvc'],
      hint: 'Erst `kubectl create -f pod.yaml`, dann Claim löschen, dann Pod löschen.',
      explain: 'Der Finalizer `pvc-protection` hält den Claim, solange ein Pod ihn nutzt.',
    },
    {
      id: 'm154-c7', kind: 'terminal', concepts: ['pvc.pending', 'pvc.bind'],
      prompt: 'Zeige die Details des Claims `my-claim`, um die Ursache für `Pending` zu sehen.',
      accept: ['^kubectl describe (pvc|persistentvolumeclaims?) my-claim$'], example: 'kubectl describe pvc my-claim',
      output: 'Name:          my-claim\nStatus:        Pending\nEvents:\n  Warning  FailedBinding  no persistent volumes available for this claim and no storage class is set',
      near: [{ re: '^kubectl get (pvc|persistentvolumeclaims?) my-claim', msg: 'Mit `describe` (nicht `get`) siehst du die Events.' }],
      hint: '`kubectl describe pvc NAME`.',
      explain: 'Die Events nennen den Grund; danach `kubectl get pv`.',
    },
  ],
  quiz: [
    {
      id: 'm154-q1', kind: 'choice', concepts: ['pvc.bind', 'pvc.select'],
      prompt: 'Zwei PVs passen (1Gi und 10Gi, beide RWO). Der Claim fragt 500Mi an – ohne selector. Welches PV bekommt er?',
      options: [
        { text: 'Das 1Gi-PV – das kleinste passende.', why: '' },
        { text: 'Das 10Gi-PV – das größte.', why: 'Kubernetes verschwendet nicht absichtlich.' },
        { text: 'Beide – der Rest wird aufgeteilt.', why: 'Die Bindung ist 1:1.' },
        { text: 'Keins – ohne selector bleibt der Claim Pending.', why: 'Der selector ist optional.' },
      ],
      correct: 0,
      hint: 'Wie wählt Kubernetes bei mehreren Treffern?',
      explain: 'Das kleinste passende PV; mit `selector.matchLabels` lässt sich ein bestimmtes erzwingen.',
    },
    {
      id: 'm154-q2', kind: 'multi', concepts: ['pvc.protect', 'pvc.reclaim', 'pvc.pending'],
      prompt: 'Welche Aussagen stimmen?',
      options: [
        { text: 'Ein PVC, den noch ein Pod nutzt, wird beim Löschen `Terminating`, bis der Pod weg ist.', correct: true, why: 'Finalizer pvc-protection.' },
        { text: 'Ein Pending-Claim bindet automatisch, wenn ein passendes PV erscheint.', correct: true, why: 'Der Controller prüft laufend.' },
        { text: 'Der Rest eines zu großen PV steht anderen Claims zur Verfügung.', correct: false, why: 'Die Bindung ist 1:1, der Rest bleibt ungenutzt.' },
        { text: 'Ein `Released`-PV mit Retain wird automatisch wieder `Available`.', correct: false, why: 'Der Admin muss den claimRef entfernen.' },
        { text: 'Recycle ist die empfohlene Policy für neue Cluster.', correct: false, why: 'Veraltet.' },
      ],
      hint: '1:1, Schutz, Retain.',
      explain: 'Bindung, Schutz und Retain-Verhalten sind die drei Knackpunkte.',
    },
    {
      id: 'm154-q3', kind: 'diagnose', concepts: ['pvc.pending', 'pvc.bind', 'pvc.use'],
      prompt: 'Ein Pod bleibt `Pending`. Er hängt am Claim `data-claim`.',
      scenario: 'Es gibt ein PV `pv-fast` (10Gi, RWX, StorageClass `fast`). Der Claim fragt 5Gi, RWX, ohne StorageClass.',
      needClues: 2,
      commands: [
        { label: 'kubectl get pvc', re: '^kubectl get pvc$', out: 'data-claim  Pending                      5Gi  RWX', clue: true },
        { label: 'kubectl get pv', re: '^kubectl get pv$', out: 'pv-fast  10Gi  RWX  Retain  Available  fast', clue: true },
        { label: 'kubectl describe pvc data-claim', re: '^kubectl describe pvc data-claim$', out: 'Warning  FailedBinding  no persistent volumes available for this claim and no storage class is set', clue: true },
        { label: 'kubectl get nodes', re: '^kubectl get nodes$', out: 'alle Ready' },
      ],
      question: 'Warum bindet der Claim nicht?',
      options: [
        { text: 'Die StorageClass passt nicht: das PV hat `fast`, der Claim keine.', why: '' },
        { text: 'Das PV ist zu klein.', why: '10Gi ≥ 5Gi.' },
        { text: 'Die accessModes passen nicht.', why: 'Beide RWX.' },
        { text: 'Die Nodes sind nicht bereit.', why: 'Alle Ready.' },
      ],
      correct: 0,
      hint: 'Vergleiche die Spalte STORAGECLASS.',
      explain: 'Der Claim braucht `storageClassName: fast` (oder das PV muss ohne Class sein).',
    },
  ],
  reward: { xp: 640, credits: 180, item: 'Bindungs-Siegel', lore: 'Ein Claim, ein Volume, eine Ehe – und der Archivar weiß, wie man sie ohne Datenverlust trennt.' },
  summary: [
    'PVC bindet 1:1 an ein PV: Kapazität ≥, accessModes, volumeMode, StorageClass, selector.',
    'Ohne passendes PV: `Pending` – bindet automatisch, sobald eins erscheint; Ursache via `describe pvc`.',
    'Im Pod: `persistentVolumeClaim.claimName` = Name des PVC (selber Namespace); Volume-Name muss zum mount passen.',
    'Reclaim: Retain (PV bleibt, `Released`, claimRef entfernen), Delete (alles weg), Recycle (veraltet).',
    'PVC-Schutz: Löschen wartet, solange ein Pod den Claim nutzt.',
  ],
}
