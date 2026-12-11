import { describe, it, expect } from 'vitest'
import { newSim, run } from './kubesim'
import { apiManifest } from './auth'
import type { LabSeed } from './types'

const NODES = [{ name: 'controlplane', role: 'control-plane' as const }, { name: 'node01' }]
const sim = (seed: LabSeed = {}) => newSim({ nodes: NODES, ...seed })
const go = (st: ReturnType<typeof sim>, ...cmds: string[]) => cmds.map(c => run(st, c))
const last = (st: ReturnType<typeof sim>, ...cmds: string[]) => go(st, ...cmds).pop()!

describe('openssl: Schlüssel, CSR, Zertifikate', () => {
  it('genrsa/rsa -pubout/req -new erzeugen PEM-Dateien', () => {
    const st = sim()
    expect(last(st, 'openssl genrsa -out bank.key 2048').err).toBeFalsy()
    expect(st.files['bank.key'].text).toMatch(/BEGIN PRIVATE KEY/)
    expect(last(st, 'openssl rsa -in bank.key -pubout > bank-key.pem').out).toBe('writing RSA key')
    expect(st.files['bank-key.pem'].text).toMatch(/BEGIN PUBLIC KEY/)
    go(st, 'openssl req -new -key bank.key -out bank.csr -subj "/C=US/ST=CA/O=MyOrg, Inc./CN=mydomain.com"')
    expect(st.files['bank.csr'].text).toMatch(/CERTIFICATE REQUEST/)
    expect(last(st, 'openssl req -in bank.csr -noout -subject').out).toBe('subject=C = US, ST = CA, O = MyOrg, Inc., CN = mydomain.com')
  })
  it('1024-Bit-Schlüssel erhalten einen Hinweis, zu kleine werden abgelehnt', () => {
    const st = sim()
    expect(last(st, 'openssl genrsa -out a.key 1024').out).toMatch(/unsicher/)
    expect(last(st, 'openssl genrsa -out b.key 256').err).toBe(true)
  })
  it('req ohne -subj, ohne Schlüssel, mit kaputtem Subject', () => {
    const st = sim(); go(st, 'openssl genrsa -out a.key 2048')
    expect(last(st, 'openssl req -new -key a.key -out a.csr').out).toMatch(/-subj/)
    expect(last(st, 'openssl req -new -key nope.key -out a.csr -subj "/CN=x"').err).toBe(true)
    expect(last(st, 'openssl req -new -key a.key -out a.csr -subj "CN=x"').out).toMatch(/format/)
  })
  it('selbstsigniertes Zertifikat wird von verify abgelehnt, CA-signiertes akzeptiert', () => {
    const st = sim()
    go(st, 'openssl genrsa -out ca.key 2048', 'openssl req -x509 -new -nodes -key ca.key -days 365 -out ca.crt -subj "/CN=MyCA"', 'openssl genrsa -out web.key 2048', 'openssl req -new -key web.key -out web.csr -subj "/CN=web.example.com"')
    // selbstsigniert
    go(st, 'openssl req -x509 -new -nodes -key web.key -days 30 -out fake.crt -subj "/CN=web.example.com"')
    const bad = last(st, 'openssl verify -CAfile ca.crt fake.crt'); expect(bad.out).toMatch(/error 18|error 20/); expect(bad.err).toBe(true)
    // Signatur ohne -CAcreateserial scheitert, mit gelingt
    expect(last(st, 'openssl x509 -req -in web.csr -CA ca.crt -CAkey ca.key -out web.crt').out).toMatch(/CAcreateserial/)
    expect(last(st, 'openssl x509 -req -in web.csr -CA ca.crt -CAkey ca.key -CAcreateserial -out web.crt -days 365').out).toMatch(/subject=CN = web.example.com/)
    expect(last(st, 'openssl verify -CAfile ca.crt web.crt').out).toBe('web.crt: OK')
    expect(last(st, 'openssl x509 -in web.crt -noout -issuer').out).toBe('issuer=CN = MyCA')
  })
  it('falscher CA-Schlüssel, Hostname-Prüfung, SAN nur über -extfile', () => {
    const st = sim()
    go(st, 'openssl genrsa -out ca.key 2048', 'openssl req -x509 -new -key ca.key -out ca.crt -subj "/CN=CA"', 'openssl genrsa -out other.key 2048', 'openssl genrsa -out s.key 2048',
      'openssl req -new -key s.key -out s.csr -subj "/CN=svc" -addext "subjectAltName=DNS:svc.local"')
    expect(last(st, 'openssl x509 -req -in s.csr -CA ca.crt -CAkey other.key -CAcreateserial -out s.crt').out).toMatch(/do not match/)
    go(st, 'openssl x509 -req -in s.csr -CA ca.crt -CAkey ca.key -CAcreateserial -out s.crt')
    expect(last(st, 'openssl x509 -in s.crt -noout -ext subjectAltName').out).toMatch(/keine SANs/)   // SAN der CSR wird ohne -copy_extensions nicht übernommen
    go(st, 'openssl x509 -req -in s.csr -CA ca.crt -CAkey ca.key -CAcreateserial -copy_extensions copy -out s2.crt')
    expect(last(st, 'openssl x509 -in s2.crt -noout -ext subjectAltName').out).toMatch(/DNS:svc.local/)
    expect(last(st, 'openssl verify -CAfile ca.crt -verify_hostname other.local s2.crt').out).toMatch(/Hostname mismatch/)
  })
  it('x509 -text zeigt Subject, Issuer, Gültigkeit; Schlüsseldatei ist kein Zertifikat', () => {
    const st = sim(); go(st, 'openssl genrsa -out k.key 2048', 'openssl req -x509 -new -key k.key -days 10 -out c.crt -subj "/O=Org/CN=me"')
    const t = last(st, 'openssl x509 -in c.crt -text -noout').out
    expect(t).toMatch(/Subject: O = Org, CN = me/); expect(t).toMatch(/CA:TRUE/); expect(t).toMatch(/Not After : Jun 11 09:00:\d\d 2026 GMT/)
    expect(last(st, 'openssl x509 -in k.key -text -noout').err).toBe(true)
    expect(last(st, 'openssl x509 -in c.crt -noout -checkend 86400').out).toBe('Certificate will not expire')
    expect(last(st, 'openssl x509 -in c.crt -noout -checkend 2592000').out).toBe('Certificate will expire')
  })
  it('abgelaufene Zertifikate werden nach Ablauf der simulierten Zeit abgelehnt', () => {
    const st = sim(); go(st, 'openssl genrsa -out ca.key 2048', 'openssl req -x509 -new -key ca.key -days 1 -out ca.crt -subj "/CN=CA"')
    expect(last(st, 'openssl verify -CAfile ca.crt ca.crt').out).toMatch(/OK/)
    go(st, 'sleep 900'); st.t += 90000
    expect(last(st, 'openssl verify -CAfile ca.crt ca.crt').out).toMatch(/expired/)
  })
})

