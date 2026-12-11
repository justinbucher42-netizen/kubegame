import type { Mission } from '../../core/types'
import { NODES } from './shared'

const CR = 'apiVersion: rbac.authorization.k8s.io/v1\nkind: ClusterRole\nmetadata:\n  name: cluster-administrator\nrules:\n- apiGroups: [""]\n  resources: ["nodes"]\n  verbs: ["list", "get", "create", "delete"]\n'
const CRB = 'apiVersion: rbac.authorization.k8s.io/v1\nkind: ClusterRoleBinding\nmetadata:\n  name: cluster-admin-role-binding\nsubjects:\n- kind: User\n  name: cluster-admin\n  apiGroup: rbac.authorization.k8s.io\nroleRef:\n  kind: ClusterRole\n  name: cluster-administrator\n  apiGroup: rbac.authorization.k8s.io\n'
const WRONG = 'apiVersion: rbac.authorization.k8s.io/v1\nkind: Role\nmetadata:\n  name: node-reader\n  namespace: default\nrules:\n- apiGroups: [""]\n  resources: ["nodes"]\n  verbs: ["get", "list"]\n---\napiVersion: rbac.authorization.k8s.io/v1\nkind: RoleBinding\nmetadata:\n  name: node-reader-binding\n  namespace: default\nsubjects:\n- kind: User\n  name: ops\n  apiGroup: rbac.authorization.k8s.io\nroleRef:\n  kind: Role\n  name: node-reader\n  apiGroup: rbac.authorization.k8s.io\n'

