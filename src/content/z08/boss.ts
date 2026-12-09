import type { Boss } from '../../core/types'

const WARDEN = 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: warden\nspec:\n  restartPolicy: Never\n  containers:\n  - name: warden\n    image: busybox\n    command: ["echo"]\n    args: ["Tor $(GATE)"]\n    env:\n    - name: GATE\n      valueFrom:\n        configMapKeyRef:\n          name: gate-config\n          key: GATE\n'
const GATE_CM = 'apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: gate-config\ndata:\n  GATE: 7\n'
const WARDEN_DEPLOY = 'apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: warden\nspec:\n  replicas: 2\n  selector:\n    matchLabels:\n      app: warden\n  template:\n    metadata:\n      labels:\n        app: warden\n    spec:\n      containers:\n      - name: warden\n        image: webapp-mysql\n        envFrom:\n        - secretRef:\n            name: app-secret\n'

export const boss08: Boss = {
  zoneId: 'z08',
  name: 'TRESORWÄCHTER K-8',
  tagline: 'Er kennt jeden Befehl, jede Einstellung und jedes Geheimnis – und prüft, ob du sie sicher behandelst.',
  intro: 'Der Wächter des Config-Vault lässt dich erst durch, wenn du zeigst, dass du Konfiguration **und** Geheimnisse beherrschst: Er stellt dir einen Befehl, der Kubernetes-Variablen erwartet, eine ConfigMap, die ein Typ-Detail verweigert, ein Secret mit schlafenden Fallen, einen Pod, der aus dem falschen Namespace liest, und am Ende die Frage, was zu tun ist, wenn ein Passwort **doch** im Repository landete.',
  stages: [
    {
      title: 'Phase 1 · Das Tor',
      story: 'Der Wächter spricht: „**Tor 7**.“ Sein Pod `warden` liest die Nummer aus einer ConfigMap, die es noch nicht gibt – und die Datei dafür verweigert der API-Server.',
      task: {
        id: 'b08-s1', kind: 'lab', bossOnly: true, concepts: ['cfg.expand', 'cfg.cmdargs', 'cm.inject', 'cm.errors', 'cm.create'],
        prompt: 'Wende `warden.yml` an. Der Pod bleibt hängen: Lies den Grund (`describe pod warden`). Die ConfigMap `gate-config` liegt als `gate.yml` vor – der API-Server lehnt sie ab. Repariere die Datei (`sed -i`), wende sie an und prüfe, dass der Pod danach **von selbst** läuft (`Completed`) und im Log **„Tor 7“** steht.',
        seed: { files: { 'warden.yml': { text: WARDEN, kind: 'Pod' }, 'gate.yml': { text: GATE_CM, kind: 'Object' } } },
        goals: [
          { text: 'Du hast den Fehler des Pods gelesen', goal: { t: 'ran', re: '^kubectl describe pod warden$' } },
          { text: 'ConfigMap `gate-config` mit `GATE` = „7“', goal: { t: 'cfg', kind: 'configmap', name: 'gate-config', key: 'GATE', value: '7' } },
          { text: 'Der Pod ist `Completed`', goal: { t: 'podStatus', pod: 'warden', status: 'Completed' } },
          { text: 'Das Log lautet „Tor 7“', goal: { t: 'podOut', pod: 'warden', re: '^Tor 7$' } },
        ],
        solution: ['kubectl apply -f warden.yml', 'kubectl get pods', 'kubectl describe pod warden', 'kubectl apply -f gate.yml', "sed -i 's/GATE: 7/GATE: \"7\"/' gate.yml", 'kubectl apply -f gate.yml', 'kubectl get pods', 'kubectl logs warden'],
        hint: 'Der Pod startet, sobald die ConfigMap existiert – ohne Neuanlage. Die ConfigMap braucht einen **String**.',
        explain: 'Zwei Ebenen: Der Pod meldet `CreateContainerConfigError`, bis die ConfigMap da ist (das kubelet probiert erneut). Die Datei scheitert an der Typregel (`7` ist eine Zahl). `$(GATE)` in `args` wird von Kubernetes ersetzt – ohne Shell.',
      },
    },
    {
      title: 'Phase 2 · Das Schloss',
      story: 'Der Wächter zeigt dir das Manifest, mit dem seine Anwendung ihr Passwort aus dem Secret `app-secret` (Schlüssel `DB_Host`, `DB_User`, `DB_Password`) beziehen will – und lässt dich die Fehler finden, ehe er es einbaut.',
      task: {
        id: 'b08-s2', kind: 'yaml', bossOnly: true, concepts: ['sec.use', 'cm.inject', 'sec.create'],
        prompt: 'Das Secret hat die Schlüssel `DB_Host`, `DB_User`, `DB_Password`. Finde die **drei** Fehler im Pod-Manifest.',
        code: 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: warden\nspec:\n  containers:\n  - name: warden\n    image: webapp-mysql\n    env:\n    - name: DB_PASSWORD\n      valueFrom:\n        secretRef:\n          name: app-secret\n          key: DB_PASSWORD\n    volumeMounts:\n    - name: secret-volume\n      mountPath: /etc/secret\n  volumes:\n  - name: secret-volume\n    secret:\n      name: app-secret',
        bugs: [
          { line: 11, why: 'Für **einen** Schlüssel heißt das Feld `secretKeyRef` (`secretRef` gehört zu `envFrom`).', fixes: ['        secretRef:', '        secretKeyRef:', '        secret:'], fix: 1 },
          { line: 13, why: 'Schlüssel sind **case-sensitiv**: Das Secret enthält `DB_Password`, nicht `DB_PASSWORD`.', fixes: ['          key: DB_PASSWORD', '          key: DB_Password', '          key: password'], fix: 1 },
          { line: 20, why: 'Im Secret-Volume heißt das Feld `secretName` (nicht `name`).', fixes: ['      name: app-secret', '      secretName: app-secret', '      secret: app-secret'], fix: 1 },
        ],
        hint: 'Zwei Feldnamen und eine Groß-/Kleinschreibung.',
        explain: '`secretKeyRef` (ein Schlüssel) gegenüber `secretRef` (alles per envFrom), exakte Schlüsselnamen und `secretName` im Volume – ähnlich wie bei ConfigMaps (`configMapKeyRef`, `name`) – sind die Standardfallen.',
      },
    },
    {
      title: 'Phase 3 · Der Schlüsselwechsel',
      story: 'Das Passwort aus dem Secret ist durchgesickert. Du musst es **rotieren**: neues Passwort `n3w-p4ss`, ohne ein Manifest mit Klartext auf der Platte, und die laufenden Pods des Deployments `warden` müssen es auch wirklich benutzen.',
      task: {
        id: 'b08-s3', kind: 'lab', bossOnly: true, concepts: ['sec.create', 'sec.view', 'sec.use', 'cm.update', 'cfg.env'],
        prompt: 'Wende `warden.yml` an (Deployment mit `envFrom: secretRef: app-secret`) und prüfe das aktuelle Passwort im Pod (`exec deploy/warden -- printenv DB_Password`). Setze dann `DB_Password` auf **`n3w-p4ss`** (Host und Benutzer behalten!), **ohne Manifest-Datei**: `create secret generic … --dry-run=client -o yaml | kubectl apply -f -`. Stelle sicher, dass die Pods das neue Passwort verwenden, und prüfe es im Pod.',
        seed: { images: { 'webapp-mysql': { entrypoint: ['python', 'app.py'], server: true, needs: ['DB_Host', 'DB_User', 'DB_Password'], reads: ['DB_Host', 'DB_User'] } }, secrets: [{ name: 'app-secret', data: { DB_Host: 'mysql', DB_User: 'root', DB_Password: 'p@ssw0rd' } }], files: { 'warden.yml': { text: WARDEN_DEPLOY, kind: 'Deployment' } } },
        goals: [
          { text: 'Du hast das alte Passwort im Pod geprüft', goal: { t: 'ran', re: '^kubectl exec deploy/warden -- printenv DB_Password$' } },
          { text: 'Secret enthält das neue Passwort', goal: { t: 'cfg', kind: 'secret', name: 'app-secret', key: 'DB_Password', value: 'n3w-p4ss' } },
          { text: 'Host und Benutzer sind erhalten', goal: { t: 'cfg', kind: 'secret', name: 'app-secret', key: 'DB_User', value: 'root' } },
          { text: 'Du hast die Pods neu ausgerollt', goal: { t: 'ran', re: '^kubectl rollout restart deployment/warden$' } },
          { text: 'Die laufenden Pods haben das neue Passwort', goal: { t: 'podEnv', pod: 'warden', key: 'DB_Password', value: 'n3w-p4ss' } },
        ],
        solution: ['kubectl apply -f warden.yml', 'kubectl exec deploy/warden -- printenv DB_Password', 'kubectl create secret generic app-secret --from-literal=DB_Host=mysql --from-literal=DB_User=root --from-literal=DB_Password=n3w-p4ss --dry-run=client -o yaml | kubectl apply -f -', 'kubectl exec deploy/warden -- printenv DB_Password', 'kubectl rollout restart deployment/warden', 'kubectl rollout status deployment/warden', 'kubectl exec deploy/warden -- printenv DB_Password'],
        hint: 'Alle drei Schlüssel müssen im neuen Secret stehen – `apply` ersetzt den Inhalt. Variablen übernehmen erst nach einem Neustart der Pods.',
        explain: 'Dry-run + `apply -f -` erzeugt/ändert das Secret, ohne Klartext-Datei. Die laufenden Pods behalten ihre Umgebung bis zum Neustart (`rollout restart`); mit einem Secret-**Volume** würde die Datei sich nach einer Weile ändern.',
      },
    },
    {
      title: 'Phase 4 · Die stille Falle',
      story: 'Ein Pod des Wächters bleibt in `CrashLoopBackOff`, obwohl alles richtig aussieht: Das Secret existiert, die Konfiguration verweist darauf – und kein Fehler wegen eines fehlenden Secrets.',
      task: {
        id: 'b08-s4', kind: 'diagnose', bossOnly: true, concepts: ['cm.errors', 'sec.use', 'cfg.env', 'sec.risks'],
        prompt: 'Der Pod `warden` im Namespace `default` stürzt ab, ohne dass ein „secret not found“-Fehler auftaucht. Finde die Ursache.',
        scenario: 'Image `webapp-mysql` verlangt die Variablen `DB_Host`, `DB_User`, `DB_Password`. Der Pod nutzt `envFrom: secretRef: app-secret`. Das Team beteuert: „Das Secret gibt es doch.“',
        needClues: 3,
        commands: [
          { label: 'kubectl get pod warden', re: '^kubectl get pods? warden$', out: 'NAME     READY   STATUS             RESTARTS      AGE\nwarden   0/1     CrashLoopBackOff   6 (20s ago)   9m', clue: true },
          { label: 'kubectl logs warden', re: '^kubectl logs warden$', out: 'FATAL: required environment variable DB_Host is not set', clue: true },
          { label: 'kubectl describe pod warden', re: '^kubectl describe pod warden$', out: 'Environment Variables from:\n  app-secret  Secret  Optional: true\nState: Waiting (CrashLoopBackOff)', clue: true },
          { label: 'kubectl get secrets', re: '^kubectl get secrets?$', out: 'No resources found in default namespace.', clue: true },
          { label: 'kubectl get secrets --all-namespaces', re: '^kubectl get secrets? (-A|--all-namespaces)$', out: 'NAMESPACE   NAME         TYPE     DATA   AGE\nvault       app-secret   Opaque   3      2d', clue: true },
          { label: 'kubectl get nodes', re: '^kubectl get nodes?$', out: 'NAME       STATUS   ROLES           AGE\nminikube   Ready    control-plane   3d' },
        ],
        question: 'Was ist die Ursache?',
        options: [
          { text: 'Das Secret liegt im Namespace `vault`, der Pod läuft in `default`. Wegen `optional: true` meldet Kubernetes keinen Fehler – die Variablen fehlen einfach. Secret im richtigen Namespace anlegen und `optional` entfernen.', why: '' },
          { text: 'Das Secret ist falsch base64-kodiert; der API-Server hätte es sonst abgelehnt.', why: 'Es geht um ein fehlendes Secret im Namespace, nicht um dessen Inhalt.' },
          { text: 'Der Node ist nicht bereit.', why: 'Der Node ist `Ready`.' },
          { text: 'Die Anwendung stürzt immer ab, wenn ein Secret im Spiel ist.', why: 'Sie stürzt ab, weil `DB_Host` fehlt – das Log nennt es.' },
        ],
        correct: 0,
        hint: 'Vergleiche, in welchem Namespace das Secret liegt – und was `optional: true` bewirkt.',
        explain: 'Secrets (und ConfigMaps) sind namespaced. `optional: true` unterdrückt das `CreateContainerConfigError`, sodass das Problem erst im Anwendungs-Log sichtbar wird. Ohne `optional` hätte der Pod den Fehler sofort gezeigt.',
      },
    },
    {
      title: 'Phase 5 · Das Siegel',
      story: 'Der Wächter prüft, ob du verstanden hast, **was** Verschlüsselung in etcd schützt – und was nicht.',
      task: {
        id: 'b08-s5', kind: 'multi', bossOnly: true, concepts: ['sec.etcd', 'sec.risks', 'sec.why', 'cm.update'],
        prompt: 'Encryption at Rest ist aktiv (aescbc als erster Provider, alle Secrets neu geschrieben). Welche Aussagen stimmen?',
        options: [
          { text: 'Ein Angreifer mit Zugriff auf eine **etcd-Sicherung** sieht nur Chiffretext statt der Secret-Werte.', correct: true, why: 'Das ist der Zweck der Verschlüsselung in etcd.' },
          { text: '`kubectl get secret app-secret -o yaml` zeigt jetzt Chiffretext.', correct: false, why: 'Der API-Server entschlüsselt beim Lesen – die API liefert weiter base64-Werte.' },
          { text: 'Wer per RBAC `get secrets` darf, kann die Werte weiterhin lesen.', correct: true, why: 'Verschlüsselung ersetzt keine Zugriffskontrolle.' },
          { text: 'Das Einchecken der Secret-Manifeste in Git ist jetzt unproblematisch.', correct: false, why: 'Die Manifest-Dateien sind unverändert lesbar (nur kodiert).' },
          { text: 'Der Schlüssel in `enc.yaml` liegt auf der Control Plane – wer ihn lesen kann, kann etcd-Daten entschlüsseln.', correct: true, why: 'Deshalb sind KMS-Provider mit externem Schlüssel stärker.' },
          { text: 'Laufende Pods bekommen dank Verschlüsselung automatisch geänderte Secret-Werte als Umgebungsvariablen.', correct: false, why: 'Mit Verschlüsselung hat das nichts zu tun: Variablen sind beim Start fixiert.' },
        ],
        hint: 'Verschlüsselung schützt **ruhende Daten** in etcd – nicht die API und nicht die Dateien.',
        explain: 'Encryption at Rest schützt vor Zugriff auf die etcd-Daten (Platte, Backup). Gegen berechtigte Leser (RBAC), Git-Funde und den Schlüssel-Diebstahl hilft sie nicht.',
      },
    },
    {
      title: 'Phase 6 · Der Vorfall',
      story: 'Ein Entwickler hat `secret.yml` mit dem Datenbank-Passwort in ein öffentliches Repository gepusht. Der Wächter fragt: „Was zuerst?“',
      task: {
        id: 'b08-s6', kind: 'order', bossOnly: true, concepts: ['sec.risks', 'sec.create', 'cm.update', 'sec.etcd'],
        prompt: 'Bringe die Maßnahmen in eine sinnvolle Reihenfolge.',
        items: [
          'Das Passwort in der Datenbank **ändern/widerrufen** – das alte gilt als kompromittiert',
          'Das neue Passwort als Secret im Cluster eintragen (`dry-run | apply`, ohne Klartext-Datei)',
          'Die Pods neu ausrollen (`rollout restart`), damit sie das neue Passwort verwenden',
          'Die Datei aus dem Repository entfernen (und die Historie bereinigen)',
          'Künftig: Secrets nicht mehr als Manifest einchecken; Zugriff per RBAC einschränken, Encryption at Rest aktivieren',
        ],
        hint: 'Was entwertet den Schaden **sofort**? Erst das, dann der Rest.',
        explain: 'Ein einmal veröffentlichtes Passwort ist verbrannt – Löschen aus Git genügt nicht, es kann längst kopiert sein. Zuerst das Geheimnis entwerten, dann den Cluster umstellen (inkl. Neustart), dann aufräumen und vorbeugen.',
      },
    },
  ],
  victory: 'Der Wächter lässt den Schlüsselring sinken. „Du kennst den Unterschied zwischen **kodiert** und **geschützt**, zwischen **Einstellung** und **Geheimnis**.“ Das Tor des Config-Vault öffnet sich – dahinter wartet das Symbiose-Labor.',
  reward: { xp: 700, credits: 200, item: 'Vault-Schlüssel' },
}
