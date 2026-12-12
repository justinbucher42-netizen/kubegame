import type { Mission } from '../../core/types'
import { OBJ } from './shared'
import { DEFAULT_COREFILE } from '../../core/knet'

const NS = ['apps']
const PODS = [{ name: 'test', image: 'busybox' }, { name: 'web', image: 'nginx', ns: 'apps', labels: { app: 'web' } }]
const SVC = [{ name: 'web-service', ns: 'apps', port: 80, selector: { app: 'web' } }]
const CM = (corefile: string) => OBJ(`apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: coredns\n  namespace: kube-system\ndata:\n  Corefile: |\n${corefile.trimEnd().split('\n').map(l => '    ' + l).join('\n')}\n`)

export const m174: Mission = {
  id: 'm-17-4', zoneId: 'z17', order: 4, title: 'Cluster-DNS & CoreDNS', sourceId: '8.13', alsoSources: ['8.14'], difficulty: 3, minutes: 55,
  alert: 'MESH-KERN · Pods finden sich nicht mehr beim Namen. `/etc/hosts` pflegen? Bei tausenden Pods undenkbar – der Cluster braucht einen eigenen DNS-Server.',
  briefing: 'Kubernetes betreibt einen eigenen DNS-Server: **CoreDNS** in `kube-system`, erreichbar über den Service **`kube-dns`**. Jeder Pod bekommt ihn per `/etc/resolv.conf` als Nameserver. Services erhalten automatisch Einträge; Pod-Einträge gibt es nur, wenn die Corefile es erlaubt.',
  concepts: [
    { id: 'kdns.records', title: 'Service-Namen im Cluster', skill: 'networking', summary: 'Name → Service-IP, automatisch. Im **gleichen Namespace**: `web-service`. Anderer Namespace: `web-service.apps`. Alle Services liegen unter `svc`; vollständig (FQDN): `web-service.apps.svc.cluster.local` (`cluster.local` = Cluster-Domain, einstellbar per kubelet `--cluster-domain`).' },
    { id: 'kdns.pods', title: 'Pod-Records', skill: 'networking', summary: 'Pod-Einträge entstehen nur, wenn aktiviert (Corefile: `pods insecure`). Der Name ist die **IP mit Bindestrichen**: `10-244-1-5.default.pod.cluster.local`, nicht der Pod-Name.' },
    { id: 'kdns.core', title: 'CoreDNS im Cluster', skill: 'networking', summary: 'CoreDNS ersetzte **kube-dns**; es läuft als Deployment (üblich 2 Replikate) in `kube-system`, erreichbar über den Service `kube-dns` (z. B. `10.96.0.10`, Port 53 UDP/TCP). Fällt es aus, schlägt jede Namensauflösung im Cluster fehl.' },
    { id: 'kdns.corefile', title: 'Corefile & ConfigMap', skill: 'networking', summary: 'Die Konfiguration (**Corefile**) liegt in der ConfigMap `coredns` und wird in die Pods gemountet. **Plugins**: `errors`, `health`, `kubernetes cluster.local …` (Service-/Pod-Records, `pods`-Option), `forward . /etc/resolv.conf` (externe Namen), `cache`, `reload` u. a.' },
    { id: 'kdns.resolv', title: 'resolv.conf im Pod', skill: 'networking', summary: 'Der kubelet trägt `nameserver <kube-dns-IP>` und **Suchdomänen** ein (`default.svc.cluster.local svc.cluster.local cluster.local`). Deshalb funktionieren `web-service`, `web-service.default`, `…default.svc` und der FQDN. Die Suchdomänen helfen bei **Services**; Pods brauchen den vollen Record-Namen.' },
  ],
  theory: [
    {
      title: 'Namen im Cluster', level: 'basics',
      blocks: [
        { t: 'text', md: 'Jeder Node hat einen Namen und eine IP (ggf. im Firmen-DNS) – darum geht es hier nicht. Es geht um die Namen **zwischen Pods und Services**. Pods sind kurzlebig, `/etc/hosts`-Pflege wäre unmöglich. Stattdessen legt der Cluster-DNS automatisch Einträge an.' },
        { t: 'compare', head: ['Aufruf aus Namespace `default`', 'Ziel'], rows: [['`web-service`', 'Service im **gleichen** Namespace'], ['`web-service.apps`', 'Service im Namespace `apps` (Namespace = Subdomain)'], ['`web-service.apps.svc`', 'alle Services liegen unter `svc`'], ['`web-service.apps.svc.cluster.local`', 'FQDN; Wurzel `cluster.local`']] },
        { t: 'code', lang: 'bash', code: 'kubectl exec test -- nslookup web-service.apps\n# Name:    web-service.apps.svc.cluster.local\n# Address: 10.107.37.188\nkubectl exec test -- curl http://web-service.apps' },
        { t: 'text', md: '**Pod-Records** entstehen nicht von selbst. Aktiviert, heißen sie wie die IP mit Bindestrichen: `10-244-2-5.apps.pod.cluster.local`.' },
        { t: 'diagram', id: 'k8s-dns', caption: 'Welche Namen löst der Cluster-DNS auf? Namespace des fragenden Pods, die `pods`-Option der Corefile und der Zustand von CoreDNS lassen sich ändern.' },
      ],
    },
    {
      title: 'CoreDNS: Deployment, Service, Corefile', level: 'advanced',
      blocks: [
        { t: 'text', md: 'Der DNS-Server heißt **CoreDNS** (zuvor kube-dns) und läuft als Deployment mit meist **zwei Replikaten** in `kube-system`. Der Service **`kube-dns`** (z. B. `10.96.0.10`) macht ihn erreichbar. Die Corefile kommt per **ConfigMap** in die Pods.' },
        { t: 'code', lang: 'text', code: '.:53 {\n    errors\n    health { lameduck 5s }\n    kubernetes cluster.local in-addr.arpa ip6.arpa {\n       pods insecure          # Pod-Records\n       fallthrough in-addr.arpa ip6.arpa\n    }\n    prometheus :9153\n    forward . /etc/resolv.conf   # externe Namen\n    cache 30\n    loop\n    reload\n    loadbalance\n}' },
        { t: 'text', md: 'Das **kubernetes**-Plugin liefert Service- und (optional) Pod-Records. Alles andere (`www.google.com`) geht per **forward** an die Nameserver aus der `/etc/resolv.conf` des CoreDNS-Pods.' },
        { t: 'code', lang: 'bash', code: 'kubectl get service -n kube-system          # kube-dns  ClusterIP  10.96.0.10  53/UDP,53/TCP\nkubectl exec test -- cat /etc/resolv.conf\n# search default.svc.cluster.local svc.cluster.local cluster.local\n# nameserver 10.96.0.10' },
        { t: 'callout', kind: 'source', title: 'Anmerkungen zur Quelle', md: '**1)** `curl http:10-244-2-5.apps.pod.cluster.local` – es fehlt `//` (`http://…`). **2)** Das Corefile der Quelle enthält `upstream` im kubernetes-Block; die Option wurde in neueren CoreDNS-Versionen **entfernt** (der Simulator nutzt die aktuelle Form ohne `upstream`). **3)** „Pod-Records sind standardmäßig aus“ stimmt für CoreDNS selbst (`pods disabled`); die **kubeadm**-Standard-Corefile setzt jedoch bereits `pods insecure`. **4)** Die Quelle spricht von CoreDNS als Standard „seit Version 1.12“; je nach Werkzeug (kubeadm, minikube) war es früher bzw. später – **unsicher**, im Zweifel Release Notes prüfen. **5)** Der Quelle zufolge liegt die Corefile in `/etc/coredns` im Pod (korrekt: ConfigMap-Mount).' },
        { t: 'callout', kind: 'pitfall', title: 'Pod-Records sind kein Ersatz für Services', md: 'Pod-IPs ändern sich; Records mit IP im Namen sind kaum stabiler als die IP selbst. Für Anwendungen gilt: **Service-Name** verwenden.' },
      ],
    },
    {
      title: 'Konfigurieren und Debuggen', level: 'production',
      blocks: [
        { t: 'text', md: 'Die Corefile ändert man über die **ConfigMap** (`kubectl apply -f`); das Plugin **`reload`** lädt sie ohne Neustart nach. Ein **Syntaxfehler** (unbekannte Direktive, fehlende Klammer) lässt die CoreDNS-Pods in **CrashLoopBackOff** laufen – dann scheitert *jede* Namensauflösung im Cluster.' },
        { t: 'code', lang: 'bash', code: 'kubectl get deploy -n kube-system                      # coredns  2/2\nkubectl get pods -n kube-system -l k8s-app=kube-dns    # Running?\nkubectl logs -n kube-system -l k8s-app=kube-dns        # Parse-Fehler?\nkubectl get endpoints kube-dns -n kube-system          # <none> = kein DNS' },
        { t: 'callout', kind: 'debug', title: 'Reihenfolge der Fehlersuche', md: '1) `nslookup` im Pod: **Timeout** (DNS nicht erreichbar) oder **NXDOMAIN** (Name unbekannt)? 2) Timeout: Deployment/Pods/Endpoints von `kube-dns`, Logs. 3) NXDOMAIN: Name vollständig? Namespace? Service existiert? `pods`-Option? 4) Externe Namen: `forward`.' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm174-c1', kind: 'lab', concepts: ['kdns.records', 'kdns.resolv'],
      prompt: '**Über die Namespace-Grenze.** Der Pod `test` (Namespace `default`) soll den Service `web-service` im Namespace `apps` erreichen. Probiere `nslookup web-service` – und finde dann den Namen, der klappt. Rufe den Service zum Schluss mit `curl` auf.',
      seed: { nodes: [{ name: 'minikube', role: 'control-plane' }], namespaces: NS, knet: { cni: 'bridge', dns: {} }, barePods: PODS, services: SVC },
      goals: [
        { text: 'Kurzname probiert', goal: { t: 'ran', re: '^kubectl exec test -- nslookup web-service$' } },
        { text: 'Name mit Namespace aufgelöst', goal: { t: 'ran', re: '^kubectl exec test -- nslookup web-service\\.apps' } },
        { text: 'Service per curl erreicht', goal: { t: 'ran', re: '^kubectl exec test -- curl http://web-service\\.apps' } },
      ],
      solution: ['kubectl exec test -- nslookup web-service', 'kubectl exec test -- cat /etc/resolv.conf', 'kubectl exec test -- nslookup web-service.apps', 'kubectl exec test -- curl http://web-service.apps'],
      hint: 'Der Namespace gehört als Subdomain dazu: `service.namespace`.',
      explain: 'Die Suchdomänen ergänzen nur `default.svc.cluster.local`, `svc.cluster.local` und `cluster.local`. Ein Service in `apps` braucht deshalb `web-service.apps` (oder länger).',
    },
    {
      id: 'm174-c2', kind: 'lab', concepts: ['kdns.pods', 'kdns.corefile'],
      prompt: '**Pod-Records.** Der Pod `web` (Namespace `apps`, IP `10.244.2.3`) soll über seinen Pod-Record erreichbar sein (`<IP-mit-Bindestrichen>.apps.pod.cluster.local`). In `coredns-cm.yaml` steht `pods disabled`. Passe die Datei an (`sed -i`) und wende sie an.',
      seed: { nodes: [{ name: 'minikube', role: 'control-plane' }], namespaces: NS, knet: { cni: 'bridge', dns: { corefile: DEFAULT_COREFILE.replace('pods insecure', 'pods disabled') } }, barePods: PODS, services: SVC, files: { 'coredns-cm.yaml': CM(DEFAULT_COREFILE.replace('pods insecure', 'pods disabled')) } },
      goals: [
        { text: 'Corefile aktiviert Pod-Records', goal: { t: 'kcore', pods: 'insecure' } },
        { text: 'Pod-Record von `web` löst auf', goal: { t: 'kdns', from: 'test', name: '10-244-2-3.apps.pod.cluster.local' } },
      ],
      solution: ["sed -i 's/pods disabled/pods insecure/' coredns-cm.yaml", 'kubectl apply -f coredns-cm.yaml', 'kubectl get pod web -n apps -o wide', 'kubectl exec test -- nslookup 10-244-2-3.apps.pod.cluster.local'],
      hint: 'Die Option heißt `pods`; Werte: disabled, insecure, verified.',
      explain: 'Mit `pods insecure` liefert CoreDNS für jede IP im Format `a-b-c-d.<namespace>.pod.cluster.local` einen Eintrag. `reload` lädt die Änderung ohne Neustart.',
    },
    {
      id: 'm174-c3', kind: 'lab', concepts: ['kdns.core', 'kdns.corefile'],
      prompt: '**DNS-Ausfall.** Seit einer Änderung an der ConfigMap bleiben die CoreDNS-Pods in CrashLoopBackOff, jede Auflösung scheitert. Lies das Log (`kubectl logs -n kube-system -l k8s-app=kube-dns`), korrigiere `coredns-cm.yaml` und wende sie an.',
      seed: { nodes: [{ name: 'minikube', role: 'control-plane' }], namespaces: NS, knet: { cni: 'bridge', dns: { corefile: DEFAULT_COREFILE.replace('kubernetes cluster', 'kubernetess cluster') } }, barePods: PODS, services: SVC, files: { 'coredns-cm.yaml': CM(DEFAULT_COREFILE.replace('kubernetes cluster', 'kubernetess cluster')) } },
      goals: [
        { text: 'Log gelesen', goal: { t: 'ran', re: '^kubectl logs -n kube-system -l k8s-app=kube-dns' } },
        { text: 'Corefile ist gültig', goal: { t: 'kcore', ok: true } },
        { text: '`web-service.apps` löst wieder auf', goal: { t: 'kdns', from: 'test', name: 'web-service.apps', svc: 'web-service', svcNs: 'apps' } },
      ],
      solution: ['kubectl exec test -- nslookup web-service.apps', 'kubectl get pods -n kube-system -l k8s-app=kube-dns', 'kubectl logs -n kube-system -l k8s-app=kube-dns', "sed -i 's/kubernetess/kubernetes/' coredns-cm.yaml", 'kubectl apply -f coredns-cm.yaml', 'kubectl exec test -- nslookup web-service.apps'],
      hint: 'Im Log steht die unbekannte Direktive.',
      explain: 'Ein Tippfehler in der Corefile verhindert den Start von CoreDNS – und damit jede DNS-Auflösung im Cluster.',
    },
    {
      id: 'm174-c4', kind: 'lab', concepts: ['kdns.core', 'kdns.resolv'],
      prompt: '**Keine DNS-Pods.** `nslookup` im Pod endet mit einem Timeout. Prüfe das Deployment `coredns` und die Endpoints von `kube-dns` in `kube-system` und stelle zwei Replikate wieder her.',
      seed: { nodes: [{ name: 'minikube', role: 'control-plane' }], namespaces: NS, knet: { cni: 'bridge', dns: { replicas: 0 } }, barePods: PODS, services: SVC },
      goals: [
        { text: 'Deployment geprüft', goal: { t: 'ran', re: '^kubectl get deploy(ment)? -n kube-system' } },
        { text: 'CoreDNS hat 2 Replikate', goal: { t: 'kcore', replicas: 2 } },
        { text: 'Namen lösen wieder auf', goal: { t: 'kdns', from: 'test', name: 'web-service.apps' } },
      ],
      solution: ['kubectl exec test -- nslookup web-service.apps', 'kubectl get deployment -n kube-system', 'kubectl get endpoints kube-dns -n kube-system', 'kubectl scale deployment coredns -n kube-system --replicas=2', 'kubectl exec test -- nslookup web-service.apps'],
      hint: '`kubectl scale deployment coredns -n kube-system --replicas=2`.',
      explain: '„Timeout“ bedeutet: kein DNS-Server erreichbar. NXDOMAIN hieße: Server da, Name unbekannt.',
    },
    {
      id: 'm174-c5', kind: 'terminal', concepts: ['kdns.records'],
      prompt: 'Löse im Pod `test` (Namespace `default`) den vollständigen Namen des Service `web-service` im Namespace `apps` auf (Cluster-Domain `cluster.local`).',
      accept: ['^kubectl exec test -- nslookup web-service\\.apps\\.svc\\.cluster\\.local$'], example: 'kubectl exec test -- nslookup web-service.apps.svc.cluster.local',
      output: 'Name:\tweb-service.apps.svc.cluster.local\nAddress: 10.107.37.188',
      near: [{ re: 'pod\\.cluster', msg: 'Services liegen unter `svc`, Pods unter `pod`.' }, { re: 'web-service\\.apps$', msg: 'Das geht auch – hier ist der **vollständige** Name (FQDN) verlangt.' }],
      hint: 'service.namespace.svc.cluster.local',
      explain: 'Aufbau: Service · Namespace · `svc` · Cluster-Domain.',
    },
    {
      id: 'm174-c6', kind: 'classify', concepts: ['kdns.records', 'kdns.resolv'],
      prompt: 'Der Service `web-service` liegt im Namespace **apps**. Welche Aufrufe funktionieren?',
      categories: ['funktioniert', 'funktioniert nicht'],
      items: [
        { text: '`web-service` aus einem Pod in `default`', cat: 1, why: 'Der Namespace fehlt; Suchdomäne `default.svc…` findet nichts.' },
        { text: '`web-service` aus einem Pod in `apps`', cat: 0, why: 'Suchdomäne `apps.svc.cluster.local`.' },
        { text: '`web-service.apps` aus einem Pod in `default`', cat: 0, why: 'Suchdomäne `svc.cluster.local` ergänzt.' },
        { text: '`web-service.apps.svc.cluster.local` aus jedem Namespace', cat: 0, why: 'FQDN.' },
        { text: '`web-service.apps.pod.cluster.local` aus `default`', cat: 1, why: 'Services liegen unter `svc`, nicht `pod`.' },
        { text: '`web-service.default` aus einem Pod in `apps`', cat: 1, why: 'Falscher Namespace.' },
      ],
      hint: 'Namespace = Subdomain; Services unter `svc`.',
      explain: 'Die Suchdomänen enthalten immer den Namespace des **fragenden** Pods.',
    },
    {
      id: 'm174-c7', kind: 'order', concepts: ['kdns.core', 'kdns.resolv', 'kdns.corefile'],
      prompt: 'Bringe den Weg der Anfrage `web-service.apps` aus einem Pod in die richtige Reihenfolge.',
      items: ['Der Pod liest `/etc/resolv.conf` und schickt die Anfrage an `nameserver 10.96.0.10`', 'Der Service `kube-dns` leitet sie (über kube-proxy-Regeln) an einen CoreDNS-Pod weiter', 'Das `kubernetes`-Plugin von CoreDNS erkennt `web-service.apps.svc.cluster.local`', 'CoreDNS antwortet mit der ClusterIP des Service', 'Der Pod nutzt die ClusterIP; kube-proxy leitet auf einen Pod-Endpoint weiter'],
      hint: 'resolv.conf → kube-dns → CoreDNS → Antwort → Service-Regeln.',
      explain: 'Hier greifen die drei Themen des Sektors ineinander: kube-proxy-Regeln bedienen sogar den DNS-Service selbst.',
    },
    {
      id: 'm174-c8', kind: 'fill', concepts: ['kdns.resolv', 'kdns.pods'],
      prompt: 'Ergänze `/etc/resolv.conf` eines Pods in `default` und den Namen eines Pod-Records.',
      template: 'nameserver {0}\nsearch default.svc.cluster.local {1} cluster.local\nPod 10.244.1.5 (default) → {2}.default.pod.cluster.local',
      blanks: [
        { options: ['10.96.0.10 (kube-dns)', '8.8.8.8', '10.244.0.1', '192.168.1.1'], correct: 0, why: 'Service `kube-dns`.' },
        { options: ['svc.cluster.local', 'pod.cluster.local', 'kube-system.local', 'default.pod'], correct: 0, why: 'Zweite Suchdomäne.' },
        { options: ['10-244-1-5', '10.244.1.5', 'test', 'pod-1-5'], correct: 0, why: 'IP mit Bindestrichen.' },
      ],
      hint: 'kube-dns-Service · svc · Bindestriche.',
      explain: 'Der Pod-Name selbst taucht im Record nicht auf.',
    },
    {
      id: 'm174-c9', kind: 'yaml', concepts: ['kdns.corefile', 'kdns.pods'],
      prompt: 'In dieser Corefile steckt je ein Fehler im `kubernetes`-Block, bei `pods` und bei `forward`. Finde sie (Zeilen der Datei).',
      code: '.:53 {\n    errors\n    health\n    kubernetes cluster.locall in-addr.arpa ip6.arpa {\n       pods insecur\n       fallthrough in-addr.arpa ip6.arpa\n    }\n    forward . /etc/resolv.conff\n    cache 30\n    loop\n    reload\n}\n',
      bugs: [
        { line: 4, why: 'Die Cluster-Domain ist `cluster.local` – mit dem Tippfehler lösen die FQDNs nicht mehr auf.', fixes: ['    kubernetes cluster.locall in-addr.arpa ip6.arpa {', '    kubernetes cluster.local in-addr.arpa ip6.arpa {', '    kubernetes local in-addr.arpa ip6.arpa {'], fix: 1 },
        { line: 5, why: 'Gültige Werte: `disabled`, `insecure`, `verified`.', fixes: ['       pods insecur', '       pods insecure', '       pods enabled'], fix: 1 },
        { line: 8, why: 'Der Pfad `/etc/resolv.conf` ist falsch geschrieben – externe Namen könnten nicht weitergeleitet werden.', fixes: ['    forward . /etc/resolv.conff', '    forward . /etc/resolv.conf', '    forward /etc/resolv.conf'], fix: 1 },
      ],
      hint: 'Domain · pods-Wert · Dateipfad.',
      explain: 'Kleine Tippfehler in der Corefile wirken sofort auf alle Pods.',
    },
  ],
  quiz: [
    {
      id: 'm174-q1', kind: 'choice', concepts: ['kdns.resolv', 'kdns.records'],
      prompt: 'Warum erreicht ein Pod den Service `db` im **eigenen** Namespace schon mit dem Kurznamen `db`?',
      options: [
        { text: 'Die Suchdomäne `<eigener-namespace>.svc.cluster.local` in `/etc/resolv.conf` wird automatisch angehängt.', why: '' },
        { text: 'Weil jeder Pod `/etc/hosts` mit allen Services bekommt.', why: 'Es ist DNS, keine Hosts-Datei.' },
        { text: 'Weil Services global eindeutige Kurznamen haben.', why: 'Namen sind nur je Namespace eindeutig.' },
        { text: 'Weil kube-proxy Namen auflöst.', why: 'kube-proxy kennt nur IPs/Ports.' },
      ],
      correct: 0,
      hint: 'Wer ergänzt den Rest des Namens?',
      explain: 'Der kubelet schreibt die Suchdomänen in die resolv.conf jedes Pods.',
    },
    {
      id: 'm174-q2', kind: 'multi', concepts: ['kdns.core', 'kdns.pods', 'kdns.corefile'],
      prompt: 'Welche Aussagen stimmen?',
      options: [
        { text: 'CoreDNS läuft als Deployment in `kube-system` und ist über den Service `kube-dns` erreichbar.', correct: true, why: 'Standard.' },
        { text: 'Pod-Records heißen wie der Pod-Name.', correct: false, why: 'Sie nutzen die IP mit Bindestrichen.' },
        { text: 'Die Corefile kommt per ConfigMap in die CoreDNS-Pods.', correct: true, why: 'Deshalb ist `kubectl apply` der Änderungsweg.' },
        { text: 'Das `kubernetes`-Plugin erzeugt Service- und (optional) Pod-Records.', correct: true, why: 'Mit der `pods`-Option.' },
        { text: 'Externe Namen löst das `kubernetes`-Plugin auf.', correct: false, why: 'Dafür ist `forward` zuständig.' },
      ],
      hint: 'Deployment, ConfigMap, Plugins.',
      explain: 'Alle Bausteine sind normale Kubernetes-Objekte – und lassen sich so prüfen und ändern.',
    },
    {
      id: 'm174-q3', kind: 'diagnose', concepts: ['kdns.core', 'kdns.corefile', 'kdns.resolv'],
      prompt: 'Keine Namensauflösung im Cluster.',
      scenario: 'In allen Pods ergibt `nslookup web-service.apps` nach einer Weile: „connection timed out; no servers could be reached“. `/etc/resolv.conf` zeigt `nameserver 10.96.0.10`. Der Service `kube-dns` existiert.',
      needClues: 2,
      commands: [
        { label: 'kubectl get endpoints kube-dns -n kube-system', re: '^kubectl get endpoints kube-dns -n kube-system$', out: 'NAME       ENDPOINTS   AGE\nkube-dns   <none>      2d', clue: true },
        { label: 'kubectl get pods -n kube-system -l k8s-app=kube-dns', re: '^kubectl get pods -n kube-system -l k8s-app=kube-dns$', out: 'coredns-…  0/1  CrashLoopBackOff  5', clue: true },
        { label: 'kubectl logs -n kube-system -l k8s-app=kube-dns', re: '^kubectl logs -n kube-system -l k8s-app=kube-dns$', out: '[ERROR] Failed to start CoreDNS: Corefile: Unknown directive …', clue: true },
        { label: 'kubectl get svc web-service -n apps', re: '^kubectl get svc web-service -n apps$', out: 'web-service  ClusterIP  10.107.37.188  80/TCP' },
      ],
      question: 'Was ist die Ursache?',
      options: [
        { text: 'Die CoreDNS-Pods laufen nicht (Corefile-Fehler) – kube-dns hat keine Endpoints, daher Timeout.', why: '' },
        { text: 'Der Service `web-service` fehlt.', why: 'Das ergäbe NXDOMAIN, nicht Timeout – und er existiert.' },
        { text: 'Die Suchdomäne fehlt in resolv.conf.', why: 'Es gäbe NXDOMAIN, keinen Timeout.' },
        { text: 'Der Pod-Bereich überlappt mit dem Service-Bereich.', why: 'Dafür gibt es keinen Hinweis.' },
      ],
      correct: 0,
      hint: 'Timeout vs. NXDOMAIN.',
      explain: 'Timeout = kein Server erreichbar; hier wegen fehlender Endpoints des Service `kube-dns`.',
    },
  ],
  reward: { xp: 680, credits: 200, item: 'Namensschlüssel', lore: 'Services haben Namen, Namespaces sind Subdomains – und CoreDNS hört auf deine Corefile.' },
  summary: [
    'Service-Namen: `svc`, `svc.ns`, `svc.ns.svc`, FQDN `svc.ns.svc.cluster.local`; Namespace = Subdomain.',
    'Pod-Records nur mit `pods insecure` (o. ä.): `10-244-1-5.ns.pod.cluster.local`.',
    '**CoreDNS** (Deployment, 2 Replikate, `kube-system`) hinter dem Service `kube-dns`; Pods tragen ihn in `/etc/resolv.conf` ein, samt Suchdomänen.',
    'Corefile in der ConfigMap `coredns`: Plugins `kubernetes`, `forward`, `cache`, `reload` …; Syntaxfehler → CrashLoop → Cluster-weiter DNS-Ausfall.',
    'Fehlersuche: Timeout (DNS nicht erreichbar) vs. NXDOMAIN (Name unbekannt).',
  ],
}
