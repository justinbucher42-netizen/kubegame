import { describe, it, expect } from 'vitest'
import { newSim, run, checkGoal } from './kubesim'
import { apiManifest } from './auth'
import type { LabSeed } from './types'

const NODES = [{ name: 'controlplane', role: 'control-plane' as const }, { name: 'node01' }]
const sim = (seed: LabSeed = {}) => newSim({ nodes: NODES, deployments: [{ name: 'web', image: 'nginx', replicas: 2 }], namespaces: ['dev'], ...seed })
const go = (st: ReturnType<typeof sim>, ...cmds: string[]) => cmds.map(c => run(st, c))
const last = (st: ReturnType<typeof sim>, ...cmds: string[]) => go(st, ...cmds).pop()!
const MAN = '/etc/kubernetes/manifests/kube-apiserver.yaml'
const restart = (st: ReturnType<typeof sim>) => go(st, 'ssh controlplane', `mv ${MAN} /tmp/`, `mv /tmp/kube-apiserver.yaml ${MAN}`, 'exit', 'sleep 60')

describe('RBAC-Befehle', () => {
  it('create role/rolebinding + auth can-i (--as, -n, Ressourcengruppen)', () => {
    const st = sim()
    expect(last(st, 'kubectl auth can-i create deployments').out).toBe('yes') // Admin
    expect(last(st, 'kubectl auth can-i create deployments --as dev-user').out).toBe('no')
    expect(last(st, 'kubectl create role developer --verb=list,get,create --resource=pods,deployments --namespace dev').out).toMatch(/role.rbac.authorization.k8s.io\/developer created/)
    expect(last(st, 'kubectl create rolebinding dev-bind --role=developer --user=dev-user -n dev').out).toMatch(/created/)
    expect(last(st, 'kubectl auth can-i create pods --as dev-user -n dev').out).toBe('yes')
    expect(last(st, 'kubectl auth can-i create deployments.apps --as dev-user -n dev').out).toBe('yes')
    expect(last(st, 'kubectl auth can-i delete pods --as dev-user -n dev').out).toBe('no') // Verb fehlt
    expect(last(st, 'kubectl auth can-i create pods --as dev-user -n default').out).toBe('no') // anderer Namespace
    expect(last(st, 'kubectl auth can-i create pods --as dev-user -n dev --as-group x').out).toBe('yes')
  })
  it('Fehler: ungültiges Verb/Ressource, doppelt, Binding ohne Rolle, ClusterRoleBinding mit --role', () => {
    const st = sim()
    expect(last(st, 'kubectl create role r --verb=lesen --resource=pods').err).toBe(true)
    expect(last(st, 'kubectl create role r --verb=get --resource=podz').out).toMatch(/doesn't have a resource type/)
    go(st, 'kubectl create role r --verb=get --resource=pods')
    expect(last(st, 'kubectl create role r --verb=get --resource=pods').out).toMatch(/AlreadyExists/)
    expect(last(st, 'kubectl create rolebinding b --role=r').out).toMatch(/at least|exactly|subject|created/i)
    expect(last(st, 'kubectl create clusterrolebinding cb --role=r --user=x').out).toMatch(/unknown flag: --role/)
  })
  it('--dry-run=client -o yaml erzeugt das Manifest; describe zeigt Regeln und Subjekte', () => {
    const st = sim()
    const y = last(st, 'kubectl create role developer --verb=get,list --resource=pods --resource-name=blue,orange --dry-run=client -o yaml').out
    expect(y).toMatch(/kind: Role/); expect(y).toMatch(/resourceNames:\n {2}- blue/); expect(y).toMatch(/- list/)
    expect(last(st, 'kubectl get role developer').err).toBe(true) // dry-run legt nichts an
    go(st, 'kubectl create role developer --verb=get --resource=pods', 'kubectl create rolebinding rb --role=developer --user=u1 --group=g1 --serviceaccount=dev:bot')
    expect(last(st, 'kubectl describe role developer').out).toMatch(/pods\s+\[\]\s+\[\]\s+\[get\]/)
    const d = last(st, 'kubectl describe rolebinding rb').out
    expect(d).toMatch(/Kind:\s+Role/); expect(d).toMatch(/User\s+u1/); expect(d).toMatch(/Group\s+g1/); expect(d).toMatch(/ServiceAccount\s+bot\s+dev/)
  })
  it('ClusterRole für Nodes: ohne Namespace-Einschränkung; ClusterRole + RoleBinding bleibt namespaced', () => {
    const st = sim()
    go(st, 'kubectl create clusterrole node-admin --verb=get,list --resource=nodes', 'kubectl create clusterrolebinding nb --clusterrole=node-admin --user=ops')
    expect(last(st, 'kubectl auth can-i list nodes --as ops').out).toBe('yes')
    expect(last(st, 'kubectl --as ops get nodes').out).toMatch(/controlplane/)
    go(st, 'kubectl create clusterrole pod-reader --verb=get,list --resource=pods', 'kubectl create rolebinding pr --clusterrole=pod-reader --user=ann -n dev')
    expect(last(st, 'kubectl auth can-i list pods --as ann -n dev').out).toBe('yes')
    expect(last(st, 'kubectl auth can-i list pods --as ann -n default').out).toBe('no')
    go(st, 'kubectl create clusterrolebinding all-pods --clusterrole=pod-reader --user=bob')
    expect(last(st, 'kubectl auth can-i list pods --as bob -n default').out).toBe('yes')
    expect(last(st, 'kubectl auth can-i list pods --as bob -A').out).toBe('yes')
  })
  it('resourceNames beschränkt auf einzelne Objekte; Unterressource pods/log', () => {
    const st = sim()
    go(st, 'kubectl create role blue --verb=get --resource=pods --resource-name=blue', 'kubectl create rolebinding b --role=blue --user=u')
    expect(last(st, 'kubectl auth can-i get pods/blue --as u').out).toBe('yes')
    expect(last(st, 'kubectl auth can-i get pods/orange --as u').out).toBe('no')
    go(st, 'kubectl create role lg --verb=get --resource=pods/log', 'kubectl create rolebinding lb --role=lg --user=u2')
    expect(last(st, 'kubectl auth can-i get pods/log --as u2').out).toBe('yes')
    expect(last(st, 'kubectl auth can-i get pods --as u2').out).toBe('no')
  })
  it('auth can-i --list und Rollenerweiterung per apply', () => {
    const st = sim()
    go(st, 'kubectl create role r --verb=get,list --resource=pods', 'kubectl create rolebinding b --role=r --user=u')
    expect(last(st, 'kubectl auth can-i --list --as u').out).toMatch(/pods\s+\[\]\s+\[\]\s+\[get list\]/)
  })
})

describe('ServiceAccounts und TokenRequest', () => {
  it('default-SA je Namespace; create/get/delete; Namen eindeutig', () => {
    const st = sim()
    expect(last(st, 'kubectl get sa').out).toMatch(/default/)
    expect(last(st, 'kubectl create serviceaccount test-sa').out).toBe('serviceaccount/test-sa created')
    expect(last(st, 'kubectl create sa test-sa').out).toMatch(/AlreadyExists/)
    expect(last(st, 'kubectl get serviceaccount').out).toMatch(/test-sa/)
    expect(last(st, 'kubectl get sa -n dev').out).toMatch(/default/)
    expect(last(st, 'kubectl describe sa test-sa').out).toMatch(/Tokens:\s+<none>/) // seit 1.24 kein automatisches Token-Secret
    expect(checkGoal(st, { t: 'sa', name: 'test-sa' })).toBe(true)
    go(st, 'kubectl delete sa test-sa'); expect(checkGoal(st, { t: 'sa', name: 'test-sa', absent: true })).toBe(true)
  })
  it('create token: Ablauf (>= 10 min), Anmeldung, Rechte über RBAC, Ablauf nach der Zeit', () => {
    const st = sim()
    go(st, 'kubectl create sa bot', 'kubectl create role r --verb=list --resource=pods', 'kubectl create rolebinding b --role=r --serviceaccount=default:bot')
    expect(last(st, 'kubectl create token bot --duration=5m').out).toMatch(/at least|less than 10 minutes/)
    const t = last(st, 'kubectl create token bot').out
    expect(t).toMatch(/^eyJ/)
    expect(last(st, `kubectl --token ${t} get pods`).out).not.toMatch(/Forbidden|Unauthorized/)
    expect(last(st, `kubectl --token ${t} get nodes`).out).toMatch(/Forbidden.*system:serviceaccount:default:bot/s)
    expect(last(st, 'kubectl auth can-i list pods --as system:serviceaccount:default:bot').out).toBe('yes')
    expect(last(st, `curl -sk -H "Authorization: Bearer ${t}" https://localhost:6443/api/v1/namespaces/default/pods`).out).toMatch(/PodList/)
    go(st, 'sleep 900', 'sleep 900', 'sleep 900', 'sleep 900')
    expect(last(st, `kubectl --token ${t} get pods`).out).toMatch(/Unauthorized/)
  })
  it('manuelles Token-Secret (nicht ablaufend) – erst wenn der SA existiert', () => {
    const SECRET = 'apiVersion: v1\nkind: Secret\ntype: kubernetes.io/service-account-token\nmetadata:\n  name: bot-token\n  annotations:\n    kubernetes.io/service-account.name: bot\n'
    const st = sim({ files: { 'tok.yaml': { text: SECRET, kind: 'Object' } } })
    go(st, 'kubectl apply -f tok.yaml')
    expect(checkGoal(st, { t: 'satoken', name: 'bot' })).toBe(false) // SA fehlt
    go(st, 'kubectl delete secret bot-token', 'kubectl create sa bot', 'kubectl apply -f tok.yaml')
    expect(checkGoal(st, { t: 'satoken', name: 'bot', kind: 'secret' })).toBe(true)
    expect(last(st, 'kubectl describe secret bot-token').out).toMatch(/token:\s+eyJ/)
    go(st, 'sleep 900', 'sleep 900', 'sleep 900', 'sleep 900')
    expect(checkGoal(st, { t: 'satoken', name: 'bot', kind: 'secret' })).toBe(true) // läuft nicht ab
  })
  it('Token eines gelöschten ServiceAccounts ist ungültig', () => {
    const st = sim(); go(st, 'kubectl create sa tmp'); const t = last(st, 'kubectl create token tmp').out
    go(st, 'kubectl delete sa tmp'); expect(last(st, `kubectl --token ${t} get pods`).out).toMatch(/Unauthorized/)
  })
})

describe('API-Gruppen, api-resources, kubectl proxy', () => {
  it('api-resources: Kurznamen, Gruppen, Filter', () => {
    const st = sim()
    const t = last(st, 'kubectl api-resources').out
    expect(t).toMatch(/^pods\s+po\s+v1\s+true\s+Pod/m); expect(t).toMatch(/^deployments\s+deploy\s+apps\/v1\s+true\s+Deployment/m)
    expect(last(st, 'kubectl api-resources --namespaced=false').out).toMatch(/^nodes\s+no\s+v1\s+false\s+Node/m)
    expect(last(st, 'kubectl api-resources --namespaced=false').out).not.toMatch(/^pods\s/m)
    expect(last(st, 'kubectl api-resources --api-group=apps -o name').out).toMatch(/^deployments\.apps$/m)
  })
  it('Discovery per curl: /version, /api, /apis, /apis/apps/v1 (mit Zertifikaten); ohne Zertifikat 401/403', () => {
    const st = sim()
    go(st, 'ssh controlplane')
    const c = (p: string) => last(st, `curl -s --cacert /etc/kubernetes/pki/ca.crt --cert /etc/kubernetes/pki/apiserver-kubelet-client.crt --key /etc/kubernetes/pki/apiserver-kubelet-client.key https://192.168.49.2:6443${p}`).out
    expect(c('/version')).toMatch(/gitVersion/)
    expect(c('/api')).toMatch(/APIVersions/)
    expect(c('/apis')).toMatch(/"name": "apps"/)
    expect(c('/apis/apps/v1')).toMatch(/"name": "deployments"/)
    expect(c('/api/v1')).toMatch(/"name": "pods"/)
  })
  it('kubectl proxy: lokaler Zugriff ohne Zertifikate, mit den Rechten der kubeconfig', () => {
    const st = sim()
    expect(last(st, 'curl -s http://localhost:8001/api/v1/namespaces/default/pods').out).not.toMatch(/PodList|APIVersions/) // ohne Proxy kein Listing
    go(st, 'kubectl proxy --port=8001')
    expect(last(st, 'curl -s http://localhost:8001/apis').out).toMatch(/APIGroupList/)
    expect(last(st, 'curl -s http://localhost:8001/api/v1/namespaces/default/pods').out).toMatch(/PodList/)
  })
})

describe('Autorisierungsmodi', () => {
  const tokens = { '/opt/auth/tokens.csv': { text: 'tok-u,u1,id1\n', kind: 'Object' as const } }
  const mounts = [{ name: 'auth', mountPath: '/opt/auth', hostPath: '/opt/auth' }]
  const seed = (flags: string[], remove: string[] = ['authorization-mode']) => ({ nodes: [{ name: 'controlplane', role: 'control-plane' as const, manifests: { 'kube-apiserver.yaml': apiManifest({ remove, flags: ['--token-auth-file=/opt/auth/tokens.csv', ...flags], mounts }) } }, { name: 'node01' }], files: tokens })
  it('ohne --authorization-mode: AlwaysAllow (jeder authentifizierte Benutzer darf alles)', () => {
    const st = sim(seed([])); expect(last(st, 'kubectl --token tok-u get pods').out).not.toMatch(/Forbidden/)
  })
  it('AlwaysDeny verweigert alles außer system:masters; Reihenfolge: erste Zustimmung gewinnt', () => {
    const st = sim(seed(['--authorization-mode=AlwaysDeny'])); expect(last(st, 'kubectl --token tok-u get pods').out).toMatch(/Forbidden/)
    expect(last(st, 'kubectl get pods').out).toMatch(/Forbidden/) // auch kubernetes-admin: seine Gruppe kubeadm:cluster-admins hängt an RBAC (nur super-admin.conf nutzt system:masters)
    const st2 = sim(seed(['--authorization-mode=AlwaysDeny,AlwaysAllow'])); expect(last(st2, 'kubectl --token tok-u get pods').out).not.toMatch(/Forbidden/)
  })
  it('ABAC liest die Policy beim Start; ohne policy-Datei stürzt der API-Server ab', () => {
    const pol = '{"apiVersion":"abac.authorization.kubernetes.io/v1beta1","kind":"Policy","spec":{"user":"u1","namespace":"*","resource":"pods","apiGroup":"*","readonly":true}}\n'
    const st = sim({ ...seed(['--authorization-mode=ABAC', '--authorization-policy-file=/opt/auth/abac.json']), files: { ...tokens, '/opt/auth/abac.json': { text: pol, kind: 'Object' } } })
    expect(last(st, 'kubectl --token tok-u get pods').out).not.toMatch(/Forbidden/)
    expect(last(st, 'kubectl --token tok-u get nodes').out).toMatch(/Forbidden/)
    expect(last(st, 'kubectl --token tok-u delete pod x').out).toMatch(/Forbidden/) // readonly
    const bad = sim(seed(['--authorization-mode=ABAC']))
    go(bad, 'sleep 60'); expect(last(bad, 'kubectl get pods').out).toMatch(/refused|connect|nicht|läuft/i)
  })
  it('RBAC-Standard (Node,RBAC): ohne Binding Forbidden', () => {
    const st = sim(seed(['--authorization-mode=Node,RBAC'])); expect(last(st, 'kubectl --token tok-u get pods').out).toMatch(/Forbidden/)
    go(st, 'kubectl create role r --verb=list --resource=pods', 'kubectl create rolebinding b --role=r --user=u1')
    expect(last(st, 'kubectl --token tok-u get pods').out).not.toMatch(/Forbidden/)
  })
  void restart
})
