import type { Mission } from '../../core/types'

const NODES = [{ name: 'cp-01', role: 'control-plane' as const }, { name: 'node01' }, { name: 'node02' }]
const APP = (name = 'app', sched = 'my-scheduler') => `apiVersion: v1\nkind: Pod\nmetadata:\n  name: ${name}\n  labels:\n    app: ${name}\nspec:\n  schedulerName: ${sched}\n  containers:\n  - name: nginx\n    image: nginx\n`
const CFG = (api: string) => `apiVersion: ${api}\nkind: KubeSchedulerConfiguration\nprofiles:\n- schedulerName: my-scheduler\nleaderElection:\n  leaderElect: false\n`
const SCHED = (kc = '--kubeconfig=/etc/kubernetes/scheduler.conf') => `apiVersion: v1\nkind: Pod\nmetadata:\n  name: my-scheduler\n  namespace: kube-system\nspec:\n  containers:\n  - name: kube-scheduler\n    image: registry.k8s.io/kube-scheduler:v1.30.0\n    command:\n    - kube-scheduler\n    - ${kc}\n    - --config=/etc/kubernetes/my-scheduler-config.yaml\n`
const PLAIN = 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: plain\n  labels:\n    app: plain\nspec:\n  containers:\n  - name: nginx\n    image: nginx\n'

