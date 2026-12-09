import type { Boss } from '../../core/types'

export const boss03: Boss = {
  zoneId: 'z03',
  name: 'RELAY-WÄCHTER Σ-3',
  tagline: 'Ein Phantom, das Adressen vertauscht und Verbindungen ins Leere leitet.',
  intro: 'Im Relay-Distrikt flackern alle Anzeigen. Der Relay-Wächter vertauscht Ports, verschiebt Labels, versteckt Dienste in fremden Namespaces und blockiert externe Adressen. Nur wer Services, Endpoints, Servicetypen und Namespaces zusammendenkt, findet jede Manipulation. Fehler kosten Integrität – lies die Hinweise und lerne.',
  stages: [
    {
      title: 'Phase 1 · Verbindung abgelehnt',
      story: 'Der Service `shop` hat Endpoints – trotzdem schlägt jede Verbindung fehl. Finde die Ursache.',
      task: {
        id: 'b03-s1', kind: 'diagnose', bossOnly: true, concepts: ['svc.ports', 'svc.endpoints', 'svc.clusterip', 'kubectl.inspect'],
        prompt: 'Untersuche: `kubectl get endpoints shop`, `kubectl describe svc shop`, `kubectl get pods`, `kubectl logs shop-6d4cf56db6-abc12`. Sammle mindestens zwei Befunde.',
        scenario: 'Aufrufe von `http://shop` im Cluster enden mit „connection refused“. Die Pods laufen (`Running`).',
        needClues: 2,
        commands: [
          { label: 'kubectl get pods', re: '^kubectl get pods?$', out: 'NAME                    READY   STATUS    RESTARTS   AGE\nshop-6d4cf56db6-abc12   1/1     Running   0          10m\nshop-6d4cf56db6-def34   1/1     Running   0          10m' },
          { label: 'kubectl get endpoints shop', re: '^kubectl get (endpoints?|ep) shop$', out: 'NAME   ENDPOINTS                         AGE\nshop   10.244.1.3:80,10.244.2.4:80       10m', clue: true },
          { label: 'kubectl describe svc shop', re: '^kubectl describe (svc|service) shop$', out: 'Name:        shop\nSelector:    app=shop\nType:        ClusterIP\nPort:        <unset>  80/TCP\nTargetPort:  80/TCP\nEndpoints:   10.244.1.3:80,10.244.2.4:80', clue: true },
          { label: 'kubectl logs shop-6d4cf56db6-abc12', re: '^kubectl logs shop-6d4cf56db6-abc12$', out: 'Server listening on port 8080', clue: true },
        ],
        question: 'Was ist die Ursache?',
        options: [
          { text: 'Der `targetPort` des Service (80) passt nicht zum Port, auf dem die Anwendung lauscht (8080).', why: '' },
          { text: 'Der Selektor passt nicht zu den Pod-Labels.', why: 'Es gibt Endpoints – der Selektor trifft also.' },
          { text: 'Der Service muss vom Typ LoadBalancer sein.', why: 'Der Typ ist für interne Zugriffe irrelevant.' },
          { text: 'Die Pods sind nicht Ready.', why: 'Sie sind `Running` und werden als Endpoints geführt.' },
        ],
        correct: 0, hint: 'Vergleiche Endpoint-Port und Port in den Logs.', explain: 'Endpoints zeigen Port 80, die App lauscht auf 8080 → connection refused. `targetPort: 8080` setzen.',
      },
    },
    {
      title: 'Phase 2 · Das Tor in den Namespace',
      story: 'Das Deployment `shop` läuft im Namespace `prod`, aber niemand erreicht es. Öffne es mit einem NodePort-Service und beweise es per curl.',
      task: {
        id: 'b03-s2', kind: 'lab', bossOnly: true, concepts: ['svc.nodeport', 'ns.cli', 'svc.purpose'],
        prompt: 'Lege im Namespace `prod` einen NodePort-Service für das Deployment `shop` auf Port 80 an (`kubectl expose … -n prod`) und rufe ihn per `curl http://192.168.49.2:<nodePort>` auf.',
        seed: { namespaces: ['prod'], deployments: [{ name: 'shop', image: 'nginx', replicas: 3, ns: 'prod' }] },
        goals: [
          { text: 'Service `shop` (NodePort, Port 80) existiert im Namespace `prod`', goal: { t: 'svc', name: 'shop', type: 'NodePort', port: 80, ns: 'prod' } },
          { text: 'Der Service hat 3 Endpoints', goal: { t: 'endpoints', svc: 'shop', n: 3, ns: 'prod' } },
          { text: 'Ein `curl` über die Node-IP war erfolgreich', goal: { t: 'curlOk', host: '192.168.49.2' } },
        ],
        solution: ['kubectl expose deployment shop --port=80 --type=NodePort -n prod', 'kubectl get svc -n prod', 'curl http://192.168.49.2:30008'],
        hint: 'Ohne `-n prod` würde `expose` im Namespace `default` nach dem Deployment suchen.',
        explain: 'Der Service muss im selben Namespace liegen wie die Pods. `expose -n prod` erzeugt ihn dort; den NodePort zeigt `get svc -n prod`.',
      },
    },
    {
      title: 'Phase 3 · Das manipulierte Manifest',
      story: 'Der Wächter hat das Service-Manifest verändert. Es wird abgelehnt – drei Fehler.',
      task: {
        id: 'b03-s3', kind: 'yaml', bossOnly: true, concepts: ['svc.ports', 'svc.nodeport', 'ns.basics', 'svc.endpoints'],
        prompt: 'Die Pods tragen `app: shop` und leben im Namespace `prod`. Markiere die drei fehlerhaften Zeilen und wähle die Korrektur.',
        code: 'apiVersion: v1\nkind: Service\nmetadata:\n  name: shop\n  namespace: Prod\nspec:\n  type: NodePort\n  ports:\n  - port: 80\n    nodePort: 3100\n  selector:\n    app: shop-web',
        bugs: [
          { line: 5, why: 'Namespace-Namen sind DNS-Labels: nur Kleinbuchstaben. Der Namespace heißt `prod`.', fixes: ['  namespace: Prod', '  namespace: prod', '  namespace: PROD'], fix: 1 },
          { line: 10, why: 'NodePorts liegen im Bereich 30000–32767.', fixes: ['    nodePort: 3100', '    nodePort: 31000', '    nodePort: 80'], fix: 1 },
          { line: 12, why: 'Der Selektor muss zum Pod-Label `app: shop` passen, sonst gibt es keine Endpoints.', fixes: ['    app: shop-web', '    app: shop', '    name: shop'], fix: 1 },
        ],
        hint: 'Namespace-Schreibweise, Portbereich, Label.',
        explain: 'kleingeschriebener Namespace, nodePort in 30000–32767, Selektor = Pod-Labels.',
      },
    },
    {
      title: 'Phase 4 · Über die Grenze',
      story: 'Ein Pod im Namespace `dev` muss die Datenbank `db` im Namespace `prod` ansprechen – mit dem kürzesten korrekten Namen.',
      task: {
        id: 'b03-s4', kind: 'terminal', bossOnly: true, concepts: ['ns.dns', 'svc.clusterip'],
        prompt: 'Ruf den Service `db` (Port 80) im Namespace `prod` mit `curl` auf – so kurz wie möglich, aber namespace-übergreifend korrekt.',
        accept: ['^curl (-s )?(http://)?db\\.prod(:80)?/?$'],
        example: 'curl http://db.prod',
        output: 'Antwort von Pod db-6d4cf56db6-abc12 (10.244.1.3:80)',
        near: [
          { re: '^curl (-s )?(http://)?db/?$', msg: 'Der Kurzname `db` löst im **eigenen** Namespace (`dev`) auf – dort gibt es keine `db`.' },
          { re: 'db\\.prod\\.svc\\.cluster\\.local', msg: 'Das funktioniert, ist aber nicht der kürzeste Weg: `db.prod` genügt.' },
          { re: 'prod\\.db', msg: 'Die Reihenfolge ist `service.namespace`, nicht umgekehrt.' },
        ],
        hint: 'Format `service.namespace`.',
        explain: '`db.prod` adressiert den Service in `prod`; der FQDN `db.prod.svc.cluster.local` wäre die lange Form.',
      },
    },
    {
      title: 'Phase 5 · Aufräumen mit Augenmaß',
      story: 'Der Namespace `staging` ist veraltet. Entferne ihn – ohne dass `prod` etwas davon merkt. Und prüfe, ob ein Löschen von `kube-system` möglich wäre (Spoiler: nein).',
      task: {
        id: 'b03-s5', kind: 'lab', bossOnly: true, concepts: ['ns.basics', 'ns.quota', 'ns.cli'],
        prompt: 'Sieh dir mit `kubectl get pods -A` an, was wo läuft. Lösche dann den Namespace `staging` (`kubectl delete namespace staging`). `prod` mit seiner Quota und seinem Deployment muss unverändert bleiben.',
        seed: { namespaces: ['staging', 'prod'], deployments: [{ name: 'shop', image: 'nginx', replicas: 2, ns: 'prod' }, { name: 'shop', image: 'nginx', replicas: 1, ns: 'staging' }], quotas: [{ name: 'prod-quota', ns: 'prod', pods: 4 }] },
        goals: [
          { text: 'Der Namespace `staging` ist gelöscht', goal: { t: 'noNs', name: 'staging' } },
          { text: '`shop` in `prod` läuft weiter mit 2 Pods', goal: { t: 'deploy', name: 'shop', image: 'nginx', replicas: 2, ns: 'prod' } },
          { text: 'Die Quota in `prod` (4 Pods) besteht weiter', goal: { t: 'quota', ns: 'prod', pods: 4 } },
        ],
        solution: ['kubectl get pods -A', 'kubectl delete namespace staging', 'kubectl get pods -A'],
        hint: 'Löschen eines Namespace entfernt **alles darin**. Prüfe vorher mit `-A`, was drin liegt.',
        explain: 'Beim Löschen eines Namespace verschwinden alle seine Objekte – deshalb vorher prüfen. Systemnamespaces wie `kube-system` sind vor dem Löschen geschützt.',
      },
    },
    {
      title: 'Phase 6 · Die ewige Adresse',
      story: 'Der Wächter blockiert die externe Adresse: Der LoadBalancer-Service bleibt seit 30 Minuten auf `<pending>`. Der Cluster läuft auf eigenen Servern.',
      task: {
        id: 'b03-s6', kind: 'diagnose', bossOnly: true, concepts: ['svc.lb', 'svc.choose', 'svc.nodeport'],
        prompt: 'Untersuche: `kubectl get svc`, `kubectl describe svc shop`, `kubectl get nodes -o wide`. Sammle mindestens zwei Befunde.',
        scenario: 'Der Service `shop` (Typ LoadBalancer) zeigt EXTERNAL-IP `<pending>`. Der Cluster wurde mit kubeadm auf bare metal installiert.',
        needClues: 2,
        commands: [
          { label: 'kubectl get svc', re: '^kubectl get (svc|services?)$', out: 'NAME   TYPE           CLUSTER-IP     EXTERNAL-IP   PORT(S)        AGE\nshop   LoadBalancer   10.96.14.77    <pending>     80:31622/TCP   30m', clue: true },
          { label: 'kubectl describe svc shop', re: '^kubectl describe (svc|service) shop$', out: 'Name:     shop\nType:     LoadBalancer\nIP:       10.96.14.77\nNodePort: <unset> 31622/TCP\nEndpoints: 10.244.1.3:80,10.244.2.4:80\nEvents:   <none>', clue: true },
          { label: 'kubectl get nodes -o wide', re: '^kubectl get nodes? -o wide$', out: 'NAME      STATUS   ROLES           VERSION   INTERNAL-IP   OS-IMAGE\nbm-cp01   Ready    control-plane   v1.30.2   10.0.0.11     Ubuntu 22.04\nbm-w01    Ready    <none>          v1.30.2   10.0.0.21     Ubuntu 22.04', clue: true },
          { label: 'kubectl get pods -n kube-system', re: '^kubectl get pods? (-n|--namespace)[ =]kube-system$', out: 'NAME                              READY   STATUS    AGE\netcd-bm-cp01                      1/1     Running   2d\nkube-apiserver-bm-cp01            1/1     Running   2d\nkube-controller-manager-bm-cp01   1/1     Running   2d' },
        ],
        question: 'Was ist die Ursache – und wie gehst du vor?',
        options: [
          { text: 'Es gibt keine Cloud-Integration, die einen Load Balancer anlegt. Der NodePort (31622) funktioniert aber bereits; für eine externe IP braucht es eine Lösung wie MetalLB oder einen vorgeschalteten Load Balancer/Ingress.', why: '' },
          { text: 'Die Endpoints sind leer – der Selektor muss korrigiert werden.', why: 'Es gibt zwei Endpoints.' },
          { text: 'Der Service muss auf ClusterIP umgestellt werden, dann bekommt er eine externe IP.', why: 'ClusterIP ist nur intern erreichbar.' },
          { text: 'Warten: Nach 24 Stunden vergibt Kubernetes automatisch eine externe IP.', why: 'Ohne Provider wird nie eine vergeben.' },
        ],
        correct: 0, hint: 'Wer legt den externen LB an? Gibt es ihn hier?', explain: 'LoadBalancer braucht einen Cloud Controller (oder eine Alternative wie MetalLB). Auf bare metal bleibt die externe IP `<pending>`, während NodePort und ClusterIP funktionieren.',
      },
    },
  ],
  victory: 'Der Relay-Wächter zerfällt in einzelne Pakete, die sich ordentlich ihren Endpoints zuordnen. Alle Dienste sind wieder adressierbar: intern, extern und über Namespace-Grenzen. Auf dem Hauptschirm erscheint ein neues Archiv: „Sektor 04 · Manifest-Archiv – Zugang erkannt.“ Dort liegen die Wunschzustände des alten NEXUS.',
  reward: { xp: 420, credits: 180, item: 'Relay-Schlüsselkarte' },
}
