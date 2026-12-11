import { useMemo, useState } from 'react'
import { apiManifest } from '../core/auth'
import { replay } from './Ops'
import type { LabSeed } from '../core/types'

const Pre = ({ s }: { s: string }) => <pre className="font-mono text-[11px] text-ink overflow-x-auto whitespace-pre">{s}</pre>
const Chip = ({ on, children, onClick }: { on?: boolean; children: React.ReactNode; onClick: () => void }) => (
  <button onClick={onClick} className={`btn text-[11px] ${on ? 'btn-primary' : ''}`}>{children}</button>
)
const MOUNT = [{ name: 'usr-details', mountPath: '/tmp/users', hostPath: '/tmp/users' }]
const READER = 'apiVersion: rbac.authorization.k8s.io/v1\nkind: Role\nmetadata:\n  namespace: default\n  name: pod-reader\nrules:\n- apiGroups: [""]\n  resources: ["pods"]\n  verbs: ["get", "watch", "list"]\n---\napiVersion: rbac.authorization.k8s.io/v1\nkind: RoleBinding\nmetadata:\n  name: read-pods\n  namespace: default\nsubjects:\n- kind: User\n  name: user1\n  apiGroup: rbac.authorization.k8s.io\nroleRef:\n  kind: Role\n  name: pod-reader\n  apiGroup: rbac.authorization.k8s.io\n'
const CP = [{ name: 'controlplane', role: 'control-plane' as const }, { name: 'node01' }]

// ---------- Authentifizierungs-/Autorisierungs-Pipeline ----------
export type Cred = 'none' | 'bad' | 'token' | 'cert' | 'evil'
export type Stage = 'tls' | 'authn' | 'authz' | 'ok'
export const authSeed = (anon: boolean): LabSeed => ({
  nodes: [{ name: 'controlplane', role: 'control-plane', manifests: { 'kube-apiserver.yaml': apiManifest({ flags: ['--token-auth-file=/tmp/users/user-token-details.csv', ...(anon ? ['--anonymous-auth=true'] : ['--anonymous-auth=false'])], mounts: MOUNT }) } }, { name: 'node01' }],
  deployments: [{ name: 'web', image: 'nginx', replicas: 2 }],
  files: { '/tmp/users/user-token-details.csv': { text: 'k8s-dev-7f3a91,user1,u0001,dev\n', kind: 'Object' }, 'pod-reader.yml': { text: READER, kind: 'Object' } },
} as LabSeed)
const CERT_CMDS = (ca: boolean) => ca
  ? ['openssl genrsa -out /root/u.key 2048', 'openssl req -new -key /root/u.key -out /root/u.csr -subj "/O=dev/CN=user1"', 'openssl x509 -req -in /root/u.csr -CA /etc/kubernetes/pki/ca.crt -CAkey /etc/kubernetes/pki/ca.key -CAcreateserial -out /root/u.crt -days 30']
  : ['openssl genrsa -out /root/u.key 2048', 'openssl req -x509 -new -key /root/u.key -out /root/u.crt -subj "/O=dev/CN=user1"']
export const authCurl = (cred: Cred) => {
  const url = 'https://localhost:6443/api/v1/namespaces/default/pods'
  if (cred === 'token') return `curl -s -k -i -H "Authorization: Bearer k8s-dev-7f3a91" ${url}`
  if (cred === 'bad') return `curl -s -k -i -H "Authorization: Bearer falsches-token" ${url}`
  if (cred === 'cert' || cred === 'evil') return `curl -s -k -i --cert /root/u.crt --key /root/u.key ${url}`
  return `curl -s -k -i ${url}`
}
export const classify = (out: string): Stage => /\(56\)|\(60\)|bad certificate|unknown ca/i.test(out) ? 'tls' : /HTTP\/\S+ 401|"code": 401/.test(out) ? 'authn' : /HTTP\/\S+ 403|"code": 403/.test(out) ? 'authz' : 'ok'
export const authRun = (cred: Cred, anon: boolean, bound: boolean) => {
  const cmds = [...(bound ? ['kubectl apply -f pod-reader.yml'] : []), 'ssh controlplane', ...(cred === 'cert' ? CERT_CMDS(true) : cred === 'evil' ? CERT_CMDS(false) : []), authCurl(cred)]
  const r = replay(authSeed(anon), cmds, [])
  const out = r.outs[cmds.length - 1]
  return { cmds, out, stage: classify(out) }
}
const STAGES: { id: Stage; label: string; sub: string }[] = [{ id: 'tls', label: 'TLS', sub: 'Zertifikat prüfen' }, { id: 'authn', label: 'Authentifizierung', sub: 'Wer bist du?' }, { id: 'authz', label: 'Autorisierung', sub: 'Was darfst du?' }, { id: 'ok', label: 'Admission → etcd', sub: '200 OK' }]
const ORDER: Stage[] = ['tls', 'authn', 'authz', 'ok']

