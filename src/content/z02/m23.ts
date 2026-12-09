import type { Mission } from '../../core/types'

export const m23: Mission = {
  id: 'm-2-3', zoneId: 'z02', order: 3, title: 'ReplicaSets: Fließbänder, die nie leerlaufen', sourceId: '1.10', difficulty: 3, minutes: 18,
  alert: 'FERTIGUNGSBAND 2 · Eine Kapsel fällt aus – und die Foundry produziert nicht nach. Ein einzelner Pod ersetzt sich nicht selbst. Es fehlt ein Wächter, der die Stückzahl hält.',
  briefing: 'Der ReplicaSet-Controller vergleicht ständig Soll und Ist. Du lernst, wie er mit Labels und Selektoren „seine“ Pods erkennt, wie du die Replikazahl änderst und welche Behauptungen der Quelle du korrigieren musst.',
  concepts: [
    { id: 'rs.selfheal', title: 'ReplicaSet hält die Replikazahl (Selbstheilung)', skill: 'workloads', summary: 'Ein ReplicaSet sorgt dafür, dass stets die gewünschte Anzahl identischer Pods läuft: Fällt ein Pod aus, wird ein neuer erzeugt (Ist→Soll-Abgleich). Es skaliert nicht von selbst nach Last und verteilt keinen Traffic.' },
    { id: 'rs.selector', title: 'Selector, Labels und Pod-Template', skill: 'workloads', summary: 'Über `selector.matchLabels` erkennt das ReplicaSet seine Pods anhand ihrer Labels. Die Labels im `template` müssen zum Selektor passen. Passende Pods ohne Besitzer werden übernommen (Adoption); ändert man ein Label, fällt der Pod heraus.' },
    { id: 'rs.vs-rc', title: 'ReplicaSet vs. ReplicationController', skill: 'workloads', summary: 'Der ReplicationController ist die ältere Technik; ReplicaSet ersetzt ihn (`apiVersion: apps/v1`, `kind: ReplicaSet`, Selektor Pflicht, mächtigere Selektoren). Das Manifest ist fast gleich.' },
    { id: 'rs.scale', title: 'Replikas ändern', skill: 'workloads', summary: 'Wege: `replicas` in der Datei ändern + `kubectl replace -f`; `kubectl scale --replicas=N -f datei`; `kubectl scale --replicas=N replicaset NAME`. `scale -f` ändert die Datei nicht.' },
  ],
  theory: [
    {
      title: 'Der Wächter der Stückzahl', level: 'basics',
      blocks: [
        { t: 'callout', kind: 'why', title: 'Das Problem', md: 'Ein Pod, den du allein startest, bleibt allein: Stirbt er, ist die Anwendung weg. Ein **ReplicaSet** ist ein **Controller** (erinnerst du dich an die Controller-Schleife aus Sektor 1?), der Pods eines Typs beobachtet und die **gewünschte Anzahl** aufrechterhält – für **Hochverfügbarkeit**. Selbst für genau *einen* Pod lohnt sich das: fällt er aus, wird er ersetzt.' },
        { t: 'diagram', id: 'rs-sim', caption: 'Lösche Pods (Totenkopf), skaliere mit + / − oder ändere ein Label und beobachte den Abgleich. (Hier steuert ein Deployment das ReplicaSet – dazu mehr in Mission 4.)' },
        { t: 'text', md: 'Wird die Anzahl **zu gering**, legt das ReplicaSet neue Pods an (der Scheduler platziert sie – auch auf anderen Nodes). Wird sie **zu groß**, löscht es überzählige. Das ist die Controller-Schleife: *beobachten → vergleichen → angleichen*.' },
        { t: 'callout', kind: 'source', title: 'Präzisierung zur Quelle', md: 'Die Quelle schreibt, ReplicationController/ReplicaSets seien auch für „Load Balancing und Skalierung“ da und erzeugten bei zu viel Traffic mehr Pods. Das ist **nicht korrekt**: Ein ReplicaSet kennt keinen Traffic. Es hält nur die **festgelegte** Replikazahl. **Automatisch nach Last skalieren** erledigt der *Horizontal Pod Autoscaler* (verändert die Replikazahl eines Deployments/ReplicaSets). **Last verteilen** übernimmt ein *Service*. Mehr Pods auf mehr Nodes entstehen durch die höhere Replikazahl – von dir oder vom HPA gesetzt.' },
      ],
    },
    {
      title: 'Manifest, Selektor und das Altgerät RC', level: 'basics',
      blocks: [
        { t: 'diagram', id: 'yaml-anatomy', variant: 'rs', caption: 'Ein ReplicaSet-Manifest.' },
        { t: 'text', md: 'Der **Selektor** sagt, welche Pods zum ReplicaSet gehören – **anhand von Labels**. In einem Cluster mit Hunderten Pods mehrerer Anwendungen weiß das ReplicaSet so, welche es überwachen soll. Das template beschreibt, **wie neue Pods aussehen**. Dessen Labels **müssen** den Selektor erfüllen; sonst lehnt die API das ReplicaSet ab (es würde seine eigenen Pods nie „sehen“).' },
        { t: 'compare', head: ['', 'ReplicationController (alt)', 'ReplicaSet (aktuell)'], rows: [
          ['`apiVersion` / `kind`', '`v1` / `ReplicationController`', '`apps/v1` / `ReplicaSet`'],
          ['Selektor', 'optional – ohne Angabe gelten die Template-Labels', '**Pflicht**: `selector.matchLabels`'],
          ['Selektor-Mächtigkeit', 'nur Gleichheit (`key=value`)', 'zusätzlich mengenbasiert (`matchExpressions`: `In`, `NotIn`, `Exists` …)'],
          ['Status', 'abgelöst', 'in der Praxis meist über ein **Deployment** genutzt'],
        ] },
        { t: 'callout', kind: 'source', title: 'Korrekturen am Quell-Manifest', md: 'Das ReplicaSet-Beispiel der Quelle enthält zwei Fehler, die zu einer Ablehnung führen würden: **apiVersion: v1 → apps/v1** und **kind: ReplicationSet → ReplicaSet** (ein „ReplicationSet“ gibt es nicht). Außerdem sind die Einrückungen in der Quelle teilweise mit Tabs gesetzt – YAML erlaubt **nur Leerzeichen**.' },
        { t: 'callout', kind: 'internal', title: 'Adoption und Freistellen', md: 'Der ReplicaSet-Controller zählt **alle** Pods, deren Labels zum Selektor passen und die **keinen anderen Besitzer** haben – auch solche, die du von Hand gestartet hast (**Adoption**). Entfernst oder änderst du bei einem Pod das passende Label, gehört er nicht mehr dazu: Das ReplicaSet legt einen Ersatz an, und der freigestellte Pod bleibt zur Analyse bestehen.' },
      ],
    },
    {
      title: 'Replikas ändern', level: 'basics',
      blocks: [
        { t: 'code', lang: 'bash', caption: 'Drei Wege (aus der Quelle)', code: '# 1) Datei ändern (replicas: 6) und ersetzen\nkubectl replace -f replica-set-definition.yml\n\n# 2) Datei als Eingabe, Datei bleibt unverändert\nkubectl scale --replicas=6 -f replica-set-definition.yml\n\n# 3) Typ und Name\nkubectl scale --replicas=6 replicaset myapp-replicaset' },
        { t: 'code', lang: 'bash', caption: 'Weitere Befehle', code: 'kubectl create -f replica-set-definition.yml\nkubectl get replicaset\nkubectl delete replicaset myapp-replicaset' },
        { t: 'callout', kind: 'pitfall', title: 'Datei ≠ Cluster', md: '`kubectl scale -f …` ändert nur das **Objekt im Cluster**, **nicht die Datei**. Löschst du das ReplicaSet (dabei werden auch seine Pods gelöscht) und erzeugst es aus der Datei neu, gilt wieder der **alte** `replicas`-Wert. Wer sein Manifest als Wahrheit pflegt, ändert die Datei.' },
        { t: 'callout', kind: 'best', title: 'In der Praxis', md: 'ReplicaSets legst du selten direkt an. Du erstellst ein **Deployment**, das ReplicaSets für dich verwaltet. Skalierst du ein ReplicaSet, das einem Deployment gehört, setzt das Deployment die Replikazahl wieder zurück – skaliere dann das **Deployment**.' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm23-c1', kind: 'lab', concepts: ['rs.selfheal'],
      prompt: 'Das ReplicaSet des Deployments `web` hält 3 Pods am Leben. Sabotiere zwei davon (lösche **zwei verschiedene Pods**, jeweils mit `kubectl delete pod NAME`) und beobachte, dass der Controller nachliefert.',
      seed: { deployments: [{ name: 'web', image: 'nginx', replicas: 3 }] },
      goals: [
        { text: 'Mindestens 2 Pods wurden gelöscht', goal: { t: 'deleted', n: 2 } },
        { text: 'Trotzdem laufen wieder 3 Pods mit `app=web`', goal: { t: 'pods', label: ['app', 'web'], n: 3 } },
      ],
      solution: ['kubectl get pods', 'kubectl delete pod <pod:web>', 'kubectl delete pod <pod:web>'],
      hint: 'Pod-Namen siehst du mit `kubectl get pods` (oder in der Pod-Liste unter dem Terminal).',
      explain: 'Nach jedem Löschen sieht der ReplicaSet-Controller „Ist 2, Soll 3“ und legt einen neuen Pod an. Die Namen der neuen Pods sind anders – Pods sind austauschbar, nicht „repariert“.',
    },
    {
      id: 'm23-c2', kind: 'lab', concepts: ['rs.selector', 'rs.selfheal'],
      prompt: 'Ein Pod des Deployments `web` benimmt sich seltsam. Du willst ihn **zur Analyse behalten**, ohne dass die Anwendung Kapazität verliert: Stelle ihn frei, indem du sein Label `app` auf `debug` änderst (`kubectl label pod NAME app=debug --overwrite`).',
      seed: { deployments: [{ name: 'web', image: 'nginx', replicas: 3 }] },
      goals: [
        { text: 'Es laufen weiterhin 3 Pods mit `app=web` (ein Ersatz wurde erzeugt)', goal: { t: 'pods', label: ['app', 'web'], n: 3 } },
        { text: 'Ein freigestellter Pod ohne Besitzer existiert (`app=debug`)', goal: { t: 'orphans', n: 1 } },
      ],
      solution: ['kubectl label pod <pod:web> app=debug --overwrite'],
      hint: 'Ein bestehender Labelwert wird nur mit `--overwrite` ersetzt. Der Pod-Name steht in `kubectl get pods`.',
      explain: 'Das neue Label passt nicht mehr zum Selektor `app=web`. Der Pod wird freigegeben, das ReplicaSet legt einen Ersatz an – der freigestellte Pod läuft als „Waise“ weiter und kann untersucht werden.',
    },
    {
      id: 'm23-c3', kind: 'yaml', concepts: ['rs.vs-rc', 'rs.selector'],
      prompt: 'Dieses ReplicaSet-Manifest hat **drei** Fehler (zwei stammen aus dem Quell-Beispiel). Markiere die Zeilen und wähle die richtigen Korrekturen.',
      code: 'apiVersion: v1\nkind: ReplicationSet\nmetadata:\n  name: myapp-rs\n  labels:\n    app: myapp\nspec:\n  replicas: 3\n  selector:\n    matchLabels:\n      type: front-end\n  template:\n    metadata:\n      labels:\n        type: back-end\n    spec:\n      containers:\n      - name: nginx-container\n        image: nginx',
      bugs: [
        { line: 1, why: 'ReplicaSet gehört zur API-Gruppe `apps`. `v1` ist die Version für Pods und andere Core-Objekte.', fixes: ['apiVersion: v1', 'apiVersion: apps/v1', 'apiVersion: apps/v2'], fix: 1 },
        { line: 2, why: 'Es gibt kein „ReplicationSet“. Das Objekt heißt `ReplicaSet` (der Vorgänger `ReplicationController`).', fixes: ['kind: ReplicationSet', 'kind: ReplicaSet', 'kind: Replicaset'], fix: 1 },
        { line: 15, why: 'Die Template-Labels müssen den Selektor erfüllen (`type: front-end`). Mit `back-end` würde das ReplicaSet seine eigenen Pods nie erkennen – die API lehnt das ab.', fixes: ['        type: back-end', '        type: front-end', '        name: front-end'], fix: 1 },
      ],
      hint: 'Zwei Fehler betreffen die Kopfzeilen, einer das Zusammenspiel von Selektor und Template.',
      explain: '`apps/v1` + `kind: ReplicaSet`, und das Pod-Template muss die Labels tragen, nach denen der Selektor sucht.',
    },
    {
      id: 'm23-c4', kind: 'terminal', concepts: ['rs.scale'],
      prompt: 'Das ReplicaSet `myapp-replicaset` soll auf **6 Replikas** wachsen – ohne Datei zu bearbeiten. Nutze Typ und Name.',
      accept: ['^kubectl scale --replicas[= ]6 (replicasets?|rs)[ /]myapp-replicaset$', '^kubectl scale (replicasets?|rs)[ /]myapp-replicaset --replicas[= ]6$'],
      example: 'kubectl scale --replicas=6 replicaset myapp-replicaset',
      output: 'replicaset.apps/myapp-replicaset scaled',
      near: [
        { re: '^kubectl scale .*-f ', msg: 'Mit `-f` gibst du eine **Datei** an. Hier sollst du Typ und Namen nutzen.' },
        { re: '^kubectl replace', msg: '`replace` erwartet eine geänderte Datei. Gefragt ist der direkte Weg ohne Dateiänderung.' },
        { re: '^kubectl scale .*--replicas[= ]6.*myapp-replicaset$', msg: 'Fast: Nach `scale` brauchst du den Ressourcentyp (`replicaset`) und den Namen.' },
      ],
      hint: '`kubectl scale --replicas=N TYP NAME`',
      explain: '`kubectl scale --replicas=6 replicaset myapp-replicaset` ändert nur das Objekt im Cluster; keine Datei wird verändert.',
    },
    {
      id: 'm23-c5', kind: 'terminal', concepts: ['rs.scale'],
      prompt: 'Diesmal soll `replica-set-definition.yml` als Eingabe dienen: Skaliere auf **6 Replikas**, ohne die Datei zu editieren.',
      accept: ['^kubectl scale --replicas[= ]6 -f[ =]replica-set-definition\\.ya?ml$', '^kubectl scale -f[ =]replica-set-definition\\.ya?ml --replicas[= ]6$'],
      example: 'kubectl scale --replicas=6 -f replica-set-definition.yml',
      output: 'replicaset.apps/myapp-replicaset scaled',
      near: [{ re: '^kubectl replace', msg: '`replace -f` setzt die Datei so um, wie sie ist. Du müsstest sie vorher editieren – das sollst du gerade vermeiden.' }, { re: '^kubectl scale .*replicaset', msg: 'Gefragt ist die Variante mit der **Datei** (`-f`), nicht mit Typ und Name.' }],
      hint: 'Dieselbe Option wie beim Erzeugen aus einer Datei.',
      explain: '`kubectl scale --replicas=6 -f datei.yml` liest nur aus der Datei, welches Objekt gemeint ist. Der `replicas`-Wert in der Datei bleibt **unverändert** – ein späteres Neuerzeugen aus der Datei bringt den alten Wert zurück.',
    },
    {
      id: 'm23-c6', kind: 'order', concepts: ['rs.selfheal', 'ctrl.loop', 'sched.role', 'kubelet.role'],
      prompt: 'Ein Pod des ReplicaSets stürzt ab (das Pod-Objekt wird gelöscht). Bringe den Selbstheilungs-Ablauf in die richtige Reihenfolge.',
      items: ['Der ReplicaSet-Controller (im kube-controller-manager) stellt fest: Ist 2, Soll 3', 'Er legt über den API-Server ein neues Pod-Objekt an (noch ohne Node)', 'Der Scheduler wählt einen Node für den neuen Pod', 'Das kubelet auf dem Node startet die Container', 'Ist = Soll: 3 Pods laufen wieder'],
      hint: 'Erkennen → Objekt anlegen → platzieren → ausführen → Zustand erreicht.',
      explain: 'Genau die Controller-Schleife aus Sektor 1: Der Controller gleicht an, der Scheduler platziert, das kubelet führt aus.',
    },
  ],
  quiz: [
    {
      id: 'm23-q1', kind: 'choice', concepts: ['rs.selfheal', 'rs.vs-rc'],
      prompt: 'Die Quelle behauptet, ein ReplicaSet verteile Traffic und skaliere bei Last. Was stimmt wirklich?',
      options: [
        { text: 'Das ReplicaSet hält nur die festgelegte Replikazahl; Autoscaling macht der HPA, Lastverteilung ein Service.', why: '' },
        { text: 'Das ReplicaSet misst den Traffic und startet bei Bedarf selbst weitere Pods.', why: 'Ein ReplicaSet kennt keine Last; es vergleicht nur Soll- und Ist-Anzahl.' },
        { text: 'Der ReplicationController kann Traffic verteilen, das ReplicaSet nicht.', why: 'Keiner von beiden verteilt Traffic.' },
        { text: 'Der kube-scheduler erhöht bei Last die Replikazahl.', why: 'Der Scheduler platziert Pods; er ändert keine Replikazahl.' },
      ],
      correct: 0, hint: 'Wer kennt Lastdaten? Weder ReplicaSet noch Scheduler.', explain: 'ReplicaSet: Anzahl halten. HPA: Anzahl nach Metriken anpassen. Service: Traffic auf Pods verteilen.',
    },
    {
      id: 'm23-q2', kind: 'multi', concepts: ['rs.selector'],
      prompt: 'Welche Aussagen über Labels und Selektoren sind korrekt?',
      options: [
        { text: 'Das ReplicaSet erkennt seine Pods an Labels, die zum Selektor passen.', correct: true, why: 'Genau dafür gibt es Labels.' },
        { text: 'Die Labels im Pod-Template müssen den Selektor erfüllen.', correct: true, why: 'Sonst würde das ReplicaSet seine eigenen Pods nicht zählen.' },
        { text: 'Ein bereits laufender, einzelner Pod mit passenden Labels kann vom ReplicaSet übernommen werden.', correct: true, why: 'Adoption: Er wird mitgezählt, sofern er keinen anderen Besitzer hat.' },
        { text: 'Ändert man das Label eines Pods, bleibt er trotzdem im ReplicaSet.', correct: false, why: 'Passt das Label nicht mehr zum Selektor, wird der Pod freigegeben und ersetzt.' },
      ],
      hint: 'Eine Aussage ignoriert, dass die Zugehörigkeit nur über Labels bestimmt wird.',
      explain: 'Zugehörigkeit = Labelübereinstimmung – nicht der Name, nicht die Herkunft.',
    },
    {
      id: 'm23-q3', kind: 'choice', concepts: ['rs.scale'],
      prompt: 'Du führst `kubectl scale --replicas=6 -f replica-set-definition.yml` aus. Später löschst du das ReplicaSet und erzeugst es erneut aus derselben Datei (dort steht `replicas: 3`). Wie viele Replikas gibt es?',
      options: [
        { text: '3 – `scale -f` hat die Datei nicht verändert.', why: '' },
        { text: '6 – kubectl hat die Datei aktualisiert.', why: 'kubectl schreibt nie in deine Datei.' },
        { text: '0 – Erzeugen aus gelöschten Objekten ist nicht möglich.', why: 'Das neue Objekt entsteht aus der Datei.' },
        { text: '9 – die Werte werden addiert.', why: 'Es wird nichts addiert; Soll ist genau der Wert im Objekt.' },
      ],
      correct: 0, hint: 'Wer hat den Wert 6 gespeichert – die Datei oder der Cluster?', explain: 'Der Wert 6 lag nur im Cluster-Objekt. Das neue Objekt entsteht aus der Datei mit `replicas: 3`.',
    },
  ],
  reward: { xp: 130, credits: 40, item: 'Zählwerk', lore: 'Das Zählwerk springt auf 3/3. Du ziehst absichtlich einen Pod ab – und im selben Moment rastet ein neuer ein. Die Foundry atmet. Doch das Fließband kennt nur eine Sorte Kapsel: Eine neue Version würde alles auf einmal ersetzen …' },
  summary: [
    'ReplicaSet = Controller, der die gewünschte Replikazahl hält (Ist→Soll). Es skaliert nicht nach Last (HPA) und verteilt keinen Traffic (Service).',
    'Selector (`matchLabels`) erkennt Pods an Labels; Template-Labels müssen passen. `apps/v1`, `kind: ReplicaSet`.',
    'Skalieren: Datei ändern + `replace`, `scale -f` (Datei bleibt unverändert) oder `scale replicaset NAME`. In der Praxis über ein Deployment.',
  ],
}
