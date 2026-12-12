import type { Boss } from '../../core/types'
import { NODES, OBJ, POD_FILE, PV, PVC, SC, claimVol, podV } from './shared'

export const boss15: Boss = {
  zoneId: 'z15',
  name: 'DATEN-GOLEM ARCHIVAR-9',
  tagline: 'Was nicht auf einem Volume liegt, liegt im Vergessen.',
  intro: 'Im tiefsten Magazin des Daten-Archivs erhebt sich **Archivar-9**, ein Golem aus Festplatten. Er prüft, ob du Daten **von der Container-Schicht bis zur dynamischen Bereitstellung** sicher durch den Cluster führst: Claims binden, Verlorenes erklären, Konfiguration prüfen, Daten nach dem Löschen retten, Volumes wachsen lassen – und den Weg eines Volumes durch CSI kennen.',
  stages: [
    {
      title: 'Phase 1 · Der Claim, der nicht passt',
      story: 'Der Claim `archive-claim` will 2Gi **ReadWriteMany**. Im Magazin liegt nur ein 5Gi-PV mit **ReadWriteOnce**. Archivar-9 will sehen, dass du die Ursache **liest** und das passende Stück ergänzt.',
      task: {
        id: 'b15-s1', kind: 'lab', bossOnly: true, concepts: ['pvc.pending', 'pvc.bind', 'pv.modes', 'pv.capacity'],
        prompt: 'Lege `claim.yaml` an, lies mit `kubectl describe pvc archive-claim` die Ursache und ergänze `pv-rwx.yaml` (RWX) – der Claim soll an `pv-rwx` binden.',
        seed: { nodes: NODES, vol: { apply: [PV('pv-rwo', '5Gi')] }, files: { 'claim.yaml': OBJ(PVC('archive-claim', '2Gi', { modes: 'ReadWriteMany' })), 'pv-rwx.yaml': OBJ(PV('pv-rwx', '3Gi', { modes: 'ReadWriteMany' })) } },
        goals: [
          { text: 'Ursache gelesen', goal: { t: 'ran', re: '^kubectl describe pvc archive-claim' } },
          { text: 'Claim bindet an `pv-rwx`', goal: { t: 'pvc', name: 'archive-claim', phase: 'Bound', vol: 'pv-rwx' } },
        ],
        solution: ['kubectl create -f claim.yaml', 'kubectl get pvc', 'kubectl describe pvc archive-claim', 'kubectl create -f pv-rwx.yaml', 'kubectl get pvc'],
        hint: 'Die Zugriffsmodi des vorhandenen PV passen nicht – ein PV mit RWX fehlt.',
        explain: 'Bindung braucht Kapazität **und** accessModes. Das RWO-PV ist groß genug, aber nicht RWX – der Claim wartet, bis ein passendes PV erscheint.',
      },
    },
    {
      title: 'Phase 2 · Die verschwundene Datenbank',
      story: 'Ein Entwickler berichtet: „Nach jedem Neustart des Pods ist meine Datenbank leer.“ Archivar-9 legt dir die Fakten vor.',
      task: {
        id: 'b15-s2', kind: 'diagnose', bossOnly: true, concepts: ['sd.cow', 'sd.mounts', 'vk.transient', 'vk.emptydir'],
        prompt: 'Finde die Ursache.',
        scenario: 'Pod `db` (Image `postgres`) schreibt nach `/var/lib/postgresql/data`. Der Container wurde mehrfach neu gestartet (RESTARTS 3). In der Pod-Spec stehen keine `volumes`.',
        needClues: 2,
        commands: [
          { label: 'kubectl describe pod db', re: '^kubectl describe pod db$', out: 'Containers: db  Restart Count: 3\nMounts:  <none>\nVolumes: <none>', clue: true },
          { label: 'kubectl get pod db -o yaml', re: '^kubectl get pod db -o yaml$', out: 'spec:\n  containers:\n  - name: db\n    image: postgres\n(kein volumeMounts, kein volumes)', clue: true },
          { label: 'kubectl get pv', re: '^kubectl get pv$', out: 'No resources found', clue: true },
          { label: 'kubectl get nodes', re: '^kubectl get nodes$', out: 'alle Ready' },
        ],
        question: 'Was ist die Ursache?',
        options: [
          { text: 'Ohne Volume liegen die Daten in der Container-Schicht – ein Neustart legt eine neue an und die Daten sind weg.', why: '' },
          { text: 'Der Node ist defekt.', why: 'Alle Nodes sind Ready.' },
          { text: 'Das Image `postgres` ist schreibgeschützt.', why: 'Die Container-Schicht ist schreibbar, nur flüchtig.' },
          { text: 'Es fehlt eine StorageClass.', why: 'Auch ohne Klasse ginge hostPath/emptyDir/PVC – hier fehlt jedes Volume.' },
        ],
        correct: 0,
        hint: 'Was steht unter `Mounts`?',
        explain: 'Container-Schicht = vergänglich. Ein PVC (oder wenigstens ein emptyDir gegen Container-Neustarts) ist nötig; für echte Datenbanken ein PVC.',
      },
    },
    {
      title: 'Phase 3 · Drei stille Fehler',
      story: 'Der Claim für die Archivdaten hat drei Fehler, die zusammen dafür sorgen, dass er nie bindet.',
      task: {
        id: 'b15-s3', kind: 'yaml', bossOnly: true, concepts: ['sc.use', 'pv.capacity', 'pv.modes', 'sc.class'],
        prompt: 'Der Claim soll 5Gi, RWO, von der Klasse `archive-sc` anfordern. Finde die **drei** Fehler.',
        code: 'apiVersion: v1\nkind: PersistentVolumeClaim\nmetadata:\n  name: archive-claim\nspec:\n  accessModes:\n    - ReadWriteOnec\n  storageClassName: archive\n  resources:\n    requests:\n      storage: 5 Gi\n',
        bugs: [
          { line: 7, why: '`ReadWriteOnec` ist ein Tippfehler; gültig: `ReadWriteOnce`.', fixes: ['    - ReadWriteOnec', '    - ReadWriteOnce', '    - ReadOnce'], fix: 1 },
          { line: 8, why: 'Die Klasse heißt `archive-sc`; der Name muss exakt stimmen.', fixes: ['  storageClassName: archive', '  storageClassName: archive-sc', '  storageClass: archive-sc'], fix: 1 },
          { line: 11, why: '`5 Gi` mit Leerzeichen ist keine gültige Quantity: `5Gi`.', fixes: ['      storage: 5 Gi', '      storage: 5Gi', '      storage: 5GB'], fix: 1 },
        ],
        hint: 'Modus · Klassenname · Einheit.',
        explain: 'Alle drei Fehler gleichen den typischen Quellfehlern: Tippfehler, Namensabweichung, ungültige Quantity.',
      },
    },
    {
      title: 'Phase 4 · Datenrettung nach dem Löschen',
      story: 'Jemand hat den Claim `old-claim` gelöscht – das PV `pv-data` (Reclaim **Retain**) hält noch die wichtige Datei `keep.txt`. Archivar-9 verlangt: Bring die Daten an einen neuen Claim `archive-claim`, **ohne sie zu verlieren**.',
      task: {
        id: 'b15-s4', kind: 'lab', bossOnly: true, concepts: ['pvc.reclaim', 'pv.pool', 'pvc.bind', 'pvc.protect'],
        prompt: 'Lösche `old-claim`, gib `pv-data` frei (`claimRef` entfernen) und binde es mit `archive-claim.yaml` neu. Die Datei muss erhalten bleiben.',
        seed: { nodes: NODES, vol: { apply: [PV('pv-data', '2Gi', { reclaim: 'Retain', path: '/tmp/pv-data' }), PVC('old-claim', '1Gi')], nodeFiles: { node01: { '/tmp/pv-data/keep.txt': 'wichtig' } } }, files: { 'archive-claim.yaml': OBJ(PVC('archive-claim', '1Gi')) } },
        goals: [
          { text: '`old-claim` ist gelöscht', goal: { t: 'pvc', name: 'old-claim', absent: true } },
          { text: '`pv-data` ist an `archive-claim` gebunden', goal: { t: 'pv', name: 'pv-data', phase: 'Bound', claim: 'default/archive-claim' } },
          { text: 'Die Daten sind noch da', goal: { t: 'vfile', store: 'pv:pv-data', path: '/keep.txt', has: 'wichtig' } },
        ],
        solution: ['kubectl delete pvc old-claim', 'kubectl get pv', "kubectl patch pv pv-data -p '{\"spec\":{\"claimRef\":null}}'", 'kubectl create -f archive-claim.yaml', 'kubectl get pvc'],
        hint: 'Retain → `Released` → `claimRef` entfernen → neuer Claim.',
        explain: 'Retain schützt die Daten; erst das Entfernen des alten `claimRef` macht das PV wieder `Available`.',
      },
    },
    {
      title: 'Phase 5 · Die Fabrik und das wachsende Archiv',
      story: 'Klasse `archive-sc` (WaitForFirstConsumer, mit Erweiterung) steht bereit. Der Claim `archive-claim` hat 1Gi – das reicht nicht mehr. Archivar-9 will einen laufenden Pod **und** 2Gi.',
      task: {
        id: 'b15-s5', kind: 'lab', bossOnly: true, concepts: ['sc.bind', 'sc.expand', 'sc.static', 'pvc.use'],
        prompt: 'Lege `claim.yaml` und `pod.yaml` an (Pending ist bis zum Pod normal), warte, bis der Pod läuft, und vergrößere den Claim auf `2Gi`.',
        seed: { nodes: NODES, vol: { apply: [SC('archive-sc', 'rancher.io/local-path', 'volumeBindingMode: WaitForFirstConsumer\nallowVolumeExpansion: true\n')] }, files: { 'claim.yaml': OBJ(PVC('archive-claim', '1Gi', { sc: 'archive-sc' })), 'pod.yaml': POD_FILE(podV('archiv', claimVol('archive-claim'), '/data')) } },
        goals: [
          { text: 'Der Pod läuft', goal: { t: 'podup', name: 'archiv' } },
          { text: 'Claim hat 2Gi', goal: { t: 'pvc', name: 'archive-claim', phase: 'Bound', cap: '2Gi' } },
        ],
        solution: ['kubectl create -f claim.yaml', 'kubectl get pvc', 'kubectl create -f pod.yaml', 'sleep 20', 'kubectl get pvc', 'kubectl patch pvc archive-claim -p \'{"spec":{"resources":{"requests":{"storage":"2Gi"}}}}\'', 'kubectl get pvc'],
        hint: 'Erst Claim, dann Pod, dann `kubectl patch pvc …`.',
        explain: '`WaitForFirstConsumer` bindet mit dem Pod; Erweiterung geht nur mit `allowVolumeExpansion: true`.',
      },
    },
    {
      title: 'Phase 6 · Der Weg eines Volumes',
      story: 'Zum Schluss prüft Archivar-9 dein Gedächtnis: In welcher Reihenfolge ruft Kubernetes den CSI-Treiber an?',
      task: {
        id: 'b15-s6', kind: 'order', bossOnly: true, concepts: ['vk.csi', 'sc.class', 'sc.static'],
        prompt: 'Ordne den Lebenslauf eines **dynamisch bereitgestellten CSI-Volumes**.',
        items: ['Ein PVC nennt eine StorageClass', '`CreateVolume`: der Treiber legt das Volume an', '`ControllerPublishVolume`: das Volume wird an den Node angehängt', 'Der Pod nutzt das Volume', '`DeleteVolume`: nach dem Löschen des PVC (Policy Delete) wird der Speicher freigegeben'],
        hint: 'Anfordern, anlegen, anhängen, nutzen, löschen.',
        explain: 'Claim löst CreateVolume aus; Publish hängt es an den Node; Delete räumt bei `reclaimPolicy: Delete` auf.',
      },
    },
  ],
  victory: 'Archivar-9 zerfällt zu Rauschen – und im Magazin brennt wieder Licht. Du hast Container-Schicht, Volume, PV, PVC und StorageClass zu einem Pfad verbunden: Die Daten bleiben, auch wenn alles andere geht.',
  reward: { xp: 1300, credits: 400, item: 'Archivar-Schlüssel' },
}
