import { useState } from 'react'
import { motion } from 'framer-motion'
import { Play, RotateCcw, ChevronRight, ChevronDown } from 'lucide-react'
import ClusterDiagram from './ClusterDiagram'
import type { CompId, DiagramId } from '../core/types'
import { Md } from '../ui/common'
import { SvcSim, NsDns } from './Network'
import { ApplyMerge, KubeadmFlow } from './Declarative'
import { SchedSim } from './Scheduling'
import { ResourceSim, NodeAgents, SchedPipeline } from './Resources'
import { MetricsPipeline, LogPaths, RolloutStrategy, RolloutHistory } from './Observability'
import { CommandArgs, ConfigInject, EncryptionOrder } from './Config'
import { PodShare, InitFlow, ProbeSim } from './Pods'
import { DrainSim, SkewMatrix, UpgradeFlow, EtcdBackup } from './Ops'
import { AuthPipeline, PkiChain, TlsMatrix } from './Security'
import { CertHealth, CsrFlow, KubeconfigMap } from './Certs'
import { ApiGroups, RbacScope, AuthzModes, SaTokens } from './Authz'
import { ImgPull, SecCtx, NetPol } from './Wsec'
import { DockerLayers, VolPersist, PvcBind, ScDynamic } from './Storage'
import { NetRoute, NsBridge, DnsFlow, DockerNet } from './Net'
import { ClusterSize, HaControlPlane, RaftQuorum } from './Ha'
import { CniNode, SvcRules, K8sDns, IngressRoute } from './Knet'
import { RsSim, RolloutSim, YamlAnatomy, PodAnatomy, KubectlLab } from './Workloads'

function CriDiagram() {
  const [mode, setMode] = useState<'old' | 'new'>('new')
  const stack = mode === 'old'
    ? [['kubelet', ''], ['dockershim (in Kubernetes eingebaut)', 'Übersetzer – seit 1.24 entfernt'], ['Docker Engine', ''], ['containerd', ''], ['runc', '']]
    : [['kubelet', ''], ['CRI (gRPC-Schnittstelle)', 'Standard'], ['containerd  |  CRI-O', 'jede CRI-fähige Runtime'], ['runc (OCI-Runtime)', ''], ['Container', '']]
  return (
    <div className="panel p-4">
      <div className="flex gap-2 mb-3">
        <button className={`btn ${mode === 'old' ? 'btn-primary' : ''}`} onClick={() => setMode('old')}>Früher: Docker</button>
        <button className={`btn ${mode === 'new' ? 'btn-primary' : ''}`} onClick={() => setMode('new')}>Heute: CRI</button>
      </div>
      <div className="flex flex-col items-center gap-1.5">
        {stack.map(([t, sub], i) => (
          <motion.div key={mode + i} initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.07 }}
            className={`w-full max-w-md text-center px-3 py-2 rounded-lg border text-sm ${t.includes('shim') ? 'border-bad/50 text-bad bg-bad/5' : t.includes('CRI') && !t.includes('CRI-O') ? 'border-accent/60 text-accent bg-accent/5' : 'border-line bg-raised'}`}>
            {t}{sub && <div className="text-[11px] text-faint">{sub}</div>}
          </motion.div>
        ))}
      </div>
      <p className="text-xs text-faint mt-3 text-center">{mode === 'old' ? 'Docker sprach kein CRI – dockershim übersetzte.' : 'Alle OCI-konformen Runtimes sind austauschbar; Docker-Images laufen weiterhin.'}</p>
    </div>
  )
}

