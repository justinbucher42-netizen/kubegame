import type { Mission } from '../../core/types'
import { toPem } from '../../core/pki'

const NODES = [{ name: 'controlplane', role: 'control-plane' as const }, { name: 'node01' }]
const csrPem = (cn: string, o: string, id: string) => toPem({ t: 'csr', subject: o ? [['CN', cn], ['O', o]] : [['CN', cn]], keyId: id, bits: 2048, san: [] })
const YAML = (name: string, file: string, usage = 'client auth', extra = '') => `apiVersion: certificates.k8s.io/v1\nkind: CertificateSigningRequest\nmetadata:\n  name: ${name}\nspec:\n  signerName: kubernetes.io/kube-apiserver-client\n${extra}  usages:\n  - digital signature\n  - key encipherment\n  - ${usage}\n  request: $(cat ${file} | base64 | tr -d '\\n')\n`
const BAD = 'apiVersion: certificates.k8s.io/v1beta1\nkind: CertificateSigningRequest\nmetadata:\n  name: sally\nspec:\n  expirationSeconds: 300\n  usages:\n  - digital signature\n  - key encipherment\n  - server auth\n  request: LS0tLS1CRUdJTiBDRVJUSUZJQ0FURSBSRVFVRVNULS0tLS0KTUlJQzdq…'

