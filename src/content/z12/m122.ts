import type { Mission } from '../../core/types'
import { apiManifest } from '../../core/auth'

const NODES = [{ name: 'controlplane', role: 'control-plane' as const }, { name: 'node01' }]
const MAN = '/etc/kubernetes/manifests/kube-apiserver.yaml'
const P = '/etc/kubernetes/pki'
const RESTART = ['mv /etc/kubernetes/manifests/kube-apiserver.yaml /tmp/', 'mv /tmp/kube-apiserver.yaml /etc/kubernetes/manifests/']

export const m122: Mission = {
  id: 'm-12-2', zoneId: 'z12', order: 2, title: 'Zertifikate prüfen: der Health Check', sourceId: '6.6', difficulty: 3, minutes: 55,
  alert: 'CERT-SCHMIEDE · Du bist neu im Team, und alle sagen: „Irgendetwas mit den Zertifikaten ist kaputt.“ Du machst einen vollständigen Gesundheitscheck – und behebst, was du findest.',
  briefing: 'Ein Cluster hat Dutzende Zertifikate. Du brauchst eine **Inventur** (welche Datei, welcher Name, welche SANs, welche CA, wie lange gültig) und **vier Prüfungen**: richtiger Name, nicht abgelaufen, von der richtigen CA, richtiger Pfad im Manifest. Bei kubeadm-Clustern hilft `kubeadm certs check-expiration`; wenn der API-Server nicht antwortet, bleiben `crictl logs` und `openssl`.',
  concepts: [
    { id: 'ch.inventory', title: 'Inventur aus den Manifesten', skill: 'security', summary: 'Wie wurde der Cluster gebaut? „Von Hand“: Dienste auf den Nodes (Logs: `journalctl -u etcd.service`); kubeadm: Static Pods in `/etc/kubernetes/manifests/`. Die **Startoptionen** der Komponenten nennen alle Zertifikatsdateien – daraus entsteht die Tabelle: Komponente, Datei, CN, SAN, O, Aussteller, Ablauf.' },
    { id: 'ch.fields', title: 'Zertifikat lesen', skill: 'security', summary: '`openssl x509 -in DATEI -noout -text`: **Subject** (CN/O), **Issuer** (kubeadm nennt die Cluster-CA `kubernetes`), **Validity** (`Not After`), **Subject Alternative Name**, **Key Usage**. Kurzformen: `-subject -issuer -dates -ext subjectAltName`.' },
    { id: 'ch.checks', title: 'Die vier Prüfungen', skill: 'security', summary: '(1) **Namen**: CN, SANs, Organisationen stimmen (besonders API-Server und kubelets). (2) **Ablauf**: nichts abgelaufen. (3) **Aussteller**: von der richtigen CA (etcd-Zertifikate von der etcd-CA!). (4) **Pfade** im Manifest stimmen.' },
    { id: 'ch.logs', title: 'Logs, wenn kubectl nicht geht', skill: 'security', summary: 'Läuft der API-Server oder etcd nicht, funktioniert `kubectl logs` nicht. Dann: `crictl ps -a` (die Quelle nutzt `docker ps -a`; moderne Cluster nutzen containerd) und `crictl logs CONTAINER-ID`. Bei Diensten ohne Container: `journalctl -u NAME -l`.' },
    { id: 'ch.renew', title: 'Erneuern und neu starten', skill: 'security', summary: '`kubeadm certs check-expiration` zeigt die Restlaufzeit, `kubeadm certs renew all` (oder einzeln) stellt neue Zertifikate aus. Die **laufenden Prozesse** laden sie aber erst nach einem **Neustart** (Static Pods: Manifest kurz herausnehmen und zurücklegen). kubeadm erneuert Zertifikate beim Control-Plane-Upgrade automatisch.' },
  ],
  theory: [
    {
      title: 'Die Inventur', level: 'basics',
      blocks: [
        { t: 'text', md: 'Du kannst ein Zertifikat nur prüfen, wenn du weißt, **dass** und **wo** es benutzt wird. Die Quelle baut dazu eine Tabelle; hier sind die wichtigsten Zeilen eines kubeadm-Clusters.' },
        { t: 'compare', head: ['Komponente', 'Datei', 'CN', 'Aussteller', 'Zweck'], rows: [
          ['kube-apiserver', '`apiserver.crt`', '`kube-apiserver`', '`kubernetes`', 'Serverzertifikat (mit allen SANs)'],
          ['kube-apiserver → kubelet', '`apiserver-kubelet-client.crt`', '`kube-apiserver-kubelet-client`', '`kubernetes`', 'Client: API-Server → kubelet'],
          ['kube-apiserver → etcd', '`apiserver-etcd-client.crt`', '`kube-apiserver-etcd-client`', '`etcd-ca`', 'Client: API-Server → etcd'],
          ['etcd', '`etcd/server.crt`, `etcd/peer.crt`', 'Hostname', '`etcd-ca`', 'Server und Peers'],
          ['CA', '`ca.crt`', '`kubernetes`', 'selbst', 'Vertrauensanker des Clusters'],
        ] },
        { t: 'callout', kind: 'source', title: 'Präzisierung zur Quelle', md: 'In der Quellentabelle steht für `apiserver-etcd-client.crt` als Aussteller `kubernetes` und `etcd/ca.crt` als „Client CA File“. In aktuellen kubeadm-Clustern stellt die **etcd-CA** (`etcd-ca`) das etcd-Clientzertifikat aus. Außerdem tragen `apiserver-kubelet-client` (`O=kubeadm:cluster-admins` seit 1.29, früher `system:masters`) und `apiserver-etcd-client` (`system:masters`) Gruppen – die Tabelle lässt sie teilweise leer. Der Hostname-SAN in der Quelle (`DNS:master`) hieß früher so; heute der Nodename (hier `controlplane`).' },
        { t: 'diagram', id: 'cert-health', caption: 'Wähle ein Fehlerbild – der Simulator führt `kubeadm certs check-expiration`, `kubectl get nodes` und die Reparatur wirklich aus.' },
      ],
    },
    {
      title: 'Zertifikat lesen und prüfen', level: 'advanced',
      blocks: [
        { t: 'code', lang: 'bash', code: 'ssh controlplane\ngrep -E "tls-|client-ca|etcd-|kubelet-client" /etc/kubernetes/manifests/kube-apiserver.yaml\nopenssl x509 -in /etc/kubernetes/pki/apiserver.crt -text -noout\nopenssl x509 -in /etc/kubernetes/pki/apiserver.crt -noout -subject -issuer -dates -ext subjectAltName\nopenssl verify -CAfile /etc/kubernetes/pki/ca.crt /etc/kubernetes/pki/apiserver.crt\nkubeadm certs check-expiration' },
        { t: 'steps', title: 'Die vier Prüfungen am Beispiel `apiserver.crt`', steps: [
          { title: '1 · Name', md: '`Subject: CN = kube-apiserver`; SAN enthält Hostname, `kubernetes`, `kubernetes.default.svc…`, `10.96.0.1`, Node-IP. Fehlt eine Adresse, scheitern Clients, die darüber verbinden.' },
          { title: '2 · Ablauf', md: '`Not After` in der Zukunft? Ein abgelaufenes Serverzertifikat lässt `kubectl` mit „certificate has expired or is not yet valid“ scheitern.' },
          { title: '3 · Aussteller', md: '`Issuer: CN = kubernetes` (Cluster-CA) – und der Schlüssel passt zu dieser CA (`openssl verify`). Ein Zertifikat „einer anderen CA gleichen Namens“ zeigt: `unknown authority (possibly because of "crypto/rsa: verification error"…)`.' },
          { title: '4 · Pfad', md: 'Zeigt `--tls-cert-file` auf die richtige Datei? (Mission 11-4: cert/key nicht vertauschen; `--etcd-cafile` = etcd-CA.)' },
        ] },
        { t: 'callout', kind: 'best', title: 'kubeadm kennt die Ablaufdaten', md: '`kubeadm certs check-expiration` listet alle Zertifikate (auch die in den kubeconfigs `admin.conf`, `scheduler.conf` …) mit Restlaufzeit und CA. `<invalid>` bedeutet: bereits abgelaufen. Standard: Blattzertifikate 1 Jahr, CAs 10 Jahre.' },
      ],
    },
    {
      title: 'Logs, wenn der Kern ausfällt', level: 'production',
      blocks: [
        { t: 'compare', head: ['Situation', 'Befehl'], rows: [
          ['Dienste „von Hand“ (systemd)', '`journalctl -u etcd.service -l`'],
          ['kubeadm, API-Server läuft', '`kubectl logs etcd-controlplane -n kube-system`'],
          ['kubeadm, API-Server/etcd down', 'auf dem Node: `crictl ps -a`, dann `crictl logs CONTAINER-ID`'],
        ] },
        { t: 'callout', kind: 'source', title: 'Veraltet: `docker ps -a`', md: 'Die Quelle zeigt `docker ps -a` / `docker logs ID`. Seit Kubernetes 1.24 (Entfernung von dockershim) laufen die Container mit **containerd**; die Entsprechung ist `crictl ps -a` / `crictl logs ID`. Sonst bleibt das Vorgehen gleich.' },
        { t: 'callout', kind: 'pitfall', title: 'Erneuert ≠ aktiv', md: '`kubeadm certs renew` schreibt neue Dateien. Der **laufende** API-Server präsentiert weiter das alte Zertifikat, bis er neu startet. Erst nach dem Neustart des Static Pods (Manifest heraus- und zurücklegen, oder das Manifest ändern) gilt das neue. Dasselbe gilt für etcd, scheduler und controller-manager. Die kubeconfig-Zertifikate (`admin.conf`) musst du außerdem an die Nutzer verteilen (`~/.kube/config`).' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm122-c1', kind: 'classify', concepts: ['ch.checks', 'ch.fields'],
      prompt: 'Welche der vier Prüfungen deckt jeder Befehl ab?',
      categories: ['Name (CN/SAN/O)', 'Ablauf', 'Aussteller / CA', 'Pfad im Manifest'],
      items: [
        { text: 'openssl x509 -in apiserver.crt -noout -ext subjectAltName', cat: 0, why: 'Zeigt die Namen im SAN.' },
        { text: 'openssl x509 -in apiserver.crt -noout -enddate', cat: 1, why: 'Zeigt `notAfter`.' },
        { text: 'kubeadm certs check-expiration', cat: 1, why: 'Listet Ablaufdatum und Restlaufzeit aller Zertifikate.' },
        { text: 'openssl verify -CAfile ca.crt apiserver.crt', cat: 2, why: 'Prüft, ob die CA das Zertifikat signiert hat.' },
        { text: 'grep etcd-cafile kube-apiserver.yaml', cat: 3, why: 'Zeigt, welche Datei als CA konfiguriert ist.' },
        { text: 'openssl x509 -in apiserver.crt -noout -issuer', cat: 2, why: 'Zeigt, wer das Zertifikat ausgestellt hat.' },
      ],
      hint: 'Was wird jeweils abgefragt: Namen, Zeit, CA oder Datei?',
      explain: 'Die vier Prüfungen sind unabhängig: Ein Zertifikat kann den richtigen Namen tragen und trotzdem abgelaufen oder von der falschen CA sein.',
    },
    {
      id: 'm122-c2', kind: 'lab', concepts: ['ch.renew', 'ch.checks', 'ch.logs'],
      prompt: '**Abgelaufen.** `kubectl get nodes` meldet einen Zertifikatsfehler. Verschaffe dir auf der Control Plane (`ssh controlplane`) mit `kubeadm certs check-expiration` einen Überblick, erneuere alle Zertifikate (`kubeadm certs renew all`) und starte den API-Server neu (Manifest aus `/etc/kubernetes/manifests/` herausnehmen und zurücklegen). Warte danach ab (`sleep 60`) und prüfe `kubectl get nodes`.',
      seed: { nodes: NODES, pki: { days: { apiserver: 30, 'etcd-peer': 20 } } },
      goals: [
        { text: 'Du hast die Ablaufdaten geprüft', goal: { t: 'ran', re: '^kubeadm certs check-expiration' } },
        { text: '`apiserver.crt` ist wieder gültig', goal: { t: 'pki', path: `${P}/apiserver.crt`, kind: 'cert', valid: true } },
        { text: 'Der API-Server präsentiert ein vertrauenswürdiges Zertifikat', goal: { t: 'tls', ok: true } },
        { text: 'Der API-Server läuft', goal: { t: 'apiup', up: true } },
      ],
      solution: ['kubectl get nodes', 'ssh controlplane', 'kubeadm certs check-expiration', 'kubeadm certs renew all', ...RESTART, 'exit', 'sleep 60', 'kubectl get nodes'],
      hint: '`<invalid>` in der Spalte RESIDUAL TIME heißt: abgelaufen. Nach `renew` ist der Prozess noch nicht neu gestartet – ohne Neustart präsentiert er weiter das alte Zertifikat.',
      explain: 'Abgelaufene Zertifikate: erkennen (`check-expiration`), erneuern (`certs renew`), **Komponenten neu starten**. Die Meldung von kubectl nennt den Ablaufzeitpunkt – sie ist ein klarer Hinweis auf die Zeit-Prüfung (2).',
    },
    {
      id: 'm122-c3', kind: 'lab', concepts: ['ch.checks', 'ch.fields', 'ch.renew'],
      prompt: '**Ein Name fehlt.** Das API-Server-Zertifikat ist gültig, aber `kubectl` lehnt es ab. Lies mit `openssl x509 -in /etc/kubernetes/pki/apiserver.crt -noout -ext subjectAltName` auf der Control Plane, was im SAN steht. Stelle das Zertifikat neu aus: Dateien `apiserver.crt` und `apiserver.key` entfernen, dann `kubeadm init phase certs apiserver --apiserver-cert-extra-sans=api.example.com`. Starte den API-Server neu und prüfe `kubectl get nodes`.',
      seed: { nodes: NODES, pki: { noSan: ['apiserver'] } },
      goals: [
        { text: 'Du hast das SAN gelesen', goal: { t: 'ran', re: '^openssl x509 -in /etc/kubernetes/pki/apiserver\\.crt .*subjectAltName' } },
        { text: 'Das neue Zertifikat trägt `api.example.com` und die Node-IP im SAN', goal: { t: 'pki', path: `${P}/apiserver.crt`, kind: 'cert', san: ['DNS:api.example.com', 'IP Address:192.168.49.2', 'DNS:kubernetes.default.svc'], verifies: `${P}/ca.crt` } },
        { text: 'Der laufende API-Server präsentiert es (Name 192.168.49.2 passt)', goal: { t: 'tls', ok: true, host: '192.168.49.2' } },
      ],
      solution: ['kubectl get nodes', 'ssh controlplane', `openssl x509 -in ${P}/apiserver.crt -noout -ext subjectAltName`, `rm ${P}/apiserver.crt ${P}/apiserver.key`, 'kubeadm init phase certs apiserver --apiserver-cert-extra-sans=api.example.com', ...RESTART, 'exit', 'sleep 60', 'kubectl get nodes'],
      hint: 'kubeadm überschreibt vorhandene Zertifikate nie („Using existing …“). Lösche die beiden Dateien zuerst.',
      explain: 'Ein Zertifikat ohne SAN fällt bei Go-Clients durch (`certificate relies on legacy Common Name field`). `kubeadm init phase certs apiserver --apiserver-cert-extra-sans` erzeugt es neu – inklusive aller Standardnamen; danach braucht der API-Server einen Neustart.',
    },
    {
      id: 'm122-c4', kind: 'lab', concepts: ['ch.logs', 'ch.checks', 'ch.inventory'],
      prompt: '**kubectl ist tot.** `kubectl get nodes` wird verweigert. Gehe auf die Control Plane, finde mit `crictl ps -a` und `crictl logs a1b2c3d4e52` die Ursache, prüfe mit `openssl verify`, welche CA das etcd-Zertifikat (`/etc/kubernetes/pki/etcd/server.crt`) wirklich ausgestellt hat, und korrigiere den Pfad `--etcd-cafile` im Manifest. Warte, bis `kubectl get nodes` wieder antwortet.',
      seed: { nodes: [{ name: 'controlplane', role: 'control-plane', manifests: { 'kube-apiserver.yaml': apiManifest({ remove: ['etcd-cafile'], flags: [`--etcd-cafile=${P}/ca.crt`] }) } }, { name: 'node01' }] },
      goals: [
        { text: 'Du hast das Container-Log gelesen', goal: { t: 'ran', re: '^crictl logs \\S+' } },
        { text: 'Du hast das etcd-Zertifikat gegen die CAs geprüft', goal: { t: 'ran', re: '^openssl verify -CAfile \\S+ /etc/kubernetes/pki/etcd/server\\.crt' } },
        { text: '`--etcd-cafile` zeigt auf die etcd-CA', goal: { t: 'flag', name: 'etcd-cafile', re: 'etcd/ca\\.crt$' } },
        { text: 'Der API-Server läuft', goal: { t: 'apiup', up: true } },
      ],
      solution: ['kubectl get nodes', 'ssh controlplane', 'crictl ps -a', 'crictl logs a1b2c3d4e52', `openssl verify -CAfile ${P}/ca.crt ${P}/etcd/server.crt`, `openssl verify -CAfile ${P}/etcd/ca.crt ${P}/etcd/server.crt`, `sed -i 's#--etcd-cafile=${P}/ca.crt#--etcd-cafile=${P}/etcd/ca.crt#' ${MAN}`, 'exit', 'sleep 60', 'kubectl get nodes'],
      hint: 'Das Log nennt „certificate signed by unknown authority“. Bei etcd hat die **etcd-CA** unterschrieben, nicht die Cluster-CA.',
      explain: 'Der API-Server vertraut dem etcd-Zertifikat nur, wenn `--etcd-cafile` auf die CA zeigt, die es signiert hat (`etcd/ca.crt`). Merke: Prüfung 3 (Aussteller) und 4 (Pfad) greifen ineinander.',
    },
    {
      id: 'm122-c5', kind: 'terminal', concepts: ['ch.renew', 'ch.inventory'],
      prompt: 'Zeige auf der Control Plane die Restlaufzeit **aller** Zertifikate des kubeadm-Clusters auf einen Blick.',
      accept: ['^(sudo )?kubeadm certs check-expiration$'],
      example: 'kubeadm certs check-expiration',
      output: 'CERTIFICATE                EXPIRES                  RESIDUAL TIME   CERTIFICATE AUTHORITY   EXTERNALLY MANAGED\nadmin.conf                 Jun 01, 2027 09:00 UTC   364d            ca                      no\napiserver                  Jun 01, 2027 09:00 UTC   364d            ca                      no\n…',
      near: [{ re: '^kubeadm certs renew', msg: '`renew` erneuert; zum **Anzeigen** nimmst du `check-expiration`.' }],
      hint: '`kubeadm certs …`',
      explain: '`kubeadm certs check-expiration` listet alle Zertifikate (auch die in den kubeconfigs) und die CAs mit Ablaufdatum.',
    },
    {
      id: 'm122-c6', kind: 'order', concepts: ['ch.checks', 'ch.logs', 'ch.renew'],
      prompt: 'Ordne die Schritte eines Zertifikats-Health-Checks.',
      items: ['Wissen, wie der Cluster gebaut wurde (kubeadm → Static Pods)', 'Zertifikatsdateien aus den Manifesten sammeln', 'Subject, Issuer, SAN und Ablauf jeder Datei prüfen', 'Bei Auffälligkeiten Logs lesen (crictl logs / kubectl logs)', 'Fehler beheben (erneuern, Pfad/CA korrigieren) und Komponenten neu starten'],
      hint: 'Erst verstehen und inventarisieren, dann prüfen, dann reparieren.',
      explain: 'Ohne Inventur prüfst du blind; ohne Neustart wirkt die Reparatur nicht.',
    },
  ],
  quiz: [
    {
      id: 'm122-q1', kind: 'diagnose', concepts: ['ch.renew', 'ch.checks', 'ch.logs'],
      prompt: 'Nach dem Erneuern bleibt der Fehler. Warum?',
      scenario: 'Das API-Server-Zertifikat war abgelaufen; ein Kollege hat `kubeadm certs renew apiserver` ausgeführt. kubectl meldet weiterhin „certificate has expired“.',
      needClues: 2,
      commands: [
        { label: 'openssl x509 -in /etc/kubernetes/pki/apiserver.crt -noout -enddate', re: '^openssl x509 -in /etc/kubernetes/pki/apiserver\\.crt -noout -enddate$', out: 'notAfter=Jun  1 09:00:00 2027 GMT', clue: true },
        { label: 'kubectl get nodes', re: '^kubectl get nodes$', out: 'Unable to connect to the server: tls: failed to verify certificate: x509: certificate has expired or is not yet valid: current time 2026-06-01 09:12:00 +0000 UTC is after 2026-05-20 09:00:00 +0000 UTC', clue: true },
        { label: 'crictl ps', re: '^crictl ps$', out: 'kube-apiserver   Running   2 days ago   (seit 2 Tagen ohne Neustart)', clue: true },
        { label: 'systemctl status kubelet', re: '^systemctl status kubelet$', out: 'Active: active (running)' },
      ],
      question: 'Was ist die Ursache?',
      options: [
        { text: 'Die Datei ist neu, aber der laufende API-Server hält noch das alte Zertifikat im Speicher; er muss neu starten (Manifest heraus- und zurücklegen).', why: '' },
        { text: 'Das kubelet ist abgelaufen.', why: 'Das kubelet läuft; der Fehler betrifft das Serverzertifikat.' },
        { text: 'Das neue Zertifikat ist von der falschen CA.', why: '`renew` benutzt die Cluster-CA; der Fehler nennt „expired“, nicht „unknown authority“.' },
        { text: '`kubeadm certs renew` muss mit `--force` wiederholt werden.', why: 'Das Zertifikat ist schon erneuert (notAfter 2027).' },
      ],
      correct: 0,
      hint: 'Die Datei zeigt 2027, die Verbindung nennt noch das alte Ablaufdatum.',
      explain: 'Prozesse lesen Zertifikate beim Start. Nach `renew` müssen API-Server, controller-manager, scheduler und etcd neu starten – bei Static Pods genügt es, das Manifest kurz zu entfernen.',
    },
    {
      id: 'm122-q2', kind: 'choice', concepts: ['ch.logs', 'ch.inventory'],
      prompt: 'Der API-Server und `kubectl` sind ausgefallen. Wie liest du die Logs der etcd-Komponente eines kubeadm-Clusters?',
      options: [
        { text: 'Auf dem Control-Plane-Node: `crictl ps -a`, dann `crictl logs CONTAINER-ID`.', why: '' },
        { text: '`kubectl logs etcd-controlplane -n kube-system`.', why: 'kubectl braucht den API-Server – der ist ausgefallen.' },
        { text: '`journalctl -u etcd.service`.', why: 'In kubeadm läuft etcd als Container, nicht als systemd-Dienst.' },
        { text: '`docker logs ID`.', why: 'Seit 1.24 gibt es kein dockershim mehr; Container laufen unter containerd (`crictl`).' },
      ],
      correct: 0,
      hint: 'Static Pod ohne API-Server: eine Ebene tiefer.',
      explain: 'Die Quelle nennt `docker ps -a`; heute `crictl`. `journalctl -u` passt für „von Hand“ installierte Dienste.',
    },
    {
      id: 'm122-q3', kind: 'multi', concepts: ['ch.fields', 'ch.checks', 'ch.renew'],
      prompt: 'Welche Aussagen zum Health Check sind richtig?',
      options: [
        { text: 'Die Namen im SAN des API-Servers müssen alle Adressen enthalten, über die er erreicht wird.', correct: true, why: 'Sonst scheitert die Hostnamenprüfung.' },
        { text: 'Das Ablaufdatum steht im Feld `Not After` (`-enddate`).', correct: true, why: 'Gültigkeit = Not Before … Not After.' },
        { text: 'Ein Zertifikat mit dem Aussteller-Namen `kubernetes` stammt immer von der Cluster-CA des Clusters.', correct: false, why: 'Der Name genügt nicht – die Signatur muss zur CA passen (`openssl verify`).' },
        { text: 'Erneuerte Zertifikate gelten sofort für laufende Komponenten.', correct: false, why: 'Erst nach Neustart.' },
        { text: '`kubeadm certs check-expiration` zeigt auch Zertifikate, die in kubeconfig-Dateien eingebettet sind.', correct: true, why: 'Z. B. `admin.conf`, `scheduler.conf`.' },
      ],
      hint: 'Namen ≠ Signatur; Dateien ≠ laufender Prozess.',
      explain: 'Name, Zeit, Aussteller, Pfad – und der Neustart, damit die Reparatur wirkt.',
    },
  ],
  reward: { xp: 500, credits: 160, item: 'Prüflupe', lore: 'Du liest Zertifikate wie Röntgenbilder: Name, Ablauf, Aussteller, Pfad – und du weißt, dass eine Reparatur erst nach dem Neustart zählt.' },
  summary: [
    '**Inventur**: Zertifikatsdateien stehen in den Startoptionen der Komponenten (kubeadm: Manifeste unter `/etc/kubernetes/manifests/`).',
    '**Vier Prüfungen**: Namen (CN/SAN/O) · Ablauf (`Not After`) · Aussteller/CA (`openssl verify`) · Pfade im Manifest.',
    '`kubeadm certs check-expiration` (`<invalid>` = abgelaufen), `kubeadm certs renew all`, danach **Komponenten neu starten**.',
    'Fällt der Kern aus: `crictl ps -a` / `crictl logs` (nicht mehr `docker`); `journalctl -u` nur für systemd-Dienste.',
    'Typische Fehlerbilder: *expired*, *unknown authority (… verification error)*, *legacy Common Name field / not valid for IP*, *unknown authority bei etcd* (falsche CA im Flag).',
  ],
}