type TreeNode = { name: string; kids?: TreeNode[] }
const TREE: TreeNode = { name: '/registry', kids: [
  { name: 'minions', kids: [{ name: 'node1' }, { name: 'node2' }, { name: 'node3' }] },
  { name: 'pods', kids: [{ name: 'namespace1', kids: [{ name: 'pod1' }, { name: 'pod2' }] }, { name: 'namespace2', kids: [{ name: 'pod1' }, { name: 'pod2' }] }] },
  { name: 'replicasets', kids: [{ name: 'namespace1', kids: [{ name: 'replicaset1' }, { name: 'replicaset2' }] }] },
  { name: 'deployments', kids: [{ name: 'namespace1', kids: [{ name: 'deployment1' }, { name: 'deployment2' }] }] },
  { name: 'secrets' }, { name: 'roles' },
] }
function Node({ n, depth, path }: { n: TreeNode; depth: number; path: string }) {
  const [open, setOpen] = useState(depth < 1)
  const full = path + (path.endsWith('/') ? '' : '/') + n.name
  return (
    <div style={{ marginLeft: depth ? 16 : 0 }}>
      <button onClick={() => n.kids && setOpen(!open)} className={`flex items-center gap-1 mono text-[13px] py-0.5 ${n.kids ? 'text-accent' : 'text-dim cursor-default'}`}>
        {n.kids ? (open ? <ChevronDown size={14} /> : <ChevronRight size={14} />) : <span className="w-3.5" />}{n.name}
      </button>
      {open && n.kids?.map((k, i) => <Node key={i} n={k} depth={depth + 1} path={depth === 0 ? '/registry' : full} />)}
    </div>
  )
}
function EtcdTree() {
  return <div className="panel p-4"><div className="label mb-2">etcdctl get / --prefix --keys-only</div><Node n={TREE} depth={0} path="" /><p className="text-xs text-faint mt-2">Nodes heißen historisch „minions“. Namespace-gebundene Objekte liegen unter ihrem Namespace.</p></div>
}

const POD_STEPS: { title: string; md: string; active: CompId[]; edge: [CompId, CompId] | null }[] = [
  { title: '1 · Anfrage', md: 'kubectl sendet „Pod anlegen“ an den **kube-apiserver**.', active: ['kubectl', 'api'], edge: ['kubectl', 'api'] },
  { title: '2 · Prüfen & speichern', md: 'Der API-Server authentifiziert, validiert und schreibt das Pod-Objekt (noch **ohne Node**) nach **etcd**.', active: ['api', 'etcd'], edge: ['api', 'etcd'] },
  { title: '3 · Scheduler bemerkt', md: 'Der **Scheduler** beobachtet die API und sieht einen Pod ohne Node.', active: ['sched'], edge: ['api', 'sched'] },
  { title: '4 · Entscheidung', md: 'Er filtert und bewertet Nodes und meldet den gewählten Node an den API-Server.', active: ['sched', 'api'], edge: ['sched', 'api'] },
  { title: '5 · Zustand aktualisieren', md: 'Der API-Server vermerkt die Zuordnung in **etcd**.', active: ['api', 'etcd'], edge: ['api', 'etcd'] },
  { title: '6 · kubelet übernimmt', md: 'Das **kubelet** des gewählten Nodes sieht „dieser Pod gehört zu mir“.', active: ['kubelet'], edge: ['api', 'kubelet'] },
  { title: '7 · Container starten', md: 'Das kubelet weist die **Container Runtime** an, das Image zu ziehen und den Container zu starten.', active: ['kubelet', 'runtime', 'pod'], edge: ['kubelet', 'runtime'] },
  { title: '8 · Status melden', md: 'Das kubelet meldet den Status an den API-Server – der aktualisiert **etcd**.', active: ['kubelet', 'api', 'etcd'], edge: ['kubelet', 'api' as CompId] },
]
function PodCreate() {
  const [i, setI] = useState(0)
  const s = POD_STEPS[i]
  return (
    <div className="panel p-4">
      <ClusterDiagram active={s.active} edge={s.edge} />
      <div className="mt-2 flex items-start gap-3">
        <div className="flex-1"><div className="font-semibold text-accent">{s.title}</div><div className="text-sm text-dim"><Md text={s.md} /></div></div>
        <div className="flex gap-2 shrink-0">
          <button className="btn" disabled={i === 0} onClick={() => setI(i - 1)}>Zurück</button>
          <button className="btn btn-primary" disabled={i === POD_STEPS.length - 1} onClick={() => setI(i + 1)}>Weiter</button>
        </div>
      </div>
      <div className="flex gap-1 mt-3">{POD_STEPS.map((_, k) => <span key={k} className={`h-1 flex-1 rounded ${k <= i ? 'bg-accent' : 'bg-white/10'}`} />)}</div>
    </div>
  )
}

