import type { Mission } from '../../core/types'
import { NODES, POD_FILE, podV } from './shared'

const GEN = (vol: string, mount = 'data-volume') => `apiVersion: v1\nkind: Pod\nmetadata:\n  name: random-number-gen\nspec:\n  nodeName: node01\n  restartPolicy: Never\n  containers:\n  - image: alpine\n    name: alpine\n    command: ["/bin/sh", "-c"]\n    args: ["shuf -i 0-100 -n 1 >> /opt/number.out;"]\n    volumeMounts:\n    - mountPath: /opt\n      name: ${mount}\n  volumes:\n${vol}`
const HP = (type = 'Directory') => `  - name: data-volume\n    hostPath:\n      path: /data\n      type: ${type}\n`
const BUGGY = 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: random-number-gen\nspec:\n  containers:\n  - image: alpine\n    name: alpine\n    command: ["/bin/sh", "-c"]\n    args: ["shuf -i 0-100 -n 1 >> /opt/number.out;"]\n    volumeMounts:\n    - mountPath: /opt\n      name: data\n  volumes:\n  - name: data-volume\n    hostPath:\n      path: /data\n      type: Directroy\n'

export const m152: Mission = {
  id: 'm-15-2', zoneId: 'z15', order: 2, title: 'Volumes in Kubernetes: hostPath, emptyDir & Co.', sourceId: '7.4', alsoSources: ['7.3'], difficulty: 2, minutes: 45,
  alert: 'DATEN-ARCHIV · Pods sind flüchtig wie Container. Ein Volume hängt ein Verzeichnis ein, dessen Leben nicht an den Container gebunden ist.',
  briefing: 'Ein Pod, der eine Zufallszahl in eine Datei schreibt, verliert sie beim Löschen – es sei denn, das Verzeichnis liegt auf einem **Volume**. In der Pod-Spec definierst du unter **`volumes`** *woher* der Speicher kommt und unter **`volumeMounts`** *wohin* er im Container eingehängt wird. Beide verbindet der **Name**.',
  concepts: [
    { id: 'vk.transient', title: 'Pods und ihre Daten sind flüchtig', skill: 'storage', summary: 'Wie beim Docker-Container verschwinden Dateien in der Container-Schicht, wenn der Container neu startet oder der Pod gelöscht wird. Pod-Neustart heißt: neue Container-Schicht.' },
    { id: 'vk.volume', title: 'volumes & volumeMounts', skill: 'storage', summary: '`spec.volumes[]` definiert **Name + Quelle** (hostPath, emptyDir, PVC …); `containers[].volumeMounts[]` hängt den **Namen** an einen `mountPath` im Container. Stimmt der Name nicht, lehnt die API den Pod ab (`volumeMounts[0].name: Not found`).' },
    { id: 'vk.hostpath', title: 'hostPath', skill: 'storage', summary: 'Ein Verzeichnis des **Nodes**. Mit `type` (z. B. `Directory`, `DirectoryOrCreate`, `File`) prüft/legt der kubelet es an. Auf mehreren Nodes zeigt derselbe Pfad auf **verschiedene** Verzeichnisse – nur für Einzel-Node-Cluster oder Spezialfälle; zudem ein Sicherheitsrisiko.' },
    { id: 'vk.emptydir', title: 'emptyDir', skill: 'storage', summary: 'Ein leeres Verzeichnis, das mit dem **Pod** entsteht und mit ihm verschwindet. Es **überlebt Container-Neustarts** und wird von allen Containern des Pods geteilt – für Zwischenspeicher und Datenaustausch.' },
    { id: 'vk.csi', title: 'CSI: Container Storage Interface', skill: 'storage', summary: 'Wie **CRI** (Runtimes) und **CNI** (Netzwerk) ist **CSI** ein offener Standard: Speicherhersteller schreiben einen **Treiber**, der RPCs wie `CreateVolume`, `ControllerPublishVolume` und `DeleteVolume` implementiert – Kubernetes (und andere Orchestratoren) rufen sie auf, ohne Hersteller-Code im Kubernetes-Quelltext.' },
    { id: 'vk.backends', title: 'Speicher-Backends', skill: 'storage', summary: 'Neben hostPath unterstützt Kubernetes NFS, Ceph, Cloud-Datenträger (EBS, Azure Disk, Persistent Disk) u. v. m. Der Pod selbst bleibt gleich, nur die Quelle im Volume wechselt – heute meist per **CSI-Treiber**.' },
  ],
  theory: [
    {
      title: 'Das Problem: ein Pod, der seine Zahl vergisst', level: 'basics',
      blocks: [
        { t: 'text', md: 'Wie ein Docker-Container ist auch ein **Pod flüchtig**: Er verarbeitet Daten und wird wieder gelöscht – und die Daten mit ihm. Das Beispiel der Quelle: Ein Pod würfelt eine Zahl zwischen 0 und 100 und schreibt sie nach `/opt/number.out`. Ohne Volume landet die Datei in der Container-Schicht und verschwindet beim Löschen des Pods.' },
        { t: 'code', lang: 'yaml', code: GEN(HP('Directory')).replace('  nodeName: node01\n  restartPolicy: Never\n', ''), caption: 'Pod mit hostPath-Volume: /opt im Container = /data auf dem Node' },
        { t: 'steps', title: 'Schritt für Schritt', steps: [
          { title: '1 · Quelle festlegen (`volumes`)', md: 'Name `data-volume`, Quelle `hostPath` mit `path: /data` und `type: Directory`.' },
          { title: '2 · Einhängen (`volumeMounts`)', md: 'Im Container: `name: data-volume`, `mountPath: /opt`. Der **Name** ist die Verbindung.' },
          { title: '3 · Schreiben', md: '`shuf … >> /opt/number.out` schreibt in Wahrheit nach `/data/number.out` auf dem Node.' },
          { title: '4 · Pod löschen', md: 'Die Datei bleibt auf dem Node liegen – das Volume gehört nicht dem Pod-Container.' },
        ] },
        { t: 'callout', kind: 'source', title: 'Fehler in der Quelle', md: 'Im ersten Beispiel steht `/pot/number.out` statt `/opt/number.out` (Tippfehler). Außerdem sind die **Zwischenschritte unvollständig**: Das zweite YAML definiert nur `volumes`, aber noch kein `volumeMounts`; erst das dritte YAML ist lauffähig. Und `>>` hängt bei jedem Pod-Start eine weitere Zahl an die Datei – bei `restartPolicy: Always` entsteht so eine Endlosschleife aus Neustarts; im Labor nutzen wir `restartPolicy: Never`.' },
      ],
    },
    {
      title: 'hostPath, emptyDir und die Lebensdauer', level: 'advanced',
      blocks: [
        { t: 'compare', head: ['Ablage', 'lebt so lange wie …', 'sichtbar für'], rows: [['Container-Schicht', 'der Container (Neustart = weg)', 'ein Container'], ['`emptyDir`', 'der Pod (übersteht Container-Neustarts)', 'alle Container des Pods'], ['`hostPath`', 'der Node (übersteht den Pod)', 'jeder Pod auf **diesem Node**'], ['PersistentVolumeClaim', 'das PV (übersteht Pod und Node-Wechsel, je nach Backend)', 'Pods, die den Claim nutzen']] },
        { t: 'diagram', id: 'vol-persist', caption: 'Dieselbe Datei, drei Ereignisse: Der Simulator schreibt, löscht und liest – die Matrix ist gemessen.' },
        { t: 'text', md: 'Der **`type`** bei `hostPath` ist eine **Prüfung**: `Directory` verlangt, dass der Pfad schon existiert; `DirectoryOrCreate` legt ihn bei Bedarf an; `File`/`FileOrCreate` gelten Dateien; ohne `type` wird nichts geprüft. Schlägt die Prüfung fehl, bleibt der Pod in **`ContainerCreating`**, und die Events nennen den Grund (`hostPath type check failed: /data is not a directory`).' },
        { t: 'callout', kind: 'pitfall', title: 'hostPath auf mehreren Nodes', md: 'Jeder Node hat sein **eigenes** `/data`. Ein Deployment mit drei Replikaten, die sich Daten über hostPath teilen sollen, sieht auf jedem Node andere Dateien – und nach einer Umplanung auf einen anderen Node sind die Daten scheinbar weg. Außerdem öffnet hostPath das Dateisystem des Nodes für den Container: ein **Sicherheitsproblem** (siehe NetworkPolicies/SecurityContext, Sektor 14).' },
        { t: 'callout', kind: 'best', title: 'Wann was?', md: '**emptyDir** für Zwischenspeicher/Datenaustausch zwischen Containern; **hostPath** nur für Node-nahe Agenten (Logs, Docker-Socket) oder Ein-Node-Experimente; für **Daten, die bleiben müssen**: PersistentVolumes (nächste Missionen).' },
      ],
    },
    {
      title: 'CRI, CNI, CSI: Schnittstellen statt Sonderwege', level: 'advanced',
      blocks: [
        { t: 'text', md: 'Kubernetes band sich früher fest an Docker. Mit weiteren Runtimes (rkt, CRI-O) entstand das **Container Runtime Interface (CRI)**: Jede Runtime, die den Standard erfüllt, funktioniert ohne Änderung am Kubernetes-Code. Dasselbe Muster gilt für Netzwerk (**CNI**) und Speicher (**CSI**).' },
        { t: 'compare', head: ['Schnittstelle', 'Wofür', 'Beispiele'], rows: [['CRI', 'Container-Runtime', 'containerd, CRI-O'], ['CNI', 'Netzwerk-Plug-ins (Sektor 16/17)', 'Calico, Weave, Flannel'], ['CSI', 'Speichertreiber', 'EBS, Azure Disk, Portworx, NetApp, Ceph']] },
        { t: 'text', md: '**CSI ist nicht Kubernetes-spezifisch** – laut Quelle sind auch Cloud Foundry und Mesos dabei. Der Standard legt fest, welche **RPCs** ein Treiber implementieren muss, mit welchen Parametern, Antworten und Fehlercodes.' },
        { t: 'steps', title: 'Der Lebenslauf eines Volumes (vereinfacht)', steps: [
          { title: '1 · `CreateVolume`', md: 'Ein Pod/Claim braucht Speicher: Kubernetes ruft `CreateVolume` mit dem Namen auf; der Treiber legt das Volume auf dem Speichersystem an.' },
          { title: '2 · `ControllerPublishVolume`', md: 'Das Volume soll an einen **Node** angehängt werden: der Treiber verbindet es mit dem Node.' },
          { title: '3 · Pod nutzt das Volume', md: 'Der Node hängt es in den Container ein (die Node-seitigen Schritte `NodeStage/NodePublish` nennt die Quelle nicht).' },
          { title: '4 · `DeleteVolume`', md: 'Wird das Volume nicht mehr gebraucht, außer Betrieb nehmen: der Treiber gibt den Speicher frei.' },
        ] },
        { t: 'callout', kind: 'source', title: 'Präzisierung zur Quelle', md: 'Die Quelle nennt drei RPCs. Die tatsächliche CSI-Spezifikation hat weitere (u. a. `ControllerUnpublishVolume` zum Abhängen, Snapshots, `NodeStageVolume`/`NodePublishVolume`). Außerdem: Das Bild der Quelle ist für alle drei Schnittstellen dasselbe (`CSI`); und `CreateVolume` wird in der Praxis beim **Anlegen eines PersistentVolumeClaims** (dynamische Bereitstellung, Mission 5) ausgelöst – nicht schon beim Pod selbst.' },
      ],
    },
    {
      title: 'Andere Speicher: NFS, Ceph, Cloud-Disks', level: 'production',
      blocks: [
        { t: 'text', md: 'Kubernetes unterstützt viele Quellen: **NFS**, **CephFS**, Fibre Channel, und Cloud-Datenträger wie **AWS EBS**, **Azure Disk/File** und **Google Persistent Disk**. In der Pod-Spec ersetzt du nur den Quelltyp im Volume (`awsElasticBlockStore` statt `hostPath`) – `volumeMounts` bleiben gleich. Der Speicher liegt dann **außerhalb des Nodes** und folgt dem Pod bei Umplanung.' },
        { t: 'code', lang: 'yaml', code: '  volumes:\n  - name: data-volume\n    awsElasticBlockStore:\n      volumeID: <volume-id>\n      fsType: ext4' },
        { t: 'callout', kind: 'source', title: 'Veraltet: der „In-Tree“-EBS-Typ', md: 'Das EBS-Beispiel der Quelle nutzt das eingebaute Volume-Plug-in `awsElasticBlockStore`. Dieses Plug-in wurde in **Kubernetes 1.27 entfernt** – heute verwendet man den **CSI-Treiber** `ebs.csi.aws.com` (über PersistentVolume/StorageClass, Mission 5). Ähnlich wurden viele „In-Tree“-Plug-ins (u. a. GCE PD, Azure Disk, GlusterFS, Flocker) entfernt oder durch CSI ersetzt; die genaue Version je Plug-in hier nicht im Einzelnen geprüft. Im Simulator hängt ein Pod mit `awsElasticBlockStore` in `ContainerCreating`, weil dieser Cluster keine Cloud kennt.' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm152-c1', kind: 'lab', concepts: ['vk.volume', 'vk.hostpath', 'vk.transient'],
      prompt: '**Die Zufallszahl überlebt.** `pod-definition.yaml` ist der fertige Pod der Quelle (`hostPath: /data`, läuft auf `node01`). Lege ihn an, lösche ihn wieder, und prüfe per `ssh node01` mit `cat /data/number.out`, dass die Zahl **auf dem Node** geblieben ist.',
      seed: { nodes: NODES, vol: { nodeDirs: { node01: ['/data'] } }, files: { 'pod-definition.yaml': POD_FILE(GEN(HP('Directory'))) } },
      goals: [
        { text: 'Die Zahl wurde geschrieben (`/data/number.out` auf node01)', goal: { t: 'vfile', store: 'node:node01', path: '/data/number.out', has: '' } },
        { text: 'Der Pod wurde gelöscht', goal: { t: 'ran', re: '^kubectl delete pod random-number-gen' } },
        { text: 'Du hast die Datei auf dem Node gelesen', goal: { t: 'ran', re: '^cat /data/number\\.out' } },
      ],
      solution: ['kubectl create -f pod-definition.yaml', 'kubectl get pod random-number-gen', 'kubectl delete pod random-number-gen', 'ssh node01', 'cat /data/number.out', 'exit'],
      hint: 'Erst `kubectl create -f …`, `kubectl delete pod …`, dann `ssh node01` und `cat /data/number.out`.',
      explain: '`/opt` im Container ist `/data` auf dem Node. Das Löschen des Pods entfernt die Container-Schicht, nicht das Node-Verzeichnis.',
    },
    {
      id: 'm152-c2', kind: 'yaml', concepts: ['vk.volume', 'vk.hostpath'],
      prompt: 'Dieser Pod soll `/data` des Nodes unter `/opt` einhängen. Finde die **zwei** Fehler.',
      code: BUGGY,
      bugs: [
        { line: 12, why: 'Der Name im `volumeMount` (`data`) passt zu keinem Volume (`data-volume`): `volumeMounts[0].name: Not found`.', fixes: ['      name: data', '      name: data-volume', '      name: volume'], fix: 1 },
        { line: 17, why: '`Directroy` ist ein Tippfehler – gültig sind u. a. `Directory`, `DirectoryOrCreate`, `File`, `FileOrCreate`.', fixes: ['      type: Directroy', '      type: Directory', '      type: Dir'], fix: 1 },
      ],
      hint: 'Vergleiche die Namen und die erlaubten `type`-Werte.',
      explain: 'Name verbindet `volumeMounts` und `volumes`; `type` ist eine feste Aufzählung.',
    },
    {
      id: 'm152-c3', kind: 'lab', concepts: ['vk.hostpath', 'vk.volume'],
      prompt: '**ContainerCreating.** `pod.yaml` bindet `/data` mit `type: Directory` ein – aber auf `node01` gibt es das Verzeichnis nicht. Lege den Pod an, lies die Ursache in `kubectl describe pod`, und bringe ihn zum Laufen, **ohne die Pod-Datei zu ändern** (Verzeichnis auf dem Node anlegen).',
      seed: { nodes: NODES, files: { 'pod.yaml': POD_FILE(podV('app', '  - name: d\n    hostPath:\n      path: /data\n      type: Directory\n', '/opt', '  nodeName: node01\n')) } },
      goals: [
        { text: 'Ursache gelesen', goal: { t: 'ran', re: '^kubectl describe pod app' } },
        { text: 'Das Verzeichnis `/data` existiert auf node01', goal: { t: 'ran', re: '^mkdir (-p )?/data' } },
        { text: 'Der Pod läuft', goal: { t: 'podup', name: 'app' } },
      ],
      solution: ['kubectl create -f pod.yaml', 'kubectl get pod app', 'kubectl describe pod app', 'ssh node01', 'mkdir /data', 'exit', 'sleep 20', 'kubectl get pod app'],
      hint: 'Der kubelet auf node01 prüft den Pfad. Lege ihn dort an: `ssh node01`, `mkdir /data`.',
      explain: 'Mit `type: Directory` darf der Pfad nicht fehlen (`hostPath type check failed`). Alternativ `DirectoryOrCreate` – das würde das Verzeichnis selbst anlegen.',
    },
    {
      id: 'm152-c4', kind: 'lab', concepts: ['vk.emptydir', 'vk.transient'],
      prompt: '**emptyDir vs. Container-Schicht.** `pod.yaml` hängt ein `emptyDir` nach `/opt` ein. Schreibe `kubectl exec e -- sh -c "echo a > /opt/f"` und `… "echo b > /tmp/g"`. Starte den Container neu (`kubectl exec e -- kill 1`) und prüfe: `/opt/f` ist noch da, `/tmp/g` nicht.',
      seed: { nodes: NODES, files: { 'pod.yaml': POD_FILE(podV('e', '  - name: d\n    emptyDir: {}\n', '/opt')) } },
      goals: [
        { text: 'Datei im emptyDir geschrieben', goal: { t: 'vfile', store: 'pod:e', path: '/opt/f', has: 'a' } },
        { text: 'Datei in der Container-Schicht ist durch den Neustart verschwunden', goal: { t: 'vfile', store: 'pod:e', path: '/tmp/g', absent: true } },
        { text: 'Container wurde neu gestartet', goal: { t: 'ran', re: '^kubectl exec e -- kill 1' } },
        { text: 'Du hast `/tmp/g` geprüft', goal: { t: 'ran', re: '^kubectl exec e -- cat /tmp/g' } },
      ],
      solution: ['kubectl create -f pod.yaml', 'sleep 10', 'kubectl exec e -- sh -c "echo a > /opt/f"', 'kubectl exec e -- sh -c "echo b > /tmp/g"', 'kubectl exec e -- kill 1', 'kubectl exec e -- cat /opt/f', 'kubectl exec e -- cat /tmp/g', 'kubectl get pod e'],
      hint: '`kill 1` beendet den Hauptprozess; der kubelet startet den Container neu (RESTARTS steigt).',
      explain: 'Ein Container-Neustart verwirft die Container-Schicht, aber nicht das emptyDir – das gehört dem Pod.',
    },
    {
      id: 'm152-c5', kind: 'lab', concepts: ['vk.hostpath', 'vk.backends'],
      prompt: '**Zwei Nodes, zwei `/data`.** `p1.yaml` läuft auf `node01`, `p2.yaml` auf `node02`; beide hängen `hostPath: /data` nach `/opt` ein. Schreibe über `p1` die Datei `/opt/f` und lies sie über `p2`. Was siehst du?',
      seed: { nodes: NODES, files: { 'p1.yaml': POD_FILE(podV('p1', '  - name: d\n    hostPath:\n      path: /data\n      type: DirectoryOrCreate\n', '/opt', '  nodeName: node01\n')), 'p2.yaml': POD_FILE(podV('p2', '  - name: d\n    hostPath:\n      path: /data\n      type: DirectoryOrCreate\n', '/opt', '  nodeName: node02\n')) } },
      goals: [
        { text: 'Datei über `p1` auf node01 geschrieben', goal: { t: 'vfile', store: 'node:node01', path: '/data/f', has: 'hallo' } },
        { text: '`node02` hat sie nicht', goal: { t: 'vfile', store: 'node:node02', path: '/data/f', absent: true } },
        { text: 'Du hast über `p2` nachgesehen', goal: { t: 'ran', re: '^kubectl exec p2 -- cat /opt/f' } },
      ],
      solution: ['kubectl create -f p1.yaml', 'kubectl create -f p2.yaml', 'sleep 10', 'kubectl exec p1 -- sh -c "echo hallo > /opt/f"', 'kubectl exec p2 -- cat /opt/f'],
      hint: 'Die Datei liegt im `/data` des Nodes, auf dem `p1` läuft.',
      explain: '`p2` meldet `No such file or directory`: `hostPath` ist pro Node. Für gemeinsamen Speicher braucht es Netzwerk-/Cloud-Speicher (NFS, CSI).',
    },
    {
      id: 'm152-c7', kind: 'classify', concepts: ['vk.csi', 'vk.backends'],
      prompt: 'Welche Schnittstelle regelt was? **CRI**, **CNI** oder **CSI**?',
      categories: ['CRI', 'CNI', 'CSI'],
      items: [
        { text: 'containerd und CRI-O anbinden', cat: 0, why: 'Container-Runtimes spricht Kubernetes über CRI an.' },
        { text: 'Calico oder Weave als Netzwerk-Plug-in', cat: 1, why: 'Netzwerk-Plug-ins folgen dem CNI-Standard.' },
        { text: 'Ein Treiber für Portworx oder EBS', cat: 2, why: 'Speicherhersteller liefern CSI-Treiber.' },
        { text: 'RPC `CreateVolume`', cat: 2, why: 'Ein CSI-Aufruf an den Speichertreiber.' },
        { text: 'Container-Netzwerkschnittstellen konfigurieren', cat: 1, why: 'Genau dafür ist CNI da.' },
        { text: 'Austauschbare Runtime ohne Änderung des Kubernetes-Codes', cat: 0, why: 'Der ursprüngliche Zweck von CRI.' },
      ],
      hint: 'Runtime · Netzwerk · Speicher.',
      explain: 'Drei Erweiterungspunkte, ein Muster: Standard definieren, Hersteller implementieren, Kubernetes bleibt neutral.',
    },
    {
      id: 'm152-c8', kind: 'order', concepts: ['vk.csi', 'vk.volume'],
      prompt: 'Bringe die CSI-Schritte eines Volumes in die richtige Reihenfolge – vom Anlegen bis zum Aufräumen.',
      items: ['`CreateVolume`: der Treiber legt das Volume auf dem Speichersystem an', '`ControllerPublishVolume`: das Volume wird an den Node angehängt', 'Der Pod nutzt das eingehängte Volume', '`DeleteVolume`: der Treiber gibt den Speicher wieder frei'],
      hint: 'Erst existieren, dann anhängen, dann benutzen, zuletzt löschen.',
      explain: 'Ein Volume muss erst **existieren** (Create), dann an den Node **veröffentlicht** (Publish) werden, bevor ein Pod es nutzen kann; am Ende steht Delete.',
    },
    {
      id: 'm152-c6', kind: 'fill', concepts: ['vk.volume', 'vk.emptydir'],
      prompt: 'Ergänze das Volume-Paar. Das Verzeichnis soll nur so lange leben wie der Pod.',
      template: '  containers:\n  - name: app\n    image: alpine\n    volumeMounts:\n    - name: cache\n      {0}: /cache\n  volumes:\n  - name: {1}\n    {2}: {}',
      blanks: [
        { options: ['mountPath', 'path', 'hostPath', 'volumePath'], correct: 0, why: '`mountPath` ist der Pfad **im Container**.' },
        { options: ['cache', 'data', 'volume', 'app'], correct: 0, why: 'Der Name muss dem `volumeMounts[].name` entsprechen.' },
        { options: ['emptyDir', 'hostPath', 'persistentVolumeClaim', 'volume'], correct: 0, why: '`emptyDir` lebt mit dem Pod; `hostPath` mit dem Node.' },
      ],
      hint: 'Pfad im Container · gleicher Name · Pod-Lebensdauer.',
      explain: '`volumeMounts[].mountPath` = Ort im Container; `volumes[].name` = derselbe Name; `emptyDir` = Pod-lokales, temporäres Verzeichnis.',
    },
  ],
  quiz: [
    {
      id: 'm152-q1', kind: 'choice', concepts: ['vk.hostpath', 'vk.backends'],
      prompt: 'Warum ist `hostPath` für ein **Mehr-Node-Cluster** ungeeignet, wenn Replikate dieselben Daten sehen sollen?',
      options: [
        { text: 'Jeder Node hat ein eigenes Verzeichnis unter diesem Pfad – Pods auf verschiedenen Nodes sehen unterschiedliche Daten.', why: '' },
        { text: 'hostPath kann nur einmal pro Cluster verwendet werden.', why: 'Man kann hostPath beliebig oft verwenden, es ist nur pro Node.' },
        { text: 'hostPath-Daten werden beim Pod-Löschen immer gelöscht.', why: 'Im Gegenteil: sie bleiben auf dem Node.' },
        { text: 'hostPath funktioniert nur mit Deployments, nicht mit Pods.', why: 'Es funktioniert mit jedem Pod.' },
      ],
      correct: 0,
      hint: 'Wem gehört das Verzeichnis?',
      explain: 'hostPath ist Node-lokal. Für geteilte oder umziehende Daten nimmt man Netzwerk- oder Cloud-Speicher über PV/PVC.',
    },
    {
      id: 'm152-q2', kind: 'multi', concepts: ['vk.emptydir', 'vk.transient', 'vk.volume'],
      prompt: 'Welche Aussagen stimmen?',
      options: [
        { text: 'Ein emptyDir überlebt den Neustart eines Containers im Pod.', correct: true, why: 'Es gehört dem Pod, nicht dem Container.' },
        { text: 'Ein emptyDir überlebt das Löschen des Pods.', correct: false, why: 'Es verschwindet mit dem Pod.' },
        { text: 'Mehrere Container eines Pods können dasselbe Volume einhängen.', correct: true, why: 'Jeder bekommt einen eigenen `volumeMount` auf den gleichen Volume-Namen.' },
        { text: 'Der `mountPath` ist ein Pfad auf dem Node.', correct: false, why: 'Der `mountPath` liegt im Container. Der Node-Pfad heißt `hostPath.path`.' },
        { text: 'Ohne `volumes`-Eintrag darf ein `volumeMount` einen beliebigen Namen haben.', correct: false, why: 'Der Name muss auf ein definiertes Volume verweisen, sonst lehnt die API den Pod ab.' },
      ],
      hint: 'Wer besitzt das Verzeichnis: Container, Pod oder Node?',
      explain: 'Container-Schicht < emptyDir (Pod) < hostPath (Node) < PV (unabhängig).',
    },
    {
      id: 'm152-q3', kind: 'diagnose', concepts: ['vk.hostpath', 'vk.transient'],
      prompt: 'Ein Deployment mit **3 Replikaten** schreibt Uploads nach `hostPath: /data/uploads`. Nutzer berichten: „Meine Datei ist manchmal da, manchmal nicht.“',
      scenario: 'Die Pods laufen auf `node01`, `node02` und `node03`. Der Load-Balancer verteilt Anfragen reihum.',
      needClues: 2,
      commands: [
        { label: 'kubectl get pods -o wide', re: '^kubectl get pods -o wide$', out: 'web-1  node01\nweb-2  node02\nweb-3  node03', clue: true },
        { label: 'ssh node01 ls /data/uploads', re: '^ssh node01 ls /data/uploads$', out: 'report.pdf', clue: true },
        { label: 'ssh node02 ls /data/uploads', re: '^ssh node02 ls /data/uploads$', out: '(leer)', clue: true },
        { label: 'kubectl get nodes', re: '^kubectl get nodes$', out: 'alle Ready' },
      ],
      question: 'Was ist die Ursache?',
      options: [
        { text: 'Jeder Node hat sein eigenes `/data/uploads`; die Replikate speichern in unterschiedliche Verzeichnisse.', why: '' },
        { text: 'Der Load-Balancer löscht Dateien.', why: 'Er leitet nur Anfragen weiter.' },
        { text: 'Die Pods haben zu wenig Speicher.', why: 'Das würde sich anders äußern (OOM, volle Platte).' },
        { text: 'hostPath ist in Deployments verboten.', why: 'Es ist erlaubt – nur hier eine schlechte Wahl.' },
      ],
      correct: 0,
      hint: 'Vergleiche den Inhalt von `/data/uploads` je Node.',
      explain: 'Gemeinsame Daten brauchen gemeinsamen Speicher (NFS/CSI) über ein PersistentVolume statt hostPath.',
    },
  ],
  reward: { xp: 540, credits: 160, item: 'Mount-Schlüssel', lore: 'Du hast ein Verzeichnis durch die Wand des Containers geführt – und weißt, wem es danach gehört.' },
  summary: [
    'Pods sind flüchtig; Dateien in der Container-Schicht gehen beim Neustart/Löschen verloren.',
    '`volumes` (Name + Quelle) und `volumeMounts` (Name + `mountPath`) gehören über den **Namen** zusammen.',
    '**emptyDir**: Pod-Lebensdauer, übersteht Container-Neustarts, geteilt im Pod. **hostPath**: Node-Verzeichnis, `type` prüft/legt an, pro Node verschieden.',
    'Mehr-Node-Cluster: hostPath ist **nicht** geteilt; Daten folgen dem Pod nur mit Netzwerk-/Cloud-Speicher.',
    'Quellkorrekturen: `/pot/…`-Tippfehler, unvollständige Zwischen-YAMLs, In-Tree-EBS seit 1.27 entfernt → CSI.',
  ],
}
