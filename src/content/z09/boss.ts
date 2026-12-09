import type { Boss, ImageDef } from '../../core/types'

const GATE = 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: gate\nspec:\n  volumes:\n  - name: logs\n    emptyDir: {}\n  initContainers:\n  - name: wait\n    image: busybox:1.28\n    command: [\'sh\', \'-c\', \'until nslookup vault; do echo waiting for vault; sleep 2; done;\']\n  containers:\n  - name: app\n    image: busybox\n    command: ["sh", "-c", "echo started > /var/log/app.log; sleep 3600"]\n    volumeMounts:\n    - name: logs\n      mountPath: /var/log\n  - name: shipper\n    image: busybox\n    command: ["sh", "-c", "tail -F /var/log/app.log"]\n    volumeMounts:\n    - name: logs\n      mountPath: /var/log\n'
const BROKEN = 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: gate\nspec:\n  volumes:\n  - name: logs\n    emptyDir: {}\n  initContainer:\n  - name: wait\n    image: busybox:1.28\n    command: [\'sh\', \'-c\', \'until nslookup vault; do sleep 2; done\']\n  containers:\n  - name: app\n    image: nginx\n    ports:\n    - containerPort: 80\n  - name: shipper\n    image: nginx\n    volumeMounts:\n    - name: logs\n      mountPath: /var/log'
const REACTOR: ImageDef = { entrypoint: ['python', 'app.py'], server: true, http: { port: 8080, routes: { '/': { status: 200, body: 'hello' }, '/healthz': { status: 200, body: 'ok' }, '/ready': { status: 200, body: 'ok' } }, startDelay: 60 } }
const REACTOR_POD = 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: reactor\n  labels:\n    app: reactor\nspec:\n  containers:\n  - name: reactor\n    image: reactor\n    ports:\n    - containerPort: 8080\n    livenessProbe:\n      httpGet:\n        path: /healthz\n        port: 8080\n      periodSeconds: 5\n      failureThreshold: 3\n'

export const boss09: Boss = {
  zoneId: 'z09',
  name: 'SYMBIONT SIGMA',
  tagline: 'Ein Wesen aus vielen Teilen – und jeder Teil muss zur rechten Zeit, am rechten Ort und gesund sein.',
  intro: 'Im Herzen des Symbiose-Labors lebt **Sigma**, ein Pod aus Begleitern, Vorbereitern und Wächtern. Er verlangt Beweise, dass du **Container im Pod** (Netzwerk, Volumes, Muster), **initContainers** (Reihenfolge, Warten, Fehler) und **Gesundheitsprüfungen** (Liveness, Readiness, Startup) beherrschst – vom Bauplan bis zum Neustart.',
  stages: [
    {
      title: 'Phase 1 · Die Schleuse',
      story: 'Sigmas Pod `gate` hängt in der Schleuse: Ein initContainer wartet auf den Dienst `vault`, den es noch nicht gibt – nur der Pod `vault` ist schon da. Solange die Schleuse zu ist, startet weder App noch Sidecar.',
      task: {
        id: 'b09-s1', kind: 'lab', bossOnly: true, concepts: ['init.order', 'init.wait', 'init.debug', 'mc.share', 'mc.patterns'],
        prompt: 'Wende `gate.yml` an. Der Pod bleibt in `Init:0/1`: Lies mit `logs gate -c wait`, worauf er wartet. Der Pod `vault` existiert bereits – mache ihn per Service unter dem Namen **`vault`** auflösbar (`kubectl expose pod vault --port=80 --name=vault`). Lass etwas Zeit vergehen: Beide Container (`app` und der Sidecar `shipper`) sollen bereit sein, und der Shipper muss `started` aus dem gemeinsamen Volume lesen.',
        seed: { barePods: [{ name: 'vault', image: 'nginx', labels: { run: 'vault' } }], files: { 'gate.yml': { text: GATE, kind: 'Pod' } } },
        goals: [
          { text: 'Du hast gelesen, worauf der initContainer wartet', goal: { t: 'ran', re: '^kubectl logs gate -c wait$' } },
          { text: 'Der Service `vault` hat einen Endpoint', goal: { t: 'endpoints', svc: 'vault', n: 1 } },
          { text: 'Beide Container sind bereit (2/2)', goal: { t: 'podReady', pod: 'gate', ready: '2/2' } },
          { text: 'Der Shipper liest „started“ aus dem gemeinsamen Volume', goal: { t: 'podOut', pod: 'gate', container: 'shipper', re: '^started$' } },
        ],
        solution: ['kubectl apply -f gate.yml', 'kubectl get pods', 'kubectl logs gate -c wait', 'kubectl expose pod vault --port=80 --name=vault', 'sleep 20', 'kubectl get pods', 'kubectl logs gate -c shipper'],
        hint: 'Der initContainer wiederholt `nslookup vault`, bis der Name per DNS auflösbar ist – das schafft ein **Service** mit diesem Namen. Der Pod selbst muss nicht neu angelegt werden.',
        explain: 'Der Init-Schritt blockiert (`Init:0/1`), bis die Abhängigkeit existiert; erst danach starten App und Sidecar, die sich das `emptyDir` teilen. Der Pod wird **nicht** neu angelegt – der initContainer wiederholt sich selbst.',
      },
    },
    {
      title: 'Phase 2 · Der Bauplan',
      story: 'Sigma zeigt dir einen zweiten Entwurf des Pods – und lässt dich die Fehler finden, ehe der API-Server sie ablehnt.',
      task: {
        id: 'b09-s2', kind: 'yaml', bossOnly: true, concepts: ['init.why', 'mc.share', 'mc.lifecycle'],
        prompt: 'Der Pod soll auf `vault` warten, die App `app` bereitstellen und per Sidecar `shipper` dasselbe Volume lesen. Finde die **drei** Fehler.',
        code: BROKEN,
        bugs: [
          { line: 9, why: 'Der Abschnitt heißt **`initContainers`** (Plural).', fixes: ['  initContainer:', '  initContainers:', '  init-containers:'], fix: 1 },
          { line: 21, why: 'Der Sidecar nutzt wie die App `nginx` – im gemeinsamen Netzwerk-Namespace ist **Port 80** dann doppelt belegt (`address already in use`). Er braucht ein anderes Programm, z. B. `busybox`.', fixes: ['    image: nginx', '    image: busybox', '    image: nginx:latest'], fix: 1 },
          { line: 17, why: 'Der App-Container hängt das Volume `logs` nicht ein: Ohne `volumeMounts` (mit demselben Volume wie im Sidecar) teilen die Container keine Dateien.', fixes: ['    image: nginx', '    image: nginx\n    volumeMounts:\n    - name: logs\n      mountPath: /var/log', '    image: busybox'], fix: 1 },
        ],
        hint: 'Ein Feldname im Plural, ein doppelt belegter Port und ein fehlender Mount.',
        explain: 'Plural `initContainers`; die Container teilen **einen** Port-Raum (zwei nginx → Konflikt); Dateien fließen nur über Volumes, die **jeder** Container selbst einhängt.',
      },
    },
    {
      title: 'Phase 3 · Der Dauerstart',
      story: 'Der Reaktor in Sigma fährt langsam hoch – und wird dabei immer wieder neu gestartet. Die Logs enthalten keinen Fehler, nur wiederholte Starts.',
      task: {
        id: 'b09-s3', kind: 'diagnose', bossOnly: true, concepts: ['heal.timing', 'heal.liveness', 'heal.restart'],
        prompt: 'Der Pod `reactor` hat `RESTARTS 8` und wird sofort wieder neu gestartet. Finde die Ursache und die passende Gegenmaßnahme.',
        scenario: 'Pod `reactor` (Container `reactor`, Liveness-Probe auf `/healthz`, Port 8080). Die Anwendung braucht ca. 60 s zum Hochfahren.',
        needClues: 3,
        commands: [
          { label: 'kubectl get pod reactor', re: '^kubectl get pods? reactor$', out: 'NAME      READY   STATUS             RESTARTS      AGE\nreactor   0/1     CrashLoopBackOff   8 (20s ago)   12m', clue: true },
          { label: 'kubectl describe pod reactor', re: '^kubectl describe pod reactor$', out: 'Last State:     Terminated  Reason: Error  Exit Code: 137\nLiveness:       http-get http://:8080/healthz delay=0s timeout=1s period=5s #failure=3\nEvents:\n  Warning  Unhealthy  Liveness probe failed: connection refused\n  Normal   Killing    Container reactor failed liveness probe, will be restarted', clue: true },
          { label: 'kubectl logs reactor --previous', re: '^kubectl logs reactor (--previous|-p)$', out: '[reactor] initializing… (kein Fehler, Prozess wurde beendet)', clue: true },
          { label: 'kubectl get nodes', re: '^kubectl get nodes?$', out: 'NAME       STATUS   ROLES           AGE\nminikube   Ready    control-plane   3d' },
          { label: 'kubectl top pod reactor', re: '^kubectl top pods? reactor$', out: 'error: Metrics API not available' },
        ],
        question: 'Was ist los – und was hilft?',
        options: [
          { text: 'Die Liveness-Probe schlägt schon während des 60-s-Starts fehl (3 × 5 s) und tötet den Container (Exit 137). Eine **Startup-Probe** (oder ein großzügiger `initialDelaySeconds`) gibt dem Start genug Zeit.', why: '' },
          { text: 'Die Anwendung hat einen Programmfehler – man sollte `restartPolicy: Never` setzen.', why: 'Das Log zeigt keinen Fehler; Exit 137 stammt vom **kubelet** (SIGKILL), nicht von der App.' },
          { text: 'Der Node hat zu wenig Speicher (OOMKilled).', why: 'Dann stünde `OOMKilled` im State, nicht die Event-Meldung der Liveness-Probe.' },
          { text: 'Die Readiness-Probe fehlt, deshalb startet das kubelet den Pod neu.', why: 'Readiness startet nie neu – sie steuert nur die Endpoints.' },
        ],
        correct: 0,
        hint: 'Wer tötet den Container – und mit welcher Begründung steht es in den Events?',
        explain: 'Exit 137 + Event „failed liveness probe“ bedeutet: Das kubelet hat beendet, nicht die App. Die Liveness-Probe wartet nicht auf einen langsamen Start; die **Startup-Probe** hält Liveness/Readiness zurück, bis die App erstmals antwortet.',
      },
    },
    {
      title: 'Phase 4 · Der Wächter wacht',
      story: 'Jetzt darfst du Sigma reparieren: Der Reaktor (`reactor.yml`) braucht 60 Sekunden zum Hochfahren. Er soll nicht mehr getötet werden – aber trotzdem überwacht bleiben.',
      task: {
        id: 'b09-s4', kind: 'lab', bossOnly: true, concepts: ['heal.timing', 'heal.liveness', 'heal.restart', 'heal.readiness'],
        prompt: 'Wende `reactor.yml` an und lass Zeit vergehen (`sleep 60`): `RESTARTS` steigt, weil die Liveness-Probe den langsamen Start abbricht. Lösche den Pod, ergänze mit `sed -i` hinter `- containerPort: 8080` eine **Startup-Probe** (`httpGet /healthz` auf 8080, `periodSeconds: 10`, `failureThreshold: 12`), lege ihn neu an und warte (`sleep 150`). Er muss bereit sein, **ohne Neustart**, und die Liveness-Probe muss bleiben.',
        seed: { images: { reactor: REACTOR }, files: { 'reactor.yml': { text: REACTOR_POD, kind: 'Pod' } } },
        goals: [
          { text: 'Du hast den Pod nach Neustarts untersucht', goal: { t: 'ran', re: '^kubectl (get pods?|describe pod reactor)$' } },
          { text: 'Der Pod hat eine Startup-Probe', goal: { t: 'probe', pod: 'reactor', kind: 'startup', path: '/healthz' } },
          { text: 'Die Liveness-Probe ist erhalten', goal: { t: 'probe', pod: 'reactor', kind: 'liveness', path: '/healthz' } },
          { text: 'Der Pod ist bereit (1/1)', goal: { t: 'podReady', pod: 'reactor', ready: '1/1' } },
          { text: 'Keine Neustarts im neuen Pod', goal: { t: 'podRestarts', pod: 'reactor', max: 0 } },
        ],
        solution: ['kubectl apply -f reactor.yml', 'sleep 60', 'kubectl get pods', 'kubectl delete pod reactor', "sed -i 's/- containerPort: 8080/- containerPort: 8080\\n    startupProbe:\\n      httpGet:\\n        path: /healthz\\n        port: 8080\\n      periodSeconds: 10\\n      failureThreshold: 12/' reactor.yml", 'kubectl apply -f reactor.yml', 'sleep 150', 'kubectl get pods'],
        hint: 'Die Startup-Probe steht neben `livenessProbe` im Container. Pod-Spezifikationen lassen sich nur durch Löschen und Neuanlegen ändern.',
        explain: 'Die Startup-Probe (bis zu 12 × 10 s = 120 s) hält die Liveness-Probe zurück, bis die App erstmals antwortet. Danach übernimmt Liveness die Daueraufsicht – so bleibt der langsame Start ungestört und eine spätere Blockade wird trotzdem erkannt.',
      },
    },
    {
      title: 'Phase 5 · Das Urteil',
      story: 'Zum Schluss prüft Sigma dein Gesamtbild: Welche Aussagen über Container, initContainers und Probes im selben Pod stimmen?',
      task: {
        id: 'b09-s5', kind: 'multi', bossOnly: true, concepts: ['mc.lifecycle', 'init.fail', 'heal.readiness', 'heal.liveness', 'init.share'],
        prompt: 'Wähle **alle** richtigen Aussagen.',
        options: [
          { text: 'Ein fehlschlagender initContainer wird (bei `restartPolicy: Always`) neu gestartet – der Pod bleibt bestehen; die App-Container starten erst nach Erfolg.', correct: true, why: 'Status `Init:Error` → `Init:CrashLoopBackOff`.' },
          { text: 'Ein Container mit fehlschlagender Readiness-Probe wird vom kubelet neu gestartet.', correct: false, why: 'Readiness entfernt den Pod nur aus den **Endpoints**; Neustarts erledigt die Liveness-Probe.' },
          { text: 'initContainers können über ein `emptyDir` Dateien an die App-Container übergeben.', correct: true, why: 'Gemeinsames Volume – dafür gibt es das Muster „Code holen“.' },
          { text: 'Mehrere initContainers laufen parallel, um Zeit zu sparen.', correct: false, why: 'Sie laufen **nacheinander**, jeder muss mit Exit 0 enden.' },
          { text: 'Ein Pod mit `READY 1/2` bekommt von einem Service keinen Verkehr.', correct: true, why: 'Nicht alle Container bereit → Pod nicht bereit → nicht in den Endpoints.' },
          { text: 'Die Liveness-Probe wartet automatisch, bis eine langsame Anwendung fertig gestartet ist.', correct: false, why: 'Nein – das leistet die **Startup-Probe** (oder ein `initialDelaySeconds`).' },
        ],
        hint: 'Wer startet neu (Liveness, Init-Wiederholung), wer steuert nur den Verkehr (Readiness)?',
        explain: 'Init-Schritte laufen einzeln nacheinander und wiederholen sich bei Fehlern; Readiness entscheidet über Verkehr, Liveness über Neustarts, Startup über die Geduld beim Hochfahren; Container im Pod teilen Netzwerk, Dateien nur per Volume.',
      },
    },
  ],
  victory: 'Sigma verstummt – und summt dann im Gleichtakt: Jeder seiner Teile läuft, wartet oder wacht zur richtigen Zeit. Du hast die **Pod-Muster** gemeistert: Begleiter, Vorbereiter, Wächter.',
  reward: { xp: 600, credits: 300, item: 'Symbiont-Kern' },
}