function ServiceProxy() {
  const [step, setStep] = useState(-1)
  const caps = [
    'Web-Pod (10.32.0.10, Node 1) sendet an die Service-IP 10.96.0.12 (Name: db).',
    'Auf Node 1 greift die von kube-proxy erzeugte iptables-Regel für 10.96.0.12.',
    'Regel schreibt das Ziel um: 10.96.0.12 → 10.32.0.15 (DNAT auf einen Backend-Pod).',
    'Das Pod-Netz transportiert das Paket zu Node 2.',
    'Der DB-Pod (10.32.0.15) nimmt das Paket an.',
  ]
  const pos = [{ x: 90, y: 110 }, { x: 175, y: 110 }, { x: 175, y: 110 }, { x: 420, y: 110 }, { x: 560, y: 110 }]
  const p = pos[Math.max(0, step)]
  return (
    <div className="panel p-4">
      <svg viewBox="0 0 700 220" className="w-full">
        <rect x="20" y="40" width="290" height="140" rx="12" fill="rgba(52,211,153,.04)" stroke="#1c2b40" /><text x="34" y="60" fontSize="11" className="fill-faint" letterSpacing="2" fontWeight="700">NODE 1</text>
        <rect x="390" y="40" width="290" height="140" rx="12" fill="rgba(52,211,153,.04)" stroke="#1c2b40" /><text x="404" y="60" fontSize="11" className="fill-faint" letterSpacing="2" fontWeight="700">NODE 2</text>
        <rect x="45" y="92" width="90" height="36" rx="8" fill="#0d1624" stroke="#2a4262" /><text x="90" y="114" textAnchor="middle" fontSize="12" className="fill-ink">web 10.32.0.10</text>
        <rect x="150" y="146" width="150" height="26" rx="6" fill="#0d1624" stroke={step === 1 || step === 2 ? 'rgb(var(--accent-rgb))' : '#2a4262'} /><text x="225" y="163" textAnchor="middle" fontSize="11" className="fill-dim">iptables (kube-proxy)</text>
        <circle cx="225" cy="92" r="30" fill="none" stroke="rgb(var(--accent-rgb))" strokeDasharray="4 4" /><text x="225" y="89" textAnchor="middle" fontSize="11" className="fill-accent">Service db</text><text x="225" y="103" textAnchor="middle" fontSize="11" className="fill-accent">10.96.0.12</text>
        <rect x="500" y="92" width="120" height="36" rx="8" fill="#0d1624" stroke={step === 4 ? '#34d399' : '#2a4262'} /><text x="560" y="114" textAnchor="middle" fontSize="12" className="fill-ink">db 10.32.0.15</text>
        <line x1="135" y1="110" x2="500" y2="110" stroke="#27405f" strokeDasharray="3 5" />
        <text x="350" y="205" textAnchor="middle" fontSize="11" className="fill-faint">Pod-Netzwerk (spannt alle Nodes auf)</text>
        {step >= 0 && <motion.circle r="8" fill="rgb(var(--accent-rgb))" initial={false} animate={{ cx: p.x + (step === 0 ? 50 : 0), cy: step === 1 || step === 2 ? 120 : 110 }} transition={{ duration: 0.8 }} />}
        {step >= 2 && <text x="350" y="28" textAnchor="middle" fontSize="12" className="fill-warn">Paketziel nach DNAT: 10.32.0.15</text>}
      </svg>
      <p className="text-sm text-dim min-h-10">{step < 0 ? 'Klicke „Paket senden“.' : caps[step]}</p>
      <div className="flex gap-2 mt-2">
        <button className="btn btn-primary" onClick={() => setStep(s => Math.min(4, s + 1))} disabled={step >= 4}><Play size={14} />{step < 0 ? 'Paket senden' : 'Nächster Schritt'}</button>
        <button className="btn" onClick={() => setStep(-1)}><RotateCcw size={14} />Zurücksetzen</button>
      </div>
    </div>
  )
}