export const m134: Mission = {
  id: 'm-13-4', zoneId: 'z13', order: 4, title: 'ClusterRoles und ClusterRoleBindings', sourceId: '6.12', difficulty: 3, minutes: 50,
  alert: 'ZUGRIFFS-ZITADELLE · Manche Dinge gehören keinem Namespace: Nodes, Volumes, Zertifikatsanfragen. Wer sie verwalten soll, braucht Rechte, die über jeden Namespace hinausreichen.',
  briefing: 'Ressourcen sind **namespaced** (Pods, Deployments, Roles) oder **clusterweit** (Nodes, PersistentVolumes, Namespaces, CertificateSigningRequests, ClusterRoles). Für Letztere gibt es **ClusterRole** und **ClusterRoleBinding**. Außerdem lassen sich ClusterRoles für **namespaced** Ressourcen nutzen: mit RoleBinding im Namespace, mit ClusterRoleBinding in **allen** Namespaces.',
  concepts: [
    { id: 'cr.scope', title: 'namespaced oder clusterweit?', skill: 'security', summary: '`kubectl api-resources --namespaced=true|false` listet es. **Clusterweit**: nodes, persistentvolumes, namespaces, certificatesigningrequests, clusterroles, clusterrolebindings, storageclasses. Sie liegen in keinem Namespace; Rechte darauf gibt nur eine **ClusterRole** über ein **ClusterRoleBinding**.' },
    { id: 'cr.role', title: 'ClusterRole', skill: 'security', summary: 'Wie eine Role, aber ohne Namespace: `kind: ClusterRole`, dieselben `rules`. Kann Regeln für **clusterweite** und für **namespaced** Ressourcen enthalten. Kubernetes legt beim Aufbau Standard-ClusterRoles an (`cluster-admin`, `admin`, `edit`, `view`, `system:*`).' },
    { id: 'cr.binding', title: 'ClusterRoleBinding', skill: 'security', summary: '`kind: ClusterRoleBinding`: verknüpft Subjekte mit einer **ClusterRole** – `roleRef.kind` darf hier **nur** `ClusterRole` sein. Wirkt **überall**: für clusterweite Ressourcen und für namespaced Ressourcen in **allen** Namespaces.' },
    { id: 'cr.cross', title: 'ClusterRole + RoleBinding', skill: 'security', summary: 'Ein **RoleBinding** darf auf eine **ClusterRole** zeigen (`roleRef.kind: ClusterRole`): Die Regeln gelten dann **nur im Namespace des Bindings** – ideal für Wiederverwendung („pod-reader“ einmal definieren, in jedem Namespace binden). Clusterweite Ressourcen (Nodes) bleiben dabei unerreichbar.' },
    { id: 'cr.default', title: 'Standard-Rollen', skill: 'security', summary: '`cluster-admin` (alles), `admin` (alles in einem Namespace, mit RoleBinding), `edit` (lesen/schreiben, kein RBAC), `view` (nur lesen, keine Secrets). Prüfen mit `kubectl get clusterroles`. Nutze sie, bevor du Rollen neu erfindest.' },
  ],
  theory: [
    {
      title: 'Namespace-Welt und Cluster-Welt', level: 'basics',
      blocks: [
        { t: 'text', md: 'Eine **Role** kann nur Ressourcen *eines Namespace* freigeben. Ein Node liegt aber in keinem Namespace – eine Role für `nodes` ist wirkungslos. Dafür gibt es **ClusterRole** und **ClusterRoleBinding**.' },
        { t: 'code', lang: 'yaml', code: '# cluster-admin-role.yaml\napiVersion: rbac.authorization.k8s.io/v1\nkind: ClusterRole\nmetadata:\n  name: cluster-administrator\nrules:\n- apiGroups: [""]\n  resources: ["nodes"]\n  verbs: ["list", "get", "create", "delete"]\n---\n# cluster-admin-role-binding.yaml\napiVersion: rbac.authorization.k8s.io/v1\nkind: ClusterRoleBinding\nmetadata:\n  name: cluster-admin-role-binding\nsubjects:\n- kind: User\n  name: cluster-admin\n  apiGroup: rbac.authorization.k8s.io\nroleRef:\n  kind: ClusterRole\n  name: cluster-administrator\n  apiGroup: rbac.authorization.k8s.io' },
        { t: 'diagram', id: 'rbac-scope', caption: 'Vier Kombinationen: Der Simulator fragt für `ann` Pods in dev/default, ein Delete und Nodes ab.' },
      ],
    },
    {
      title: 'Welche Kombination wirkt wo?', level: 'advanced',
      blocks: [
        { t: 'compare', head: ['Rolle', 'Bindung', 'Wirkung'], rows: [
          ['Role', 'RoleBinding', 'nur im Namespace; keine clusterweiten Ressourcen'],
          ['ClusterRole', 'RoleBinding', '**nur im Namespace des Bindings** (wiederverwendbare Rolle)'],
          ['ClusterRole', 'ClusterRoleBinding', 'in **allen** Namespaces und für clusterweite Ressourcen'],
          ['Role', 'ClusterRoleBinding', 'nicht erlaubt (`roleRef.kind` muss `ClusterRole` sein)'],
        ] },
        { t: 'callout', kind: 'source', title: 'Fehler und Lücken in der Quelle', md: '(1) Die Quelle beschreibt nur ClusterRole + ClusterRoleBinding; die **Kombination ClusterRole + RoleBinding** (häufig genutzt, begrenzt auf einen Namespace) fehlt. (2) „Die Rechte gelten für alle Namespaces“ stimmt nur für das **ClusterRoleBinding** – mit einem RoleBinding gilt eine ClusterRole nur im Namespace des Bindings. (3) Der Benutzername im Beispiel (`cluster-admin`) ist **gleichlautend mit der Standard-ClusterRole** `cluster-admin`, aber nicht dasselbe: Hier ist es ein *Benutzer*, dort eine *Rolle*. (4) Die Quelle nennt `kubectl create -f` ohne Hinweis, dass bei einer ClusterRole **kein** `-n` nötig ist (sie hat keinen Namespace). (5) Der Abschnitt „default cluster roles“ ist ohne Beispiel – `kubectl get clusterroles` und `describe` zeigen sie.' },
      ],
    },
    {
      title: 'Praxis und Vorsicht', level: 'production',
      blocks: [
        { t: 'code', lang: 'bash', code: 'kubectl api-resources --namespaced=false      # clusterweit\nkubectl get clusterroles                        # Standardrollen\nkubectl create clusterrole pod-reader --verb=get,list --resource=pods\nkubectl create rolebinding ann-reader --clusterrole=pod-reader --user=ann -n dev   # nur dev\nkubectl create clusterrolebinding bob-reader --clusterrole=pod-reader --user=bob     # überall' },
        { t: 'callout', kind: 'pitfall', title: 'cluster-admin ist alles', md: 'Ein ClusterRoleBinding auf `cluster-admin` ist Vollzugriff auf den gesamten Cluster. Prüfe regelmäßig `kubectl get clusterrolebindings -o wide` und verwende lieber `admin`/`edit`/`view` mit **RoleBindings** in einzelnen Namespaces.' },
        { t: 'callout', kind: 'best', title: 'ClusterRole einmal, RoleBinding oft', md: 'Definiere wiederverwendbare Rollen (pod-reader, deployer) als **ClusterRole** und binde sie pro Namespace mit RoleBinding: ein Ort für die Regeln, feine Begrenzung bei der Vergabe.' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm134-c1', kind: 'classify', concepts: ['cr.scope'],
      prompt: 'Ist die Ressource **namespaced** oder **clusterweit**?',
      categories: ['namespaced', 'clusterweit'],
      items: [
        { text: 'pods', cat: 0, why: 'Liegt in einem Namespace.' }, { text: 'deployments', cat: 0, why: 'Liegt in einem Namespace.' }, { text: 'roles (Role)', cat: 0, why: 'Rollen sind namespaced.' },
        { text: 'nodes', cat: 1, why: 'Ein Node gehört keinem Namespace.' }, { text: 'persistentvolumes', cat: 1, why: 'PVs sind clusterweit (PVCs namespaced).' },
        { text: 'namespaces', cat: 1, why: 'Namespaces liegen in keinem Namespace.' }, { text: 'certificatesigningrequests', cat: 1, why: 'CSRs sind clusterweit.' }, { text: 'clusterroles (ClusterRole)', cat: 1, why: 'Clusterweit.' },
      ],
      hint: '`kubectl api-resources --namespaced=false`.',
      explain: 'Ob eine Ressource namespaced ist, entscheidet, welche RBAC-Objekte Rechte darauf vergeben können.',
    },
    {
      id: 'm134-c2', kind: 'lab', concepts: ['cr.role', 'cr.binding', 'cr.scope'],
      prompt: '**Das Beispiel der Quelle.** Lege `cluster-admin-role.yaml` und `cluster-admin-role-binding.yaml` an. Der Benutzer `cluster-admin` soll Nodes auflisten (list, get), anlegen und löschen dürfen. Prüfe `kubectl auth can-i list nodes --as cluster-admin` (yes) und `… list pods --as cluster-admin` (no – nichts anderes erlaubt).',
      seed: { nodes: NODES, files: { 'cluster-admin-role.yaml': { text: CR, kind: 'Object' }, 'cluster-admin-role-binding.yaml': { text: CRB, kind: 'Object' } } },
      goals: [
        { text: 'ClusterRole `cluster-administrator` angelegt', goal: { t: 'rbacobj', kind: 'role', name: 'cluster-administrator', cluster: true } },
        { text: 'ClusterRoleBinding angelegt', goal: { t: 'rbacobj', kind: 'binding', name: 'cluster-admin-role-binding', cluster: true } },
        { text: '`cluster-admin` darf Nodes auflisten', goal: { t: 'can', user: 'cluster-admin', verb: 'list', resource: 'nodes' } },
        { text: '`cluster-admin` darf Nodes löschen', goal: { t: 'can', user: 'cluster-admin', verb: 'delete', resource: 'nodes' } },
        { text: '…aber keine Pods lesen', goal: { t: 'can', user: 'cluster-admin', verb: 'list', resource: 'pods', ns: 'default', yes: false } },
        { text: 'Du hast geprüft', goal: { t: 'ran', re: '^kubectl auth can-i .*--as cluster-admin' } },
      ],
      solution: ['kubectl create -f cluster-admin-role.yaml', 'kubectl create -f cluster-admin-role-binding.yaml', 'kubectl auth can-i list nodes --as cluster-admin', 'kubectl auth can-i list pods --as cluster-admin'],
      hint: 'ClusterRole und ClusterRoleBinding haben keinen Namespace.',
      explain: 'Die Rolle `cluster-administrator` ist trotz ihres Namens sehr eng: nur Nodes. Der Name ist nicht das Recht – die `rules` sind es.',
    },
    {
      id: 'm134-c3', kind: 'lab', concepts: ['cr.cross', 'cr.binding', 'cr.role'],
      prompt: '**Eine Rolle, zwei Reichweiten.** Lege eine ClusterRole `pod-reader` (get, list auf pods) an. `ann` soll damit nur im Namespace `dev` lesen (RoleBinding), `bob` in **allen** Namespaces (ClusterRoleBinding). Prüfe beide mit `kubectl auth can-i list pods --as … -n …`.',
      seed: { nodes: NODES, namespaces: ['dev', 'prod'] },
      goals: [
        { text: '`ann` liest Pods in `dev`', goal: { t: 'can', user: 'ann', verb: 'list', resource: 'pods', ns: 'dev' } },
        { text: '`ann` liest Pods **nicht** in `prod`', goal: { t: 'can', user: 'ann', verb: 'list', resource: 'pods', ns: 'prod', yes: false } },
        { text: '`bob` liest Pods in `prod`', goal: { t: 'can', user: 'bob', verb: 'list', resource: 'pods', ns: 'prod' } },
        { text: '`bob` darf keine Nodes lesen', goal: { t: 'can', user: 'bob', verb: 'list', resource: 'nodes', yes: false } },
      ],
      solution: ['kubectl create clusterrole pod-reader --verb=get,list --resource=pods', 'kubectl create rolebinding ann-reader --clusterrole=pod-reader --user=ann -n dev', 'kubectl create clusterrolebinding bob-reader --clusterrole=pod-reader --user=bob', 'kubectl auth can-i list pods --as ann -n prod', 'kubectl auth can-i list pods --as bob -n prod'],
      hint: 'RoleBinding mit `--clusterrole=…` begrenzt auf den Namespace; ClusterRoleBinding gilt überall.',
      explain: 'Die ClusterRole definiert nur Regeln; die **Bindung** bestimmt die Reichweite.',
    },
    {
      id: 'm134-c4', kind: 'lab', concepts: ['cr.scope', 'cr.binding', 'cr.role'],
      prompt: '**Die Rolle, die nie wirkte.** Der Benutzer `ops` soll Nodes lesen. Jemand hat dafür eine **Role** `node-reader` + RoleBinding in `default` angelegt (`setup.yaml`) – `kubectl auth can-i list nodes --as ops` sagt aber `no`. Prüfe, warum (Nodes sind clusterweit), und lege ClusterRole `node-reader` + ClusterRoleBinding für `ops` neu an; räume die wirkungslosen Objekte auf.',
      seed: { nodes: NODES, files: { 'setup.yaml': { text: WRONG, kind: 'Object' } } },
      goals: [
        { text: 'Du hast die Ursache mit `can-i` geprüft', goal: { t: 'ran', re: '^kubectl auth can-i list nodes --as ops' } },
        { text: '`ops` darf Nodes lesen', goal: { t: 'can', user: 'ops', verb: 'list', resource: 'nodes' } },
        { text: 'Das wirkungslose RoleBinding ist entfernt', goal: { t: 'rbacobj', kind: 'binding', name: 'node-reader-binding', absent: true } },
      ],
      solution: ['kubectl apply -f setup.yaml', 'kubectl auth can-i list nodes --as ops', 'kubectl delete rolebinding node-reader-binding', 'kubectl delete role node-reader', 'kubectl create clusterrole node-reader --verb=get,list --resource=nodes', 'kubectl create clusterrolebinding node-reader-binding --clusterrole=node-reader --user=ops', 'kubectl auth can-i list nodes --as ops'],
      hint: 'Rechte auf clusterweite Ressourcen gibt nur eine ClusterRole über ein ClusterRoleBinding.',
      explain: 'Eine Role im Namespace `default` kann Nodes nicht freigeben – sie liegen in keinem Namespace. Der API-Server meldet das nicht; `can-i` zeigt es.',
    },
    {
      id: 'm134-c5', kind: 'terminal', concepts: ['cr.scope', 'cr.default'],
      prompt: 'Liste alle ClusterRoles des Clusters auf.',
      accept: ['^kubectl get clusterroles?$', '^kubectl get clusterroles? -o wide$'],
      example: 'kubectl get clusterroles',
      output: 'NAME                CREATED AT\nadmin               2026-06-01T09:00:00Z\ncluster-admin       2026-06-01T09:00:00Z\nedit                2026-06-01T09:00:00Z\nview                2026-06-01T09:00:00Z',
      near: [{ re: '^kubectl get roles', msg: 'Roles sind namespaced – ClusterRoles heißen `clusterroles`.' }],
      hint: '`kubectl get clusterroles`',
      explain: 'Die Standardrollen `cluster-admin`, `admin`, `edit`, `view` decken viele Fälle ab, bevor du eigene baust.',
    },
  ],
  quiz: [
    {
      id: 'm134-q1', kind: 'choice', concepts: ['cr.cross', 'cr.binding'],
      prompt: 'Ein RoleBinding in `dev` zeigt auf die ClusterRole `pod-reader`. Wo gilt das Recht?',
      options: [
        { text: 'Nur im Namespace `dev`.', why: '' },
        { text: 'In allen Namespaces, weil die Rolle eine ClusterRole ist.', why: 'Die Reichweite bestimmt die Bindung, nicht die Rolle.' },
        { text: 'Gar nicht: RoleBindings dürfen nicht auf ClusterRoles zeigen.', why: 'Das ist erlaubt und gängige Praxis.' },
        { text: 'Clusterweit für Nodes, aber nicht für Pods.', why: 'Mit RoleBinding sind clusterweite Ressourcen nicht erreichbar.' },
      ],
      correct: 0,
      hint: 'Wer bestimmt die Reichweite?',
      explain: 'Die Bindung entscheidet: RoleBinding = Namespace, ClusterRoleBinding = überall.',
    },
    {
      id: 'm134-q2', kind: 'diagnose', concepts: ['cr.scope', 'cr.role', 'cr.binding'],
      prompt: 'Der Storage-Admin kann keine PersistentVolumes sehen.',
      scenario: 'Für `sam` existieren eine Role `pv-reader` (persistentvolumes: get, list) und ein RoleBinding in `default`. `kubectl get pv` als sam: Forbidden.',
      needClues: 2,
      commands: [
        { label: 'kubectl auth can-i list persistentvolumes --as sam', re: '^kubectl auth can-i list persistentvolumes --as sam$', out: 'no', clue: true },
        { label: 'kubectl api-resources --namespaced=false', re: '^kubectl api-resources --namespaced=false$', out: 'nodes  persistentvolumes  namespaces  clusterroles …', clue: true },
        { label: 'kubectl get roles,rolebindings -n default', re: '^kubectl get roles,rolebindings -n default$', out: 'role/pv-reader   rolebinding/sam-pv (Role/pv-reader)', clue: true },
        { label: 'kubectl get nodes', re: '^kubectl get nodes$', out: 'alle Nodes Ready' },
      ],
      question: 'Wie behebst du es?',
      options: [
        { text: 'PersistentVolumes sind clusterweit: ClusterRole + ClusterRoleBinding statt Role + RoleBinding.', why: '' },
        { text: 'Das RoleBinding in alle Namespaces kopieren.', why: 'Auch dort bleibt die Ressource clusterweit – keine Role kann sie freigeben.' },
        { text: 'Das Verb `list` durch `*` ersetzen.', why: 'Das Verb ist nicht das Problem.' },
        { text: 'sam braucht ein neues Zertifikat.', why: 'Die Authentifizierung klappt (403, nicht 401).' },
      ],
      correct: 0,
      hint: 'Liegen PVs in einem Namespace?',
      explain: 'Clusterweite Ressourcen brauchen ClusterRole + ClusterRoleBinding.',
    },
    {
      id: 'm134-q3', kind: 'multi', concepts: ['cr.default', 'cr.role', 'cr.cross', 'cr.scope'],
      prompt: 'Welche Aussagen stimmen?',
      options: [
        { text: 'Eine ClusterRole darf Regeln für namespaced **und** clusterweite Ressourcen enthalten.', correct: true, why: 'Die Wirkung hängt von der Bindung ab.' },
        { text: 'Ein ClusterRoleBinding kann auf eine Role (namespaced) zeigen.', correct: false, why: '`roleRef.kind` muss `ClusterRole` sein.' },
        { text: '`view`, `edit`, `admin` und `cluster-admin` sind vordefinierte ClusterRoles.', correct: true, why: 'Sie werden beim Aufbau angelegt.' },
        { text: 'ClusterRoles und ClusterRoleBindings brauchen `-n NAMESPACE`.', correct: false, why: 'Sie haben keinen Namespace.' },
        { text: 'Ein ClusterRoleBinding auf `cluster-admin` ist Vollzugriff.', correct: true, why: 'Nur sparsam vergeben.' },
      ],
      hint: 'Namespace? Reichweite? Standardrollen?',
      explain: 'Bausteine: Rolle (Regeln) × Bindung (Reichweite). Prüfen mit `auth can-i`.',
    },
  ],
  reward: { xp: 520, credits: 160, item: 'Weitsicht-Siegel', lore: 'Du siehst jetzt, dass Reichweite eine Eigenschaft der Bindung ist – und dass manche Dinge nur dort erreichbar sind, wo kein Namespace mehr gilt.' },
  summary: [
    '**Namespaced**: Pods, Deployments, Roles … **Clusterweit**: Nodes, PersistentVolumes, Namespaces, CSRs, ClusterRoles (`kubectl api-resources --namespaced=false`).',
    '**ClusterRole + ClusterRoleBinding**: clusterweite Ressourcen und namespaced Ressourcen in **allen** Namespaces. **ClusterRole + RoleBinding**: nur im Namespace des Bindings.',
    '`roleRef.kind` eines ClusterRoleBindings ist immer `ClusterRole`; die Reichweite bestimmt die **Bindung**, nicht die Rolle.',
    'Standard-ClusterRoles: `cluster-admin`, `admin`, `edit`, `view` – bevorzugen, `cluster-admin` sparsam.',
    'Quellkorrekturen: fehlende Kombination ClusterRole+RoleBinding; „für alle Namespaces“ nur beim ClusterRoleBinding; Benutzer- vs. Rollenname `cluster-admin`.',
  ],
}
