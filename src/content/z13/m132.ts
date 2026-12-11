import type { Mission } from '../../core/types'
import { tokenSeed, ADD_FLAG, RESTART, MAN } from './shared'

const POLICY = '{"apiVersion":"abac.authorization.kubernetes.io/v1beta1","kind":"Policy","spec":{"user":"u1","namespace":"*","resource":"pods","apiGroup":"*","readonly":true}}\n'
const BAD_FLAGS = 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: kube-apiserver\n  namespace: kube-system\nspec:\n  containers:\n  - command:\n    - kube-apiserver\n    - --authorization-mode=rbac,Node\n    - --authorization-mode=RBAC,AlwaysAllow\n    - --authorization-mode=ABAC,RBAC\n    image: registry.k8s.io/kube-apiserver:v1.30.0\n    name: kube-apiserver'

export const m132: Mission = {
  id: 'm-13-2', zoneId: 'z13', order: 2, title: 'Autorisierung: Wer darf was?', sourceId: '6.10', difficulty: 3, minutes: 50,
  alert: 'ZUGRIFFS-ZITADELLE · Der Torwächter hat den Besucher erkannt (Authentifizierung). Jetzt fragt er: „Und was willst du hier?“ – Ein falsch eingestelltes Tor lässt jeden alles tun.',
  briefing: 'Nach der Authentifizierung entscheidet die **Autorisierung**, ob die Anfrage erlaubt ist. Der API-Server fragt dazu eine Kette von **Modulen** – `Node`, `ABAC`, `RBAC`, `Webhook`, `AlwaysAllow`, `AlwaysDeny` – **der Reihe nach**; **die erste Zustimmung beendet die Prüfung**, eine Ablehnung reicht die Frage nur weiter. Ohne Konfiguration gilt **AlwaysAllow**.',
  concepts: [
    { id: 'az.why', title: 'Warum Autorisierung?', skill: 'security', summary: 'Authentifizierung beantwortet **wer**, Autorisierung **was darf er**. Ohne feine Rechte wären alle Benutzer faktisch Admins; ein Entwickler soll Pods in seinem Namespace sehen, aber keine Nodes löschen, eine Anwendung nur ihre ConfigMaps lesen.' },
    { id: 'az.node', title: 'Node Authorizer', skill: 'security', summary: 'Anfragen der **kubelets** (Gruppe `system:nodes`, Name `system:node:NODENAME`) autorisiert das Modul `Node` – etwa Pods, Secrets und ConfigMaps *dieses* Nodes. Zusammen mit dem Admission-Plugin `NodeRestriction` darf ein kubelet nur sich selbst und seine Pods verändern.' },
    { id: 'az.abac', title: 'ABAC', skill: 'security', summary: '**Attribute-based**: eine JSON-Datei mit **einer Policy pro Zeile** (`--authorization-policy-file`), z. B. „Benutzer u1 darf Pods lesen“. Änderungen erfordern **Neustart des API-Servers**; die Datei pflegt man von Hand – deshalb in der Praxis selten. Die JSON der Quelle ist syntaktisch fehlerhaft (fehlende Doppelpunkte, Klammern).' },
    { id: 'az.rbac', title: 'RBAC (Standard)', skill: 'security', summary: '**Role-based**: Rollen (Regeln) und Bindungen (wem) sind **API-Objekte**; Änderungen gelten **sofort** ohne Neustart. Das Standardverfahren (kubeadm: `Node,RBAC`). Details in den nächsten Missionen.' },
    { id: 'az.modes', title: 'Modi und Reihenfolge', skill: 'security', summary: '`--authorization-mode=Node,RBAC,Webhook`: der Reihe nach, erste Zustimmung gewinnt. **Ohne** das Flag gilt **AlwaysAllow** (alles erlaubt!). `AlwaysDeny` blockt alles (nur zum Testen), und `AlwaysAllow` irgendwo in der Liste lässt RBAC-Ablehnungen durch. **Webhook** lagert die Entscheidung an einen externen Dienst aus (z. B. Open Policy Agent); im Simulator ohne Wirkung.' },
  ],
  theory: [
    {
      title: 'Die Kette der Module', level: 'basics',
      blocks: [
        { t: 'text', md: 'Eine Anfrage durchläuft **Authentifizierung → Autorisierung → Admission**. Die Autorisierung ist selbst eine Kette: Jedes Modul sagt *erlaubt* oder *kein Urteil*; **erlaubt** beendet die Kette.' },
        { t: 'diagram', id: 'authz-modes', caption: 'Wechsle die Modi des API-Servers: Der Simulator startet ihn mit dem Flag und stellt vier Anfragen.' },
        { t: 'compare', head: ['Modus', 'Entscheidet nach', 'Pflege'], rows: [
          ['`Node`', 'Identität des kubelets (`system:node:…`)', 'automatisch'],
          ['`ABAC`', 'Policy-Datei (eine JSON-Zeile je Regel)', 'von Hand, API-Server-Neustart'],
          ['`RBAC`', 'Role/RoleBinding-Objekte', '`kubectl`, wirkt sofort'],
          ['`Webhook`', 'externer HTTPS-Dienst (z. B. OPA)', 'außerhalb von Kubernetes'],
          ['`AlwaysAllow`', 'erlaubt alles (**Standard ohne Flag**)', '–'],
          ['`AlwaysDeny`', 'verweigert alles', 'nur Tests'],
        ] },
      ],
    },
    {
      title: 'Modi setzen und prüfen', level: 'advanced',
      blocks: [
        { t: 'code', lang: 'yaml', code: '# /etc/kubernetes/manifests/kube-apiserver.yaml\n    - kube-apiserver\n    - --authorization-mode=Node,RBAC\n    # ABAC zusätzlich: --authorization-mode=Node,ABAC,RBAC\n    #                  --authorization-policy-file=/opt/auth/abac.json\n\n# abac.json – eine Policy pro Zeile (kein Array!)\n{"apiVersion":"abac.authorization.kubernetes.io/v1beta1","kind":"Policy","spec":{"user":"u1","namespace":"*","resource":"pods","apiGroup":"*","readonly":true}}' },
        { t: 'callout', kind: 'source', title: 'Fehler und Lücken in der Quelle', md: '(1) Die gezeigte `abac.json` ist **kein gültiges JSON** (fehlende Doppelpunkte/Klammern); richtig: eine vollständige JSON-Zeile je Policy (siehe oben). (2) Die Quelle schreibt „Node, RBAC, Webhook“ mit Leerzeichen – im Flag **kommagetrennt ohne Leerzeichen**: `--authorization-mode=Node,RBAC,Webhook`. (3) Der Standard **ohne** Flag ist `AlwaysAllow` – das macht jeden authentifizierten Benutzer zum Admin; kubeadm setzt `Node,RBAC`. (4) Die Modi laufen „in der Reihenfolge“: Eine **Ablehnung** eines Moduls beendet die Prüfung **nicht** – das nächste Modul wird gefragt; nur eine Zustimmung ist final. (5) Modusnamen sind **case-sensitiv** (`RBAC`, nicht `rbac`).' },
        { t: 'callout', kind: 'pitfall', title: 'Admin ≠ Superuser', md: 'Ab Kubernetes 1.29 gehört `kubernetes-admin` (`admin.conf`) zur Gruppe `kubeadm:cluster-admins`, die per **RBAC** an `cluster-admin` gebunden ist. Mit `--authorization-mode=AlwaysDeny` ist auch er ausgesperrt – nur `super-admin.conf` (Gruppe `system:masters`) umgeht die Autorisierung. Sichere dir diesen Notzugang, bevor du Modi änderst.' },
      ],
    },
    {
      title: 'Betrieb', level: 'production',
      blocks: [
        { t: 'callout', kind: 'best', title: 'Standard und Erweiterung', md: '`Node,RBAC` ist der Standard. Für zusätzliche Regeln (Richtlinien wie „nur Images aus unserer Registry“) nutzt man **Admission-Controller/Webhooks** (z. B. OPA Gatekeeper, Kyverno) – das ist ein anderer Schritt der Kette (nach der Autorisierung).' },
        { t: 'callout', kind: 'internal', title: 'Was der Simulator macht', md: 'Der Simulator liest `--authorization-mode` und bei ABAC die Policy-Datei **beim Start des API-Servers** (Änderung = Manifest neu starten). `Node` autorisiert Anfragen mit Identität `system:node:…`. `Webhook` hat keinen eigenen Dienst und liefert kein Urteil (vereinfacht).' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm132-c1', kind: 'classify', concepts: ['az.node', 'az.abac', 'az.rbac'],
      prompt: 'Zu welchem Modul gehört die Aussage?',
      categories: ['Node', 'ABAC', 'RBAC'],
      items: [
        { text: 'Autorisiert Anfragen der kubelets', cat: 0, why: 'Gruppe `system:nodes`.' },
        { text: 'JSON-Datei, eine Policy pro Zeile', cat: 1, why: '`--authorization-policy-file`.' },
        { text: 'Änderung erst nach Neustart des API-Servers', cat: 1, why: 'Die Datei wird beim Start gelesen.' },
        { text: 'Rollen und Bindungen als API-Objekte, sofort wirksam', cat: 2, why: 'Standardverfahren.' },
        { text: 'Benutzername beginnt mit `system:node:`', cat: 0, why: 'So erkennt der Node Authorizer kubelets.' },
        { text: 'Verwaltung mit `kubectl create role`', cat: 2, why: 'Role/RoleBinding.' },
      ],
      hint: 'Wer hat das Attribut, wer die Datei, wer die Objekte?',
      explain: 'Node für kubelets, ABAC für Dateipolicys, RBAC für Objekte in der API.',
    },
    {
      id: 'm132-c2', kind: 'lab', concepts: ['az.modes', 'az.why', 'az.rbac'],
      prompt: '**Das offene Tor schließen.** Der Benutzer `u1` (Token `tok-u`) darf auf diesem Cluster **alles**, weil `--authorization-mode` fehlt (AlwaysAllow). Teste es mit `kubectl --token tok-u get nodes`. Setze auf der Control Plane per `sed` das Flag `--authorization-mode=Node,RBAC` in das Manifest `/etc/kubernetes/manifests/kube-apiserver.yaml` (nach `- kube-apiserver`), starte den API-Server neu (Manifest heraus- und zurücklegen, `exit`, `sleep 60`), teste erneut (jetzt 403) und gib `u1` dann per `kubectl create role` + `create rolebinding` das Recht, Pods zu lesen.',
      seed: tokenSeed(),
      goals: [
        { text: 'Zugriff als `u1` getestet', goal: { t: 'ran', re: '^kubectl --token tok-u get nodes' } },
        { text: '`--authorization-mode=Node,RBAC` im Manifest', goal: { t: 'flag', name: 'authorization-mode', re: '^Node,RBAC$' } },
        { text: 'Der API-Server läuft', goal: { t: 'apiup', up: true } },
        { text: '`u1` darf Pods lesen', goal: { t: 'can', user: 'u1', verb: 'list', resource: 'pods', ns: 'default' } },
        { text: '`u1` darf keine Nodes lesen', goal: { t: 'can', user: 'u1', verb: 'list', resource: 'nodes', yes: false } },
      ],
      solution: ['kubectl --token tok-u get nodes', 'ssh controlplane', ADD_FLAG('--authorization-mode=Node,RBAC'), ...RESTART, 'exit', 'sleep 60', 'kubectl --token tok-u get nodes', 'kubectl create role pod-reader --verb=get,list,watch --resource=pods', 'kubectl create rolebinding u1-reader --role=pod-reader --user=u1', 'kubectl --token tok-u get pods'],
      hint: 'Das Flag gehört als eigene Zeile unter `command:`; ohne Neustart des Static Pods wirkt es nicht. Rolle und Bindung erzeugst du imperativ.',
      explain: 'Ohne Flag erlaubt der API-Server jedem authentifizierten Benutzer alles. Mit `Node,RBAC` ist alles verboten, was keine Rolle erlaubt – Rechte vergibst du jetzt gezielt.',
    },
    {
      id: 'm132-c3', kind: 'lab', concepts: ['az.abac', 'az.modes'],
      prompt: '**ABAC einrichten.** Unter `/opt/auth/abac.json` liegt eine Policy (u1 darf Pods lesen, `readonly`); `/opt/auth` ist im API-Server-Pod eingehängt. Füge auf der Control Plane per `sed` die Flags `--authorization-mode=ABAC` und `--authorization-policy-file=/opt/auth/abac.json` ein, starte den API-Server neu und prüfe mit `kubectl --token tok-u get pods` (erlaubt) und `kubectl --token tok-u get nodes` (verboten).',
      seed: tokenSeed([], { files: { '/opt/auth/abac.json': { text: POLICY, kind: 'Object' } } }),
      goals: [
        { text: '`--authorization-mode=ABAC` gesetzt', goal: { t: 'flag', name: 'authorization-mode', re: '^ABAC$' } },
        { text: 'Policy-Datei gesetzt', goal: { t: 'flag', name: 'authorization-policy-file', re: 'abac\\.json$' } },
        { text: 'Der API-Server läuft', goal: { t: 'apiup', up: true } },
        { text: 'u1 darf Pods lesen', goal: { t: 'can', user: 'u1', verb: 'get', resource: 'pods', ns: 'default', live: true } },
        { text: 'u1 darf nichts löschen', goal: { t: 'can', user: 'u1', verb: 'delete', resource: 'pods', ns: 'default', yes: false, live: true } },
      ],
      solution: ['ssh controlplane', ADD_FLAG('--authorization-mode=ABAC'), ADD_FLAG('--authorization-policy-file=/opt/auth/abac.json'), ...RESTART, 'exit', 'sleep 60', 'kubectl --token tok-u get pods', 'kubectl --token tok-u get nodes'],
      hint: 'Zwei Flags, jeweils eine eigene Zeile unter `- kube-apiserver`. Ohne `--authorization-policy-file` startet der API-Server mit ABAC nicht.',
      explain: 'Die Policy-Datei wird nur beim Start gelesen – jede Änderung erfordert einen Neustart des API-Servers. Genau deshalb hat sich RBAC durchgesetzt.',
    },
    {
      id: 'm132-c4', kind: 'yaml', concepts: ['az.modes', 'az.abac'],
      prompt: 'Der Cluster-Betreiber hat drei Varianten für `--authorization-mode` ausprobiert und alle im Manifest stehen lassen. Finde die **drei** Probleme.',
      code: BAD_FLAGS,
      bugs: [
        { line: 9, why: 'Modusnamen sind case-sensitiv: `rbac` ist ungültig („invalid authorization mode“) – richtig `Node,RBAC`.', fixes: ['    - --authorization-mode=rbac,Node', '    - --authorization-mode=Node,RBAC', '    - --authorization-mode=Node,rbac'], fix: 1 },
        { line: 10, why: 'Mit `AlwaysAllow` in der Liste gewinnt die Zustimmung des letzten Moduls: Jede RBAC-Ablehnung wird durchgewinkt – RBAC schützt dann nichts.', fixes: ['    - --authorization-mode=RBAC,AlwaysAllow', '    - --authorization-mode=Node,RBAC', '    - --authorization-mode=AlwaysAllow,RBAC'], fix: 1 },
        { line: 11, why: 'ABAC braucht `--authorization-policy-file=…`; ohne die Datei startet der API-Server nicht.', fixes: ['    - --authorization-mode=ABAC,RBAC', '    - --authorization-mode=RBAC', '    - --authorization-mode=ABAC,RBAC\n    - --authorization-policy-file=/opt/auth/abac.json'], fix: 2 },
      ],
      hint: 'Schreibweise, Reihenfolge/Inhalt der Liste, Pflicht-Datei bei ABAC.',
      explain: 'Außerdem gilt jeweils nur das **letzte** übergebene Flag gleichen Namens – drei Zeilen sind selbst ein Fehler. Gültig: ein einziges Flag mit kommagetrennter Liste.',
    },
    {
      id: 'm132-c5', kind: 'fill', concepts: ['az.modes', 'az.node'],
      prompt: 'Ergänze die Flag-Zeile.',
      template: 'kube-apiserver --authorization-mode={0},{1}\n  # kubelets: Gruppe {2}',
      blanks: [
        { options: ['Node', 'AlwaysAllow', 'Webhook', 'node'], correct: 0, why: 'Zuerst `Node` für die kubelets.' },
        { options: ['RBAC', 'AlwaysDeny', 'abac', 'Role'], correct: 0, why: '`RBAC` für alle anderen.' },
        { options: ['system:nodes', 'system:masters', 'system:kubelets', 'kubeadm:nodes'], correct: 0, why: 'kubelets melden sich als `system:node:NAME` in der Gruppe `system:nodes`.' },
      ],
      hint: 'kubeadm-Standard.',
      explain: 'Der Standard `Node,RBAC` autorisiert kubelets über ihre Identität und alle anderen über Rollen.',
    },
  ],
  quiz: [
    {
      id: 'm132-q1', kind: 'diagnose', concepts: ['az.modes', 'az.why'],
      prompt: 'Der Praktikant hat eine Anwendung gelöscht, obwohl er „keine Rechte hatte“.',
      scenario: 'Auf dem Staging-Cluster erstellt und löscht der Benutzer `intern` (statisches Token) Deployments, obwohl keine Rolle für ihn existiert. Der Cluster wurde mit einer eigenen Manifestvorlage aufgebaut.',
      needClues: 2,
      commands: [
        { label: 'kubectl auth can-i delete deployments --as intern', re: '^kubectl auth can-i delete deployments --as intern$', out: 'yes', clue: true },
        { label: 'kubectl get rolebindings,clusterrolebindings -A', re: '^kubectl get rolebindings,clusterrolebindings -A$', out: 'No resources found (außer system:*-Bindungen); keine Bindung für intern.', clue: true },
        { label: 'grep authorization /etc/kubernetes/manifests/kube-apiserver.yaml', re: '^grep authorization /etc/kubernetes/manifests/kube-apiserver\\.yaml$', out: '(keine Treffer – das Flag fehlt)', clue: true },
        { label: 'kubectl get nodes', re: '^kubectl get nodes$', out: 'alle Nodes Ready' },
      ],
      question: 'Was ist die Ursache?',
      options: [
        { text: '`--authorization-mode` fehlt: Der Standard ist AlwaysAllow. Flag auf `Node,RBAC` setzen und den API-Server neu starten.', why: '' },
        { text: 'Das RoleBinding des Praktikanten ist falsch.', why: 'Es existiert keine Bindung – trotzdem „yes“.' },
        { text: 'RBAC ist kaputt und muss neu installiert werden.', why: 'RBAC ist nicht aktiv, nicht kaputt.' },
        { text: 'Der Praktikant nutzt ein Zertifikat mit `O=system:masters`.', why: 'Er nutzt ein Token; die Ursache steht im Manifest.' },
      ],
      correct: 0,
      hint: 'Was gilt, wenn gar kein Modus eingestellt ist?',
      explain: 'Ohne Flag ist AlwaysAllow aktiv. `can-i` zeigt es sofort: „yes“ ohne jede Rolle.',
    },
    {
      id: 'm132-q2', kind: 'choice', concepts: ['az.modes', 'az.rbac'],
      prompt: '`--authorization-mode=RBAC,AlwaysAllow` – ein Benutzer ohne Rolle fragt Pods ab. Was passiert?',
      options: [
        { text: 'Erlaubt: RBAC liefert keine Zustimmung, dann fragt der API-Server `AlwaysAllow`, und der erlaubt alles.', why: '' },
        { text: 'Verboten: RBAC hat zuerst abgelehnt, und eine Ablehnung ist endgültig.', why: 'Eine Ablehnung reicht die Frage nur an das nächste Modul weiter.' },
        { text: 'Der API-Server startet nicht, weil sich die Module widersprechen.', why: 'Die Kombination ist gültig, nur gefährlich.' },
        { text: 'Anonym wird verboten, authentifizierte Benutzer sind erlaubt.', why: 'AlwaysAllow unterscheidet nicht.' },
      ],
      correct: 0,
      hint: 'Erste **Zustimmung** gewinnt.',
      explain: 'Die Kette endet bei der ersten Zustimmung; sonst geht es weiter. Ein `AlwaysAllow` am Ende macht alle Regeln davor wirkungslos.',
    },
    {
      id: 'm132-q3', kind: 'multi', concepts: ['az.abac', 'az.node', 'az.rbac', 'az.why'],
      prompt: 'Welche Aussagen stimmen?',
      options: [
        { text: 'Authentifizierung klärt, **wer** anfragt; Autorisierung, **was** erlaubt ist.', correct: true, why: 'Zwei getrennte Schritte.' },
        { text: 'Eine geänderte ABAC-Policy gilt sofort.', correct: false, why: 'Erst nach Neustart des API-Servers.' },
        { text: 'Ein kubelet wird vom Node Authorizer autorisiert.', correct: true, why: 'Identität `system:node:…`.' },
        { text: 'RBAC-Änderungen gelten sofort und ohne Neustart.', correct: true, why: 'Rollen sind API-Objekte.' },
        { text: '`--authorization-mode=AlwaysDeny` sperrt auch `kubernetes-admin` (ab 1.29) aus.', correct: true, why: 'Seine Rechte kommen aus einem ClusterRoleBinding.' },
      ],
      hint: 'Datei vs. Objekt; erste Zustimmung.',
      explain: 'Die Wahl des Modus entscheidet über Pflegeaufwand und Sicherheit – `Node,RBAC` ist der pragmatische Standard.',
    },
  ],
  reward: { xp: 500, credits: 150, item: 'Torschlüssel', lore: 'Du weißt jetzt, was das Tor tut, wenn niemand es einstellt: Es öffnet sich für jeden. Von nun an prüft es.' },
  summary: [
    '**Autorisierung** folgt der Authentifizierung und entscheidet, was ein Benutzer darf. Modi: `Node`, `ABAC`, `RBAC`, `Webhook`, `AlwaysAllow`, `AlwaysDeny`.',
    'Die Module werden **in Reihenfolge** gefragt; **die erste Zustimmung beendet** die Prüfung, eine Ablehnung reicht weiter. **Ohne Flag: AlwaysAllow**; kubeadm-Standard: `Node,RBAC`.',
    '**ABAC**: JSON-Datei (eine Policy pro Zeile), nur beim Start gelesen. **RBAC**: Objekte in der API, sofort wirksam. **Node**: kubelets.',
    'Ab 1.29 ist `kubernetes-admin` per RBAC Admin; nur `super-admin.conf` (`system:masters`) umgeht die Autorisierung.',
    'Quellkorrekturen: ungültige `abac.json`, Leerzeichen in der Modusliste, Modusnamen case-sensitiv, Ablehnung ≠ Ende der Kette.',
  ],
}
void MAN
