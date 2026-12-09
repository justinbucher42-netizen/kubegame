import type { Mission } from '../../core/types'

const SP = 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: static-web\n  labels:\n    app: static-web\nspec:\n  containers:\n  - name: web\n    image: nginx\n'
const OLD = 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: old-agent\n  labels:\n    app: old-agent\nspec:\n  containers:\n  - name: agent\n    image: busybox\n'
const NODES = [
  { name: 'cp-01', role: 'control-plane' as const },
  { name: 'node01' },
  { name: 'node02', manifests: { 'old-agent.yaml': OLD } },
  { name: 'node03', staticPodPath: '/etc/kubelet.d' },
]

export const m63: Mission = {
  id: 'm-6-3', zoneId: 'z06', order: 3, title: 'Static Pods: Das kubelet allein zu Haus', sourceId: '2.9', difficulty: 3, minutes: 25,
  alert: 'ORBITAL-WERFT · Der Lotsenturm (die Control Plane) ist ausgefallen. Aber das Dock hat einen Notgenerator, der ohne Turm anläuft – er steht als Datei im Boden.',
  briefing: 'Bisher kamen Pods immer über den API-Server. Das **kubelet** kann aber auch selbst Pods aus **Manifest-Dateien** auf dem Node starten – **Static Pods**. So bootet kubeadm die Control Plane. Du lernst, wo das Verzeichnis liegt, wie Mirror-Pods aussehen, warum `kubectl delete` nichts bewirkt – und welche Details der Quelle veraltet sind.',
  concepts: [
    { id: 'static.concept', title: 'Pods ohne API-Server und Scheduler', skill: 'architecture', summary: 'Das kubelet liest Pod-Manifeste aus einem Verzeichnis auf dem Node und startet daraus Pods **selbst** – ohne Scheduler, ohne Controller. Es hält sie am Leben (Neustart bei Absturz), erzeugt sie bei Dateiänderung neu und löscht sie, wenn die Datei verschwindet.' },
    { id: 'static.path', title: 'Wo liegt das Verzeichnis?', skill: 'operations', summary: 'Konfiguriert über `staticPodPath` in der kubelet-Konfigurationsdatei (kubeadm: `/var/lib/kubelet/config.yaml`, Standardpfad `/etc/kubernetes/manifests`). Der ältere Flag `--pod-manifest-path` ist veraltet. Finden: `ps aux | grep kubelet` → `--config=…`, dann den Pfad in der Datei lesen.' },
    { id: 'static.mirror', title: 'Mirror-Pods im API-Server', skill: 'workloads', summary: 'Ist der Node Teil eines Clusters, legt das kubelet zu jedem Static Pod einen **schreibgeschützten Mirror-Pod** im API-Server an; der Name erhält den **Node-Namen als Suffix** (`static-web-node01`). `kubectl delete/edit` ändert nur den Spiegel – das Original ist die Datei.' },
    { id: 'static.usecases', title: 'Wofür? Bootstrapping der Control Plane', skill: 'architecture', summary: 'kubeadm legt `etcd`, `kube-apiserver`, `kube-controller-manager` und `kube-scheduler` als Static Pods ab – ohne dass ein Control Plane existieren muss. Es gehen nur **Pods** (keine Deployments/ReplicaSets/Services), und die Spec darf keine anderen API-Objekte (ConfigMap, Secret, ServiceAccount) referenzieren.' },
    { id: 'static.vs', title: 'Static Pod vs. DaemonSet', skill: 'workloads', summary: 'Static Pod: vom **kubelet** per Datei erzeugt, pro Node einzeln, **vom Scheduler ignoriert**, vom API-Server unabhängig. DaemonSet: vom **Controller** (Control Plane) erzeugt, vom **Scheduler** platziert, zentral verwaltbar.' },
  ],
  theory: [
    {
      title: 'Das kubelet als Einmann-Betrieb', level: 'basics',
      blocks: [
        { t: 'callout', kind: 'why', title: 'Henne-Ei-Problem', md: 'Der API-Server, der Scheduler und der Controller Manager laufen selbst als Pods. Wer startet sie, wenn es noch keinen Control Plane gibt? Antwort: das **kubelet** – es braucht nur eine Container-Runtime und **Dateien**.' },
        { t: 'diagram', id: 'static-pods', variant: 'static', caption: 'Entferne das Manifest, lösche den Mirror-Pod – und beobachte, wer wirklich die Kontrolle hat.' },
        { t: 'text', md: 'Das kubelet prüft das Manifest-Verzeichnis **regelmäßig**: Neue Datei → Pod startet. Datei geändert → Pod wird **neu erzeugt**. Datei gelöscht → Pod wird gestoppt. Stürzt der Container ab, startet das kubelet ihn neu (wie bei jedem Pod). Das gilt **nur für Pods** – ReplicaSets oder Deployments brauchen Controller des Control Plane.' },
        { t: 'code', lang: 'bash', code: '# auf dem Node:\nps aux | grep kubelet            # → --config=/var/lib/kubelet/config.yaml\ngrep staticPodPath /var/lib/kubelet/config.yaml\n#   staticPodPath: /etc/kubernetes/manifests\nls /etc/kubernetes/manifests\n#   etcd.yaml  kube-apiserver.yaml  kube-controller-manager.yaml  kube-scheduler.yaml' },
      ],
    },
    {
      title: 'Mirror-Pods und Werkzeuge', level: 'basics',
      blocks: [
        { t: 'compare', head: ['Frage', 'Antwort'], rows: [
          ['Wo sehe ich Static Pods?', '`kubectl get pods` zeigt **Mirror-Pods** (Name + `-<node>`); ohne API-Server: `crictl ps` auf dem Node'],
          ['Kann ich sie per kubectl löschen?', 'Nein – das kubelet legt den Mirror sofort neu an. Datei löschen!'],
          ['Wer plant sie ein?', 'Niemand – sie laufen immer auf **dem** Node mit der Datei; der Scheduler ignoriert sie'],
          ['Welche Objekte gehen?', 'Nur **Pods**; keine Referenzen auf ConfigMap/Secret/ServiceAccount'],
        ] },
        { t: 'callout', kind: 'debug', title: 'Control-Plane-Komponente ändern', md: 'Um z. B. ein Flag des `kube-apiserver` zu ändern, bearbeitest du **auf dem Control-Plane-Node** `/etc/kubernetes/manifests/kube-apiserver.yaml`. Das kubelet erkennt die Änderung und startet den Pod neu. Ein `kubectl edit` auf dem Mirror-Pod wirkt nicht.' },
        { t: 'callout', kind: 'pitfall', title: 'Falscher Pfad', md: 'Die Datei muss exakt in dem Verzeichnis liegen, das **dieser kubelet** konfiguriert hat. Linux unterscheidet Groß-/Kleinschreibung (`/etc/Kubernetes` ≠ `/etc/kubernetes`) – und nicht jeder Node hat denselben `staticPodPath`.' },
      ],
    },
    {
      title: 'Was in der Quelle veraltet ist', level: 'advanced',
      blocks: [
        { t: 'compare', head: ['Quelle', 'Heute'], rows: [
          ['`--pod-manifest-path=…` im `kubelet.service`', 'veraltet – nutze `staticPodPath` in der **KubeletConfiguration** (`--config`)'],
          ['`--container-runtime=remote`, `--network-plugin=cni`', 'entfernt (Docker-/CNI-Flags aus Kubernetes 1.24/1.27) – Beispiel nicht mehr lauffähig'],
          ['Datei heißt `kubeconfig.yaml`', 'Es ist die **KubeletConfiguration** (`kind: KubeletConfiguration`), kubeadm: `/var/lib/kubelet/config.yaml`; die `kubeconfig` ist eine andere Datei (Zugangsdaten)'],
          ['`docker ps`, `nerdctl ps`', 'Docker-Runtime entfällt seit 1.24 – nutze **`crictl ps`** (Container Runtime Interface)'],
          ['Static Pods **und DaemonSets** werden vom Scheduler ignoriert', 'nur Static Pods – DaemonSet-Pods durchlaufen den Scheduler'],
          ['Pfad `/etc/Kubernetes/manifests` (Beispiel)', 'Tippfehler – es ist **`/etc/kubernetes/manifests`**'],
        ] },
        { t: 'callout', kind: 'source', title: 'Was bleibt', md: 'Das Prinzip der Quelle stimmt: kubelet + Manifest-Verzeichnis, Mirror-Pods mit Node-Suffix, nicht per API änderbar, Einsatz für den Control Plane (so arbeitet kubeadm).' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm63-c1', kind: 'lab', concepts: ['static.concept', 'static.path', 'static.mirror'],
      prompt: 'Erzeuge einen Static Pod auf `node01`: Melde dich per `ssh node01` an, kopiere `static-web.yml` in das Standard-Verzeichnis `/etc/kubernetes/manifests/`, kehre mit `exit` zurück und prüfe mit `kubectl get pods -o wide`. Wie heißt der Pod?',
      seed: { nodes: NODES, files: { 'static-web.yml': { text: SP, kind: 'Pod' } } },
      goals: [
        { text: 'Das Manifest liegt auf `node01`', goal: { t: 'manifest', node: 'node01', file: 'static-web.yml', has: true } },
        { text: 'Der Pod `static-web-node01` läuft auf `node01`', goal: { t: 'podOn', pod: 'static-web-node01', node: 'node01' } },
        { text: 'Du hast die Pods geprüft', goal: { t: 'ran', re: '^kubectl get pods? -o wide$' } },
      ],
      solution: ['ssh node01', 'ls /etc/kubernetes/manifests', 'cp static-web.yml /etc/kubernetes/manifests/', 'exit', 'kubectl get pods -o wide'],
      hint: 'Nach `ssh node01` bist du auf dem Node; `cp DATEI ZIEL/`; zurück mit `exit`.',
      explain: 'Das kubelet auf `node01` erkennt die Datei und startet den Pod – ohne Scheduler. Im API-Server erscheint der **Mirror-Pod** `static-web-node01` (Pod-Name + Node-Name).',
    },
    {
      id: 'm63-c2', kind: 'lab', concepts: ['static.mirror', 'static.concept', 'static.vs'],
      prompt: 'Auf `node02` läuft ein veralteter Static Pod `old-agent-node02`. Versuche ihn mit `kubectl delete pod old-agent-node02` zu entfernen – und schau, ob er wirklich weg ist. Entferne ihn dann richtig: auf dem Node (`ssh node02`) das Manifest `old-agent.yaml` aus `/etc/kubernetes/manifests/` löschen.',
      seed: { nodes: NODES },
      goals: [
        { text: 'Du hast `kubectl delete pod old-agent-node02` versucht', goal: { t: 'ran', re: '^kubectl delete pods? old-agent-node02$' } },
        { text: 'Das Manifest ist von `node02` entfernt', goal: { t: 'manifest', node: 'node02', file: 'old-agent.yaml', has: false } },
        { text: 'Der Pod `old-agent-node02` existiert nicht mehr', goal: { t: 'noPod', name: 'old-agent-node02' } },
      ],
      solution: ['kubectl get pods', 'kubectl delete pod old-agent-node02', 'kubectl get pods', 'ssh node02', 'rm /etc/kubernetes/manifests/old-agent.yaml', 'exit', 'kubectl get pods'],
      hint: 'Der Spiegel im API-Server ist nur eine Kopie. Das Original: die Datei auf dem Node.',
      explain: '`kubectl delete` entfernt nur den Mirror-Pod; das kubelet legt ihn sofort neu an, solange die Datei existiert. Erst das Löschen der Datei beendet den Pod.',
    },
    {
      id: 'm63-c3', kind: 'lab', concepts: ['static.path', 'static.concept'],
      prompt: 'Auf `node03` ist der kubelet **anders konfiguriert**: Das Standardverzeichnis wird ignoriert. Finde den richtigen `staticPodPath` (`ssh node03`, `cat /var/lib/kubelet/config.yaml`), kopiere `static-web.yml` dorthin und prüfe, dass der Pod `static-web-node03` läuft.',
      seed: { nodes: NODES, files: { 'static-web.yml': { text: SP, kind: 'Pod' } } },
      goals: [
        { text: 'Du hast die kubelet-Konfiguration gelesen', goal: { t: 'ran', re: '^cat /var/lib/kubelet/config\\.yaml$' } },
        { text: 'Das Manifest liegt im konfigurierten Verzeichnis von `node03`', goal: { t: 'manifest', node: 'node03', file: 'static-web.yml', has: true } },
        { text: '`static-web-node03` läuft', goal: { t: 'podOn', pod: 'static-web-node03', node: 'node03' } },
      ],
      solution: ['ssh node03', 'ps aux | grep kubelet', 'cat /var/lib/kubelet/config.yaml', 'cp static-web.yml /etc/kubelet.d/', 'exit', 'kubectl get pods -o wide'],
      hint: 'Suche `staticPodPath:` in der kubelet-Konfiguration (`--config=…` aus `ps aux | grep kubelet`).',
      explain: 'Das kubelet liest nur das Verzeichnis aus **seiner** Konfiguration (`staticPodPath: /etc/kubelet.d`). Eine Datei im Standardpfad bleibt unbeachtet.',
    },
    {
      id: 'm63-c4', kind: 'yaml', concepts: ['static.usecases', 'static.concept'],
      prompt: 'Dieses Manifest soll als Static Pod laufen, wird vom kubelet aber nicht als Pod erkannt. Finde die drei Fehler.',
      code: 'apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: static-web\nspec:\n  replicas: 1\n  containers:\n  - name: web\n    image: nginx',
      bugs: [
        { line: 1, why: 'Pods gehören zur Core-Gruppe: `apiVersion: v1`.', fixes: ['apiVersion: apps/v1', 'apiVersion: v1', 'apiVersion: batch/v1'], fix: 1 },
        { line: 2, why: 'Das kubelet kann nur **Pods** starten – keine Deployments (die brauchen Controller).', fixes: ['kind: Deployment', 'kind: Pod', 'kind: StaticPod'], fix: 1 },
        { line: 6, why: '`replicas` gibt es bei Pods nicht (Replikas sind Sache von ReplicaSet/Deployment).', fixes: ['  replicas: 1', '  # kein replicas', '  replica: 1'], fix: 1 },
      ],
      hint: 'Wer kann ein kubelet allein starten – und welche Felder gehören dazu?',
      explain: 'Ein Static Pod ist ein normales Pod-Manifest: `apiVersion: v1`, `kind: Pod`, `spec.containers`.',
    },
    {
      id: 'm63-c5', kind: 'classify', concepts: ['static.vs', 'static.concept', 'static.mirror'],
      prompt: 'Ordne die Eigenschaften zu.',
      categories: ['Nur Static Pod', 'Nur DaemonSet', 'Beide'],
      items: [
        { text: 'Wird vom kubelet aus einer Datei auf dem Node erzeugt', cat: 0, why: 'Definition des Static Pods.' },
        { text: 'Wird vom Standard-Scheduler platziert', cat: 1, why: 'Static Pods umgehen den Scheduler.' },
        { text: 'Taucht in `kubectl get pods` auf', cat: 2, why: 'Static Pods als Mirror-Pods, DaemonSet-Pods als normale Pods.' },
        { text: 'Lässt sich mit `kubectl delete` endgültig entfernen', cat: 1, why: 'Beim Static Pod kehrt der Mirror zurück.' },
        { text: 'Kann bootstrappen, wenn es noch keinen API-Server gibt', cat: 0, why: 'Braucht nur kubelet und Runtime.' },
        { text: 'Wird von einem Controller im Control Plane verwaltet', cat: 1, why: 'Der DaemonSet-Controller.' },
      ],
      hint: 'Wer erzeugt, wer platziert, wer löscht?',
      explain: 'Static Pods: kubelet + Datei, Scheduler und Controller unbeteiligt; DaemonSets: Controller + Scheduler.',
    },
    {
      id: 'm63-c6', kind: 'terminal', concepts: ['static.concept', 'static.usecases'],
      prompt: 'Der API-Server ist ausgefallen, `kubectl` funktioniert nicht. Zeige auf dem Node die laufenden Container direkt an (Container Runtime Interface).',
      accept: ['^crictl ps$', '^crictl ps -a$', '^sudo crictl ps$'],
      example: 'crictl ps',
      output: 'CONTAINER     IMAGE                                      STATE    NAME             POD\na1b2c3d4e5f   registry.k8s.io/kube-apiserver:v1.30.0     Running  kube-apiserver   kube-apiserver-cp-01\nb2c3d4e5f6a   registry.k8s.io/etcd:3.5.12-0              Running  etcd             etcd-cp-01',
      near: [{ re: '^docker ps', msg: 'Docker ist als Runtime seit Kubernetes 1.24 entfernt – nutze `crictl`.' }, { re: '^kubectl', msg: 'kubectl spricht mit dem API-Server – der ist ja ausgefallen.' }],
      hint: 'Der Befehl heißt wie das Werkzeug für das Container Runtime Interface.',
      explain: '`crictl ps` fragt direkt die Runtime (containerd) – der Weg, wenn der API-Server nicht erreichbar ist.',
    },
    {
      id: 'm63-c7', kind: 'order', concepts: ['static.concept', 'static.mirror', 'static.path'],
      prompt: 'Bringe die Schritte eines neuen Static Pods in die richtige Reihenfolge.',
      items: [
        'Pod-Manifest schreiben (`kind: Pod`)',
        'Datei in `staticPodPath` des kubelet auf dem Node ablegen',
        'Das kubelet erkennt die Datei bei der nächsten Prüfung',
        'Die Container Runtime startet die Container des Pods',
        'Das kubelet legt den Mirror-Pod `name-<node>` im API-Server an',
      ],
      hint: 'Datei → kubelet → Runtime → Spiegel im API-Server.',
      explain: 'Der Pod läuft schon, bevor der Mirror existiert – deshalb funktionieren Static Pods auch ohne API-Server.',
    },
  ],
  quiz: [
    {
      id: 'm63-q1', kind: 'diagnose', concepts: ['static.mirror', 'static.usecases', 'static.concept'],
      prompt: 'Du willst im `kube-scheduler` ein Flag ändern, aber dein Eingriff hält nicht. Finde den Grund.',
      scenario: 'Du hast `kubectl edit pod kube-scheduler-cp-01 -n kube-system` ausgeführt und ein Argument ergänzt. Nach wenigen Sekunden ist die Änderung weg.',
      needClues: 2,
      commands: [
        { label: 'kubectl get pod kube-scheduler-cp-01 -n kube-system -o yaml', re: '^kubectl get pods? kube-scheduler-cp-01 -n kube-system -o yaml$', out: 'metadata:\n  annotations:\n    kubernetes.io/config.mirror: 3f2a…\n    kubernetes.io/config.source: file\n  ownerReferences:\n  - kind: Node\n    name: cp-01', clue: true },
        { label: 'ssh cp-01 ls /etc/kubernetes/manifests', re: '^ssh cp-01 ls /etc/kubernetes/manifests$', out: 'etcd.yaml  kube-apiserver.yaml  kube-controller-manager.yaml  kube-scheduler.yaml', clue: true },
        { label: 'kubectl get deployments -n kube-system', re: '^kubectl get deployments? -n kube-system$', out: 'NAME      READY   UP-TO-DATE   AVAILABLE\ncoredns   2/2     2            2' },
        { label: 'kubectl get nodes', re: '^kubectl get nodes?$', out: 'NAME    STATUS   ROLES\ncp-01   Ready    control-plane' },
      ],
      question: 'Warum hält die Änderung nicht – und was ist richtig?',
      options: [
        { text: 'Der Pod ist ein **Mirror-Pod** eines Static Pods (`config.source: file`). Maßgeblich ist die Datei `/etc/kubernetes/manifests/kube-scheduler.yaml` auf dem Control-Plane-Node – dort ändern, das kubelet startet den Pod neu.', why: '' },
        { text: 'Der Scheduler gehört zu einem Deployment; du musst `kubectl rollout restart` ausführen.', why: 'Es gibt kein Deployment – nur die Manifestdatei.' },
        { text: 'RBAC verbietet das Ändern.', why: 'Dann gäbe es eine Fehlermeldung statt eines späteren Zurücksetzens.' },
        { text: 'Der Node muss neu gestartet werden.', why: 'Das kubelet erkennt Dateiänderungen von selbst.' },
      ],
      correct: 0, hint: 'Suche in den Annotationen nach `config.source`.', explain: 'Mirror-Pods sind schreibgeschützt; das kubelet stellt sie aus der Datei wieder her. Dauerhaft ändert man die Manifestdatei.',
    },
    {
      id: 'm63-q2', kind: 'choice', concepts: ['static.vs', 'ds.scheduling'],
      prompt: 'Welche Aussage über Scheduler und Pods stimmt?',
      options: [
        { text: 'Static Pods werden nie vom Scheduler platziert; DaemonSet-Pods schon.', why: '' },
        { text: 'Static Pods und DaemonSet-Pods werden beide vom Scheduler ignoriert.', why: 'Das behauptet die Quelle – für DaemonSets ist es seit 1.12 falsch.' },
        { text: 'Static Pods durchlaufen die Filter-Phase, werden aber nicht gescort.', why: 'Der Scheduler ist gar nicht beteiligt.' },
        { text: 'DaemonSet-Pods werden vom kubelet aus Dateien erzeugt.', why: 'Das ist die Definition der Static Pods.' },
      ],
      correct: 0, hint: 'Wer legt den Pod an?', explain: 'Static Pods: kubelet. DaemonSet-Pods: Controller + Scheduler.',
    },
    {
      id: 'm63-q3', kind: 'multi', concepts: ['static.path', 'static.mirror', 'static.usecases'],
      prompt: 'Welche Aussagen sind richtig?',
      options: [
        { text: 'Der Mirror-Pod trägt den Node-Namen als Suffix.', correct: true, why: 'z. B. `kube-scheduler-cp-01`.' },
        { text: 'Der Pfad steht als `staticPodPath` in der KubeletConfiguration.', correct: true, why: 'Der Flag `--pod-manifest-path` ist veraltet.' },
        { text: 'Mit Static Pods lassen sich auch Deployments und Services anlegen.', correct: false, why: 'Nur Pods.' },
        { text: 'Static Pods können ConfigMaps und Secrets referenzieren.', correct: false, why: 'Die Spec darf keine anderen API-Objekte referenzieren.' },
        { text: 'kubeadm legt die Control-Plane-Komponenten als Static Pods an.', correct: true, why: 'Deshalb tauchen sie als Pods in `kube-system` auf.' },
      ],
      hint: 'Drei Aussagen stimmen.', explain: 'Node-Suffix, `staticPodPath`, kubeadm; nur Pods und keine Referenzen auf andere API-Objekte.',
    },
  ],
  reward: { xp: 200, credits: 60, item: 'Notgenerator', lore: 'Der Notgenerator läuft, auch wenn der Turm schweigt. Doch Dock 4 will nicht den Standard-Lotsen, sondern einen eigenen – mit anderen Regeln. Dafür braucht die Werft einen zweiten Scheduler.' },
  summary: [
    'Static Pods: **kubelet + Manifest-Datei** (`staticPodPath`, kubeadm: `/etc/kubernetes/manifests`), kein Scheduler, kein API-Server nötig – so startet kubeadm die Control Plane.',
    '`kubectl get pods` zeigt nur den **Mirror-Pod** (`name-<node>`); ändern/löschen geht nur über die **Datei**. Sichtbar ohne API: `crictl ps`.',
    'Veraltet in der Quelle: `--pod-manifest-path`, Docker/CNI-Flags, `docker ps`; falsch: „DaemonSets werden vom Scheduler ignoriert“ (nur Static Pods).',
  ],
}
