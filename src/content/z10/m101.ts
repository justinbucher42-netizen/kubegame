import type { Mission } from '../../core/types'

const NODES = [{ name: 'controlplane', role: 'control-plane' as const }, { name: 'node01' }, { name: 'node02' }]
const AGENT = 'apiVersion: apps/v1\nkind: DaemonSet\nmetadata:\n  name: log-agent\nspec:\n  selector:\n    matchLabels:\n      app: log-agent\n  template:\n    metadata:\n      labels:\n        app: log-agent\n    spec:\n      containers:\n      - name: agent\n        image: busybox\n        command: [\'sleep\', \'3600\']\n'
const GREEN = 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: green\nspec:\n  nodeName: node02\n  containers:\n  - name: green\n    image: nginx\n'
const PDB_BAD = 'apiVersion: policy/v1beta1\nkind: PodDisruptionBudget\nmetadata:\n  name: web-pdb\nspec:\n  minAvailable: 100%\n  maxUnavailable: 1\n  selector:\n    matchLabels:\n      app: web'

export const m101: Mission = {
  id: 'm-10-1', zoneId: 'z10', order: 1, title: 'Node-Wartung: cordon, drain, uncordon', sourceId: '5.1', difficulty: 3, minutes: 40,
  alert: 'WARTUNGSDOCK · Auf node01 stehen Sicherheits-Patches und ein Neustart an. Ein einzelner Pod `green` läuft dort ohne Replikate – und niemand weiß, ob der Node in fünf Minuten wieder da ist.',
  briefing: 'Nodes müssen gepatcht, neu gestartet oder ersetzt werden. Du lernst, was Kubernetes tut, wenn ein Node **ausfällt** (und warum „5 Minuten“ nur die halbe Wahrheit ist), und wie du Wartung **kontrolliert** machst: `cordon` sperrt neue Pods, `drain` räumt den Node, `uncordon` gibt ihn frei. Dazu kommt, was die Quelle auslässt, in der Praxis aber ständig beißt: **PodDisruptionBudgets**.',
  concepts: [
    { id: 'nm.outage', title: 'Node-Ausfall und Eviction', skill: 'operations', summary: 'Meldet sich ein Node nicht mehr, wird er nach ca. **40 s** `NotReady` und erhält die Taints `node.kubernetes.io/unreachable` (`NoExecute`/`NoSchedule`). Pods tolerieren das per Standard **300 s** (`tolerationSeconds`), danach werden sie **evictet**: Pods eines ReplicaSets/Deployments werden anderswo neu erstellt, **einzelne Pods ohne Controller sind weg**. Kehrt der Node später zurück, ist er **leer**. Die Quelle nennt dafür `--pod-eviction-timeout` (5 m) – dieses Flag ist veraltet/entfernt.' },
    { id: 'nm.cordon', title: 'cordon und uncordon', skill: 'operations', summary: '`kubectl cordon NODE` markiert den Node als **nicht schedulbar** (`SchedulingDisabled`, Taint `node.kubernetes.io/unschedulable:NoSchedule`). Laufende Pods bleiben **unberührt**. `uncordon` hebt die Sperre auf – **zurückgewandert** wird dadurch nichts; nur neue (oder neu erstellte) Pods dürfen wieder dorthin.' },
    { id: 'nm.drain', title: 'drain: Node kontrolliert räumen', skill: 'operations', summary: '`kubectl drain NODE` **cordont** und **verdrängt** (evict) alle Pods nacheinander; Controller erzeugen sie anderswo neu. Es verweigert die Arbeit bei **DaemonSet-Pods** (`--ignore-daemonsets`), Pods **ohne Controller** (`--force`, sie sind danach für immer weg) und Pods mit **emptyDir** (`--delete-emptydir-data`). Scheitert der Befehl, bleibt der Node trotzdem **cordoned**.' },
    { id: 'nm.pdb', title: 'PodDisruptionBudget (Ergänzung)', skill: 'operations', summary: 'Ein **PDB** (`policy/v1`) begrenzt freiwillige Unterbrechungen: `minAvailable` **oder** `maxUnavailable` für Pods eines Selektors. `drain` nutzt die **Eviction-API** und wartet, wenn ein Pod nicht ohne Verletzung des Budgets gehen darf („Cannot evict pod as it would violate the pod\'s disruption budget“) – bei `minAvailable` = Replikas für immer. Ein PDB schützt **nicht** vor Node-Ausfall oder `delete pod`.' },
  ],
  theory: [
    {
      title: 'Was passiert, wenn ein Node weg ist?', level: 'basics',
      blocks: [
        { t: 'callout', kind: 'why', title: 'Das Problem', md: 'Patches, Kernel-Updates, Hardware-Tausch: Nodes müssen **weg**. Je nachdem, **wie** deine Pods deployt wurden, merken Nutzer davon nichts – oder verlieren eine Anwendung. Eine App mit mehreren Replikas wird weiter von den anderen Pods bedient; ein **einzelner Pod ohne Controller** ist mit dem Node verloren.' },
        { t: 'steps', steps: [
          { title: 'kubelet meldet sich nicht mehr', md: 'Der Node-Controller wartet ca. **40 s** (`node-monitor-grace-period`) – dann wird der Node `NotReady` (Condition `Ready=Unknown`).' },
          { title: 'Taints', md: 'Er erhält `node.kubernetes.io/unreachable:NoExecute` und `…:NoSchedule`. Neue Pods kommen nicht mehr hin, die Pods verlieren ihre Endpoints.' },
          { title: '5 Minuten Geduld', md: 'Jeder Pod toleriert diesen Taint per Standard **300 s** (`tolerationSeconds`, vom Admission Controller gesetzt). Kommt der Node vorher zurück, passiert nichts: das kubelet startet, die Pods laufen weiter.' },
          { title: 'Eviction', md: 'Danach werden die Pods **evictet**. Das Deployment/ReplicaSet erzeugt Ersatz auf anderen Nodes – ein **einzelner Pod** nicht. Der zurückkehrende Node ist **leer**.' },
        ] },
        { t: 'diagram', id: 'drain-sim', caption: 'Der Simulator führt jede Aktion wirklich aus: Node ausfallen lassen und Zeit vorspulen, cordon, drain (mit und ohne Flags), PodDisruptionBudget.' },
        { t: 'callout', kind: 'source', title: 'Korrektur: --pod-eviction-timeout', md: 'Die Quelle beschreibt die Wartezeit als `--pod-eviction-timeout=5m0s` am **kube-controller-manager**. Dieses Flag ist seit Jahren **deprecated und wurde entfernt**; die Eviction läuft über **taint-basierte** Mechanismen: der Node-Lifecycle-Controller setzt die Taints, die Wartezeit ist die `tolerationSeconds` des Pods (Standard 300 s). Wer sie für einzelne Pods verkürzen will, setzt eine eigene Toleration mit `tolerationSeconds`. (Prüfe das Verhalten deiner Version – Mitte 2024+ ist taint-basierte Eviction Standard.) Außerdem heißt die Datei `kube-controller-manager.service`, nicht `…/kube-controller-manager`.' },
        { t: 'callout', kind: 'pitfall', title: 'Das grüne Pod-Beispiel', md: 'Die Quelle sagt, der einzelne „green“-Pod sei bei einer Wartung „einfach weg“. Das gilt für **Node-Ausfall über 5 Minuten**. Bei einem `drain` lehnt kubectl so einen Pod ohne `--force` sogar ab – Kubernetes schützt dich davor, ihn versehentlich zu verlieren.' },
      ],
    },
    {
      title: 'cordon, drain, uncordon', level: 'production',
      blocks: [
        { t: 'compare', head: ['Befehl', 'Wirkung auf neue Pods', 'Wirkung auf laufende Pods', 'Einsatz'], rows: [
          ['`kubectl cordon NODE`', 'keine mehr (`SchedulingDisabled`)', 'unverändert', 'Node „einfrieren“, z. B. vor Analyse oder in Vorbereitung'],
          ['`kubectl drain NODE`', 'keine mehr (cordont implizit)', '**verdrängt** (graceful), Controller erzeugen Ersatz anderswo', 'Wartung, Neustart, Upgrade'],
          ['`kubectl uncordon NODE`', 'wieder erlaubt', 'unverändert – **nichts wandert zurück**', 'Nach der Wartung'],
        ] },
        { t: 'code', lang: 'bash', code: 'kubectl drain node01 --ignore-daemonsets      # DaemonSet-Pods bleiben (sie lassen sich nicht verdrängen)\nkubectl drain node01 --ignore-daemonsets --delete-emptydir-data --timeout=120s\nkubectl drain node01 --ignore-daemonsets --force     # auch Pods OHNE Controller (sie sind danach weg!)\n# … Node patchen, neu starten …\nkubectl uncordon node01' },
        { t: 'compare', head: ['Hindernis', 'Fehlermeldung (Auszug)', 'Option'], rows: [
          ['DaemonSet-Pods', 'cannot delete DaemonSet-managed Pods', '`--ignore-daemonsets`'],
          ['Pod ohne Controller', 'cannot delete Pods declare no controller', '`--force` (Pod geht verloren)'],
          ['emptyDir-Volume', 'cannot delete Pods with local storage', '`--delete-emptydir-data`'],
          ['PodDisruptionBudget', 'Cannot evict pod as it would violate the pod\'s disruption budget', 'Budget lockern, Replikas erhöhen oder warten; `--timeout`'],
        ] },
        { t: 'callout', kind: 'best', title: 'Wartungsablauf', md: '1. Kapazität prüfen: Passen die Pods auf die **anderen** Nodes (Requests, Taints, Affinity)? 2. `drain`. 3. Patchen/Neustart, `kubectl get nodes` bis `Ready`. 4. `uncordon` – sonst bleibt der Node dauerhaft leer. 5. Bei Bedarf Last neu verteilen (`rollout restart`).' },
        { t: 'callout', kind: 'internal', title: 'Was drain wirklich tut', md: 'Erst `cordon`, dann pro Pod ein Aufruf der **Eviction-API** (nicht `delete`): Sie beachtet **PodDisruptionBudgets** und die `terminationGracePeriodSeconds`. Scheitert drain mittendrin (DaemonSet, Timeout, PDB), **bleibt der Node cordoned** – prüfe das mit `get nodes`. Static/Mirror-Pods werden ignoriert.' },
      ],
    },
    {
      title: 'PodDisruptionBudgets (Ergänzung)', level: 'production',
      blocks: [
        { t: 'callout', kind: 'source', title: 'Nicht in der Quelle', md: 'Die Quelle behandelt PDBs nicht. Sie sind aber der häufigste Grund, warum ein `drain` „hängt“ – deshalb gehören sie in jede Wartungs-Mission. Alles in dieser Seite ist Kubernetes-Dokumentation („Disruptions“), nicht Teil der Quellseite.' },
        { t: 'code', lang: 'yaml', code: 'apiVersion: policy/v1            # policy/v1beta1 wurde in 1.25 entfernt\nkind: PodDisruptionBudget\nmetadata:\n  name: web-pdb\nspec:\n  minAvailable: 2                # ODER maxUnavailable: 1 – nie beides\n  selector:\n    matchLabels:\n      app: web' },
        { t: 'text', md: 'Rechenbeispiel: 3 Replikas, `minAvailable: 2` → **1** Pod darf gleichzeitig fehlen. `drain` verdrängt einen Pod, wartet, bis der Ersatz **bereit** ist (Readiness!), und fährt erst dann fort. Mit `minAvailable: 3` (= Replikas) oder `100%` darf **nie** ein Pod freiwillig gehen: `drain` wartet endlos.' },
        { t: 'callout', kind: 'pitfall', title: 'Grenzen', md: 'Ein PDB gilt für **freiwillige** Unterbrechungen (Eviction-API: drain, Cluster-Autoscaler, Upgrades). **Nicht** für Node-Ausfall, `kubectl delete pod` oder Deployment-Rollouts (die steuert `maxUnavailable` der Strategie). Ein Deployment mit **1 Replika** und `minAvailable: 1` blockiert jede Wartung.' },
        { t: 'code', lang: 'bash', code: 'kubectl create pdb web-pdb --selector=app=web --min-available=2\nkubectl get pdb                      # ALLOWED DISRUPTIONS: wie viele dürfen jetzt gehen?\nkubectl describe pdb web-pdb' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm101-c1', kind: 'terminal', concepts: ['nm.cordon'],
      prompt: 'Auf `node01` soll **kein neuer Pod** mehr landen, die laufenden Pods sollen aber **unberührt** bleiben. Welcher Befehl?',
      accept: ['^kubectl cordon node01$', '^kubectl cordon nodes? node01$'],
      example: 'kubectl cordon node01',
      output: 'node/node01 cordoned',
      near: [{ re: '^kubectl drain', msg: '`drain` cordont **und verdrängt** die laufenden Pods – gefragt war nur die Sperre.' }, { re: '^kubectl taint', msg: 'Ein Taint würde auch gehen (und mit `NoExecute` sogar verdrängen), aber `cordon` ist der dafür vorgesehene Befehl.' }, { re: '^kubectl uncordon', msg: '`uncordon` hebt eine Sperre auf – du willst sie setzen.' }],
      hint: 'Der Befehl hat nur einen Parameter: den Node-Namen.',
      explain: '`cordon` setzt `spec.unschedulable` – `get nodes` zeigt `SchedulingDisabled`. Bestehende Pods laufen weiter; nur der Scheduler meidet den Node.',
    },
    {
      id: 'm101-c2', kind: 'lab', concepts: ['nm.drain', 'nm.cordon', 'nm.outage'],
      prompt: 'Auf `node01` stehen Patches und ein Neustart an. Das Deployment `blue` (4 Replikas) soll weiterlaufen; auf **jedem** Node läuft der DaemonSet-Pod `log-agent` (`agent.yml`). Wende `agent.yml` an und versuche `kubectl drain node01` – lies den Fehler. Repariere den Aufruf (`--ignore-daemonsets`), starte den Node dann neu (`ssh node01`, `sudo reboot`), warte (`sleep 90`), prüfe `kubectl get nodes` und gib den Node wieder frei. Danach darf **kein** `blue`-Pod auf `node01` laufen (nichts wandert von selbst zurück).',
      seed: { nodes: NODES, deployments: [{ name: 'blue', image: 'nginx', replicas: 4, labels: { app: 'blue' } }], files: { 'agent.yml': { text: AGENT, kind: 'Object' } } },
      goals: [
        { text: 'Du hast den Fehler des ersten drain-Versuchs gesehen', goal: { t: 'ran', re: '^kubectl drain node01$' } },
        { text: 'node01 wurde geleert und neu gestartet', goal: { t: 'ran', re: '^sudo reboot$' } },
        { text: 'node01 ist `Ready` und schedulbar', goal: { t: 'node', name: 'node01', ready: true, unschedulable: false } },
        { text: '`blue` läuft mit 4 Replikas', goal: { t: 'deploy', name: 'blue', replicas: 4 } },
        { text: 'Auf node01 laufen keine Anwendungs-Pods', goal: { t: 'nodePods', node: 'node01', max: 0 } },
      ],
      solution: ['kubectl apply -f agent.yml', 'kubectl drain node01', 'kubectl drain node01 --ignore-daemonsets', 'ssh node01', 'sudo reboot', 'sleep 90', 'kubectl get nodes', 'kubectl uncordon node01', 'kubectl get pods -o wide'],
      hint: 'Der erste Versuch scheitert – aber `node01` ist danach trotzdem schon gesperrt. Nach dem Neustart fehlt noch ein Schritt, damit der Node wieder Pods bekommt.',
      explain: 'DaemonSet-Pods lassen sich nicht verdrängen (der Controller würde sie sofort zurückbringen); `--ignore-daemonsets` lässt sie stehen. Ein Neustart unter 5 Minuten ist unproblematisch, aber erst `uncordon` macht den Node wieder schedulbar – und die Pods kehren **nicht** von selbst zurück.',
    },
    {
      id: 'm101-c3', kind: 'lab', concepts: ['nm.outage'],
      prompt: 'Simuliere einen **echten Node-Ausfall**: `green.yml` legt den einzelnen Pod `green` auf `node02`; das Deployment `blue` hat 4 Replikas. Wende `green.yml` an, stoppe das kubelet von `node02` (`ssh node02`, `sudo systemctl stop kubelet`, `exit`) und beobachte mit `sleep 120` (nach ca. 40 s `NotReady`, Pods noch da!) und `kubectl get nodes`/`get pods -o wide`. Warte dann bis nach der Eviction (`sleep 300`) und stelle fest: `green` ist **weg**, `blue` wurde ersetzt. Starte das kubelet wieder (`ssh node02`, `sudo systemctl start kubelet`, `exit`).',
      seed: { nodes: NODES, deployments: [{ name: 'blue', image: 'nginx', replicas: 4, labels: { app: 'blue' } }], files: { 'green.yml': { text: GREEN, kind: 'Pod' } } },
      goals: [
        { text: 'Du hast den NotReady-Zustand gesehen', goal: { t: 'ran', re: '^kubectl get nodes$' } },
        { text: 'Der einzelne Pod `green` ist verloren', goal: { t: 'noPod', name: 'green' } },
        { text: '`blue` hat wieder 4 laufende Replikas', goal: { t: 'deploy', name: 'blue', replicas: 4 } },
        { text: 'node02 ist wieder `Ready` – und leer', goal: { t: 'node', name: 'node02', ready: true } },
        { text: 'Auf node02 laufen keine Anwendungs-Pods', goal: { t: 'nodePods', node: 'node02', max: 0 } },
      ],
      solution: ['kubectl apply -f green.yml', 'ssh node02', 'sudo systemctl stop kubelet', 'exit', 'sleep 120', 'kubectl get nodes', 'kubectl get pods -o wide', 'sleep 300', 'kubectl get pods -o wide', 'ssh node02', 'sudo systemctl start kubelet', 'exit', 'kubectl get nodes'],
      hint: 'Zeit ist die Zutat: ca. 40 s bis `NotReady`, dann 300 s Toleranz bis zur Eviction. Erst danach ist `green` weg.',
      explain: 'Vor Ablauf der 300 s läuft alles weiter – nur der Node ist `NotReady` und die Pods bekommen keinen Verkehr mehr. Danach evictet Kubernetes: Das Deployment erzeugt Ersatz auf `node01`, der **einzelne** Pod `green` hat keinen Controller und ist für immer weg. Der Node kehrt **leer** zurück (Simulator vereinfacht: real bleiben die alten Pods als `Terminating`, bis der Node zurückkommt).',
    },
    {
      id: 'm101-c4', kind: 'lab', concepts: ['nm.pdb', 'nm.drain'],
      prompt: 'Das Deployment `web` (3 Replikas) hat das PDB `web-pdb` mit `minAvailable: 3`. Versuche `kubectl drain node01 --ignore-daemonsets --timeout=20s` – es scheitert, weil **kein** Pod gehen darf. Lies `kubectl get pdb` (ALLOWED DISRUPTIONS) und ersetze das PDB durch eines mit `--min-available=2` (löschen und neu anlegen), damit der drain gelingt. Gib `node01` danach frei.',
      seed: { nodes: NODES, deployments: [{ name: 'web', image: 'nginx', replicas: 3, labels: { app: 'web' } }], pdbs: [{ name: 'web-pdb', selector: { app: 'web' }, minAvailable: 3 }] },
      goals: [
        { text: 'Du hast ALLOWED DISRUPTIONS geprüft', goal: { t: 'ran', re: '^kubectl (get|describe) pdb' } },
        { text: 'Das PDB lässt einen Pod gehen (`minAvailable` 2)', goal: { t: 'pdb', name: 'web-pdb', min: '2' } },
        { text: 'node01 wurde geleert und wieder freigegeben', goal: { t: 'node', name: 'node01', unschedulable: false } },
        { text: 'Auf node01 laufen keine Anwendungs-Pods', goal: { t: 'nodePods', node: 'node01', max: 0 } },
        { text: '`web` läuft mit 3 Replikas', goal: { t: 'deploy', name: 'web', replicas: 3 } },
      ],
      solution: ['kubectl get pdb', 'kubectl drain node01 --ignore-daemonsets --timeout=20s', 'kubectl delete pdb web-pdb', 'kubectl create pdb web-pdb --selector=app=web --min-available=2', 'kubectl drain node01 --ignore-daemonsets', 'kubectl uncordon node01', 'kubectl get pods -o wide'],
      hint: '`ALLOWED DISRUPTIONS` ist 0, weil `minAvailable` gleich der Replikazahl ist. Der gescheiterte drain hat `node01` schon gesperrt.',
      explain: 'Bei 3 Replikas und `minAvailable: 3` darf **nie** ein Pod freiwillig gehen. Mit `minAvailable: 2` ist genau ein Pod gleichzeitig erlaubt: drain verdrängt ihn, wartet auf den bereiten Ersatz und macht dann weiter. Ein PDB schützt Verfügbarkeit, kann Wartung aber blockieren – Budget und Replikazahl gehören zusammen geplant.',
    },
    {
      id: 'm101-c5', kind: 'yaml', concepts: ['nm.pdb'],
      prompt: 'Dieses PDB soll `web` bei Wartungen schützen, aber einen Pod gleichzeitig gehen lassen. Finde die **drei** Fehler.',
      code: PDB_BAD,
      bugs: [
        { line: 1, why: '`policy/v1beta1` wurde in Kubernetes **1.25 entfernt** – der API-Server kennt es nicht mehr. Heute: `policy/v1`.', fixes: ['apiVersion: policy/v1beta1', 'apiVersion: policy/v1', 'apiVersion: v1'], fix: 1 },
        { line: 6, why: '`minAvailable: 100%` erlaubt **nie** eine Unterbrechung – jeder `drain` würde endlos warten. Für „einen Pod darf gehen“ bei 3 Replikas: `2` (oder `66%`).', fixes: ['  minAvailable: 100%', '  minAvailable: 2', '  minAvailable: all'], fix: 1 },
        { line: 7, why: '`minAvailable` und `maxUnavailable` dürfen **nicht gemeinsam** stehen – es gilt genau eines von beiden.', fixes: ['  maxUnavailable: 1', '  # maxUnavailable entfernt – es gilt nur minAvailable', '  maxUnavailable: 0'], fix: 1 },
      ],
      hint: 'Zeilen zählen ab der Zeile `apiVersion` (1). Bedenke: veraltete API, eine Prozentzahl und doppelte Vorgaben.',
      explain: 'Ein gültiges PDB nutzt `policy/v1` und **genau eine** der Angaben `minAvailable`/`maxUnavailable`. Außerdem muss das Budget zur Replikazahl passen – sonst blockiert es jede Wartung.',
    },
    {
      id: 'm101-c6', kind: 'order', concepts: ['nm.drain', 'nm.cordon', 'nm.outage'],
      prompt: 'Bringe den **sicheren** Wartungsablauf für einen Worker-Node in die richtige Reihenfolge.',
      items: [
        'Prüfen, ob die anderen Nodes die Pods aufnehmen können (Kapazität, Taints) und ob PDBs existieren',
        '`kubectl drain NODE --ignore-daemonsets` – Node sperren und Pods verdrängen',
        'Node patchen und neu starten',
        '`kubectl get nodes` – warten, bis der Node wieder `Ready` ist',
        '`kubectl uncordon NODE` – Node wieder freigeben',
      ],
      hint: 'Erst planen, dann räumen, dann arbeiten, dann prüfen, dann freigeben.',
      explain: 'Ohne `uncordon` bleibt der Node auch nach dem Neustart gesperrt. Ohne die Kapazitätsprüfung bleiben verdrängte Pods womöglich `Pending`.',
    },
    {
      id: 'm101-c7', kind: 'classify', concepts: ['nm.cordon', 'nm.drain', 'nm.outage'],
      prompt: 'Welcher Ansatz passt zu welcher Situation?',
      categories: ['nur cordon', 'drain', 'weder noch (abwarten/prüfen)'],
      items: [
        { text: 'Du willst einen Node untersuchen, ohne dass Neues dazukommt – die laufenden Dienste sollen stabil bleiben', cat: 0, why: 'Nur sperren, nichts verdrängen.' },
        { text: 'Kernel-Update mit Neustart steht an, und du kannst nicht garantieren, dass der Node in 5 Minuten zurück ist', cat: 1, why: 'Kontrolliert räumen, damit Controller die Pods anderswo neu erstellen.' },
        { text: 'Ein Node ist `NotReady`, der Admin meldet: Neustart dauert 2 Minuten', cat: 2, why: 'Unter 5 Minuten bleiben die Pods bestehen (tolerationSeconds) – abwarten.' },
        { text: 'Der Node soll ausgemustert werden', cat: 1, why: 'Drain, dann Node aus dem Cluster entfernen.' },
        { text: 'Ein Node steht unter Verdacht (hohe Latenz); du willst vor dem Drain nur ruhig beobachten', cat: 0, why: 'Cordon stoppt neue Pods; geräumt wird später.' },
      ],
      hint: 'Räumen (Pods verdrängen) ist stärker als nur sperren; kurze Ausfälle löst Kubernetes selbst.',
      explain: 'cordon = sperren, drain = sperren + räumen. Kurze Ausfälle (< Toleranzzeit) braucht man nicht zu behandeln.',
    },
  ],
  quiz: [
    {
      id: 'm101-q1', kind: 'diagnose', concepts: ['nm.drain', 'nm.cordon'],
      prompt: 'Der Admin führt `kubectl drain node01` aus – es meldet einen Fehler. Danach steht in `get nodes` etwas Überraschendes. Finde heraus, was.',
      scenario: 'Cluster mit controlplane, node01, node02. Auf jedem Node läuft ein DaemonSet-Pod `log-agent`.',
      needClues: 2,
      commands: [
        { label: 'kubectl drain node01', re: '^kubectl drain node01$', out: 'node/node01 cordoned\nerror: unable to drain node "node01" due to error: cannot delete DaemonSet-managed Pods (use --ignore-daemonsets to ignore): default/log-agent-x7k2p, continuing command...\nThere are pending nodes to be drained:\n node01\ncannot delete DaemonSet-managed Pods (use --ignore-daemonsets to ignore): default/log-agent-x7k2p', clue: true },
        { label: 'kubectl get nodes', re: '^kubectl get nodes$', out: 'NAME           STATUS                     ROLES           AGE   VERSION\ncontrolplane   Ready                      control-plane   2d    v1.30.0\nnode01         Ready,SchedulingDisabled   <none>          2d    v1.30.0\nnode02         Ready                      <none>          2d    v1.30.0', clue: true },
        { label: 'kubectl get pods -o wide', re: '^kubectl get pods( -o wide)?$', out: 'NAME            READY   STATUS    NODE\nblue-5d4-a1     1/1     Running   node01\nblue-5d4-b2     1/1     Running   node02\nlog-agent-x7k2p 1/1     Running   node01', clue: true },
        { label: 'kubectl describe node node01', re: '^kubectl describe node node01$', out: 'Taints:             node.kubernetes.io/unschedulable:NoSchedule\nUnschedulable:      true' },
      ],
      question: 'Was ist passiert?',
      options: [
        { text: 'Der Node wurde **gesperrt** (cordoned), aber nichts verdrängt: drain bricht bei DaemonSet-Pods ab, **bevor** es evictet. Mit `--ignore-daemonsets` wiederholen (und am Ende `uncordon`).', why: '' },
        { text: 'Der Node wurde vollständig geleert; `SchedulingDisabled` ist nur eine Anzeige.', why: 'Die `blue`-Pods laufen noch auf node01 – nichts wurde verdrängt.' },
        { text: 'Der Befehl hat den Node nicht verändert, weil er fehlgeschlagen ist.', why: 'Das Cordon passiert **vor** dem Räumen und bleibt bestehen.' },
        { text: 'node01 ist ausgefallen (NotReady).', why: 'Er ist `Ready` – nur gesperrt.' },
      ],
      correct: 0,
      hint: 'Vergleiche `get nodes` und `get pods -o wide` mit dem Fehlertext.',
      explain: '`drain` = cordon + evict. Bricht es ab, bleibt das cordon bestehen. Vergessene Sperren sind eine klassische Fehlerquelle („node01 bekommt nie Pods“).',
    },
    {
      id: 'm101-q2', kind: 'choice', concepts: ['nm.outage', 'nm.cordon'],
      prompt: 'node01 war für 20 Minuten offline und ist wieder `Ready`. Auf node01 lief ein Pod des Deployments `blue` und ein einzelner Pod `green`. Was ist der Stand?',
      options: [
        { text: '`blue` wurde auf anderen Nodes ersetzt, `green` ist weg; node01 ist leer – Pods kommen erst durch neue Planung (Scale, Neuanlage) zurück.', why: '' },
        { text: 'Beide Pods laufen wieder auf node01, sobald das kubelet startet.', why: 'Nach 5 Minuten Toleranz sind sie evictet – das kubelet findet einen leeren Node.' },
        { text: 'Beide Pods sind auf anderen Nodes neu erstellt worden.', why: '`green` hat keinen Controller, der ihn ersetzen könnte.' },
        { text: '`green` wurde auf einen anderen Node verschoben, `blue` ist weg.', why: 'Genau umgekehrt: Pods mit Controller werden ersetzt.' },
      ],
      correct: 0,
      hint: 'Wer erzeugt Ersatz – und nach welcher Wartezeit?',
      explain: 'Nach ca. 5 Minuten Eviction: Controller (ReplicaSet) ersetzen ihre Pods, einzelne Pods sind verloren. Der Node kommt leer zurück.',
    },
    {
      id: 'm101-q3', kind: 'multi', concepts: ['nm.cordon', 'nm.drain', 'nm.pdb'],
      prompt: 'Welche Aussagen zu Wartung und Eviction stimmen?',
      options: [
        { text: '`cordon` lässt laufende Pods unberührt.', correct: true, why: 'Es setzt nur `unschedulable`.' },
        { text: 'Nach `uncordon` wandern verdrängte Pods automatisch auf den Node zurück.', correct: false, why: 'Nichts wandert zurück; nur neue Pods dürfen dorthin.' },
        { text: '`drain` nutzt die Eviction-API und beachtet PodDisruptionBudgets.', correct: true, why: 'Deshalb wartet drain, wenn das Budget verletzt würde.' },
        { text: 'Ein PDB schützt auch vor einem plötzlichen Node-Ausfall.', correct: false, why: 'PDBs gelten nur für freiwillige Unterbrechungen.' },
        { text: 'Scheitert `drain`, ist der Node trotzdem bereits cordoned.', correct: true, why: 'Cordon ist der erste Schritt.' },
      ],
      hint: 'Freiwillig (Eviction) gegenüber unfreiwillig (Ausfall).',
      explain: 'cordon sperrt, drain räumt über die Eviction-API (mit PDB-Prüfung), uncordon gibt frei – Pods wandern nicht zurück. PDBs wirken nur bei freiwilligen Unterbrechungen.',
    },
  ],
  reward: { xp: 380, credits: 120, item: 'Wartungsschlüssel', lore: 'Das Dock öffnet seine erste Schleuse: Du kannst Nodes sperren, räumen und freigeben, ohne dass NEXUS es merkt – und weißt, wann Kubernetes das für dich erledigt.' },
  summary: [
    'Node weg: ca. **40 s** bis `NotReady`, dann **300 s** Toleranz (Taint-basiert), danach Eviction. Deployments werden ersetzt, **einzelne Pods sind weg**, der Node kehrt **leer** zurück. (`--pod-eviction-timeout` der Quelle ist veraltet.)',
    '`cordon` = sperren (laufende Pods bleiben); `drain` = cordon + **verdrängen** (Eviction-API); `uncordon` = freigeben – **nichts wandert zurück**.',
    'drain verlangt `--ignore-daemonsets`, bei Pods ohne Controller `--force`, bei emptyDir `--delete-emptydir-data`. Scheitert es, bleibt der Node **cordoned**.',
    'PodDisruptionBudget (`policy/v1`, `minAvailable` **oder** `maxUnavailable`) kann drain blockieren; kein Schutz bei Ausfall. (Ergänzung, nicht in der Quelle.)',
  ],
}
