import type { Mission } from '../../core/types'
import { NODES, POD_FILE } from './shared'

const WEB = `apiVersion: v1\nkind: Pod\nmetadata:\n  name: web-pod\nspec:\n  securityContext:\n    runAsUser: 0\n  containers:\n  - name: web\n    image: ubuntu\n    command: ["sleep", "3600"]\n`
const CAPS = `apiVersion: v1\nkind: Pod\nmetadata:\n  name: caps-pod\nspec:\n  containers:\n  - name: c\n    image: ubuntu\n    command: ["sleep", "3600"]\n    securityContext:\n      capabilities:\n        add: ["SYS_ADMIN"]\n        drop: ["KILL"]\n`
const HARD = `apiVersion: v1\nkind: Pod\nmetadata:\n  name: hard-pod\nspec:\n  containers:\n  - name: c\n    image: ubuntu\n    command: ["sleep", "3600"]\n    securityContext:\n      runAsUser: 1000\n      runAsNonRoot: false\n      privileged: true\n      readOnlyRootFilesystem: false\n      allowPrivilegeEscalation: true\n`
const BAD = `apiVersion: v1\nkind: Pod\nmetadata:\n  name: web-pod\nspec:\n  securityContext:\n    runAsUser: "1000"\n    capabilities:\n      add: ["MAC_ADMIN"]\n  containers:\n  - name: ubuntu\n    image: ubuntu\n    command: ["sleep", "3600"]\n`