export function AuthPipeline() {
  const [cred, setCred] = useState<Cred>('token')
  const [anon, setAnon] = useState(false)
  const [bound, setBound] = useState(false)
  const r = useMemo(() => authRun(cred, anon, bound), [cred, anon, bound])
  const at = ORDER.indexOf(r.stage)
  const body = r.out.split('\n').slice(0, 14).join('\n')
  return (
    <div className="panel p-4 text-xs">
      <div className="flex flex-wrap gap-2 mb-2 items-center"><span className="label">Zugangsdaten</span>
        <Chip on={cred === 'none'} onClick={() => setCred('none')}>keine</Chip>
        <Chip on={cred === 'bad'} onClick={() => setCred('bad')}>ungültiges Token</Chip>
        <Chip on={cred === 'token'} onClick={() => setCred('token')}>gültiges Token (user1)</Chip>
        <Chip on={cred === 'cert'} onClick={() => setCred('cert')}>Client-Zertifikat der Cluster-CA (user1)</Chip>
        <Chip on={cred === 'evil'} onClick={() => setCred('evil')}>selbst ausgestelltes Zertifikat</Chip></div>
      <div className="flex flex-wrap gap-4 mb-3 items-center">
        <label className="flex items-center gap-1"><input type="checkbox" checked={anon} onChange={e => setAnon(e.target.checked)} />anonymer Zugriff erlaubt (<code>--anonymous-auth=true</code>)</label>
        <label className="flex items-center gap-1"><input type="checkbox" checked={bound} onChange={e => setBound(e.target.checked)} />Role + RoleBinding für <code>user1</code> angelegt</label>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mb-3">
        {STAGES.map((s, i) => {
          const state = i < at ? 'pass' : i === at ? (r.stage === 'ok' ? 'pass' : 'fail') : 'skip'
          return <div key={s.id} className={`rounded border p-2 ${state === 'pass' ? 'border-ok text-ok' : state === 'fail' ? 'border-bad text-bad' : 'border-line text-mute opacity-60'}`}>
            <div className="font-semibold">{state === 'pass' ? '✓' : state === 'fail' ? '✗' : '·'} {s.label}</div><div className="text-[10px]">{s.sub}</div></div>
        })}
      </div>
      <div className="label">Anfrage ({r.stage === 'ok' ? '200' : r.stage === 'authn' ? '401' : r.stage === 'authz' ? '403' : 'TLS-Fehler'})</div>
      <Pre s={r.cmds[r.cmds.length - 1]} />
      <div className="label mt-2">Antwort</div>
      <Pre s={body} />
      <p className="text-[11px] text-mute mt-2">Der Simulator führt die Anfrage wirklich gegen den simulierten API-Server aus. Ohne Bindung scheitert auch ein bekannter Benutzer an der Autorisierung (403). Anonym erlaubt → eine Anfrage ohne Daten wird als <code>system:anonymous</code> erkannt (403 statt 401). Hinweis: curl nutzt hier <code>-k</code> (Serverzertifikat nicht prüfen) – nur im Labor.</p>
    </div>
  )
}

