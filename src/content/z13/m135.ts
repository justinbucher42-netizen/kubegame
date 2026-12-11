import type { Mission } from '../../core/types'
import { NODES } from './shared'

const SA_Y = 'apiVersion: v1\nkind: ServiceAccount\nmetadata:\n  name: dashboard-sa\n'
const SECRET_Y = 'apiVersion: v1\nkind: Secret\nmetadata:\n  name: dashboard-sa-token\n  annotations:\n    kubernetes.io/service-account.name: dashboard-sa\ntype: kubernetes.io/service-account-token\n'
const POD = 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: dashboard\nspec:\n  serviceAccount: dashboard-sa\n  automountServiceAccountToken: "false"\n  containers:\n  - name: web\n    image: my-kubernetes-dashboard\n'

export const m135: Mission = {
  id: 'm-13-5', zoneId: 'z13', order: 5, title: 'ServiceAccounts: Identität für Prozesse', sourceId: '6.13', difficulty: 3, minutes: 55,
  alert: 'ZUGRIFFS-ZITADELLE · Nicht nur Menschen sprechen mit dem API-Server: Dashboards, CI-Jobs und Operatoren tun es auch – mit einer eigenen Identität, die du ausstellst und wieder entziehst.',
  briefing: 'Ein **ServiceAccount** (SA) ist eine Identität für **Prozesse**, namespaced und über die API verwaltet. Pods laufen unter einem SA (ohne Angabe: `default`) und bekommen ein **Token** zur Authentifizierung am API-Server. Seit Kubernetes 1.22/1.24 sind diese Tokens **kurzlebig und automatisch rotiert** (TokenRequest) – langlebige Secrets gibt es nur noch auf ausdrücklichen Wunsch.',
  concepts: [
    { id: 'sa.what', title: 'Was ein ServiceAccount ist', skill: 'security', summary: 'Identität für Prozesse, **namespaced**: `system:serviceaccount:NAMESPACE:NAME`. Jeder Namespace hat automatisch den SA `default`. Rechte bekommt ein SA wie jeder Benutzer: über **RBAC**-Bindings (`subjects.kind: ServiceAccount`).' },
    { id: 'sa.create', title: 'Anlegen', skill: 'security', summary: '`kubectl create serviceaccount NAME` (kurz `sa`) bzw. YAML mit `kind: ServiceAccount`; ansehen mit `get/describe sa`.' },
    { id: 'sa.token', title: 'Tokens: TokenRequest statt Secret', skill: 'security', summary: 'Seit 1.24 erzeugt Kubernetes **kein** Token-Secret mehr automatisch. Ein Token holst du mit `kubectl create token NAME` (befristet, Standard 1 h, min. 10 min). Ein dauerhaftes Token ist ein **manuelles Secret** vom Typ `kubernetes.io/service-account-token` mit Annotation `kubernetes.io/service-account.name` – läuft **nie** ab, daher vermeiden.' },
    { id: 'sa.use', title: 'Im Pod nutzen', skill: 'security', summary: '`spec.serviceAccountName: NAME` (Pod neu anlegen – ändern geht nicht). Das Token wird als **projected volume** nach `/var/run/secrets/kubernetes.io/serviceaccount` (`token`, `ca.crt`, `namespace`) eingehängt. Wird kein API-Zugriff gebraucht: `automountServiceAccountToken: false`.' },
    { id: 'sa.rbac', title: 'Rechte für ServiceAccounts', skill: 'security', summary: 'Ein neuer SA darf (fast) nichts. Binde ihn: `kubectl create rolebinding … --serviceaccount=NAMESPACE:NAME`. Der Namespace in `--serviceaccount` gehört zum **SA**, nicht zum Binding.' },
  ],
  theory: [
    {
      title: 'Identität für Prozesse', level: 'basics',
      blocks: [
        { t: 'text', md: 'Benutzer sind Menschen mit Zertifikat oder Token. Prozesse im Cluster – ein Dashboard, Prometheus, ein CI-Runner – brauchen ebenfalls eine Identität: den **ServiceAccount**. Er hat einen Namen im Namespace, Rechte über RBAC und ein Token, mit dem er sich beim API-Server ausweist.' },
        { t: 'code', lang: 'bash', code: 'kubectl create serviceaccount dashboard-sa\nkubectl get sa\nkubectl describe sa dashboard-sa\nkubectl create token dashboard-sa' },
        { t: 'callout', kind: 'internal', title: 'Der Name im Cluster', md: 'Der API-Server sieht den SA als Benutzer `system:serviceaccount:default:dashboard-sa` in den Gruppen `system:serviceaccounts` und `system:serviceaccounts:default`. RBAC-Subjects `kind: ServiceAccount` sind Kurzschreibweise dafür.' },
      ],
    },
    {
      title: 'Tokens: früher Secret, heute TokenRequest', level: 'advanced',
      blocks: [
        { t: 'diagram', id: 'sa-tokens', caption: 'Beide Token-Arten gegen den Simulator: Das befristete TokenRequest-Token läuft ab, das Secret-Token nie.' },
        { t: 'compare', head: ['', 'bis 1.23', 'ab 1.22/1.24 (heute)'], rows: [
          ['Automatisches Secret', 'ja, pro SA', '**nein**'],
          ['Pod-Token', 'unbefristetes Secret', 'projected Volume, befristet (`expirationSeconds`), automatisch erneuert'],
          ['Manuelles Token', 'per `describe secret`', '`kubectl create token NAME`'],
          ['Langlebiges Token', 'Standard', 'nur per Hand-Secret `kubernetes.io/service-account-token`'],
        ] },
        { t: 'callout', kind: 'source', title: 'Fehler und Veraltetes in der Quelle', md: '(1) `curl -insecure` ist falsch: Der Schalter heißt `-k` bzw. `--insecure` (mit `-insecure` zerlegt curl ihn in Einzelbuchstaben). Besser: `--cacert ca.crt`. (2) Die Quelle zeigt das automatisch erzeugte Token-Secret – das gibt es **seit 1.24 nicht mehr**; sie erklärt die Änderung erst weiter unten. Heute zuerst `kubectl create token`. (3) Das Beispiel mit Secret-Token läuft **nie ab** und ist ein Sicherheitsrisiko; verwende es nur, wenn ein System kein TokenRequest kann. (4) Ein laufender Pod kann seinen ServiceAccount **nicht** ändern – Pod (bzw. das Pod-Template des Deployments) neu erzeugen. (5) Das Feld `serviceAccount` ist veraltet, heute `serviceAccountName`; und `automountServiceAccountToken` ist ein **Boolean** (`false`), kein String `"false"`.' },
        { t: 'callout', kind: 'pitfall', title: 'Der default-SA', md: 'Pods ohne Angabe laufen als `default` und bekommen dessen Token gemountet. Binde **nie** Rechte an `default`: Dann haben alle Pods des Namespace sie.' },
      ],
    },
    {
      title: 'Praxis: eigener SA, minimale Rechte', level: 'production',
      blocks: [
        { t: 'code', lang: 'bash', code: 'kubectl create sa ci-bot\nkubectl create role pod-reader --verb=get,list --resource=pods\nkubectl create rolebinding ci-bot-reader --role=pod-reader --serviceaccount=default:ci-bot\nkubectl auth can-i list pods --as system:serviceaccount:default:ci-bot\nTOKEN=$(kubectl create token ci-bot --duration=15m)\nkubectl --token $TOKEN get pods' },
        { t: 'code', lang: 'yaml', code: 'spec:\n  serviceAccountName: dashboard-sa      # eigener SA statt default\n  automountServiceAccountToken: false   # kein Token, wenn der Pod die API nicht braucht' },
        { t: 'callout', kind: 'best', title: 'Ein SA pro Anwendung', md: 'Eigener ServiceAccount je Workload, minimale Rechte, kein Token, wo keiner gebraucht wird. Tokens kurz halten und rotieren.' },
        { t: 'callout', kind: 'source', title: 'Vereinfachung im Simulator', md: 'Der Simulator führt keine Pod-Container aus; „der Pod ruft die API“ wird mit `kubectl --token …` nachgestellt. Mounts im Pod prüfst du am YAML.' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm135-c1', kind: 'terminal', concepts: ['sa.create', 'sa.what'],
      prompt: 'Lege den ServiceAccount `dashboard-sa` im Namespace `default` an.',
      accept: ['^kubectl create (serviceaccount|sa) dashboard-sa$', '^kubectl create (serviceaccount|sa) dashboard-sa -n default$'],
      example: 'kubectl create serviceaccount dashboard-sa',
      output: 'serviceaccount/dashboard-sa created',
      near: [{ re: '^kubectl create serviceaccounts?', msg: 'Der Name fehlt oder ist falsch – er heißt `dashboard-sa`.' }],
      hint: '`kubectl create serviceaccount NAME`',
      explain: 'ServiceAccounts sind namespaced; ohne `-n` landet er im aktuellen Namespace.',
    },
    {
      id: 'm135-c2', kind: 'lab', concepts: ['sa.create', 'sa.token', 'sa.rbac', 'sa.what'],
      prompt: '**Ein Bot, der Pods lesen darf.** Lege den SA `ci-bot` an, gib ihm über Role `pod-reader` (get, list auf pods) + RoleBinding (`--serviceaccount=default:ci-bot`) Leserechte und hole ein befristetes Token (`kubectl create token ci-bot`). Teste es danach mit `kubectl --token <TOKEN> get pods` (das Token kopierst du aus der Ausgabe).',
      seed: { nodes: NODES, deployments: [{ name: 'web', image: 'nginx', replicas: 2 }] },
      goals: [
        { text: 'ServiceAccount `ci-bot` existiert', goal: { t: 'sa', name: 'ci-bot' } },
        { text: '`ci-bot` darf Pods lesen', goal: { t: 'can', user: 'system:serviceaccount:default:ci-bot', verb: 'list', resource: 'pods', ns: 'default' } },
        { text: '…aber keine Pods löschen', goal: { t: 'can', user: 'system:serviceaccount:default:ci-bot', verb: 'delete', resource: 'pods', ns: 'default', yes: false } },
        { text: 'Gültiges TokenRequest-Token ausgestellt', goal: { t: 'satoken', name: 'ci-bot', kind: 'request' } },
              ],
      solution: ['kubectl create sa ci-bot', 'kubectl create role pod-reader --verb=get,list --resource=pods', 'kubectl create rolebinding ci-bot-reader --role=pod-reader --serviceaccount=default:ci-bot', 'kubectl create token ci-bot'],
      hint: 'Erst SA, dann Rolle + Binding, dann Token. `--serviceaccount=NAMESPACE:NAME`.',
      explain: 'Ein neuer SA hat keine Rechte; die Bindung gibt sie ihm. Das Token ist die Authentifizierung, RBAC die Autorisierung – beides getrennt.',
    },
    {
      id: 'm135-c3', kind: 'lab', concepts: ['sa.token', 'sa.create'],
      prompt: '**Das alte Dauer-Token.** Ein Altsystem kann kein TokenRequest. Im Verzeichnis liegen `sa.yaml` und `secret.yaml` (Secret-Typ `kubernetes.io/service-account-token` mit Annotation). Lege beide an und lies das Token mit `kubectl describe secret dashboard-sa-token`.',
      seed: { nodes: NODES, files: { 'sa.yaml': { text: SA_Y, kind: 'Object' }, 'secret.yaml': { text: SECRET_Y, kind: 'Object' } } },
      goals: [
        { text: 'ServiceAccount `dashboard-sa` existiert', goal: { t: 'sa', name: 'dashboard-sa' } },
        { text: 'Das Secret-Token ist gültig', goal: { t: 'satoken', name: 'dashboard-sa', kind: 'secret' } },
        { text: 'Du hast das Secret angesehen', goal: { t: 'ran', re: '^kubectl describe secret dashboard-sa-token' } },
      ],
      solution: ['kubectl create -f sa.yaml', 'kubectl create -f secret.yaml', 'kubectl describe secret dashboard-sa-token'],
      hint: 'Erst den SA anlegen: Das Secret verweist per Annotation auf ihn.',
      explain: 'Der Token-Controller füllt das Secret, sobald der SA existiert. Dieses Token läuft nie ab – nur nutzen, wenn es nicht anders geht, und Rechte minimal halten.',
    },
    {
      id: 'm135-c4', kind: 'yaml', concepts: ['sa.use'],
      prompt: 'Der Dashboard-Pod soll als `dashboard-sa` laufen, aber **kein** Token mounten. Finde die **zwei** Fehler.',
      code: POD,
      bugs: [
        { line: 6, why: '`serviceAccount` ist veraltet (deprecated) – das Feld heißt `serviceAccountName`.', fixes: ['  serviceAccount: dashboard-sa', '  serviceAccountName: dashboard-sa', '  serviceAccountName: default'], fix: 1 },
        { line: 7, why: '`automountServiceAccountToken` ist ein Boolean: `false`, nicht der String `"false"` (der API-Server lehnt ihn ab).', fixes: ['  automountServiceAccountToken: "false"', '  automountServiceAccountToken: false', '  automountServiceAccountToken: 0'], fix: 1 },
      ],
      hint: 'Zwei Felder, ein Namensproblem und ein Typproblem.',
      explain: 'Der SA eines Pods ist nach dem Anlegen unveränderlich – Fehler hier bedeuten: Pod löschen und neu erzeugen.',
    },
    {
      id: 'm135-c5', kind: 'terminal', concepts: ['sa.token'],
      prompt: 'Hole ein befristetes Token für den ServiceAccount `custom-k8s-app-sa`.',
      accept: ['^kubectl create token custom-k8s-app-sa$', '^kubectl create token custom-k8s-app-sa --duration[= ]\\S+$'],
      example: 'kubectl create token custom-k8s-app-sa',
      output: 'eyJhbGciOiJSUzI1NiIsImtpZCI6Ij…',
      near: [{ re: '^kubectl (get|describe) secret', msg: 'Seit 1.24 gibt es kein automatisches Token-Secret mehr – `kubectl create token`.' }],
      hint: '`kubectl create token NAME`',
      explain: 'Standard-Laufzeit 1 Stunde, mindestens 10 Minuten, `--duration` verlängert oder verkürzt.',
    },
  ],
  quiz: [
    {
      id: 'm135-q1', kind: 'diagnose', concepts: ['sa.token', 'sa.what'],
      prompt: 'Nach dem Cluster-Upgrade auf 1.24 findet das Skript kein Token mehr.',
      scenario: 'Das Altskript liest `kubectl get secret $(kubectl get sa app -o jsonpath=…)`. Es meldet: kein Secret gefunden.',
      needClues: 2,
      commands: [
        { label: 'kubectl get sa app -o yaml', re: '^kubectl get sa app -o yaml$', out: 'name: app   (kein secrets-Eintrag)', clue: true },
        { label: 'kubectl get secrets', re: '^kubectl get secrets$', out: 'No resources found in default namespace.', clue: true },
        { label: 'kubectl version', re: '^kubectl version$', out: 'Server Version: v1.30', clue: true },
        { label: 'kubectl get nodes', re: '^kubectl get nodes$', out: 'alle Ready' },
      ],
      question: 'Was ist die richtige Lösung?',
      options: [
        { text: 'Seit 1.24 gibt es kein automatisches Token-Secret: Skript auf `kubectl create token app` umstellen.', why: '' },
        { text: 'Den Token-Controller neu starten.', why: 'Er ist nicht kaputt – das Verhalten wurde bewusst entfernt.' },
        { text: 'Dem SA `cluster-admin` geben.', why: 'Rechte erzeugen keine Token-Secrets.' },
        { text: 'Den API-Server downgraden.', why: 'Das alte Verhalten war das Sicherheitsproblem.' },
      ],
      correct: 0,
      hint: 'Prüfe, was seit 1.24 anders ist.',
      explain: 'TokenRequest ersetzt die automatischen, nie ablaufenden Secrets.',
    },
    {
      id: 'm135-q2', kind: 'multi', concepts: ['sa.use', 'sa.what', 'sa.rbac'],
      prompt: 'Welche Aussagen zu ServiceAccounts stimmen?',
      options: [
        { text: 'Jeder Namespace hat automatisch einen SA `default`.', correct: true, why: 'Pods ohne Angabe nutzen ihn.' },
        { text: 'Den SA eines laufenden Pods ändert man per `kubectl edit pod`.', correct: false, why: 'Das Feld ist unveränderlich – Pod neu anlegen.' },
        { text: 'Gemountete Tokens liegen unter `/var/run/secrets/kubernetes.io/serviceaccount`.', correct: true, why: 'Dort auch `ca.crt` und `namespace`.' },
        { text: 'Mit `automountServiceAccountToken: false` bekommt der Pod kein Token.', correct: true, why: 'Gut für Pods ohne API-Zugriff.' },
        { text: 'Ein neuer SA hat bereits Leserechte auf alle Pods.', correct: false, why: 'Rechte kommen nur über RBAC.' },
      ],
      hint: 'Namespace, Mount-Pfad, Unveränderlichkeit, RBAC.',
      explain: 'SA = Identität; RBAC = Rechte; Token = Nachweis.',
    },
    {
      id: 'm135-q3', kind: 'fill', concepts: ['sa.rbac', 'sa.token', 'sa.use', 'sa.create'],
      prompt: 'Ergänze.',
      template: 'kubectl create rolebinding b --role=r --{0}=default:ci-bot\nkubectl create {1} ci-bot\nspec:\n  {2}: ci-bot',
      blanks: [
        { options: ['serviceaccount', 'user', 'group'], correct: 0, why: '`--serviceaccount=NAMESPACE:NAME`.' },
        { options: ['secret', 'token', 'sa'], correct: 1, why: '`kubectl create token NAME` gibt ein befristetes Token aus.' },
        { options: ['serviceAccountName', 'saName', 'account'], correct: 0, why: 'Das Feld im Pod-Spec.' },
      ],
      hint: 'Die drei Orte: Binding, Token, Pod-Spec.',
      explain: 'Binding, Token und Pod-Spec bilden die Kette von Identität zu Rechten.',
    },
  ],
  reward: { xp: 540, credits: 170, item: 'Token-Schlüssel', lore: 'Du stellst Identitäten für Maschinen aus – kurzlebig, eng begrenzt, ohne Dauerschlüssel im Umlauf.' },
  summary: [
    '**ServiceAccount** = Identität für Prozesse, namespaced; Rechte nur über RBAC (`--serviceaccount=NS:NAME`).',
    'Jeder Namespace hat `default`; eigene SAs je Anwendung, nie Rechte an `default`.',
    'Seit **1.24** keine automatischen Token-Secrets; Token per `kubectl create token` (befristet) oder manuelles Secret `kubernetes.io/service-account-token` (läuft nie ab).',
    'Im Pod: `serviceAccountName`, Token als projected Volume, `automountServiceAccountToken: false` wenn unnötig; SA eines laufenden Pods nicht änderbar.',
    'Quellkorrekturen: `curl -insecure` → `-k`/`--cacert`; veraltetes Secret-Verhalten; `serviceAccount` → `serviceAccountName`; Boolean statt String.',
  ],
}
