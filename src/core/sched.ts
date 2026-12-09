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
  if ((t.startsWith('"') && t.endsWith('"') && t.length >= 2) || (t.startsWith("'") && t.endsWith("'") && t.length >= 2)) return t.slice(1, -1)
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

/** Kleine YAML-Teilmenge: Maps, Listen, Skalare, Inline-Listen. Wirft bei grob ungültiger Einrückung. */
export function parseYaml(text: string): Y {
  const lines = text.replace(/\t/g, '  ').split('\n').map(l => stripComment(l)).filter(l => l.trim() !== '')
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
export interface PodSpec {
  nodeName?: string
  nodeSelector?: Record<string, string>
  tolerations?: Toleration[]
  /** requiredDuringScheduling…: Terme sind ODER-verknüpft, Ausdrücke innerhalb eines Terms UND-verknüpft */
  required?: Expr[][]
  preferred?: { weight: number; exprs: Expr[] }[]
}
export interface NodeInfo { name: string; labels: Record<string, string>; taints: Taint[]; unschedulable?: boolean; podCount: number }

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
/** Extrahiert die scheduling-relevanten Felder aus einer Pod-Spezifikation (`spec` eines Pods bzw. `spec.template.spec`). */
export function specFromYaml(spec: YMap): PodSpec {
  const out: PodSpec = {}
  const nn = str(spec.nodeName); if (nn) out.nodeName = nn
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

export type Reason = 'unschedulable' | 'nodeName' | 'taint' | 'affinity'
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
  return `0/${verdicts.length} nodes are available: ${[...counts].map(([d, n]) => `${n} ${d}`).join(', ')}.`
}