function SchedulerPhases() {
  const pod = 2
  const nodes = [{ n: 'node-1', cpu: 1 }, { n: 'node-2', cpu: 4 }, { n: 'node-3', cpu: 8 }]
  const [phase, setPhase] = useState(0)
  const free = (c: number) => c - pod
  const best = nodes.filter(n => n.cpu >= pod).sort((a, b) => b.cpu - a.cpu)[0]
  return (
    <div className="panel p-4">
      <div className="label mb-2">Pod fordert {pod} CPU</div>
      <div className="grid gap-2">
        {nodes.map(n => {
          const out = phase >= 1 && n.cpu < pod
          return (
            <motion.div key={n.n} animate={{ opacity: out ? 0.35 : 1 }} className={`flex items-center gap-3 rounded-lg border px-3 py-2 ${phase === 2 && best.n === n.n ? 'border-ok bg-ok/10' : 'border-line bg-raised'}`}>
              <span className="mono w-16 text-sm">{n.n}</span>
              <span className="text-sm text-dim w-28">{n.cpu} CPU frei</span>
              {out && <span className="text-xs text-bad">✗ herausgefiltert (zu wenig CPU)</span>}
              {phase === 2 && !out && <>
                <div className="flex-1 h-2 bg-white/5 rounded"><motion.div className="h-2 bg-accent rounded" initial={{ width: 0 }} animate={{ width: `${(free(n.cpu) / 8) * 100}%` }} /></div>
                <span className="text-xs mono w-24 text-right">{free(n.cpu)} frei danach</span>
              </>}
            </motion.div>
          )
        })}
      </div>
      <div className="flex gap-2 mt-3 items-center">
        <button className="btn" onClick={() => setPhase(1)} disabled={phase >= 1}>1 · Filtern</button>
        <button className="btn btn-primary" onClick={() => setPhase(2)} disabled={phase !== 1}>2 · Bewerten</button>
        <button className="btn btn-ghost" onClick={() => setPhase(0)}>Reset</button>
        {phase === 2 && <span className="text-sm text-ok ml-2">→ {best.n} gewinnt (meiste Reserve nach Platzierung)</span>}
      </div>
    </div>
  )
}

function ControllerLoop() {
  const [t, setT] = useState(0)
  const state = t < 40 ? { l: 'Ready', c: 'text-ok', d: 'Der Node Controller prüft den Node alle 5 Sekunden. Solange Lebenszeichen kommen, ist alles in Ordnung.' }
    : t < 340 ? { l: 'Unreachable', c: 'text-warn', d: `Nach 40 s ohne Antwort als unreachable markiert. Noch ${340 - t} s Frist, bis die Pods entfernt werden.` }
    : { l: 'Eviction', c: 'text-bad', d: 'Frist abgelaufen: Pods werden vom Node entfernt. Pods eines ReplicaSets entstehen auf gesunden Nodes neu.' }
  return (
    <div className="panel p-4">
      <div className="label mb-1">Sekunden seit dem letzten Lebenszeichen: <span className="text-ink mono">{t} s</span></div>
      <input aria-label="Sekunden seit dem letzten Lebenszeichen" type="range" min={0} max={400} value={t} onChange={e => setT(+e.target.value)} className="w-full accent-[rgb(var(--accent-rgb))]" />
      <div className="relative h-3 rounded bg-white/5 mt-1"><div className="absolute inset-y-0 left-0 bg-ok/60 rounded-l" style={{ width: '10%' }} /><div className="absolute inset-y-0 bg-warn/60" style={{ left: '10%', width: '75%' }} /><div className="absolute inset-y-0 right-0 bg-bad/60 rounded-r" style={{ width: '15%' }} />
        <div className="absolute -top-1 w-0.5 h-5 bg-white" style={{ left: `${(t / 400) * 100}%` }} /></div>
      <div className="flex justify-between text-[10px] text-faint mt-1"><span>0</span><span>40 s</span><span>5 min Frist</span><span>340 s</span></div>
      <div className={`mt-3 font-semibold ${state.c}`}>{state.l}</div>
      <p className="text-sm text-dim"><Md text={state.d} /></p>
    </div>
  )
}

