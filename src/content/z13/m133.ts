import type { Mission } from '../../core/types'
import { NODES } from './shared'

const ROLE = 'apiVersion: rbac.authorization.k8s.io/v1\nkind: Role\nmetadata:\n  name: developer\nrules:\n- apiGroups: [""]\n  resources: ["pods"]\n  verbs: ["list", "get", "create", "update", "delete"]\n- apiGroups: [""]\n  resources: ["ConfigMap"]\n  verbs: ["create"]\n'
const BIND = 'apiVersion: rbac.authorization.k8s.io/v1\nkind: RoleBinding\nmetadata:\n  name: devuser-developer-binding\nsubjects:\n- kind: User\n  name: dev-user\n  apiGroup: rbac.authorization.k8s.io\nroleRef:\n  kind: Role\n  name: developer\n  apiGroup: rbac.authorization.k8s.io\n'
const BAD = 'apiVersion: rbac.authorization.k8s.io/v1beta1\nkind: Role\nmetadata:\n  name: developer\n  namespace: dev\nrules:\n- apiGroups: [""]\n  resources: ["pods"]\n  verbs: ["get", "list"]\n- apiGroups: [""]\n  resources: ["ConfigMap"]\n  verbs: ["create"]\n- apiGroups: ["apps"]\n  resources: ["pods"]\n  verbs: ["delete"]'