// ---------- PKI-Kette ----------
export type Forge = 'good' | 'good-other' | 'self' | 'nosan' | 'expired'
const PKI_BASE = ['openssl genrsa -out ca.key 2048', 'openssl req -x509 -new -nodes -key ca.key -days 365 -out ca.crt -subj "/CN=MEINE-CA"', 'openssl genrsa -out web.key 2048', 'openssl req -new -key web.key -out web.csr -subj "/CN=web.example.com"', 'echo "subjectAltName=DNS:web.example.com" > ext.cnf']
export const pkiCmds = (f: Forge): { build: string[]; verify: string; show: string } => {
  const host = f === 'good-other' ? 'shop.example.com' : 'web.example.com'
  const verify = `openssl verify -CAfile ca.crt -verify_hostname ${host} web.crt`
  const show = 'openssl x509 -in web.crt -noout -subject -issuer -dates -ext subjectAltName'
  const sign = (extra: string) => `openssl x509 -req -in web.csr -CA ca.crt -CAkey ca.key -CAcreateserial -out web.crt ${extra}`
  const build = f === 'self' ? [...PKI_BASE, 'openssl genrsa -out evil.key 2048', 'openssl req -x509 -new -nodes -key evil.key -days 365 -out web.crt -subj "/CN=web.example.com"']
    : f === 'nosan' ? [...PKI_BASE, sign('-days 90')]
    : f === 'expired' ? [...PKI_BASE, sign('-days 0 -extfile ext.cnf')]
    : [...PKI_BASE, sign('-days 90 -extfile ext.cnf')]
  return { build, verify, show }
}
export const pkiRun = (f: Forge) => {
  const c = pkiCmds(f)
  const r = replay({ nodes: CP }, [...c.build, c.verify, c.show], [])
  const n = c.build.length
  return { ...c, verifyOut: r.outs[n], showOut: r.outs[n + 1] }
}
export function PkiChain() {
  const [f, setF] = useState<Forge>('good')
  const r = useMemo(() => pkiRun(f), [f])
  const ok = /: OK\s*$/.test(r.verifyOut.trim())
  return (
    <div className="panel p-4 text-xs">
      <div className="flex flex-wrap gap-2 mb-3 items-center"><span className="label">Serverzertifikat für web.example.com</span>
        <Chip on={f === 'good'} onClick={() => setF('good')}>von MEINE-CA, mit SAN</Chip>
        <Chip on={f === 'good-other'} onClick={() => setF('good-other')}>dasselbe, aber Aufruf von shop.example.com</Chip>
        <Chip on={f === 'self'} onClick={() => setF('self')}>vom Angreifer selbst ausgestellt</Chip>
        <Chip on={f === 'nosan'} onClick={() => setF('nosan')}>von MEINE-CA, ohne SAN</Chip>
        <Chip on={f === 'expired'} onClick={() => setF('expired')}>von MEINE-CA, abgelaufen</Chip></div>
      <div className={`rounded border p-2 mb-2 ${ok && f !== 'nosan' ? 'border-ok text-ok' : ok ? 'border-warn text-warn' : 'border-bad text-bad'}`}><b>{ok && f === 'nosan' ? '⚠ openssl akzeptiert (CN-Fallback) – Go-Clients wie kubectl lehnen ein Zertifikat ohne SAN ab' : ok ? '✓ Vertrauen' : '✗ Abgewiesen'}</b></div>
      <div className="label">{r.verify}</div><Pre s={r.verifyOut} />
      <div className="label mt-2">{r.show}</div><Pre s={r.showOut} />
      <p className="text-[11px] text-mute mt-2">Vertrauen entsteht nicht aus dem Namen im Zertifikat, sondern aus der <b>Unterschrift einer vertrauten CA</b>, einem passenden <b>SAN</b> und einem gültigen <b>Zeitraum</b>. Alle Zertifikate werden im Simulator wirklich erzeugt und geprüft. Vereinfachung: Das echte <code>openssl verify</code> greift ohne SAN noch auf den CN zurück; moderne Clients (Go, Browser) tun das nicht.</p>
    </div>
  )
}

