import type { Mission } from '../../core/types'

export const m11: Mission = {
  id: 'm-1-1', zoneId: 'z01', order: 1, title: 'Die zwei Welten des Clusters', sourceId: '1.1', difficulty: 1, minutes: 10,
  alert: 'ALARM · NEXUS-Konsole: „The connection to the server was refused.“ Kein einziger kubectl-Befehl geht durch. Du stehst im Kernel-Bunker und weißt nicht einmal, welche Komponente wofür zuständig ist.',
  briefing: 'Die Leitstelle gibt dir eine Karte des Clusters – aber ohne Beschriftung. Finde heraus, wie NEXUS aufgebaut ist, bevor du irgendetwas anfasst. Wer blind im Control Plane herumschraubt, macht aus einem Ausfall einen Totalverlust.',
  concepts: [
    { id: 'arch.planes', title: 'Control Plane vs. Worker Nodes', skill: 'architecture', summary: 'Der Control Plane (Master) verwaltet, plant, schedult und überwacht den Cluster. Worker Nodes führen die Container der Anwendungen aus.' },
    { id: 'arch.components', title: 'Rollen der Kernkomponenten', skill: 'architecture', summary: 'Control Plane: etcd, kube-apiserver, kube-controller-manager, kube-scheduler. Worker: kubelet, kube-proxy, Container Runtime.' },
  ],
  theory: [
    {
      title: 'Warum es einen Cluster mit zwei Rollen gibt', level: 'basics',
      blocks: [
        { t: 'callout', kind: 'why', title: 'Das Problem', md: 'Container auf vielen Rechnern von Hand zu starten heißt: selbst entscheiden, wo etwas läuft, es bei Ausfall neu starten, skalieren und vernetzen. **Kubernetes (K8s)** ist eine Open-Source-Plattform zur **Container-Orchestrierung**, die genau das automatisiert: Deployment, Skalierung und Betrieb containerisierter Anwendungen.' },
        { t: 'text', md: 'Ein Cluster teilt die Arbeit in zwei Rollen: Der **Control Plane** (in der Quelle „Master Node“) **verwaltet, plant, schedult und überwacht** die Knoten. Die **Worker Nodes** **hosten und betreiben die Anwendungen** als Container.' },
        { t: 'diagram', id: 'cluster', caption: 'Klicke eine Komponente an, um ihre Rolle zu sehen.' },
        { t: 'callout', kind: 'source', title: 'Begriff', md: 'Die Quelle sagt „Master Node“. In aktueller Kubernetes-Dokumentation heißt das **Control Plane Node**. Gemeint ist dasselbe.' },
      ],
    },
    {
      title: 'Wer macht was?', level: 'basics',
      blocks: [
        { t: 'compare', head: ['Komponente', 'Wo', 'Aufgabe'], rows: [
          ['etcd', 'Control Plane', 'Hochverfügbarer Key-Value-Store: der gesamte Cluster-Zustand (Nodes, Pods, Configs, Secrets, Rollen …)'],
          ['kube-apiserver', 'Control Plane', 'Gateway: nimmt REST-Anfragen entgegen, authentifiziert/validiert, liest und schreibt etcd'],
          ['kube-controller-manager', 'Control Plane', 'Bündelt Controller (Node-Lifecycle, Replikation, Endpoints …), die den Soll-Zustand herstellen'],
          ['kube-scheduler', 'Control Plane', 'Entscheidet, welcher Pod auf welchen Node kommt'],
          ['kubelet', 'Worker', 'Agent: sorgt dafür, dass die Container eines Pods laufen'],
          ['Container Runtime', 'Worker', 'Zieht Images, startet und stoppt Container (containerd, CRI-O, früher Docker)'],
          ['kube-proxy', 'Worker', 'Pflegt Netzwerkregeln, damit Services und Pods erreichbar sind'],
        ] },
        { t: 'callout', kind: 'internal', title: 'Was intern wichtig ist', md: 'Nur der **kube-apiserver** spricht mit etcd. Alle anderen Komponenten reden mit dem API-Server – nie direkt mit der Datenbank. Das ist das Rückgrat der Architektur und taucht in jeder späteren Mission wieder auf.' },
      ],
    },
    {
      title: 'Im echten Cluster nachsehen', level: 'basics',
      blocks: [
        { t: 'text', md: 'Bei einem mit **kubeadm** gebauten Cluster laufen die Control-Plane-Komponenten selbst als Pods im Namespace `kube-system`.' },
        { t: 'code', lang: 'bash', caption: 'Komponenten auflisten', code: 'kubectl get nodes\nkubectl get pods -n kube-system' },
        { t: 'code', lang: 'text', caption: 'Beispielausgabe (gekürzt)', code: 'NAME                              READY   STATUS    RESTARTS\netcd-master                       1/1     Running   0\nkube-apiserver-master             1/1     Running   0\nkube-controller-manager-master    1/1     Running   0\nkube-scheduler-master             1/1     Running   0\nkube-proxy-x7k2p                  1/1     Running   0' },
        { t: 'callout', kind: 'best', title: 'Produktion', md: 'Control-Plane-Knoten tragen standardmäßig einen **Taint**, damit dort keine normalen Workloads landen. Das hält die Steuerungsebene stabil. (Taints lernst du in Sektor 05.)' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm11-c1', kind: 'classify', concepts: ['arch.planes', 'arch.components'],
      prompt: 'Sortiere die Komponenten: Gehört sie zum Control Plane oder läuft sie auf jedem Worker Node?',
      categories: ['Control Plane', 'Worker Node'],
      items: [
        { text: 'etcd', cat: 0, why: 'etcd speichert den Cluster-Zustand und läuft auf den Control-Plane-Knoten.' },
        { text: 'kube-apiserver', cat: 0, why: 'Der API-Server ist das zentrale Gateway der Steuerungsebene.' },
        { text: 'kube-scheduler', cat: 0, why: 'Der Scheduler trifft Platzierungsentscheidungen – das ist Steuerung, nicht Ausführung.' },
        { text: 'kube-controller-manager', cat: 0, why: 'Die Controller regeln den Cluster – sie gehören zum Control Plane.' },
        { text: 'kubelet', cat: 1, why: 'Das kubelet ist der Agent auf jedem Worker und startet Pods über die Runtime.' },
        { text: 'kube-proxy', cat: 1, why: 'kube-proxy läuft auf jedem Knoten und setzt dort die Service-Regeln.' },
        { text: 'Container Runtime', cat: 1, why: 'Die Runtime startet tatsächlich die Container auf dem Worker.' },
      ],
      hint: 'Frage dich bei jeder Komponente: Entscheidet/verwaltet sie – oder führt sie Container aus?',
      explain: 'Entscheiden & speichern = Control Plane (etcd, API-Server, Scheduler, Controller-Manager). Ausführen & vernetzen = Worker (kubelet, Runtime, kube-proxy).',
    },
    {
      id: 'm11-c2', kind: 'terminal', concepts: ['arch.components'],
      prompt: 'Die Leitstelle verlangt einen Überblick: Liste alle Pods im Namespace `kube-system` auf, um zu sehen, welche Control-Plane-Komponenten überhaupt laufen.',
      accept: ['^kubectl get (pods?|po) (-n|--namespace)[ =]kube-system$', '^kubectl (-n|--namespace)[ =]kube-system get (pods?|po)$'],
      example: 'kubectl get pods -n kube-system',
      output: 'NAME                              READY   STATUS    RESTARTS   AGE\netcd-master                       1/1     Running   0          2d\nkube-apiserver-master             1/1     Running   0          2d\nkube-controller-manager-master    1/1     Running   0          2d\nkube-scheduler-master             1/1     Running   0          2d\nkube-proxy-x7k2p                  1/1     Running   0          2d',
      near: [
        { re: '^kubectl get pods?$', msg: 'Ohne Namespace-Angabe zeigt kubectl nur den Namespace `default`. Die Systemkomponenten liegen woanders.' },
        { re: '^kubectl get pods? -A', msg: '`-A` zeigt alle Namespaces – das funktioniert, ist aber hier zu breit. Gefragt ist gezielt `kube-system`.' },
      ],
      hint: 'Die Systempods liegen im Namespace kube-system. Den Namespace gibst du mit `-n` an.',
      explain: 'kubeadm betreibt die Control-Plane-Komponenten als Pods im Namespace `kube-system`; `kubectl get pods -n kube-system` zeigt sie an.',
    },
    {
      id: 'm11-c3', kind: 'fill', concepts: ['arch.components', 'arch.planes'],
      prompt: 'Vervollständige die Architekturbeschreibung.',
      template: 'Der {0} ist die einzige Komponente, die direkt mit {1} spricht. Auf jedem Worker stellt das {2} sicher, dass die Container eines Pods laufen.',
      blanks: [
        { options: ['kube-scheduler', 'kube-apiserver', 'kubelet'], correct: 1, why: 'Alle Zugriffe auf den Cluster-Zustand laufen über den API-Server.' },
        { options: ['etcd', 'kube-proxy', 'der Runtime'], correct: 0, why: 'etcd ist der Zustandsspeicher; nur der API-Server liest und schreibt ihn.' },
        { options: ['kube-proxy', 'kubelet', 'etcd'], correct: 1, why: 'Das kubelet ist der Knoten-Agent, der Pod-Spezifikationen umsetzt.' },
      ],
      hint: 'Zentrale Schnittstelle · Datenbank · Knoten-Agent.',
      explain: 'API-Server ↔ etcd ist die einzige Verbindung zur Datenbank; das kubelet setzt Pod-Definitionen auf dem Node um.',
    },
  ],
  quiz: [
    {
      id: 'm11-q1', kind: 'choice', concepts: ['arch.components'],
      prompt: 'Nach einem Stromausfall sind alle Cluster-Daten (Nodes, Pods, Secrets) weg – obwohl die Rechner laufen. Welche Komponente hat ihren Inhalt verloren?',
      options: [
        { text: 'kube-scheduler', why: 'Der Scheduler speichert keinen Zustand – er trifft nur Entscheidungen auf Basis der API-Daten.' },
        { text: 'etcd', why: '' },
        { text: 'kubelet', why: 'Das kubelet verwaltet lokale Container, nicht den globalen Cluster-Zustand.' },
        { text: 'kube-proxy', why: 'kube-proxy hält Netzwerkregeln, keine Cluster-Daten.' },
      ],
      correct: 1, hint: 'Welche Komponente ist die „Datenbank“ des Clusters?',
      explain: 'etcd hält den kompletten Cluster-Zustand. Ohne Backup (Sektor 10) ist er bei Datenverlust weg.',
    },
    {
      id: 'm11-q2', kind: 'multi', concepts: ['arch.planes', 'arch.components'],
      prompt: 'Welche Aussagen über einen Worker Node sind korrekt? (Mehrfachauswahl)',
      options: [
        { text: 'Dort läuft das kubelet.', correct: true, why: 'Das kubelet ist der Knoten-Agent.' },
        { text: 'Dort läuft der kube-scheduler.', correct: false, why: 'Der Scheduler gehört zum Control Plane.' },
        { text: 'Dort läuft kube-proxy.', correct: true, why: 'kube-proxy wird auf jedem Knoten betrieben.' },
        { text: 'Dort läuft eine Container Runtime.', correct: true, why: 'Ohne Runtime kein Container.' },
        { text: 'Dort liegt der Cluster-Zustand (etcd).', correct: false, why: 'etcd läuft auf Control-Plane-Knoten (oder extern).' },
      ],
      hint: 'Drei der fünf Aussagen sind richtig.',
      explain: 'Worker = kubelet + Runtime + kube-proxy.',
    },
    {
      id: 'm11-q3', kind: 'choice', concepts: ['arch.planes'],
      prompt: 'Du skalierst deine Anwendung auf viele Replikate und die Worker-Knoten sind voll. Was ist laut Architektur die richtige Maßnahme?',
      options: [
        { text: 'Mehr Container in denselben Pod packen.', why: 'Skalieren geschieht über mehr Pods, nicht über mehr Container je Pod.' },
        { text: 'Weitere Worker Nodes zum Cluster hinzufügen.', why: '' },
        { text: 'Den etcd vergrößern.', why: 'etcd speichert Zustand; er stellt keine Rechenkapazität bereit.' },
      ],
      correct: 1, hint: 'Rechenkapazität für Container liefern Worker.',
      explain: 'Kapazität für Workloads kommt von Worker Nodes. Der Scheduler verteilt neue Pods dann auch auf die neuen Knoten.',
    },
  ],
  reward: { xp: 90, credits: 30, item: 'Bunker-Zugangskarte', lore: 'Die Karte des Clusters beginnt sich zu beschriften: Zwei Zonen leuchten auf – Control Plane und Worker. Im Hintergrund hörst du, wie irgendwo ein API-Server verzweifelt versucht zu antworten.' },
  summary: [
    'Control Plane = verwalten, planen, schedulen, überwachen. Worker = Anwendungen als Container ausführen.',
    'Control Plane: etcd, kube-apiserver, kube-controller-manager, kube-scheduler.',
    'Worker: kubelet, Container Runtime, kube-proxy.',
    'Nur der API-Server spricht mit etcd. kubeadm lässt die Control-Plane-Komponenten als Pods in `kube-system` laufen.',
  ],
}
