import type { Boss } from '../../core/types'
import { apiManifest } from '../../core/auth'

const CP = [{ name: 'controlplane', role: 'control-plane' as const }, { name: 'node01' }]
const MAN = '/etc/kubernetes/manifests/kube-apiserver.yaml'
const RBAC = (u: string) => `apiVersion: rbac.authorization.k8s.io/v1\nkind: Role\nmetadata:\n  namespace: default\n  name: pod-reader\nrules:\n- apiGroups: [""]\n  resources: ["pods"]\n  verbs: ["get", "watch", "list"]\n---\napiVersion: rbac.authorization.k8s.io/v1\nkind: RoleBinding\nmetadata:\n  name: read-pods\n  namespace: default\nsubjects:\n- kind: User\n  name: ${u}\n  apiGroup: rbac.authorization.k8s.io\nroleRef:\n  kind: Role\n  name: pod-reader\n  apiGroup: rbac.authorization.k8s.io\n`
const TLS_YAML = 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: kube-apiserver\n  namespace: kube-system\nspec:\n  containers:\n  - command:\n    - kube-apiserver\n    - --client-ca-file=/etc/kubernetes/pki/apiserver.crt\n    - --tls-cert-file=/etc/kubernetes/pki/apiserver.crt\n    - --tls-private-key-file=/etc/kubernetes/pki/apiserver.key\n    - --etcd-cafile=/etc/kubernetes/pki/etcd/ca.crt\n    - --etcd-certfile=/etc/kubernetes/pki/apiserver-etcd-client.crt\n    - --etcd-keyfile=/etc/kubernetes/pki/etcd/server.key\n    - --kubelet-client-certificate=/etc/kubernetes/pki/apiserver-kubelet-client.crt\n    - --kubelet-client-key=/etc/kubernetes/pki/apiserver-kubelet-client.crt\n    image: registry.k8s.io/kube-apiserver:v1.30.0'
const SED_MOUNT = `sed -i 's#    volumeMounts:#    volumeMounts:\\n    - mountPath: /opt/auth\\n      name: tok-dir\\n      readOnly: true#' ${MAN}`
const SED_VOL = `sed -i 's#  volumes:#  volumes:\\n  - hostPath:\\n      path: /opt/auth\\n      type: DirectoryOrCreate\\n    name: tok-dir#' ${MAN}`

