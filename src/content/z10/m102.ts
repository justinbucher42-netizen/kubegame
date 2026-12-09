import type { Mission } from '../../core/types'

const NODES = [{ name: 'controlplane', role: 'control-plane' as const }, { name: 'node01' }, { name: 'node02' }]

export const m102: Mission = {
  id: 'm-10-2', zoneId: 'z10', order: 2, title: 'Kubernetes-Versionen und Version-Skew', sourceId: '5.2', difficulty: 2, minutes: 25,
  alert: 'WARTUNGSDOCK · Das Inventar zeigt drei verschiedene kubelet-Versionen im Cluster. Bevor jemand ein Upgrade startet, muss klar sein, was erlaubt ist – und was nicht.',
  briefing: 'Kubernetes-Versionen haben die Form **major.minor.patch**. Neue **Minor**-Versionen erscheinen etwa dreimal im Jahr; nur die jüngsten drei werden mit Patches versorgt. Im Cluster dürfen die Komponenten **unterschiedliche** Versionen haben – in festen Grenzen (**Version-Skew**). Diese Grenzen bestimmen die Reihenfolge jedes Upgrades.',
  concepts: [
    { id: 'ver.semver', title: 'Versionsschema und Releases', skill: 'operations', summary: '`v1.30.2` = **major.minor.patch**. Patches bringen Fehler- und Sicherheitskorrekturen, **Minor**-Releases neue Funktionen (etwa 3 pro Jahr), Major ist seit 1.0 (2015) unverändert. Features durchlaufen **Alpha** (standardmäßig aus, kann fehlerhaft sein), **Beta** und **GA/Stable**. Die Quelle sagt „beta = standardmäßig aktiviert“ – für neue Beta-**APIs** gilt seit 1.24 das Gegenteil (aus, per Flag einschaltbar).' },
    { id: 'ver.skew', title: 'Version-Skew der Komponenten', skill: 'operations', summary: 'Nichts darf **neuer** sein als der **kube-apiserver**. controller-manager und scheduler dürfen **1 Minor** älter sein, **kubelet** und **kube-proxy** bis zu **3** (früher 2), **kubectl** ±**1**. Die Quelle widerspricht sich hier („one version lower“ und „x-2“) – maßgeblich ist die offizielle Skew-Richtlinie.' },
    { id: 'ver.support', title: 'Unterstützte Versionen', skill: 'operations', summary: 'Der Upstream pflegt die **drei jüngsten Minor-Versionen** (Release-Branches, ca. 14 Monate Patch-Support je Minor). Wer weiter zurückliegt, bekommt keine Sicherheitskorrekturen mehr. Upgrades gehen **eine Minor-Version nach der anderen** – Patch-Sprünge sind frei.' },
    { id: 'ver.cli', title: 'Versionen im Cluster lesen', skill: 'operations', summary: '`kubectl version` zeigt **Client** und **Server** (= kube-apiserver). `kubectl get nodes` zeigt in `VERSION` die **kubelet**-Version je Node – **nicht** die der Control-Plane-Komponenten. `kubeadm version` zeigt die Version des Werkzeugs. **etcd** und **CoreDNS** haben eigene Versionen (siehe Release Notes).' },
  ],
  theory: [
    {
      title: 'Versionsnummern und Release-Zyklus', level: 'basics',
      blocks: [
        { t: 'code', lang: 'bash', code: 'kubectl get nodes\nNAME           STATUS   ROLES           AGE   VERSION\ncontrolplane   Ready    control-plane   2d    v1.30.0     # kubelet-Version!\nnode01         Ready    <none>          2d    v1.29.5\n\nkubectl version\nClient Version: v1.30.0\nServer Version: v1.30.0                                  # kube-apiserver' },
        { t: 'compare', head: ['Teil', 'Beispiel `v1.30.2`', 'Bedeutung'], rows: [
          ['major', '1', 'seit dem ersten Release (1.0, Juli 2015) unverändert'],
          ['minor', '30', 'neue Funktionen, API-Änderungen; ca. 3 Releases pro Jahr'],
          ['patch', '2', 'Fehler-/Sicherheitskorrekturen, voll kompatibel'],
        ] },
        { t: 'text', md: 'Funktionen reifen von **Alpha** (aus, kann fehlerhaft sein) über **Beta** (gut getestet) zu **GA/Stable**. Das Kubernetes-Release-Archiv bietet die Binärdateien aller Komponenten – sie tragen **dieselbe Version**. Ausnahmen sind **etcd** und **CoreDNS**: eigene Projekte mit eigenen Versionen; die Release Notes nennen die passenden.' },
        { t: 'callout', kind: 'source', title: 'Korrekturen und Aktualität', md: '„Neueste Version 1.29 (Februar 2024)“ ist längst überholt – prüfe den aktuellen Stand auf kubernetes.io. Beta: Die Quelle sagt, Beta-Funktionen seien **standardmäßig aktiviert**; seit **1.24** sind neue Beta-**APIs** standardmäßig **aus** (Beta-**Funktionen** hinter Feature Gates bleiben meist an). Außerdem werden Binärdateien heute von `dl.k8s.io` bzw. per Paketmanager bezogen, und der Rollenname „master“ heißt **control-plane**.' },
      ],
    },
    {
      title: 'Version-Skew: wer darf wie alt sein?', level: 'advanced',
      blocks: [
        { t: 'callout', kind: 'why', title: 'Warum das wichtig ist', md: 'Alle Komponenten sprechen mit dem **kube-apiserver**. Damit man Cluster im Betrieb **stückweise** upgraden kann, toleriert Kubernetes begrenzt unterschiedliche Versionen – aber nur **nach unten**: nichts darf neuer sein als der API-Server.' },
        { t: 'diagram', id: 'skew-matrix', caption: 'Wähle die Version des kube-apiserver und sieh, welche Versionen jede Komponente haben darf – und welche Kombinationen verboten sind.' },
        { t: 'compare', head: ['Komponente', 'Erlaubt relativ zum kube-apiserver (Version n)'], rows: [
          ['kube-apiserver', 'weitere Instanzen in HA-Setups: n oder n−1'],
          ['kube-controller-manager, kube-scheduler', 'n oder n−1 – **nie neuer**'],
          ['kubelet', 'n … n−3 (bis 1.27: n−2) – **nie neuer**'],
          ['kube-proxy', 'n … n−3 – **nie neuer**; zum kubelet höchstens ±3'],
          ['kubectl', 'n−1 … n+1'],
        ] },
        { t: 'callout', kind: 'source', title: 'Fehler in der Quelle', md: 'Die Quelle schreibt zuerst, controller-manager und scheduler dürften „**one version lower**“ sein, und dann „**x−2**“ für controller-manager, scheduler, kubelet und kube-proxy. Beides zugleich geht nicht: controller-manager/scheduler sind auf **n−1** begrenzt. Für kubelet/kube-proxy nennt die Quelle x−2 – seit Kubernetes **1.28** gilt **n−3** (der Beispiel-Cluster 1.10 mit kubelet 1.8 stammt aus einer alten Zeit). Die Richtlinie ändert sich: prüfe die Version Skew Policy deiner Release.' },
        { t: 'callout', kind: 'best', title: 'Praktische Folge: die Upgrade-Reihenfolge', md: '**1.** kube-apiserver (und etcd) → **2.** controller-manager, scheduler → **3.** kubelet und kube-proxy auf den Nodes → **4.** kubectl (hat ±1 Spielraum). Genau diese Reihenfolge macht ein Upgrade im laufenden Betrieb möglich (nächste Mission).' },
      ],
    },
    {
      title: 'Wie lange gilt eine Version?', level: 'advanced',
      blocks: [
        { t: 'text', md: 'Der Upstream pflegt die **drei jüngsten Minor-Versionen**: Ist 1.32 aktuell, gibt es Patches für 1.32, 1.31 und 1.30. Erscheint 1.33, fällt 1.30 heraus. Bleibst du länger auf einer alten Version, bekommst du **keine Sicherheitskorrekturen** mehr. Auch Cloud-Anbieter koppeln ihre Support-Fenster daran.' },
        { t: 'callout', kind: 'pitfall', title: 'Nicht überspringen', md: 'Die Quelle empfiehlt zu Recht: **eine Minor-Version nach der anderen** (1.28 → 1.29 → 1.30), **nicht** 1.28 → 1.30. Das gilt für Control Plane und für kubeadm (`kubeadm upgrade apply` lehnt Sprünge ab). **Patch**-Versionen darfst du überspringen (1.29.2 → 1.29.6).' },
        { t: 'code', lang: 'bash', code: 'kubeadm version -o short                 # Werkzeug (muss zur Ziel-Version passen)\nkubectl version                          # Client + kube-apiserver\nkubectl get nodes -o wide                # kubelet-Version je Node\nkubectl get pods -n kube-system -o wide  # Control-Plane- und Add-on-Pods (Image-Tags!)' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm102-c1', kind: 'terminal', concepts: ['ver.cli'],
      prompt: 'Zeige die Version des **kube-apiserver** („Server Version“) und deines kubectl („Client Version“) mit einem Befehl.',
      accept: ['^kubectl version$', '^kubectl version -o (yaml|json)$', '^kubectl version --output[= ](yaml|json)$'],
      example: 'kubectl version',
      output: 'Client Version: v1.30.0\nKustomize Version: v5.0.4-0.20230601165947-6ce0bf390ce3\nServer Version: v1.30.0',
      near: [{ re: '^kubectl get nodes', msg: '`get nodes` zeigt die **kubelet**-Version der Nodes, nicht die Version des API-Servers.' }, { re: '^kubeadm version', msg: '`kubeadm version` zeigt die Version des **Werkzeugs** (und läuft auf einem Node), nicht die des Servers.' }],
      hint: 'Ein Unterbefehl von kubectl, der Client **und** Server nennt.',
      explain: '`kubectl version` fragt den kube-apiserver nach seiner Version (Server Version). `get nodes` dagegen zeigt die Versionen der **kubelets**.',
    },
    {
      id: 'm102-c2', kind: 'classify', concepts: ['ver.skew'],
      prompt: 'Der **kube-apiserver** ist Version **1.30**. Ist diese Komponenten-Version erlaubt?',
      categories: ['erlaubt', 'nicht erlaubt'],
      items: [
        { text: 'kube-controller-manager 1.29', cat: 0, why: 'Eine Minor-Version älter ist erlaubt.' },
        { text: 'kube-scheduler 1.28', cat: 1, why: 'Scheduler und controller-manager dürfen nur **eine** Minor-Version zurückliegen (n−1).' },
        { text: 'kubelet 1.27', cat: 0, why: 'Drei Minor-Versionen zurück sind für kubelet erlaubt (ab 1.28; früher zwei).' },
        { text: 'kubelet 1.31', cat: 1, why: 'Nichts darf **neuer** sein als der API-Server.' },
        { text: 'kubectl 1.31', cat: 0, why: 'kubectl darf ±1 abweichen – auch neuer.' },
        { text: 'kubectl 1.32', cat: 1, why: 'Zwei Minor-Versionen Abstand sind für kubectl zu viel.' },
        { text: 'kube-proxy 1.26', cat: 1, why: 'Vier Minor-Versionen zurück überschreitet das Limit von drei.' },
        { text: 'kube-controller-manager 1.31', cat: 1, why: 'Neuer als der API-Server – nie erlaubt.' },
      ],
      hint: 'Merke: nie neuer als der API-Server; controller-manager/scheduler −1; kubelet/kube-proxy −3; kubectl ±1.',
      explain: 'Der API-Server ist die Referenz. Control-Plane-Komponenten dürfen eine Version zurückliegen, Node-Komponenten bis zu drei, der Client ±1.',
    },
    {
      id: 'm102-c3', kind: 'fill', concepts: ['ver.semver', 'ver.cli'],
      prompt: 'Lies die Ausgabe von `kubectl get nodes` richtig: `node01 Ready <none> 2d v1.29.5`.',
      template: 'Die Spalte VERSION zeigt die Version des {0}.\nMajor = {1}, Minor = {2}, Patch = {3}.\nEine neue Funktion erwartet man in einem neuen {4}-Release.',
      blanks: [
        { options: ['kubelet', 'kube-apiserver', 'kubectl'], correct: 0, why: '`get nodes` zeigt die vom kubelet gemeldete Version – nicht die der Control Plane.' },
        { options: ['1', '29', '5'], correct: 0, why: 'v**1**.29.5 – die erste Zahl ist Major.' },
        { options: ['29', '1', '5'], correct: 0, why: 'v1.**29**.5 – die zweite Zahl ist Minor.' },
        { options: ['5', '29', '1'], correct: 0, why: 'v1.29.**5** – die dritte Zahl ist Patch.' },
        { options: ['Minor', 'Patch', 'Major'], correct: 0, why: 'Neue Funktionen kommen mit **Minor**-Releases; Patches enthalten nur Korrekturen.' },
      ],
      hint: 'Drei Zahlen: major.minor.patch; `get nodes` fragt die Nodes, nicht den API-Server.',
      explain: 'Versionsnummern sind dreiteilig; die Node-Spalte zeigt die kubelet-Version. Neue Features = neues Minor-Release.',
    },
    {
      id: 'm102-c4', kind: 'order', concepts: ['ver.skew'],
      prompt: 'In welcher Reihenfolge werden die Komponenten bei einem Cluster-Upgrade angehoben (jede Stufe darf dem API-Server nur **folgen**, nie vorauseilen)?',
      items: [
        'kube-apiserver (zuerst: nichts darf neuer sein als er)',
        'kube-controller-manager und kube-scheduler',
        'kubelet und kube-proxy auf den Nodes',
        'kubectl (hat ±1 Spielraum, kann jederzeit nachziehen)',
      ],
      hint: 'Wer die Referenz ist, geht voran; die Clients folgen.',
      explain: 'Weil keine Komponente neuer als der kube-apiserver sein darf, wird er zuerst aktualisiert; die Node-Komponenten folgen, solange sie im Skew-Fenster liegen.',
    },
    {
      id: 'm102-c5', kind: 'lab', concepts: ['ver.cli', 'ver.skew'],
      prompt: 'Erstelle ein **Versions-Inventar**: Der Cluster hat gemischte Versionen. Lies die **kubelet**-Versionen aller Nodes (`kubectl get nodes`), die Version des **API-Servers** (`kubectl version`) und die Version des **kubeadm**-Werkzeugs auf dem Control-Plane-Node (`ssh controlplane`, `kubeadm version -o short`, `exit`).',
      seed: { nodes: NODES, ops: { version: 'v1.30.0', nodes: { node01: { kubelet: 'v1.29.5' }, node02: { kubelet: 'v1.28.9' } } } },
      goals: [
        { text: 'kubelet-Versionen der Nodes gelesen', goal: { t: 'ran', re: '^kubectl get nodes( -o wide)?$' } },
        { text: 'Version des API-Servers gelesen', goal: { t: 'ran', re: '^kubectl version' } },
        { text: 'kubeadm-Version auf dem Control-Plane-Node gelesen', goal: { t: 'ran', re: '^kubeadm version' } },
      ],
      solution: ['kubectl get nodes', 'kubectl version', 'ssh controlplane', 'kubeadm version -o short', 'exit'],
      hint: '`kubeadm` gibt es nur auf den Nodes – erst `ssh`, dann der Befehl.',
      explain: 'Drei Quellen, drei Aussagen: `get nodes` (kubelets), `kubectl version` (API-Server), `kubeadm version` (Werkzeug). Hier: API 1.30, kubelet 1.30/1.29/1.28 – alle im Skew-Fenster (≤ 3 Minor zurück), aber node02 sollte beim nächsten Upgrade zuerst mitziehen.',
    },
  ],
  quiz: [
    {
      id: 'm102-q1', kind: 'diagnose', concepts: ['ver.skew', 'ver.support'],
      prompt: 'Das Team will auf Kubernetes 1.31 upgraden. Bewerte die Ausgangslage.',
      scenario: 'Cluster mit controlplane, node01, node02. Geplant: Upgrade der Control Plane auf 1.31.',
      needClues: 2,
      commands: [
        { label: 'kubectl version', re: '^kubectl version$', out: 'Client Version: v1.30.1\nServer Version: v1.30.1', clue: true },
        { label: 'kubectl get nodes', re: '^kubectl get nodes$', out: 'NAME           STATUS   ROLES           AGE   VERSION\ncontrolplane   Ready    control-plane   40d   v1.30.1\nnode01         Ready    <none>          40d   v1.30.1\nnode02         Ready    <none>          40d   v1.26.4', clue: true },
        { label: 'kubectl get pods -A', re: '^kubectl get pods( -A| --all-namespaces)$', out: 'NAMESPACE     NAME                 READY   STATUS\nkube-system   coredns-7db6d8ff4d   1/1     Running' },
      ],
      question: 'Was ist das Problem?',
      options: [
        { text: '`node02` (kubelet 1.26) liegt **vier** Minor-Versionen hinter dem API-Server 1.30 – das überschreitet das Skew-Limit (n−3), und nach dem Control-Plane-Upgrade auf 1.31 wären es fünf. Zuerst den Node aufholen (oder ersetzen).', why: '' },
        { text: 'Der Client (kubectl 1.30.1) ist zu neu für den Server.', why: 'Client und Server sind identisch – das ist unkritisch.' },
        { text: '1.30 → 1.31 darf wegen der Patch-Version 1.30.1 nicht erfolgen.', why: 'Patch-Versionen spielen für Minor-Upgrades keine Rolle.' },
        { text: 'Nichts: kubelets dürfen beliebig alt sein, solange der API-Server läuft.', why: 'Nur bis n−3 – dahinter ist der Betrieb nicht mehr unterstützt.' },
      ],
      correct: 0,
      hint: 'Vergleiche die VERSION-Spalte mit der Server-Version und zähle die Minor-Abstände.',
      explain: 'kubelet darf höchstens drei Minor-Versionen hinter dem API-Server liegen. node02 (1.26) ist bei Server 1.30 schon außerhalb – ein Upgrade der Control Plane würde es verschlimmern. Lösung: Node drainen und Stück für Stück anheben oder durch einen neuen Node mit passender Version ersetzen.',
    },
    {
      id: 'm102-q2', kind: 'choice', concepts: ['ver.support', 'ver.skew'],
      prompt: 'Der aktuelle Upstream-Release ist 1.32. Dein Cluster läuft auf 1.29. Was stimmt?',
      options: [
        { text: '1.29 bekommt **keine** Patches mehr (nur 1.32, 1.31, 1.30 werden gepflegt). Das Upgrade führt Schritt für Schritt über 1.30 und 1.31.', why: '' },
        { text: '1.29 wird noch gepflegt; man kann direkt auf 1.32 springen.', why: 'Es werden nur drei Minor-Versionen gepflegt, und Sprünge über Minor-Versionen werden nicht unterstützt.' },
        { text: 'Man kann direkt von 1.29 auf 1.31 springen, aber nicht weiter.', why: 'Pro Upgrade genau **eine** Minor-Version.' },
        { text: 'Beim Upgrade wird automatisch auf die letzte Minor-Version angehoben.', why: 'Das Zielversion wählt man ausdrücklich (`kubeadm upgrade apply v1.30.x`).' },
      ],
      correct: 0,
      hint: 'Drei gepflegte Minor-Versionen; Upgrades nur eine Stufe.',
      explain: 'Der Upstream pflegt die drei jüngsten Minor-Versionen. Wer zurückliegt, holt sie Stufe für Stufe auf: 1.29 → 1.30 → 1.31 → 1.32.',
    },
    {
      id: 'm102-q3', kind: 'multi', concepts: ['ver.semver', 'ver.skew', 'ver.cli'],
      prompt: 'Welche Aussagen sind richtig?',
      options: [
        { text: 'etcd und CoreDNS haben eigene Versionsnummern; die Release Notes nennen die passenden.', correct: true, why: 'Eigenständige Projekte.' },
        { text: '`kubectl get nodes` zeigt die Version der Control-Plane-Komponenten.', correct: false, why: 'Es zeigt die **kubelet**-Version jedes Nodes.' },
        { text: 'Ein kubectl 1.31 darf mit einem 1.30-API-Server arbeiten.', correct: true, why: 'kubectl darf ±1 abweichen.' },
        { text: 'Patch-Versionen dürfen übersprungen werden, Minor-Versionen nicht.', correct: true, why: 'Pro Upgrade eine Minor-Stufe; Patches (1.29.2 → 1.29.6) sind frei.' },
        { text: 'Alpha-Funktionen sind standardmäßig aktiviert.', correct: false, why: 'Alpha ist standardmäßig **aus** und kann fehlerhaft sein.' },
      ],
      hint: 'Denke an den Unterschied zwischen get nodes und version, und an die Skew-Regeln.',
      explain: 'Skew-Regeln, Alpha/Beta/GA und die getrennten Versionen von etcd/CoreDNS sind die Kerne des Versionsmodells.',
    },
  ],
  reward: { xp: 260, credits: 80, item: 'Versions-Kompass', lore: 'Du kennst die Spielregeln des Versionsmodells: Keiner darf dem API-Server vorauseilen, und jede Stufe gilt nur einen Schritt. Das Upgrade kann geplant werden.' },
  summary: [
    '**major.minor.patch**: Minor ≈ 3× pro Jahr, Patches sind kompatibel; Alpha (aus) → Beta → GA. Die jüngsten **drei** Minor-Versionen werden gepflegt.',
    '**Skew**: nichts neuer als der kube-apiserver; controller-manager/scheduler **n−1**; kubelet/kube-proxy **n−3** (früher n−2); kubectl **±1**. (Die Quelle widerspricht sich hier.)',
    'Upgrades: **eine Minor-Version nach der anderen**, Patches frei; Reihenfolge: apiserver → controller-manager/scheduler → kubelet/kube-proxy → kubectl.',
    '`kubectl version` = Server (apiserver); `kubectl get nodes` = **kubelet**; `kubeadm version` = Werkzeug; etcd/CoreDNS haben eigene Versionen.',
  ],
}
