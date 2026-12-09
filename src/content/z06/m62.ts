import type { Mission } from '../../core/types'

const NODES = (extra: Record<string, { labels?: Record<string, string>; taints?: string[] }> = {}) => [
  { name: 'cp-01', role: 'control-plane' as const },
  { name: 'node01', ...(extra.node01 ?? {}) }, { name: 'node02', ...(extra.node02 ?? {}) }, { name: 'node03', ...(extra.node03 ?? {}) },
]
const DS = (extra = '', tol = '') => `apiVersion: apps/v1\nkind: DaemonSet\nmetadata:\n  name: monitoring-daemon\nspec:\n  selector:\n    matchLabels:\n      app: monitoring-agent\n  template:\n    metadata:\n      labels:\n        app: monitoring-agent\n    spec:\n${tol}${extra}      containers:\n      - name: monitoring-agent\n        image: monitoring-agent\n`
const TOL = '      tolerations:\n      - key: dedicated\n        operator: Equal\n        value: infra\n        effect: NoExecute\n'

export const m62: Mission = {
  id: 'm-6-2', zoneId: 'z06', order: 2, title: 'DaemonSets: Ein Wächter pro Dock', sourceId: '2.8', difficulty: 2, minutes: 20,
  alert: 'ORBITAL-WERFT · Auf Dock 3 fehlt der Überwachungsroboter. Niemand hat ihn dort hingestellt – weil niemand daran gedacht hat, als das Dock gebaut wurde.',
  briefing: 'Manche Programme gehören auf **jeden Node**: Log-Sammler, Monitoring-Agenten, Netzwerk-Plugins, `kube-proxy`. Ein DaemonSet erledigt das automatisch – auch für Nodes, die erst später beitreten. Du lernst Aufbau, Platzierung (und warum Taints sie aussperren können) und wo die Quelle sich widerspricht.',
  concepts: [
    { id: 'ds.concept', title: 'Ein Pod pro Node', skill: 'workloads', summary: 'Ein DaemonSet sorgt dafür, dass auf **jedem passenden Node genau eine Kopie** des Pods läuft. Tritt ein Node bei, erhält er automatisch einen Pod; verlässt er den Cluster, verschwindet dieser. Gelöschte Pods werden neu erzeugt.' },
    { id: 'ds.usecases', title: 'Typische Einsatzfälle', skill: 'operations', summary: 'Monitoring-/Log-Agenten (Prometheus Node Exporter, Fluentd), Netzwerk-/CNI-Plugins, Sicherheits-Agenten, Storage-Treiber und `kube-proxy` (bei kubeadm-Clustern als DaemonSet). Faustregel: Der Pod gehört zum **Node**, nicht zu einer Anwendung.' },
    { id: 'ds.yaml', title: 'DaemonSet-Manifest', skill: 'workloads', summary: 'Wie ein ReplicaSet, aber `kind: DaemonSet`, **ohne `replicas`**. `spec.selector.matchLabels` muss zu den Labels der Pod-Vorlage passen, sonst lehnt der API-Server ab.' },
    { id: 'ds.scheduling', title: 'Platzierung: Taints, Selektoren, Scheduler', skill: 'scheduling', summary: 'Seit Kubernetes 1.12 platziert der **Standard-Scheduler** DaemonSet-Pods (per Node-Affinity auf den Node-Namen). Taints, `nodeSelector` und Affinity gelten: Ein getainteter Node (z. B. Control Plane) bekommt nur dann einen Pod, wenn das DaemonSet den Taint **toleriert**. Für Node-Zustände (not-ready, unreachable …) fügt der Controller automatisch Tolerations hinzu.' },
    { id: 'ds.vs', title: 'DaemonSet vs. Deployment vs. Static Pod', skill: 'workloads', summary: 'Deployment: N austauschbare Replikas irgendwo. DaemonSet: **je Node** eines, gesteuert vom Control Plane. Static Pod: vom **kubelet** direkt aus einer Datei, am Control Plane vorbei (nächste Mission).' },
  ],
  theory: [
    {
      title: 'Ein Wächter auf jedem Node', level: 'basics',
      blocks: [
        { t: 'callout', kind: 'why', title: 'Warum nicht einfach ein Deployment?', md: 'Ein Deployment mit `replicas: 3` kann zwei Pods auf demselben Node und keinen auf dem dritten platzieren – und wächst nicht mit dem Cluster. Ein Log-Sammler braucht aber **genau einen pro Node**, immer. Das ist die Aufgabe des **DaemonSet-Controllers**.' },
        { t: 'diagram', id: 'static-pods', variant: 'ds', caption: 'Füge einen Node hinzu, setze einen Taint oder einen nodeSelector – und beobachte, auf welchen Nodes ein Agent landet.' },
        { t: 'code', lang: 'yaml', code: 'apiVersion: apps/v1\nkind: DaemonSet\nmetadata:\n  name: monitoring-daemon\nspec:\n  selector:\n    matchLabels:\n      app: monitoring-agent\n  template:\n    metadata:\n      labels:\n        app: monitoring-agent\n    spec:\n      containers:\n      - name: monitoring-agent\n        image: monitoring-agent' },
        { t: 'text', md: 'Der Aufbau gleicht dem eines **ReplicaSets** – nur `kind` ändert sich und es gibt **kein `replicas`** (die Anzahl ergibt sich aus der Zahl der passenden Nodes). `kubectl get daemonsets` (kurz `ds`) zeigt `DESIRED`, `CURRENT`, `READY`, `NODE SELECTOR`.' },
        { t: 'callout', kind: 'best', title: 'Einsatzfälle', md: 'Monitoring (Prometheus Node Exporter), Logging (Fluentd/Fluent Bit), Netzwerk (CNI-Agents, `kube-proxy`), Sicherheit (Intrusion Detection), Storage-Treiber. Im kubeadm-Cluster: `kubectl get ds -n kube-system`.' },
      ],
    },
    {
      title: 'Wo laufen die Pods wirklich?', level: 'advanced',
      blocks: [
        { t: 'text', md: 'Früher setzte der DaemonSet-Controller `nodeName` direkt und **umging den Scheduler** (so beschreibt es die Quelle bis Version 1.12). Heute erzeugt er pro Node einen Pod mit einer **Node-Affinity auf genau diesen Node** und überlässt dem **Standard-Scheduler** die Bindung. Dadurch gelten Prioritäten, Preemption und Ressourcen-Checks wie bei normalen Pods.' },
        { t: 'compare', head: ['Einfluss', 'Wirkung auf DaemonSet-Pods'], rows: [
          ['Taint `NoSchedule` am Node', 'Pod wird dort **nicht** erzeugt – außer das DaemonSet toleriert ihn'],
          ['`nodeSelector` / Affinity in der Vorlage', 'Nur passende Nodes erhalten einen Pod'],
          ['Control-Plane-Taint', 'Standardmäßig **kein** Pod dort (Toleration nötig; `kube-proxy` toleriert alles)'],
          ['Node-Zustände (not-ready, disk-pressure …)', 'automatisch tolerierte Taints – der Agent bleibt, wo er hilft'],
        ] },
        { t: 'callout', kind: 'source', title: 'Widerspruch in der Quelle', md: 'Die Quelle sagt bei DaemonSets korrekt, dass seit v1.12 der Standard-Scheduler plus Node-Affinity genutzt wird – schreibt aber im Kapitel zu Static Pods, „beide, Static Pods **und DaemonSets**, werden vom kube-scheduler ignoriert“. Das stimmt nur für **Static Pods**. DaemonSet-Pods durchlaufen den Scheduler.' },
        { t: 'callout', kind: 'debug', title: 'Agent fehlt auf einem Node?', md: '1) `kubectl get ds` → DESIRED vs. CURRENT. 2) `kubectl describe node X` → Taints? 3) Toleration/nodeSelector im DaemonSet prüfen. 4) `kubectl describe ds NAME`.' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm62-c1', kind: 'lab', concepts: ['ds.concept', 'ds.scheduling', 'ds.yaml'],
      prompt: 'Lege das DaemonSet `monitoring-daemon` an (`ds.yml`) und prüfe mit `kubectl get daemonsets`, auf welchen Nodes die Pods laufen. Warum nicht auf dem Control Plane?',
      seed: { nodes: NODES(), files: { 'ds.yml': { text: DS(), kind: 'Object' } } },
      goals: [
        { text: 'Du hast die DaemonSets geprüft', goal: { t: 'ran', re: '^kubectl get (daemonsets?|ds)$' } },
        { text: 'Je ein Pod auf `node01`, `node02`, `node03` – nicht auf `cp-01`', goal: { t: 'dsOn', ds: 'monitoring-daemon', nodes: ['node01', 'node02', 'node03'] } },
      ],
      solution: ['kubectl apply -f ds.yml', 'kubectl get daemonsets', 'kubectl get pods -o wide', 'kubectl describe node cp-01'],
      hint: '`kubectl apply -f ds.yml`, dann `kubectl get ds`.',
      explain: 'Der Control Plane trägt `node-role.kubernetes.io/control-plane:NoSchedule`. Ohne passende Toleration erhält er keinen DaemonSet-Pod – die drei Worker je genau einen.',
    },
    {
      id: 'm62-c2', kind: 'lab', concepts: ['ds.scheduling', 'ds.concept', 'ds.usecases'],
      prompt: '`node02` ist für Infrastruktur reserviert (Taint `dedicated=infra:NoSchedule`). Das Monitoring soll **dort auch laufen**. In `ds.yml` steht schon eine Toleration – aber mit dem falschen Effekt (`NoExecute`). Wende die Datei an, prüfe, wo Pods laufen, korrigiere den Effekt per `sed -i` und wende sie erneut an. Ziel: Pods auf `node01`, `node02` und `node03`.',
      seed: { nodes: NODES({ node02: { taints: ['dedicated=infra:NoSchedule'] } }), files: { 'ds.yml': { text: DS('', TOL), kind: 'Object' } } },
      goals: [
        { text: 'Du hast die Verteilung geprüft (`get pods -o wide`)', goal: { t: 'ran', re: '^kubectl get pods? -o wide$' } },
        { text: 'DaemonSet-Pods auf allen drei Workern', goal: { t: 'dsOn', ds: 'monitoring-daemon', nodes: ['node01', 'node02', 'node03'] } },
      ],
      solution: ['kubectl apply -f ds.yml', 'kubectl get pods -o wide', "sed -i 's/NoExecute/NoSchedule/' ds.yml", 'kubectl apply -f ds.yml', 'kubectl get pods -o wide'],
      hint: 'Die Toleration muss zum Effekt des Taints passen: `NoSchedule`.',
      explain: 'Eine Toleration mit anderem Effekt greift nicht. Nach der Korrektur passt sie zum Taint, und der DaemonSet-Controller legt den fehlenden Pod auf `node02` an.',
    },
    {
      id: 'm62-c3', kind: 'lab', concepts: ['ds.scheduling', 'ds.concept', 'ds.vs'],
      prompt: 'Der Wächter soll nur auf Nodes mit schneller Platte laufen: `ds.yml` enthält `nodeSelector: disk=ssd`, aber **kein Node** trägt dieses Label. Wende die Datei an (0 Pods), labele `node01` und `node03` mit `disk=ssd` – die Pods müssen **von selbst** erscheinen.',
      seed: { nodes: NODES(), files: { 'ds.yml': { text: DS('      nodeSelector:\n        disk: ssd\n'), kind: 'Object' } } },
      goals: [
        { text: '`node01` und `node03` tragen `disk=ssd`', goal: { t: 'nodeLabel', node: 'node03', key: 'disk', value: 'ssd' } },
        { text: 'Pods genau auf `node01` und `node03`', goal: { t: 'dsOn', ds: 'monitoring-daemon', nodes: ['node01', 'node03'] } },
      ],
      solution: ['kubectl apply -f ds.yml', 'kubectl get ds', 'kubectl label nodes node01 disk=ssd', 'kubectl label nodes node03 disk=ssd', 'kubectl get pods -o wide'],
      hint: '`kubectl label nodes NODE disk=ssd` für beide Nodes.',
      explain: 'Der DaemonSet-Controller beobachtet Nodes und Labels: Sobald ein Node passt, entsteht dort ein Pod – ohne weiteres `apply`.',
    },
    {
      id: 'm62-c4', kind: 'yaml', concepts: ['ds.yaml', 'ds.concept'],
      prompt: 'Dieses DaemonSet wird abgelehnt. Finde die drei Fehler.',
      code: 'apiVersion: apps/v1\nkind: Daemonset\nmetadata:\n  name: log-agent\nspec:\n  replicas: 3\n  selector:\n    matchLabels:\n      app: log-agent\n  template:\n    metadata:\n      labels:\n        app: logger\n    spec:\n      containers:\n      - name: log-agent\n        image: fluentd',
      bugs: [
        { line: 2, why: 'Kubernetes-Arten sind case-sensitiv: `DaemonSet` (großes S).', fixes: ['kind: Daemonset', 'kind: DaemonSet', 'kind: Daemon'], fix: 1 },
        { line: 6, why: 'Ein DaemonSet kennt **kein `replicas`** – die Anzahl ergibt sich aus den passenden Nodes.', fixes: ['  replicas: 3', '  # replicas entfällt', '  replica: 3'], fix: 1 },
        { line: 13, why: 'Die Labels der Vorlage müssen zum `selector` passen: `app: log-agent` (nicht `logger`).', fixes: ['        app: logger', '        app: log-agent', '        name: log-agent'], fix: 1 },
      ],
      hint: 'Schreibweise der Art, ein überflüssiges Feld, Selector ↔ Vorlage.',
      explain: 'Richtig geschriebene Art, kein `replicas` und ein passendes Label-Paar – dann akzeptiert der API-Server das DaemonSet.',
    },
    {
      id: 'm62-c5', kind: 'classify', concepts: ['ds.vs', 'ds.usecases'],
      prompt: 'Welcher Workload-Typ passt zur Anforderung?',
      categories: ['DaemonSet', 'Deployment', 'Static Pod'],
      items: [
        { text: 'Log-Sammler auf jedem Node, auch auf künftigen', cat: 0, why: 'Ein Pod pro Node, mitwachsend.' },
        { text: 'Webshop mit 5 austauschbaren Replikas', cat: 1, why: 'Anzahl unabhängig von der Nodezahl.' },
        { text: 'kube-apiserver beim Bootstrap, bevor es einen Control Plane gibt', cat: 2, why: 'Das kubelet startet ihn aus einer Datei.' },
        { text: 'Netzwerk-Agent (CNI) auf allen Nodes', cat: 0, why: 'Node-gebundener Dienst.' },
        { text: 'API mit Rolling Update und Rollback', cat: 1, why: 'Deployments verwalten Rollouts.' },
        { text: 'Pod, der ohne API-Server laufen muss', cat: 2, why: 'Nur das kubelet ist beteiligt.' },
      ],
      hint: 'Wer erzeugt den Pod: Controller je Node, Controller mit Replikazahl, oder das kubelet selbst?',
      explain: 'DaemonSet = node-gebunden und vom Control Plane gesteuert; Deployment = Anzahl; Static Pod = kubelet + Datei.',
    },
    {
      id: 'm62-c6', kind: 'terminal', concepts: ['ds.usecases', 'ds.concept'],
      prompt: 'Zeige die DaemonSets im Namespace `kube-system` (dort läuft u. a. `kube-proxy`).',
      accept: ['^kubectl get (daemonsets?|ds) (-n|--namespace)[= ]kube-system$', '^kubectl get (daemonsets?|ds) -A$', '^kubectl get (daemonsets?|ds) --all-namespaces$'],
      example: 'kubectl get daemonsets -n kube-system',
      output: 'NAME         DESIRED   CURRENT   READY   UP-TO-DATE   AVAILABLE   NODE SELECTOR            AGE\nkube-proxy   3         3         3       3            3           kubernetes.io/os=linux   9d',
      near: [{ re: '^kubectl get (daemonsets?|ds)$', msg: 'Ohne Namespace-Angabe siehst du nur `default`.' }, { re: '^kubectl get pods', msg: 'Gefragt sind die DaemonSets, nicht die Pods.' }],
      hint: 'Namespace-Flag `-n`.',
      explain: 'Im kubeadm-Cluster läuft `kube-proxy` als DaemonSet in `kube-system` – ein Beispiel dafür, dass Node-Komponenten oft DaemonSets sind.',
    },
    {
      id: 'm62-c7', kind: 'fill', concepts: ['ds.concept', 'ds.scheduling'],
      prompt: 'Vervollständige.',
      template: 'Ein DaemonSet hält auf jedem passenden Node {0} Pod(s). Das Feld `replicas` gibt es dort {1}. Seit Kubernetes 1.12 werden DaemonSet-Pods vom {2} platziert.',
      blanks: [
        { options: ['genau einen', 'mindestens drei', 'keinen'], correct: 0, why: 'Ein Pod pro Node.' },
        { options: ['nicht', 'auch', 'nur bei Updates'], correct: 0, why: 'Die Anzahl ergibt sich aus den Nodes.' },
        { options: ['Standard-Scheduler', 'kubelet', 'API-Server'], correct: 0, why: 'Node-Affinity + default-scheduler.' },
      ],
      hint: 'Ein Pod pro Node; Anzahl ergibt sich aus den Nodes; Scheduler.',
      explain: 'Genau einer je Node, kein `replicas`, Standard-Scheduler.',
    },
  ],
  quiz: [
    {
      id: 'm62-q1', kind: 'diagnose', concepts: ['ds.scheduling', 'ds.concept'],
      prompt: 'Das Monitoring-DaemonSet läuft auf drei von vier Nodes. Finde den Grund.',
      scenario: 'Cluster: `cp-01` (Control Plane) und `node01`–`node03`. Das DaemonSet hat `DESIRED 3`. Auf `node03` fehlt der Agent, obwohl der Node `Ready` ist.',
      needClues: 2,
      commands: [
        { label: 'kubectl get ds monitoring-daemon', re: '^kubectl get (ds|daemonsets?) monitoring-daemon$', out: 'NAME                DESIRED   CURRENT   READY   NODE SELECTOR\nmonitoring-daemon   3         3         3       <none>' },
        { label: 'kubectl describe node node03', re: '^kubectl describe nodes? node03$', out: 'Name:      node03\nTaints:    gpu=true:NoSchedule\nUnschedulable:  false', clue: true },
        { label: 'kubectl describe ds monitoring-daemon', re: '^kubectl describe (ds|daemonsets?) monitoring-daemon$', out: 'Node-Selector:  <none>\nTolerations:    <none>\nPods Status:    3 Running / 0 Waiting', clue: true },
        { label: 'kubectl get nodes', re: '^kubectl get nodes?$', out: 'NAME     STATUS   ROLES\ncp-01    Ready    control-plane\nnode01   Ready    <none>\nnode02   Ready    <none>\nnode03   Ready    <none>' },
      ],
      question: 'Warum fehlt der Pod auf `node03` (und `cp-01`)?',
      options: [
        { text: 'Beide Nodes tragen Taints (`gpu=true:NoSchedule` bzw. Control-Plane), die das DaemonSet nicht toleriert.', why: '' },
        { text: 'Ein DaemonSet darf nur drei Pods haben.', why: 'Die Zahl ergibt sich aus den passenden Nodes.' },
        { text: 'Der Scheduler ist ausgefallen.', why: 'Dann gäbe es gar keine Pods.' },
        { text: '`node03` hat zu wenig Speicher.', why: 'Es gäbe ein Insufficient-Event, nicht einen Taint.' },
      ],
      correct: 0, hint: 'Schau in die Taints beider Nodes und die Tolerations des DaemonSets.', explain: 'Fehlende Toleration ⇒ der DaemonSet-Controller legt dort keinen Pod an. Lösung: Toleration für `gpu=true:NoSchedule` ergänzen.',
    },
    {
      id: 'm62-q2', kind: 'choice', concepts: ['ds.vs', 'ds.scheduling'],
      prompt: 'Welche Aussage über DaemonSet-Pods ist korrekt?',
      options: [
        { text: 'Sie werden seit Kubernetes 1.12 vom Standard-Scheduler platziert (per Node-Affinity), nicht mehr über `nodeName`.', why: '' },
        { text: 'Sie werden vom kube-scheduler ignoriert, ebenso wie Static Pods.', why: 'Das gilt nur für Static Pods.' },
        { text: 'Sie ignorieren Taints grundsätzlich.', why: 'Nur automatisch hinzugefügte Node-Zustands-Tolerations; sonst gelten Taints.' },
        { text: 'Sie laufen nur auf dem Control Plane.', why: 'Standardmäßig laufen sie dort gar nicht (Taint).' },
      ],
      correct: 0, hint: 'Denke an die Widersprüche der Quelle.', explain: 'DaemonSet-Pods laufen durch den Scheduler; nur Static Pods nicht.',
    },
    {
      id: 'm62-q3', kind: 'multi', concepts: ['ds.concept', 'ds.yaml', 'ds.usecases'],
      prompt: 'Welche Aussagen sind richtig?',
      options: [
        { text: 'Tritt ein neuer Node bei, erhält er automatisch einen DaemonSet-Pod.', correct: true, why: 'Der Controller überwacht die Nodes.' },
        { text: 'Ein DaemonSet verwendet `replicas`, um die Anzahl festzulegen.', correct: false, why: 'Es gibt kein `replicas`.' },
        { text: 'Gelöschte DaemonSet-Pods werden neu erzeugt.', correct: true, why: 'Selbstheilung wie bei ReplicaSets.' },
        { text: '`kube-proxy` läuft in kubeadm-Clustern üblicherweise als DaemonSet.', correct: true, why: 'Zu finden in `kube-system`.' },
        { text: 'Mit `nodeSelector` im Template kann man DaemonSet-Pods auf Teilmengen der Nodes beschränken.', correct: true, why: 'Ja – nur passende Nodes erhalten Pods.' },
      ],
      hint: 'Vier Aussagen stimmen.', explain: 'Auto-Anlage für neue Nodes, kein `replicas`, Selbstheilung, `kube-proxy` als DaemonSet, nodeSelector für Teilmengen.',
    },
  ],
  reward: { xp: 160, credits: 50, item: 'Wächter-Chip', lore: 'Auf jedem Dock steht jetzt ein Wächter – ganz ohne Befehl vom Zentrum. Doch wer bewacht die Werft, wenn die Zentrale selbst noch nicht läuft? Die Antwort liegt in Dateien auf dem Boden: Static Pods.' },
  summary: [
    'DaemonSet = **ein Pod pro passendem Node**, automatisch für neue Nodes; Manifest wie ReplicaSet, aber ohne `replicas`.',
    'Platzierung durch den **Standard-Scheduler** (Node-Affinity); Taints (z. B. Control Plane), `nodeSelector` und Affinity gelten – fehlt die Toleration, entsteht dort kein Pod.',
    'Einsatz: Logging, Monitoring, CNI, `kube-proxy`, Storage-Agenten. Der Satz „DaemonSets werden vom Scheduler ignoriert“ der Quelle gilt nur für Static Pods.',
  ],
}
