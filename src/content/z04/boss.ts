import type { Boss } from '../../core/types'

const WEB = 'apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: web\nspec:\n  replicas: 3\n  selector:\n    matchLabels:\n      app: web\n  template:\n    metadata:\n      labels:\n        app: web\n    spec:\n      containers:\n      - name: nginx\n        image: nginx:1.18\n'

export const boss04: Boss = {
  zoneId: 'z04',
  name: 'DRIFT-DÄMON Δ-4',
  tagline: 'Er verändert nachts den Cluster – und lässt die Manifeste unschuldig aussehen.',
  intro: 'In der Werkstatt stimmt nichts mehr mit den Dateien überein: Replikazahlen springen, Felder tauchen auf, ein neuer Cluster hängt in NotReady. Der Drift-Dämon lebt von der Lücke zwischen Datei, Live-Objekt und Erinnerung. Nur wer imperative und deklarative Werkzeuge, den Drei-Wege-Vergleich und den kubeadm-Bootstrap sicher beherrscht, kann ihn bannen.',
  stages: [
    {
      title: 'Phase 1 · Das Feld, das niemand kennt',
      story: 'Im Live-Deployment steckt ein Speicherlimit, das in keinem Manifest steht. Nach jedem `apply` ist es noch da.',
      task: {
        id: 'b04-s1', kind: 'diagnose', bossOnly: true, concepts: ['apply.rules', 'apply.three-way', 'decl.drift'],
        prompt: 'Untersuche, woher das Limit stammt und warum `apply` es nicht entfernt. Sammle mindestens zwei Befunde.',
        scenario: 'Das Repository-Manifest `web.yml` enthält keine `resources`-Sektion. Live hat der Container aber `limits.memory: 256Mi`. Die Pipeline wendet `web.yml` bei jedem Merge per `kubectl apply` an.',
        needClues: 2,
        commands: [
          { label: 'git log --oneline -3 -- web.yml', re: '^git log --oneline -3 -- web\\.yml$', out: 'a1b2c3d Image auf 1.19 gehoben\n9f8e7d6 replicas auf 3\n5c4b3a2 Initiales Manifest', clue: true },
          { label: 'kubectl diff -f web.yml', re: '^kubectl diff -f web\\.yml$', out: '(keine Unterschiede in den Feldern aus web.yml)', clue: true },
          { label: 'kubectl get deployment web -o yaml', re: '^kubectl get (deployment|deploy) web -o yaml$', out: 'metadata:\n  annotations:\n    kubectl.kubernetes.io/last-applied-configuration: |\n      {"spec":{"replicas":3,"template":{"spec":{"containers":[{"image":"nginx:1.19","name":"nginx"}]}}}}\nspec:\n  template:\n    spec:\n      containers:\n      - image: nginx:1.19\n        name: nginx\n        resources:\n          limits:\n            memory: 256Mi', clue: true },
          { label: 'kubectl get nodes', re: '^kubectl get nodes?$', out: 'NAME   STATUS   ROLES   AGE   VERSION\nw-01   Ready    <none>  3d    v1.31.0' },
        ],
        question: 'Warum bleibt das Limit bestehen?',
        options: [
          { text: 'Es wurde von Hand (z. B. `kubectl edit`) gesetzt; das Feld steht weder in der Datei noch im last-applied → `apply` lässt Live-Werte solcher Felder unberührt.', why: '' },
          { text: '`apply` löscht grundsätzlich nie Felder.', why: 'Felder aus dem last-applied, die in der Datei fehlen, werden gelöscht.' },
          { text: 'Das Limit stammt aus der Annotation und wird von dort wiederhergestellt.', why: 'Die Annotation enthält kein `resources`.' },
          { text: 'Der Node erzwingt das Limit.', why: 'Limits stehen im Pod-Spec, nicht auf dem Node.' },
        ],
        correct: 0, hint: 'Vergleiche last-applied mit dem Live-Objekt.', explain: 'Regel 4: weder lokal noch im last-applied → bleibt. Wer das Limit dauerhaft will, gehört es ins Manifest; wer es los werden will, muss es explizit entfernen (erst ins Manifest aufnehmen und anwenden, dann entfernen und erneut anwenden – dann greift Regel 3).',
      },
    },
    {
      title: 'Phase 2 · Unter Kontrolle bringen',
      story: 'Das Deployment `web` wurde damals per `kubectl create deployment` angelegt und von Hand auf 5 Replikas gebracht. Es gibt eine Manifestdatei – bring das Objekt unter deklarative Kontrolle und rolle nginx 1.20 über die Datei aus.',
      task: {
        id: 'b04-s2', kind: 'lab', bossOnly: true, concepts: ['decl.apply', 'apply.annotation', 'decl.drift', 'apply.pitfalls'],
        prompt: 'Das Live-Objekt hat 5 Replikas und keine Annotation (`kubectl get deployment web -o yaml`). Wende `web.yml` an (3 Replikas), ändere die Datei auf nginx:1.20 (`sed -i \'s/nginx:1.18/nginx:1.20/\' web.yml`), prüfe mit `kubectl diff -f web.yml` und wende erneut an.',
        seed: { deployments: [{ name: 'web', image: 'nginx:1.18', replicas: 5 }], files: { 'web.yml': { text: WEB, kind: 'Deployment' } } },
        goals: [
          { text: '`web` läuft mit nginx:1.20 und 3 Replikas', goal: { t: 'deploy', name: 'web', image: 'nginx:1.20', replicas: 3 } },
          { text: 'Das Objekt trägt die last-applied-Annotation', goal: { t: 'annotated', name: 'web', has: true } },
          { text: 'Du hast die Änderung vor dem Anwenden mit `kubectl diff` geprüft', goal: { t: 'ran', re: '^kubectl diff -f web\\.yml$' } },
        ],
        solution: ['kubectl get deployment web -o yaml', 'kubectl apply -f web.yml', "sed -i 's/nginx:1.18/nginx:1.20/' web.yml", 'kubectl diff -f web.yml', 'kubectl apply -f web.yml'],
        hint: 'Das erste `apply` warnt wegen der fehlenden Annotation und setzt die Replikas aus der Datei; erst danach Image ändern, diffen, erneut anwenden.',
        explain: 'Erstes `apply`: Warnung, Annotation wird angelegt, `replicas` kommt aus der Datei (5 → 3). Danach der saubere Ablauf: Datei ändern → diff → apply.',
      },
    },
    {
      title: 'Phase 3 · Der Cluster erwacht',
      story: 'Auf drei neuen Servern entsteht ein Cluster. Verfolge die Bootstrap-Etappen und nenne bei jedem Schritt die verantwortliche Komponente.',
      task: {
        id: 'b04-s3', kind: 'flow', bossOnly: true, concepts: ['kubeadm.init', 'kubeadm.join', 'kubeadm.role'],
        prompt: 'Klicke bei jedem Schritt die zuständige Komponente an.',
        steps: [
          { text: '`kubeadm init` hat Static-Pod-Manifeste nach `/etc/kubernetes/manifests` geschrieben. Wer liest sie und startet daraus die Control-Plane-Pods?', actor: 'kubelet', why: 'Das kubelet überwacht das Manifest-Verzeichnis und startet Static Pods selbst, noch ohne API-Server.' },
          { text: 'Wer startet die Container dieser Static Pods tatsächlich auf dem Node?', actor: 'runtime', why: 'Die Container Runtime (containerd) – sie muss vor kubeadm installiert sein.' },
          { text: 'Sobald der API-Server läuft: Wo werden alle Cluster-Objekte dauerhaft gespeichert?', actor: 'etcd', why: 'Der API-Server schreibt den Zustand nach etcd.' },
          { text: 'Der Worker ruft `kubeadm join` auf und zeigt seinen Bootstrap-Token vor. Wer authentifiziert den Beitritt?', actor: 'api', why: 'Der kube-apiserver prüft Token und stellt über die Zertifikatsanfrage (TLS Bootstrapping) Zertifikate aus.' },
          { text: 'Danach meldet auf dem Worker eine Komponente den Node-Status an den Control Plane. Welche?', actor: 'kubelet', why: 'Das kubelet des Workers registriert den Node und meldet Status/Heartbeats.' },
          { text: 'CoreDNS soll nach dem Ready-Werden der Nodes auf einem passenden Node starten. Wer wählt den Node?', actor: 'sched', why: 'Der Scheduler platziert Pods (auch System-Pods wie CoreDNS).' },
        ],
        hint: 'Static Pods: kubelet. Container: Runtime. Zustand: etcd. Authentifizierung: API-Server. Platzierung: Scheduler.',
        explain: 'Bootstrap: kubelet → Runtime → API-Server/etcd → Join per Token → kubelet-Status → Scheduler platziert CoreDNS.',
      },
    },
    {
      title: 'Phase 4 · Das Bootstrap-Skript',
      story: 'Ein Kollege hat den Clusteraufbau skriptet. Beurteile die Stellen des Skripts.',
      task: {
        id: 'b04-s4', kind: 'multi', bossOnly: true, concepts: ['kubeadm.cni', 'kubeadm.role', 'decl.when', 'kubeadm.join'],
        prompt: 'Skript: `kubeadm init` (ohne Optionen) → `cp admin.conf ~/.kube/config` → `kubeadm join …` auf zwei Workern → `kubectl get nodes` (wartet auf „Ready“). Die Nodes werden nie Ready, und das Skript wird in einer Pipeline jede Nacht neu ausgeführt. Welche Aussagen sind richtig?',
        options: [
          { text: 'Es fehlt die Installation eines CNI-Plugins – ohne bleiben die Nodes NotReady.', correct: true, why: 'kubeadm installiert kein Pod-Netzwerk.' },
          { text: '`--pod-network-cidr` muss zum gewählten CNI passen und gehört in `kubeadm init`.', correct: true, why: 'Beispielsweise Flannel: `10.244.0.0/16`.' },
          { text: 'Ein Join-Token vom Vortag funktioniert unbegrenzt weiter.', correct: false, why: 'Tokens laufen nach 24 h ab; neuen Befehl mit `kubeadm token create --print-join-command` erzeugen.' },
          { text: 'Das Skript sollte als Pipeline-Schritt für Anwendungen `kubectl create -f` verwenden, damit alles idempotent ist.', correct: false, why: '`create` ist nicht idempotent; für Anwendungen gehört `apply` in die Pipeline.' },
          { text: 'kubeadm installiert containerd automatisch, falls es fehlt.', correct: false, why: 'Die Runtime ist Voraussetzung.' },
        ],
        hint: 'Zwei Aussagen beschreiben, was im Skript fehlt; drei sind Irrtümer.',
        explain: 'CNI fehlt, CIDR muss passen. Tokens laufen ab, `create` ist nicht idempotent, die Runtime installierst du selbst.',
      },
    },
    {
      title: 'Phase 5 · Die nächste Version',
      story: 'Der Cluster soll auf die nächste Minor-Version. Der Dämon flüstert: „Überspringe einfach zwei Versionen!“ Prüfe zuerst, was möglich ist.',
      task: {
        id: 'b04-s5', kind: 'terminal', bossOnly: true, concepts: ['kubeadm.upgrade', 'kubeadm.role'],
        prompt: 'Du bist auf dem Control-Plane-Node. Welcher kubeadm-Befehl zeigt dir, auf welche Versionen du aktualisieren kannst, und ob alle Komponenten dazu bereit sind?',
        accept: ['^(sudo )?kubeadm upgrade plan$'],
        example: 'sudo kubeadm upgrade plan',
        output: 'Components that must be upgraded manually after you have upgraded the control plane with \'kubeadm upgrade apply\':\nCOMPONENT   NODE   CURRENT   TARGET\nkubelet     cp-01  v1.30.2   v1.31.1\n\nYou can now apply the upgrade by executing the following command:\n\tkubeadm upgrade apply v1.31.1',
        near: [{ re: '^(sudo )?kubeadm upgrade apply', msg: '`apply` führt das Upgrade sofort aus. Erst mit `upgrade plan` prüfst du, was möglich ist.' }, { re: '^(sudo )?kubeadm upgrade$', msg: 'Es fehlt der Unterbefehl: `plan` oder `apply`.' }],
        hint: 'Plan vor Ausführung.',
        explain: '`kubeadm upgrade plan` listet die möglichen Zielversionen und was nachgezogen werden muss (kubelet). Danach `kubeadm upgrade apply v1.31.1`, weitere Nodes `kubeadm upgrade node`. Minor-Versionen werden nicht übersprungen.',
      },
    },
  ],
  victory: 'Der Drift-Dämon zerfällt in einzelne Zeilen eines Diffs, die sich selbst in die richtigen Manifeste einsortieren. Der Cluster ist wieder deckungsgleich mit seinem Repository – und dein neuer Cluster ist Ready. Auf dem Hauptschirm erscheint ein neues Archiv: „Sektor 05 · Scheduling“. Etwas bestimmt neuerdings, wo Pods landen – und es hört nicht auf dich.',
  reward: { xp: 450, credits: 190, item: 'Drift-Siegel' },
}
