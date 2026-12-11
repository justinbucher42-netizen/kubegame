import type { Boss } from '../../core/types'
import { NODES, REG, OBJ, POD_FILE } from './shared'

const APP = 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: billing\nspec:\n  containers:\n  - name: billing\n    image: private-registry.io/apps/billing\n    command: ["sleep", "3600"]\n'
const SVC = 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: svc-pod\nspec:\n  securityContext:\n    runAsUser: 0\n  containers:\n  - name: svc\n    image: ubuntu\n    command: ["sleep", "3600"]\n    securityContext:\n      privileged: true\n      readOnlyRootFilesystem: false\n      capabilities:\n        add: ["SYS_ADMIN"]\n'
const HEAD = (n: string, ns = 'shop') => `apiVersion: networking.k8s.io/v1\nkind: NetworkPolicy\nmetadata:\n  name: ${n}\n  namespace: ${ns}\nspec:\n  podSelector:\n    matchLabels:\n      role: db\n`
const POL = HEAD('db-from-shop-api') + '  policyTypes:\n  - Ingress\n  ingress:\n  - from:\n    - namespaceSelector:\n        matchLabels:\n          team: shop\n      podSelector:\n        matchLabels:\n          name: api-pod\n    ports:\n    - protocol: TCP\n      port: 3306\n'
const WRONGLBL = HEAD('db-from-api') + '  policyTypes:\n  - Ingress\n  ingress:\n  - from:\n    - podSelector:\n        matchLabels:\n          role: api\n    ports:\n    - protocol: TCP\n      port: 3306\n'
const BADNP = 'apiVersion: networking.k8s.io/v1beta1\nkind: NetworkPolicy\nmetadata:\n  name: db-from-shop-api\n  namespace: shop\nspec:\n  podSelector:\n    matchLabels:\n      role: db\n  ingress:\n  - from:\n    - namespaceSelector:\n        matchLabels:\n          team: shop\n    - podSelector:\n        matchLabels:\n          name: api-pod\n    ports: 3306\n'
const PODS: { name: string; image: string; ns?: string; labels?: Record<string, string> }[] = [
  { name: 'db', image: 'mysql', ns: 'shop', labels: { role: 'db' } },
  { name: 'api', image: 'nginx', ns: 'shop', labels: { name: 'api-pod' } },
  { name: 'web', image: 'nginx', ns: 'shop', labels: { role: 'web' } },
  { name: 'api-dev', image: 'nginx', ns: 'dev', labels: { name: 'api-pod' } },
]

