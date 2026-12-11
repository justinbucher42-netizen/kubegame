import type { Mission } from '../../core/types'
import { apiManifest } from '../../core/auth'

const NODES = [{ name: 'controlplane', role: 'control-plane' as const }, { name: 'node01' }]
const MOUNT = [{ name: 'usr-details', mountPath: '/tmp/users', hostPath: '/tmp/users' }]
const READER = 'apiVersion: rbac.authorization.k8s.io/v1\nkind: Role\nmetadata:\n  namespace: default\n  name: pod-reader\nrules:\n- apiGroups: [""]\n  resources: ["pods"]\n  verbs: ["get", "watch", "list"]\n---\napiVersion: rbac.authorization.k8s.io/v1\nkind: RoleBinding\nmetadata:\n  name: read-pods\n  namespace: default\nsubjects:\n- kind: User\n  name: USER\n  apiGroup: rbac.authorization.k8s.io\nroleRef:\n  kind: Role\n  name: pod-reader\n  apiGroup: rbac.authorization.k8s.io\n'
const MAN = '/etc/kubernetes/manifests/kube-apiserver.yaml'
const SED_FLAG = `sed -i 's#    - kube-apiserver#    - kube-apiserver\\n    - --token-auth-file=/tmp/users/user-token-details.csv#' ${MAN}`
const SED_MOUNT = `sed -i 's#    volumeMounts:#    volumeMounts:\\n    - mountPath: /tmp/users\\n      name: usr-details\\n      readOnly: true#' ${MAN}`
const SED_VOL = `sed -i 's#  volumes:#  volumes:\\n  - hostPath:\\n      path: /tmp/users\\n      type: DirectoryOrCreate\\n    name: usr-details#' ${MAN}`
const SOURCE_POD = 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: kube-apiserver\n  namespace: kube-system\nspec:\n  containers:\n  - command:\n    - kube-apiserver\n    - --authorization-mode=Node,RBAC\n    - --basic-auth-file=/tmp/users/user-details.csv\n    - --token-auth-file=/tmp/users/user-token-details.csv\n    image: k8s.gcr.io/kube-apiserver-amd64:v1.11.3\n    name: kube-apiserver\n    volumeMounts:\n    - mountPath: /tmp/users\n      name: usr-details\n      readOnly: true\n  volumes:\n  - hostPath:\n      path: /tmp/users\n      type: DirectoryOrCreate\n    name: usr-details-x'

