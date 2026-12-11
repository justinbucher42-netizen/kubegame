import type { Mission } from '../../core/types'

const NODES = [{ name: 'controlplane', role: 'control-plane' as const }, { name: 'node01' }]
const CNF = '[req]\nreq_extensions = v3_req\ndistinguished_name = req_distinguished_name\n[ v3_req ]\nbasicConstraints = CA:FALSE\nkeyUsage = digitalSignature, keyEncipherment\nextendedKeyUsage = serverAuth\nsubjectAltName = @alt_names\n[alt_names]\nDNS.1 = kubernetes\nDNS.2 = kubernetes.default\nDNS.3 = kubernetes.default.svc\nDNS.4 = kubernetes.default.svc.cluster.local\nIP.1 = 10.96.0.1\nIP.2 = 192.168.49.2\n'
const YAML = 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: kube-apiserver\n  namespace: kube-system\nspec:\n  containers:\n  - command:\n    - kube-apiserver\n    - --client-ca-file=/var/lib/kubernetes/ca.pem\n    - --tls-cert-file=/var/lib/kubernetes/apiserver.cr\n    - --tls-private-key-file=/var/lib/kubernetes/apiserver.key\n    - --etcd-ca-file=/var/lib/kubernetes/ca.pem\n    - --etcd-certfile=/var/lib/kubernetes/apiserver-etcd-client.crt\n    - --etcd-keyfile=/var/lib/kubernetes/apiserver-etcd-client.key\n    - --kubelet-ca-file=/var/lib/kubernetes/ca.pem\n    - --kubelet-certfile=/var/lib/kubernetes/apiserver-kubelet-client.crt\n    - --kubelet-keyfile=/var/lib/kubernetes/apiserver-kubelet-client.key\n    image: registry.k8s.io/kube-apiserver:v1.30.0'
const CA = '/etc/kubernetes/pki'

