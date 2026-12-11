import type { Mission } from '../../core/types'

const NODES = [{ name: 'controlplane', role: 'control-plane' as const }, { name: 'node01' }]

export const m111: Mission = {
  id: 'm-11-1', zoneId: 'z11', order: 1, title: 'Sicherheits-Primitive: Wer darf was?', sourceId: '6.1', difficulty: 2, minutes: 35,
  alert: 'ZERTIFIKATS-TRESOR · Jemand hat sich Zugang zu NEXUS verschafft. Bevor du Schlösser tauschst, musst du wissen, wo die Türen sind: Wer kommt herein – und was darf er dann?',
  briefing: 'Fast alles in Kubernetes läuft über den **kube-apiserver**. Wer ihn erreicht, kann – je nach Rechten – den ganzen Cluster steuern. Deshalb stellt jede Anfrage zwei Fragen: **Wer bist du?** (Authentifizierung) und **Was darfst du?** (Autorisierung). Dazu kommen die Absicherung der Hosts, verschlüsselte Verbindungen (TLS) und die Frage, wer im Netzwerk mit wem sprechen darf. Du liest diese Sicherheitsmerkmale am laufenden Cluster ab und lernst, **401** von **403** zu unterscheiden.',
  concepts: [
    { id: 'sp.who', title: 'Authentifizierung und Autorisierung', skill: 'security', summary: '**Authentifizierung (AuthN)**: *Wer bist du?* – prüft Zertifikat, Token oder Passwort. **Autorisierung (AuthZ)**: *Was darfst du?* – entscheidet über Verb, Ressource und Namespace. Erst wer authentifiziert ist, wird autorisiert; ohne Berechtigung bleibt eine gültige Identität wirkungslos.' },
    { id: 'sp.gate', title: 'Der API-Server als Eingangstor', skill: 'security', summary: 'Jede Anfrage – von `kubectl`, Scheduler, kubelet oder `curl` – geht durch **Authentifizierung → Autorisierung → Admission** und wird erst dann in etcd gespeichert. Wer das Tor kontrolliert, kontrolliert den Cluster; etcd und die Komponenten sind nur über den API-Server (und TLS) erreichbar.' },
    { id: 'sp.codes', title: '401 oder 403?', skill: 'security', summary: '**401 Unauthorized** = die Identität konnte nicht festgestellt werden (kein/ungültiges Token, ungültiges Zertifikat). **403 Forbidden** = die Identität ist bekannt, aber *nicht berechtigt* (oft „anonymous“ oder ein Benutzer ohne Rolle). Die Meldung nennt den Benutzer: `User "system:anonymous" cannot list resource "pods"`.' },
    { id: 'sp.modes', title: 'Autorisierungsmodi', skill: 'security', summary: '`--authorization-mode` am kube-apiserver: **Node** (kubelets), **RBAC** (rollenbasiert, der Standard), **ABAC** (Richtliniendatei), **Webhook** (externe Entscheidung), **AlwaysAllow** / **AlwaysDeny**. Wird die Option **nicht gesetzt**, gilt `AlwaysAllow` – jeder authentifizierte *und* anonyme Zugriff ist erlaubt. kubeadm setzt `Node,RBAC`.' },
    { id: 'sp.hosts', title: 'Hosts und Infrastruktur absichern', skill: 'security', summary: 'Die Knoten sind Linux-Rechner: **kein Root-Login** per SSH, **keine Passwort-Anmeldung**, nur **SSH-Schlüssel**; physische/virtuelle Infrastruktur (Hypervisor, Cloud-Konto) gehört dazu. Wer den Host hat, hat die Zertifikate, die etcd-Daten und die Kubelet-Rechte.' },
    { id: 'sp.net', title: 'TLS überall und offenes Pod-Netz', skill: 'security', summary: 'Die Kommunikation der Komponenten (apiserver, etcd, scheduler, controller-manager, kubelet, kube-proxy) wird mit **TLS** gesichert. Zwischen **Pods** gilt dagegen standardmäßig: **jeder darf mit jedem sprechen** – Einschränkungen erledigen NetworkPolicies (Sektor 14).' },
  ],
  theory: [
    {
      title: 'Zwei Fragen an jeder Tür', level: 'basics',
      blocks: [
        { t: 'text', md: 'Ein Cluster wird nicht „einmal abgesichert“, sondern an mehreren Stellen: dem **Host**, dem **API-Server**, der **Kommunikation** zwischen den Komponenten und dem **Netzwerk** der Pods. Der API-Server ist die wichtigste Tür: Er nimmt die Anfragen von `kubectl` und aller Komponenten entgegen und kann (fast) alles im Cluster ändern.' },
        { t: 'compare', head: ['Frage', 'Begriff', 'Mechanismen'], rows: [
          ['**Wer** bist du?', 'Authentifizierung (AuthN)', 'Zertifikate · Token (statische Datei, ServiceAccount, OIDC) · externe Dienste (LDAP/Kerberos über Webhook/OIDC)'],
          ['**Was** darfst du?', 'Autorisierung (AuthZ)', 'RBAC · Node · ABAC · Webhook · AlwaysAllow/AlwaysDeny'],
          ['Ist die Verbindung **vertraulich** und der Partner **echt**?', 'TLS / PKI', 'Server- und Client-Zertifikate, CA'],
          ['Wer darf **im Netz** mit wem sprechen?', 'NetworkPolicy', 'Standard: alle Pods untereinander erreichbar'],
        ] },
        { t: 'callout', kind: 'source', title: 'Präzisierung zur Quelle', md: 'Die Quelle beschreibt die **Node-Autorisierung** als Mechanismus, der „kontrolliert, welche Nodes dem Cluster beitreten dürfen“. Genauer: Der **Node-Authorizer** beschränkt, was ein **kubelet** am API-Server lesen und ändern darf (z. B. nur Secrets von Pods auf *seinem* Node). Das **Beitreten** regeln Bootstrap-Tokens bzw. Zertifikate. Außerdem ergänzen wir die **Admission-Controller** (laufen *nach* AuthZ): sie prüfen oder verändern gültige Anfragen, z. B. `NodeRestriction`.' },
      ],
    },
    {
      title: 'Der Weg einer Anfrage', level: 'basics',
      blocks: [
        { t: 'diagram', id: 'auth-pipeline', caption: 'Wähle Zugangsdaten und Rechte – der Simulator schickt eine echte Anfrage (curl) an den kube-apiserver und zeigt, an welcher Stelle sie scheitert.' },
        { t: 'steps', title: 'Die Stationen im API-Server', steps: [
          { title: '1 · TLS und Authentifizierung', md: 'Der Server weist sich per Zertifikat aus. Der Client kann ein **Client-Zertifikat**, ein **Bearer-Token** oder nichts mitbringen. Scheitert das, antwortet der Server mit **401**. Ohne Zugangsdaten gilt der Benutzer **`system:anonymous`** – falls `--anonymous-auth` aktiv ist (Standard).' },
          { title: '2 · Autorisierung', md: 'Für die bekannte Identität wird geprüft: *Verb* (get, list, create …) auf *Ressource* in *Namespace*? Fehlt die Berechtigung, folgt **403**. Der Fehler nennt Benutzer, Verb, Ressource und Geltungsbereich.' },
          { title: '3 · Admission', md: 'Admission-Controller prüfen/verändern die Anfrage (Quotas, Defaults, Pod-Sicherheit …).' },
          { title: '4 · Speichern', md: 'Erst jetzt schreibt der API-Server das Objekt nach **etcd** und antwortet mit **200/201**.' },
        ] },
        { t: 'code', lang: 'bash', code: '# ohne Zugangsdaten (-k: Serverzertifikat nicht prüfen – nur im Labor!)\ncurl -k https://localhost:6443/version                 # 200: öffentliche Info darf jeder\ncurl -k https://localhost:6443/api/v1/pods            # 403: system:anonymous darf keine Pods listen\ncurl -k -H "Authorization: Bearer irgendwas" https://localhost:6443/api/v1/pods   # 401: Token unbekannt' },
        { t: 'callout', kind: 'pitfall', title: '401 ≠ 403', md: '**401** heißt: *Ich weiß nicht, wer du bist.* **403** heißt: *Ich weiß, wer du bist – und du darfst das nicht.* Ein Token, das der Server kennt, aber ohne Rollen, führt zu **403** (Benutzer ist bekannt). Ein *falsches* Token führt zu **401** – auch wenn anonyme Anfragen erlaubt sind: Es gilt als „Versuch, sich auszuweisen“.' },
      ],
    },
    {
      title: 'Autorisierungsmodi', level: 'advanced',
      blocks: [
        { t: 'compare', head: ['Modus', 'Entscheidung durch', 'Kurz'], rows: [
          ['Node', 'eingebauter Node-Authorizer', 'begrenzt kubelets auf ihre eigenen Pods/Secrets'],
          ['RBAC', 'Role/ClusterRole + Bindings (API-Objekte)', 'Standard; Sektor 13'],
          ['ABAC', 'Richtliniendatei (`--authorization-policy-file`)', 'Änderungen erfordern Neustart des API-Servers; kaum noch genutzt'],
          ['Webhook', 'externer HTTP-Dienst', 'eigene Logik, z. B. firmenweite Richtlinien'],
          ['AlwaysAllow / AlwaysDeny', 'keine Prüfung', 'AlwaysAllow ist der **Standard**, wenn die Option fehlt – nur für Tests!'],
        ] },
        { t: 'code', lang: 'yaml', code: '# /etc/kubernetes/manifests/kube-apiserver.yaml (Auszug, kubeadm)\nspec:\n  containers:\n  - command:\n    - kube-apiserver\n    - --authorization-mode=Node,RBAC       # Reihenfolge = Reihenfolge der Prüfung\n    - --client-ca-file=/etc/kubernetes/pki/ca.crt\n    - --enable-admission-plugins=NodeRestriction' },
        { t: 'callout', kind: 'best', title: 'Mehrere Modi', md: 'Mit `Node,RBAC` fragt der API-Server die Modi **der Reihe nach**; sobald einer *erlaubt*, ist die Anfrage erlaubt. Lehnt keiner ab *oder* erlaubt, gilt **verboten**. `AlwaysAllow` in der Liste würde alles andere aushebeln.' },
      ],
    },
    {
      title: 'Hosts, TLS und Pod-Netz', level: 'advanced',
      blocks: [
        { t: 'text', md: '**Hosts:** Jeder Node ist ein Server. Deaktiviere den **Root-Login** und die **Passwort-Anmeldung** per SSH und erlaube nur **Schlüssel**; sichere die darunterliegende (virtuelle) Infrastruktur. **TLS:** Die Komponenten sprechen nur verschlüsselt und weisen sich per Zertifikat aus (Missionen 3 und 4). **Netz:** Ohne NetworkPolicies erreicht jeder Pod jeden anderen – das ist bequem, aber ein Risiko, wenn ein Pod kompromittiert wird.' },
        { t: 'code', lang: 'bash', code: '# /etc/ssh/sshd_config (Auszug)\nPermitRootLogin no\nPasswordAuthentication no\nPubkeyAuthentication yes' },
        { t: 'callout', kind: 'source', title: 'Fehlerhafte Wortwahl in der Quelle', md: '„route access disabled“ ist ein Übertragungsfehler: gemeint ist **Root**-Zugriff (`PermitRootLogin no`). Außerdem nennt die Quelle nur einige Modi; weitere (z. B. Bootstrap-Token, OIDC, Webhook-Token) folgen in der nächsten Mission.' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm111-c1', kind: 'classify', concepts: ['sp.who', 'sp.net'],
      prompt: 'Zu welcher Sicherheitsschicht gehört die Aussage?',
      categories: ['Authentifizierung', 'Autorisierung', 'TLS/PKI', 'Netzwerk'],
      items: [
        { text: 'Der Server erkennt dich am Client-Zertifikat als `kubernetes-admin`.', cat: 0, why: 'Identität feststellen = Authentifizierung.' },
        { text: '`user1` darf Pods lesen, aber keine löschen.', cat: 1, why: 'Rechte pro Verb/Ressource = Autorisierung (RBAC).' },
        { text: 'Der Scheduler prüft das Zertifikat des API-Servers gegen die CA.', cat: 2, why: 'Server-Authentisierung und Verschlüsselung = TLS/PKI.' },
        { text: 'Pod `a` darf nur mit Pod `db` sprechen, nicht mit anderen.', cat: 3, why: 'Verkehrsregeln zwischen Pods = NetworkPolicy.' },
        { text: 'Ein Token wird gegen eine Datei beim API-Server geprüft.', cat: 0, why: 'Token-Prüfung ist Authentifizierung.' },
        { text: 'Ein Webhook entscheidet, ob eine Anfrage erlaubt ist.', cat: 1, why: 'Webhook-Modus ist ein Autorisierungsmodus.' },
      ],
      hint: 'Wer? → AuthN. Was darf er? → AuthZ. Ist die Leitung sicher? → TLS. Wer darf mit wem reden? → Netzwerk.',
      explain: 'Vier Schichten ergänzen sich: Identität, Rechte, vertraulicher Kanal und Verkehrsregeln. Fehlt eine, helfen die anderen nur begrenzt.',
    },
    {
      id: 'm111-c2', kind: 'order', concepts: ['sp.gate', 'sp.who'],
      prompt: 'Bringe die Stationen einer API-Anfrage (z. B. `kubectl create deployment …`) in die richtige Reihenfolge.',
      items: ['TLS-Verbindung zum API-Server, Prüfung des Serverzertifikats', 'Authentifizierung: Wer ist der Absender?', 'Autorisierung: Darf er das (Verb, Ressource, Namespace)?', 'Admission: Anfrage prüfen oder ergänzen (Quota, Defaults …)', 'Speichern in etcd und Antwort an den Client'],
      hint: 'Erst Verbindung und Identität, dann Rechte, dann Regeln, am Ende Speichern.',
      explain: 'Ohne Identität keine Rechteprüfung, ohne Rechte keine Admission, ohne Admission kein Speichern in etcd.',
    },
    {
      id: 'm111-c3', kind: 'lab', concepts: ['sp.codes', 'sp.gate', 'sp.who'],
      prompt: 'Frage den API-Server selbst: (1) Rufe `https://localhost:6443/version` **ohne** Zugangsdaten auf (mit `-k`, weil dein System der Cluster-CA nicht vertraut). (2) Liste `https://localhost:6443/api/v1/pods` ohne Zugangsdaten. (3) Wiederhole (2) mit einem **erfundenen** Token (`-H "Authorization: Bearer irgendwas"`). Vergleiche die Statuscodes: 200, 403, 401 – und lies, was die 403-Meldung über den Benutzer verrät.',
      seed: { nodes: NODES, deployments: [{ name: 'web', image: 'nginx', replicas: 1 }] },
      goals: [
        { text: '`/version` ohne Zugangsdaten abgerufen (200)', goal: { t: 'ran', re: '^curl\\b(?!.*Authorization).*https://localhost:6443/version' } },
        { text: '`/api/v1/pods` anonym abgefragt (403)', goal: { t: 'ran', re: '^curl\\b(?!.*Authorization).*https://localhost:6443/api/v1/pods' } },
        { text: '`/api/v1/pods` mit erfundenem Token abgefragt (401)', goal: { t: 'ran', re: '^curl\\b.*Authorization: Bearer \\S+.*https://localhost:6443/api/v1/pods' } },
      ],
      solution: ['curl -s -k https://localhost:6443/version', 'curl -s -k https://localhost:6443/api/v1/pods', 'curl -s -k -H "Authorization: Bearer irgendwas" https://localhost:6443/api/v1/pods'],
      hint: 'Ohne `-k` verweigert curl die Verbindung („unable to get local issuer certificate“) – das Thema der Missionen 3 und 4.',
      explain: '`/version` ist öffentlich (200). Anonyme Zugriffe auf Pods lehnt RBAC ab: **403** für `system:anonymous`. Ein unbekanntes Token ist ein Authentifizierungsfehler: **401** – die Identität konnte nicht festgestellt werden.',
    },
    {
      id: 'm111-c4', kind: 'terminal', concepts: ['sp.modes', 'sp.gate'],
      prompt: 'Du bist auf dem Control-Plane-Node. Zeige aus dem Manifest des API-Servers (`/etc/kubernetes/manifests/kube-apiserver.yaml`) die Zeile mit dem **Autorisierungsmodus**.',
      accept: ['^(sudo )?grep (-- )?authorization-mode /etc/kubernetes/manifests/kube-apiserver\\.yaml$', '^(sudo )?cat /etc/kubernetes/manifests/kube-apiserver\\.yaml \\| grep authorization-mode$'],
      example: 'grep authorization-mode /etc/kubernetes/manifests/kube-apiserver.yaml',
      output: '    - --authorization-mode=Node,RBAC',
      near: [{ re: '^(sudo )?cat /etc/kubernetes/manifests/kube-apiserver\\.yaml$', msg: 'Das zeigt das ganze Manifest. Filtere mit `grep authorization-mode` (oder per Pipe) auf die gesuchte Zeile.' }, { re: 'grep authorization', msg: 'Gib den Pfad der Datei an: `/etc/kubernetes/manifests/kube-apiserver.yaml`.' }],
      hint: 'Die Optionen des kube-apiserver stehen im `command:`-Abschnitt des Static-Pod-Manifests.',
      explain: 'kubeadm startet den API-Server als Static Pod. Seine Optionen – auch `--authorization-mode` – stehen im Manifest. `Node,RBAC` heißt: erst der Node-Authorizer, dann RBAC.',
    },
    {
      id: 'm111-c5', kind: 'lab', concepts: ['sp.modes', 'sp.gate', 'sp.codes'],
      prompt: '**Was passiert ohne Autorisierung?** (1) Melde dich an (`ssh controlplane`) und setze im Manifest `--authorization-mode=Node,RBAC` auf `--authorization-mode=AlwaysAllow` (`sed -i \'s#--authorization-mode=Node,RBAC#--authorization-mode=AlwaysAllow#\' /etc/kubernetes/manifests/kube-apiserver.yaml`). (2) Der API-Server startet neu (`exit`, `sleep 40`). (3) Liste Pods **anonym** – diesmal klappt es. (4) Stelle `Node,RBAC` wieder her, warte erneut und prüfe, dass der anonyme Zugriff wieder **403** liefert.',
      seed: { nodes: NODES, deployments: [{ name: 'web', image: 'nginx', replicas: 1 }] },
      goals: [
        { text: 'Du hast AlwaysAllow gesetzt', goal: { t: 'ran', re: 'sed -i .*--authorization-mode=AlwaysAllow' } },
        { text: 'Anonyme Pod-Liste abgefragt', goal: { t: 'ran', re: '^curl\\b(?!.*Authorization).*https://localhost:6443/api/v1/pods' } },
        { text: 'Der Modus ist wieder `Node,RBAC`', goal: { t: 'flag', name: 'authorization-mode', re: '^Node,RBAC$' } },
        { text: 'Der kube-apiserver läuft', goal: { t: 'apiup', up: true } },
      ],
      solution: ['ssh controlplane', "sed -i 's#--authorization-mode=Node,RBAC#--authorization-mode=AlwaysAllow#' /etc/kubernetes/manifests/kube-apiserver.yaml", 'exit', 'sleep 40', 'curl -s -k https://localhost:6443/api/v1/pods', 'ssh controlplane', "sed -i 's#--authorization-mode=AlwaysAllow#--authorization-mode=Node,RBAC#' /etc/kubernetes/manifests/kube-apiserver.yaml", 'exit', 'sleep 40', 'curl -s -k https://localhost:6443/api/v1/pods'],
      hint: 'Das kubelet startet den Static Pod neu, sobald sich das Manifest ändert. Bis dahin (ca. 30 s) ist der API-Server nicht erreichbar.',
      explain: 'Mit `AlwaysAllow` ist die Autorisierung ausgeschaltet: **jeder**, auch der anonyme Benutzer, darf alles. Fehlt die Option ganz, gilt dasselbe. Deshalb gehört `Node,RBAC` in jedes Produktiv-Cluster.',
    },
    {
      id: 'm111-c6', kind: 'fill', concepts: ['sp.hosts'],
      prompt: 'Härte den SSH-Zugang der Knoten: kein Root-Login, keine Passwörter, nur Schlüssel.',
      template: `/etc/ssh/sshd_config\nPermitRootLogin {0}\nPasswordAuthentication {1}\nPubkeyAuthentication {2}`,
      blanks: [
        { options: ['no', 'yes', 'prohibit-password-only'], correct: 0, why: 'Root darf sich nicht direkt anmelden (die Quelle meint mit „route access“ den Root-Zugriff).' },
        { options: ['no', 'yes', 'optional'], correct: 0, why: 'Passwörter lassen sich erraten und per Brute-Force angreifen.' },
        { options: ['yes', 'no', 'auto'], correct: 0, why: 'Schlüssel sind der erlaubte Weg: Der private Schlüssel verlässt deinen Rechner nie.' },
      ],
      hint: 'Aktuelle Standardkonfiguration: `yes` / `yes` / `yes` – die Härtung dreht zwei Werte um.',
      explain: 'Root-Login aus, Passwort-Login aus, Schlüssel-Login an. Ergänzend: Zugriff über Bastion-Host, Firewall und Protokollierung.',
    },
  ],
  quiz: [
    {
      id: 'm111-q1', kind: 'diagnose', concepts: ['sp.codes', 'sp.who'],
      prompt: 'Ein Entwickler meldet: „Mit meinem Token bekomme ich keine Pods“. Prüfe, ob er sich nicht ausweisen kann oder nur nichts darf.',
      scenario: 'Der Entwickler `dana` nutzt das Token `dana-token` gegen den API-Server (statische Token-Datei).',
      needClues: 2,
      commands: [
        { label: 'curl -k -H "Authorization: Bearer dana-token" https://localhost:6443/api/v1/namespaces/default/pods', re: '^curl -k -H "Authorization: Bearer dana-token" https://localhost:6443/api/v1/namespaces/default/pods$', out: '{ "status": "Failure", "message": "pods is forbidden: User \\"dana\\" cannot list resource \\"pods\\" in API group \\"\\" in the namespace \\"default\\"", "reason": "Forbidden", "code": 403 }', clue: true },
        { label: 'curl -k -H "Authorization: Bearer dana-tokn" https://localhost:6443/api/v1/namespaces/default/pods', re: '^curl -k -H "Authorization: Bearer dana-tokn" https://localhost:6443/api/v1/namespaces/default/pods$', out: '{ "status": "Failure", "message": "Unauthorized", "reason": "Unauthorized", "code": 401 }', clue: true },
        { label: 'kubectl get rolebindings -n default', re: '^kubectl get rolebindings? -n default$', out: 'No resources found in default namespace.', clue: true },
        { label: 'kubectl get nodes', re: '^kubectl get nodes$', out: 'NAME           STATUS   ROLES           AGE   VERSION\ncontrolplane   Ready    control-plane   2d    v1.30.0' },
      ],
      question: 'Was ist das Problem von `dana`?',
      options: [
        { text: 'Das Token ist gültig (der Server kennt `dana`), aber es gibt keine Rolle/Bindung – Autorisierungsproblem (403): eine Role und ein RoleBinding anlegen.', why: '' },
        { text: 'Das Token ist ungültig – ein neues Token muss her.', why: 'Das richtige Token liefert 403 mit dem Benutzernamen; nur ein falsch geschriebenes Token (`dana-tokn`) liefert 401.' },
        { text: 'Der API-Server ist nicht erreichbar.', why: 'Er antwortet mit HTTP-Statuscodes.' },
        { text: 'Die Anfrage wurde von etcd abgelehnt.', why: 'Autorisierungsentscheidungen trifft der API-Server selbst.' },
      ],
      correct: 0,
      hint: 'Vergleiche die Antwort auf das richtige mit der auf das falsch geschriebene Token.',
      explain: '403 mit Benutzernamen = Identität bekannt, Recht fehlt. 401 = Identität unbekannt. Die Lösung liegt in RBAC (Sektor 13), nicht im Token.',
    },
    {
      id: 'm111-q2', kind: 'choice', concepts: ['sp.net', 'sp.gate'],
      prompt: 'Ein Angreifer übernimmt einen Pod der Webanwendung. Was gilt in einem Cluster **ohne** NetworkPolicies?',
      options: [
        { text: 'Der Pod kann (sofern das CNI-Plugin es zulässt) jeden anderen Pod und jeden Service im Cluster erreichen – das Pod-Netz ist standardmäßig offen.', why: '' },
        { text: 'Der Pod kann nur Pods im selben Namespace erreichen.', why: 'Namespaces trennen Namen, nicht den Netzwerkverkehr.' },
        { text: 'Der Pod kann nur den API-Server erreichen.', why: 'Der Pod erreicht auch alle anderen Pods.' },
        { text: 'RBAC verhindert den Netzwerkverkehr zwischen Pods.', why: 'RBAC regelt Zugriffe auf die Kubernetes-API, nicht Pod-zu-Pod-Verkehr.' },
      ],
      correct: 0,
      hint: 'Namespaces und RBAC regeln keinen Netzwerkverkehr.',
      explain: 'Das Pod-Netz ist „alle erlaubt“, bis NetworkPolicies Regeln setzen (Sektor 14). Wichtig: Sie wirken nur, wenn das CNI-Plugin sie unterstützt.',
    },
    {
      id: 'm111-q3', kind: 'multi', concepts: ['sp.modes', 'sp.hosts', 'sp.gate'],
      prompt: 'Welche Aussagen sind richtig?',
      options: [
        { text: 'Fehlt `--authorization-mode`, gilt `AlwaysAllow`.', correct: true, why: 'Ohne Option wird nicht geprüft – gefährlich.' },
        { text: 'Der Node-Authorizer entscheidet, welche Nodes dem Cluster beitreten dürfen.', correct: false, why: 'Er begrenzt, was ein kubelet am API-Server darf; der Beitritt läuft über Bootstrap-Token/Zertifikate.' },
        { text: 'Alle Anfragen an den Cluster passieren den API-Server – er ist das erste Ziel für Absicherung.', correct: true, why: 'kubectl, Komponenten und Controller sprechen mit ihm.' },
        { text: 'Passwort-Anmeldung per SSH ist sicherer als Schlüssel, weil man sie ändern kann.', correct: false, why: 'Passwörter lassen sich erraten oder abgreifen; Schlüssel nicht.' },
        { text: 'Mit `Node,RBAC` genügt es, wenn **ein** Modus die Anfrage erlaubt.', correct: true, why: 'Die Modi werden der Reihe nach gefragt; ein „erlaubt“ reicht.' },
      ],
      hint: 'Denke an den Standard ohne Option und an das Verhalten bei mehreren Modi.',
      explain: 'Autorisierung ist „default deny“ nur, wenn sie konfiguriert ist: RBAC erlaubt nur, was Rollen gewähren, aber `AlwaysAllow` hebt alles auf.',
    },
  ],
  reward: { xp: 320, credits: 100, item: 'Torwächter-Plakette', lore: 'Du kennst die Türen des Reiches: Wer fragt, wer antwortet, wer darf. NEXUS zeigt dir die erste Schutzschicht – den Ausweis.' },
  summary: [
    '**Authentifizierung** klärt *wer*, **Autorisierung** *was erlaubt ist*; beide laufen im **kube-apiserver**, bevor Admission und etcd drankommen.',
    '**401** = Identität unbekannt/ungültig; **403** = Identität bekannt, Recht fehlt (Meldung nennt den Benutzer). Anonyme Anfragen sind **`system:anonymous`**.',
    '`--authorization-mode`: `Node,RBAC` (kubeadm). **Fehlt die Option → AlwaysAllow.** Weitere Modi: ABAC, Webhook, AlwaysDeny.',
    'Absichern heißt auch: Hosts (kein Root-/Passwort-SSH), TLS zwischen Komponenten, NetworkPolicies im offenen Pod-Netz.',
    'Quelle präzisiert: Node-Authorizer ≠ Cluster-Beitritt; „route access“ = Root-Zugriff; Admission als eigene Stufe ergänzt.',
  ],
}
