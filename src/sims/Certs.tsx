// Sektor 12: Diagramme zu Zertifikats-Gesundheit, Certificates API und kubeconfig – alle laufen auf dem echten Simulator.
import { useMemo, useState } from 'react'
import { apiManifest } from '../core/auth'
import { replay } from './Ops'
import type { LabSeed } from '../core/types'

const Pre = ({ s }: { s: string }) => <pre className="font-mono text-[11px] text-ink overflow-x-auto whitespace-pre">{s}</pre>
const Chip = ({ on, children, onClick }: { on?: boolean; children: React.ReactNode; onClick: () => void }) => (
  <button onClick={onClick} className={`btn text-[11px] ${on ? 'btn-primary' : ''}`}>{children}</button>
)
const NODES = [{ name: 'controlplane', role: 'control-plane' as const }, { name: 'node01' }]
const P = '/etc/kubernetes/pki'
const MAN = '/etc/kubernetes/manifests/kube-apiserver.yaml'
const RESTART = [`mv ${MAN} /tmp/`, `mv /tmp/kube-apiserver.yaml ${MAN}`]

// ---------- Zertifikats-Gesundheit ----------
export type Health = 'ok' | 'expired' | 'nosan' | 'wrongca' | 'etcd'
export const HEALTH: { id: Health; label: string; sub: string }[] = [
  { id: 'ok', label: 'alles gesund', sub: 'Referenz' },
  { id: 'expired', label: 'API-Server-Zertifikat abgelaufen', sub: 'Prüfung 2: Zeit' },
  { id: 'nosan', label: 'Zertifikat ohne SANs', sub: 'Prüfung 1: Name' },
  { id: 'wrongca', label: 'von falscher CA signiert', sub: 'Prüfung 3: Aussteller' },
  { id: 'etcd', label: 'etcd-Clientzertifikat abgelaufen (nach API-Server-Neustart)', sub: 'Prüfung 2, aber hinter dem API-Server – wirkt erst beim nächsten Start (z. B. nach einem Reboot)' },
]
const hSeed = (h: Health): LabSeed => ({
  nodes: NODES, deployments: [{ name: 'web', image: 'nginx', replicas: 2 }],
  pki: h === 'expired' ? { days: { apiserver: 30 } } : h === 'nosan' ? { noSan: ['apiserver'] } : h === 'wrongca' ? { wrongCa: ['apiserver'] } : h === 'etcd' ? { days: { 'apiserver-etcd-client': 30 } } : {},
} as LabSeed)
export const healthFix = (h: Health): string[] => h === 'ok' ? [] : h === 'expired' ? ['kubeadm certs renew all', ...RESTART] : h === 'etcd' ? ['kubeadm certs renew apiserver-etcd-client', ...RESTART]
  : [`rm ${P}/apiserver.crt ${P}/apiserver.key`, 'kubeadm init phase certs apiserver', ...RESTART]
