import type { Mission } from '../../core/types'

const NODES = [{ name: 'controlplane', role: 'control-plane' as const }, { name: 'node01' }]
const TLS = '--endpoints=https://127.0.0.1:2379 --cacert=/etc/kubernetes/pki/etcd/ca.crt --cert=/etc/kubernetes/pki/etcd/server.crt --key=/etc/kubernetes/pki/etcd/server.key'

export const m104: Mission = {
  id: 'm-10-4', zoneId: 'z10', order: 4, title: 'Arbeiten mit etcdctl', sourceId: '5.4', difficulty: 3, minutes: 30,
  alert: 'WARTUNGSDOCK · Das Backup-Skript des Vorgängers hängt seit Wochen an einer Zeile: `etcdctl` antwortet nur mit „context deadline exceeded“. Bevor jemand etwas sichern oder wiederherstellen kann, muss der Zugang zu etcd sitzen.',
  briefing: '**etcdctl** ist der Kommandozeilen-Client für **etcd**, den Speicher des Clusters. In einem kubeadm-Cluster läuft etcd als **Static Pod** auf dem Control-Plane-Node, lauscht per **HTTPS** auf `127.0.0.1:2379` und verlangt **Client-Zertifikate**. Du lernst die Pflichtoptionen, wo man ihre Pfade findet, und die ersten Abfragen – die Grundlage für Backup und Restore.',
  concepts: [
    { id: 'etcdctl.api', title: 'etcdctl, API-Version und etcdutl', skill: 'operations', summary: 'etcd v3 spricht die **v3-API**. `ETCDCTL_API=3` war nötig, ist ab **etcdctl 3.4** aber Standard. Der Client `etcdctl` arbeitet mit dem **laufenden** etcd; für **Dateien** (Snapshot prüfen/wiederherstellen) gibt es ab 3.5 das Werkzeug **`etcdutl`** – `etcdctl snapshot status/restore` ist deprecated. Hilfe zu jedem Unterbefehl: `-h`.' },
    { id: 'etcdctl.tls', title: 'TLS-Pflichtoptionen und Zertifikatspfade', skill: 'operations', summary: 'Der etcd ist TLS-gesichert mit Client-Zertifikat-Pflicht: `--endpoints` (Standard `127.0.0.1:2379`), `--cacert` (**prüft** das Serverzertifikat), `--cert` und `--key` (**weisen den Client aus**). Bei kubeadm liegen sie in `/etc/kubernetes/pki/etcd/` (`ca.crt`, `server.crt/.key` oder `healthcheck-client.crt/.key`). Die Pfade stehen im Manifest `/etc/kubernetes/manifests/etcd.yaml`. Ohne sie endet jeder Aufruf mit „context deadline exceeded“.' },
    { id: 'etcdctl.cmds', title: 'Erste Abfragen: member, endpoint, get', skill: 'operations', summary: '`member list` zeigt die Cluster-Mitglieder, `endpoint health|status` den Zustand, `get /registry/… --prefix --keys-only` die Schlüssel, unter denen Kubernetes seine Objekte ablegt (`/registry/deployments/NAMESPACE/NAME`). **Nur lesen!** Schreibende Eingriffe in etcd umgehen die Validierung des API-Servers.' },
  ],
  theory: [
    {
      title: 'etcdctl: Werkzeug und Version', level: 'advanced',
      blocks: [
        { t: 'text', md: 'In den Kubernetes-Labs läuft die etcd-Datenbank als **Static Pod** auf dem Control-Plane-Node (Version 3). `etcdctl` ist das Kommandozeilen-Werkzeug dazu. Für Backup und Restore brauchst du die **v3-API**.' },
        { t: 'code', lang: 'bash', code: 'export ETCDCTL_API=3               # bei etcdctl ≥ 3.4 Standard, schadet nie\netcdctl version\netcdctl snapshot save -h            # Optionen eines Unterbefehls – achte auf die globalen Pflichtoptionen\netcdctl snapshot restore -h' },
        { t: 'callout', kind: 'source', title: 'Aktualisierung: etcdutl', md: 'Die Quelle kennt nur `etcdctl`. Seit etcd **3.5** trennt der Upstream: **`etcdctl`** spricht mit einem **laufenden** etcd (`snapshot save`, `member list`, `get` …), **`etcdutl`** arbeitet **offline** auf Dateien (`snapshot status`, `snapshot restore`, `defrag --data-dir`). `etcdctl snapshot status/restore` funktionieren noch, geben aber eine **Deprecation-Warnung** aus und fallen in etcd 3.6 weg. Prüfe, was dein Image mitbringt.' },
      ],
    },
    {
      title: 'Die TLS-Pflichtoptionen', level: 'advanced',
      blocks: [
        { t: 'compare', head: ['Option', 'Aufgabe', 'kubeadm-Pfad'], rows: [
          ['`--endpoints`', 'Wohin? Standard `127.0.0.1:2379` (etcd lauscht lokal auf dem Control-Plane-Node, per **HTTPS**)', '`https://127.0.0.1:2379`'],
          ['`--cacert`', 'CA, mit der der **Server geprüft** wird', '`/etc/kubernetes/pki/etcd/ca.crt`'],
          ['`--cert`', 'Zertifikat, mit dem sich der **Client ausweist**', '`/etc/kubernetes/pki/etcd/server.crt` (oder `healthcheck-client.crt`)'],
          ['`--key`', 'privater Schlüssel dazu', '`/etc/kubernetes/pki/etcd/server.key` (passend zum Zertifikat)'],
        ] },
        { t: 'code', lang: 'bash', code: '# Pfade aus dem Static-Pod-Manifest ablesen:\nsudo cat /etc/kubernetes/manifests/etcd.yaml | grep -E "cert|key|trusted|listen-client"\n#   --cert-file=/etc/kubernetes/pki/etcd/server.crt\n#   --key-file=/etc/kubernetes/pki/etcd/server.key\n#   --trusted-ca-file=/etc/kubernetes/pki/etcd/ca.crt\n#   --listen-client-urls=https://127.0.0.1:2379,https://192.168.49.2:2379\n\nexport ETCDCTL_API=3\netcdctl member list \\\n  --endpoints=https://127.0.0.1:2379 \\\n  --cacert=/etc/kubernetes/pki/etcd/ca.crt \\\n  --cert=/etc/kubernetes/pki/etcd/server.crt \\\n  --key=/etc/kubernetes/pki/etcd/server.key' },
        { t: 'callout', kind: 'pitfall', title: 'Fehlerbild: context deadline exceeded', md: 'Ohne Zertifikate (oder mit `http://`/falschem Port) scheitert der TLS-Handshake – etcdctl meldet nur **„context deadline exceeded“**, nicht „Zertifikat fehlt“. Prüfe der Reihe nach: `https://`? Port 2379 (nicht 2380 = Peer)? alle drei Dateien? Gehören `--cert` und `--key` zusammen? Zeigt `--cacert` auf die **etcd**-CA (`pki/etcd/ca.crt`) und **nicht** auf die Cluster-CA `pki/ca.crt`?' },
        { t: 'callout', kind: 'source', title: 'Pfade der Quelle', md: 'Die Quelle nennt in 5.5 Pfade wie `/etc/etcd/etcd-server.crt` (generische Handinstallation). Bei **kubeadm** liegen die Dateien unter `/etc/kubernetes/pki/etcd/`. Der verlässlichste Weg ist immer das Manifest (`etcd.yaml`) bzw. die etcd-Unit.' },
      ],
    },
    {
      title: 'Erste Abfragen (nur lesen)', level: 'advanced',
      blocks: [
        { t: 'code', lang: 'bash', code: 'TLS="--endpoints=https://127.0.0.1:2379 --cacert=/etc/kubernetes/pki/etcd/ca.crt --cert=/etc/kubernetes/pki/etcd/server.crt --key=/etc/kubernetes/pki/etcd/server.key"\netcdctl member list $TLS\netcdctl endpoint health $TLS\netcdctl get /registry/deployments --prefix --keys-only $TLS\n#  /registry/deployments/default/web' },
        { t: 'callout', kind: 'internal', title: 'Wie Kubernetes in etcd speichert', md: 'Alle Objekte liegen unter **`/registry/<Art>/<Namespace>/<Name>`** (Nodes unter `/registry/minions/…`), als protobuf-kodierte Werte. Secrets liegen dort **ohne Encryption at Rest unverschlüsselt** (siehe Sektor 8). Direktes **Schreiben** in etcd umgeht Validierung, Admission und Controller – nutze es nie als Ersatz für kubectl.' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm104-c1', kind: 'terminal', concepts: ['etcdctl.api'],
      prompt: 'Zeige die **Hilfe und alle Optionen** des Unterbefehls für einen Snapshot (`snapshot save`).',
      accept: ['^etcdctl snapshot save (-h|--help)$', '^ETCDCTL_API=3 etcdctl snapshot save (-h|--help)$'],
      example: 'etcdctl snapshot save -h',
      output: 'NAME:\n\tsnapshot save - Stores an etcd node backend snapshot to a given file\n\nUSAGE:\n\tetcdctl snapshot save <filename> [flags]\n\nGLOBAL OPTIONS:\n      --cacert=""    verify certificates of TLS-enabled secure servers using this CA bundle\n      --cert=""      identify secure client using this TLS certificate file\n      --endpoints=[127.0.0.1:2379]  gRPC endpoints\n      --key=""       identify secure client using this TLS key file',
      near: [{ re: '^etcdctl snapshot save [^-]', msg: 'Damit würdest du **einen Snapshot erzeugen** (und ohne Zertifikate scheitern). Die Hilfe holt man mit `-h`.' }, { re: '^etcdctl help', msg: 'Allgemeine Hilfe – gefragt war die Hilfe des Unterbefehls `snapshot save`.' }],
      hint: 'Jeder Unterbefehl versteht `-h`/`--help`.',
      explain: '`-h` zeigt die Pflicht-Optionen (global): `--endpoints`, `--cacert`, `--cert`, `--key`. So prüft man auch `snapshot restore -h`.',
    },
    {
      id: 'm104-c2', kind: 'lab', concepts: ['etcdctl.tls', 'etcdctl.cmds'],
      prompt: 'Verschaffe dir Zugang zu etcd. Melde dich auf dem Control-Plane-Node an (`ssh controlplane`), lies die Zertifikatspfade aus dem Manifest (`cat /etc/kubernetes/manifests/etcd.yaml`) und liste die **Cluster-Mitglieder** mit `etcdctl member list` – mit allen Pflichtoptionen. Prüfe danach mit `etcdctl endpoint health` (ebenfalls mit TLS-Optionen), ob etcd gesund ist.',
      seed: { nodes: NODES, ops: { etcd: true } },
      goals: [
        { text: 'Du hast das Static-Pod-Manifest von etcd gelesen', goal: { t: 'ran', re: '^cat /etc/kubernetes/manifests/etcd\\.yaml$' } },
        { text: '`member list` mit passendem --cacert/--cert/--key', goal: { t: 'ran', re: '^etcdctl member list .*--cacert[= ]/etc/kubernetes/pki/etcd/ca\\.crt .*--cert[= ]/etc/kubernetes/pki/etcd/server\\.crt .*--key[= ]/etc/kubernetes/pki/etcd/server\\.key' } },
        { text: '`endpoint health` mit TLS-Optionen', goal: { t: 'ran', re: '^etcdctl endpoint health .*--cacert[= ]/etc/kubernetes/pki/etcd/ca\\.crt' } },
      ],
      solution: ['ssh controlplane', 'etcdctl member list', 'cat /etc/kubernetes/manifests/etcd.yaml', `etcdctl member list ${TLS}`, `etcdctl endpoint health ${TLS}`],
      hint: 'Der erste Versuch ohne Optionen scheitert mit „context deadline exceeded“ – lies das Manifest nach `--cert-file`, `--key-file`, `--trusted-ca-file`.',
      explain: 'etcd verlangt Client-Zertifikate: `--cacert` (etcd-CA), `--cert` und `--key`. Die Pfade stehen im Manifest. Die Fehlermeldung ohne sie („context deadline exceeded“) nennt die Ursache nicht – man muss sie kennen.',
    },
    {
      id: 'm104-c3', kind: 'lab', concepts: ['etcdctl.cmds', 'etcdctl.tls'],
      prompt: 'Das Deployment `web` ist im Cluster – aber wo liegt es in etcd? Liste mit `etcdctl get /registry/deployments --prefix --keys-only` (mit TLS-Optionen) die Schlüssel der Deployments und danach die der Nodes (`/registry/minions`). Danach: **nichts verändern** – das war nur Lesen.',
      seed: { nodes: NODES, ops: { etcd: true }, deployments: [{ name: 'web', image: 'nginx', replicas: 2 }, { name: 'api', image: 'nginx', replicas: 1 }] },
      goals: [
        { text: 'Deployment-Schlüssel gelesen', goal: { t: 'ran', re: '^etcdctl get /registry/deployments .*--prefix' } },
        { text: 'Mit --keys-only und TLS-Optionen', goal: { t: 'ran', re: '^etcdctl get /registry/deployments .*--keys-only .*--cacert[= ]/etc/kubernetes/pki/etcd/ca\\.crt|^etcdctl get /registry/deployments .*--cacert[= ]/etc/kubernetes/pki/etcd/ca\\.crt .*--keys-only' } },
        { text: 'Node-Schlüssel gelesen', goal: { t: 'ran', re: '^etcdctl get /registry/minions .*--prefix' } },
        { text: '`web` läuft unverändert mit 2 Replikas', goal: { t: 'deploy', name: 'web', replicas: 2 } },
      ],
      solution: ['ssh controlplane', `etcdctl get /registry/deployments --prefix --keys-only ${TLS}`, `etcdctl get /registry/minions --prefix --keys-only ${TLS}`],
      hint: 'Dieselben vier Optionen wie vorher; `--prefix` und `--keys-only` kommen dazu.',
      explain: 'Kubernetes speichert Objekte unter `/registry/<Art>/<Namespace>/<Name>`. `--keys-only` zeigt nur die Schlüssel (die Werte sind binär kodiert). Lesen ist ungefährlich; Schreiben in etcd umgeht den API-Server und gehört nicht in den Alltag.',
    },
    {
      id: 'm104-c4', kind: 'fill', concepts: ['etcdctl.tls', 'etcdctl.api'],
      prompt: 'Vervollständige den Aufruf für einen kubeadm-Cluster.',
      template: 'export {0}=3\netcdctl member list \\\n  --endpoints={1} \\\n  --cacert={2} \\\n  --cert=/etc/kubernetes/pki/etcd/server.crt \\\n  --key={3}',
      blanks: [
        { options: ['ETCDCTL_API', 'ETCD_API', 'ETCDCTL_VERSION'], correct: 0, why: 'Die Variable heißt **ETCDCTL_API** (die Quelle schreibt in 5.5 versehentlich `ETCD_API`).' },
        { options: ['https://127.0.0.1:2379', 'http://127.0.0.1:2379', 'https://127.0.0.1:2380'], correct: 0, why: 'HTTPS auf dem **Client**-Port 2379 (2380 ist der Peer-Port).' },
        { options: ['/etc/kubernetes/pki/etcd/ca.crt', '/etc/kubernetes/pki/ca.crt', '/etc/etcd/ca.crt'], correct: 0, why: 'etcd hat bei kubeadm eine **eigene CA** (`pki/etcd/ca.crt`), nicht die Cluster-CA.' },
        { options: ['/etc/kubernetes/pki/etcd/server.key', '/etc/kubernetes/pki/etcd/ca.crt', '/etc/kubernetes/pki/etcd/server.crt'], correct: 0, why: 'Der Schlüssel muss zum Zertifikat `server.crt` gehören.' },
      ],
      hint: 'etcd hat bei kubeadm eigene Zertifikate unter pki/etcd/.',
      explain: 'API-Variable, Client-Endpunkt per HTTPS und ein zusammengehörendes Zertifikat/Schlüsselpaar mit der etcd-CA – das sind die Zutaten jedes etcdctl-Aufrufs.',
    },
    {
      id: 'm104-c5', kind: 'classify', concepts: ['etcdctl.tls', 'etcdctl.cmds'],
      prompt: 'Wofür ist die Option oder der Befehl da?',
      categories: ['Server prüfen', 'Client ausweisen', 'Ziel / Abfrage'],
      items: [
        { text: '`--cacert`', cat: 0, why: 'CA, gegen die das Serverzertifikat geprüft wird.' },
        { text: '`--cert`', cat: 1, why: 'Das Zertifikat des Clients (etcdctl).' },
        { text: '`--key`', cat: 1, why: 'Der private Schlüssel dazu – beweist den Besitz des Zertifikats.' },
        { text: '`--endpoints`', cat: 2, why: 'Adresse des etcd (HTTPS, Client-Port 2379).' },
        { text: '`get /registry/pods --prefix --keys-only`', cat: 2, why: 'Eine Abfrage – listet die Schlüssel aller Pods.' },
      ],
      hint: 'Mutual TLS: beide Seiten beweisen ihre Identität.',
      explain: 'Bei Mutual TLS prüft der Client den Server (`--cacert`) und der Server den Client (`--cert`/`--key`).',
    },
  ],
  quiz: [
    {
      id: 'm104-q1', kind: 'diagnose', concepts: ['etcdctl.tls', 'etcdctl.cmds'],
      prompt: '`etcdctl member list` auf dem Control-Plane-Node endet nur mit „context deadline exceeded“. Finde die Ursache.',
      scenario: 'kubeadm-Cluster, du bist per ssh auf dem Control-Plane-Node.',
      needClues: 2,
      commands: [
        { label: 'etcdctl member list', re: '^etcdctl member list$', out: 'Error: context deadline exceeded', clue: true },
        { label: 'cat /etc/kubernetes/manifests/etcd.yaml (Auszug)', re: '^cat /etc/kubernetes/manifests/etcd\\.yaml$', out: '- --cert-file=/etc/kubernetes/pki/etcd/server.crt\n- --client-cert-auth=true\n- --key-file=/etc/kubernetes/pki/etcd/server.key\n- --listen-client-urls=https://127.0.0.1:2379,https://192.168.49.2:2379\n- --trusted-ca-file=/etc/kubernetes/pki/etcd/ca.crt', clue: true },
        { label: 'crictl ps | grep etcd', re: '^crictl ps( \\| grep etcd)?$', out: 'a1b2c3d4e5f   registry.k8s.io/etcd:3.5.12-0   Running   etcd   0', clue: true },
        { label: 'kubectl get nodes', re: '^kubectl get nodes$', out: 'NAME           STATUS   ROLES           AGE   VERSION\ncontrolplane   Ready    control-plane   2d    v1.30.0' },
      ],
      question: 'Was ist die Ursache?',
      options: [
        { text: 'etcd läuft, verlangt aber per HTTPS Client-Zertifikate (`--client-cert-auth=true`). Es fehlen `--endpoints=https://…`, `--cacert`, `--cert` und `--key`.', why: '' },
        { text: 'Der etcd-Container ist abgestürzt.', why: '`crictl ps` zeigt ihn als Running.' },
        { text: 'Der Node ist nicht bereit.', why: '`get nodes` zeigt Ready.' },
        { text: 'ETCDCTL_API fehlt – ohne sie gibt es keine Verbindung.', why: 'Ab etcdctl 3.4 ist v3 Standard; der Timeout kommt vom TLS-Handshake.' },
      ],
      correct: 0,
      hint: 'Das Manifest nennt `--client-cert-auth=true` und die Zertifikatsdateien.',
      explain: 'Ohne Client-Zertifikat scheitert der TLS-Handshake; etcdctl meldet nur den Timeout. Die Pflichtoptionen stehen im etcd-Manifest.',
    },
    {
      id: 'm104-q2', kind: 'choice', concepts: ['etcdctl.api', 'etcdctl.tls'],
      prompt: 'Du willst einen Snapshot-**Datei** prüfen, ohne dass ein etcd läuft. Was ist ab etcd 3.5 vorgesehen?',
      options: [
        { text: '`etcdutl snapshot status DATEI` – das Offline-Werkzeug; `etcdctl snapshot status` ist deprecated.', why: '' },
        { text: '`etcdctl snapshot status DATEI` mit allen TLS-Optionen.', why: 'Der Befehl arbeitet auf einer Datei und braucht weder Endpoint noch Zertifikate; zudem ist er deprecated.' },
        { text: 'Nur `kubectl` – etcd-Dateien kann man nicht prüfen.', why: 'etcdutl/etcdctl prüfen Snapshot-Dateien direkt.' },
        { text: '`etcdctl endpoint status` – es zeigt den Inhalt der Datei.', why: '`endpoint status` fragt den **laufenden** etcd.' },
      ],
      correct: 0,
      hint: 'Welches Werkzeug arbeitet auf Dateien?',
      explain: 'Seit 3.5: `etcdctl` = laufender etcd, `etcdutl` = Dateien/Offline (`snapshot status/restore`). Die Altformen funktionieren noch, warnen aber.',
    },
    {
      id: 'm104-q3', kind: 'multi', concepts: ['etcdctl.api', 'etcdctl.tls', 'etcdctl.cmds'],
      prompt: 'Welche Aussagen sind richtig?',
      options: [
        { text: 'Bei kubeadm liegen die etcd-Zertifikate unter `/etc/kubernetes/pki/etcd/`; die Pfade stehen in `etcd.yaml`.', correct: true, why: 'Das Manifest nennt sie.' },
        { text: '`--cacert` muss die Cluster-CA `pki/ca.crt` sein.', correct: false, why: 'etcd nutzt bei kubeadm eine eigene CA (`pki/etcd/ca.crt`).' },
        { text: 'Kubernetes legt Objekte unter `/registry/<Art>/<Namespace>/<Name>` ab.', correct: true, why: 'z. B. `/registry/deployments/default/web`.' },
        { text: 'Mit `etcdctl put` lassen sich Objekte sicherer ändern als mit kubectl.', correct: false, why: 'Direktes Schreiben umgeht Validierung und Controller – gefährlich.' },
        { text: 'Ab etcdctl 3.4 ist die v3-API Standard (`ETCDCTL_API=3` ist nicht mehr nötig).', correct: true, why: 'Setzen schadet aber nicht.' },
      ],
      hint: 'Denke an pki/etcd, /registry und die Standard-API.',
      explain: 'etcd hat eigene PKI-Dateien, speichert unter /registry und wird nur gelesen – nicht geschrieben.',
    },
  ],
  reward: { xp: 300, credits: 100, item: 'etcd-Schlüsselbund', lore: 'Du kennst jetzt den Schlüsselbund zum Gedächtnis von NEXUS: Endpoint, CA, Zertifikat, Schlüssel. Das Archiv ist geöffnet – für Backup und Restore.' },
  summary: [
    '`etcdctl` spricht mit dem **laufenden** etcd (v3-API, ab 3.4 Standard); Offline-Dateiarbeit (Snapshot status/restore) übernimmt ab 3.5 **`etcdutl`** (die etcdctl-Varianten sind deprecated).',
    'TLS-Pflicht: `--endpoints=https://127.0.0.1:2379`, `--cacert`, `--cert`, `--key` – bei kubeadm unter `/etc/kubernetes/pki/etcd/`, abzulesen im Manifest `etcd.yaml`. Fehlt etwas: nur „context deadline exceeded“.',
    'Abfragen: `member list`, `endpoint health|status`, `get /registry/… --prefix --keys-only`. Nur **lesen**; Objekte liegen unter `/registry/<Art>/<Namespace>/<Name>`.',
    'Quelle: Pfade `/etc/etcd/…` gelten für Handinstallationen; die Typos der Quelle (`ETCD_API`) siehe Backup-Mission.',
  ],
}
