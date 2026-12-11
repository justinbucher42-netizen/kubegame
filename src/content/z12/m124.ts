import type { Mission } from '../../core/types'
import { apiManifest } from '../../core/auth'

const MOUNT = [{ name: 'auth', mountPath: '/opt/auth', hostPath: '/opt/auth' }]
const API = apiManifest({ flags: ['--token-auth-file=/opt/auth/tokens.csv'], mounts: MOUNT })
const NODES = [{ name: 'controlplane', role: 'control-plane' as const, manifests: { 'kube-apiserver.yaml': API } }, { name: 'node01' }]
const FILES = { '/opt/auth/tokens.csv': { text: 'tok-dev,devuser,u100,dev\n', kind: 'Object' as const } }
const kc = (server: string, ca: string, token: string) => `apiVersion: v1\nclusters:\n- cluster:\n    certificate-authority: ${ca}\n    server: ${server}\n  name: kubernetes\ncontexts:\n- context:\n    cluster: kubernetes\n    user: devuser\n  name: dev@kubernetes\ncurrent-context: dev@kubernetes\nkind: Config\npreferences: {}\nusers:\n- name: devuser\n  user:\n    token: ${token}\n`
const MULTI = `apiVersion: v1\nclusters:\n- cluster:\n    certificate-authority: /etc/kubernetes/pki/ca.crt\n    server: https://192.168.49.2:6443\n  name: development\n- cluster:\n    server: https://kube-prod.example.com:6443\n  name: production\ncontexts:\n- context:\n    cluster: development\n    user: devuser\n  name: dev\n- context:\n    cluster: production\n    user: devuser\n  name: prod\ncurrent-context: prod\nkind: Config\npreferences: {}\nusers:\n- name: devuser\n  user:\n    token: tok-dev\n`
const SRC = `apiVersion: v1\nkind: Config\nclusters:\n- name: production\n  cluster:\n    certificate-authority: /etc/kubernetes/pki/ca.crt\n    server: https:kube-test-server:6443\ncontexts:\n- name: admin\n  context:\n    cluster: production\n    user: admin\ncurrent-context: admin\nusers:\n- name: admin\n  user:\n    client-certificate: admin.crt\n    client-key: admin.key`