export const healthRun = (h: Health, fixed: boolean) => {
  const fix = fixed ? healthFix(h) : []
  const boot = h === 'etcd' && !fixed ? RESTART : [] // etcd-Fehler zeigt sich erst, wenn der API-Server neu startet
  const cmds = ['ssh controlplane', 'kubeadm certs check-expiration', ...fix, ...boot, 'exit', ...(fix.length || boot.length ? ['sleep 60'] : []), 'kubectl get nodes']
  const r = replay(hSeed(h), cmds, [])
  return { cmds, fix, check: r.outs[1], nodes: r.outs[cmds.length - 1] }
}
export const nodesOk = (out: string) => /\bReady\b/.test(out) && !/Unable to connect|error/i.test(out)
export function CertHealth() {
  const [h, setH] = useState<Health>('expired')
  const [fixed, setFixed] = useState(false)
  const r = useMemo(() => healthRun(h, fixed), [h, fixed])
  const ok = nodesOk(r.nodes)
  return (
    <div className="panel p-4 text-xs">
      <div className="flex flex-wrap gap-2 mb-2 items-center"><span className="label">Fehlerbild</span>
        {HEALTH.map(x => <Chip key={x.id} on={h === x.id} onClick={() => { setH(x.id); setFixed(false) }}>{x.label}</Chip>)}</div>
      <p className="text-[11px] text-mute mb-2">{HEALTH.find(x => x.id === h)!.sub}</p>
      <label className="flex items-center gap-1 mb-3"><input type="checkbox" checked={fixed} onChange={e => setFixed(e.target.checked)} disabled={h === 'ok'} />Reparatur ausführen (neu ausstellen, Static Pod neu starten, 60 s warten)</label>
      <div className="label">Auf der Control Plane: <code>kubeadm certs check-expiration</code></div>
      <Pre s={r.check.split('\n').slice(0, 9).join('\n')} />
      <div className="label mt-2">Danach: <code>kubectl get nodes</code> – {ok ? <span className="text-ok">✓ der Cluster antwortet</span> : <span className="text-bad">✗ Fehler</span>}</div>
      <Pre s={r.nodes} />
      {fixed && r.fix.length > 0 && <><div className="label mt-2">Ausgeführte Reparatur</div><Pre s={r.fix.join('\n')} /></>}
      <p className="text-[11px] text-mute mt-2">Der Simulator führt die Befehle wirklich aus. Beachte: <code>check-expiration</code> zeigt nicht alles – Name (SAN) und Aussteller prüfst du mit <code>openssl</code> (Mission 12-2).</p>
    </div>
  )
}

// ---------- Certificates-API-Ablauf ----------
export type CsrMode = 'approve' | 'deny' | 'badusage'
const csrYaml = (usage: string) => `apiVersion: certificates.k8s.io/v1\nkind: CertificateSigningRequest\nmetadata:\n  name: sally\nspec:\n  signerName: kubernetes.io/kube-apiserver-client\n  usages:\n  - digital signature\n  - key encipherment\n  - ${usage}\n  request: $(cat sally.csr | base64 | tr -d '\\n')\n`
export const CSR_STEPS = ['Schlüssel + CSR', 'CSR-Objekt anlegen', 'Anfrage prüfen', 'Entscheiden', 'Zertifikat extrahieren', 'Zertifikat prüfen']
export const csrCmds = (mode: CsrMode): string[][] => [
  ['openssl genrsa -out sally.key 2048', 'openssl req -new -key sally.key -subj "/CN=sally/O=dev" -out sally.csr'],
  ['kubectl apply -f sally-csr.yaml', 'kubectl get csr'],
  ['kubectl describe csr sally'],
  [mode === 'deny' ? 'kubectl certificate deny sally' : 'kubectl certificate approve sally', 'kubectl get csr'],
  ["kubectl get csr sally -o jsonpath='{.status.certificate}' | base64 -d > sally.crt"],
  ['openssl x509 -in sally.crt -noout -subject -issuer'],
]
export const csrRun = (mode: CsrMode, step: number) => {
  const groups = csrCmds(mode).slice(0, step)
  const cmds = groups.flat()
  const seed = { nodes: NODES, files: { 'sally-csr.yaml': { text: csrYaml(mode === 'badusage' ? 'server auth' : 'client auth'), kind: 'Object' } } } as LabSeed
  const r = replay(seed, cmds, [])
  let i = 0; const per = groups.map(g => g.map(c => ({ cmd: c, out: r.outs[i++] })))
  return { per, last: per.length ? per[per.length - 1] : [], state: per.length ? (per.flat().filter(x => x.cmd === 'kubectl get csr').pop()?.out ?? '') : '' }
}
export function CsrFlow() {
  const [mode, setMode] = useState<CsrMode>('approve')
  const [step, setStep] = useState(0)
  const r = useMemo(() => csrRun(mode, step), [mode, step])
  return (
    <div className="panel p-4 text-xs">
      <div className="flex flex-wrap gap-2 mb-2 items-center"><span className="label">Szenario</span>
        <Chip on={mode === 'approve'} onClick={() => { setMode('approve'); setStep(0) }}>genehmigen</Chip>
        <Chip on={mode === 'deny'} onClick={() => { setMode('deny'); setStep(0) }}>ablehnen</Chip>
        <Chip on={mode === 'badusage'} onClick={() => { setMode('badusage'); setStep(0) }}>falsche Usage (server auth)</Chip></div>
      <div className="grid grid-cols-2 md:grid-cols-3 gap-2 mb-3">
        {CSR_STEPS.map((s, i) => <div key={s} className={`rounded border p-2 ${i < step ? 'border-ok text-ok' : 'border-line text-mute opacity-60'}`}><div className="font-semibold">{i < step ? '✓' : '·'} {i + 1} · {s}</div></div>)}
      </div>
      <div className="flex gap-2 mb-3">
        <button className="btn btn-primary text-[11px]" disabled={step >= CSR_STEPS.length} onClick={() => setStep(step + 1)}>{step >= CSR_STEPS.length ? 'fertig' : `Schritt ${step + 1}: ${CSR_STEPS[step]}`}</button>
        <button className="btn text-[11px]" onClick={() => setStep(0)}>zurücksetzen</button>
      </div>
      {step === 0 ? <p className="text-mute">Noch nichts passiert – gehe Schritt für Schritt vor.</p> : (r.last as { cmd: string; out: string }[]).map((x, i) => <div key={i}><div className="label">$ {x.cmd}</div><Pre s={x.out || '(keine Ausgabe)'} /></div>)}
      <p className="text-[11px] text-mute mt-2">Der Simulator führt die Befehle wirklich aus. Mit <em>ablehnen</em> bleibt <code>.status.certificate</code> leer; mit <code>server auth</code> wird die Anfrage zwar genehmigt, aber vom Signer verworfen (<code>Approved,Failed</code>).</p>
    </div>
  )
}