// ---------- TLS-Matrix des Clusters ----------
const P = '/etc/kubernetes/pki'
export interface Conn { id: string; label: string; client: string; server: string; cert: string }
export const CONNS: Conn[] = [
  { id: 'admin', label: 'kubectl/Admin → apiserver', client: 'Clientzertifikat in der kubeconfig', server: 'apiserver', cert: `${P}/apiserver.crt` },
  { id: 'etcd', label: 'apiserver → etcd', client: 'apiserver-etcd-client.crt', server: 'etcd', cert: `${P}/etcd/server.crt` },
  { id: 'peer', label: 'etcd ↔ etcd (Peer)', client: 'etcd/peer.crt', server: 'etcd-Peer', cert: `${P}/etcd/peer.crt` },
  { id: 'kubelet', label: 'kubelet → apiserver', client: 'kubelet-client-current.pem', server: 'apiserver', cert: `${P}/apiserver.crt` },
  { id: 'api-kubelet', label: 'apiserver → kubelet (logs/exec)', client: 'apiserver-kubelet-client.crt', server: 'kubelet', cert: '/var/lib/kubelet/pki/kubelet.crt' },
]
export const CAS = [{ id: 'ca', label: 'Cluster-CA', path: `${P}/ca.crt` }, { id: 'etcd', label: 'etcd-CA', path: `${P}/etcd/ca.crt` }, { id: 'fp', label: 'front-proxy-CA', path: `${P}/front-proxy-ca.crt` }]
export const tlsRun = (conn: string, ca: string) => {
  const c = CONNS.find(x => x.id === conn)!; const a = CAS.find(x => x.id === ca)!
  const cmds = ['ssh controlplane', `openssl verify -CAfile ${a.path} ${c.cert}`, `openssl x509 -in ${c.cert} -noout -subject -issuer`]
  const r = replay({ nodes: CP }, cmds, [])
  return { conn: c, ca: a, cmd: cmds[1], verify: r.outs[1], info: r.outs[2] }
}
export function TlsMatrix() {
  const [conn, setConn] = useState('etcd')
  const [ca, setCa] = useState('ca')
  const r = useMemo(() => tlsRun(conn, ca), [conn, ca])
  const ok = /: OK\s*$/.test(r.verify.trim())
  return (
    <div className="panel p-4 text-xs">
      <div className="flex flex-wrap gap-2 mb-2 items-center"><span className="label">Verbindung</span>
        {CONNS.map(c => <Chip key={c.id} on={conn === c.id} onClick={() => setConn(c.id)}>{c.label}</Chip>)}</div>
      <div className="flex flex-wrap gap-2 mb-3 items-center"><span className="label">Der Client vertraut</span>
        {CAS.map(c => <Chip key={c.id} on={ca === c.id} onClick={() => setCa(c.id)}>{c.label}</Chip>)}</div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-2 mb-3 items-stretch">
        <div className="rounded border border-line p-2"><div className="label">Client</div>{r.conn.client}</div>
        <div className={`rounded border p-2 ${ok ? 'border-ok text-ok' : 'border-bad text-bad'}`}><div className="label">Ergebnis</div><b>{ok ? '✓ Serverzertifikat wird akzeptiert' : '✗ Verbindung abgebrochen'}</b></div>
        <div className="rounded border border-line p-2"><div className="label">Server</div>{r.conn.server} · <span className="mono">{r.conn.cert.split('/').slice(-2).join('/')}</span></div>
      </div>
      <div className="label">{r.cmd}</div><Pre s={r.verify} />
      <div className="label mt-2">Serverzertifikat</div><Pre s={r.info} />
      <p className="text-[11px] text-mute mt-2">Gelesen werden die echten simulierten Dateien der Control Plane. Das etcd-Zertifikat besteht nur gegen die etcd-CA, die API-Server-Zertifikate nur gegen die Cluster-CA. Das kubelet-Serverzertifikat ist in kubeadm-Clustern standardmäßig selbstsigniert: Der API-Server prüft es nur, wenn <code>--kubelet-certificate-authority</code> gesetzt ist (Vereinfachung des Labors).</p>
    </div>
  )
}
