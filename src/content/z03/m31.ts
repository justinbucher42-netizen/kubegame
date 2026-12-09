import type { Mission } from '../../core/types'

export const m31: Mission = {
  id: 'm-3-1', zoneId: 'z03', order: 1, title: 'Services: Eine Adresse für flüchtige Pods', sourceId: '1.13', difficulty: 2, minutes: 18,
  alert: 'SEKTOR 03 · Relay-Distrikt: Das Frontend ruft das Backend unter 10.244.1.3 – bis der Pod neu gestartet wird. Dann gibt es die Adresse nicht mehr. Von außen kommt ohnehin niemand in den Cluster.',
  briefing: 'Pods sind kurzlebig, ihre IPs ändern sich. Ein Service gibt einer Gruppe von Pods eine stabile Adresse und verteilt Anfragen. Du lernst Selektor, Endpoints und die drei Ports eines NodePort-Service – und wie du die Aussagen der Quelle präzisierst.',
  concepts: [
    { id: 'svc.purpose', title: 'Service: stabile Adresse, Selektor, Endpoints', skill: 'networking', summary: 'Ein Service entkoppelt Clients von einzelnen Pods: Er hat eine stabile Adresse, wählt Pods per Label-Selektor aus (die Endpoints) und verteilt Verbindungen auf sie.' },
    { id: 'svc.ports', title: 'port, targetPort, nodePort', skill: 'networking', summary: '`port` = Port des Service, `targetPort` = Port im Pod (Standard: gleich `port`), `nodePort` = Port auf den Nodes (30000–32767, sonst automatisch vergeben). `ports` ist eine Liste.' },
    { id: 'svc.nodeport', title: 'NodePort: Zugriff von außen', skill: 'networking', summary: 'Ein NodePort-Service öffnet denselben Port auf **allen** Nodes (`<NodeIP>:<nodePort>`) und leitet an die Pods des Service weiter – unabhängig davon, auf welchem Node sie laufen.' },
  ],
  theory: [
    {
      title: 'Wozu Services?', level: 'basics',
      blocks: [
        { t: 'callout', kind: 'why', title: 'Das Problem', md: 'Pods bekommen bei jedem Neustart eine **neue IP**. Ein Frontend, das die IP eines Backend-Pods fest einträgt, bricht beim ersten Neustart. Außerdem sind Pod-IPs von außerhalb des Clusters nicht ohne Weiteres erreichbar. Ein **Service** löst beides: Er stellt einen **stabilen Einstiegspunkt** bereit und verbindet Anwendungsteile **lose gekoppelt** – Clients sprechen den Service an, nicht einzelne Pods.' },
        { t: 'diagram', id: 'svc-sim', caption: 'Ändere den Selektor, wähle den Typ und die Ports, entferne Pods (Klick) und sende Anfragen.' },
        { t: 'text', md: 'Welche Pods zu einem Service gehören, bestimmt sein **`selector`**: Er nennt Labels, die im Pod (genauer: in dessen Template) stehen. Alle bereiten Pods mit passenden Labels sind die **Endpoints** des Service. Kommt ein Pod hinzu oder fällt einer aus, passt Kubernetes die Endpoints automatisch an.' },
        { t: 'callout', kind: 'source', title: 'Präzisierung zur Quelle', md: 'Die Quelle nennt die Verteilung einen „Zufallsalgorithmus“ und den Service einen „eingebauten Load Balancer“. Richtig ist: Der Service verteilt **neue Verbindungen** auf seine Endpoints. **Wie** (zufällig, reihum …), hängt vom Proxy-Modus von kube-proxy ab (z. B. iptables oder IPVS). Verlasse dich nicht auf eine Reihenfolge. Es ist außerdem ein **Verbindungs**-, kein Anfrage-Balancing: Eine langlebige Verbindung bleibt bei einem Pod.' },
      ],
    },
    {
      title: 'Die drei Ports', level: 'basics',
      blocks: [
        { t: 'code', lang: 'yaml', caption: 'service-definition.yaml', code: 'apiVersion: v1\nkind: Service\nmetadata:\n  name: myapp-service\nspec:\n  type: NodePort\n  ports:\n  - targetPort: 80\n    port: 80\n    nodePort: 30008\n  selector:\n    app: myapp\n    type: front-end' },
        { t: 'compare', head: ['Feld', 'Bedeutung', 'Pflicht?'], rows: [
          ['`port`', 'Port **des Service** (an seiner Cluster-IP)', '**ja** – einziges Pflichtfeld in `ports`'],
          ['`targetPort`', 'Port **im Pod**, an den weitergeleitet wird', 'nein – Standard: Wert von `port`'],
          ['`nodePort`', 'Port **auf jedem Node** (nur NodePort/LoadBalancer)', 'nein – sonst automatisch aus 30000–32767'],
        ] },
        { t: 'text', md: '`ports` ist eine **Liste** – ein Service kann mehrere Port-Zuordnungen haben (mit mehreren Ports braucht jeder einen `name`). Zusammenspiel: `selector` wählt die Pods, `targetPort` den Port im Pod, `port` den Eingang des Service.' },
        { t: 'code', lang: 'bash', code: 'kubectl create -f service-definition.yml\nkubectl get services\ncurl http://192.168.1.2:30008' },
        { t: 'callout', kind: 'source', title: 'Präzisierung zur Quelle', md: 'Die Quelle sagt, der Service „habe im Pod eine eigene IP namens ClusterIP“. **Nein:** Die **ClusterIP gehört dem Service**, nicht einem Pod. Pods haben **Pod-IPs**. Die ClusterIP ist eine **virtuelle** Adresse: kube-proxy-Regeln auf jedem Node leiten Pakete an einen Pod weiter. Zudem sind Typen nicht gleichrangig, wie die Quelle andeutet, sondern bauen aufeinander auf (siehe Mission 3).' },
      ],
    },
    {
      title: 'NodePort in der Praxis', level: 'basics',
      blocks: [
        { t: 'text', md: 'Ein NodePort-Service öffnet **auf allen Nodes** denselben Port. Die Pods eines Service können auf verschiedenen Nodes laufen – egal, welche Node-IP du ansprichst, der Verkehr findet die Pods. Das ist ohne weitere Konfiguration so; mit `externalTrafficPolicy: Local` lässt sich das ändern (nur Pods auf dem angesprochenen Node).' },
        { t: 'diagram', id: 'kubectl-lab', variant: 'empty', caption: 'Labor: `kubectl create deployment web --image=nginx --replicas=3`, dann `kubectl expose deployment web --port=80 --type=NodePort`, `kubectl get svc`, `kubectl get endpoints`, `curl http://192.168.49.2:<nodePort>`.' },
        { t: 'callout', kind: 'best', title: 'Wann NodePort?', md: 'Gut für **Tests, minikube und einfache Setups**. In Produktion willst du meist einen vorgeschalteten Load Balancer oder Ingress statt direkter Node-Ports: Node-Ports sind knapp (Bereich 30000–32767), die Node-IPs können wechseln, und der Port-Bereich ist unhandlich für Nutzer.' },
        { t: 'callout', kind: 'pitfall', title: 'Typische Fehler', md: '(1) `selector` passt nicht zu den Pod-Labels → Service ohne Endpoints. (2) `targetPort` zeigt auf einen Port, auf dem die App nicht lauscht → Verbindung scheitert. (3) `nodePort` außerhalb 30000–32767 → API lehnt ab.' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm31-c1', kind: 'classify', concepts: ['svc.ports'],
      prompt: 'Ordne jede Aussage dem Feld zu, auf das sie zutrifft.',
      categories: ['port', 'targetPort', 'nodePort'],
      items: [
        { text: 'Port des Service selbst (an seiner Cluster-IP)', cat: 0, why: '`port` ist der Eingang des Service.' },
        { text: 'Einziges Pflichtfeld in `ports`', cat: 0, why: 'Die anderen haben Standardwerte.' },
        { text: 'Port, auf dem die Anwendung im Pod lauscht', cat: 1, why: 'Dorthin leitet der Service weiter.' },
        { text: 'Standardwert: derselbe Wert wie `port`', cat: 1, why: 'Ohne Angabe gilt `targetPort = port`.' },
        { text: 'Nur im Bereich 30000–32767 erlaubt', cat: 2, why: 'Standardbereich für NodePorts.' },
        { text: 'Wird automatisch vergeben, wenn er fehlt', cat: 2, why: 'Kubernetes wählt einen freien Port.' },
      ],
      hint: 'Von außen nach innen: Node → Service → Pod.',
      explain: 'Eingang auf dem Node = `nodePort`, Eingang des Service = `port`, Ziel im Pod = `targetPort`.',
    },
    {
      id: 'm31-c2', kind: 'yaml', concepts: ['svc.ports', 'svc.nodeport', 'svc.purpose'],
      prompt: 'Dieser NodePort-Service lässt sich nicht anlegen oder trifft keine Pods. Finde die drei Fehler (Pods tragen `app: myapp` und lauschen auf 8080).',
      code: 'apiVersion: v1\nkind: Service\nmetadata:\n  name: myapp-service\nspec:\n  type: NodePort\n  ports:\n  - targetPort: 80\n    port: 80\n    nodePort: 8080\n  selector:\n    app: my-app',
      bugs: [
        { line: 8, why: 'Die Anwendung lauscht im Pod auf **8080**; dorthin muss weitergeleitet werden.', fixes: ['  - targetPort: 80', '  - targetPort: 8080', '  - targetPort: 30008'], fix: 1 },
        { line: 10, why: 'NodePorts liegen im Bereich 30000–32767; 8080 wird abgelehnt.', fixes: ['    nodePort: 8080', '    nodePort: 30080', '    nodePort: 80'], fix: 1 },
        { line: 12, why: 'Der Selektor muss exakt dem Pod-Label `app: myapp` entsprechen – sonst gibt es keine Endpoints.', fixes: ['    app: my-app', '    app: myapp', '    name: myapp'], fix: 1 },
      ],
      hint: 'Prüfe: Zielport im Pod, erlaubter Bereich des NodePorts, Schreibweise des Labels.',
      explain: 'targetPort = Port der App, nodePort in 30000–32767, selector = Pod-Labels. Sonst scheitert die Anlage oder der Service bleibt ohne Endpoints.',
    },
    {
      id: 'm31-c3', kind: 'lab', concepts: ['svc.nodeport', 'svc.purpose'],
      prompt: 'Das Deployment `web` (nginx, 3 Replikas) läuft. Mach es von außen erreichbar: Lege einen **NodePort-Service** `web` auf Port 80 an (`kubectl expose …`), und rufe ihn per `curl http://192.168.49.2:<nodePort>` auf. Den vergebenen NodePort zeigt `kubectl get svc`.',
      seed: { deployments: [{ name: 'web', image: 'nginx', replicas: 3 }] },
      goals: [
        { text: 'Service `web` vom Typ NodePort auf Port 80 existiert', goal: { t: 'svc', name: 'web', type: 'NodePort', port: 80 } },
        { text: 'Der Service hat 3 Endpoints', goal: { t: 'endpoints', svc: 'web', n: 3 } },
        { text: 'Ein `curl` über die Node-IP war erfolgreich', goal: { t: 'curlOk', host: '192.168.49.2' } },
      ],
      solution: ['kubectl expose deployment web --port=80 --type=NodePort', 'kubectl get svc', 'curl http://192.168.49.2:30008'],
      hint: '`kubectl expose deployment NAME --port=… --type=NodePort`. Mit `kubectl get svc` siehst du in der Spalte PORT(S) `80:<nodePort>/TCP`.',
      explain: '`expose` erzeugt einen Service, dessen Selektor die Labels des Deployments übernimmt. Über die Node-IP und den NodePort erreichst du die Pods – egal, auf welchem Node sie laufen.',
    },
    {
      id: 'm31-c4', kind: 'order', concepts: ['svc.nodeport', 'svc.ports'],
      prompt: 'Verfolge eine Anfrage von außen. Bringe die Stationen in die richtige Reihenfolge.',
      items: ['Client sendet an `<Node-IP>:30008`', 'kube-proxy-Regeln auf dem Node erfassen den NodePort', 'Weiterleitung an den Service (Port 80)', 'Auswahl eines Endpoints (Pod-IP) unter den Pods mit passenden Labels', 'Paket erreicht den Pod auf `targetPort` 80'],
      hint: 'Außen nach innen: Node → Service → Endpoint → Pod.',
      explain: 'NodePort → Service-Port → Endpoint-Auswahl → Pod-Port. Die Regeln pflegt kube-proxy auf jedem Node.',
    },
    {
      id: 'm31-c5', kind: 'terminal', concepts: ['svc.purpose'],
      prompt: 'Zeige die Endpoints des Service `myapp-service` an, um zu prüfen, welche Pod-IPs er aktuell bedient.',
      accept: ['^kubectl get (endpoints?|ep) myapp-service$', '^kubectl describe (service|svc) myapp-service$'],
      example: 'kubectl get endpoints myapp-service',
      output: 'NAME            ENDPOINTS                                   AGE\nmyapp-service   10.244.1.3:80,10.244.2.4:80,10.244.1.5:80   3m',
      near: [{ re: '^kubectl get (service|svc)', msg: 'Das zeigt den Service, nicht seine Endpoints (Pod-IPs). Gefragt ist die Liste der Backends.' }],
      hint: '„Endpoints“ ist eine eigene Ressource; `describe service` zeigt sie auch.',
      explain: '`kubectl get endpoints NAME` (oder `describe service NAME`) zeigt, welche Pods der Service aktuell bedient. Ist die Liste leer, passt der Selektor nicht.',
    },
  ],
  quiz: [
    {
      id: 'm31-q1', kind: 'choice', concepts: ['svc.purpose'],
      prompt: 'Warum greifen Clients im Cluster besser über einen Service als direkt über Pod-IPs zu?',
      options: [
        { text: 'Pod-IPs ändern sich bei Neustarts; der Service bleibt stabil und passt seine Endpoints automatisch an.', why: '' },
        { text: 'Pod-IPs sind verboten.', why: 'Pod-IPs funktionieren, sind aber nicht dauerhaft.' },
        { text: 'Services sind schneller als direkte Verbindungen.', why: 'Es geht um Stabilität, nicht um Geschwindigkeit.' },
        { text: 'Nur Services können Container starten.', why: 'Services starten nichts.' },
      ],
      correct: 0, hint: 'Was passiert mit der IP eines neu gestarteten Pods?', explain: 'Entkopplung von der kurzlebigen Pod-IP ist der Kern von Services.',
    },
    {
      id: 'm31-q2', kind: 'multi', concepts: ['svc.ports', 'svc.nodeport'],
      prompt: 'Welche Aussagen sind korrekt?',
      options: [
        { text: 'Fehlt `targetPort`, wird der Wert von `port` verwendet.', correct: true, why: 'Standardverhalten.' },
        { text: 'Ein NodePort-Service öffnet den Port auf allen Nodes des Clusters.', correct: true, why: 'Unabhängig davon, wo die Pods laufen.' },
        { text: 'Die ClusterIP ist eine IP-Adresse eines Pods.', correct: false, why: 'Sie gehört dem Service und ist virtuell.' },
        { text: '`ports` ist eine Liste, ein Service kann mehrere Ports abbilden.', correct: true, why: 'Bei mehreren Einträgen braucht jeder einen `name`.' },
      ],
      hint: 'Eine Aussage verwechselt Service und Pod.',
      explain: 'ClusterIP = Service-Adresse; Pods haben Pod-IPs.',
    },
    {
      id: 'm31-q3', kind: 'fill', concepts: ['svc.purpose', 'svc.ports'],
      prompt: 'Verbinde Service und Pods.',
      template: 'Der Service findet seine Pods über den {0}. Die passenden Pods heißen {1}. Der Port, an den im Pod weitergeleitet wird, heißt {2}.',
      blanks: [
        { options: ['selector', 'nodePort', 'namespace'], correct: 0, why: 'Der Selektor nennt Labels, die Pods tragen müssen.' },
        { options: ['Endpoints', 'Replicas', 'Nodes'], correct: 0, why: 'Endpoints sind die aktuell passenden, bereiten Pods.' },
        { options: ['targetPort', 'port', 'containerName'], correct: 0, why: '`targetPort` = Port im Pod.' },
      ],
      hint: 'Auswahl · Ergebnis der Auswahl · Port im Pod.',
      explain: 'selector → Endpoints → targetPort.',
    },
  ],
  reward: { xp: 120, credits: 40, item: 'Relay-Antenne', lore: 'Die Antenne richtet sich aus: Eine feste Adresse im Relay-Distrikt – egal, wie oft die Pods dahinter wechseln. Aber alle Geräte im Distrikt sprechen noch über Nodes. Im Inneren fehlt eine Adresse, die niemand von außen sieht.' },
  summary: [
    'Service = stabile Adresse + Selektor → Endpoints; Verteilung auf Endpoints ist implementierungsabhängig.',
    '`port` (Service), `targetPort` (Pod, Standard = port), `nodePort` (Node, 30000–32767).',
    'NodePort öffnet den Port auf allen Nodes. Die ClusterIP gehört dem Service, nicht dem Pod.',
  ],
}