describe('Cluster-PKI auf der Control Plane', () => {
  it('kubeadm-Layout, Zertifikatsinhalte, Worker nur mit ca.crt', () => {
    const st = sim(); go(st, 'ssh controlplane')
    expect(last(st, 'ls /etc/kubernetes/pki').out).toMatch(/apiserver\.crt.*apiserver\.key.*ca\.crt.*etcd.*sa\.key/s)
    expect(last(st, 'ls /etc/kubernetes/pki/etcd').out).toMatch(/ca\.crt.*server\.crt/s)
    const t = last(st, 'openssl x509 -in /etc/kubernetes/pki/apiserver.crt -text -noout').out
    expect(t).toMatch(/Issuer: CN = kubernetes/); expect(t).toMatch(/Subject: CN = kube-apiserver/); expect(t).toMatch(/DNS:kubernetes\.default\.svc/); expect(t).toMatch(/IP Address:10\.96\.0\.1/)
    expect(last(st, 'openssl verify -CAfile /etc/kubernetes/pki/ca.crt /etc/kubernetes/pki/apiserver.crt').out).toMatch(/: OK/)
    // der etcd hat eine eigene CA
    expect(last(st, 'openssl verify -CAfile /etc/kubernetes/pki/ca.crt /etc/kubernetes/pki/etcd/server.crt').out).toMatch(/error 20/)
    expect(last(st, 'openssl verify -CAfile /etc/kubernetes/pki/etcd/ca.crt /etc/kubernetes/pki/etcd/server.crt').out).toMatch(/: OK/)
    go(st, 'exit', 'ssh node01')
    expect(last(st, 'ls /etc/kubernetes/pki').out).toBe('ca.crt')
    expect(last(st, 'ls /var/lib/kubelet/pki').out).toMatch(/kubelet-client-current\.pem/)
  })
})