export const m64: Mission = {
  id: 'm-6-4', zoneId: 'z06', order: 4, title: 'Mehrere Scheduler: Ein eigener Lotse', sourceId: '2.10', difficulty: 4, minutes: 30,
  alert: 'ORBITAL-WERFT · Dock 4 will Frachter nach eigenen Regeln einweisen – mit Zusatzprüfungen, die der Standard-Lotse nicht kennt. Der erste Probebetrieb: alle Pods warten, keiner wird eingewiesen.',
  briefing: 'Kubernetes erlaubt mehrere Scheduler nebeneinander. Jeder hat einen **eindeutigen Namen**, Pods wählen ihren Scheduler per `schedulerName`. Du lernst, einen zweiten Scheduler als Pod zu betreiben, die Konfiguration korrekt zu schreiben, Pods zuzuweisen – und wie du Fehler erkennst. Die Quelle enthält hier mehrere **Fehler und veraltete Details**, die wir korrigieren.',
  concepts: [
    { id: 'msch.concept', title: 'Mehrere Scheduler, eindeutige Namen', skill: 'scheduling', summary: 'Neben dem `default-scheduler` können weitere Scheduler laufen (eigene Logik oder anderes Profil). Jeder braucht einen **eindeutigen `schedulerName`**. Pods ohne Angabe nutzen den Standard; Pods mit `spec.schedulerName` warten auf genau diesen.' },
    { id: 'msch.config', title: 'KubeSchedulerConfiguration', skill: 'configuration', summary: '`apiVersion: kubescheduler.config.k8s.io/v1`, `kind: KubeSchedulerConfiguration`, `profiles[].schedulerName`, `leaderElection` auf **oberster Ebene**. Die Datei wird per `--config` übergeben; Zugangsdaten zum API-Server per `--kubeconfig`.' },
    { id: 'msch.deploy', title: 'Betrieb als Pod oder Deployment', skill: 'operations', summary: 'Üblich ist ein Pod/Deployment in `kube-system` mit dem Befehl `kube-scheduler --config=… --kubeconfig=…`, ServiceAccount + RBAC und der Konfiguration per ConfigMap-Volume. Die Binärdatei als Systemdienst ist heute die Ausnahme.' },
    { id: 'msch.use', title: 'Pods dem Scheduler zuweisen und prüfen', skill: 'troubleshooting', summary: '`spec.schedulerName: <name>` (auf Pod-Ebene, nicht im Container). Existiert der Scheduler nicht oder läuft nicht, bleibt der Pod **Pending – ohne Events**. Prüfen: `kubectl get events`, `kubectl logs <scheduler-pod> -n kube-system`.' },
    { id: 'msch.ha', title: 'Leader Election', skill: 'architecture', summary: 'Laufen mehrere Kopien **desselben** Schedulers (Hochverfügbarkeit), darf nur eine aktiv sein. `leaderElection.leaderElect: true` wählt per Lease-Objekt einen Leader; die anderen warten.' },
  ],
  theory: [
    {
      title: 'Warum ein zweiter Scheduler?', level: 'basics',
      blocks: [
        { t: 'callout', kind: 'why', title: 'Wann reicht der Standard nicht?', md: 'Der Standard-Scheduler deckt die meisten Fälle ab. Eigene Scheduler lohnen sich für **besondere Logik** (z. B. Gang-Scheduling für ML-Jobs, Kosten-/Energie-Optimierung, Zusatzprüfungen gegen externe Systeme) oder für **andere Profile** (→ nächste Mission). Oft genügt aber ein zweites **Profil im selben Scheduler**.' },
        { t: 'compare', head: ['Pod-Feld `spec.schedulerName`', 'Folge'], rows: [
          ['nicht gesetzt', 'Der `default-scheduler` platziert den Pod'],
          ['`my-scheduler`, Scheduler läuft', 'Dieser Scheduler platziert den Pod; Event `Scheduled` nennt ihn als Quelle'],
          ['`my-scheduler`, Scheduler fehlt/crasht', '**Pending ohne Events** – niemand fühlt sich zuständig'],
        ] },
        { t: 'callout', kind: 'pitfall', title: 'Kein Fehler, nur Schweigen', md: 'Ein Tippfehler im `schedulerName` erzeugt **keine Fehlermeldung**: Der Standard-Scheduler ignoriert den Pod, und der gemeinte existiert nicht. Typisches Muster: Pending + `Events: <none>`.' },
      ],
    },
    {
      title: 'Konfiguration und Betrieb', level: 'advanced',
      blocks: [
        { t: 'code', lang: 'yaml', code: 'apiVersion: kubescheduler.config.k8s.io/v1\nkind: KubeSchedulerConfiguration\nprofiles:\n- schedulerName: my-scheduler\nleaderElection:\n  leaderElect: true\n  resourceNamespace: kube-system\n  resourceName: lock-object-my-scheduler' },
        { t: 'code', lang: 'yaml', code: 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: my-scheduler\n  namespace: kube-system\nspec:\n  containers:\n  - name: kube-scheduler\n    image: registry.k8s.io/kube-scheduler:v1.30.0\n    command:\n    - kube-scheduler\n    - --kubeconfig=/etc/kubernetes/scheduler.conf\n    - --config=/etc/kubernetes/my-scheduler-config.yaml' },
        { t: 'callout', kind: 'source', title: 'Fehler und Veraltetes in der Quelle', md: '**1.** Das erste Beispiel nutzt `apiVersion: kube-scheduler.k8s.io/v1` – richtig ist **`kubescheduler.config.k8s.io/v1`**. **2.** `leaderElection` steht dort **innerhalb** des Profils (eingerückt unter `profiles`); es gehört auf die **oberste Ebene**. **3.** Flags: `--kube-config` gibt es nicht, es heißt **`--kubeconfig`**; `--address = 127.0.0.1` ist wegen der Leerzeichen ungültig (und der Flag ist ohnehin veraltet). **4.** Tippfehler: `kube-schduler`, Registry `k8.gcr.io` (heute `registry.k8s.io`), `v1.11.3`/`v1.15.0` sind lange veraltet; `gcloud docker -- push` existiert nicht mehr. **5.** Beim Pod-Beispiel stehen `name`/`schedulerName` falsch eingerückt – `schedulerName` gehört in `spec`, **nicht** in den Container. **6.** Als Deployment braucht der Scheduler ServiceAccount, ClusterRoleBinding und ein ConfigMap-Volume (die Quelle verweist auf spätere Kapitel).' },
        { t: 'steps', steps: [
          { title: 'Image beschaffen', md: 'Offizielles `registry.k8s.io/kube-scheduler:<Version>` oder ein eigenes Image mit angepasstem Scheduler.' },
          { title: 'Konfiguration schreiben', md: '`KubeSchedulerConfiguration` mit **eindeutigem** `schedulerName`; per **ConfigMap** als Volume mounten.' },
          { title: 'Rechte vergeben', md: 'ServiceAccount + (Cluster)RoleBinding (z. B. zu den Rollen `system:kube-scheduler`, `system:volume-scheduler`).' },
          { title: 'Als Pod/Deployment starten', md: 'Namespace `kube-system`, `command: kube-scheduler --config=… --kubeconfig=…`; bei mehreren Replikas `leaderElect: true`.' },
          { title: 'Workloads zuweisen', md: '`spec.schedulerName` im Pod bzw. in der Pod-Vorlage.' },
          { title: 'Prüfen', md: '`kubectl get pods -n kube-system`, `kubectl get events`, `kubectl logs <scheduler-pod> -n kube-system`.' },
        ] },
      ],
    },
    {
      title: 'Prüfen und Fehler finden', level: 'advanced',
      blocks: [
        { t: 'compare', head: ['Symptom', 'Wahrscheinliche Ursache', 'Befehl'], rows: [
          ['Workload-Pod Pending, `Events: <none>`', '`schedulerName` falsch oder Scheduler läuft nicht', '`kubectl get pods -n kube-system`'],
          ['Scheduler-Pod `CrashLoopBackOff`', 'Konfigurationsfehler (apiVersion, Flags, Datei fehlt)', '`kubectl logs <pod> -n kube-system`'],
          ['Pod Pending **mit** `FailedScheduling`', 'Scheduler läuft, findet aber keinen Node (Taints, Ressourcen …)', '`kubectl describe pod`'],
          ['Zwei Scheduler mit **gleichem** Namen', 'beide wollen denselben Pod – nur mit Leader Election sinnvoll', 'Konfiguration prüfen'],
        ] },
        { t: 'code', lang: 'bash', code: 'kubectl get events -o wide      # Spalte SOURCE: welcher Scheduler hat platziert?\nkubectl logs my-scheduler -n kube-system\n# Error: no kind "KubeSchedulerConfiguration" is registered for version "kube-scheduler.k8s.io/v1"' },
        { t: 'callout', kind: 'best', title: 'Alternative: Profile', md: 'Seit Kubernetes 1.18 kann **ein** Scheduler mehrere **Profile** mit eigenen `schedulerName`s betreiben (nächste Mission). Das ist meist einfacher als ein separater Scheduler-Prozess.' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm64-c1', kind: 'lab', concepts: ['msch.use', 'msch.concept', 'msch.deploy'],
      prompt: 'Lege `app.yml` an (`schedulerName: my-scheduler`) – der Pod bleibt Pending, und `describe` zeigt **keine Events**. Starte dann den Scheduler-Pod (`sched.yml`) und prüfe, wer die Platzierung vorgenommen hat (`kubectl get events`).',
      seed: { nodes: NODES, files: { 'app.yml': { text: APP(), kind: 'Pod' }, 'sched.yml': { text: SCHED(), kind: 'Pod' }, 'my-scheduler-config.yaml': { text: CFG('kubescheduler.config.k8s.io/v1'), kind: 'Object' } } },
      goals: [
        { text: 'Du hast `describe pod app` gelesen (vor dem Scheduler)', goal: { t: 'ran', re: '^kubectl describe pod app$' } },
        { text: '`app` wurde von `my-scheduler` platziert', goal: { t: 'schedBy', pod: 'app', by: 'my-scheduler' } },
        { text: 'Du hast die Events geprüft', goal: { t: 'ran', re: '^kubectl get events' } },
      ],
      solution: ['kubectl apply -f app.yml', 'kubectl describe pod app', 'kubectl apply -f sched.yml', 'kubectl get pods -n kube-system', 'kubectl get events -o wide', 'kubectl get pods -o wide'],
      hint: 'Erst `app.yml`, dann `describe`, dann `sched.yml` anwenden.',
      explain: 'Ohne laufenden Scheduler namens `my-scheduler` fühlt sich niemand zuständig – Pending ohne Events. Sobald der Scheduler-Pod läuft, bindet er den Pod; das Event `Scheduled` nennt ihn als Quelle.',
    },
    {
      id: 'm64-c2', kind: 'lab', concepts: ['msch.config', 'msch.deploy', 'msch.use'],
      prompt: 'Der Scheduler-Pod (`sched.yml`) startet nicht: `kubectl get pods -n kube-system` zeigt `CrashLoopBackOff`. Lies das Log (`kubectl logs my-scheduler -n kube-system`), behebe den Fehler in `my-scheduler-config.yaml` (`sed -i`), lösche den Pod (`-n kube-system`) und lege ihn neu an. Danach muss `app` (wartet auf `my-scheduler`) platziert sein.',
      seed: { nodes: NODES, files: { 'app.yml': { text: APP(), kind: 'Pod' }, 'sched.yml': { text: SCHED(), kind: 'Pod' }, 'my-scheduler-config.yaml': { text: CFG('kube-scheduler.k8s.io/v1'), kind: 'Object' } } },
      goals: [
        { text: 'Du hast das Log des Schedulers gelesen', goal: { t: 'ran', re: '^kubectl logs my-scheduler( -n kube-system|$)|^kubectl logs my-scheduler --namespace[= ]kube-system$' } },
        { text: 'Der Scheduler-Pod läuft', goal: { t: 'podStatus', pod: 'my-scheduler', status: 'Running', ns: 'kube-system' } },
        { text: '`app` wurde von `my-scheduler` platziert', goal: { t: 'schedBy', pod: 'app', by: 'my-scheduler' } },
      ],
      solution: ['kubectl apply -f app.yml', 'kubectl apply -f sched.yml', 'kubectl get pods -n kube-system', 'kubectl logs my-scheduler -n kube-system', "sed -i 's/kube-scheduler.k8s.io/kubescheduler.config.k8s.io/' my-scheduler-config.yaml", 'kubectl delete pod my-scheduler -n kube-system', 'kubectl apply -f sched.yml', 'kubectl get pods -o wide'],
      hint: 'Das Log nennt die ungültige `apiVersion`. Richtig: `kubescheduler.config.k8s.io/v1`. Der Scheduler-Pod liest die Datei beim Start – also neu anlegen.',
      explain: 'Der Scheduler konnte seine Konfiguration nicht dekodieren (`no kind "KubeSchedulerConfiguration" is registered for version …`) – die Quelle verwendet eine falsche apiVersion. Nach der Korrektur und einem Neustart des Pods läuft er und bindet den wartenden `app`-Pod.',
    },
    {
      id: 'm64-c3', kind: 'lab', concepts: ['msch.deploy', 'msch.config'],
      prompt: 'Diesmal liegt der Fehler im **Scheduler-Pod selbst** (`sched.yml`): `kubectl logs my-scheduler -n kube-system` meldet ein unbekanntes Flag. Korrigiere die Datei (`sed -i`), lege den Pod neu an (alter Pod löschen!) – `app` soll von `my-scheduler` platziert werden.',
      seed: { nodes: NODES, files: { 'app.yml': { text: APP(), kind: 'Pod' }, 'sched.yml': { text: SCHED('--kube-config=/etc/kubernetes/scheduler.conf'), kind: 'Pod' }, 'my-scheduler-config.yaml': { text: CFG('kubescheduler.config.k8s.io/v1'), kind: 'Object' } } },
      goals: [
        { text: 'Der Scheduler-Pod läuft', goal: { t: 'podStatus', pod: 'my-scheduler', status: 'Running', ns: 'kube-system' } },
        { text: '`app` wurde von `my-scheduler` platziert', goal: { t: 'schedBy', pod: 'app', by: 'my-scheduler' } },
      ],
      solution: ['kubectl apply -f app.yml', 'kubectl apply -f sched.yml', 'kubectl logs my-scheduler -n kube-system', "sed -i 's/--kube-config=/--kubeconfig=/' sched.yml", 'kubectl delete pod my-scheduler -n kube-system', 'kubectl apply -f sched.yml', 'kubectl get pods -o wide'],
      hint: 'Der Flag heißt `--kubeconfig` (ein Wort).',
      explain: '`--kube-config` ist ein Tippfehler aus der Quelle; kube-scheduler kennt nur `--kubeconfig`. Unbekannte Flags beenden den Prozess sofort.',
    },
    {
      id: 'm64-c4', kind: 'lab', concepts: ['msch.use', 'msch.concept'],
      prompt: 'Der Scheduler `my-scheduler` läuft bereits korrekt. Lege `plain.yml` (kein `schedulerName`) und `app.yml` (`my-scheduler`) an und prüfe in den Events, welcher Scheduler welchen Pod platziert hat (`kubectl get events -o wide`).',
      seed: { nodes: NODES, files: { 'app.yml': { text: APP(), kind: 'Pod' }, 'plain.yml': { text: PLAIN, kind: 'Pod' }, 'sched.yml': { text: SCHED(), kind: 'Pod' }, 'my-scheduler-config.yaml': { text: CFG('kubescheduler.config.k8s.io/v1'), kind: 'Object' } } },
      goals: [
        { text: '`plain` wurde vom `default-scheduler` platziert', goal: { t: 'schedBy', pod: 'plain', by: 'default-scheduler' } },
        { text: '`app` wurde von `my-scheduler` platziert', goal: { t: 'schedBy', pod: 'app', by: 'my-scheduler' } },
        { text: 'Du hast die Events mit SOURCE-Spalte angesehen', goal: { t: 'ran', re: '^kubectl get events -o wide$' } },
      ],
      solution: ['kubectl apply -f sched.yml', 'kubectl apply -f plain.yml', 'kubectl apply -f app.yml', 'kubectl get events -o wide'],
      hint: 'Zuerst den Scheduler starten, dann beide Pods anlegen.',
      explain: 'Beide Scheduler arbeiten nebeneinander: Pods ohne `schedulerName` gehören dem Standard, die anderen dem benannten Scheduler.',
    },
    {
      id: 'm64-c5', kind: 'yaml', concepts: ['msch.config', 'msch.ha'],
      prompt: 'Diese Scheduler-Konfiguration stammt (leicht gekürzt) aus der Quelle und startet nicht. Finde die drei Fehler.',
      code: 'apiVersion: kube-scheduler.k8s.io/v1\nkind: KubeSchedulerConfig\nprofiles:\n- schedulerName: custom-scheduler\n  leaderElection:\n    leaderElect: true\n    resourceNamespace: kube-system',
      bugs: [
        { line: 1, why: 'Die Gruppe heißt `kubescheduler.config.k8s.io`.', fixes: ['apiVersion: kube-scheduler.k8s.io/v1', 'apiVersion: kubescheduler.config.k8s.io/v1', 'apiVersion: scheduler.k8s.io/v1'], fix: 1 },
        { line: 2, why: 'Die Art heißt `KubeSchedulerConfiguration`.', fixes: ['kind: KubeSchedulerConfig', 'kind: KubeSchedulerConfiguration', 'kind: SchedulerConfiguration'], fix: 1 },
        { line: 5, why: '`leaderElection` ist **kein** Teil eines Profils, sondern steht auf oberster Ebene (Geschwister von `profiles`; die Zeilen darunter entsprechend ausrücken).', fixes: ['  leaderElection:', 'leaderElection:', '- leaderElection:'], fix: 1 },
      ],
      hint: 'Gruppe, Art, Ebene von leaderElection.',
      explain: 'Richtig: `kubescheduler.config.k8s.io/v1`, `KubeSchedulerConfiguration`, und `leaderElection` auf oberster Ebene.',
    },
    {
      id: 'm64-c6', kind: 'yaml', concepts: ['msch.use', 'msch.concept'],
      prompt: 'Dieser Pod soll vom Scheduler `my-custom-scheduler` platziert werden (Beispiel der Quelle). Finde die zwei Fehler.',
      code: 'apiVersion: v1\nkind: Pod\nmetadata:\nname: nginx\nspec:\n  containers:\n  - image: nginx\n    name: nginx\n    schedulerName: my-custom-scheduler',
      bugs: [
        { line: 4, why: '`name` gehört **eingerückt unter `metadata`**.', fixes: ['name: nginx', '  name: nginx', '    name: nginx'], fix: 1 },
        { line: 9, why: '`schedulerName` ist ein Feld der **Pod-Spec** (unter `spec`, neben `containers`), nicht des Containers.', fixes: ['    schedulerName: my-custom-scheduler', '  schedulerName: my-custom-scheduler', '  scheduler: my-custom-scheduler'], fix: 1 },
      ],
      hint: 'Einrückungsebenen: `metadata`-Kinder, `spec`-Kinder.',
      explain: 'Falsch eingerückte Felder sind der häufigste YAML-Fehler. Der API-Server meldet bei `schedulerName` im Container einen „unknown field“-Fehler.',
    },
    {
      id: 'm64-c7', kind: 'order', concepts: ['msch.deploy', 'msch.use', 'msch.config'],
      prompt: 'Bringe die Schritte zum Einführen eines zusätzlichen Schedulers in eine sinnvolle Reihenfolge.',
      items: [
        'KubeSchedulerConfiguration mit eindeutigem `schedulerName` schreiben',
        'ServiceAccount und RBAC für den Scheduler anlegen',
        'Scheduler als Pod/Deployment in `kube-system` starten (`--config`, `--kubeconfig`)',
        'Prüfen, dass der Scheduler-Pod läuft und das Log keine Fehler zeigt',
        'In Pods `spec.schedulerName` setzen',
        'Mit `kubectl get events` prüfen, wer platziert hat',
      ],
      hint: 'Erst bauen und berechtigen, dann starten, prüfen, nutzen, verifizieren.',
      explain: 'Wer Workloads vor dem Scheduler zuweist, sieht Pending ohne Events – deshalb erst Scheduler prüfen, dann zuweisen.',
    },
    {
      id: 'm64-c8', kind: 'terminal', concepts: ['msch.use'],
      prompt: 'Der Scheduler-Pod `my-scheduler` läuft in `kube-system`. Zeige sein Log an.',
      accept: ['^kubectl logs my-scheduler (-n|--namespace)[= ]kube-system$', '^kubectl logs (-n|--namespace)[= ]kube-system my-scheduler$', '^kubectl logs pods? ?/my-scheduler -n kube-system$'],
      example: 'kubectl logs my-scheduler -n kube-system',
      output: 'I0101 00:00:01.000000       1 server.go:154] "Starting Kubernetes Scheduler" version="v1.30.0"\nI0101 00:00:05.000000       1 schedule_one.go:314] "Successfully bound pod to node" pod="default/app" node="node01"',
      near: [{ re: '^kubectl logs my-scheduler$', msg: 'Der Pod liegt in `kube-system` – ohne `-n kube-system` sucht kubectl in `default`.' }, { re: '^kubectl describe', msg: 'Das Log liefert `kubectl logs`.' }],
      hint: 'Namespace nicht vergessen.',
      explain: 'Das Log des Schedulers zeigt Konfigurationsfehler beim Start und später jede erfolgreiche Bindung.',
    },
    {
      id: 'm64-c9', kind: 'classify', concepts: ['msch.config', 'msch.use', 'msch.deploy'],
      prompt: 'Wo gehört das Feld hin?',
      categories: ['Scheduler-Konfiguration (Datei)', 'Pod-Spec des Workloads', 'Scheduler-Pod/Deployment'],
      items: [
        { text: '`profiles[].schedulerName: my-scheduler`', cat: 0, why: 'Legt den Namen des Profils fest.' },
        { text: '`leaderElection.leaderElect: true`', cat: 0, why: 'Konfigurationsdatei, oberste Ebene.' },
        { text: '`spec.schedulerName: my-scheduler`', cat: 1, why: 'Der Workload wählt den Scheduler.' },
        { text: '`command: [kube-scheduler, --config=…]`', cat: 2, why: 'So startet der Scheduler-Prozess.' },
        { text: '`serviceAccountName: my-scheduler`', cat: 2, why: 'Rechte des Scheduler-Pods.' },
        { text: 'ConfigMap-Volume mit der Konfigurationsdatei', cat: 2, why: 'Macht die Datei im Scheduler-Pod verfügbar.' },
      ],
      hint: 'Datei, Workload oder Scheduler-Pod?',
      explain: 'Drei Orte: die Konfigurationsdatei des Schedulers, die Spec des Workloads, die Definition des Scheduler-Pods.',
    },
  ],
  quiz: [
    {
      id: 'm64-q1', kind: 'diagnose', concepts: ['msch.use', 'msch.concept', 'msch.deploy'],
      prompt: 'Der Pod `batch-1` hängt in Pending. Du hast einen eigenen Scheduler deployt. Finde die Ursache.',
      scenario: 'Der Scheduler-Pod `custom-scheduler` in `kube-system` läuft; im Profil heißt der Scheduler `custom-scheduler`. In der Pod-Spec steht `schedulerName: custom-schedular`.',
      needClues: 2,
      commands: [
        { label: 'kubectl describe pod batch-1', re: '^kubectl describe pods? batch-1$', out: 'Status:   Pending\nNode:     <none>\nEvents:   <none>', clue: true },
        { label: 'kubectl get pods -n kube-system', re: '^kubectl get pods? -n kube-system$', out: 'NAME               READY   STATUS    RESTARTS\ncustom-scheduler   1/1     Running   0\netcd-cp-01         1/1     Running   0', clue: true },
        { label: 'kubectl get pod batch-1 -o yaml', re: '^kubectl get pods? batch-1 -o yaml$', out: 'spec:\n  schedulerName: custom-schedular', clue: true },
        { label: 'kubectl get nodes', re: '^kubectl get nodes?$', out: 'NAME    STATUS\nnode01  Ready' },
      ],
      question: 'Warum bleibt der Pod ohne Events in Pending?',
      options: [
        { text: 'Der Name im Pod (`custom-schedular`) passt zu keinem laufenden Scheduler; weder der Standard noch `custom-scheduler` fühlen sich zuständig. Tippfehler korrigieren.', why: '' },
        { text: 'Der Scheduler-Pod hat zu wenig Ressourcen.', why: 'Er läuft (`1/1 Running`).' },
        { text: 'Die Nodes sind getaintet.', why: 'Dann gäbe es `FailedScheduling`-Events.' },
        { text: 'Leader Election blockiert den Pod.', why: 'Das betrifft nur mehrere Kopien desselben Schedulers.' },
      ],
      correct: 0, hint: 'Vergleiche die Schreibweise in `kubectl get pod -o yaml` mit dem Namen des Schedulers.', explain: 'Fehlende Events = niemand zuständig. Ein Buchstabendreher im `schedulerName` genügt.',
    },
    {
      id: 'm64-q2', kind: 'choice', concepts: ['msch.config', 'msch.ha'],
      prompt: 'Du betreibst drei Kopien desselben Schedulers für Hochverfügbarkeit. Was brauchst du?',
      options: [
        { text: '`leaderElection.leaderElect: true` – nur die Kopie mit der Lease („Leader“) plant aktiv, die anderen warten.', why: '' },
        { text: 'Für jede Kopie einen anderen `schedulerName`.', why: 'Dann wären es unterschiedliche Scheduler, keine Redundanz.' },
        { text: 'Nichts – alle Kopien dürfen gleichzeitig platzieren.', why: 'Das würde zu Konflikten führen.' },
        { text: 'Ein DaemonSet.', why: 'Es geht um Redundanz, nicht um einen Pod pro Node.' },
      ],
      correct: 0, hint: 'Nur einer darf entscheiden.', explain: 'Leader Election (per Lease) macht aus mehreren Kopien ein aktives, hochverfügbares System.',
    },
    {
      id: 'm64-q3', kind: 'multi', concepts: ['msch.config', 'msch.use', 'msch.deploy'],
      prompt: 'Welche Aussagen sind richtig?',
      options: [
        { text: 'Die apiVersion der Scheduler-Konfiguration lautet `kubescheduler.config.k8s.io/v1`.', correct: true, why: 'Die Variante `kube-scheduler.k8s.io/v1` der Quelle ist falsch.' },
        { text: '`spec.schedulerName` gehört in die Pod-Spec, nicht in den Container.', correct: true, why: 'Container kennen das Feld nicht.' },
        { text: 'Ein Pod mit unbekanntem `schedulerName` erhält eine klare Fehlermeldung vom API-Server.', correct: false, why: 'Er bleibt still in Pending.' },
        { text: 'Der Flag `--kube-config` übergibt die Zugangsdaten zum API-Server.', correct: false, why: 'Der Flag heißt `--kubeconfig`.' },
        { text: 'Die Konfigurationsdatei wird per `--config` übergeben, häufig über ein ConfigMap-Volume.', correct: true, why: 'So bleibt die Datei ohne neues Image änderbar.' },
      ],
      hint: 'Drei Aussagen stimmen.', explain: 'Korrekte apiVersion, Pod-Spec-Feld, `--config` per ConfigMap; aber `--kubeconfig` und stille Pending-Pods.',
    },
  ],
  reward: { xp: 260, credits: 80, item: 'Zweiter Lotse', lore: 'Zwei Lotsen arbeiten nebeneinander – jeder weiß, welche Frachter ihm gehören. Aber was entscheidet ein Lotse eigentlich im Detail? Zeit, in die Werkzeugkiste des Schedulers zu schauen: Prioritäten, Plugins, Profile.' },
  summary: [
    'Zusätzliche Scheduler brauchen einen **eindeutigen `schedulerName`**; Pods wählen ihn über `spec.schedulerName`. Fehlt der Scheduler: Pending **ohne Events**.',
    'Konfiguration: `kubescheduler.config.k8s.io/v1`, `KubeSchedulerConfiguration`, `profiles`, `leaderElection` auf oberster Ebene; Pod: `kube-scheduler --config=… --kubeconfig=…` in `kube-system` (ServiceAccount + RBAC, Config per ConfigMap).',
    'Prüfen mit `kubectl get pods -n kube-system`, `get events -o wide`, `logs`. Die Quelle hat falsche apiVersion, falsch platziertes `leaderElection`, `--kube-config` und veraltete Images/Versionen.',
  ],
}