export function Diagram({ id, variant }: { id: DiagramId; variant?: string }) {
  switch (id) {
    case 'cluster': return <div className="panel p-3"><ClusterDiagram explorer /></div>
    case 'cri': return <CriDiagram />
    case 'etcd-tree': return <EtcdTree />
    case 'pod-create': return <PodCreate />
    case 'service-proxy': return <ServiceProxy />
    case 'scheduler-phases': return <SchedulerPhases />
    case 'controller-loop': return <ControllerLoop />
    case 'rs-sim': return <RsSim />
    case 'rollout-sim': return <RolloutSim />
    case 'yaml-anatomy': return <YamlAnatomy variant={variant} />
    case 'svc-sim': return <SvcSim variant={variant} />
    case 'ns-dns': return <NsDns />
    case 'apply-merge': return <ApplyMerge />
    case 'kubeadm-flow': return <KubeadmFlow />
    case 'sched-sim': return <SchedSim variant={variant} />
    case 'res-sim': return <ResourceSim />
    case 'static-pods': return <NodeAgents variant={variant} />
    case 'sched-pipeline': return <SchedPipeline />
    case 'metrics-pipeline': return <MetricsPipeline />
    case 'log-paths': return <LogPaths />
    case 'rollout-strategy': return <RolloutStrategy />
    case 'rollout-history': return <RolloutHistory />
    case 'drain-sim': return <DrainSim />
    case 'skew-matrix': return <SkewMatrix />
    case 'upgrade-flow': return <UpgradeFlow />
    case 'etcd-backup': return <EtcdBackup />
    case 'pod-share': return <PodShare />
    case 'init-flow': return <InitFlow />
    case 'probe-sim': return <ProbeSim />
    case 'auth-pipeline': return <AuthPipeline />
    case 'api-groups': return <ApiGroups />
    case 'rbac-scope': return <RbacScope />
    case 'authz-modes': return <AuthzModes />
    case 'sa-tokens': return <SaTokens />
    case 'img-pull': return <ImgPull />
    case 'docker-layers': return <DockerLayers />
    case 'vol-persist': return <VolPersist />
    case 'pvc-bind': return <PvcBind />
    case 'sc-dynamic': return <ScDynamic />
    case 'net-route': return <NetRoute />
    case 'cni-node': return <CniNode />
    case 'svc-rules': return <SvcRules />
    case 'k8s-dns': return <K8sDns />
    case 'ingress-route': return <IngressRoute />
    case 'cluster-size': return <ClusterSize />
    case 'ha-cp': return <HaControlPlane />
    case 'raft-quorum': return <RaftQuorum />
    case 'ns-bridge': return <NsBridge />
    case 'dns-flow': return <DnsFlow />
    case 'docker-net': return <DockerNet />
    case 'sec-ctx': return <SecCtx />
    case 'netpol-flow': return <NetPol />
    case 'cert-health': return <CertHealth />
    case 'csr-flow': return <CsrFlow />
    case 'kubeconfig-map': return <KubeconfigMap />
    case 'pki-chain': return <PkiChain />
    case 'tls-matrix': return <TlsMatrix />
    case 'cmd-args': return <CommandArgs />
    case 'cfg-inject': return <ConfigInject />
    case 'enc-order': return <EncryptionOrder />
    case 'pod-anatomy': return <PodAnatomy />
    case 'kubectl-lab': return <KubectlLab variant={variant} />
  }
}