describe('kube-apiserver: Manifest, Neustart, Abstürze', () => {
  const NEWTOK = 'echo "abc123,user1,u0001" > /tmp/users/user-token-details.csv'
  it('Standard-Manifest ist lesbar und enthält die Sicherheits-Flags', () => {
    const st = sim(); go(st, 'ssh controlplane')
    const t = last(st, 'cat /etc/kubernetes/manifests/kube-apiserver.yaml').out
    expect(t).toMatch(/--authorization-mode=Node,RBAC/); expect(t).toMatch(/--client-ca-file=\/etc\/kubernetes\/pki\/ca\.crt/)
    expect(last(st, 'ls /etc/kubernetes/manifests').out.split('  ').filter(x => x === 'kube-apiserver.yaml').length).toBe(1)
  })
  it('unbekanntes Flag (basic-auth-file) lässt den API-Server abstürzen; Reparatur startet ihn neu', () => {
    const st = sim(); go(st, 'ssh controlplane', 'cat /etc/kubernetes/manifests/kube-apiserver.yaml')
    go(st, "sed -i 's#- --secure-port=6443#- --secure-port=6443\\n    - --basic-auth-file=/tmp/users/u.csv#' /etc/kubernetes/manifests/kube-apiserver.yaml")
    expect(last(st, 'kubectl get pods').out).toMatch(/connection to the server .* was refused/)
    const ps = last(st, 'crictl ps -a').out; expect(ps).toMatch(/kube-apiserver\s+\d+\s+p0+2\s+kube-apiserver-controlplane/); expect(ps).toMatch(/Exited/)
    const id = /^(\S+)\s+\S+\s+2 days ago\s+Exited\s+kube-apiserver/m.exec(ps)![1]
    expect(last(st, `crictl logs ${id}`).out).toMatch(/unknown flag: --basic-auth-file/)
    go(st, "sed -i 's#- --basic-auth-file=/tmp/users/u.csv#- --anonymous-auth=true#' /etc/kubernetes/manifests/kube-apiserver.yaml")
    expect(last(st, 'kubectl get nodes').err).toBe(true)   // startet noch
    go(st, 'sleep 60'); expect(last(st, 'kubectl get nodes').out).toMatch(/controlplane/)
  })
  it('Token-Datei ohne volumeMount ist im Container nicht sichtbar (Absturz)', () => {
    const st = sim(); go(st, 'ssh controlplane', 'mkdir -p /tmp/users', NEWTOK, 'cat /etc/kubernetes/manifests/kube-apiserver.yaml')
    go(st, "sed -i 's#- --secure-port=6443#- --secure-port=6443\\n    - --token-auth-file=/tmp/users/user-token-details.csv#' /etc/kubernetes/manifests/kube-apiserver.yaml")
    const id = /^(\S+)\s+\S+\s+2 days ago\s+Exited\s+kube-apiserver/m.exec(last(st, 'crictl ps -a').out)![1]
    expect(last(st, `crictl logs ${id}`).out).toMatch(/no such file or directory/)
  })
  it('Token-Datei mit Mount: Start, 401/403/200 per curl', () => {
    const man = apiManifest({ flags: ['--token-auth-file=/tmp/users/user-token-details.csv'], mounts: [{ name: 'usr-details', mountPath: '/tmp/users', hostPath: '/tmp/users' }] })
    const st = sim({ nodes: [{ name: 'controlplane', role: 'control-plane', manifests: { 'kube-apiserver.yaml': man } }, { name: 'node01' }], files: { '/tmp/users/user-token-details.csv': { text: 'tok-1,user1,u0001,group1\ntok-2, user2,u0002\n', kind: 'Object' } } })
    go(st, 'sleep 5')
    const C = (a: string) => { const [p, ...f] = a.split(' ').reverse(); return last(st, `curl -s -k ${f.reverse().join(' ')} https://localhost:6443${p}`).out }
    expect(C('-w %{http_code} -o /dev/null /version')).toMatch(/200/)  // öffentliche Info, auch anonym
    expect(C('/api/v1/pods')).toMatch(/"code": 403/); expect(C('/api/v1/pods')).toMatch(/User \\"system:anonymous\\" cannot list resource \\"pods\\"/)
    expect(C('-H "Authorization: Bearer nope" /api/v1/pods')).toMatch(/"code": 401/)
    expect(C('-H "Authorization: Bearer tok-1" /api/v1/pods')).toMatch(/User \\"user1\\" cannot list resource/)
  })
})

