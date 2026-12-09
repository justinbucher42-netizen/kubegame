import type { Mission } from '../../core/types'

export const m15: Mission = {
  id: 'm-1-5', zoneId: 'z01', order: 5, title: 'Controller: die ewigen Wächter', sourceId: '1.5', difficulty: 2, minutes: 10,
  alert: 'ALARM · Node w-02 ist ausgefallen. Seine Pods sind weg – doch die Anwendung hat eigentlich 3 Replikate. Wann und von wem werden sie ersetzt?',
  briefing: 'Du beobachtest die Zeitleiste des Ausfalls. Wer erkennt den toten Knoten, wie lange wartet er – und was passiert danach?',
  concepts: [
    { id: 'ctrl.loop', title: 'Controller-Prinzip', skill: 'architecture', summary: 'Ein Controller überwacht fortlaufend den Zustand und arbeitet darauf hin, den gewünschten Zustand herzustellen (Reconciliation). Alle Controller sind im kube-controller-manager gebündelt.' },
    { id: 'ctrl.node', title: 'Node Controller & Zeitwerte', skill: 'troubleshooting', summary: 'Prüfung alle 5 s, nach 40 s ohne Antwort „unreachable“, danach 5 Minuten Frist, dann werden Pods (von ReplicaSets) auf gesunden Nodes neu erzeugt.' },
  ],
  theory: [
    {
      title: 'Soll-Zustand herstellen: die Controller-Schleife', level: 'basics',
      blocks: [
        { t: 'callout', kind: 'why', title: 'Das Problem', md: 'Dinge gehen kaputt: Pods sterben, Nodes fallen aus. Niemand will dauernd manuell eingreifen. Ein **Controller** ist ein Prozess, der den Zustand eines Systemteils **kontinuierlich beobachtet** und ihn **zum gewünschten Zustand** zurückführt.' },
        { t: 'diagram', id: 'controller-loop', caption: 'Simuliere den Ausfall eines Nodes: Regle die Zeit seit dem letzten Lebenszeichen.' },
        { t: 'compare', head: ['Controller', 'Aufgabe'], rows: [
          ['Node Controller', 'Überwacht den Status der Nodes über den API-Server und handelt, damit Anwendungen weiterlaufen'],
          ['Replication Controller', 'Sorgt dafür, dass in einem Replica-Verbund immer die gewünschte Zahl Pods verfügbar ist; stirbt ein Pod, entsteht ein neuer'],
          ['… und viele weitere', 'Alle sind im **kube-controller-manager** gebündelt – wer ihn installiert, bekommt sie alle'],
        ] },
      ],
    },
    {
      title: 'Die Zeitwerte des Node Controllers', level: 'advanced',
      blocks: [
        { t: 'steps', title: 'Zeitleiste eines Node-Ausfalls', steps: [
          { title: 'Alle 5 Sekunden', md: 'Der Node Controller prüft den Status der Nodes (über den API-Server).' },
          { title: 'Nach 40 Sekunden ohne Lebenszeichen', md: 'Der Node wird als **unreachable** markiert.' },
          { title: 'Weitere 5 Minuten', md: 'Der Node bekommt eine Frist zurückzukommen.' },
          { title: 'Danach', md: 'Pods des Nodes werden entfernt und – wenn sie zu einem **ReplicaSet** gehören – auf gesunden Nodes neu bereitgestellt.' },
        ] },
        { t: 'callout', kind: 'source', title: 'Zur Einordnung', md: 'Die Werte (5 s / 40 s / 5 min) sind **Standardwerte** und konfigurierbar (u. a. am controller-manager: Node-Monitor-Periode und Grace-Period). In neueren Versionen läuft die 5-Minuten-Frist über **taint-basierte Eviction** (Pods tolerieren die Taints `unreachable`/`not-ready` standardmäßig 300 Sekunden).' },
        { t: 'callout', kind: 'pitfall', title: 'Typischer Fehler', md: 'Ein Pod, der **nicht** von einem ReplicaSet/Deployment verwaltet wird, wird nach der Eviction **nicht** neu erzeugt – er ist weg.' },
        { t: 'code', lang: 'bash', caption: 'Wo sehe ich die Optionen?', code: '# kubeadm: Pod in kube-system\nkubectl get pods -n kube-system\n\n# ohne kubeadm: Dienstdatei\ncat /etc/systemd/system/kube-controller-manager.service\n\n# laufender Prozess und effektive Optionen\nps -aux | grep kube-controller-manager' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm15-c1', kind: 'order', concepts: ['ctrl.node'],
      prompt: 'Ordne die Stationen eines Node-Ausfalls zeitlich.',
      items: ['Der Node Controller prüft den Node regelmäßig (alle 5 s)', 'Der Node antwortet nicht mehr', 'Nach 40 s ohne Antwort wird er als unreachable markiert', 'Weitere 5 Minuten Frist, damit der Node zurückkehren kann', 'Pods des ReplicaSets werden auf gesunden Nodes neu erzeugt'],
      hint: 'Erst Erkennen, dann Warten, dann Handeln.', explain: '5 s Prüfung → 40 s → unreachable → 5 min Frist → Neuplanung der ReplicaSet-Pods.',
    },
    {
      id: 'm15-c2', kind: 'terminal', concepts: ['ctrl.loop'],
      prompt: 'Du willst die Startoptionen des kube-controller-manager auf einem Nicht-kubeadm-Master prüfen, indem du den laufenden Prozess durchsuchst.',
      accept: ['^ps -aux \\| grep kube-controller-manager$', '^ps aux \\| grep kube-controller-manager$', '^ps -ef \\| grep kube-controller-manager$', '^pgrep -a kube-controller-manager$'],
      example: 'ps -aux | grep kube-controller-manager',
      output: 'root  1432  1.2  2.1 ... kube-controller-manager --node-monitor-grace-period=40s --controllers=* --leader-elect=true ...',
      near: [{ re: 'kubectl', msg: 'Ohne kubeadm läuft der Controller-Manager nicht als Pod. Schau direkt in die Prozessliste des Masters.' }],
      hint: 'Prozessliste, gefiltert nach dem Namen.', explain: '`ps -aux | grep kube-controller-manager` zeigt Prozess und effektive Optionen.',
    },
  ],
  quiz: [
    {
      id: 'm15-q1', kind: 'choice', concepts: ['ctrl.node'],
      prompt: 'Ein Node verliert um 12:00:00 die Verbindung. Ab wann markiert der Node Controller ihn (mit Standardwerten) frühestens als „unreachable“?',
      options: [
        { text: 'Nach 5 Sekunden', why: '5 s ist das Prüfintervall, nicht die Frist.' },
        { text: 'Nach 40 Sekunden', why: '' },
        { text: 'Nach 5 Minuten', why: 'Die 5 Minuten sind die zusätzliche Frist vor der Eviction.' },
      ],
      correct: 1, hint: 'Prüfintervall ≠ Frist.', explain: '40 Sekunden ohne Lebenszeichen → unreachable.',
    },
    {
      id: 'm15-q2', kind: 'choice', concepts: ['ctrl.loop', 'ctrl.node'],
      prompt: 'Auf dem ausgefallenen Node liefen (a) ein Pod aus einem 3er-ReplicaSet und (b) ein einzeln angelegter Pod. Was passiert nach Ablauf der Frist?',
      options: [
        { text: 'Beide werden auf gesunden Nodes neu erzeugt.', why: 'Ein einzelner Pod hat keinen Controller, der ihn ersetzt.' },
        { text: 'Nur (a) wird neu erzeugt – (b) geht verloren.', why: '' },
        { text: 'Keiner der Pods wird neu erzeugt.', why: 'Das ReplicaSet sorgt für die gewünschte Replikazahl.' },
      ],
      correct: 1, hint: 'Wer sorgt für Wiederherstellung – und wer hat keinen Wächter?', explain: 'Nur Pods mit übergeordnetem Controller (ReplicaSet/Deployment) werden ersetzt.',
    },
    {
      id: 'm15-q3', kind: 'multi', concepts: ['ctrl.loop'],
      prompt: 'Welche Aussagen zum kube-controller-manager sind richtig?',
      options: [
        { text: 'Er bündelt viele Controller in einem Prozess.', correct: true, why: 'Node-, Replication-, Endpoints-Controller u. v. m.' },
        { text: 'Er platziert Pods auf Nodes.', correct: false, why: 'Das macht der Scheduler.' },
        { text: 'Er verfolgt das Ziel, den Ist- an den Soll-Zustand anzunähern.', correct: true, why: 'Das ist das Reconciliation-Prinzip.' },
        { text: 'Er greift für seine Arbeit über den API-Server auf den Cluster zu.', correct: true, why: 'Wie alle Komponenten.' },
      ],
      hint: 'Eine Aufgabe gehört einer anderen Komponente.', explain: 'Controller regeln, Scheduler platzieren.',
    },
  ],
  reward: { xp: 110, credits: 40, item: 'Wächter-Modul', lore: 'Die Pods von w-02 tauchen auf w-01 und w-03 wieder auf. Der Cluster heilt sich – langsam, aber nach Regeln, die du jetzt nachvollziehen kannst.' },
  summary: [
    'Controller = Beobachten → Vergleichen → Angleichen; gebündelt im kube-controller-manager.',
    'Node Controller: Prüfung alle 5 s, unreachable nach 40 s, +5 min Frist, dann Neuplanung (ReplicaSet-Pods).',
    'Pods ohne Controller werden nicht ersetzt. Optionen: Pod in kube-system (kubeadm) oder Dienstdatei/Prozess.',
  ],
}
