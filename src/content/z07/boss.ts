import type { Boss } from '../../core/types'

const WEB = (image: string) => `apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: web\nspec:\n  replicas: 3\n  selector:\n    matchLabels:\n      app: web\n  template:\n    metadata:\n      labels:\n        app: web\n    spec:\n      containers:\n      - name: nginx\n        image: ${image}\n`
const MS = 'apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: metrics-server\n  namespace: kube-system\nspec:\n  replicas: 1\n  selector:\n    matchLabels:\n      app: metrics-server\n  template:\n    metadata:\n      labels:\n        app: metrics-server\n    spec:\n      containers:\n      - name: metrics-server\n        image: registry.k8s.io/metrics-server/metrics-server:v0.7.1\n        args:\n        - --cert-dir=/tmp\n        - --metric-resolution=15s\n'
const CRASH_LOG = 'FATAL: unknown option --legacy-mode (in Version 2.0 entfernt)\nexit code 2'

export const boss07: Boss = {
  zoneId: 'z07',
  name: 'ECHO-HYDRA H-7',
  tagline: 'Jedes Signal ein Kopf: Messwert, Funkprotokoll, Update – und alle beißen gleichzeitig.',
  intro: 'Der Signal-Turm meldet eine Störung nach der anderen: Die Messgeräte sind blind, ein neues Release hängt halb ausgerollt, das Funkprotokoll verrät nur Bruchstücke, und eine veraltete Konfigurationsdatei wartet darauf, ein Update unbemerkt zu überschreiben. Die Echo-Hydra lebt davon, dass du die Hinweise **einzeln** liest. Lies sie zusammen.',
  stages: [
    {
      title: 'Phase 1 · Blindflug',
      story: 'Der Turm ist träge – und `kubectl top` antwortet nur mit einem Fehler. Es ist ein Testcluster ohne gültige kubelet-Zertifikate.',
      task: {
        id: 'b07-s1', kind: 'lab', bossOnly: true, concepts: ['mon.limits', 'mon.install', 'mon.top', 'log.basics'],
        prompt: 'Der Metrics Server existiert, ist aber nicht bereit. Finde die Ursache im **Log** seines Pods, repariere `metrics.yml` (Argument `--kubelet-insecure-tls`, Anker `- --metric-resolution=15s`) und wende die Datei an. Finde dann mit `top pod --sort-by=cpu` den CPU-Fresser und **skaliere ihn auf 0**.',
        seed: {
          strictKubeletTls: true,
          deployments: [{ name: 'web', image: 'nginx', replicas: 2 }, { name: 'batch-worker', image: 'busybox', replicas: 1 }, { name: 'cache', image: 'redis', replicas: 1 }, { name: 'metrics-server', ns: 'kube-system', image: 'registry.k8s.io/metrics-server/metrics-server:v0.7.1', replicas: 1 }],
          usage: { 'batch-worker': { cpu: 910, mem: '300Mi' }, cache: { cpu: 20, mem: '180Mi' } },
          files: { 'metrics.yml': { text: MS, kind: 'Deployment' } },
        },
        goals: [
          { text: 'Du hast das Log des Metrics-Server-Pods gelesen', goal: { t: 'ran', re: '^kubectl logs -n kube-system metrics-server-' } },
          { text: 'Metrics API ist verfügbar', goal: { t: 'metrics', ready: true } },
          { text: 'Du hast nach CPU sortiert', goal: { t: 'ran', re: '^kubectl top pods? --sort-by=cpu$' } },
          { text: 'Der CPU-Fresser ist gestoppt (0 Replikas)', goal: { t: 'deploy', name: 'batch-worker', replicas: 0 } },
        ],
        solution: ['kubectl top pod', 'kubectl get pods -n kube-system', 'kubectl logs -n kube-system <pod:metrics-server>', "sed -i 's/- --metric-resolution=15s/- --metric-resolution=15s\\n        - --kubelet-insecure-tls/' metrics.yml", 'kubectl apply -f metrics.yml', 'kubectl top pod --sort-by=cpu', 'kubectl scale deployment batch-worker --replicas=0'],
        hint: 'Das Log nennt x509/IP-SANs. Nach dem Anwenden braucht es erneut Messwerte: `kubectl top pod --sort-by=cpu`.',
        explain: 'Zertifikatsproblem im Testcluster → `--kubelet-insecure-tls` (nie in Produktion) → Metrics API verfügbar → der Verursacher steht oben im sortierten `top`.',
      },
    },
    {
      title: 'Phase 2 · Das fehlerhafte Manifest',
      story: 'Das Team hat ein neues Deployment für den Relais-Dienst geschrieben. Es soll **schrittweise** ersetzt werden (höchstens ein Pod fehlt), wird aber abgelehnt.',
      task: {
        id: 'b07-s2', kind: 'yaml', bossOnly: true, concepts: ['roll.strategy', 'roll.update', 'log.multi'],
        prompt: 'Finde die drei Fehler in diesem Deployment (Ziel: RollingUpdate mit `maxUnavailable: 1`).',
        code: 'apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: relay\nspec:\n  replicas: 4\n  strategy:\n    type: Recreate\n    rollingUpdate:\n      maxUnavailable: 1\n  selector:\n    matchLabels:\n      app: relay\n  template:\n    metadata:\n      labels:\n        app: relays\n    spec:\n      containers:\n      - name: relay\n        image: relay:2.0\n        command: /bin/relay --port=8080',
        bugs: [
          { line: 8, why: 'Gewollt ist ein schrittweises Update: `type: RollingUpdate`. Mit `Recreate` ist ein `rollingUpdate`-Block verboten (`may not be specified when strategy type is Recreate`).', fixes: ['    type: Recreate', '    type: RollingUpdate', '    type: Rolling'], fix: 1 },
          { line: 17, why: 'Pod-Label (`app: relays`) passt nicht zum Selektor (`app: relay`).', fixes: ['        app: relays', '        app: relay', '        run: relay'], fix: 1 },
          { line: 22, why: '`command` ist eine **Liste** (`["/bin/relay", "--port=8080"]`), kein String.', fixes: ['        command: /bin/relay --port=8080', '        command: ["/bin/relay", "--port=8080"]', '        command: "/bin/relay"'], fix: 1 },
        ],
        hint: 'Strategietyp passend zum `rollingUpdate`-Block, Label gegen Selektor, Typ von `command`.',
        explain: 'Typ und Block müssen zusammenpassen, Selektor und Template-Labels müssen übereinstimmen, und `command` ist ein Array.',
      },
    },
    {
      title: 'Phase 3 · Das Release, das im Kreis läuft',
      story: 'Release 2.0 von `relay` ist ausgerollt – und seither melden die Sender sporadisch Fehler. Der Rollout hängt, ohne dass der Dienst ganz ausfällt.',
      task: {
        id: 'b07-s3', kind: 'lab', bossOnly: true, concepts: ['roll.status', 'roll.undo', 'log.debug', 'log.flags'],
        prompt: 'Setze `relay` mit `kubectl set image deployment/relay relay=relay:2.0-crash` auf das neue Release (das abstürzt). Prüfe `rollout status` und `get pods`, lies das Log des **abgestürzten** Pods mit `--previous` und stelle den Dienst mit `rollout undo` wieder her. Alle drei Pods müssen wieder `relay:1.0` laufen.',
        seed: { deployments: [{ name: 'relay', image: 'relay:1.0', replicas: 3 }], logs: { '@relay:2.0-crash': CRASH_LOG, '@relay:2.0-crash:previous': CRASH_LOG } },
        goals: [
          { text: 'Du hast den Rollout geprüft', goal: { t: 'ran', re: '^kubectl rollout status deployment/relay$' } },
          { text: 'Du hast die Logs des vorherigen Laufs gelesen', goal: { t: 'ran', re: '^kubectl logs \\S+ (--previous|-p)$' } },
          { text: 'Rollback ausgeführt', goal: { t: 'ran', re: '^kubectl rollout undo deployment/relay$' } },
          { text: '`relay:1.0` läuft, Rollout fertig', goal: { t: 'rollout', deploy: 'relay', image: 'relay:1.0', done: true } },
          { text: 'Drei Pods laufen', goal: { t: 'pods', label: ['app', 'relay'], n: 3 } },
        ],
        solution: ['kubectl set image deployment/relay relay=relay:2.0-crash', 'kubectl rollout status deployment/relay', 'kubectl get pods', 'kubectl logs <bad:relay> --previous', 'kubectl rollout undo deployment/relay', 'kubectl rollout status deployment/relay'],
        hint: 'Der abgestürzte Pod steht in `CrashLoopBackOff`; sein Log liest du mit `--previous`.',
        explain: 'Neues Image startet, stürzt ab → Pod `CrashLoopBackOff`, Rollout hängt, alte Pods bleiben im Dienst. Das Log nennt die Ursache (entfernte Option), `rollout undo` stellt den Dienst wieder her.',
      },
    },
    {
      title: 'Phase 4 · Das Protokoll der Hydra',
      story: 'Ein Prüfer fragt nach dem Gelernten: Messwerte, Logs und Updates in einer Frage.',
      task: {
        id: 'b07-s4', kind: 'multi', bossOnly: true, concepts: ['mon.why', 'log.limits', 'roll.scope', 'roll.undo', 'log.multi'],
        prompt: 'Welche Aussagen stimmen?',
        options: [
          { text: '`kubectl top` zeigt den aktuellen Verbrauch; für den Verlauf der letzten Woche braucht es ein Monitoring-System.', correct: true, why: 'Der Metrics Server hält nur den letzten Wert im Speicher.' },
          { text: 'Mit `kubectl scale` ändert man die Replikazahl, das erzeugt eine neue Revision im Rollout-Verlauf.', correct: false, why: 'Nur Änderungen an der Pod-Vorlage erzeugen eine Revision.' },
          { text: 'Logs eines gelöschten Pods sind mit `kubectl logs --previous` weiter abrufbar.', correct: false, why: '`--previous` meint den vorherigen Container desselben Pods; mit dem Pod verschwinden die Logdateien.' },
          { text: 'Bei Pods mit mehreren Containern wählt man den Container mit `-c <Containername>` (nicht dem Image-Namen).', correct: true, why: 'Die Quelle verwechselt Pod-, Container- und Image-Namen.' },
          { text: '`kubectl rollout undo` stellt die Pod-Vorlage der vorherigen Revision wieder her und macht diese zur neuesten Revision.', correct: true, why: 'Das wiederverwendete ReplicaSet bekommt die nächste Nummer.' },
          { text: '`kubectl set image` aktualisiert automatisch auch die YAML-Datei im Repository.', correct: false, why: 'Es ändert nur das Live-Objekt – die Datei bleibt veraltet.' },
        ],
        hint: 'Drei Aussagen stimmen.',
        explain: 'Verlauf ≠ Metrics Server; nur die Vorlage löst Revisionen aus; Logs hängen am Pod; `-c` braucht den Containernamen; `set image` lässt die Datei stehen.',
      },
    },
    {
      title: 'Phase 5 · Notfallablauf',
      story: 'Nach dem Gefecht schreibst du das Runbook für die nächste Nacht-Schicht: In welcher Reihenfolge reagiert man auf ein hängendes Release?',
      task: {
        id: 'b07-s5', kind: 'order', bossOnly: true, concepts: ['roll.status', 'log.debug', 'roll.undo', 'mon.top'],
        prompt: 'Bringe die Schritte bei einem hängenden Release in eine sinnvolle Reihenfolge.',
        items: ['`kubectl rollout status` meldet, dass der Rollout nicht fertig wird', '`kubectl get pods` zeigt einen neuen Pod in `CrashLoopBackOff` bzw. `ImagePullBackOff`', '`kubectl describe pod` / `kubectl logs --previous` liefern die Ursache', '`kubectl rollout undo` stellt den letzten guten Stand her', '`kubectl rollout status` und `kubectl top` bestätigen: alle Pods bereit, Verbrauch normal', 'Ursache beheben (Datei korrigieren) und das Release erneut anwenden – mit aktualisierter change-cause'],
        hint: 'Erkennen → eingrenzen → Ursache → Dienst sichern → prüfen → dauerhaft beheben.',
        explain: 'Erst den Dienst stabil machen (Rollback), dann in Ruhe die Ursache beheben und sauber neu ausrollen – und die change-cause aktualisieren, damit die Historie stimmt.',
      },
    },
    {
      title: 'Phase 6 · Der Schläfer in der Datei',
      story: 'Ein Kollege hat vorige Woche per `kubectl set image` auf 1.9.1 aktualisiert – die Datei `web.yml` im Repository steht noch auf 1.7.1. Jetzt soll auf **1.14.2** gehen, ohne dass das Update unbemerkt etwas überschreibt.',
      task: {
        id: 'b07-s6', kind: 'lab', bossOnly: true, concepts: ['roll.update', 'roll.revision', 'roll.undo', 'roll.scope'],
        prompt: 'Aktualisiere `web` **über die Datei**: Lies die Revisionsliste, ändere in `web.yml` das Image auf `nginx:1.14.2` (`sed -i`), wende sie mit `apply` an, warte auf den Rollout und setze die change-cause neu (`--overwrite`; der alte Text würde sonst an der neuen Revision hängen). `set image` ist diesmal tabu: Das Deployment muss über `apply` verwaltet sein.',
        seed: {
          deployments: [{ name: 'web', image: 'nginx:1.9.1', replicas: 3, history: [{ image: 'nginx:1.7.1', cause: 'Start mit nginx 1.7.1' }], cause: 'set image auf 1.9.1 (Kollege)' }],
          files: { 'web.yml': { text: WEB('nginx:1.7.1'), kind: 'Deployment' } },
        },
        goals: [
          { text: 'Du hast die Revisionsliste gelesen', goal: { t: 'ran', re: '^kubectl rollout history deployment/web$' } },
          { text: 'Die Datei wurde auf 1.14.2 angepasst', goal: { t: 'ran', re: '^sed -i .*nginx:1.14.2.* web\\.yml$' } },
          { text: '`web` wird über `apply` verwaltet', goal: { t: 'annotated', name: 'web', has: true } },
          { text: '`nginx:1.14.2` läuft, Rollout fertig, drei Revisionen', goal: { t: 'rollout', deploy: 'web', image: 'nginx:1.14.2', done: true, revs: 3 } },
          { text: 'Die change-cause nennt 1.14.2', goal: { t: 'rollout', deploy: 'web', cause: '1.14.2' } },
        ],
        solution: ['kubectl rollout history deployment/web', "sed -i 's/nginx:1.7.1/nginx:1.14.2/' web.yml", 'kubectl apply -f web.yml', 'kubectl rollout status deployment/web', 'kubectl annotate deployment web kubernetes.io/change-cause="Update auf 1.14.2 per apply" --overwrite', 'kubectl rollout history deployment/web'],
        hint: 'Erst die Datei ändern, dann `apply`. Die Annotation überschreibst du mit `--overwrite`.',
        explain: 'Wer die veraltete Datei unverändert angewendet hätte, wäre auf 1.7.1 zurückgefallen. So ist die Datei wieder die Wahrheit, das Deployment `apply`-verwaltet und die Historie beschriftet.',
      },
    },
  ],
  victory: 'Die Hydra senkt die Köpfe: Jedes Signal – Messwert, Log, Revision – führte zur selben Wahrheit, wenn man es zusammen las. Der Turm sendet wieder klar, jedes Update lässt sich zurücknehmen, und niemand überschreibt unbemerkt den letzten Stand.',
  reward: { xp: 650, credits: 190, item: 'Signalturm-Krone' },
}
