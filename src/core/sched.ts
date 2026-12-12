/**
 * Scheduling-Kern des Simulators: Mini-YAML-Parser, Filter- und Score-Phase (nodeName, Taints/Tolerations,
 * nodeSelector, Node Affinity). Reine Funktionen ohne Zustand – vom kubesim und von der Scheduler-Visualisierung genutzt.
 */
export type Y = string | number | boolean | null | Y[] | { [k: string]: Y }
export type YMap = { [k: string]: Y }

function scalar(s: string): Y {
  const t = s.trim()
  if (t === '' || t === '~' || t === 'null') return null
  if (t === 'true') return true
  if (t === 'false') return false
  if ((t.startsWith('"') && t.endsWith('"') && t.length >= 2) || (t.startsWith("'") && t.endsWith("'") && t.length >= 2)) return t.slice(1, -1).replace(/\u0001/g, '\n').replace(/\u0002/g, '"').replace(/\u0003/g, "'").replace(/\u0004/g, '#')
  if (t === '[]') return []
  if (t === '{}') return {}
  if (t.startsWith('[') && t.endsWith(']')) return t.slice(1, -1).split(',').map(x => scalar(x)).filter(x => x !== null)
  if (/^-?\d+$/.test(t)) return Number(t)
  return t
}
function stripComment(s: string): string {
  let q = ''
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (q) { if (c === q) q = '' } else if (c === '"' || c === "'") q = c
    else if (c === '#' && (i === 0 || s[i - 1] === ' ')) return s.slice(0, i).trimEnd()
  }
  return s
}

