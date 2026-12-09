import type { Mission } from '../../core/types'
import type { ImageDef } from '../../core/types'

const WEBAPP: ImageDef = { entrypoint: ['python', 'app.py'], server: true, http: { port: 8080, routes: { '/': { status: 200, body: 'hello' }, '/healthz': { status: 200, body: 'ok' }, '/ready': { status: 200, body: 'ok' } }, breakAfter: 60 } }
const SLOW: ImageDef = { ...WEBAPP, http: { ...WEBAPP.http!, breakAfter: undefined, startDelay: 60 } }
const DEADLOCK = 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: webapp\nspec:\n  containers:\n  - name: webapp\n    image: webapp\n    ports:\n    - containerPort: 8080\n'
const SLOWPOD = 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: webapp\n  labels:\n    app: webapp\nspec:\n  containers:\n  - name: webapp\n    image: webapp\n    ports:\n    - containerPort: 8080\n'
const CHECKER = 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: checker\nspec:\n  containers:\n  - name: app\n    image: busybox\n    command: ["sh", "-c", "sleep 3600"]\n    livenessProbe:\n      exec:\n        command: ["/bin/sh", "-c", "ps aux | grep my_application_process"]\n      periodSeconds: 5\n'

export const m93: Mission = {
  id: 'm-9-3', zoneId: 'z09', order: 3, title: 'Self-Healing: Probes und Restart-Policy', sourceId: '4.7', difficulty: 3, minutes: 40,
  alert: 'SYMBIOSE-LABOR · Die Anwendung läuft – laut Status. Doch sie antwortet nicht mehr, und niemand merkt es. Das Labor braucht Sensoren, die Kubernetes sagen, wann etwas kaputt ist und wann es noch nicht bereit ist.',
  briefing: 'Kubernetes heilt auf drei Ebenen: **ReplicaSets** ersetzen verschwundene Pods, das **kubelet** startet abgestürzte Container neu (**restartPolicy**), und **Probes** erkennen Anwendungen, die zwar laufen, aber nicht mehr funktionieren. Du lernst **Liveness** (Neustart) und **Readiness** (kein Verkehr), die Zeitparameter, das Muster der Quelle samt ihren Fehlern – und beobachtest alles im Simulator **über die Zeit**.',
  concepts: [
    { id: 'heal.controller', title: 'Selbstheilung auf drei Ebenen', skill: 'workloads', summary: '**ReplicaSet/Deployment** sorgen dafür, dass genug **Pods** laufen (Pod weg → neuer Pod). Das **kubelet** startet abgestürzte **Container** nach `restartPolicy` neu. **Probes** (Liveness/Readiness) erkennen Anwendungen, die laufen, aber nicht mehr funktionieren. Die Quelle nennt ReplicaSets **und Replication Controllers**; der RC ist der Vorgänger – heute nimmt man Deployments/ReplicaSets.' },
    { id: 'heal.liveness', title: 'Liveness-Probe: lebt der Container noch?', skill: 'workloads', summary: 'Das **kubelet** prüft regelmäßig per `exec` (Befehl, Exit 0 = gesund), `httpGet` (Status 200–399) oder `tcpSocket` (Port offen). Fällt sie **`failureThreshold`-mal in Folge** durch, wird der **Container neu gestartet** (`RESTARTS` steigt, Event `Unhealthy`/`Killing`). Sie rettet **festgefahrene** Anwendungen (Deadlock), die noch laufen, aber nicht mehr antworten.' },
    { id: 'heal.readiness', title: 'Readiness-Probe: darf er Verkehr bekommen?', skill: 'workloads', summary: 'Schlägt sie fehl, bleibt der Container **am Leben**, der Pod wird aber **nicht bereit** (`READY 0/1`) und **aus den Endpoints** des Services genommen – bis sie wieder gelingt. Beim Start gilt ein Pod erst nach der ersten erfolgreichen Prüfung als bereit. Auch Rolling Updates (Sektor 7) warten auf Bereitschaft.' },
    { id: 'heal.timing', title: 'Zeitparameter der Probes', skill: 'workloads', summary: '`initialDelaySeconds` (Standard 0), `periodSeconds` (10), `timeoutSeconds` (1), `successThreshold` (1; bei Liveness/Startup **muss** es 1 sein), `failureThreshold` (3). Bis zum Neustart vergehen etwa `initialDelaySeconds + periodSeconds × failureThreshold`. Zu kurze Verzögerung tötet langsam startende Apps – dafür gibt es die **Startup-Probe** (nicht in der Quelle).' },
    { id: 'heal.restart', title: 'restartPolicy und CrashLoopBackOff', skill: 'troubleshooting', summary: '`restartPolicy` (am **Pod**): **`Always`** (Standard) startet Container immer neu, **`OnFailure`** nur bei Exit ≠ 0, **`Never`** nie. Wiederholte Neustarts bremst das kubelet mit wachsender Wartezeit (10 s, 20 s, 40 s … bis 5 min): Status **`CrashLoopBackOff`**. `kubectl logs --previous` zeigt den **vorherigen** Lauf.' },
    { id: 'heal.pitfalls', title: 'Typische Fallen bei Probes', skill: 'troubleshooting', summary: '`ps aux | grep NAME` **findet sich selbst** (der grep-Prozess steht in der Liste) → die Probe ist immer erfolgreich; Abhilfe: `grep [N]AME`. Liveness-Probes, die von **externen Abhängigkeiten** abhängen, können ganze Flotten gleichzeitig neu starten. Falscher Port/Pfad, zu kurze Verzögerung, falsche Einrückung (Probe-Felder gehören **in** die Probe).' },
  ],
  theory: [
    {
      title: 'Selbstheilung auf drei Ebenen', level: 'basics',
      blocks: [
        { t: 'callout', kind: 'why', title: 'Das Problem', md: 'Ein Pod kann auf drei Arten „kaputt“ sein: **verschwunden** (Node weg, gelöscht), **abgestürzt** (Prozess beendet) oder **festgefahren** (Prozess läuft, antwortet aber nicht mehr). Für jeden Fall hat Kubernetes einen eigenen Mechanismus.' },
        { t: 'compare', head: ['Ebene', 'Wer?', 'Erkennt', 'Reaktion'], rows: [
          ['Pod weg', 'ReplicaSet / Deployment (Controller Manager)', 'Anzahl Pods < gewünscht', 'neuer Pod'],
          ['Container beendet', 'kubelet, `restartPolicy`', 'Prozess endet (Exit-Code)', 'Container neu starten (Backoff)'],
          ['Anwendung festgefahren', 'kubelet, **Liveness-Probe**', 'Prüfung schlägt wiederholt fehl', 'Container neu starten'],
          ['noch nicht / nicht mehr bereit', 'kubelet, **Readiness-Probe**', 'Prüfung schlägt fehl', 'Pod aus Service-Endpoints nehmen'],
        ] },
        { t: 'callout', kind: 'source', title: 'Hinweis zur Quelle', md: 'Die Quelle nennt „Replica Sets und Replication Controllers“. Der **ReplicationController** ist der Vorgänger des ReplicaSets (Gleichheits- statt Mengen-Selektoren) und wird nicht mehr empfohlen – in der Praxis legt man **Deployments** an, die ReplicaSets verwalten. Die ausführliche Fehlerbehandlung (Neustarts, Probes) macht das **kubelet**, nicht der Controller.' },
        { t: 'diagram', id: 'probe-sim', caption: 'Stelle Probes ein, lasse die Zeit laufen und beobachte READY, STATUS, RESTARTS und die Events – der Simulator führt das echte Pod-Modell aus.' },
      ],
    },
    {
      title: 'Liveness und Readiness', level: 'basics',
      blocks: [
        { t: 'code', lang: 'yaml', code: 'livenessProbe:\n  exec:\n    command:\n    - /bin/sh\n    - -c\n    - ps aux | grep my_application_process\n  initialDelaySeconds: 10     # ← in der Quelle zu weit links (siehe unten)\n  periodSeconds: 30', caption: 'Liveness-Beispiel der Quelle (Einrückung hier korrigiert)' },
        { t: 'code', lang: 'yaml', code: 'readinessProbe:\n  httpGet:\n    path: /health\n    port: 8080\n  initialDelaySeconds: 5\n  periodSeconds: 10', caption: 'Readiness-Beispiel der Quelle' },
        { t: 'callout', kind: 'source', title: 'Zwei Fehler im Liveness-Beispiel der Quelle', md: '**① Einrückung:** `initialDelaySeconds` und `periodSeconds` stehen in der Quelle **auf der Ebene von `livenessProbe`** statt **darunter** – dann sind es keine Probe-Einstellungen, sondern unbekannte Container-Felder (der API-Server lehnt die Datei ab). **② `ps aux | grep my_application_process`** liefert **immer Erfolg (Exit 0)**: Die Prozessliste enthält auch den **grep-Prozess selbst** (und die `sh -c`-Zeile), und beide enthalten den Suchbegriff. Die Probe merkt also nie, wenn die Anwendung weg ist. Besser: `grep [m]y_application_process` (die eckigen Klammern verhindern den Selbsttreffer) oder ein echter Gesundheitsendpunkt.' },
        { t: 'compare', head: ['Handler', 'Gesund, wenn …', 'Typisch für'], rows: [
          ['`exec`', 'der Befehl im Container mit **Exit 0** endet', 'Prozess-/Datei-Prüfungen'],
          ['`httpGet`', 'Antwort mit **Status 200–399**', 'Webanwendungen (`/healthz`)'],
          ['`tcpSocket`', 'der **Port** Verbindungen annimmt', 'Datenbanken, einfache Server'],
        ] },
        { t: 'callout', kind: 'internal', title: 'Wer prüft?', md: 'Das **kubelet** auf dem Node führt die Probes aus (nicht der API-Server und nicht der Controller). Das Ergebnis steht in Pod-Status und Events: `kubectl describe pod` zeigt `Liveness probe failed: …`, `Killing` und die Probe-Einstellungen (`Liveness: http-get … delay=… period=…`).' },
        { t: 'callout', kind: 'best', title: 'Liveness und Readiness trennen', md: 'Liveness fragt „**Ist der Prozess kaputt (nur ein Neustart hilft)?**“, Readiness „**Kann er gerade Anfragen bedienen?**“. Hängt die **Liveness**-Probe an einer externen Datenbank, schicken sich bei deren Ausfall **alle** Pods gegenseitig in den Neustart. Solche Abhängigkeiten gehören höchstens in die **Readiness**.' },
      ],
    },
    {
      title: 'Zeitparameter', level: 'advanced',
      blocks: [
        { t: 'compare', head: ['Feld', 'Standard', 'Bedeutung'], rows: [
          ['`initialDelaySeconds`', '0', 'Wartezeit nach Containerstart bis zur ersten Prüfung'],
          ['`periodSeconds`', '10', 'Abstand der Prüfungen'],
          ['`timeoutSeconds`', '1', 'maximale Antwortzeit je Prüfung'],
          ['`successThreshold`', '1', 'Erfolge in Folge für „gesund/bereit“ (Liveness/Startup: **muss 1 sein**)'],
          ['`failureThreshold`', '3', 'Fehlschläge in Folge bis „ungesund/nicht bereit“'],
        ] },
        { t: 'text', md: 'Rechenbeispiel: `initialDelaySeconds: 10`, `periodSeconds: 5`, `failureThreshold: 3` → frühestens nach ca. **10 + 5 × 3 = 25 s** wird ein festgefahrener Container neu gestartet. Braucht die App **40 s** zum Hochfahren, **tötet** die Liveness-Probe sie vor dem Start – immer wieder.' },
        { t: 'callout', kind: 'source', title: 'Ergänzung: Startup-Probe (nicht in der Quelle)', md: 'Die **Startup-Probe** läuft **zuerst**; Liveness und Readiness sind bis zu ihrem ersten Erfolg ausgesetzt. Mit z. B. `failureThreshold: 30` und `periodSeconds: 10` darf die App bis zu 5 Minuten starten – danach gelten wieder die strengen Liveness-Werte. Sie löst das Problem langsamer Starts, ohne die Fehlererkennung im Betrieb zu verzögern.' },
        { t: 'code', lang: 'yaml', code: 'startupProbe:\n  httpGet: { path: /healthz, port: 8080 }\n  periodSeconds: 10\n  failureThreshold: 30       # bis zu 300 s Startzeit\nlivenessProbe:\n  httpGet: { path: /healthz, port: 8080 }\n  periodSeconds: 5\n  failureThreshold: 3        # danach schnelle Erkennung', caption: 'Startup + Liveness' },
      ],
    },
    {
      title: 'restartPolicy, Backoff, Fehlersuche', level: 'advanced',
      blocks: [
        { t: 'compare', head: ['restartPolicy', 'Neustart bei Exit 0', 'Neustart bei Exit ≠ 0', 'Typischer Einsatz'], rows: [
          ['`Always` (Standard)', 'ja → `CrashLoopBackOff`', 'ja', 'Dienste (Deployments erlauben nur dies)'],
          ['`OnFailure`', 'nein → `Completed`', 'ja', 'Jobs, die erst bei Erfolg enden sollen'],
          ['`Never`', 'nein → `Completed`', 'nein → `Error`', 'einmalige Aufgaben'],
        ] },
        { t: 'text', md: 'Die `restartPolicy` gilt für den **ganzen Pod** (alle Container). Wiederholte Neustarts verzögert das kubelet exponentiell: **10 s, 20 s, 40 s … bis 5 Minuten** (zurückgesetzt nach 10 Minuten stabilem Lauf) – daher **`CrashLoopBackOff`**. Ein Programm, das **sauber endet**, ist bei `Always` also nicht „fertig“, sondern „abgestürzt“.' },
        { t: 'code', lang: 'bash', code: 'kubectl get pods                       # RESTARTS zählt Neustarts der Container\nkubectl describe pod webapp             # Liveness: …  Last State: Terminated (Exit 137)  Events: Unhealthy, Killing\nkubectl logs webapp --previous          # Ausgabe des vorherigen Laufs\nsleep 60                                # Simulator: Zeit vergehen lassen', caption: 'Beobachten (im Labor lässt `sleep N` die Simulationszeit vergehen)' },
        { t: 'callout', kind: 'debug', title: 'Exit 137', md: 'Ein von der Liveness-Probe beendeter Container zeigt `Exit Code: 137` (SIGKILL = 128 + 9). `Reason: Error`, aber kein Anwendungsfehler im Log – das Kubelet hat ihn **beendet**. Die Events nennen den Grund: `Liveness probe failed: HTTP probe failed with statuscode: 500`.' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm93-c1', kind: 'yaml', concepts: ['heal.timing', 'heal.liveness', 'heal.readiness'],
      prompt: 'Der Pod soll Liveness (`/healthz`) und Readiness (`/ready`) prüfen, wird aber abgelehnt bzw. prüft falsch. Die App lauscht auf **8080**. Finde die **drei** Fehler.',
      code: 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: webapp\nspec:\n  containers:\n  - name: webapp\n    image: webapp\n    ports:\n    - containerPort: 8080\n    livenessProbe:\n      httpGet:\n        path: /healthz\n        port: 8080\n    initialDelaySeconds: 10\n    periodSeconds: 30\n    readinessProbe:\n      httpGet:\n        path: /ready\n        port: 80',
      bugs: [
        { line: 15, why: '`initialDelaySeconds` gehört **in** die Probe (auf die Ebene von `httpGet`) – so wie in der Quelle steht es auf Container-Ebene und wird abgelehnt (unbekanntes Feld).', fixes: ['    initialDelaySeconds: 10', '      initialDelaySeconds: 10', '        initialDelaySeconds: 10'], fix: 1 },
        { line: 16, why: 'Auch `periodSeconds` muss unter `livenessProbe` stehen (Ebene von `httpGet`).', fixes: ['    periodSeconds: 30', '      periodSeconds: 30', '        periodSeconds: 30'], fix: 1 },
        { line: 20, why: 'Die Readiness-Probe prüft **Port 80**, die App lauscht auf **8080**: Die Prüfung scheitert immer – der Pod würde nie bereit.', fixes: ['        port: 80', '        port: 8080', '        port: http'], fix: 1 },
      ],
      hint: 'Zwei Felder stehen zu weit links, und ein Port passt nicht zur Anwendung.',
      explain: 'Probe-Einstellungen (`initialDelaySeconds`, `periodSeconds` …) stehen **innerhalb** der Probe – die Quelle hat das falsch eingerückt. Und: Die Probe muss genau dort prüfen, wo die Anwendung lauscht.',
    },
    {
      id: 'm93-c2', kind: 'lab', concepts: ['heal.liveness', 'heal.restart', 'heal.controller'],
      prompt: 'Der Pod `webapp` (`webapp.yml`) läuft, bleibt aber nach etwa einer Minute **festgefahren**: Der Endpunkt `/healthz` antwortet nur noch mit 500. Wende die Datei an, warte (`sleep 90`) und prüfe mit `kubectl exec webapp -- wget -qO- http://localhost:8080/healthz` den Zustand – während `get pods` weiter `1/1 Running`, `RESTARTS 0` zeigt. Ergänze mit `sed -i` hinter `- containerPort: 8080` eine **Liveness-Probe** (`httpGet /healthz` auf 8080, `periodSeconds: 5`), lösche den Pod, lege ihn neu an, lass Zeit vergehen (`sleep 120`) und sieh, dass das kubelet den Container neu startet.',
      seed: { images: { webapp: WEBAPP }, files: { 'webapp.yml': { text: DEADLOCK, kind: 'Pod' } } },
      goals: [
        { text: 'Du hast den kaputten Endpunkt geprüft', goal: { t: 'ran', re: '^kubectl exec webapp -- wget .*healthz' } },
        { text: 'Der Pod hat eine Liveness-Probe auf `/healthz`', goal: { t: 'probe', pod: 'webapp', kind: 'liveness', path: '/healthz' } },
        { text: 'Der Container wurde neu gestartet', goal: { t: 'podRestarts', pod: 'webapp', min: 1 } },
        { text: 'Du hast die Logs des vorherigen Laufs gelesen', goal: { t: 'ran', re: '^kubectl logs webapp (--previous|-p)$' } },
      ],
      solution: ['kubectl apply -f webapp.yml', 'sleep 90', 'kubectl exec webapp -- wget -qO- http://localhost:8080/healthz', 'kubectl get pods', 'kubectl delete pod webapp', "sed -i 's/- containerPort: 8080/- containerPort: 8080\\n    livenessProbe:\\n      httpGet:\\n        path: /healthz\\n        port: 8080\\n      periodSeconds: 5/' webapp.yml", 'kubectl apply -f webapp.yml', 'sleep 120', 'kubectl get pods', 'kubectl describe pod webapp', 'kubectl logs webapp --previous'],
      hint: 'Die Probe gehört unter den Container (Ebene von `image`/`ports`). Ohne Probe sieht Kubernetes nur, dass der Prozess läuft.',
      explain: 'Ohne Liveness-Probe bleibt die festgefahrene Anwendung `Running` – für Kubernetes lebt der Prozess ja. Mit Probe schlägt `/healthz` dreimal in Folge fehl; das kubelet beendet den Container (Exit 137, Event `Killing`) und startet ihn neu: `RESTARTS` steigt.',
    },
    {
      id: 'm93-c3', kind: 'lab', concepts: ['heal.readiness', 'heal.timing'],
      prompt: 'Der Pod `webapp` (`webapp.yml`) braucht etwa **60 Sekunden** zum Hochfahren; der Service `web` leitet auf ihn. Wende die Datei an und prüfe `describe svc web`: Der Pod steht **sofort** in den Endpoints, obwohl er noch gar nicht antwortet. Ergänze mit `sed -i` hinter `- containerPort: 8080` eine **Readiness-Probe** (`httpGet /ready` auf 8080, `periodSeconds: 5`), lösche den Pod und lege ihn neu an. Prüfe `get pods` (zuerst `0/1`) und lass Zeit vergehen (`sleep 90`): Jetzt ist er erst nach dem Start bereit und im Service.',
      seed: { images: { webapp: SLOW }, services: [{ name: 'web', port: 80, targetPort: 8080, selector: { app: 'webapp' } }], files: { 'webapp.yml': { text: SLOWPOD, kind: 'Pod' } } },
      goals: [
        { text: 'Du hast die Endpoints des Services angesehen', goal: { t: 'ran', re: '^kubectl describe (svc|service) web$' } },
        { text: 'Der Pod hat eine Readiness-Probe auf `/ready`', goal: { t: 'probe', pod: 'webapp', kind: 'readiness', path: '/ready' } },
        { text: 'Der Pod ist bereit (1/1)', goal: { t: 'podReady', pod: 'webapp', ready: '1/1' } },
        { text: 'Der Service hat genau einen Endpoint', goal: { t: 'endpoints', svc: 'web', n: 1 } },
      ],
      solution: ['kubectl apply -f webapp.yml', 'kubectl describe svc web', 'kubectl delete pod webapp', "sed -i 's/- containerPort: 8080/- containerPort: 8080\\n    readinessProbe:\\n      httpGet:\\n        path: /ready\\n        port: 8080\\n      periodSeconds: 5/' webapp.yml", 'kubectl apply -f webapp.yml', 'kubectl get pods', 'kubectl describe svc web', 'sleep 90', 'kubectl get pods', 'kubectl describe svc web'],
      hint: 'Die Readiness-Probe gehört in den Container. Anfangs ist der Pod `0/1` – das ist gewollt.',
      explain: 'Ohne Readiness-Probe gilt der Pod als bereit, sobald der Prozess läuft – der Service schickt Anfragen an eine App, die noch hochfährt. Mit der Probe bleibt er **bis zum ersten Erfolg** außerhalb der Endpoints; der Container wird dabei **nicht** neu gestartet.',
    },
    {
      id: 'm93-c4', kind: 'lab', concepts: ['heal.pitfalls', 'heal.liveness'],
      prompt: 'Der Pod `checker` (`checker.yml`) prüft per Liveness-Probe `ps aux | grep my_application_process` – die Anwendung `my_application_process` läuft in diesem Container gar nicht. Wende ihn an, lass Zeit vergehen (`sleep 120`) und stelle fest: `RESTARTS 0`, der Pod gilt als gesund. Sieh dir mit `kubectl exec checker -- ps aux` die Prozessliste an. Mache die Probe mit der Klammer-Schreibweise `grep [m]y_application_process` treffsicher (`sed -i`), lösche den Pod, lege ihn neu an und beobachte, dass das kubelet ihn jetzt neu startet.',
      seed: { files: { 'checker.yml': { text: CHECKER, kind: 'Pod' } } },
      goals: [
        { text: 'Du hast die Prozessliste angesehen', goal: { t: 'ran', re: '^kubectl exec checker -- ps( aux)?$' } },
        { text: 'Die Probe nutzt die Klammer-Schreibweise', goal: { t: 'ran', re: '^sed -i .*\\[m\\]y_application_process' } },
        { text: 'Die Probe erkennt den fehlenden Prozess: Neustart', goal: { t: 'podRestarts', pod: 'checker', min: 1 } },
      ],
      solution: ['kubectl apply -f checker.yml', 'sleep 120', 'kubectl get pods', 'kubectl exec checker -- ps aux', 'kubectl delete pod checker', "sed -i 's/grep my_application_process/grep [m]y_application_process/' checker.yml", 'kubectl apply -f checker.yml', 'sleep 120', 'kubectl get pods'],
      hint: 'Die Prozessliste enthält auch den `grep`-Prozess selbst – mit seinem Suchbegriff. `[m]y_…` passt auf `my_…`, steht aber selbst nicht als `my_…` in der Liste.',
      explain: '`ps aux | grep NAME` trifft immer sich selbst: Die Probe endet mit Exit 0, auch wenn die Anwendung fehlt. Mit `grep [n]ame` passt das Muster nicht mehr auf die eigene Befehlszeile – die Probe schlägt nun korrekt fehl und löst den Neustart aus. (Noch besser: ein echter Gesundheitsendpunkt.)',
    },
    {
      id: 'm93-c5', kind: 'terminal', concepts: ['heal.restart', 'heal.liveness'],
      prompt: 'Der Container im Pod `webapp` wurde von der Liveness-Probe neu gestartet. Zeige die **Logs des vorherigen Laufs**.',
      accept: ['^kubectl logs webapp (-p|--previous)$', '^kubectl logs (-p|--previous) webapp$', '^kubectl logs pod/webapp (-p|--previous)$'],
      example: 'kubectl logs webapp --previous',
      output: '[webapp] listening on :8080',
      near: [{ re: '^kubectl logs webapp$', msg: 'Das zeigt den **aktuellen** (neuen) Lauf – für den abgebrochenen brauchst du `--previous`.' }, { re: '^kubectl describe', msg: '`describe` zeigt Zustand und Events, aber nicht die Ausgabe des vorherigen Laufs.' }],
      hint: '`kubectl logs POD --previous` (kurz `-p`).',
      explain: 'Nach einem Neustart sind die Logs des alten Containers nur mit `--previous` erreichbar – wichtig, wenn man die Ursache eines Absturzes oder Kills sucht.',
    },
    {
      id: 'm93-c6', kind: 'classify', concepts: ['heal.liveness', 'heal.readiness'],
      prompt: 'Zu welcher Probe passt die Beschreibung?',
      categories: ['Liveness-Probe', 'Readiness-Probe', 'Startup-Probe'],
      items: [
        { text: 'Schlägt sie wiederholt fehl, startet das kubelet den Container neu', cat: 0, why: 'Neustart ist die Reaktion auf Liveness.' },
        { text: 'Schlägt sie fehl, bekommt der Pod keinen Service-Verkehr mehr – ohne Neustart', cat: 1, why: 'Readiness steuert nur die Endpoints.' },
        { text: 'Erkennt eine Anwendung, die noch läuft, aber nicht mehr antwortet (Deadlock)', cat: 0, why: 'Dafür ist Liveness gedacht.' },
        { text: 'Setzt Liveness und Readiness aus, bis eine sehr langsam startende Anwendung einmal erfolgreich war', cat: 2, why: 'Startup-Probe (nicht in der Quelle).' },
        { text: 'Sorgt dafür, dass ein frisch gestarteter Pod erst `READY 1/1` wird, wenn z. B. der Cache gefüllt ist', cat: 1, why: 'Bereitschaft nach dem Hochfahren.' },
        { text: 'Erlaubt z. B. `failureThreshold: 30` mit `periodSeconds: 10` für bis zu 5 Minuten Startzeit', cat: 2, why: 'Viel Zeit zum Starten, ohne später die Liveness-Reaktion zu verlangsamen.' },
      ],
      hint: 'Neustart, Verkehr oder Startphase?',
      explain: 'Liveness → Neustart; Readiness → Endpoints; Startup → schützt die Startphase vor den beiden anderen.',
    },
    {
      id: 'm93-c7', kind: 'fill', concepts: ['heal.timing', 'heal.readiness'],
      prompt: 'Der Pod soll aus dem Service genommen werden, wenn `/ready` **dreimal in Folge** fehlschlägt; geprüft wird **alle 10 Sekunden**.',
      template: 'containers:\n- name: webapp\n  image: webapp\n  {0}:\n    httpGet:\n      path: /ready\n      port: 8080\n    initialDelaySeconds: 5\n    {1}: 10\n    {2}: 3',
      blanks: [
        { options: ['readinessProbe', 'readyProbe', 'healthProbe'], correct: 0, why: '`readinessProbe` steuert die Aufnahme in die Endpoints.' },
        { options: ['periodSeconds', 'interval', 'period'], correct: 0, why: '`periodSeconds` ist der Abstand der Prüfungen.' },
        { options: ['failureThreshold', 'retries', 'maxFailures'], correct: 0, why: '`failureThreshold` – Fehlschläge in Folge (Standard 3).' },
      ],
      hint: 'Namen der Felder: `…Probe`, `…Seconds`, `…Threshold`.',
      explain: '`readinessProbe` mit `periodSeconds` und `failureThreshold` (jeweils innerhalb der Probe) – nach 3 × 10 s Fehlschlag gilt der Pod als nicht bereit.',
    },
    {
      id: 'm93-c8', kind: 'order', concepts: ['heal.restart', 'heal.liveness', 'heal.pitfalls'],
      prompt: 'Eine Liveness-Probe erkennt eine festgefahrene Anwendung. Bringe die Ereignisse in die richtige Reihenfolge.',
      items: [
        'Das kubelet ruft die Probe regelmäßig auf (alle `periodSeconds`)',
        'Die Probe schlägt `failureThreshold`-mal in Folge fehl (Standard 3)',
        'Das kubelet beendet den Container (Event `Killing`, Exit-Code 137)',
        'Der Container wird gemäß `restartPolicy` neu gestartet, `RESTARTS` steigt',
        'Erst wenn die Readiness-Probe wieder gelingt, ist der Pod wieder in den Endpoints',
      ],
      hint: 'Prüfen → mehrfach durchfallen → beenden → neu starten → bereit werden.',
      explain: 'Ein einzelner Fehlschlag genügt nicht (`failureThreshold`). Nach dem Kill startet das kubelet neu; der Pod wird erst wieder bereit, wenn die Readiness-Prüfung des neuen Containers erfolgreich war.',
    },
    {
      id: 'm93-c9', kind: 'flow', concepts: ['heal.controller', 'heal.readiness', 'heal.liveness'],
      prompt: 'Verknüpfe mit den Sektoren 1 und 3: Klicke bei jeder Aufgabe die zuständige Komponente an.',
      steps: [
        { text: 'Wer führt die Liveness- und Readiness-Probes im Container aus?', actor: 'kubelet', why: 'Das kubelet des Nodes prüft die Container seiner Pods.' },
        { text: 'Wer stoppt und startet den Prozess im Container tatsächlich neu?', actor: 'runtime', why: 'Das kubelet weist an, die Container Runtime führt aus (CRI).' },
        { text: 'Wer entfernt einen nicht bereiten Pod aus den Endpoints des Services?', actor: 'cm', why: 'Der Endpoints-/EndpointSlice-Controller im Controller Manager pflegt die Backend-Liste anhand der Pod-Bereitschaft.' },
        { text: 'Wer sorgt dafür, dass ein **verschwundener** Pod ersetzt wird, damit die gewünschte Replikazahl stimmt?', actor: 'cm', why: 'Der ReplicaSet-Controller gleicht Soll und Ist ab (Sektor 1).' },
        { text: 'Wer leitet Pakete nur noch an die Pods in der Endpoint-Liste weiter?', actor: 'proxy', why: 'kube-proxy (Sektor 3) programmiert die Weiterleitung anhand der Endpoints.' },
      ],
      hint: 'Prüfen = Node; Listen/Replikate = Controller; Weiterleitung = kube-proxy.',
      explain: 'Probes sind Sache des **kubelet**; was daraus folgt (Endpoint-Liste, Ersatz-Pods) entscheiden die **Controller**, und kube-proxy setzt es im Netzwerk um.',
    },
    {
      id: 'm93-c10', kind: 'multi', concepts: ['heal.timing', 'heal.pitfalls', 'heal.controller'],
      prompt: 'Welche Aussagen über Probes und Selbstheilung stimmen?',
      options: [
        { text: 'Standardwerte: `periodSeconds: 10`, `failureThreshold: 3`.', correct: true, why: 'Dazu `timeoutSeconds: 1`, `successThreshold: 1`.' },
        { text: 'Ist `initialDelaySeconds` kürzer als die Startzeit der App, kann die Liveness-Probe sie immer wieder beenden.', correct: true, why: 'Klassische Ursache für Neustart-Schleifen (Abhilfe: längere Verzögerung oder Startup-Probe).' },
        { text: 'Eine fehlgeschlagene Readiness-Probe startet den Container neu.', correct: false, why: 'Sie nimmt den Pod nur aus den Endpoints.' },
        { text: 'Eine Liveness-Probe sollte nicht von einer externen Datenbank abhängen – sonst können alle Pods gleichzeitig neu starten.', correct: true, why: 'Ein Ausfall der Abhängigkeit würde die ganze Flotte treffen.' },
        { text: 'Liveness und Readiness müssen immer denselben Endpunkt prüfen.', correct: false, why: 'Getrennte Endpunkte sind sinnvoll: „Prozess kaputt?“ gegenüber „bereit für Anfragen?“.' },
        { text: 'Ein ReplicaSet ersetzt **verschwundene Pods**; abgestürzte **Container** startet das kubelet.', correct: true, why: 'Zwei verschiedene Ebenen der Selbstheilung.' },
      ],
      hint: 'Readiness ≠ Neustart; Liveness nicht an externe Abhängigkeiten binden.',
      explain: 'Defaults, Wirkung der Verzögerung, Trennung der Aufgaben von Liveness/Readiness und die Arbeitsteilung zwischen ReplicaSet (Pods) und kubelet (Container).',
    },
  ],
  quiz: [
    {
      id: 'm93-q1', kind: 'diagnose', concepts: ['heal.timing', 'heal.liveness', 'heal.pitfalls'],
      prompt: 'Der Pod `report` startet nie dauerhaft: `RESTARTS` steigt ständig, obwohl die Anwendung keine Fehler meldet. Finde die Ursache.',
      scenario: 'Der Pod hat eine Liveness-Probe (`httpGet /healthz`, `initialDelaySeconds: 5`, `periodSeconds: 5`, `failureThreshold: 3`). Das Team sagt: „Die App läuft einwandfrei, wenn man sie lässt.“',
      needClues: 3,
      commands: [
        { label: 'kubectl get pod report', re: '^kubectl get pods? report$', out: 'NAME     READY   STATUS    RESTARTS      AGE\nreport   0/1     Running   9 (30s ago)   14m', clue: true },
        { label: 'kubectl describe pod report', re: '^kubectl describe pod report$', out: 'Last State: Terminated  Reason: Error  Exit Code: 137\nEvents:\n  Warning  Unhealthy  Liveness probe failed: Get "http://10.244.1.7:8080/healthz": dial tcp 10.244.1.7:8080: connect: connection refused\n  Normal   Killing    Container report failed liveness probe, will be restarted', clue: true },
        { label: 'kubectl logs report --previous', re: '^kubectl logs report (-p|--previous)$', out: 'INFO  building search index … (takes about 40s)\nINFO  index 60% done', clue: true },
        { label: 'kubectl get nodes', re: '^kubectl get nodes?$', out: 'NAME       STATUS   ROLES           AGE\nminikube   Ready    control-plane   3d' },
        { label: 'kubectl get svc', re: '^kubectl get (svc|services?)$', out: 'NAME     TYPE        CLUSTER-IP    PORT(S)   AGE\nreport   ClusterIP   10.96.8.9     80/TCP    14m' },
      ],
      question: 'Was ist die Ursache, und wie behebst du sie?',
      options: [
        { text: 'Die App braucht ~40 s zum Start, die Liveness-Probe beginnt nach 5 s und tötet sie nach ~20 s. Abhilfe: Startup-Probe (oder deutlich größeres `initialDelaySeconds`).', why: '' },
        { text: 'Die App hat einen Programmfehler und stürzt von selbst ab; ein neues Image muss gebaut werden.', why: 'Exit 137 und das Event `Killing` zeigen: Das kubelet hat den Container beendet, er ist nicht abgestürzt.' },
        { text: 'Der Node hat zu wenig Speicher (OOM); der Pod muss auf einen anderen Node.', why: 'Es gibt keinen OOM-Hinweis; das Event nennt die Liveness-Probe.' },
        { text: 'Die Readiness-Probe fehlt; ohne sie startet der Container nie richtig.', why: 'Readiness startet nichts neu – hier handelt die Liveness-Probe.' },
      ],
      correct: 0,
      hint: 'Rechne: Verzögerung + Periode × Schwelle – und vergleiche mit der Startzeit im Log.',
      explain: '5 s + 5 s × 3 = ca. 20 s bis zum Kill; die App braucht 40 s. `connection refused` heißt nur: Sie lauscht noch nicht. Eine Startup-Probe gibt der App Zeit, ohne die spätere Erkennung zu verlangsamen.',
    },
    {
      id: 'm93-q2', kind: 'choice', concepts: ['heal.readiness', 'heal.controller'],
      prompt: 'Die Readiness-Probe eines Pods schlägt dauerhaft fehl. Was passiert?',
      options: [
        { text: 'Der Pod bleibt am Leben (kein Neustart), wird aber `READY 0/1` und aus den Endpoints des Services genommen.', why: '' },
        { text: 'Das kubelet startet den Container neu, bis die Probe gelingt.', why: 'Das tut die **Liveness**-Probe.' },
        { text: 'Der ReplicaSet-Controller löscht den Pod und legt einen neuen an.', why: 'Der Pod existiert und gilt aus Sicht des ReplicaSets als vorhanden – er ist nur nicht bereit.' },
        { text: 'Der Pod wechselt in den Status `Failed`.', why: 'Er bleibt `Running`, nur nicht bereit.' },
      ],
      correct: 0,
      hint: 'Readiness steuert den Verkehr – nicht das Leben.',
      explain: 'Readiness entscheidet nur über die Aufnahme in die Endpoints. Neustarts sind Sache der Liveness-Probe bzw. der `restartPolicy`.',
    },
    {
      id: 'm93-q3', kind: 'multi', concepts: ['heal.restart', 'heal.controller'],
      prompt: 'Welche Aussagen zu **`restartPolicy`** stimmen?',
      options: [
        { text: '`Always` (Standard) startet einen beendeten Container immer neu – auch bei Exit-Code 0.', correct: true, why: 'Ein sauber endendes Programm landet so in `CrashLoopBackOff`.' },
        { text: '`OnFailure` startet nur bei Exit-Code ≠ 0 neu; bei Exit 0 endet der Pod als `Completed`.', correct: true, why: 'Passend für Jobs.' },
        { text: '`Never` startet nie neu: Exit 0 → `Completed`, Exit ≠ 0 → `Error`.', correct: true, why: 'Einmalige Aufgaben.' },
        { text: 'Jeder Container eines Pods kann eine eigene `restartPolicy` haben.', correct: false, why: 'Die `restartPolicy` gilt für den ganzen Pod (Ausnahme: native Sidecars mit eigener Einstellung).' },
        { text: 'Mit `restartPolicy: Never` legt das ReplicaSet automatisch einen Ersatz-Container im selben Pod an.', correct: false, why: 'Ersatz-**Pods** erzeugt der Controller nur, wenn ein Pod verschwindet; Container-Neustarts sind Sache des kubelet.' },
      ],
      hint: 'Pod-weit; Exit-Code entscheidet bei `OnFailure`.',
      explain: 'Drei Werte, ein Geltungsbereich (Pod) – und eine klare Arbeitsteilung: Das kubelet startet Container neu, Controller ersetzen Pods.',
    },
  ],
  reward: { xp: 360, credits: 110, item: 'Heil-Sensor', lore: 'Das Labor erkennt jetzt, wann etwas tot ist und wann es nur noch nicht bereit ist. Die Symbiose-Muster sind komplett – Zeit für die Prüfung der Wächterin des Labors.' },
  summary: [
    'Selbstheilung auf drei Ebenen: **ReplicaSet** (Pods), **kubelet/restartPolicy** (Container), **Probes** (Anwendungs-Gesundheit). ReplicationController ist der Vorgänger des ReplicaSets.',
    '**Liveness** → fehlgeschlagen = Container wird **neu gestartet** (Exit 137, `Killing`). **Readiness** → fehlgeschlagen = Pod **aus den Endpoints**, kein Neustart. **Startup** schützt langsame Starts.',
    'Handler: `exec` (Exit 0), `httpGet` (200–399), `tcpSocket`. Defaults: `initialDelay 0`, `period 10`, `timeout 1`, `success 1`, `failure 3`.',
    '`restartPolicy`: `Always` (Standard) / `OnFailure` / `Never`; Backoff 10 s … 5 min = `CrashLoopBackOff`; `logs --previous`.',
    'Quellfehler: Probe-Felder gehören **in** die Probe (Einrückung); `ps aux | grep X` trifft **sich selbst** → `grep [X]…` oder echter Gesundheitsendpunkt; Liveness nicht an externe Abhängigkeiten binden.',
  ],
}
