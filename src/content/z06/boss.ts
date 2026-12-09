import type { Boss } from '../../core/types'

const WEB = 'apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: web\nspec:\n  replicas: 3\n  selector:\n    matchLabels:\n      app: web\n  template:\n    metadata:\n      labels:\n        app: web\n    spec:\n      containers:\n      - name: nginx\n        image: nginx\n'
const QUOTA = 'apiVersion: v1\nkind: ResourceQuota\nmetadata:\n  name: team-quota\nspec:\n  hard:\n    requests.cpu: "2"\n    requests.memory: 1Gi\n'
const LIMITS = 'apiVersion: v1\nkind: LimitRange\nmetadata:\n  name: defaults\nspec:\n  limits:\n  - type: Container\n    defaultRequest:\n      cpu: 250m\n      memory: 128Mi\n    default:\n      cpu: 500m\n      memory: 256Mi\n'
const AGENT = 'apiVersion: apps/v1\nkind: DaemonSet\nmetadata:\n  name: agent\nspec:\n  selector:\n    matchLabels:\n      app: agent\n  template:\n    metadata:\n      labels:\n        app: agent\n    spec:\n      tolerations:\n      - key: dedicate\n        operator: Equal\n        value: gpu\n        effect: NoSchedule\n      containers:\n      - name: agent\n        image: agent\n'
const SP = 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: rescue-web\n  labels:\n    app: rescue-web\nspec:\n  containers:\n  - name: web\n    image: nginx\n'
const SCHED = 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: fast-scheduler\n  namespace: kube-system\nspec:\n  containers:\n  - name: kube-scheduler\n    image: registry.k8s.io/kube-scheduler:v1.30.0\n    command:\n    - kube-scheduler\n    - --kube-config=/etc/kubernetes/scheduler.conf\n    - --config=/etc/kubernetes/fast-config.yaml\n'
const CFG = 'apiVersion: kube-scheduler.k8s.io/v1\nkind: KubeSchedulerConfiguration\nprofiles:\n- schedulerName: fast-scheduler\n'
const JOB = 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: fast-job\n  labels:\n    app: fast-job\nspec:\n  schedulerName: fast-scheduler\n  containers:\n  - name: job\n    image: nginx\n'
const NODES = [{ name: 'cp-01', role: 'control-plane' as const }, { name: 'node01', cpu: 4, memory: '8Gi' }, { name: 'node02', cpu: 4, memory: '8Gi', taints: ['dedicated=gpu:NoSchedule'] }, { name: 'node03', cpu: 4, memory: '8Gi', staticPodPath: '/etc/kubelet.d' }]

