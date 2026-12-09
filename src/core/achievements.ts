import type { GameState, KState } from './types'
import { CONCEPTS, ZONES, BOSSES, MISSIONS } from '../content'
import { knowledgeState, STATE_RANK } from './srs'
import { levelFromXp } from './progression'

export function conceptCounts(s: GameState) {
  const c: Record<KState, number> = { new: 0, learned: 0, reviewing: 0, secure: 0, mastered: 0 }
  for (const k of CONCEPTS) c[knowledgeState(s.cards[k.id])]++
  return c
}
export const atLeast = (s: GameState, min: KState) =>
  CONCEPTS.filter(k => STATE_RANK[knowledgeState(s.cards[k.id])] >= STATE_RANK[min]).length

const boss = (s: GameState, ...ids: string[]) => ids.every(id => !!s.bosses[id])

export interface Achievement { id: string; name: string; desc: string; icon: string; check: (s: GameState) => boolean }
export const ACHIEVEMENTS: Achievement[] = [
  { id: 'first-mission', name: 'Erster Kontakt', desc: 'Schließe deine erste Mission ab.', icon: 'flag', check: s => Object.keys(s.missions).length >= 1 },
  { id: 'five-missions', name: 'Im Flow', desc: 'Schließe 5 Missionen ab.', icon: 'zap', check: s => Object.keys(s.missions).length >= 5 },
  { id: 'perfect', name: 'Fehlerfrei', desc: 'Schließe eine Mission ohne Fehlversuch ab.', icon: 'sparkles', check: s => Object.values(s.missions).some(m => m.perfect) },
  { id: 'first-boss', name: 'Bossbezwinger', desc: 'Besiege deinen ersten Boss.', icon: 'skull', check: s => Object.keys(s.bosses).length >= 1 },
  { id: 'boss-3stars', name: 'Makellose Diagnose', desc: 'Besiege einen Boss mit drei Sternen.', icon: 'star', check: s => Object.values(s.bosses).some(b => b.bestStars >= 3) },
  { id: 'first-review', name: 'Gedächtnistraining', desc: 'Beantworte deine erste Wiederholungsfrage.', icon: 'repeat', check: s => s.reviews.answered >= 1 },
  { id: 'reviews-50', name: 'Beharrlich', desc: 'Beantworte 50 Wiederholungsfragen.', icon: 'repeat-2', check: s => s.reviews.answered >= 50 },
  { id: 'streak-3', name: 'Dranbleiber', desc: '3 Tage in Folge gelernt.', icon: 'flame', check: s => s.streak.days >= 3 },
  { id: 'streak-7', name: 'Wochenroutine', desc: '7 Tage in Folge gelernt.', icon: 'calendar-check', check: s => s.streak.days >= 7 },
  { id: 'secure-1', name: 'Wissen festigt sich', desc: 'Bringe ein Konzept auf „Sicher“ – das gelingt nur durch Wiederholung.', icon: 'shield-check', check: s => atLeast(s, 'secure') >= 1 },
  { id: 'master-1', name: 'Langzeitgedächtnis', desc: 'Bringe ein Konzept auf „Langfristig beherrscht“.', icon: 'brain', check: s => atLeast(s, 'mastered') >= 1 },
  { id: 'mistakes-5', name: 'Aus Fehlern lernen', desc: 'Löse 5 Fehler, die du zuvor gemacht hattest, in Wiederholungen korrekt.', icon: 'rotate-ccw', check: s => Object.values(s.mistakes).reduce((n, m) => n + (m.resolved > 0 ? 1 : 0), 0) >= 5 },
  { id: 'level-5', name: 'Level 5', desc: 'Erreiche Spielerlevel 5.', icon: 'trending-up', check: s => levelFromXp(s.xp) >= 5 },
  { id: 'all-bosses', name: 'Cluster gerettet', desc: 'Besiege alle 18 Bosse.', icon: 'crown', check: s => ZONES.every(z => !!s.bosses[z.id]) },
]

/** Titel sind an echte Leistungen gekoppelt – nicht kaufbar. */
export interface TitleDef { id: string; desc: string; check: (s: GameState) => boolean }
export const TITLES: TitleDef[] = [
  { id: 'Rekrut', desc: 'Startrang.', check: () => true },
  { id: 'Junior Operator', desc: 'Erste Mission abgeschlossen.', check: s => Object.keys(s.missions).length >= 1 },
  { id: 'Control-Plane-Wächter', desc: 'Boss von Sektor 01 besiegt.', check: s => boss(s, 'z01') },
  { id: 'Pod Specialist', desc: 'Boss von Sektor 02 (Workloads) besiegt.', check: s => boss(s, 'z02') },
  { id: 'Storage Keeper', desc: 'Boss von Sektor 15 (Storage) besiegt.', check: s => boss(s, 'z15') },
  { id: 'Networking Expert', desc: 'Bosse der Sektoren 03, 16 und 17 besiegt und ≥ 60 % der Netzwerk-Konzepte „Sicher“.', check: s => boss(s, 'z03', 'z16', 'z17') && skillShare(s, 'networking', 'secure') >= 0.6 },
  { id: 'Cluster Engineer', desc: '9 Bosse besiegt und mindestens 30 Konzepte „Sicher“.', check: s => Object.keys(s.bosses).length >= 9 && atLeast(s, 'secure') >= 30 },
  { id: 'Kubernetes Architect', desc: 'Alle 18 Bosse besiegt, ≥ 80 % aller Konzepte „Sicher“ und ≥ 10 „Langfristig beherrscht“.', check: s => ZONES.every(z => !!s.bosses[z.id]) && atLeast(s, 'secure') >= 0.8 * CONCEPTS.length && atLeast(s, 'mastered') >= 10 },
]

export function skillShare(s: GameState, skill: string, min: KState): number {
  const cs = CONCEPTS.filter(c => c.skill === skill)
  if (!cs.length) return 0
  return cs.filter(c => STATE_RANK[knowledgeState(s.cards[c.id])] >= STATE_RANK[min]).length / cs.length
}

export function unlockedTitles(s: GameState) { return TITLES.filter(t => t.check(s)).map(t => t.id) }
export const TOTAL_MISSIONS_AUTHORED = MISSIONS.length
export const TOTAL_BOSSES_AUTHORED = BOSSES.length