export const boss11: Boss = {
  zoneId: 'z11',
  name: 'TRESORWÄCHTER ARGUS',
  tagline: 'Wer eintreten will, muss sich ausweisen – und das Siegel muss echt sein.',
  intro: 'Vor dem Zertifikats-Tresor wacht **Argus**, ein Wächter mit hundert Augen. Er verlangt, dass du **einen toten API-Server wiederbelebst**, **TLS-Konfigurationen** liest, **fremde Siegel** erkennst und selbst eine **Identität ausstellst**, die der Cluster akzeptiert. Er glaubt nur, was sich beweisen lässt.',
  stages: [
    {
      title: 'Phase 1 · Der stumme Wächter',
      story: 'Der API-Server antwortet nicht mehr. Ein Kollege hat zwei Dinge gleichzeitig eingebaut: ein Rezept mit Passwortdatei und eine Token-Datei für den Betrieb (`ops1`). Argus beobachtet, ob du Fehler **nacheinander** findest – ein Log nennt immer nur den ersten.',
      task: {
        id: 'b11-s1', kind: 'lab', bossOnly: true, concepts: ['auth.basic', 'auth.apiserver', 'auth.static', 'auth.link', 'sp.codes'],
        prompt: 'Prüfe `kubectl get nodes` (refused), melde dich auf der Control Plane an und lies mit `crictl ps -a` / `crictl logs a1b2c3d4e52` den Grund. Beseitige **beide** Fehler im Manifest (der erste verdeckt den zweiten – lies das Log nach jeder Korrektur erneut). Die Token-Datei liegt in `/opt/auth/tokens.csv` (`tok-ops,ops1,u7,ops`). Wende danach `rbac.yml` (Role + RoleBinding für `ops1`) an. Zum Schluss muss `tok-ops` als `ops1` erkannt werden und Pods im Namespace default lesen dürfen.',
        seed: { nodes: [{ name: 'controlplane', role: 'control-plane', manifests: { 'kube-apiserver.yaml': apiManifest({ flags: ['--basic-auth-file=/tmp/users/user-details.csv', '--token-auth-file=/opt/auth/tokens.csv'], mounts: [{ name: 'usr-details', mountPath: '/tmp/users', hostPath: '/tmp/users' }] }) } }, { name: 'node01' }], deployments: [{ name: 'web', image: 'nginx', replicas: 2 }], files: { '/tmp/users/user-details.csv': { text: 'password123,user1,u0001\n', kind: 'Object' }, '/opt/auth/tokens.csv': { text: 'tok-ops,ops1,u7,ops\n', kind: 'Object' }, 'rbac.yml': { text: RBAC('ops1'), kind: 'Object' } } },
        goals: [
          { text: 'Du hast das Log des Containers gelesen', goal: { t: 'ran', re: '^crictl logs \\S+' } },
          { text: '`--basic-auth-file` ist entfernt', goal: { t: 'flag', name: 'basic-auth-file', absent: true } },
          { text: 'Der API-Server läuft', goal: { t: 'apiup', up: true } },
          { text: '`tok-ops` wird als `ops1` erkannt', goal: { t: 'tok', token: 'tok-ops', user: 'ops1' } },
          { text: '`ops1` darf Pods in default lesen', goal: { t: 'can', user: 'ops1', verb: 'list', resource: 'pods', ns: 'default' } },
        ],
        solution: ['kubectl get nodes', 'ssh controlplane', 'crictl ps -a', 'crictl logs a1b2c3d4e52', "sed -i 's#    - --basic-auth-file=/tmp/users/user-details.csv##' " + MAN, 'sleep 40', 'crictl ps -a', 'crictl logs a1b2c3d4e52', SED_MOUNT, SED_VOL, 'exit', 'sleep 50', 'kubectl get nodes', 'kubectl apply -f rbac.yml'],
        hint: 'Erst `unknown flag`; nach der Korrektur meldet das Log, dass die Token-Datei fehlt: Sie liegt auf dem Node, ist aber nicht in den Container eingehängt (`volumeMounts` + `volumes` mit gleichem Namen). Während des Neustarts hilft Warten (`sleep 40`).',
        explain: 'Ein abstürzender Static Pod meldet immer den **ersten** Fehler. `--basic-auth-file` gibt es seit 1.19 nicht mehr; danach scheitert der Start an der nicht eingehängten Token-Datei. Erst nach beiden Korrekturen läuft der API-Server; ohne RoleBinding bekäme `ops1` nur 403.',
      },
    },
    {
      title: 'Phase 2 · Die falschen Schlüssel',
      story: 'Ein zweites Manifest (vom Staging-Cluster) soll nach dem Muster der kubeadm-PKI aufgebaut sein. Argus zeigt es dir – es enthält Verwechslungen zwischen Vertrauensankern, Zertifikaten und Schlüsseln.',
      task: {
        id: 'b11-s2', kind: 'yaml', bossOnly: true, concepts: ['kt.flags', 'kt.ca', 'kt.roles'],
        prompt: 'Finde die **drei** Fehler in den TLS-Flags.',
        code: TLS_YAML,
        bugs: [
          { line: 10, why: '`--client-ca-file` ist der Vertrauensanker für **Clientzertifikate** und muss auf die **Cluster-CA** `ca.crt` zeigen, nicht auf das Serverzertifikat.', fixes: ['    - --client-ca-file=/etc/kubernetes/pki/apiserver.crt', '    - --client-ca-file=/etc/kubernetes/pki/ca.crt', '    - --client-ca-file=/etc/kubernetes/pki/ca.key'], fix: 1 },
          { line: 15, why: 'Das Clientzertifikat `apiserver-etcd-client.crt` braucht den **passenden** Schlüssel `apiserver-etcd-client.key` – `etcd/server.key` gehört zum etcd-Serverzertifikat.', fixes: ['    - --etcd-keyfile=/etc/kubernetes/pki/etcd/server.key', '    - --etcd-keyfile=/etc/kubernetes/pki/apiserver-etcd-client.key', '    - --etcd-keyfile=/etc/kubernetes/pki/etcd/ca.key'], fix: 1 },
          { line: 17, why: '`--kubelet-client-key` erwartet den **privaten Schlüssel** (`.key`), hier steht das Zertifikat.', fixes: ['    - --kubelet-client-key=/etc/kubernetes/pki/apiserver-kubelet-client.crt', '    - --kubelet-client-key=/etc/kubernetes/pki/apiserver-kubelet-client.key', '    - --kubelet-client-key=/etc/kubernetes/pki/ca.key'], fix: 1 },
        ],
        hint: 'Ein Vertrauensanker ist eine CA; cert und key bilden immer ein Paar derselben Komponente.',
        explain: 'Pro Verbindung: **CA der Gegenseite** als Vertrauensanker, **eigenes Zertifikat + zugehöriger Schlüssel** als Identität. Vertauschte oder fremde Dateien führen zu „key does not match“ oder „unknown authority“.',
      },
    },
    {
      title: 'Phase 3 · Der fremde Name',
      story: 'Ein Entwickler ruft den API-Server von außen auf (`https://203.0.113.10:6443`) und bekommt einen Zertifikatsfehler. Er will `--insecure-skip-tls-verify` einbauen.',
      task: {
        id: 'b11-s3', kind: 'diagnose', bossOnly: true, concepts: ['pki.cert', 'kt.inv', 'sp.codes'],
        prompt: 'Finde die Ursache und die richtige Behebung.',
        scenario: 'kubeadm-Cluster, API-Server-Zertifikat von der Cluster-CA signiert. Der Zugriff über die Node-IP funktioniert, über die öffentliche IP nicht.',
        needClues: 2,
        commands: [
          { label: 'kubectl get nodes', re: '^kubectl get nodes$', out: 'Unable to connect to the server: tls: failed to verify certificate: x509: certificate is valid for 10.96.0.1, 192.168.49.2, not 203.0.113.10', clue: true },
          { label: 'openssl x509 -in /etc/kubernetes/pki/apiserver.crt -noout -ext subjectAltName', re: '^openssl x509 -in /etc/kubernetes/pki/apiserver\\.crt -noout -ext subjectAltName$', out: 'X509v3 Subject Alternative Name:\n    DNS:controlplane, DNS:kubernetes, DNS:kubernetes.default, DNS:kubernetes.default.svc, DNS:kubernetes.default.svc.cluster.local, IP Address:10.96.0.1, IP Address:192.168.49.2', clue: true },
          { label: 'openssl verify -CAfile /etc/kubernetes/pki/ca.crt /etc/kubernetes/pki/apiserver.crt', re: '^openssl verify -CAfile /etc/kubernetes/pki/ca\\.crt /etc/kubernetes/pki/apiserver\\.crt$', out: '/etc/kubernetes/pki/apiserver.crt: OK' },
          { label: 'systemctl status kubelet', re: '^systemctl status kubelet$', out: 'Active: active (running)' },
        ],
        question: 'Was ist richtig?',
        options: [
          { text: 'Die Kette ist in Ordnung, aber die öffentliche IP fehlt im SAN. Zertifikat mit zusätzlichem SAN neu ausstellen (z. B. `kubeadm init phase certs apiserver --apiserver-cert-extra-sans`) statt die Prüfung abzuschalten.', why: '' },
          { text: '`--insecure-skip-tls-verify` ist die empfohlene Lösung.', why: 'Das schaltet die Identitätsprüfung ab – ein Angreifer könnte sich als API-Server ausgeben.' },
          { text: 'Die Cluster-CA ist abgelaufen.', why: '`openssl verify` ist OK, der Fehler nennt eine Namens-, keine Zeitprüfung.' },
          { text: 'Das kubelet muss neu gestartet werden.', why: 'Das kubelet ist nicht beteiligt; es ist ein TLS-Namensproblem.' },
        ],
        correct: 0,
        hint: 'Kette OK, Name nicht: Wo stehen die Namen im Zertifikat?',
        explain: 'Der Client prüft den **Namen im SAN**. Fehlt die Adresse, muss das Serverzertifikat neu ausgestellt werden (und der API-Server neu starten). Die Prüfung abzuschalten beseitigt das Symptom und die Sicherheit.',
      },
    },
    {
      title: 'Phase 4 · Das falsche Siegel',
      story: 'Ein Angreifer baut sich eine eigene CA, stellt damit ein Zertifikat mit `O=system:masters, CN=admin` aus und ruft den API-Server auf. Der API-Server vertraut nur der Cluster-CA (`--client-ca-file`).',
      task: {
        id: 'b11-s4', kind: 'choice', bossOnly: true, concepts: ['sp.who', 'sp.gate', 'pki.mtls', 'kt.id'],
        prompt: 'Was passiert mit der Anfrage?',
        options: [
          { text: 'Schon der TLS-Handshake scheitert (`unknown ca`): Die Signatur stammt nicht von der Client-CA des API-Servers – Authentifizierung und RBAC werden nie erreicht.', why: '' },
          { text: 'Die Anfrage kommt durch, weil `system:masters` alle Rechte hat.', why: 'Die Gruppe wirkt erst, wenn das Zertifikat als echt anerkannt wurde.' },
          { text: 'Der Server antwortet 403, weil der Benutzer keine RoleBinding hat.', why: '403 setzt eine erfolgreiche Authentifizierung voraus.' },
          { text: 'Die Anfrage wird anonym (`system:anonymous`) weiterbehandelt.', why: 'Ein Zertifikat, das nicht verifiziert werden kann, führt zum TLS-Fehler, nicht zu anonymem Zugriff.' },
        ],
        correct: 0,
        hint: 'Wer prüft das Clientzertifikat – und womit?',
        explain: 'Der API-Server prüft Clientzertifikate gegen `--client-ca-file`. Identität (CN/O) wird erst **nach** erfolgreicher Prüfung gelesen. Darum ist der **CA-Schlüssel** das wertvollste Geheimnis des Clusters: Wer ihn hat, kann `system:masters` ausstellen.',
      },
    },
    {
      title: 'Phase 5 · Eine Identität ausstellen',
      story: 'Argus verlangt Handwerk: Der CI-Bot soll sich per Zertifikat anmelden. Die Identität muss von der Cluster-CA stammen, RBAC muss sie kennen – und die Fälschung des Angreifers muss draußen bleiben.',
      task: {
        id: 'b11-s5', kind: 'lab', bossOnly: true, concepts: ['pki.keys', 'pki.ca', 'pki.cert', 'kt.id', 'auth.link'],
        prompt: 'Auf der Control Plane: Erzeuge `/root/ci.key`, eine CSR (`/O=ci/CN=ci-bot`) und lass die Cluster-CA (`/etc/kubernetes/pki/ca.crt`, `ca.key`) daraus `/root/ci.crt` ausstellen. Wende `rbac.yml` an (Role/RoleBinding für den Benutzer `ci-bot`). Rufe mit `curl -k --cert … --key …` die Pods in default ab. Probiere danach die Fälschung: `/root/evil.crt` (selbst ausgestellt mit `/root/evil.key`, gleicher CN) – sie darf nicht akzeptiert werden.',
        seed: { nodes: CP, deployments: [{ name: 'web', image: 'nginx', replicas: 2 }], files: { 'rbac.yml': { text: RBAC('ci-bot'), kind: 'Object' } } },
        goals: [
          { text: '`ci.crt`: CN `ci-bot`, O `ci`, von der Cluster-CA signiert', goal: { t: 'pki', path: '/root/ci.crt', kind: 'cert', cn: 'ci-bot', org: 'ci', verifies: '/etc/kubernetes/pki/ca.crt' } },
          { text: '`ci-bot` darf Pods in default lesen', goal: { t: 'can', user: 'ci-bot', verb: 'list', resource: 'pods', ns: 'default' } },
          { text: 'Du hast den API-Server mit dem Zertifikat abgefragt', goal: { t: 'ran', re: '^curl .*--cert /root/ci\\.crt .*--key /root/ci\\.key' } },
          { text: 'Du hast die Fälschung ausprobiert', goal: { t: 'ran', re: '^curl .*--cert /root/evil\\.crt' } },
          { text: 'Die Fälschung ist selbstsigniert und kein Cluster-Zertifikat', goal: { t: 'pki', path: '/root/evil.crt', kind: 'cert', self: true } },
        ],
        solution: ['kubectl apply -f rbac.yml', 'ssh controlplane', 'openssl genrsa -out /root/ci.key 2048', 'openssl req -new -key /root/ci.key -out /root/ci.csr -subj "/O=ci/CN=ci-bot"', 'openssl x509 -req -in /root/ci.csr -CA /etc/kubernetes/pki/ca.crt -CAkey /etc/kubernetes/pki/ca.key -CAcreateserial -out /root/ci.crt -days 30', 'curl -s -k --cert /root/ci.crt --key /root/ci.key https://localhost:6443/api/v1/namespaces/default/pods', 'openssl genrsa -out /root/evil.key 2048', 'openssl req -x509 -new -key /root/evil.key -out /root/evil.crt -subj "/O=ci/CN=ci-bot"', 'curl -s -k --cert /root/evil.crt --key /root/evil.key https://localhost:6443/api/v1/namespaces/default/pods'],
        hint: 'Die CA-Dateien liegen auf der Control Plane (`ssh controlplane`). Der Benutzername ist der CN; erst die RoleBinding gibt Rechte. Das gefälschte Zertifikat bekommt dieselben Namen, aber einen eigenen Schlüssel.',
        explain: 'Zertifikat = Identität (CN/O) + Unterschrift der CA. RBAC vergibt die Rechte an den Namen. Die Fälschung trägt denselben Namen, aber nicht die Unterschrift der Client-CA – sie scheitert im TLS-Handshake („unknown ca“).',
      },
    },
  ],
  victory: 'Argus senkt seine hundert Augen. Du hast einen stummen API-Server in zwei Schritten gerettet, falsche Schlüssel und fremde Namen entlarvt, eine gefälschte Identität abgewiesen und eine echte ausgestellt. Der Zertifikats-Tresor steht dir offen.',
  reward: { xp: 1000, credits: 320, item: 'Tresor-Schlüsselbund' },
}