export const m112: Mission = {
  id: 'm-11-2', zoneId: 'z11', order: 2, title: 'Authentifizierung: Wer bist du?', sourceId: '6.2', difficulty: 3, minutes: 50,
  alert: 'ZERTIFIKATS-TRESOR · Ein Kollege hat ein Rezept aus dem Internet in den API-Server kopiert – seitdem antwortet `kubectl` nicht mehr. Du bringst den Zugang zurück und baust die Anmeldung richtig.',
  briefing: 'Kubernetes **verwaltet keine Benutzer**: Es gibt kein `kubectl create user`. Der API-Server prüft nur, **womit** sich jemand ausweist – Zertifikat, Token, externer Identitätsdienst. Du richtest eine **statische Token-Datei** ein (der einfachste, aber unsicherste Weg), baust sie in das Static-Pod-Manifest des API-Servers ein, findest heraus, warum die **Passwortdatei der Quelle** den API-Server zum Absturz bringt, und liest typische Fehler aus `crictl logs`.',
  concepts: [
    { id: 'auth.mech', title: 'Mechanismen und Benutzerarten', skill: 'security', summary: 'Menschen (Admins, Entwickler) und **Maschinen** (Prozesse, Dienste) greifen auf den API-Server zu. **Kubernetes verwaltet keine Benutzerkonten**; es verlässt sich auf Quellen wie **Zertifikate**, **Token** (statische Datei, Bootstrap, OIDC, Webhook) oder externe Dienste. Nur **ServiceAccounts** sind echte API-Objekte (für Pods/Prozesse, Sektor 13).' },
    { id: 'auth.static', title: 'Statische Token-Datei', skill: 'security', summary: '`--token-auth-file=DATEI` (CSV: `token,user,uid[,"gruppe1,gruppe2"]`, **ohne Leerzeichen nach den Kommas**). Das Token wird als `Authorization: Bearer TOKEN` gesendet. Nachteile: Klartext auf der Platte, **kein Ablauf**, Änderungen wirken **erst nach Neustart** des API-Servers. Für Lernumgebungen ok, in Produktion zu ersetzen (OIDC, Zertifikate).' },
    { id: 'auth.basic', title: 'Basic-Auth ist entfernt', skill: 'security', summary: '`--basic-auth-file` (Benutzername/Passwort) wurde mit **Kubernetes 1.19 entfernt**. Gibt man das Flag trotzdem an, bricht der API-Server beim Start mit **„unknown flag“** ab – ein Cluster-Ausfall. Die Quelle weist selbst darauf hin, zeigt das Rezept aber trotzdem.' },
    { id: 'auth.apiserver', title: 'API-Server per Manifest konfigurieren und debuggen', skill: 'security', summary: 'kubeadm startet den API-Server als **Static Pod**: Optionen, Volumes und Mounts stehen in `/etc/kubernetes/manifests/kube-apiserver.yaml`; das kubelet startet ihn bei jeder Änderung neu (ca. 30 s ohne API). Dateien sind im Container nur sichtbar, wenn sie per **hostPath-Volume + volumeMount** eingehängt sind. Läuft der API-Server nicht, hilft auf dem Node `crictl ps -a` und `crictl logs ID`.' },
    { id: 'auth.link', title: 'Authentifiziert ≠ berechtigt', skill: 'security', summary: 'Ein gültiges Token beantwortet nur „wer“. Ohne **Role** und **RoleBinding** (oder ClusterRole/-Binding) lautet die Antwort **403 Forbidden** mit dem Benutzernamen. Erst die Bindung verbindet Benutzer und Rechte (Sektor 13).' },
  ],
  theory: [
    {
      title: 'Wer sind die „Benutzer“?', level: 'basics',
      blocks: [
        { t: 'text', md: 'Auf den API-Server greifen **Administratoren**, **Entwickler**, **Anwendungen von Drittanbietern** (Integrationen) und die Komponenten des Clusters zu. **Endbenutzer** der Anwendungen im Cluster melden sich bei den Anwendungen an – nicht bei Kubernetes. Für den Zugang gilt: Jede Anfrage, ob `kubectl` oder direkt per HTTP, geht an den **kube-apiserver**, der sie authentifiziert, **bevor** er sie bearbeitet.' },
        { t: 'callout', kind: 'why', title: 'Es gibt keinen „Benutzer“ im Cluster', md: '`kubectl get users` gibt es nicht. Ein „Benutzer“ ist einfach **ein Name aus einer Identitätsquelle** – dem Common Name (`CN`) eines Zertifikats, einer Zeile in der Token-Datei oder einem OIDC-Claim. Der API-Server speichert ihn nirgends; er taucht nur in Anfragen, Protokollen und RBAC-Bindungen auf. **Maschinen** bekommen dagegen echte API-Objekte: **ServiceAccounts**.' },
        { t: 'compare', head: ['Mechanismus', 'Quelle der Identität', 'Einschätzung'], rows: [
          ['Client-Zertifikat', '`CN` = Benutzer, `O` = Gruppen', 'Standard für Admins/Komponenten (Missionen 3–4, Sektor 12)'],
          ['Statische Token-Datei', 'Zeile `token,user,uid,groups`', 'einfach, aber **Klartext, ohne Ablauf, Neustart nötig**'],
          ['Statische Passwortdatei', 'Zeile `password,user,uid`', '**seit 1.19 entfernt**'],
          ['ServiceAccount-Token', 'JWT, vom Cluster ausgestellt', 'für Pods/Prozesse (Sektor 13)'],
          ['Bootstrap-Token', 'Secret in `kube-system`', 'nur zum Beitreten neuer Nodes'],
          ['OIDC / Webhook-Token', 'externer Identitätsdienst (z. B. LDAP, Keycloak, Cloud-IAM)', 'Standard in Unternehmen'],
        ] },
        { t: 'callout', kind: 'source', title: 'Zur Quelle', md: 'Die Quelle nennt LDAP/Kerberos als externe Dienste – angebunden werden sie heute über **OIDC** oder **Webhook-Token-Authentifizierung**. Ein „Benutzer“ ist *nicht* anlegbar; das stimmt (Abschnitt oben).' },
      ],
    },
    {
      title: 'Statische Token-Datei einrichten', level: 'advanced',
      blocks: [
        { t: 'code', lang: 'bash', code: '# user-token-details.csv  –  Format: token,user,uid[,"gruppe1,gruppe2"]   (KEINE Leerzeichen nach den Kommas)\nk8s-dev-7f3a91,user1,u0001,dev\n\n# Anfrage mit Token (Bearer):\ncurl -k -H "Authorization: Bearer k8s-dev-7f3a91" https://localhost:6443/api/v1/namespaces/default/pods\n# oder mit kubectl:\nkubectl --token=k8s-dev-7f3a91 get pods' },
        { t: 'steps', title: 'So bindest du die Datei in den API-Server ein', steps: [
          { title: '1 · Datei auf dem Control-Plane-Node anlegen', md: 'z. B. `/tmp/users/user-token-details.csv` (nur zum Üben – Produktion: geschützter Ort wie `/etc/kubernetes/auth/`).' },
          { title: '2 · Flag ins Manifest', md: 'In `/etc/kubernetes/manifests/kube-apiserver.yaml` unter `command:` die Zeile `- --token-auth-file=/tmp/users/user-token-details.csv` ergänzen. (Die Quelle schreibt `--tokenauth file` – ein Tippfehler.)' },
          { title: '3 · Datei in den Container bringen', md: 'Der API-Server läuft **im Container** und sieht nur Gemountetes: `volumeMounts` (`mountPath: /tmp/users`) **und** `volumes` (`hostPath: /tmp/users`) mit **gleichem `name`** ergänzen. Fehlt das, startet der API-Server nicht („no such file or directory“).' },
          { title: '4 · Neustart abwarten', md: 'Das kubelet bemerkt die Änderung und startet den Static Pod neu. Ca. 30 s antwortet `kubectl` mit „connection refused“. Danach das Token testen.' },
        ] },
        { t: 'code', lang: 'yaml', code: '# kube-apiserver.yaml (Auszug)\n  containers:\n  - command:\n    - kube-apiserver\n    - --authorization-mode=Node,RBAC\n    - --token-auth-file=/tmp/users/user-token-details.csv\n    image: registry.k8s.io/kube-apiserver:v1.30.0\n    volumeMounts:\n    - mountPath: /tmp/users\n      name: usr-details\n      readOnly: true\n  volumes:\n  - hostPath:\n      path: /tmp/users\n      type: DirectoryOrCreate\n    name: usr-details' },
        { t: 'callout', kind: 'pitfall', title: 'Leerzeichen und Neustart', md: 'Die Quelle formatiert die Datei mit **Leerzeichen nach den Kommas** (`token, user11, u0001, group1`). Der API-Server liest die Datei als CSV: Die Leerzeichen bleiben **Teil des Werts** – der Benutzer heißt dann `" user11"` und passt auf keine RoleBinding. Außerdem wird die Datei **nur beim Start** gelesen: Änderungen an der Datei wirken erst, wenn der API-Server neu startet (Manifest kurz entfernen und zurücklegen, oder das Manifest ändern).' },
      ],
    },
    {
      title: 'Passwortdatei: das Rezept, das den Cluster abschaltet', level: 'production',
      blocks: [
        { t: 'callout', kind: 'source', title: 'Veraltet: `--basic-auth-file` und das Beispiel-Manifest', md: 'Die Quelle erklärt Basic-Auth (`curl -u user1:password123`) und vermerkt, dass es seit 1.19 nicht mehr existiert – zeigt aber noch das Manifest dazu. Wer es nachbaut, startet den API-Server mit einem **unbekannten Flag**: `Error: unknown flag: --basic-auth-file`. Dazu: Das Beispiel nutzt das Image `k8s.gcr.io/kube-apiserver-amd64:v1.11.3` (Registry eingefroren, Version von 2018, Namenssuffix `-amd64` unüblich). Heute: `registry.k8s.io/kube-apiserver:v1.30.0` – die Version muss zum Cluster passen. Auch `--allow-privleged` im Quell-Auszug ist ein Tippfehler (`--allow-privileged`).' },
        { t: 'steps', title: 'Wenn der API-Server nicht mehr startet', steps: [
          { title: '1 · Symptom', md: '`kubectl get nodes` → `The connection to the server … was refused`. Der API-Server läuft nicht; kubectl kann nichts mehr über ihn reparieren.' },
          { title: '2 · Auf den Control-Plane-Node', md: '`ssh controlplane`. Dort geht es **ohne** API-Server: `crictl ps -a` zeigt den Container `kube-apiserver` im Zustand **Exited** (Spalte ATTEMPT zählt die Neustarts).' },
          { title: '3 · Log lesen', md: '`crictl logs CONTAINER-ID` zeigt den Grund: `unknown flag`, `no such file or directory`, `tls: private key does not match public key` …' },
          { title: '4 · Manifest reparieren', md: 'Datei in `/etc/kubernetes/manifests/` korrigieren; das kubelet startet den Pod neu. Gelingt der Start, steht der Container wieder in `crictl ps`.' },
        ] },
        { t: 'callout', kind: 'best', title: 'Vorher sichern', md: 'Kopiere das Manifest **vor** jeder Änderung außerhalb des Manifest-Verzeichnisses (`cp … /root/kube-apiserver.yaml.bak`). Eine Kopie *im* Verzeichnis würde als zusätzlicher Static Pod gestartet.' },
      ],
    },
    {
      title: 'Danach: berechtigen', level: 'advanced',
      blocks: [
        { t: 'text', md: 'Ein erkanntes Token reicht nicht: `user1` bekommt zunächst **403**. Erst eine **Role** und eine **RoleBinding** geben ihm Rechte. Die Quelle legt dafür `pod-reader` und `read-pods` an – im Detail folgt das in Sektor 13.' },
        { t: 'code', lang: 'yaml', code: 'apiVersion: rbac.authorization.k8s.io/v1\nkind: Role\nmetadata:\n  namespace: default\n  name: pod-reader\nrules:\n- apiGroups: [""]\n  resources: ["pods"]\n  verbs: ["get", "watch", "list"]\n---\napiVersion: rbac.authorization.k8s.io/v1\nkind: RoleBinding\nmetadata:\n  name: read-pods\n  namespace: default\nsubjects:\n- kind: User\n  name: user1\n  apiGroup: rbac.authorization.k8s.io\nroleRef:\n  kind: Role\n  name: pod-reader\n  apiGroup: rbac.authorization.k8s.io' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm112-c1', kind: 'classify', concepts: ['auth.mech', 'auth.basic'],
      prompt: 'Ordne die Authentifizierungsmethoden ein.',
      categories: ['Aktuell und empfohlen', 'Möglich, aber unsicher', 'Entfernt'],
      items: [
        { text: 'Client-Zertifikate', cat: 0, why: 'Standard für Admins und Cluster-Komponenten.' },
        { text: 'OIDC mit externem Identitätsdienst', cat: 0, why: 'Zentrale Benutzerverwaltung, kurzlebige Token, Gruppen aus dem Identitätsdienst.' },
        { text: 'Statische Token-Datei', cat: 1, why: 'Klartext, kein Ablauf, Neustart für Änderungen.' },
        { text: 'Statische Passwortdatei (`--basic-auth-file`)', cat: 2, why: 'Seit Kubernetes 1.19 gibt es das Flag nicht mehr.' },
        { text: 'ServiceAccount-Token für Pods', cat: 0, why: 'Der vorgesehene Weg für Prozesse im Cluster.' },
        { text: 'Anonymer Zugriff mit Schreibrechten', cat: 1, why: 'Technisch einstellbar, aber ein Sicherheitsrisiko.' },
      ],
      hint: 'Was wurde entfernt? Was liegt im Klartext auf der Platte?',
      explain: 'Sichere Quellen sind Zertifikate, OIDC und ServiceAccounts. Statische Dateien sind ein Lernhilfsmittel; die Passwortdatei gibt es nicht mehr.',
    },
    {
      id: 'm112-c2', kind: 'fill', concepts: ['auth.static', 'auth.mech'],
      prompt: 'Vervollständige die Zeile der Token-Datei und die Anfrage damit.',
      template: '# user-token-details.csv\n{0},user1,{1},dev\n\ncurl -k -H "Authorization: {2} k8s-dev-7f3a91" https://localhost:6443/api/v1/pods\n# Trennzeichen: {3}',
      blanks: [
        { options: ['k8s-dev-7f3a91', 'user1', 'password123'], correct: 0, why: 'Die erste Spalte ist das **Token**.' },
        { options: ['u0001', 'k8s-dev-7f3a91', 'dev'], correct: 0, why: 'Die dritte Spalte ist die **UID** des Benutzers.' },
        { options: ['Bearer', 'Basic', 'Token'], correct: 0, why: 'Tokens werden als `Authorization: Bearer TOKEN` gesendet.' },
        { options: ['Komma ohne Leerzeichen', 'Komma mit Leerzeichen', 'Semikolon'], correct: 0, why: 'Der API-Server liest die Datei als CSV; Leerzeichen würden Teil des Namens.' },
      ],
      hint: 'Spalten: token, user, uid, gruppen.',
      explain: 'Format `token,user,uid[,gruppen]`. Das Token reist im Header `Authorization: Bearer …`. Leerzeichen nach den Kommas sind ein häufiger Fehler.',
    },
    {
      id: 'm112-c3', kind: 'lab', concepts: ['auth.static', 'auth.apiserver', 'auth.link'],
      prompt: '**Token-Authentifizierung einrichten.** Melde dich auf der Control Plane an (`ssh controlplane`). (1) `mkdir -p /tmp/users`, dann die Token-Datei: `echo "k8s-dev-7f3a91,user1,u0001,dev" > /tmp/users/user-token-details.csv`. (2) Ergänze im Manifest `/etc/kubernetes/manifests/kube-apiserver.yaml` per `sed -i` (a) die Zeile `- --token-auth-file=…` nach `- kube-apiserver`, (b) einen `volumeMounts`-Eintrag und (c) ein `volumes`-Element `usr-details` (hostPath `/tmp/users`). (3) `exit`, `sleep 40`. (4) Frage mit dem Token die Pods ab – du erhältst **403**, weil `user1` noch keine Rechte hat. (5) Lege mit `kubectl apply -f pod-reader.yml` Role und RoleBinding an und frage erneut.',
      seed: { nodes: NODES, deployments: [{ name: 'web', image: 'nginx', replicas: 2 }], files: { 'pod-reader.yml': { text: READER.replace('USER', 'user1'), kind: 'Object' } } },
      goals: [
        { text: 'Die Token-Datei enthält `user1`', goal: { t: 'file', path: '/tmp/users/user-token-details.csv', re: '^k8s-dev-7f3a91,user1,u0001' } },
        { text: '`--token-auth-file` ist im Manifest gesetzt', goal: { t: 'flag', name: 'token-auth-file', re: 'user-token-details\\.csv$' } },
        { text: 'Der API-Server läuft mit der neuen Konfiguration', goal: { t: 'apiup', up: true } },
        { text: 'Das Token wird als `user1` erkannt', goal: { t: 'tok', token: 'k8s-dev-7f3a91', user: 'user1' } },
        { text: '`user1` darf Pods im Namespace default lesen', goal: { t: 'can', user: 'user1', verb: 'list', resource: 'pods', ns: 'default' } },
        { text: '`user1` darf keine Nodes lesen', goal: { t: 'can', user: 'user1', verb: 'list', resource: 'nodes', yes: false } },
      ],
      solution: ['ssh controlplane', 'mkdir -p /tmp/users', 'echo "k8s-dev-7f3a91,user1,u0001,dev" > /tmp/users/user-token-details.csv', SED_FLAG, SED_MOUNT, SED_VOL, 'exit', 'sleep 40', 'curl -s -k -H "Authorization: Bearer k8s-dev-7f3a91" https://localhost:6443/api/v1/namespaces/default/pods', 'kubectl apply -f pod-reader.yml', 'curl -s -k -H "Authorization: Bearer k8s-dev-7f3a91" https://localhost:6443/api/v1/namespaces/default/pods'],
      hint: 'Drei Änderungen am Manifest: Flag, `volumeMounts`-Eintrag, `volumes`-Eintrag – mit demselben `name`. Ohne Mount sieht der Container die Datei nicht. Während des Neustarts antwortet kubectl nicht.',
      explain: 'Der API-Server liest die Token-Datei beim Start. Sie muss im Container sichtbar sein (hostPath + volumeMount). Mit gültigem Token erscheint `user1` – aber ohne Role/RoleBinding mit **403**. Die Bindung erlaubt `get/list/watch` auf Pods **nur im Namespace default**.',
    },
    {
      id: 'm112-c4', kind: 'lab', concepts: ['auth.basic', 'auth.apiserver'],
      prompt: '**Der API-Server ist weg.** Ein Kollege hat das Basic-Auth-Rezept der Quelle ins Manifest übernommen. Prüfe `kubectl get nodes` (connection refused), melde dich auf der Control Plane an, finde mit `crictl ps -a` den abgestürzten Container, lies mit `crictl logs a1b2c3d4e52` den Grund, entferne die Zeile `--basic-auth-file=/tmp/users/user-details.csv` aus dem Manifest und warte, bis `kubectl get nodes` wieder antwortet.',
      seed: { nodes: [{ name: 'controlplane', role: 'control-plane', manifests: { 'kube-apiserver.yaml': apiManifest({ flags: ['--basic-auth-file=/tmp/users/user-details.csv'], mounts: MOUNT }) } }, { name: 'node01' }], files: { '/tmp/users/user-details.csv': { text: 'password123,user1,u0001\n', kind: 'Object' } } },
      goals: [
        { text: 'Du hast den Fehler im Container-Log gelesen', goal: { t: 'ran', re: '^crictl logs \\S+' } },
        { text: '`--basic-auth-file` ist aus dem Manifest entfernt', goal: { t: 'flag', name: 'basic-auth-file', absent: true } },
        { text: 'Der kube-apiserver läuft wieder', goal: { t: 'apiup', up: true } },
      ],
      solution: ['kubectl get nodes', 'ssh controlplane', 'crictl ps -a', 'crictl logs a1b2c3d4e52', "sed -i 's#    - --basic-auth-file=/tmp/users/user-details.csv##' " + MAN, 'exit', 'sleep 60', 'kubectl get nodes'],
      hint: 'Ohne API-Server bleiben dir der Node und seine Werkzeuge: `crictl`. Das Log nennt das unbekannte Flag. Den Rest erledigt das kubelet, sobald das Manifest stimmt.',
      explain: '`--basic-auth-file` gibt es seit 1.19 nicht mehr; der API-Server bricht mit „unknown flag“ ab. Static Pods repariert man am Manifest auf dem Node – nicht per kubectl. Das kubelet startet den Container nach der Korrektur automatisch.',
    },
    {
      id: 'm112-c5', kind: 'lab', concepts: ['auth.static', 'auth.link', 'auth.apiserver'],
      prompt: '**`user2` bekommt trotz RoleBinding 403.** Die Token-Datei stammt aus der Quelle (mit Leerzeichen). Wende `rbac.yml` an (Binding für `user2`) und frage mit `tok-2` die Pods ab: Die Meldung zeigt den Benutzernamen mit führendem Leerzeichen. Schreibe die Datei neu (`echo "tok-2,user2,u0002" > /tmp/users/user-token-details.csv` auf der Control Plane) und starte den API-Server neu, indem du das Manifest kurz herausnimmst (`mv /etc/kubernetes/manifests/kube-apiserver.yaml /tmp/`) und zurücklegst (`mv /tmp/kube-apiserver.yaml /etc/kubernetes/manifests/`). Warte und prüfe erneut.',
      seed: { nodes: [{ name: 'controlplane', role: 'control-plane', manifests: { 'kube-apiserver.yaml': apiManifest({ flags: ['--token-auth-file=/tmp/users/user-token-details.csv'], mounts: MOUNT }) } }, { name: 'node01' }], deployments: [{ name: 'web', image: 'nginx', replicas: 1 }], files: { '/tmp/users/user-token-details.csv': { text: 'tok-2, user2, u0002, group2\n', kind: 'Object' }, 'rbac.yml': { text: READER.replace('USER', 'user2'), kind: 'Object' } } },
      goals: [
        { text: 'Die Token-Datei hat keine Leerzeichen mehr', goal: { t: 'file', path: '/tmp/users/user-token-details.csv', re: '^tok-2,user2,u0002' } },
        { text: 'Der API-Server hat die Datei neu gelesen: `tok-2` ist `user2`', goal: { t: 'tok', token: 'tok-2', user: 'user2' } },
        { text: '`user2` darf Pods lesen', goal: { t: 'can', user: 'user2', verb: 'list', resource: 'pods', ns: 'default' } },
        { text: 'Der kube-apiserver läuft', goal: { t: 'apiup', up: true } },
      ],
      solution: ['kubectl apply -f rbac.yml', 'curl -s -k -H "Authorization: Bearer tok-2" https://localhost:6443/api/v1/namespaces/default/pods', 'ssh controlplane', 'echo "tok-2,user2,u0002" > /tmp/users/user-token-details.csv', 'mv /etc/kubernetes/manifests/kube-apiserver.yaml /tmp/', 'mv /tmp/kube-apiserver.yaml /etc/kubernetes/manifests/', 'exit', 'sleep 50', 'curl -s -k -H "Authorization: Bearer tok-2" https://localhost:6443/api/v1/namespaces/default/pods'],
      hint: 'Die Fehlermeldung nennt den Benutzer in Anführungszeichen – achte auf Leerzeichen darin. Eine geänderte Token-Datei wirkt erst nach einem Neustart des API-Servers.',
      explain: 'Der Name in der Datei ist `" user2"` (mit Leerzeichen) und passt nicht auf die RoleBinding für `user2`. Nach dem Korrigieren der Datei muss der API-Server neu starten, weil er die Token nur beim Start liest – ein kurzes Herausnehmen und Zurücklegen des Static-Pod-Manifests genügt.',
    },
    {
      id: 'm112-c6', kind: 'yaml', concepts: ['auth.basic', 'auth.apiserver'],
      prompt: 'Das Manifest nach dem Rezept der Quelle: Finde die **drei** Fehler, die den API-Server für Kubernetes 1.30 unbrauchbar machen.',
      code: SOURCE_POD,
      bugs: [
        { line: 11, why: '`--basic-auth-file` gibt es seit Kubernetes 1.19 nicht mehr – der API-Server bricht mit „unknown flag“ ab.', fixes: ['    - --basic-auth-file=/tmp/users/user-details.csv', '    - --client-ca-file=/etc/kubernetes/pki/ca.crt', '    - --password-auth-file=/tmp/users/user-details.csv'], fix: 1 },
        { line: 13, why: 'Image `k8s.gcr.io/kube-apiserver-amd64:v1.11.3` ist veraltet (eingefrorene Registry, Version von 2018); das Image muss zur Cluster-Version passen: `registry.k8s.io/kube-apiserver:v1.30.0`.', fixes: ['    image: k8s.gcr.io/kube-apiserver-amd64:v1.11.3', '    image: registry.k8s.io/kube-apiserver:v1.30.0', '    image: kube-apiserver:latest'], fix: 1 },
        { line: 23, why: 'Der Volume-Name `usr-details-x` passt nicht zum `volumeMount` `usr-details` (Zeile 17) – das Manifest ist ungültig.', fixes: ['    name: usr-details-x', '    name: usr-details', '    name: users'], fix: 1 },
      ],
      hint: 'Ein entferntes Flag, ein veraltetes Image, ein Namensfehler zwischen Mount und Volume.',
      explain: 'Entfernte Flags führen zum Absturz, Images müssen zur Cluster-Version passen, und `volumeMounts.name` muss exakt einem `volumes.name` entsprechen.',
    },
  ],
  quiz: [
    {
      id: 'm112-q1', kind: 'diagnose', concepts: ['auth.basic', 'auth.apiserver'],
      prompt: 'Seit einer Manifest-Änderung antwortet `kubectl` nicht mehr. Finde die Ursache.',
      scenario: 'kubeadm-Cluster v1.30, Änderung am API-Server-Manifest vor 10 Minuten. Du bist auf dem Control-Plane-Node.',
      needClues: 3,
      commands: [
        { label: 'kubectl get nodes', re: '^kubectl get nodes$', out: 'The connection to the server 192.168.49.2:6443 was refused - did you specify the right host or port?', clue: true },
        { label: 'crictl ps -a', re: '^crictl ps -a$', out: 'CONTAINER    IMAGE                                   CREATED    STATE    NAME             ATTEMPT\na1b2c3d4e52  registry.k8s.io/kube-apiserver:v1.30.0  2 days ago Exited   kube-apiserver   7\na1b2c3d4e51  registry.k8s.io/etcd:3.5.12-0           2 days ago Running  etcd             0', clue: true },
        { label: 'crictl logs a1b2c3d4e52', re: '^crictl logs a1b2c3d4e52$', out: 'Error: unknown flag: --basic-auth-file', clue: true },
        { label: 'systemctl status kubelet', re: '^systemctl status kubelet$', out: 'Active: active (running)' },
      ],
      question: 'Was ist die Ursache?',
      options: [
        { text: 'Das Manifest enthält das entfernte Flag `--basic-auth-file`; der API-Server bricht beim Start ab. Flag entfernen, das kubelet startet ihn neu.', why: '' },
        { text: 'Das kubelet ist abgestürzt.', why: '`systemctl status kubelet` zeigt „active (running)“.' },
        { text: 'etcd ist ausgefallen.', why: 'etcd läuft (State Running).' },
        { text: 'Das Token ist abgelaufen.', why: 'Ein Authentifizierungsfehler liefert HTTP-Antworten; hier läuft der Container nicht.' },
      ],
      correct: 0,
      hint: 'Welcher Container ist `Exited`? Was steht in seinem Log?',
      explain: 'Absturz mit „unknown flag“ → das Manifest enthält ein Flag, das die Version nicht kennt. Auf dem Node reparierbar, auch wenn der API-Server tot ist.',
    },
    {
      id: 'm112-q2', kind: 'order', concepts: ['auth.apiserver', 'auth.static'],
      prompt: 'Bringe die Schritte zum Aktivieren der Token-Authentifizierung in die richtige Reihenfolge.',
      items: ['Token-Datei auf dem Control-Plane-Node anlegen', 'Flag `--token-auth-file` im Manifest ergänzen', 'hostPath-Volume und volumeMount für das Verzeichnis ergänzen', 'Warten, bis das kubelet den API-Server neu gestartet hat', 'Mit `Authorization: Bearer …` testen; ggf. Role/RoleBinding anlegen'],
      hint: 'Erst die Datei, dann die Konfiguration, dann der Neustart, dann testen.',
      explain: 'Die Datei muss existieren, bevor der API-Server startet; er liest sie beim Start. Beim Test erwartet man erst 401/403, bis Rechte vergeben sind.',
    },
    {
      id: 'm112-q3', kind: 'multi', concepts: ['auth.mech', 'auth.static', 'auth.link'],
      prompt: 'Welche Aussagen sind richtig?',
      options: [
        { text: 'In Kubernetes legt man Benutzer mit `kubectl create user` an.', correct: false, why: 'Es gibt keine User-Objekte; nur ServiceAccounts sind API-Objekte.' },
        { text: 'Ein gültiges Token garantiert keine Rechte – ohne Role und RoleBinding folgt 403.', correct: true, why: 'Authentifizierung und Autorisierung sind getrennt.' },
        { text: 'Änderungen an der statischen Token-Datei wirken sofort, ohne Neustart.', correct: false, why: 'Die Datei wird nur beim Start des API-Servers gelesen.' },
        { text: 'Die Token-Datei muss im Container sichtbar sein, sonst startet der API-Server nicht.', correct: true, why: 'Nur per hostPath/volumeMount eingehängte Dateien existieren im Container.' },
        { text: 'Statische Token haben ein Ablaufdatum und lassen sich widerrufen.', correct: false, why: 'Sie laufen nie ab; Widerruf = Datei ändern und neu starten.' },
      ],
      hint: 'Denke an User-Objekte, Token-Reload und Ablauf.',
      explain: 'Statische Dateien sind einfach, aber unflexibel. Ohne RBAC-Bindung ist auch ein gültiger Benutzer machtlos.',
    },
  ],
  reward: { xp: 440, credits: 140, item: 'Token-Schlüsselring', lore: 'Du hast den Wachposten NEXUS-Tor neu gestimmt: Er erkennt Tokens, schweigt bei fremden und weiß jetzt, warum man ihm kein veraltetes Rezept füttert.' },
  summary: [
    'Kubernetes **verwaltet keine Benutzer**; Identität kommt aus **Zertifikaten, Token (statisch, Bootstrap, OIDC, ServiceAccount)** oder externen Diensten. Nur ServiceAccounts sind API-Objekte.',
    '**Statische Token-Datei**: `token,user,uid[,gruppen]`, **keine Leerzeichen** nach den Kommas; wird **nur beim Start** gelesen; im Container nur per hostPath + volumeMount sichtbar.',
    '**Basic-Auth (`--basic-auth-file`) wurde in 1.19 entfernt** → „unknown flag“, API-Server startet nicht. Debuggen auf dem Node: `crictl ps -a`, `crictl logs ID`, Manifest korrigieren.',
    'Authentifiziert ≠ berechtigt: ohne Role/RoleBinding **403** mit dem Benutzernamen.',
    'Quellkorrekturen: `--tokenauth file` → `--token-auth-file`; `--allow-privleged` → `--allow-privileged`; Image `k8s.gcr.io/…-amd64:v1.11.3` → `registry.k8s.io/kube-apiserver:v1.30.0`; Leerzeichen in der CSV.',
  ],
}
