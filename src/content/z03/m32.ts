import type { Mission } from '../../core/types'

export const m32: Mission = {
  id: 'm-3-2', zoneId: 'z03', order: 2, title: 'ClusterIP: Die interne Verkabelung', sourceId: '1.14', difficulty: 3, minutes: 16,
  alert: 'RELAY-DISTRIKT · Das Frontend erreicht das Backend nicht mehr: „connection refused“. Der Service existiert, aber `kubectl get endpoints` zeigt `<none>`. Irgendetwas passt nicht zusammen.',
  briefing: 'Mehrschichtige Anwendungen (Frontend, Backend, Redis, Datenbank) sprechen intern über ClusterIP-Services. Du lernst, wie das klappt – und wie du mit dem Wissen über Selektoren und Endpoints den häufigsten Service-Fehler findest.',
  concepts: [
    { id: 'svc.clusterip', title: 'ClusterIP: interner Service', skill: 'networking', summary: 'ClusterIP (Standardtyp) vergibt eine virtuelle, nur im Cluster erreichbare IP und einen DNS-Namen. Ideal für die interne Kommunikation der Anwendungsschichten.' },
    { id: 'svc.endpoints', title: 'Endpoints und Selektor-Fehlersuche', skill: 'troubleshooting', summary: 'Hat ein Service keine Endpoints, passt der Selektor nicht zu den Pod-Labels (oder die Pods sind nicht bereit). Prüfen mit `kubectl get endpoints` und `kubectl describe service`.' },
  ],
  theory: [
    {
      title: 'Schichten verbinden', level: 'basics',
      blocks: [
        { t: 'callout', kind: 'why', title: 'Das Problem', md: 'Eine Webanwendung besteht aus Schichten: Frontend-Pods, Backend-Pods, ein Key-Value-Store (Redis), eine Datenbank (MySQL). Pod-IPs wie `10.244.0.3` sind **nicht stabil** – Pods können jederzeit sterben und ersetzt werden. Jede Schicht braucht für die nächste einen **festen Einstiegspunkt**. Das ist ein **ClusterIP-Service** pro Schicht.' },
        { t: 'diagram', id: 'svc-sim', variant: 'clusterip', caption: 'Ein ClusterIP-Service: kein NodePort, nur interner Einstieg. Wechsle den Typ, um den Unterschied zu sehen.' },
        { t: 'code', lang: 'yaml', caption: 'service-definition.yaml (ClusterIP ist der Standardtyp)', code: 'apiVersion: v1\nkind: Service\nmetadata:\n  name: backend\nspec:\n  type: ClusterIP\n  ports:\n    - targetPort: 80\n      port: 80\n  selector:\n    app: myapp\n    type: backend' },
        { t: 'text', md: '`type: ClusterIP` ist Standard; ohne Angabe entsteht ein ClusterIP-Service. Ihn erreichst du **nur aus dem Cluster** – über die ClusterIP **oder den Namen** `backend` (DNS, siehe Mission 4).' },
        { t: 'callout', kind: 'source', title: 'Präzisierung zur Quelle', md: 'Die Quelle sagt, die Kaskade Frontend → Backend → Redis werde durch die Services „erzwungen“, sodass Traffic zuerst das Backend erreiche. **Das erzwingt ein Service nicht.** Er stellt nur eine Adresse bereit; jeder Pod im Cluster kann standardmäßig jeden Service erreichen, auch Redis direkt. Wer die Kommunikation **einschränken** will, braucht **NetworkPolicies** (Sektor 14). Auch hier gilt: Verteilung auf die Endpoints ist implementierungsabhängig, nicht garantiert zufällig.' },
      ],
    },
    {
      title: 'Wenn der Service ins Leere zeigt', level: 'advanced',
      blocks: [
        { t: 'text', md: 'Der häufigste Service-Fehler: **Selektor und Pod-Labels passen nicht**. Der Service existiert, hat aber keine Endpoints – Verbindungen scheitern. So gehst du vor:' },
        { t: 'steps', steps: [
          { title: 'Service ansehen', md: '`kubectl describe service backend` zeigt `Selector` und `Endpoints`. Steht dort `<none>`, gibt es keine Backends.' },
          { title: 'Pod-Labels prüfen', md: '`kubectl get pods --show-labels` – tragen die Pods genau die Labels aus dem Selektor?' },
          { title: 'Bereitschaft & Port', md: 'Pods, die nicht „Ready“ sind, werden nicht Endpoint. Zusätzlich: Lauscht die App wirklich auf `targetPort`?' },
          { title: 'Korrigieren', md: 'Selektor des Service oder die Labels des **Pod-Templates** anpassen (Labels am Deployment, nicht nur am einzelnen Pod).' },
        ] },
        { t: 'code', lang: 'bash', code: 'kubectl get endpoints backend\nkubectl describe service backend\nkubectl get pods --show-labels' },
        { t: 'callout', kind: 'internal', title: 'Was passiert intern', md: 'Ein Controller beobachtet Service und Pods und pflegt die Endpoints (**EndpointSlices**). kube-proxy auf jedem Node übersetzt die ClusterIP anhand dieser Endpoints in Pod-IPs. Fehlt der Endpoint, gibt es kein Ziel für die Weiterleitung.' },
        { t: 'callout', kind: 'best', title: 'Einordnung', md: 'Die Quelle erwähnt nur `kubectl get services`. In der Praxis ist **`get endpoints` / `describe service`** das wichtigste Debug-Werkzeug für Services. Auch `kubectl expose` erzeugt Services aus bestehenden Deployments – mit automatisch passendem Selektor.' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm32-c1', kind: 'lab', concepts: ['svc.endpoints', 'svc.clusterip', 'rs.selector'],
      prompt: 'Der Service `backend` hat **keine Endpoints** – obwohl das Deployment `api` mit 2 Pods läuft. Diagnose mit `kubectl get endpoints`, `kubectl describe svc backend` und `kubectl get pods --show-labels`. Behebe es, indem du den Service löschst und mit `kubectl expose deployment api --port=80 --name=backend` neu anlegst (dann passt der Selektor automatisch). Prüfe danach mit `curl http://backend`.',
      seed: { deployments: [{ name: 'api', image: 'nginx', replicas: 2 }], services: [{ name: 'backend', port: 80, selector: { app: 'backend' } }] },
      goals: [
        { text: 'Service `backend` hat 2 Endpoints', goal: { t: 'endpoints', svc: 'backend', n: 2 } },
        { text: 'Ein Aufruf `curl http://backend` aus dem Cluster war erfolgreich', goal: { t: 'curlOk', host: 'backend' } },
      ],
      solution: ['kubectl get endpoints', 'kubectl describe svc backend', 'kubectl get pods --show-labels', 'kubectl delete svc backend', 'kubectl expose deployment api --port=80 --name=backend', 'curl http://backend'],
      hint: 'Der Selektor `app=backend` passt nicht zu den Pod-Labels `app=api`.',
      explain: 'Der Selektor suchte `app=backend`, die Pods tragen aber `app=api`. `kubectl expose` übernimmt die Labels des Deployments – danach hat der Service Endpoints. Alternativ hättest du den Selektor des Service auf `app=api` ändern können.',
    },
    {
      id: 'm32-c2', kind: 'yaml', concepts: ['svc.clusterip', 'svc.endpoints'],
      prompt: 'Dieser ClusterIP-Service soll die Backend-Pods (`app: myapp`, `type: backend`, Port 5000) erreichen. Er liefert keine Treffer. Finde die Fehler.',
      code: 'apiVersion: v1\nkind: Service\nmetadata:\n  name: backend\nspec:\n  type: ClusterIP\n  ports:\n    - targetPort: 80\n      port: 80\n  selector:\n    app: myapp\n    type: front-end',
      bugs: [
        { line: 8, why: 'Das Backend lauscht auf 5000, also muss dorthin weitergeleitet werden.', fixes: ['    - targetPort: 80', '    - targetPort: 5000', '    - targetPort: 30000'], fix: 1 },
        { line: 12, why: 'Die Backend-Pods tragen `type: backend`. Mit `front-end` würde der Service die Frontend-Pods erwischen.', fixes: ['    type: front-end', '    type: backend', '    type: Backend'], fix: 1 },
      ],
      hint: 'Zielport der App und das zweite Label des Selektors.',
      explain: 'Selektor = Labels der Ziel-Pods; targetPort = Port, auf dem die App lauscht.',
    },
    {
      id: 'm32-c3', kind: 'multi', concepts: ['svc.clusterip'],
      prompt: 'Eine Anwendung: Frontend → Backend → Redis → MySQL, jede Schicht mit einem ClusterIP-Service. Welche Aussagen sind korrekt?',
      options: [
        { text: 'Das Backend erreicht Redis über den Service-Namen/die ClusterIP, nicht über Pod-IPs.', correct: true, why: 'Der Service bleibt stabil, wenn Pods wechseln.' },
        { text: 'Jede Schicht kann unabhängig skaliert werden, ohne dass sich die Adressen ändern.', correct: true, why: 'Der Service verteilt auf die jeweils aktuellen Endpoints.' },
        { text: 'Die Services verhindern, dass das Frontend direkt Redis anspricht.', correct: false, why: 'Services erzwingen keine Reihenfolge; dafür sind NetworkPolicies zuständig.' },
        { text: 'Ein ClusterIP-Service ist von außerhalb des Clusters direkt per Browser erreichbar.', correct: false, why: 'ClusterIP ist nur im Cluster erreichbar.' },
      ],
      hint: 'Zwei Aussagen schreiben Services Fähigkeiten zu, die sie nicht haben.',
      explain: 'Services geben Stabilität und Skalierbarkeit – keine Zugriffskontrolle und keine externe Erreichbarkeit.',
    },
    {
      id: 'm32-c4', kind: 'terminal', concepts: ['svc.endpoints', 'pod.basics'],
      prompt: 'Prüfe die Labels aller Pods im aktuellen Namespace, um sie mit dem Selektor des Service zu vergleichen.',
      accept: ['^kubectl get pods? --show-labels$', '^kubectl get po --show-labels$'],
      example: 'kubectl get pods --show-labels',
      output: 'NAME                   READY   STATUS    RESTARTS   AGE   LABELS\napi-7d5c4d8f6b-4k2lm   1/1     Running   0          5m    app=api,pod-template-hash=7d5c4d8f6b\napi-7d5c4d8f6b-x8n5r   1/1     Running   0          5m    app=api,pod-template-hash=7d5c4d8f6b',
      near: [{ re: '^kubectl get pods?$', msg: 'Ohne `--show-labels` siehst du die Labels nicht.' }, { re: '^kubectl describe', msg: 'Das geht pro Pod, aber `get pods --show-labels` zeigt alle Labels auf einen Blick.' }],
      hint: 'Eine Option an `get pods` blendet die Labels ein.',
      explain: '`kubectl get pods --show-labels` zeigt alle Labels, damit du den Selektor des Service direkt vergleichen kannst.',
    },
    {
      id: 'm32-c5', kind: 'fill', concepts: ['svc.clusterip', 'svc.purpose'],
      prompt: 'Vervollständige die Beschreibung.',
      template: 'Der Standardtyp eines Service ist {0}. Er ist nur {1} erreichbar. Pods einer Schicht werden über {2} ausgewählt.',
      blanks: [
        { options: ['ClusterIP', 'NodePort', 'LoadBalancer'], correct: 0, why: 'Ohne `type` entsteht ein ClusterIP-Service.' },
        { options: ['innerhalb des Clusters', 'aus dem Internet', 'von Control-Plane-Nodes'], correct: 0, why: 'Die virtuelle IP ist nur im Cluster routbar.' },
        { options: ['Labels (selector)', 'Pod-Namen', 'Node-IPs'], correct: 0, why: 'Label-Selektoren bestimmen die Endpoints.' },
      ],
      hint: 'Standardtyp · Erreichbarkeit · Auswahlmechanismus.',
      explain: 'ClusterIP, nur im Cluster, Auswahl per Labels.',
    },
  ],
  quiz: [
    {
      id: 'm32-q1', kind: 'diagnose', concepts: ['svc.endpoints', 'svc.clusterip'],
      prompt: 'Frontend-Pods melden „connection refused“, wenn sie `http://backend` aufrufen. Finde die Ursache.',
      scenario: 'Der Service `backend` (ClusterIP) existiert. Die Backend-Pods laufen.',
      needClues: 2,
      commands: [
        { label: 'kubectl get svc backend', re: '^kubectl get (svc|services?) backend$', out: 'NAME      TYPE        CLUSTER-IP     EXTERNAL-IP   PORT(S)   AGE\nbackend   ClusterIP   10.96.40.12    <none>        80/TCP    4m' },
        { label: 'kubectl get endpoints backend', re: '^kubectl get (endpoints?|ep) backend$', out: 'NAME      ENDPOINTS   AGE\nbackend   <none>      4m', clue: true },
        { label: 'kubectl get pods --show-labels', re: '^kubectl get pods? --show-labels$', out: 'NAME                  READY   STATUS    LABELS\nbackend-6f7d9-abc12   1/1     Running   app=backend-v2\nbackend-6f7d9-def34   1/1     Running   app=backend-v2', clue: true },
        { label: 'kubectl describe svc backend', re: '^kubectl describe (svc|service) backend$', out: 'Name:       backend\nSelector:   app=backend\nPort:       <unset> 80/TCP\nTargetPort: 80/TCP\nEndpoints:  <none>', clue: true },
      ],
      question: 'Was ist die Ursache?',
      options: [
        { text: 'Der Selektor `app=backend` passt nicht zu den Pod-Labels `app=backend-v2` – der Service hat keine Endpoints.', why: '' },
        { text: 'Der Service-Typ muss NodePort sein.', why: 'Für Zugriff innerhalb des Clusters genügt ClusterIP.' },
        { text: 'kube-proxy ist auf allen Nodes ausgefallen.', why: 'Dann gäbe es zwar Endpoints, aber keine Weiterleitung. Hier fehlen die Endpoints selbst.' },
        { text: 'Die Pods sind nicht gestartet.', why: 'Alle Pods sind `Running`.' },
      ],
      correct: 0, hint: 'Vergleiche Selektor und Labels.', explain: 'Leere Endpoints + laufende Pods = Selektor/Label-Mismatch. Behebung: Selektor oder Pod-Template-Labels angleichen.',
    },
    {
      id: 'm32-q2', kind: 'choice', concepts: ['svc.clusterip'],
      prompt: 'Welcher Servicetyp passt für die Verbindung Backend → Datenbank innerhalb eines Clusters?',
      options: [
        { text: 'ClusterIP', why: '' },
        { text: 'NodePort', why: 'Das öffnet die Datenbank unnötig auf allen Nodes nach außen.' },
        { text: 'LoadBalancer', why: 'Das würde einen externen Load Balancer anlegen – für interne Kommunikation unnötig und riskant.' },
        { text: 'Kein Service, die Pod-IP direkt eintragen', why: 'Pod-IPs sind nicht stabil.' },
      ],
      correct: 0, hint: 'Nur intern erreichbar machen.', explain: 'Interne Dienste nur intern exponieren: ClusterIP (Prinzip der geringsten Reichweite).',
    },
    {
      id: 'm32-q3', kind: 'multi', concepts: ['svc.endpoints'],
      prompt: 'Ein Service hat `Endpoints: <none>`. Welche Ursachen kommen in Frage?',
      options: [
        { text: 'Der Selektor passt zu keinem Pod-Label.', correct: true, why: 'Häufigster Grund.' },
        { text: 'Es laufen keine Pods mit den passenden Labels (z. B. Deployment auf 0 skaliert).', correct: true, why: 'Ohne Pods keine Endpoints.' },
        { text: 'Die passenden Pods sind nicht Ready.', correct: true, why: 'Nur bereite Pods werden Endpoint.' },
        { text: 'Der Service hat zu viele Ports.', correct: false, why: 'Die Zahl der Ports beeinflusst die Endpoints nicht.' },
      ],
      hint: 'Eine Aussage hat mit der Pod-Auswahl nichts zu tun.',
      explain: 'Endpoints = passende **und bereite** Pods.',
    },
  ],
  reward: { xp: 130, credits: 40, item: 'Mesh-Kabel', lore: 'Das Kabel schnappt ein: Backend und Frontend finden sich wieder. Nach außen ist der Distrikt aber noch blind – wer ruft eure Anwendung auf, wenn niemand eine Node-IP kennt?' },
  summary: [
    'ClusterIP (Standardtyp) = interne virtuelle IP + DNS-Name; nur im Cluster erreichbar.',
    'Services erzwingen keine Zugriffsregeln – dafür NetworkPolicies.',
    'Debug: `get endpoints`, `describe svc`, `get pods --show-labels`. `<none>` heißt: Selektor/Labels/Bereitschaft prüfen.',
  ],
}
