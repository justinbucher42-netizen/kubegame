/**
 * Kleiner, deterministischer kubectl-Simulator für Labor-Aufgaben.
 * Bildet das *Verhalten* nach (Deployment → ReplicaSet → Pods, Selbstheilung, Label-Selektion, Services/Endpoints,
 * Namespaces, ResourceQuota), keinen echten Cluster. Unterstützt nur die Befehle, die im Spiel gelehrt werden.
 */
import type { LabGoal, LabSeed, ImageDef } from './types'
import { b64enc, b64dec, b64err, nameErr, keyErr, dumpObj, resolveEnv, mountFiles, runContainer, execIn, shell1, DEFAULT_IMAGES, type SCm, type SSecret, type CfgLookup } from './config'
import { applyPods, promote, ensureRt, richLogs, richExec, richFile, richOut, describeRich, validateContainers, containerNames, type RichRt } from './pods'
import { secCmd, secWatch, apiGate, apiRunning, kubectlRbac, rbacApply, authGoal } from './auth'
import { initOps, lifecycle, etcdWatch, kubectlOps, hostOps, needsNode, opsGoal, pdbApply, nodeStatus, nodeVersion, shownTaints, nodeOps, ETCD_MANIFEST, type OpsState, type SPdb, type Hooks } from './ops'
import { imageFault, planRollout, resolveStrategy, strategyOf, podUsage, fmtM, fmtMi, DEFAULT_STRATEGY, type Strategy } from './rollout'
import { ensureSec } from './pki'
import { kubeconfigCmd, kcGoal } from './kcfg'
import { wsecCmd, wsecGoal, wsecTick, wsecInit, netpolApply } from './wsec'
import { netInit, netCmd, netGoal } from './net'
import { haInit, haCmd, haTick, haGate, haGoal } from './ha'
import { knetInit, knetCmd, knetTick, knetGoal, knetCurl, ingressApply, serviceApply, setKnetEmit } from './knet'
import { volCmd, volGoal, volTick, volInit, volObjectOp, volGate, volPlace, podVolCheck, setVolEmit } from './vol'
import { rbacCmd, rbacGoal, saApply, saSecretHook } from './rbac'
import { certsCmd, kubectlCsr, csrApply } from './certs'
import { parseYaml, asMap, asList, str, specFromYaml, parseTaint, taintStr, pick, evaluate, failMessage, tolerates, parseCpu, parseMem, fmtCpu, fmtMem, type PodSpec, type Taint, type Res, type NodeInfo } from './sched'

export interface SPod { name: string; ns: string; owner: string | null; node: string; image: string; labels: Record<string, string>; ip: string; created: number; restarts: number; /** noch keinem Node zugewiesen */ pending?: boolean; reason?: string; spec?: PodSpec , prio?: number; status?: string; logs?: string; static?: boolean; src?: string; srcText?: string; ds?: string; by?: string; schedNames?: string[]; /** läuft, ist aber nicht bereit (0/1) */ unready?: boolean
  /** Umgebung des laufenden Containers (beim Start eingefroren), Ausgabe des Programms, vom Laufzeit-Simulator gesetzt */ env?: Record<string, string>; rtOut?: string; rtExit?: number; rt?: boolean; frozen?: boolean
  /** Laufzeitzustand für Pods mit mehreren Containern/initContainers/Probes (siehe pods.ts) */ rich?: RichRt; rdy?: string }
export interface SNode { name: string; role: string; ip: string; labels: Record<string, string>; taints: Taint[]; unschedulable?: boolean; /** Kubelet meldet sich nicht mehr (Ausfall, Sektor 10) */ notReady?: boolean; cpu: number; mem: number; staticPath: string; manifests: Record<string, string> }
export interface SRs { spec?: PodSpec; name: string; ns: string; deploy: string | null; image: string; replicas: number; selector: Record<string, string>; labels: Record<string, string>; created: number }
export interface SDeploy { name: string; ns: string; image: string; container: string; replicas: number; labels: Record<string, string>; created: number; spec?: PodSpec; /** Last-applied-configuration (nur gesetzt durch apply bzw. create --save-config) */ applied?: { image: string; replicas?: number }
  strategy?: Strategy; /** Revisionen (neueste zuletzt) */ revs?: { n: number; rs: string; image: string; spec?: PodSpec; cause?: string; lines?: string[] }[]; cause?: string; restart?: number; shown?: boolean }
export interface SSvc { name: string; ns: string; type: 'ClusterIP' | 'NodePort' | 'LoadBalancer'; port: number; targetPort: number; nodePort?: number; selector: Record<string, string>; clusterIP: string; created: number }
export interface SQuota { name: string; ns: string; pods: number; hard?: { rcpu?: number; rmem?: number; lcpu?: number; lmem?: number } }
export interface SLimitRange { name: string; ns: string; def?: Partial<Res>; defReq?: Partial<Res>; max?: Partial<Res>; min?: Partial<Res> }
export interface SDs { name: string; ns: string; image: string; labels: Record<string, string>; spec?: PodSpec; created: number }
export interface SEvent { t: number; type: 'Normal' | 'Warning'; reason: string; obj: string; from: string; msg: string }
export interface SPrio { name: string; value: number; globalDefault?: boolean }
export interface SimState {
  t: number; seq: number; curlSeq: number
  ctxNs: string; namespaces: string[]
  nodes: SNode[]
  noScheduler: boolean
  deploys: SDeploy[]; rs: SRs[]; pods: SPod[]; svcs: SSvc[]; quotas: SQuota[]
  daemonsets: SDs[]; limitRanges: SLimitRange[]; priorityClasses: SPrio[]; events: SEvent[]
  /** Sektor 10: PodDisruptionBudgets, Versionen/Pakete, etcd-Zustand */
  pdbs: SPdb[]; ops: OpsState
  /** Shell-Kontext: Name des Nodes, auf dem man per `ssh` eingeloggt ist */
  host?: string
  deletedPods: number; peak: Record<string, number>; history: string[]; curlOk: string[]
  files: NonNullable<LabSeed['files']>
  cms: SCm[]; secrets: SSecret[]; images: Record<string, ImageDef>
  usage: NonNullable<LabSeed['usage']>; badImages: string[]; strictTls: boolean; logSeed: NonNullable<LabSeed['logs']>
}

const ALNUM = 'bcdfghjklmnpqrstvwxz2456789'
function hashStr(s: string, len: number, salt = 0): string {
  let h = 2166136261 ^ salt
  let out = ''
  for (let i = 0; i < len; i++) { for (const c of s + i) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; out += ALNUM[h % ALNUM.length] }
  return out
}
/** Liest die wenigen Felder, die der Simulator kennt, aus dem Manifest-Text (Fallback: vorgegebene Felder). */
function parseFile(f: NonNullable<LabSeed['files']>[string]): { name: string; image: string; replicas: number | undefined } {
  const t = f.text ?? ''
  const name = /^\s{2}name:\s*(\S+)/m.exec(t)?.[1] ?? f.name ?? 'unnamed'
  const image = /image:\s*(\S+)/.exec(t)?.[1] ?? f.image ?? 'nginx'
  const r = /^\s*replicas:\s*(\d+)/m.exec(t)
  return { name, image, replicas: r ? Number(r[1]) : (t.includes('replicas') ? undefined : f.replicas) }
}
/** Zusätzliche Pod-Labels aus `spec.template.metadata.labels` (außer `app`, das der Simulator selbst setzt). */
function tmplLabels(f: NonNullable<LabSeed['files']>[string]): Record<string, string> {
  try { const m = asMap(asMap(asMap(asMap(parseYaml(f.text)).spec).template).metadata); return Object.fromEntries(Object.entries(asMap(m.labels as never)).filter(([k]) => k !== 'app').map(([k, v]) => [k, String(v)])) } catch { return {} }
}
function deploySpecOf(f: NonNullable<LabSeed['files']>[string]): PodSpec | undefined {
  try { const y = asMap(parseYaml(f.text)); const t = asMap(asMap(asMap(y.spec).template).spec); return Object.keys(t).length ? specFromYaml(t) : undefined } catch { return undefined }
}
const baseName = (img: string) => img.split('/').pop()!.split(':')[0]
const SYS_NS = ['default', 'kube-node-lease', 'kube-public', 'kube-system']

function mkNode(name: string, role: string, i: number, labels: Record<string, string> = {}, taints: string[] = [], extra: { cpu?: number; memory?: string; staticPodPath?: string; manifests?: Record<string, string> } = {}): SNode {
  const cp = role === 'control-plane'
  const base: Record<string, string> = { 'kubernetes.io/hostname': name, 'kubernetes.io/os': 'linux', 'kubernetes.io/arch': 'amd64', ...(cp ? { 'node-role.kubernetes.io/control-plane': '' } : {}) }
  const ts = [...(cp ? ['node-role.kubernetes.io/control-plane:NoSchedule'] : []), ...taints].map(parseTaint).filter((t): t is Taint => !!t)
  return { name, role: cp ? 'control-plane' : '<none>', ip: `192.168.49.${2 + i}`, labels: { ...base, ...labels }, taints: ts, cpu: Math.round((extra.cpu ?? 4) * 1000), mem: parseMem(extra.memory ?? '8Gi') ?? 8 * 1024 ** 3, staticPath: extra.staticPodPath ?? '/etc/kubernetes/manifests', manifests: { ...(extra.manifests ?? {}) } }
}
export function newSim(seed: LabSeed = {}): SimState {
  const st: SimState = {
    t: 0, seq: 0, curlSeq: 0, ctxNs: seed.ctxNs ?? 'default', namespaces: [...SYS_NS, ...(seed.namespaces ?? [])],
    nodes: seed.nodes ? seed.nodes.map((n, i) => mkNode(n.name, n.role ?? 'worker', i, n.labels, n.taints, n)) : [mkNode('minikube', 'control-plane', 0), mkNode('minikube-m02', 'worker', 1)],
    noScheduler: !!seed.noScheduler,
    cms: (seed.configMaps ?? []).map(c => ({ name: c.name, ns: c.ns ?? 'default', data: { ...c.data }, created: 0 })), secrets: (seed.secrets ?? []).map(c => ({ name: c.name, ns: c.ns ?? 'default', type: c.type ?? 'Opaque', data: Object.fromEntries(Object.entries(c.data).map(([k, v]) => [k, b64enc(v)])), created: 0 })), images: { ...DEFAULT_IMAGES, ...(seed.images ?? {}) },
    pdbs: [], ops: undefined as unknown as OpsState, deploys: [], rs: [], pods: [], svcs: [], quotas: [], daemonsets: [], limitRanges: [], priorityClasses: [], events: [], deletedPods: 0, peak: {}, history: [], curlOk: [], files: structuredClone(seed.files ?? {}), usage: seed.usage ?? {}, badImages: seed.badImages ?? [], strictTls: !!seed.strictKubeletTls, logSeed: seed.logs ?? {},
  }
  st.ops = initOps(seed, st.nodes)
  if (seed.pki) ensureSec(st).ovr = seed.pki
  if (seed.wsec) wsecInit(st, seed.wsec)
  if (seed.vol) volInit(st, seed.vol)
  if (seed.net) netInit(st, seed.net)
  if (seed.knet) knetInit(st, seed.knet)
  if (seed.ha) haInit(st, seed.ha)
  if (seed.ops?.etcd) { const cp = st.nodes.find(n => n.role === 'control-plane'); if (cp && !cp.manifests['etcd.yaml']) cp.manifests['etcd.yaml'] = ETCD_MANIFEST }
  for (const b of seed.pdbs ?? []) st.pdbs.push({ name: b.name, ns: b.ns ?? 'default', selector: { ...b.selector }, minAvailable: b.minAvailable !== undefined ? String(b.minAvailable) : undefined, maxUnavailable: b.maxUnavailable !== undefined ? String(b.maxUnavailable) : undefined, created: 0 })
  for (const q of seed.quotas ?? []) st.quotas.push({ ...q })
  for (const d of seed.deployments ?? []) { const ns = d.ns ?? 'default'; if (!st.namespaces.includes(ns)) st.namespaces.push(ns); st.deploys.push({ name: d.name, ns, image: d.image, container: baseName(d.image), replicas: d.replicas, labels: { ...(d.labels ?? { app: d.name }) }, created: 0 }) }
  for (const p of seed.barePods ?? []) { const ns = p.ns ?? 'default'; { const np: SPod = { name: p.name, ns, owner: null, node: '', image: p.image, labels: { ...(p.labels ?? { run: p.name }) }, ip: ip(st), created: 0, restarts: 0 }; st.pods.push(np); placePod(st, np) } }
  for (const s of seed.services ?? []) st.svcs.push({ name: s.name, ns: s.ns ?? 'default', type: s.type ?? 'ClusterIP', port: s.port, targetPort: s.targetPort ?? s.port, nodePort: s.type && s.type !== 'ClusterIP' ? s.nodePort ?? 30000 + (st.svcs.length * 7) % 2000 : undefined, selector: s.selector, clusterIP: clusterIp(st), created: 0 })
  reconcile(st)
  const ev0 = st.events.length
  for (const sd of seed.deployments ?? []) if (sd.history?.length || sd.strategy || sd.cause) {
    const d = st.deploys.find(x => x.name === sd.name && x.ns === (sd.ns ?? 'default'))!
    if (sd.strategy) d.strategy = { type: sd.strategy, maxSurge: sd.maxSurge ?? '25%', maxUnavailable: sd.maxUnavailable ?? '25%' }
    if (sd.history?.length) {
      st.rs = st.rs.filter(r => r.deploy !== d.name); st.pods = st.pods.filter(p => !p.owner || st.rs.some(r => r.name === p.owner)); d.revs = undefined
      const final = d.image; const fc = sd.cause
      for (const h of [...sd.history, { image: final, cause: fc }]) { d.image = h.image; d.container = baseName(h.image); d.cause = h.cause; reconcile(st) }
    } else d.cause = sd.cause
  }
  if ((seed.deployments ?? []).some(sd => sd.history?.length)) st.events.length = ev0
  st.deletedPods = 0; st.history = []; st.events = st.events.filter(e => e.reason !== 'ScalingReplicaSet')
  return st
}
const ip = (st: SimState) => `10.244.${1 + (st.seq % 2)}.${2 + st.seq++ % 200}`
const clusterIp = (st: SimState) => `10.96.${10 + st.svcs.length}.${20 + st.svcs.length * 13 % 200}`
const isUp = (p: SPod) => !p.pending && !p.status && !p.unready
const emit = (st: SimState, type: SEvent['type'], reason: string, obj: string, from: string, msg: string, once = false) => {
  if (once && st.events.some(e => e.obj === obj && e.reason === reason && e.msg === msg)) return
  st.events.push({ t: st.t, type, reason, obj, from, msg })
}
const DEFAULT_SCHED = 'default-scheduler'
/** Namen aller aktiven Scheduler: der Standard plus laufende Scheduler-Pods (kube-system), deren Konfiguration gültig ist. */
export const activeSchedulers = (st: SimState) => [DEFAULT_SCHED, ...st.pods.filter(p => p.schedNames && !p.status && !p.pending).flatMap(p => p.schedNames!)]
const usedOn = (st: SimState, node: string): Res => st.pods.filter(p => p.node === node && !p.pending).reduce((a, p) => ({ cpu: a.cpu + (p.spec?.req?.cpu ?? 0), mem: a.mem + (p.spec?.req?.mem ?? 0) }), { cpu: 0, mem: 0 })
const nodeInfos = (st: SimState, ignore?: (p: SPod) => boolean): NodeInfo[] => st.nodes.map(n => {
  const there = st.pods.filter(x => x.node === n.name && !x.pending && !(ignore?.(x)))
  return { name: n.name, labels: n.labels, taints: n.taints, unschedulable: n.unschedulable, podCount: there.length, alloc: { cpu: n.cpu, mem: n.mem }, used: there.reduce((a, p) => ({ cpu: a.cpu + (p.spec?.req?.cpu ?? 0), mem: a.mem + (p.spec?.req?.mem ?? 0) }), { cpu: 0, mem: 0 }) }
})
/** Preemption: Verdrängt Pods mit niedrigerer Priorität, wenn der Pod sonst nur an Ressourcen scheitert (vereinfacht: sofort). */
function preempt(st: SimState, p: SPod): boolean {
  const prio = p.prio ?? 0
  for (const n of st.nodes) {
    const victims = st.pods.filter(x => x.node === n.name && !x.pending && !x.static && !x.ds && (x.prio ?? 0) < prio).sort((a, b) => (a.prio ?? 0) - (b.prio ?? 0))
    if (!victims.length) continue
    const without = evaluate(p.spec, nodeInfos(st, x => victims.includes(x)).filter(i => i.name === n.name))[0]
    if (!without.ok) continue
    const chosen: SPod[] = []
    while (!evaluate(p.spec, nodeInfos(st, x => chosen.includes(x)).filter(i => i.name === n.name))[0].ok) { const v = victims[chosen.length]; if (!v) break; chosen.push(v) }
    if (!evaluate(p.spec, nodeInfos(st, x => chosen.includes(x)).filter(i => i.name === n.name))[0].ok) continue
    for (const v of chosen) { emit(st, 'Normal', 'Preempted', `pod/${v.name}`, DEFAULT_SCHED, `Preempted by pod ${p.ns}/${p.name} on node ${n.name}`); st.pods = st.pods.filter(x => x !== v); st.deletedPods++ }
    p.node = n.name; p.pending = false; p.reason = undefined; p.by = DEFAULT_SCHED
    emit(st, 'Normal', 'Scheduled', `pod/${p.name}`, DEFAULT_SCHED, `Successfully assigned ${p.ns}/${p.name} to ${n.name} (nach Preemption von ${chosen.map(c => c.name).join(', ')})`)
    return true
  }
  return false
}
/** Scheduler: weist einem Pod einen Node zu oder lässt ihn Pending (Filter + Score aus sched.ts). */
export function placePod(st: SimState, p: SPod) {
  p.pending = true; p.node = ''
  if (p.static) return
  if (p.spec?.nodeName) {                      // nodeName: Scheduler wird umgangen, das kubelet des Nodes übernimmt
    if (st.nodes.some(n => n.name === p.spec!.nodeName)) { p.node = p.spec.nodeName; p.pending = false; p.reason = undefined } else p.reason = `node "${p.spec.nodeName}" not found`
    return
  }
  const sn = p.spec?.schedulerName ?? DEFAULT_SCHED
  if (sn !== DEFAULT_SCHED) { if (!activeSchedulers(st).includes(sn)) { p.reason = 'sched:' + sn; return } }
  else if (st.noScheduler) { p.reason = 'no-scheduler'; return }
  { const vg = volGate(st, p); if (vg) { p.reason = vg; emit(st, 'Warning', 'FailedScheduling', `pod/${p.name}`, sn, vg, true); return } }
  const r = pick(p.spec, nodeInfos(st))
  if (r.node) {
    const vp = volPlace(st, p, r.node); if (vp.fail) { p.reason = vp.fail; emit(st, 'Warning', 'FailedScheduling', `pod/${p.name}`, sn, vp.fail, true); return }
    r.node = vp.node ?? r.node
    p.node = r.node; p.pending = false; p.reason = undefined; p.by = sn
    emit(st, 'Normal', 'Scheduled', `pod/${p.name}`, sn, `Successfully assigned ${p.ns}/${p.name} to ${r.node}`)
    return
  }
  const onlyResources = r.verdicts.every(v => v.ok || v.reason === 'resources' || v.reason === 'taint' || v.reason === 'unschedulable') && r.verdicts.some(v => v.reason === 'resources')
  if (onlyResources && (p.prio ?? 0) > 0 && preempt(st, p)) return
  p.reason = failMessage(r.verdicts)
  emit(st, 'Warning', 'FailedScheduling', `pod/${p.name}`, sn, p.reason, true)
}
function retryPending(st: SimState) {
  const waiting = st.pods.filter(p => p.pending && p.reason !== 'no-scheduler' && !p.spec?.nodeName && !p.static)
  for (const p of waiting.sort((a, b) => (b.prio ?? 0) - (a.prio ?? 0) || a.created - b.created)) placePod(st, p)   // PrioritySort: hohe Priorität zuerst
}
setVolEmit(emit, retryPending); setKnetEmit(emit)
function quotaLines(st: SimState, q: SQuota): [string, string, string][] {
  const ps = st.pods.filter(p => p.ns === q.ns); const sum = (f: (p: SPod) => number) => ps.reduce((a, p) => a + f(p), 0)
  const out: [string, string, string][] = []
  if (q.pods !== Infinity) out.push(['pods', String(ps.length), String(q.pods)])
  if (q.hard?.rcpu !== undefined) out.push(['requests.cpu', fmtCpu(sum(p => p.spec?.req?.cpu ?? 0)), fmtCpu(q.hard.rcpu)])
  if (q.hard?.rmem !== undefined) out.push(['requests.memory', fmtMem(sum(p => p.spec?.req?.mem ?? 0)), fmtMem(q.hard.rmem)])
  if (q.hard?.lcpu !== undefined) out.push(['limits.cpu', fmtCpu(sum(p => p.spec?.lim?.cpu ?? 0)), fmtCpu(q.hard.lcpu)])
  if (q.hard?.lmem !== undefined) out.push(['limits.memory', fmtMem(sum(p => p.spec?.lim?.mem ?? 0)), fmtMem(q.hard.lmem)])
  return out
}
const qos = (p: SPod) => { const sp = p.spec; if (!sp?.containers) return 'BestEffort'; return sp.lim?.cpu !== undefined && sp.lim?.mem !== undefined && sp.req?.cpu === sp.lim.cpu && sp.req?.mem === sp.lim.mem ? 'Guaranteed' : 'Burstable' }
const resBlock = (p: SPod) => {
  const r = p.spec?.req, l = p.spec?.lim; if (!r && !l) return ''
  const ln = (o?: { cpu?: number; mem?: number }) => [o?.cpu ? `cpu: ${fmtCpu(o.cpu)}` : '', o?.mem ? `memory: ${fmtMem(o.mem)}` : ''].filter(Boolean)
  return `    Limits:\n${ln(l).map(x => `      ${x}\n`).join('')}    Requests:\n${ln(r).map(x => `      ${x}\n`).join('')}`
}
const resTxt = (r: Partial<Res>) => ({ cpu: r.cpu !== undefined ? fmtCpu(r.cpu) : '', mem: r.mem !== undefined ? fmtMem(r.mem) : '' })
/** Admission: PriorityClass, LimitRange (Defaults + Grenzen), ResourceQuota (Ressourcen). Liefert eine Fehlermeldung oder null; mutiert den Pod (Defaults, Priorität). */
export function admit(st: SimState, np: SPod): string | null {
  const pc = np.spec?.priorityClassName
  if (pc) {
    const c = st.priorityClasses.find(x => x.name === pc) ?? (pc === 'system-cluster-critical' ? { name: pc, value: 2000000000 } : pc === 'system-node-critical' ? { name: pc, value: 2000001000 } : undefined)
    if (!c) return `pods "${np.name}" is forbidden: no PriorityClass with name ${pc} was found`
    np.prio = c.value
  } else np.prio = st.priorityClasses.find(x => x.globalDefault)?.value ?? 0
  for (const lr of st.limitRanges.filter(l => l.ns === np.ns)) {
    const sp: PodSpec = np.spec ?? (np.spec = {})
    const lim = { ...(sp.lim ?? {}) }; let req = sp.req ? { ...sp.req } : undefined
    if (lim.cpu === undefined) lim.cpu = lr.def?.cpu ?? lr.max?.cpu
    if (lim.mem === undefined) lim.mem = lr.def?.mem ?? lr.max?.mem
    if (!sp.req) { const r = { cpu: lr.defReq?.cpu ?? lim.cpu ?? 0, mem: lr.defReq?.mem ?? lim.mem ?? 0 }; if (r.cpu || r.mem) req = r }
    else { if (!sp.req.cpu && lr.defReq?.cpu) req = { ...req!, cpu: lr.defReq.cpu }; if (!sp.req.mem && lr.defReq?.mem) req = { ...req!, mem: lr.defReq.mem } }
    const chk = (k: 'cpu' | 'mem', fmt: (n: number) => string, name: string) => {
      const mx = lr.max?.[k], mn = lr.min?.[k]
      if (mx !== undefined && lim[k] !== undefined && lim[k]! > mx) return `maximum ${name} usage per Container is ${fmt(mx)}, but limit is ${fmt(lim[k]!)}`
      if (mn !== undefined && req && req[k] < mn) return `minimum ${name} usage per Container is ${fmt(mn)}, but request is ${fmt(req[k])}`
      return null
    }
    const err = chk('cpu', fmtCpu, 'cpu') ?? chk('mem', fmtMem, 'memory')
    if (err) return `pods "${np.name}" is forbidden: ${err}`
    sp.lim = lim.cpu !== undefined || lim.mem !== undefined ? lim : sp.lim; if (req) sp.req = req
  }
  for (const q of st.quotas.filter(q => q.ns === np.ns && q.hard)) {
    const others = st.pods.filter(x => x.ns === np.ns && x !== np)
    const sum = (f: (x: SPod) => number) => others.reduce((a, x) => a + f(x), 0)
    const checks: [number | undefined, string, number, number, (n: number) => string][] = [
      [q.hard!.rcpu, 'requests.cpu', np.spec?.req?.cpu ?? 0, sum(x => x.spec?.req?.cpu ?? 0), fmtCpu],
      [q.hard!.rmem, 'requests.memory', np.spec?.req?.mem ?? 0, sum(x => x.spec?.req?.mem ?? 0), fmtMem],
      [q.hard!.lcpu, 'limits.cpu', np.spec?.lim?.cpu ?? 0, sum(x => x.spec?.lim?.cpu ?? 0), fmtCpu],
      [q.hard!.lmem, 'limits.memory', np.spec?.lim?.mem ?? 0, sum(x => x.spec?.lim?.mem ?? 0), fmtMem],
    ]
    for (const [hard, name, mine, used, fmt] of checks) {
      if (hard === undefined) continue
      if (!mine) return `pods "${np.name}" is forbidden: failed quota: ${q.name}: must specify ${name}`
      if (used + mine > hard) return `pods "${np.name}" is forbidden: exceeded quota: ${q.name}, requested: ${name}=${fmt(mine)}, used: ${name}=${fmt(used)}, limited: ${name}=${fmt(hard)}`
    }
  }
  return null
}
const DS_TOL = ['node.kubernetes.io/not-ready', 'node.kubernetes.io/unreachable', 'node.kubernetes.io/disk-pressure', 'node.kubernetes.io/memory-pressure', 'node.kubernetes.io/pid-pressure', 'node.kubernetes.io/unschedulable']
/** DaemonSet-Controller: genau ein Pod je passendem Node (Taints/Selector/Affinity gelten; Standard-Tolerations für Node-Zustände). */
function reconcileDs(st: SimState) {
  for (const d of st.daemonsets) {
    for (const n of st.nodes) {
      const spec: PodSpec = { ...(d.spec ?? {}), req: undefined, nodeName: undefined, tolerations: [...(d.spec?.tolerations ?? []), ...DS_TOL.map(key => ({ key, operator: 'Exists' as const }))] }
      const ok = evaluate(spec, [{ name: n.name, labels: n.labels, taints: n.taints, podCount: 0 }])[0].ok
      const has = st.pods.find(p => p.ds === d.name && p.ns === d.ns && p.node === n.name)
      if (ok && !has) { const np: SPod = { name: `${d.name}-${hashStr(d.name + n.name + st.seq, 5, st.seq)}`, ns: d.ns, owner: null, node: n.name, image: d.image, labels: { ...d.labels }, ip: ip(st), created: st.t, restarts: 0, ds: d.name, spec: d.spec ? { ...d.spec } : undefined, prio: 0 }; st.seq++; admit(st, np); st.pods.push(np) }
      if (!ok && has) st.pods = st.pods.filter(p => p !== has)
    }
  }
  st.pods = st.pods.filter(p => !p.ds || (st.daemonsets.some(d => d.name === p.ds && d.ns === p.ns) && st.nodes.some(n => n.name === p.node)))
}
/** kubelet: erzeugt Static Pods (und ihre Mirror-Pods) aus dem Manifest-Verzeichnis jedes Nodes. */
function reconcileStatic(st: SimState) {
  const want = new Set<string>()
  for (const n of st.nodes) for (const [file, text] of Object.entries(n.manifests)) {
    let doc: Record<string, unknown>; try { doc = asMap(parseYaml(text)) } catch { continue }
    if (str(doc.kind as never) !== 'Pod') continue
    const meta = asMap(doc.metadata as never); const spec = asMap(doc.spec as never)
    const base = str(meta.name as never); const c0 = asMap(asList(spec.containers as never)[0]); const image = str(c0.image as never); if (!base || !image) continue
    const name = `${base}-${n.name}`; const ns = str(meta.namespace as never) ?? 'default'; const key = `${n.name}/${file}`; want.add(key)
    const labels = Object.fromEntries(Object.entries(asMap(meta.labels as never)).map(([k, v]) => [k, String(v)]))
    const ex = st.pods.find(p => p.static && p.src === key)
    if (ex && ex.srcText === text) continue
    if (ex) st.pods = st.pods.filter(p => p !== ex)
    st.pods.push({ name, ns, owner: null, node: n.name, image, labels, ip: ip(st), created: st.t, restarts: 0, static: true, src: key, srcText: text, spec: specFromYaml(spec), prio: 0 })
  }
  st.pods = st.pods.filter(p => !p.static || (p.src && want.has(p.src)))
}
/** Entfernt Pods, die ein NoExecute-Taint nicht tolerieren (Eviction). */
function evictNoExecute(st: SimState) {
  st.pods = st.pods.filter(p => { if (!p.node) return true; const n = st.nodes.find(n => n.name === p.node); return !n?.taints.some(t => t.effect === 'NoExecute' && !tolerates(p.spec?.tolerations, t)) })
}
const matches = (labels: Record<string, string>, sel: Record<string, string>) => Object.keys(sel).length > 0 && Object.entries(sel).every(([k, v]) => labels[k] === v)
const rsName = (d: SDeploy) => `${d.name}-${hashStr(d.name + d.image + (d.spec ? JSON.stringify(d.spec) : '') + (d.restart ? '#' + d.restart : ''), 10)}`
const rsOf = (st: SimState, p: SPod) => st.rs.find(r => r.name === p.owner && r.ns === p.ns)
const podsOfDeploy = (st: SimState, d: SDeploy) => st.pods.filter(p => p.ns === d.ns && rsOf(st, p)?.deploy === d.name && isUp(p))
export const endpointsOf = (st: SimState, s: SSvc) => st.pods.filter(p => p.ns === s.ns && isUp(p) && matches(p.labels, s.selector))



