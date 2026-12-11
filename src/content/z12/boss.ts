import type { Boss } from '../../core/types'
import { apiManifest } from '../../core/auth'
import { toPem } from '../../core/pki'

const P = '/etc/kubernetes/pki'
const CPN = [{ name: 'controlplane', role: 'control-plane' as const }, { name: 'node01' }]
const RESTART = ['mv /etc/kubernetes/manifests/kube-apiserver.yaml /tmp/', 'mv /tmp/kube-apiserver.yaml /etc/kubernetes/manifests/']
const csrPem = (cn: string, o: string, id: string) => toPem({ t: 'csr', subject: [['CN', cn], ['O', o]], keyId: id, bits: 2048, san: [] })
const CSRY = (name: string, file: string) => `apiVersion: certificates.k8s.io/v1\nkind: CertificateSigningRequest\nmetadata:\n  name: ${name}\nspec:\n  signerName: kubernetes.io/kube-apiserver-client\n  usages:\n  - client auth\n  request: $(cat ${file} | base64 | tr -d '\\n')\n`
const TOK = apiManifest({ flags: ['--token-auth-file=/opt/auth/tokens.csv'], mounts: [{ name: 'auth', mountPath: '/opt/auth', hostPath: '/opt/auth' }] })
const KC_YAML = 'apiVersion: v1\nkind: Config\nclusters:\n- name: staging\n  cluster:\n    server: https://192.168.49.2:6443\n    insecure-skip-tls-verify: true\ncontexts:\n- name: ops@staging\n  context:\n    cluster: staging\n    user: ops\ncurrent-context: ops@staging\nusers:\n- name: ops\n  user:\n    client-certificate: ops.crt\n    client-key: ops.crt'

