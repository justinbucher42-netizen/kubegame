import type { Mission } from '../../core/types'

const NODES = (labels: Record<string, Record<string, string>> = {}) => [
  { name: 'cp-01', role: 'control-plane' as const },
  { name: 'node01', labels: labels.node01 ?? {} }, { name: 'node02', labels: labels.node02 ?? {} }, { name: 'node03', labels: labels.node03 ?? {} },
]
const podYaml = (name: string, aff: string) => `apiVersion: v1\nkind: Pod\nmetadata:\n  name: ${name}\n  labels:\n    app: ${name}\nspec:\n  containers:\n  - name: data-processor\n    image: data-processor\n  affinity:\n    nodeAffinity:\n${aff}`
const REQ_IN = '      requiredDuringSchedulingIgnoredDuringExecution:\n        nodeSelectorTerms:\n        - matchExpressions:\n          - key: size\n            operator: In\n            values:\n            - Large\n            - Medium\n'
const PREF = '      preferredDuringSchedulingIgnoredDuringExecution:\n      - weight: 80\n        preference:\n          matchExpressions:\n          - key: disk\n            operator: In\n            values:\n            - ssd\n'
const REQ_NOTIN = '      requiredDuringSchedulingIgnoredDuringExecution:\n        nodeSelectorTerms:\n        - matchExpressions:\n          - key: size\n            operator: NotIn\n            values:\n            - Small\n'