const containersOf = (st: SimState, p: SPod): { name: string; image: string }[] => {
  if (p.spec?.cnames?.length) return p.spec.cnames
  const d = st.deploys.find(x => x.name === rsOf(st, p)?.deploy && x.ns === p.ns)
  return [{ name: d?.container ?? baseName(p.image), image: p.image }]
}
/** Neue Pod-Vorlage = neue Revision (Rollback auf alte Vorlage verschiebt deren ReplicaSet ans Ende); erzeugt die Rollout-Ereignisse. */
function trackRevision(st: SimState, d: SDeploy, name: string) {
  d.revs ??= []
  const last = d.revs[d.revs.length - 1]
  if (last?.rs === name) { last.image = d.image; return }
  const i = d.revs.findIndex(x => x.rs === name); const prevEntry = i >= 0 ? d.revs.splice(i, 1)[0] : undefined
  const rev = { n: d.revs.reduce((m, x) => Math.max(m, x.n), 0) + 1, rs: name, image: d.image, spec: d.spec, cause: prevEntry ? prevEntry.cause : d.cause, lines: [] as string[] }
  d.revs.push(rev)
  const obj = `deployment/${d.name}`
  if (!last) { emit(st, 'Normal', 'ScalingReplicaSet', obj, 'deployment-controller', `Scaled up replica set ${name} to ${d.replicas}`); return }
  const strat = d.strategy ?? DEFAULT_STRATEGY
  const oldCount = st.pods.filter(p => p.ns === d.ns && p.owner === last.rs).length
  const fault = imageFault(d.image, st.badImages)
  const plan = planRollout(d.replicas, oldCount, strat, !fault)
  const R = d.replicas
  let n = 0, o = oldCount
  for (const x of plan.steps) {
    emit(st, 'Normal', 'ScalingReplicaSet', obj, 'deployment-controller', `Scaled ${x.to > x.from ? 'up' : 'down'} replica set ${x.rs === 'new' ? name : last.rs} to ${x.to} from ${x.from}`)
    if (x.rs === 'new') n = x.to; else o = x.to
    // kubectl rollout status meldet je Zustand: erst „x out of R new replicas“, dann „y old replicas pending termination“
    const line = n < R ? `Waiting for deployment "${d.name}" rollout to finish: ${n} out of ${R} new replicas have been updated...` : o > 0 ? `Waiting for deployment "${d.name}" rollout to finish: ${o} old replicas are pending termination...` : (strat.type === 'Recreate' ? `Waiting for deployment "${d.name}" rollout to finish: 0 of ${R} updated replicas are available...` : '')
    if (line && rev.lines![rev.lines!.length - 1] !== line) rev.lines!.push(line)
  }
  if (strat.type === 'Recreate') rev.lines!.unshift(`Waiting for deployment "${d.name}" rollout to finish: 0 out of ${R} new replicas have been updated...`)
  d.shown = false
}
/** Soll-Replikate je ReplicaSet; bei defektem neuem Image bleibt der Rollout in den Grenzen von maxSurge/maxUnavailable stecken. */
function planReplicas(st: SimState, d: SDeploy, name: string) {
  const rss = st.rs.filter(r => r.deploy === d.name && r.ns === d.ns)
  for (const r of rss) r.replicas = r.name === name ? d.replicas : 0
  const strat = d.strategy ?? DEFAULT_STRATEGY
  if (!imageFault(d.image, st.badImages) || (d.revs?.length ?? 0) < 2 || strat.type === 'Recreate') return
  const prevRev = d.revs![d.revs!.length - 2]; const prev = rss.find(r => r.name === prevRev.rs); const cur = rss.find(r => r.name === name)
  if (!prev || !cur || imageFault(prevRev.image, st.badImages)) return
  const { surge, unavail } = resolveStrategy(strat, d.replicas)
  prev.replicas = Math.max(0, d.replicas - unavail); cur.replicas = Math.min(d.replicas, surge + unavail)
}
/** Gesundheitszustand der Pods: Image-Fehler (ImagePullBackOff/CrashLoopBackOff) und metrics-server ohne gültige kubelet-Zertifikate. */
function applyHealth(st: SimState) {
  wsecTick(st, emit)
  volTick(st)
  for (const p of st.pods) {
    const r = rsOf(st, p); if (!r || p.node === '' || p.pending) continue
    const fault = imageFault(r.image, st.badImages)
    if (fault === 'pull' && !p.status) { p.status = 'ImagePullBackOff'; emit(st, 'Warning', 'Failed', `pod/${p.name}`, 'kubelet', `Failed to pull image "${r.image}": rpc error: code = NotFound desc = failed to pull and unpack image "docker.io/library/${r.image}": not found`, true); emit(st, 'Warning', 'BackOff', `pod/${p.name}`, 'kubelet', `Back-off pulling image "${r.image}"`, true) }
    if (fault === 'crash' && !p.status) { p.status = 'CrashLoopBackOff'; p.restarts = Math.max(p.restarts, 3); emit(st, 'Warning', 'BackOff', `pod/${p.name}`, 'kubelet', `Back-off restarting failed container ${baseName(r.image)} in pod ${p.name}`, true) }
    if (r.deploy === 'metrics-server' && r.ns === 'kube-system') p.unready = st.strictTls && !(r.spec?.args ?? []).includes('--kubelet-insecure-tls')
  }
}
const metricsReady = (st: SimState) => st.deploys.some(d => d.name === 'metrics-server' && d.ns === 'kube-system' && podsOfDeploy(st, d).length > 0)
const deployCounts = (st: SimState, d: SDeploy) => { const name = rsName(d); return { up: podsOfDeploy(st, d).length, updated: st.pods.filter(p => p.ns === d.ns && p.owner === name).length } }
/** Controller-Schleife: bringt Ist- an Soll-Zustand heran (Deployment-, ReplicaSet-Controller) */
const cfgLookup = (st: SimState): CfgLookup => ({
  cm: (ns, n) => st.cms.find(c => c.ns === ns && c.name === n) ?? (n === 'kube-root-ca.crt' && st.namespaces.includes(ns) ? { name: n, ns, data: { 'ca.crt': '-----BEGIN CERTIFICATE-----\nMIIC…(Cluster-CA)…\n-----END CERTIFICATE-----' }, created: 0 } : undefined),
  secret: (ns, n) => st.secrets.find(c => c.ns === ns && c.name === n),
})
const imageDef = (st: SimState, image: string) => st.images[baseName(image)]
/** Container-Start: löst env/envFrom/Volumes auf (fehlende Referenzen → CreateContainerConfigError bzw. ContainerCreating) und lässt die Mini-Laufzeit Befehl/Args des Images ausführen. */
function applyConfig(st: SimState) {
  const L = cfgLookup(st)
  for (const p of st.pods) {
    if (p.frozen || p.spec?.rich) continue
    if (p.rt) { p.status = undefined; p.rt = false }
    if (p.pending || p.static || p.status || !p.spec) continue
    const sp = p.spec; const def = imageDef(st, p.image)
    const hasCfg = !!(sp.env?.length || sp.envFrom?.length || sp.mounts?.length)
    if (!hasCfg && !def) continue
    const cname = sp.cnames?.[0]?.name ?? baseName(p.image)
    const r = resolveEnv(p.ns, p.name, sp.envFrom, sp.env, sp.mounts, L)
    if (r.missing) {
      p.status = r.missing.mount ? 'ContainerCreating' : 'CreateContainerConfigError'; p.rt = true; p.env = undefined; p.rtOut = undefined
      emit(st, 'Warning', r.missing.mount ? 'FailedMount' : 'Failed', `pod/${p.name}`, 'kubelet', r.missing.msg, true)
      continue
    }
    p.env = r.env
    if (!def) { p.frozen = true; continue }
    const res = runContainer(def, sp.command, sp.args, r.env, mountFiles(p.ns, sp.mounts, L), cname)
    p.rtOut = res.out.join('\n'); p.rtExit = res.exit
    if (res.startErr) { p.status = 'RunContainerError'; p.rt = true; emit(st, 'Warning', 'Failed', `pod/${p.name}`, 'kubelet', `Error: failed to create containerd task: failed to create shim task: OCI runtime create failed: runc create failed: unable to start container process: ${res.startErr}`, true); continue }
    if (res.forever) { p.frozen = true; continue }
    const pol = sp.restartPolicy ?? 'Always'
    if (res.exit !== 0) {
      if (pol === 'Never') { p.status = 'Error'; p.frozen = true } else { p.status = 'CrashLoopBackOff'; p.restarts = Math.max(p.restarts, 3); emit(st, 'Warning', 'BackOff', `pod/${p.name}`, 'kubelet', `Back-off restarting failed container ${cname} in pod ${p.name}`, true) }
    } else if (pol === 'Never' || pol === 'OnFailure') { p.status = 'Completed'; p.frozen = true }
    else { p.status = 'CrashLoopBackOff'; p.restarts = Math.max(p.restarts, 3); emit(st, 'Warning', 'BackOff', `pod/${p.name}`, 'kubelet', `Back-off restarting failed container ${cname} in pod ${p.name}`, true) }
    p.rt = true
  }
}
export function reconcile(st: SimState) {
  for (const d of st.deploys) {
    const name = rsName(d)
    let cur = st.rs.find(r => r.name === name && r.ns === d.ns)
    if (!cur) { cur = { spec: d.spec, name, ns: d.ns, deploy: d.name, image: d.image, replicas: d.replicas, selector: { ...d.labels }, labels: { ...d.labels }, created: st.t }; st.rs.push(cur) }
    if (JSON.stringify(cur.spec ?? {}) !== JSON.stringify(d.spec ?? {})) { st.pods = st.pods.filter(p => !(p.owner === cur!.name && p.ns === cur!.ns)); cur.spec = d.spec }   // geänderte Pod-Vorlage → Pods werden neu erzeugt (vereinfachter Rollout)
    trackRevision(st, d, name); planReplicas(st, d, name)
    st.peak[d.name] = Math.max(st.peak[d.name] ?? 0, d.replicas)
  }
  st.rs = st.rs.filter(r => !r.deploy || st.deploys.some(d => d.name === r.deploy && d.ns === r.ns))
  for (const r of st.rs) {
    for (const p of st.pods) {
      if (p.ns !== r.ns) continue
      if (p.owner === r.name && !matches(p.labels, r.selector)) p.owner = null
      else if (p.owner === null && matches(p.labels, r.selector)) p.owner = r.name
    }
    let mine = st.pods.filter(p => p.ns === r.ns && p.owner === r.name)
    while (mine.length > r.replicas) { const victim = mine.sort((a, b) => b.created - a.created)[0]; st.pods = st.pods.filter(p => p !== victim); mine = mine.filter(p => p !== victim) }
    const quota = st.quotas.filter(q => q.ns === r.ns).reduce((m, q) => Math.min(m, q.pods), Infinity)
    while (mine.length < r.replicas) {
      if (st.pods.filter(p => p.ns === r.ns).length >= quota) break          // ResourceQuota: „forbidden: exceeded quota“
      const p: SPod = { name: `${r.name}-${hashStr(String(st.seq), 5, st.seq)}`, ns: r.ns, owner: r.name, node: '', image: r.image, labels: { ...r.labels }, ip: ip(st), created: st.t, restarts: 0, spec: r.spec ? { ...r.spec } : undefined }
      const aerr = admit(st, p)
      if (aerr) { emit(st, 'Warning', 'FailedCreate', `replicaset/${r.name}`, 'replicaset-controller', `Error creating: ${aerr}`, true); break }
      st.seq++; st.pods.push(p); placePod(st, p); mine.push(p)
    }
  }
  st.pods = st.pods.filter(p => !p.owner || st.rs.some(r => r.name === p.owner && r.ns === p.ns))
  reconcileDs(st); reconcileStatic(st)
  retryPending(st)
  applyHealth(st)
  promote(st)
  applyConfig(st)
  applyPods(st, { L: cfgLookup(st) })
}

function legacyLogs(st: SimState, p: SPod, ns: string): string {
  if (p.logs) return p.logs
  if (p.schedNames) { const by = st.pods.filter(x => x.by && p.schedNames!.includes(x.by) && x.by !== DEFAULT_SCHED); return `I0101 00:00:01.000000       1 server.go:154] "Starting Kubernetes Scheduler" version="v1.30.0"\nI0101 00:00:02.000000       1 leaderelection.go:250] successfully acquired lease ${ns}/${p.name}\n${by.map(x => `I0101 00:00:05.000000       1 schedule_one.go:314] "Successfully bound pod to node" pod="${x.ns}/${x.name}" node="${x.node}"`).join('\n')}`.trim() }
  return baseName(p.image) === 'mongo' ? '{"t":"…","s":"I","c":"NETWORK","msg":"Waiting for connections","attr":{"port":27017}}' : baseName(p.image) === 'nginx' ? '/docker-entrypoint.sh: Configuration complete; ready for start up' : `(Logs von ${p.image})`
}

const IMG_LOGS: Record<string, string[]> = {
  'event-simulation': ['INFO  event received id=1001 type=click user=u-17', 'INFO  event received id=1002 type=view user=u-04', 'WARN  slow consumer, queue=12', 'INFO  event received id=1003 type=click user=u-17'],
  'image-processor': ['INFO  processing image img-0042.png (1.2 MB)', 'INFO  resized img-0042.png -> 640x480', 'INFO  processing image img-0043.png (0.8 MB)'],
}
/** Logtext eines Containers: Seed-Eintrag (`POD/CONTAINER` bzw. `POD`, optional `:previous`) vor Fehlerbildern vor Image-Standard. */
function logText(st: SimState, p: SPod, c: { name: string; image: string }, ns: string, previous: boolean): string {
  const suf = previous ? ':previous' : ''
  const keys = Object.keys(st.logSeed).filter(k => { const b = k.replace(/:previous$/, ''); return (previous ? k.endsWith(':previous') : !k.endsWith(':previous')) && (b === p.name || p.name.startsWith(b + '-') || b === `${p.name}/${c.name}` || (b.includes('/') && `${p.name}/${c.name}`.startsWith(b.split('/')[0] + '-') && b.split('/')[1] === c.name)) }).sort((a, b) => b.length - a.length)
  const byImage = Object.keys(st.logSeed).find(k => k.startsWith('@') && k.replace(/:previous$/, '') === '@' + p.image + '' && (previous ? k.endsWith(':previous') : !k.endsWith(':previous')))
  if (byImage) return st.logSeed[byImage]
  if (keys.length) return st.logSeed[keys[0]]
  if (previous && st.logSeed[p.name + suf] === undefined) { /* fällt durch */ }
  if (p.rtOut !== undefined) return p.rtOut
  if (p.status === 'CrashLoopBackOff' && !p.logs) return `Error: failed to start application: configuration "${baseName(p.image)}.conf" not found\n(exit code 1)`
  if (p.unready && p.name.startsWith('metrics-server')) return 'E1209 10:02:11.482016       1 scraper.go:140] "Failed to scrape node" err="Get \\"https://192.168.49.2:10250/metrics/resource\\": tls: failed to verify certificate: x509: cannot validate certificate for 192.168.49.2 because it doesn\'t contain any IP SANs" node="minikube"'
  const g = IMG_LOGS[baseName(c.image)] ?? IMG_LOGS[c.name]; if (g && !p.logs) return g.join('\n')
  return legacyLogs(st, p, ns)
}
function age(st: SimState, created: number) { const s = Math.max(1, st.t - created); return s < 120 ? `${s}s` : `${Math.floor(s / 60)}m` }
function table(rows: string[][]) {
  const w = rows[0].map((_, i) => Math.max(...rows.map(r => r[i].length)))
  return rows.map(r => r.map((c, i) => c.padEnd(w[i] + 3)).join('').trimEnd()).join('\n')
}
const SYSTEM = ['coredns-5dd5756b68-x7k2p', 'etcd-minikube', 'kube-apiserver-minikube', 'kube-controller-manager-minikube', 'kube-proxy-8qzvt', 'kube-scheduler-minikube', 'storage-provisioner']
const lbl = (l: Record<string, string>) => Object.entries(l).map(([k, v]) => `${k}=${v}`).join(',')

