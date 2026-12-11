import { describe, it, expect } from 'vitest'
import { newSim, run } from './kubesim'
import { checkGoal } from './kubesim'
import type { LabSeed } from './types'

const NODES = [{ name: 'controlplane', role: 'control-plane' as const }, { name: 'node01' }]
const sim = (seed: LabSeed = {}) => newSim({ nodes: NODES, deployments: [{ name: 'web', image: 'nginx', replicas: 2 }], ...seed })
const go = (st: ReturnType<typeof sim>, ...cmds: string[]) => cmds.map(c => run(st, c))
const last = (st: ReturnType<typeof sim>, ...cmds: string[]) => go(st, ...cmds).pop()!
const PKI = '/etc/kubernetes/pki'
const restart = (st: ReturnType<typeof sim>) => { go(st, 'ssh controlplane', 'mv /etc/kubernetes/manifests/kube-apiserver.yaml /tmp/', 'mv /tmp/kube-apiserver.yaml /etc/kubernetes/manifests/', 'exit', 'sleep 60') }

describe('openssl: Konfigurationsdatei, SAN-Abschnitt, -signkey', () => {
  it('req -config + x509 -extfile -extensions übernimmt [alt_names]', () => {
    const st = sim()
    go(st, 'openssl genrsa -out ca.key 2048', 'openssl req -x509 -new -key ca.key -out ca.crt -subj "/CN=KUBERNETES-CA"', 'openssl genrsa -out api.key 2048')
    st.files['openssl.cnf'] = { text: '[req]\nreq_extensions = v3_req\n[ v3_req ]\nsubjectAltName = @alt_names\n[alt_names]\nDNS.1 = kubernetes\nDNS.2 = kubernetes.default\nIP.1 = 10.96.0.1\nIP.2 = 172.17.0.87\n', kind: 'Object' }
    go(st, 'openssl req -new -key api.key -subj /CN=kube-apiserver -out api.csr -config openssl.cnf')
    go(st, 'openssl x509 -req -in api.csr -CA ca.crt -CAkey ca.key -CAcreateserial -out api.crt -days 365')
    expect(last(st, 'openssl x509 -in api.crt -noout -ext subjectAltName').out).toMatch(/keine SANs/) // ohne -extfile gehen SANs verloren (Fehler der Quelle)
    go(st, 'openssl x509 -req -in api.csr -CA ca.crt -CAkey ca.key -CAcreateserial -out api.crt -days 365 -extfile openssl.cnf -extensions v3_req')
    const t = last(st, 'openssl x509 -in api.crt -noout -ext subjectAltName').out
    expect(t).toMatch(/DNS:kubernetes\b/); expect(t).toMatch(/IP Address:10\.96\.0\.1/); expect(t).toMatch(/172\.17\.0\.87/)
  })
  it('--out wie -out; -signkey baut die CA aus der CSR', () => {
    const st = sim()
    go(st, 'openssl genrsa -out ca.key 2048', 'openssl req -new -key ca.key -subj "/CN=KUBERNETES-CA" --out ca.csr')
    expect(last(st, 'openssl x509 -req -in ca.csr -signkey ca.key -out ca.crt').out).toMatch(/self-signature ok/)
    expect(checkGoal(st, { t: 'pki', path: 'ca.crt', kind: 'cert', cn: 'KUBERNETES-CA', self: true })).toBe(true)
    go(st, 'openssl genrsa -out admin.key 2048', 'openssl req -new -key admin.key -subj "/CN=kube-admin/O=system:masters" -out admin.csr')
    expect(last(st, 'openssl x509 -req -in admin.csr -CA ca.crt -CAkey ca.key -out admin.crt').out).toMatch(/CAcreateserial/)
    go(st, 'openssl x509 -req -in admin.csr -CA ca.crt -CAkey ca.key -CAcreateserial -out admin.crt')
    expect(last(st, 'openssl verify -CAfile ca.crt admin.crt').out).toBe('admin.crt: OK')
  })
})

