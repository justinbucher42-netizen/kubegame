import type { Mission } from '../../core/types'

const WEBAPP_CM = 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: simple-webapp-color\nspec:\n  containers:\n  - name: simple-webapp-color\n    image: simple-webapp-color\n    ports:\n      - containerPort: 8080\n    envFrom:\n    - configMapRef:\n        name: app-config\n'
const MYSQL_CM = 'apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: mysql-config\ndata:\n  port: 3306\n  max_allowed_packet: 128M\n'
const WEBVOL = 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: web\nspec:\n  containers:\n  - name: web\n    image: busybox\n    command: ["sleep"]\n    args: ["3600"]\n  volumes:\n  - name: cfg\n    configMap:\n      name: app-config\n'
const WEB_DEPLOY = 'apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: web\nspec:\n  replicas: 2\n  selector:\n    matchLabels:\n      app: web\n  template:\n    metadata:\n      labels:\n        app: web\n    spec:\n      containers:\n      - name: web\n        image: simple-webapp-color\n        envFrom:\n        - configMapRef:\n            name: app-config\n'
const APP_CM = 'apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: app-config\ndata:\n  APP_COLOR: blue\n  APP_MODE: prod\n'

export const m82: Mission = {
  id: 'm-8-2', zoneId: 'z08', order: 2, title: 'ConfigMaps', sourceId: '4.3', difficulty: 2, minutes: 30,
  alert: 'CONFIG-VAULT · Hundert Pod-Dateien tragen dieselben Einstellungen – und jede musste einzeln geändert werden. Der Vault braucht eine zentrale Ablage.',
  briefing: 'Eine **ConfigMap** nimmt Konfiguration als **Schlüssel-Wert-Paare** auf – getrennt vom Pod. Du erstellst sie (imperativ und deklarativ), bindest sie auf **drei Wegen** ein (`envFrom`, `configMapKeyRef`, Volume), lernst die **Fehlerbilder**, wenn etwas fehlt (`CreateContainerConfigError`, `ContainerCreating`) und eine Eigenschaft, die die Quelle nicht erwähnt: **geänderte ConfigMaps erreichen laufende Container nur teilweise**.',
  concepts: [
    { id: 'cm.why', title: 'Konfiguration vom Pod trennen', skill: 'configuration', summary: 'Eine ConfigMap hält **nicht-vertrauliche Konfiguration** als Schlüssel-Wert-Paare zentral – statt dieselben `env`-Blöcke in jede Pod-Datei zu kopieren. Sie ist **namespaced** (der Pod muss im selben Namespace liegen), maximal **1 MiB** groß und im Klartext gespeichert (**nicht** für Geheimnisse).' },
    { id: 'cm.create', title: 'ConfigMap anlegen', skill: 'configuration', summary: 'Imperativ: `kubectl create configmap NAME --from-literal=K=V` (Flag mehrfach; **ein** Name), `--from-file=datei` (Schlüssel = **Dateiname**, Wert = Dateiinhalt) oder `--from-env-file`. Deklarativ: `kind: ConfigMap` mit `data:`. **Alle Werte in `data` müssen Strings sein** – `port: 3306` wird abgelehnt, `port: "3306"` nicht.' },
    { id: 'cm.inject', title: 'Einbinden: envFrom, configMapKeyRef, Volume', skill: 'configuration', summary: '**`envFrom` + `configMapRef`**: alle Schlüssel werden Variablen (optional mit `prefix`). **`env` + `valueFrom.configMapKeyRef`**: ein Schlüssel, frei benannt. **Volume** (`volumes[].configMap` **und** `volumeMounts`): jeder Schlüssel wird eine **Datei**. Das `volumes`-Stück allein genügt nicht – ohne `volumeMounts` sieht der Container nichts.' },
    { id: 'cm.errors', title: 'Fehlerbilder bei fehlender ConfigMap', skill: 'troubleshooting', summary: 'Fehlt die ConfigMap oder ein referenzierter Schlüssel: Pod `CreateContainerConfigError` (`describe pod` → `configmap "x" not found` bzw. `couldn\'t find key K in ConfigMap ns/x`). Fehlt sie als **Volume**: `ContainerCreating` mit Event `FailedMount`. Das kubelet versucht es erneut – Anlegen der ConfigMap heilt den Pod von selbst. `optional: true` unterdrückt den Fehler.' },
    { id: 'cm.update', title: 'Änderungen und Laufzeit', skill: 'configuration', summary: '**Env-Variablen** werden beim **Containerstart** gelesen: Eine geänderte ConfigMap erreicht sie erst nach Neustart des Pods (Deployment: `rollout restart`). **Volumes** werden vom kubelet nach einer Weile aktualisiert (nicht bei `subPath`), die Anwendung muss die Datei neu lesen. *(Ergänzung zur Quelle, aus der Kubernetes-Dokumentation.)*' },
  ],
  theory: [
    {
      title: 'Warum ConfigMaps?', level: 'basics',
      blocks: [
        { t: 'callout', kind: 'why', title: 'Das Problem', md: 'Mit vielen Pod-Dateien wird die Konfiguration im `env`-Block unübersichtlich: Dieselbe Farbe und derselbe Modus stehen in zehn Dateien, und jede Änderung heißt zehn Dateien anfassen. Eine **ConfigMap** legt die Werte **einmal zentral** ab; die Pods verweisen nur darauf.' },
        { t: 'code', lang: 'yaml', code: '# vorher: Werte im Pod\nenv:\n  - name: APP_COLOR\n    value: blue\n  - name: APP_MODE\n    value: prod\n\n# nachher: Verweis auf die ConfigMap\nenvFrom:\n- configMapRef:\n    name: app-config', caption: 'Aus der Quelle: env-Block gegen envFrom' },
        { t: 'text', md: 'Zwei Schritte: **① ConfigMap anlegen, ② in den Pod einbinden.** Eine ConfigMap gehört zu einem **Namespace** – der Pod findet sie nur im eigenen Namespace. Pro Anwendung eine eigene (`app-config`, `mysql-config`, `redis-config`) und sprechende Namen: Mit diesen Namen wird später verknüpft.' },
      ],
    },
    {
      title: 'ConfigMap erstellen', level: 'basics',
      blocks: [
        { t: 'code', lang: 'bash', code: 'kubectl create configmap app-config \\\n  --from-literal=APP_COLOR=blue \\\n  --from-literal=APP_MODE=prod\n\nkubectl create configmap app-config --from-file=app_config.properties\nkubectl create configmap app-config --from-env-file=app.env', caption: 'Imperativ' },
        { t: 'callout', kind: 'source', title: 'Fehler in der Quelle', md: 'Der Beispielbefehl der Quelle wiederholt `appconfig` (**zwei Namen**: `… appconfig --from-literal=APP_COLOR=blue appconfig --from-literal=APP_MODE=prod`). kubectl antwortet `error: exactly one NAME is required, got 2`. Außerdem steht dort `kubectl create config map –from-file=` – richtig ist **`configmap`** (ein Wort) und `--from-file` (zwei normale Bindestriche).' },
        { t: 'text', md: '`--from-file` speichert den **Dateiinhalt unter dem Dateinamen** als Schlüssel – aus einer Datei `app_config.properties` mit zwei Zeilen wird **ein** Eintrag, nicht zwei Variablen. Wer jede Zeile als eigene Variable will, nimmt `--from-env-file` (Format `KEY=VALUE`).' },
        { t: 'code', lang: 'yaml', code: 'apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: app-config\ndata:\n  APP_COLOR: blue\n  APP_MODE: prod', caption: 'Deklarativ: kubectl create -f / apply -f' },
        { t: 'callout', kind: 'pitfall', title: 'Alle Werte sind Strings', md: 'Die Beispiele der Quelle (`mysql-config`: `port: 3306`, `redis-config`: `rdb-compression: yes`) sind als YAML **nicht gültig**: In `data` müssen Werte Strings sein – `port: 3306` liefert `cannot unmarshal number into Go struct field ConfigMap.data of type string`. Zahlen und Wahrheitswerte **immer in Anführungszeichen**: `port: "3306"`, `rdb-compression: "yes"`.' },
        { t: 'code', lang: 'bash', code: 'kubectl get configmaps               # Kurzform: cm\nkubectl describe configmaps app-config\nkubectl get cm app-config -o yaml', caption: 'Ansehen – describe zeigt die Daten unter „Data“' },
        { t: 'callout', kind: 'internal', title: 'kube-root-ca.crt', md: 'In jedem Namespace existiert automatisch die ConfigMap `kube-root-ca.crt` (das CA-Zertifikat des Clusters für Pods). Sie ist nicht von dir – nicht löschen.' },
      ],
    },
    {
      title: 'Drei Wege in den Pod', level: 'basics',
      blocks: [
        { t: 'diagram', id: 'cfg-inject', caption: 'Wechsle den Weg, ändere die ConfigMap und starte den Pod neu – beobachte Variable und Datei.' },
        { t: 'code', lang: 'yaml', code: '# 1) alle Schlüssel als Variablen\nenvFrom:\n- configMapRef:\n    name: app-config\n    # prefix: APP_   (optional, steht auf Höhe von configMapRef)\n\n# 2) ein Schlüssel als Variable\nenv:\n  - name: APP_COLOR\n    valueFrom:\n      configMapKeyRef:\n        name: app-config\n        key: APP_COLOR\n\n# 3) als Dateien (Volume UND Mount!)\nvolumes:\n- name: app-config-volume\n  configMap:\n    name: app-config\n# …und am Container:\nvolumeMounts:\n- name: app-config-volume\n  mountPath: /etc/config', caption: 'Wege 1, 2, 3' },
        { t: 'callout', kind: 'source', title: 'Unvollständig in der Quelle', md: 'Für den Volume-Weg zeigt die Quelle nur den `volumes:`-Block. Der Container braucht zusätzlich **`volumeMounts`** (gleicher `name`, dazu `mountPath`) – erst dann erscheinen die Schlüssel als Dateien (`/etc/config/APP_COLOR` …). Auch die Aussage „`envFrom` ist eine Liste, jedes Element ist ein Eintrag der ConfigMap“ ist ungenau: Jedes Listenelement verweist auf **eine ganze ConfigMap** (`configMapRef`).' },
        { t: 'compare', head: ['', 'envFrom', 'configMapKeyRef', 'Volume'], rows: [
          ['Umfang', 'alle Schlüssel', 'ein Schlüssel', 'alle (oder per `items` ausgewählte)'],
          ['Erscheint als', 'Variablen', 'Variable (frei benannt)', 'Dateien'],
          ['Änderung der ConfigMap', 'erst nach Neustart', 'erst nach Neustart', 'kommt nach einer Weile an'],
          ['Typisch für', 'einfache Einstellungen', 'gezielte Einzelwerte', 'Konfigurationsdateien (`nginx.conf`)'],
        ] },
      ],
    },
    {
      title: 'Wenn etwas fehlt', level: 'advanced',
      blocks: [
        { t: 'steps', title: 'Fehlersuche', steps: [
          { title: '① Status', md: '`kubectl get pods` → `CreateContainerConfigError` (Variablen) oder `ContainerCreating` (Volume).' },
          { title: '② Events', md: '`kubectl describe pod` → `Error: configmap "app-config" not found` / `couldn\'t find key APP_MODE in ConfigMap default/app-config` / `MountVolume.SetUp failed … configmap "…" not found`.' },
          { title: '③ Beheben', md: 'ConfigMap/Schlüssel anlegen (richtiger **Namespace**, richtiger **Name**, Schlüssel **case-sensitiv**). Das kubelet probiert selbst erneut – der Pod startet ohne Neuanlage.' },
        ] },
        { t: 'callout', kind: 'best', title: 'optional', md: 'Mit `optional: true` (an `configMapRef`, `configMapKeyRef` oder am Volume) startet der Pod auch ohne die ConfigMap – sinnvoll nur, wenn die Anwendung ohne die Einstellung sicher laufen kann.' },
      ],
    },
    {
      title: 'Konfiguration ändern', level: 'production',
      blocks: [
        { t: 'text', md: 'Wer eine ConfigMap ändert, erwartet, dass die Anwendung sofort die neuen Werte sieht. Das stimmt nur teilweise:' },
        { t: 'compare', head: ['Einbindung', 'Wann sieht der Pod die Änderung?'], rows: [
          ['`envFrom` / `configMapKeyRef`', '**nur nach Neustart** des Containers/Pods – Variablen werden beim Start gelesen'],
          ['Volume', 'das kubelet gleicht periodisch ab (Verzögerung bis etwa ein bis zwei Minuten); die **Anwendung** muss die Datei neu einlesen'],
          ['Volume mit `subPath`', '**nie** automatisch – nur nach Neustart'],
        ], caption: 'Laut Kubernetes-Dokumentation (nicht in der Quelle)' },
        { t: 'code', lang: 'bash', code: 'kubectl apply -f app-config.yml                 # ConfigMap ändern\nkubectl rollout restart deployment/web          # Pods mit neuer Umgebung starten', caption: 'Variablen übernehmen: Deployment neu ausrollen (Sektor 7)' },
        { t: 'callout', kind: 'best', title: 'Konfiguration als Teil des Rollouts', md: 'Ändert man `app-config`, ändert sich die **Pod-Vorlage nicht** – es gibt keinen automatischen Rollout. Praktiker versionieren ConfigMaps im Namen (`app-config-v2`) und passen die Vorlage an: Dann ist der Wechsel ein regulärer Rollout mit Rollback-Möglichkeit. (Auch das Feld `immutable: true` verhindert versehentliche Änderungen.)' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm82-c1', kind: 'terminal', concepts: ['cm.create', 'cm.why'],
      prompt: 'Lege **imperativ** die ConfigMap `app-config` mit `APP_COLOR=blue` und `APP_MODE=prod` an.',
      accept: ['^kubectl create (configmap|cm) app-config --from-literal=APP_COLOR=blue --from-literal=APP_MODE=prod$', '^kubectl create (configmap|cm) app-config --from-literal=APP_MODE=prod --from-literal=APP_COLOR=blue$'],
      example: 'kubectl create configmap app-config --from-literal=APP_COLOR=blue --from-literal=APP_MODE=prod',
      output: 'configmap/app-config created',
      near: [{ re: 'create (configmap|cm) \\S+ .*--from-literal=\\S+ \\S+ --from-literal', msg: 'Der Name steht nur **einmal** direkt hinter `configmap` – die Quelle wiederholt ihn fälschlich.' }, { re: '^kubectl create config map', msg: 'Die Ressourcenart heißt `configmap` (ein Wort).' }, { re: '--from-file', msg: '`--from-file` liest eine Datei; hier sind zwei Werte direkt gegeben (`--from-literal`).' }],
      hint: '`kubectl create configmap NAME --from-literal=KEY=VALUE` (Flag mehrfach).',
      explain: 'Pro Wert ein `--from-literal`; der Name steht genau einmal. Praktisch für wenige Werte – bei vielen nimmt man eine Datei oder ein YAML-Manifest.',
    },
    {
      id: 'm82-c2', kind: 'lab', concepts: ['cm.inject', 'cm.errors', 'cm.create'],
      prompt: 'Der Pod `simple-webapp-color` (`webapp.yml`) bindet per `envFrom` die ConfigMap `app-config` ein – die es noch nicht gibt. Wende die Datei an und lies mit `get pods` und `describe pod`, was los ist. Lege dann die ConfigMap an (`APP_COLOR=blue`, `APP_MODE=prod`): Der Pod muss **ohne Neuanlage** von selbst laufen. Prüfe mit `exec` den Wert von `APP_COLOR`.',
      seed: { files: { 'webapp.yml': { text: WEBAPP_CM, kind: 'Pod' } } },
      goals: [
        { text: 'Du hast die Fehlermeldung im `describe` gelesen', goal: { t: 'ran', re: '^kubectl describe pod simple-webapp-color$' } },
        { text: 'ConfigMap `app-config` mit `APP_COLOR=blue`', goal: { t: 'cfg', kind: 'configmap', name: 'app-config', key: 'APP_COLOR', value: 'blue' } },
        { text: 'ConfigMap enthält `APP_MODE=prod`', goal: { t: 'cfg', kind: 'configmap', name: 'app-config', key: 'APP_MODE', value: 'prod' } },
        { text: 'Der Pod läuft', goal: { t: 'podStatus', pod: 'simple-webapp-color', status: 'Running' } },
        { text: '`APP_COLOR=blue` im Container', goal: { t: 'podEnv', pod: 'simple-webapp-color', key: 'APP_COLOR', value: 'blue' } },
        { text: 'Du hast den Wert im Container geprüft', goal: { t: 'ran', re: '^kubectl exec simple-webapp-color -- printenv APP_COLOR$' } },
      ],
      solution: ['kubectl apply -f webapp.yml', 'kubectl get pods', 'kubectl describe pod simple-webapp-color', 'kubectl create configmap app-config --from-literal=APP_COLOR=blue --from-literal=APP_MODE=prod', 'kubectl get pods', 'kubectl exec simple-webapp-color -- printenv APP_COLOR'],
      hint: 'Status `CreateContainerConfigError`: Die Ursache steht unter „Events“ in `describe pod`.',
      explain: 'Die Pod-Spezifikation ist in Ordnung – es fehlt nur die referenzierte ConfigMap. Das kubelet versucht den Start regelmäßig neu; sobald die ConfigMap existiert, läuft der Container, ganz ohne den Pod neu anzulegen.',
    },
    {
      id: 'm82-c3', kind: 'lab', concepts: ['cm.create', 'cm.why'],
      prompt: '`db.yml` ist die `mysql-config` aus der Quelle (`port: 3306`, `max_allowed_packet: 128M`). Wende sie an – der API-Server lehnt sie ab. Lies die Meldung, korrigiere die Datei mit `sed -i` und wende sie erneut an. Prüfe mit `describe configmap mysql-config`.',
      seed: { files: { 'db.yml': { text: MYSQL_CM, kind: 'Object' } } },
      goals: [
        { text: 'Du hast die abgelehnte Fassung gesehen', goal: { t: 'ran', re: '^kubectl apply -f db\\.yml$' } },
        { text: '`mysql-config` existiert mit `port` = „3306“', goal: { t: 'cfg', kind: 'configmap', name: 'mysql-config', key: 'port', value: '3306' } },
        { text: 'Du hast die ConfigMap beschrieben', goal: { t: 'ran', re: '^kubectl describe (configmap|cm|configmaps) mysql-config$' } },
      ],
      solution: ['kubectl apply -f db.yml', "sed -i 's/port: 3306/port: \"3306\"/' db.yml", 'kubectl apply -f db.yml', 'kubectl describe configmap mysql-config'],
      hint: 'Die Meldung nennt den Typ („number“ statt „string“). Anführungszeichen um den Wert!',
      explain: '`data` ist eine Map von **String zu String**. YAML erkennt `3306` aber als Zahl. Mit `"3306"` ist es ein String; die Anwendung bekommt den Wert ohnehin immer als Text.',
    },
    {
      id: 'm82-c4', kind: 'lab', concepts: ['cm.inject', 'cm.errors'],
      prompt: 'Der Pod `web` (`webvol.yml`) hat ein `volumes`-Stück für `app-config`, aber **keinen** Mount. Wende ihn an und versuche `kubectl exec web -- cat /etc/config/APP_COLOR` (schlägt fehl). Ergänze mit `sed -i` `volumeMounts` (Volume `cfg`, `mountPath: /etc/config`) direkt hinter der `args`-Zeile, lösche den Pod und wende ihn erneut an. Dann muss `/etc/config/APP_COLOR` den Inhalt `blue` haben.',
      seed: { configMaps: [{ name: 'app-config', data: { APP_COLOR: 'blue', APP_MODE: 'prod' } }], files: { 'webvol.yml': { text: WEBVOL, kind: 'Pod' } } },
      goals: [
        { text: 'Du hast den Fehlversuch gesehen', goal: { t: 'ran', re: '^kubectl exec web -- cat /etc/config/APP_COLOR$' } },
        { text: 'Datei `/etc/config/APP_COLOR` enthält `blue`', goal: { t: 'podFile', pod: 'web', path: '/etc/config/APP_COLOR', value: 'blue' } },
        { text: 'Du hast die Dateien aufgelistet', goal: { t: 'ran', re: '^kubectl exec web -- ls /etc/config$' } },
      ],
      solution: ['kubectl apply -f webvol.yml', 'kubectl exec web -- cat /etc/config/APP_COLOR', 'kubectl delete pod web', "sed -i 's/args: [\"3600\"]/args: [\"3600\"]\\n    volumeMounts:\\n    - name: cfg\\n      mountPath: /etc/config/' webvol.yml", 'kubectl apply -f webvol.yml', 'kubectl exec web -- cat /etc/config/APP_COLOR', 'kubectl exec web -- ls /etc/config'],
      hint: '`volumeMounts` gehört an den **Container** (Höhe von `image`), `volumes` an die Pod-`spec`. Beide verbindet der Name `cfg`.',
      explain: '`volumes` deklariert nur, **was** verfügbar ist; erst `volumeMounts` hängt es an einen Pfad im Container. Jeder Schlüssel der ConfigMap wird eine Datei.',
    },
    {
      id: 'm82-c5', kind: 'lab', concepts: ['cm.update', 'cm.inject'],
      prompt: 'Das Deployment `web` (`web.yml`) bindet `app-config` per `envFrom` ein; die ConfigMap liegt in `app-config.yml` (`APP_COLOR: blue`). Wende beide Dateien an und prüfe `kubectl exec deploy/web -- printenv APP_COLOR`. Ändere die ConfigMap auf **`red`** (`sed -i`, `apply`) und prüfe erneut: Was sieht der Pod? Sorge dann dafür, dass die **Pods** `red` bekommen (`rollout restart`).',
      seed: { files: { 'web.yml': { text: WEB_DEPLOY, kind: 'Deployment' }, 'app-config.yml': { text: APP_CM, kind: 'Object' } } },
      goals: [
        { text: 'ConfigMap steht auf `red`', goal: { t: 'cfg', kind: 'configmap', name: 'app-config', key: 'APP_COLOR', value: 'red' } },
        { text: 'Du hast die Pods neu ausgerollt', goal: { t: 'ran', re: '^kubectl rollout restart deployment/web$' } },
        { text: 'Die laufenden Pods haben `APP_COLOR=red`', goal: { t: 'podEnv', pod: 'web', key: 'APP_COLOR', value: 'red' } },
      ],
      solution: ['kubectl apply -f app-config.yml', 'kubectl apply -f web.yml', 'kubectl exec deploy/web -- printenv APP_COLOR', "sed -i 's/APP_COLOR: blue/APP_COLOR: red/' app-config.yml", 'kubectl apply -f app-config.yml', 'kubectl exec deploy/web -- printenv APP_COLOR', 'kubectl rollout restart deployment/web', 'kubectl rollout status deployment/web', 'kubectl exec deploy/web -- printenv APP_COLOR'],
      hint: 'Variablen werden beim Start gelesen. `kubectl rollout restart deployment/web` startet neue Pods.',
      explain: 'Nach der Änderung zeigt `printenv` weiter `blue`: Die Umgebung wurde beim Containerstart fixiert. Erst ein `rollout restart` (neue Pods, neue Umgebung) bringt `red` – ohne die Pod-Vorlage zu ändern.',
    },
    {
      id: 'm82-c6', kind: 'yaml', concepts: ['cm.inject', 'cm.errors'],
      prompt: 'Der Pod soll `app-config` auf allen drei Wegen nutzen, startet aber nicht richtig. Finde die **drei** Fehler.',
      code: 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: simple-webapp-color\nspec:\n  containers:\n  - name: simple-webapp-color\n    image: simple-webapp-color\n    envFrom:\n    - configMap:\n        name: app-config\n    env:\n    - name: COLOR\n      valueFrom:\n        configMapKeyRef:\n          name: app-config\n          key: app_color\n    volumeMounts:\n    - name: app-config-vol\n      mountPath: /etc/config\n  volumes:\n  - name: app-config-volume\n    configMap:\n      name: app-config',
      bugs: [
        { line: 10, why: 'Das Feld heißt **`configMapRef`** – `configMap` ist nur im Volume gültig (`strict decoding error: unknown field`).', fixes: ['    - configMap:', '    - configMapRef:', '    - configMapKey:'], fix: 1 },
        { line: 17, why: 'Der Schlüssel ist **case-sensitiv**: In der ConfigMap heißt er `APP_COLOR`. Mit `app_color` findet kubelet ihn nicht → `couldn\'t find key app_color in ConfigMap` (CreateContainerConfigError).', fixes: ['          key: app_color', '          key: APP_COLOR', '          key: color'], fix: 1 },
        { line: 19, why: 'Der Mount verweist auf `app-config-vol`, das Volume heißt `app-config-volume` – Namen müssen übereinstimmen, sonst: `volumeMounts[0].name: Not found`.', fixes: ['    - name: app-config-vol', '    - name: app-config-volume', '    - name: config'], fix: 1 },
      ],
      hint: 'Ein Feldname, die Groß-/Kleinschreibung eines Schlüssels und die Verbindung Mount ↔ Volume.',
      explain: 'Drei klassische Stolpersteine: `configMapRef` (envFrom) gegenüber `configMap` (Volume), Schlüsselnamen sind case-sensitiv und `volumeMounts[].name` muss genau auf `volumes[].name` zeigen.',
    },
    {
      id: 'm82-c7', kind: 'classify', concepts: ['cm.inject', 'cm.update'],
      prompt: 'Zu welchem Einbindungsweg passt die Aussage?',
      categories: ['`envFrom` (configMapRef)', '`configMapKeyRef`', 'Volume'],
      items: [
        { text: 'Jeder Schlüssel der ConfigMap wird eine Variable – mit gleichem Namen', cat: 0, why: 'Der Sammel-Import: nur `name` der ConfigMap angeben.' },
        { text: 'Der Variablenname im Container darf vom Schlüsselnamen abweichen', cat: 1, why: '`env[].name` ist frei, `key` verweist auf den Schlüssel.' },
        { text: 'Schlüssel erscheinen als Dateien (`/etc/config/APP_COLOR`)', cat: 2, why: 'Dafür braucht man Volume **und** volumeMounts.' },
        { text: 'Der Pod startet nicht, wenn **dieser eine Schlüssel** fehlt (außer `optional: true`)', cat: 1, why: 'Fehlermeldung: `couldn\'t find key …`.' },
        { text: 'Mit `prefix:` lassen sich Namenskonflikte zwischen mehreren ConfigMaps vermeiden', cat: 0, why: 'Das Präfix wird allen importierten Schlüsseln vorangestellt.' },
        { text: 'Geänderte Werte kommen nach einiger Zeit **ohne Neustart** an', cat: 2, why: 'Das kubelet aktualisiert die Dateien; Variablen bleiben fix.' },
      ],
      hint: 'Variablen oder Dateien? Alles oder ein Schlüssel?',
      explain: 'Variablen (envFrom/keyRef) sind beim Start fixiert; nur Volumes werden nachgeführt. envFrom importiert alles, keyRef gezielt einen Wert.',
    },
    {
      id: 'm82-c8', kind: 'flow', concepts: ['cm.inject', 'cm.errors'],
      prompt: 'Verknüpfe mit Sektor 1: Ein Pod mit `envFrom: configMapRef` wird angelegt. Klicke bei jedem Schritt die zuständige Komponente an.',
      steps: [
        { text: 'Wer nimmt die ConfigMap und den Pod entgegen und prüft Typen (z. B. „Werte müssen Strings sein“)?', actor: 'api', why: 'Der API-Server validiert und speichert – nur er schreibt nach etcd.' },
        { text: 'Wo liegen ConfigMap und Pod-Objekt dauerhaft?', actor: 'etcd', why: 'Alle Objekte stehen in etcd – ConfigMaps im Klartext.' },
        { text: 'Wer weist dem Pod einen Node zu?', actor: 'sched', why: 'Der Scheduler – er interessiert sich nicht für den Inhalt der ConfigMap.' },
        { text: 'Wer holt die ConfigMap über die API und baut die Umgebung des Containers (oder meldet `configmap not found`)?', actor: 'kubelet', why: 'Das kubelet löst `envFrom`/Volumes beim Start auf – daher der Status `CreateContainerConfigError`.' },
        { text: 'Wer startet den Container mit diesen Variablen?', actor: 'runtime', why: 'Die Container Runtime startet den Prozess (über CRI) mit der vom kubelet übergebenen Umgebung.' },
      ],
      hint: 'Wer löst Referenzen auf – nicht der Scheduler.',
      explain: 'Der Pod trägt nur einen Verweis. Das **kubelet** auf dem Node liest die ConfigMap aus der API und übergibt sie beim Start – deshalb sieht man Fehler dort und deshalb ist die Umgebung ab Start fixiert.',
    },
    {
      id: 'm82-c9', kind: 'multi', concepts: ['cm.create', 'cm.why'],
      prompt: 'Welche Aussagen über das **Anlegen** von ConfigMaps sind richtig?',
      options: [
        { text: '`--from-file=app_config.properties` erzeugt **einen** Schlüssel `app_config.properties`, dessen Wert der gesamte Dateiinhalt ist.', correct: true, why: 'Der Dateiname wird zum Schlüssel.' },
        { text: '`--from-env-file=app.env` macht jede `KEY=VALUE`-Zeile zu einem eigenen Schlüssel.', correct: true, why: 'Dafür ist dieser Schalter gedacht.' },
        { text: 'In `data:` darf `port: 3306` als Zahl stehen.', correct: false, why: 'Werte müssen Strings sein – sonst Ablehnung.' },
        { text: 'Eine ConfigMap im Namespace `dev` kann von einem Pod im Namespace `prod` direkt verwendet werden.', correct: false, why: 'ConfigMaps sind namespaced – der Pod findet nur die seines Namespace.' },
        { text: 'ConfigMaps sind für Passwörter geeignet, solange sie klein sind.', correct: false, why: 'Sie liegen im Klartext – Passwörter gehören in Secrets (nächste Mission).' },
      ],
      hint: 'Zwei Aussagen sind falsch bezüglich Typ und Namespace-Grenze – und eine bezüglich Geheimnisse.',
      explain: 'Schlüssel = Dateiname bei `--from-file`; `--from-env-file` für Zeilen; Strings in `data`; Namespace-Grenze; keine Geheimnisse.',
    },
  ],
  quiz: [
    {
      id: 'm82-q1', kind: 'diagnose', concepts: ['cm.errors', 'cm.inject'],
      prompt: 'Der Pod `web` hängt seit Minuten, obwohl sich der Node langweilt. Finde die Ursache.',
      scenario: 'Pod `web` nutzt ein ConfigMap-Volume. Er steht auf `ContainerCreating`.',
      needClues: 2,
      commands: [
        { label: 'kubectl get pod web', re: '^kubectl get pods? web$', out: 'NAME   READY   STATUS              RESTARTS   AGE\nweb    0/1     ContainerCreating   0          6m', clue: true },
        { label: 'kubectl describe pod web', re: '^kubectl describe pod web$', out: 'Volumes:\n  cfg:\n    Type:      ConfigMap (a volume populated by a ConfigMap)\n    Name:      app-config\nEvents:\n  Warning  FailedMount  2m  kubelet  MountVolume.SetUp failed for volume "cfg" : configmap "app-config" not found', clue: true },
        { label: 'kubectl get cm', re: '^kubectl get (cm|configmaps?)$', out: 'NAME               DATA   AGE\nkube-root-ca.crt   1      3d\napp-config-v2      2      8m', clue: true },
        { label: 'kubectl get nodes', re: '^kubectl get nodes?$', out: 'NAME       STATUS   ROLES           AGE\nminikube   Ready    control-plane   3d' },
        { label: 'kubectl logs web', re: '^kubectl logs web$', out: 'Error from server (BadRequest): container "web" in pod "web" is waiting to start: ContainerCreating' },
      ],
      question: 'Was ist die Ursache, und wie behebst du sie?',
      options: [
        { text: 'Die ConfigMap heißt `app-config-v2`, der Pod verlangt `app-config`. Pod-Verweis anpassen oder passende ConfigMap anlegen – das kubelet probiert danach selbst erneut.', why: '' },
        { text: 'Der Node ist nicht bereit; der Pod muss auf einen anderen Node.', why: 'Der Node ist `Ready`; das Event nennt die fehlende ConfigMap.' },
        { text: 'Das Image ist nicht verfügbar (`ImagePullBackOff`).', why: 'Dann wäre der Status ein anderer und das Event ein Pull-Fehler.' },
        { text: 'Die ConfigMap ist im falschen Format; `data` muss Zahlen enthalten.', why: 'Es geht nicht um das Format, sondern um den Namen.' },
      ],
      correct: 0, hint: 'FailedMount nennt den gesuchten Namen – vergleiche mit `get cm`.',
      explain: 'Ein Tippfehler bzw. abweichender Name ist die häufigste Ursache. Volumes lassen den Pod in `ContainerCreating` hängen; bei Variablen wäre der Status `CreateContainerConfigError`.',
    },
    {
      id: 'm82-q2', kind: 'choice', concepts: ['cm.update', 'cm.inject'],
      prompt: 'Du änderst eine ConfigMap, die ein Deployment per `envFrom` nutzt, mit `kubectl apply`. Zwei Minuten später ist die alte Farbe noch aktiv. Was ist die richtige Erklärung?',
      options: [
        { text: 'Umgebungsvariablen werden beim Containerstart gelesen; die laufenden Pods müssen neu gestartet werden (`kubectl rollout restart deployment/…`).', why: '' },
        { text: 'Der API-Server hat die Änderung noch nicht gespeichert – man muss warten.', why: '`apply` ist sofort gespeichert; die Pods lesen aber nicht nach.' },
        { text: 'ConfigMaps lassen sich nach dem Anlegen nicht ändern.', why: 'Sie lassen sich ändern (außer mit `immutable: true`).' },
        { text: 'Das Deployment rollt automatisch neu aus, sobald die ConfigMap sich ändert.', why: 'Die Pod-Vorlage hat sich nicht geändert – es gibt keinen automatischen Rollout.' },
      ],
      correct: 0, hint: 'Wann liest das kubelet die Variablen?',
      explain: 'Env-Werte sind beim Start fixiert. Volumes würden sich nach einer Weile ändern; Variablen nie.',
    },
    {
      id: 'm82-q3', kind: 'multi', concepts: ['cm.inject', 'cm.update', 'cm.errors', 'cm.why'],
      prompt: 'Welche Aussagen stimmen?',
      options: [
        { text: 'Für das Volume braucht der Pod **beide** Teile: `volumes` und `volumeMounts`.', correct: true, why: 'Die Quelle zeigt nur `volumes` – der Mount fehlt dort.' },
        { text: '`kubectl create configmap x --from-literal=a=b` legt `x` auch in anderen Namespaces an.', correct: false, why: 'Nur im aktuellen (bzw. mit `-n` angegebenen) Namespace.' },
        { text: 'Fehlt ein per `configMapKeyRef` referenzierter Schlüssel, endet der Pod in `CreateContainerConfigError`.', correct: true, why: 'Es sei denn `optional: true` ist gesetzt.' },
        { text: 'Dateien aus einem ConfigMap-Volume werden vom kubelet nach einer Weile aktualisiert (außer bei `subPath`).', correct: true, why: 'Variablen dagegen nie.' },
        { text: 'Eine ConfigMap darf beliebig groß sein.', correct: false, why: 'Maximal 1 MiB – große Dateien gehören nicht in ConfigMaps.' },
      ],
      hint: 'Zwei Aussagen sind falsch.',
      explain: 'Volume + Mount, Fehlerbild bei fehlendem Schlüssel, Aktualisierung nur für Dateien, 1 MiB-Limit und Namespace-Gültigkeit.',
    },
  ],
  reward: { xp: 300, credits: 95, item: 'Konfig-Chip', lore: 'Die Einstellungen liegen jetzt an einem Ort – und du weißt, wann sie ankommen und wann nicht. Doch im Vault lagern auch Dinge, die nicht in einer ConfigMap liegen dürfen: Zugangscodes.' },
  summary: [
    '**ConfigMap** = zentrale, **unverschlüsselte** Schlüssel-Wert-Konfiguration (namespaced, max. 1 MiB). Anlegen: `create configmap NAME --from-literal/--from-file/--from-env-file` (ein Name!) oder `kind: ConfigMap` mit **String**-Werten.',
    'Einbinden: **`envFrom`+`configMapRef`** (alle Schlüssel), **`configMapKeyRef`** (einer), **Volume + volumeMounts** (Dateien). Die Quelle zeigt beim Volume nur die Hälfte.',
    'Fehlt etwas: Variablen → `CreateContainerConfigError`, Volume → `ContainerCreating` (`FailedMount`); Anlegen der ConfigMap heilt den Pod. Schlüssel sind **case-sensitiv**.',
    '**Variablen** sind ab Containerstart fixiert (→ `rollout restart`); **Dateien** im Volume werden nachgeführt (nicht bei `subPath`).',
  ],
}