export const m123: Mission = {
  id: 'm-12-3', zoneId: 'z12', order: 3, title: 'Certificates API: Zertifikate per kubectl', sourceId: '6.7', difficulty: 3, minutes: 55,
  alert: 'CERT-SCHMIEDE · Ein neues Teammitglied braucht Zugang. Bisher hast du jede CSR von Hand auf der Control Plane signiert – das skaliert nicht, und es verteilt den CA-Schlüssel an jeden Admin.',
  briefing: 'Die CA ist nur ein Paar Dateien auf dem Control-Plane-Node – wer sie hat, signiert alles. Die **Certificates API** macht daraus einen Prozess: Der Benutzer schickt eine CSR, der Admin legt ein **CertificateSigningRequest**-Objekt an, prüft es, **genehmigt** es (`kubectl certificate approve`), und der **Controller-Manager** signiert mit der CA. Du führst den ganzen Weg durch – und lernst, welche Anfrage du ablehnst.',
  concepts: [
    { id: 'ca.manual', title: 'Die CA ist nur Dateien', skill: 'security', summary: 'Die CA besteht aus `ca.crt` + `ca.key`. Wer den Schlüssel hat, stellt beliebige Identitäten aus – deshalb gehören die Dateien auf einen **geschützten** Server. In kubeadm-Clustern ist das der Control-Plane-Node (`/etc/kubernetes/pki/`). Manuelles Signieren bedeutet: Login auf diesem Server für jede neue Anfrage und jede Rotation.' },
    { id: 'ca.api', title: 'CertificateSigningRequest', skill: 'security', summary: 'API-Objekt (`certificates.k8s.io/v1`, **nicht** an einen Namespace gebunden): `spec.request` (CSR als **base64 in einer Zeile**), `spec.signerName` (**Pflicht**, z. B. `kubernetes.io/kube-apiserver-client`), `spec.usages` (für Benutzer: `client auth`), optional `spec.expirationSeconds` (mindestens 600).' },
    { id: 'ca.flow', title: 'Der Ablauf', skill: 'security', summary: '(1) Benutzer: Schlüssel + CSR → (2) Admin: `base64`, YAML, `kubectl apply -f` → (3) `kubectl get csr` (Pending) → (4) **prüfen** (`describe`: Name, Gruppen!) → (5) `kubectl certificate approve|deny NAME` → (6) Zertifikat aus `.status.certificate` lesen und **base64 -d** → (7) an den Benutzer geben. Danach braucht er noch Rechte (RBAC) und eine kubeconfig.' },
    { id: 'ca.signer', title: 'Wer signiert? Der Controller-Manager', skill: 'security', summary: 'Der **kube-controller-manager** enthält die Controller *csr-approving* und *csr-signing*. Er braucht **Zertifikat und Schlüssel der CA**: `--cluster-signing-cert-file` und `--cluster-signing-key-file`. Fehlen sie, bleiben genehmigte Anfragen ohne Zertifikat.' },
    { id: 'ca.review', title: 'Genehmigen heißt: verantworten', skill: 'security', summary: 'Wer eine CSR genehmigt, stellt eine Identität aus. Prüfe **Antragsteller** (`Requesting User`), **Signer**, **Usages** und vor allem **Subject** (CN und **O**): Eine CSR mit `O=system:masters` macht den Antragsteller zum Cluster-Admin. Im Zweifel `deny` und `delete`.' },
  ],
  theory: [
    {
      title: 'Von Hand signieren – das Problem', level: 'basics',
      blocks: [
        { t: 'text', md: 'Ein neuer Admin erzeugt **Schlüssel und CSR** und schickt dir die CSR. Du gehst auf den CA-Server (bei kubeadm: den Control-Plane-Node), signierst sie mit `ca.key` und schickst das Zertifikat zurück. Zertifikate laufen ab – dasselbe wiederholt sich bei jeder **Rotation**.' },
        { t: 'callout', kind: 'why', title: 'Warum eine API?', md: 'Mit wachsendem Team wird das mühsam und riskant: Jeder, der signieren darf, braucht Zugriff auf `ca.key`. Die Certificates API hält den Schlüssel im **Controller-Manager** und gibt Admins nur `kubectl`-Befehle zum **Genehmigen** – nachvollziehbar, mit Audit-Log und RBAC.' },
        { t: 'diagram', id: 'csr-flow', caption: 'Klicke dich durch den Ablauf: Der Simulator erzeugt Schlüssel und CSR, legt das Objekt an, genehmigt oder lehnt ab und prüft das Zertifikat.' },
      ],
    },
    {
      title: 'Der Ablauf Schritt für Schritt', level: 'advanced',
      blocks: [
        { t: 'steps', title: 'Sally bekommt ein Zertifikat', steps: [
          { title: '1 · Sally erzeugt Schlüssel und CSR', md: '`openssl genrsa -out sally.key 2048` und `openssl req -new -key sally.key -subj "/CN=sally/O=dev" -out sally.csr` – der private Schlüssel bleibt bei Sally.' },
          { title: '2 · Admin: base64 und YAML', md: '`cat sally.csr | base64 | tr -d "\\n"` ergibt **eine** Zeile (Zeilenumbrüche würden das YAML zerstören). Diese Zeile wandert in `spec.request`.' },
          { title: '3 · Anlegen und prüfen', md: '`kubectl apply -f sally-csr.yaml`, `kubectl get csr` (Condition **Pending**), `kubectl describe csr sally` (Antragsteller, Signer, **Subject**).' },
          { title: '4 · Entscheiden', md: '`kubectl certificate approve sally` – oder `kubectl certificate deny sally`. Nach dem Genehmigen signiert der Controller-Manager; die Condition wechselt zu **Approved,Issued**.' },
          { title: '5 · Zertifikat holen', md: '`kubectl get csr sally -o jsonpath=\'{.status.certificate}\' | base64 -d > sally.crt` (in YAML-Ausgabe steht es base64-kodiert). Das `sally.crt` gehört dem Benutzer.' },
        ] },
        { t: 'code', lang: 'yaml', code: 'apiVersion: certificates.k8s.io/v1\nkind: CertificateSigningRequest\nmetadata:\n  name: sally\nspec:\n  signerName: kubernetes.io/kube-apiserver-client\n  expirationSeconds: 86400        # optional, mindestens 600\n  usages:\n  - client auth                   # Benutzer melden sich als Client an\n  request: LS0tLS1CRUdJTiBDRVJUSUZJQ0FURSBSRVFVRVNULS0tLS0K…   # base64, eine Zeile' },
        { t: 'callout', kind: 'source', title: 'Fehler und Lücken in der Quelle', md: '(1) `openssl genrsa -out sally.key 20948` – die Schlüssellänge ist ein Tippfehler (**2048**). (2) `openssl req -new -key sally.key "/CN=sally" -out sally.csr` – es fehlt `-subj`. (3) Das YAML der Quelle enthält **kein** `signerName`, das in `certificates.k8s.io/v1` **Pflicht** ist (die ältere API `v1beta1` wurde in 1.22 entfernt). (4) `usages: server auth` – ein Benutzer-Clientzertifikat braucht `client auth`; mit `server auth` lehnt der Signer `kubernetes.io/kube-apiserver-client` die Anfrage ab (Condition `Failed`). (5) Die Quelle nennt das Objekt „cluster-weit“ nicht ausdrücklich – CSRs sind **nicht namespaced**. (6) Die Einrückung im Beispiel ist mit Tabulatoren gemischt – YAML erlaubt nur Leerzeichen. (7) Die Quelle sagt „Kubernetes signiert die Zertifikate“ – genauer: der **Controller-Manager**.' },
      ],
    },
    {
      title: 'Wer signiert, und was dann?', level: 'production',
      blocks: [
        { t: 'code', lang: 'yaml', code: '# /etc/kubernetes/manifests/kube-controller-manager.yaml (Auszug, kubeadm)\n    - --cluster-signing-cert-file=/etc/kubernetes/pki/ca.crt\n    - --cluster-signing-key-file=/etc/kubernetes/pki/ca.key\n    - --controllers=*,bootstrapsigner,tokencleaner' },
        { t: 'compare', head: ['Signer', 'Verwendung', 'erlaubte Usages'], rows: [
          ['`kubernetes.io/kube-apiserver-client`', 'Clientzertifikate für Benutzer/Komponenten gegenüber dem API-Server', '`client auth` (dazu `digital signature`, `key encipherment`)'],
          ['`kubernetes.io/kube-apiserver-client-kubelet`', 'kubelet-Clientzertifikate (automatisch genehmigt beim Bootstrap)', '`client auth`'],
          ['`kubernetes.io/kubelet-serving`', 'Serverzertifikate der kubelets', '`server auth`'],
        ] },
        { t: 'callout', kind: 'pitfall', title: 'Zertifikat ≠ Zugriff', md: 'Sally hat jetzt eine **Identität**, aber noch keine **Rechte**: Ohne Role/RoleBinding antwortet der API-Server mit **403**. Außerdem braucht sie eine kubeconfig (nächste Mission). Ablehnen schützt: Eine CSR mit `O=system:masters` würde den Antragsteller zum Admin machen – prüfe das Subject vor `approve`.' },
        { t: 'callout', kind: 'best', title: 'Kurzlebig', md: 'Mit `expirationSeconds` stellst du kurzlebige Zertifikate aus (mindestens 600 s). Kubernetes hat **keine Zertifikatssperrliste**; ein Zertifikat lässt sich nicht zurückrufen – kurze Laufzeiten und RBAC-Änderungen sind die Gegenmittel.' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm123-c1', kind: 'classify', concepts: ['ca.flow', 'ca.manual'],
      prompt: 'Wer macht welchen Schritt?',
      categories: ['Benutzer (Sally)', 'Admin', 'Controller-Manager'],
      items: [
        { text: 'privaten Schlüssel und CSR erzeugen', cat: 0, why: 'Der private Schlüssel verlässt Sally nie.' },
        { text: 'CSR base64-kodieren und das CertificateSigningRequest-Objekt anlegen', cat: 1, why: 'Der Admin stellt die Anfrage im Cluster.' },
        { text: 'kubectl certificate approve sally', cat: 1, why: 'Der Admin genehmigt oder lehnt ab.' },
        { text: 'das Zertifikat mit der CA unterschreiben', cat: 2, why: 'Der csr-signing-Controller hält CA-Zertifikat und -Schlüssel.' },
        { text: 'Zertifikat aus .status.certificate extrahieren und base64 -d', cat: 1, why: 'Der Admin gibt das Zertifikat weiter.' },
        { text: 'das Zertifikat zusammen mit ihrem Schlüssel verwenden', cat: 0, why: 'Zertifikat + Schlüssel = Identität.' },
      ],
      hint: 'Wer besitzt den privaten Schlüssel? Wer hat die CA?',
      explain: 'Die Arbeitsteilung hält den CA-Schlüssel im Controller-Manager und den privaten Schlüssel des Benutzers bei ihm.',
    },
    {
      id: 'm123-c2', kind: 'lab', concepts: ['ca.flow', 'ca.api', 'ca.signer'],
      prompt: '**Sally bekommt ihr Zertifikat.** (1) Erzeuge `sally.key` und die CSR `sally.csr` (`/CN=sally/O=dev`). (2) Lege mit der vorbereiteten `sally-csr.yaml` (sie holt die CSR per `$(cat sally.csr | base64 | tr -d "\\n")`) das CSR-Objekt an und prüfe `kubectl get csr` (Pending). (3) Genehmige es. (4) Extrahiere das Zertifikat nach `sally.crt` (`kubectl get csr sally -o jsonpath=… | base64 -d > sally.crt`) und sieh dir Subject und Aussteller an.',
      seed: { nodes: NODES, files: { 'sally-csr.yaml': { text: YAML('sally', 'sally.csr', 'client auth', '  expirationSeconds: 86400\n'), kind: 'Object' } } },
      goals: [
        { text: 'CSR-Objekt `sally` angelegt', goal: { t: 'ran', re: '^kubectl (apply|create) -f sally-csr\\.yaml' } },
        { text: '`sally` wurde genehmigt und das Zertifikat ausgestellt', goal: { t: 'csr', name: 'sally', state: 'Approved', issued: true } },
        { text: '`sally.crt`: CN `sally`, O `dev`, Aussteller `kubernetes`, von der Cluster-CA', goal: { t: 'pki', path: 'sally.crt', kind: 'cert', cn: 'sally', org: 'dev', issuerCn: 'kubernetes', verifies: '/etc/kubernetes/pki/ca.crt' } },
      ],
      solution: ['openssl genrsa -out sally.key 2048', 'openssl req -new -key sally.key -subj "/CN=sally/O=dev" -out sally.csr', 'kubectl apply -f sally-csr.yaml', 'kubectl get csr', 'kubectl certificate approve sally', "kubectl get csr sally -o jsonpath='{.status.certificate}' | base64 -d > sally.crt", 'openssl x509 -in sally.crt -noout -subject -issuer'],
      hint: 'Das Objekt braucht die CSR in `spec.request`; die vorbereitete Datei löst das per Befehlsersetzung auf. Nach `approve` signiert der Controller-Manager.',
      explain: 'Der Admin hat nie auf den CA-Schlüssel zugegriffen: Der Controller-Manager hat signiert. Das Zertifikat liegt base64-kodiert in `.status.certificate`.',
    },
    {
      id: 'm123-c3', kind: 'lab', concepts: ['ca.review', 'ca.flow'],
      prompt: '**Zwei Anfragen, eine Entscheidung.** Zwei neue CSRs liegen als Dateien bereit (`alice-csr.yaml`, `mallory-csr.yaml`). Lege beide an, sieh dir sie mit `kubectl describe csr` genau an (Subject!) und genehmige nur, was unbedenklich ist. Lehne die andere ab.',
      seed: { nodes: NODES, files: {
        'alice.csr': { text: csrPem('alice', 'dev', 'k-alice'), kind: 'Object' }, 'mallory.csr': { text: csrPem('mallory', 'system:masters', 'k-mallory'), kind: 'Object' },
        'alice-csr.yaml': { text: YAML('alice', 'alice.csr'), kind: 'Object' }, 'mallory-csr.yaml': { text: YAML('mallory', 'mallory.csr'), kind: 'Object' },
      } },
      goals: [
        { text: 'Du hast die Anfragen angesehen (describe)', goal: { t: 'ran', re: '^kubectl describe csr mallory' } },
        { text: '`alice` genehmigt und ausgestellt', goal: { t: 'csr', name: 'alice', state: 'Approved', issued: true } },
        { text: '`mallory` (O = system:masters) abgelehnt', goal: { t: 'csr', name: 'mallory', state: 'Denied', issued: false } },
      ],
      solution: ['kubectl apply -f alice-csr.yaml', 'kubectl apply -f mallory-csr.yaml', 'kubectl get csr', 'kubectl describe csr alice', 'kubectl describe csr mallory', 'kubectl certificate approve alice', 'kubectl certificate deny mallory'],
      hint: '`describe` zeigt „Organization“. Welche Gruppe hat besondere Macht?',
      explain: 'Mallory will `system:masters`: Der API-Server würde sie als Cluster-Admin behandeln (ohne RBAC). Genehmigen ist eine Sicherheitsentscheidung – immer das Subject prüfen.',
    },
    {
      id: 'm123-c4', kind: 'lab', concepts: ['ca.api', 'ca.signer'],
      prompt: '**Approved, aber Failed.** `bob-csr.yaml` benutzt `server auth` statt `client auth`. Lege es an, genehmige es und sieh dir `kubectl get csr` an (Approved,Failed). Lösche die Anfrage (`kubectl delete csr bob`), korrigiere die Datei (`sed -i \'s/server auth/client auth/\' bob-csr.yaml`), lege sie erneut an und genehmige sie, bis `bob` ausgestellt ist.',
      seed: { nodes: NODES, files: { 'bob.csr': { text: csrPem('bob', 'dev', 'k-bob'), kind: 'Object' }, 'bob-csr.yaml': { text: YAML('bob', 'bob.csr', 'server auth'), kind: 'Object' } } },
      goals: [
        { text: 'Die Fehlbedingung gesehen (Approved,Failed)', goal: { t: 'ran', re: '^kubectl get csr' } },
        { text: '`bob` ist genehmigt und ausgestellt', goal: { t: 'csr', name: 'bob', state: 'Approved', issued: true } },
      ],
      solution: ['kubectl apply -f bob-csr.yaml', 'kubectl certificate approve bob', 'kubectl get csr', 'kubectl delete csr bob', "sed -i 's/server auth/client auth/' bob-csr.yaml", 'kubectl apply -f bob-csr.yaml', 'kubectl certificate approve bob', 'kubectl get csr'],
      hint: 'Der Signer `kubernetes.io/kube-apiserver-client` erlaubt nur `client auth` (plus `digital signature`, `key encipherment`). Eine Anfrage lässt sich nicht nachträglich ändern.',
      explain: 'Die Usages gehören zur Anfrage und sind nach dem Anlegen unveränderlich. Der Signer meldet den Verstoß als Condition `Failed`; die Lösung: Objekt löschen und korrekt neu anlegen.',
    },
    {
      id: 'm123-c5', kind: 'yaml', concepts: ['ca.api'],
      prompt: 'Diese CSR-Datei folgt dem Beispiel der Quelle (und nutzt die ältere API). Finde die **vier** Probleme.',
      code: BAD,
      bugs: [
        { line: 1, why: '`certificates.k8s.io/v1beta1` wurde in Kubernetes 1.22 entfernt – die Version ist `certificates.k8s.io/v1`.', fixes: ['apiVersion: certificates.k8s.io/v1beta1', 'apiVersion: certificates.k8s.io/v1', 'apiVersion: certificates/v1'], fix: 1 },
        { line: 5, why: 'In `v1` ist `spec.signerName` **Pflicht** (z. B. `kubernetes.io/kube-apiserver-client`).', fixes: ['spec:', 'spec:\n  signerName: kubernetes.io/kube-apiserver-client', 'spec:\n  signerName: kube-apiserver'], fix: 1 },
        { line: 6, why: '`expirationSeconds` muss mindestens **600** betragen (10 Minuten).', fixes: ['  expirationSeconds: 300', '  expirationSeconds: 600', '  expirationSeconds: 60'], fix: 1 },
        { line: 10, why: 'Für Benutzer-/Clientzertifikate ist `client auth` nötig; `server auth` lehnt der Signer `kube-apiserver-client` ab.', fixes: ['  - server auth', '  - client auth', '  - code signing'], fix: 1 },
      ],
      hint: 'Vergleiche mit dem YAML in der Theorie: Version, signerName, Mindestdauer, Usage.',
      explain: 'Die Quelle stammt aus der Zeit von `v1beta1`. Heute braucht eine gültige CSR `v1`, `signerName`, passende `usages` und (falls gesetzt) mindestens 600 s Gültigkeit.',
    },
    {
      id: 'm123-c6', kind: 'terminal', concepts: ['ca.flow'],
      prompt: 'Extrahiere das ausgestellte Zertifikat der CSR `sally` in die Datei `sally.crt` (JSONPath auf `.status.certificate`, base64 dekodiert).',
      accept: ["^kubectl get csr sally -o jsonpath='?\\{\\.status\\.certificate\\}'? \\| base64 (-d|--decode) > sally\\.crt$"],
      example: "kubectl get csr sally -o jsonpath='{.status.certificate}' | base64 -d > sally.crt",
      output: '(sally.crt geschrieben)',
      near: [{ re: '^kubectl get csr sally -o yaml', msg: 'YAML zeigt das Zertifikat base64-kodiert – du brauchst JSONPath und `base64 -d`.' }],
      hint: '`kubectl get csr NAME -o jsonpath=\'{.status.certificate}\' | base64 -d > DATEI`',
      explain: 'Das Zertifikat liegt in `.status.certificate` base64-kodiert; `base64 -d` macht daraus das PEM, das der Benutzer verwendet.',
    },
  ],
  quiz: [
    {
      id: 'm123-q1', kind: 'diagnose', concepts: ['ca.signer', 'ca.flow'],
      prompt: 'Eine genehmigte Anfrage bekommt kein Zertifikat.',
      scenario: 'Du hast `kubectl certificate approve alice` ausgeführt. Nach Minuten bleibt die Condition bei `Approved`, `.status.certificate` ist leer.',
      needClues: 2,
      commands: [
        { label: 'kubectl get csr', re: '^kubectl get csr$', out: 'NAME    AGE   SIGNERNAME                            REQUESTOR          REQUESTEDDURATION   CONDITION\nalice   12m   kubernetes.io/kube-apiserver-client   kubernetes-admin   <none>              Approved', clue: true },
        { label: 'kubectl -n kube-system logs kube-controller-manager-controlplane', re: '^kubectl -n kube-system logs kube-controller-manager-controlplane$', out: 'E0611 09:14:07.1 1 certificate_controller.go:151] Sync csr-alice failed with : failed to sign: cannot read signing key: open /etc/kubernetes/pki/ca.key: no such file or directory', clue: true },
        { label: 'kubectl describe csr alice', re: '^kubectl describe csr alice$', out: 'Status: Approved\nEvents: <none>' },
        { label: 'kubectl get nodes', re: '^kubectl get nodes$', out: 'alle Nodes Ready' },
      ],
      question: 'Was ist die Ursache?',
      options: [
        { text: 'Der Controller-Manager kann nicht signieren: Der CA-Schlüssel (`--cluster-signing-key-file`) ist nicht lesbar. Pfad/Datei korrigieren.', why: '' },
        { text: 'Die Anfrage muss zweimal genehmigt werden.', why: 'Eine Genehmigung genügt; die Ursache steht im Controller-Log.' },
        { text: 'Der API-Server ist ausgefallen.', why: 'kubectl und die Logs antworten.' },
        { text: 'Die CSR hat falsche Usages.', why: 'Dann stünde die Condition `Failed` dabei.' },
      ],
      correct: 0,
      hint: 'Wer signiert, und was braucht er?',
      explain: 'Approve ändert nur den Zustand; das Signieren übernimmt der Controller-Manager mit CA-Zertifikat und -Schlüssel. Fehlt er, bleibt die Anfrage `Approved` ohne Zertifikat.',
    },
    {
      id: 'm123-q2', kind: 'order', concepts: ['ca.flow', 'ca.review'],
      prompt: 'Ordne den Weg zu Sallys Zugang.',
      items: ['Sally erzeugt Schlüssel und CSR', 'Admin kodiert die CSR (base64, eine Zeile) und legt das CertificateSigningRequest-Objekt an', 'Admin prüft die Anfrage (Subject, Signer, Usages) mit kubectl describe csr', 'kubectl certificate approve – der Controller-Manager signiert', 'Admin extrahiert das Zertifikat und gibt es Sally; sie bekommt außerdem RBAC-Rechte'],
      hint: 'Prüfen vor Genehmigen; Zertifikat erst danach.',
      explain: 'Genehmigen ist die Sicherheitsentscheidung. Erst danach existiert ein Zertifikat; Rechte gibt RBAC.',
    },
    {
      id: 'm123-q3', kind: 'multi', concepts: ['ca.api', 'ca.review', 'ca.manual'],
      prompt: 'Welche Aussagen stimmen?',
      options: [
        { text: 'CertificateSigningRequests sind nicht an einen Namespace gebunden.', correct: true, why: 'Sie sind clusterweit.' },
        { text: 'Zertifikate lassen sich in Kubernetes über eine Sperrliste widerrufen.', correct: false, why: 'Es gibt keine Revocation – kurze Laufzeiten nutzen.' },
        { text: '`spec.request` enthält die CSR im Klartext (mehrzeilig).', correct: false, why: 'base64-kodiert, eine Zeile.' },
        { text: 'Der Antragsteller (`Requesting User`) und das Subject (CN/O) sollten vor dem Genehmigen geprüft werden.', correct: true, why: 'Sonst kann sich jemand `system:masters` ausstellen lassen.' },
        { text: 'Mit dem ausgestellten Zertifikat darf Sally sofort alles lesen.', correct: false, why: 'Rechte kommen aus RBAC; ohne Binding: 403.' },
      ],
      hint: 'Namespace? Sperrliste? Wer entscheidet über Rechte?',
      explain: 'Die Certificates API automatisiert nur die **Ausstellung**. Rechte, Prüfung und Laufzeit bleiben Verantwortung des Admins.',
    },
  ],
  reward: { xp: 500, credits: 160, item: 'Siegel-Stempel', lore: 'Ein Zertifikat entsteht jetzt aus einer Anfrage, einem Blick und einer Entscheidung – und der Schlüssel der CA verlässt den Tresor nie.' },
  summary: [
    'Die CA = `ca.crt` + `ca.key` – geschützt aufbewahren. Die **Certificates API** verlagert das Signieren in den **Controller-Manager** (`--cluster-signing-cert-file/-key-file`).',
    '**CertificateSigningRequest** (`certificates.k8s.io/v1`, nicht namespaced): `request` (base64, eine Zeile), `signerName` (Pflicht), `usages` (Benutzer: `client auth`), `expirationSeconds` (≥ 600).',
    'Ablauf: `apply` → `get csr` (Pending) → **prüfen** (`describe`: Subject/O!) → `certificate approve|deny` → `get csr NAME -o jsonpath=… | base64 -d > NAME.crt`.',
    '`Approved,Failed` = Signer lehnt (z. B. wegen Usages) ab; `Approved` ohne Zertifikat = Controller-Manager kann nicht signieren.',
    'Quellkorrekturen: `20948` → 2048, fehlendes `-subj`, fehlendes `signerName`, `server auth` → `client auth`, v1beta1 entfernt, Tabs im YAML, Controller-Manager signiert.',
  ],
}