describe('kubeadm certs: Ablauf prüfen und erneuern', () => {
  it('check-expiration zeigt Restlaufzeit, abgelaufene Zertifikate als <invalid>', () => {
    const st = sim({ pki: { days: { apiserver: 30 } } })
    const t = last(st, 'ssh controlplane', 'kubeadm certs check-expiration').out
    expect(t).toMatch(/apiserver\s+\S+ \d+, 2026 \d\d:\d\d UTC\s+<invalid>\s+ca/)
    expect(t).toMatch(/admin\.conf\s+.*32\dd/); expect(t).toMatch(/ca\s+.*9y/)
    expect(last(st, 'kubeadm certs renew all').out).toMatch(/Done renewing certificates. You must restart/)
    expect(last(st, 'kubeadm certs check-expiration').out).not.toMatch(/<invalid>/)
  })
  it('abgelaufenes Serverzertifikat: kubectl scheitert, Erneuern allein reicht nicht – erst Neustart des API-Servers', () => {
    const st = sim({ pki: { days: { apiserver: 30 } } })
    expect(last(st, 'kubectl get nodes').out).toMatch(/Unable to connect to the server: tls: failed to verify certificate: x509: certificate has expired or is not yet valid: current time .* is after /)
    go(st, 'ssh controlplane', 'kubeadm certs renew apiserver', 'exit')
    expect(last(st, 'kubectl get pods').err).toBe(true) // der laufende Prozess präsentiert noch das alte Zertifikat
    restart(st)
    expect(last(st, 'kubectl get pods').err).toBeFalsy()
    expect(checkGoal(st, { t: 'tls', ok: true })).toBe(true)
  })
  it('falsche CA / fehlendes SAN: typische Go-Fehlermeldungen', () => {
    expect(last(sim({ pki: { wrongCa: ['apiserver'] } }), 'kubectl get nodes').out).toMatch(/certificate signed by unknown authority \(possibly because of "crypto\/rsa: verification error" while trying to verify candidate authority certificate "kubernetes"\)/)
    expect(last(sim({ pki: { noSan: ['apiserver'] } }), 'kubectl get nodes').out).toMatch(/relies on legacy Common Name field/)
  })
  it('apiserver stürzt ab, wenn --etcd-cafile oder das etcd-Clientzertifikat nicht passt', () => {
    const st = sim({ pki: { days: { 'apiserver-etcd-client': 30 } } })
    restart(st)
    expect(last(st, 'kubectl get nodes').out).toMatch(/refused/)
    const logs = last(st, 'ssh controlplane', 'crictl logs a1b2c3d4e52').out
    expect(logs).toMatch(/expired certificate/)
    go(st, 'kubeadm certs renew apiserver-etcd-client', 'exit'); restart(st)
    expect(last(st, 'kubectl get nodes').err).toBeFalsy()
    const st2 = sim(); go(st2, 'ssh controlplane', "sed -i 's#--etcd-cafile=/etc/kubernetes/pki/etcd/ca.crt#--etcd-cafile=/etc/kubernetes/pki/ca.crt#' /etc/kubernetes/manifests/kube-apiserver.yaml", 'exit', 'sleep 60')
    expect(last(st2, 'kubectl get nodes').out).toMatch(/refused/)
    expect(last(st2, 'ssh controlplane', 'crictl ps -a').out).toMatch(/Exited/)
    expect(last(st2, 'crictl logs a1b2c3d4e52').out).toMatch(/certificate signed by unknown authority/)
  })
  it('init phase certs apiserver: vorhandene Dateien bleiben; nach rm mit zusätzlichen SANs', () => {
    const st = sim()
    go(st, 'ssh controlplane')
    expect(last(st, 'kubeadm init phase certs apiserver --apiserver-cert-extra-sans=203.0.113.10').out).toMatch(/Using existing/)
    go(st, `rm ${PKI}/apiserver.crt ${PKI}/apiserver.key`)
    expect(last(st, 'kubeadm init phase certs apiserver --apiserver-cert-extra-sans=203.0.113.10,api.example.com').out).toMatch(/203\.0\.113\.10/)
    expect(last(st, `openssl x509 -in ${PKI}/apiserver.crt -noout -ext subjectAltName`).out).toMatch(/api\.example\.com/)
    expect(last(st, `openssl verify -CAfile ${PKI}/ca.crt ${PKI}/apiserver.crt`).out).toMatch(/OK/)
  })
})