export const m133: Mission = {
  id: 'm-13-3', zoneId: 'z13', order: 3, title: 'RBAC: Role und RoleBinding', sourceId: '6.11', difficulty: 3, minutes: 55,
  alert: 'ZUGRIFFS-ZITADELLE · Eine Rolle ist ein Dienstausweis, eine Bindung der Name auf dem Ausweis. Beides gehört zusammen – und beides gilt nur in seinem Revier.',
  briefing: 'RBAC trennt **was erlaubt ist** (**Role**: Regeln aus Gruppe, Ressource, Verb) von **wem** (**RoleBinding**: Subjekte + Verweis auf die Rolle). Beide Objekte leben in einem **Namespace** und gelten nur dort. Mit `kubectl auth can-i` prüfst du Rechte – auch stellvertretend für andere (`--as`). Du baust Rollen per YAML und imperativ, schränkst sie auf einzelne Objekte ein und findest stille Tippfehler.',
  concepts: [
    { id: 'rb.role', title: 'Role: Regeln', skill: 'security', summary: 'Eine **Role** (namespaced) enthält `rules`: je `apiGroups`, `resources`, `verbs`, optional `resourceNames`. Regeln sind **rein additiv** – es gibt keine Verbote; was nicht erlaubt ist, ist verboten (Standard: deny).' },
    { id: 'rb.binding', title: 'RoleBinding: Wem?', skill: 'security', summary: 'Ein **RoleBinding** verknüpft `subjects` (`User`, `Group`, `ServiceAccount`) mit einer `roleRef` (`kind: Role`, `name`, `apiGroup: rbac.authorization.k8s.io`). Die `roleRef` ist **unveränderlich** (löschen und neu anlegen). Es gilt nur im Namespace des Bindings.' },
    { id: 'rb.verbs', title: 'Verben und Ressourcen richtig schreiben', skill: 'security', summary: '`resources` verwenden die **kleingeschriebene Pluralform** (`pods`, `configmaps`, `deployments`), Unterressourcen mit Schrägstrich (`pods/log`, `pods/exec`). Der API-Server prüft **nicht**, ob der Name existiert: `["ConfigMap"]` ist gültig – und wirkungslos. Jeder Tippfehler ist ein stilles „Nein“.' },
    { id: 'rb.names', title: 'resourceNames', skill: 'security', summary: '`resourceNames: ["blue","orange"]` beschränkt eine Regel auf **einzelne benannte Objekte**. Gilt für get/update/delete einzelner Objekte; `list`/`create` lassen sich so **nicht** einschränken (bei `create` ist der Name noch unbekannt).' },
    { id: 'rb.check', title: 'Rechte prüfen: auth can-i', skill: 'security', summary: '`kubectl auth can-i create deployments` (für dich), `… --as dev-user -n test` (Impersonation, braucht Admin), `kubectl auth can-i --list` (alle Regeln). Antwort: `yes` oder `no`. **Nicht** `kubectl can-i` – der Befehl heißt `kubectl auth can-i`.' },
  ],
  theory: [
    {
      title: 'Rolle und Bindung', level: 'basics',
      blocks: [
        { t: 'code', lang: 'yaml', code: '# developer-role.yaml\napiVersion: rbac.authorization.k8s.io/v1\nkind: Role\nmetadata:\n  name: developer\n  namespace: dev\nrules:\n- apiGroups: [""]               # Core\n  resources: ["pods"]\n  verbs: ["list", "get", "create", "update", "delete"]\n- apiGroups: [""]\n  resources: ["configmaps"]     # kleingeschrieben, Plural!\n  verbs: ["create"]\n---\n# devuser-developer-binding.yaml\napiVersion: rbac.authorization.k8s.io/v1\nkind: RoleBinding\nmetadata:\n  name: devuser-developer-binding\n  namespace: dev\nsubjects:\n- kind: User\n  name: dev-user\n  apiGroup: rbac.authorization.k8s.io\nroleRef:\n  kind: Role\n  name: developer\n  apiGroup: rbac.authorization.k8s.io' },
        { t: 'steps', title: 'Ablauf', steps: [
          { title: '1 · Rolle', md: '`kubectl create -f developer-role.yaml` (oder imperativ: `kubectl create role developer --verb=list,get,create --resource=pods -n dev`).' },
          { title: '2 · Bindung', md: '`kubectl create -f devuser-developer-binding.yaml` (imperativ: `kubectl create rolebinding … --role=developer --user=dev-user`).' },
          { title: '3 · Ansehen', md: '`kubectl get roles`, `kubectl get rolebindings`, `kubectl describe role developer`, `kubectl describe rolebinding devuser-developer-binding`.' },
          { title: '4 · Prüfen', md: '`kubectl auth can-i create pods --as dev-user -n dev` → `yes`; `… delete deployments --as dev-user` → `no`.' },
        ] },
        { t: 'callout', kind: 'why', title: 'Warum additiv?', md: 'Es gibt **keine Verbotsregeln**. Mehrere Bindungen eines Benutzers **addieren** sich; fehlt ein Recht überall, ist es verboten. Das macht Prüfen einfach: Die Summe der Regeln aller passenden Bindungen ist das Recht.' },
      ],
    },
    {
      title: 'Prüfen und einschränken', level: 'advanced',
      blocks: [
        { t: 'diagram', id: 'rbac-scope', caption: 'Wo gilt welche Kombination? Der Simulator legt die Objekte an und fragt mit `auth can-i --as ann` ab.' },
        { t: 'code', lang: 'bash', code: 'kubectl auth can-i create deployments                      # ich selbst\nkubectl auth can-i create deployments --as dev-user       # als dev-user\nkubectl auth can-i create pods --as dev-user --namespace test\nkubectl auth can-i get pods/blue --as dana                # einzelnes Objekt (resourceNames)\nkubectl auth can-i --list --as dev-user -n dev            # alle Regeln' },
        { t: 'code', lang: 'yaml', code: '- apiGroups: [""]\n  resources: ["pods"]\n  verbs: ["get", "update"]\n  resourceNames: ["blue", "orange"]    # nur diese beiden Pods' },
        { t: 'callout', kind: 'source', title: 'Fehler und Lücken in der Quelle', md: '(1) Die Quelle schreibt `resources: ["ConfigMap"]` – RBAC-Ressourcen sind **kleingeschrieben und Plural** (`configmaps`); mit `ConfigMap` ist die Regel **wirkungslos**, ohne Fehlermeldung. (2) `kubectl can-i create pods --as dev-user --namespace test` lässt **`auth`** aus: richtig `kubectl auth can-i …`. (3) Die Beispiel-YAMLs haben **keinen Namespace** – die Objekte landen im Namespace des aktuellen Kontexts (meist `default`); Rolle und Bindung müssen im **selben** Namespace liegen. (4) `kubectl create -f` schlägt fehl, wenn das Objekt schon existiert – zum Aktualisieren `kubectl apply -f`. (5) Die Quelle erwähnt nicht, dass `roleRef` unveränderlich ist.' },
      ],
    },
    {
      title: 'Typische Fallen', level: 'production',
      blocks: [
        { t: 'callout', kind: 'pitfall', title: 'Stille Fehler', md: '**Tippfehler in `resources`/`apiGroups`/`verbs`** werden nicht gemeldet – immer mit `auth can-i` gegenprüfen. **Falscher Namespace** (Rolle in `dev`, Binding in `default`): Binding verweist auf eine Rolle, die es dort nicht gibt – wirkungslos. **`resourceNames` mit `list`/`create`** schränkt nichts ein (nur get/update/delete einzelner Objekte).' },
        { t: 'callout', kind: 'best', title: 'Prinzip der minimalen Rechte', md: 'Gib genau die nötigen Verben auf genau die nötigen Ressourcen im genauen Namespace. Bevorzuge Gruppen (`Group`) statt Einzelbenutzern; prüfe nach jeder Änderung mit `auth can-i --as`. Vermeide `*` und Rechte auf `secrets`, `pods/exec`, `serviceaccounts/token`, `escalate`, `bind` und `impersonate` – sie erlauben Rechteausweitung.' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm133-c1', kind: 'classify', concepts: ['rb.role', 'rb.binding'],
      prompt: 'Gehört das in die **Role** oder in das **RoleBinding**?',
      categories: ['Role', 'RoleBinding'],
      items: [
        { text: 'apiGroups, resources, verbs', cat: 0, why: 'Die Regeln: was erlaubt ist.' },
        { text: 'subjects (User, Group, ServiceAccount)', cat: 1, why: 'Wem die Rolle gilt.' },
        { text: 'roleRef mit kind, name, apiGroup', cat: 1, why: 'Verweis auf die Rolle.' },
        { text: 'resourceNames', cat: 0, why: 'Einschränkung einer Regel.' },
        { text: 'Der Benutzer dev-user', cat: 1, why: 'Er steht als Subjekt in der Bindung.' },
        { text: 'Das Verb delete', cat: 0, why: 'Teil einer Regel.' },
      ],
      hint: 'Was erlaubt = Rolle; wem = Bindung.',
      explain: 'Rollen beschreiben Rechte, Bindungen verteilen sie.',
    },
    {
      id: 'm133-c2', kind: 'lab', concepts: ['rb.role', 'rb.binding', 'rb.verbs', 'rb.check'],
      prompt: '**Das Beispiel der Quelle.** Lege `developer-role.yaml` und `devuser-developer-binding.yaml` mit `kubectl create -f` an. Prüfe mit `kubectl auth can-i … --as dev-user`: Pods anlegen (yes), ConfigMaps anlegen (no?!). Finde mit `kubectl describe role developer` den stillen Fehler, korrigiere die Datei per `sed -i` und aktualisiere mit `kubectl apply -f developer-role.yaml`, bis ConfigMaps gehen.',
      seed: { nodes: NODES, files: { 'developer-role.yaml': { text: ROLE, kind: 'Object' }, 'devuser-developer-binding.yaml': { text: BIND, kind: 'Object' } } },
      goals: [
        { text: 'Rolle und Bindung angelegt', goal: { t: 'ran', re: '^kubectl (create|apply) -f devuser-developer-binding\\.yaml' } },
        { text: 'Du hast das Recht geprüft', goal: { t: 'ran', re: '^kubectl auth can-i .*--as dev-user' } },
        { text: '`dev-user` darf Pods anlegen', goal: { t: 'can', user: 'dev-user', verb: 'create', resource: 'pods', ns: 'default' } },
        { text: '`dev-user` darf ConfigMaps anlegen', goal: { t: 'can', user: 'dev-user', verb: 'create', resource: 'configmaps', ns: 'default' } },
        { text: '`dev-user` darf keine Deployments löschen', goal: { t: 'can', user: 'dev-user', verb: 'delete', resource: 'deployments', group: 'apps', ns: 'default', yes: false } },
      ],
      solution: ['kubectl create -f developer-role.yaml', 'kubectl create -f devuser-developer-binding.yaml', 'kubectl auth can-i create pods --as dev-user', 'kubectl auth can-i create configmaps --as dev-user', 'kubectl describe role developer', "sed -i 's/ConfigMap/configmaps/' developer-role.yaml", 'kubectl apply -f developer-role.yaml', 'kubectl auth can-i create configmaps --as dev-user'],
      hint: 'Wie schreibt RBAC Ressourcen? Kleingeschrieben und im Plural. Eine Rolle aktualisierst du mit `apply`.',
      explain: 'Der Fehler der Quelle ist tückisch: kein Fehler beim Anlegen, nur ein stilles „no“. `describe` und `can-i` decken ihn auf.',
    },
    {
      id: 'm133-c3', kind: 'lab', concepts: ['rb.names', 'rb.verbs'],
      prompt: '**Nur diese zwei Pods.** `dana` soll die Pods `blue` und `orange` lesen und ändern dürfen – sonst nichts. Lege imperativ eine Rolle `blue-orange` (Verben get, update; Ressource pods; `--resource-name=blue,orange`) und ein RoleBinding für `dana` an. Prüfe `kubectl auth can-i get pods/blue --as dana` (yes) und `… pods/green` (no).',
      seed: { nodes: NODES },
      goals: [
        { text: '`dana` darf Pod `blue` lesen', goal: { t: 'can', user: 'dana', verb: 'get', resource: 'pods', name: 'blue', ns: 'default' } },
        { text: '`dana` darf Pod `orange` ändern', goal: { t: 'can', user: 'dana', verb: 'update', resource: 'pods', name: 'orange', ns: 'default' } },
        { text: '`dana` darf Pod `green` nicht lesen', goal: { t: 'can', user: 'dana', verb: 'get', resource: 'pods', name: 'green', ns: 'default', yes: false } },
        { text: '`dana` darf keine Pods löschen', goal: { t: 'can', user: 'dana', verb: 'delete', resource: 'pods', name: 'blue', ns: 'default', yes: false } },
      ],
      solution: ['kubectl create role blue-orange --verb=get,update --resource=pods --resource-name=blue,orange', 'kubectl create rolebinding dana-blue-orange --role=blue-orange --user=dana', 'kubectl auth can-i get pods/blue --as dana', 'kubectl auth can-i get pods/green --as dana'],
      hint: '`kubectl create role NAME --verb=… --resource=pods --resource-name=blue,orange`',
      explain: '`resourceNames` wirkt für Zugriffe auf einzelne Objekte (get/update/delete). Für `list` und `create` wäre die Einschränkung wirkungslos.',
    },
    {
      id: 'm133-c4', kind: 'lab', concepts: ['rb.binding', 'rb.check', 'rb.role'],
      prompt: '**Falscher Namespace.** `lena` soll im Namespace `dev` Pods lesen. Jemand hat Rolle `reader` (Pods get/list) in `dev` und das RoleBinding `lena-reader` versehentlich in `test` angelegt (`kubectl get rolebindings -A` zeigt es). Lösche die Bindung dort und lege sie in `dev` neu an – dann darf `lena` in `dev` lesen, in `test` nicht.',
      seed: { nodes: NODES, namespaces: ['dev', 'test'], files: { 'setup.yaml': { text: 'apiVersion: rbac.authorization.k8s.io/v1\nkind: Role\nmetadata:\n  name: reader\n  namespace: dev\nrules:\n- apiGroups: [""]\n  resources: ["pods"]\n  verbs: ["get", "list"]\n---\napiVersion: rbac.authorization.k8s.io/v1\nkind: RoleBinding\nmetadata:\n  name: lena-reader\n  namespace: test\nsubjects:\n- kind: User\n  name: lena\n  apiGroup: rbac.authorization.k8s.io\nroleRef:\n  kind: Role\n  name: reader\n  apiGroup: rbac.authorization.k8s.io\n', kind: 'Object' } } },
      goals: [
        { text: 'Du hast die Bindungen aller Namespaces angesehen', goal: { t: 'ran', re: '^kubectl get rolebindings? (-A|--all-namespaces)' } },
        { text: '`lena` darf in `dev` Pods lesen', goal: { t: 'can', user: 'lena', verb: 'list', resource: 'pods', ns: 'dev' } },
        { text: '`lena` darf in `test` nichts lesen', goal: { t: 'can', user: 'lena', verb: 'list', resource: 'pods', ns: 'test', yes: false } },
      ],
      solution: ['kubectl apply -f setup.yaml', 'kubectl get rolebindings -A', 'kubectl auth can-i list pods --as lena -n dev', 'kubectl delete rolebinding lena-reader -n test', 'kubectl create rolebinding lena-reader --role=reader --user=lena -n dev', 'kubectl auth can-i list pods --as lena -n dev'],
      hint: 'Ein RoleBinding verweist nur auf Rollen **im eigenen Namespace**. Eine Bindung in `test` findet `reader` aus `dev` nicht.',
      explain: 'Rolle und Bindung müssen im selben Namespace liegen – sonst bleibt die Bindung wirkungslos, ohne dass ein Fehler erscheint.',
    },
    {
      id: 'm133-c5', kind: 'yaml', concepts: ['rb.role', 'rb.verbs'],
      prompt: 'Finde die **drei** Fehler dieser Rolle (angelehnt an die Quelle).',
      code: BAD,
      bugs: [
        { line: 1, why: '`rbac.authorization.k8s.io/v1beta1` wurde mit Kubernetes 1.22 entfernt – `rbac.authorization.k8s.io/v1`.', fixes: ['apiVersion: rbac.authorization.k8s.io/v1beta1', 'apiVersion: rbac.authorization.k8s.io/v1', 'apiVersion: rbac/v1'], fix: 1 },
        { line: 11, why: '`ConfigMap` ist die Kind-Schreibweise – RBAC erwartet `configmaps` (klein, Plural); sonst wirkungslos.', fixes: ['  resources: ["ConfigMap"]', '  resources: ["configmaps"]', '  resources: ["config-maps"]'], fix: 1 },
        { line: 13, why: '`pods` gehören zur Core-Gruppe `""`, nicht zu `apps` – die Regel trifft nichts.', fixes: ['- apiGroups: ["apps"]', '- apiGroups: [""]', '- apiGroups: ["*"]'], fix: 1 },
      ],
      hint: 'API-Version, Schreibweise der Ressource, Gruppe der Ressource.',
      explain: 'Alle drei sind „stille“ Fehler: Der API-Server nimmt die Rolle an (bis auf `v1beta1`) – `auth can-i` zeigt, dass sie nichts bewirkt.',
    },
    {
      id: 'm133-c6', kind: 'fill', concepts: ['rb.binding', 'rb.check'],
      prompt: 'Ergänze Bindung und Prüfung.',
      template: 'roleRef:\n  kind: {0}\n  name: developer\n  apiGroup: {1}\n\nkubectl {2} can-i create pods --as dev-user -n test',
      blanks: [
        { options: ['Role', 'ClusterRole', 'RoleBinding', 'Subject'], correct: 0, why: 'Die `roleRef` verweist hier auf eine Role.' },
        { options: ['rbac.authorization.k8s.io', 'v1', 'apps', 'core'], correct: 0, why: 'Die API-Gruppe der RBAC-Objekte.' },
        { options: ['auth', 'rbac', 'check', 'get'], correct: 0, why: '`kubectl auth can-i …` – ohne `auth` gibt es den Befehl nicht.' },
      ],
      hint: 'Der Prüfbefehl hat zwei Wörter vor `can-i`? Nein – eins.',
      explain: 'Die `roleRef` ist unveränderlich; geprüft wird mit `kubectl auth can-i`.',
    },
  ],
  quiz: [
    {
      id: 'm133-q1', kind: 'diagnose', concepts: ['rb.binding', 'rb.role', 'rb.check'],
      prompt: 'Die Entwicklerin bekommt in `staging` einen 403, in `dev` funktioniert alles.',
      scenario: '`kim` darf laut Team in `dev` und `staging` Pods lesen. Du hast ein RoleBinding in `dev` angelegt, das auf die Rolle `pod-reader` (ebenfalls in `dev`) zeigt. In `staging` bekommt `kim` `Forbidden`.',
      needClues: 2,
      commands: [
        { label: 'kubectl auth can-i list pods --as kim -n dev', re: '^kubectl auth can-i list pods --as kim -n dev$', out: 'yes', clue: true },
        { label: 'kubectl auth can-i list pods --as kim -n staging', re: '^kubectl auth can-i list pods --as kim -n staging$', out: 'no', clue: true },
        { label: 'kubectl get rolebindings -A', re: '^kubectl get rolebindings -A$', out: 'NAMESPACE   NAME       ROLE            AGE\ndev         kim-read   Role/pod-reader 3d\n(keine Bindung in staging)', clue: true },
        { label: 'kubectl get nodes', re: '^kubectl get nodes$', out: 'alle Nodes Ready' },
      ],
      question: 'Was ist richtig?',
      options: [
        { text: 'Ein RoleBinding gilt nur im eigenen Namespace: In `staging` braucht `kim` ebenfalls Rolle und Bindung (oder eine ClusterRole mit RoleBinding je Namespace).', why: '' },
        { text: 'Der API-Server muss neu gestartet werden, damit das Recht auch in `staging` gilt.', why: 'RBAC wirkt sofort und ohne Neustart.' },
        { text: 'Das Recht `list` muss durch `*` ersetzt werden.', why: 'Das Verb ist nicht das Problem, sondern der Namespace.' },
        { text: '`kim` braucht ein neues Zertifikat.', why: 'Authentifizierung klappt (`yes` in dev).' },
      ],
      correct: 0,
      hint: 'In welchem Namespace liegt das Binding?',
      explain: 'Rollen und Bindungen sind namespaced. Für mehrere Namespaces: je Namespace eine Bindung (am besten an eine ClusterRole – nächste Mission).',
    },
    {
      id: 'm133-q2', kind: 'choice', concepts: ['rb.role', 'rb.names'],
      prompt: 'Wie verbietest du `dev-user` das Löschen von Pods, nachdem eine Rolle `delete` auf Pods erlaubt?',
      options: [
        { text: '`delete` aus den Verben der Rolle entfernen – RBAC kennt keine Verbotsregeln, nur Erlaubnisse.', why: '' },
        { text: 'Ein zweites Binding mit `effect: Deny` anlegen.', why: 'Es gibt kein Deny in RBAC.' },
        { text: 'In der Rolle `denyVerbs: ["delete"]` ergänzen.', why: 'Dieses Feld existiert nicht.' },
        { text: 'Den Benutzer aus der Gruppe `system:authenticated` entfernen.', why: 'Das ändert die Authentifizierung, nicht die Rolle.' },
      ],
      correct: 0,
      hint: 'RBAC ist additiv.',
      explain: 'Rechte fallen weg, indem man die erlaubenden Regeln oder Bindungen entfernt. Mehrere Bindungen addieren sich – auch eine zweite könnte `delete` erlauben.',
    },
    {
      id: 'm133-q3', kind: 'multi', concepts: ['rb.verbs', 'rb.names', 'rb.check', 'rb.binding'],
      prompt: 'Welche Aussagen stimmen?',
      options: [
        { text: '`resources: ["Pods"]` (großgeschrieben) ist gültig, trifft aber nichts.', correct: true, why: 'Der API-Server prüft den Namen nicht.' },
        { text: '`kubectl auth can-i … --as USER` zeigt das Ergebnis der Autorisierung für diesen Benutzer.', correct: true, why: 'Impersonation durch den Admin.' },
        { text: 'Die `roleRef` eines RoleBindings lässt sich per `apply` auf eine andere Rolle ändern.', correct: false, why: 'Sie ist unveränderlich: löschen und neu anlegen.' },
        { text: '`resourceNames` schränkt auch `create` auf einen Namen ein.', correct: false, why: 'Beim Anlegen ist der Name noch unbekannt – die Einschränkung wirkt nicht.' },
        { text: 'Mehrere Bindungen eines Benutzers addieren sich.', correct: true, why: 'Es gibt keine Verbote.' },
      ],
      hint: 'Additiv, unveränderlich, stille Fehler.',
      explain: 'Wer RBAC pflegt, prüft nach jeder Änderung mit `auth can-i` – der API-Server wird dir Tippfehler nicht melden.',
    },
  ],
  reward: { xp: 540, credits: 170, item: 'Dienstausweis', lore: 'Ein Ausweis ohne Namen öffnet keine Tür, und ein Name ohne Ausweis ebenso wenig. Du hast beides zusammengebracht – und weißt, wie man prüft, dass es wirkt.' },
  summary: [
    '**Role**: Regeln (`apiGroups`, `resources`, `verbs`, `resourceNames`); **RoleBinding**: `subjects` + `roleRef` – beide **namespaced**, gelten nur im eigenen Namespace.',
    'RBAC ist **additiv** (kein Deny); `roleRef` ist unveränderlich; `resources` klein und im Plural – Tippfehler bleiben **still wirkungslos**.',
    '`resourceNames` wirkt für get/update/delete einzelner Objekte, nicht für list/create.',
    'Prüfen: `kubectl auth can-i VERB RESSOURCE [--as USER] [-n NS]`, `--list`. Anzeigen: `get`/`describe` role, rolebinding.',
    'Quellkorrekturen: `ConfigMap` → `configmaps`, `kubectl can-i` → `kubectl auth can-i`, fehlender Namespace, `create -f` vs `apply -f`.',
  ],
}