export const m124: Mission = {
  id: 'm-12-4', zoneId: 'z12', order: 4, title: 'kubeconfig: Cluster, Benutzer, Kontexte', sourceId: '6.8', difficulty: 3, minutes: 55,
  alert: 'CERT-SCHMIEDE · Das Zertifikat ist da – aber kubectl weiß nicht, wohin es damit gehen soll. Sally tippt jeden Befehl mit sechs Flags. Du baust ihr eine kubeconfig.',
  briefing: 'Eine **kubeconfig** beantwortet drei Fragen: **Wohin** (clusters: Server-URL + CA), **Wer** (users: Zertifikat/Token) und **Welche Kombination** (contexts: cluster + user + Namespace). `kubectl` liest sie aus `~/.kube/config`, aus `$KUBECONFIG` oder `--kubeconfig`. Du baust sie mit `kubectl config`, wechselst Kontexte und reparierst eine defekte Datei.',
  concepts: [
    { id: 'kc.model', title: 'clusters · users · contexts', skill: 'security', summary: 'Drei Listen und ein Zeiger: **clusters** (`server`, `certificate-authority[-data]`), **users** (`client-certificate`/`client-key` oder `token`), **contexts** (cluster + user + optional `namespace`) und **current-context**. Die Datei ist YAML (`kind: Config`).' },
    { id: 'kc.build', title: 'Aufbauen mit kubectl config', skill: 'security', summary: '`set-cluster NAME --server=https://HOST:PORT --certificate-authority=CA [--embed-certs=true]`, `set-credentials NAME --client-certificate=… --client-key=…` (oder `--token=…`), `set-context NAME --cluster=… --user=… [--namespace=…]`, `use-context NAME`. Mit `--kubeconfig=DATEI` schreibst du in eine andere Datei. Die Befehle **ändern nur die Datei** – sie legen keinen Benutzer im Cluster und keine Rechte an.' },
    { id: 'kc.ctx', title: 'Kontexte und Namespaces', skill: 'security', summary: '`kubectl config get-contexts`, `current-context`, `use-context`, `view --minify` (nur der aktive Kontext). Ein Kontext kann einen Namespace festlegen (`set-context --current --namespace=NS`) – dann gilt er für alle weiteren Befehle, bis du `-n` angibst.' },
    { id: 'kc.paths', title: 'Welche Datei gilt?', skill: 'security', summary: 'Reihenfolge: `--kubeconfig` → `$KUBECONFIG` → `~/.kube/config`. Relative Pfade (`admin.crt`) werden relativ zur kubeconfig-Datei gedeutet; robuster sind **absolute Pfade** oder eingebettete Daten (`--embed-certs`, `*-data` base64). Das ist auch der Weg, wie `kubectl` Zertifikate benutzt.' },
    { id: 'kc.debug', title: 'Fehlerbilder lesen', skill: 'security', summary: 'Ungültige Server-URL (`https:host` ohne `//`) → URL-Fehler; Host unbekannt → `no such host`; falsche CA → `certificate signed by unknown authority`; abgelaufen → `certificate has expired`; falsches Token → `Unauthorized`; richtiger Benutzer ohne Rechte → `forbidden` (403). Jede Meldung zeigt, **welche der drei Listen** falsch ist.' },
  ],
  theory: [
    {
      title: 'Warum eine kubeconfig?', level: 'basics',
      blocks: [
        { t: 'text', md: 'Du hast bisher alles so aufgerufen: `curl --cacert ca.crt --cert admin.crt --key admin.key https://…:6443/api/v1/pods` – oder `kubectl --server … --client-certificate … --client-key … --certificate-authority … get pods`. Das ist bei jedem Befehl zu viel. Die **kubeconfig** bündelt die Angaben.' },
        { t: 'code', lang: 'yaml', code: 'apiVersion: v1\nkind: Config\n\nclusters:\n- name: production\n  cluster:\n    certificate-authority: /etc/kubernetes/pki/ca.crt     # oder certificate-authority-data: <base64>\n    server: https://kube-prod.example.com:6443            # SCHEMA://HOST:PORT\n\nusers:\n- name: admin\n  user:\n    client-certificate: /etc/kubernetes/pki/users/admin.crt\n    client-key: /etc/kubernetes/pki/users/admin.key\n\ncontexts:\n- name: admin@production\n  context:\n    cluster: production\n    user: admin\n    namespace: default            # optional\n\ncurrent-context: admin@production' },
        { t: 'diagram', id: 'kubeconfig-map', caption: 'Wähle einen Kontext (und eine Störung): Der Simulator verbindet sich mit der kubeconfig und zeigt Identität und Antwort.' },
        { t: 'callout', kind: 'why', title: 'Warum Kontexte?', md: 'Wer mehrere Cluster oder Rollen hat (dev, prod, Admin, eingeschränkter Benutzer), wechselt mit `kubectl config use-context` statt Dateien zu tauschen. Ein Kontext ist nur ein **Name für ein Paar** aus Cluster und Benutzer – plus optional ein Standard-Namespace.' },
      ],
    },
    {
      title: 'kubeconfig mit kubectl bauen', level: 'advanced',
      blocks: [
        { t: 'steps', title: 'Eine eigene Datei `sally.conf`', steps: [
          { title: '1 · Cluster', md: '`kubectl config set-cluster prod --server=https://192.168.49.2:6443 --certificate-authority=/etc/kubernetes/pki/ca.crt --embed-certs=true --kubeconfig=sally.conf` – die CA wird als `certificate-authority-data` eingebettet.' },
          { title: '2 · Benutzer', md: '`kubectl config set-credentials sally --client-certificate=sally.crt --client-key=sally.key --embed-certs=true --kubeconfig=sally.conf` (oder `--token=…`).' },
          { title: '3 · Kontext', md: '`kubectl config set-context sally@prod --cluster=prod --user=sally --namespace=dev --kubeconfig=sally.conf`' },
          { title: '4 · Aktivieren und prüfen', md: '`kubectl config use-context sally@prod --kubeconfig=sally.conf`, danach `kubectl --kubeconfig=sally.conf get pods`. Bei `403` stimmt die Identität, aber **RBAC** fehlt (Sektor 13).' },
        ] },
        { t: 'compare', head: ['Kommando', 'Wirkung'], rows: [
          ['`kubectl config view`', 'zeigt die zusammengeführte Konfiguration (Zertifikate/Token als `REDACTED`/`DATA+OMITTED`; `--raw` zeigt alles)'],
          ['`kubectl config view --minify`', 'nur der aktuelle Kontext mit Cluster und Benutzer'],
          ['`kubectl config get-contexts`', 'Liste aller Kontexte; `*` markiert den aktuellen'],
          ['`kubectl config current-context`', 'Name des aktuellen Kontexts'],
          ['`kubectl config use-context NAME`', 'schaltet um (schreibt `current-context`)'],
          ['`kubectl config set-context --current --namespace=NS`', 'Standard-Namespace des aktuellen Kontexts'],
        ] },
        { t: 'callout', kind: 'source', title: 'Fehler und Lücken in der Quelle', md: '(1) `server: https:kube-test-server:6443` – es fehlt `//` (richtig: `https://kube-test-server:6443`). (2) Die Quelle nennt Cluster-Adresse, Zertifikatspfade und `--server` ohne Schema – die Adresse braucht **immer ein Schema**. (3) Das Config-Beispiel steht in der Quelle teilweise als Befehlszeile statt als YAML; die gezeigte Datei ist `~/.kube/config`. (4) Die `curl`-Beispiele verlieren die Zeilenfortsetzung `\\`. (5) Relative Zertifikatspfade (`admin.crt`) sind fragil – nutze absolute Pfade oder `--embed-certs`. (6) Die Quelle erwähnt nicht, dass der Rang `--kubeconfig` > `$KUBECONFIG` > `~/.kube/config` gilt und dass mehrere Dateien in `$KUBECONFIG` (mit `:` getrennt) zusammengeführt werden. (7) `kubectl config` erzeugt **keine** Benutzer oder Rechte im Cluster, sondern nur Einträge in der Datei.' },
      ],
    },
    {
      title: 'Betrieb und Sicherheit', level: 'production',
      blocks: [
        { t: 'callout', kind: 'pitfall', title: 'Die kubeconfig ist ein Schlüsselbund', md: 'Wer `admin.conf` hat, ist Admin (O=`kubeadm:cluster-admins` seit 1.29; früher `system:masters`). Gib Benutzern **eigene** kubeconfigs mit **eigener** Identität und RBAC-Rechten. Dateirechte `600`. Lege sie nicht in Git ab. Ein abgelaufenes Clientzertifikat in der kubeconfig lässt jeden Befehl scheitern („certificate has expired or is not yet valid“).' },
        { t: 'callout', kind: 'best', title: 'Mehrere Cluster, eine Datei', md: '`KUBECONFIG=a.conf:b.conf kubectl config view --flatten` führt Dateien zusammen. Zeige den aktuellen Kontext in deiner Shell an, bevor du in Produktion `delete` tippst. Mit `kubectl config use-context` und Namespace pro Kontext sparst du `-n` – und siehst, wo du bist.' },
        { t: 'callout', kind: 'internal', title: 'Was kubectl beim Start tut', md: 'kubectl lädt die Datei, sucht den **aktuellen Kontext**, nimmt dessen **Cluster** (Adresse + CA → TLS gegen den API-Server prüfen, Mission 11-4) und dessen **User** (Zertifikat oder Token → Anmeldung). Danach folgt der gewohnte Weg: Authentifizierung → Autorisierung (RBAC) → Zulassung.' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm124-c1', kind: 'classify', concepts: ['kc.model', 'kc.build'],
      prompt: 'In welche Liste der kubeconfig gehört das?',
      categories: ['clusters', 'users', 'contexts'],
      items: [
        { text: 'server: https://192.168.49.2:6443', cat: 0, why: 'Die Adresse des API-Servers.' },
        { text: 'certificate-authority-data (CA, base64)', cat: 0, why: 'Damit prüft kubectl den Server.' },
        { text: 'client-certificate und client-key', cat: 1, why: 'Die Identität des Benutzers.' },
        { text: 'token: tok-dev', cat: 1, why: 'Alternative Identität.' },
        { text: 'namespace: dev', cat: 2, why: 'Standard-Namespace eines Kontexts.' },
        { text: 'cluster: prod + user: sally', cat: 2, why: 'Ein Kontext verbindet beides.' },
      ],
      hint: 'Wohin, wer, welche Kombination?',
      explain: 'clusters = wohin; users = wer; contexts = die Kombination (plus Namespace).',
    },
    {
      id: 'm124-c2', kind: 'lab', concepts: ['kc.build', 'kc.paths'],
      prompt: '**Eine kubeconfig bauen.** Der Entwickler `devuser` meldet sich per Token `tok-dev` an (API-Server ist mit `--token-auth-file` vorbereitet). Baue die Datei `dev.conf`: Cluster `kubernetes` (`https://192.168.49.2:6443`, CA `/etc/kubernetes/pki/ca.crt`, eingebettet), Benutzer `devuser` mit dem Token, Kontext `dev@kubernetes` (Namespace `dev`) – alles mit `--kubeconfig=dev.conf`. Aktiviere den Kontext und prüfe `kubectl config view --kubeconfig=dev.conf`.',
      seed: { nodes: NODES, namespaces: ['dev'], files: FILES },
      goals: [
        { text: 'Cluster mit eingebetteter CA', goal: { t: 'kc', path: 'dev.conf', cluster: { name: 'kubernetes', server: 'https://192.168.49.2:6443', ca: true } } },
        { text: 'Benutzer `devuser` mit Token', goal: { t: 'kc', path: 'dev.conf', user: { name: 'devuser', token: 'tok-dev' } } },
        { text: 'Kontext `dev@kubernetes` (Namespace dev) ist aktuell', goal: { t: 'kc', path: 'dev.conf', current: 'dev@kubernetes', context: { name: 'dev@kubernetes', cluster: 'kubernetes', user: 'devuser', namespace: 'dev' } } },
        { text: 'Mit dieser Datei meldet sich kubectl als `devuser` an', goal: { t: 'whoami', user: 'devuser', path: 'dev.conf' } },
      ],
      solution: [
        'kubectl config set-cluster kubernetes --server=https://192.168.49.2:6443 --certificate-authority=/etc/kubernetes/pki/ca.crt --embed-certs=true --kubeconfig=dev.conf',
        'kubectl config set-credentials devuser --token=tok-dev --kubeconfig=dev.conf',
        'kubectl config set-context dev@kubernetes --cluster=kubernetes --user=devuser --namespace=dev --kubeconfig=dev.conf',
        'kubectl config use-context dev@kubernetes --kubeconfig=dev.conf',
        'kubectl config view --kubeconfig=dev.conf',
      ],
      hint: 'Vier Befehle: set-cluster, set-credentials, set-context, use-context – jeweils mit `--kubeconfig=dev.conf`.',
      explain: 'Die Datei enthält jetzt alles, was kubectl braucht. Ob `devuser` etwas **darf**, entscheidet RBAC – ohne Binding bekäme er 403.',
    },
    {
      id: 'm124-c3', kind: 'lab', concepts: ['kc.ctx', 'kc.paths'],
      prompt: '**Zwischen Kontexten wechseln.** `multi.conf` enthält zwei Cluster (`development`, `production`) und zwei Kontexte (`dev`, `prod`); aktuell ist `prod` – dessen Server antwortet nicht. Setze `KUBECONFIG=multi.conf` (`export`), schau dir `get-contexts` an, probiere `kubectl get nodes` (Fehler), wechsle auf `dev` und lege für `dev` den Standard-Namespace `kube-system` fest (`set-context --current --namespace=kube-system`). Probiere dann `kubectl get pods` – du bekommst 403 Forbidden: Die Identität stimmt, es fehlt nur RBAC (Sektor 13).',
      seed: { nodes: NODES, files: { ...FILES, 'multi.conf': { text: MULTI, kind: 'Object' } } },
      goals: [
        { text: 'Du hast `get-contexts` angesehen', goal: { t: 'ran', re: 'kubectl config get-contexts' } },
        { text: '`dev` ist der aktuelle Kontext von multi.conf', goal: { t: 'kc', path: 'multi.conf', current: 'dev' } },
        { text: 'Kontext `dev` nutzt Namespace `kube-system`', goal: { t: 'kc', path: 'multi.conf', context: { name: 'dev', namespace: 'kube-system' } } },
        { text: 'Mit multi.conf (Kontext `dev`) meldet sich kubectl als `devuser` an', goal: { t: 'whoami', user: 'devuser', path: 'multi.conf' } },
      ],
      solution: ['export KUBECONFIG=multi.conf', 'kubectl config get-contexts', 'kubectl get nodes', 'kubectl config use-context dev', 'kubectl config set-context --current --namespace=kube-system', 'kubectl get pods'],
      hint: '`KUBECONFIG=multi.conf` gilt für alle folgenden Befehle. `--current` wirkt auf den aktuellen Kontext.',
      explain: 'Der `prod`-Fehler zeigt den **Cluster-Eintrag** (Host unbekannt); `dev` zeigt den Pfad der richtigen CA. Der Namespace im Kontext erspart `-n kube-system`.',
    },
    {
      id: 'm124-c4', kind: 'lab', concepts: ['kc.debug', 'kc.model', 'kc.paths'],
      prompt: '**Eine defekte kubeconfig reparieren.** Sally hat `broken.conf` bekommen – nichts funktioniert. Verwende `kubectl get nodes --kubeconfig=broken.conf`, lies jede Fehlermeldung genau und korrigiere mit `sed -i` genau **eine** Ursache nach der anderen (Server-URL, CA-Pfad, Token), bis sich kubectl als `devuser` anmeldet. (Mit `cat broken.conf` siehst du die Datei.)',
      seed: { nodes: NODES, files: { ...FILES, 'broken.conf': { text: kc('https:192.168.49.2:6443', '/etc/kubernetes/pki/etcd/ca.crt', 'tok-wrong'), kind: 'Object' } } },
      goals: [
        { text: 'Du hast den Fehler mit kubectl reproduziert', goal: { t: 'ran', re: '^kubectl get nodes --kubeconfig=broken\\.conf' } },
        { text: 'Server-Adresse korrigiert (https://192.168.49.2:6443)', goal: { t: 'kc', path: 'broken.conf', cluster: { name: 'kubernetes', server: 'https://192.168.49.2:6443' } } },
        { text: 'Token korrigiert', goal: { t: 'kc', path: 'broken.conf', user: { name: 'devuser', token: 'tok-dev' } } },
        { text: 'kubectl meldet sich mit broken.conf als `devuser` an', goal: { t: 'whoami', user: 'devuser', path: 'broken.conf' } },
      ],
      solution: [
        'kubectl get nodes --kubeconfig=broken.conf', "sed -i 's#https:192#https://192#' broken.conf",
        'kubectl get nodes --kubeconfig=broken.conf', "sed -i 's#pki/etcd/ca.crt#pki/ca.crt#' broken.conf",
        'kubectl get nodes --kubeconfig=broken.conf', "sed -i 's/tok-wrong/tok-dev/' broken.conf",
        'kubectl get nodes --kubeconfig=broken.conf',
      ],
      hint: 'Reihenfolge der Meldungen: URL ungültig → TLS-Vertrauen (falsche CA!) → Token. Die CA des Clusters liegt in `/etc/kubernetes/pki/ca.crt` – die etcd-CA ist eine andere.',
      explain: 'Drei Fehler, drei Ebenen: Adresse (clusters), Vertrauen (clusters/CA), Identität (users). Zuletzt kommt vermutlich `Forbidden`: Dann ist die Identität richtig und RBAC fehlt – ein anderes Problem.',
    },
    {
      id: 'm124-c5', kind: 'yaml', concepts: ['kc.model', 'kc.paths'],
      prompt: 'Diese kubeconfig folgt der Quelle. Finde die **drei** Probleme.',
      code: SRC,
      bugs: [
        { line: 7, why: 'Die Server-Adresse braucht `//`: `https://kube-test-server:6443`.', fixes: ['    server: https:kube-test-server:6443', '    server: https://kube-test-server:6443', '    server: kube-test-server:6443'], fix: 1 },
        { line: 17, why: 'Relative Pfade werden relativ zur kubeconfig gedeutet und brechen, sobald du aus einem anderen Ordner arbeitest – absolute Pfade oder eingebettete Daten nutzen.', fixes: ['    client-certificate: admin.crt', '    client-certificate: /etc/kubernetes/pki/users/admin.crt', '    client-certificate: ~admin.crt'], fix: 1 },
        { line: 18, why: 'Gleiches gilt für den Schlüssel – und er muss zum Zertifikat in Zeile 15 passen.', fixes: ['    client-key: admin.key', '    client-key: /etc/kubernetes/pki/users/admin.key', '    client-key: admin.crt'], fix: 1 },
      ],
      hint: 'Schema der URL; Pfade zu Zertifikat und Schlüssel.',
      explain: 'Die Struktur stimmt (clusters, contexts, users, current-context). Typische Fehler stecken in den Werten: Adressformat und Pfade.',
    },
    {
      id: 'm124-c6', kind: 'fill', concepts: ['kc.build', 'kc.ctx'],
      prompt: 'Vervollständige die Befehle.',
      template: 'kubectl config {0} prod --server=https://192.168.49.2:6443\nkubectl config {1} dev@prod --cluster=prod --user=dev --namespace=dev\nkubectl config {2} dev@prod',
      blanks: [
        { options: ['set-cluster', 'set-credentials', 'use-context', 'view'], correct: 0, why: '`set-cluster` legt den Cluster-Eintrag mit Server-Adresse an.' },
        { options: ['set-context', 'use-context', 'set-cluster', 'get-contexts'], correct: 0, why: '`set-context` verknüpft Cluster, Benutzer und Namespace.' },
        { options: ['use-context', 'set-context', 'current-context', 'set-credentials'], correct: 0, why: '`use-context` setzt `current-context`.' },
      ],
      hint: 'Anlegen: set-*; umschalten: use-context.',
      explain: 'Erst Bausteine (set-cluster, set-credentials), dann der Kontext (set-context), zuletzt der Zeiger (use-context).',
    },
  ],
  quiz: [
    {
      id: 'm124-q1', kind: 'diagnose', concepts: ['kc.debug', 'kc.paths'],
      prompt: 'Sally verbindet sich seit dem Wochenende nicht mehr.',
      scenario: 'Sallys Befehle schlugen vorgestern noch an. Jetzt bricht jeder Befehl mit einem TLS-Fehler ab. Der Serveradmin hat am Wochenende **das Serverzertifikat** erneuert und neu gestartet.',
      needClues: 2,
      commands: [
        { label: 'kubectl get pods --kubeconfig=sally.conf', re: '^kubectl get pods --kubeconfig=sally\\.conf$', out: 'Unable to connect to the server: tls: failed to verify certificate: x509: certificate signed by unknown authority (possibly because of "crypto/rsa: verification error" while trying to verify candidate authority certificate "kubernetes")', clue: true },
        { label: 'kubectl config view --kubeconfig=sally.conf --minify', re: '^kubectl config view --kubeconfig=sally\\.conf --minify$', out: 'clusters:\n- cluster:\n    certificate-authority: /home/sally/old-ca.crt\n    server: https://192.168.49.2:6443\n  name: prod', clue: true },
        { label: 'kubectl config current-context --kubeconfig=sally.conf', re: '^kubectl config current-context --kubeconfig=sally\\.conf$', out: 'sally@prod' },
        { label: 'ping 192.168.49.2', re: '^ping 192\\.168\\.49\\.2$', out: '64 bytes from 192.168.49.2: icmp_seq=1 ttl=64 time=0.4 ms' },
      ],
      question: 'Was musst du ändern?',
      options: [
        { text: 'Den Cluster-Eintrag: `certificate-authority` zeigt auf eine alte CA gleichen Namens – auf die aktuelle `ca.crt` des Clusters (oder `certificate-authority-data`) ändern.', why: '' },
        { text: 'Das Token des Benutzers erneuern.', why: 'Es gibt hier kein Token; der Fehler tritt vor der Anmeldung auf.' },
        { text: 'Den Kontext wechseln (`use-context`).', why: 'Es gibt nur diesen Kontext; sein Cluster ist das Problem.' },
        { text: 'Sally braucht eine RBAC-Rolle.', why: 'Das wäre ein 403 – hier scheitert schon die TLS-Prüfung.' },
      ],
      correct: 0,
      hint: 'Die Meldung kommt aus dem TLS-Vertrauen. Welcher Teil der kubeconfig bestimmt es?',
      explain: 'Die CA im Cluster-Eintrag prüft das Serverzertifikat. Eine veraltete oder falsche CA führt zu „unknown authority“, auch wenn der Name gleich aussieht.',
    },
    {
      id: 'm124-q2', kind: 'choice', concepts: ['kc.paths'],
      prompt: 'In `~/.kube/config` steht Kontext `prod`. Du führst `KUBECONFIG=dev.conf kubectl --kubeconfig=test.conf get pods` aus. Welche Datei gilt?',
      options: [
        { text: '`test.conf`', why: '`--kubeconfig` hat Vorrang vor `$KUBECONFIG` und `~/.kube/config`.' },
        { text: '`dev.conf`', why: '`$KUBECONFIG` gilt nur ohne `--kubeconfig`.' },
        { text: '`~/.kube/config`', why: 'Sie ist der Standard, wenn nichts anderes gesetzt ist.' },
        { text: 'Alle drei werden zusammengeführt', why: 'Nur mehrere Pfade **in** `$KUBECONFIG` (mit `:`) werden zusammengeführt.' },
      ],
      correct: 0,
      hint: 'Je expliziter, desto stärker.',
      explain: '`--kubeconfig` > `$KUBECONFIG` > `~/.kube/config`.',
    },
    {
      id: 'm124-q3', kind: 'multi', concepts: ['kc.model', 'kc.build', 'kc.debug'],
      prompt: 'Welche Aussagen stimmen?',
      options: [
        { text: '`kubectl config set-credentials` legt keinen Benutzer im Cluster an, sondern nur einen Eintrag in der Datei.', correct: true, why: 'Identität und Rechte entstehen anderswo (Zertifikat/Token, RBAC).' },
        { text: 'Ein Kontext verknüpft genau einen Cluster mit genau einem Benutzer (optional mit Namespace).', correct: true, why: 'Das ist seine Aufgabe.' },
        { text: '`use-context` schreibt `current-context` in die Datei.', correct: true, why: 'Der Zeiger liegt in der Datei.' },
        { text: 'Mit gültiger kubeconfig darf jeder Benutzer im Cluster alles.', correct: false, why: 'Die kubeconfig sagt nur, **wer** du bist; RBAC entscheidet, was du darfst.' },
        { text: 'Relative Zertifikatspfade sind gleichwertig zu absoluten.', correct: false, why: 'Sie hängen vom Ort der kubeconfig ab und brechen leicht.' },
      ],
      hint: 'Datei ≠ Cluster.',
      explain: 'Die kubeconfig ist ein Schlüsselbund für den Client; sie ändert nichts im Cluster.',
    },
  ],
  reward: { xp: 520, credits: 160, item: 'Schlüsselbund', lore: 'Wohin, wer, welche Kombination – eine Datei, drei Listen. Mit der kubeconfig wechselt Sally in einem Atemzug zwischen Welten.' },
  summary: [
    '**kubeconfig** = YAML mit **clusters** (Server + CA), **users** (Zertifikat/Token), **contexts** (cluster + user + Namespace) und **current-context**.',
    'Bauen: `set-cluster`, `set-credentials`, `set-context`, `use-context`; `--kubeconfig=DATEI`; `--embed-certs=true` bettet Zertifikate ein.',
    'Lesen: `view [--minify] [--raw]`, `get-contexts`, `current-context`. Rang: `--kubeconfig` > `$KUBECONFIG` > `~/.kube/config`.',
    'Fehlerbilder: ungültige URL, `no such host`, `unknown authority` (CA), `expired`, `Unauthorized` (Token), `Forbidden` (RBAC).',
    'Quellkorrekturen: `https:host` → `https://host`; Schema Pflicht; relative Pfade vermeiden; die kubeconfig ändert nichts im Cluster.',
  ],
}