const CSR_YAML = (extra = '', signer = 'kubernetes.io/kube-apiserver-client', usages = '- client auth') => `apiVersion: certificates.k8s.io/v1\nkind: CertificateSigningRequest\nmetadata:\n  name: sally\nspec:\n${extra}  signerName: ${signer}\n  usages:\n  ${usages}\n  request: $(cat sally.csr | base64 | tr -d '\\n')\n`
describe('Certificates API', () => {
  const prep = (st: ReturnType<typeof sim>, yaml: string) => {
    go(st, 'openssl genrsa -out sally.key 2048', 'openssl req -new -key sally.key -subj "/CN=sally/O=dev" -out sally.csr')
    const b = last(st, 'cat sally.csr | base64 | tr -d "\\n"').out
    st.files['sally-csr.yaml'] = { text: yaml.replace("$(cat sally.csr | base64 | tr -d '\\n')", b), kind: 'Object' }
  }
  it('Pending → approve → Issued → Zertifikat extrahieren und gegen die CA prüfen', () => {
    const st = sim(); prep(st, CSR_YAML('  expirationSeconds: 86400\n'))
    expect(last(st, 'kubectl apply -f sally-csr.yaml').out).toBe('certificatesigningrequest.certificates.k8s.io/sally created')
    expect(last(st, 'kubectl get csr').out).toMatch(/sally\s+\S+\s+kubernetes.io\/kube-apiserver-client\s+kubernetes-admin\s+24h?m?|1440m\s+Pending/)
    expect(last(st, 'kubectl certificate approve sally').out).toBe('certificatesigningrequest.certificates.k8s.io/sally approved')
    expect(last(st, 'kubectl get csr').out).toMatch(/Approved,Issued/)
    go(st, "kubectl get csr sally -o jsonpath='{.status.certificate}' | base64 -d > sally.crt")
    expect(last(st, 'openssl x509 -in sally.crt -noout -subject -issuer').out).toMatch(/subject=CN = sally, O = dev\nissuer=CN = kubernetes/)
    expect(checkGoal(st, { t: 'csr', name: 'sally', state: 'Approved', issued: true })).toBe(true)
  })
  it('Fehler: v1beta1, ohne signerName, expirationSeconds < 600, falsche Usages, deny', () => {
    const st = sim(); prep(st, CSR_YAML())
    st.files['b.yaml'] = { text: st.files['sally-csr.yaml'].text.replace('certificates.k8s.io/v1', 'certificates.k8s.io/v1beta1'), kind: 'Object' }
    expect(last(st, 'kubectl apply -f b.yaml').out).toMatch(/v1beta1/)
    st.files['c.yaml'] = { text: st.files['sally-csr.yaml'].text.replace(/  signerName: .*\n/, ''), kind: 'Object' }
    expect(last(st, 'kubectl apply -f c.yaml').out).toMatch(/signerName: Required value/)
    st.files['d.yaml'] = { text: st.files['sally-csr.yaml'].text.replace('spec:\n', 'spec:\n  expirationSeconds: 300\n'), kind: 'Object' }
    expect(last(st, 'kubectl apply -f d.yaml').out).toMatch(/may not specify a duration less than 600 seconds/)
    st.files['e.yaml'] = { text: st.files['sally-csr.yaml'].text.replace('- client auth', '- server auth'), kind: 'Object' }
    go(st, 'kubectl apply -f e.yaml', 'kubectl certificate approve sally')
    expect(last(st, 'kubectl get csr').out).toMatch(/Approved,Failed/)
    go(st, 'kubectl delete csr sally', 'kubectl apply -f sally-csr.yaml', 'kubectl certificate deny sally')
    expect(last(st, 'kubectl get csr sally').out).toMatch(/Denied/)
    expect(last(st, 'kubectl certificate approve gibtsnicht').out).toMatch(/NotFound/)
  })
  it('request: $(cat DATEI | base64 | tr -d \'\\n\') wird aufgelöst; describe zeigt Organization', () => {
    const st = sim()
    go(st, 'openssl genrsa -out m.key 2048', 'openssl req -new -key m.key -subj "/CN=mallory/O=system:masters" -out m.csr')
    st.files['m.yaml'] = { text: CSR_YAML().replace('sally', 'mallory').replace('sally.csr', 'm.csr'), kind: 'Object' }
    expect(last(st, 'kubectl apply -f m.yaml').out).toMatch(/mallory created/)
    expect(last(st, 'kubectl describe csr mallory').out).toMatch(/Common Name:\s+mallory\n\s+Organization:\s+system:masters/)
  })
  it('defekter Signer (Schlüssel fehlt): bleibt Approved ohne Zertifikat', () => {
    const st = sim({ pki: { noSigner: true } }); prep(st, CSR_YAML()); go(st, 'kubectl apply -f sally-csr.yaml', 'kubectl certificate approve sally')
    expect(last(st, 'kubectl get csr').out).toMatch(/sally.*\bApproved\s*$/m)
    expect(checkGoal(st, { t: 'csr', name: 'sally', issued: false })).toBe(true)
  })
})

