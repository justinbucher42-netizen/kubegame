import type { Mission } from '../../core/types'

const NODES = [{ name: 'controlplane', role: 'control-plane' as const }, { name: 'node01' }]
const TLS = '--endpoints=https://127.0.0.1:2379 --cacert=/etc/kubernetes/pki/etcd/ca.crt --cert=/etc/kubernetes/pki/etcd/server.crt --key=/etc/kubernetes/pki/etcd/server.key'
const ETCD_BAD = 'spec:\n  containers:\n  - command:\n    - etcd\n    - --data-dir=/var/lib/etcd-from-backup\n    volumeMounts:\n    - mountPath: /var/lib/etcd\n      name: etcd-data\n  volumes:\n  - hostPath:\n      path: /var/lib/etcd-backup\n      type: DirectoryOrCreate\n    name: etcd-data'
const POD_V2 = 'apiVersion: v2\nkind: Pod\nmetadata:\n  name: myapp-prod\n  labels:\n    app: myapp\n    type: front-end\nspec:\n  containers:\n  - name: nginx-controller\n    image: nginx'

export const m105: Mission = {
  id: 'm-10-5', zoneId: 'z10', order: 5, title: 'Backup und Restore', sourceId: '5.5', difficulty: 4, minutes: 55,
  alert: 'WARTUNGSDOCK · Ein falscher Befehl hat das Deployment `payments` samt Konfiguration gelöscht. Nur wer vorher gesichert hat, kann NEXUS jetzt zurückholen.',
  briefing: 'Was sichert man bei Kubernetes? **Definitionsdateien** (am besten in Git), den **Zustand im API-Server** (per `kubectl get … -o yaml`, Velero) und **etcd** selbst (Snapshot). Du sicherst auf allen drei Wegen, deckst die Lücken von `kubectl get all` auf, und stellst einen **gelöschten Zustand aus einem etcd-Snapshot** wieder her – inklusive der Falle, in die die Quelle (und viele Anleitungen) hineinführen.',
  concepts: [
    { id: 'bak.what', title: 'Was sichert man?', skill: 'operations', summary: '**1.** Definitionsdateien (deklarativ, in Git – wer das tut, kann den Cluster neu aufbauen), **2.** den Cluster-Zustand (etcd oder API-Abfrage – auch imperativ angelegte Objekte), **3.** **Persistent Volumes** (Anwendungsdaten; ein etcd-Snapshot enthält sie **nicht**). Backups gehören **außerhalb** des Clusters/Nodes gespeichert und müssen regelmäßig **getestet** werden.' },
    { id: 'bak.api', title: 'Backup über den API-Server', skill: 'operations', summary: '`kubectl get all --all-namespaces -o yaml > backup.yaml` sichert nur **eine Auswahl**: `all` umfasst Pods, Services, Deployments, ReplicaSets (…) – **nicht** ConfigMaps, Secrets, PVCs, Ingress, RBAC, CRDs. Besser: gezielte Ressourcenlisten oder Werkzeuge wie **Velero** (Ark). Vorteil: funktioniert auch **ohne etcd-Zugang** (Managed Kubernetes), einzelne Objekte/Namespaces lassen sich wiederherstellen.' },
    { id: 'bak.snap', title: 'etcd-Snapshot', skill: 'operations', summary: '`etcdctl snapshot save DATEI` (mit `--endpoints/--cacert/--cert/--key`) erzeugt eine konsistente Momentaufnahme **aller** Objekte; `snapshot status` (heute `etcdutl`) zeigt Hash, Revision, Keys, Größe. Die Datei gehört **vom Node weg** gesichert. Quelle: `ETCD_API=3` ist ein Tippfehler – es heißt `ETCDCTL_API`.' },
    { id: 'bak.restore', title: 'Restore aus dem Snapshot', skill: 'operations', summary: '`snapshot restore DATEI --data-dir NEU` legt ein **neues** Datenverzeichnis an (initialisiert dabei einen **neuen Cluster** – so kann kein Mitglied versehentlich in einen alten Cluster geraten). Danach muss etcd **dieses Verzeichnis nutzen**: bei kubeadm das **hostPath-Volume** `etcd-data` im Static-Pod-Manifest ändern (das kubelet startet etcd neu); bei Handinstallation `--data-dir` in der Unit, `daemon-reload`, `restart etcd`. Der API-Server (und alle Clients) sehen danach den Zustand **zum Zeitpunkt des Snapshots**.' },
    { id: 'bak.pitfalls', title: 'Fallstricke und Quellenfehler', skill: 'troubleshooting', summary: '`apiVersion: v2` im Pod der Quelle (richtig: `v1`); garbled `etcd controls snapshot restore`; ein **Tippfehler im hostPath** legt dank `DirectoryOrCreate` ein **leeres** Verzeichnis an – der Cluster wirkt wie gelöscht; ändert man nur `--data-dir` (nicht den gemounteten Pfad), landen Daten im flüchtigen Container; ein Restore **überschreibt** nichts (bestehender Pfad → Fehler); bei mehreren etcd-Mitgliedern gelten besondere Regeln (alle neu initialisieren).' },
  ],
  theory: [
    {
      title: 'Was sichern – und wie?', level: 'production',
      blocks: [
        { t: 'compare', head: ['Kandidat', 'Warum', 'Wie'], rows: [
          ['Definitionsdateien', 'Reproduzierbare Neuanlage; deklarativ = ein Ordner pro Anwendung', 'In **Git** ablegen (der bevorzugte Weg)'],
          ['Cluster-Zustand', 'Enthält auch **imperativ** Angelegtes (`kubectl create …`), das niemand dokumentiert hat', 'API-Abfrage (`kubectl get … -o yaml`, Velero) **oder** etcd-Snapshot'],
          ['Persistent Volumes', 'Anwendungsdaten – ein etcd-Snapshot enthält sie **nicht**', 'Storage-/Volume-Snapshots, anwendungseigene Backups'],
        ] },
        { t: 'callout', kind: 'why', title: 'Warum nicht nur Git?', md: 'Weil nicht jeder im Team deklarativ arbeitet: Jemand legt ein Secret oder einen Namespace per `kubectl create` an, ohne es aufzuschreiben. Der Cluster-Zustand ist die **Wahrheit**; Git ist die **Absicht**. Sicher ist, beides zu haben.' },
        { t: 'code', lang: 'bash', code: 'kubectl get all --all-namespaces -o yaml > all-deploy-services.yaml\n# enthält NICHT: ConfigMaps, Secrets, PVCs, Ingress, RBAC, CRDs, ResourceQuotas …\nkubectl get configmaps,secrets,pvc,ingress --all-namespaces -o yaml > more.yaml' },
        { t: 'callout', kind: 'pitfall', title: '„all“ ist nicht alles', md: 'Die Quelle nennt selbst Lücken (CRDs, ressourcenspezifische Optionen, Namespaces, Drittanbieter-Ressourcen). Merke dir vor allem: **`kubectl get all` zeigt keine ConfigMaps und keine Secrets.** Ein Restore daraus ergäbe Pods ohne ihre Konfiguration. Fertige Werkzeuge wie **Velero** lösen das und sichern auf Wunsch auch Volumes.' },
        { t: 'callout', kind: 'source', title: 'Fehler im Beispiel der Quelle', md: 'Das Pod-Manifest der Quelle nutzt `apiVersion: v2` – es gibt **kein** Pod-`v2`; richtig ist `v1`. Die Bezeichnung „Definitionsdateien … Verzeichnis“ ist inhaltlich ok.' },
      ],
    },
    {
      title: 'etcd-Snapshot erstellen und prüfen', level: 'production',
      blocks: [
        { t: 'diagram', id: 'etcd-backup', caption: 'Sichere, lösche etwas, stelle wieder her – oder verschreibe dich beim Pfad: Der Simulator führt jeden Schritt wirklich aus.' },
        { t: 'code', lang: 'bash', code: 'export ETCDCTL_API=3        # in der Quelle als ETCD_API=3 – Tippfehler\netcdctl snapshot save /opt/snapshot.db \\\n  --endpoints=https://127.0.0.1:2379 \\\n  --cacert=/etc/kubernetes/pki/etcd/ca.crt \\\n  --cert=/etc/kubernetes/pki/etcd/server.crt \\\n  --key=/etc/kubernetes/pki/etcd/server.key\n\netcdutl snapshot status /opt/snapshot.db -w table     # Hash, Revision, Keys, Größe\n#   (etcdctl snapshot status – deprecated)' },
        { t: 'text', md: 'Ein Snapshot ist **konsistent** und enthält **alle** Objekte (inkl. Secrets – schütze die Datei!). Ohne Optionen scheitert `snapshot save` am TLS (Mission 4). Speichere die Datei **nicht nur auf dem Control-Plane-Node** (Node weg = Backup weg), sichere sie regelmäßig und **teste die Wiederherstellung**.' },
        { t: 'callout', kind: 'best', title: 'Bei verwaltetem Kubernetes', md: 'Bei EKS/GKE/AKS gibt es meist **keinen Zugang zu etcd**. Dann ist die **API-Abfrage** (bzw. Velero) der Weg.' },
      ],
    },
    {
      title: 'Restore – und seine Fallen', level: 'production',
      blocks: [
        { t: 'steps', title: 'Restore bei kubeadm (etcd als Static Pod)', steps: [
          { title: '1 · Snapshot in ein NEUES Verzeichnis wiederherstellen', md: '`etcdutl snapshot restore /opt/snapshot.db --data-dir /var/lib/etcd-from-backup` – legt das Verzeichnis an und initialisiert einen **neuen Cluster** (neue Cluster-ID). Ein bestehendes Verzeichnis wird **nicht** überschrieben (Fehler).' },
          { title: '2 · Manifest anpassen', md: 'In `/etc/kubernetes/manifests/etcd.yaml` den **hostPath** des Volumes `etcd-data` auf das neue Verzeichnis ändern. Das kubelet erkennt die Änderung und startet etcd neu.' },
          { title: '3 · Warten und prüfen', md: 'etcd und kube-apiserver starten neu (kurz keine Antworten). Danach zeigt `kubectl get …` den Zustand **zum Snapshot-Zeitpunkt**; Änderungen danach sind weg.' },
        ] },
        { t: 'code', lang: 'yaml', code: '# etcd.yaml (Auszug) – nur der hostPath zeigt auf das neue Verzeichnis:\n    - --data-dir=/var/lib/etcd              # Pfad IM Container – bleibt!\n    volumeMounts:\n    - mountPath: /var/lib/etcd\n      name: etcd-data\n  volumes:\n  - hostPath:\n      path: /var/lib/etcd-from-backup       # Pfad AUF dem Node – hier ändern\n      type: DirectoryOrCreate\n    name: etcd-data' },
        { t: 'callout', kind: 'pitfall', title: 'Die gefährlichste Falle: leerer etcd', md: '`type: DirectoryOrCreate` **legt fehlende Verzeichnisse an**. Ein **Tippfehler** im neuen Pfad (`…-from-backp`) führt also nicht zu einem Fehler, sondern zu einem **frischen, leeren etcd**: Der Cluster antwortet, aber alles ist „weg“. Korrigiere den Pfad – das alte Verzeichnis ist unverändert. Ändert man dagegen **nur** `--data-dir` (nicht den gemounteten Pfad), schreibt etcd ins flüchtige Container-Dateisystem – nach dem nächsten Neustart ist ebenfalls alles leer.' },
        { t: 'callout', kind: 'source', title: 'Handinstallation vs. kubeadm', md: 'Die Quelle beschreibt eine **Handinstallation** mit systemd: `service kube-apiserver stop` → `snapshot restore … --data-dir` → `--data-dir` in `etcd.service` ändern → `systemctl daemon-reload` → `service etcd restart` → `service kube-apiserver start`. Das passt dort. Bei **kubeadm** gibt es kein systemd-Unit: Static-Pod-Manifest ändern (s. o.); das manuelle Stoppen des API-Servers ist nicht nötig (er verliert kurz die Verbindung). Der Befehl in der Quelle ist garbled („etcd controls snapshot restore“) – gemeint ist `etcdctl|etcdutl snapshot restore`.' },
        { t: 'callout', kind: 'internal', title: 'Mehrere etcd-Mitglieder', md: 'Bei **HA** (mehrere etcd-Knoten) muss der Restore **auf jedem Mitglied** mit denselben `--initial-cluster`/`--name`/`--initial-advertise-peer-urls`-Werten laufen, und alle Mitglieder starten mit den neuen Verzeichnissen. Das übst du in Sektor 18; hier arbeitest du mit **einem** Mitglied.' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm105-c1', kind: 'lab', concepts: ['bak.api', 'bak.what', 'bak.pitfalls'],
      prompt: 'Sichere den Zustand über den **API-Server**. Schreibe `kubectl get all --all-namespaces -o yaml` nach `backup.yaml`. Prüfe, dass `all` **keine ConfigMaps/Secrets** enthält (`kubectl get configmaps -A` zeigt sie), und sichere sie zusätzlich in `backup-config.yaml` (`kubectl get configmaps,secrets --all-namespaces -o yaml`).',
      seed: { nodes: NODES, deployments: [{ name: 'payments', image: 'nginx', replicas: 2 }], services: [{ name: 'payments', port: 80, selector: { app: 'payments' } }], configMaps: [{ name: 'app-config', data: { MODE: 'prod' } }], secrets: [{ name: 'db-creds', data: { password: 's3cret' } }] },
      goals: [
        { text: '`backup.yaml` enthält die Deployments', goal: { t: 'file', path: 'backup.yaml', re: 'kind: Deployment' } },
        { text: '`backup.yaml` enthält (erwartungsgemäß) keine ConfigMap', goal: { t: 'file', path: 'backup.yaml', re: '^(?![\\s\\S]*kind: ConfigMap)[\\s\\S]*kind: Deployment' } },
        { text: '`backup-config.yaml` enthält die ConfigMap', goal: { t: 'file', path: 'backup-config.yaml', re: 'kind: ConfigMap' } },
        { text: '`backup-config.yaml` enthält das Secret', goal: { t: 'file', path: 'backup-config.yaml', re: 'kind: Secret' } },
      ],
      solution: ['kubectl get all --all-namespaces -o yaml > backup.yaml', 'kubectl get configmaps --all-namespaces', 'kubectl get configmaps,secrets --all-namespaces -o yaml > backup-config.yaml'],
      hint: 'Die Umleitung `> datei` schreibt die Ausgabe in eine Datei. `all` ist eine **Auswahl**.',
      explain: '`kubectl get all` liefert Pods, Services, Deployments, ReplicaSets – aber keine ConfigMaps, Secrets, PVCs, Ingress, RBAC oder CRDs. Eine vollständige API-Sicherung nennt die Ressourcen ausdrücklich (oder nutzt Velero). Achtung: Secrets in der Sicherungsdatei sind nur base64 – die Datei ist sensibel.',
    },
    {
      id: 'm105-c2', kind: 'yaml', concepts: ['bak.pitfalls', 'bak.what'],
      prompt: 'Das Pod-Manifest aus der Quelle wird vom API-Server abgelehnt. Finde den Fehler.',
      code: POD_V2,
      bugs: [
        { line: 1, why: 'Es gibt kein `v2` für Pods – die API-Version von Pods ist **`v1`** (Fehler in der Quelle).', fixes: ['apiVersion: v2', 'apiVersion: v1', 'apiVersion: apps/v1'], fix: 1 },
      ],
      hint: 'Die erste Zeile.',
      explain: 'Pods, Services und ConfigMaps gehören zur Kern-API-Gruppe: `apiVersion: v1`. (Deployments: `apps/v1`.) Der Fehler steht so in der Quelle – ein Beispiel, warum man auch Backups/Beispiele prüft.',
    },
    {
      id: 'm105-c3', kind: 'lab', concepts: ['bak.snap', 'etcdctl.tls'],
      prompt: 'Erstelle einen **etcd-Snapshot** `/opt/snapshot.db` auf dem Control-Plane-Node (`ssh controlplane`) – mit allen TLS-Pflichtoptionen – und prüfe ihn mit `etcdutl snapshot status /opt/snapshot.db` (Hash, Revision, Keys).',
      seed: { nodes: NODES, ops: { etcd: true }, deployments: [{ name: 'payments', image: 'nginx', replicas: 2 }] },
      goals: [
        { text: 'Der Snapshot `/opt/snapshot.db` existiert', goal: { t: 'file', path: '/opt/snapshot.db' } },
        { text: 'Du hast den Snapshot geprüft', goal: { t: 'ran', re: '^etcd(ctl|utl) snapshot status /opt/snapshot\\.db' } },
      ],
      solution: ['ssh controlplane', `etcdctl snapshot save /opt/snapshot.db ${TLS}`, 'etcdutl snapshot status /opt/snapshot.db -w table'],
      hint: 'Wie in Mission 4: `--endpoints`, `--cacert`, `--cert`, `--key`. `snapshot status` arbeitet auf der Datei.',
      explain: 'Der Snapshot ist eine konsistente Momentaufnahme aller Objekte. `snapshot status` zeigt Hash, Revision und Anzahl der Schlüssel – so prüft man, dass das Backup lesbar ist. Danach gehört die Datei **vom Node weg**.',
    },
    {
      id: 'm105-c4', kind: 'lab', concepts: ['bak.restore', 'bak.snap', 'bak.pitfalls'],
      prompt: '**Disaster-Recovery.** (1) Sichere mit einem Snapshot `/opt/snapshot.db`. (2) Simuliere den Unfall: `kubectl delete deployment payments` und `kubectl delete configmap app-config`. (3) Stelle den Snapshot mit `etcdutl snapshot restore /opt/snapshot.db --data-dir /var/lib/etcd-from-backup` wieder her. (4) Zeige etcd das neue Verzeichnis: ändere im Manifest `/etc/kubernetes/manifests/etcd.yaml` den hostPath (`sed -i \'s#path: /var/lib/etcd#path: /var/lib/etcd-from-backup#\' …`), warte (`sleep 30`) und prüfe, dass `payments` und `app-config` zurück sind.',
      seed: { nodes: NODES, ops: { etcd: true }, deployments: [{ name: 'payments', image: 'nginx', replicas: 2 }], configMaps: [{ name: 'app-config', data: { MODE: 'prod' } }] },
      goals: [
        { text: 'Snapshot erstellt', goal: { t: 'file', path: '/opt/snapshot.db' } },
        { text: 'Snapshot wiederhergestellt (neues Verzeichnis)', goal: { t: 'ran', re: '^etcd(ctl|utl) snapshot restore /opt/snapshot\\.db .*--data-dir[= ]/var/lib/etcd-from-backup' } },
        { text: 'etcd nutzt das neue Datenverzeichnis', goal: { t: 'etcd', active: '/var/lib/etcd-from-backup' } },
        { text: 'Das Deployment `payments` ist zurück (2 Replikas)', goal: { t: 'deploy', name: 'payments', replicas: 2 } },
        { text: 'Die ConfigMap `app-config` ist zurück', goal: { t: 'cfg', kind: 'configmap', name: 'app-config', key: 'MODE', value: 'prod' } },
      ],
      solution: ['ssh controlplane', `etcdctl snapshot save /opt/snapshot.db ${TLS}`, 'exit', 'kubectl delete deployment payments', 'kubectl delete configmap app-config', 'kubectl get deployments', 'ssh controlplane', 'etcdutl snapshot restore /opt/snapshot.db --data-dir /var/lib/etcd-from-backup', "sed -i 's#path: /var/lib/etcd#path: /var/lib/etcd-from-backup#' /etc/kubernetes/manifests/etcd.yaml", 'exit', 'sleep 30', 'kubectl get deployments', 'kubectl get configmaps'],
      hint: 'Der Restore allein ändert nichts am laufenden Cluster – erst das Manifest macht das neue Verzeichnis aktiv. `sed` ersetzt nur den hostPath (`path:` – nicht `mountPath:`).',
      explain: '`snapshot restore` legt ein neues Verzeichnis an (nie ein bestehendes). Erst die Änderung des **hostPath** im Static-Pod-Manifest lässt etcd es nutzen; danach liegt der Zustand zum Snapshot-Zeitpunkt vor – gelöschte Objekte sind zurück, Änderungen nach dem Snapshot sind weg.',
    },
    {
      id: 'm105-c5', kind: 'yaml', concepts: ['bak.restore', 'bak.pitfalls'],
      prompt: 'Nach einem Restore nach `/var/lib/etcd-from-backup` startet etcd – aber der Cluster ist leer. Finde die **zwei** Fehler im Manifest-Auszug.',
      code: ETCD_BAD,
      bugs: [
        { line: 7, why: 'Der gemountete Pfad (`mountPath`) muss zu `--data-dir` passen. Hier zeigt `--data-dir` auf `/var/lib/etcd-from-backup`, gemountet wird aber `/var/lib/etcd` – etcd schreibt ins flüchtige Container-Dateisystem.', fixes: ['    - mountPath: /var/lib/etcd', '    - mountPath: /var/lib/etcd-from-backup', '    - mountPath: /var/lib/etcd/member'], fix: 1 },
        { line: 11, why: 'Der hostPath hat einen Tippfehler (`etcd-backup` statt `etcd-from-backup`). Wegen `DirectoryOrCreate` wird er als **leeres** Verzeichnis neu angelegt – der Restore wird nie benutzt.', fixes: ['      path: /var/lib/etcd-backup', '      path: /var/lib/etcd-from-backup', '      path: /var/lib/etcd'], fix: 1 },
      ],
      hint: 'Drei Pfade müssen zusammenpassen: `--data-dir`, `mountPath`, `hostPath` – und der hostPath muss genau der Restore-Ordner sein.',
      explain: 'Es gibt zwei richtige Wege: nur den **hostPath** auf das neue Verzeichnis zeigen lassen (und `--data-dir` = `mountPath` unverändert lassen) – oder alle drei Angaben konsistent auf das neue Verzeichnis setzen. Mischformen verlieren Daten.',
    },
    {
      id: 'm105-c6', kind: 'order', concepts: ['bak.restore', 'bak.snap'],
      prompt: 'Bringe die Wiederherstellung eines kubeadm-Clusters aus dem Snapshot in die richtige Reihenfolge.',
      items: [
        'Vorhandenen Snapshot prüfen (`etcdutl snapshot status`)',
        '`etcdutl snapshot restore … --data-dir /var/lib/etcd-from-backup` ausführen',
        'hostPath des Volumes `etcd-data` in `/etc/kubernetes/manifests/etcd.yaml` auf das neue Verzeichnis ändern',
        'Warten, bis das kubelet etcd und den API-Server neu gestartet hat',
        'Mit `kubectl get …` prüfen, ob der Zustand zum Snapshot-Zeitpunkt zurück ist',
      ],
      hint: 'Prüfen, wiederherstellen, aktivieren, warten, verifizieren.',
      explain: 'Der Restore bereitet nur das Verzeichnis vor; aktiv wird es erst durch die Manifest-Änderung. Danach immer verifizieren.',
    },
    {
      id: 'm105-c7', kind: 'classify', concepts: ['bak.what', 'bak.api', 'bak.snap'],
      prompt: 'Welche Sicherungsart passt zur Aussage?',
      categories: ['API-Abfrage / Velero', 'etcd-Snapshot', 'weder noch (separat sichern)'],
      items: [
        { text: 'Funktioniert auch bei Managed Kubernetes ohne etcd-Zugang', cat: 0, why: 'Nur der API-Server ist erreichbar.' },
        { text: 'Enthält alle Objekte des Clusters in einer Datei, inklusive CRDs und RBAC', cat: 1, why: 'etcd speichert alles – Snapshot = vollständiger Zustand.' },
        { text: 'Ermöglicht, einzelne Namespaces oder Ressourcen gezielt wiederherzustellen', cat: 0, why: 'Ein etcd-Restore ersetzt dagegen den ganzen Cluster-Zustand.' },
        { text: 'Daten, die eine Datenbank in einem Persistent Volume speichert', cat: 2, why: 'Weder API-Objekte noch etcd enthalten Volumeninhalte – dafür Volume-Snapshots/App-Backups.' },
        { text: 'Der Restore setzt den gesamten Cluster auf den Stand der Sicherung zurück', cat: 1, why: 'Alles nach dem Snapshot geht verloren.' },
        { text: 'Die YAML-Dateien deiner Anwendungen in einem Git-Repository', cat: 2, why: 'Das sind Definitionsdateien (Absicht), kein Zustandsbackup – beides ergänzt sich.' },
      ],
      hint: 'Was wird gesichert – Objekte (API/etcd) oder Daten in Volumes?',
      explain: 'API-Abfrage: flexibel, auch ohne etcd; etcd-Snapshot: vollständig, aber alles-oder-nichts; Volume-Daten: separat.',
    },
  ],
  quiz: [
    {
      id: 'm105-q1', kind: 'diagnose', concepts: ['bak.restore', 'bak.pitfalls'],
      prompt: 'Nach dem Restore ist der Cluster „leer“: keine Deployments, keine ConfigMaps – obwohl der Snapshot gültig war. Finde die Ursache.',
      scenario: 'Restore nach /var/lib/etcd-from-backup, Manifest bearbeitet, etcd und API-Server laufen wieder.',
      needClues: 2,
      commands: [
        { label: 'kubectl get deployments -A', re: '^kubectl get (deployments?|deploy)( -A| --all-namespaces)$', out: 'NAMESPACE     NAME      READY   UP-TO-DATE   AVAILABLE\nkube-system   coredns   2/2     2            2', clue: true },
        { label: 'grep -A2 hostPath /etc/kubernetes/manifests/etcd.yaml', re: '^grep -A2 hostPath /etc/kubernetes/manifests/etcd\\.yaml$', out: '  - hostPath:\n      path: /var/lib/etcd-from-backp\n      type: DirectoryOrCreate', clue: true },
        { label: 'ls /var/lib', re: '^ls /var/lib$', out: 'etcd  etcd-from-backup  etcd-from-backp  kubelet', clue: true },
        { label: 'kubectl get nodes', re: '^kubectl get nodes$', out: 'NAME           STATUS   ROLES           AGE   VERSION\ncontrolplane   Ready    control-plane   2d    v1.30.0' },
      ],
      question: 'Was ist die Ursache?',
      options: [
        { text: 'Tippfehler im hostPath (`…-from-backp`): `DirectoryOrCreate` hat ein **leeres** Verzeichnis angelegt, etcd startete als neuer, leerer Cluster. Pfad korrigieren auf `/var/lib/etcd-from-backup`.', why: '' },
        { text: 'Der Snapshot war beschädigt.', why: 'Das Restore-Verzeichnis `etcd-from-backup` existiert; es wird nur nicht benutzt.' },
        { text: 'Der API-Server ist abgestürzt und liefert nur Cache.', why: 'Er antwortet normal – mit leerem Inhalt.' },
        { text: 'Man hätte `--data-dir` ändern müssen, nicht den hostPath.', why: 'Der hostPath ist der Pfad auf dem Node – dort liegt der Fehler.' },
      ],
      correct: 0,
      hint: 'Vergleiche den hostPath im Manifest mit dem Verzeichnis, in das der Restore schrieb.',
      explain: 'DirectoryOrCreate macht aus einem Tippfehler einen **leeren** etcd. Korrigiert man den Pfad, ist der Zustand wieder da: das alte Verzeichnis war ja unverändert.',
    },
    {
      id: 'm105-q2', kind: 'choice', concepts: ['bak.restore', 'bak.snap'],
      prompt: 'Warum verlangt `snapshot restore` ein **neues** `--data-dir` und überschreibt nicht das bestehende?',
      options: [
        { text: 'Der Restore initialisiert einen neuen Cluster (neue Cluster-ID); ein neues Verzeichnis verhindert, dass etcd-Mitglieder versehentlich in einen alten Cluster geraten – und das alte Verzeichnis bleibt als Rückfallebene.', why: '' },
        { text: 'Weil etcd im laufenden Betrieb keine Dateien ändern darf.', why: 'Der Restore läuft auf Dateien; die Begründung ist die Cluster-Identität.' },
        { text: 'Weil das Verzeichnis `/var/lib/etcd` schreibgeschützt ist.', why: 'Es ist normal beschreibbar.' },
        { text: 'Das ist nur eine Konvention, kein Muss.', why: 'Der Befehl bricht ab, wenn das Verzeichnis existiert.' },
      ],
      correct: 0,
      hint: 'Was passiert beim Restore mit Cluster-Identität und Mitgliedern?',
      explain: 'Ein Restore erzeugt einen neuen Cluster mit neuen Mitgliedern. Das neue Verzeichnis schützt vor Vermischung und erlaubt die Rückkehr zum alten Stand.',
    },
    {
      id: 'm105-q3', kind: 'multi', concepts: ['bak.what', 'bak.api', 'bak.pitfalls'],
      prompt: 'Welche Aussagen zu Backup und Restore sind richtig?',
      options: [
        { text: '`kubectl get all -A -o yaml` sichert auch ConfigMaps und Secrets.', correct: false, why: '`all` umfasst nur eine Auswahl (Pods, Services, Deployments, ReplicaSets …).' },
        { text: 'Ein etcd-Snapshot enthält die Inhalte von Persistent Volumes.', correct: false, why: 'Er enthält nur API-Objekte (die PV/PVC-Beschreibungen), nicht die Daten.' },
        { text: 'Bei Managed Kubernetes ist die API-Abfrage (z. B. Velero) oft der einzige Weg.', correct: true, why: 'Es gibt dort meist keinen etcd-Zugang.' },
        { text: 'Das Snapshot-File sollte außerhalb des Control-Plane-Nodes aufbewahrt und die Wiederherstellung regelmäßig getestet werden.', correct: true, why: 'Node weg = Backup weg; ungetestete Backups sind Hoffnung.' },
        { text: 'Die Quelle schreibt `ETCD_API=3`; die Variable heißt korrekt `ETCDCTL_API`.', correct: true, why: 'Ein Tippfehler der Quelle.' },
      ],
      hint: 'Was fehlt in `all`? Was steckt nicht im Snapshot?',
      explain: 'Gute Backups sind vollständig (Ressourcen explizit nennen), liegen extern und werden getestet – und man kennt ihre Grenzen (Volumes!).',
    },
  ],
  reward: { xp: 460, credits: 150, item: 'Archiv-Siegel', lore: 'Das Archiv von NEXUS ist gesichert – und du hast bewiesen, dass du es zurückholen kannst. Das Wartungsdock hat nur noch einen Wächter: den, der alles gleichzeitig prüft.' },
  summary: [
    'Sichern: **Definitionsdateien** (Git), **Zustand** (API-Abfrage/Velero oder etcd-Snapshot), **Volumes** (separat). `kubectl get all` enthält **keine** ConfigMaps/Secrets/PVCs/CRDs.',
    '`etcdctl snapshot save DATEI` + vier TLS-Optionen; prüfen mit `etcdutl snapshot status`; Datei **extern** sichern, Restore **testen**.',
    'Restore: `snapshot restore … --data-dir NEU` (nie ein bestehendes), dann bei kubeadm den **hostPath** im Static-Pod-Manifest ändern; `--data-dir` und `mountPath` bleiben konsistent. **Tippfehler im hostPath = leerer etcd.**',
    'Quellfehler: `apiVersion: v2` → `v1`; `ETCD_API` → `ETCDCTL_API`; „etcd controls …“ garbled; systemd-Ablauf nur für Handinstallationen.',
  ],
}
