import type { Boss } from '../../core/types'
import { OBJ, WEAVE } from './shared'
import { DEFAULT_COREFILE } from '../../core/knet'

const GPU_NODES = [{ name: 'controlplane', role: 'control-plane' as const }, { name: 'node01' }, { name: 'node02', taints: ['gpu=true:NoSchedule'] }]
const CM = (corefile: string) => OBJ(`apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: coredns\n  namespace: kube-system\ndata:\n  Corefile: |\n${corefile.trimEnd().split('\n').map(l => '    ' + l).join('\n')}\n`)
const BAD = DEFAULT_COREFILE.replace('kubernetes cluster', 'kubernetess cluster')
const ING = OBJ(`apiVersion: networking.k8s.io/v1\nkind: Ingress\nmetadata:\n  name: shop\nspec:\n  rules:\n  - host: myonlinestore.com\n    http:\n      paths:\n      - path: /wear\n        pathType: Prefix\n        backend:\n          service:\n            name: wear-service\n            port:\n              number: 80\n      - path: /watch\n        pathType: Prefix\n        backend:\n          service:\n            name: watch-service\n            port:\n              number: 80\n`)

export const boss17: Boss = {
  zoneId: 'z17',
  name: 'MESH-KERN-HÜTER FLUX-17',
  tagline: 'Vom Plug-in bis zum Eingangstor – jedes Paket kennt seinen Weg, wenn du die Regeln kennst.',
  intro: 'Im Mesh-Kern pulsiert **Flux-17**. Er prüft die ganze Kette: ein **Pod-Netz** über CNI/Weave, **Service-Regeln** von kube-proxy, **DNS** durch CoreDNS und den **Eingang** über Ingress. Fällt ein Glied aus, steht der Cluster.',
  stages: [
    {
      title: 'Phase 1 · Netz auf allen Nodes',
      story: 'Neue Pods bleiben in ContainerCreating. Das Add-on `weave-net.yaml` liegt bereit – aber es läuft nicht überall.',
      task: {
        id: 'b17-s1', kind: 'lab', bossOnly: true, concepts: ['cni.gate', 'cni.dirs', 'weave.deploy'],
        prompt: 'Installiere Weave so, dass **alle** Nodes ein Plug-in haben (`weave-net.yaml` toleriert den GPU-Taint nicht; `weave-net-tolerations.yaml` schon). Danach muss das Deployment `web` (2 Replikate) laufen.',
        seed: { nodes: GPU_NODES, knet: { cni: 'none' }, deployments: [{ name: 'web', image: 'nginx', replicas: 2, labels: { app: 'web' } }], files: { 'weave-net.yaml': OBJ(WEAVE(false)), 'weave-net-tolerations.yaml': OBJ(WEAVE(true)) } },
        goals: [
          { text: 'Plug-in auf allen Nodes', goal: { t: 'kcni' } },
          { text: 'web läuft mit 2 Replikaten', goal: { t: 'deploy', name: 'web', replicas: 2 } },
          { text: 'Ursache am Node geprüft', goal: { t: 'ran', re: '^kubectl get pods -n kube-system' } },
        ],
        solution: ['kubectl get pods', 'kubectl apply -f weave-net.yaml', 'kubectl get pods -n kube-system -o wide', 'kubectl apply -f weave-net-tolerations.yaml', 'kubectl get pods -n kube-system', 'kubectl get pods'],
        hint: 'Prüfe, auf welchen Nodes kein weave-net-Pod läuft – Taints.',
        explain: 'DaemonSet-Pods folgen den Taint-Regeln. Die Toleration `operator: Exists` deckt alle ab.',
      },
    },
    {
      title: 'Phase 2 · Die stumme Service-IP',
      story: 'Verbindungen zu `api-svc` scheitern mit *Connection refused*, obwohl der Service existiert.',
      task: {
        id: 'b17-s2', kind: 'diagnose', bossOnly: true, concepts: ['svc.debug', 'svc.virtual', 'svc.proxy'],
        prompt: 'Finde die Ursache.',
        scenario: 'Service `api-svc` (ClusterIP 10.96.40.7:80, Selector `app=api`). Die Pods des Deployments laufen und sind `Ready`. `curl 10.96.40.7` aus einem Pod: *Connection refused*.',
        needClues: 2,
        commands: [
          { label: 'kubectl get endpoints api-svc', re: '^kubectl get endpoints api-svc$', out: 'api-svc   <none>', clue: true },
          { label: 'kubectl get pods --show-labels', re: '^kubectl get pods --show-labels$', out: 'api-xyz  1/1  Running  app=api-v2', clue: true },
          { label: 'iptables -t nat -L -n | grep api-svc', re: '^iptables -t nat -L -n \\| grep api-svc$', out: 'KUBE-SVC-…  tcp  10.96.40.7  /* default/api-svc cluster IP */ tcp dpt:80\n(kein KUBE-SEP / DNAT-Ziel)', clue: true },
          { label: 'kubectl get nodes', re: '^kubectl get nodes$', out: 'alle Ready' },
        ],
        question: 'Was ist die Ursache?',
        options: [
          { text: 'Der Selector `app=api` passt nicht zu `app=api-v2`: keine Endpoints, kube-proxy legt kein DNAT-Ziel an.', why: '' },
          { text: 'kube-proxy läuft nicht.', why: 'Die Service-Regel existiert.' },
          { text: 'Der Service ist ein NodePort.', why: 'Er ist ein ClusterIP-Service.' },
          { text: 'Die Service-IP gehört zum Pod-Netz.', why: 'Kein Hinweis darauf.' },
        ],
        correct: 0,
        hint: 'Endpoints und Labels.',
        explain: 'Die Regel zur Service-IP gibt es, aber ohne Ziel dahinter.',
      },
    },
    {
      title: 'Phase 3 · DNS im Dunkeln',
      story: 'Nach einer Änderung an der CoreDNS-ConfigMap löst im Cluster nichts mehr auf.',
      task: {
        id: 'b17-s3', kind: 'lab', bossOnly: true, concepts: ['kdns.corefile', 'kdns.core', 'kdns.records'],
        prompt: 'Lies das CoreDNS-Log, repariere `coredns-cm.yaml` und wende sie an. Danach muss `web-service.apps` aus dem Pod `test` wieder auflösen.',
        seed: { nodes: [{ name: 'minikube', role: 'control-plane' }], namespaces: ['apps'], knet: { cni: 'bridge', dns: { corefile: BAD } }, barePods: [{ name: 'test', image: 'busybox' }, { name: 'web', image: 'nginx', ns: 'apps', labels: { app: 'web' } }], services: [{ name: 'web-service', ns: 'apps', port: 80, selector: { app: 'web' } }], files: { 'coredns-cm.yaml': CM(BAD) } },
        goals: [
          { text: 'Log gelesen', goal: { t: 'ran', re: '^kubectl logs -n kube-system -l k8s-app=kube-dns' } },
          { text: 'Corefile gültig', goal: { t: 'kcore', ok: true } },
          { text: '`web-service.apps` löst auf', goal: { t: 'kdns', from: 'test', name: 'web-service.apps', svc: 'web-service', svcNs: 'apps' } },
        ],
        solution: ['kubectl logs -n kube-system -l k8s-app=kube-dns', "sed -i 's/kubernetess/kubernetes/' coredns-cm.yaml", 'kubectl apply -f coredns-cm.yaml', 'kubectl exec test -- nslookup web-service.apps'],
        hint: 'Die unbekannte Direktive steht im Log.',
        explain: 'Ein Tippfehler in der Corefile lässt CoreDNS nicht starten – und damit jede Auflösung im Cluster scheitern.',
      },
    },
    {
      title: 'Phase 4 · Der Eingang',
      story: 'Der Ingress `shop` ist vorbereitet – `/wear` und `/watch` sollen über den Controller erreichbar sein.',
      task: {
        id: 'b17-s4', kind: 'lab', bossOnly: true, concepts: ['ing.paths', 'ing.ctrl', 'ing.why'],
        prompt: 'Wende `ingress-paths.yaml` an. `/watch` liefert 503 – stelle den fehlenden Service bereit (Deployment `watch`, Port 80), bis beide Pfade antworten.',
        seed: { nodes: [{ name: 'controlplane', role: 'control-plane' }, { name: 'node01' }], knet: { cni: 'bridge', ingress: true }, deployments: [{ name: 'wear', image: 'nginx', replicas: 2, labels: { app: 'wear' } }, { name: 'watch', image: 'nginx', replicas: 1, labels: { app: 'watch' } }, { name: 'nginx-ingress-controller', image: 'nginx-ingress-controller', replicas: 1, labels: { name: 'nginx-ingress' } }], services: [{ name: 'wear-service', port: 80, selector: { app: 'wear' } }, { name: 'nginx-ingress', type: 'NodePort', port: 80, nodePort: 30080, selector: { name: 'nginx-ingress' } }], files: { 'ingress-paths.yaml': ING } },
        goals: [
          { text: 'Ingress angelegt', goal: { t: 'king', name: 'shop', host: 'myonlinestore.com', path: '/watch', svc: 'watch-service' } },
          { text: '/wear antwortet', goal: { t: 'kreq', cmd: 'curl -H "Host: myonlinestore.com" http://192.168.49.3:30080/wear', has: 'wear-service' } },
          { text: '/watch antwortet', goal: { t: 'kreq', cmd: 'curl -H "Host: myonlinestore.com" http://192.168.49.3:30080/watch', has: 'watch-service' } },
        ],
        solution: ['kubectl apply -f ingress-paths.yaml', 'kubectl describe ingress shop', 'kubectl expose deployment watch --name=watch-service --port=80', 'curl -H "Host: myonlinestore.com" http://192.168.49.3:30080/wear', 'curl -H "Host: myonlinestore.com" http://192.168.49.3:30080/watch'],
        hint: '`describe ingress` zeigt den Fehler.',
        explain: '503 heißt: Regel gefunden, Backend fehlt. Mit dem Service ist die Kette komplett.',
      },
    },
    {
      title: 'Phase 5 · Der Weg einer Anfrage',
      story: 'Zum Abschluss: Bringe den Weg eines Browser-Aufrufs bis in den Pod in Ordnung.',
      task: {
        id: 'b17-s5', kind: 'order', bossOnly: true, concepts: ['ing.ctrl', 'svc.proxy', 'kdns.resolv', 'cni.runtime'],
        prompt: 'Ein Besucher ruft `myonlinestore.com/wear` auf. Ordne die Stationen.',
        items: ['DNS löst `myonlinestore.com` auf die Node-IP auf', 'Die Anfrage erreicht den NodePort des Ingress-Controllers', 'Der Controller wählt per Host/Pfad den Service `wear-service`', 'kube-proxy schreibt die Service-IP per DNAT auf eine Pod-IP um', 'Das Pod-Netz (CNI) stellt das Paket dem Pod zu'],
        hint: 'Außen nach innen.',
        explain: 'DNS → NodePort → Ingress-Regel → Service-Regel (kube-proxy) → Pod-Netz (CNI): alle fünf Mission-Themen in einer Kette.',
      },
    },
  ],
  victory: 'Flux-17 verglüht in einem Regen aus Paketen – und jedes findet sein Ziel. Du kennst jetzt die ganze Kette: Plug-in, Pod-Netz, Service-Regeln, Cluster-DNS und den Eingang. Das Mesh trägt.',
  reward: { xp: 1200, credits: 360, item: 'Mesh-Siegel' },
}
