import type { Mission } from '../../core/types'
import { NODES, OBJ } from './shared'

const CTRL = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: nginx-ingress-controller
spec:
  replicas: 1
  selector:
    matchLabels:
      name: nginx-ingress
  template:
    metadata:
      labels:
        name: nginx-ingress
    spec:
      containers:
        - name: nginx-ingress-controller
          image: quay.io/kubernetes-ingress-controller/nginx-ingress-controller:0.21.0
          args:
            - /nginx-ingress-controller
            - --configmap=$(POD_NAMESPACE)/nginx-configuration
          env:
            - name: POD_NAME
              valueFrom:
                fieldRef:
                  fieldPath: metadata.name
            - name: POD_NAMESPACE
              valueFrom:
                fieldRef:
                  fieldPath: metadata.namespace
          ports:
            - name: http
              containerPort: 80
            - name: https
              containerPort: 443
`
const CTRL_SVC = `apiVersion: v1
kind: Service
metadata:
  name: nginx-ingress
spec:
  type: NodePort
  ports:
    - port: 80
      targetPort: 80
      nodePort: 30080
      protocol: TCP
      name: http
  selector:
    name: nginx-ingress
`
const ING_PATHS = (extra = '') => `apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: shop
spec:
${extra}  rules:
  - host: myonlinestore.com
    http:
      paths:
      - path: /wear
        pathType: Prefix
        backend:
          service:
            name: wear-service
            port:
              number: 80
      - path: /watch
        pathType: Prefix
        backend:
          service:
            name: watch-service
            port:
              number: 80
`
const ING_HOSTS = `apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: host-shop
spec:
  rules:
  - host: wear.myonlinestore.com
    http:
      paths:
      - path: /
        pathType: Prefix
        backend:
          service:
            name: wear-service
            port:
              number: 80
  - host: watch.myonlinestore.com
    http:
      paths:
      - path: /
        pathType: Prefix
        backend:
          service:
            name: watch-service
            port:
              number: 80
