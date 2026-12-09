/** Reine Hilfsfunktionen für Rollouts (Strategie, Schritte), Fehlerbilder von Images und simulierte Metriken. */
import { parseCpu, parseMem, type YMap } from './sched'
import { asMap, str } from './sched'

export interface Strategy { type: 'RollingUpdate' | 'Recreate'; maxSurge: string; maxUnavailable: string }
export const DEFAULT_STRATEGY: Strategy = { type: 'RollingUpdate', maxSurge: '25%', maxUnavailable: '25%' }

/** Fehlerbild eines Images im Simulator: `pull` = Image existiert nicht, `crash` = Container startet und stürzt ab. */
export type Fault = 'pull' | 'crash' | null
export function imageFault(image: string, extra: string[] = []): Fault {
  if (extra.includes(image)) return image.includes('crash') ? 'crash' : 'pull'
  const tag = image.includes(':') ? image.split(':').pop()! : 'latest'
  if (/nonexist|doesnotexist|does-not-exist|broken|typo/.test(tag)) return 'pull'
  if (/crash/.test(tag)) return 'crash'
  return null
}

/** Wertet `maxSurge`/`maxUnavailable` wie der Deployment-Controller aus (Surge aufgerundet, Unavailable abgerundet). */
export function resolveStrategy(s: Strategy, replicas: number): { surge: number; unavail: number } {
  const val = (v: string, up: boolean) => v.endsWith('%') ? (up ? Math.ceil : Math.floor)(replicas * Number(v.slice(0, -1)) / 100) : Number(v)
  const surge = val(s.maxSurge, true); let unavail = val(s.maxUnavailable, false)
  if (surge === 0 && unavail === 0) unavail = 1
  return { surge, unavail }
}

export interface RolloutStep { rs: 'new' | 'old'; from: number; to: number }
/** Schrittfolge eines Rollouts. `newReady=false`: neue Pods werden nie bereit (Fehlerbild). */
export function planRollout(replicas: number, oldCount: number, s: Strategy, newReady: boolean): { steps: RolloutStep[]; newN: number; oldN: number } {
  const steps: RolloutStep[] = []
  if (s.type === 'Recreate') {
    if (oldCount > 0) steps.push({ rs: 'old', from: oldCount, to: 0 })
    steps.push({ rs: 'new', from: 0, to: replicas })
    return { steps, newN: replicas, oldN: 0 }
  }
  const { surge, unavail } = resolveStrategy(s, replicas)
  const maxTotal = replicas + surge, minAvail = replicas - unavail
  let n = 0, o = oldCount
  for (let i = 0; i < 60 && (n < replicas || o > 0); i++) {
    const up = Math.min(replicas - n, maxTotal - (n + o))
    if (up > 0) { steps.push({ rs: 'new', from: n, to: n + up }); n += up }
    const avail = (newReady ? n : 0) + o
    const down = Math.min(o, Math.max(0, avail - minAvail))
    if (down > 0) { steps.push({ rs: 'old', from: o, to: o - down }); o -= down }
    if (up <= 0 && down <= 0) break
  }
  return { steps, newN: n, oldN: o }
}

/** Gültigkeitsprüfung wie der API-Server; Rückgabe: Strategie oder Fehlertext. */
export function strategyOf(spec: YMap, name: string): Strategy | string {
  const st = asMap(spec.strategy); if (!Object.keys(st).length) return DEFAULT_STRATEGY
  const type = (str(st.type) ?? 'RollingUpdate') as Strategy['type']
  const inv = (m: string) => `The Deployment "${name}" is invalid: ${m}`
  if (type !== 'RollingUpdate' && type !== 'Recreate') return inv(`spec.strategy.type: Unsupported value: "${type}": supported values: "Recreate", "RollingUpdate"`)
  const ru = asMap(st.rollingUpdate)
  if (type === 'Recreate') return Object.keys(ru).length ? inv("spec.strategy.rollingUpdate: Forbidden: may not be specified when strategy `type` is 'Recreate'") : { type, maxSurge: '0', maxUnavailable: '0' }
  const ms = ru.maxSurge === undefined ? '25%' : String(ru.maxSurge), mu = ru.maxUnavailable === undefined ? '25%' : String(ru.maxUnavailable)
  for (const [k, v] of [['maxSurge', ms], ['maxUnavailable', mu]] as const) if (!/^\d+%?$/.test(v)) return inv(`spec.strategy.rollingUpdate.${k}: Invalid value: "${v}": a valid IntOrString must be an integer or a percentage (e.g. '5%')`)
  if (/^0%?$/.test(ms) && /^0%?$/.test(mu)) return inv('spec.strategy.rollingUpdate.maxUnavailable: Invalid value: intstr.IntOrString{Type:0, IntVal:0, StrVal:""}: may not be 0 when `maxSurge` is 0')
  return { type, maxSurge: ms, maxUnavailable: mu }
}

const hash = (s: string) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; return h }
export interface Usage { cpu: number; mem: number }
/** Simulierter Verbrauch eines Pods (Millicores / Bytes): Seed-Wert nach Namenspräfix, sonst deterministisch klein. */
export function podUsage(podName: string, seed: Record<string, { cpu: number; mem: string }> = {}): Usage {
  const k = Object.keys(seed).filter(k => podName === k || podName.startsWith(k + '-')).sort((a, b) => b.length - a.length)[0]
  if (k) return { cpu: seed[k].cpu, mem: parseMem(seed[k].mem) ?? 0 }
  const h = hash(podName); return { cpu: 2 + (h % 38), mem: (10 + ((h >> 8) % 70)) * 1024 * 1024 }
}
export const fmtM = (m: number) => `${Math.round(m)}m`
export const fmtMi = (b: number) => `${Math.round(b / 1024 / 1024)}Mi`
export { parseCpu }