describe('kubeconfig', () => {
  it('Standard-Kontext, view mit REDACTED, get-contexts, Namespace per set-context', () => {
    const st = sim({ namespaces: ['dev'] })
    expect(last(st, 'kubectl config current-context').out).toBe('kubernetes-admin@kubernetes')
    const v = last(st, 'kubectl config view').out
    expect(v).toMatch(/certificate-authority-data: DATA\+OMITTED/); expect(v).toMatch(/client-certificate-data: REDACTED/); expect(v).toMatch(/server: https:\/\/192\.168\.49\.2:6443/)
    expect(last(st, 'kubectl config get-contexts').out).toMatch(/\*\s+kubernetes-admin@kubernetes\s+kubernetes\s+kubernetes-admin/)
    expect(last(st, 'kubectl config set-context --current --namespace=dev').out).toBe('Context "kubernetes-admin@kubernetes" modified.')
    expect(st.ctxNs).toBe('dev'); expect(last(st, 'kubectl config view --minify').out).toMatch(/namespace: dev/)
  })
  it('eigener Benutzer: set-credentials/set-context/use-context; ohne RoleBinding 403, danach 200', () => {
    const st = sim()
    go(st, 'ssh controlplane', 'openssl genrsa -out /root/sally.key 2048', 'openssl req -new -key /root/sally.key -subj "/CN=sally/O=dev" -out /root/sally.csr',
      'openssl x509 -req -in /root/sally.csr -CA /etc/kubernetes/pki/ca.crt -CAkey /etc/kubernetes/pki/ca.key -CAcreateserial -out /root/sally.crt -days 30', 'exit')
    expect(last(st, 'kubectl config set-credentials sally --client-certificate=/root/sally.crt --client-key=/root/sally.key').out).toBe('User "sally" set.')
    expect(last(st, 'kubectl config set-context sally@kubernetes --cluster=kubernetes --user=sally').out).toBe('Context "sally@kubernetes" created.')
    expect(last(st, 'kubectl config use-context sally@kubernetes').out).toBe('Switched to context "sally@kubernetes".')
    expect(checkGoal(st, { t: 'whoami', user: 'sally' })).toBe(true)
    expect(last(st, 'kubectl get pods').out).toMatch(/Forbidden.*User "sally" cannot list resource "pods"/)
    go(st, 'kubectl config use-context kubernetes-admin@kubernetes')
    st.files['rb.yml'] = { text: 'apiVersion: rbac.authorization.k8s.io/v1\nkind: Role\nmetadata:\n  namespace: default\n  name: r\nrules:\n- apiGroups: [""]\n  resources: ["pods"]\n  verbs: ["list"]\n---\napiVersion: rbac.authorization.k8s.io/v1\nkind: RoleBinding\nmetadata:\n  name: b\n  namespace: default\nsubjects:\n- kind: User\n  name: sally\n  apiGroup: rbac.authorization.k8s.io\nroleRef:\n  kind: Role\n  name: r\n  apiGroup: rbac.authorization.k8s.io\n', kind: 'Object' }
    go(st, 'kubectl apply -f rb.yml')
    expect(last(st, 'kubectl --context sally@kubernetes get pods').out).toMatch(/web-/)
    expect(last(st, 'kubectl --context sally@kubernetes get pods -n kube-system').out).toMatch(/Forbidden/)
    expect(last(st, 'kubectl config use-context gibtsnicht').err).toBe(true)
  })
  it('--kubeconfig, KUBECONFIG, fremde CA, unbekannter Host, Einbetten', () => {
    const st = sim()
    go(st, 'ssh controlplane', 'openssl genrsa -out /root/u.key 2048', 'openssl req -new -key /root/u.key -subj "/CN=u" -out /root/u.csr',
      'openssl x509 -req -in /root/u.csr -CA /etc/kubernetes/pki/ca.crt -CAkey /etc/kubernetes/pki/ca.key -CAcreateserial -out /root/u.crt -days 30', 'exit')
    expect(last(st, 'kubectl --kubeconfig /tmp/neu get pods').out).toMatch(/does not exist|no such file|localhost:8080/)
    go(st, 'kubectl config set-cluster lab --server=https://192.168.49.2:6443 --certificate-authority=/etc/kubernetes/pki/ca.crt --kubeconfig /tmp/neu')
    go(st, 'kubectl config set-credentials u --client-certificate=/root/u.crt --client-key=/root/u.key --embed-certs=true --kubeconfig /tmp/neu', 'kubectl config set-context c --cluster=lab --user=u --kubeconfig /tmp/neu', 'kubectl config use-context c --kubeconfig /tmp/neu')
    expect(st.files['/tmp/neu'].text).toMatch(/client-certificate-data: /); expect(last(st, 'kubectl config view --kubeconfig /tmp/neu').out).toMatch(/client-certificate-data: REDACTED/)
    expect(last(st, 'kubectl --kubeconfig /tmp/neu get pods').out).toMatch(/Forbidden.*User "u"/)
    expect(last(st, 'KUBECONFIG=/tmp/neu kubectl get pods').out).toMatch(/Forbidden/)
    go(st, 'export KUBECONFIG=/tmp/neu'); expect(last(st, 'kubectl get pods').out).toMatch(/Forbidden/)
    go(st, 'kubectl config set-cluster fremd --server=https://prod.example.com:6443 --insecure-skip-tls-verify=true --kubeconfig /tmp/neu', 'kubectl config set-context p --cluster=fremd --user=u --kubeconfig /tmp/neu')
    expect(last(st, 'kubectl --context p get pods').out).toMatch(/lookup prod\.example\.com .* no such host/)
    go(st, 'kubectl config set-cluster lab --server=https://192.168.49.2:6443 --certificate-authority=/root/u.crt --kubeconfig /tmp/neu')
    expect(last(st, 'kubectl --context c get pods').out).toMatch(/certificate signed by unknown authority/)
    expect(last(st, 'kubectl config set-credentials x --client-certificate=/nope.crt --embed-certs=true --kubeconfig /tmp/neu').out).toMatch(/no such file/)
  })
  it('sed -i am Arbeitsplatz: Trennzeichen # und | neben /', () => {
    const st = sim({ files: { 'a.conf': { text: 'server: https:host:1\nca: /x/etcd/ca.crt\n', kind: 'Object' } } })
    go(st, "sed -i 's#https:host#https://host#' a.conf", "sed -i 's|/x/etcd/ca.crt|/x/ca.crt|' a.conf")
    expect(st.files['a.conf'].text).toBe('server: https://host:1\nca: /x/ca.crt\n')
    expect(last(st, "sed -i 's/nix/y/' a.conf").out).toMatch(/kommt in a\.conf nicht vor/)
  })
})