`
const DEFB = '  defaultBackend:\n    service:\n      name: default-backend-service\n      port:\n        number: 80\n'
const APPS = [{ name: 'wear', image: 'nginx', replicas: 2, labels: { app: 'wear' } }, { name: 'watch', image: 'nginx', replicas: 1, labels: { app: 'watch' } }]
const SVC_WEAR = { name: 'wear-service', port: 80, selector: { app: 'wear' } }
const SVC_WATCH = { name: 'watch-service', port: 80, selector: { app: 'watch' } }
const CTRL_DEP = { name: 'nginx-ingress-controller', image: 'nginx-ingress-controller', replicas: 1, labels: { name: 'nginx-ingress' } }
const CTRL_SVC_SEED = { name: 'nginx-ingress', type: 'NodePort' as const, port: 80, nodePort: 30080, selector: { name: 'nginx-ingress' } }
const NODE_IP = '192.168.49.3'
const F = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, /^kind: Deployment$/m.test(v) ? { text: v, kind: 'Deployment' as const } : OBJ(v)]))

export const m175: Mission = {
  id: 'm-17-5', zoneId: 'z17', order: 5, title: 'Ingress: ein Eingang für viele Dienste', sourceId: '8.15', difficulty: 3, minutes: 60,
  alert: 'MESH-KERN · Jeder neue Dienst braucht einen eigenen Load Balancer – und die Cloud-Rechnung wächst. Ein einziger Eingang mit Wegweisern wäre besser.',
  briefing: '**Ingress** ist ein Layer-7-Router im Cluster: **eine** externe Adresse, Regeln nach **Pfad** oder **Hostname**, zentral TLS. Die Regeln (Ingress-Ressourcen) allein tun nichts – ein **Ingress-Controller** (z. B. NGINX) liest sie und setzt sie um. Kubernetes bringt keinen mit.',
  concepts: [
    { id: 'ing.why', title: 'Warum Ingress?', skill: 'networking', summary: 'NodePort braucht Port-Nummern, `LoadBalancer` pro Dienst **kostet** und braucht je Dienst Proxy-Regeln. **Ingress** bündelt das: eine URL, Routing nach Pfad/Host, zentrale TLS-Terminierung – ein Kubernetes-natives **Layer-7-Load-Balancing**.' },
    { id: 'ing.ctrl', title: 'Ingress-Controller', skill: 'networking', summary: 'Kein Controller ist vorinstalliert (NGINX, HAProxy, Traefik, Contour, Istio, Cloud-Controller …). Er läuft als Deployment, braucht ConfigMap, **ServiceAccount/RBAC** und einen **Service (NodePort/LoadBalancer)**, über den er von außen erreichbar ist.' },
    { id: 'ing.paths', title: 'Pfadbasiertes Routing', skill: 'networking', summary: '`host: myonlinestore.com` mit mehreren `paths` (`/wear`, `/watch`), jeweils `pathType` (**Prefix**/Exact) und `backend.service` (`name` + `port.number`). Ein Host, mehrere Anwendungen.' },
    { id: 'ing.hosts', title: 'Hostbasiertes Routing', skill: 'networking', summary: 'Mehrere `rules` mit je eigenem `host` (`wear.…`, `watch.…`), Pfad `/`. Jede Anwendung hat ihre eigene Subdomain als Eingang.' },
    { id: 'ing.default', title: 'Default-Backend', skill: 'networking', summary: '`defaultBackend` fängt Anfragen ab, die keine Regel treffen (eigene Fehlerseite, 404). Ohne Treffer und ohne Default-Backend antwortet der Controller selbst mit 404.' },
  ],
  theory: [
    {
      title: 'Vom NodePort zum Ingress', level: 'basics',
      blocks: [
        { t: 'text', md: 'Ein Online-Shop `myonlinestore.com`: Die App als Deployment, MySQL dahinter als `ClusterIP`-Service (`mysql-service`), nach außen ein **NodePort** (z. B. 38080). Skalieren geht per Replikate, der Service verteilt die Last. Kunden sollen aber **keine IPs und Ports** eintippen:' },
        { t: 'steps', steps: [
          { title: '1 · DNS auf die Node-IPs', md: 'Der Name zeigt auf die Nodes – aber `:38080` bleibt.' },
          { title: '2 · Proxy davor', md: 'Ein zusätzlicher Proxy leitet Port 80 → 38080.' },
          { title: '3 · Cloud: Service vom Typ `LoadBalancer`', md: 'Kubernetes erzeugt einen Cloud-LB (nutzt intern weiter NodePort).' },
          { title: '4 · Zweite Anwendung (`/watch`)', md: 'Noch ein LoadBalancer + noch ein Proxy, der nach URL entscheidet – mit jeder App neue Kosten, Regeln und TLS-Konfiguration.' },
          { title: '5 · Ingress', md: 'Ein Eingang, Regeln im Cluster, TLS an einer Stelle.' },
        ] },
        { t: 'callout', kind: 'best', title: 'Ingress braucht Zugang von außen', md: 'Auch der Ingress-Controller selbst muss erreichbar sein: über einen **NodePort-Service** oder einen **LoadBalancer**. Der Ingress ersetzt nicht den Service-Typ – er bündelt mehrere Dienste hinter **einem**.' },
        { t: 'diagram', id: 'ingress-route', caption: 'Eine Anfrage an den Controller: Pfad und Host wählen, Service und Default-Backend ein-/ausschalten – das Ergebnis ruft der Simulator wirklich ab.' },
      ],
    },
    {
      title: 'Den NGINX-Controller bereitstellen', level: 'advanced',
      blocks: [
        { t: 'text', md: 'Der Controller besteht aus vier Teilen: **Deployment** (Pod mit Controller, Ports 80/443), **ConfigMap** (Einstellungen wie SSL-Protokolle, Log-Pfad – anfangs leer), **Service** (NodePort), **ServiceAccount** (+ Rollen).' },
        { t: 'code', lang: 'yaml', code: 'apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: nginx-ingress-controller\nspec:\n  replicas: 1\n  selector:\n    matchLabels:\n      name: nginx-ingress\n  template:\n    metadata:\n      labels:\n        name: nginx-ingress\n    spec:\n      containers:\n        - name: nginx-ingress-controller\n          image: quay.io/kubernetes-ingress-controller/nginx-ingress-controller:0.21.0\n          args:\n            - /nginx-ingress-controller\n            - --configmap=$(POD_NAMESPACE)/nginx-configuration\n          ports:\n            - { name: http, containerPort: 80 }\n            - { name: https, containerPort: 443 }' },
        { t: 'code', lang: 'yaml', code: 'apiVersion: v1\nkind: Service\nmetadata:\n  name: nginx-ingress\nspec:\n  type: NodePort\n  ports:\n    - port: 80\n      targetPort: 80\n      nodePort: 30080\n      name: http\n  selector:\n    name: nginx-ingress' },
        { t: 'callout', kind: 'source', title: 'Lücken und Altlasten in der Quelle', md: '**1)** Der **ServiceAccount** wird angelegt, aber im Deployment **nie referenziert** (`serviceAccountName` fehlt) – ohne Rechte (Role/ClusterRole-Bindings) kann der Controller Ingress-Objekte nicht lesen. **2)** Das Image `quay.io/kubernetes-ingress-controller/nginx-ingress-controller:0.21.0` ist **sehr alt**; das heutige Image liegt unter `registry.k8s.io/ingress-nginx/controller`. **3)** Der NodePort-Service der Quelle listet **zwei** Ports (80, 443) ohne feste `nodePort`; der Simulator bildet je Service **einen** Port ab, daher hier `nodePort: 30080` und nur Port 80. **4)** Neuere Cluster erwarten oft `ingressClassName` (oder eine Standard-IngressClass); sonst ignoriert der Controller die Ressource. **5)** **Unsicher / bitte prüfen:** Nach meinem Kenntnisstand wird das Projekt *ingress-nginx* nicht mehr lange gepflegt; die Kubernetes-Community empfiehlt für Neues die **Gateway API**. Die Ingress-API selbst ist stabil, aber „eingefroren“ (keine neuen Funktionen).' },
      ],
    },
    {
      title: 'Regeln: Pfad, Host, Default', level: 'production',
      blocks: [
        { t: 'code', lang: 'yaml', code: 'apiVersion: networking.k8s.io/v1\nkind: Ingress\nmetadata:\n  name: shop\nspec:\n  rules:\n  - host: myonlinestore.com\n    http:\n      paths:\n      - path: /wear\n        pathType: Prefix\n        backend:\n          service:\n            name: wear-service\n            port:\n              number: 80\n      - path: /watch\n        pathType: Prefix\n        backend:\n          service:\n            name: watch-service\n            port:\n              number: 80' },
        { t: 'compare', head: ['Variante', 'Regel', 'Beispiel'], rows: [['Pfadbasiert', 'ein `host`, mehrere `paths`', '`myonlinestore.com/wear`, `/watch`'], ['Hostbasiert', 'mehrere `rules` mit je einem `host`, Pfad `/`', '`wear.myonlinestore.com`, `watch.myonlinestore.com`'], ['Default-Backend', '`spec.defaultBackend`', 'für alles, was keine Regel trifft']] },
        { t: 'code', lang: 'bash', code: 'kubectl apply -f ingress.yaml\nkubectl get ingress\nkubectl describe ingress shop     # Rules, Backends, Endpoints\ncurl -H "Host: myonlinestore.com" http://NODE-IP:30080/wear' },
        { t: 'callout', kind: 'debug', title: '404 oder 503?', md: '**404**: Keine Regel trifft (Host/Pfad prüfen, Default-Backend?). **503**: Regel trifft, aber der Service fehlt oder hat keine Endpoints. `kubectl describe ingress` zeigt es in der Spalte *Backends*: `<error: services "x" not found>` oder `(<none>)`.' },
        { t: 'callout', kind: 'pitfall', title: 'pathType nicht vergessen', md: 'In `networking.k8s.io/v1` ist `pathType` Pflicht (`Prefix`, `Exact`, `ImplementationSpecific`). Ältere Beispiele (`extensions/v1beta1`) sind nicht mehr gültig, `port` ist ein Objekt (`number:`/`name:`).' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm175-c1', kind: 'lab', concepts: ['ing.ctrl', 'ing.paths', 'ing.why'],
      prompt: '**Der erste Eingang.** `wear` und `watch` laufen mit ihren Services. Stelle den NGINX-Controller bereit (`controller.yaml`), mache ihn per NodePort 30080 erreichbar (`controller-svc.yaml`), lege die Regeln an (`ingress-paths.yaml`) und rufe `myonlinestore.com/wear` über `node01` auf (Header `Host`).',
      seed: { nodes: NODES, knet: { cni: 'bridge', ingress: true }, deployments: APPS, services: [SVC_WEAR, SVC_WATCH], files: F({ 'controller.yaml': CTRL, 'controller-svc.yaml': CTRL_SVC, 'ingress-paths.yaml': ING_PATHS() }) },
      goals: [
        { text: 'Controller läuft', goal: { t: 'deploy', name: 'nginx-ingress-controller', replicas: 1 } },
        { text: 'NodePort-Service 30080', goal: { t: 'svc', name: 'nginx-ingress', type: 'NodePort', nodePort: 30080 } },
        { text: 'Regel /wear → wear-service', goal: { t: 'king', name: 'shop', host: 'myonlinestore.com', path: '/wear', svc: 'wear-service' } },
        { text: '/wear erreicht den Service', goal: { t: 'kreq', cmd: `curl -H "Host: myonlinestore.com" http://${NODE_IP}:30080/wear`, has: 'wear-service' } },
      ],
      solution: ['kubectl apply -f controller.yaml', 'kubectl apply -f controller-svc.yaml', 'kubectl apply -f ingress-paths.yaml', 'kubectl get ingress', `curl -H "Host: myonlinestore.com" http://${NODE_IP}:30080/wear`, `curl -H "Host: myonlinestore.com" http://${NODE_IP}:30080/watch`],
      hint: 'Dreimal `kubectl apply -f`; dann `curl -H "Host: …" http://192.168.49.3:30080/wear`.',
      explain: 'Der Controller liest die Ingress-Ressourcen und routet Anfragen am Port 30080 nach Host und Pfad. Ohne Controller wäre die Ressource wirkungslos.',
    },
    {
      id: 'm175-c2', kind: 'lab', concepts: ['ing.paths', 'ing.ctrl'],
      prompt: '**503.** Der Ingress `shop` ist angelegt, `/wear` geht – aber `/watch` liefert *503 Service Temporarily Unavailable*. Prüfe `kubectl describe ingress shop`, finde die Lücke und stelle `watch-service` (Deployment `watch`, Port 80) bereit.',
      seed: { nodes: NODES, knet: { cni: 'bridge', ingress: true }, deployments: [...APPS, CTRL_DEP], services: [SVC_WEAR, CTRL_SVC_SEED], files: F({ 'ingress-paths.yaml': ING_PATHS() }) },
      goals: [
        { text: 'Ursache gefunden (`describe ingress`)', goal: { t: 'ran', re: '^kubectl describe ingress shop' } },
        { text: 'watch-service hat Endpoints', goal: { t: 'endpoints', svc: 'watch-service', n: 1 } },
        { text: '/watch antwortet', goal: { t: 'kreq', cmd: `curl -H "Host: myonlinestore.com" http://${NODE_IP}:30080/watch`, has: 'watch-service' } },
      ],
      solution: ['kubectl apply -f ingress-paths.yaml', `curl -H "Host: myonlinestore.com" http://${NODE_IP}:30080/watch`, 'kubectl describe ingress shop', 'kubectl expose deployment watch --name=watch-service --port=80', `curl -H "Host: myonlinestore.com" http://${NODE_IP}:30080/watch`],
      hint: 'Im describe steht `<error: services "watch-service" not found>`.',
      explain: 'Die Regel zeigt auf einen Service, den es nicht gibt – der Controller hat kein Ziel. Name und Port des Backends müssen zu einem existierenden Service passen.',
    },
    {
      id: 'm175-c3', kind: 'lab', concepts: ['ing.hosts', 'ing.paths'],
      prompt: '**Subdomains.** `wear.myonlinestore.com` und `watch.myonlinestore.com` sollen auf die beiden Dienste zeigen. In `ingress-hosts.yaml` stehen die Regeln. Wende sie an und rufe beide Hosts über den NodePort auf (die Namen zeigen im Labor auf `node01`).',
      seed: { nodes: NODES, knet: { cni: 'bridge', ingress: true }, deployments: [...APPS, CTRL_DEP], services: [SVC_WEAR, SVC_WATCH, CTRL_SVC_SEED], files: F({ 'ingress-hosts.yaml': ING_HOSTS }) },
      goals: [
        { text: 'Regel wear.myonlinestore.com → wear-service', goal: { t: 'king', name: 'host-shop', host: 'wear.myonlinestore.com', svc: 'wear-service' } },
        { text: 'wear-Host erreichbar', goal: { t: 'kreq', cmd: 'curl http://wear.myonlinestore.com:30080/', has: 'wear-service' } },
        { text: 'watch-Host erreichbar', goal: { t: 'kreq', cmd: 'curl http://watch.myonlinestore.com:30080/', has: 'watch-service' } },
      ],
      solution: ['kubectl apply -f ingress-hosts.yaml', 'kubectl describe ingress host-shop', 'curl http://wear.myonlinestore.com:30080/', 'curl http://watch.myonlinestore.com:30080/'],
      hint: '`kubectl apply -f ingress-hosts.yaml`, dann `curl http://HOST:30080/`.',
      explain: 'Der Controller wählt das Backend anhand des **Host**-Headers. Pfad `/` fängt alles unter dem Host ab.',
    },
    {
      id: 'm175-c4', kind: 'lab', concepts: ['ing.default', 'ing.paths'],
      prompt: '**Falsche Adressen.** Ein Aufruf von `/shop` liefert *404*. Besucher sollen stattdessen die Seite des `default-backend-service` sehen. Ergänze das Default-Backend: `ingress-default.yaml` enthält die Regeln samt `defaultBackend` (zuerst `cat` ansehen, dann anwenden).',
      seed: { nodes: NODES, knet: { cni: 'bridge', ingress: true }, deployments: [...APPS, CTRL_DEP, { name: 'default-backend', image: 'nginx', replicas: 1, labels: { app: 'default-backend' } }], services: [SVC_WEAR, SVC_WATCH, CTRL_SVC_SEED, { name: 'default-backend-service', port: 80, selector: { app: 'default-backend' } }], files: F({ 'ingress-paths.yaml': ING_PATHS(), 'ingress-default.yaml': ING_PATHS(DEFB) }) },
      goals: [
        { text: 'defaultBackend gesetzt', goal: { t: 'king', name: 'shop', def: 'default-backend-service' } },
        { text: '`/shop` landet im Default-Backend', goal: { t: 'kreq', cmd: `curl -H "Host: myonlinestore.com" http://${NODE_IP}:30080/shop`, has: 'default-backend-service' } },
        { text: '`/wear` funktioniert weiter', goal: { t: 'kreq', cmd: `curl -H "Host: myonlinestore.com" http://${NODE_IP}:30080/wear`, has: 'wear-service' } },
      ],
      solution: ['kubectl apply -f ingress-paths.yaml', `curl -H "Host: myonlinestore.com" http://${NODE_IP}:30080/shop`, 'cat ingress-default.yaml', 'kubectl apply -f ingress-default.yaml', `curl -H "Host: myonlinestore.com" http://${NODE_IP}:30080/shop`, `curl -H "Host: myonlinestore.com" http://${NODE_IP}:30080/wear`],
      hint: 'Der Ingress heißt weiter `shop`; `apply` ändert ihn.',
      explain: '`defaultBackend` fängt alles ab, was keine Regel trifft – eine eigene Fehlerseite statt des nackten 404.',
    },
    {
      id: 'm175-c5', kind: 'yaml', concepts: ['ing.paths', 'ing.why'],
      prompt: 'Dieser Ingress stammt aus einem alten Tutorial. Finde die **drei** Fehler für `networking.k8s.io/v1`.',
      code: 'apiVersion: extensions/v1beta1\nkind: Ingress\nmetadata:\n  name: shop\nspec:\n  rules:\n  - host: myonlinestore.com\n    http:\n      paths:\n      - path: wear\n        pathType: Prefix\n        backend:\n          service:\n            name: wear-service\n            port:\n              nubmer: 80\n',
      bugs: [
        { line: 1, why: 'Ingress gibt es stabil nur als `networking.k8s.io/v1`; `extensions/v1beta1` wurde entfernt.', fixes: ['apiVersion: extensions/v1beta1', 'apiVersion: networking.k8s.io/v1', 'apiVersion: v1'], fix: 1 },
        { line: 10, why: 'Ein Pfad vom Typ `Prefix` muss mit `/` beginnen.', fixes: ['      - path: wear', '      - path: /wear', '      - path: wear/'], fix: 1 },
        { line: 16, why: 'Der Port heißt `number` (oder `name`) – hier steht ein Tippfehler.', fixes: ['              nubmer: 80', '              number: 80', '              portnumber: 80'], fix: 1 },
      ],
      hint: 'apiVersion · Pfad · Schlüsselname.',
      explain: 'Der Simulator meldet genau diese Probleme beim `apply`.',
    },
    {
      id: 'm175-c6', kind: 'terminal', concepts: ['ing.paths'],
      prompt: 'Zeige die Regeln und Backends (inkl. Endpoint-IPs) des Ingress `shop`.',
      accept: ['^kubectl describe (ingress|ing|ingresses) shop$'], example: 'kubectl describe ingress shop',
      output: 'Rules:\n  Host               Path  Backends\n  myonlinestore.com\n                     /wear   wear-service:80 (10.244.1.2:80)',
      near: [{ re: 'kubectl get ingress', msg: '`get` zeigt nur die Zusammenfassung; die Backends stehen in `describe`.' }],
      hint: '`kubectl describe ingress NAME`.',
      explain: '`describe` zeigt auch Fehler wie `<error: services "…" not found>`.',
    },
    {
      id: 'm175-c7', kind: 'classify', concepts: ['ing.why'],
      prompt: 'Mehrere LoadBalancer-Services – oder ein Ingress?',
      categories: ['viele LoadBalancer-Services', 'ein Ingress'],
      items: [
        { text: 'Jeder Dienst bekommt eine eigene Cloud-IP und einen eigenen Load Balancer', cat: 0, why: 'Ein LB je Service.' },
        { text: 'Eine einzige externe URL mit Routing nach Pfad', cat: 1, why: 'Ingress bündelt.' },
        { text: 'Die Kosten wachsen mit jeder neuen Anwendung', cat: 0, why: 'Jeder LB kostet.' },
        { text: 'TLS wird an einer Stelle terminiert', cat: 1, why: 'Zentral am Controller.' },
        { text: 'Setzt einen Ingress-Controller im Cluster voraus', cat: 1, why: 'Ohne Controller keine Wirkung.' },
        { text: 'Für das URL-Routing braucht es zusätzlich einen separaten Proxy', cat: 0, why: 'Genau diese Last nimmt Ingress ab.' },
      ],
      hint: 'Ein LB je Dienst vs. gemeinsamer Eingang.',
      explain: 'Ingress ist ein Layer-7-Load-Balancer als Kubernetes-Objekt.',
    },
    {
      id: 'm175-c8', kind: 'order', concepts: ['ing.ctrl', 'ing.why'],
      prompt: 'Bringe die Schritte zur Einrichtung von Ingress in eine sinnvolle Reihenfolge.',
      items: ['Controller als Deployment bereitstellen (Ports 80/443)', 'ConfigMap für den Controller anlegen (zunächst leer)', 'Controller per NodePort-Service (oder LoadBalancer) von außen erreichbar machen', 'ServiceAccount und passende Rechte (Roles/Bindings) einrichten', 'Ingress-Ressourcen mit den Routing-Regeln anlegen'],
      hint: 'Erst der Controller, dann sein Zugang, dann die Regeln.',
      explain: 'Die Regeln selbst sind nur Daten – erst der Controller wertet sie aus.',
    },
    {
      id: 'm175-c9', kind: 'fill', concepts: ['ing.hosts', 'ing.default', 'ing.ctrl'],
      prompt: 'Ergänze die Beschreibung.',
      template: 'Der Controller wird über einen Service vom Typ {0} (oder einen Cloud-LoadBalancer) erreichbar. Regeln gibt es nach {1} oder nach Pfad. Was keine Regel trifft, geht an das {2}.',
      blanks: [
        { options: ['NodePort', 'ClusterIP', 'ExternalName', 'Headless'], correct: 0, why: 'Im Beispiel NodePort.' },
        { options: ['Hostname (host)', 'Namespace', 'Label', 'Image'], correct: 0, why: 'Host-basiertes Routing.' },
        { options: ['Default-Backend', 'Fallback-Pod', 'Master-Controller', 'Gateway'], correct: 0, why: '`defaultBackend`.' },
      ],
      hint: 'NodePort · Host · Default.',
      explain: 'Das sind die drei Bausteine jedes Ingress-Setups.',
    },
  ],
  quiz: [
    {
      id: 'm175-q1', kind: 'choice', concepts: ['ing.ctrl', 'ing.why'],
      prompt: 'Du legst einen Ingress an, aber im Cluster läuft kein Ingress-Controller. Was passiert?',
      options: [
        { text: 'Die Ressource wird gespeichert, bewirkt aber nichts – es gibt niemanden, der die Regeln umsetzt.', why: '' },
        { text: 'Kubernetes startet automatisch einen NGINX-Controller.', why: 'Kein Controller ist vorinstalliert.' },
        { text: 'Der API-Server lehnt den Ingress ab.', why: 'Die Ressource ist gültig.' },
        { text: 'kube-proxy übernimmt das Routing.', why: 'kube-proxy kennt nur Services (Layer 4).' },
      ],
      correct: 0,
      hint: 'Wer wertet Ingress-Regeln aus?',
      explain: 'Die Ingress-API ist nur eine Beschreibung; der Controller implementiert sie.',
    },
    {
      id: 'm175-q2', kind: 'multi', concepts: ['ing.paths', 'ing.hosts', 'ing.default'],
      prompt: 'Welche Aussagen stimmen?',
      options: [
        { text: 'Pfadbasiert: ein Host, mehrere Pfade zu verschiedenen Services.', correct: true, why: 'z. B. /wear, /watch.' },
        { text: 'Hostbasiert: mehrere `rules` mit je einem `host`.', correct: true, why: 'Subdomains.' },
        { text: '`pathType` ist in `networking.k8s.io/v1` optional.', correct: false, why: 'Pflichtfeld.' },
        { text: '`defaultBackend` bedient Anfragen ohne passende Regel.', correct: true, why: 'Fallback.' },
        { text: 'Der Ingress-Controller braucht keinen eigenen Service.', correct: false, why: 'Er muss von außen erreichbar sein.' },
      ],
      hint: 'Pflichtfelder und Aufbau.',
      explain: 'Pfad, Host und Default sind die drei Regelarten.',
    },
    {
      id: 'm175-q3', kind: 'diagnose', concepts: ['ing.paths', 'ing.ctrl', 'ing.default'],
      prompt: 'Anfragen über den Ingress schlagen fehl.',
      scenario: 'Der Controller läuft, der Ingress `shop` ist angelegt. `/wear` funktioniert. `/watch` liefert **503**. Für `/shop` kommt 404.',
      needClues: 2,
      commands: [
        { label: 'kubectl describe ingress shop', re: '^kubectl describe ingress shop$', out: '/watch  watch-service:80 (<error: services "watch-service" not found>)\n/wear   wear-service:80 (10.244.1.2:80)', clue: true },
        { label: 'kubectl get svc', re: '^kubectl get svc$', out: 'wear-service  ClusterIP  …\nnginx-ingress NodePort 80:30080\n(kein watch-service)', clue: true },
        { label: 'kubectl get ingress', re: '^kubectl get ingress$', out: 'shop  <none>  myonlinestore.com  80  5m\n(keine defaultBackend)', clue: true },
        { label: 'kubectl get pods', re: '^kubectl get pods$', out: 'alle Pods Running' },
      ],
      question: 'Welche Aussage erklärt beides?',
      options: [
        { text: '`/watch` verweist auf einen nicht vorhandenen Service (503); `/shop` trifft keine Regel und es gibt kein Default-Backend (404).', why: '' },
        { text: 'Der Controller ist abgestürzt.', why: '`/wear` funktioniert.' },
        { text: 'kube-proxy ist ausgefallen.', why: 'Dann ginge auch `/wear` nicht.' },
        { text: 'Die Pods von `watch` fehlen im Cluster.', why: 'Das Problem ist der fehlende Service.' },
      ],
      correct: 0,
      hint: '503 vs. 404.',
      explain: '503: Regel ohne gültiges Backend; 404: keine Regel und kein Default.',
    },
  ],
  reward: { xp: 720, credits: 210, item: 'Eingangs-Schlüssel', lore: 'Ein Tor, viele Räume – Ingress verteilt die Besucher nach Pfad und Host.' },
  summary: [
    'Ingress = **ein** Eingang mit Layer-7-Routing (Pfad/Host) und zentralem TLS; spart LoadBalancer und Proxys.',
    'Ohne **Ingress-Controller** (nicht vorinstalliert!) bewirkt die Ressource nichts; Controller braucht Deployment, ConfigMap, ServiceAccount/RBAC und einen NodePort/LB-Service.',
    '`networking.k8s.io/v1`: `pathType` Pflicht, `backend.service.name` + `port.number`.',
    'Pfadbasiert (ein Host, mehrere `paths`), hostbasiert (mehrere `rules`), `defaultBackend` für den Rest.',
    '404 = keine Regel/Default; 503 = Service fehlt oder ohne Endpoints. Quellkorrekturen: ServiceAccount nicht referenziert, altes Image, `ingressClassName`, Zukunft: Gateway API.',
  ],
}
