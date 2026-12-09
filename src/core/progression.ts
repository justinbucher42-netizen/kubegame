/** Kumulative XP-Schwelle für ein Level (Level 1 = 0 XP). */
export function xpForLevel(level: number): number {
  return level <= 1 ? 0 : Math.round(150 * Math.pow(level - 1, 1.8))
}
export function levelFromXp(xp: number): number {
  let l = 1
  while (xpForLevel(l + 1) <= xp) l++
  return l
}
export function levelProgress(xp: number) {
  const level = levelFromXp(xp)
  const base = xpForLevel(level)
  const next = xpForLevel(level + 1)
  return { level, base, next, into: xp - base, span: next - base, pct: (xp - base) / (next - base) }
}
export const RANKS = ['Rekrut', 'Junior Operator', 'Operator', 'Senior Operator', 'Cluster Engineer', 'Platform Engineer', 'Staff Engineer', 'Principal Engineer']
export function rankName(level: number) { return RANKS[Math.min(RANKS.length - 1, Math.floor((level - 1) / 3))] }

export const REPLAY_FACTOR = 0.25 // erneutes Spielen bringt kaum XP – verhindert Farmen statt Lernen