describe('curl: TLS-Prüfung des Serverzertifikats', () => {
  it('ohne -k/--cacert scheitert die Prüfung, falsche Hostnamen und falsche CA ebenfalls', () => {
    const st = sim()
    expect(last(st, 'curl https://localhost:6443/version').out).toMatch(/curl: \(60\) SSL certificate problem: unable to get local issuer certificate/)
    go(st, 'ssh controlplane')
    expect(last(st, 'curl --cacert /etc/kubernetes/pki/ca.crt https://localhost:6443/version').out).toMatch(/no alternative certificate subject name matches target host name 'localhost'/)
    expect(last(st, 'curl --cacert /etc/kubernetes/pki/etcd/ca.crt https://192.168.49.2:6443/version').out).toMatch(/\(60\)/)
    expect(last(st, 'curl --cacert /etc/kubernetes/pki/ca.crt https://192.168.49.2:6443/version').out).toMatch(/gitVersion/)
    expect(last(st, 'curl --cacert /etc/kubernetes/pki/ca.crt https://kubernetes.default.svc:443/version').out).toMatch(/gitVersion/)
  })
  it('Client-Zertifikat: von der Cluster-CA signiert → Identität aus CN/O; fremde CA → TLS-Fehler', () => {
    const st = sim(); go(st, 'ssh controlplane',
      'openssl genrsa -out /root/admin.key 2048', 'openssl req -new -key /root/admin.key -out /root/admin.csr -subj "/O=system:masters/CN=kube-admin"',
      'openssl x509 -req -in /root/admin.csr -CA /etc/kubernetes/pki/ca.crt -CAkey /etc/kubernetes/pki/ca.key -CAcreateserial -out /root/admin.crt -days 30',
      'openssl genrsa -out /root/ev.key 2048', 'openssl req -x509 -new -key /root/ev.key -out /root/ev.crt -subj "/O=system:masters/CN=evil"')
    const ok = last(st, 'curl -s -k --cert /root/admin.crt --key /root/admin.key https://localhost:6443/api/v1/pods').out
    expect(ok).toMatch(/PodList/)
    expect(last(st, 'curl -s -k --cert /root/ev.crt --key /root/ev.key https://localhost:6443/api/v1/pods').out).toMatch(/unknown ca/)
    expect(last(st, 'curl -s -k --cert /root/admin.crt https://localhost:6443/api/v1/pods').out).toMatch(/--key/)
  })
})

describe('RBAC und kubectl --token', () => {
  const ROLE = 'apiVersion: rbac.authorization.k8s.io/v1\nkind: Role\nmetadata:\n  namespace: default\n  name: pod-reader\nrules:\n- apiGroups: [""]\n  resources: ["pods"]\n  verbs: ["get", "watch", "list"]\n'
  const BIND = 'apiVersion: rbac.authorization.k8s.io/v1\nkind: RoleBinding\nmetadata:\n  name: read-pods\n  namespace: default\nsubjects:\n- kind: User\n  name: user1\n  apiGroup: rbac.authorization.k8s.io\nroleRef:\n  kind: Role\n  name: pod-reader\n  apiGroup: rbac.authorization.k8s.io\n'
  const man = apiManifest({ flags: ['--token-auth-file=/tmp/users/t.csv'], mounts: [{ name: 'u', mountPath: '/tmp/users', hostPath: '/tmp/users' }] })
  const mk = () => newSim({ nodes: NODES.map((n, i) => (i ? n : { ...n, manifests: { 'kube-apiserver.yaml': man } })), files: { '/tmp/users/t.csv': { text: 'tok-1,user1,u0001,group1\n', kind: 'Object' }, 'role.yml': { text: ROLE + '---\n' + BIND, kind: 'Object' } },
    deployments: [{ name: 'web', image: 'nginx', replicas: 1 }] })
  it('Role+RoleBinding gewähren user1 list pods nur im Namespace default', () => {
    const st = mk(); go(st, 'sleep 5')
    const hdr = '-H "Authorization: Bearer tok-1"'
    expect(last(st, `curl -s -k ${hdr} https://localhost:6443/api/v1/namespaces/default/pods`).out).toMatch(/forbidden/)
    expect(go(st, 'kubectl apply -f role.yml').map(r => r.out).join('\n')).toMatch(/role.rbac.authorization.k8s.io\/pod-reader created[\s\S]*rolebinding.rbac.authorization.k8s.io\/read-pods created/)
    expect(last(st, `curl -s -k ${hdr} https://localhost:6443/api/v1/namespaces/default/pods`).out).toMatch(/"kind": "PodList"[\s\S]*web-/)
    expect(last(st, `curl -s -k ${hdr} https://localhost:6443/api/v1/namespaces/kube-system/pods`).out).toMatch(/forbidden/)
    expect(last(st, `curl -s -k ${hdr} https://localhost:6443/api/v1/pods`).out).toMatch(/at the cluster scope/)
    expect(last(st, 'kubectl --token=tok-1 get pods').out).toMatch(/web-/)
    expect(last(st, 'kubectl --token=tok-1 get nodes').out).toMatch(/Error from server \(Forbidden\): nodes is forbidden: User "user1" cannot list resource "nodes"/)
    expect(last(st, 'kubectl --token=falsch get pods').out).toMatch(/You must be logged in to the server \(Unauthorized\)/)
    expect(last(st, 'kubectl get rolebindings').out).toMatch(/read-pods\s+Role\/pod-reader/)
  })
  it('Bindung mit v1beta1 und unveränderliche roleRef', () => {
    const st = mk(); go(st, 'sleep 5', 'kubectl apply -f role.yml')
    st.files['b.yml'] = { text: BIND.replace('rbac.authorization.k8s.io/v1', 'rbac.authorization.k8s.io/v1beta1'), kind: 'Object' }
    expect(last(st, 'kubectl apply -f b.yml').out).toMatch(/no matches for kind "RoleBinding" in version/)
    st.files['b2.yml'] = { text: BIND.replace('name: pod-reader', 'name: view').replace('kind: Role\n  name', 'kind: ClusterRole\n  name'), kind: 'Object' }
    expect(last(st, 'kubectl apply -f b2.yml').out).toMatch(/cannot change roleRef/)
  })
  it('ohne authorization-mode (AlwaysAllow) darf anonym alles', () => {
    const m = apiManifest({ remove: ['authorization-mode'] })
    const st = newSim({ nodes: [{ name: 'controlplane', role: 'control-plane', manifests: { 'kube-apiserver.yaml': m } }, { name: 'node01' }] })
    expect(last(st, 'curl -s -k https://localhost:6443/api/v1/pods').out).toMatch(/PodList/)
  })
  it('anonymous-auth=false → 401 statt 403', () => {
    const st = newSim({ nodes: [{ name: 'controlplane', role: 'control-plane', manifests: { 'kube-apiserver.yaml': apiManifest({ flags: ['--anonymous-auth=false'] }) } }, { name: 'node01' }] })
    expect(last(st, 'curl -s -k https://localhost:6443/api/v1/pods').out).toMatch(/"code": 401/)
  })
})

