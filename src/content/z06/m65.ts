import type { Mission } from '../../core/types'

const POD = (name: string, cpu: string, extra = '', cont = '') => `apiVersion: v1\nkind: Pod\nmetadata:\n  name: ${name}\n  labels:\n    app: ${name}\nspec:\n${extra}  containers:\n  - name: ${name}\n    image: nginx\n${cont}    resources:\n      requests:\n        cpu: ${cpu}\n        memory: 128Mi\n`
const PC = 'apiVersion: scheduling.k8s.io/v1\nkind: PriorityClass\nmetadata:\n  name: high-priority\nvalue: 1000000\nglobalDefault: false\ndescription: nur-fuer-kritische-dienste\n'
const PC_SRC = 'apiVersion: scheduling.k8s.io/v1\nkind: PriorityClass\nmetadata:\n  name: high-priority\nspec:\n  value: 1000000\n  globalDefault: false\n'
const N1 = [{ name: 'cp-01', role: 'control-plane' as const }, { name: 'node01', cpu: 2, memory: '4Gi' }]
const NH = [{ name: 'cp-01', role: 'control-plane' as const }, { name: 'node01', cpu: 2, memory: '4Gi', taints: ['hold=true:NoSchedule'] }]

export const m65: Mission = {
  id: 'm-6-5', zoneId: 'z06', order: 5, title: 'Prioritäten, Plugins und Profile', sourceId: '2.11', difficulty: 4, minutes: 30,
  alert: 'ORBITAL-WERFT · Der Zahlungs-Frachter steht im Stau hinter einem Schrott-Transporter. Der Lotse arbeitet streng nach Reihenfolge – bis jemand die Rangordnung einführt.',
  briefing: 'Du schaust in die Maschine: Ein Scheduling-Zyklus besteht aus **Queue, Filter, Score und Bind** – jeder Schritt wird von **Plugins** an **Extension Points** erledigt. **PriorityClasses** ordnen Pods (und erlauben Preemption), und **Profile** verändern das Verhalten pro `schedulerName`. Die Quelle enthält hier fehlerhaftes YAML, das wir richtigstellen.',
  concepts: [
    { id: 'prof.cycle', title: 'Der Scheduling-Zyklus', skill: 'scheduling', summary: 'Pods warten in der **Scheduling-Queue**, werden nach Priorität sortiert, durchlaufen **Filter** (ungeeignete Nodes raus), **Score** (Rest bewerten) und **Bind** (Node eintragen). Scoring lehnt nie ab – es sortiert nur.' },
    { id: 'prof.priority', title: 'PriorityClass und Preemption', skill: 'scheduling', summary: '`PriorityClass` (Feld `value` auf **oberster Ebene**) + `priorityClassName` im Pod. Höhere Werte werden früher einsortiert; passt ein Pod nirgends, kann der Scheduler **Pods niedrigerer Priorität verdrängen** (Preemption; abschaltbar mit `preemptionPolicy: Never`). Priorität ≠ QoS-Klasse.' },
    { id: 'prof.plugins', title: 'Plugins und Extension Points', skill: 'architecture', summary: 'Jede Phase ist ein Extension Point (`queueSort`, `preFilter`, `filter`, `postFilter`, `preScore`, `score`, `reserve`, `permit`, `preBind`, `bind`, `postBind`). Beispiele: PrioritySort (Queue), NodeResourcesFit/NodeName/NodeUnschedulable/TaintToleration (Filter), ImageLocality/NodeResourcesFit (Score), DefaultBinder (Bind).' },
    { id: 'prof.config', title: 'Profile konfigurieren', skill: 'configuration', summary: 'Ein Scheduler kann seit 1.18 mehrere **Profile** mit eigenem `schedulerName` betreiben. Je Profil lassen sich Plugins pro Extension Point **ein-/ausschalten** (`plugins.score.disabled: - name: …`, `*` = alle) und über `pluginConfig` parametrieren (z. B. `scoringStrategy`).' },
    { id: 'prof.pitfalls', title: 'Stolperfallen', skill: 'troubleshooting', summary: 'Filter-Plugins abzuschalten hebt Garantien auf (z. B. Taints). Hohe Priorität ohne passende Ressourcen verdrängt andere Pods – Kollateralschaden. Unbekannte `priorityClassName` → Pod wird abgelehnt. Mehrere `globalDefault`-Klassen sind unzulässig.' },
  ],
  theory: [
    {
      title: 'Der Scheduling-Zyklus', level: 'basics',
      blocks: [
        { t: 'callout', kind: 'why', title: 'Warum das Innere kennen?', md: 'Wer versteht, **wo** eine Entscheidung fällt, findet Fehler schneller: Gehört das Problem in die Queue (Reihenfolge), den Filter (Nodes fliegen raus), den Score (Wahl unter mehreren) oder den Bind (Eintragen)?' },
        { t: 'diagram', id: 'sched-pipeline', caption: 'Starte Zyklen: Die Queue liefert den Pod mit der höchsten Priorität; Filter und Score entscheiden über den Node. Wechsle Queue-Plugin und Score-Strategie.' },
        { t: 'steps', steps: [
          { title: '① Queue', md: 'Alle wartenden Pods; **PrioritySort** sortiert nach `priority`, bei Gleichstand nach Eingangszeit.' },
          { title: '② Filter', md: 'Nodes ohne ausreichende Ressourcen (**NodeResourcesFit**), mit nicht tolerierten Taints (**TaintToleration**), passendem Namen/Selektor (**NodeName**, **NodeAffinity**), nicht gesperrt (**NodeUnschedulable**).' },
          { title: '③ Score', md: 'Jeder übrige Node erhält Punkte, z. B. nach freien Ressourcen (**NodeResourcesFit**) oder vorhandenem Image (**ImageLocality**). Höchster Score gewinnt.' },
          { title: '④ Bind', md: '**DefaultBinder** trägt den Node im Pod ein (das Binding aus Sektor „Manuelles Scheduling“).' },
        ] },
        { t: 'callout', kind: 'source', title: 'Zum Score-Beispiel der Quelle', md: 'Die Quelle bewertet Nodes nach „übrig bleibender CPU“ und wählt den mit dem meisten Rest. Das entspricht der Standardstrategie **LeastAllocated** (verteilen). Es gibt auch **MostAllocated** (packen) – konfigurierbar. Und: Ein Plugin wie **ImageLocality** *bevorzugt* nur; hat kein Node das Image, wird trotzdem platziert.' },
      ],
    },
    {
      title: 'Priorität und Preemption', level: 'basics',
      blocks: [
        { t: 'code', lang: 'yaml', code: 'apiVersion: scheduling.k8s.io/v1\nkind: PriorityClass\nmetadata:\n  name: high-priority\nvalue: 1000000            # auf oberster Ebene!\nglobalDefault: false\ndescription: "Nur für kritische Dienste"\n---\napiVersion: v1\nkind: Pod\nmetadata:\n  name: payments\nspec:\n  priorityClassName: high-priority\n  containers:\n  - name: app\n    image: nginx\n    resources:\n      requests:\n        cpu: "2"' },
        { t: 'callout', kind: 'source', title: 'Fehler in den Beispielen der Quelle', md: '**1.** Die PriorityClass der Quelle setzt `value` und `globalDefault` unter `spec:` – es gibt dort **kein `spec`**; `value`, `globalDefault`, `description`, `preemptionPolicy` stehen auf **oberster Ebene** (der API-Server meldet `unknown field "spec"`). **2.** Das Pod-Beispiel enthält im **Container** ein Feld `description` – das kennt der Container nicht (die Beschreibung gehört in die PriorityClass). **3.** Der Pod fordert `cpu: "10"` an – nur sinnvoll, wenn ein Node so viel frei hat.' },
        { t: 'compare', head: ['', 'Priorität (PriorityClass)', 'QoS-Klasse'], rows: [
          ['Entsteht aus', '`priorityClassName` → `value`', 'Requests/Limits der Container'],
          ['Wirkt beim', '**Scheduling** (Queue, Preemption)', '**Verdrängung zur Laufzeit** (Speicherdruck)'],
          ['Wertebereich', '≤ 1 Mrd. für eigene Klassen; System-Klassen darüber', 'Guaranteed / Burstable / BestEffort'],
        ] },
        { t: 'callout', kind: 'internal', title: 'Preemption (Ergänzung zur Quelle)', md: 'Findet ein Pod **keinen** Node, prüft der Scheduler, ob das Entfernen von Pods **niedrigerer Priorität** Platz schaffen würde. Dann werden diese Pods **verdrängt** (im echten Cluster mit Grace Period) und der wichtige Pod wird dort platziert. Mit `preemptionPolicy: Never` wartet ein Pod stattdessen. Das ist **nicht** in der Quelle – hier als Ergänzung, weil Priorität sonst nur halb erklärt wäre. Im Simulator wird die Verdrängung vereinfacht sofort ausgeführt.' },
      ],
    },
    {
      title: 'Plugins und Profile', level: 'advanced',
      blocks: [
        { t: 'compare', head: ['Plugin', 'Extension Point(s)', 'Aufgabe'], rows: [
          ['PrioritySort', 'queueSort', 'Reihenfolge nach Priorität'],
          ['NodeName', 'filter', 'prüft `spec.nodeName`'],
          ['NodeUnschedulable', 'filter', 'wirft Nodes mit `unschedulable: true` raus'],
          ['TaintToleration', 'filter, score', 'Taints/Tolerations (PreferNoSchedule → Score)'],
          ['NodeResourcesFit', 'filter, score', 'Requests vs. freie Ressourcen; Score nach Strategie'],
          ['ImageLocality', 'score', 'bevorzugt Nodes mit dem Image (lehnt nie ab)'],
          ['DefaultBinder', 'bind', 'trägt den Node im Pod ein'],
        ] },
        { t: 'code', lang: 'yaml', code: 'apiVersion: kubescheduler.config.k8s.io/v1\nkind: KubeSchedulerConfiguration\nprofiles:\n- schedulerName: no-taint-scheduler\n  plugins:\n    score:\n      disabled:\n      - name: TaintToleration\n- schedulerName: bin-packing\n  pluginConfig:\n  - name: NodeResourcesFit\n    args:\n      scoringStrategy:\n        type: MostAllocated' },
        { t: 'text', md: 'Ein Scheduler kann **mehrere Profile** gleichzeitig (seit 1.18), jedes mit eigenem `schedulerName`. Pods wählen es wie einen eigenen Scheduler – ohne zweiten Prozess. Mit `disabled: - name: "*"` schaltest du alle Plugins eines Extension Points ab (dann nur eigene aktivieren).' },
        { t: 'callout', kind: 'pitfall', title: 'Vorsicht beim Abschalten', md: 'Das Abschalten von **Filter**-Plugins entfernt Garantien (z. B. Taints oder Ressourcenprüfung) – Pods landen dort, wo sie nie hin sollten. Score-Plugins zu ändern ist harmloser: Es verschiebt nur die Reihenfolge der geeigneten Nodes.' },
        { t: 'callout', kind: 'source', title: 'Hinweis zur Quelle', md: 'Die Profil-Konfiguration der Quelle ist nur als Bild vorhanden (hier nicht lesbar). Das Beispiel oben ist eine eigene, an die offizielle Dokumentation angelehnte Ergänzung. Die Namen der Plugins und Extension Points sind der Kubernetes-Dokumentation („Scheduler Configuration“) zu entnehmen und können sich mit Versionen ändern.' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm65-c1', kind: 'lab', concepts: ['prof.priority', 'prof.cycle', 'prof.pitfalls'],
      prompt: '`node01` hat 2 CPU. Der Pod `batch` (`low.yml`, 1,5 CPU, normale Priorität) läuft dort. Lege dann `payments` (`high.yml`, 1,5 CPU, `priorityClassName: high-priority`) an: Er wird abgelehnt, weil die PriorityClass fehlt. Lege sie an (`priority.yml`) und wende `high.yml` erneut an – `payments` muss **den Platz erhalten**. Prüfe die Events.',
      seed: { nodes: N1, files: { 'priority.yml': { text: PC, kind: 'Object' }, 'low.yml': { text: POD('batch', '1500m'), kind: 'Pod' }, 'high.yml': { text: POD('payments', '1500m', '  priorityClassName: high-priority\n'), kind: 'Pod' } } },
      goals: [
        { text: 'PriorityClass `high-priority` existiert', goal: { t: 'exists', kind: 'priorityclass', name: 'high-priority' } },
        { text: '`payments` läuft auf `node01`', goal: { t: 'podOn', pod: 'payments', node: 'node01' } },
        { text: '`batch` wurde verdrängt', goal: { t: 'noPod', name: 'batch' } },
        { text: 'Du hast die Events geprüft', goal: { t: 'ran', re: '^kubectl get events' } },
      ],
      solution: ['kubectl apply -f low.yml', 'kubectl apply -f high.yml', 'kubectl apply -f priority.yml', 'kubectl apply -f high.yml', 'kubectl get events', 'kubectl get pods -o wide'],
      hint: 'Erst die PriorityClass, dann der Pod. Beachte: `payments` findet auf `node01` nur Platz, wenn `batch` weicht.',
      explain: 'Ohne PriorityClass lehnt der API-Server den Pod ab (`no PriorityClass with name … was found`). Mit Klasse (1.000.000) passt `payments` nicht neben `batch` – der Scheduler **verdrängt** den Pod niedrigerer Priorität (Event `Preempted`).',
    },
    {
      id: 'm65-c2', kind: 'lab', concepts: ['prof.cycle', 'prof.priority', 'prof.plugins'],
      prompt: '`node01` (2 CPU) ist vorübergehend mit `hold=true:NoSchedule` gesperrt. Lege `priority.yml`, dann **zuerst** den normalen Pod `batch` (`low.yml`), danach `payments` (`high.yml`) an – beide sind Pending. Hebe die Sperre auf (`kubectl taint nodes node01 hold=true:NoSchedule-`). Wer bekommt den Platz? (Beide zusammen passen nicht auf den Node.)',
      seed: { nodes: NH, files: { 'priority.yml': { text: PC, kind: 'Object' }, 'low.yml': { text: POD('batch', '1500m'), kind: 'Pod' }, 'high.yml': { text: POD('payments', '1500m', '  priorityClassName: high-priority\n'), kind: 'Pod' } } },
      goals: [
        { text: 'Du hast die Sperre aufgehoben', goal: { t: 'nodeTaint', node: 'node01', key: 'hold', has: false } },
        { text: '`payments` (hohe Priorität) läuft auf `node01`', goal: { t: 'podOn', pod: 'payments', node: 'node01' } },
        { text: '`batch` bleibt Pending (obwohl älter)', goal: { t: 'podPending', pod: 'batch' } },
      ],
      solution: ['kubectl apply -f priority.yml', 'kubectl apply -f low.yml', 'kubectl apply -f high.yml', 'kubectl get pods', 'kubectl taint nodes node01 hold=true:NoSchedule-', 'kubectl get pods -o wide', 'kubectl describe pod batch'],
      hint: 'Nach dem Entfernen des Taints werden wartende Pods erneut betrachtet – in welcher Reihenfolge?',
      explain: 'Das Queue-Plugin **PrioritySort** ordnet nach Priorität, nicht nach Alter: `payments` kommt zuerst an die Reihe und belegt den Node; `batch` bleibt mit `Insufficient cpu` Pending. Preemption greift hier nicht, weil `batch` (Priorität 0) gar nicht erst läuft.',
    },
    {
      id: 'm65-c3', kind: 'lab', concepts: ['prof.priority', 'prof.pitfalls'],
      prompt: 'Die PriorityClass aus der Quelle (`priority-source.yml`) wird vom API-Server abgelehnt: Wende sie an und lies die Meldung. Lege danach die korrigierte Fassung (`priority.yml`) an. Der Pod `webapp` (`webapp.yml`) enthält zudem ein ungültiges Feld im Container – entferne die Zeile (`sed -i`) und starte ihn; er muss mit Priorität 1000000 laufen (`describe pod`).',
      seed: { nodes: N1, files: { 'priority-source.yml': { text: PC_SRC, kind: 'Object' }, 'priority.yml': { text: PC, kind: 'Object' }, 'webapp.yml': { text: POD('webapp', '500m', '  priorityClassName: high-priority\n', '    description: nur-kritisch\n'), kind: 'Pod' } } },
      goals: [
        { text: 'Du hast die fehlerhafte Fassung der Quelle ausprobiert', goal: { t: 'ran', re: '^kubectl apply -f priority-source\\.yml$' } },
        { text: 'PriorityClass `high-priority` existiert', goal: { t: 'exists', kind: 'priorityclass', name: 'high-priority' } },
        { text: '`webapp` läuft', goal: { t: 'pods', label: ['app', 'webapp'], n: 1 } },
        { text: 'Du hast die Priorität im `describe pod` geprüft', goal: { t: 'ran', re: '^kubectl describe pod webapp$' } },
      ],
      solution: ['kubectl apply -f priority-source.yml', 'kubectl apply -f priority.yml', 'kubectl apply -f webapp.yml', "sed -i 's/    description: nur-kritisch//' webapp.yml", 'kubectl apply -f webapp.yml', 'kubectl describe pod webapp'],
      hint: '`value` steht bei der PriorityClass auf oberster Ebene. Im Pod ist `description` unter `containers` ungültig.',
      explain: 'PriorityClass hat kein `spec`; `description` gehört dorthin, nicht in den Container. Strikte Dekodierung nennt das jeweilige unbekannte Feld.',
    },
    {
      id: 'm65-c4', kind: 'yaml', concepts: ['prof.config', 'prof.plugins'],
      prompt: 'Diese Scheduler-Konfiguration definiert zwei Profile. Finde die drei Fehler.',
      code: 'apiVersion: kubescheduler.config.k8s.io/v1\nkind: KubeSchedulerConfiguration\nprofiles:\n- schedulerName: no-taint-scheduler\n  plugin:\n    score:\n      disabled:\n      - TaintToleration\n- schedulerName: bin-packing\n  pluginConfig:\n  - name: NodeResourcesFit\n    args:\n      scoringStrategy:\n        type: MostAlocated',
      bugs: [
        { line: 5, why: 'Der Schlüssel heißt `plugins` (Plural).', fixes: ['  plugin:', '  plugins:', '  plugin-list:'], fix: 1 },
        { line: 8, why: 'Plugins werden als Objekte mit `name` angegeben: `- name: TaintToleration`.', fixes: ['      - TaintToleration', '      - name: TaintToleration', '      - plugin: TaintToleration'], fix: 1 },
        { line: 14, why: 'Die Strategie heißt `MostAllocated` (mit zwei l).', fixes: ['        type: MostAlocated', '        type: MostAllocated', '        type: BinPack'], fix: 1 },
      ],
      hint: 'Schlüsselname, Listenelement-Struktur, Schreibweise der Strategie.',
      explain: '`plugins.score.disabled` ist eine Liste von Objekten mit `name`; `scoringStrategy.type` kennt `LeastAllocated`, `MostAllocated`, `RequestedToCapacityRatio`.',
    },
    {
      id: 'm65-c5', kind: 'classify', concepts: ['prof.plugins', 'prof.cycle'],
      prompt: 'In welcher Phase wirkt das Plugin (jeweils die **Hauptphase**)?',
      categories: ['Queue (Reihenfolge)', 'Filter', 'Score', 'Bind'],
      items: [
        { text: 'PrioritySort', cat: 0, why: 'sortiert die Scheduling-Queue.' },
        { text: 'NodeUnschedulable', cat: 1, why: 'wirft Nodes mit unschedulable-Flag raus.' },
        { text: 'NodeName', cat: 1, why: 'prüft `spec.nodeName`.' },
        { text: 'ImageLocality', cat: 2, why: 'bevorzugt Nodes mit vorhandenem Image – lehnt nie ab.' },
        { text: 'DefaultBinder', cat: 3, why: 'trägt den Node im Pod ein.' },
      ],
      hint: 'Wer sortiert, wer filtert, wer bewertet, wer bindet?',
      explain: 'Queue: PrioritySort; Filter: NodeName, NodeUnschedulable (auch NodeResourcesFit, TaintToleration); Score: ImageLocality (auch NodeResourcesFit); Bind: DefaultBinder.',
    },
    {
      id: 'm65-c6', kind: 'order', concepts: ['prof.cycle'],
      prompt: 'Bringe die Phasen eines Scheduling-Zyklus in die richtige Reihenfolge.',
      items: ['Pod erhält Platz in der Scheduling-Queue (sortiert nach Priorität)', 'Filter: ungeeignete Nodes werden aussortiert', 'Score: übrige Nodes werden bewertet', 'Der Node mit dem höchsten Score wird gewählt', 'Bind: der Node wird im Pod eingetragen (`nodeName`)'],
      hint: 'Queue → Filter → Score → Auswahl → Bind.',
      explain: 'Die Reihenfolge ist fest; Plugins wirken an den Extension Points dieser Phasen.',
    },
    {
      id: 'm65-c7', kind: 'terminal', concepts: ['prof.priority'],
      prompt: 'Liste alle PriorityClasses des Clusters.',
      accept: ['^kubectl get (priorityclasses?|pc)$'],
      example: 'kubectl get priorityclasses',
      output: 'NAME                      VALUE        GLOBAL-DEFAULT   AGE\nhigh-priority             1000000      false            1m\nsystem-cluster-critical   2000000000   false            2d\nsystem-node-critical      2000001000   false            2d',
      near: [{ re: '^kubectl get pods', msg: 'PriorityClasses sind eigene Objekte (clusterweit).' }],
      hint: 'Ressourcentyp: priorityclasses (Kurzform pc).',
      explain: 'PriorityClasses sind **clusterweit** (nicht namespaced). Die System-Klassen liegen über allen eigenen.',
    },
    {
      id: 'm65-c8', kind: 'fill', concepts: ['prof.cycle', 'prof.config', 'prof.plugins'],
      prompt: 'Vervollständige.',
      template: 'Beim {0} bleiben nur geeignete Nodes übrig, beim {1} werden sie bewertet. Mit `plugins.score.disabled` schaltest du Plugins pro {2} ab.',
      blanks: [
        { options: ['Filter', 'Bind', 'Score'], correct: 0, why: 'Filter wirft aus.' },
        { options: ['Score', 'Queue', 'Filter'], correct: 0, why: 'Score vergibt Punkte.' },
        { options: ['Extension Point', 'Namespace', 'Node'], correct: 0, why: 'Konfiguration pro Extension Point und Profil.' },
      ],
      hint: 'Filter vor Score; Plugins hängen an Extension Points.',
      explain: 'Filter → Score; Plugins werden je Extension Point konfiguriert.',
    },
  ],
  quiz: [
    {
      id: 'm65-q1', kind: 'diagnose', concepts: ['prof.priority', 'prof.pitfalls', 'prof.cycle'],
      prompt: 'Der Pod `payments` hat hohe Priorität, hängt aber in Pending, während Pods mit niedriger Priorität laufen. Warum?',
      scenario: 'Der Cluster ist voll. `payments` nutzt `priorityClassName: critical-no-preempt`.',
      needClues: 2,
      commands: [
        { label: 'kubectl describe pod payments', re: '^kubectl describe pods? payments$', out: 'Priority:  900000\nPriority Class Name:  critical-no-preempt\nEvents:\n  Warning  FailedScheduling  default-scheduler  0/3 nodes are available: 3 Insufficient cpu.', clue: true },
        { label: 'kubectl describe priorityclass critical-no-preempt', re: '^kubectl describe (priorityclass|pc) critical-no-preempt$', out: 'Name:              critical-no-preempt\nValue:             900000\nGlobalDefault:     false\nPreemptionPolicy:  Never', clue: true },
        { label: 'kubectl get pods', re: '^kubectl get pods?$', out: 'NAME        READY   STATUS    AGE\npayments    0/1     Pending   5m\nbatch-1     1/1     Running   3h' },
        { label: 'kubectl get nodes', re: '^kubectl get nodes?$', out: 'NAME    STATUS\nnode01  Ready\nnode02  Ready\nnode03  Ready' },
      ],
      question: 'Warum werden die niedrigeren Pods nicht verdrängt?',
      options: [
        { text: 'Die PriorityClass hat `preemptionPolicy: Never`: Der Pod wird nach Priorität einsortiert, verdrängt aber keine anderen Pods und wartet auf freie Ressourcen.', why: '' },
        { text: 'Priorität wirkt nur zur Laufzeit, nicht beim Scheduling.', why: 'Sie wirkt gerade beim Scheduling.' },
        { text: 'Der Scheduler ignoriert PriorityClasses mit Wert unter 1.000.000.', why: 'Es gibt keinen solchen Schwellenwert.' },
        { text: 'Die QoS-Klasse des Pods ist BestEffort.', why: 'QoS regelt die Verdrängung zur Laufzeit, nicht die Preemption.' },
      ],
      correct: 0, hint: 'Lies das Feld `PreemptionPolicy`.', explain: 'Mit `Never` darf der Pod andere nicht verdrängen – er rückt nur in der Queue vor.',
    },
    {
      id: 'm65-q2', kind: 'choice', concepts: ['prof.config', 'prof.pitfalls'],
      prompt: 'Du willst, dass ein Profil **nur** nach freiem Speicher bewertet und Taints beim Scoring ignoriert. Was ist die sauberste Lösung?',
      options: [
        { text: 'Ein zweites **Profil** mit eigenem `schedulerName` anlegen und dort Score-Plugins abschalten bzw. konfigurieren; Pods wählen es per `schedulerName`.', why: '' },
        { text: 'Das Filter-Plugin TaintToleration abschalten.', why: 'Das hebt die Taint-Garantie komplett auf.' },
        { text: 'Den Standard-Scheduler neu kompilieren.', why: 'Unnötig – Konfiguration genügt.' },
        { text: 'In jedem Pod `nodeName` setzen.', why: 'Das umgeht den Scheduler vollständig.' },
      ],
      correct: 0, hint: 'Score ändern ist harmlos, Filter ändern gefährlich.', explain: 'Profile erlauben Variationen pro `schedulerName`, ohne zweiten Prozess und ohne Garantien zu brechen.',
    },
    {
      id: 'm65-q3', kind: 'multi', concepts: ['prof.priority', 'prof.plugins', 'prof.cycle'],
      prompt: 'Welche Aussagen sind richtig?',
      options: [
        { text: '`value` einer PriorityClass steht auf oberster Ebene des Objekts (nicht unter `spec`).', correct: true, why: 'Die Quelle liegt hier falsch.' },
        { text: 'ImageLocality lehnt Nodes ohne das Image ab.', correct: false, why: 'Es erhöht nur den Score.' },
        { text: 'Priorität und QoS-Klasse sind dasselbe.', correct: false, why: 'Priorität: Scheduling/Preemption; QoS: Verdrängung zur Laufzeit.' },
        { text: 'Ein Scheduler kann mehrere Profile mit unterschiedlichen `schedulerName` betreiben.', correct: true, why: 'Seit Kubernetes 1.18.' },
        { text: 'Hohe Priorität kann bei Ressourcenmangel Pods niedrigerer Priorität verdrängen.', correct: true, why: 'Preemption (außer `preemptionPolicy: Never`).' },
      ],
      hint: 'Drei Aussagen stimmen.', explain: 'PriorityClass top-level, mehrere Profile, Preemption; ImageLocality nur Score; Priorität ≠ QoS.',
    },
  ],
  reward: { xp: 280, credits: 90, item: 'Rangordnungs-Siegel', lore: 'Der Lotse kennt jetzt seine Regeln – und du kennst die Hebel dahinter. Fünf Missionen Scheduling II liegen hinter dir. Bleibt das Abschlussgefecht: ein Cluster, in dem alles zugleich klemmt.' },
  summary: [
    'Zyklus: **Queue (PrioritySort) → Filter → Score → Bind**; Plugins hängen an Extension Points. Scoring sortiert nur, Filter schließt aus.',
    '**PriorityClass** (`value` top-level!) + `priorityClassName`; hohe Priorität wird früher einsortiert und kann niedrigere Pods verdrängen (Preemption; `preemptionPolicy: Never` verhindert das). Priorität ≠ QoS.',
    '**Profile** (seit 1.18): mehrere `schedulerName`s in einem Scheduler, Plugins pro Extension Point ein-/ausschalten, `pluginConfig` (z. B. `MostAllocated`). Filter nicht leichtfertig abschalten.',
  ],
}