export const m55: Mission = {
  id: 'm-5-5', zoneId: 'z05', order: 5, title: 'Node Affinity: Regeln statt Gleichheit', sourceId: '2.5', difficulty: 3, minutes: 25,
  alert: 'ORBITAL-WERFT · „Groß ODER mittel – nur nicht klein.“ Der nodeSelector kann das nicht ausdrücken. Zeit für ein ausdrucksstärkeres Werkzeug.',
  briefing: 'Node Affinity ist die mächtige Nachfolgerin des nodeSelector: Operatoren (`In`, `NotIn`, `Exists`, …), mehrere Terme mit ODER, harte und weiche Regeln. Du lernst die verschachtelte YAML-Struktur, die Logik (ODER vs. UND) und den Unterschied zwischen „muss“ und „bevorzugt“ – und wo die Quelle ungenau ist.',
  concepts: [
    { id: 'aff.basics', title: 'Node Affinity: Struktur und Typen', skill: 'scheduling', summary: 'Unter `spec.affinity.nodeAffinity` gibt es zwei Typen: `requiredDuringSchedulingIgnoredDuringExecution` (hart, wie nodeSelector, aber mächtiger) und `preferredDuringSchedulingIgnoredDuringExecution` (weich, mit `weight`). „IgnoredDuringExecution“: laufende Pods bleiben, wenn sich Labels ändern.' },
    { id: 'aff.operators', title: 'Operatoren: In, NotIn, Exists, DoesNotExist, Gt, Lt', skill: 'scheduling', summary: '`In`/`NotIn` vergleichen mit einer Werteliste, `Exists`/`DoesNotExist` prüfen nur den Schlüssel (kein `values`), `Gt`/`Lt` vergleichen den **Label-Wert als Zahl** mit genau einer Zahl. `NotIn` und `DoesNotExist` treffen auch Nodes **ohne** das Label.' },
    { id: 'aff.logic', title: 'Logik: Terme = ODER, Ausdrücke = UND', skill: 'scheduling', summary: 'Mehrere `nodeSelectorTerms` sind ODER-verknüpft, die `matchExpressions` innerhalb eines Terms UND-verknüpft. Gibt es zusätzlich einen `nodeSelector`, müssen **beide** erfüllt sein.' },
    { id: 'aff.preferred', title: 'Weiche Präferenz mit weight', skill: 'scheduling', summary: '`preferred…` ist eine **Score-Bonusregel**: Jede passende Präferenz addiert ihr `weight` (1–100) zum Node-Score. Passt kein Node, wird der Pod trotzdem platziert – er wird nie Pending wegen einer Präferenz.' },
    { id: 'aff.exec', title: 'Der Typ „RequiredDuringExecution“', skill: 'scheduling', summary: 'Die Quelle erwähnt `requiredDuringSchedulingRequiredDuringExecution` als **geplant**. Es existiert nicht: Das Feld wird vom API-Server abgelehnt. Heute gilt immer `…IgnoredDuringExecution` – zum Verdrängen dient der Taint-Effekt NoExecute.' },
  ],
  theory: [
    {
      title: 'Von der Gleichheit zur Regel', level: 'basics',
      blocks: [
        { t: 'callout', kind: 'why', title: 'Warum Node Affinity?', md: 'Der nodeSelector kennt nur „Label = Wert“ und UND. Echte Wünsche sind reicher: *Large **oder** Medium*, *alles außer Small*, *bevorzugt SSD*. Node Affinity liefert dafür **Operatoren**, **ODER**-Terme und **weiche** Regeln.' },
        { t: 'code', lang: 'yaml', code: 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: myapp\nspec:\n  containers:\n  - name: data-processor\n    image: data-processor\n  affinity:\n    nodeAffinity:\n      requiredDuringSchedulingIgnoredDuringExecution:\n        nodeSelectorTerms:\n        - matchExpressions:\n          - key: size\n            operator: In\n            values:\n            - Large\n            - Medium' },
        { t: 'diagram', id: 'sched-sim', variant: 'affinity', caption: 'Probiere Operatoren und eine weiche Präferenz aus. Beobachte Filter (hart) und Score (weich).' },
        { t: 'callout', kind: 'source', title: 'Korrektur zur Quelle', md: 'In der Quelle steht der `affinity`-Block im Beispiel auf der Ebene von `containers`/`metadata` mit Tabs eingerückt. Richtig: `affinity` gehört **direkt unter `spec`** (Geschwister von `containers`), und YAML erlaubt **keine Tabs** – nur Leerzeichen.' },
      ],
    },
    {
      title: 'Die Operatoren', level: 'basics',
      blocks: [
        { t: 'compare', head: ['Operator', 'Bedeutung', 'values'], rows: [
          ['`In`', 'Label-Wert ist einer der genannten', 'Liste'],
          ['`NotIn`', 'Label-Wert ist keiner der genannten – **auch Nodes ohne das Label** passen', 'Liste'],
          ['`Exists`', 'Label-Schlüssel ist vorhanden (egal welcher Wert)', 'keine'],
          ['`DoesNotExist`', 'Label-Schlüssel fehlt', 'keine'],
          ['`Gt` / `Lt`', 'Label-Wert (als Ganzzahl) ist größer / kleiner als die angegebene Zahl', 'genau ein Wert'],
        ] },
        { t: 'callout', kind: 'pitfall', title: 'Gt/Lt verwirren', md: 'Die Quelle formuliert das missverständlich. Gemeint ist: Der **Wert des Node-Labels** wird als Zahl gelesen und mit der **im Pod angegebenen** Zahl verglichen. `key: cpu-cores, operator: Gt, values: ["8"]` trifft Nodes mit `cpu-cores=16`, nicht `cpu-cores=4`. Nicht-numerische Werte passen nie.' },
        { t: 'callout', kind: 'pitfall', title: 'NotIn ist großzügig', md: '„Alle außer Small“ per `NotIn` trifft **auch Nodes, die gar kein `size`-Label haben**. Soll der Node das Label tragen, kombiniere mit `Exists` (im selben Term, UND).' },
      ],
    },
    {
      title: 'ODER und UND, hart und weich', level: 'advanced',
      blocks: [
        { t: 'compare', head: ['Ebene', 'Verknüpfung'], rows: [
          ['mehrere `nodeSelectorTerms`', '**ODER** – ein erfüllter Term genügt'],
          ['mehrere `matchExpressions` in einem Term', '**UND** – alle müssen passen'],
          ['`nodeSelector` + `nodeAffinity`', '**UND** – beide müssen passen'],
          ['mehrere `preferred`-Einträge', 'Gewichte **addieren** sich für jeden Node'],
        ] },
        { t: 'code', lang: 'yaml', code: '      preferredDuringSchedulingIgnoredDuringExecution:\n      - weight: 80            # 1–100\n        preference:\n          matchExpressions:\n          - key: disk\n            operator: In\n            values:\n            - ssd' },
        { t: 'callout', kind: 'internal', title: 'Wie weich ist „weich“?', md: 'Der Scheduler filtert mit den harten Regeln und **bewertet** die übrigen Nodes. Jede passende Präferenz erhöht den Score um ihr Gewicht; andere Plugins (Ressourcen, Verteilung) liefern ebenfalls Punkte. Eine Präferenz **erhöht die Chance**, garantiert aber nichts – und blockiert nie.' },
        { t: 'callout', kind: 'source', title: 'Die drei Varianten der Quelle', md: 'Die Quelle nennt (1) `requiredDuringSchedulingIgnoredDuringExecution`, (2) `preferredDuringSchedulingIgnoredDuringExecution` und (3) das **geplante** `requiredDuringSchedulingRequiredDuringExecution`. Variante 3 ist bis heute nicht implementiert; sie würde Pods verdrängen, wenn ein Label wegfällt. Heute erreichst du Verdrängung nur über Taints mit `NoExecute`.' },
        { t: 'callout', kind: 'best', title: 'Wann was?', md: 'Einfacher Fall (ein Label, Gleichheit): **nodeSelector**. Alles Komplexere (ODER, NICHT, Existenz, Zahlen, Präferenzen): **Node Affinity**. Pods *fernhalten*: **Taints**. Beides kombinieren für dedizierte Nodes → nächste Mission.' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm55-c1', kind: 'lab', concepts: ['aff.basics', 'aff.operators', 'aff.logic'],
      prompt: 'Alle Worker sind aktuell `size=Small`. Der Pod `big-job` (`pod.yml`) verlangt per Affinity `size In (Large, Medium)`. Lege ihn an, lies die Begründung für `Pending` (`kubectl describe pod big-job`) und gib `node03` das Label `size=Medium`. Der Pod soll dort starten.',
      seed: { nodes: NODES({ node01: { size: 'Small' }, node02: { size: 'Small' }, node03: { size: 'Small' } }), files: { 'pod.yml': { text: podYaml('big-job', REQ_IN), kind: 'Pod' } } },
      goals: [
        { text: 'Du hast die Begründung gelesen', goal: { t: 'ran', re: '^kubectl describe pod big-job$' } },
        { text: '`node03` trägt `size=Medium`', goal: { t: 'nodeLabel', node: 'node03', key: 'size', value: 'Medium' } },
        { text: '`big-job` läuft auf `node03`', goal: { t: 'podOn', pod: 'big-job', node: 'node03' } },
      ],
      solution: ['kubectl apply -f pod.yml', 'kubectl describe pod big-job', 'kubectl label nodes node03 size=Medium --overwrite', 'kubectl get pods -o wide'],
      hint: 'Der Wert muss in der Liste `Large, Medium` stehen. Das Label existiert schon → `--overwrite`.',
      explain: 'Hart wie der nodeSelector: kein Node erfüllt `In (Large, Medium)` → Pending mit `didn\'t match Pod\'s node affinity/selector`. Nach dem Labeln wird der Pod platziert.',
    },
    {
      id: 'm55-c2', kind: 'lab', concepts: ['aff.operators', 'aff.basics'],
      prompt: 'Der Pod `light-job` darf überall laufen, **nur nicht auf `size=Small`** (`NotIn`). `node01` und `node02` sind Small, `node03` ist Large. Wende `pod.yml` an. Welchen Node bekommt er?',
      seed: { nodes: NODES({ node01: { size: 'Small' }, node02: { size: 'Small' }, node03: { size: 'Large' } }), files: { 'pod.yml': { text: podYaml('light-job', REQ_NOTIN), kind: 'Pod' } } },
      goals: [
        { text: '`light-job` läuft auf `node03`', goal: { t: 'podOn', pod: 'light-job', node: 'node03' } },
        { text: 'Du hast den Node geprüft (`-o wide`)', goal: { t: 'ran', re: '^kubectl get pods? -o wide$' } },
      ],
      solution: ['kubectl apply -f pod.yml', 'kubectl get pods -o wide'],
      hint: 'Nichts weiter zu tun als anwenden – der Filter wirft Small weg.',
      explain: '`NotIn [Small]` schließt `node01`/`node02` aus; der Control-Plane-Node ist durch seinen Taint ohnehin raus. Übrig bleibt `node03`.',
    },
    {
      id: 'm55-c3', kind: 'lab', concepts: ['aff.preferred', 'aff.basics'],
      prompt: 'Der Pod `cache-a` **bevorzugt** (`weight: 80`) Nodes mit `disk=ssd`. Nur `node02` hat dieses Label. Wende `pod-a.yml` an – er soll auf `node02` laufen. Entferne danach das Label (`kubectl label nodes node02 disk-`) und wende `pod-b.yml` (Pod `cache-b`, gleiche Präferenz) an: Er muss **trotzdem laufen** (nicht Pending).',
      seed: { nodes: NODES({ node02: { disk: 'ssd' } }), files: { 'pod-a.yml': { text: podYaml('cache-a', PREF), kind: 'Pod' }, 'pod-b.yml': { text: podYaml('cache-b', PREF), kind: 'Pod' } } },
      goals: [
        { text: '`cache-a` läuft auf `node02` (Präferenz erfüllt)', goal: { t: 'podOn', pod: 'cache-a', node: 'node02' } },
        { text: 'Das Label `disk` ist von `node02` entfernt', goal: { t: 'nodeLabel', node: 'node02', key: 'disk', value: null } },
        { text: '`cache-b` läuft trotz fehlender SSD-Nodes', goal: { t: 'spread', label: ['app', 'cache-b'], n: 1, nodes: ['node01', 'node02', 'node03'] } },
      ],
      solution: ['kubectl apply -f pod-a.yml', 'kubectl get pods -o wide', 'kubectl label nodes node02 disk-', 'kubectl apply -f pod-b.yml', 'kubectl get pods -o wide'],
      hint: 'Erst Pod A anlegen, dann das Label mit `disk-` entfernen, dann Pod B.',
      explain: 'Die Präferenz addiert +80 zum Score von `node02`. Fehlt jeder passende Node, ändert sich nur die Bewertung – der Pod wird trotzdem platziert. Genau das unterscheidet `preferred` von `required`.',
    },
    {
      id: 'm55-c4', kind: 'yaml', concepts: ['aff.basics', 'aff.operators', 'aff.exec'],
      prompt: 'Dieses Manifest soll den Pod auf `size=Large`-Nodes beschränken. Es enthält drei Fehler (einer stammt aus einer Ungenauigkeit der Quelle).',
      code: 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: myapp\nspec:\n  containers:\n  - name: data-processor\n    image: data-processor\n  affinity:\n    nodeAffinity:\n      requiredDuringSchedulingRequiredDuringExecution:\n        nodeSelectorTerms:\n        - matchExpressions:\n          - key: size\n            operator: in\n            value:\n            - Large',
      bugs: [
        { line: 11, why: 'Diese Variante ist nur **geplant** und existiert nicht. Es muss `…IgnoredDuringExecution` heißen.', fixes: ['      requiredDuringSchedulingRequiredDuringExecution:', '      requiredDuringSchedulingIgnoredDuringExecution:', '      requireDuringScheduling:'], fix: 1 },
        { line: 15, why: 'Operatoren sind case-sensitiv: `In` (großes I).', fixes: ['            operator: in', '            operator: In', '            operator: ='], fix: 1 },
        { line: 16, why: 'Das Feld heißt `values` (Plural) und ist eine Liste.', fixes: ['            value:', '            values:', '            valueList:'], fix: 1 },
      ],
      hint: 'Typ-Name des Required-Blocks, Schreibweise des Operators, Feldname der Werteliste.',
      explain: 'Gültig ist nur `requiredDuringSchedulingIgnoredDuringExecution` mit Operator `In` und `values:`. Zusätzlich muss `affinity` unter `spec` stehen – hier korrekt.',
    },
    {
      id: 'm55-c5', kind: 'classify', concepts: ['aff.operators'],
      prompt: 'Welcher Operator passt zu welcher Anforderung?',
      categories: ['In', 'NotIn', 'Exists', 'DoesNotExist', 'Gt'],
      items: [
        { text: 'Zone ist `a` oder `b`', cat: 0, why: 'Liste erlaubter Werte.' },
        { text: 'Nicht auf `size=Small`', cat: 1, why: 'Ausschluss von Werten.' },
        { text: 'Node besitzt irgendein `gpu`-Label', cat: 2, why: 'Nur der Schlüssel zählt – kein `values`.' },
        { text: 'Node hat **kein** `maintenance`-Label', cat: 3, why: 'Schlüssel darf fehlen.' },
        { text: 'Label `cpu-cores` ist größer als 8', cat: 4, why: 'Zahlenvergleich mit genau einem Wert.' },
      ],
      hint: 'Zähle: Liste, Ausschluss, Schlüssel vorhanden, Schlüssel fehlt, Zahl.',
      explain: 'Fünf Operatoren (plus `Lt`) decken Listen, Ausschluss, Existenz und Zahlenvergleiche ab.',
    },
    {
      id: 'm55-c6', kind: 'terminal', concepts: ['aff.basics'],
      prompt: 'Gib `node02` das Label `size=Medium` (das Label existiert noch nicht).',
      accept: ['^kubectl label nodes? node02 size=Medium$'],
      example: 'kubectl label nodes node02 size=Medium',
      output: 'node/node02 labeled',
      near: [{ re: '^kubectl label nodes? node02 size=medium$', msg: 'Case-sensitiv: `Medium` mit großem M.' }, { re: '^kubectl label pods?', msg: 'Gelabelt werden soll der **Node**.' }],
      hint: '`kubectl label nodes NODE key=value`.',
      explain: 'Erst Labels, dann Regeln: Ohne passende Node-Labels bleibt jede Affinity wirkungslos (oder der Pod Pending).',
    },
    {
      id: 'm55-c7', kind: 'fill', concepts: ['aff.logic', 'aff.preferred'],
      prompt: 'Vervollständige die Logikregeln.',
      template: 'Mehrere `nodeSelectorTerms` sind {0} verknüpft, mehrere `matchExpressions` in einem Term {1}. Die Gewichte der `preferred`-Regeln liegen zwischen 1 und {2}.',
      blanks: [
        { options: ['ODER', 'UND', 'XOR'], correct: 0, why: 'Ein erfüllter Term genügt.' },
        { options: ['UND', 'ODER', 'NICHT'], correct: 0, why: 'Alle Ausdrücke eines Terms müssen passen.' },
        { options: ['100', '10', '1000'], correct: 0, why: 'Zulässig sind 1–100.' },
      ],
      hint: 'Terme sind Alternativen, Ausdrücke sind Pflichten.',
      explain: 'Terme: ODER; Ausdrücke im Term: UND; weight: 1–100.',
    },
  ],
  quiz: [
    {
      id: 'm55-q1', kind: 'diagnose', concepts: ['aff.logic', 'aff.operators', 'aff.basics'],
      prompt: 'Der Pod `analytics` hängt in Pending. Du wolltest „Zone a ODER Zone b, aber mit SSD“.',
      scenario: 'Affinity: ein Term mit `zone In [a, b]` **und** `disk In [ssd]` (zwei `matchExpressions`). Der Cluster hat 3 Worker.',
      needClues: 2,
      commands: [
        { label: 'kubectl describe pod analytics', re: '^kubectl describe pods? analytics$', out: 'Status:   Pending\nEvents:\n  Warning  FailedScheduling  default-scheduler  0/4 nodes are available: 1 node(s) had untolerated taint {node-role.kubernetes.io/control-plane: }, 3 node(s) didn\'t match Pod\'s node affinity/selector.', clue: true },
        { label: 'kubectl get nodes -L zone,disk', re: '^kubectl get nodes? -L[ =]zone,disk$', out: 'NAME     STATUS   ZONE   DISK\ncp-01    Ready\nnode01   Ready    a      hdd\nnode02   Ready    b      hdd\nnode03   Ready    c      ssd', clue: true },
        { label: 'kubectl get pods', re: '^kubectl get pods?$', out: 'NAME        READY   STATUS    AGE\nanalytics   0/1     Pending   2m' },
        { label: 'kubectl get nodes', re: '^kubectl get nodes?$', out: 'NAME     STATUS   ROLES           AGE\ncp-01    Ready    control-plane   9d\nnode01   Ready    <none>          9d\nnode02   Ready    <none>          9d\nnode03   Ready    <none>          9d' },
      ],
      question: 'Was ist die Ursache?',
      options: [
        { text: 'Die beiden Ausdrücke stehen im **selben Term** und sind damit UND-verknüpft: Kein Node ist zugleich Zone a/b **und** SSD. Nötig sind getrennte Anforderungen passend zur Absicht (z. B. zwei Terme je mit Zone **und** SSD, oder SSD in einem anderen Label umbauen).', why: '' },
        { text: 'Der Operator `In` kann nur einen Wert vergleichen.', why: '`In` akzeptiert Listen.' },
        { text: 'Der Control-Plane-Node blockiert die Platzierung.', why: 'Er ist nur einer von vier abgelehnten Nodes; die Worker scheitern an der Affinity.' },
        { text: 'Die Präferenz-Regel hat zu wenig Gewicht.', why: 'Es ist eine harte Regel; Gewichte spielen keine Rolle.' },
      ],
      correct: 0, hint: 'Vergleiche pro Node, ob **beide** Ausdrücke passen.', explain: 'Innerhalb eines Terms gilt UND. node01/02 haben die Zone, aber kein SSD; node03 hat SSD, aber Zone c. Die Absicht „(Zone a oder b) und SSD“ ist hier schlicht nicht erfüllbar – ein häufiger Planungsfehler.',
    },
    {
      id: 'm55-q2', kind: 'choice', concepts: ['aff.exec', 'aff.basics'],
      prompt: 'Du willst, dass Pods automatisch **verdrängt** werden, sobald ein Node sein Label verliert. Welche Aussage stimmt?',
      options: [
        { text: '`requiredDuringSchedulingRequiredDuringExecution` ist nur geplant und nicht implementiert; Verdrängung erreichst du heute mit Taints (NoExecute).', why: '' },
        { text: 'Das erledigt `requiredDuringSchedulingIgnoredDuringExecution` automatisch.', why: '„IgnoredDuringExecution“ heißt gerade: Laufende Pods bleiben.' },
        { text: 'Dafür gibt es `preferredDuringSchedulingRequiredDuringExecution`.', why: 'Diesen Typ gibt es nicht.' },
        { text: 'Der Scheduler verschiebt Pods regelmäßig von selbst.', why: 'Der Scheduler platziert nur neue Pods.' },
      ],
      correct: 0, hint: 'Denke an den Namensbestandteil „Ignored“.', explain: 'Heute gilt Affinity nur beim Scheduling. Für Verdrängung: NoExecute-Taints oder Controller wie der Descheduler (ein separates Add-on).',
    },
    {
      id: 'm55-q3', kind: 'multi', concepts: ['aff.operators', 'aff.preferred', 'aff.logic'],
      prompt: 'Welche Aussagen sind richtig?',
      options: [
        { text: '`NotIn` trifft auch Nodes, die das Label gar nicht besitzen.', correct: true, why: 'Deshalb ggf. mit `Exists` kombinieren.' },
        { text: 'Ein `preferred`-Eintrag kann den Pod nie in Pending versetzen.', correct: true, why: 'Er beeinflusst nur den Score.' },
        { text: 'Mehrere `matchExpressions` in einem Term sind ODER-verknüpft.', correct: false, why: 'Sie sind UND-verknüpft; ODER gilt zwischen Termen.' },
        { text: 'Hat ein Pod `nodeSelector` und `nodeAffinity`, genügt eines von beiden.', correct: false, why: 'Beide müssen erfüllt sein.' },
        { text: '`Gt`/`Lt` vergleichen den Label-Wert als Zahl mit genau einem angegebenen Wert.', correct: true, why: 'Nicht-numerische Labelwerte passen nie.' },
      ],
      hint: 'Drei Aussagen stimmen.',
      explain: 'NotIn ist großzügig, Präferenzen blockieren nie, Terme = ODER / Ausdrücke = UND, Selector und Affinity = UND, Gt/Lt numerisch.',
    },
  ],
  reward: { xp: 180, credits: 55, item: 'Affinitäts-Kompass', lore: 'Der Kompass zeigt nicht mehr nur „genau dieser Hafen“, sondern „einer dieser Häfen – am liebsten der mit Kühlung“. Doch einer Flotte fremder Frachter fehlt noch der Zugang zur Sperrzone: Dafür braucht es beides zugleich.' },
  summary: [
    '`spec.affinity.nodeAffinity` mit **required** (hart) und **preferred** (weich, `weight` 1–100); beide „IgnoredDuringExecution“.',
    'Operatoren `In`, `NotIn`, `Exists`, `DoesNotExist`, `Gt`, `Lt`; Terme = ODER, Ausdrücke = UND; nodeSelector und Affinity gelten gemeinsam (UND).',
    '`requiredDuringSchedulingRequiredDuringExecution` ist nur geplant – nicht verfügbar. Präferenzen blockieren nie.',
  ],
}
