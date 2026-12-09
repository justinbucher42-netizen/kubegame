import type { Mission } from '../../core/types'

export const m21: Mission = {
  id: 'm-2-1', zoneId: 'z02', order: 1, title: 'Die Minikube-Werkbank', sourceId: '0.0', difficulty: 1, minutes: 14,
  alert: 'SEKTOR 02 · Pod-Foundry: Die Fließbänder stehen still. Auf der Werkbank liegt ein leerer Mini-Cluster – und niemand weiß, wie man darauf die erste Anwendung zum Laufen bringt.',
  briefing: 'Bevor du in der Foundry echte Workloads baust, übst du an einem lokalen Mini-Cluster: starten, Nodes prüfen, ein Deployment anlegen, in einen Pod hineinsehen und wieder aufräumen. Alles, was du hier lernst, benutzt du in jeder weiteren Mission.',
  concepts: [
    { id: 'kube.minikube', title: 'Lokaler Übungs-Cluster mit minikube', skill: 'operations', summary: 'minikube startet einen lokalen Kubernetes-Cluster zum Lernen (`minikube start --nodes=2`). `minikube status` und `kubectl get nodes` prüfen ihn. Kein Produktionswerkzeug.' },
    { id: 'deploy.create', title: 'Deployment erzeugen: Deployment → ReplicaSet → Pods', skill: 'workloads', summary: '`kubectl create deployment NAME --image=IMAGE` legt ein Deployment an. Es erzeugt ein ReplicaSet, und dieses die Pods. Der Pod-Name besteht aus Deployment-Name, ReplicaSet-Hash und Zufallsteil.' },
    { id: 'kubectl.inspect', title: 'Pods untersuchen: logs, describe, exec', skill: 'troubleshooting', summary: '`kubectl logs POD` zeigt Container-Ausgaben, `kubectl describe pod POD` Details und Events, `kubectl exec -it POD -- /bin/bash` öffnet eine Shell im Container. Befehl nach `--`.' },
  ],
  theory: [
    {
      title: 'Ein Cluster für die Werkbank', level: 'basics',
      blocks: [
        { t: 'callout', kind: 'why', title: 'Warum minikube?', md: 'Zum Lernen brauchst du keinen Rechenzentrums-Cluster. **minikube** startet lokal einen kleinen Kubernetes-Cluster – in der Quelle mit dem Docker-Treiber, sodass die „Nodes“ selbst als Docker-Container auf deinem Rechner laufen.' },
        { t: 'code', lang: 'bash', caption: 'Cluster mit zwei Nodes starten und prüfen', code: 'minikube start --nodes=2\nminikube status\nkubectl get nodes\nkubectl get pods -A' },
        { t: 'text', md: '`minikube status` zeigt für jeden Node, ob Host, kubelet und (beim Control Plane) API-Server laufen. `kubectl get nodes` listet beide Nodes; der erste trägt die Rolle `control-plane`, der zweite `<none>` – das ist ein Worker. `kubectl get pods -A` zeigt **alle Namespaces** (`-A` = `--all-namespaces`), darunter die Systempods aus Sektor 1.' },
        { t: 'diagram', id: 'kubectl-lab', variant: 'empty', caption: 'Freies Labor: Probiere `kubectl get nodes`, `kubectl get pods -A` oder `kubectl create deployment web --image=nginx` aus (simulierter Cluster).' },
        { t: 'callout', kind: 'best', title: 'Einordnung', md: 'minikube (und ähnliche Werkzeuge) sind für **Lernen und Entwicklung** gedacht – nicht für Produktion. Die Befehle und Konzepte übertragen sich aber 1:1 auf echte Cluster.' },
      ],
    },
    {
      title: 'Das erste Deployment', level: 'basics',
      blocks: [
        { t: 'code', lang: 'bash', code: 'kubectl create deployment nginx-depl --image=nginx\nkubectl get deployment\nkubectl get replicaset\nkubectl get pods' },
        { t: 'text', md: 'Du hast nur ein **Deployment** beschrieben – trotzdem gibt es nun auch ein **ReplicaSet** und einen **Pod**. Das ist die Schichtung, die du im gesamten Sektor wiedersehen wirst:' },
        { t: 'steps', steps: [{ title: 'Deployment', md: '**Deployment** – verwaltet das ReplicaSet (und damit Updates).' }, { title: 'ReplicaSet', md: '**ReplicaSet** – hält die gewünschte Anzahl identischer Pods am Leben.' }, { title: 'Pod', md: '**Pod** – umschließt den Container, der wirklich läuft.' }] },
        { t: 'code', lang: 'text', caption: 'Typische Ausgabe', code: 'NAME                          READY   STATUS    RESTARTS   AGE\nnginx-depl-7c79c4bf97-xk2pq   1/1     Running   0          21s' },
        { t: 'callout', kind: 'internal', title: 'Den Namen lesen', md: 'Der Pod-Name `nginx-depl-7c79c4bf97-xk2pq` hat drei Teile: **Deployment-Name** (nginx-depl) – **Hash des ReplicaSets** (7c79c4bf97, ändert sich bei jedem neuen Pod-Template) – **zufälliger Suffix** (`xk2pq`, pro Pod). Am Namen siehst du also, zu welchem ReplicaSet ein Pod gehört.' },
        { t: 'callout', kind: 'source', title: 'Präzisierung zur Quelle', md: 'Die Quelle sagt, das Speichern in `kubectl edit deployment …` „terminiere das alte Image und erzeuge ein neues“. Genauer: Du änderst die **Spezifikation (Pod-Template)** des Deployments. Der Deployment-Controller legt daraufhin ein **neues ReplicaSet** an und ersetzt die Pods schrittweise (Rolling Update). Laufende Pods werden nicht „umgeschrieben“, sondern ersetzt. Mehr dazu in Mission 4.' },
      ],
    },
    {
      title: 'Hineinsehen und aufräumen', level: 'basics',
      blocks: [
        { t: 'compare', head: ['Befehl', 'Zweck'], rows: [
          ['`kubectl logs POD`', 'Standardausgabe des Containers (Fehlersuche). Ein nginx ohne Zugriffe loggt wenig – die Quelle zeigt es daher an einer MongoDB.'],
          ['`kubectl describe pod POD`', 'Ausführliche, lesbarere Details: Node, IP, Image, **Events** (Scheduling, Image-Pull, Start …).'],
          ['`kubectl exec -it POD -- /bin/bash`', 'Interaktive Shell **im** Container (`-i` stdin, `-t` Terminal). Mit `exit` verlassen.'],
          ['`kubectl delete deployment NAME`', 'Löscht das Deployment – und damit seine ReplicaSets und Pods.'],
        ] },
        { t: 'callout', kind: 'source', title: 'Präzisierung zur Quelle', md: 'Die Quelle schreibt `kubectl exec -it POD -- bin/bash` bzw. in einer Variante `--bin/bash`. Korrekt ist: **-- als eigenes Wort, dann der Befehl mit absolutem Pfad: -- /bin/bash**. Das `--` trennt kubectl-Optionen vom Befehl im Container. (Welche Shell es gibt, hängt vom Image ab; manche haben nur `/bin/sh`.)' },
        { t: 'callout', kind: 'pitfall', title: 'Gefährliche Befehle aus der Quelle', md: 'Die Quelle nennt Massenlöschungen. `kubectl delete --all pods --namespace=foo` und `… --all deployments --namespace=foo` sind auf **einen** Namespace begrenzt, aber trotzdem unwiderruflich. kubectl delete --all namespaces löscht **alle** Namespaces samt Inhalt – in echten Clustern praktisch ein Totalschaden. (Die Schleife in der Quelle ist außerdem syntaktisch unvollständig: vor `done` fehlt ein `;`.) Prüfe vor jedem `--all` Namespace und Kontext!' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm21-c1', kind: 'order', concepts: ['kube.minikube', 'deploy.create'],
      prompt: 'Bringe die Schritte der Werkbank-Einrichtung in die sinnvolle Reihenfolge.',
      items: ['`minikube start --nodes=2`', '`minikube status`', '`kubectl get nodes`', '`kubectl create deployment nginx-depl --image=nginx`', '`kubectl get pods`'],
      hint: 'Erst den Cluster, dann prüfen, dann etwas darauf ausführen, dann das Ergebnis ansehen.',
      explain: 'Cluster starten → Status prüfen → Nodes ansehen → Deployment anlegen → Pods kontrollieren. Ohne laufenden Cluster hat `kubectl` keinen API-Server, mit dem es sprechen kann.',
    },
    {
      id: 'm21-c2', kind: 'terminal', concepts: ['kube.minikube'],
      prompt: 'Starte einen lokalen Cluster mit **zwei Nodes** mit minikube.',
      accept: ['^minikube start --nodes[= ]2$'],
      example: 'minikube start --nodes=2',
      output: '😄  minikube auf Linux\n✨  Docker-Treiber wird verwendet\n👍  Control-Plane-Node minikube wird gestartet\n🔥  Node minikube-m02 wird erstellt\n🏄  Fertig! kubectl ist jetzt für "minikube" konfiguriert',
      near: [{ re: '^minikube start$', msg: 'Ohne `--nodes` startet minikube nur **einen** Node. Gefordert sind zwei.' }, { re: '^kubectl', msg: 'kubectl spricht mit einem bestehenden Cluster. Zuerst muss der Cluster mit **minikube** gestartet werden.' }],
      hint: 'Unterbefehl `start`, Anzahl der Knoten über `--nodes`.',
      explain: '`minikube start --nodes=2` startet einen Cluster mit Control-Plane-Node und einem Worker.',
    },
    {
      id: 'm21-c3', kind: 'lab', concepts: ['deploy.create', 'kubectl.inspect'],
      prompt: 'Der Cluster läuft. Lege ein Deployment `nginx-depl` mit dem Image `nginx` an und prüfe danach, ob der Pod läuft.',
      seed: {},
      goals: [
        { text: 'Deployment `nginx-depl` mit Image `nginx` und 1 laufendem Pod existiert', goal: { t: 'deploy', name: 'nginx-depl', image: 'nginx', replicas: 1 } },
        { text: 'Du hast die Pods mit `kubectl get pods` angesehen', goal: { t: 'ran', re: '^kubectl get (pods?|po)\\b' } },
      ],
      solution: ['kubectl create deployment nginx-depl --image=nginx', 'kubectl get pods'],
      hint: 'Das Image gibst du mit `--image=` an. Danach: `kubectl get pods`.',
      explain: '`kubectl create deployment nginx-depl --image=nginx` erzeugt Deployment, ReplicaSet und einen Pod. Mit `kubectl get pods` siehst du den Pod samt Namen mit ReplicaSet-Hash.',
    },
    {
      id: 'm21-c4', kind: 'classify', concepts: ['deploy.create'],
      prompt: 'Wer tut was? Ordne jede Aufgabe der richtigen Schicht zu.',
      categories: ['Deployment', 'ReplicaSet', 'Pod'],
      items: [
        { text: 'Beschreibt die gewünschte Anwendung und ihre Updates', cat: 0, why: 'Das Deployment ist die Ebene, die du pflegst.' },
        { text: 'Legt bei geändertem Pod-Template ein neues ReplicaSet an', cat: 0, why: 'Updates steuert das Deployment.' },
        { text: 'Sorgt dafür, dass immer die gewünschte Anzahl identischer Pods existiert', cat: 1, why: 'Das ist die Kernaufgabe des ReplicaSets.' },
        { text: 'Trägt den Hash im Namen, an dem man es im Pod-Namen erkennt', cat: 1, why: 'Der mittlere Namensteil des Pods ist der Hash des ReplicaSets.' },
        { text: 'Umschließt den Container, der tatsächlich läuft, und bekommt eine IP', cat: 2, why: 'Der Pod ist die kleinste ausführbare Einheit.' },
        { text: 'Wird bei Ausfall nicht selbst ersetzt, sondern vom ReplicaSet ersetzt', cat: 2, why: 'Ein Pod heilt sich nicht selbst; sein ReplicaSet legt einen neuen an.' },
      ],
      hint: 'Von oben nach unten: pflegt/Updates → hält die Anzahl → führt aus.',
      explain: 'Deployment (Updates, Verwaltung der ReplicaSets) → ReplicaSet (Anzahl) → Pod (Ausführung).',
    },
    {
      id: 'm21-c5', kind: 'terminal', concepts: ['kubectl.inspect'],
      prompt: 'Der Pod `mongo-depl-5fd6b7d4b4-vbf2t` läuft. Öffne darin eine **interaktive Bash-Shell**.',
      accept: ['^kubectl exec (-it|-ti|-i -t|-t -i) mongo-depl-5fd6b7d4b4-vbf2t -- (/bin/bash|bash|/bin/sh|sh)$'],
      example: 'kubectl exec -it mongo-depl-5fd6b7d4b4-vbf2t -- /bin/bash',
      output: 'root@mongo-depl-5fd6b7d4b4-vbf2t:/# ls\nbin  boot  data  dev  etc  home  lib  proc  root  run  sbin  tmp  usr  var\nroot@mongo-depl-5fd6b7d4b4-vbf2t:/# exit',
      near: [
        { re: '^kubectl exec (-it|-ti)? ?\\S+ /?bin/bash$', msg: 'Es fehlt das **--**. Es trennt die kubectl-Optionen vom Befehl, der im Container laufen soll.' },
        { re: '^kubectl exec .*--/?bin/bash', msg: 'Zwischen `--` und dem Befehl gehört ein Leerzeichen; `--` steht als eigenes Wort.' },
        { re: '^kubectl exec (-it|-ti)? ?\\S+ -- bin/bash$', msg: 'Der Pfad sollte absolut sein: `/bin/bash`.' },
        { re: '^kubectl (logs|describe)', msg: 'Das zeigt Informationen *über* den Pod an, öffnet aber keine Shell im Container.' },
      ],
      hint: '`kubectl exec -it <Pod> -- <Befehl>`',
      explain: 'Mit `-it` (interaktiv + Terminal) und `-- /bin/bash` landest du in einer Shell im Container. Der Befehl nach `--` läuft im Container, nicht auf deinem Rechner.',
    },
  ],
  quiz: [
    {
      id: 'm21-q1', kind: 'choice', concepts: ['deploy.create'],
      prompt: 'Ein Pod heißt `nginx-depl-7c79c4bf97-xk2pq`. Was bedeutet der mittlere Teil `7c79c4bf97`?',
      options: [
        { text: 'Hash des zugehörigen ReplicaSets (hängt vom Pod-Template ab)', why: '' },
        { text: 'Die Node-ID, auf der der Pod läuft', why: 'Der Node steht nicht im Pod-Namen; ihn zeigt z. B. `kubectl get pods -o wide`.' },
        { text: 'Die Anzahl der Replikas als Hexwert', why: 'Die Replikazahl steckt nicht im Namen.' },
        { text: 'Eine zufällige ID, die nur für diesen Pod gilt', why: 'Das ist der **letzte** Teil. Der mittlere ist allen Pods desselben ReplicaSets gemeinsam.' },
      ],
      correct: 0, hint: 'Alle Pods desselben ReplicaSets haben diesen Teil gemeinsam.',
      explain: 'Name = Deployment – ReplicaSet-Hash – Zufallssuffix. Ändert sich das Pod-Template, entsteht ein neues ReplicaSet mit anderem Hash.',
    },
    {
      id: 'm21-q2', kind: 'multi', concepts: ['kube.minikube', 'kubectl.inspect'],
      prompt: 'Welche Aussagen sind korrekt?',
      options: [
        { text: 'minikube ist ein Werkzeug für lokale Lern- und Entwicklungscluster.', correct: true, why: 'Nicht für Produktion gedacht.' },
        { text: '`kubectl get pods -A` zeigt Pods aus allen Namespaces.', correct: true, why: '`-A` = `--all-namespaces`.' },
        { text: '`kubectl delete deployment X` löscht auch die Pods des Deployments.', correct: true, why: 'ReplicaSets und Pods hängen am Deployment und werden mitgelöscht.' },
        { text: '`kubectl delete --all namespaces` ist ein sicherer Weg, einen Cluster aufzuräumen.', correct: false, why: 'Es löscht alle Namespaces samt Inhalt – ein Totalschaden. Aufräumen gezielt und mit Namespace-Angabe.' },
      ],
      hint: 'Eine Aussage verharmlost einen zerstörerischen Befehl.',
      explain: 'Gezielt löschen (`delete deployment NAME`), nie pauschal. `-A` ist nur zum **Ansehen** praktisch.',
    },
    {
      id: 'm21-q3', kind: 'fill', concepts: ['kubectl.inspect'],
      prompt: 'Wähle für jede Situation das passende Werkzeug.',
      template: 'Container-Ausgaben liest du mit `kubectl {0}`. Node, IP und Events eines Pods zeigt `kubectl {1}`. Eine Shell im Container öffnet `kubectl {2} -it POD -- /bin/bash`.',
      blanks: [
        { options: ['logs', 'describe', 'exec'], correct: 0, why: '`logs` zeigt die Standardausgabe des Containers.' },
        { options: ['exec', 'describe', 'logs'], correct: 1, why: '`describe pod` listet Details und Events (Scheduling, Image-Pull, Start).' },
        { options: ['describe', 'logs', 'exec'], correct: 2, why: '`exec` führt einen Befehl im Container aus – mit `-it` interaktiv.' },
      ],
      hint: 'Lesen · Beschreiben · Ausführen.',
      explain: '`logs` = was schreibt die App? `describe` = was ist der Zustand/Eventverlauf? `exec` = ich gehe hinein.',
    },
  ],
  reward: { xp: 90, credits: 30, item: 'Werkbank-Schlüssel', lore: 'Auf der Werkbank blinkt ein kleiner Cluster. Dein erster Pod läuft – und die Statusanzeige der Foundry zeigt an der Wand einen schwachen, grünen Puls. Ein Anfang.' },
  summary: [
    'minikube = lokaler Lerncluster; `minikube start --nodes=2`, prüfen mit `minikube status` und `kubectl get nodes`.',
    '`kubectl create deployment NAME --image=IMAGE` → Deployment → ReplicaSet → Pods. Der Pod-Name trägt den ReplicaSet-Hash.',
    'Untersuchen: `logs`, `describe pod`, `exec -it POD -- /bin/bash`. Aufräumen: gezielt `delete deployment`, nie blind `--all`.',
  ],
}