/** Block-Skalare (`key: |`, `|-`, `>`) werden zu einem einzeiligen String gefaltet (Zeilenumbruch = \u0001, Anführungszeichen/# maskiert, siehe scalar). */
function foldBlocks(text: string): string {
  const raw = text.replace(/\t/g, '  ').split('\n'); const out: string[] = []
  for (let k = 0; k < raw.length; k++) {
    const m = /^(\s*(?:- )?[^\s#'"][^:]*?:)\s*[|>]([+-]?)\s*$/.exec(raw[k])
    if (!m) { out.push(raw[k]); continue }
    const ind = raw[k].length - raw[k].trimStart().length
    const body: string[] = []; let j = k + 1
    while (j < raw.length && (raw[j].trim() === '' || raw[j].length - raw[j].trimStart().length > ind)) { body.push(raw[j]); j++ }
    while (body.length && body[body.length - 1].trim() === '') body.pop()
    if (!body.length) { out.push(raw[k]); continue }
    const min = Math.min(...body.filter(l => l.trim()).map(l => l.length - l.trimStart().length))
    const txt = body.map(l => l.slice(Math.min(min, l.length))).join('\u0001') + (m[2] === '-' ? '' : '\u0001')
    out.push(`${m[1]} "${txt.replace(/"/g, '\u0002').replace(/'/g, '\u0003').replace(/#/g, '\u0004')}"`); k = j - 1
  }
  return out.join('\n')
}
/** Kleine YAML-Teilmenge: Maps, Listen, Skalare, Inline-Listen. Wirft bei grob ungültiger Einrückung. */
export function parseYaml(text: string): Y {
  const lines = foldBlocks(text).replace(/\t/g, '  ').split('\n').map(l => stripComment(l)).filter(l => l.trim() !== '')
    .map(l => ({ indent: l.length - l.trimStart().length, text: l.trim() }))
  let i = 0
  const isDash = (t: string) => t === '-' || t.startsWith('- ')
  function block(indent: number): Y { return isDash(lines[i].text) ? list(indent) : map(indent) }
  function map(indent: number): YMap {
    const o: YMap = {}
    while (i < lines.length && lines[i].indent === indent && !isDash(lines[i].text)) {
      const m = /^("[^"]*"|'[^']*'|[^:]+?):(?:\s+(.*))?$/.exec(lines[i].text)
      if (!m) throw new Error('Ungültige YAML-Zeile: ' + lines[i].text)
      const key = m[1].replace(/^["']|["']$/g, ''); const rest = (m[2] ?? '').trim(); i++
      if (rest === '' || rest === '|' || rest === '>') {
        if (i < lines.length && (lines[i].indent > indent || (lines[i].indent === indent && isDash(lines[i].text)))) o[key] = block(lines[i].indent)
        else o[key] = null
      } else o[key] = scalar(rest)
    }
    if (i < lines.length && lines[i].indent > indent) throw new Error('Einrückungsfehler bei: ' + lines[i].text)
    return o
  }
  function list(indent: number): Y[] {
    const a: Y[] = []
    while (i < lines.length && lines[i].indent === indent && isDash(lines[i].text)) {
      const content = lines[i].text.slice(1).trimStart()
      if (!content) { i++; a.push(block(lines[i].indent)); continue }
      const col = indent + (lines[i].text.length - content.length)
      if (/^("[^"]*"|'[^']*'|[^:\s][^:]*?):(\s|$)/.test(content) && !content.startsWith('[')) { lines[i] = { indent: col, text: content }; a.push(map(col)) }
      else { a.push(scalar(content)); i++ }
    }
    return a
  }
  if (!lines.length) return {}
  return block(lines[0].indent)
}
export const asMap = (y: Y | undefined): YMap => (y && typeof y === 'object' && !Array.isArray(y) ? y : {})
export const asList = (y: Y | undefined): Y[] => (Array.isArray(y) ? y : [])
export const str = (y: Y | undefined): string | undefined => (y === undefined || y === null || typeof y === 'object' ? undefined : String(y))

// ---------- Datenmodell ----------
export interface Taint { key: string; value?: string; effect: 'NoSchedule' | 'PreferNoSchedule' | 'NoExecute' }
export interface Toleration { key?: string; operator?: 'Equal' | 'Exists'; value?: string; effect?: string }
export interface Expr { key: string; op: 'In' | 'NotIn' | 'Exists' | 'DoesNotExist' | 'Gt' | 'Lt'; values: string[] }
/** CPU in Millicores, Speicher in Bytes */
export interface Res { cpu: number; mem: number }
/** Umgebungsvariable eines Containers: fester Wert oder Verweis auf ConfigMap/Secret (`valueFrom`) */
export interface EnvSpec { name: string; value?: string; ref?: { kind: 'configMap' | 'secret'; name: string; key: string; optional?: boolean } }
export interface EnvFromSpec { kind: 'configMap' | 'secret'; name: string; prefix?: string; optional?: boolean }
/** Volume mit ConfigMap/Secret, eingehängt in den ersten Container */
export interface MountSpec { vol: string; path: string; kind: 'configMap' | 'secret'; src: string; optional?: boolean; subPath?: string; items?: { key: string; path: string }[] }
/** Probe (liveness/readiness/startup) eines Containers; Zeiten in Sekunden mit den Kubernetes-Standardwerten */
export interface ProbeSpec { kind: 'exec' | 'httpGet' | 'tcpSocket'; command?: string[]; path?: string; port?: string; delay: number; period: number; timeout: number; failure: number; success: number }
export interface PMount { vol: string; path: string; readOnly?: boolean }
/** Vollständige Beschreibung eines Containers (für Multi-Container-Pods, initContainers und Probes) */
export interface CSpec { name: string; image: string; command?: string[]; args?: string[]; env: EnvSpec[]; envFrom: EnvFromSpec[]; cfg: MountSpec[]; mounts: PMount[]
  ports: { name?: string; port: number }[]; live?: ProbeSpec; ready?: ProbeSpec; startup?: ProbeSpec
  /** initContainer mit `restartPolicy: Always` (natives Sidecar) */ sidecar?: boolean }
export interface PodSpec {
  /** Ursprüngliches Pod-Spec (YAML) – für securityContext, imagePullSecrets, Ports (Sektor 14) */
  raw?: Record<string, unknown>
  nodeName?: string
  /** Pod nutzt die Container-Laufzeit mit Zeitverlauf (mehrere Container, initContainers oder Probes) */
  rich?: boolean; cs?: CSpec[]; ics?: CSpec[]; vols?: string[]; /** Pod nutzt ein emptyDir-Volume (drain verlangt --delete-emptydir-data) */ emptyDir?: boolean
  /** env/envFrom/Mounts des ersten Containers sowie restartPolicy des Pods */
  env?: EnvSpec[]; envFrom?: EnvFromSpec[]; mounts?: MountSpec[]; restartPolicy?: string
  /** Summe der Requests aller Container (fehlen Requests, aber Limits sind gesetzt, gelten die Limits als Requests – wie im API-Server) */
  req?: Res
  lim?: { cpu?: number; mem?: number }
  /** Container mit gesetzten Requests/Limits (für QoS) */
  containers?: number
  priorityClassName?: string
  schedulerName?: string
  /** Befehl des ersten Containers (für selbst betriebene Scheduler) */
  command?: string[]
  /** Argumente des ersten Containers (z. B. metrics-server-Flags) */
  args?: string[]
  /** Namen und Images aller Container (für `kubectl logs -c`) */
  cnames?: { name: string; image: string }[]
  nodeSelector?: Record<string, string>
  tolerations?: Toleration[]
  /** requiredDuringScheduling…: Terme sind ODER-verknüpft, Ausdrücke innerhalb eines Terms UND-verknüpft */
  required?: Expr[][]
  preferred?: { weight: number; exprs: Expr[] }[]
}
export interface NodeInfo { name: string; labels: Record<string, string>; taints: Taint[]; unschedulable?: boolean; podCount: number; alloc?: Res; used?: Res }

/** CPU: `500m`, `0.5`, `2` → Millicores */
export function parseCpu(v: string | undefined): number | undefined {
  if (v === undefined) return undefined
  const m = /^(\d+(?:\.\d+)?)(m?)$/.exec(v.trim()); if (!m) return undefined
  return Math.round(Number(m[1]) * (m[2] ? 1 : 1000))
}
const MEM_UNITS: Record<string, number> = { '': 1, k: 1e3, K: 1e3, M: 1e6, G: 1e9, T: 1e12, Ki: 1024, Mi: 1024 ** 2, Gi: 1024 ** 3, Ti: 1024 ** 4 }
/** Speicher: `128Mi`, `1G`, `4Gi`, `1000000` → Bytes */
export function parseMem(v: string | undefined): number | undefined {
  if (v === undefined) return undefined
  const m = /^(\d+(?:\.\d+)?)(Ki|Mi|Gi|Ti|k|K|M|G|T)?$/.exec(v.trim()); if (!m) return undefined
  return Math.round(Number(m[1]) * MEM_UNITS[m[2] ?? ''])
}
export const fmtCpu = (m: number) => (m % 1000 === 0 ? String(m / 1000) : `${m}m`)
export function fmtMem(b: number) {
  for (const [u, f] of [['Gi', 1024 ** 3], ['Mi', 1024 ** 2], ['Ki', 1024]] as const) if (b >= f && b % f === 0) return `${b / f}${u}`
  return String(b)
}

const EFFECTS = ['NoSchedule', 'PreferNoSchedule', 'NoExecute']
export function parseTaint(s: string): Taint | null {
  const m = /^([^=:]+)(?:=([^:]*))?:(NoSchedule|PreferNoSchedule|NoExecute)$/.exec(s)
  return m ? { key: m[1], value: m[2], effect: m[3] as Taint['effect'] } : null
}
export const taintStr = (t: Taint) => `${t.key}${t.value !== undefined && t.value !== '' ? '=' + t.value : ''}:${t.effect}`
export const isEffect = (e: string) => EFFECTS.includes(e)

function exprOf(y: Y): Expr {
  const m = asMap(y)
  return { key: str(m.key) ?? '', op: (str(m.operator) ?? 'In') as Expr['op'], values: asList(m.values).map(v => String(v)) }
}
function probeOf(y: YMap): ProbeSpec | undefined {
  if (!Object.keys(y).length) return undefined
  const n = (k: string, d: number) => { const v = y[k]; return typeof v === 'number' ? v : d }
  const base = { delay: n('initialDelaySeconds', 0), period: n('periodSeconds', 10), timeout: n('timeoutSeconds', 1), failure: n('failureThreshold', 3), success: n('successThreshold', 1) }
  const ex = asMap(y.exec), hg = asMap(y.httpGet), tc = asMap(y.tcpSocket)
  if (Object.keys(ex).length) return { kind: 'exec', command: asList(ex.command).map(x => String(x)), ...base }
  if (Object.keys(hg).length) return { kind: 'httpGet', path: str(hg.path) ?? '/', port: str(hg.port) ?? '80', ...base }
  if (Object.keys(tc).length) return { kind: 'tcpSocket', port: str(tc.port) ?? '80', ...base }
  return undefined
}
/** Container-Beschreibung aus YAML; `vols` sind die `volumes` des Pods */
export function cspecOf(c: YMap, vols: YMap[]): CSpec {
  const env = asList(c.env).map((e): EnvSpec => {
    const m = asMap(e); const name = str(m.name) ?? ''; const vf = asMap(m.valueFrom); const cm = asMap(vf.configMapKeyRef); const sk = asMap(vf.secretKeyRef)
    if (Object.keys(cm).length) return { name, ref: { kind: 'configMap', name: str(cm.name) ?? '', key: str(cm.key) ?? '', optional: cm.optional === true } }
    if (Object.keys(sk).length) return { name, ref: { kind: 'secret', name: str(sk.name) ?? '', key: str(sk.key) ?? '', optional: sk.optional === true } }
    return { name, value: str(m.value) ?? '' }
  })
  const envFrom = asList(c.envFrom).map((e): EnvFromSpec => { const m = asMap(e); const cm = asMap(m.configMapRef); const k = asMap(m.secretRef); const isCm = Object.keys(cm).length > 0; const r = isCm ? cm : k
    return { kind: isCm ? 'configMap' : 'secret', name: str(r.name) ?? '', prefix: str(m.prefix), optional: r.optional === true } })
  const cfg: MountSpec[] = []; const mounts: PMount[] = []
  for (const vm of asList(c.volumeMounts).map(v => asMap(v))) {
    const v = vols.find(x => str(x.name) === str(vm.name)); if (!v) continue
    const path = (str(vm.mountPath) ?? '').replace(/\/$/, '')
    const cm = asMap(v.configMap), k = asMap(v.secret); const isCm = Object.keys(cm).length > 0; const r = isCm ? cm : k
    if (Object.keys(r).length) cfg.push({ vol: str(v.name) ?? '', path, kind: isCm ? 'configMap' : 'secret', src: str(isCm ? cm.name : k.secretName) ?? '', optional: r.optional === true, subPath: str(vm.subPath) })
    else mounts.push({ vol: str(v.name) ?? '', path, readOnly: vm.readOnly === true })
  }
  const ports = asList(c.ports).map(p => { const m = asMap(p); return { name: str(m.name), port: Number(m.containerPort) } }).filter(p => Number.isFinite(p.port))
  return { name: str(c.name) ?? '', image: str(c.image) ?? '', command: asList(c.command).map(x => String(x)), args: asList(c.args).map(x => String(x)), env, envFrom, cfg, mounts, ports,
    live: probeOf(asMap(c.livenessProbe)), ready: probeOf(asMap(c.readinessProbe)), startup: probeOf(asMap(c.startupProbe)), sidecar: str(c.restartPolicy) === 'Always' || undefined }
}
/** Extrahiert die scheduling-relevanten Felder aus einer Pod-Spezifikation (`spec` eines Pods bzw. `spec.template.spec`). */
export function specFromYaml(spec: YMap): PodSpec {
  const out: PodSpec = {}
  { const raw = JSON.parse(JSON.stringify(spec)) as Record<string, unknown>; for (const k of ['containers', 'initContainers']) if (Array.isArray(raw[k])) raw[k] = (raw[k] as Record<string, unknown>[]).map(c => { const { image: _i, ...r } = c; void _i; return r }); out.raw = raw }  // ohne Images: Image-Updates sind keine Spec-Änderung
  const nn = str(spec.nodeName); if (nn) out.nodeName = nn
  const sn = str(spec.schedulerName); if (sn) out.schedulerName = sn
  const pc = str(spec.priorityClassName); if (pc) out.priorityClassName = pc
  const cs = asList(spec.containers).map(c => asMap(c))
  if (cs[0]) { const cmd = asList(cs[0].command).map(x => String(x)); if (cmd.length) out.command = cmd; const ar = asList(cs[0].args).map(x => String(x)); if (ar.length) out.args = ar }
  if (cs[0]) {
    const env = asList(cs[0].env).map((e): EnvSpec => {
      const m = asMap(e); const name = str(m.name) ?? ''; const vf = asMap(m.valueFrom); const cm = asMap(vf.configMapKeyRef); const sk = asMap(vf.secretKeyRef)
      if (Object.keys(cm).length) return { name, ref: { kind: 'configMap', name: str(cm.name) ?? '', key: str(cm.key) ?? '', optional: cm.optional === true } }
      if (Object.keys(sk).length) return { name, ref: { kind: 'secret', name: str(sk.name) ?? '', key: str(sk.key) ?? '', optional: sk.optional === true } }
      return { name, value: str(m.value) ?? '' }
    })
    if (env.length) out.env = env
    const ef = asList(cs[0].envFrom).map((e): EnvFromSpec => { const m = asMap(e); const c = asMap(m.configMapRef); const k = asMap(m.secretRef); const isCm = Object.keys(c).length > 0; const r = isCm ? c : k
      return { kind: isCm ? 'configMap' : 'secret', name: str(r.name) ?? '', prefix: str(m.prefix), optional: r.optional === true } })
    if (ef.length) out.envFrom = ef
    const vols = asList(spec.volumes).map(v => asMap(v))
    const mounts: MountSpec[] = []
    for (const vm of asList(cs[0].volumeMounts).map(v => asMap(v))) {
      const v = vols.find(x => str(x.name) === str(vm.name)); if (!v) continue
      const c = asMap(v.configMap), k = asMap(v.secret); const isCm = Object.keys(c).length > 0; const r = isCm ? c : k
      if (!Object.keys(r).length) continue
      mounts.push({ vol: str(v.name) ?? '', path: (str(vm.mountPath) ?? '').replace(/\/$/, ''), kind: isCm ? 'configMap' : 'secret', src: str(isCm ? c.name : k.secretName) ?? '', optional: r.optional === true, subPath: str(vm.subPath), items: asList(r.items).map(i => ({ key: str(asMap(i).key) ?? '', path: str(asMap(i).path) ?? '' })) })
    }
    if (mounts.length) out.mounts = mounts
  }
  if (asList(spec.volumes).some(v => 'emptyDir' in asMap(v))) out.emptyDir = true
  const rp = str(spec.restartPolicy); if (rp) out.restartPolicy = rp
  {
    const vl = asList(spec.volumes).map(v => asMap(v)); const ic = asList(spec.initContainers).map(c => asMap(c))
    const anyProbe = [...cs, ...ic].some(c => c.livenessProbe || c.readinessProbe || c.startupProbe)
    if (cs.length > 1 || ic.length || anyProbe) out.rich = true
    if (cs.length) { out.cs = cs.map(c => cspecOf(c, vl)); out.ics = ic.map(c => cspecOf(c, vl)); out.vols = vl.map(v => str(v.name) ?? '') }
  }
  if (cs.length) out.cnames = cs.map(c => ({ name: str(c.name) ?? '', image: str(c.image) ?? '' }))
  let rc = 0, rm = 0, lc: number | undefined, lm: number | undefined, withRes = 0
  for (const c of cs) {
    const r = asMap(asMap(c.resources).requests), l = asMap(asMap(c.resources).limits)
    const rq = { cpu: parseCpu(str(r.cpu)), mem: parseMem(str(r.memory)) }, lq = { cpu: parseCpu(str(l.cpu)), mem: parseMem(str(l.memory)) }
    if (rq.cpu !== undefined || rq.mem !== undefined || lq.cpu !== undefined || lq.mem !== undefined) withRes++
    rc += rq.cpu ?? lq.cpu ?? 0; rm += rq.mem ?? lq.mem ?? 0
    if (lq.cpu !== undefined) lc = (lc ?? 0) + lq.cpu
    if (lq.mem !== undefined) lm = (lm ?? 0) + lq.mem
  }
  if (rc || rm) out.req = { cpu: rc, mem: rm }
  if (lc !== undefined || lm !== undefined) out.lim = { cpu: lc, mem: lm }
  if (withRes) out.containers = withRes
  const ns = asMap(spec.nodeSelector); if (Object.keys(ns).length) out.nodeSelector = Object.fromEntries(Object.entries(ns).map(([k, v]) => [k, String(v)]))
  const tol = asList(spec.tolerations).map(t => { const m = asMap(t); return { key: str(m.key), operator: (str(m.operator) as Toleration['operator']) ?? 'Equal', value: str(m.value), effect: str(m.effect) } as Toleration })
  if (tol.length) out.tolerations = tol
  const na = asMap(asMap(spec.affinity).nodeAffinity)
  const req = asMap(na.requiredDuringSchedulingIgnoredDuringExecution)
  const terms = asList(req.nodeSelectorTerms).map(t => asList(asMap(t).matchExpressions).map(exprOf))
  if (terms.length) out.required = terms
  const pref = asList(na.preferredDuringSchedulingIgnoredDuringExecution).map(p => { const m = asMap(p); return { weight: Number(m.weight ?? 1), exprs: asList(asMap(m.preference).matchExpressions).map(exprOf) } })
  if (pref.length) out.preferred = pref
  return out
}

export function exprMatches(e: Expr, labels: Record<string, string>): boolean {
  const v = labels[e.key]
  switch (e.op) {
    case 'In': return v !== undefined && e.values.includes(v)
    case 'NotIn': return v === undefined || !e.values.includes(v)
    case 'Exists': return v !== undefined
    case 'DoesNotExist': return v === undefined
    case 'Gt': return v !== undefined && !isNaN(Number(v)) && Number(v) > Number(e.values[0])
    case 'Lt': return v !== undefined && !isNaN(Number(v)) && Number(v) < Number(e.values[0])
  }
}
export function tolerates(tols: Toleration[] | undefined, t: Taint): boolean {
  return (tols ?? []).some(x => {
    if (x.effect && x.effect !== t.effect) return false
    if (!x.key) return x.operator === 'Exists'                       // leerer Schlüssel + Exists = toleriert alles
    if (x.key !== t.key) return false
    return x.operator === 'Exists' || (x.value ?? '') === (t.value ?? '')
  })
}

export type Reason = 'unschedulable' | 'nodeName' | 'taint' | 'affinity' | 'resources'
export interface NodeVerdict { node: string; ok: boolean; reason?: Reason; detail?: string; score: number; scoreNotes: string[] }

/** Filter- und Score-Phase des Schedulers für einen Pod über alle Nodes. */
export function evaluate(spec: PodSpec | undefined, nodes: NodeInfo[]): NodeVerdict[] {
  const s = spec ?? {}
  return nodes.map(n => {
    const v: NodeVerdict = { node: n.name, ok: true, score: 0, scoreNotes: [] }
    if (n.unschedulable) return { ...v, ok: false, reason: 'unschedulable', detail: 'node(s) were unschedulable' }
    if (s.nodeName && s.nodeName !== n.name) return { ...v, ok: false, reason: 'nodeName', detail: "node(s) didn't match the requested node name" }
    const bad = n.taints.find(t => t.effect !== 'PreferNoSchedule' && !tolerates(s.tolerations, t))
    if (bad) return { ...v, ok: false, reason: 'taint', detail: `node(s) had untolerated taint {${bad.key}: ${bad.value ?? ''}}` }
    const selOk = Object.entries(s.nodeSelector ?? {}).every(([k, val]) => n.labels[k] === val)
    const reqOk = !s.required || s.required.some(term => term.every(e => exprMatches(e, n.labels)))
    if (!selOk || !reqOk) return { ...v, ok: false, reason: 'affinity', detail: "node(s) didn't match Pod's node affinity/selector" }
    if (s.req && n.alloc) {
      const u = n.used ?? { cpu: 0, mem: 0 }
      if (s.req.cpu > n.alloc.cpu - u.cpu) return { ...v, ok: false, reason: 'resources', detail: 'Insufficient cpu' }
      if (s.req.mem > n.alloc.mem - u.mem) return { ...v, ok: false, reason: 'resources', detail: 'Insufficient memory' }
    }
    v.score = 100 - n.podCount * 10; v.scoreNotes.push(`weniger belegt: ${100 - n.podCount * 10}`)
    for (const p of s.preferred ?? []) if (p.exprs.every(e => exprMatches(e, n.labels))) { v.score += p.weight; v.scoreNotes.push(`bevorzugte Affinity +${p.weight}`) }
    for (const t of n.taints) if (t.effect === 'PreferNoSchedule' && !tolerates(s.tolerations, t)) { v.score -= 50; v.scoreNotes.push('PreferNoSchedule −50') }
    return v
  })
}
/** Wählt den besten Node; `null` = unschedulbar (Pending). nodeName umgeht den Scheduler (nur Node-Existenz). */
export function pick(spec: PodSpec | undefined, nodes: NodeInfo[]): { node: string | null; verdicts: NodeVerdict[] } {
  const verdicts = evaluate(spec, nodes)
  const ok = verdicts.filter(v => v.ok).sort((a, b) => b.score - a.score)
  return { node: ok[0]?.node ?? null, verdicts }
}
/** Meldung wie im Pod-Event „FailedScheduling“ */
export function failMessage(verdicts: NodeVerdict[]): string {
  const counts = new Map<string, number>()
  for (const v of verdicts) if (!v.ok && v.detail) counts.set(v.detail, (counts.get(v.detail) ?? 0) + 1)
  return `0/${verdicts.length} nodes are available: ${[...counts].map(([d, n]) => (d.startsWith('Insufficient') ? `${n} ${d}` : `${n} ${d}`)).join(', ')}.`
}