describe('Token-Datei: Neustart, Leerzeichen', () => {
  const man = apiManifest({ flags: ['--token-auth-file=/tmp/users/t.csv'], mounts: [{ name: 'u', mountPath: '/tmp/users', hostPath: '/tmp/users' }] })
  const mk = (tokens: string) => newSim({ nodes: [{ name: 'controlplane', role: 'control-plane', manifests: { 'kube-apiserver.yaml': man } }, { name: 'node01' }], files: { '/tmp/users/t.csv': { text: tokens, kind: 'Object' } } })
  const who = (st: ReturnType<typeof sim>, tok: string) => last(st, `curl -s -k -H "Authorization: Bearer ${tok}" https://localhost:6443/api/v1/pods`).out
  it('Leerzeichen nach dem Komma werden Teil des Benutzernamens', () => {
    const st = mk('tok-2, user2,u0002\n'); expect(who(st, 'tok-2')).toMatch(/User \\" user2\\" cannot list/)
  })
  it('Änderungen an der Token-Datei wirken erst nach einem Neustart (Manifest raus und wieder rein)', () => {
    const st = mk('tok-2, user2,u0002\n'); go(st, 'ssh controlplane', 'echo "tok-2,user2,u0002" > /tmp/users/t.csv')
    expect(who(st, 'tok-2')).toMatch(/\\" user2\\"/)
    go(st, 'mv /etc/kubernetes/manifests/kube-apiserver.yaml /tmp/kube-apiserver.yaml')
    expect(last(st, 'kubectl get nodes').out).toMatch(/refused/); expect(last(st, 'crictl ps -a').out).toMatch(/Exited/)
    go(st, 'mv /tmp/kube-apiserver.yaml /etc/kubernetes/manifests/kube-apiserver.yaml', 'sleep 40')
    expect(who(st, 'tok-2')).toMatch(/User \\"user2\\" cannot list/)
  })
  it('Token-Datei mit zu wenigen Spalten lässt den API-Server abstürzen', () => {
    const st = mk('tok-1,user1\n'); go(st, 'ssh controlplane')
    const id = /^(\S+)\s+\S+\s+2 days ago\s+Exited/m.exec(last(st, 'crictl ps -a').out)![1]; expect(last(st, `crictl logs ${id}`).out).toMatch(/at least 3 columns/)
  })
})