// ---------- kubeconfig-Karte ----------
const KC_DEMO = 'apiVersion: v1\nclusters:\n- cluster:\n    certificate-authority: /etc/kubernetes/pki/ca.crt\n    server: https://192.168.49.2:6443\n  name: dev-cluster\n- cluster:\n    certificate-authority: /etc/kubernetes/pki/etcd/ca.crt\n    server: https://192.168.49.2:6443\n  name: wrong-ca\n- cluster:\n    certificate-authority: /etc/kubernetes/pki/ca.crt\n    server: https://kube-prod.example.com:6443\n  name: prod-cluster\ncontexts:\n- context:\n    cluster: dev-cluster\n    user: dev\n    namespace: kube-system\n  name: dev\n- context:\n    cluster: dev-cluster\n    user: stale\n  name: stale-token\n- context:\n    cluster: wrong-ca\n    user: dev\n  name: wrong-ca\n- context:\n    cluster: prod-cluster\n    user: dev\n  name: prod\n- context:\n    cluster: dev-cluster\n    user: nobody\n  name: no-user\ncurrent-context: dev\nkind: Config\npreferences: {}\nusers:\n- name: dev\n  user:\n    token: tok-dev\n- name: stale\n  user:\n    token: tok-old\n'
const KC_SEED = (): LabSeed => ({
  nodes: [{ name: 'controlplane', role: 'control-plane', manifests: { 'kube-apiserver.yaml': apiManifest({ flags: ['--token-auth-file=/opt/auth/tokens.csv'], mounts: [{ name: 'auth', mountPath: '/opt/auth', hostPath: '/opt/auth' }] }) } }, { name: 'node01' }],
  files: { '/opt/auth/tokens.csv': { text: 'tok-dev,devuser,u100,dev\n', kind: 'Object' }, 'demo.conf': { text: KC_DEMO, kind: 'Object' } },
} as LabSeed)
export const KC_CTX = [
  { id: 'dev', label: 'dev (Token, Namespace kube-system)', hint: 'alles in Ordnung: Verbindung, CA, Token – nur RBAC fehlt (403)' },
  { id: 'stale-token', label: 'stale-token (abgelaufenes Token)', hint: 'Identität scheitert: Unauthorized' },
  { id: 'wrong-ca', label: 'wrong-ca (falsche CA)', hint: 'TLS-Vertrauen scheitert' },
  { id: 'prod', label: 'prod (Host unbekannt)', hint: 'Verbindung scheitert' },
  { id: 'no-user', label: 'no-user (Benutzer fehlt)', hint: 'kein Benutzer im Kontext: anonym' },
]
export type KcStage = 'connect' | 'tls' | 'authn' | 'authz' | 'ok'
export const kcClassify = (out: string): KcStage => /no such host|i\/o timeout|connection refused|invalid|ungültig/i.test(out) ? 'connect' : /x509|tls:/i.test(out) ? 'tls' : /Unauthorized|logged in/i.test(out) ? 'authn' : /forbidden|Forbidden/.test(out) ? 'authz' : 'ok'
export const kcRun = (ctx: string) => {
  const cmds = [`kubectl config view --kubeconfig=demo.conf --context=${ctx} --minify`, `kubectl get pods --kubeconfig=demo.conf --context=${ctx}`]
  const r = replay(KC_SEED(), cmds, [])
  return { cmds, view: r.outs[0], out: r.outs[1], stage: kcClassify(r.outs[1]) }
}
const KC_STAGES: { id: KcStage; label: string; sub: string }[] = [{ id: 'connect', label: 'Verbindung', sub: 'Adresse / Host' }, { id: 'tls', label: 'TLS-Vertrauen', sub: 'CA des Clusters' }, { id: 'authn', label: 'Identität', sub: 'Token / Zertifikat' }, { id: 'authz', label: 'Rechte', sub: 'RBAC' }]
export function KubeconfigMap() {
  const [ctx, setCtx] = useState('dev')
  const r = useMemo(() => kcRun(ctx), [ctx])
  const at = ['connect', 'tls', 'authn', 'authz', 'ok'].indexOf(r.stage)
  return (
    <div className="panel p-4 text-xs">
      <div className="flex flex-wrap gap-2 mb-2 items-center"><span className="label">Kontext</span>
        {KC_CTX.map(c => <Chip key={c.id} on={ctx === c.id} onClick={() => setCtx(c.id)}>{c.label}</Chip>)}</div>
      <p className="text-[11px] text-mute mb-2">{KC_CTX.find(c => c.id === ctx)!.hint}</p>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mb-3">
        {KC_STAGES.map((s, i) => { const st = i < at ? 'pass' : i === at ? 'fail' : 'skip'
          return <div key={s.id} className={`rounded border p-2 ${st === 'pass' ? 'border-ok text-ok' : st === 'fail' ? 'border-bad text-bad' : 'border-line text-mute opacity-60'}`}><div className="font-semibold">{st === 'pass' ? '✓' : st === 'fail' ? '✗' : '·'} {s.label}</div><div className="text-[10px]">{s.sub}</div></div> })}
      </div>
      <div className="label">$ {r.cmds[0]}</div><Pre s={r.view.split('\n').slice(0, 16).join('\n')} />
      <div className="label mt-2">$ {r.cmds[1]}</div><Pre s={r.out.split('\n').slice(0, 8).join('\n')} />
      <p className="text-[11px] text-mute mt-2">Die Datei <code>demo.conf</code> wird vom Simulator geladen und wirklich ausgewertet. Die Stufen entsprechen dem Weg einer Anfrage: Verbindung → TLS → Identität → Rechte.</p>
    </div>
  )
}