export const boss14: Boss = {
  zoneId: 'z14',
  name: 'WALL-WÄCHTER BASTION',
  tagline: 'Wer das Tor nicht schließt, braucht keine Mauer. Wer die Mauer nicht prüft, hat keine.',
  intro: 'Auf der Firewall-Wall wacht **Bastion**. Er prüft, ob du ein Workload **von der Registry bis zum Netzwerk** absichern kannst: ein Image aus privater Quelle, einen Pod ohne Root und ohne überflüssige Capabilities, und eine Netzwerkpolicy, die wirklich nur durchlässt, was durchgehen soll.',
  stages: [
    {
      title: 'Phase 1 · Das Image hinter der Tür',
      story: 'Der Pod `billing` kommt aus `private-registry.io` und hängt in `ImagePullBackOff`. Bastion will sehen, dass du die Ursache **liest**, bevor du etwas anlegst – und dass du es **einmal** richtig löst.',
      task: {
        id: 'b14-s1', kind: 'lab', bossOnly: true, concepts: ['im.use', 'im.debug', 'im.secret', 'im.name'],
        prompt: 'Lege `billing.yaml` an, lies in `kubectl describe pod billing` die Ursache, erstelle das Secret `regcred` (Server `private-registry.io`, Benutzer `ann`, Passwort `geheim`) und hänge es an den ServiceAccount `default`, damit der Pod läuft.',
        seed: { nodes: NODES, wsec: REG, files: { 'billing.yaml': POD_FILE(APP) } },
        goals: [
          { text: 'Ursache gelesen', goal: { t: 'ran', re: '^kubectl describe pod billing' } },
          { text: 'Secret `regcred` für private-registry.io', goal: { t: 'regsecret', name: 'regcred', server: 'private-registry.io', user: 'ann' } },
          { text: 'Der Pod läuft', goal: { t: 'podup', name: 'billing' } },
        ],
        solution: ['kubectl create -f billing.yaml', 'kubectl describe pod billing', 'kubectl create secret docker-registry regcred --docker-server=private-registry.io --docker-username=ann --docker-password=geheim', `kubectl patch serviceaccount default -p '{"imagePullSecrets":[{"name":"regcred"}]}'`, 'sleep 30', 'kubectl get pod billing'],
        hint: 'Events lesen; Secret anlegen; per `patch serviceaccount default` einbinden – der Pod zieht das Image erneut.',
        explain: 'Docker-Client und Kubelet sind getrennt: das Secret im Namespace und die Referenz am ServiceAccount (oder im Pod) geben dem Kubelet Zugang.',
      },
    },
    {
      title: 'Phase 2 · Weniger Rechte',
      story: 'Der Dienst `svc-pod` läuft als root, privilegiert, mit `SYS_ADMIN` – „weil es einfacher war“. Bastion verlangt: normaler Benutzer, nicht privilegiert, Schreibschutz auf `/`, keine `SYS_ADMIN`.',
      task: {
        id: 'b14-s2', kind: 'lab', bossOnly: true, concepts: ['sc.user', 'sc.priv', 'sc.caps', 'cs.user', 'cs.priv'],
        prompt: 'Härte `svc.yaml` mit `sed -i` (Benutzer `10001`, `privileged: false`, `readOnlyRootFilesystem: true`, `SYS_ADMIN` → `NET_BIND_SERVICE`), lege den Pod an und prüfe `kubectl exec svc-pod -- id`.',
        seed: { nodes: NODES, files: { 'svc.yaml': POD_FILE(SVC) } },
        goals: [
          { text: 'läuft als UID 10001', goal: { t: 'secctx', pod: 'svc-pod', uid: 10001 } },
          { text: 'nicht privilegiert', goal: { t: 'secctx', pod: 'svc-pod', priv: false } },
          { text: 'Wurzel-Dateisystem schreibgeschützt', goal: { t: 'secctx', pod: 'svc-pod', ro: true } },
          { text: '`SYS_ADMIN` entfernt, `NET_BIND_SERVICE` vorhanden', goal: { t: 'secctx', pod: 'svc-pod', noCap: 'SYS_ADMIN', hasCap: 'NET_BIND_SERVICE' } },
          { text: '`id` geprüft', goal: { t: 'ran', re: '^kubectl exec svc-pod -- id' } },
        ],
        solution: ["sed -i 's/runAsUser: 0/runAsUser: 10001/' svc.yaml", "sed -i 's/privileged: true/privileged: false/' svc.yaml", "sed -i 's/readOnlyRootFilesystem: false/readOnlyRootFilesystem: true/' svc.yaml", "sed -i 's/SYS_ADMIN/NET_BIND_SERVICE/' svc.yaml", 'kubectl create -f svc.yaml', 'sleep 20', 'kubectl exec svc-pod -- id'],
        hint: 'Vier `sed`-Ersetzungen; danach `kubectl create -f svc.yaml`.',
        explain: 'Vier Schalter, eine Aussage: nur die Rechte, die der Dienst nachweislich braucht.',
      },
    },
    {
      title: 'Phase 3 · Die Policy, die niemanden einlässt',
      story: 'Eine Policy soll nur die API zur Datenbank lassen – und blockiert alles, auch die API. Bastion legt dir die Fakten vor.',
      task: {
        id: 'b14-s3', kind: 'diagnose', bossOnly: true, concepts: ['np.select', 'np.dir', 'np.default'],
        prompt: 'Finde die Ursache.',
        scenario: 'Policy `db-from-api` in `shop`: podSelector `role=db`, Ingress `from podSelector role=api`, Port 3306. Die Pods heißen `api` (Label `name=api-pod`), `web` (`role=web`) und `db` (`role=db`). Der API-Pod erreicht die DB nicht mehr.',
        needClues: 2,
        commands: [
          { label: 'kubectl describe netpol db-from-api -n shop', re: '^kubectl describe netpol db-from-api -n shop$', out: 'PodSelector: role=db\nAllowing ingress traffic: To Port 3306/TCP  From PodSelector: role=api', clue: true },
          { label: 'kubectl get pods --show-labels -n shop', re: '^kubectl get pods --show-labels -n shop$', out: 'api  name=api-pod\ndb   role=db\nweb  role=web', clue: true },
          { label: 'kubectl get pods -n kube-system', re: '^kubectl get pods -n kube-system$', out: 'calico-node-x7k2p   1/1 Running', clue: true },
          { label: 'kubectl get nodes', re: '^kubectl get nodes$', out: 'alle Ready' },
        ],
        question: 'Was ist falsch?',
        options: [
          { text: 'Der `from`-Selektor (`role=api`) passt auf kein Pod-Label – der API-Pod trägt `name=api-pod`; die DB ist isoliert und niemand ist freigegeben.', why: '' },
          { text: 'Das CNI-Plugin setzt keine Policies durch.', why: 'Calico ist installiert – die Policy wirkt ja (sie sperrt).' },
          { text: 'Der Port 3306 ist falsch.', why: 'MySQL lauscht auf 3306.' },
          { text: 'Egress der API muss zusätzlich freigegeben werden.', why: 'Der API-Pod ist nicht isoliert, seine Egress ist offen.' },
        ],
        correct: 0,
        hint: 'Vergleiche Selektor und Pod-Label.',
        explain: 'Genau der Widerspruch der Quelle (`role: api` vs. `name: api-pod`): Eine Policy wählt nur Pods mit dem **tatsächlichen** Label.',
      },
    },
    {
      title: 'Phase 4 · Drei stille Fehler',
      story: 'Die korrigierte Policy hat noch drei Schwächen, die kein Fehler meldet – aber Bastion sofort sieht.',
      task: {
        id: 'b14-s4', kind: 'yaml', bossOnly: true, concepts: ['np.and', 'np.ns', 'np.rules', 'np.select'],
        prompt: 'Finde die **drei** Fehler: Nur API-Pods aus Namespaces mit Label `team: shop` dürfen auf TCP 3306.',
        code: BADNP,
        bugs: [
          { line: 1, why: '`networking.k8s.io/v1beta1` wurde mit Kubernetes 1.22 entfernt – `networking.k8s.io/v1`.', fixes: ['apiVersion: networking.k8s.io/v1beta1', 'apiVersion: networking.k8s.io/v1', 'apiVersion: networking/v1'], fix: 1 },
          { line: 15, why: 'Mit eigenem `-` vor `podSelector` entsteht **ODER**: jeder Pod im Namespace `team=shop` darf zur DB. Beide Selektoren gehören in **ein** Element (UND).', fixes: ['    - podSelector:', '      podSelector:', '    - podSelector: {}'], fix: 1 },
          { line: 18, why: '`ports` ist eine **Liste von Objekten**: `- protocol: TCP` + `port: 3306`.', fixes: ['    ports: 3306', '    ports:\n    - port: 3306', '    port: 3306'], fix: 1 },
        ],
        hint: 'API-Version, ein Strich zu viel, Typ von `ports`.',
        explain: 'Drei Fehler, die kein Fehlerton auslöst – bis auf `ports: 3306` (Typfehler) wirken sie einfach falsch.',
      },
    },
    {
      title: 'Phase 5 · Die Wand um die Datenbank',
      story: 'Jetzt zählt die Wirkung: `api` im Namespace `shop` darf zur DB, `web` nicht, und `api-dev` im Namespace `dev` auch nicht – obwohl es dasselbe Label trägt.',
      task: {
        id: 'b14-s5', kind: 'lab', bossOnly: true, concepts: ['np.ns', 'np.and', 'np.build', 'np.cni'],
        prompt: 'Der Namespace `shop` braucht das Label `team=shop`. Setze es, wende `policy.yaml` an (UND aus Namespace-Label und Pod-Label) und teste `api` → `db-svc:3306` (erlaubt), `web` → `db-svc:3306` (blockiert) und `api-dev` (dev) → `db-svc.shop:3306` (blockiert).',
        seed: { nodes: NODES, namespaces: ['shop', 'dev'], barePods: PODS, services: [{ name: 'db-svc', ns: 'shop', port: 3306, selector: { role: 'db' } }], files: { 'policy.yaml': OBJ(POL), 'wrong.yaml': OBJ(WRONGLBL) } },
        goals: [
          { text: 'Namespace-Label `team=shop`', goal: { t: 'nslabel', ns: 'shop', key: 'team', value: 'shop' } },
          { text: 'Policy aktiv', goal: { t: 'netpol', name: 'db-from-shop-api', ns: 'shop' } },
          { text: '`api` erreicht die DB', goal: { t: 'net', from: 'api', fromNs: 'shop', to: 'db-svc', port: 3306 } },
          { text: '`web` bleibt draußen', goal: { t: 'net', from: 'web', fromNs: 'shop', to: 'db-svc', port: 3306, yes: false } },
          { text: '`api-dev` bleibt draußen', goal: { t: 'net', from: 'api-dev', fromNs: 'dev', to: 'db-svc.shop', port: 3306, yes: false } },
          { text: 'Aus `dev` getestet', goal: { t: 'ran', re: '^kubectl exec api-dev -n dev -- nc -zv -w 2 db-svc\\.shop 3306' } },
        ],
        solution: ['kubectl label namespace shop team=shop', 'kubectl create -f policy.yaml', 'kubectl exec api -n shop -- nc -zv -w 2 db-svc 3306', 'kubectl exec web -n shop -- nc -zv -w 2 db-svc 3306', 'kubectl exec api-dev -n dev -- nc -zv -w 2 db-svc.shop 3306'],
        hint: '`kubectl label namespace shop team=shop`, dann `kubectl create -f policy.yaml`. (`wrong.yaml` ist die Falle aus Phase 3.)',
        explain: 'Ohne Namespace-Label trifft der `namespaceSelector` nichts; ohne UND käme `api-dev` über das Pod-Label hinein – hier schließt der Namespace es aus.',
      },
    },
    {
      title: 'Phase 6 · Die Reihenfolge der Wand',
      story: 'Bastions letzte Frage: In welcher Reihenfolge entwickelst du eine NetworkPolicy, ohne dir ein Loch zu bauen?',
      task: {
        id: 'b14-s6', kind: 'order', bossOnly: true, concepts: ['np.build', 'np.dir', 'np.rules', 'np.ip'],
        prompt: 'Ordne die Schritte.',
        items: ['Zielpods mit `podSelector` wählen (sie werden isoliert)', 'Richtung festlegen (`policyTypes: Ingress` und/oder `Egress`)', 'Erlaubte Quellen/Ziele ergänzen (Pod-, Namespace-Selektor oder `ipBlock`)', 'Ports und Protokoll einschränken', 'Mit einem erlaubten **und** einem verbotenen Pod testen'],
        hint: 'Von eng nach weit, am Ende immer testen.',
        explain: 'Erst Ziel, dann Richtung, dann Quelle, dann Ports – und die Wirkung prüfen, nicht nur das `created`.',
      },
    },
  ],
  victory: 'Bastion senkt das Schwert. „Du hast Registry, Rechte und Netz gemeinsam gedacht. Die Wall steht – und sie hat Türen genau dort, wo du sie wolltest.“',
  reward: { xp: 1500, credits: 480, item: 'Bastions Schild' },
}
