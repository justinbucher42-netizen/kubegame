import type { Boss } from '../../core/types'

const NODES = [
  { name: 'cp-01', role: 'control-plane' as const },
  { name: 'node01' },
  { name: 'node02', labels: { hw: 'GPU' }, taints: ['hw=gpu:NoSchedule'] },
  { name: 'node03' },
]
const GPU_JOB = 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: trainer\n  labels:\n    app: trainer\nspec:\n  containers:\n  - name: trainer\n    image: trainer\n  tolerations:\n  - key: hw\n    operator: Equal\n    value: gpu\n    effect: NoSchedule\n  nodeSelector:\n    hw: gpu\n'
const WEB = 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: web\n  labels:\n    app: web\nspec:\n  containers:\n  - name: nginx\n    image: nginx\n'
const BIND = '{"apiVersion":"v1","kind":"Binding","metadata":{"name":"rescue"},"target":{"apiVersion":"v1","kind":"Node","name":"node03"}}'

export const boss05: Boss = {
  zoneId: 'z05',
  name: 'DISPATCHER-ZERO',
  tagline: 'Ein Lotse, der nur noch „Nein“ sagt – und doch jede Absage begründet.',
  intro: 'Die Orbital-Werft steht still: Trainingsjobs hängen, Webpods blockieren GPU-Docks, ein Rettungspod kommt an keinen Node und der Scheduler selbst ist für Teile der Flotte offline. Der Dispatcher begründet jede Weigerung im Event-Log. Wer die Meldungen lesen kann, räumt die Sperrzone auf.',
  stages: [
    {
      title: 'Phase 1 · Die Absage lesen',
      story: 'Der Pod `trainer` hängt in Pending. Du hast ihm eine Affinity auf `hw=gpu` gegeben und das Label „natürlich“ am GPU-Node gesetzt.',
      task: {
        id: 'b05-s1', kind: 'diagnose', bossOnly: true, concepts: ['sched.pending', 'taint.concept', 'taint.tolerations', 'nsel.pending', 'aff.logic'],
        prompt: 'Finde heraus, warum `trainer` nicht startet. Sammle mindestens zwei Befunde.',
        scenario: 'Der Pod verlangt per `required` Affinity `hw In [gpu]` und hat keine `tolerations`. Cluster: Control Plane + drei Worker, einer davon der GPU-Node.',
        needClues: 2,
        commands: [
          { label: 'kubectl describe pod trainer', re: '^kubectl describe pods? trainer$', out: 'Status:   Pending\nEvents:\n  Warning  FailedScheduling  default-scheduler  0/4 nodes are available: 1 node(s) had untolerated taint {node-role.kubernetes.io/control-plane: }, 1 node(s) had untolerated taint {hw: gpu}, 2 node(s) didn\'t match Pod\'s node affinity/selector.', clue: true },
          { label: 'kubectl get nodes --show-labels', re: '^kubectl get nodes? --show-labels$', out: 'NAME     LABELS\ncp-01    node-role.kubernetes.io/control-plane=\nnode01   kubernetes.io/hostname=node01\nnode02   hw=gpu,kubernetes.io/hostname=node02\nnode03   kubernetes.io/hostname=node03', clue: true },
          { label: 'kubectl describe node node02', re: '^kubectl describe nodes? node02$', out: 'Name:    node02\nLabels:  hw=gpu\nTaints:  hw=gpu:NoSchedule', clue: true },
          { label: 'kubectl get pods', re: '^kubectl get pods?$', out: 'NAME      READY   STATUS    AGE\ntrainer   0/1     Pending   6m' },
          { label: 'kubectl get nodes', re: '^kubectl get nodes?$', out: 'NAME     STATUS   ROLES           AGE\ncp-01    Ready    control-plane   9d\nnode01   Ready    <none>          9d\nnode02   Ready    <none>          9d\nnode03   Ready    <none>          9d' },
        ],
        question: 'Was ist die Ursache – und was fehlt?',
        options: [
          { text: 'Die Affinity trifft `node02` korrekt, aber dort steht der Taint `hw=gpu:NoSchedule`; der Pod hat keine passende Toleration. Die Hälfte „Anziehen“ stimmt, die Hälfte „Eintrittskarte“ fehlt.', why: '' },
          { text: 'Das Label `hw=gpu` ist falsch geschrieben.', why: 'Das Label stimmt – der Node wird von der Affinity getroffen.' },
          { text: 'Der Scheduler ist ausgefallen.', why: 'Er liefert gerade die Begründung.' },
          { text: 'Preferred statt required hätte das Problem gelöst, weil der Pod dann Pending bleibt.', why: 'Verwechslung: `preferred` verhindert Pending, würde den Pod aber auf einen anderen Node setzen – nicht auf die GPU.' },
        ],
        correct: 0, hint: 'Zähle in der Meldung auf, warum jeder der vier Nodes abgelehnt wurde.', explain: 'Die drei Absagen: Control Plane (Taint), `node02` (Taint `hw: gpu`, nicht toleriert) und zwei Nodes ohne passendes Label. Lösung: Toleration `hw=gpu:NoSchedule` ergänzen.',
      },
    },
    {
      title: 'Phase 2 · Die GPU-Docks räumen',
      story: 'Der GPU-Node `node02` trägt `hw=GPU` (Großschreibung!), der Pod `trainer` sucht `hw=gpu`. Zusätzlich soll der Webpod garantiert **nicht** auf `node02` laufen.',
      task: {
        id: 'b05-s2', kind: 'lab', bossOnly: true, concepts: ['combo.dedicated', 'nsel.label', 'label.cli', 'label.selectors', 'taint.tolerations'],
        prompt: 'Lege `web.yml` und `gpu-job.yml` an. `trainer` hängt (Label-Schreibweise). Behebe das am Node (`--overwrite`), prüfe mit `kubectl get pods -l app=trainer`, dass der Pod läuft. `trainer` auf `node02`, `web` **nicht** auf `node02`.',
        seed: { nodes: NODES, files: { 'gpu-job.yml': { text: GPU_JOB, kind: 'Pod' }, 'web.yml': { text: WEB, kind: 'Pod' } } },
        goals: [
          { text: '`node02` trägt `hw=gpu`', goal: { t: 'nodeLabel', node: 'node02', key: 'hw', value: 'gpu' } },
          { text: '`trainer` läuft auf `node02`', goal: { t: 'podOn', pod: 'trainer', node: 'node02' } },
          { text: 'Kein `web`-Pod läuft auf `node02`', goal: { t: 'noPodOn', node: 'node02', label: ['app', 'web'] } },
          { text: 'Du hast per Label-Selektor geprüft (`-l app=trainer`)', goal: { t: 'ran', re: '^kubectl get pods? (-l|--selector)[= ]app=trainer' } },
        ],
        solution: ['kubectl apply -f web.yml', 'kubectl apply -f gpu-job.yml', 'kubectl get nodes --show-labels', 'kubectl label nodes node02 hw=gpu --overwrite', 'kubectl get pods -l app=trainer -o wide', 'kubectl get pods -o wide'],
        hint: 'Das Label ist `GPU` statt `gpu`. Ein vorhandener Wert wird mit `--overwrite` geändert.',
        explain: 'Der Taint hält `web` fern (keine Toleration), Toleration + nodeSelector des Trainers sind korrekt – nur das case-sensitive Label stimmte nicht.',
      },
    },
    {
      title: 'Phase 3 · Die Regel schreiben',
      story: 'Das Team will: „Large oder Medium – aber nur, wenn der Node das Label `team` besitzt, und bitte bevorzugt SSD.“ Der Entwurf ist fehlerhaft.',
      task: {
        id: 'b05-s3', kind: 'yaml', bossOnly: true, concepts: ['aff.basics', 'aff.operators', 'aff.logic', 'aff.exec', 'aff.preferred'],
        prompt: 'Finde drei Fehler im Affinity-Block. (Beide Ausdrücke stehen bewusst im selben Term – also UND, wie gewünscht.)',
        code: 'spec:\n  affinity:\n    nodeAffinity:\n      requiredDuringSchedulingRequiredDuringExecution:\n        nodeSelectorTerms:\n        - matchExpressions:\n          - key: size\n            operator: In\n            values:\n            - Large\n            - Medium\n          - key: team\n            operator: Exist\n      preferredDuringSchedulingIgnoredDuringExecution:\n      - weight: 500\n        preference:\n          matchExpressions:\n          - key: disk\n            operator: In\n            values:\n            - ssd',
        bugs: [
          { line: 4, why: 'Der Typ `requiredDuringSchedulingRequiredDuringExecution` ist nur geplant. Gültig: `…IgnoredDuringExecution`.', fixes: ['      requiredDuringSchedulingRequiredDuringExecution:', '      requiredDuringSchedulingIgnoredDuringExecution:', '      requiredAtScheduling:'], fix: 1 },
          { line: 13, why: 'Der Operator heißt `Exists` (mit s).', fixes: ['            operator: Exist', '            operator: Exists', '            operator: Present'], fix: 1 },
          { line: 15, why: 'Gewichte liegen zwischen 1 und 100.', fixes: ['      - weight: 500', '      - weight: 80', '      - weight: -1'], fix: 1 },
        ],
        hint: 'Typname des Required-Blocks, Term-Logik, Gewichtsbereich.',
        explain: 'Gültiger Typ, beide Ausdrücke im selben Term (UND) und ein weight im Bereich 1–100.',
      },
    },
    {
      title: 'Phase 4 · Ohne Lotsen',
      story: 'Auf `node03` läuft ein Wartungs-Setup ohne Scheduler. Der Rettungspod `rescue` hängt ohne Node. Es gibt kein Neustart-Fenster – binde ihn direkt.',
      task: {
        id: 'b05-s4', kind: 'lab', bossOnly: true, concepts: ['sched.manual', 'sched.bypass', 'sched.nodename', 'sched.pending'],
        prompt: 'Im Cluster läuft **kein Scheduler**. Prüfe den Zustand (`kubectl get pods`, `kubectl describe pod rescue`) und weise `rescue` per Binding (`pod-bind.json`) dem Node `node03` zu, **ohne** den Pod zu löschen.',
        seed: { nodes: NODES, noScheduler: true, barePods: [{ name: 'rescue', image: 'nginx', labels: { app: 'rescue' } }], files: { 'pod-bind.json': { text: BIND, kind: 'Binding' } } },
        goals: [
          { text: 'Du hast die fehlenden Events gesehen (`describe pod rescue`)', goal: { t: 'ran', re: '^kubectl describe pod rescue$' } },
          { text: '`rescue` läuft auf `node03`', goal: { t: 'podOn', pod: 'rescue', node: 'node03' } },
        ],
        solution: ['kubectl get pods', 'kubectl describe pod rescue', 'cat pod-bind.json', 'curl --header "Content-Type: application/json" --request POST --data @pod-bind.json http://localhost:8001/api/v1/namespaces/default/pods/rescue/binding', 'kubectl get pods -o wide'],
        hint: 'Das Binding wird an `…/pods/rescue/binding` gesendet (POST, JSON aus der Datei).',
        explain: 'Ein Binding setzt `nodeName` nachträglich – genau das, was sonst der Scheduler tut. Das kubelet auf `node03` startet den Pod anschließend.',
      },
    },
    {
      title: 'Phase 5 · Das Abschluss-Protokoll',
      story: 'Der Dispatcher verlangt ein Protokoll: Welche Aussagen zur Platzierung gelten wirklich?',
      task: {
        id: 'b05-s5', kind: 'multi', bossOnly: true, concepts: ['aff.preferred', 'combo.choose', 'combo.halves', 'label.annotations', 'taint.effects', 'nsel.limits'],
        prompt: 'Welche Aussagen sind richtig?',
        options: [
          { text: 'Annotationen dienen Metadaten (Versionen, Kontakte, Tools) und werden **nicht** zum Auswählen verwendet – das tun Labels.', correct: true, why: 'Selektoren arbeiten ausschließlich mit Labels.' },
          { text: 'Ein `preferred`-Affinity-Eintrag kann einen Pod nie in Pending versetzen.', correct: true, why: 'Er verändert nur den Score.' },
          { text: 'Ein `NoSchedule`-Taint verdrängt bereits laufende Pods ohne Toleration.', correct: false, why: 'Dafür gibt es `NoExecute`.' },
          { text: 'Für exklusive Nodes braucht es Taint **und** Selector/Affinity.', correct: true, why: 'Beide Richtungen müssen gelten.' },
          { text: 'Entfernt man ein Label vom Node, werden Pods mit passendem nodeSelector sofort verdrängt.', correct: false, why: 'Die Bedingung gilt nur beim Scheduling.' },
        ],
        hint: 'Drei Aussagen stimmen.',
        explain: 'Labels wählen aus, Annotationen beschreiben; Präferenzen blockieren nie; NoSchedule betrifft nur neue Pods; Dedizieren = beide Hälften; Labels sind nur beim Scheduling relevant.',
      },
    },
  ],
  victory: 'Der Dispatcher verstummt – nicht, weil er besiegt wäre, sondern weil jede seiner Absagen jetzt eine Lösung hat. Die Orbital-Werft nimmt den Betrieb wieder auf: GPU-Docks für die Trainer, offene Docks für alle anderen, und ein Rettungspod, der ohne Lotsen seinen Platz fand.',
  reward: { xp: 500, credits: 150, item: 'Dispatcher-Siegel' },
}
