import type { Boss } from '../../core/types'
import { tokenSeed, ADD_FLAG, RESTART, NODES } from './shared'

const BADROLE = 'apiVersion: rbac.authorization.k8s.io/v1\nkind: Role\nmetadata:\n  name: deploy-reader\n  namespace: prod\nrules:\n- apiGroups: [""]\n  resources: ["Deployments"]\n  verbs: ["get", "list"]\n- apiGroups: ["apps"]\n  resources: ["pods"]\n  verbs: ["get"]\n'

export const boss13: Boss = {
  zoneId: 'z13',
  name: 'TORHÜTER HEIMDALL',
  tagline: 'Wer klopft, wird erkannt. Wer erkannt ist, wird noch lange nicht eingelassen.',
  intro: 'Vor der Zugriffs-Zitadelle steht **Heimdall**, der Torhüter. Er fragt in jeder Phase dasselbe: **Wer bist du? Was willst du? Wo? Darfst du das?** Du schließt ein offenes Tor, vergibst Rechte in der richtigen Reichweite, findest eine Rolle, die nichts bewirkt, und gibst einem Roboter einen kurzlebigen Schlüssel.',
  stages: [
    {
      title: 'Phase 1 · Das offene Tor',
      story: 'Der API-Server hat keinen Autorisierungsmodus – jeder authentifizierte Benutzer darf alles. Heimdall will sehen, dass du es nicht nur schließt, sondern danach gezielt wieder öffnest.',
      task: {
        id: 'b13-s1', kind: 'lab', bossOnly: true, concepts: ['az.modes', 'az.why', 'az.rbac', 'rb.role', 'rb.binding'],
        prompt: 'Der Benutzer `u1` (Token `tok-u`) kann alles (`kubectl --token tok-u get nodes`). Setze auf der Control Plane `--authorization-mode=Node,RBAC` (sed + Neustart des Static Pods + `sleep 60`), teste erneut und gib `u1` dann per Role + RoleBinding das Recht, Pods zu lesen.',
        seed: tokenSeed(),
        goals: [
          { text: 'Zugriff als `u1` getestet', goal: { t: 'ran', re: '^kubectl --token tok-u get nodes' } },
          { text: '`--authorization-mode=Node,RBAC` aktiv', goal: { t: 'flag', name: 'authorization-mode', re: '^Node,RBAC$' } },
          { text: 'Der API-Server läuft', goal: { t: 'apiup', up: true } },
          { text: '`u1` darf Pods lesen', goal: { t: 'can', user: 'u1', verb: 'list', resource: 'pods', ns: 'default' } },
          { text: '`u1` darf keine Nodes lesen', goal: { t: 'can', user: 'u1', verb: 'list', resource: 'nodes', yes: false } },
        ],
        solution: ['kubectl --token tok-u get nodes', 'ssh controlplane', ADD_FLAG('--authorization-mode=Node,RBAC'), ...RESTART, 'exit', 'sleep 60', 'kubectl --token tok-u get nodes', 'kubectl create role pod-reader --verb=get,list,watch --resource=pods', 'kubectl create rolebinding u1-reader --role=pod-reader --user=u1'],
        hint: 'Flag als eigene Zeile unter `command:`; Manifest heraus- und zurücklegen; danach Rolle und Bindung.',
        explain: 'Ohne Flag gilt AlwaysAllow. Mit `Node,RBAC` ist alles verboten, was keine Rolle erlaubt.',
      },
    },
    {
      title: 'Phase 2 · Eine Rolle, zwei Reichweiten',
      story: 'Eva soll Pods nur im Namespace `dev` lesen, Finn in allen. Heimdall will **eine** Rolle sehen – und zwei Bindungen unterschiedlicher Reichweite.',
      task: {
        id: 'b13-s2', kind: 'lab', bossOnly: true, concepts: ['cr.role', 'cr.binding', 'cr.cross', 'cr.scope', 'rb.check'],
        prompt: 'Lege die ClusterRole `pod-reader` (get, list auf pods) an. `eva` bekommt sie per RoleBinding nur in `dev`, `finn` per ClusterRoleBinding überall. Prüfe mit `kubectl auth can-i … --as … -n prod`.',
        seed: { nodes: NODES, namespaces: ['dev', 'prod'] },
        goals: [
          { text: '`eva` liest Pods in `dev`', goal: { t: 'can', user: 'eva', verb: 'list', resource: 'pods', ns: 'dev' } },
          { text: '`eva` liest Pods nicht in `prod`', goal: { t: 'can', user: 'eva', verb: 'list', resource: 'pods', ns: 'prod', yes: false } },
          { text: '`finn` liest Pods in `prod`', goal: { t: 'can', user: 'finn', verb: 'list', resource: 'pods', ns: 'prod' } },
          { text: 'Du hast die Reichweite geprüft', goal: { t: 'ran', re: '^kubectl auth can-i .*--as eva' } },
        ],
        solution: ['kubectl create clusterrole pod-reader --verb=get,list --resource=pods', 'kubectl create rolebinding eva-reader --clusterrole=pod-reader --user=eva -n dev', 'kubectl create clusterrolebinding finn-reader --clusterrole=pod-reader --user=finn', 'kubectl auth can-i list pods --as eva -n prod'],
        hint: 'RoleBinding mit ClusterRole begrenzt auf den Namespace; ClusterRoleBinding gilt überall.',
        explain: 'Die Rolle definiert nur Regeln; die Bindung bestimmt die Reichweite.',
      },
    },
    {
      title: 'Phase 3 · Der Bot ohne Rechte',
      story: 'Der CI-Bot `runner` (ServiceAccount im Namespace `ci`) bekommt `Forbidden`, obwohl jemand ein RoleBinding angelegt hat.',
      task: {
        id: 'b13-s3', kind: 'diagnose', bossOnly: true, concepts: ['sa.rbac', 'sa.what', 'rb.binding', 'rb.check'],
        prompt: 'Finde die Ursache.',
        scenario: 'Role `pod-reader` und RoleBinding `runner-reader` existieren im Namespace `default`. Subject: `kind: ServiceAccount, name: runner` – **ohne** `namespace`. Der Bot nutzt seinen Token aus dem Namespace `ci`.',
        needClues: 2,
        commands: [
          { label: 'kubectl auth can-i list pods --as system:serviceaccount:ci:runner -n default', re: '^kubectl auth can-i list pods --as system:serviceaccount:ci:runner -n default$', out: 'no', clue: true },
          { label: 'kubectl describe rolebinding runner-reader', re: '^kubectl describe rolebinding runner-reader$', out: 'Namespace: default\nSubjects: ServiceAccount runner (namespace: default)\nRole: pod-reader', clue: true },
          { label: 'kubectl get sa -A', re: '^kubectl get sa -A$', out: 'ci  runner\ndefault  default', clue: true },
          { label: 'kubectl get nodes', re: '^kubectl get nodes$', out: 'alle Ready' },
        ],
        question: 'Was ist falsch?',
        options: [
          { text: 'Das Subject nennt den falschen Namespace: Der SA `runner` liegt in `ci`, das Binding verweist auf `default`.', why: '' },
          { text: 'Die Role braucht das Verb `*`.', why: 'Das Verb ist nicht das Problem; die Identität passt nicht.' },
          { text: 'Das Token ist abgelaufen.', why: 'Dann käme `Unauthorized`, nicht `Forbidden`.' },
          { text: 'ServiceAccounts können keine RoleBindings haben.', why: 'Doch – `kind: ServiceAccount` ist ein gültiges Subject.' },
        ],
        correct: 0,
        hint: 'Aus welchem Namespace stammt der SA?',
        explain: 'Das Subject `ServiceAccount` ist namespaced – der Namespace im Subject gehört zum SA, nicht zum Binding.',
      },
    },
    {
      title: 'Phase 4 · Die Rolle, die nichts tut',
      story: 'Eine Rolle für Deployments in `prod` wurde angelegt – wirkungslos. Heimdall legt sie dir vor.',
      task: {
        id: 'b13-s4', kind: 'yaml', bossOnly: true, concepts: ['rb.verbs', 'rb.names', 'ag.core', 'ag.rules'],
        prompt: 'Finde die **zwei** Fehler der Rolle `deploy-reader` (Deployments lesen).',
        code: BADROLE,
        bugs: [
          { line: 9, why: 'RBAC erwartet den Ressourcennamen klein und im Plural: `deployments`. „Deployments“ trifft nichts (kein Fehler, nur wirkungslos).', fixes: ['  resources: ["Deployments"]', '  resources: ["deployments"]', '  resources: ["deployment"]'], fix: 1 },
          { line: 7, why: 'Deployments gehören zur Gruppe `apps`, nicht zur Core-Gruppe `""`.', fixes: ['- apiGroups: [""]', '- apiGroups: ["apps"]', '- apiGroups: ["*"]'], fix: 1 },
        ],
        hint: 'Gruppe und Schreibweise der Ressource.',
        explain: 'Beides sind stille Fehler: Der API-Server nimmt die Rolle an; `auth can-i` zeigt die Wirkungslosigkeit. Gruppen findest du mit `kubectl api-resources`.',
      },
    },
    {
      title: 'Phase 5 · Der Schlüssel mit Ablaufdatum',
      story: 'Der Bot `deploy-bot` soll Deployments lesen und braucht ein Token – kurzlebig, ohne dauerhaftes Secret.',
      task: {
        id: 'b13-s5', kind: 'lab', bossOnly: true, concepts: ['sa.create', 'sa.token', 'sa.rbac', 'cr.role'],
        prompt: 'Lege den ServiceAccount `deploy-bot` an, gib ihm per Role `deploy-reader` (get, list auf deployments) + RoleBinding (`--serviceaccount=default:deploy-bot`) Leserechte und stelle ein Token per `kubectl create token` aus.',
        seed: { nodes: NODES, deployments: [{ name: 'web', image: 'nginx', replicas: 2 }] },
        goals: [
          { text: 'ServiceAccount existiert', goal: { t: 'sa', name: 'deploy-bot' } },
          { text: '`deploy-bot` liest Deployments', goal: { t: 'can', user: 'system:serviceaccount:default:deploy-bot', verb: 'list', resource: 'deployments', group: 'apps', ns: 'default' } },
          { text: '…aber löscht keine', goal: { t: 'can', user: 'system:serviceaccount:default:deploy-bot', verb: 'delete', resource: 'deployments', group: 'apps', ns: 'default', yes: false } },
          { text: 'Befristetes Token ausgestellt', goal: { t: 'satoken', name: 'deploy-bot', kind: 'request' } },
        ],
        solution: ['kubectl create sa deploy-bot', 'kubectl create role deploy-reader --verb=get,list --resource=deployments', 'kubectl create rolebinding deploy-bot-reader --role=deploy-reader --serviceaccount=default:deploy-bot', 'kubectl create token deploy-bot'],
        hint: 'SA, Rolle, Bindung, Token – in dieser Reihenfolge. `create role` kennt die Gruppe von `deployments` selbst.',
        explain: 'Identität (SA) → Rechte (RBAC) → Nachweis (befristetes Token): drei getrennte Dinge.',
      },
    },
    {
      title: 'Phase 6 · Der richtige Pfad',
      story: 'Heimdalls letzte Frage: Unter welchem REST-Pfad liegen die Deployments von `default`, wenn du den API-Server direkt (z. B. via `kubectl proxy`) ansprichst?',
      task: {
        id: 'b13-s6', kind: 'choice', bossOnly: true, concepts: ['ag.paths', 'ag.proxy', 'ag.core', 'ag.verbs'],
        prompt: 'Welcher Pfad liefert die Deployments im Namespace `default` (`GET`, Verb `list`)?',
        options: [
          { text: '`/apis/apps/v1/namespaces/default/deployments`', why: '' },
          { text: '`/api/v1/namespaces/default/deployments`', why: '`/api` ist nur die Core-Gruppe; Deployments gehören zu `apps`.' },
          { text: '`/api/apps/v1/deployments`', why: 'Benannte Gruppen liegen unter `/apis`, und Namespaced-Ressourcen brauchen `namespaces/NS`.' },
          { text: '`/apis/v1/default/deployments`', why: 'Gruppe und Namespace-Segment fehlen.' },
        ],
        correct: 0,
        hint: 'Core-Gruppe: `/api/v1`; benannte Gruppen: `/apis/GRUPPE/VERSION`.',
        explain: 'Die Gruppe bestimmt den Pfad – und dieselbe Gruppe gehört in `apiGroups` der Rolle.',
      },
    },
  ],
  victory: 'Heimdall senkt den Stab. „Du hast das Tor geschlossen, die Schlüssel gezählt und jedem nur das gegeben, was er braucht. Die Zitadelle steht.“',
  reward: { xp: 1400, credits: 450, item: 'Heimdalls Horn' },
}
