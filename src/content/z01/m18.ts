import type { Mission } from '../../core/types'

export const m18: Mission = {
  id: 'm-1-8', zoneId: 'z01', order: 8, title: 'kube-proxy & das virtuelle Service-Netz', sourceId: '1.8', difficulty: 2, minutes: 12,
  alert: 'KONTAKTVERLUST · Die Web-App erreicht die Datenbank nicht mehr. Die DB-Pods laufen, haben aber nach dem Neustart neue IPs. Die App hatte die alte IP fest verdrahtet.',
  briefing: 'Du musst verstehen, wie eine stabile Adresse über wechselnden Pods entsteht – und welche Komponente sie auf jedem Node real macht.',
  concepts: [{ id: 'proxy.role', title: 'kube-proxy & Service-IPs', skill: 'networking', summary: 'Pods erreichen sich über das Pod-Netz. Ein Service hat eine stabile virtuelle IP, die nicht Teil des Pod-Netzes ist: kube-proxy erzeugt auf jedem Node Regeln (z. B. iptables), die Service-Traffic an Backend-Pods weiterleiten. kubeadm betreibt ihn als DaemonSet.' }],
  theory: [
    {
      title: 'Pods wechseln, Services bleiben', level: 'basics',
      blocks: [
        { t: 'text', md: 'In einem Cluster kann **jeder Pod jeden anderen Pod erreichen** – möglich durch ein **Pod-Netzwerk**, ein internes virtuelles Netz über alle Nodes. Pod-IPs sind aber **nicht stabil**: Wird ein Pod ersetzt, ändert sich die IP.' },
        { t: 'callout', kind: 'why', title: 'Das Problem', md: 'Die Web-App darf die DB nicht über deren Pod-IP ansprechen. Lösung: ein **Service**. Er hat eine **eigene stabile IP und einen Namen** (z. B. `db`) und leitet Anfragen an den Backend-Pool (die passenden Pods) weiter.' },
        { t: 'diagram', id: 'service-proxy', caption: 'Sende ein Paket an die Service-IP und sieh, was auf dem Node passiert.' },
      ],
    },
    {
      title: 'Wer macht den Service real?', level: 'advanced',
      blocks: [
        { t: 'text', md: 'Der Service ist **nicht Teil des Pod-Netzes** – es gibt kein Gerät, das diese IP besitzt. Real wird er durch **kube-proxy**, der auf **jedem Node** läuft: Er beobachtet neue Services und erzeugt auf jedem Node die passenden **Weiterleitungsregeln**.' },
        { t: 'code', lang: 'text', caption: 'Beispiel der Quelle (sinngemäß)', code: 'Ziel Service-IP 10.96.0.12  →  umgeschrieben auf Pod-IP 10.32.0.15' },
        { t: 'callout', kind: 'internal', title: 'Intern', md: 'Ein üblicher Mechanismus sind **iptables-Regeln** (DNAT: das Ziel der Pakete wird auf eine Backend-Pod-IP umgeschrieben). Weitere Betriebsarten (z. B. IPVS) behandelt Sektor 17. kubeadm deployt kube-proxy als **DaemonSet** – so läuft auf jedem Node genau ein Pod.' },
        { t: 'code', lang: 'bash', code: 'kubectl get daemonset kube-proxy -n kube-system\nkubectl get pods -n kube-system -o wide | grep kube-proxy' },
        { t: 'callout', kind: 'best', title: 'Best Practice', md: 'Adressiere Anwendungen im Cluster immer über den **Service-Namen**, niemals über Pod-IPs.' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm18-c1', kind: 'order', concepts: ['proxy.role'],
      prompt: 'Rekonstruiere den Weg eines Pakets von der Web-App zur Datenbank über den Service `db`.',
      items: ['Web-App-Pod sendet an den Service-Namen/die Service-IP (10.96.0.12)', 'Das Paket erreicht die Netzwerkregeln des eigenen Nodes', 'Die von kube-proxy erzeugte iptables-Regel schreibt das Ziel auf eine Backend-Pod-IP um (10.32.0.15)', 'Das Pod-Netzwerk transportiert das Paket zum Node des DB-Pods', 'Der DB-Pod nimmt das Paket an'],
      hint: 'Die Umschreibung passiert, bevor das Pod-Netz das Paket transportiert.', explain: 'Service-IP → (kube-proxy-Regel, DNAT) → Pod-IP → Pod-Netz → Pod.',
    },
    {
      id: 'm18-c2', kind: 'terminal', concepts: ['proxy.role'],
      prompt: 'Prüfe, ob kube-proxy als DaemonSet im Namespace kube-system läuft.',
      accept: ['^kubectl get (daemonsets?|ds)( kube-proxy)? (-n|--namespace)[ =]kube-system$', '^kubectl (-n|--namespace)[ =]kube-system get (daemonsets?|ds)( kube-proxy)?$'],
      example: 'kubectl get daemonset -n kube-system',
      output: 'NAME         DESIRED   CURRENT   READY   UP-TO-DATE   AVAILABLE   AGE\nkube-proxy   3         3         3       3            3           2d',
      near: [{ re: 'get pods', msg: 'Pods siehst du so zwar, aber nicht den Controller-Typ. Frage gezielt nach dem DaemonSet.' }],
      hint: 'Resource-Typ: daemonset (Kurzform ds).', explain: 'DESIRED = Anzahl Nodes: ein kube-proxy-Pod pro Node.',
    },
  ],
  quiz: [
    {
      id: 'm18-q1', kind: 'choice', concepts: ['proxy.role'],
      prompt: 'Wo existiert die Service-IP 10.96.0.12 „physisch“?',
      options: [
        { text: 'Auf einer Netzwerkkarte des DB-Pods.', why: 'Der Pod hat seine eigene Pod-IP; die Service-IP gehört ihm nicht.' },
        { text: 'Nirgends als Gerät – sie ist virtuell und wird durch kube-proxy-Regeln auf jedem Node umgesetzt.', why: '' },
        { text: 'Auf dem API-Server, der alle Pakete weiterleitet.', why: 'Der API-Server ist Management-Ebene, kein Datenpfad für Service-Traffic.' },
      ],
      correct: 1, hint: 'Der Service ist nicht Teil des Pod-Netzes.', explain: 'Virtuell – real werden nur die Weiterleitungsregeln auf den Nodes.',
    },
    {
      id: 'm18-q2', kind: 'choice', concepts: ['proxy.role', 'ctrl.loop'],
      prompt: 'Ein neuer Service wird angelegt. Welche Komponente sorgt dafür, dass auf jedem Node die passenden Weiterleitungsregeln entstehen?',
      options: [{ text: 'kube-scheduler', why: 'Scheduler platziert nur Pods.' }, { text: 'kube-proxy', why: '' }, { text: 'etcd', why: 'etcd speichert nur.' }],
      correct: 1, hint: 'Sie läuft auf jedem Node.', explain: 'kube-proxy beobachtet Services und erzeugt Regeln.',
    },
    {
      id: 'm18-q3', kind: 'multi', concepts: ['proxy.role'],
      prompt: 'Welche Aussagen sind korrekt?',
      options: [
        { text: 'Pod-IPs können sich ändern; Service-IPs bleiben stabil.', correct: true, why: 'Genau dafür gibt es Services.' },
        { text: 'kube-proxy läuft mit kubeadm als DaemonSet auf jedem Node.', correct: true, why: 'Ein Pod je Node.' },
        { text: 'Anwendungen sollten Pod-IPs fest konfigurieren.', correct: false, why: 'Pod-IPs sind nicht stabil.' },
        { text: 'Ein Mechanismus von kube-proxy sind iptables-Regeln.', correct: true, why: 'Z. B. DNAT auf Backend-Pods.' },
      ],
      hint: 'Eine Aussage ist eine Anti-Best-Practice.', explain: 'Stabile Adresse = Service; Realisierung durch kube-proxy.',
    },
  ],
  reward: { xp: 120, credits: 45, item: 'Relay-Modul', lore: 'Die App erreicht die DB über den Service-Namen. Alle sieben Kernkomponenten sind verstanden. Doch im Bunker flackert plötzlich das Licht: Etwas bewegt sich im Control Plane …' },
  summary: [
    'Pod-Netz: jeder Pod erreicht jeden Pod – aber Pod-IPs wechseln. Service = stabile virtuelle IP + Name.',
    'kube-proxy (je Node, DaemonSet) erzeugt Weiterleitungsregeln (z. B. iptables/DNAT) von Service-IP auf Pod-IP.',
    'Adressiere im Cluster immer per Service-Name.',
  ],
}
