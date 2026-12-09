import type { Mission } from '../../core/types'

const WEB = 'apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: web\nspec:\n  replicas: 2\n  selector:\n    matchLabels:\n      app: web\n  template:\n    metadata:\n      labels:\n        app: web\n    spec:\n      containers:\n      - name: nginx\n        image: nginx:1.18\n'

export const m41: Mission = {
  id: 'm-4-1', zoneId: 'z04', order: 1, title: 'Imperativ vs. deklarativ: Das Ziel zählt', sourceId: '1.17', difficulty: 2, minutes: 20,
  alert: 'WERKSTATT-DISTRIKT · Die Deploy-Pipeline läuft beim ersten Mal sauber durch und stirbt beim zweiten Mal mit „AlreadyExists“. Außerdem weiß niemand mehr, was live wirklich läuft.',
  briefing: 'Du kannst Kubernetes Schritt für Schritt Befehle geben – oder den gewünschten Zustand beschreiben und den Rest den Controllern überlassen. Du lernst den Unterschied, die Befehle create, replace und apply, warum „live“ und „Datei“ auseinanderlaufen (Drift) und wie ein sicherer Änderungsablauf aussieht.',
  concepts: [
    { id: 'decl.paradigm', title: 'Imperativ vs. deklarativ', skill: 'operations', summary: 'Imperativ: du gibst Schritte vor (`kubectl create/run/scale/expose`). Deklarativ: du beschreibst den Zielzustand in Manifesten, Kubernetes erreicht ihn (`kubectl apply -f`). Imperativ ist schnell, deklarativ nachvollziehbar und wiederholbar.' },
    { id: 'decl.apply', title: 'kubectl apply: anlegen oder aktualisieren', skill: 'operations', summary: '`apply` legt ein Objekt an, falls es fehlt, und aktualisiert es sonst – ein Befehl, beliebig oft wiederholbar (idempotent), auch für ganze Verzeichnisse (`-f dir/`). `create` scheitert bei einem vorhandenen Objekt (AlreadyExists), `replace` bei einem fehlenden (NotFound).' },
    { id: 'decl.drift', title: 'Drift: Live-Objekt ≠ lokale Datei', skill: 'operations', summary: 'Handänderungen am laufenden Objekt (`kubectl edit`, `scale`, `set image`) landen nicht in deiner Datei. Wahrheitsquelle sollte das Manifest im Repository sein: Datei ändern → `kubectl diff` → `kubectl apply`.' },
    { id: 'decl.when', title: 'Wann welcher Ansatz?', skill: 'operations', summary: 'Schnell etwas ausprobieren, Vorlagen erzeugen (`--dry-run=client -o yaml`) und Debugging: imperativ. Alles Dauerhafte, Geteilte, Reviewbare: deklarativ, versioniert in Git.' },
  ],
  theory: [
    {
      title: 'Zwei Denkweisen', level: 'basics',
      blocks: [
        { t: 'callout', kind: 'why', title: 'Das Problem', md: 'Ein Cluster ändert sich ständig – durch dich, deine Kolleginnen und Pipelines. Wenn jeder Handgriff ein einzelner Befehl ist, weiß später niemand mehr, **wie** der aktuelle Zustand entstand und wie man ihn **reproduziert**. Läuft ein Schritt in der Mitte schief, bleibt das System in einem Halbzustand.' },
        { t: 'compare', head: ['', 'Imperativ', 'Deklarativ'], rows: [
          ['Frage', '„Was soll ich **tun**?“', '„Wie soll es **aussehen**?“'],
          ['Beispiel', '`kubectl create deployment web --image=nginx`, `kubectl scale …`, `kubectl set image …`', '`kubectl apply -f web.yml` (Manifest beschreibt den Zielzustand)'],
          ['Wiederholbar?', 'Nein – zweiter `create` scheitert', 'Ja – `apply` ist idempotent'],
          ['Nachvollziehbar?', 'Nur im Shell-Verlauf', 'Dateien in Git: Review, Historie, Rollback'],
          ['Stärke', 'Schnell, ideal zum Ausprobieren', 'Skaliert auf viele Objekte und Teams'],
        ] },
        { t: 'text', md: 'Dahinter steckt dasselbe Prinzip wie bei den Controllern aus Sektor 1: Du legst den **Soll-Zustand** fest; Kubernetes gleicht den Ist-Zustand daran an. Manifeste sind schlicht die dauerhafte, versionierbare Form dieses Soll-Zustands.' },
        { t: 'callout', kind: 'source', title: 'Einordnung zur Quelle', md: 'Die Quelle nennt `kubectl create/run/expose` „imperativ“ und `apply -f` „deklarativ“. Das stimmt – beachte aber: `kubectl create -f datei.yml` benutzt zwar eine Datei, ist aber trotzdem ein **imperativer** Befehl („lege an!“) und scheitert beim zweiten Aufruf. Entscheidend ist der **Befehl**, nicht, ob eine Datei beteiligt ist.' },
      ],
    },
    {
      title: 'create, replace, apply', level: 'basics',
      blocks: [
        { t: 'compare', head: ['Befehl', 'Objekt fehlt', 'Objekt existiert'], rows: [
          ['`kubectl create -f web.yml`', 'wird angelegt', '**Fehler** `AlreadyExists`'],
          ['`kubectl replace -f web.yml`', '**Fehler** `NotFound`', 'wird durch die Datei ersetzt'],
          ['`kubectl apply -f web.yml`', 'wird angelegt', 'wird aktualisiert (nur das Nötige)'],
        ] },
        { t: 'text', md: '`apply` ist **idempotent**: Du kannst es zehnmal hintereinander ausführen – das Ergebnis ist dasselbe, nachfolgende Läufe melden `unchanged`. Genau das brauchst du in Pipelines. Es akzeptiert auch **mehrere Dateien oder ein ganzes Verzeichnis**: `kubectl apply -f manifests/` (mit `-R` auch Unterordner).' },
        { t: 'code', lang: 'bash', code: 'kubectl apply -f web.yml          # deployment.apps/web created\nkubectl apply -f web.yml          # deployment.apps/web unchanged\nkubectl create -f web.yml         # Error from server (AlreadyExists) …\nkubectl apply -f manifests/       # alle Dateien im Verzeichnis' },
        { t: 'diagram', id: 'kubectl-lab', variant: 'empty', caption: 'Das Labor kennt keine Dateien aus dem Browser – die Aufgaben dieser Mission stellen dir welche bereit.' },
        { t: 'callout', kind: 'pitfall', title: 'replace ist kein Update-Befehl für Neues', md: '`replace` ersetzt ein **bestehendes** Objekt vollständig durch die Datei – ohne Drei-Wege-Vergleich (dazu in Mission 2). Gibt es das Objekt noch nicht, schlägt es mit `NotFound` fehl. Mit `--force` löscht es das Objekt und legt es neu an – das unterbricht laufende Pods, benutze es mit Bedacht.' },
      ],
    },
    {
      title: 'Drift: Wenn live und Datei auseinanderlaufen', level: 'basics',
      blocks: [
        { t: 'text', md: '`kubectl edit deployment web` öffnet ein **Live-Objekt** im Editor – inklusive zusätzlicher Felder wie `status`, `uid` oder `resourceVersion`, die der Cluster pflegt. Es ist **nicht** die Datei, aus der du das Objekt erstellt hast. Speicherst du, ist die Änderung sofort live – aber **nirgends sonst festgehalten**: Deine lokale Datei und das Repository kennen sie nicht. Das nennt man **Drift**.' },
        { t: 'steps', steps: [
          { title: 'Manifest ändern', md: 'Im Repository, per Pull Request – so ist die Änderung reviewbar.' },
          { title: 'Vorschau', md: '`kubectl diff -f web.yml` zeigt, **was sich live ändern würde**, ohne etwas zu verändern.' },
          { title: 'Anwenden', md: '`kubectl apply -f web.yml`.' },
          { title: 'Prüfen', md: '`kubectl rollout status deployment/web` bzw. `kubectl get pods`.' },
        ] },
        { t: 'callout', kind: 'source', title: 'Präzisierung zur Quelle', md: 'Die Quelle empfiehlt als „besseren Weg“, `kubectl edit` und danach `kubectl replace -f` zu kombinieren. Das ist missverständlich: `edit` wirkt **sofort** auf das Live-Objekt, danach `replace` mit der lokalen Datei würde diese Änderung wieder **überschreiben**. Der saubere Weg ist: **nur die Datei ändern** und **`kubectl apply`** nutzen (Git bleibt Wahrheitsquelle). `edit` taugt für schnelle Notfall-Korrekturen – danach die Datei nachziehen.' },
        { t: 'callout', kind: 'internal', title: 'Was `edit` sonst noch zeigt', md: 'Im Editor siehst du `status`, `resourceVersion` und andere vom Cluster verwaltete Felder. Ändere nur Felder unter `spec`; die Quelle erwähnt zu Recht, dass das Live-Objekt „zusätzliche Felder“ hat.' },
      ],
    },
    {
      title: 'Wann welcher Ansatz – und Vorlagen erzeugen', level: 'advanced',
      blocks: [
        { t: 'text', md: 'Die Faustregel der Quelle stimmt: **schnell etwas starten** → imperativ; **komplexe, dauerhafte Anforderungen** → deklarativ. Beides lässt sich verbinden: Lass dir mit `--dry-run=client -o yaml` ein Manifest **erzeugen** (siehe Sektor 2), speichere es und pflege es künftig deklarativ.' },
        { t: 'code', lang: 'bash', code: '# Vorlage erzeugen, nichts anlegen\nkubectl expose pod redis --port 6379 --name redis-service --dry-run=client -o yaml > redis-svc.yml\nkubectl create service clusterip redis --tcp=6379:6379 --dry-run=client -o yaml\n# danach deklarativ\nkubectl apply -f redis-svc.yml' },
        { t: 'callout', kind: 'source', title: 'Zur Quelle', md: 'Beide `redis`-Beispiele erzeugen einen ClusterIP-Service auf Port 6379. `expose pod` übernimmt die **Labels des Pods als Selektor**; `create service clusterip` setzt dagegen den Selektor `app=redis` – er passt nur, wenn der Pod dieses Label trägt. Prüfe daher bei beiden Varianten mit `kubectl get endpoints`, ob Backends gefunden werden (Sektor 3).' },
        { t: 'callout', kind: 'best', title: 'Praxis', md: 'Manifeste gehören in **Git**; Änderungen laufen über Review. Pipelines führen `kubectl apply` (oder spezialisierte Werkzeuge wie Helm/Kustomize, später in diesem Spiel) aus. Imperative Befehle bleiben das Werkzeug für Erkundung und Debugging.' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm41-c1', kind: 'classify', concepts: ['decl.paradigm'],
      prompt: 'Sortiere die Befehle: imperativ oder deklarativ?',
      categories: ['Imperativ', 'Deklarativ'],
      items: [
        { text: 'kubectl create deployment web --image=nginx', cat: 0, why: 'Ein Befehl mit allen Angaben als Flags – „lege an!“.' },
        { text: 'kubectl scale deployment web --replicas=5', cat: 0, why: 'Eine einzelne Handlung am Live-Objekt.' },
        { text: 'kubectl apply -f web.yml', cat: 1, why: 'Zielzustand in der Datei; Kubernetes ermittelt den Weg.' },
        { text: 'kubectl apply -f manifests/', cat: 1, why: 'Dasselbe für ein ganzes Verzeichnis.' },
        { text: 'kubectl create -f web.yml', cat: 0, why: 'Trotz Datei imperativ: „lege an!“ – scheitert, wenn es das Objekt schon gibt.' },
        { text: 'kubectl replace -f web.yml', cat: 0, why: 'Imperativ: „ersetze das vorhandene Objekt!“' },
      ],
      hint: 'Beachte `create -f` und `replace -f`: Datei allein macht einen Befehl nicht deklarativ.',
      explain: 'Deklarativ ist `apply`. `create`, `replace`, `scale`, `set image` sind Anweisungen, auch wenn eine Datei im Spiel ist.',
    },
    {
      id: 'm41-c2', kind: 'lab', concepts: ['decl.apply', 'decl.paradigm'],
      prompt: 'Die Datei `web.yml` beschreibt das Deployment `web` (2 Replikas). Deine Pipeline führt sie immer wieder aus. Wende sie so an, dass der Befehl **beliebig oft wiederholbar** ist – und führe ihn zweimal aus. Betrachte mit `cat web.yml`, was in der Datei steht.',
      seed: { files: { 'web.yml': { text: WEB, kind: 'Deployment' } } },
      goals: [
        { text: 'Deployment `web` läuft mit 2 Replikas', goal: { t: 'deploy', name: 'web', image: 'nginx:1.18', replicas: 2 } },
        { text: 'Die Datei wurde mit `kubectl apply -f web.yml` angewendet', goal: { t: 'ran', re: '^kubectl apply -f web\\.yml$' } },
        { text: 'Das Objekt trägt die last-applied-Annotation (wurde deklarativ angelegt)', goal: { t: 'annotated', name: 'web', has: true } },
      ],
      solution: ['cat web.yml', 'kubectl apply -f web.yml', 'kubectl apply -f web.yml'],
      hint: '`create -f` würde beim zweiten Mal scheitern. Welcher Befehl legt an **oder** aktualisiert?',
      explain: '`apply` legt an (`created`) und meldet beim zweiten Lauf `unchanged`. Zusätzlich speichert es die angewendete Konfiguration als Annotation – darauf baut Mission 2 auf.',
    },
    {
      id: 'm41-c3', kind: 'lab', concepts: ['decl.apply', 'decl.drift'],
      prompt: 'Eine Pipeline hat `web` bereits ausgerollt (nginx 1.18). Jetzt soll nginx **1.19** laufen – **über die Datei**, nicht per `set image`. Ändere die Datei mit `sed -i \'s/nginx:1.18/nginx:1.19/\' web.yml`, prüfe mit `kubectl diff -f web.yml`, wende sie an.',
      seed: { files: { 'web.yml': { text: WEB, kind: 'Deployment' } } },
      goals: [
        { text: 'Das Deployment läuft mit nginx:1.19 und 2 Replikas', goal: { t: 'deploy', name: 'web', image: 'nginx:1.19', replicas: 2 } },
        { text: 'Du hast die Änderung mit `kubectl diff -f web.yml` geprüft', goal: { t: 'ran', re: '^kubectl diff -f web\\.yml$' } },
      ],
      solution: ['kubectl apply -f web.yml', "sed -i 's/nginx:1.18/nginx:1.19/' web.yml", 'kubectl diff -f web.yml', 'kubectl apply -f web.yml'],
      hint: 'Zuerst muss das Objekt existieren (`apply`), dann Datei ändern, `diff`, erneut `apply`.',
      explain: 'Die Datei bleibt Wahrheitsquelle: ändern → `diff` (Vorschau) → `apply`. Im Gegensatz zu `kubectl set image` ist die Änderung damit dokumentiert und reproduzierbar.',
    },
    {
      id: 'm41-c4', kind: 'terminal', concepts: ['decl.drift', 'decl.apply'],
      prompt: 'Bevor du `web.yml` anwendest, willst du **sehen, was sich im Cluster ändern würde** – ohne etwas zu verändern. Welcher Befehl?',
      accept: ['^kubectl diff -f web\\.ya?ml$', '^kubectl diff --filename[= ]web\\.ya?ml$'],
      example: 'kubectl diff -f web.yml',
      output: 'diff -u -N live/apps.v1.Deployment.default.web merged/apps.v1.Deployment.default.web\n-        image: nginx:1.18\n+        image: nginx:1.19',
      near: [{ re: '^kubectl apply -f web\\.ya?ml --dry-run', msg: '`--dry-run` simuliert zwar, zeigt aber keinen Unterschied zum Live-Zustand. Der Befehl für den Vergleich heißt `diff`.' }, { re: '^kubectl get ', msg: '`get` zeigt den Ist-Zustand, vergleicht ihn aber nicht mit deiner Datei.' }],
      hint: 'Ein Unterschiedsbefehl – wie das Unix-Werkzeug.',
      explain: '`kubectl diff -f datei` vergleicht Datei und Live-Objekt (Exit-Code 1 bei Unterschieden, praktisch in Pipelines).',
    },
    {
      id: 'm41-c5', kind: 'order', concepts: ['decl.drift', 'decl.when'],
      prompt: 'Bringe den sicheren deklarativen Änderungsablauf in die richtige Reihenfolge.',
      items: ['Manifest im Repository ändern (Pull Request, Review)', '`kubectl diff -f …` prüfen', '`kubectl apply -f …` ausführen', 'Ergebnis kontrollieren (`rollout status`, `get pods`)'],
      hint: 'Erst ändern und prüfen, dann anwenden, dann kontrollieren.',
      explain: 'Ändern → Vorschau → anwenden → verifizieren. Die Datei im Repository bleibt die einzige Wahrheitsquelle.',
    },
    {
      id: 'm41-c6', kind: 'fill', concepts: ['decl.apply', 'decl.paradigm'],
      prompt: 'Vervollständige die Aussagen zum Verhalten der Befehle.',
      template: 'Wenn das Objekt schon existiert, scheitert {0}. Wenn es nicht existiert, scheitert {1}. Der Befehl, der in beiden Fällen funktioniert und beliebig oft wiederholbar ist, heißt {2}.',
      blanks: [
        { options: ['kubectl create', 'kubectl apply', 'kubectl get'], correct: 0, why: '`create` meldet `AlreadyExists`.' },
        { options: ['kubectl replace', 'kubectl apply', 'kubectl create'], correct: 0, why: '`replace` meldet `NotFound`.' },
        { options: ['kubectl apply', 'kubectl create --force', 'kubectl edit'], correct: 0, why: '`apply` ist idempotent.' },
      ],
      hint: 'Anlegen scheitert bei Vorhandenem, Ersetzen bei Fehlendem.',
      explain: 'create ↔ AlreadyExists, replace ↔ NotFound, apply ↔ beides geht.',
    },
  ],
  quiz: [
    {
      id: 'm41-q1', kind: 'diagnose', concepts: ['decl.apply', 'decl.paradigm'],
      prompt: 'Eine CI-Pipeline läuft beim ersten Mal grün, beim zweiten Lauf rot. Finde die Ursache.',
      scenario: 'Der Deploy-Schritt lautet `kubectl create -f web.yml`. Im Log steht „Error from server …“.',
      needClues: 2,
      commands: [
        { label: 'cat pipeline.sh', re: '^cat pipeline\\.sh$', out: '#!/bin/sh\nkubectl create -f web.yml\nkubectl rollout status deployment/web', clue: true },
        { label: 'kubectl get deployment web', re: '^kubectl get (deployment|deploy) web$', out: 'NAME   READY   UP-TO-DATE   AVAILABLE   AGE\nweb    2/2     2            2           3h', clue: true },
        { label: 'tail pipeline.log', re: '^tail pipeline\\.log$', out: 'Error from server (AlreadyExists): error when creating "web.yml": deployments.apps "web" already exists', clue: true },
        { label: 'kubectl get nodes', re: '^kubectl get nodes?$', out: 'NAME   STATUS   ROLES           AGE   VERSION\nw-01   Ready    <none>          3d    v1.30.0' },
      ],
      question: 'Was ist das richtige Vorgehen?',
      options: [
        { text: '`create -f` ist imperativ und scheitert bei existierenden Objekten → in der Pipeline `kubectl apply -f web.yml` verwenden.', why: '' },
        { text: 'Das Deployment vor jedem Lauf löschen.', why: 'Das unterbricht laufende Pods – unnötig, `apply` macht genau das Richtige.' },
        { text: 'Den Cluster neu starten.', why: 'Der Cluster ist gesund (Pods 2/2).' },
        { text: 'Die Datei umbenennen.', why: 'Der Name der Datei spielt keine Rolle; es geht um den Objektnamen im Manifest.' },
      ],
      correct: 0, hint: 'Der Fehler steht im Log: das Objekt gibt es schon.', explain: '`AlreadyExists` ist die Signatur von `create` bei Wiederholung. `apply` löst das idempotent.',
    },
    {
      id: 'm41-q2', kind: 'multi', concepts: ['decl.drift', 'decl.when'],
      prompt: 'Welche Aussagen sind richtig?',
      options: [
        { text: 'Änderungen via `kubectl edit` sind sofort live, stehen aber nicht in deiner lokalen Datei.', correct: true, why: 'Das ist Drift.' },
        { text: 'Für schnelle Experimente ist der imperative Weg völlig in Ordnung.', correct: true, why: 'Er ist schnell; für Dauerhaftes lohnen Manifeste.' },
        { text: '`kubectl replace -f` legt Objekte an, wenn sie fehlen.', correct: false, why: 'Es scheitert mit NotFound.' },
        { text: 'Die Datei, die `kubectl edit` öffnet, ist exakt die Datei, aus der das Objekt erstellt wurde.', correct: false, why: 'Es ist das Live-Objekt mit zusätzlichen Feldern wie status.' },
      ],
      hint: 'Zwei Aussagen beschreiben Drift/Werkzeugwahl, zwei verwechseln Befehle.',
      explain: 'Edit verändert nur das Live-Objekt; replace braucht ein vorhandenes Objekt; imperativ ist gut zum Ausprobieren.',
    },
    {
      id: 'm41-q3', kind: 'choice', concepts: ['decl.when', 'decl.paradigm'],
      prompt: 'Du brauchst ein YAML-Gerüst für einen ClusterIP-Service, willst aber noch nichts anlegen. Was ist der beste Weg?',
      options: [
        { text: '`kubectl expose … --dry-run=client -o yaml` (bzw. `kubectl create service … --dry-run=client -o yaml`) ausführen und die Ausgabe als Datei speichern.', why: '' },
        { text: 'Den Service anlegen und danach mit `kubectl edit` die Datei exportieren.', why: '`edit` exportiert nichts und legt das Objekt schon an.' },
        { text: '`kubectl replace --dry-run` verwenden.', why: '`replace` benötigt eine Datei und ein vorhandenes Objekt.' },
        { text: 'Gar nicht – YAML kann man nicht erzeugen.', why: 'Doch: `--dry-run=client -o yaml`.' },
      ],
      correct: 0, hint: 'Simulieren, Ergebnis als YAML ausgeben.', explain: '`--dry-run=client -o yaml` verbindet schnelle imperative Erzeugung mit deklarativer Pflege.',
    },
  ],
  reward: { xp: 150, credits: 40, item: 'Zielzustands-Chip', lore: 'Die Werkstatt summt: Statt Handgriffen liegen jetzt Beschreibungen auf der Werkbank. Doch eine Zeile im Wartungsjournal macht dich stutzig – „angewendet, aber von wem, und was war vorher?“' },
  summary: [
    'Imperativ = Schritte (`create`, `scale`, `set image`), deklarativ = Zielzustand (`apply -f`). `create -f` bleibt imperativ.',
    '`apply` legt an oder aktualisiert und ist idempotent (auch für Verzeichnisse); `create` → AlreadyExists, `replace` → NotFound.',
    'Handänderungen (`edit`, `scale`) erzeugen Drift. Sicherer Weg: Datei ändern → `kubectl diff` → `kubectl apply`.',
  ],
}
