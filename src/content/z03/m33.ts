import type { Mission } from '../../core/types'

export const m33: Mission = {
  id: 'm-3-3', zoneId: 'z03', order: 3, title: 'LoadBalancer: Das Tor zur Außenwelt', sourceId: '1.15', difficulty: 3, minutes: 15,
  alert: 'RELAY-DISTRIKT · Die Abstimmungs-App (vote) und die Ergebnis-App (result) laufen auf vier Nodes. Nutzer sollen sie unter einer einzigen Adresse erreichen – nicht mit vier Node-IPs und Port 30008.',
  briefing: 'Der LoadBalancer-Typ verbindet den Cluster mit dem Load Balancer eines Cloud-Anbieters und liefert eine externe Adresse. Du lernst, wie die Servicetypen aufeinander aufbauen, wann welcher passt – und was ein LoadBalancer nicht leistet.',
  concepts: [
    { id: 'svc.lb', title: 'LoadBalancer-Service', skill: 'networking', summary: 'Typ `LoadBalancer` fordert beim Cloud-Anbieter einen externen Load Balancer an, der Traffic auf die Nodes (NodePort) und weiter zu den Pods leitet. Er liefert eine externe Adresse (IP/Hostname), kein DNS-Namen-Management. Ohne Cloud-Integration bleibt `EXTERNAL-IP` auf `<pending>`.' },
    { id: 'svc.choose', title: 'Den passenden Servicetyp wählen', skill: 'networking', summary: 'ClusterIP: intern. NodePort: Tests/einfacher externer Zugriff. LoadBalancer: externer Zugriff mit Cloud-LB. Die Typen bauen aufeinander auf: LoadBalancer ⊃ NodePort ⊃ ClusterIP.' },
  ],
  theory: [
    {
      title: 'Von NodePort zum LoadBalancer', level: 'basics',
      blocks: [
        { t: 'callout', kind: 'why', title: 'Das Problem', md: 'Mit **NodePort** kann jeder Client `NodeIP:nodePort` ansprechen. Bei zwei Apps auf vier Nodes sind das **acht Adress-Kombinationen** (4 Nodes × 2 Apps, jeweils mit eigenem Port) – für Nutzer unbrauchbar, und fällt ein Node aus, funktioniert dessen Adresse nicht mehr. Nutzer brauchen **eine** stabile Adresse pro Anwendung. Dafür davor ein **Load Balancer**, der auf alle Nodes verteilt.' },
        { t: 'text', md: 'Setzt du `type: LoadBalancer`, bittet Kubernetes den **Cloud Controller** des Providers, einen externen Load Balancer anzulegen (z. B. einen AWS Network Load Balancer). Dieser verteilt den Traffic auf die **NodePorts** der Nodes; von dort geht es wie gewohnt über den Service zu den Pods. Du schreibst nur den Typ in die `spec`.' },
        { t: 'code', lang: 'yaml', code: 'apiVersion: v1\nkind: Service\nmetadata:\n  name: vote-service\nspec:\n  type: LoadBalancer\n  ports:\n  - port: 80\n    targetPort: 80\n  selector:\n    app: vote' },
        { t: 'diagram', id: 'svc-sim', caption: 'Wechsle zwischen den Typen: Jeder Typ fügt einen Einstiegspunkt hinzu.' },
        { t: 'callout', kind: 'internal', title: 'Die Typen bauen aufeinander auf', md: '**LoadBalancer** enthält einen **NodePort**, und der wiederum eine **ClusterIP**. Ein LoadBalancer-Service hat also immer auch eine ClusterIP und einen NodePort. Der externe Load Balancer ist nur ein zusätzliches Vorderende.' },
      ],
    },
    {
      title: 'Was der LoadBalancer nicht kann', level: 'advanced',
      blocks: [
        { t: 'callout', kind: 'source', title: 'Präzisierung zur Quelle', md: 'Die Quelle sagt, man wähle LoadBalancer, weil Nutzer „einen benutzerfreundlichen Domainnamen“ statt IP-Adressen wollten, und mit dem Typ sei es erledigt. **Der Service liefert eine externe IP bzw. einen Hostnamen des Load Balancers – keinen Domainnamen wie `example-vote.com`.** Den Namen stellst du über **DNS-Einträge** her, die auf die Adresse des Load Balancers zeigen (manuell oder per Tool). Außerdem: Ohne **Cloud-Integration** (z. B. bare metal) bleibt `EXTERNAL-IP` auf `<pending>`; dort setzt man oft zusätzliche Komponenten wie MetalLB ein. In minikube simuliert `minikube tunnel` die Cloud.' },
        { t: 'callout', kind: 'pitfall', title: 'Kosten und Skalierung', md: 'Jeder LoadBalancer-Service legt in der Cloud **einen eigenen Load Balancer** an – das kostet Geld und Adressen. Für viele HTTP-Anwendungen verwendet man stattdessen **einen** Einstiegspunkt mit hostname- oder pfadbasiertem Routing: **Ingress** bzw. die **Gateway API** (Sektor 17).' },
        { t: 'code', lang: 'bash', caption: 'In minikube', code: 'kubectl expose deployment vote --port=80 --type=LoadBalancer\nkubectl get svc          # EXTERNAL-IP: <pending>\nminikube tunnel          # in einem zweiten Terminal\nkubectl get svc          # EXTERNAL-IP ist gesetzt' },
      ],
    },
    {
      title: 'Welcher Typ wann?', level: 'basics',
      blocks: [
        { t: 'compare', head: ['Typ', 'Erreichbar von', 'Typischer Einsatz'], rows: [
          ['ClusterIP', 'nur im Cluster', 'Interne Dienste: Backend, Redis, Datenbank'],
          ['NodePort', 'Cluster + `NodeIP:nodePort`', 'Tests, minikube, Basis für andere Mechanismen'],
          ['LoadBalancer', 'Cluster + Nodes + externe LB-Adresse', 'Produktion in der Cloud: eine stabile öffentliche Adresse'],
        ] },
        { t: 'callout', kind: 'best', title: 'Prinzip der geringsten Reichweite', md: 'Exponiere nur, was exponiert werden muss. Datenbanken gehören hinter **ClusterIP**. Ein LoadBalancer vor einer Datenbank ist fast immer ein Sicherheitsrisiko.' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm33-c1', kind: 'classify', concepts: ['svc.choose', 'svc.lb'],
      prompt: 'Ordne jede Aussage dem Servicetyp zu, auf den sie am besten passt.',
      categories: ['ClusterIP', 'NodePort', 'LoadBalancer'],
      items: [
        { text: 'Nur innerhalb des Clusters erreichbar', cat: 0, why: 'Virtuelle IP im Cluster.' },
        { text: 'Ideal für Backend → Datenbank', cat: 0, why: 'Interner Dienst, keine externe Exponierung.' },
        { text: 'Öffnet einen Port zwischen 30000 und 32767 auf allen Nodes', cat: 1, why: 'Genau das ist der NodePort.' },
        { text: 'Praktisch für Tests und minikube', cat: 1, why: 'Kein Cloud-Load-Balancer nötig.' },
        { text: 'Fordert einen Load Balancer beim Cloud-Anbieter an', cat: 2, why: 'Integration über den Cloud Controller.' },
        { text: 'Liefert eine externe IP/einen Hostnamen für Nutzer', cat: 2, why: 'Das ist die externe Adresse des Load Balancers.' },
      ],
      hint: 'Intern · Test/Node · Cloud.',
      explain: 'ClusterIP = intern, NodePort = Port auf Nodes, LoadBalancer = externer Cloud-LB davor.',
    },
    {
      id: 'm33-c2', kind: 'lab', concepts: ['svc.lb'],
      prompt: 'Mache das Deployment `vote` (nginx, 2 Replikas) unter einer externen Adresse erreichbar: Service vom Typ **LoadBalancer** auf Port 80. Beobachte `kubectl get svc` (zuerst `<pending>`), starte dann `minikube tunnel` und prüfe erneut.',
      seed: { deployments: [{ name: 'vote', image: 'nginx', replicas: 2 }] },
      goals: [
        { text: 'Service `vote` (LoadBalancer, Port 80) existiert', goal: { t: 'svc', name: 'vote', type: 'LoadBalancer', port: 80 } },
        { text: '`minikube tunnel` wurde gestartet', goal: { t: 'ran', re: '^minikube tunnel' } },
        { text: 'Danach hast du `kubectl get svc` erneut ausgeführt', goal: { t: 'ran', re: '^kubectl get (svc|services?)$' } },
      ],
      solution: ['kubectl expose deployment vote --port=80 --type=LoadBalancer', 'kubectl get svc', 'minikube tunnel', 'kubectl get svc'],
      hint: '`kubectl expose deployment vote --port=80 --type=LoadBalancer`',
      explain: 'Ohne Cloud-Anbieter bleibt EXTERNAL-IP `<pending>`. `minikube tunnel` simuliert den Cloud-LB – danach bekommt der Service eine externe Adresse.',
    },
    {
      id: 'm33-c3', kind: 'order', concepts: ['svc.lb', 'svc.nodeport', 'svc.clusterip'],
      prompt: 'Verfolge eine Nutzeranfrage durch einen LoadBalancer-Service. Bringe die Stationen in Reihenfolge.',
      items: ['Nutzer ruft den Namen auf; DNS (vom Betreiber gepflegt) liefert die Adresse des Load Balancers', 'Der Cloud-Load-Balancer wählt einen Node', 'Der NodePort des Services nimmt die Verbindung an', 'Der Service (ClusterIP-Regeln) wählt einen Endpoint', 'Der Pod beantwortet die Anfrage'],
      hint: 'DNS → LB → Node → Service → Pod.',
      explain: 'Der LoadBalancer sitzt vor dem NodePort, der wiederum vor dem ClusterIP-Mechanismus. Den DNS-Namen musst du selbst bereitstellen.',
    },
    {
      id: 'm33-c4', kind: 'yaml', concepts: ['svc.lb', 'svc.choose'],
      prompt: 'Dieses Manifest für einen LoadBalancer-Service wird abgelehnt. Finde die zwei Fehler.',
      code: 'apiVersion: apps/v1\nkind: Service\nmetadata:\n  name: vote-service\nspec:\n  type: Loadbalancer\n  ports:\n  - port: 80\n    targetPort: 80\n  selector:\n    app: vote',
      bugs: [
        { line: 1, why: 'Services gehören zur Core-API-Gruppe: `apiVersion: v1`. `apps/v1` ist für Deployments & Co.', fixes: ['apiVersion: apps/v1', 'apiVersion: v1', 'apiVersion: service/v1'], fix: 1 },
        { line: 6, why: 'Der Wert heißt exakt `LoadBalancer` (Groß-/Kleinschreibung).', fixes: ['  type: Loadbalancer', '  type: LoadBalancer', '  type: load-balancer'], fix: 1 },
      ],
      hint: 'Eine Zeile betrifft die API-Gruppe, die andere die Schreibweise.',
      explain: 'Service → `v1`; Typen sind case-sensitiv: `ClusterIP`, `NodePort`, `LoadBalancer`.',
    },
    {
      id: 'm33-c5', kind: 'terminal', concepts: ['svc.lb'],
      prompt: 'Lege für das Deployment `vote-app` einen Service vom Typ LoadBalancer auf Port 80 an.',
      accept: ['^kubectl expose deployment vote-app --port[= ]80 --type[= ]LoadBalancer$', '^kubectl expose deployment vote-app --type[= ]LoadBalancer --port[= ]80$'],
      example: 'kubectl expose deployment vote-app --port=80 --type=LoadBalancer',
      output: 'service/vote-app exposed',
      near: [{ re: '--type[= ]NodePort', msg: 'NodePort öffnet nur Node-Ports. Gefragt ist ein externer Load Balancer: `LoadBalancer`.' }, { re: '^kubectl expose deployment vote-app --port[= ]80$', msg: 'Ohne `--type` entsteht ein ClusterIP-Service (nur intern).' }],
      hint: '`--type=LoadBalancer`.',
      explain: '`expose` erzeugt den Service samt passendem Selektor; `--type=LoadBalancer` fordert den externen Load Balancer an.',
    },
    {
      id: 'm33-c6', kind: 'classify', concepts: ['svc.choose'],
      prompt: 'Welcher Servicetyp passt für das Szenario am besten?',
      categories: ['ClusterIP', 'NodePort', 'LoadBalancer'],
      items: [
        { text: 'MySQL-Datenbank, die nur das Backend nutzt', cat: 0, why: 'Intern, nicht exponieren.' },
        { text: 'Redis-Cache für das Backend', cat: 0, why: 'Interner Dienst.' },
        { text: 'Schneller Zugriffstest im lokalen minikube ohne Cloud', cat: 1, why: 'NodePort genügt ohne Cloud-LB.' },
        { text: 'Öffentlicher Webshop auf einem Managed-Kubernetes-Cluster in der Cloud', cat: 2, why: 'Stabile externe Adresse durch Cloud-LB.' },
      ],
      hint: 'Wer muss zugreifen, und woher?',
      explain: 'Intern → ClusterIP; Test ohne Cloud → NodePort; öffentlich in der Cloud → LoadBalancer.',
    },
  ],
  quiz: [
    {
      id: 'm33-q1', kind: 'multi', concepts: ['svc.lb', 'svc.nodeport'],
      prompt: 'Welche Aussagen über `type: LoadBalancer` sind korrekt?',
      options: [
        { text: 'Der Service enthält zusätzlich einen NodePort und eine ClusterIP.', correct: true, why: 'Die Typen bauen aufeinander auf.' },
        { text: 'Der Cloud-Load-Balancer wird vom Cloud-Provider (über den Cloud Controller) angelegt.', correct: true, why: 'Voraussetzung ist die Cloud-Integration.' },
        { text: 'Der Service erzeugt automatisch einen DNS-Namen wie `example-vote.com`.', correct: false, why: 'Domainnamen stellst du über DNS-Einträge bereit; der Service liefert IP/Hostname des LB.' },
        { text: 'Auf bare metal ohne Zusatzkomponenten bleibt `EXTERNAL-IP` auf `<pending>`.', correct: true, why: 'Es gibt keinen Provider, der den LB anlegt.' },
      ],
      hint: 'Eine Aussage verwechselt LB-Adresse und Domainnamen.',
      explain: 'LoadBalancer = NodePort + externer LB; DNS ist separat.',
    },
    {
      id: 'm33-q2', kind: 'choice', concepts: ['svc.lb', 'svc.choose'],
      prompt: 'Du betreibst 20 HTTP-Anwendungen. Jede bekommt einen LoadBalancer-Service. Was ist die wichtigste Konsequenz?',
      options: [
        { text: '20 Cloud-Load-Balancer mit entsprechenden Kosten und Adressen – dafür bietet sich Ingress/Gateway API als gemeinsamer Einstieg an.', why: '' },
        { text: 'Kubernetes fasst sie automatisch zu einem Load Balancer zusammen.', why: 'Jeder Service legt einen eigenen an.' },
        { text: 'Die Pods laufen dadurch auf dem Control Plane.', why: 'Hat mit Services nichts zu tun.' },
        { text: 'Es entsteht kein Mehraufwand.', why: 'Jeder Load Balancer kostet.' },
      ],
      correct: 0, hint: 'Ein Service = ein Cloud-LB.', explain: 'Für viele HTTP-Dienste nutzt man einen gemeinsamen Einstieg mit Host-/Pfad-Routing (Ingress, Gateway API).',
    },
    {
      id: 'm33-q3', kind: 'fill', concepts: ['svc.choose'],
      prompt: 'Vervollständige.',
      template: 'LoadBalancer baut auf {0} auf, und dieser auf {1}. Eine Datenbank nur für das Backend gehört hinter {2}.',
      blanks: [
        { options: ['NodePort', 'ExternalName', 'Ingress'], correct: 0, why: 'LoadBalancer ⊃ NodePort.' },
        { options: ['ClusterIP', 'LoadBalancer', 'Namespace'], correct: 0, why: 'NodePort ⊃ ClusterIP.' },
        { options: ['ClusterIP', 'NodePort', 'LoadBalancer'], correct: 0, why: 'Interne Dienste bleiben intern.' },
      ],
      hint: 'Von außen nach innen.',
      explain: 'LoadBalancer ⊃ NodePort ⊃ ClusterIP; interne Dienste → ClusterIP.',
    },
  ],
  reward: { xp: 120, credits: 40, item: 'Gateway-Token', lore: 'Ein Gateway öffnet sich über dem Distrikt: eine einzige Adresse für alle Nutzer. Doch plötzlich tauchen im Distrikt Dienste mit denselben Namen auf – „db“, „api“ – aus ganz verschiedenen Sektionen. Es fehlt Ordnung: Namensräume.' },
  summary: [
    'LoadBalancer = NodePort + externer Cloud-Load-Balancer (Cloud Controller). Liefert IP/Hostname, keinen Domainnamen.',
    'Ohne Cloud-Integration `<pending>`; minikube: `minikube tunnel`.',
    'Intern → ClusterIP, Test → NodePort, öffentlich in der Cloud → LoadBalancer; viele HTTP-Apps besser über Ingress/Gateway API.',
  ],
}
