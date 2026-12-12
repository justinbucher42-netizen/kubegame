import type { Boss, Concept, Mission, Task, Zone } from '../core/types'
import { ZONES, SOURCE_PAGES } from './sourceMap'
import { z01Missions, z01Boss } from './z01'
import { z02Missions, z02Boss } from './z02'
import { z03Missions, z03Boss } from './z03'
import { z04Missions, z04Boss } from './z04'
import { z05Missions, z05Boss } from './z05'
import { z06Missions, z06Boss } from './z06'
import { z07Missions, z07Boss } from './z07'
import { z08Missions, z08Boss } from './z08'
import { z09Missions, z09Boss } from './z09'
import { z10Missions, z10Boss } from './z10'
import { z11Missions, z11Boss } from './z11'
import { z12Missions, z12Boss } from './z12'
import { z13Missions, z13Boss } from './z13'
import { z14Missions, z14Boss } from './z14'
import { z15Missions, z15Boss } from './z15'
import { z16Missions, z16Boss } from './z16'
import { z17Missions, z17Boss } from './z17'
import { z18Missions, z18Boss } from './z18'

/**
 * Neue Kapitel hinzufügen: Datei content/zNN/ anlegen (Missionen + Boss) und hier eintragen.
 * Alles Weitere (Karte, Freischaltung, SRS, Review, Skilltree) ist datengetrieben.
 */
export const MISSIONS: Mission[] = [...z01Missions, ...z02Missions, ...z03Missions, ...z04Missions, ...z05Missions, ...z06Missions, ...z07Missions, ...z08Missions, ...z09Missions, ...z10Missions, ...z11Missions, ...z12Missions, ...z13Missions, ...z14Missions, ...z15Missions, ...z16Missions, ...z17Missions, ...z18Missions]
export const BOSSES: Boss[] = [z01Boss, z02Boss, z03Boss, z04Boss, z05Boss, z06Boss, z07Boss, z08Boss, z09Boss, z10Boss, z11Boss, z12Boss, z13Boss, z14Boss, z15Boss, z16Boss, z17Boss, z18Boss]

export { ZONES, SOURCE_PAGES }
export const zoneById = (id: string): Zone => ZONES.find(z => z.id === id)!
export const missionById = (id: string) => MISSIONS.find(m => m.id === id)
export const bossByZone = (zoneId: string) => BOSSES.find(b => b.zoneId === zoneId)
export const missionsOfZone = (zoneId: string) => MISSIONS.filter(m => m.zoneId === zoneId).sort((a, b) => a.order - b.order)
export const sourcePagesOfZone = (zoneId: string) => SOURCE_PAGES.filter(p => p.zoneId === zoneId)
export const missionForSource = (sourceId: string) => MISSIONS.find(m => m.sourceId === sourceId || m.alsoSources?.includes(sourceId))

export const CONCEPTS: Concept[] = MISSIONS.flatMap(m => m.concepts)
export const conceptById = (id: string) => CONCEPTS.find(c => c.id === id)
export const missionOfConcept = (cid: string) => MISSIONS.find(m => m.concepts.some(c => c.id === cid))

function allTasks(): Task[] {
  return [
    ...MISSIONS.flatMap(m => [...m.challenges, ...m.quiz]),
    ...BOSSES.flatMap(b => b.stages.map(s => s.task)),
  ]
}
export const TASKS: Task[] = allTasks()
export const taskById = (id: string) => TASKS.find(t => t.id === id)
/** Aufgaben für Wiederholungen: keine mehrschrittigen Boss-Szenarien (flow/diagnose) */
export const REVIEW_TASKS: Task[] = TASKS.filter(t => !(t.bossOnly && (t.kind === 'flow' || t.kind === 'diagnose')))
export const tasksForConcept = (cid: string) => REVIEW_TASKS.filter(t => t.concepts.includes(cid))
export const isCrossTask = (t: Task) => new Set(t.concepts.map(c => missionOfConcept(c)?.zoneId)).size > 1 || new Set(t.concepts.map(c => missionOfConcept(c)?.id)).size > 1

export const TOTAL_PAGES = SOURCE_PAGES.length