export const boss06: Boss = {
  zoneId: 'z06',
  name: 'KAPAZITÄTS-KRAKEN K-6',
  tagline: 'Acht Arme, acht Engpässe – und jeder hält einen anderen Mechanismus fest.',
  intro: 'In der Orbital-Werft klemmt alles zugleich: Die Deployments des Teams erzeugen keine Pods, der Überwachungsroboter fehlt auf dem GPU-Dock, der Notfall-Pod muss ohne Control Plane laufen, der Spezial-Lotse startet nicht und niemand weiß, wer bei Platzmangel Vorrang hat. Der Kraken hält jeden Engpass mit einem eigenen Arm. Du löst sie einzeln – jeder Arm gehört zu einem anderen Mechanismus.',
  stages: [
    {
      title: 'Phase 1 · Die stillen Deployments',
      story: 'Das Deployment `web` im Namespace des Teams hat `replicas: 3` – aber `kubectl get pods` zeigt: nichts. Kein Fehler beim `apply`.',
      task: {
        id: 'b06-s1', kind: 'diagnose', bossOnly: true, concepts: ['res.quota', 'res.limitrange', 'res.requests'],
        prompt: 'Finde heraus, warum keine Pods entstehen. Sammle mindestens zwei Befunde.',
        scenario: 'Das Team-Namespace hat eine `ResourceQuota` für `requests.cpu` und `requests.memory`. Das Deployment `web` hat **keine** `resources`-Angaben.',
        needClues: 2,
        commands: [
          { label: 'kubectl get deployment web', re: '^kubectl get (deployment|deploy) web$', out: 'NAME   READY   UP-TO-DATE   AVAILABLE   AGE\nweb    0/3     0            0           4m' },
          { label: 'kubectl get events', re: '^kubectl get events?$', out: 'LAST SEEN   TYPE      REASON        OBJECT                MESSAGE\n4m          Warning   FailedCreate  replicaset/web-7d9f   Error creating: pods "web-7d9f-x2k" is forbidden: failed quota: team-quota: must specify requests.cpu,requests.memory', clue: true },
          { label: 'kubectl describe quota team-quota', re: '^kubectl describe (quota|resourcequota) team-quota$', out: 'Name:       team-quota\nResource         Used  Hard\n--------         ----  ----\nrequests.cpu     0     2\nrequests.memory  0     1Gi', clue: true },
          { label: 'kubectl get limitrange', re: '^kubectl get (limitrange|limits)$', out: 'No resources found in team-a namespace.', clue: true },
          { label: 'kubectl get nodes', re: '^kubectl get nodes?$', out: 'NAME    STATUS   ROLES\nnode01  Ready    <none>' },
        ],
        question: 'Was ist die Ursache – und welche Gegenmaßnahmen gibt es?',
        options: [
          { text: 'Die Quota deckelt Requests, die Pods des Deployments haben aber keine → der ReplicaSet-Controller darf sie nicht anlegen (`FailedCreate`). Lösung: Requests ins Manifest oder einen LimitRange mit `defaultRequest` anlegen.', why: '' },
          { text: 'Die Nodes haben zu wenig CPU; die Pods sind Pending.', why: 'Es gibt gar keine Pods – das Anlegen wurde abgelehnt, nicht das Scheduling.' },
          { text: 'Das Deployment ist fehlerhaft und wurde vom API-Server beim `apply` abgelehnt.', why: 'Das Deployment wurde angenommen; die Ablehnung betrifft die Pods.' },
          { text: 'Der Scheduler ist ausgefallen.', why: 'Dann gäbe es Pods in Pending.' },
        ],
        correct: 0, hint: 'Bei Deployments erscheinen Admission-Fehler als Events am ReplicaSet.', explain: 'Quota auf Requests ⇒ jeder Pod braucht Requests; ein LimitRange liefert Standardwerte für neue Pods.',
      },
    },
    {
      title: 'Phase 2 · Standardwerte einführen',
      story: 'Das Team will die Manifeste nicht anfassen. Setze die Quota auf und sorge dafür, dass alle drei Replikas des Deployments dennoch entstehen.',
      task: {
        id: 'b06-s2', kind: 'lab', bossOnly: true, concepts: ['res.quota', 'res.limitrange', 'res.requests', 'res.units'],
        prompt: 'Wende `quota.yml` und `web.yml` an (keine Pods – prüfe `kubectl get events`). Wende dann `limits.yml` (LimitRange mit `defaultRequest`) an: Es sollen **3 Pods** laufen, jeder mit Request 250m CPU.',
        seed: { nodes: NODES, files: { 'quota.yml': { text: QUOTA, kind: 'Object' }, 'web.yml': { text: WEB, kind: 'Deployment' }, 'limits.yml': { text: LIMITS, kind: 'Object' } } },
        goals: [
          { text: 'Du hast die Events geprüft', goal: { t: 'ran', re: '^kubectl get events' } },
          { text: 'LimitRange `defaults` existiert', goal: { t: 'exists', kind: 'limitrange', name: 'defaults' } },
          { text: '3 `web`-Pods laufen', goal: { t: 'pods', label: ['app', 'web'], n: 3 } },
          { text: 'Die Pods fordern 250m CPU an', goal: { t: 'podRes', pod: 'web', cpu: 250 } },
        ],
        solution: ['kubectl apply -f quota.yml', 'kubectl apply -f web.yml', 'kubectl get events', 'kubectl apply -f limits.yml', 'kubectl get pods', 'kubectl describe quota team-quota'],
        hint: 'LimitRange nach Quota und Deployment – er wirkt auf neu erzeugte Pods; der ReplicaSet-Controller versucht es erneut.',
        explain: 'Der LimitRange ergänzt `defaultRequest`/`default` beim Anlegen der Pods. Die Summe (3 × 250m = 750m) liegt unter der Quota von 2 CPU.',
      },
    },
    {
      title: 'Phase 3 · Der Wächter fehlt',
      story: 'Der Überwachungsroboter (DaemonSet `agent`) läuft auf `node01` und `node03`, aber nicht auf dem GPU-Dock `node02` (Taint `dedicated=gpu:NoSchedule`). Das DaemonSet hat bereits eine Toleration – sie greift nicht.',
      task: {
        id: 'b06-s3', kind: 'lab', bossOnly: true, concepts: ['ds.scheduling', 'ds.concept', 'ds.usecases'],
        prompt: 'Wende `agent.yml` an, prüfe die Verteilung (`kubectl get pods -o wide`), repariere die Toleration per `sed -i` und wende die Datei erneut an. Ziel: je ein Agent auf `node01`, `node02`, `node03`.',
        seed: { nodes: NODES, files: { 'agent.yml': { text: AGENT, kind: 'Object' } } },
        goals: [
          { text: 'Du hast die Verteilung geprüft', goal: { t: 'ran', re: '^kubectl get pods? -o wide$' } },
          { text: 'Agenten auf allen drei Workern', goal: { t: 'dsOn', ds: 'agent', nodes: ['node01', 'node02', 'node03'] } },
        ],
        solution: ['kubectl apply -f agent.yml', 'kubectl get pods -o wide', 'kubectl describe node node02', "sed -i 's/key: dedicate/key: dedicated/' agent.yml", 'kubectl apply -f agent.yml', 'kubectl get pods -o wide'],
        hint: 'Vergleiche Schlüssel und Effekt der Toleration mit dem Taint (`describe node node02`).',
        explain: 'Der Schlüssel der Toleration lautet `dedicate`, der Taint `dedicated`. Nach der Korrektur passt sie; der DaemonSet-Controller legt den fehlenden Pod an.',
      },
    },
    {
      title: 'Phase 4 · Ohne Turm',
      story: 'Auf `node03` soll ein Notfall-Webserver auch dann laufen, wenn der Control Plane ausfällt. Der kubelet dort ist anders konfiguriert als der Rest.',
      task: {
        id: 'b06-s4', kind: 'lab', bossOnly: true, concepts: ['static.concept', 'static.path', 'static.mirror', 'static.vs'],
        prompt: 'Melde dich per `ssh node03` an, finde den `staticPodPath` (kubelet-Konfiguration), kopiere `rescue-web.yml` dorthin, prüfe mit `crictl ps` und kehre zurück. Dann muss `kubectl get pods` den Mirror-Pod `rescue-web-node03` zeigen.',
        seed: { nodes: NODES, files: { 'rescue-web.yml': { text: SP, kind: 'Pod' } } },
        goals: [
          { text: 'Du hast die kubelet-Konfiguration gelesen', goal: { t: 'ran', re: '^cat /var/lib/kubelet/config\\.yaml$' } },
          { text: 'Du hast den Container mit `crictl ps` gesehen', goal: { t: 'ran', re: '^crictl ps' } },
          { text: 'Das Manifest liegt im konfigurierten Verzeichnis', goal: { t: 'manifest', node: 'node03', file: 'rescue-web.yml', has: true } },
          { text: '`rescue-web-node03` läuft', goal: { t: 'podOn', pod: 'rescue-web-node03', node: 'node03' } },
        ],
        solution: ['ssh node03', 'cat /var/lib/kubelet/config.yaml', 'cp rescue-web.yml /etc/kubelet.d/', 'crictl ps', 'exit', 'kubectl get pods -o wide'],
        hint: '`staticPodPath` steht in `/var/lib/kubelet/config.yaml`.',
        explain: 'Das kubelet liest nur sein konfiguriertes Verzeichnis (`/etc/kubelet.d`). Der Mirror-Pod trägt den Node-Namen als Suffix.',
      },
    },
    {
      title: 'Phase 5 · Der Spezial-Lotse',
      story: 'Der Scheduler `fast-scheduler` startet nicht – und der Pod `fast-job` wartet auf ihn. Es sind zwei Fehler: einer im Scheduler-Pod, einer in dessen Konfiguration.',
      task: {
        id: 'b06-s5', kind: 'lab', bossOnly: true, concepts: ['msch.use', 'msch.config', 'msch.deploy', 'msch.concept'],
        prompt: 'Lege `job.yml` und `sched.yml` an, lies das Log von `fast-scheduler` (Namespace `kube-system`), behebe die Fehler (zwei `sed -i`-Aufrufe: Datei `sched.yml` und `fast-config.yaml`), lösche den Scheduler-Pod und lege ihn neu an. Prüfe: Läuft nach der ersten Korrektur noch ein zweiter Fehler? `fast-job` muss von `fast-scheduler` platziert werden.',
        seed: { nodes: NODES, files: { 'job.yml': { text: JOB, kind: 'Pod' }, 'sched.yml': { text: SCHED, kind: 'Pod' }, 'fast-config.yaml': { text: CFG, kind: 'Object' } } },
        goals: [
          { text: 'Du hast das Scheduler-Log gelesen', goal: { t: 'ran', re: '^kubectl logs fast-scheduler' } },
          { text: '`fast-scheduler` läuft', goal: { t: 'podStatus', pod: 'fast-scheduler', status: 'Running', ns: 'kube-system' } },
          { text: '`fast-job` wurde von `fast-scheduler` platziert', goal: { t: 'schedBy', pod: 'fast-job', by: 'fast-scheduler' } },
        ],
        solution: ['kubectl apply -f job.yml', 'kubectl apply -f sched.yml', 'kubectl logs fast-scheduler -n kube-system', "sed -i 's/--kube-config=/--kubeconfig=/' sched.yml", 'kubectl delete pod fast-scheduler -n kube-system', 'kubectl apply -f sched.yml', 'kubectl logs fast-scheduler -n kube-system', "sed -i 's/kube-scheduler.k8s.io/kubescheduler.config.k8s.io/' fast-config.yaml", 'kubectl delete pod fast-scheduler -n kube-system', 'kubectl apply -f sched.yml', 'kubectl get pods -o wide'],
        hint: 'Flags werden zuerst geprüft, dann die Konfigurationsdatei: Nach der ersten Korrektur erscheint der nächste Fehler im Log.',
        explain: 'Zuerst `--kube-config` → `--kubeconfig`, dann die falsche `apiVersion` der Konfiguration. Jedes Mal muss der Scheduler-Pod neu erzeugt werden, weil er die Dateien beim Start liest.',
      },
    },
    {
      title: 'Phase 6 · Wer hat Vorrang?',
      story: 'Das Protokoll zur Rangordnung: Der Kraken fragt nach den Regeln hinter dem Scheduling-Zyklus.',
      task: {
        id: 'b06-s6', kind: 'multi', bossOnly: true, concepts: ['prof.cycle', 'prof.priority', 'prof.plugins', 'prof.config', 'prof.pitfalls'],
        prompt: 'Welche Aussagen über Prioritäten, Plugins und Profile sind richtig?',
        options: [
          { text: 'Die PriorityClass der Quelle ist falsch, weil `value` auf oberster Ebene stehen muss (kein `spec`).', correct: true, why: 'PriorityClass kennt kein `spec`.' },
          { text: 'Mit `preemptionPolicy: Never` verdrängt ein Pod keine anderen, wird aber nach Priorität einsortiert.', correct: true, why: 'Das Feld steuert nur die Verdrängung.' },
          { text: 'Das Abschalten des Filter-Plugins TaintToleration ist eine harmlose Feinjustierung.', correct: false, why: 'Es hebt die Garantie der Taints auf.' },
          { text: 'Ein Profil mit eigenem `schedulerName` kann Score-Plugins anders konfigurieren als das Standardprofil.', correct: true, why: 'Profile gibt es seit Kubernetes 1.18.' },
          { text: 'Priorität bestimmt, welche Pods unter Speicherdruck zuerst vom kubelet verdrängt werden.', correct: false, why: 'Das bestimmt die QoS-Klasse (BestEffort zuerst).' },
        ],
        hint: 'Drei Aussagen stimmen.',
        explain: 'PriorityClass ohne `spec`; `preemptionPolicy: Never`; Profile verändern Scores ohne Garantien zu brechen; QoS ≠ Priorität; Filter-Plugins nicht leichtfertig abschalten.',
      },
    },
  ],
  victory: 'Der Kraken lässt los – nicht, weil er besiegt wäre, sondern weil jeder Arm nun einen Namen hat: Quota, DaemonSet, Static Pod, Scheduler, Priorität. Die Werft ist organisiert; jedes Dock trägt, was es tragen kann, und jeder Frachter bekommt seinen Platz.',
  reward: { xp: 600, credits: 180, item: 'Kraken-Trophäe' },
}