function parseSelector(args: string[]): Record<string, string> | null {
  const i = args.findIndex(a => a === '-l' || a === '--selector' || a.startsWith('--selector=') || a.startsWith('-l='))
  if (i < 0) return null
  const v = args[i].includes('=') && (args[i].startsWith('--selector=') || args[i].startsWith('-l=')) ? args[i].split('=').slice(1).join('=') : args[i + 1]
  const sel: Record<string, string> = {}
  for (const part of (v ?? '').split(',')) { const [k, val] = part.split('='); if (k && val !== undefined) sel[k] = val }
  return sel
}
/** Label-Selektor (`-l`/`--selector`): a=b, a==b, a!=b, a, !a, a in (x,y), a notin (x,y) */
function parseSel(args: string[]): ((l: Record<string, string>) => boolean) | null {
  const i = args.findIndex(a => a === '-l' || a === '--selector' || a.startsWith('--selector=') || a.startsWith('-l='))
  if (i < 0) return null
  const v = (args[i].startsWith('--selector=') || args[i].startsWith('-l=')) ? args[i].split('=').slice(1).join('=') : args.slice(i + 1).filter(x => !x.startsWith('-')).join(' ')
  const parts: string[] = []; let depth = 0, cur = ''
  for (const c of v.replace(/^['"]|['"]$/g, '')) { if (c === '(') depth++; if (c === ')') depth--; if (c === ',' && depth === 0) { parts.push(cur); cur = '' } else cur += c }
  if (cur) parts.push(cur)
  const tests = parts.map(x => x.trim()).filter(Boolean).map(x => {
    let m: RegExpExecArray | null
    if ((m = /^([\w./-]+)\s+(in|notin)\s*\(([^)]*)\)$/.exec(x))) { const vals = m[3].split(',').map(t => t.trim()); return (l: Record<string, string>) => (m![2] === 'in' ? l[m![1]] !== undefined && vals.includes(l[m![1]]) : l[m![1]] === undefined || !vals.includes(l[m![1]])) }
    if ((m = /^([\w./-]+)\s*!=\s*(.*)$/.exec(x))) return (l: Record<string, string>) => l[m![1]] !== m![2]
    if ((m = /^([\w./-]+)\s*==?\s*(.*)$/.exec(x))) return (l: Record<string, string>) => l[m![1]] === m![2]
    if (x.startsWith('!')) return (l: Record<string, string>) => l[x.slice(1)] === undefined
    return (l: Record<string, string>) => l[x] !== undefined
  })
  return l => tests.every(t => t(l))
}
const flagVal = (args: string[], name: string) => {
  const i = args.findIndex(a => a === `--${name}` || a.startsWith(`--${name}=`))
  if (i < 0) return undefined
  return args[i].includes('=') ? args[i].split('=').slice(1).join('=') : args[i + 1]
}
const kindOf = (s: string) => { const k = (s ?? '').replace(/\/.*$/, ''); return k.length <= 3 ? k : k.replace(/s$/, '') }

export interface Result { out: string; err?: boolean; /** `echo` ohne -n: hängt beim Weiterreichen per Pipe einen Zeilenumbruch an */ trail?: boolean }

const TOP_OK = ['apiVersion', 'kind', 'metadata', 'spec', 'status']
const PSC_OK = ['runAsUser', 'runAsGroup', 'runAsNonRoot', 'fsGroup', 'fsGroupChangePolicy', 'supplementalGroups', 'seccompProfile', 'seLinuxOptions', 'sysctls', 'windowsOptions', 'appArmorProfile', 'supplementalGroupsPolicy']
const CSC_OK = ['allowPrivilegeEscalation', 'capabilities', 'privileged', 'procMount', 'readOnlyRootFilesystem', 'runAsGroup', 'runAsNonRoot', 'runAsUser', 'seLinuxOptions', 'seccompProfile', 'windowsOptions', 'appArmorProfile']
const SPEC_OK = ['containers', 'initContainers', 'nodeName', 'nodeSelector', 'tolerations', 'affinity', 'restartPolicy', 'volumes', 'serviceAccountName', 'serviceAccount', 'priorityClassName', 'schedulerName', 'hostNetwork', 'terminationGracePeriodSeconds', 'imagePullSecrets', 'securityContext', 'dnsPolicy', 'topologySpreadConstraints']
const CONT_OK = ['restartPolicy', 'lifecycle', 'stdin', 'tty', 'terminationMessagePath', 'name', 'image', 'ports', 'env', 'envFrom', 'resources', 'command', 'args', 'volumeMounts', 'imagePullPolicy', 'livenessProbe', 'readinessProbe', 'startupProbe', 'securityContext', 'workingDir']
/** Strenge Feldprüfung wie der API-Server („strict decoding“): unbekannte Felder werden abgelehnt. */
function strictCheck(kind: string, doc: Record<string, unknown>, spec: Record<string, unknown> | null, verb: string, file: string): string | null {
  const bad = (field: string) => `Error from server (BadRequest): error when ${verb} "${file}": ${kind} in version "v1" cannot be handled as a ${kind}: strict decoding error: unknown field "${field}"`
  for (const k of Object.keys(doc)) if (!TOP_OK.includes(k)) return bad(k)
  if (spec) {
    for (const k of Object.keys(spec)) if (!SPEC_OK.includes(k)) return bad('spec.' + k)
    const cs = Array.isArray(spec.containers) ? spec.containers : []
    for (let i = 0; i < cs.length; i++) for (const k of Object.keys((cs[i] ?? {}) as object)) if (!CONT_OK.includes(k)) return bad(`spec.containers[${i}].${k}`)
    if (kind === 'Pod') {
      const psc = asMap(spec.securityContext as never); for (const k of Object.keys(psc)) if (!PSC_OK.includes(k)) return bad(`spec.securityContext.${k}`)
      for (let i = 0; i < cs.length; i++) { const sc = asMap(asMap(cs[i] as never).securityContext as never); for (const k of Object.keys(sc)) if (!CSC_OK.includes(k)) return bad(`spec.containers[${i}].securityContext.${k}`) }
      if (spec.imagePullSecret !== undefined) return bad('spec.imagePullSecret')
    }
  }
  return null
}
/** Typfehler wie beim JSON-Dekodieren im API-Server: Env-Werte, command und args müssen Strings sein (`value: 3306` ist ungültig, `value: "3306"` nicht). */
function typeCheck(containers: unknown, prefix: string, kind: string, verb: string, file: string): string | null {
  const tn = (v: unknown) => (typeof v === 'number' ? 'number' : typeof v === 'boolean' ? 'bool' : Array.isArray(v) ? 'array' : v && typeof v === 'object' ? 'object' : null)
  const mk = (t: string, struct: string, field: string) => `Error from server (BadRequest): error when ${verb} "${file}": ${kind} in version "v1" cannot be handled as a ${kind}: json: cannot unmarshal ${t} into Go struct field ${struct}.${field} of type string`
  for (const c of asList(containers as never)) {
    const m = asMap(c)
    for (const e of asList(m.env)) { const t = tn(asMap(e).value); if (t) return mk(t, 'EnvVar', `${prefix}.env.value`) }
    for (const f of ['command', 'args']) for (const a of asList(m[f])) { const t = tn(a); if (t) return mk(t, 'Container', `${prefix}.${f}`) }
  }
  return null
}
function podFromFile(st: SimState, f: NonNullable<LabSeed['files']>[string], file: string, ns: string, verb: string): { pod?: SPod; err?: string } {
  let doc: Record<string, unknown>
  try { doc = asMap(parseYaml(f.text)) } catch (e) { return { err: `error: error parsing ${file}: ${(e as Error).message}` } }
  const meta = asMap(doc.metadata as never); const spec = asMap(doc.spec as never)
  const strict = strictCheck('Pod', doc, spec, verb, file); if (strict) return { err: strict }
  const te = typeCheck(spec.containers, 'spec.containers', 'Pod', verb, file); if (te) return { err: te }
  { const ve = validateContainers(spec, 'spec'); if (ve) return { err: `The Pod "${str(meta.name as never) ?? ''}" is invalid: ${ve}` } }
  { const vv = podVolCheck(spec, str(meta.name as never) ?? ''); if (vv) return { err: vv } }
  const name = str(meta.name as never); if (!name) return { err: `error: error validating "${file}": metadata.name fehlt` }
  const c0 = asMap(asList(spec.containers as never)[0]); const image = str(c0.image as never)
  if (!image) return { err: `The Pod "${name}" is invalid: spec.containers: Required value` }
  const labels = Object.fromEntries(Object.entries(asMap(meta.labels as never)).map(([k, v]) => [k, String(v)]))
  const pns = str(meta.namespace as never) ?? ns
  return { pod: { name, ns: pns, owner: null, node: '', image, labels, ip: ip(st), created: st.t, restarts: 0, spec: specFromYaml(spec) } }
}
/** Scheduler-Pod (kube-scheduler im Container): liest `--config`, prüft Flags und apiVersion; bei Fehlern CrashLoopBackOff. */
const SCHED_FLAGS = ['config', 'kubeconfig', 'leader-elect', 'authentication-kubeconfig', 'authorization-kubeconfig', 'bind-address', 'secure-port', 'v', 'client-ca-file', 'tls-cert-file', 'tls-private-key-file', 'feature-gates', 'requestheader-client-ca-file', 'authentication-tolerate-lookup-failure']
function setupSchedulerPod(st: SimState, np: SPod) {
  const cmd = np.spec?.command; if (!cmd || !/kube-scheduler$/.test(cmd[0] ?? '')) return
  const fail = (msg: string) => { np.status = 'CrashLoopBackOff'; np.restarts = 4; np.logs = `Error: ${msg}\nUsage:\n  kube-scheduler [flags]` }
  let cfgPath: string | undefined
  for (const a of cmd.slice(1)) {
    const m = /^--([^=\s]+)(.*)$/.exec(a)
    if (!m) { return fail(`unknown command "${a}" for "kube-scheduler"`) }
    if (!SCHED_FLAGS.includes(m[1]) || /^\s/.test(m[2])) return fail(`unknown flag: --${m[1]}${/^\s/.test(m[2]) ? m[2] : ''}`)
    if (m[1] === 'config') cfgPath = m[2].replace(/^=/, '')
  }
  if (!cfgPath) { np.schedNames = [DEFAULT_SCHED]; return }
  const file = st.files[cfgPath.split('/').pop()!]
  if (!file) return fail(`failed to read config file "${cfgPath}": open ${cfgPath}: no such file or directory`)
  let y: Record<string, unknown>; try { y = asMap(parseYaml(file.text)) } catch (e) { return fail(`couldn't decode config: ${(e as Error).message}`) }
  const av = str(y.apiVersion as never)
  if (str(y.kind as never) !== 'KubeSchedulerConfiguration' || av !== 'kubescheduler.config.k8s.io/v1') return fail(`no kind "${str(y.kind as never)}" is registered for version "${av}" in scheme`)
  const names = asList(y.profiles as never).map(x => str(asMap(x).schedulerName as never) ?? DEFAULT_SCHED)
  np.schedNames = names.length ? names : [DEFAULT_SCHED]
}
/** Objekte, deren Art sich aus dem YAML ergibt: DaemonSet, PriorityClass, LimitRange, ResourceQuota. */
function objectOp(st: SimState, cmd: string, f: NonNullable<LabSeed['files']>[string], fname: string, ns: string): Result {
  let doc: Record<string, unknown>
  try { doc = asMap(parseYaml(f.text)) } catch (e) { return { out: `error: error parsing ${fname}: ${(e as Error).message}`, err: true } }
  const kind = str(doc.kind as never) ?? ''; const meta = asMap(doc.metadata as never); const spec = asMap(doc.spec as never)
  const name = str(meta.name as never); const ons = str(meta.namespace as never) ?? ns
  const verb = cmd === 'create' ? 'creating' : cmd === 'replace' ? 'replacing' : 'applying'
  const bad = (field: string) => ({ out: `Error from server (BadRequest): error when ${verb} "${fname}": ${kind} in version "v1" cannot be handled as a ${kind}: strict decoding error: unknown field "${field}"`, err: true })
  if (!name) return { out: `error: error validating "${fname}": metadata.name fehlt`, err: true }
  if (['Role', 'RoleBinding', 'ClusterRole', 'ClusterRoleBinding'].includes(kind)) { if (cmd !== 'apply' && cmd !== 'create') return { out: `Für ${kind} werden im Labor nur apply/create unterstützt.`, err: true }; return rbacApply(st, cmd, doc, name, ons, fname, str(doc.apiVersion as never) ?? '') }
  if (kind === 'CertificateSigningRequest') { if (cmd !== 'apply' && cmd !== 'create') return { out: 'Für CertificateSigningRequest werden im Labor nur apply/create unterstützt.', err: true }; return csrApply(st, cmd, doc, fname, { user: 'kubernetes-admin', groups: ['kubeadm:cluster-admins', 'system:authenticated'], kind: 'cert' }) }
  if (kind === 'PodDisruptionBudget') return pdbApply(st, cmd, doc, name, ons, fname, str(doc.apiVersion as never) ?? '')
  if (['PersistentVolume', 'PersistentVolumeClaim', 'StorageClass'].includes(kind)) return volObjectOp(st, cmd, doc, ons, fname, f.text)
  if (kind === 'Ingress') return ingressApply(st, cmd, doc, name, ons, fname, f.text)
  if (kind === 'Service') return serviceApply(st, cmd, doc, name, ons, fname)
  if (kind === 'NetworkPolicy') return netpolApply(st, cmd, doc, name, ons, fname, f.text)
  if (kind === 'ServiceAccount') { if (cmd !== 'apply' && cmd !== 'create') return { out: 'Für ServiceAccount werden im Labor nur apply/create unterstützt.', err: true }; return saApply(st, cmd, doc, name, ons, fname) }
  if (kind === 'ConfigMap' || kind === 'Secret') { const r = cfgObjectOp(st, cmd, doc, kind, name, ons, fname, verb); if (kind === 'Secret' && !r.err) saSecretHook(st, doc, name, ons); return r }
  if (cmd !== 'apply' && cmd !== 'create') return { out: `Für ${kind} werden im Labor nur apply/create unterstützt.`, err: true }
  const exists = (has: boolean, plural: string, grp = '') => has && cmd === 'create' ? { out: `Error from server (AlreadyExists): error when creating "${fname}": ${plural}${grp} "${name}" already exists`, err: true } as Result : null
  if (kind === 'PriorityClass') {
    for (const k of Object.keys(doc)) if (!['apiVersion', 'kind', 'metadata', 'value', 'globalDefault', 'description', 'preemptionPolicy'].includes(k)) return bad(k)
    const value = Number(doc.value); if (doc.value === undefined || isNaN(value)) return { out: `The PriorityClass "${name}" is invalid: value: Required value`, err: true }
    const ex = st.priorityClasses.find(c => c.name === name); const e = exists(!!ex, 'priorityclasses', '.scheduling.k8s.io'); if (e) return e
    if (ex && ex.value !== value) return { out: `The PriorityClass "${name}" is invalid: value: Forbidden: may not be changed in an update.`, err: true }
    const gd = doc.globalDefault === true; if (gd && st.priorityClasses.some(c => c.globalDefault && c.name !== name)) return { out: `The PriorityClass "${name}" is invalid: globalDefault: Forbidden: only one PriorityClass can be marked as globalDefault.`, err: true }
    if (ex) { ex.globalDefault = gd; return { out: `priorityclass.scheduling.k8s.io/${name} configured` } }
    st.priorityClasses.push({ name, value, globalDefault: gd }); reconcile(st); return { out: `priorityclass.scheduling.k8s.io/${name} created` }
  }
  if (kind === 'LimitRange') {
    const lim = asMap(asList(spec.limits as never)[0]); const cv = (m: unknown) => { const o = asMap(m as never); return { cpu: parseCpu(str(o.cpu as never)), mem: parseMem(str(o.memory as never)) } }
    if (str(lim.type as never) !== 'Container') return { out: `Im Labor wird nur \`type: Container\` unterstützt.`, err: true }
    const lr: SLimitRange = { name, ns: ons, def: cv(lim.default), defReq: cv(lim.defaultRequest), max: cv(lim.max), min: cv(lim.min) }
    const ex = st.limitRanges.find(l => l.name === name && l.ns === ons); const e = exists(!!ex, 'limitranges'); if (e) return e
    if (ex) Object.assign(ex, lr); else st.limitRanges.push(lr)
    reconcile(st)
    return { out: `limitrange/${name} ${ex ? 'configured' : 'created'}` }
  }
  if (kind === 'ResourceQuota') {
    const h = asMap(spec.hard as never); const g = (k: string, f: (v: string) => number | undefined) => (h[k] !== undefined ? f(String(h[k])) : undefined)
    const q: SQuota = { name, ns: ons, pods: h.pods !== undefined ? Number(h.pods) : Infinity, hard: { rcpu: g('requests.cpu', parseCpu), rmem: g('requests.memory', parseMem), lcpu: g('limits.cpu', parseCpu), lmem: g('limits.memory', parseMem) } }
    const ex = st.quotas.find(x => x.name === name && x.ns === ons); const e = exists(!!ex, 'resourcequotas'); if (e) return e
    if (ex) Object.assign(ex, q); else st.quotas.push(q)
    reconcile(st); return { out: `resourcequota/${name} ${ex ? 'configured' : 'created'}` }
  }
  if (kind === 'DaemonSet') {
    for (const k of Object.keys(doc)) if (!TOP_OK.includes(k)) return bad(k)
    for (const k of Object.keys(spec)) if (!['selector', 'template', 'updateStrategy', 'minReadySeconds', 'revisionHistoryLimit'].includes(k)) return bad('spec.' + k)
    const tmpl = asMap(spec.template as never); const tspec = asMap(tmpl.spec as never)
    const strict = strictCheck('DaemonSet', {}, tspec, verb, fname); if (strict) return { out: strict, err: true }
    const tlabels = Object.fromEntries(Object.entries(asMap(asMap(tmpl.metadata as never).labels as never)).map(([k, v]) => [k, String(v)]))
    const sel = Object.fromEntries(Object.entries(asMap(asMap(spec.selector as never).matchLabels as never)).map(([k, v]) => [k, String(v)]))
    if (!Object.keys(sel).length) return { out: `The DaemonSet "${name}" is invalid: spec.selector: Required value`, err: true }
    if (!matches(tlabels, sel)) return { out: `The DaemonSet "${name}" is invalid: spec.template.metadata.labels: Invalid value: map[string]string${JSON.stringify(tlabels)}: \`selector\` does not match template \`labels\``, err: true }
    const image = str(asMap(asList(tspec.containers as never)[0]).image as never); if (!image) return { out: `The DaemonSet "${name}" is invalid: spec.template.spec.containers: Required value`, err: true }
    const ex = st.daemonsets.find(d => d.name === name && d.ns === ons); const e = exists(!!ex, 'daemonsets', '.apps'); if (e) return e
    const ds: SDs = { name, ns: ons, image, labels: tlabels, spec: specFromYaml(tspec), created: st.t }
    if (ex) Object.assign(ex, ds); else st.daemonsets.push(ds)
    reconcile(st); return { out: `daemonset.apps/${name} ${ex ? 'configured' : 'created'}` }
  }
  return { out: `error: no matches for kind "${kind}" – im Labor nicht unterstützt`, err: true }
}
const specKey = (sp?: PodSpec) => JSON.stringify(sp ?? {}, (k, v) => (k === 'raw' && v ? { ...v, containers: asList(v.containers).map((c: unknown) => ({ ...asMap(c as never), image: undefined })), initContainers: undefined } : v))

function podFileOp(st: SimState, cmd: string, f: NonNullable<LabSeed['files']>[string], fname: string, ns: string, rest: string[]): Result {
  const verb = cmd === 'apply' || cmd === 'create' ? 'creating' : cmd === 'replace' ? 'replacing' : 'diffing'
  if (f.kind === 'Binding') {
    if (cmd !== 'create') return { out: 'error: Binding-Objekte lassen sich nur mit `kubectl create -f` anlegen.', err: true }
    let doc: Record<string, unknown>; try { doc = asMap(parseYaml(f.text)) } catch (e) { return { out: `error: error parsing ${fname}: ${(e as Error).message}`, err: true } }
    const name = str(asMap(doc.metadata as never).name as never); const target = str(asMap(doc.target as never).name as never)
    return bindPod(st, name ?? '', target ?? '', ns)
  }
  const r = podFromFile(st, f, fname, ns, verb); if (r.err) return { out: r.err, err: true }
  const np = r.pod!; const ex = st.pods.find(p => p.name === np.name && p.ns === np.ns)
  if (cmd === 'diff') return { out: ex ? (specKey(ex.spec) === specKey(np.spec) ? '' : `-  spec: ${specKey(ex.spec)}\n+  spec: ${specKey(np.spec)}`) : `+  Pod ${np.name} (neu)` }
  if (cmd === 'replace') {
    if (!ex) return { out: `Error from server (NotFound): error when replacing "${fname}": pods "${np.name}" not found`, err: true }
    if (!rest.includes('--force')) {
      if (specKey(ex.spec) !== specKey(np.spec)) return { out: `The Pod "${np.name}" is invalid: spec: Forbidden: pod updates may not change fields other than \`spec.containers[*].image\`, \`spec.initContainers[*].image\`, \`spec.activeDeadlineSeconds\`, \`spec.tolerations\` (only additions to existing tolerations) or \`spec.terminationGracePeriodSeconds\` (allow only non-negative values)`, err: true }
      return { out: `pod/${np.name} replaced` }
    }
    st.pods = st.pods.filter(p => p !== ex); st.deletedPods++
    st.pods.push(np); placePod(st, np); reconcile(st); return { out: `pod "${np.name}" deleted\npod/${np.name} replaced` }
  }
  if (ex) {
    if (cmd === 'create') return { out: `Error from server (AlreadyExists): error when creating "${fname}": pods "${np.name}" already exists`, err: true }
    if (specKey(ex.spec) === specKey(np.spec) && ex.image === np.image) return { out: `pod/${np.name} unchanged` }
    return { out: `The Pod "${np.name}" is invalid: spec: Forbidden: pod updates may not change fields other than \`spec.containers[*].image\`, \`spec.initContainers[*].image\`, \`spec.activeDeadlineSeconds\`, \`spec.tolerations\` (only additions to existing tolerations) or \`spec.terminationGracePeriodSeconds\` (allow only non-negative values)\n(Tipp: Pod-Spezifikationen sind weitgehend unveränderlich – lösche den Pod oder nutze \`kubectl replace --force -f\`.)`, err: true }
  }
  const q = st.quotas.find(q => q.ns === np.ns && q.pods !== Infinity)
  if (q && st.pods.filter(p => p.ns === np.ns).length >= q.pods) return { out: `Error from server (Forbidden): pods "${np.name}" is forbidden: exceeded quota: ${q.name}`, err: true }
  const aerr = admit(st, np); if (aerr) return { out: `Error from server (Forbidden): ${aerr}`, err: true }
  setupSchedulerPod(st, np)
  st.pods.push(np); placePod(st, np); reconcile(st)
  return { out: `pod/${np.name} created` }
}
/** Binding: simuliert, was der Scheduler tut – setzt nodeName eines noch nicht zugewiesenen Pods. */
function bindPod(st: SimState, podName: string, nodeName: string, ns: string): Result {
  const p = st.pods.find(p => p.name === podName && p.ns === ns)
  if (!p) return { out: `Error from server (NotFound): pods "${podName}" not found`, err: true }
  if (!nodeName || !st.nodes.some(n => n.name === nodeName)) return { out: `Error from server (NotFound): nodes "${nodeName}" not found`, err: true }
  if (!p.pending) return { out: `Error from server (Conflict): Operation cannot be fulfilled on pods/binding "${podName}": pod ${podName} is already assigned to node "${p.node}"`, err: true }
  p.node = nodeName; p.pending = false; p.reason = undefined; p.spec = { ...(p.spec ?? {}), nodeName }
  return { out: `binding/${podName} created` }
}

const CP_STATIC = ['etcd.yaml', 'kube-apiserver.yaml', 'kube-controller-manager.yaml', 'kube-scheduler.yaml']
/** Befehle auf einem Node (nach `ssh NODE`): Static-Pod-Verzeichnis, kubelet-Konfiguration, crictl. */
function hostCmd(st: SimState, line: string, args: string[]): Result | null {
  const n = st.nodes.find(x => x.name === st.host)!
  const dirOf = (path: string) => path.replace(/\/[^/]*$/, '') || '/'
  const underStatic = (path: string) => path.replace(/\/$/, '') === n.staticPath || dirOf(path) === n.staticPath
  const KCFG = '/var/lib/kubelet/config.yaml'
  if (/^ps aux \| grep kubelet$/.test(line) || /^systemctl (cat|status) kubelet$/.test(line)) return { out: `root  612  1.2  /usr/bin/kubelet --bootstrap-kubeconfig=/etc/kubernetes/bootstrap-kubelet.conf --kubeconfig=/etc/kubernetes/kubelet.conf --config=${KCFG} --container-runtime-endpoint=unix:///var/run/containerd/containerd.sock` }
  if (args[0] === 'hostname') return { out: n.name }
  if (args[0] === 'cat' && args[1] === KCFG) return { out: `apiVersion: kubelet.config.k8s.io/v1beta1\nkind: KubeletConfiguration\nauthentication:\n  anonymous:\n    enabled: false\ncgroupDriver: systemd\nclusterDNS:\n- 10.96.0.10\nclusterDomain: cluster.local\nstaticPodPath: ${n.staticPath}\nsyncFrequency: 1m0s` }
  if (args[0] === 'ls') {
    const path = (args.filter(a => !a.startsWith('-'))[1] ?? '.').replace(/\/$/, '')
    if (path === n.staticPath) return { out: [...new Set([...(n.role === 'control-plane' && n.staticPath === '/etc/kubernetes/manifests' ? CP_STATIC : []), ...Object.keys(n.manifests)])].join('  ') }
    if (path === '/etc/kubernetes') return { out: 'admin.conf  kubelet.conf  manifests  pki' }
    if (path === '/var/lib/kubelet') return { out: 'config.yaml  pki  pods' }
    return { out: Object.keys(st.files).join('  ') }
  }
  if (args[0] === 'cat' && args[1]) {
    if (underStatic(args[1])) { const t = n.manifests[args[1].split('/').pop()!]; return t !== undefined ? { out: t } : { out: `cat: ${args[1]}: No such file or directory`, err: true } }
    const f = st.files[args[1]]; return f ? { out: f.text } : { out: `cat: ${args[1]}: No such file or directory`, err: true }
  }
  if (args[0] === 'cp' && args[1] && args[2]) {
    const f = st.files[args[1]]; if (!f) return { out: `cp: cannot stat '${args[1]}': No such file or directory`, err: true }
    if (underStatic(args[2])) { const fn = args[2].endsWith('/') || args[2].replace(/\/$/, '') === n.staticPath ? args[1] : args[2].split('/').pop()!; n.manifests[fn] = f.text; reconcile(st); return { out: '' } }
    return { out: '' }
  }
  if (args[0] === 'rm' && args[1]) {
    const target = args.filter(a => !a.startsWith('-'))[1]
    if (underStatic(target)) { const fn = target.split('/').pop()!; if (!(fn in n.manifests)) return { out: `rm: cannot remove '${target}': No such file or directory`, err: true }; delete n.manifests[fn]; reconcile(st); return { out: '' } }
    return { out: `rm: cannot remove '${target}': No such file or directory`, err: true }
  }
  if (args[0] === 'sed' && args[1] === '-i') {
    const m0 = /^s([\/#|])(.+?)\1(.*?)\1g?$/.exec((args[2] ?? '').replace(/^['"]|['"]$/g, '')); const m = m0 ? [m0[0], m0[2], m0[3]] : null; const fn = (args[3] ?? '').split('/').pop()!
    if (underStatic(args[3] ?? '') && m) { if (!(fn in n.manifests)) return { out: `sed: can't read ${args[3]}: No such file or directory`, err: true }; if (!n.manifests[fn].includes(m[1])) return { out: `sed: "${m[1]}" kommt in ${fn} nicht vor (Datei unverändert)`, err: true }; n.manifests[fn] = n.manifests[fn].split(m[1]).join(m[2].replace(/\\n/g, '\n')); reconcile(st); return { out: '' } }
    return null
  }
  if (args[0] === 'crictl' && args[1] === 'ps') {
    const mine = st.pods.filter(p => p.node === n.name && !p.pending)
    const sys = n.role === 'control-plane' ? ['etcd', 'kube-apiserver', 'kube-controller-manager', 'kube-scheduler'].filter(x => x !== 'kube-apiserver' || apiRunning(st)) : []
    const row = (img: string, name: string, pod: string, i: number) => [`${'a1b2c3d4e5f6'.slice(0, 11 - String(i).length)}${i}`, img, '2 days ago', 'Running', name, '0', `p${String(i).padStart(11, '0')}`, pod]
    return { out: table([['CONTAINER', 'IMAGE', 'CREATED', 'STATE', 'NAME', 'ATTEMPT', 'POD ID', 'POD'], ...sys.map((x, i) => row(`registry.k8s.io/${x}:v1.30.0`, x, `${x}-${n.name}`, i + 1)), ...mine.map((p, i) => row(p.image, baseName(p.image), p.name, i + 10))]) }
  }
  if (args[0] === 'kubectl' && n.role !== 'control-plane') return { out: `The connection to the server localhost:8080 was refused – auf Worker-Nodes gibt es keine kubeconfig. Mit \`exit\` zurück auf deinen Arbeitsplatz (kubectl).`, err: true }
  if (args[0] === 'kubectl') return null
  if (['docker', 'nerdctl'].includes(args[0])) return { out: `${args[0]}: Auf diesem Node läuft containerd – nutze \`crictl ps\`.`, err: true }
  return { out: `${args[0]}: Auf dem Node sind im Labor nur ls, cat, cp, rm, sed -i, crictl ps und hostname verfügbar (\`exit\` kehrt zurück).`, err: true }
}

// ---------- ConfigMaps & Secrets ----------
const CFG_KIND = (k: string) => (['configmap', 'configmaps', 'cm'].includes(k) ? 'ConfigMap' : ['secret', 'secrets'].includes(k) ? 'Secret' : null)
const plural = (k: 'ConfigMap' | 'Secret') => (k === 'ConfigMap' ? 'configmaps' : 'secrets')
const slug = (k: 'ConfigMap' | 'Secret') => (k === 'ConfigMap' ? 'configmap' : 'secret')
const jsonObj = (kind: 'ConfigMap' | 'Secret', o: { name: string; ns: string; data: Record<string, string>; type?: string }) => ({ apiVersion: 'v1', kind, metadata: { name: o.name, namespace: o.ns }, data: o.data, ...(kind === 'Secret' ? { type: o.type ?? 'Opaque' } : {}) })
function jsonPath(obj: unknown, expr: string): string {
  const m = /^\{(.*)\}$/.exec(expr.trim()); const path = (m ? m[1] : expr).trim()
  const parts = [...path.matchAll(/\.((?:\\.|[^.[\]])+)|\['([^']+)'\]/g)].map(x => (x[1] ?? x[2]).replace(/\\\./g, '.'))
  let cur: unknown = obj
  for (const k of parts) { if (cur === null || typeof cur !== 'object') return ''; cur = (cur as Record<string, unknown>)[k] }
  return cur === null || cur === undefined ? '' : typeof cur === 'object' ? JSON.stringify(cur) : String(cur)
}
/** `kubectl create configmap|secret generic NAME --from-literal/--from-file/--from-env-file [--dry-run=client -o yaml]` */
function createCfg(st: SimState, kind: 'ConfigMap' | 'Secret', rest: string[], ns: string): Result {
  const skip = kind === 'ConfigMap' ? 1 : 2
  const lits: string[] = [], fls: string[] = [], envf: string[] = [], pos: string[] = []
  const VAL = ['-n', '--namespace', '-o', '--output', '--type']
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]; const eq = a.indexOf('=')
    const val = (flag: string) => (a === flag ? rest[++i] ?? '' : a.slice(eq + 1))
    if (a === '--from-literal' || a.startsWith('--from-literal=')) lits.push(val('--from-literal'))
    else if (a === '--from-file' || a.startsWith('--from-file=')) fls.push(val('--from-file'))
    else if (a === '--from-env-file' || a.startsWith('--from-env-file=')) envf.push(val('--from-env-file'))
    else if (VAL.includes(a)) i++
    else if (a.startsWith('-')) continue
    else pos.push(a)
  }
  const names = pos.slice(skip)
  if (kind === 'Secret' && pos[1] !== 'generic') return { out: pos[1] === 'tls' || pos[1] === 'docker-registry' ? `Im Labor wird nur \`kubectl create secret generic\` unterstützt (${pos[1]}-Secrets folgen in den Sektoren zu TLS und Image-Sicherheit).` : `error: must specify one of: generic, docker-registry, tls`, err: true }
  if (names.length !== 1) return { out: `error: exactly one NAME is required, got ${names.length}`, err: true }
  const name = names[0]
  const ne = nameErr(kind, name); if (ne) return { out: ne, err: true }
  const data: Record<string, string> = {}
  const add = (k: string, v: string): string | null => { const ke = keyErr(kind, name, k); if (ke) return ke; if (k in data) return `error: cannot add key "${k}", another key by that name already exists in Data for ${kind} "${name}"`; data[k] = kind === 'Secret' ? b64enc(v) : v; return null }
  for (const l of lits) { const eq = l.indexOf('='); if (eq <= 0) return { out: `error: invalid literal source ${l}, expected key=value`, err: true }; const e = add(l.slice(0, eq), l.slice(eq + 1)); if (e) return { out: e, err: true } }
  for (const f of fls) {
    const eq = f.indexOf('='); const path = eq > 0 ? f.slice(eq + 1) : f; const key = eq > 0 ? f.slice(0, eq) : path.split('/').pop()!
    const file = st.files[path.split('/').pop()!] ?? st.files[path]; if (!file) return { out: `error: error reading ${path}: no such file or directory`, err: true }
    const e = add(key, file.text); if (e) return { out: e, err: true }
  }
  for (const f of envf) {
    const file = st.files[f.split('/').pop()!] ?? st.files[f]; if (!file) return { out: `error: error reading ${f}: no such file or directory`, err: true }
    for (const line of file.text.split('\n')) { const t = line.trim(); if (!t || t.startsWith('#')) continue; const eq = t.indexOf('='); const e = add(eq < 0 ? t : t.slice(0, eq), eq < 0 ? '' : t.slice(eq + 1)); if (e) return { out: e, err: true } }
  }
  const type = (() => { const i = rest.findIndex(a => a === '--type' || a.startsWith('--type=')); return i < 0 ? 'Opaque' : rest[i] === '--type' ? rest[i + 1] : rest[i].slice(7) })()
  const dry = rest.some(a => a.startsWith('--dry-run'))
  const oi = rest.findIndex(a => a === '-o' || a === '--output' || a.startsWith('-o=') || a.startsWith('--output=') || /^-o[a-z]/.test(a))
  const ofmt = oi < 0 ? '' : rest[oi].includes('=') ? rest[oi].split('=')[1] : /^-o[a-z]/.test(rest[oi]) ? rest[oi].slice(2) : rest[oi + 1]
  const obj = { name, ns, data, type }
  if (dry) return { out: ofmt === 'yaml' ? dumpObj(kind, obj, false) : ofmt === 'json' ? JSON.stringify(jsonObj(kind, obj), null, 2) : `${slug(kind)}/${name} created (dry run)` }
  if (!st.namespaces.includes(ns)) return { out: `Error from server (NotFound): namespaces "${ns}" not found`, err: true }
  if (kind === 'ConfigMap' ? st.cms.some(c => c.name === name && c.ns === ns) : st.secrets.some(c => c.name === name && c.ns === ns)) return { out: `Error from server (AlreadyExists): ${plural(kind)} "${name}" already exists`, err: true }
  if (kind === 'ConfigMap') st.cms.push({ name, ns, data, created: st.t }); else st.secrets.push({ name, ns, type, data, created: st.t })
  reconcile(st)
  return { out: `${slug(kind)}/${name} created` }
}
/** `kubectl apply|create -f` für kind: ConfigMap / Secret (Typ- und base64-Prüfung wie der API-Server, stringData). */
function cfgObjectOp(st: SimState, cmd: string, doc: Record<string, unknown>, kind: 'ConfigMap' | 'Secret', name: string, ns: string, fname: string, verb: string): Result {
  const bad = (field: string): Result => ({ out: `Error from server (BadRequest): error when ${verb} "${fname}": ${kind} in version "v1" cannot be handled as a ${kind}: strict decoding error: unknown field "${field}"`, err: true })
  const cant = (msg: string): Result => ({ out: `Error from server (BadRequest): error when ${verb} "${fname}": ${kind} in version "v1" cannot be handled as a ${kind}: ${msg}`, err: true })
  const allowed = ['apiVersion', 'kind', 'metadata', 'data', 'binaryData', 'immutable', ...(kind === 'Secret' ? ['stringData', 'type'] : [])]
  for (const k of Object.keys(doc)) if (!allowed.includes(k)) return bad(k)
  if (str(doc.apiVersion as never) !== 'v1') return { out: `error: unable to recognize "${fname}": no matches for kind "${kind}" in version "${str(doc.apiVersion as never) ?? ''}"`, err: true }
  const ne = nameErr(kind, name); if (ne) return { out: ne, err: true }
  if (!st.namespaces.includes(ns)) return { out: `Error from server (NotFound): error when ${verb} "${fname}": namespaces "${ns}" not found`, err: true }
  const tn = (v: unknown) => (typeof v === 'number' ? 'number' : typeof v === 'boolean' ? 'bool' : Array.isArray(v) ? 'array' : v && typeof v === 'object' ? 'object' : null)
  const field = kind === 'ConfigMap' ? 'string' : '[]uint8'
  const data: Record<string, string> = {}
  for (const [k, v] of Object.entries(asMap(doc.data as never))) {
    const t = tn(v); if (t) return cant(`json: cannot unmarshal ${t} into Go struct field ${kind}.data of type ${kind === 'ConfigMap' ? 'string' : field}`)
    const val = v === null ? '' : String(v)
    if (kind === 'Secret') { const e = b64err(val); if (e !== null) return cant(`illegal base64 data at input byte ${e}`) }
    const ke = keyErr(kind, name, k); if (ke) return { out: ke, err: true }
    data[k] = val
  }
  if (kind === 'Secret') for (const [k, v] of Object.entries(asMap(doc.stringData as never))) {
    const t = tn(v); if (t) return cant(`json: cannot unmarshal ${t} into Go struct field Secret.stringData of type string`)
    const ke = keyErr(kind, name, k); if (ke) return { out: ke, err: true }
    data[k] = b64enc(v === null ? '' : String(v))
  }
  const type = str(doc.type as never) ?? 'Opaque'
  const list = kind === 'ConfigMap' ? st.cms : st.secrets; const ex = (list as { name: string; ns: string }[]).find(c => c.name === name && c.ns === ns)
  if (ex && cmd === 'create') return { out: `Error from server (AlreadyExists): error when creating "${fname}": ${plural(kind)} "${name}" already exists`, err: true }
  if (!ex && cmd === 'replace') return { out: `Error from server (NotFound): error when replacing "${fname}": ${plural(kind)} "${name}" not found`, err: true }
  if (ex && kind === 'Secret' && (ex as SSecret).type !== type) return { out: `The Secret "${name}" is invalid: type: Invalid value: "${type}": field is immutable`, err: true }
  if (ex) {
    const same = JSON.stringify(Object.entries((ex as SCm).data).sort()) === JSON.stringify(Object.entries(data).sort())
    ;(ex as SCm).data = data; reconcile(st); return { out: `${slug(kind)}/${name} ${same ? 'unchanged' : 'configured'}` }
  }
  if (kind === 'ConfigMap') st.cms.push({ name, ns, data, created: st.t }); else st.secrets.push({ name, ns, type, data, created: st.t })
  reconcile(st)
  return { out: `${slug(kind)}/${name} created` }
}
const cfgOf = (st: SimState, kind: 'ConfigMap' | 'Secret', ns: string, name: string): (SCm & { type?: string }) | undefined => (kind === 'ConfigMap' ? cfgLookup(st).cm(ns, name) : cfgLookup(st).secret(ns, name))
function getCfg(st: SimState, kind: 'ConfigMap' | 'Secret', rest: string[], ns: string, all: boolean): Result {
  const name = rest[1] && !rest[1].startsWith('-') ? rest[1] : undefined
  const oi = rest.findIndex(a => a === '-o' || a === '--output'); const joined = rest.join(' ')
  const jp = rest.map(a => /jsonpath=(.*)$/.exec(a)?.[1]).find(x => x !== undefined)
  const yaml = /(^|\s)(-o|--output)(=|\s)?yaml(\s|$)|-oyaml/.test(joined); const json = /(^|\s)(-o|--output)(=|\s)?json(\s|$)|-ojson/.test(joined)
  void oi
  if (name) {
    const o = cfgOf(st, kind, ns, name)
    if (!o) return { out: `Error from server (NotFound): ${plural(kind)} "${name}" not found`, err: true }
    const obj = { name, ns, data: o.data, type: (o as SSecret).type }
    if (jp !== undefined) return { out: jsonPath(jsonObj(kind, obj), jp) }
    if (yaml) return { out: dumpObj(kind, obj, true) }
    if (json) return { out: JSON.stringify(jsonObj(kind, obj), null, 2) }
  }
  const nss = all ? st.namespaces : [ns]
  const rows: string[][] = []
  for (const n of nss) {
    if (kind === 'ConfigMap' && st.namespaces.includes(n)) rows.push([...(all ? [n] : []), 'kube-root-ca.crt', '1', '2d'])
    for (const c of (kind === 'ConfigMap' ? st.cms : st.secrets).filter(c => c.ns === n)) {
      if (name && c.name !== name) continue
      rows.push([...(all ? [n] : []), c.name, ...(kind === 'Secret' ? [(c as SSecret).type] : []), String(Object.keys(c.data).length), age(st, c.created)])
    }
  }
  const shown = name ? rows.filter(r => r[all ? 1 : 0] === name) : rows
  if (!shown.length) return { out: `No resources found in ${ns} namespace.` }
  return { out: table([[...(all ? ['NAMESPACE'] : []), 'NAME', ...(kind === 'Secret' ? ['TYPE'] : []), 'DATA', 'AGE'], ...shown]) }
}
function describeCfg(st: SimState, kind: 'ConfigMap' | 'Secret', name: string | undefined, ns: string): Result {
  const o = name ? cfgOf(st, kind, ns, name) : undefined
  if (!name || !o) return { out: `Error from server (NotFound): ${plural(kind)} "${name ?? ''}" not found`, err: true }
  const head = `Name:         ${name}\nNamespace:    ${ns}\nLabels:       <none>\nAnnotations:  <none>\n\n`
  const keys = Object.keys(o.data)
  if (kind === 'Secret') { const w = Math.max(0, ...keys.map(k => k.length)) + 2; return { out: `${head}Type:  ${(o as SSecret).type}\n\nData\n====\n${keys.map(k => `${(k + ':').padEnd(w)}${b64dec(o.data[k]).length} bytes`).join('\n')}` } }
  return { out: `${head}Data\n====\n${keys.map(k => `${k}:\n----\n${o.data[k]}\n`).join('\n')}\nBinaryData\n====\n\nEvents:  <none>` }
}
/** Pod-Beschreibung: Command/Args, Status-Details, Environment, Mounts, Volumes. */
function podCfgBlocks(p: SPod): { cmd: string; state: string; env: string; mounts: string; vols: string } {
  const sp = p.spec; const ind = '      '
  const cmd = `${sp?.command?.length ? `    Command:\n${sp.command.map(c => ind + c).join('\n')}\n` : ''}${sp?.args?.length ? `    Args:\n${sp.args.map(c => ind + c).join('\n')}\n` : ''}`
  const code = p.rtExit ?? 0
  const state = p.status === 'CreateContainerConfigError' || p.status === 'ContainerCreating' || p.status === 'RunContainerError' ? `    State:          Waiting\n      Reason:       ${p.status}`
    : p.status === 'CrashLoopBackOff' && p.rtExit !== undefined ? `    State:          Waiting\n      Reason:       CrashLoopBackOff\n    Last State:     Terminated\n      Reason:       ${code === 0 ? 'Completed' : 'Error'}\n      Exit Code:    ${code}`
    : p.status === 'Completed' ? `    State:          Terminated\n      Reason:       Completed\n      Exit Code:    0`
    : p.status === 'Error' ? `    State:          Terminated\n      Reason:       Error\n      Exit Code:    ${code}`
    : ''
  const ef = (sp?.envFrom ?? []).map(f => `      ${f.name}  ${f.kind === 'configMap' ? 'ConfigMap' : 'Secret'}  Optional: ${!!f.optional}`)
  const ev = (sp?.env ?? []).map(e => e.ref ? `      ${e.name}:  <set to the key '${e.ref.key}' ${e.ref.kind === 'configMap' ? 'of config map' : 'in secret'} '${e.ref.name}'>  Optional: ${!!e.ref.optional}` : `      ${e.name}:  ${e.value}`)
  const env = `${ef.length ? `    Environment Variables from:\n${ef.join('\n')}\n` : ''}${ev.length ? `    Environment:\n${ev.join('\n')}\n` : ''}`
  const mounts = (sp?.mounts ?? []).length ? `    Mounts:\n${sp!.mounts!.map(m => `      ${m.path} from ${m.vol} (rw)`).join('\n')}\n` : ''
  const vols = (sp?.mounts ?? []).length ? `Volumes:\n${[...new Map(sp!.mounts!.map(m => [m.vol, m])).values()].map(m => m.kind === 'configMap' ? `  ${m.vol}:\n    Type:      ConfigMap (a volume populated by a ConfigMap)\n    Name:      ${m.src}\n    Optional:  ${!!m.optional}` : `  ${m.vol}:\n    Type:        Secret (a volume populated by a Secret)\n    SecretName:  ${m.src}\n    Optional:    ${!!m.optional}`).join('\n')}\n` : ''
  return { cmd, state, env, mounts, vols }
}
const splitPipe = (line: string): string[] => {
  const out: string[] = []; let cur = ''; let q = ''
  for (let i = 0; i < line.length; i++) { const c = line[i]
    if (q) { if (c === q) q = ''; cur += c; continue }
    if (c === '"' || c === "'") { q = c; cur += c; continue }
    if (c === '|' && line[i + 1] !== '|' && line[i - 1] !== '|') { out.push(cur.trim()); cur = ''; continue }
    cur += c }
  out.push(cur.trim()); return out
}
function runPipe(st: SimState, segs: string[]): Result {
  const rd = /^(.*?)\s*>\s*(\S+)$/.exec(segs[segs.length - 1]); let redirect: string | undefined
  if (segs.length > 1 && rd) { redirect = rd[2]; segs = [...segs.slice(0, -1), rd[1]] }
  const r = runPipeInner(st, segs)
  if (redirect && !r.err) { st.files[redirect] = { text: r.out + (r.out.endsWith('\n') ? '' : '\n'), kind: 'Object' }; return { out: '' } }
  return r
}
function runPipeInner(st: SimState, segs: string[]): Result {
  const w0: string[] = segs[0].match(/\S+/g) ?? []
  // `kubectl get secrets … -o json | kubectl replace -f -` (alle Secrets neu schreiben → werden mit aktueller Verschlüsselung gespeichert)
  if (segs.length === 2 && /^kubectl\s+get\s+secrets?\b/.test(segs[0]) && /^kubectl\s+replace\s+-f\s+-$/.test(segs[1])) {
    const all = w0.includes('-A') || w0.includes('--all-namespaces'); const nsI = w0.findIndex(a => a === '-n' || a === '--namespace')
    const ns = nsI >= 0 ? w0[nsI + 1] : st.ctxNs
    const l = st.secrets.filter(x => all || x.ns === ns)
    return { out: l.length ? l.map(x => `secret/${x.name} replaced`).join('\n') : '' }
  }
  let cur = run(st, segs[0], true)
  if (cur.err) return cur
  for (const seg of segs.slice(1)) {
    const w = seg.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g)?.map(t => t.replace(/["']/g, '')) ?? []
    if (w[0] === 'kubectl' && ['apply', 'create', 'replace'].includes(w[1]) && w.slice(2).join(' ').replace(/\s+/g, ' ').endsWith('-f -')) {
      st.files['-'] = { text: cur.out, kind: 'Object' }
      try { cur = run(st, seg, true) } finally { delete st.files['-'] }
    } else if (w[0] === 'base64') {
      const dec = w.some(a => a === '-d' || a === '--decode' || a === '-D')
      const input = cur.out + (cur.trail ? '\n' : '')
      if (dec) { const clean = input.replace(/\s+/g, ''); const e = b64err(clean); if (e !== null) return { out: `base64: invalid input`, err: true }; cur = { out: b64dec(clean) } }
      else cur = { out: w.includes('-w0') || w.includes('-w') ? b64enc(input) : b64enc(input).replace(/(.{76})/g, '$1\n') }
    } else if (w[0] === 'tr' && w[1] === '-d') {
      const set = (w[2] ?? '').replace(/\\n/g, '\n'); cur = { out: cur.out.split('').filter(ch => !set.includes(ch)).join('') }
    } else if (w[0] === 'grep') {
      const ic = w.includes('-i'); const pat = w.slice(1).filter(a => !a.startsWith('-'))[0] ?? ''; let re: RegExp
      try { re = new RegExp(pat, ic ? 'i' : '') } catch { return { out: `grep: Invalid regular expression`, err: true } }
      const v = w.includes('-v'); cur = { out: cur.out.split('\n').filter(l => re.test(l) !== v).join('\n') }
    } else if (w[0] === 'wc' && w[1] === '-l') cur = { out: String(cur.out ? cur.out.split('\n').length : 0) }
    else if (w[0] === 'sort') cur = { out: cur.out.split('\n').sort().join('\n') }
    else return { out: `Im Labor sind Pipes mit base64, grep, sort, wc -l und kubectl apply/create/replace -f - möglich.`, err: true }
  }
  return cur
}
const H: Hooks = { reconcile: st => reconcile(st), tick: st => applyPods(st, { L: cfgLookup(st) }), table, age }
/** Zeit ist vergangen: Container-Laufzeit, Node-Ausfall/Eviction und etcd-Manifeständerungen nachziehen. */
function advance(st: SimState) { applyPods(st, { L: cfgLookup(st) }); wsecTick(st, emit); volTick(st); knetTick(st); haTick(st); lifecycle(st, H); etcdWatch(st, H); secWatch(st) }
export function run(st: SimState, raw: string, piped = false): Result {
  { const sm = /^\$?\s*sleep\s+(\d+)\s*$/.exec(raw.trim()); if (sm && !piped) { const n = Math.min(900, Number(sm[1])); st.history.push(raw.trim()); secWatch(st); st.t += n; advance(st); return { out: `(Simulator: ${n} s vergangen)` } } }
  if (!piped) { st.t += 9; advance(st) }
  const line = raw.trim().replace(/^\$\s*/, '')
  if (!piped) st.history.push(line)
  if (!line) return { out: '' }
  { const rd = /^(kubectl get .*-o[ =]?yaml.*?)\s*>\s*(\S+)$/.exec(line); if (rd && !piped) { const r = run(st, rd[1], true); if (r.err) return r; st.files[rd[2]] = { text: r.out, kind: 'Object' }; return { out: '' } } }
  { const segs = splitPipe(line); if (segs.length > 1) return runPipe(st, segs) }
  const args = (line.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? []).map(t => t.replace(/["']/g, ''))
  if (args[0] === 'minikube') {
    if (args[1] === 'status') return { out: st.nodes.map(n => `${n.name}\ntype: ${n.role === 'control-plane' ? 'Control Plane\nhost: Running\nkubelet: Running\napiserver: Running\nkubeconfig: Configured' : 'Worker\nhost: Running\nkubelet: Running'}\n`).join('\n') }
    if (args[1] === 'start') return { out: '😄  minikube v1.x auf Linux\n✨  Docker-Treiber wird verwendet\n🏄  Fertig! kubectl ist jetzt für "minikube" konfiguriert' }
    if (args[1] === 'ip') return { out: st.nodes[0].ip }
    if (args[1] === 'addons' && args[2] === 'enable' && args[3] === 'metrics-server') {
      if (!st.deploys.some(d => d.name === 'metrics-server')) { if (!st.namespaces.includes('kube-system')) st.namespaces.push('kube-system'); st.deploys.push({ name: 'metrics-server', ns: 'kube-system', image: 'registry.k8s.io/metrics-server/metrics-server:v0.7.1', container: 'metrics-server', replicas: 1, labels: { app: 'metrics-server' }, created: st.t, spec: { args: ['--kubelet-insecure-tls'] } }); reconcile(st) }
      return { out: "💡  metrics-server is an addon maintained by Kubernetes. For any concerns contact minikube on GitHub.\n    ▪ Using image registry.k8s.io/metrics-server/metrics-server:v0.7.1\n🌟  The 'metrics-server' addon is enabled" }
    }
    if (args[1] === 'tunnel') return { out: '✅  Tunnel erfolgreich gestartet – LoadBalancer-Services erhalten nun eine EXTERNAL-IP (minikube-Eigenheit; in der Cloud übernimmt das der Cloud Controller).' }
    return { out: 'Dieser minikube-Befehl ist im Simulator nicht verfügbar.', err: true }
  }
  { const hc = haCmd(st, line, args, H); if (hc) return hc }
  if (args[0] === 'ssh') {
    const n = st.nodes.find(n => n.name === args[1])
    if (!n) return { out: `ssh: Could not resolve hostname ${args[1] ?? ''}: Name or service not known`, err: true }
    st.host = n.name; return { out: `Welcome to ${n.name} (Ubuntu 22.04). Du bist jetzt per SSH auf dem Node – mit \`exit\` kehrst du zurück.` }
  }
  if (args[0] === 'exit') { if (!st.host) return { out: 'exit: Du bist nicht auf einem Node eingeloggt.', err: true }; st.host = undefined; return { out: 'logout' } }
  { const sl = line.replace(/^sudo\s+/, ''); const sa = args[0] === 'sudo' ? args.slice(1) : args; const co = certsCmd(st, sl, sa, H); if (co) return co; const ko = kubeconfigCmd(st, sl, sa, l => run(st, l, true), H); if (ko) return ko; const ro2 = rbacCmd(st, sl, sa, l => run(st, l, true), H); if (ro2) return ro2; const no = netCmd(st, sl, sa); if (no) return no; const kn = knetCmd(st, sl, sa, H); if (kn) return kn; const vo = volCmd(st, sl, sa, H, l => run(st, l, true)); if (vo) return vo; const wo = wsecCmd(st, sl, sa, H); if (wo) return wo; const so = secCmd(st, sl, sa, l => run(st, l, true), H); if (so) return so }
  if (st.host) {
    const hl = line.replace(/^sudo\s+/, ''); const ha = args[0] === 'sudo' ? args.slice(1) : args
    const ro = hostOps(st, st.nodes.find(x => x.name === st.host)!, hl, ha, H); if (ro) return ro
    const r = hostCmd(st, hl, ha); if (r) return r
  } else if (needsNode(args[0] === 'sudo' ? args[1] : args[0])) return { out: `bash: ${args[0] === 'sudo' ? args[1] : args[0]}: command not found – diese Werkzeuge laufen auf dem Node: erst \`ssh NODE\`, dann der Befehl (mit \`exit\` zurück).`, err: true }
  if (args[0] === 'echo') { const n = args[1] === '-n'; return { out: args.slice(n ? 2 : 1).join(' '), trail: !n } }
  if (args[0] === 'cat' && args[1]) { const f = st.files[args[1]]; return f ? { out: f.text } : { out: `cat: ${args[1]}: No such file or directory`, err: true } }
  if (args[0] === 'sed' && args[1] === '-i') {
    // Das Skript wird aus der Rohzeile gelesen, damit Anführungszeichen im Ersatztext (z. B. value: "3306") erhalten bleiben.
    const raw = /^sed\s+-i\s+(['"])(.*)\1\s+(\S+)\s*$/.exec(line)
    const mm = /^s([/#|])(.+?)\1(.*?)\1g?$/.exec(raw ? raw[2] : (args[2] ?? '').replace(/^['"]|['"]$/g, '')); const m = mm ? [mm[0], mm[2], mm[3]] : null; const fname = raw ? raw[3] : args[3]; const f = st.files[fname]
    if (!m || !f) return { out: 'Nutzung im Labor: sed -i \'s/ALT/NEU/\' DATEI', err: true }
    if (!f.text.includes(m[1])) return { out: `sed: "${m[1]}" kommt in ${fname} nicht vor (Datei unverändert)`, err: true }
    f.text = f.text.split(m[1]).join(m[2].replace(/\\n/g, '\n')); return { out: '' }
  }
  if (args[0] === 'ls') return { out: Object.keys(st.files).join('  ') }
  if (args[0] === 'curl') return curl(st, args.slice(1))
  if (args[0] !== 'kubectl') return { out: `${args[0]}: Befehl nicht verfügbar. In diesem Labor nutzt du kubectl (und curl).`, err: true }
  { const g = apiGate(st); if (g) return g }
  { const g = haGate(st); if (g) return g }
  const cmd = args[1]; const rest = args.slice(2)
  const nsFlag = flagVal(rest, 'namespace') ?? (rest.includes('-n') ? rest[rest.indexOf('-n') + 1] : undefined)
  const all = rest.includes('-A') || rest.includes('--all-namespaces')
  const ns = nsFlag ?? st.ctxNs
  if (nsFlag && !st.namespaces.includes(nsFlag) && cmd !== 'create' && cmd !== 'config') return { out: `Error from server (NotFound): namespaces "${nsFlag}" not found`, err: true }
  if (nsFlag && /[A-Z]/.test(nsFlag)) return { out: `Error: invalid namespace "${nsFlag}": Namespace-Namen sind DNS-Labels (nur Kleinbuchstaben, Ziffern, "-").`, err: true }
  const wide = rest.includes('wide') && (rest.includes('-o') || rest.includes('--output') || rest.some(a => a.startsWith('-o=') || a.startsWith('--output=')) || rest.includes('-owide'))
  const showLabels = rest.includes('--show-labels')
  const lcI = rest.findIndex(a => a === '-L' || a === '--label-columns' || a.startsWith('-L=') || a.startsWith('--label-columns='))
  const labelCols = lcI < 0 ? [] : (rest[lcI].includes('=') ? rest[lcI].split('=').slice(1).join('=') : rest[lcI + 1] ?? '').split(',').filter(Boolean)
  const dry = rest.some(a => a.startsWith('--dry-run'))
  const inNs = <T extends { ns: string }>(l: T[]) => all ? l : l.filter(x => x.ns === ns)
  const nsCol = (x: { ns: string }) => all ? [x.ns] : []
  const nsHdr = all ? ['NAMESPACE'] : []

  { const ro = kubectlOps(st, cmd, rest, ns, all, H); if (ro) return ro }
  { const ro = kubectlRbac(st, cmd, rest, ns, all, H); if (ro) return ro }
  { const ro = kubectlCsr(st, cmd, rest, H); if (ro) return ro }
  // ---------- config ----------
  if (cmd === 'config') {
    if (rest[0] === 'set-context') {
      const n = flagVal(rest, 'namespace'); if (!n) return { out: 'error: --namespace fehlt', err: true }
      if (!st.namespaces.includes(n)) return { out: `Context "minikube" modified. (Hinweis: Namespace "${n}" existiert nicht – er wird nicht geprüft.)` }
      st.ctxNs = n; return { out: 'Context "minikube" modified.' }
    }
    if (rest[0] === 'view') return { out: `contexts:\n- context:\n    cluster: minikube\n    namespace: ${st.ctxNs}\n    user: minikube\n  name: minikube\ncurrent-context: minikube` }
    if (rest[0] === 'current-context') return { out: 'minikube' }
    return { out: 'Dieser config-Befehl ist im Simulator nicht verfügbar.', err: true }
  }

  // ---------- get ----------
  if (cmd === 'get') {
    const kind = kindOf(rest[0] ?? '')
    const sel = parseSel(rest)
    { const ck = CFG_KIND(kind); if (ck) return getCfg(st, ck, rest, ns, all) }
    if (kind === 'pod' || kind === 'po') {
      if (rest[1] && !rest[1].startsWith('-')) { const p = inNs(st.pods).find(p => p.name === rest[1]); if (!p) return { out: `Error from server (NotFound): pods "${rest[1]}" not found`, err: true } }
      const list = inNs(st.pods).filter(p => !sel || sel(p.labels))
      const sys = all || ns === 'kube-system'
      if (!list.length && !sys) return { out: `No resources found in ${ns} namespace.` }
      const hdr = [...nsHdr, 'NAME', 'READY', 'STATUS', 'RESTARTS', 'AGE', ...(wide ? ['IP', 'NODE'] : []), ...labelCols.map(c => c.toUpperCase()), ...(showLabels ? ['LABELS'] : [])]
      const sysRows = sys ? SYSTEM.map(n => [...(all ? ['kube-system'] : []), n, '1/1', 'Running', '0', '2d', ...(wide ? ['10.244.0.2', 'minikube'] : [])]) : []
      const usr = list.map(p => [...nsCol(p), p.name, p.rdy ?? (p.pending || p.status || p.unready ? '0/1' : '1/1'), p.status ?? (p.pending ? 'Pending' : 'Running'), String(p.restarts), age(st, p.created), ...(wide ? [p.pending ? '<none>' : p.ip, p.pending ? '<none>' : p.node] : []), ...labelCols.map(c => p.labels[c] ?? ''), ...(showLabels ? [lbl(p.labels)] : [])])
      return { out: table([hdr, ...usr, ...sysRows]) }
    }
    if ((kind === 'deployment' || kind === 'deploy') && /(^|\s)(-o|--output)(=|\s)?yaml(\s|$)/.test(rest.join(' '))) {
      const d = inNs(st.deploys).find(d => d.name === rest[1]); if (!d) return { out: `Error from server (NotFound): deployments.apps "${rest[1] ?? ''}" not found`, err: true }
      const ann = d.applied ? `\n  annotations:\n    kubectl.kubernetes.io/last-applied-configuration: |\n      {"spec":{${d.applied.replicas !== undefined ? `"replicas":${d.applied.replicas},` : ''}"template":{"spec":{"containers":[{"image":"${d.applied.image}","name":"${d.container}"}]}}}}` : ''
      return { out: `apiVersion: apps/v1\nkind: Deployment\nmetadata:${ann}\n  name: ${d.name}\n  namespace: ${d.ns}\nspec:\n  replicas: ${d.replicas}\n  template:\n    spec:\n      containers:\n      - image: ${d.image}\n        name: ${d.container}\nstatus:\n  availableReplicas: ${podsOfDeploy(st, d).length}` }
    }
    if (kind === 'deployment' || kind === 'deploy') {
      const l = inNs(st.deploys); if (!l.length) return { out: `No resources found in ${ns} namespace.` }
      return { out: table([[...nsHdr, 'NAME', 'READY', 'UP-TO-DATE', 'AVAILABLE', 'AGE'], ...l.map(d => { const c = deployCounts(st, d); return [...nsCol(d), d.name, `${c.up}/${d.replicas}`, String(c.updated), String(c.up), age(st, d.created)] })]) }
    }
    if (kind === 'replicaset' || kind === 'rs') {
      const l = inNs(st.rs); if (!l.length) return { out: `No resources found in ${ns} namespace.` }
      return { out: table([[...nsHdr, 'NAME', 'DESIRED', 'CURRENT', 'READY', 'AGE'], ...l.map(r => { const mine = st.pods.filter(p => p.ns === r.ns && p.owner === r.name); return [...nsCol(r), r.name, String(r.replicas), String(mine.length), String(mine.filter(isUp).length), age(st, r.created)] })]) }
    }
    if (kind === 'service' || kind === 'svc') {
      const l = inNs(st.svcs)
      const k8s = (all || ns === 'default') ? [[...(all ? ['default'] : []), 'kubernetes', 'ClusterIP', '10.96.0.1', '<none>', '443/TCP', '2d']] : []
      if (!l.length && !k8s.length) return { out: `No resources found in ${ns} namespace.` }
      const ext = (s: SSvc) => s.type === 'LoadBalancer' ? (st.history.some(h => /^minikube tunnel/.test(h)) ? '10.109.20.5' : '<pending>') : '<none>'
      const ports = (s: SSvc) => s.type === 'ClusterIP' ? `${s.port}/TCP` : `${s.port}:${s.nodePort}/TCP`
      return { out: table([[...nsHdr, 'NAME', 'TYPE', 'CLUSTER-IP', 'EXTERNAL-IP', 'PORT(S)', 'AGE'], ...k8s, ...l.map(s => [...nsCol(s), s.name, s.type, s.clusterIP, ext(s), ports(s), age(st, s.created)])]) }
    }
    if (kind === 'endpoint' || kind === 'ep' || kind === 'endpointslice') {
      const l = inNs(st.svcs); if (!l.length) return { out: `No resources found in ${ns} namespace.` }
      return { out: table([[...nsHdr, 'NAME', 'ENDPOINTS', 'AGE'], ...l.map(s => { const e = endpointsOf(st, s); return [...nsCol(s), s.name, e.length ? e.map(p => `${p.ip}:${s.targetPort}`).join(',') : '<none>', age(st, s.created)] })]) }
    }
    if (kind === 'namespace' || kind === 'ns') return { out: table([['NAME', 'STATUS', 'AGE'], ...st.namespaces.map(n => [n, 'Active', SYS_NS.includes(n) ? '2d' : '1m'])]) }
    if (kind === 'node' || kind === 'no') {
      if (rest[1] && !rest[1].startsWith('-') && !st.nodes.some(n => n.name === rest[1])) return { out: `Error from server (NotFound): nodes "${rest[1]}" not found`, err: true }
      const l = st.nodes.filter(n => (!sel || sel(n.labels)) && (!rest[1] || rest[1].startsWith('-') || n.name === rest[1]))
      if (!l.length) return { out: 'No resources found' }
      return { out: table([['NAME', 'STATUS', 'ROLES', 'AGE', 'VERSION', ...(wide ? ['INTERNAL-IP'] : []), ...labelCols.map(c => c.toUpperCase()), ...(showLabels ? ['LABELS'] : [])], ...l.map(n => [n.name, nodeStatus(n), n.role, '2d', nodeVersion(st, n), ...(wide ? [n.ip] : []), ...labelCols.map(c => n.labels[c] ?? ''), ...(showLabels ? [lbl(n.labels)] : [])])]) }
    }
    if (kind === 'daemonset' || kind === 'ds') {
      const l = inNs(st.daemonsets)
      const kp = (all || ns === 'kube-system') ? [[...(all ? ['kube-system'] : []), 'kube-proxy', String(st.nodes.length), String(st.nodes.length), String(st.nodes.length), String(st.nodes.length), String(st.nodes.length), 'kubernetes.io/os=linux', '2d']] : []
      if (!l.length && !kp.length) return { out: `No resources found in ${ns} namespace.` }
      return { out: table([[...nsHdr, 'NAME', 'DESIRED', 'CURRENT', 'READY', 'UP-TO-DATE', 'AVAILABLE', 'NODE SELECTOR', 'AGE'], ...kp, ...l.map(d => { const n = st.pods.filter(p => p.ds === d.name && p.ns === d.ns).length; const sel = Object.entries(d.spec?.nodeSelector ?? {}).map(([k, v]) => `${k}=${v}`).join(',') || '<none>'; return [...nsCol(d), d.name, String(n), String(n), String(n), String(n), String(n), sel, age(st, d.created)] })]) }
    }
    if (kind === 'priorityclass' || kind === 'pc') {
      return { out: table([['NAME', 'VALUE', 'GLOBAL-DEFAULT', 'AGE', 'PREEMPTIONPOLICY'], ['system-cluster-critical', '2000000000', 'false', '2d', 'PreemptLowerPriority'], ['system-node-critical', '2000001000', 'false', '2d', 'PreemptLowerPriority'], ...st.priorityClasses.map(c => [c.name, String(c.value), String(!!c.globalDefault), age(st, 0), 'PreemptLowerPriority'])]) }
    }
    if (kind === 'limitrange' || kind === 'limit') {
      const l = inNs(st.limitRanges); if (!l.length) return { out: `No resources found in ${ns} namespace.` }
      return { out: table([[...nsHdr, 'NAME', 'CREATED AT'], ...l.map(x => [...nsCol(x), x.name, '2024-01-01T00:00:00Z'])]) }
    }
    if (kind === 'event' || kind === 'ev') {
      const l = st.events; if (!l.length) return { out: `No resources found in ${ns} namespace.` }
      return { out: table([['LAST SEEN', 'TYPE', 'REASON', 'OBJECT', ...(wide ? ['SUBOBJECT', 'SOURCE'] : []), 'MESSAGE'], ...l.map(e => [`${Math.max(1, st.t - e.t)}s`, e.type, e.reason, e.obj, ...(wide ? ['', e.from] : []), e.msg])]) }
    }
    if (kind === 'resourcequota' || kind === 'quota') {
      const l = inNs(st.quotas); if (!l.length) return { out: `No resources found in ${ns} namespace.` }
      return { out: table([[...nsHdr, 'NAME', 'AGE', 'REQUEST'], ...l.map(q => [...nsCol(q), q.name, '1m', quotaLines(st, q).map(x => `${x[0]}: ${x[1]}/${x[2]}`).join(', ')])]) }
    }
    if (kind === 'all') {
      const pods = inNs(st.pods).map(p => [`pod/${p.name}`, p.rdy ?? (p.pending || p.status || p.unready ? '0/1' : '1/1'), p.status ?? (p.pending ? 'Pending' : 'Running'), String(p.restarts), age(st, p.created)])
      const parts: string[] = []
      if (pods.length) parts.push(table([['NAME', 'READY', 'STATUS', 'RESTARTS', 'AGE'], ...pods]))
      const svcs = inNs(st.svcs)
      const svcRows = [...(ns === 'default' ? [['service/kubernetes', 'ClusterIP', '10.96.0.1', '<none>', '443/TCP', '2d']] : []), ...svcs.map(s => [`service/${s.name}`, s.type, s.clusterIP, '<none>', s.type === 'ClusterIP' ? `${s.port}/TCP` : `${s.port}:${s.nodePort}/TCP`, age(st, s.created)])]
      if (svcRows.length) parts.push(table([['NAME', 'TYPE', 'CLUSTER-IP', 'EXTERNAL-IP', 'PORT(S)', 'AGE'], ...svcRows]))
      const ds = inNs(st.deploys)
      if (ds.length) parts.push(table([['NAME', 'READY', 'UP-TO-DATE', 'AVAILABLE', 'AGE'], ...ds.map(d => { const c = deployCounts(st, d); return [`deployment.apps/${d.name}`, `${c.up}/${d.replicas}`, String(c.updated), String(c.up), age(st, d.created)] })]))
      const rs = inNs(st.rs)
      if (rs.length) parts.push(table([['NAME', 'DESIRED', 'CURRENT', 'READY', 'AGE'], ...rs.map(r => { const n = st.pods.filter(p => p.ns === r.ns && p.owner === r.name).length; return [`replicaset.apps/${r.name}`, String(r.replicas), String(n), String(n), age(st, r.created)] })]))
      return { out: parts.join('\n\n') }
    }
    return { out: `error: the server doesn't have a resource type "${rest[0] ?? ''}"`, err: true }
  }

  // ---------- create configmap / secret ----------
  if (cmd === 'create') { const ck = CFG_KIND(rest[0] ?? ''); if (ck) return createCfg(st, ck, rest, ns) }
  // ---------- create namespace / quota / deployment ----------
  if (cmd === 'create' && (rest[0] === 'namespace' || rest[0] === 'ns')) {
    const name = rest[1]; if (!name || name.startsWith('-')) return { out: 'error: NAME is required', err: true }
    if (/[A-Z_]/.test(name)) return { out: `The Namespace "${name}" is invalid: metadata.name: a lowercase RFC 1123 label must consist of lower case alphanumeric characters or '-'`, err: true }
    if (dry) return { out: `apiVersion: v1\nkind: Namespace\nmetadata:\n  name: ${name}` }
    if (st.namespaces.includes(name)) return { out: `Error from server (AlreadyExists): namespaces "${name}" already exists`, err: true }
    st.namespaces.push(name); return { out: `namespace/${name} created` }
  }
  if (cmd === 'create' && (rest[0] === 'quota' || rest[0] === 'resourcequota')) {
    const name = rest[1]; const hard = flagVal(rest, 'hard') ?? ''
    const kv: Record<string, string> = Object.fromEntries(hard.split(',').filter(Boolean).map(x => x.split('=') as [string, string]))
    const m = /pods=(\d+)/.exec(hard)
    if (!name || !Object.keys(kv).length) return { out: 'error: im Labor werden `--hard=pods=N` und requests.cpu / requests.memory / limits.cpu / limits.memory unterstützt', err: true }
    st.quotas.push({ name, ns, pods: m ? Number(m[1]) : Infinity, hard: { rcpu: parseCpu(kv['requests.cpu']), rmem: parseMem(kv['requests.memory']), lcpu: parseCpu(kv['limits.cpu']), lmem: parseMem(kv['limits.memory']) } }); reconcile(st); return { out: `resourcequota/${name} created` }
  }
  if (cmd === 'create' && rest[0] === 'deployment') {
    const name = rest[1]; const image = flagVal(rest, 'image'); const replicas = Number(flagVal(rest, 'replicas') ?? 1)
    if (!name || name.startsWith('-')) return { out: 'error: NAME is required for create deployment', err: true }
    if (!image) return { out: 'error: required flag(s) "image" not set', err: true }
    if (dry) return { out: `apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  labels:\n    app: ${name}\n  name: ${name}\nspec:\n  replicas: ${replicas}\n  selector:\n    matchLabels:\n      app: ${name}\n  template:\n    metadata:\n      labels:\n        app: ${name}\n    spec:\n      containers:\n      - image: ${image}\n        name: ${baseName(image)}` }
    if (st.deploys.some(d => d.name === name && d.ns === ns)) return { out: `error: failed to create deployment: deployments.apps "${name}" already exists`, err: true }
    st.deploys.push({ name, ns, image, container: baseName(image), replicas, labels: { app: name }, created: st.t }); reconcile(st)
    return { out: `deployment.apps/${name} created` }
  }
  if (cmd === 'run') {
    const name = rest[0]; const image = flagVal(rest, 'image')
    if (!name || !image) return { out: 'error: required flag(s) "image" not set', err: true }
    if (dry) return { out: `apiVersion: v1\nkind: Pod\nmetadata:\n  labels:\n    run: ${name}\n  name: ${name}\nspec:\n  containers:\n  - image: ${image}\n    name: ${name}\n  restartPolicy: Always` }
    if (st.pods.some(p => p.name === name && p.ns === ns)) return { out: `Error from server (AlreadyExists): pods "${name}" already exists`, err: true }
    const q = st.quotas.find(q => q.ns === ns)
    if (q && st.pods.filter(p => p.ns === ns).length >= q.pods) return { out: `Error from server (Forbidden): pods "${name}" is forbidden: exceeded quota: ${q.name}, requested: pods=1, used: pods=${q.pods}, limited: pods=${q.pods}`, err: true }
    { const np: SPod = { name, ns, owner: null, node: '', image, labels: { run: name }, ip: ip(st), created: st.t, restarts: 0 }; const aerr = admit(st, np); if (aerr) return { out: `Error from server (Forbidden): ${aerr}`, err: true }; st.pods.push(np); placePod(st, np) }; reconcile(st)
    return { out: `pod/${name} created` }
  }
  if (cmd === 'expose') {
    const k = kindOf(rest[0] ?? ''); const name = rest[1]
    const d = st.deploys.find(d => d.name === name && d.ns === ns); const p = st.pods.find(p => p.name === name && p.ns === ns)
    const port = Number(flagVal(rest, 'port')); if (!port) return { out: 'error: --port ist erforderlich', err: true }
    const typ = (flagVal(rest, 'type') ?? 'ClusterIP') as SSvc['type']
    if (!['ClusterIP', 'NodePort', 'LoadBalancer'].includes(typ)) return { out: `error: unbekannter Typ "${typ}"`, err: true }
    if ((k === 'deployment' || k === 'deploy') && !d) return { out: `Error from server (NotFound): deployments.apps "${name}" not found`, err: true }
    if (k === 'pod' && !p) return { out: `Error from server (NotFound): pods "${name}" not found`, err: true }
    const sname = flagVal(rest, 'name') ?? name
    if (st.svcs.some(s => s.name === sname && s.ns === ns)) return { out: `Error from server (AlreadyExists): services "${sname}" already exists`, err: true }
    const sel = d ? { ...d.labels } : { ...(p?.labels ?? {}) }
    const targetPort = Number(flagVal(rest, 'target-port') ?? port)
    st.svcs.push({ name: sname, ns, type: typ, port, targetPort, nodePort: typ === 'ClusterIP' ? undefined : 30000 + (st.svcs.length * 7 + 8) % 2000, selector: sel, clusterIP: clusterIp(st), created: st.t })
    return { out: `service/${sname} exposed` }
  }
  if ((cmd === 'apply' || cmd === 'create' || cmd === 'replace' || cmd === 'diff') && (rest.includes('-f') || rest.includes('--filename'))) {
    const fname = rest[(rest.includes('-f') ? rest.indexOf('-f') : rest.indexOf('--filename')) + 1]
    const f = st.files[fname]
    if (!f) return { out: `error: the path "${fname}" does not exist`, err: true }
    if (f.kind === 'Object') {
      const docs = f.text.split(/^---\s*$/m).filter(d => d.replace(/^\s*#.*$/gm, '').trim() !== '')
      if (docs.length > 1) { const rs = docs.map(d => objectOp(st, cmd, { ...f, text: d }, fname, ns)); return { out: rs.map(r => r.out).join('\n'), err: rs.some(r => r.err) } }
      return objectOp(st, cmd, f, fname, ns)
    }
    if (f.kind === 'Pod' || f.kind === 'Binding') return podFileOp(st, cmd, f, fname, ns, rest)
    const pf = parseFile(f)
    const fns = /^metadata:[\s\S]*?^\s{2}namespace:\s*(\S+)/m.exec(f.text)?.[1]; const dns = fns ?? ns
    if (fns && !st.namespaces.includes(fns) && cmd !== 'diff') return { out: `Error from server (NotFound): error when creating "${fname}": namespaces "${fns}" not found`, err: true }
    const ex = st.deploys.find(d => d.name === pf.name && d.ns === dns)
    const saveCfg = rest.includes('--save-config')
    let strat: Strategy | undefined
    if (cmd !== 'diff') { try { const y = asMap(parseYaml(f.text)); const ve = validateContainers(asMap(asMap(asMap(y.spec).template).spec), 'spec.template.spec'); if (ve) return { out: `The Deployment "${str(asMap(y.metadata).name as never) ?? ''}" is invalid: ${ve}`, err: true }; const te = typeCheck(asMap(asMap(asMap(y.spec).template).spec).containers, 'spec.template.spec.containers', 'Deployment', cmd === 'create' ? 'creating' : 'applying', fname); if (te) return { out: te, err: true }; const r = strategyOf(asMap(y.spec), pf.name); if (typeof r === 'string') return { out: r, err: true }; if (Object.keys(asMap(asMap(y.spec).strategy)).length) strat = r } catch { /* YAML-Fehler fängt der übrige Pfad */ } }
    const recordNote = rest.some(a => a === '--record' || a === '--record=true') ? 'Flag --record has been deprecated, --record will be removed in the future\n' : ''
    const recordCause = recordNote ? `kubectl ${[cmd, ...rest.filter(a => !a.startsWith('--record'))].join(' ').replace(/ -f /, ' --filename=')} --record=true` : undefined
    if (cmd === 'diff') {
      if (!ex) return { out: `-  (Objekt existiert noch nicht)\n+  deployment ${pf.name}: image ${pf.image}, replicas ${pf.replicas ?? '(nicht gesetzt)'}`, err: false }
      const lines: string[] = []
      if (ex.image !== pf.image) lines.push(`-        image: ${ex.image}`, `+        image: ${pf.image}`)
      if (pf.replicas !== undefined && ex.replicas !== pf.replicas) lines.push(`-  replicas: ${ex.replicas}`, `+  replicas: ${pf.replicas}`)
      return { out: lines.length ? `diff -u -N live/apps.v1.Deployment.${ns}.${pf.name} merged/apps.v1.Deployment.${ns}.${pf.name}\n${lines.join('\n')}` : '' }
    }
    if (cmd === 'replace') {
      if (!ex) return { out: `Error from server (NotFound): error when replacing "${fname}": deployments.apps "${pf.name}" not found`, err: true }
      ex.image = pf.image; ex.container = baseName(pf.image); ex.replicas = pf.replicas ?? 1; ex.strategy = strat; if (recordCause) ex.cause = recordCause; reconcile(st)
      return { out: `${recordNote}deployment.apps/${pf.name} replaced` }
    }
    if (ex) {
      if (cmd === 'create') return { out: `Error from server (AlreadyExists): error when creating "${fname}": deployments.apps "${pf.name}" already exists`, err: true }
      // --- kubectl apply: Drei-Wege-Vergleich (lokal / live / last-applied) ---
      const warn = ex.applied ? '' : `Warning: resource deployments/${pf.name} is missing the kubectl.kubernetes.io/last-applied-configuration annotation which is required by kubectl apply. kubectl apply should only be used on resources created declaratively by either kubectl create --save-config or kubectl apply. The missing annotation will be patched automatically.\n`
      const before = { image: ex.image, replicas: ex.replicas, strategy: JSON.stringify(ex.strategy ?? null) }
      ex.image = pf.image; ex.container = baseName(pf.image); ex.spec = deploySpecOf(f); ex.strategy = strat; if (recordCause) ex.cause = recordCause
      if (pf.replicas !== undefined) ex.replicas = pf.replicas
      else if (ex.applied?.replicas !== undefined) ex.replicas = 1   // im Manifest entfernt, zuvor angewendet → aus Live gelöscht → Standardwert 1
      // (nicht im Manifest, nie angewendet → Live-Wert bleibt)
      ex.applied = { image: pf.image, replicas: pf.replicas }
      reconcile(st)
      const same = before.image === ex.image && before.replicas === ex.replicas && before.strategy === JSON.stringify(ex.strategy ?? null)
      return { out: `${recordNote}${warn}deployment.apps/${pf.name} ${same ? 'unchanged' : 'configured'}` }
    }
    st.deploys.push({ name: pf.name, ns: dns, image: pf.image, container: baseName(pf.image), replicas: pf.replicas ?? 1, labels: { app: pf.name, ...tmplLabels(f) }, created: st.t, applied: cmd === 'apply' || saveCfg ? { image: pf.image, replicas: pf.replicas } : undefined, spec: deploySpecOf(f), strategy: strat, cause: recordCause }); reconcile(st)
    return { out: `${recordNote}deployment.apps/${pf.name} created` }
  }
  if (cmd === 'edit') return { out: 'kubectl edit öffnet einen Editor (vi/nano) mit dem Live-Objekt – im Browser-Labor nicht verfügbar. Nutze stattdessen `kubectl scale`/`kubectl set image` (imperativ) oder ändere die lokale Datei (`sed -i`) und wende sie an.', err: true }

  // ---------- scale ----------
  if (cmd === 'scale') {
    const n = flagVal(rest, 'replicas'); if (n === undefined || isNaN(Number(n))) return { out: 'error: required flag(s) "replicas" not set', err: true }
    const target = rest.filter(a => !a.startsWith('-') && a !== n && a !== nsFlag)
    let [k, name] = target[0]?.includes('/') ? target[0].split('/') : [target[0], target[1]]
    k = (k ?? '').replace(/s$/, '')
    if (rest.includes('-f')) { const f = st.files[rest[rest.indexOf('-f') + 1]]; if (!f) return { out: 'error: the path does not exist', err: true }; k = 'deployment'; name = parseFile(f).name }
    if (k === 'deployment' || k === 'deploy') {
      const d = st.deploys.find(d => d.name === name && d.ns === ns); if (!d) return { out: `Error from server (NotFound): deployments.apps "${name}" not found`, err: true }
      d.replicas = Number(n); reconcile(st); return { out: `deployment.apps/${name} scaled` }
    }
    if (k === 'replicaset' || k === 'rs') {
      const r = st.rs.find(r => r.name === name && r.ns === ns); if (!r) return { out: `Error from server (NotFound): replicasets.apps "${name}" not found`, err: true }
      r.replicas = Number(n); reconcile(st)
      if (r.deploy) { const d = st.deploys.find(d => d.name === r.deploy && d.ns === ns)!; reconcile(st); return { out: `replicaset.apps/${name} scaled\n(Hinweis: Das ReplicaSet gehört zum Deployment "${d.name}" – dessen Controller stellt ${d.replicas} Replikate wieder her. Skaliere das Deployment.)` } }
      return { out: `replicaset.apps/${name} scaled` }
    }
    return { out: `error: cannot scale "${target[0] ?? ''}"`, err: true }
  }

  if (cmd === 'set' && rest[0] === 'resources') {
    const [k, name] = (rest[1] ?? '').includes('/') ? rest[1].split('/') : [rest[1], rest[2]]
    const d = st.deploys.find(d => d.name === name && d.ns === ns)
    if (!k?.startsWith('deploy') || !d) return { out: `Error from server (NotFound): deployments.apps "${name ?? ''}" not found`, err: true }
    const rq = flagVal(rest, 'requests'), lm = flagVal(rest, 'limits')
    if (!rq && !lm) return { out: 'error: you must specify an update to requests or limits (in the form of --requests/--limits)', err: true }
    const kv = (v?: string): Record<string, string> => Object.fromEntries((v ?? '').split(',').filter(Boolean).map(x => x.split('=') as [string, string]))
    const r = kv(rq), l = kv(lm); const sp: PodSpec = { ...(d.spec ?? {}) }
    const num = (x: string | undefined, f: (v: string) => number | undefined) => (x === undefined ? undefined : f(x))
    for (const [o, key] of [[r, 'req'], [l, 'lim']] as const) for (const [rk, rv] of Object.entries(o)) if (rk !== 'cpu' && rk !== 'memory' || (rk === 'cpu' ? parseCpu(rv) : parseMem(rv)) === undefined) return { out: `error: invalid resource "${rk}=${rv}" (cpu: 500m, 1; memory: 128Mi, 1Gi)`, err: true }
    if (rq) sp.req = { cpu: num(r.cpu, parseCpu) ?? sp.req?.cpu ?? 0, mem: num(r.memory, parseMem) ?? sp.req?.mem ?? 0 }
    if (lm) sp.lim = { cpu: num(l.cpu, parseCpu) ?? sp.lim?.cpu, mem: num(l.memory, parseMem) ?? sp.lim?.mem }
    if (lm && !rq && !sp.req) sp.req = { cpu: sp.lim?.cpu ?? 0, mem: sp.lim?.mem ?? 0 }
    sp.containers = 1; d.spec = sp; reconcile(st)
    return { out: `deployment.apps/${name} resource requirements updated` }
  }

  // ---------- rollout / annotate / top ----------
  if (cmd === 'rollout') {
    const sub = rest[0] ?? ''; const args = rest.slice(1)
    if (!['status', 'history', 'undo', 'restart', 'pause', 'resume'].includes(sub)) return { out: `error: unknown subcommand "${sub}"\nSee 'kubectl rollout -h' for help and examples`, err: true }
    const pos = args.filter(a => !a.startsWith('-')); const kindArg = pos[0] ?? ''
    if (!kindArg) return { out: 'error: required resource not specified', err: true }
    if (!kindOf(kindArg.split('/')[0]).startsWith('deploy')) return { out: `error: the server doesn't have a resource type "${kindArg.split('/')[0]}" (im Simulator nur für Deployments)`, err: true }
    const dname = kindArg.includes('/') ? kindArg.split('/')[1] : pos[1]
    const d = st.deploys.find(x => x.name === dname && x.ns === ns)
    if (!d) return { out: `Error from server (NotFound): deployments.apps "${dname ?? ''}" not found`, err: true }
    const revs = d.revs ?? []; const R = d.replicas
    if (sub === 'status') {
      const c = deployCounts(st, d); const cur = revs[revs.length - 1]
      const oldPods = st.pods.filter(p => p.ns === d.ns && rsOf(st, p)?.deploy === d.name && p.owner !== rsName(d)).length
      if (c.up === R && c.updated === R && oldPods === 0) { const lines = d.shown ? [] : (cur?.lines ?? []); d.shown = true; return { out: [...lines, `deployment "${d.name}" successfully rolled out`].join('\n') } }
      const lines = [...(cur?.lines ?? [])]
      if (!lines.length || c.updated === R) lines.push(`Waiting for deployment "${d.name}" rollout to finish: ${c.up} of ${R} updated replicas are available...`)
      d.shown = true
      return { out: [...lines, `error: deployment "${d.name}" exceeded its progress deadline`, '(Echtes kubectl wartet dafür bis zu progressDeadlineSeconds – standardmäßig 600 s – und bricht dann so ab.)'].join('\n'), err: true }
    }
    if (sub === 'history') {
      const rv = flagVal(args, 'revision')
      if (rv) {
        const r = revs.find(x => x.n === Number(rv)); if (!r) return { out: `error: unable to find the specified revision`, err: true }
        const cname = r.spec?.cnames?.[0]?.name ?? baseName(r.image)
        return { out: `deployment.apps/${d.name} with revision #${r.n}\nPod Template:\n  Labels:\tapp=${d.labels.app ?? d.name}\n\tpod-template-hash=${r.rs.split('-').pop()}\n  Containers:\n   ${cname}:\n    Image:\t${r.image}\n    Port:\t<none>\n    Host Port:\t<none>\n    Environment:\t<none>\n    Mounts:\t<none>\n  Volumes:\t<none>` }
      }
      return { out: `deployment.apps/${d.name}\n` + table([['REVISION', 'CHANGE-CAUSE'], ...revs.map(r => [String(r.n), r.cause ?? '<none>'])]) }
    }
    if (sub === 'undo') {
      const to = flagVal(args, 'to-revision'); const cur = revs[revs.length - 1]
      if (!to && revs.length < 2) return { out: `error: no rollout history found for deployment "${d.name}"`, err: true }
      const target = to ? revs.find(x => x.n === Number(to)) : revs[revs.length - 2]
      if (!target) return { out: `error: unable to find specified revision ${to} in history`, err: true }
      if (target === cur) return { out: `deployment.apps/${d.name} skipped rollback (current template already matches revision ${target.n})` }
      d.image = target.image; d.container = target.spec?.cnames?.[0]?.name ?? baseName(target.image); d.spec = target.spec; d.cause = target.cause
      reconcile(st); return { out: `deployment.apps/${d.name} rolled back` }
    }
    if (sub === 'restart') { d.restart = (d.restart ?? 0) + 1; reconcile(st); return { out: `deployment.apps/${d.name} restarted` } }
    return { out: `rollout ${sub} wird im Simulator nicht abgebildet (die Quelle behandelt es nicht).`, err: true }
  }
  if (cmd === 'annotate') {
    const kv = rest.find(a => /^[\w./-]+=/.test(a) && !a.startsWith('-')); const pos = rest.filter(a => !a.startsWith('-') && a !== kv)
    const dn = pos[0]?.includes('/') ? pos[0].split('/')[1] : pos[1]
    if (!kindOf((pos[0] ?? '').split('/')[0]).startsWith('deploy')) return { out: 'error: annotate wird im Simulator nur für Deployments unterstützt', err: true }
    const d = st.deploys.find(x => x.name === dn && x.ns === ns); if (!d) return { out: `Error from server (NotFound): deployments.apps "${dn ?? ''}" not found`, err: true }
    if (!kv) return { out: 'error: at least one annotation update is required', err: true }
    const key = kv.slice(0, kv.indexOf('=')); const val = kv.slice(kv.indexOf('=') + 1)
    if (key !== 'kubernetes.io/change-cause') return { out: `deployment.apps/${d.name} annotated`, err: false }
    if (d.cause !== undefined && !rest.includes('--overwrite')) return { out: `error: --overwrite is false but found the following declared annotation(s): 'kubernetes.io/change-cause' already has a value (${d.cause})`, err: true }
    d.cause = val; const last = d.revs?.[d.revs.length - 1]; if (last) last.cause = val
    return { out: `deployment.apps/${d.name} annotated` }
  }
  if (cmd === 'top') {
    const kind = kindOf(rest[0] ?? '')
    if (kind !== 'pod' && kind !== 'po' && kind !== 'node' && kind !== 'no') return { out: `error: unknown command "${rest[0] ?? ''}" for "kubectl top"`, err: true }
    if (!metricsReady(st)) return { out: 'error: Metrics API not available', err: true }
    const sortBy = flagVal(rest, 'sort-by'); const sel = parseSel(rest)
    if (kind === 'node' || kind === 'no') {
      const rows = st.nodes.map(n => {
        const mine = st.pods.filter(p => p.node === n.name && isUp(p)).map(p => podUsage(p.name, st.usage))
        const cpu = mine.reduce((a, u) => a + u.cpu, 0) + (n.role === 'control-plane' ? 240 : 55); const mem = mine.reduce((a, u) => a + u.mem, 0) + (n.role === 'control-plane' ? 1100 : 420) * 1024 * 1024
        return { n, cpu, mem }
      })
      if (sortBy) rows.sort((a, b) => sortBy === 'memory' ? b.mem - a.mem : b.cpu - a.cpu)
      return { out: table([['NAME', 'CPU(cores)', 'CPU%', 'MEMORY(bytes)', 'MEMORY%'], ...rows.map(r => [r.n.name, fmtM(r.cpu), `${Math.round(r.cpu / r.n.cpu * 100)}%`, fmtMi(r.mem), `${Math.round(r.mem / r.n.mem * 100)}%`])]) }
    }
    const nm = rest.slice(1).find(a => !a.startsWith('-') && a !== flagVal(rest, 'sort-by') && a !== flagVal(rest, 'selector') && a !== flagVal(rest, 'l'))
    let list = st.pods.filter(p => (all || p.ns === ns) && isUp(p) && (!sel || sel(p.labels)) && (!nm || p.name === nm))
    if (nm && !list.length) return { out: `Error from server (NotFound): podmetrics.metrics.k8s.io "${ns}/${nm}" not found`, err: true }
    if (!list.length) return { out: `No resources found in ${ns} namespace.` }
    const withU = list.map(p => ({ p, u: podUsage(p.name, st.usage) }))
    if (sortBy) withU.sort((a, b) => sortBy === 'memory' ? b.u.mem - a.u.mem : b.u.cpu - a.u.cpu)
    const cont = rest.includes('--containers')
    return { out: table(cont ? [[...(all ? ['NAMESPACE'] : []), 'POD', 'NAME', 'CPU(cores)', 'MEMORY(bytes)'], ...withU.flatMap(({ p, u }) => containersOf(st, p).map(c => [...(all ? [p.ns] : []), p.name, c.name, fmtM(u.cpu / containersOf(st, p).length), fmtMi(u.mem / containersOf(st, p).length)]))]
      : [[...(all ? ['NAMESPACE'] : []), 'NAME', 'CPU(cores)', 'MEMORY(bytes)'], ...withU.map(({ p, u }) => [...(all ? [p.ns] : []), p.name, fmtM(u.cpu), fmtMi(u.mem)])]) }
  }
  // ---------- set image ----------
  if (cmd === 'set' && rest[0] === 'image') {
    const target = rest[1] ?? ''; const [k, name] = target.includes('/') ? target.split('/') : [rest[1], rest[2]]
    const spec = rest.find(a => a.includes('=') && !a.startsWith('-') && !a.includes('/') || /^[\w-]+=/.test(a))
    const d = st.deploys.find(d => d.name === name && d.ns === ns)
    if (!k?.startsWith('deploy') || !d) return { out: `Error from server (NotFound): deployments.apps "${name ?? ''}" not found`, err: true }
    if (!spec) return { out: 'error: at least one image update is required', err: true }
    const [c, img] = spec.split('=')
    if (c !== d.container && c !== '*') return { out: `error: unable to find container named "${c}"`, err: true }
    const rec = rest.some(a => a === '--record' || a === '--record=true')
    if (rec) d.cause = `kubectl set image ${rest.filter(a => !a.startsWith('--record')).join(' ')} --record=true`
    d.image = img; d.container = baseName(img); reconcile(st)
    return { out: `${rec ? 'Flag --record has been deprecated, --record will be removed in the future\n' : ''}deployment.apps/${name} image updated` }
  }

  // ---------- delete ----------
  if (cmd === 'delete' && (rest.includes('-f') || rest.includes('--filename'))) {
    const fname = rest[(rest.includes('-f') ? rest.indexOf('-f') : rest.indexOf('--filename')) + 1]; const f = st.files[fname]
    if (!f) return { out: `error: the path "${fname}" does not exist`, err: true }
    if (f.kind === 'Object') {
      let d: Record<string, unknown>; try { d = asMap(parseYaml(f.text)) } catch (e) { return { out: `error: error parsing ${fname}: ${(e as Error).message}`, err: true } }
      const ck = CFG_KIND((str(d.kind as never) ?? '').toLowerCase()); const nm = str(asMap(d.metadata as never).name as never) ?? ''
      if (ck) { const list = ck === 'ConfigMap' ? st.cms : st.secrets; const ex = list.find(c => c.name === nm && c.ns === ns); if (!ex) return { out: `Error from server (NotFound): error when deleting "${fname}": ${plural(ck)} "${nm}" not found`, err: true }
        if (ck === 'ConfigMap') st.cms = st.cms.filter(c => c !== ex); else st.secrets = st.secrets.filter(c => c !== ex); reconcile(st); return { out: `${slug(ck)} "${nm}" deleted` } }
    }
    if (f.kind === 'Pod') { const r = podFromFile(st, f, fname, ns, 'deleting'); if (r.err) return { out: r.err, err: true }
      const ex = st.pods.find(p => p.name === r.pod!.name && p.ns === r.pod!.ns); if (!ex) return { out: `Error from server (NotFound): error when deleting "${fname}": pods "${r.pod!.name}" not found`, err: true }
      st.pods = st.pods.filter(p => p !== ex); st.deletedPods++; reconcile(st); return { out: `pod "${r.pod!.name}" deleted` } }
    const pf = parseFile(f); const ex = st.deploys.find(d => d.name === pf.name && d.ns === ns)
    if (!ex) return { out: `Error from server (NotFound): error when deleting "${fname}": deployments.apps "${pf.name}" not found`, err: true }
    st.deploys = st.deploys.filter(d => d !== ex); reconcile(st); return { out: `deployment.apps "${pf.name}" deleted` }
  }
  if (cmd === 'delete') {
    const k = kindOf(rest[0] ?? ''); const name = rest[0]?.includes('/') ? rest[0].split('/')[1] : rest[1]
    if (rest.includes('--all') && !name?.startsWith('-')) return { out: 'Im Labor gesperrt: „--all“ ist zu gefährlich. In echten Clustern löscht es alles Passende im Namespace.', err: true }
    if (k === 'daemonset' || k === 'ds') {
      if (!st.daemonsets.some(d => d.name === name && d.ns === ns)) return { out: `Error from server (NotFound): daemonsets.apps "${name ?? ''}" not found`, err: true }
      st.daemonsets = st.daemonsets.filter(d => !(d.name === name && d.ns === ns)); reconcile(st); return { out: `daemonset.apps "${name}" deleted` }
    }
    if (k === 'priorityclass' || k === 'pc') {
      if (!st.priorityClasses.some(c => c.name === name)) return { out: `Error from server (NotFound): priorityclasses.scheduling.k8s.io "${name ?? ''}" not found`, err: true }
      st.priorityClasses = st.priorityClasses.filter(c => c.name !== name); return { out: `priorityclass.scheduling.k8s.io "${name}" deleted` }
    }
    if (k === 'limitrange' || k === 'limits') {
      if (!st.limitRanges.some(l => l.name === name && l.ns === ns)) return { out: `Error from server (NotFound): limitranges "${name ?? ''}" not found`, err: true }
      st.limitRanges = st.limitRanges.filter(l => !(l.name === name && l.ns === ns)); return { out: `limitrange "${name}" deleted` }
    }
    if (k === 'pod' || k === 'po') {
      const p = st.pods.find(p => p.name === name && p.ns === ns); if (!p) return { out: `Error from server (NotFound): pods "${name ?? ''}" not found`, err: true }
      if (p.static) { p.created = st.t; p.ip = ip(st); st.deletedPods++; return { out: `pod "${name}" deleted` } }   // Mirror-Pod: das kubelet legt ihn sofort neu an
      st.pods = st.pods.filter(x => x !== p); st.deletedPods++; reconcile(st); return { out: `pod "${name}" deleted` }
    }
    if (k === 'deployment' || k === 'deploy') {
      if (!st.deploys.some(d => d.name === name && d.ns === ns)) return { out: `Error from server (NotFound): deployments.apps "${name ?? ''}" not found`, err: true }
      st.deploys = st.deploys.filter(d => !(d.name === name && d.ns === ns)); reconcile(st); return { out: `deployment.apps "${name}" deleted` }
    }
    if (k === 'replicaset' || k === 'rs') {
      const r = st.rs.find(r => r.name === name && r.ns === ns); if (!r) return { out: `Error from server (NotFound): replicasets.apps "${name ?? ''}" not found`, err: true }
      st.rs = st.rs.filter(x => x !== r); st.pods = st.pods.filter(p => !(p.owner === r.name && p.ns === ns)); reconcile(st); return { out: `replicaset.apps "${name}" deleted` }
    }
    if (k === 'service' || k === 'svc') {
      if (!st.svcs.some(s => s.name === name && s.ns === ns)) return { out: `Error from server (NotFound): services "${name ?? ''}" not found`, err: true }
      st.svcs = st.svcs.filter(s => !(s.name === name && s.ns === ns)); return { out: `service "${name}" deleted` }
    }
    if (k === 'resourcequota' || k === 'quota') {
      if (!st.quotas.some(q => q.name === name && q.ns === ns)) return { out: `Error from server (NotFound): resourcequotas "${name ?? ''}" not found`, err: true }
      st.quotas = st.quotas.filter(q => !(q.name === name && q.ns === ns)); reconcile(st); return { out: `resourcequota "${name}" deleted` }
    }
    if (k === 'namespace' || k === 'ns') {
      if (SYS_NS.includes(name ?? '')) return { out: `Error from server (Forbidden): namespace "${name}" ist ein geschützter System-Namespace und kann nicht gelöscht werden.`, err: true }
      if (!st.namespaces.includes(name ?? '')) return { out: `Error from server (NotFound): namespaces "${name ?? ''}" not found`, err: true }
      st.namespaces = st.namespaces.filter(n => n !== name); st.deploys = st.deploys.filter(d => d.ns !== name); st.rs = st.rs.filter(r => r.ns !== name)
      st.pods = st.pods.filter(p => p.ns !== name); st.svcs = st.svcs.filter(s => s.ns !== name); st.quotas = st.quotas.filter(q => q.ns !== name)
      if (st.ctxNs === name) st.ctxNs = 'default'
      return { out: `namespace "${name}" deleted (inklusive aller Objekte darin)` }
    }
    { const ck = CFG_KIND(k)
      if (ck) {
        const list = ck === 'ConfigMap' ? st.cms : st.secrets
        if (!list.some(c => c.name === name && c.ns === ns)) return { out: `Error from server (NotFound): ${plural(ck)} "${name ?? ''}" not found`, err: true }
        if (ck === 'ConfigMap') st.cms = st.cms.filter(c => !(c.name === name && c.ns === ns)); else st.secrets = st.secrets.filter(c => !(c.name === name && c.ns === ns))
        reconcile(st); return { out: `${slug(ck)} "${name}" deleted` }
      } }
    return { out: `error: unsupported resource "${rest[0] ?? ''}"`, err: true }
  }

  // ---------- label ----------
  if (cmd === 'label') {
    const k = kindOf(rest[0] ?? ''); const name = rest[1]; const ops = rest.filter((a, i) => i >= 2 && !a.startsWith('--') && (a.includes('=') || a.endsWith('-')))
    const target = k === 'node' || k === 'no' ? st.nodes.find(n => n.name === name) : k === 'pod' || k === 'po' ? st.pods.find(p => p.name === name && p.ns === ns) : undefined
    if (k !== 'node' && k !== 'no' && k !== 'pod' && k !== 'po') return { out: `error: unsupported resource "${rest[0] ?? ''}" im Labor (Pods und Nodes)`, err: true }
    if (!target) return { out: `Error from server (NotFound): ${k === 'node' || k === 'no' ? 'nodes' : 'pods'} "${name ?? ''}" not found`, err: true }
    if (!ops.length) return { out: 'error: at least one label update is required', err: true }
    const labels = target.labels
    for (const op of ops) {
      if (op.endsWith('-') && !op.includes('=')) { const key = op.slice(0, -1); if (labels[key] === undefined) return { out: `label "${key}" not found.`, err: true }; delete labels[key]; continue }
      const [key, ...vv] = op.split('='); const val = vv.join('=')
      if (!/^([a-z0-9.-]+\/)?[A-Za-z0-9]([-A-Za-z0-9_.]{0,61}[A-Za-z0-9])?$/.test(key) || !/^([A-Za-z0-9]([-A-Za-z0-9_.]{0,61}[A-Za-z0-9])?)?$/.test(val)) return { out: `error: invalid label "${op}": Schlüssel/Wert dürfen nur Buchstaben, Ziffern, "-", "_" und "." enthalten (max. 63 Zeichen, Anfang und Ende alphanumerisch)`, err: true }
      if (labels[key] !== undefined && labels[key] !== val && !rest.includes('--overwrite')) return { out: `error: '${key}' already has a value (${labels[key]}), and --overwrite is false`, err: true }
      labels[key] = val
    }
    reconcile(st); return { out: `${k === 'node' || k === 'no' ? 'node' : 'pod'}/${name} ${ops.every(o => o.endsWith('-') && !o.includes('=')) ? 'unlabeled' : 'labeled'}` }
  }

  // ---------- taint ----------
  if (cmd === 'taint') {
    if (kindOf(rest[0] ?? '') !== 'node') return { out: 'error: Nutzung: kubectl taint nodes NODE key=value:Effect', err: true }
    const n = st.nodes.find(n => n.name === rest[1]); if (!n) return { out: `Error from server (NotFound): nodes "${rest[1] ?? ''}" not found`, err: true }
    const ops = rest.slice(2).filter(a => !a.startsWith('--'))
    if (!ops.length) return { out: 'error: at least one taint update is required', err: true }
    const msgs: string[] = []
    for (const op of ops) {
      if (op.endsWith('-')) {
        const spec = op.slice(0, -1); const [kv, eff] = spec.split(':'); const key = kv.split('=')[0]
        const before = n.taints.length; n.taints = n.taints.filter(t => !(t.key === key && (!eff || t.effect === eff)))
        if (n.taints.length === before) return { out: `error: taint "${spec}" not found`, err: true }
        msgs.push(`node/${n.name} untainted`); continue
      }
      const t = parseTaint(op)
      if (!t) return { out: `error: invalid taint spec "${op}" – erwartet key=value:Effect (NoSchedule, PreferNoSchedule, NoExecute)`, err: true }
      if (n.taints.some(x => x.key === t.key && x.effect === t.effect) && !rest.includes('--overwrite')) return { out: `error: Node ${n.name} already has ${t.key} taint(s) with same effect(s) and --overwrite is false`, err: true }
      n.taints = n.taints.filter(x => !(x.key === t.key && x.effect === t.effect)); n.taints.push(t); msgs.push(`node/${n.name} tainted`)
    }
    evictNoExecute(st); reconcile(st); return { out: msgs.join('\n') }
  }

  // ---------- describe / logs / exec ----------
  if (cmd === 'describe' && (rest[0] === 'deployment' || rest[0] === 'deploy' || rest[0] === 'deployments')) {
    const d = st.deploys.find(x => x.name === rest[1] && x.ns === ns); if (!d) return { out: `Error from server (NotFound): deployments.apps "${rest[1] ?? ''}" not found`, err: true }
    const c = deployCounts(st, d); const strat = d.strategy ?? DEFAULT_STRATEGY; const revs = d.revs ?? []; const cur = revs[revs.length - 1]
    const rss = st.rs.filter(r => r.deploy === d.name && r.ns === d.ns); const curRs = rss.find(r => r.name === rsName(d)); const olds = rss.filter(r => r !== curRs)
    const oldPodsN = st.pods.filter(p => p.ns === d.ns && rsOf(st, p)?.deploy === d.name && p.owner !== rsName(d)).length
    const stuck = !(c.up === d.replicas && c.updated === d.replicas && oldPodsN === 0)
    const cnt = (r: SRs) => st.pods.filter(p => p.ns === r.ns && p.owner === r.name).length
    const anns = [`deployment.kubernetes.io/revision: ${cur?.n ?? 1}`, ...(d.cause ? [`kubernetes.io/change-cause: ${d.cause}`] : [])]
    const ev = st.events.filter(e => e.obj === `deployment/${d.name}`)
    return { out: `Name:                   ${d.name}\nNamespace:              ${d.ns}\nLabels:                 app=${d.labels.app ?? d.name}\nAnnotations:            ${anns.join('\n                        ')}\nSelector:               app=${d.labels.app ?? d.name}\nReplicas:               ${d.replicas} desired | ${c.updated} updated | ${st.pods.filter(p => p.ns === d.ns && rsOf(st, p)?.deploy === d.name).length} total | ${c.up} available | ${Math.max(0, d.replicas - c.up)} unavailable\nStrategyType:           ${strat.type}\nMinReadySeconds:        0\n${strat.type === 'RollingUpdate' ? `RollingUpdateStrategy:  ${strat.maxUnavailable} max unavailable, ${strat.maxSurge} max surge\n` : ''}Pod Template:\n  Labels:  app=${d.labels.app ?? d.name}\n  Containers:\n   ${d.container}:\n    Image:        ${d.image}\n    Port:         <none>\nConditions:\n  Type           Status  Reason\n  ----           ------  ------\n  Available      ${c.up >= Math.max(0, d.replicas - (resolveStrategy(strat, d.replicas).unavail)) ? 'True' : 'False'}    ${c.up >= Math.max(0, d.replicas - (resolveStrategy(strat, d.replicas).unavail)) ? 'MinimumReplicasAvailable' : 'MinimumReplicasUnavailable'}\n  Progressing    True    ${stuck ? 'ReplicaSetUpdated' : 'NewReplicaSetAvailable'}\nOldReplicaSets:  ${olds.filter(r => cnt(r) > 0 || r.replicas > 0).map(r => `${r.name} (${cnt(r)}/${r.replicas} replicas created)`).join(', ') || '<none>'}\nNewReplicaSet:   ${curRs ? `${curRs.name} (${cnt(curRs)}/${curRs.replicas} replicas created)` : '<none>'}\nEvents:\n${ev.length ? '  Type    Reason             From                   Message\n  ----    ------             ----                   -------\n' + ev.map(e => `  ${e.type.padEnd(7)} ${e.reason.padEnd(18)} ${e.from.padEnd(22)} ${e.msg}`).join('\n') : '  <none>'}` }
  }
  if (cmd === 'describe' && (rest[0] === 'service' || rest[0] === 'svc' || rest[0] === 'services')) {
    const s = st.svcs.find(s => s.name === rest[1] && s.ns === ns); if (!s) return { out: `Error from server (NotFound): services "${rest[1] ?? ''}" not found`, err: true }
    const e = endpointsOf(st, s)
    return { out: `Name:              ${s.name}\nNamespace:         ${s.ns}\nSelector:          ${lbl(s.selector)}\nType:              ${s.type}\nIP:                ${s.clusterIP}\nPort:              <unset>  ${s.port}/TCP\nTargetPort:        ${s.targetPort}/TCP\n${s.nodePort ? `NodePort:          <unset>  ${s.nodePort}/TCP\n` : ''}Endpoints:         ${e.length ? e.map(p => `${p.ip}:${s.targetPort}`).join(',') : '<none>'}` }
  }
  if (cmd === 'describe' && (rest[0] === 'daemonset' || rest[0] === 'ds' || rest[0] === 'daemonsets')) {
    const d = st.daemonsets.find(d => d.name === rest[1] && d.ns === ns); if (!d) return { out: `Error from server (NotFound): daemonsets.apps "${rest[1] ?? ''}" not found`, err: true }
    const n = st.pods.filter(p => p.ds === d.name && p.ns === d.ns)
    return { out: `Name:           ${d.name}\nSelector:       ${lbl(d.labels)}\nNode-Selector:  ${Object.entries(d.spec?.nodeSelector ?? {}).map(([k, v]) => `${k}=${v}`).join(',') || '<none>'}\nLabels:         <none>\nDesired Number of Nodes Scheduled: ${n.length}\nCurrent Number of Nodes Scheduled: ${n.length}\nNumber of Nodes Scheduled with Up-to-date Pods: ${n.length}\nPods Status:    ${n.length} Running / 0 Waiting / 0 Succeeded / 0 Failed\nPod Template:\n  Containers:\n   ${baseName(d.image)}:\n    Image:  ${d.image}\nNodes: ${n.map(p => p.node).join(', ') || '<none>'}` }
  }
  if (cmd === 'describe' && (rest[0] === 'limitrange' || rest[0] === 'limits')) {
    const l = st.limitRanges.find(x => x.name === rest[1] && x.ns === ns); if (!l) return { out: `Error from server (NotFound): limitranges "${rest[1] ?? ''}" not found`, err: true }
    const row = (res: 'cpu' | 'memory') => { const k = res === 'cpu' ? 'cpu' : 'mem'; const f = res === 'cpu' ? fmtCpu : fmtMem; const g = (o?: Partial<Res>) => (o?.[k] !== undefined ? f(o[k]!) : '-'); return `Container   ${res.padEnd(7)} ${g(l.min)}   ${g(l.max)}   ${g(l.defReq)}              ${g(l.def)}                    -` }
    return { out: `Name:       ${l.name}\nNamespace:  ${l.ns}\nType        Resource  Min    Max    Default Request  Default Limit  Max Limit/Request Ratio\n----        --------  ---    ---    ---------------  -------------  -----------------------\n${[...(l.min?.cpu !== undefined || l.max?.cpu !== undefined || l.def?.cpu !== undefined || l.defReq?.cpu !== undefined ? [row('cpu')] : []), ...(l.min?.mem !== undefined || l.max?.mem !== undefined || l.def?.mem !== undefined || l.defReq?.mem !== undefined ? [row('memory')] : [])].join('\n')}` }
  }
  if (cmd === 'describe' && (rest[0] === 'priorityclass' || rest[0] === 'pc')) {
    const c = st.priorityClasses.find(x => x.name === rest[1]); if (!c) return { out: `Error from server (NotFound): priorityclasses.scheduling.k8s.io "${rest[1] ?? ''}" not found`, err: true }
    return { out: `Name:              ${c.name}\nValue:             ${c.value}\nGlobalDefault:     ${!!c.globalDefault}\nPreemptionPolicy:  PreemptLowerPriority` }
  }
  if (cmd === 'describe' && (rest[0] === 'quota' || rest[0] === 'resourcequota')) {
    const q = st.quotas.find(q => q.name === rest[1] && q.ns === ns); if (!q) return { out: `Error from server (NotFound): resourcequotas "${rest[1] ?? ''}" not found`, err: true }
    return { out: `Name:       ${q.name}\nNamespace:  ${q.ns}\nResource         Used  Hard\n--------         ----  ----\n${quotaLines(st, q).map(x => `${x[0].padEnd(16)} ${x[1].padEnd(5)} ${x[2]}`).join('\n')}` }
  }
  if (cmd === 'describe' && CFG_KIND(rest[0] ?? '')) return describeCfg(st, CFG_KIND(rest[0])!, rest[1], ns)
  if (cmd === 'describe' && (rest[0] === 'pod' || rest[0] === 'pods' || rest[0] === 'po')) {
    const p = st.pods.find(p => p.name === rest[1] && p.ns === ns); if (!p) return { out: `Error from server (NotFound): pods "${rest[1] ?? ''}" not found`, err: true }
    const o = p.owner ? `ReplicaSet/${p.owner}` : p.static ? `Node/${p.node}` : p.ds ? `DaemonSet/${p.ds}` : '<none>'
    if (p.spec?.rich && p.rich && !p.pending) return { out: describeRich(st, p, { owner: p.owner ? `ReplicaSet/${p.owner}` : '<none>', sname: p.spec?.schedulerName ?? 'default-scheduler', nsel: Object.entries(p.spec?.nodeSelector ?? {}).map(([k, v]) => `${k}=${v}`).join(',') || '<none>', tols: 'node.kubernetes.io/not-ready:NoExecute op=Exists for 300s' }) }
    const cb = podCfgBlocks(p)
    const extraEv = st.events.filter(e => e.obj === `pod/${p.name}` && e.from === 'kubelet' && ['Failed', 'FailedMount', 'FailedAttachVolume', 'BackOff', 'FailedCreatePodSandBox'].includes(e.reason))
    const sname = p.spec?.schedulerName ?? 'default-scheduler'
    const nsel = Object.entries(p.spec?.nodeSelector ?? {}).map(([k, v]) => `${k}=${v}`).join(',') || '<none>'
    const tols = ['node.kubernetes.io/not-ready:NoExecute op=Exists for 300s', 'node.kubernetes.io/unreachable:NoExecute op=Exists for 300s', ...(p.spec?.tolerations ?? []).map(t => `${t.key ?? ''}${t.value !== undefined && t.operator !== 'Exists' ? '=' + t.value : ''}${t.effect ? ':' + t.effect : ''} op=${t.operator ?? 'Equal'}`.trim())]
    const events = p.pending
      ? ((p.reason === 'no-scheduler' || (p.reason ?? '').startsWith('sched:')) ? 'Events:            <none>' : `Events:\n  Type     Reason            Age   From               Message\n  ----     ------            ----  ----               -------\n  Warning  FailedScheduling  ${age(st, p.created)}   ${sname}  ${p.reason ?? ''}`)
      : `Events:\n  Type    Reason     From               Message\n  ----    ------     ----               -------\n${p.spec?.nodeName || p.static ? '' : `  Normal  Scheduled  ${(p.by ?? sname).padEnd(17)}  Successfully assigned ${p.ns}/${p.name} to ${p.node}\n`}  Normal  Pulled     kubelet            Container image "${p.image}" already present on machine\n  Normal  Created    kubelet            Created container ${baseName(p.image)}\n  Normal  Started    kubelet            Started container ${baseName(p.image)}`
    const cfgFail = p.status === 'CreateContainerConfigError' || p.status === 'ContainerCreating'
    const evLines = extraEv.map(e => `  ${e.type.padEnd(7)}  ${e.reason.padEnd(10)}  kubelet            ${e.msg}`).join('\n')
    const evOut = (cfgFail ? events.replace(/\n  Normal  Created[\s\S]*$/, '') : events) + (evLines ? '\n' + evLines : '')
    return { out: `Name:             ${p.name}\nNamespace:        ${p.ns}\nNode:             ${p.pending ? '<none>' : `${p.node}/${st.nodes.find(n => n.name === p.node)?.ip ?? ''}`}\nLabels:           ${lbl(p.labels).replace(/,/g, ', ') || '<none>'}\nStatus:           ${p.status ?? (p.pending ? 'Pending' : 'Running')}\nPriority:         ${p.prio ?? 0}\nIP:               ${p.pending ? '' : p.ip}\nControlled By:    ${o}\nContainers:\n  ${baseName(p.image)}:\n    Image:          ${p.image}\n${cb.cmd}${cb.state ? cb.state : `    State:          ${p.pending ? 'Waiting' : 'Running'}`}\n    Restart Count:  ${p.restarts}\n${resBlock(p)}${cb.env}${cb.mounts}${cb.vols}QoS Class:       ${qos(p)}\nNode-Selectors:   ${nsel}\nTolerations:      ${tols.join('\n                  ')}\n${evOut}` }
  }
  if (cmd === 'describe' && (rest[0] === 'node' || rest[0] === 'nodes' || rest[0] === 'no')) {
    const n = st.nodes.find(n => n.name === rest[1]); if (!n) return { out: `Error from server (NotFound): nodes "${rest[1] ?? ''}" not found`, err: true }
    const labs = Object.entries(n.labels).map(([k, v]) => `${k}=${v}`)
    const pods = st.pods.filter(p => p.node === n.name)
    return { out: `Name:               ${n.name}\nRoles:              ${n.role === 'control-plane' ? 'control-plane' : '<none>'}\nLabels:             ${labs.join('\n                    ')}\nTaints:             ${shownTaints(st, n).length ? shownTaints(st, n).map(taintStr).join('\n                    ') : '<none>'}\nUnschedulable:      ${!!n.unschedulable}\nConditions:\n  Type    Status   Reason\n  ----    ------   ------\n  Ready   ${n.notReady ? 'Unknown  NodeStatusUnknown (Kubelet stopped posting node status)' : 'True     KubeletReady'}\nCapacity:\n  cpu:     ${fmtCpu(n.cpu)}\n  memory:  ${fmtMem(n.mem)}\nAllocatable:\n  cpu:     ${fmtCpu(n.cpu)}\n  memory:  ${fmtMem(n.mem)}\nNon-terminated Pods:  (${pods.length} in total)\n  Namespace  Name  CPU Requests  Memory Requests\n  ---------  ----  ------------  ---------------\n${pods.map(p => `  ${p.ns.padEnd(9)}  ${p.name}  ${p.spec?.req ? `${fmtCpu(p.spec.req.cpu)} (${Math.round(p.spec.req.cpu / n.cpu * 100)}%)` : '0 (0%)'}  ${p.spec?.req ? `${fmtMem(p.spec.req.mem)} (${Math.round(p.spec.req.mem / n.mem * 100)}%)` : '0 (0%)'}`).join('\n') || '  (keine)'}\nAllocated resources:\n  Resource  Requests\n  --------  --------\n  cpu       ${fmtCpu(usedOn(st, n.name).cpu)} (${Math.round(usedOn(st, n.name).cpu / n.cpu * 100)}%)\n  memory    ${fmtMem(usedOn(st, n.name).mem)} (${Math.round(usedOn(st, n.name).mem / n.mem * 100)}%)` }
  }
  if (cmd === 'logs') {
    // Argumente: Ziel (POD | pod/POD | deploy/NAME), -c, --all-containers, --tail, -p/--previous, -l, --prefix; -f/--timestamps/--since werden angenommen
    const VAL = ['-n', '--namespace', '-c', '--container', '--tail', '-l', '--selector', '--since', '--limit-bytes', '--max-log-requests']
    const pos: string[] = []; const fl: Record<string, string | true> = {}
    for (let i = 0; i < rest.length; i++) { const a = rest[i]
      if (a.startsWith('--') && a.includes('=')) fl[a.slice(2, a.indexOf('='))] = a.slice(a.indexOf('=') + 1)
      else if (VAL.includes(a)) fl[a.replace(/^-+/, '')] = rest[++i] ?? ''
      else if (a.startsWith('-')) fl[a.replace(/^-+/, '')] = true
      else pos.push(a) }
    const cflag = (fl.c ?? fl.container) as string | undefined; const lsel = (fl.l ?? fl.selector) as string | undefined
    const prev = !!(fl.p || fl.previous); const tail = fl.tail !== undefined ? Number(fl.tail) : undefined; const allC = !!fl['all-containers']; const prefix = !!fl.prefix
    let pods: SPod[] = []; const notes: string[] = []
    const t = pos[0] ?? ''
    if (lsel) { const sel = parseSel(['-l', lsel]); pods = st.pods.filter(p => p.ns === ns && (!sel || sel(p.labels)) && isUp(p) || (p.ns === ns && !!sel && sel(p.labels))); if (!pods.length) return { out: `No resources found in ${ns} namespace.` } }
    else if (!t) return { out: 'error: expected \'logs [-f] [-p] (POD | TYPE/NAME) [-c CONTAINER]\'.\nPOD or TYPE/NAME is a required argument for the logs command', err: true }
    else if (/^(deploy|deployment|deployments)\//.test(t)) {
      const d = st.deploys.find(x => x.name === t.split('/')[1] && x.ns === ns); if (!d) return { out: `Error from server (NotFound): deployments.apps "${t.split('/')[1]}" not found`, err: true }
      const mine = st.pods.filter(p => p.ns === ns && rsOf(st, p)?.deploy === d.name); if (!mine.length) return { out: `error: no pods found for deployment "${d.name}"`, err: true }
      pods = [mine[0]]; if (mine.length > 1) notes.push(`Found ${mine.length} pods, using pod/${mine[0].name}`)
    } else { const n = t.replace(/^(pod|pods|po)\//, ''); const p = st.pods.find(p => p.name === n && p.ns === ns); if (!p) return { out: `Error from server (NotFound): pods "${n}" not found`, err: true }; pods = [p] }
    const outs: string[] = []
    for (const p of pods) {
      if (p.spec?.rich && p.rich) {
        const nm = containerNames(p); const all = [...nm.apps, ...nm.inits]
        if (cflag && !all.includes(cflag)) return { out: `Error from server (BadRequest): container ${cflag} is not valid for pod ${p.name}`, err: true }
        const chosen: (string | undefined)[] = allC ? all : [cflag]
        for (const cn of chosen) {
          const r = richLogs(st, p, cn, prev, { L: cfgLookup(st) }, (name, image) => logText(st, p, { name, image }, ns, prev)); if (r.err) return { out: r.out, err: true }
          if (r.note && !notes.includes(r.note)) notes.push(r.note)
          let txt = r.out; if (tail !== undefined && Number.isFinite(tail)) txt = txt.split('\n').slice(-tail).join('\n')
          outs.push(prefix ? txt.split('\n').map(l => `[pod/${p.name}/${cn ?? nm.apps[0]}] ${l}`).join('\n') : txt)
        }
        continue
      }
      const cs = containersOf(st, p)
      if (cflag && !cs.some(c => c.name === cflag)) return { out: `Error from server (BadRequest): container ${cflag} is not valid for pod ${p.name}`, err: true }
      let chosen = allC ? cs : cflag ? cs.filter(c => c.name === cflag) : [cs[0]]
      if (!allC && !cflag && cs.length > 1) notes.push(`Defaulted container "${cs[0].name}" out of: ${cs.map(c => c.name).join(', ')}`)
      for (const c of chosen) {
        if ((p.status === 'CreateContainerConfigError' || p.status === 'ContainerCreating') && !prev) return { out: `Error from server (BadRequest): container "${c.name}" in pod "${p.name}" is waiting to start: ${p.status}`, err: true }
        if (p.status === 'ImagePullBackOff' && !prev) return { out: `Error from server (BadRequest): container "${c.name}" in pod "${p.name}" is waiting to start: trying and failing to pull image`, err: true }
        if (prev && p.restarts === 0) return { out: `Error from server (BadRequest): previous terminated container "${c.name}" in pod "${p.name}" not found`, err: true }
        let txt = logText(st, p, c, ns, prev)
        if (tail !== undefined && Number.isFinite(tail)) txt = txt.split('\n').slice(-tail).join('\n')
        outs.push(prefix ? txt.split('\n').map(l => `[pod/${p.name}/${c.name}] ${l}`).join('\n') : txt)
      }
    }
    return { out: [...notes, ...outs].join('\n') }
  }
  if (cmd === 'exec') {
    const i = rest.indexOf('--'); let ecn: string | undefined; const pre = (i < 0 ? rest : rest.slice(0, i)).filter((a, k, arr) => { if (a === '-c' || a === '--container') return false; if (k > 0 && (arr[k - 1] === '-c' || arr[k - 1] === '--container')) { ecn = a; return false } if (a.startsWith('--container=')) { ecn = a.slice(12); return false } return true })
    const pn = pre.find(a => !a.startsWith('-'))
    let p = st.pods.find(p => p.name === pn && p.ns === ns)
    if (!p && /^(deploy|deployment)\//.test(pn ?? '')) { const dn = pn!.split('/')[1]; if (!st.deploys.some(d => d.name === dn && d.ns === ns)) return { out: `Error from server (NotFound): deployments.apps "${dn}" not found`, err: true }; p = st.pods.find(x => x.ns === ns && rsOf(st, x)?.deploy === dn && isUp(x)) }
    if (!p) return { out: `Error from server (NotFound): pods "${pn ?? ''}" not found`, err: true }
    if (i < 0) return { out: 'error: you must specify at least one command for the container (nach `--`)', err: true }
    const c = rest.slice(i + 1).join(' ')
    if (p.spec?.rich && p.rich) { const r = richExec(st, p, ecn, rest.slice(i + 1), { L: cfgLookup(st) }); return { out: [r.note, r.out].filter(Boolean).join('\n'), err: r.err, trail: r.trail } }
    if (p.status === 'Completed' || p.status === 'Error') return { out: `error: cannot exec into a container in a completed pod; current phase is ${p.status === 'Completed' ? 'Succeeded' : 'Failed'}`, err: true }
    if (p.status === 'CreateContainerConfigError' || p.status === 'ContainerCreating') return { out: `error: unable to upgrade connection: container not found ("${p.spec?.cnames?.[0]?.name ?? baseName(p.image)}")`, err: true }
    if (p.env && p.spec) {
      const w = rest.slice(i + 1); const r = execIn(w, p.env, mountFiles(p.ns, p.spec.mounts, cfgLookup(st)))
      return { out: r.out.join('\n') + (r.exit !== 0 ? `${r.out.length ? '\n' : ''}command terminated with exit code ${r.exit}` : ''), err: r.exit !== 0, trail: r.out.length > 0 && w[0] === 'echo' }
    }
    if (/^\/?(bin\/)?(ba)?sh$/.test(c)) return { out: `root@${p.name}:/#  (interaktive Shell – im Simulator nur angedeutet; mit "exit" verlässt du sie)` }
    if (c === 'ls') return { out: 'bin  boot  dev  etc  home  lib  proc  root  run  sbin  tmp  usr  var' }
    return { out: `(Befehl "${c}" im Container ausgeführt)` }
  }
  return { out: `Befehl "${line}" wird in diesem Labor nicht unterstützt.`, err: true }
}

/** Simulierter HTTP-Client. Läuft „aus einem Pod im Namespace des Kontexts“ bzw. „von deinem Rechner“ für Node-IP:NodePort. */
function curl(st: SimState, a: string[]): Result {
  { const ki = knetCurl(st, a); if (ki) return ki }
  const url = a.find(x => /^https?:\/\//.test(x) || /^localhost/.test(x)) ?? a.find(x => !x.startsWith('-')) ?? ''
  const bm = /\/api\/v1\/namespaces\/([^/]+)\/pods\/([^/]+)\/binding\/?$/.exec(url)
  if (bm) {
    const method = (a[a.findIndex(x => x === '-X' || x === '--request') + 1] ?? 'GET').toUpperCase()
    if (method !== 'POST') return { out: 'Der Binding-Endpunkt akzeptiert nur POST (`--request POST`).', err: true }
    const data = a[a.findIndex(x => x === '--data' || x === '-d' || x === '--data-raw') + 1] ?? ''
    const file = data.startsWith('@') ? st.files[data.slice(1)] : undefined
    if (!file) return { out: 'curl: Im Labor liest --data die JSON-Datei: `--data @pod-bind.json`.', err: true }
    let target = ''; try { target = String(JSON.parse(file.text)?.target?.name ?? '') } catch { return { out: 'curl: (22) Die Datei enthält kein gültiges JSON – das Binding muss als JSON gesendet werden (YAML wird nicht akzeptiert).', err: true } }
    const r = bindPod(st, bm[2], target, bm[1])
    return r.err ? r : { out: '{ "kind": "Status", "apiVersion": "v1", "metadata": {}, "status": "Success", "code": 201 }' }
  }
  const m = /^(?:https?:\/\/)?([^/:]+)(?::(\d+))?/.exec(url)
  if (!m) return { out: 'curl: no URL specified', err: true }
  const host = m[1]; const port = m[2] ? Number(m[2]) : 80
  let svc: SSvc | undefined
  const node = st.nodes.find(n => n.ip === host)
  if (node) svc = st.svcs.find(s => s.nodePort === port)
  else {
    const parts = host.split('.')
    const [n, ns] = [parts[0], parts[1] ?? st.ctxNs]
    const okSuffix = parts.length <= 2 || (parts[2] === 'svc' && (parts.length === 3 || parts.slice(3).join('.') === 'cluster.local'))
    if (okSuffix) svc = st.svcs.find(s => s.name === n && s.ns === ns && s.port === port)
  }
  if (!svc) return { out: `curl: (6) Could not resolve host / (7) Failed to connect to ${host} port ${port}: Connection refused`, err: true }
  const eps = endpointsOf(st, svc)
  if (!eps.length) return { out: `curl: (7) Failed to connect – der Service ${svc.name} hat keine Endpoints (kein Pod passt zum Selektor oder keiner ist bereit)`, err: true }
  const p = eps[st.curlSeq++ % eps.length]
  st.curlOk.push(host)
  return { out: `Antwort von Pod ${p.name} (${p.ip}:${svc.targetPort})` }
}

// ---------- Zielprüfung ----------
export function checkGoal(st: SimState, g: LabGoal): boolean {
  switch (g.t) {
    case 'deploy': { const ns = g.ns ?? 'default'; const d = st.deploys.find(d => d.name === g.name && d.ns === ns); if (!d) return false
      const running = podsOfDeploy(st, d).length
      return (g.image === undefined || d.image === g.image) && (g.replicas === undefined || (d.replicas === g.replicas && running === g.replicas)) }
    case 'tok': case 'apiup': case 'flag': case 'can': case 'pki': return authGoal(st, g) ?? false
    case 'kc': case 'whoami': case 'tls': case 'csr': return kcGoal(st, g) ?? false
    case 'sa': case 'rbacobj': case 'satoken': return rbacGoal(st, g) ?? false
    case 'netpol': case 'net': case 'secctx': case 'regsecret': case 'nslabel': case 'podup': return wsecGoal(st, g) ?? false
    case 'nping': case 'nconn': case 'nres': case 'nfwd': case 'nns': case 'nroute': case 'nrule': case 'nif': case 'ncont': case 'nlisten': case 'ncontping': return netGoal(st, g) ?? false
    case 'hetcd': case 'hsvc': case 'hlease': case 'hlb': case 'hapi': case 'hvm': case 'hkube': case 'hkv': return haGoal(st, g) ?? false
    case 'kcni': case 'kdns': case 'kcore': case 'king': case 'kreq': case 'kmode': return knetGoal(st, g) ?? false
    case 'pv': case 'pvc': case 'sc': case 'dvol': case 'vfile': return volGoal(st, g) ?? false
    case 'node': case 'api': case 'nodePods': case 'file': case 'etcd': case 'pdb': return opsGoal(st, g) ?? false
    case 'noDeploy': return !st.deploys.some(d => d.name === g.name && d.ns === (g.ns ?? 'default'))
    case 'pods': return st.pods.filter(p => isUp(p) && p.ns === (g.ns ?? 'default') && p.labels[g.label[0]] === g.label[1]).length === g.n
    case 'noPod': return !st.pods.some(p => p.name === g.name)
    case 'deleted': return st.deletedPods >= g.n
    case 'peak': return (st.peak[g.deploy] ?? 0) >= g.n
    case 'orphans': return st.pods.filter(p => p.owner === null).length === g.n
    case 'rsCount': return st.rs.filter(r => r.deploy === g.deploy).length === g.n
    case 'ran': return st.history.some(h => new RegExp(g.re).test(h))
    case 'svc': { const s = st.svcs.find(s => s.name === g.name && s.ns === (g.ns ?? 'default')); return !!s && (!g.type || s.type === g.type) && (g.port === undefined || s.port === g.port) && (g.targetPort === undefined || s.targetPort === g.targetPort) && (g.nodePort === undefined || s.nodePort === g.nodePort) }
    case 'noSvc': return !st.svcs.some(s => s.name === g.name && s.ns === (g.ns ?? 'default'))
    case 'endpoints': { const s = st.svcs.find(s => s.name === g.svc && s.ns === (g.ns ?? 'default')); return !!s && endpointsOf(st, s).length === g.n }
    case 'ns': return st.namespaces.includes(g.name)
    case 'noNs': return !st.namespaces.includes(g.name)
    case 'ctx': return st.ctxNs === g.ns
    case 'podsIn': return st.pods.filter(p => p.ns === g.ns).length === g.n
    case 'quota': return st.quotas.some(q => q.ns === g.ns && q.pods === g.pods)
    case 'annotated': { const d = st.deploys.find(d => d.name === g.name && d.ns === (g.ns ?? 'default')); return !!d && (!!d.applied) === g.has }
    case 'podOn': return st.pods.some(p => (p.name === g.pod || p.name.startsWith(g.pod + '-')) && p.ns === (g.ns ?? 'default') && isUp(p) && p.node === g.node)
    case 'podPending': return st.pods.some(p => (p.name === g.pod || p.name.startsWith(g.pod + '-')) && p.ns === (g.ns ?? 'default') && !!p.pending)
    case 'spread': { const l = st.pods.filter(p => p.ns === (g.ns ?? 'default') && p.labels[g.label[0]] === g.label[1] && isUp(p)); return l.length >= g.n && l.every(p => g.nodes.includes(p.node)) }
    case 'podLabel': { const x = st.pods.find(p => p.name === g.pod && p.ns === (g.ns ?? 'default')); return !!x && (g.value === null ? x.labels[g.key] === undefined : x.labels[g.key] === g.value) }
    case 'dsOn': { const on = st.pods.filter(p => p.ds === g.ds && p.ns === (g.ns ?? 'default')).map(p => p.node).sort(); return JSON.stringify(on) === JSON.stringify([...g.nodes].sort()) }
    case 'schedBy': return st.pods.some(p => (p.name === g.pod || p.name.startsWith(g.pod + '-')) && p.ns === (g.ns ?? 'default') && isUp(p) && p.by === g.by)
    case 'manifest': { const n = st.nodes.find(n => n.name === g.node); return !!n && (g.file in n.manifests) === g.has }
    case 'podStatus': return st.pods.some(p => (p.name === g.pod || p.name.startsWith(g.pod + '-')) && p.ns === (g.ns ?? 'default') && (p.status ?? (p.pending ? 'Pending' : 'Running')) === g.status)
    case 'podRes': { const p = st.pods.find(p => (p.name === g.pod || p.name.startsWith(g.pod + '-')) && p.ns === (g.ns ?? 'default')); return !!p && (g.cpu === undefined || p.spec?.req?.cpu === g.cpu) && (g.mem === undefined || p.spec?.req?.mem === g.mem) }
    case 'rollout': { const d = st.deploys.find(d => d.name === g.deploy && d.ns === (g.ns ?? 'default')); if (!d) return false
      const cur = d.revs?.[d.revs.length - 1]; const c = deployCounts(st, d); const oldPods = st.pods.filter(p => p.ns === d.ns && rsOf(st, p)?.deploy === d.name && p.owner !== rsName(d)).length
      return (g.image === undefined || d.image === g.image) && (g.rev === undefined || cur?.n === g.rev) && (g.revs === undefined || (d.revs?.length ?? 0) === g.revs)
        && (g.done === undefined || (g.done === (c.up === d.replicas && c.updated === d.replicas && oldPods === 0))) && (g.strategy === undefined || (d.strategy?.type ?? 'RollingUpdate') === g.strategy) && (g.cause === undefined || (cur?.cause ?? '').includes(g.cause)) }
    case 'metrics': return metricsReady(st) === g.ready
    case 'cfg': { const k = g.kind === 'configmap' ? 'ConfigMap' : 'Secret'; const o = cfgOf(st, k, g.ns ?? 'default', g.name); const has = g.has !== false
      if (!has) return !o
      if (!o) return false
      if (g.key !== undefined && !(g.key in o.data)) return false
      if (g.value !== undefined) return (k === 'Secret' ? b64dec(o.data[g.key ?? ''] ?? '') : o.data[g.key ?? '']) === g.value
      return true }
    case 'podEnv': { const p = st.pods.find(p => (p.name === g.pod || p.name.startsWith(g.pod + '-')) && p.ns === (g.ns ?? 'default') && !!p.env); return !!p && g.key in p.env! && (g.value === undefined || p.env![g.key] === g.value) }
    case 'podReady': { const p = st.pods.find(p => (p.name === g.pod || p.name.startsWith(g.pod + '-')) && p.ns === (g.ns ?? 'default')); return !!p && (p.rdy ?? (isUp(p) ? '1/1' : '0/1')) === g.ready }
    case 'podRestarts': { const p = st.pods.find(p => (p.name === g.pod || p.name.startsWith(g.pod + '-')) && p.ns === (g.ns ?? 'default')); return !!p && (g.min === undefined || p.restarts >= g.min) && (g.max === undefined || p.restarts <= g.max) }
    case 'probe': { const p = st.pods.find(p => (p.name === g.pod || p.name.startsWith(g.pod + '-')) && p.ns === (g.ns ?? 'default') && !!p.spec); if (!p) return false; const all = [...(p.spec!.cs ?? []), ...(p.spec!.ics ?? [])].filter(c => !g.container || c.name === g.container); const key = g.kind === 'liveness' ? 'live' : g.kind === 'readiness' ? 'ready' : 'startup'; const has = all.some(c => { const pr = c[key]; return !!pr && (!g.path || pr.path === g.path) }); return has === (g.has ?? true) }
    case 'podCs': { const p = st.pods.find(p => (p.name === g.pod || p.name.startsWith(g.pod + '-')) && p.ns === (g.ns ?? 'default')); const n = p ? containerNames(p) : null; return !!p && !!n && (p.spec?.cs ? n.apps.length : p.spec?.cnames?.length ?? 1) === g.containers && (g.inits === undefined || n.inits.length === g.inits) }
    case 'podOut': { const p = st.pods.find(p => (p.name === g.pod || p.name.startsWith(g.pod + '-')) && p.ns === (g.ns ?? 'default')); if (p?.spec?.rich && p.rich) return new RegExp(g.re).test(richOut(st, p, g.container, { L: cfgLookup(st) })); return !!p && p.rtOut !== undefined && new RegExp(g.re).test(p.rtOut) }
    case 'podFile': { const p = st.pods.find(p => (p.name === g.pod || p.name.startsWith(g.pod + '-')) && p.ns === (g.ns ?? 'default') && !!p.spec); if (p?.spec?.rich && p.rich) { const v = richFile(st, p, g.container, g.path, { L: cfgLookup(st) }); return v !== undefined && (g.value === undefined || v.trim() === g.value) } if (!p || !p.env) return false; const v = mountFiles(p.ns, p.spec!.mounts, cfgLookup(st))[g.path]; return v !== undefined && (g.value === undefined || v === g.value) }
    case 'exists': return g.kind === 'priorityclass' ? st.priorityClasses.some(c => c.name === g.name) : g.kind === 'limitrange' ? st.limitRanges.some(l => l.name === g.name && l.ns === (g.ns ?? 'default')) : g.kind === 'resourcequota' ? st.quotas.some(q => q.name === g.name && q.ns === (g.ns ?? 'default')) : st.daemonsets.some(d => d.name === g.name && d.ns === (g.ns ?? 'default'))
    case 'noPodOn': return !st.pods.some(p => p.node === g.node && (!g.label || p.labels[g.label[0]] === g.label[1]))
    case 'nodeLabel': { const n = st.nodes.find(n => n.name === g.node); return !!n && (g.value === null ? n.labels[g.key] === undefined : n.labels[g.key] === g.value) }
    case 'nodeTaint': { const n = st.nodes.find(n => n.name === g.node); const has = !!n?.taints.some(t => t.key === g.key && (!g.effect || t.effect === g.effect)); return !!n && has === g.has }
    case 'curlOk': return st.curlOk.some(h => h.includes(g.host))
  }
}

/** Ersetzt `<pod:NAME>` in einer Musterlösung durch echte (deterministische) Pod-Namen des Simulators. */
export function expandSolution(seed: LabSeed, cmds: string[]): string[] {
  const st = newSim(seed)
  return cmds.map(c => {
    const out = c.replace(/<pod:([\w-]+)>/g, (_, d) => st.pods.find(p => rsOf(st, p)?.deploy === d)?.name ?? d).replace(/<bad:([\w-]+)>/g, (_, d) => st.pods.find(p => rsOf(st, p)?.deploy === d && (p.status || p.unready))?.name ?? d)
    run(st, out)
    return out
  })
}
