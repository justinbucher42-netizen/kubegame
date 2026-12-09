import type { Mission } from '../../core/types'

export const m22: Mission = {
  id: 'm-2-2', zoneId: 'z02', order: 2, title: 'Pods: Die Kapseln der Foundry', sourceId: '1.9', difficulty: 2, minutes: 16,
  alert: 'FERTIGUNGSBAND 1 · Ein Auftrag verlangt, einen Container „direkt auf einen Node zu stellen“. Das System verweigert ihn: Container kommen nur in Kapseln – Pods.',
  briefing: 'Alles, was Kubernetes ausführt, steckt in einem Pod. Du lernst, was ein Pod ist, was seine Container teilen, wie du ihn skalierst – und wie man ein Pod-Manifest liest und schreibt.',
  concepts: [
    { id: 'pod.basics', title: 'Pod als kleinste Einheit', skill: 'workloads', summary: 'Ein Pod kapselt einen oder mehrere Container und ist das kleinste Objekt, das du in Kubernetes erzeugst. Skalieren heißt: mehr Pods (nicht mehr Container im selben Pod). Ein Pod läuft immer vollständig auf einem Node.' },
    { id: 'pod.shared', title: 'Was Container im Pod teilen', skill: 'workloads', summary: 'Container desselben Pods teilen Netzwerk (eine IP, `localhost`), können Volumes teilen und werden gemeinsam geplant, gestartet und beendet. Mehrere Container nutzt man für eng gekoppelte Hilfsaufgaben.' },
    { id: 'pod.yaml', title: 'Pod-Manifest: apiVersion, kind, metadata, spec', skill: 'workloads', summary: 'Jedes Manifest hat vier Felder auf oberster Ebene. `metadata` ist ein Dictionary (name, labels …), `spec.containers` eine Liste. Erzeugen mit `kubectl create -f datei.yml`.' },
  ],
  theory: [
    {
      title: 'Warum Pods?', level: 'basics',
      blocks: [
        { t: 'callout', kind: 'why', title: 'Das Problem', md: 'Docker-Images liegen bereit, der Cluster läuft – aber Kubernetes startet Container **nicht direkt auf Nodes**. Es kapselt sie in **Pods**. Ein Pod ist eine einzelne Instanz einer Anwendung und das **kleinste Objekt**, das du in Kubernetes anlegen kannst.' },
        { t: 'diagram', id: 'pod-anatomy', caption: 'Ein Pod mit zwei Containern. Klicke auf die Container.' },
        { t: 'text', md: '**Skalieren** heißt: **weitere Pods** starten – nicht weitere Container in denselben Pod packen. Reicht der Platz auf dem Node nicht, kommen die neuen Pods auf **andere Nodes**; fehlen Ressourcen im Cluster, fügst du Nodes hinzu.' },
        { t: 'callout', kind: 'source', title: 'Präzisierung zur Quelle', md: 'Die Quelle sagt, Pods und Container hätten eine „1-zu-1-Beziehung“. Das ist der **häufigste Fall**, aber keine Regel: Ein Pod **kann** mehrere Container enthalten (siehe nächste Seite). Und: Die Einführungsseite behauptet, Container könnten „mehrere Maschinen überspannen“ – für die Container **eines Pods** stimmt das **nicht**: Ein **Pod läuft nie über mehrere Nodes verteilt**, alle seine Container laufen zusammen auf einem Node.' },
      ],
    },
    {
      title: 'Mehrere Container in einem Pod', level: 'basics',
      blocks: [
        { t: 'text', md: 'Mehrere Container gehören dann in einen Pod, wenn sie **eng zusammenarbeiten**: etwa eine Web-App und ein Helfer, der hochgeladene Dateien verarbeitet. Sie werden **gemeinsam erzeugt und gemeinsam beendet**, weil sie ein gemeinsames Schicksal haben.' },
        { t: 'compare', head: ['Geteilt im Pod', 'Eigen pro Container'], rows: [
          ['Netzwerk: eine IP-Adresse, gemeinsame Ports', 'Image / Programm'],
          ['`localhost` – Container erreichen sich darüber', 'Eigenes Dateisystem (Image-Schichten)'],
          ['Volumes, die du beiden Containern einbindest', 'Eigener Prozess'],
          ['Planung auf **einen** Node, gemeinsamer Lebenszyklus', 'Eigene Ressourcenangaben (Requests/Limits)'],
        ] },
        { t: 'callout', kind: 'best', title: 'Faustregel', md: 'Standard: **ein Container pro Pod**. Zusätzliche Container nur, wenn sie wirklich zusammen leben müssen (Helfer, Log-Sammler …). Unabhängig skalierende Teile (Web und Datenbank) gehören in **getrennte** Pods. Muster dafür vertiefst du in Sektor 09.' },
        { t: 'callout', kind: 'source', title: 'Präzisierung zur Quelle', md: 'Die Quelle sagt: „Stirbt ein Container, stirbt auch der Helfer.“ Das ist vereinfacht. Pods werden zusammen geplant und gestartet; was bei Container-Ausfällen passiert, steuert die **Restart-Policy** des Pods (Standard Always: das kubelet startet einen beendeten Container neu). Entscheidend ist: Sie leben im **selben Pod** und teilen sich Node und Netzwerk.' },
      ],
    },
    {
      title: 'Ein Pod per YAML beschreiben', level: 'basics',
      blocks: [
        { t: 'text', md: 'Schnell geht es imperativ: `kubectl run nginx --image nginx` startet einen Pod, `kubectl get pods` zeigt ihn. (Der Webserver ist dabei nicht von außen erreichbar – das ist Thema von Sektor 06.) Für wiederholbare Setups beschreibst du Objekte als **YAML-Manifest**.' },
        { t: 'diagram', id: 'yaml-anatomy', variant: 'pod', caption: 'Ein Pod-Manifest. Klicke die Abschnitte an.' },
        { t: 'code', lang: 'bash', code: 'kubectl create -f pod-definition.yml\nkubectl get pods' },
        { t: 'callout', kind: 'internal', title: 'Die vier Pflichtfelder', md: 'Jede Definition hat **apiVersion**, **kind**, **metadata**, **spec**. apiVersion und kind sind einfache Strings; metadata ist ein **Dictionary**; containers unter spec ist eine **Liste** – jedes Element beginnt mit `-`.' },
        { t: 'callout', kind: 'source', title: 'Präzisierung zur Quelle', md: 'In der Quelle steht, `kind` sei (wie `metadata`) ein Dictionary – gemeint ist **metadata**; `kind` ist ein String. Außerdem: „Labels sind Pflichtfelder“ stimmt für einen **einzelnen Pod nicht**; nötig ist nur metadata.name. Labels sind aber die Grundlage für Selektoren (ReplicaSets, Services) und sollten gesetzt werden. Und unter metadata darfst du mehr als name und labels ergänzen (z. B. namespace, annotations); **frei wählbar** sind nur die Schlüssel in `labels`.' },
        { t: 'callout', kind: 'pitfall', title: 'Typische Fehler', md: '`kind: pod` (klein) wird abgelehnt – **Groß-/Kleinschreibung zählt**. Fehlt bei containers der Listenstrich -, ist das YAML ungültig für das Schema. Und eingerückt wird **mit Leerzeichen, nie mit Tabs**.' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm22-c1', kind: 'classify', concepts: ['pod.shared'],
      prompt: 'Zwei Container laufen im selben Pod. Was teilen sie – und was hat jeder für sich?',
      categories: ['Geteilt im Pod', 'Pro Container eigen'],
      items: [
        { text: 'IP-Adresse und Ports', cat: 0, why: 'Ein Pod hat genau eine IP; alle Container nutzen denselben Netzwerk-Namespace.' },
        { text: 'Erreichbarkeit untereinander über `localhost`', cat: 0, why: 'Folge des gemeinsamen Netzwerks.' },
        { text: 'Der Node, auf dem sie laufen', cat: 0, why: 'Ein Pod wird nie auf mehrere Nodes verteilt.' },
        { text: 'Ein eingebundenes gemeinsames Volume', cat: 0, why: 'Volumes können mehreren Containern eines Pods eingebunden werden.' },
        { text: 'Das Container-Image', cat: 1, why: 'Jeder Container hat sein eigenes Image.' },
        { text: 'Der Prozess im Container', cat: 1, why: 'Jeder Container hat seinen eigenen Prozessbaum.' },
      ],
      hint: 'Netzwerk, Volumes und Node sind Sache des Pods; Image und Prozess gehören zum einzelnen Container.',
      explain: 'Der Pod ist die gemeinsame „Umgebung“ (Netzwerk, Node, optionale Volumes); jeder Container bringt Image und Prozess selbst mit.',
    },
    {
      id: 'm22-c2', kind: 'yaml', concepts: ['pod.yaml'],
      prompt: 'Dieses Pod-Manifest wird von `kubectl create -f` abgelehnt. Markiere die fehlerhaften Zeilen und wähle jeweils die korrekte Zeile.',
      code: 'apiVersion: v1\nkind: pod\nmetadata:\n  name: myapp-pod\n  labels:\n    app: myapp\nspec:\n  container:\n  - name: nginx-container\n    image: nginx',
      bugs: [
        { line: 2, why: '`kind` unterscheidet Groß-/Kleinschreibung: Das Objekt heißt `Pod`.', fixes: ['kind: Pod', 'kind: pod', 'kind: POD'], fix: 0 },
        { line: 8, why: 'Das Feld heißt `containers` (Plural) und ist eine Liste. Ein unbekanntes Feld wie `container` lehnt die API ab.', fixes: ['  container:', '  containers:', '  Containers:'], fix: 1 },
      ],
      hint: 'Ein Fehler betrifft die Schreibweise eines Werts, der andere den Namen eines Feldes.',
      explain: 'Der Objekttyp heißt `Pod` (groß); das Feld unter `spec` heißt `containers` (Plural) und enthält eine Liste (`- name: …`).',
    },
    {
      id: 'm22-c3', kind: 'terminal', concepts: ['pod.basics'],
      prompt: 'Starte schnell einen Pod namens `nginx` aus dem Image `nginx` – ohne Manifest.',
      accept: ['^kubectl run nginx --image[= ]nginx$'],
      example: 'kubectl run nginx --image=nginx',
      output: 'pod/nginx created',
      near: [
        { re: '^kubectl create deployment', msg: 'Das erzeugt ein **Deployment** (mit ReplicaSet). Gefragt ist ein einzelner Pod: `kubectl run`.' },
        { re: '^kubectl run nginx$', msg: 'Es fehlt das Image. Es kommt aus dem Docker-Hub, sobald du `--image` angibst.' },
      ],
      hint: '`kubectl run NAME --image=IMAGE`',
      explain: '`kubectl run nginx --image=nginx` legt einen einzelnen Pod an (ohne ReplicaSet – er wird also nicht automatisch ersetzt, wenn er stirbt).',
    },
    {
      id: 'm22-c4', kind: 'terminal', concepts: ['pod.yaml'],
      prompt: 'Die Datei `pod-definition.yml` ist fertig. Erzeuge daraus den Pod.',
      accept: ['^kubectl (create|apply) -f[ =]pod-definition\\.ya?ml$'],
      example: 'kubectl create -f pod-definition.yml',
      output: 'pod/myapp-pod created',
      near: [{ re: '^kubectl get', msg: '`get` zeigt nur an. Zum Erzeugen aus einer Datei brauchst du `create -f` (oder `apply -f`).' }, { re: '^kubectl run', msg: '`run` baut einen Pod aus Argumenten. Hier soll die Datei benutzt werden: `-f`.' }],
      hint: '`-f` steht für `--filename`.',
      explain: '`kubectl create -f pod-definition.yml` liest das Manifest und legt das Objekt an.',
    },
    {
      id: 'm22-c5', kind: 'fill', concepts: ['pod.basics', 'pod.shared'],
      prompt: 'Vervollständige die Regeln für Skalierung und Pod-Aufbau.',
      template: 'Um eine Anwendung zu skalieren, startest du mehr {0}. Passen sie nicht mehr auf den Node, landen sie auf {1} – ein einzelner Pod wird nie {2}.',
      blanks: [
        { options: ['Pods', 'Container im selben Pod', 'Images'], correct: 0, why: 'Skalieren = weitere Pod-Instanzen.' },
        { options: ['anderen Nodes', 'demselben Node trotzdem', 'dem Control Plane'], correct: 0, why: 'Der Scheduler verteilt Pods auf Nodes mit freien Ressourcen.' },
        { options: ['auf mehrere Nodes verteilt', 'in Container zerlegt', 'neu benannt'], correct: 0, why: 'Alle Container eines Pods laufen zusammen auf einem Node.' },
      ],
      hint: 'Pod ist die Einheit der Skalierung; sie ist unteilbar.',
      explain: 'Skalierung bedeutet mehr Pods – verteilt über Nodes. Ein Pod selbst ist unteilbar und bleibt auf einem Node.',
    },
    {
      id: 'm22-c6', kind: 'flow', concepts: ['pod.basics', 'api.flow', 'sched.role', 'kubelet.role'],
      prompt: 'Verknüpfe mit Sektor 1: Was passiert nach `kubectl run nginx --image=nginx`? Klicke bei jedem Schritt die zuständige Komponente an.',
      steps: [
        { text: 'Wer nimmt die Anfrage entgegen, prüft sie und schreibt das Pod-Objekt (ohne Node) in den Zustandsspeicher?', actor: 'api', why: 'Der API-Server ist das einzige Gateway zu etcd.' },
        { text: 'Wer bemerkt den Pod ohne Node und wählt den Node aus?', actor: 'sched', why: 'Der Scheduler entscheidet über die Platzierung.' },
        { text: 'Wer auf dem gewählten Worker startet daraufhin die Container des Pods?', actor: 'kubelet', why: 'Das kubelet setzt die Pod-Spezifikation über die Runtime um.' },
      ],
      hint: 'Annehmen · Platzieren · Ausführen.',
      explain: 'API-Server speichert → Scheduler platziert → kubelet startet. Der ganze Pod landet auf **einem** Node.',
    },
  ],
  quiz: [
    {
      id: 'm22-q1', kind: 'choice', concepts: ['pod.shared'],
      prompt: 'Ein Log-Helfer-Container soll den Webserver im selben Pod auf Port 80 abfragen. Welche Adresse nutzt er?',
      options: [
        { text: '`localhost:80`', why: '' },
        { text: 'Die Node-IP und ein zufälliger Port', why: 'Das ist nicht nötig: Im Pod teilen sich beide Container das Netzwerk.' },
        { text: 'Die IP des ReplicaSets', why: 'ReplicaSets haben keine IP.' },
        { text: 'Das geht nicht, Container im selben Pod sind netzwerkisoliert.', why: 'Das Gegenteil ist der Fall: Sie teilen sich den Netzwerk-Namespace.' },
      ],
      correct: 0, hint: 'Gleiches Netzwerk-Namespace.', explain: 'Container im selben Pod erreichen sich über `localhost`; sie teilen IP und Ports (und müssen sich daher auch Ports aufteilen).',
    },
    {
      id: 'm22-q2', kind: 'multi', concepts: ['pod.basics', 'pod.shared'],
      prompt: 'Welche Aussagen über Pods sind korrekt?',
      options: [
        { text: 'Der Pod ist das kleinste Objekt, das du in Kubernetes direkt erzeugst.', correct: true, why: 'Container selbst werden nicht einzeln deployt.' },
        { text: 'Ein Pod kann mehrere Container enthalten.', correct: true, why: 'Z. B. App plus Hilfscontainer.' },
        { text: 'Ein Pod kann seine Container auf zwei verschiedene Nodes verteilen.', correct: false, why: 'Alle Container eines Pods laufen zusammen auf einem Node.' },
        { text: 'Zum Skalieren fügt man dem vorhandenen Pod weitere Container hinzu.', correct: false, why: 'Skaliert wird mit weiteren Pods.' },
      ],
      hint: 'Zwei Aussagen widersprechen dem Prinzip „Pod = unteilbare Einheit, Skalierung über Pods“.',
      explain: 'Pod = unteilbare Einheit auf einem Node; mehrere Container möglich; Skalierung = mehr Pods.',
    },
    {
      id: 'm22-q3', kind: 'choice', concepts: ['pod.yaml'],
      prompt: 'Welche Aussage über die vier Top-Level-Felder eines Manifests stimmt?',
      options: [
        { text: '`metadata` ist ein Dictionary, `spec.containers` eine Liste.', why: '' },
        { text: '`kind` ist ein Dictionary, `metadata` ein String.', why: 'Umgekehrt: `kind` ist ein String, `metadata` ein Dictionary.' },
        { text: '`labels` müssen bei jedem Pod gesetzt sein, sonst startet er nicht.', why: 'Pflicht ist nur `metadata.name`. Labels brauchst du für Selektoren.' },
        { text: '`apiVersion` ist für alle Objekte immer `v1`.', why: 'Es hängt vom Objekt ab: Pod `v1`, Deployment/ReplicaSet `apps/v1`.' },
      ],
      correct: 0, hint: 'Denke an die Datenstruktur hinter jedem Feld.', explain: 'apiVersion/kind: Strings · metadata: Dictionary · spec: objektabhängig, bei Pods mit einer Liste `containers`.',
    },
  ],
  reward: { xp: 110, credits: 35, item: 'Pod-Schablone', lore: 'Die Schablone passt in die Aussparung des Fließbands – und plötzlich surren die ersten Kapseln durch die Halle. Doch jede Kapsel ist einzeln und verletzlich: Fällt eine aus, fehlt sie.' },
  summary: [
    'Pod = kleinste Einheit; ein oder mehrere Container, eine IP, `localhost`, optionale gemeinsame Volumes – immer auf **einem** Node.',
    'Skalieren = mehr Pods, nicht mehr Container im selben Pod.',
    'Manifest: `apiVersion`, `kind`, `metadata` (Dictionary), `spec` – bei Pods `containers` als Liste. `kubectl create -f datei.yml`.',
  ],
}
