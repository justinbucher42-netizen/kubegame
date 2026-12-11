import type { Mission } from '../../core/types'

const NODES = [{ name: 'controlplane', role: 'control-plane' as const }, { name: 'node01' }]
const PKI = '/etc/kubernetes/pki'
const API_TLS = 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: kube-apiserver\n  namespace: kube-system\nspec:\n  containers:\n  - command:\n    - kube-apiserver\n    - --client-ca-file=/etc/kubernetes/pki/ca.crt\n    - --tls-cert-file=/etc/kubernetes/pki/apiserver.key\n    - --tls-private-key-file=/etc/kubernetes/pki/apiserver.crt\n    - --etcd-cafile=/etc/kubernetes/pki/ca.crt\n    - --etcd-certfile=/etc/kubernetes/pki/apiserver-etcd-client.crt\n    - --etcd-keyfile=/etc/kubernetes/pki/apiserver-etcd-client.key\n    - --kubelet-client-certificate=/etc/kubernetes/pki/apiserver-kubelet-client.crt\n    - --kubelet-client-key=/etc/kubernetes/pki/apiserver-kubelet-client.key\n    image: registry.k8s.io/kube-apiserver:v1.30.0'

export const m114: Mission = {
  id: 'm-11-4', zoneId: 'z11', order: 4, title: 'TLS in Kubernetes: Wer vertraut wem?', sourceId: '6.4', difficulty: 3, minutes: 55,
  alert: 'ZERTIFIKATS-TRESOR · Im Tresor liegen Dutzende `.crt`- und `.key`-Dateien. Welche gehört wem – und welche Verbindung bricht, wenn eine davon fehlt?',
  briefing: 'Ein Cluster ist ein Geflecht aus TLS-Verbindungen: **Server**-Zertifikate (apiserver, etcd, kubelet) und **Client**-Zertifikate (admin, scheduler, controller-manager, kube-proxy, kubelet, apiserver gegenüber etcd und kubelet). Du inventarisierst die PKI eines kubeadm-Clusters, liest ihre Zertifikate und weist jeder Verbindung ihr Zertifikat und ihre CA zu – denn **wer die falsche CA nimmt, wird abgewiesen**.',
  concepts: [
    { id: 'kt.roles', title: 'Server- und Client-Zertifikate', skill: 'security', summary: '**Server**: apiserver, etcd, kubelet präsentieren ein Serverzertifikat. **Clients**: Admins (`kubectl`), scheduler, controller-manager, kube-proxy sowie der **apiserver selbst** gegenüber etcd und kubelet nutzen Clientzertifikate. Der API-Server ist beides: Server für alle, Client für etcd und kubelets.' },
    { id: 'kt.inv', title: 'Die kubeadm-PKI', skill: 'security', summary: '`/etc/kubernetes/pki`: `ca.crt/.key` (Cluster-CA), `apiserver.*`, `apiserver-kubelet-client.*`, `apiserver-etcd-client.*`, `front-proxy-ca.*`, `front-proxy-client.*`, `sa.key/sa.pub` (Signatur der ServiceAccount-Token – kein Zertifikat), und `etcd/` mit **eigener CA** (`ca`, `server`, `peer`, `healthcheck-client`).' },
    { id: 'kt.flags', title: 'Zertifikate im Manifest zuordnen', skill: 'security', summary: 'Der API-Server bekommt seine Dateien als Flags: `--client-ca-file` (Clients prüfen), `--tls-cert-file`/`--tls-private-key-file` (eigenes Serverzertifikat), `--etcd-cafile/-certfile/-keyfile` (Verbindung zu etcd), `--kubelet-client-certificate/-key` (zu den kubelets). Vertauschte Pfade → Start scheitert.' },
    { id: 'kt.id', title: 'Identität aus dem Zertifikat', skill: 'security', summary: 'Der **CN** ist der Benutzername, **O** die Gruppen. Komponenten: `system:kube-scheduler`, `system:kube-controller-manager`, `system:node:NAME` mit `O=system:nodes`. kubeadm: Admin = `O=kubeadm:cluster-admins` (ab 1.29; `super-admin.conf` mit `system:masters`). `system:masters` umgeht RBAC komplett.' },
    { id: 'kt.ca', title: 'Eine oder mehrere CAs', skill: 'security', summary: 'kubeadm legt **drei CAs** an: die Cluster-CA (`ca`), die **etcd-CA** (`etcd/ca`) und die **front-proxy-CA**. Ein etcd-Zertifikat verifiziert nur gegen die etcd-CA. Die Vertrauensrichtung folgt immer der Verbindung: *Wer prüft, braucht die CA des Prüfobjekts.*' },
  ],
  theory: [
    {
      title: 'Alle Verbindungen im Cluster', level: 'basics',
      blocks: [
        { t: 'text', md: 'Jede Verbindung zwischen Komponenten ist TLS. Für jede gilt: **Wer ist der Server (mit Serverzertifikat)? Wer ist der Client (mit Clientzertifikat)? Welche CA prüft was?**' },
        { t: 'diagram', id: 'tls-matrix', caption: 'Wähle eine Verbindung – der Simulator liest die Zertifikatsdateien des Clusters und prüft sie wirklich gegeneinander.' },
        { t: 'compare', head: ['Verbindung (Client → Server)', 'Clientzertifikat', 'Serverzertifikat', 'Prüfende CA'], rows: [
          ['kubectl/Admin → apiserver', 'admin (in der kubeconfig)', '`apiserver.crt`', '`ca.crt`'],
          ['scheduler → apiserver', 'in `scheduler.conf`', '`apiserver.crt`', '`ca.crt`'],
          ['controller-manager → apiserver', 'in `controller-manager.conf`', '`apiserver.crt`', '`ca.crt`'],
          ['kubelet → apiserver', '`kubelet-client-current.pem` (`system:node:NAME`)', '`apiserver.crt`', '`ca.crt`'],
          ['apiserver → etcd', '`apiserver-etcd-client.crt`', '`etcd/server.crt`', '`etcd/ca.crt`'],
          ['apiserver → kubelet (logs, exec, port-forward)', '`apiserver-kubelet-client.crt`', 'kubelet-Serverzertifikat', '`ca.crt` (bzw. kubelet-Setup)'],
          ['etcd ↔ etcd (Peers)', '`etcd/peer.crt`', '`etcd/peer.crt`', '`etcd/ca.crt`'],
        ] },
        { t: 'callout', kind: 'source', title: 'Präzisierungen zur Quelle', md: '(1) Die Quelle nennt `apiserver.crt`, `apiserver-etcd-client.crt`, `apiserver-kubelet-client.crt`, `etcd/server.crt` – das entspricht kubeadm. Es fehlen u. a. `etcd/peer.*`, `etcd/healthcheck-client.*`, `front-proxy-*` und `sa.key/sa.pub` (das Schlüsselpaar für **ServiceAccount-Token**, kein Zertifikat). (2) Scheduler und controller-manager haben ihr Clientzertifikat **in** der kubeconfig (`scheduler.conf`, `controller-manager.conf`), nicht als lose Datei. (3) kube-proxy nutzt in kubeadm-Clustern ein **ServiceAccount-Token**, kein Zertifikat. (4) Das kubelet **meldet** sich beim API-Server an (Client); für Logs/Exec/Port-Forward ruft der **API-Server** das kubelet (dessen Serverzertifikat) – die Quelle vermischt die Richtungen. (5) Das Admin-Zertifikat hat in kubeadm ab 1.29 `O=kubeadm:cluster-admins`; `system:masters` steckt nur noch im `super-admin.conf`. (6) Das kubelet-Serverzertifikat ist standardmäßig selbstsigniert, sein Clientzertifikat entsteht per TLS-Bootstrap (`system:node:NAME`, `O=system:nodes`).' },
      ],
    },
    {
      title: 'Die PKI eines kubeadm-Clusters lesen', level: 'advanced',
      blocks: [
        { t: 'code', lang: 'bash', code: 'ssh controlplane\nls /etc/kubernetes/pki\nls /etc/kubernetes/pki/etcd\n# welche Datei nutzt der API-Server wofür?\ngrep -E "etcd|kubelet-client|tls-|client-ca" /etc/kubernetes/manifests/kube-apiserver.yaml\n# Zertifikat lesen\nopenssl x509 -in /etc/kubernetes/pki/apiserver.crt -noout -subject -issuer -dates\nopenssl x509 -in /etc/kubernetes/pki/apiserver.crt -noout -ext subjectAltName' },
        { t: 'steps', title: 'Fragen beim Prüfen eines Zertifikats', steps: [
          { title: 'Subject (CN/O)', md: 'Welche Identität? Für Clientzertifikate: CN = Benutzer, O = Gruppen.' },
          { title: 'Issuer', md: 'Welche CA hat unterschrieben? Passt sie zu `--client-ca-file` bzw. dem Truststore des Clients?' },
          { title: 'SAN', md: 'Enthält es alle Namen/IPs, unter denen der Server erreicht wird (Hostname, `kubernetes`, `kubernetes.default.svc`, ClusterIP `10.96.0.1`, Node-IP)?' },
          { title: 'Gültigkeit & Verwendung', md: 'Zeitraum, `Key Usage`/`Extended Key Usage` (Server- vs. Client-Auth).' },
        ] },
        { t: 'callout', kind: 'pitfall', title: 'Gleiche CA ist nicht überall richtig', md: '`etcd/server.crt` ist von der **etcd-CA** signiert. Prüft man es gegen `ca.crt` (Cluster-CA), schlägt die Prüfung mit `error 20` fehl. Umgekehrt braucht der API-Server `--etcd-cafile=…/etcd/ca.crt` und **nicht** `ca.crt`.' },
        { t: 'callout', kind: 'best', title: 'Serverzertifikat des API-Servers', md: 'Mit `curl --cacert /etc/kubernetes/pki/ca.crt https://localhost:6443` scheitert die Namensprüfung (`localhost` ist nicht im SAN); mit `https://192.168.49.2:6443` (Node-IP) oder `kubernetes.default.svc` klappt es. Fehlt dir ein Name, muss das Serverzertifikat mit zusätzlichen SANs neu ausgestellt werden (`--apiserver-cert-extra-sans` bei `kubeadm`).' },
      ],
    },
    {
      title: 'Flags im API-Server-Manifest', level: 'production',
      blocks: [
        { t: 'code', lang: 'yaml', code: '    - --client-ca-file=/etc/kubernetes/pki/ca.crt                       # Clientzertifikate prüfen\n    - --tls-cert-file=/etc/kubernetes/pki/apiserver.crt                 # eigenes Serverzertifikat\n    - --tls-private-key-file=/etc/kubernetes/pki/apiserver.key\n    - --etcd-cafile=/etc/kubernetes/pki/etcd/ca.crt                     # etcd-Server prüfen (eigene CA!)\n    - --etcd-certfile=/etc/kubernetes/pki/apiserver-etcd-client.crt     # Client gegenüber etcd\n    - --etcd-keyfile=/etc/kubernetes/pki/apiserver-etcd-client.key\n    - --kubelet-client-certificate=/etc/kubernetes/pki/apiserver-kubelet-client.crt\n    - --kubelet-client-key=/etc/kubernetes/pki/apiserver-kubelet-client.key\n    - --service-account-key-file=/etc/kubernetes/pki/sa.pub' },
        { t: 'callout', kind: 'debug', title: 'Merkregel', md: '**cert + key** gehören zusammen (`--tls-cert-file` ↔ `--tls-private-key-file`) und müssen **zueinander passen** (`tls: private key does not match public key`). `…-cafile`/`--client-ca-file` sind **Vertrauensanker** – öffentliche Zertifikate, keine Schlüssel.' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm114-c1', kind: 'classify', concepts: ['kt.roles', 'kt.inv'],
      prompt: 'Ordne die Dateien in `/etc/kubernetes/pki` ihrer Rolle zu.',
      categories: ['Server-Zertifikat', 'Client-Zertifikat', 'CA / Vertrauensanker'],
      items: [
        { text: 'apiserver.crt', cat: 0, why: 'Der API-Server präsentiert es allen Clients.' },
        { text: 'apiserver-etcd-client.crt', cat: 1, why: 'Der API-Server ist hier Client von etcd.' },
        { text: 'apiserver-kubelet-client.crt', cat: 1, why: 'Der API-Server als Client des kubelet (logs, exec).' },
        { text: 'ca.crt (Cluster-CA)', cat: 2, why: 'Zertifikat der Cluster-CA.' },
        { text: 'etcd/ca.crt (etcd-CA)', cat: 2, why: 'Die eigene CA von etcd.' },
        { text: 'etcd/server.crt', cat: 0, why: 'etcd präsentiert es gegenüber dem API-Server.' },
      ],
      hint: 'Wer verbindet sich mit wem?',
      explain: 'Server präsentieren, Clients weisen sich aus, CAs sind die Vertrauensanker. Der API-Server ist Server für alle und Client für etcd und kubelets.',
    },
    {
      id: 'm114-c2', kind: 'lab', concepts: ['kt.inv', 'kt.flags'],
      prompt: '**Inventur.** Melde dich auf der Control Plane an (`ssh controlplane`). (1) Liste `/etc/kubernetes/pki` und `/etc/kubernetes/pki/etcd`. (2) Zeige im API-Server-Manifest die etcd-Flags mit `grep etcd /etc/kubernetes/manifests/kube-apiserver.yaml`. (3) Lies `Subject`, `Issuer` und Gültigkeit von `/etc/kubernetes/pki/apiserver.crt` (`openssl x509 -noout -subject -issuer -dates`) und die SANs (`-ext subjectAltName`).',
      seed: { nodes: NODES },
      goals: [
        { text: 'Du hast beide PKI-Verzeichnisse angesehen', goal: { t: 'ran', re: '^ls /etc/kubernetes/pki/etcd/?$' } },
        { text: 'Du hast die etcd-Flags im Manifest gelesen', goal: { t: 'ran', re: '^grep .*etcd .*kube-apiserver\\.yaml' } },
        { text: 'Du hast Subject/Issuer/Gültigkeit von `apiserver.crt` gelesen', goal: { t: 'ran', re: '^openssl x509 -in /etc/kubernetes/pki/apiserver\\.crt .*-issuer' } },
        { text: 'Du hast die SANs des API-Server-Zertifikats gelesen', goal: { t: 'ran', re: '^openssl x509 -in /etc/kubernetes/pki/apiserver\\.crt .*subjectAltName' } },
      ],
      solution: ['ssh controlplane', 'ls /etc/kubernetes/pki', 'ls /etc/kubernetes/pki/etcd', 'grep etcd /etc/kubernetes/manifests/kube-apiserver.yaml', 'openssl x509 -in /etc/kubernetes/pki/apiserver.crt -noout -subject -issuer -dates', 'openssl x509 -in /etc/kubernetes/pki/apiserver.crt -noout -ext subjectAltName'],
      hint: 'Alles läuft auf dem Control-Plane-Node: `ssh controlplane` zuerst.',
      explain: 'Das Serverzertifikat des API-Servers trägt als Aussteller die Cluster-CA und im SAN Hostname, `kubernetes*`, die ClusterIP `10.96.0.1` und die Node-IP – aber nicht `localhost`.',
    },
    {
      id: 'm114-c3', kind: 'lab', concepts: ['kt.ca', 'kt.roles'],
      prompt: '**Welche CA prüft was?** Prüfe auf der Control Plane (`ssh controlplane`) `etcd/server.crt` mit `openssl verify -CAfile` gegen **beide** CAs (Cluster-CA `ca.crt` und `etcd/ca.crt`), und `apiserver.crt` gegen die Cluster-CA. Rufe außerdem `curl --cacert /etc/kubernetes/pki/ca.crt https://localhost:6443/version` auf (Namensfehler) und danach mit der Node-IP `https://192.168.49.2:6443/version`.',
      seed: { nodes: NODES },
      goals: [
        { text: 'etcd-Zertifikat gegen die Cluster-CA geprüft (fällt durch)', goal: { t: 'ran', re: `^openssl verify -CAfile ${PKI}/ca\\.crt ${PKI}/etcd/server\\.crt` } },
        { text: 'etcd-Zertifikat gegen die etcd-CA geprüft (OK)', goal: { t: 'ran', re: `^openssl verify -CAfile ${PKI}/etcd/ca\\.crt ${PKI}/etcd/server\\.crt` } },
        { text: 'API-Server-Zertifikat gegen die Cluster-CA geprüft', goal: { t: 'ran', re: `^openssl verify -CAfile ${PKI}/ca\\.crt ${PKI}/apiserver\\.crt` } },
        { text: 'Namensprüfung mit `localhost` ausprobiert', goal: { t: 'ran', re: '^curl --cacert \\S+ https://localhost:6443' } },
        { text: 'Mit der Node-IP erfolgreich', goal: { t: 'ran', re: '^curl --cacert \\S+ https://192\\.168\\.49\\.2:6443/version' } },
      ],
      solution: ['ssh controlplane', `openssl verify -CAfile ${PKI}/ca.crt ${PKI}/etcd/server.crt`, `openssl verify -CAfile ${PKI}/etcd/ca.crt ${PKI}/etcd/server.crt`, `openssl verify -CAfile ${PKI}/ca.crt ${PKI}/apiserver.crt`, `curl --cacert ${PKI}/ca.crt https://localhost:6443/version`, `curl --cacert ${PKI}/ca.crt https://192.168.49.2:6443/version`],
      hint: '`openssl verify -CAfile CA-DATEI ZERTIFIKAT` – einmal pro Kombination.',
      explain: 'etcd hat eine eigene CA: Gegen `ca.crt` meldet openssl `error 20`, gegen `etcd/ca.crt` `OK`. Für `localhost` fehlt dem API-Server-Zertifikat das SAN; mit der Node-IP passt es.',
    },
    {
      id: 'm114-c4', kind: 'lab', concepts: ['kt.id', 'kt.roles'],
      prompt: '**Ein Admin-Zertifikat ausstellen.** Auf der Control Plane (`ssh controlplane`): Erzeuge `/root/admin.key` und eine CSR `/root/admin.csr` mit `/O=system:masters/CN=kube-admin`, signiere sie mit der Cluster-CA (`/etc/kubernetes/pki/ca.crt` + `ca.key`, `-CAcreateserial`) zu `/root/admin.crt`. Rufe damit `https://localhost:6443/api/v1/pods` mit `curl -k --cert … --key …` auf. (Laborvereinfachung: kubeadm nutzt seit 1.29 für den Standard-Admin `O=kubeadm:cluster-admins` mit passender ClusterRoleBinding; `system:masters` umgeht RBAC und sollte in der Praxis nur für Notfall-Zugriffe existieren.)',
      seed: { nodes: NODES, deployments: [{ name: 'web', image: 'nginx', replicas: 2 }] },
      goals: [
        { text: 'Zertifikat `/root/admin.crt` mit CN `kube-admin`, O `system:masters`, von der Cluster-CA signiert', goal: { t: 'pki', path: '/root/admin.crt', kind: 'cert', cn: 'kube-admin', org: 'system:masters', verifies: '/etc/kubernetes/pki/ca.crt' } },
        { text: 'Du hast mit dem Zertifikat den API-Server abgefragt', goal: { t: 'ran', re: '^curl .*--cert /root/admin\\.crt .*--key /root/admin\\.key' } },
      ],
      solution: ['ssh controlplane', 'openssl genrsa -out /root/admin.key 2048', 'openssl req -new -key /root/admin.key -out /root/admin.csr -subj "/O=system:masters/CN=kube-admin"', 'openssl x509 -req -in /root/admin.csr -CA /etc/kubernetes/pki/ca.crt -CAkey /etc/kubernetes/pki/ca.key -CAcreateserial -out /root/admin.crt -days 30', 'curl -s -k --cert /root/admin.crt --key /root/admin.key https://localhost:6443/api/v1/pods'],
      hint: 'Der CN wird der Benutzername, das O die Gruppe. Das Zertifikat muss von der Cluster-CA unterschrieben sein, damit der API-Server (`--client-ca-file`) ihm vertraut.',
      explain: 'Der API-Server vertraut jedem Clientzertifikat, das die `--client-ca-file`-CA unterschrieben hat, und liest daraus die Identität. Ein Zertifikat mit eigener CA würde mit „unknown ca“ abgewiesen.',
    },
    {
      id: 'm114-c5', kind: 'yaml', concepts: ['kt.flags', 'kt.ca'],
      prompt: 'Das API-Server-Manifest startet nicht. Finde die **drei** Fehler in den TLS-Flags.',
      code: API_TLS,
      bugs: [
        { line: 11, why: '`--tls-cert-file` zeigt auf die **Schlüsseldatei** (`apiserver.key`) – gebraucht wird das Zertifikat `apiserver.crt`.', fixes: ['    - --tls-cert-file=/etc/kubernetes/pki/apiserver.key', '    - --tls-cert-file=/etc/kubernetes/pki/apiserver.crt', '    - --tls-cert-file=/etc/kubernetes/pki/ca.crt'], fix: 1 },
        { line: 12, why: '`--tls-private-key-file` zeigt auf das Zertifikat – hier gehört der **private Schlüssel** `apiserver.key` hin (Zertifikat und Schlüssel sind vertauscht).', fixes: ['    - --tls-private-key-file=/etc/kubernetes/pki/apiserver.crt', '    - --tls-private-key-file=/etc/kubernetes/pki/apiserver.key', '    - --tls-private-key-file=/etc/kubernetes/pki/ca.key'], fix: 1 },
        { line: 13, why: 'Das etcd-Serverzertifikat ist von der **etcd-eigenen CA** signiert. `--etcd-cafile` muss auf `etcd/ca.crt` zeigen, nicht auf die Cluster-CA.', fixes: ['    - --etcd-cafile=/etc/kubernetes/pki/ca.crt', '    - --etcd-cafile=/etc/kubernetes/pki/etcd/ca.crt', '    - --etcd-cafile=/etc/kubernetes/pki/etcd/server.crt'], fix: 1 },
      ],
      hint: 'cert/key vertauscht, und etcd hat seine eigene CA.',
      explain: 'Zertifikat und Schlüssel gehören in das jeweils passende Flag; Vertrauensanker sind immer die CA der *Gegenseite*: für etcd die etcd-CA.',
    },
    {
      id: 'm114-c6', kind: 'terminal', concepts: ['kt.inv', 'kt.flags'],
      prompt: 'Zeige im API-Server-Manifest alle Zeilen, in denen das Wort `kubelet` vorkommt (du bist auf dem Control-Plane-Node).',
      accept: ['^grep (-n )?kubelet /etc/kubernetes/manifests/kube-apiserver\\.yaml$'],
      example: 'grep kubelet /etc/kubernetes/manifests/kube-apiserver.yaml',
      output: '    - --kubelet-client-certificate=/etc/kubernetes/pki/apiserver-kubelet-client.crt\n    - --kubelet-client-key=/etc/kubernetes/pki/apiserver-kubelet-client.key\n    - --kubelet-preferred-address-types=InternalIP,ExternalIP,Hostname',
      near: [{ re: '^cat ', msg: '`cat` zeigt die ganze Datei – hier soll `grep` filtern.' }],
      hint: '`grep MUSTER DATEI`',
      explain: 'Das sind die Dateien, mit denen sich der **API-Server als Client** beim kubelet ausweist.',
    },
  ],
  quiz: [
    {
      id: 'm114-q1', kind: 'diagnose', concepts: ['kt.ca', 'kt.flags'],
      prompt: 'Der API-Server kann etcd nicht erreichen. Finde die Ursache.',
      scenario: 'Nach einem Manifest-Edit startet der kube-apiserver nicht mehr sauber; etcd läuft.',
      needClues: 2,
      commands: [
        { label: 'crictl logs a1b2c3d4e52', re: '^crictl logs a1b2c3d4e52$', out: 'transport: authentication handshake failed: tls: failed to verify certificate: x509: certificate signed by unknown authority', clue: true },
        { label: 'grep etcd-cafile /etc/kubernetes/manifests/kube-apiserver.yaml', re: '^grep etcd-cafile /etc/kubernetes/manifests/kube-apiserver\\.yaml$', out: '    - --etcd-cafile=/etc/kubernetes/pki/ca.crt', clue: true },
        { label: 'openssl verify -CAfile /etc/kubernetes/pki/ca.crt /etc/kubernetes/pki/etcd/server.crt', re: '^openssl verify -CAfile /etc/kubernetes/pki/ca\\.crt /etc/kubernetes/pki/etcd/server\\.crt$', out: 'CN = etcd-server\nerror 20 at 0 depth lookup: unable to get local issuer certificate', clue: true },
        { label: 'systemctl status kubelet', re: '^systemctl status kubelet$', out: 'Active: active (running)' },
      ],
      question: 'Was ist die Ursache?',
      options: [
        { text: '`--etcd-cafile` zeigt auf die Cluster-CA; das etcd-Zertifikat wurde von der etcd-CA (`etcd/ca.crt`) signiert.', why: '' },
        { text: 'Das etcd-Zertifikat ist abgelaufen.', why: 'Dann stünde „expired“ im Log.' },
        { text: 'Das kubelet läuft nicht.', why: 'Das kubelet ist aktiv.' },
        { text: 'Der API-Server hat kein Clientzertifikat für etcd.', why: 'Das Log meldet die Prüfung des etcd-Zertifikats, nicht ein fehlendes Clientzertifikat.' },
      ],
      correct: 0,
      hint: 'Wer hat das etcd-Zertifikat signiert?',
      explain: 'Der Client prüft die Kette des Servers mit der konfigurierten CA. Die richtige CA ist die des *Servers* (hier `etcd/ca.crt`).',
    },
    {
      id: 'm114-q2', kind: 'choice', concepts: ['kt.id', 'kt.roles'],
      prompt: 'Ein Zertifikat hat `Subject: O = system:nodes, CN = system:node:node01`. Wofür ist es gedacht?',
      options: [
        { text: 'Als Clientzertifikat des kubelet auf node01 gegenüber dem API-Server (Node-Autorisierung).', why: '' },
        { text: 'Als Serverzertifikat von etcd.', why: 'Server haben Namen im SAN, keine Benutzer/Gruppen.' },
        { text: 'Als Admin-Zertifikat mit Vollzugriff.', why: 'Admins haben `kubeadm:cluster-admins` bzw. `system:masters`.' },
        { text: 'Als CA-Zertifikat von node01.', why: 'Eine CA hätte `CA:TRUE`; der Subject bezeichnet einen Benutzer.' },
      ],
      correct: 0,
      hint: 'CN = Benutzername, O = Gruppe.',
      explain: 'Die Node-Autorisierung erkennt Benutzer `system:node:NAME` aus der Gruppe `system:nodes`.',
    },
    {
      id: 'm114-q3', kind: 'multi', concepts: ['kt.roles', 'kt.inv', 'kt.ca'],
      prompt: 'Welche Aussagen zur PKI eines kubeadm-Clusters stimmen?',
      options: [
        { text: 'kubeadm legt mehrere CAs an: Cluster-CA, etcd-CA und front-proxy-CA.', correct: true, why: 'Siehe `/etc/kubernetes/pki`.' },
        { text: '`sa.key`/`sa.pub` sind ein Zertifikat des API-Servers.', correct: false, why: 'Es ist ein Schlüsselpaar zum Signieren/Prüfen von ServiceAccount-Token.' },
        { text: 'Der API-Server ist gleichzeitig TLS-Server und TLS-Client (etcd, kubelet).', correct: true, why: 'Daher `apiserver.crt` und `apiserver-*-client.crt`.' },
        { text: 'Ein Zertifikat der Cluster-CA verifiziert auch etcd-Zertifikate.', correct: false, why: 'etcd hat eine eigene CA.' },
        { text: 'Der CN eines Clientzertifikats wird vom API-Server als Benutzername gelesen.', correct: true, why: 'O liefert die Gruppen.' },
      ],
      hint: 'Wie viele CAs gibt es? Was ist sa.key?',
      explain: 'Mehrere CAs trennen Vertrauensbereiche; die ServiceAccount-Signatur ist kein X.509.',
    },
  ],
  reward: { xp: 470, credits: 150, item: 'Zertifikats-Karte', lore: 'Du kennst jetzt jede Tür und jedes Siegel im Tresor – und weißt, welche CA zu welchem Schloss gehört.' },
  summary: [
    'Der API-Server ist **Server** (`apiserver.crt`) und **Client** (`apiserver-etcd-client`, `apiserver-kubelet-client`). Admins, scheduler, controller-manager und kubelets sind Clients des API-Servers.',
    'kubeadm legt in `/etc/kubernetes/pki` **drei CAs** an: Cluster-CA, **etcd-CA** und front-proxy-CA; `sa.key/sa.pub` sind kein Zertifikat.',
    'Flags: `--client-ca-file`, `--tls-cert-file`/`--tls-private-key-file`, `--etcd-cafile/-certfile/-keyfile`, `--kubelet-client-certificate/-key`. Cert/Key zueinander passend, CA = die der **Gegenseite**.',
    'Identität aus dem Zertifikat: **CN = Benutzer, O = Gruppe**; `system:masters` umgeht RBAC.',
    'Quellkorrekturen: fehlende Zertifikate (etcd/peer, front-proxy, sa), scheduler/controller-manager in kubeconfigs, kube-proxy per SA-Token, Richtung kubelet↔apiserver, Admin-Gruppe `kubeadm:cluster-admins` ab 1.29.',
  ],
}