export const m121: Mission = {
  id: 'm-12-1', zoneId: 'z12', order: 1, title: 'Zertifikate erstellen: eine PKI von Hand', sourceId: '6.5', difficulty: 3, minutes: 55,
  alert: 'CERT-SCHMIEDE · Die Schmiede ist kalt. Du baust die Zertifikate von Grund auf – CA, Admin, Komponenten und den API-Server mit seinen vielen Namen.',
  briefing: 'Mit `openssl` stellst du alle Zertifikate des Clusters selbst her (alternativ: EasyRSA, CFSSL). Der Ablauf ist immer derselbe: **Schlüssel → CSR (mit dem Namen) → Signatur durch die CA**. Die CA unterschreibt sich selbst; alle anderen Zertifikate unterschreibt sie. Der Name im **CN** wird zum Benutzer, die **O**-Felder zu Gruppen – und der API-Server braucht alle seine Namen im **SAN**.',
  concepts: [
    { id: 'cc.chain', title: 'Schlüssel → CSR → Zertifikat', skill: 'security', summary: 'Immer drei Schritte: `openssl genrsa` (privater Schlüssel), `openssl req -new -subj` (CSR mit dem Namen), `openssl x509 -req` (Signatur). Die **CA** unterschreibt ihre eigene CSR (`-signkey`); alle weiteren Zertifikate mit `-CA ca.crt -CAkey ca.key -CAcreateserial`.' },
    { id: 'cc.client', title: 'Clientzertifikate: CN und O', skill: 'security', summary: 'Der **CN** ist der Name, mit dem sich der Client anmeldet (er erscheint in Audit-Logs und RBAC-Bindungen). **O**-Felder sind Gruppen. Admin: `/CN=kube-admin/O=system:masters`. Systemkomponenten tragen das Präfix `system:` (`system:kube-scheduler`, `system:kube-controller-manager`, `system:node:NODE` mit `O=system:nodes`).' },
    { id: 'cc.server', title: 'Serverzertifikate und SAN', skill: 'security', summary: 'Der API-Server heißt `kubernetes`, `kubernetes.default`, `kubernetes.default.svc`, `….svc.cluster.local`, hat die ClusterIP (10.96.0.1) und die IP des Hosts – **alle** müssen im SAN stehen. Ein `openssl.cnf` mit `[alt_names]` liefert sie; `openssl x509 -req` übernimmt sie aber nur mit `-extfile … -extensions …` (oder `-copy_extensions copy`). etcd-Peers brauchen eigene Zertifikate.' },
    { id: 'cc.use', title: 'Zertifikate verwenden', skill: 'security', summary: 'Mit `curl --cacert ca.crt --cert admin.crt --key admin.key https://API:6443/…` oder in einer **kubeconfig**. **Jede** Seite braucht das CA-Zertifikat, um die Gegenseite zu prüfen – Server wie Clients.' },
    { id: 'cc.flags', title: 'Zertifikate in die Komponenten einbauen', skill: 'security', summary: 'API-Server: `--client-ca-file`, `--tls-cert-file`/`--tls-private-key-file`, `--etcd-cafile`/`--etcd-certfile`/`--etcd-keyfile`, `--kubelet-certificate-authority`/`--kubelet-client-certificate`/`--kubelet-client-key`. Kubelet: `tlsCertFile`/`tlsPrivateKeyFile` und `authentication.x509.clientCAFile` in der KubeletConfiguration.' },
  ],
  theory: [
    {
      title: 'Die drei Schritte', level: 'basics',
      blocks: [
        { t: 'text', md: 'Für **jedes** Zertifikat gilt dieselbe Reihenfolge. Zuerst die **CA**, denn mit ihr werden alle anderen Zertifikate unterschrieben.' },
        { t: 'code', lang: 'bash', code: '# 1. Die CA\nopenssl genrsa -out ca.key 2048\nopenssl req -new -key ca.key -subj "/CN=KUBERNETES-CA" -out ca.csr\nopenssl x509 -req -in ca.csr -signkey ca.key -out ca.crt          # selbstsigniert\n\n# 2. Der Admin (Clientzertifikat) – von der CA unterschrieben\nopenssl genrsa -out admin.key 2048\nopenssl req -new -key admin.key -subj "/CN=kube-admin/O=system:masters" -out admin.csr\nopenssl x509 -req -in admin.csr -CA ca.crt -CAkey ca.key -CAcreateserial -out admin.crt -days 365' },
        { t: 'compare', head: ['Datei', 'Inhalt', 'Wohin damit?'], rows: [
          ['`ca.key`', 'privater Schlüssel der CA', '**Geheim halten** – wer ihn hat, stellt beliebige Identitäten aus'],
          ['`ca.csr`', 'Anfrage (Name + öffentlicher Schlüssel), ohne Signatur', 'nur Zwischenschritt'],
          ['`ca.crt`', 'Zertifikat der CA (öffentlich)', 'auf **alle** Komponenten und Clients (Vertrauensanker)'],
          ['`admin.key`', 'privater Schlüssel des Admins', 'bleibt beim Admin'],
          ['`admin.crt`', 'Zertifikat mit Identität und Unterschrift der CA', 'dient als „Benutzername“, der Schlüssel als „Passwort“'],
        ] },
        { t: 'callout', kind: 'source', title: 'Präzisierungen zur Quelle', md: '(1) Die Befehle der Quelle sind unvollständig: `openssl x509 -req -CA … -CAkey …` verlangt beim ersten Mal `-CAcreateserial` (sonst „ca.srl: No such file or directory“), und ohne `-days` gelten Zertifikate nur 30 Tage. (2) `--out admin.csr` (zwei Striche) ist ein Tippfehler; `-out`. (3) Gruppen stehen im Feld `O` (Organization), die Quelle sagt „OU“. (4) Die so gebaute CA hat **keine Erweiterung** `basicConstraints=CA:TRUE` (`-signkey` erzeugt ein v1-Zertifikat); heute besser `openssl req -x509 -new -nodes -key ca.key -subj … -days 3650 -out ca.crt`. (5) Für den Admin nutzt kubeadm seit 1.29 `O=kubeadm:cluster-admins`; `system:masters` umgeht RBAC komplett und sollte nur für den Notfallzugang existieren.' },
      ],
    },
    {
      title: 'Clientzertifikate der Komponenten', level: 'advanced',
      blocks: [
        { t: 'text', md: 'Alle Komponenten, die den API-Server ansprechen, bekommen ein eigenes Clientzertifikat. Der Name entscheidet, **wer** sie für den API-Server sind.' },
        { t: 'compare', head: ['Komponente', 'CN', 'O (Gruppe)'], rows: [
          ['Admin', '`kube-admin`', '`system:masters`'],
          ['kube-scheduler', '`kube-scheduler`', '`system:kube-scheduler`'],
          ['kube-controller-manager', '`kube-controller-manager`', '`system:kube-controller-manager`'],
          ['kube-proxy', '`kube-proxy`', '`system:kube-proxy`'],
          ['kubelet (Client)', '`system:node:node01`', '`system:nodes`'],
        ] },
        { t: 'callout', kind: 'pitfall', title: 'Ein Name, viele Folgen', md: 'Der CN taucht in **Audit-Logs** und **RBAC-Bindungen** auf. Ein falsch geschriebener Name (z. B. `system:node:node1` statt `node01`) führt dazu, dass der Node-Authorizer das kubelet nicht als diesen Node erkennt. Die Quelle gibt dem **kubelet-Serverzertifikat** `CN=kubelet, O=system:nodes` – das ist falsch: Das Serverzertifikat braucht den **Nodenamen im SAN**; `system:node:NAME` / `system:nodes` gehört in das **Clientzertifikat**.' },
      ],
    },
    {
      title: 'Der API-Server und seine vielen Namen', level: 'advanced',
      blocks: [
        { t: 'code', lang: 'bash', code: '# openssl.cnf\n[req]\nreq_extensions = v3_req\ndistinguished_name = req_distinguished_name\n[ v3_req ]\nbasicConstraints = CA:FALSE\nkeyUsage = digitalSignature, keyEncipherment\nextendedKeyUsage = serverAuth\nsubjectAltName = @alt_names\n[alt_names]\nDNS.1 = kubernetes\nDNS.2 = kubernetes.default\nDNS.3 = kubernetes.default.svc\nDNS.4 = kubernetes.default.svc.cluster.local\nIP.1 = 10.96.0.1\nIP.2 = 192.168.49.2\n\nopenssl genrsa -out apiserver.key 2048\nopenssl req -new -key apiserver.key -subj "/CN=kube-apiserver" -out apiserver.csr -config openssl.cnf\n# ACHTUNG: ohne -extfile/-extensions gehen die SANs verloren!\nopenssl x509 -req -in apiserver.csr -CA ca.crt -CAkey ca.key -CAcreateserial -out apiserver.crt -days 365 \\\n  -extfile openssl.cnf -extensions v3_req' },
        { t: 'callout', kind: 'source', title: 'Fehler im Beispiel der Quelle', md: 'Die Quelle signiert die CSR **ohne** `-extfile`/`-extensions`: Die SANs aus der CSR werden dann **nicht** in das Zertifikat übernommen – der Hostname wird abgelehnt, obwohl die `openssl.cnf` korrekt ist. Außerdem steht dort `keyUsage = nonRepudiation` (für Serverzertifikate sinnvoll: `digitalSignature, keyEncipherment` und `extendedKeyUsage = serverAuth`) und das Dateiende `apiserver.cr`/`.pem`-Mischungen. Die Pfade `/var/lib/kubernetes/` stammen aus „Kubernetes The Hard Way“ – kubeadm nutzt `/etc/kubernetes/pki/`.' },
        { t: 'steps', title: 'Weitere Serverzertifikate', steps: [
          { title: 'etcd-Server', md: 'Eigenes Schlüsselpaar und Zertifikat; im HA-Betrieb zusätzlich **Peer-Zertifikate** pro Mitglied (`--peer-cert-file`, `--peer-key-file`, `--peer-trusted-ca-file`). kubeadm gibt etcd eine **eigene CA**.' },
          { title: 'kubelet', md: 'Pro Node ein Serverzertifikat mit dem Nodenamen im SAN (Konfiguration: `tlsCertFile`, `tlsPrivateKeyFile`, `clientCAFile`) – und ein **Clientzertifikat** `system:node:NODE` (O=`system:nodes`) für den API-Server.' },
          { title: 'API-Server als Client', md: 'Zusätzliche Clientzertifikate für **etcd** (`apiserver-etcd-client`) und die **kubelets** (`apiserver-kubelet-client`).' },
        ] },
      ],
    },
    {
      title: 'Zertifikate benutzen', level: 'advanced',
      blocks: [
        { t: 'code', lang: 'bash', code: 'curl https://192.168.49.2:6443/api/v1/pods \\\n  --cacert ca.crt --cert admin.crt --key admin.key\n\n# oder in einer kubeconfig (nächste Missionen)' },
        { t: 'callout', kind: 'best', title: 'Die CA gehört überall hin', md: 'Server prüfen Clients mit der CA, Clients prüfen Server mit der CA. Darum bekommt jeder Beteiligte `ca.crt` – nie aber `ca.key`. (Die Quelle verwendet den Hostnamen `kube-apiserver`; im Labor erreichst du den API-Server unter `https://192.168.49.2:6443`.)' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm121-c1', kind: 'classify', concepts: ['cc.chain', 'cc.use'],
      prompt: 'Welche Datei gehört wohin?',
      categories: ['Geheim halten', 'Darf überall liegen', 'Zwischenschritt'],
      items: [
        { text: 'ca.key', cat: 0, why: 'Der Schlüssel der CA stellt beliebige Identitäten aus.' },
        { text: 'admin.key', cat: 0, why: 'Der private Schlüssel ist das „Passwort“ des Admins.' },
        { text: 'ca.crt', cat: 1, why: 'Das öffentliche CA-Zertifikat verteilt man an alle, die der CA vertrauen sollen.' },
        { text: 'admin.crt', cat: 1, why: 'Das Zertifikat selbst ist öffentlich; ohne Schlüssel nützt es nichts.' },
        { text: 'admin.csr', cat: 2, why: 'Die Anfrage wird nach der Signatur nicht mehr gebraucht.' },
        { text: 'ca.srl', cat: 2, why: 'Die Seriennummernliste der CA, von `-CAcreateserial` angelegt.' },
      ],
      hint: 'Was darf ein Angreifer nie bekommen?',
      explain: 'Privates Schlüsselmaterial (besonders `ca.key`) bleibt geheim. Zertifikate sind öffentlich; CSRs sind Zwischenschritte.',
    },
    {
      id: 'm121-c2', kind: 'lab', concepts: ['cc.chain', 'cc.client'],
      prompt: '**Die CA und der Admin.** Baue nach dem Rezept der Quelle die CA (`ca.key`, `ca.csr` mit `/CN=KUBERNETES-CA`, `ca.crt` per `-signkey`) und den Admin (`admin.key`, CSR `/CN=kube-admin/O=system:masters`, `admin.crt` mit `-CAcreateserial`). Prüfe das Ergebnis mit `openssl verify -CAfile ca.crt admin.crt`.',
      seed: { nodes: NODES },
      goals: [
        { text: '`ca.crt`: selbstsigniert, CN `KUBERNETES-CA`', goal: { t: 'pki', path: 'ca.crt', kind: 'cert', cn: 'KUBERNETES-CA', self: true } },
        { text: '`admin.crt`: CN `kube-admin`, O `system:masters`, von `ca.crt` signiert', goal: { t: 'pki', path: 'admin.crt', kind: 'cert', cn: 'kube-admin', org: 'system:masters', verifies: 'ca.crt', self: false } },
        { text: 'Du hast die Kette geprüft', goal: { t: 'ran', re: '^openssl verify -CAfile ca\\.crt admin\\.crt' } },
      ],
      solution: ['openssl genrsa -out ca.key 2048', 'openssl req -new -key ca.key -subj "/CN=KUBERNETES-CA" -out ca.csr', 'openssl x509 -req -in ca.csr -signkey ca.key -out ca.crt', 'openssl genrsa -out admin.key 2048', 'openssl req -new -key admin.key -subj "/CN=kube-admin/O=system:masters" -out admin.csr', 'openssl x509 -req -in admin.csr -CA ca.crt -CAkey ca.key -CAcreateserial -out admin.crt -days 365', 'openssl verify -CAfile ca.crt admin.crt'],
      hint: 'Beim ersten Signieren mit einer CA verlangt openssl `-CAcreateserial`. Die Gruppe steht im Feld `O` des `-subj`.',
      explain: 'Die CA unterschreibt ihre eigene CSR mit dem eigenen Schlüssel (`-signkey`); danach unterschreibt sie alle anderen. Der CN ist der Benutzer, `O=system:masters` die Admin-Gruppe.',
    },
    {
      id: 'm121-c3', kind: 'lab', concepts: ['cc.server', 'cc.chain'],
      prompt: '**Der API-Server mit allen Namen.** Auf der Control Plane (`ssh controlplane`) liegt `/root/openssl.cnf` mit den Namen. Erzeuge `/root/api.key`, eine CSR (`/CN=kube-apiserver`, `-config /root/openssl.cnf`) und lass die Cluster-CA (`/etc/kubernetes/pki/ca.crt` + `ca.key`) daraus `/root/api.crt` ausstellen. Zeige danach mit `openssl x509 -in /root/api.crt -noout -ext subjectAltName`, welche Namen im Zertifikat stehen. **Wiederhole** die Signatur so, dass die SANs aus der `openssl.cnf` tatsächlich im Zertifikat landen (`-extfile … -extensions v3_req`).',
      seed: { nodes: NODES, files: { '/root/openssl.cnf': { text: CNF, kind: 'Object' } } },
      goals: [
        { text: 'Du hast beobachtet, dass die SANs ohne `-extfile` fehlen', goal: { t: 'ran', re: '^openssl x509 -in /root/api\\.crt .*subjectAltName' } },
        { text: '`api.crt` trägt alle Namen (SAN) und ist von der Cluster-CA signiert', goal: { t: 'pki', path: '/root/api.crt', kind: 'cert', cn: 'kube-apiserver', san: ['DNS:kubernetes', 'DNS:kubernetes.default', 'DNS:kubernetes.default.svc', 'DNS:kubernetes.default.svc.cluster.local', 'IP Address:10.96.0.1', 'IP Address:192.168.49.2'], verifies: `${CA}/ca.crt` } },
      ],
      solution: ['ssh controlplane', 'openssl genrsa -out /root/api.key 2048', 'openssl req -new -key /root/api.key -subj /CN=kube-apiserver -out /root/api.csr -config /root/openssl.cnf', `openssl x509 -req -in /root/api.csr -CA ${CA}/ca.crt -CAkey ${CA}/ca.key -CAcreateserial -out /root/api.crt -days 365`, 'openssl x509 -in /root/api.crt -noout -ext subjectAltName', `openssl x509 -req -in /root/api.csr -CA ${CA}/ca.crt -CAkey ${CA}/ca.key -CAcreateserial -out /root/api.crt -days 365 -extfile /root/openssl.cnf -extensions v3_req`, 'openssl x509 -in /root/api.crt -noout -ext subjectAltName'],
      hint: 'Die CSR trägt die SANs, aber `openssl x509 -req` kopiert sie nicht von selbst. Gib die Konfigurationsdatei beim Signieren erneut an.',
      explain: 'Erweiterungen (SAN, Key Usage) werden beim **Signieren** festgelegt. `-extfile openssl.cnf -extensions v3_req` (oder `-copy_extensions copy`) übernimmt sie. Ohne das hat das Zertifikat keine SANs und Clients, die über `kubernetes.default.svc` verbinden, lehnen es ab.',
    },
    {
      id: 'm121-c4', kind: 'lab', concepts: ['cc.use', 'cc.client'],
      prompt: '**Zertifikat in der Praxis.** Stelle auf der Control Plane ein Admin-Zertifikat aus (`/root/admin.key`, CSR `/CN=kube-admin/O=system:masters`, signiert mit der Cluster-CA) und frage damit die Pods ab: `curl -s --cacert /etc/kubernetes/pki/ca.crt --cert /root/admin.crt --key /root/admin.key https://192.168.49.2:6443/api/v1/pods`. Die Quelle nutzt dafür den Hostnamen `kube-apiserver` – im Labor erreichst du den API-Server über die Node-IP.',
      seed: { nodes: NODES, deployments: [{ name: 'web', image: 'nginx', replicas: 2 }] },
      goals: [
        { text: '`admin.crt` von der Cluster-CA (CN `kube-admin`, O `system:masters`)', goal: { t: 'pki', path: '/root/admin.crt', kind: 'cert', cn: 'kube-admin', org: 'system:masters', verifies: `${CA}/ca.crt` } },
        { text: 'Du hast die API mit Zertifikat und `--cacert` abgefragt', goal: { t: 'ran', re: '^curl .*--cacert /etc/kubernetes/pki/ca\\.crt .*--cert /root/admin\\.crt .*--key /root/admin\\.key' } },
      ],
      solution: ['ssh controlplane', 'openssl genrsa -out /root/admin.key 2048', 'openssl req -new -key /root/admin.key -subj "/CN=kube-admin/O=system:masters" -out /root/admin.csr', `openssl x509 -req -in /root/admin.csr -CA ${CA}/ca.crt -CAkey ${CA}/ca.key -CAcreateserial -out /root/admin.crt -days 30`, `curl -s --cacert ${CA}/ca.crt --cert /root/admin.crt --key /root/admin.key https://192.168.49.2:6443/api/v1/pods`],
      hint: 'Drei Dateien gehören zum Aufruf: `--cacert` (der Server wird geprüft), `--cert` und `--key` (du weist dich aus).',
      explain: 'Beide Richtungen werden geprüft: der Server mit `--cacert`, der Client mit seinem Zertifikat. In der Praxis packt man diese Angaben in eine kubeconfig.',
    },
    {
      id: 'm121-c5', kind: 'yaml', concepts: ['cc.flags', 'cc.server'],
      prompt: 'Das API-Server-Manifest nach dem Muster der Quelle. Finde die **vier** Fehler (Tippfehler und falsche Flag-Namen).',
      code: YAML,
      bugs: [
        { line: 11, why: 'Tippfehler `apiserver.cr` – die Datei heißt `apiserver.crt` (Quellfehler).', fixes: ['    - --tls-cert-file=/var/lib/kubernetes/apiserver.cr', '    - --tls-cert-file=/var/lib/kubernetes/apiserver.crt', '    - --tls-cert-file=/var/lib/kubernetes/apiserver.key'], fix: 1 },
        { line: 13, why: 'Das Flag heißt `--etcd-cafile` (ohne Bindestrich zwischen ca und file).', fixes: ['    - --etcd-ca-file=/var/lib/kubernetes/ca.pem', '    - --etcd-cafile=/var/lib/kubernetes/ca.pem', '    - --etcd-trusted-ca=/var/lib/kubernetes/ca.pem'], fix: 1 },
        { line: 16, why: 'Das CA-Flag für die Verbindung zu den kubelets heißt `--kubelet-certificate-authority`.', fixes: ['    - --kubelet-ca-file=/var/lib/kubernetes/ca.pem', '    - --kubelet-certificate-authority=/var/lib/kubernetes/ca.pem', '    - --kubelet-client-ca=/var/lib/kubernetes/ca.pem'], fix: 1 },
        { line: 17, why: 'Das Clientzertifikat des API-Servers für die kubelets heißt `--kubelet-client-certificate` (und der Schlüssel `--kubelet-client-key`).', fixes: ['    - --kubelet-certfile=/var/lib/kubernetes/apiserver-kubelet-client.crt', '    - --kubelet-client-certificate=/var/lib/kubernetes/apiserver-kubelet-client.crt', '    - --kubelet-client-cert=/var/lib/kubernetes/apiserver-kubelet-client.crt'], fix: 1 },
      ],
      hint: 'Unbekannte Flags brechen den Start ab („unknown flag“). Vergleiche mit der Tabelle in der Theorie.',
      explain: 'Die Quelle nennt mehrere Flags falsch (`--etcd-ca-file`, `--kubelet-ca-file`, `--kubelet-certfile`, `--kubelet-keyfile`); der echte API-Server kennt sie nicht. Der Pfad `/var/lib/kubernetes/` stammt aus „The Hard Way“, kubeadm legt alles unter `/etc/kubernetes/pki/`.',
    },
    {
      id: 'm121-c6', kind: 'fill', concepts: ['cc.client', 'cc.chain'],
      prompt: 'Ergänze die Befehle.',
      template: 'openssl {0} -out scheduler.key 2048\nopenssl req -new -key scheduler.key -subj "/{1}=kube-scheduler/{2}=system:kube-scheduler" -out scheduler.csr\nopenssl x509 -req -in scheduler.csr -CA ca.crt -CAkey ca.key {3} -out scheduler.crt',
      blanks: [
        { options: ['genrsa', 'rsa', 'req'], correct: 0, why: '`genrsa` erzeugt den privaten RSA-Schlüssel.' },
        { options: ['CN', 'OU', 'DC'], correct: 0, why: 'Der Common Name ist der Benutzername.' },
        { options: ['O', 'CN', 'C'], correct: 0, why: 'Gruppen stehen in `O` (Organization).' },
        { options: ['-CAcreateserial', '-signkey', '-copy_extensions'], correct: 0, why: 'Beim ersten Signieren mit dieser CA wird die Seriennummern-Datei angelegt.' },
      ],
      hint: 'Schlüssel → CSR (CN/O) → Signatur mit der CA.',
      explain: 'Das Muster ist für jede Komponente gleich; nur Name und Gruppe ändern sich.',
    },
  ],
  quiz: [
    {
      id: 'm121-q1', kind: 'diagnose', concepts: ['cc.chain', 'cc.server'],
      prompt: 'Die Signatur schlägt fehl. Finde die Ursache.',
      scenario: 'Auf einer neuen Maschine soll ein Serverzertifikat mit einer frischen CA signiert werden.',
      needClues: 2,
      commands: [
        { label: 'openssl x509 -req -in web.csr -CA ca.crt -CAkey ca.key -out web.crt', re: '^openssl x509 -req -in web\\.csr -CA ca\\.crt -CAkey ca\\.key -out web\\.crt$', out: 'ca.srl: No such file or directory\n(Beim ersten Signieren mit dieser CA gib -CAcreateserial an.)', clue: true },
        { label: 'ls', re: '^ls$', out: 'ca.crt  ca.key  web.csr', clue: true },
        { label: 'openssl verify -CAfile ca.crt ca.crt', re: '^openssl verify -CAfile ca\\.crt ca\\.crt$', out: 'ca.crt: OK' },
      ],
      question: 'Was fehlt?',
      options: [
        { text: 'Die Option `-CAcreateserial`: Die CA hat noch keine Seriennummern-Datei (`ca.srl`).', why: '' },
        { text: 'Die CA ist abgelaufen.', why: '`openssl verify` meldet OK.' },
        { text: 'Die CSR ist beschädigt.', why: 'Die Fehlermeldung nennt `ca.srl`, nicht die CSR.' },
        { text: 'Der Schlüssel der CA passt nicht zum Zertifikat.', why: 'Dann stünde „CA certificate and CA private key do not match“.' },
      ],
      correct: 0,
      hint: 'Welche Datei wird in der Meldung vermisst?',
      explain: 'Jede signierte Seriennummer wird in `NAME.srl` gezählt. Beim ersten Mal legt `-CAcreateserial` die Datei an.',
    },
    {
      id: 'm121-q2', kind: 'choice', concepts: ['cc.server', 'cc.use'],
      prompt: 'Ein Zertifikat für den API-Server enthält im SAN nur `DNS:kubernetes`. Pods rufen den API-Server über `kubernetes.default.svc` auf. Was passiert?',
      options: [
        { text: 'Die TLS-Prüfung der Clients scheitert: Der Name `kubernetes.default.svc` steht nicht im SAN.', why: '' },
        { text: 'Es funktioniert, weil `kubernetes` ein Teil des Namens ist.', why: 'Namen werden vollständig verglichen, nicht als Teilstring.' },
        { text: 'Der Client fällt automatisch auf den CN zurück.', why: 'Moderne Clients (Go) prüfen nur noch das SAN.' },
        { text: 'Der API-Server wählt das Zertifikat nach dem Namen aus.', why: 'Er präsentiert genau eines.' },
      ],
      correct: 0,
      hint: 'Wie vergleichen Clients den Hostnamen?',
      explain: 'Das SAN muss alle Namen enthalten, unter denen der Server erreicht wird – deshalb die lange Liste im `openssl.cnf`.',
    },
    {
      id: 'm121-q3', kind: 'multi', concepts: ['cc.client', 'cc.chain', 'cc.use'],
      prompt: 'Welche Aussagen sind richtig?',
      options: [
        { text: 'Der CN des Clientzertifikats ist der Benutzername im Cluster.', correct: true, why: 'So liest der API-Server die Identität.' },
        { text: 'Gruppen stehen im Feld `O`; `O=system:masters` gibt volle Rechte, ohne dass RBAC befragt wird.', correct: true, why: 'Die Gruppe `system:masters` ist im API-Server fest eingebaut.' },
        { text: 'Ein SAN aus der CSR wird von `openssl x509 -req` automatisch ins Zertifikat übernommen.', correct: false, why: 'Nur mit `-extfile` oder `-copy_extensions copy`.' },
        { text: '`ca.crt` muss auf alle Komponenten und Clients verteilt werden, `ca.key` nicht.', correct: true, why: 'Der Schlüssel der CA bleibt geheim.' },
        { text: 'Die CA wird von einer anderen CA unterschrieben, sonst vertraut ihr niemand.', correct: false, why: 'Die Cluster-CA ist selbstsigniert – ihr wird ausdrücklich vertraut.' },
      ],
      hint: 'Wer ist `system:masters`? Was passiert mit SANs beim Signieren?',
      explain: 'Der Name steckt im Zertifikat, die Rechte im RBAC (außer `system:masters`). Vertrauen kommt aus dem verteilten `ca.crt`.',
    },
    {
      id: 'm121-q4', kind: 'fill', concepts: ['cc.flags', 'cc.use'],
      prompt: 'Ordne den Dateien des API-Servers die richtigen Flags zu.',
      template: 'kube-apiserver \\\n  --{0}=/etc/kubernetes/pki/ca.crt \\\n  --{1}=/etc/kubernetes/pki/apiserver.crt \\\n  --{2}=/etc/kubernetes/pki/etcd/ca.crt',
      blanks: [
        { options: ['client-ca-file', 'tls-cert-file', 'etcd-cafile', 'kubelet-client-certificate'], correct: 0, why: '`--client-ca-file`: CA, gegen die Clientzertifikate geprüft werden.' },
        { options: ['tls-cert-file', 'client-ca-file', 'etcd-certfile', 'tls-private-key-file'], correct: 0, why: '`--tls-cert-file`: das Serverzertifikat, das der API-Server präsentiert.' },
        { options: ['etcd-cafile', 'client-ca-file', 'etcd-keyfile', 'tls-cert-file'], correct: 0, why: '`--etcd-cafile`: die CA, der der API-Server bei etcd vertraut (eine andere als die Cluster-CA).' },
      ],
      hint: 'Wem vertraut er (CA)? Was zeigt er vor (cert)? Das etcd hat eine eigene CA.',
      explain: 'Pro Verbindung: Vertrauensanker (…-ca-file) und eigene Identität (…-cert-file + …-key-file).',
    },
  ],
  reward: { xp: 480, credits: 150, item: 'Schmiedehammer', lore: 'Die Schmiede glüht: Du hast eine CA gebaut, Identitäten geschmiedet und den Namen des API-Servers in jedes Siegel geprägt.' },
  summary: [
    'Jedes Zertifikat: **Schlüssel (`genrsa`) → CSR (`req -new -subj`) → Signatur (`x509 -req`)**. Die CA unterschreibt sich selbst (`-signkey`), alle anderen mit `-CA -CAkey -CAcreateserial`.',
    '**CN = Benutzer, O = Gruppe.** Admin `O=system:masters`; Komponenten `system:kube-scheduler`, `system:kube-controller-manager`, `system:node:NODE` (O=`system:nodes`).',
    'Serverzertifikate brauchen **alle Namen im SAN** (`openssl.cnf` + beim Signieren `-extfile … -extensions …`, sonst gehen sie verloren).',
    '`ca.crt` auf alle, `ca.key` auf keinen. API-Server-Flags: `--client-ca-file`, `--tls-cert-file`, `--etcd-cafile/-certfile/-keyfile`, `--kubelet-certificate-authority`, `--kubelet-client-certificate/-key`.',
    'Quellkorrekturen: fehlendes `-CAcreateserial`/`-days`, `--out`, „OU“ → `O`, SAN-Verlust, falsche Flag-Namen, `keyUsage`, kubelet-Serverzertifikat (SAN statt `system:nodes`), `apiserver.cr`.',
  ],
}
