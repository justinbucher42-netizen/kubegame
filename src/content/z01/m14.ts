import type { Mission } from '../../core/types'

export const m14: Mission = {
  id: 'm-1-4', zoneId: 'z01', order: 4, title: 'Das Tor: kube-apiserver', sourceId: '1.4', difficulty: 2, minutes: 12,
  alert: 'ALARM · Ein neuer Pod wurde angelegt – bleibt aber im Zustand „Pending“. Kein Fehler, keine Meldung. Wer muss was getan haben, damit der Pod endlich läuft?',
  briefing: 'Um das zu diagnostizieren, musst du den vollständigen Weg einer Pod-Erstellung durch den Cluster kennen – und wissen, wer mit wem spricht.',
  concepts: [
    { id: 'api.gateway', title: 'API-Server als zentrales Gateway', skill: 'architecture', summary: 'Der kube-apiserver ist eine REST-API: er authentifiziert und validiert Anfragen, liest/schreibt etcd und ist der einzige Weg zum Cluster-Zustand – auch für kubectl und alle Komponenten.' },
    { id: 'api.flow', title: 'Ablauf einer Pod-Erstellung', skill: 'architecture', summary: 'kubectl → API-Server (prüfen, etcd schreiben) → Scheduler wählt Node (Binding) → API-Server → kubelet startet über Runtime → Status zurück via API-Server nach etcd.' },
  ],
  theory: [
    {
      title: 'Der API-Server: einziges Tor', level: 'basics',
      blocks: [
        { t: 'text', md: 'Die Kubernetes-API ist eine **REST-API**: zustandslose Client-Server-Kommunikation über HTTP-Methoden (GET, POST, PUT, DELETE) auf Ressourcen mit eindeutigen URLs. Der **kube-apiserver** stellt sie bereit und ist die zentrale Verwaltungskomponente.' },
        { t: 'steps', title: 'Was passiert bei `kubectl get pods`?', steps: [
          { title: '1 · kubectl sendet die Anfrage', md: 'kubectl ist nur ein Client für die API. Du kannst die API auch direkt mit `curl` ansprechen.' },
          { title: '2 · Authentifizieren', md: 'Der API-Server prüft, **wer** anfragt. (Vertiefung: Sektor 11.)' },
          { title: '3 · Validieren', md: 'Er prüft, ob die Anfrage gültig ist.' },
          { title: '4 · Daten aus etcd', md: 'Er liest den Zustand aus **etcd** und antwortet.' },
        ] },
        { t: 'callout', kind: 'best', title: 'Merksatz', md: 'Alles läuft über den API-Server: Scheduler, Controller, kubelet und kubectl sind **alle** seine Clients. Dadurch gibt es genau **eine** Stelle für Zugriffskontrolle, Validierung und Persistenz.' },
        { t: 'callout', kind: 'internal', title: 'Manuelle Installation', md: 'Installiert man den API-Server selbst, ist er eine einzelne Komponente mit vielen Optionen – vor allem **Zertifikate**. Die etcd-Server werden z. B. mit `--etcd-servers https://127.0.0.1` angegeben.' },
      ],
    },
    {
      title: 'Wie ein Pod entsteht', level: 'basics',
      blocks: [
        { t: 'text', md: 'Beim Anlegen eines Pods wird **zuerst nur ein Objekt** erzeugt – ohne Node. Danach arbeiten mehrere Komponenten nacheinander, jeweils **über den API-Server**:' },
        { t: 'diagram', id: 'pod-create', caption: 'Klicke dich durch den Ablauf.' },
        { t: 'code', lang: 'bash', caption: 'Auf API-Ebene (vereinfacht)', code: '# kubectl run nginx --image=nginx entspricht sinngemäß:\ncurl -X POST https://<apiserver>:6443/api/v1/namespaces/default/pods \\\n     -H "Content-Type: application/json" -d @pod.json   # (+ Authentifizierung)' },
        { t: 'callout', kind: 'source', title: 'Präzisierung zur Quelle', md: 'Der Beispiel-Pfad der Quelle ist verkürzt. Ein Pod wird per `POST /api/v1/namespaces/<namespace>/pods` angelegt. Außerdem „fragen“ Scheduler und kubelet den API-Server nicht zyklisch ab, sondern **beobachten (watch)** Änderungen.' },
        { t: 'callout', kind: 'debug', title: 'Pending-Diagnose', md: 'Pod bleibt **Pending** und ohne `nodeName`? Dann hat der Scheduler ihn noch nicht gebunden: läuft der Scheduler? (`kubectl get pods -n kube-system`) Gibt es passende Nodes? (`kubectl describe pod <name>` → Events.)' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm14-c1', kind: 'flow', concepts: ['api.flow', 'api.gateway'],
      prompt: 'Verfolge die Erstellung eines Pods. Klicke bei jedem Schritt die Komponente an, die ihn ausführt.',
      steps: [
        { text: 'Der Admin gibt `kubectl run nginx --image=nginx` ein. Wer nimmt die Anfrage entgegen, authentifiziert und validiert sie?', actor: 'api', why: 'Der kube-apiserver ist das zentrale Gateway.' },
        { text: 'Das Pod-Objekt (noch ohne Node) wird dauerhaft gespeichert. Wo?', actor: 'etcd', why: 'etcd speichert den Zustand – geschrieben vom API-Server.' },
        { text: 'Ein Pod ohne zugewiesenen Node wird bemerkt. Wer wählt einen passenden Node aus?', actor: 'sched', why: 'Der Scheduler entscheidet über die Platzierung (er startet aber nichts).' },
        { text: 'Der Node wurde gewählt und über den API-Server im Pod vermerkt. Welche Komponente auf dem Worker bemerkt „mein Node ist gemeint“ und beginnt?', actor: 'kubelet', why: 'Das kubelet des gewählten Nodes setzt den Pod um.' },
        { text: 'Das kubelet braucht das Image und startet den Container. Wer führt das aus?', actor: 'runtime', why: 'Die Container Runtime (z. B. containerd) zieht das Image und startet den Container.' },
      ],
      hint: 'Der API-Server vermittelt alles – aber jeder Schritt hat einen „Handelnden“.', explain: 'Reihenfolge: kubectl → API → etcd → Scheduler → API/etcd → kubelet → Runtime → Statusmeldung zurück über den API-Server.',
    },
    {
      id: 'm14-c2', kind: 'order', concepts: ['api.flow'],
      prompt: 'Rekonstruiere den Ablauf als Ereignisfolge (vom ersten Ereignis bis zur Statusmeldung).',
      items: ['kubectl sendet „Pod anlegen“ an den API-Server', 'API-Server authentifiziert, validiert und speichert den Pod in etcd', 'Scheduler wählt einen Node und meldet die Entscheidung an den API-Server', 'API-Server aktualisiert etcd (Pod ist Node X zugewiesen)', 'Das kubelet auf Node X startet den Container über die Runtime', 'kubelet meldet den Status an den API-Server, der etcd aktualisiert'],
      hint: 'Der Zustand wird nach jedem Schritt in etcd festgehalten.', explain: 'Jeder Schritt läuft über den API-Server; etcd hält den jeweils aktuellen Zustand.',
    },
    {
      id: 'm14-c3', kind: 'multi', concepts: ['api.gateway'],
      prompt: 'Welche Komponenten sprechen direkt mit etcd?',
      options: [
        { text: 'kube-apiserver', correct: true, why: 'Er ist das einzige Tor zum Zustandsspeicher.' },
        { text: 'kube-scheduler', correct: false, why: 'Der Scheduler nutzt die API.' },
        { text: 'kubelet', correct: false, why: 'Das kubelet meldet Status an den API-Server.' },
        { text: 'kubectl', correct: false, why: 'kubectl ist API-Client.' },
      ],
      hint: 'Genau eine Antwort ist richtig.', explain: 'Nur der API-Server greift auf etcd zu.',
    },
  ],
  quiz: [
    {
      id: 'm14-q1', kind: 'choice', concepts: ['api.flow'],
      prompt: 'Ein neuer Pod hängt in „Pending“, hat keinen `nodeName` und es gibt keine Events. Welche Komponente ist am wahrscheinlichsten gestört?',
      options: [
        { text: 'kube-proxy', why: 'kube-proxy betrifft Netzwerkregeln, nicht die Platzierung.' },
        { text: 'kube-scheduler', why: '' },
        { text: 'Die Container Runtime', why: 'Die Runtime kommt erst nach der Platzierung ins Spiel; ohne Node wird nichts gestartet.' },
      ],
      correct: 1, hint: 'Wer vergibt den nodeName?', explain: 'Ohne Scheduler bleibt der Pod ohne Node – Pending ohne Events.',
    },
    {
      id: 'm14-q2', kind: 'choice', concepts: ['api.gateway'],
      prompt: 'Warum ist es architektonisch sinnvoll, dass sich alle Komponenten ausschließlich über den API-Server unterhalten?',
      options: [
        { text: 'Weil etcd keine Netzwerkverbindungen akzeptiert.', why: 'etcd ist netzwerkfähig; es geht um Kontrolle, nicht um Machbarkeit.' },
        { text: 'Weil so Authentifizierung, Validierung und Persistenz an genau einer Stelle durchgesetzt werden.', why: '' },
        { text: 'Weil der Scheduler sonst zu langsam wäre.', why: 'Es geht nicht um Performance, sondern um Konsistenz und Kontrolle.' },
      ],
      correct: 1, hint: 'Denke an Zugriffskontrolle und einheitliche Datenhaltung.', explain: 'Ein zentrales Gateway = einheitliche Regeln und eine Quelle der Wahrheit.',
    },
    {
      id: 'm14-q3', kind: 'order', concepts: ['api.flow', 'sched.role'],
      prompt: 'Bringe die Rollen in die Reihenfolge ihres Eingreifens bei der Pod-Erstellung.',
      items: ['API-Server', 'Scheduler', 'kubelet', 'Container Runtime'],
      hint: 'Entscheidung vor Ausführung.', explain: 'API-Server nimmt an → Scheduler entscheidet → kubelet übernimmt → Runtime startet.',
    },
  ],
  reward: { xp: 120, credits: 45, item: 'API-Schlüssel (Prototyp)', lore: 'Der Scheduler war schuld – aber das weißt du erst, weil du jetzt den Ablauf lesen kannst. Du ahnst: Die Störung in NEXUS ist kein Zufall.' },
  summary: [
    'Die K8s-API ist REST; der kube-apiserver authentifiziert, validiert, liest und schreibt etcd.',
    'Pod-Erstellung: API-Server speichert → Scheduler bindet an Node → kubelet startet via Runtime → Status zurück in etcd.',
    'Scheduler, Controller und kubelet beobachten (watch) die API – etcd bleibt exklusiv hinter dem API-Server.',
  ],
}