export const boss12: Boss = {
  zoneId: 'z12',
  name: 'SIEGELMEISTER KRONOS',
  tagline: 'Jedes Siegel hat ein Ablaufdatum – und jede Unterschrift einen Preis.',
  intro: 'In der Cert-Schmiede wacht **Kronos**, der Meister der Siegel. Er prüft, ob du **Zeit** (Ablauf), **Namen** (SANs), **Vertrauen** (CA) und **Entscheidungen** (genehmigen oder ablehnen) zusammenbringst – und ob du Sally am Ende eine **kubeconfig** in die Hand gibst, mit der sie sich wirklich anmelden kann.',
  stages: [
    {
      title: 'Phase 1 · Die Uhr ist abgelaufen',
      story: 'Der Cluster antwortet nicht mehr, kubectl meldet einen Zertifikatsfehler. Kronos will sehen, dass du nicht raten musst: erst messen, dann erneuern – und dabei die Komponenten wirklich neu starten.',
      task: {
        id: 'b12-s1', kind: 'lab', bossOnly: true, concepts: ['ch.inventory', 'ch.checks', 'ch.renew', 'ch.logs'],
        prompt: 'Lies mit `kubectl get nodes` den Fehler. Prüfe auf der Control Plane (`ssh controlplane`) mit `kubeadm certs check-expiration`, welche Zertifikate abgelaufen sind. Erneuere **alle**, starte den API-Server neu (Manifest heraus- und zurücklegen), `exit` und `sleep 60`. Der Cluster muss wieder antworten.',
        seed: { nodes: CPN, deployments: [{ name: 'web', image: 'nginx', replicas: 2 }], pki: { days: { apiserver: 30, 'etcd-peer': 20 } } },
        goals: [
          { text: 'Du hast die Ablaufdaten geprüft', goal: { t: 'ran', re: '^kubeadm certs check-expiration' } },
          { text: '`apiserver.crt` ist wieder gültig', goal: { t: 'pki', path: `${P}/apiserver.crt`, kind: 'cert', valid: true } },
          { text: 'Der API-Server präsentiert ein vertrauenswürdiges Zertifikat', goal: { t: 'tls', ok: true } },
          { text: 'Der API-Server läuft', goal: { t: 'apiup', up: true } },
        ],
        solution: ['kubectl get nodes', 'ssh controlplane', 'kubeadm certs check-expiration', 'kubeadm certs renew all', ...RESTART, 'exit', 'sleep 60', 'kubectl get nodes'],
        hint: '`<invalid>` = abgelaufen. `renew` allein reicht nicht: Der laufende API-Server nutzt weiter das alte Zertifikat, bis er neu startet.',
        explain: 'Messen (`check-expiration`), erneuern (`certs renew`), **neu starten**. Erst dann gilt das neue Zertifikat.',
      },
    },
    {
      title: 'Phase 2 · Zwei Anfragen, ein Siegel',
      story: 'Kronos legt dir zwei Bitten vor: Der Ops-Bot `ops` braucht ein Clientzertifikat. Eine zweite Anfrage von `mallory` fordert die Gruppe `system:masters`. Du hast **nie** den CA-Schlüssel in der Hand: Lege die Anfragen an, prüfe sie – und entscheide.',
      task: {
        id: 'b12-s2', kind: 'lab', bossOnly: true, concepts: ['ca.manual', 'ca.api', 'ca.flow', 'ca.signer', 'ca.review'],
        prompt: 'Lege `ops-csr.yaml` und `mallory-csr.yaml` an, sieh dir **beide** mit `kubectl describe csr` an, genehmige nur die harmlose, lehne die andere ab. Extrahiere das Zertifikat von `ops` nach `ops.crt` (`kubectl get csr ops -o jsonpath=… | base64 -d > ops.crt`).',
        seed: { nodes: CPN, files: { 'ops.csr': { text: csrPem('ops', 'ops', 'k-ops'), kind: 'Object' }, 'mallory.csr': { text: csrPem('mallory', 'system:masters', 'k-mal'), kind: 'Object' }, 'ops-csr.yaml': { text: CSRY('ops', 'ops.csr'), kind: 'Object' }, 'mallory-csr.yaml': { text: CSRY('mallory', 'mallory.csr'), kind: 'Object' } } },
        goals: [
          { text: 'Beide Anfragen angesehen', goal: { t: 'ran', re: '^kubectl describe csr mallory' } },
          { text: '`ops` genehmigt und ausgestellt', goal: { t: 'csr', name: 'ops', state: 'Approved', issued: true } },
          { text: '`mallory` abgelehnt', goal: { t: 'csr', name: 'mallory', state: 'Denied', issued: false } },
          { text: '`ops.crt`: CN ops, von der Cluster-CA', goal: { t: 'pki', path: 'ops.crt', kind: 'cert', cn: 'ops', org: 'ops', verifies: `${P}/ca.crt` } },
        ],
        solution: ['kubectl apply -f ops-csr.yaml', 'kubectl apply -f mallory-csr.yaml', 'kubectl get csr', 'kubectl describe csr ops', 'kubectl describe csr mallory', 'kubectl certificate approve ops', 'kubectl certificate deny mallory', "kubectl get csr ops -o jsonpath='{.status.certificate}' | base64 -d > ops.crt"],
        hint: 'Das Subject steht in `describe` (Organization). Wer `system:masters` verlangt, will Admin werden.',
        explain: 'Die API trennt Antrag, Entscheidung und Signatur. Die Entscheidung („approve/deny“) ist die Sicherheitsverantwortung des Admins; der Controller-Manager signiert mit dem CA-Schlüssel, den du nie berührst.',
      },
    },
    {
      title: 'Phase 3 · Das Zertifikat ohne Namen',
      story: 'Ein Kollege hat per Hand ein Serverzertifikat für den API-Server signiert und ist stolz darauf: `openssl x509 -req -in apiserver.csr -CA ca.crt -CAkey ca.key -CAcreateserial -out apiserver.crt -days 1000`. Die CSR enthielt SANs – trotzdem lehnen die Clients das Zertifikat ab.',
      task: {
        id: 'b12-s3', kind: 'choice', bossOnly: true, concepts: ['cc.server', 'cc.flags', 'cc.chain'],
        prompt: 'Was ist die wahrscheinlichste Ursache?',
        options: [
          { text: 'Beim Signieren wurden die Erweiterungen nicht übernommen (`-extfile … -extensions …` bzw. `-copy_extensions copy` fehlt): Das Zertifikat trägt keine SANs. Neu signieren und den API-Server neu starten.', why: '' },
          { text: 'Die `-days`-Angabe ist zu groß; über 365 Tage lehnt kubectl ab.', why: 'Die Laufzeit hat kein solches Limit; es geht um Namen, nicht um Zeit.' },
          { text: '`-CAcreateserial` darf nicht angegeben werden.', why: 'Es ist nötig, wenn noch keine `ca.srl` existiert; es beeinflusst die Namen nicht.' },
          { text: 'Die CSR ist fehlerhaft, weil sie SANs enthält.', why: 'SANs in der CSR sind erwünscht – openssl übernimmt sie aber **nicht** automatisch ins Zertifikat.' },
        ],
        correct: 0,
        hint: 'Was kopiert `openssl x509 -req` aus der CSR in das Zertifikat – und was nicht?',
        explain: 'Das Signieren übernimmt Erweiterungen wie `subjectAltName` nur, wenn man sie angibt. Ohne SANs fallen Go-Clients durch (kein CN-Fallback). `openssl verify` ist hier nachsichtiger und zeigt „OK“ – ein Grund, mit dem echten Client zu testen.',
      },
    },
    {
      title: 'Phase 4 · Zugriff verweigert',
      story: 'Sally hat ihr Zertifikat und ihre kubeconfig. Der erste Befehl scheitert mit einer Fehlermeldung. Kronos fragt: Welche Ebene ist es – **Verbindung**, **Identität** oder **Rechte**?',
      task: {
        id: 'b12-s4', kind: 'diagnose', bossOnly: true, concepts: ['kc.debug', 'kc.model', 'ca.flow'],
        prompt: 'Finde die Ursache.',
        scenario: 'Sally nutzt `sally.conf` mit ihrem frisch ausgestellten Zertifikat (CN=sally, O=dev) und ihrem Schlüssel; die TLS-Prüfung gegen die Cluster-CA gelingt.',
        needClues: 2,
        commands: [
          { label: 'kubectl get pods --kubeconfig=sally.conf', re: '^kubectl get pods --kubeconfig=sally\\.conf$', out: 'Error from server (Forbidden): pods is forbidden: User "sally" cannot list resource "pods" in API group "" in the namespace "default"', clue: true },
          { label: 'kubectl config view --kubeconfig=sally.conf --minify', re: '^kubectl config view --kubeconfig=sally\\.conf --minify$', out: 'clusters:\n- cluster:\n    certificate-authority-data: DATA+OMITTED\n    server: https://192.168.49.2:6443\n  name: prod\n…\nusers:\n- name: sally\n  user:\n    client-certificate-data: DATA+OMITTED\n    client-key-data: REDACTED', clue: true },
          { label: 'kubectl get csr sally', re: '^kubectl get csr sally$', out: 'NAME    AGE   SIGNERNAME                            REQUESTOR          CONDITION\nsally   2d    kubernetes.io/kube-apiserver-client   kubernetes-admin   Approved,Issued' },
          { label: 'kubectl get nodes', re: '^kubectl get nodes$', out: 'alle Nodes Ready' },
        ],
        question: 'Was fehlt?',
        options: [
          { text: 'Rechte: Die Identität `sally` wird erkannt, aber es gibt keine Role/RoleBinding (RBAC). Eine Rolle anlegen und an `sally` binden.', why: '' },
          { text: 'Ein neues Zertifikat: das alte ist ungültig.', why: 'Sonst würde schon die TLS-/Auth-Phase scheitern. Die Meldung nennt Sally beim Namen.' },
          { text: 'Die kubeconfig hat die falsche Server-Adresse.', why: 'Dann käme ein Verbindungsfehler, keine `Forbidden`-Antwort vom API-Server.' },
          { text: 'Die CA im Cluster-Eintrag fehlt.', why: 'Dann scheiterte die TLS-Prüfung – die Antwort „Forbidden“ kommt vom API-Server.' },
        ],
        correct: 0,
        hint: '„Forbidden“ kommt vom API-Server – er kennt dich schon.',
        explain: 'Verbindung (TLS) → Identität (Zertifikat/Token) → Rechte (RBAC). Ein `Forbidden` mit deinem Namen bedeutet: Die ersten beiden Stufen sind geschafft; es fehlt die Autorisierung (Sektor 13).',
      },
    },
    {
      title: 'Phase 5 · Die schiefe kubeconfig',
      story: 'Kronos zeigt dir die kubeconfig des Ops-Bots – sie sieht plausibel aus, enthält aber Fehler, die erst im Betrieb auffallen.',
      task: {
        id: 'b12-s5', kind: 'yaml', bossOnly: true, concepts: ['kc.model', 'kc.paths', 'cc.use'],
        prompt: 'Finde die **drei** Probleme.',
        code: KC_YAML,
        bugs: [
          { line: 7, why: '`insecure-skip-tls-verify: true` schaltet die Prüfung des Serverzertifikats ab – jeder könnte sich als API-Server ausgeben. Stattdessen die Cluster-CA (`certificate-authority` oder `certificate-authority-data`) eintragen.', fixes: ['    insecure-skip-tls-verify: true', '    certificate-authority: /etc/kubernetes/pki/ca.crt', '    insecure-skip-tls-verify: false'], fix: 1 },
          { line: 17, why: 'Relative Pfade hängen vom Ort der Datei ab – absolute Pfade verwenden.', fixes: ['    client-certificate: ops.crt', '    client-certificate: /root/ops.crt', '    client-certificate: ops'], fix: 1 },
          { line: 18, why: 'Der Schlüssel zeigt auf die Zertifikatsdatei: `client-key` braucht den **privaten Schlüssel** (`ops.key`).', fixes: ['    client-key: ops.crt', '    client-key: ops.key', '    client-key: ops.csr'], fix: 1 },
        ],
        hint: 'Wem vertraut der Client? Welche Datei ist ein Schlüssel?',
        explain: 'Cluster: Adresse + CA. User: Zertifikat + **passender** Schlüssel. Ein vertauschter Pfad scheitert erst bei der Anmeldung („private key does not match public key“), ein fehlender CA-Eintrag erst beim ersten TLS-Handshake.',
      },
    },
    {
      title: 'Phase 6 · Der Schlüsselbund',
      story: 'Zum Abschluss: Der Entwickler `devuser` meldet sich per Token `tok-dev` an. Baue ihm die Datei `dev.conf` – und beweise vorher, dass die Zertifikate des Clusters in Ordnung sind.',
      task: {
        id: 'b12-s6', kind: 'lab', bossOnly: true, concepts: ['kc.build', 'kc.ctx', 'kc.paths', 'ch.fields'],
        prompt: 'Prüfe auf der Control Plane mit `kubeadm certs check-expiration` den Gesamtzustand (`exit` danach). Baue dann `dev.conf` mit `--kubeconfig=dev.conf`: Cluster `kubernetes` (`https://192.168.49.2:6443`, CA `/etc/kubernetes/pki/ca.crt` eingebettet), Benutzer `devuser` (Token), Kontext `dev@kubernetes` mit Namespace `dev`, aktiviere ihn und verbinde dich damit.',
        seed: { nodes: [{ name: 'controlplane', role: 'control-plane', manifests: { 'kube-apiserver.yaml': TOK } }, { name: 'node01' }], namespaces: ['dev'], files: { '/opt/auth/tokens.csv': { text: 'tok-dev,devuser,u100,dev\n', kind: 'Object' } } },
        goals: [
          { text: 'Zertifikate geprüft', goal: { t: 'ran', re: '^kubeadm certs check-expiration' } },
          { text: 'Cluster mit eingebetteter CA', goal: { t: 'kc', path: 'dev.conf', cluster: { name: 'kubernetes', server: 'https://192.168.49.2:6443', ca: true } } },
          { text: 'Kontext `dev@kubernetes` (Namespace dev) ist aktuell', goal: { t: 'kc', path: 'dev.conf', current: 'dev@kubernetes', context: { name: 'dev@kubernetes', cluster: 'kubernetes', user: 'devuser', namespace: 'dev' } } },
          { text: 'kubectl meldet sich als `devuser` an', goal: { t: 'whoami', user: 'devuser', path: 'dev.conf' } },
        ],
        solution: ['ssh controlplane', 'kubeadm certs check-expiration', 'exit',
          'kubectl config set-cluster kubernetes --server=https://192.168.49.2:6443 --certificate-authority=/etc/kubernetes/pki/ca.crt --embed-certs=true --kubeconfig=dev.conf',
          'kubectl config set-credentials devuser --token=tok-dev --kubeconfig=dev.conf',
          'kubectl config set-context dev@kubernetes --cluster=kubernetes --user=devuser --namespace=dev --kubeconfig=dev.conf',
          'kubectl config use-context dev@kubernetes --kubeconfig=dev.conf', 'kubectl get pods --kubeconfig=dev.conf'],
        hint: 'set-cluster → set-credentials → set-context → use-context, jeweils mit `--kubeconfig=dev.conf`.',
        explain: 'Eine kubeconfig sagt kubectl: wohin (Cluster + CA), wer (Token/Zertifikat), welche Kombination (Kontext). Dass `get pods` danach mit 403 antwortet, ist korrekt – Rechte kommen aus RBAC (Sektor 13).',
      },
    },
  ],
  victory: 'Kronos legt die Sanduhr beiseite. Du hast abgelaufene Siegel erneuert und die Prozesse neu gestartet, eine Anfrage genehmigt und eine abgelehnt, fehlende Namen erkannt und eine kubeconfig gebaut, mit der man sich wirklich anmeldet. Der Weg ist offen: In der Zugriffs-Zitadelle entscheidet RBAC, was ein Name darf.',
  reward: { xp: 1100, credits: 340, item: 'Siegelring des Kronos' },
}
