import type { GameState, Mission, Zone } from './types'
import { MISSIONS, ZONES, bossByZone, missionsOfZone, missionForSource, sourcePagesOfZone } from '../content'

export type MissionStatus = 'completed' | 'available' | 'locked'

export function zoneUnlocked(s: GameState, z: Zone): boolean {
  if (z.index === 1 || s.settings.skipUnlocked) return true
  const prev = ZONES[z.index - 2]
  return !!s.bosses[prev.id]
}

export function missionStatus(s: GameState, m: Mission): MissionStatus {
  if (s.missions[m.id]) return 'completed'
  const z = ZONES.find(z => z.id === m.zoneId)!
  if (!zoneUnlocked(s, z)) return 'locked'
  if (s.settings.skipUnlocked) return 'available'
  const list = missionsOfZone(m.zoneId)
  const idx = list.findIndex(x => x.id === m.id)
  if (idx === 0) return 'available'
  return s.missions[list[idx - 1].id] ? 'available' : 'locked'
}

export type BossStatus = 'defeated' | 'available' | 'locked' | 'sealed'
export function bossStatus(s: GameState, zoneId: string): BossStatus {
  if (s.bosses[zoneId]) return 'defeated'
  if (!bossByZone(zoneId)) return 'sealed'
  const ms = missionsOfZone(zoneId)
  const z = ZONES.find(z => z.id === zoneId)!
  if (!zoneUnlocked(s, z)) return 'locked'
  return s.settings.skipUnlocked || ms.every(m => s.missions[m.id]) ? 'available' : 'locked'
}

export interface ZoneProgress { total: number; authored: number; done: number; pct: number; sealed: boolean; bossDone: boolean }
export function zoneProgress(s: GameState, zoneId: string): ZoneProgress {
  const total = sourcePagesOfZone(zoneId).length
  const ms = missionsOfZone(zoneId)
  const done = ms.filter(m => s.missions[m.id]).length
  const bossDone = !!s.bosses[zoneId]
  const authored = ms.length
  const units = Math.max(total, authored) + 1
  return { total, authored, done, pct: (done + (bossDone ? 1 : 0)) / units, sealed: authored === 0, bossDone }
}

/** Nächste sinnvolle Aktion für den Spieler (Grundregel 1: immer wissen, was als Nächstes zu tun ist). */
export function nextMission(s: GameState): Mission | undefined {
  if (s.settings.skipUnlocked) {
    // Freigeschaltet: dort weitermachen, wo zuletzt gespielt wurde (höchster Sektor mit Fortschritt)
    const last = ZONES.map((z, i) => ({ z, i })).filter(({ z }) => s.bosses[z.id] || missionsOfZone(z.id).some(m => s.missions[m.id])).pop()
    const from = last ? (last.z && s.bosses[last.z.id] ? last.i + 1 : last.i) : 0
    for (const z of ZONES.slice(from)) for (const m of missionsOfZone(z.id)) if (!s.missions[m.id]) return m
    return undefined
  }
  for (const z of ZONES) {
    if (!zoneUnlocked(s, z)) break
    for (const m of missionsOfZone(z.id)) if (!s.missions[m.id]) return m
  }
  return undefined
}
export function nextBossZone(s: GameState): string | undefined {
  return ZONES.find(z => bossStatus(s, z.id) === 'available')?.id
}
export const sealedPages = (zoneId: string) => sourcePagesOfZone(zoneId).filter(p => !missionForSource(p.id))
export const AUTHORED = MISSIONS.length