export const m143: Mission = {
  id: 'm-14-3', zoneId: 'z14', order: 3, title: 'SecurityContext in Kubernetes', sourceId: '6.16', difficulty: 3, minutes: 55,
  alert: 'FIREWALL-WALL · Was bei Docker ein Kommandozeilen-Flag ist, ist in Kubernetes ein Feld im Manifest: der securityContext – für den ganzen Pod oder für einen einzelnen Container.',
  briefing: 'Mit dem **securityContext** legst du Benutzer, Capabilities und Dateisystem-Rechte deklarativ fest – auf **Pod-Ebene** (für alle Container) oder **Container-Ebene** (überschreibt den Pod). **Capabilities** gibt es **nur** pro Container.',
  concepts: [
    { id: 'sc.level', title: 'Pod- oder Container-Ebene', skill: 'security', summary: '`spec.securityContext` gilt für **alle** Container des Pods, `spec.containers[].securityContext` nur für **diesen** Container und **überschreibt** den Pod-Wert. Manche Felder gibt es nur auf einer Ebene (z. B. `capabilities`: nur Container).' },
    { id: 'sc.user', title: 'runAsUser / runAsNonRoot', skill: 'security', summary: '`runAsUser: 1000` (**Zahl**, kein String) startet den Prozess mit dieser UID; `runAsNonRoot: true` lässt den Start scheitern (**CreateContainerConfigError**), wenn der Container als root laufen würde.' },
    { id: 'sc.caps', title: 'capabilities add/drop', skill: 'security', summary: '`securityContext.capabilities.add: ["NET_ADMIN"]` / `drop: ["ALL"]` – **nur auf Container-Ebene**. Namen **ohne** `CAP_`-Präfix, groß geschrieben.' },
    { id: 'sc.priv', title: 'Weitere Schalter', skill: 'security', summary: '`privileged: true` (alles erlaubt, vermeiden), `allowPrivilegeEscalation: false` (setzt `NoNewPrivs`), `readOnlyRootFilesystem: true` (keine Schreibzugriffe auf `/`; für Schreibbares ein `emptyDir`-Volume mounten).' },
    { id: 'sc.check', title: 'Wirkung prüfen', skill: 'security', summary: '`kubectl exec POD -- id`, `grep Cap /proc/1/status`, `capsh --decode`, `touch /datei`; `kubectl describe pod` zeigt Startfehler. Ein Pod ist **unveränderlich**: Änderungen am securityContext bedeuten löschen und neu anlegen.' },
  ],
  theory: [
    {
      title: 'Vom Docker-Flag zum Manifest', level: 'basics',
      blocks: [
        { t: 'compare', head: ['Docker', 'Kubernetes (securityContext)'], rows: [['`--user 1000`', '`runAsUser: 1000`'], ['`--cap-add MAC_ADMIN`', '`capabilities: { add: ["MAC_ADMIN"] }` (Container)'], ['`--cap-drop KILL`', '`capabilities: { drop: ["KILL"] }` (Container)'], ['`--privileged`', '`privileged: true` (Container)'], ['`--read-only`', '`readOnlyRootFilesystem: true` (Container)']] },
        { t: 'code', lang: 'yaml', code: 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: web-pod\nspec:\n  securityContext:         # Pod-Ebene: alle Container\n    runAsUser: 1000\n  containers:\n  - name: ubuntu\n    image: ubuntu\n    command: ["sleep", "3600"]\n    securityContext:       # Container-Ebene: überschreibt den Pod\n      runAsUser: 1000\n      capabilities:\n        add: ["MAC_ADMIN"]' },
        { t: 'diagram', id: 'sec-ctx', caption: 'Sechs securityContext-Varianten im Simulator: Benutzer, wirksame Capabilities, was funktioniert.' },
      ],
    },
    {
      title: 'Vorrang und Grenzen', level: 'advanced',
      blocks: [
        { t: 'callout', kind: 'internal', title: 'Container überschreibt Pod', md: 'Setzt der Container `runAsUser: 0`, gilt das – auch wenn der Pod `runAsUser: 1000` sagt. `capabilities` und `privileged` gibt es **nur** auf Container-Ebene; im Pod-`securityContext` lehnt der API-Server sie als **unbekannte Felder** ab. Eine UID ≠ 0 hat **keine wirksamen Capabilities** – `add: [NET_ADMIN]` hilft einem Nicht-Root-Prozess nicht (nur der **Bounding Set** wächst).' },
        { t: 'callout', kind: 'source', title: 'Fehler und Unklares in der Quelle', md: '(1) Der Text sagt zuerst, man füge dem **Pod**-Spec ein Feld `securityContext` hinzu, „um den Container zu konfigurieren“, und später, dass man es **im Container** setzen kann: Beides ist möglich, aber mit **unterschiedlicher Reichweite** (alle Container vs. einer). (2) „Capabilities … **to the Pod**“ ist falsch: Capabilities sind **nur auf Container-Ebene** erlaubt – so steht es richtig in der Anmerkung am Ende. (3) Die Docker-Beispiele am Anfang enthalten wieder `--priviliged` (richtig: `--privileged`). (4) Fehlend: Hinweis, dass `runAsUser` eine **Zahl** ist und dass Pods nach dem Anlegen **nicht mehr änderbar** sind. (5) Seit neueren Versionen gibt es zusätzlich `seccompProfile` und den **Pod Security Standard** (Namespace-Labels) als Policy-Ebene – nicht Teil dieses Abschnitts.' },
        { t: 'callout', kind: 'pitfall', title: 'runAsNonRoot ohne UID', md: '`runAsNonRoot: true` prüft nur – es **wählt** keinen Benutzer. Läuft das Image als root und gibst du keine `runAsUser` an, bleibt der Pod in **CreateContainerConfigError** (`image will run as root`).' },
      ],
    },
    {
      title: 'Ein gehärteter Pod', level: 'production',
      blocks: [
        { t: 'code', lang: 'yaml', code: 'spec:\n  containers:\n  - name: app\n    image: my-app:1.4\n    securityContext:\n      runAsNonRoot: true\n      runAsUser: 10001\n      allowPrivilegeEscalation: false\n      readOnlyRootFilesystem: true\n      capabilities:\n        drop: ["ALL"]' },
        { t: 'callout', kind: 'best', title: 'Härtung als Standard', md: 'Beginne mit `drop: [ALL]`, `runAsNonRoot`, `readOnlyRootFilesystem` und `allowPrivilegeEscalation: false`, und öffne nur, was die Anwendung nachweislich braucht. Erzwinge es clusterweit mit **Pod Security Admission** oder Policy-Controllern.' },
        { t: 'callout', kind: 'source', title: 'Vereinfachung im Simulator', md: 'Der Simulator liest `securityContext` für Pods und Deployment-Templates (erster/benannte Container). `seccomp`, `seLinux`, `fsGroup`-Berechtigungen auf Volumes und Pod Security Admission sind nicht modelliert.' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm143-c1', kind: 'fill', concepts: ['sc.level', 'sc.caps', 'sc.user'],
      prompt: 'Ordne die Felder der richtigen Ebene zu.',
      template: 'Alle Container des Pods: spec.{0}.runAsUser\nNur ein Container: spec.containers[].{1}.runAsUser\nCapabilities stehen nur unter spec.containers[].securityContext.{2}',
      blanks: [
        { options: ['securityContext', 'containers', 'capabilities'], correct: 0, why: '`spec.securityContext` ist die Pod-Ebene.' },
        { options: ['securityContext', 'runAs', 'context'], correct: 0, why: 'Auch auf Container-Ebene heißt das Feld `securityContext`.' },
        { options: ['capabilities', 'caps', 'privileges'], correct: 0, why: 'Mit `add`/`drop` darunter.' },
      ],
      hint: 'Beide Ebenen heißen gleich – nur die Position unterscheidet sie.',
      explain: 'Gleiches Feld, zwei Reichweiten: Pod (alle Container) und Container (überschreibt).',
    },
    {
      id: 'm143-c2', kind: 'lab', concepts: ['sc.user', 'sc.level', 'sc.check'],
      prompt: '**Nicht als root.** `web.yaml` startet `web-pod` mit `runAsUser: 0`. Ändere per `sed -i` auf `1000`, lege den Pod an und prüfe mit `kubectl exec web-pod -- id`.',
      seed: { nodes: NODES, files: { 'web.yaml': POD_FILE(WEB) } },
      goals: [
        { text: 'Pod läuft als UID 1000', goal: { t: 'secctx', pod: 'web-pod', uid: 1000 } },
        { text: '`id` im Pod geprüft', goal: { t: 'ran', re: '^kubectl exec web-pod -- id' } },
      ],
      solution: ["sed -i 's/runAsUser: 0/runAsUser: 1000/' web.yaml", 'kubectl create -f web.yaml', 'sleep 20', 'kubectl exec web-pod -- id'],
      hint: '`sed -i \'s/runAsUser: 0/runAsUser: 1000/\' web.yaml`, dann `kubectl create -f web.yaml`.',
      explain: 'Ausgabe: `uid=1000 gid=0(root) groups=0(root)`. `whoami` würde scheitern – im Image existiert kein Benutzer mit UID 1000.',
    },
    {
      id: 'm143-c3', kind: 'lab', concepts: ['sc.caps', 'sc.level', 'sc.check'],
      prompt: '**Capabilities umbauen.** `caps.yaml` gibt dem Container `SYS_ADMIN` und nimmt `KILL`. Es soll stattdessen `MAC_ADMIN` **hinzugefügt** und `NET_RAW` **entzogen** werden. Ändere die Datei mit `sed -i`, lege den Pod an, lies `CapBnd` (`grep CapBnd /proc/1/status`) und prüfe, dass `ping` jetzt scheitert.',
      seed: { nodes: NODES, files: { 'caps.yaml': POD_FILE(CAPS) } },
      goals: [
        { text: '`MAC_ADMIN` erlaubt', goal: { t: 'secctx', pod: 'caps-pod', hasCap: 'MAC_ADMIN' } },
        { text: '`NET_RAW` entzogen', goal: { t: 'secctx', pod: 'caps-pod', noCap: 'NET_RAW' } },
        { text: '`SYS_ADMIN` nicht mehr gewährt', goal: { t: 'secctx', pod: 'caps-pod', noCap: 'SYS_ADMIN' } },
        { text: 'ping getestet', goal: { t: 'ran', re: '^kubectl exec caps-pod -- ping' } },
      ],
      solution: ["sed -i 's/SYS_ADMIN/MAC_ADMIN/' caps.yaml", "sed -i 's/\"KILL\"/\"NET_RAW\"/' caps.yaml", 'kubectl create -f caps.yaml', 'sleep 20', 'kubectl exec caps-pod -- grep CapBnd /proc/1/status', 'kubectl exec caps-pod -- ping -c1 1.1.1.1'],
      hint: 'Zwei `sed`-Aufrufe: `SYS_ADMIN` → `MAC_ADMIN` und `"KILL"` → `"NET_RAW"`.',
      explain: 'Die Capabilities stehen im Container-`securityContext` (`add`/`drop`) – der Pod-`securityContext` kennt sie nicht.',
    },
    {
      id: 'm143-c4', kind: 'lab', concepts: ['sc.priv', 'sc.user', 'sc.check'],
      prompt: '**Härtung.** `hard.yaml` startet einen Container mit `privileged: true`, `readOnlyRootFilesystem: false`, `runAsNonRoot: false`, `allowPrivilegeEscalation: true`. Härte die Datei mit `sed -i` (alle vier Werte umdrehen), lege den Pod an und prüfe `touch /x` (Schreibschutz) und `grep NoNewPrivs /proc/1/status`.',
      seed: { nodes: NODES, files: { 'hard.yaml': POD_FILE(HARD) } },
      goals: [
        { text: 'nicht mehr privilegiert', goal: { t: 'secctx', pod: 'hard-pod', priv: false } },
        { text: 'Wurzel-Dateisystem schreibgeschützt', goal: { t: 'secctx', pod: 'hard-pod', ro: true } },
        { text: '`runAsNonRoot: true`', goal: { t: 'secctx', pod: 'hard-pod', nonRoot: true } },
        { text: 'keine Rechteausweitung', goal: { t: 'secctx', pod: 'hard-pod', ape: false } },
        { text: 'Schreibschutz getestet', goal: { t: 'ran', re: '^kubectl exec hard-pod -- touch' } },
      ],
      solution: ["sed -i 's/privileged: true/privileged: false/' hard.yaml", "sed -i 's/readOnlyRootFilesystem: false/readOnlyRootFilesystem: true/' hard.yaml", "sed -i 's/runAsNonRoot: false/runAsNonRoot: true/' hard.yaml", "sed -i 's/allowPrivilegeEscalation: true/allowPrivilegeEscalation: false/' hard.yaml", 'kubectl create -f hard.yaml', 'sleep 20', 'kubectl exec hard-pod -- touch /x', 'kubectl exec hard-pod -- grep NoNewPrivs /proc/1/status'],
      hint: 'Vier `sed -i \'s/ALT/NEU/\' hard.yaml`. `runAsUser: 1000` steht schon in der Datei – ohne sie würde `runAsNonRoot` den Start verhindern.',
      explain: '`readOnlyRootFilesystem` verhindert Schreibzugriffe (`Read-only file system`), `allowPrivilegeEscalation: false` setzt `NoNewPrivs: 1`.',
    },
    {
      id: 'm143-c5', kind: 'yaml', concepts: ['sc.level', 'sc.caps', 'sc.user'],
      prompt: 'Der Pod soll als UID 1000 laufen und `MAC_ADMIN` bekommen. Finde die **zwei** Fehler.',
      code: BAD,
      bugs: [
        { line: 7, why: '`runAsUser` ist eine **Zahl**: `1000`, nicht der String `"1000"`.', fixes: ['    runAsUser: "1000"', '    runAsUser: 1000', '    runAsUser: user1000'], fix: 1 },
        { line: 8, why: '`capabilities` gibt es **nur auf Container-Ebene** – im Pod-securityContext ist das Feld unbekannt. Es gehört unter `containers[].securityContext`.', fixes: ['    capabilities:', '      capabilities:', '    # capabilities (entfernen und im Container setzen)'], fix: 2 },
      ],
      hint: 'Typ von `runAsUser`; Ebene von `capabilities`.',
      explain: 'Richtig: Pod-Ebene `runAsUser: 1000`; im Container `securityContext: { capabilities: { add: ["MAC_ADMIN"] } }`.',
    },
  ],
  quiz: [
    {
      id: 'm143-q1', kind: 'choice', concepts: ['sc.level', 'sc.user'],
      prompt: 'Der Pod setzt `securityContext.runAsUser: 1000`, der Container `web` zusätzlich `securityContext.runAsUser: 0`. Mit welcher UID läuft `web`?',
      options: [
        { text: '0 – die Container-Ebene überschreibt den Pod.', why: '' },
        { text: '1000 – der Pod hat immer Vorrang.', why: 'Es ist umgekehrt.' },
        { text: 'Der Pod startet nicht wegen des Widerspruchs.', why: 'Das ist erlaubt.' },
        { text: 'Zufällig eine der beiden.', why: 'Es ist deterministisch.' },
      ],
      correct: 0,
      hint: 'Spezifischer gewinnt.',
      explain: 'Container-Einstellungen überschreiben Pod-Einstellungen – praktisch für einen Sidecar mit Sonderrechten.',
    },
    {
      id: 'm143-q2', kind: 'diagnose', concepts: ['sc.user', 'sc.check', 'sc.priv'],
      prompt: 'Der Pod `api` bleibt in `CreateContainerConfigError`.',
      scenario: 'Das Manifest setzt auf Container-Ebene `runAsNonRoot: true`, aber **keine** `runAsUser`. Das Image `ubuntu` läuft als root.',
      needClues: 2,
      commands: [
        { label: 'kubectl get pod api', re: '^kubectl get pod api$', out: 'api   0/1   CreateContainerConfigError   0   40s', clue: true },
        { label: 'kubectl describe pod api', re: '^kubectl describe pod api$', out: 'Error: container has runAsNonRoot and image will run as root (pod: "api_default", container: api)', clue: true },
        { label: 'kubectl get pod api -o yaml', re: '^kubectl get pod api -o yaml$', out: 'securityContext:\n  runAsNonRoot: true   # keine runAsUser', clue: true },
        { label: 'kubectl get nodes', re: '^kubectl get nodes$', out: 'alle Ready' },
      ],
      question: 'Wie behebst du es?',
      options: [
        { text: 'Zusätzlich `runAsUser: 1000` setzen (Pod löschen und neu anlegen).', why: '' },
        { text: '`runAsNonRoot` auf `false` stellen.', why: 'Das hebt die Schutzmaßnahme auf, statt sie zu erfüllen.' },
        { text: '`privileged: true` setzen.', why: 'Das ist das Gegenteil von Härtung.' },
        { text: 'Den Node neu starten.', why: 'Das Manifest ist die Ursache.' },
      ],
      correct: 0,
      hint: '`runAsNonRoot` wählt keinen Benutzer.',
      explain: '`runAsNonRoot` ist eine Prüfung, kein Befehl. Zusammen mit `runAsUser` (oder einem Image mit `USER`) ist sie erfüllt.',
    },
    {
      id: 'm143-q3', kind: 'multi', concepts: ['sc.caps', 'sc.priv', 'sc.level', 'sc.check'],
      prompt: 'Welche Aussagen zum securityContext stimmen?',
      options: [
        { text: 'Capabilities gibt es nur pro Container.', correct: true, why: 'Im Pod-securityContext ist das Feld unbekannt.' },
        { text: '`readOnlyRootFilesystem: true` verbietet auch das Schreiben in gemountete emptyDir-Volumes.', correct: false, why: 'Volumes bleiben beschreibbar – genau dafür nutzt man sie.' },
        { text: '`allowPrivilegeEscalation: false` setzt das Kernel-Flag `no_new_privs`.', correct: true, why: 'Sichtbar als `NoNewPrivs: 1`.' },
        { text: 'Man kann den securityContext eines laufenden Pods mit `kubectl edit` ändern.', correct: false, why: 'Pod-Spezifikationen sind (bis auf wenige Felder) unveränderlich.' },
        { text: '`privileged: true` hebt die meisten Isolationsgrenzen auf.', correct: true, why: 'Daher vermeiden.' },
      ],
      hint: 'Ebene, Volumes, Kernel-Flag, Änderbarkeit.',
      explain: 'Der securityContext ist ein Bündel einzelner Schalter – jeder verkleinert die Angriffsfläche.',
    },
  ],
  reward: { xp: 580, credits: 180, item: 'Härtungs-Siegel', lore: 'Du schreibst Sicherheit jetzt ins Manifest – und jeder Pod trägt seine Schutzausrüstung selbst.' },
  summary: [
    '`spec.securityContext` = Pod-Ebene (alle Container); `containers[].securityContext` = Container-Ebene (**überschreibt**). **Capabilities nur pro Container.**',
    '`runAsUser` ist eine **Zahl**; `runAsNonRoot: true` prüft nur und führt bei root-Images zu **CreateContainerConfigError**.',
    '`capabilities: {drop: ["ALL"], add: […]}`, `allowPrivilegeEscalation: false`, `readOnlyRootFilesystem: true`, `privileged` vermeiden.',
    'Prüfen mit `kubectl exec … id`, `grep Cap /proc/1/status`, `touch`. Pods sind unveränderlich → löschen und neu anlegen.',
    'Quellkorrekturen: „Capabilities to the Pod“ ist falsch (nur Container), `--priviliged`, fehlende Typ- und Unveränderlichkeitshinweise.',
  ],
}
