import type { GameState } from './types'

export const SCHEMA = 1
const KEY = 'kq.save'
const KEY_PREV = 'kq.save.prev'

/** Austauschbare Persistenzschicht – später z. B. durch eine HTTP/DB-Implementierung ersetzbar. */
export interface StorageAdapter {
  load(): GameState | null
  save(state: GameState): void
  clear(): void
}

export function defaultState(now = Date.now()): GameState {
  return {
    schema: SCHEMA, createdAt: now, updatedAt: now,
    profile: { name: 'Operator', avatar: 'cpu', title: 'Rekrut', accent: 'cyan', frame: 'none', prompt: 'nexus', onboarded: false },
    xp: 0, credits: 0,
    missions: {}, bosses: {}, cards: {}, mistakes: {}, taskStats: {}, achievements: {}, inventory: ['accent.cyan', 'avatar.cpu', 'prompt.nexus', 'frame.none'],
    settings: { animations: true, sound: true, volume: 0.5, clockOffsetMs: 0 },
    log: [], streak: { days: 0, lastDay: '' }, reviews: { sessions: 0, answered: 0, correct: 0, last: 0 },
  }
}

/** Migrationen: je Schema-Version eine Funktion. Fehlende Felder werden mit Defaults aufgefüllt. */
export function migrate(raw: any): GameState {
  const base = defaultState()
  const s = { ...base, ...raw }
  s.profile = { ...base.profile, ...(raw.profile ?? {}) }
  s.settings = { ...base.settings, ...(raw.settings ?? {}) }
  s.streak = { ...base.streak, ...(raw.streak ?? {}) }
  s.reviews = { ...base.reviews, ...(raw.reviews ?? {}) }
  for (const k of ['missions', 'bosses', 'cards', 'mistakes', 'taskStats', 'achievements'] as const) s[k] = { ...(raw[k] ?? {}) }
  s.inventory = Array.from(new Set([...(base.inventory), ...((raw.inventory as string[]) ?? [])]))
  s.log = Array.isArray(raw.log) ? raw.log.slice(-60) : []
  s.schema = SCHEMA
  return s as GameState
}

export function validate(raw: any): string | null {
  if (!raw || typeof raw !== 'object') return 'Kein gültiges Objekt.'
  if (typeof raw.xp !== 'number' || typeof raw.credits !== 'number') return 'XP/Credits fehlen.'
  if (typeof raw.schema !== 'number' || raw.schema > SCHEMA) return 'Unbekannte oder neuere Schema-Version.'
  if (typeof raw.missions !== 'object' || typeof raw.cards !== 'object') return 'Missions-/Kartendaten fehlen.'
  return null
}

export class LocalStorageAdapter implements StorageAdapter {
  load(): GameState | null {
    for (const k of [KEY, KEY_PREV]) {
      try {
        const txt = localStorage.getItem(k)
        if (!txt) continue
        const raw = JSON.parse(txt)
        if (validate(raw)) continue
        return migrate(raw)
      } catch { /* nächster Versuch: Backup-Slot */ }
    }
    return null
  }
  save(state: GameState) {
    try {
      const prev = localStorage.getItem(KEY)
      if (prev) localStorage.setItem(KEY_PREV, prev) // rotierendes Backup: letzter bekannter guter Stand
      localStorage.setItem(KEY, JSON.stringify(state))
    } catch (e) { console.error('Speichern fehlgeschlagen', e) }
  }
  clear() { localStorage.removeItem(KEY); localStorage.removeItem(KEY_PREV) }
}

// ----- Export / Import -----
export interface Backup { app: 'kubernetes-quest'; exportedAt: string; schema: number; data: GameState }

export function exportBackup(state: GameState): string {
  const b: Backup = { app: 'kubernetes-quest', exportedAt: new Date().toISOString(), schema: SCHEMA, data: state }
  return JSON.stringify(b, null, 2)
}

export function parseBackup(text: string): { ok: true; state: GameState } | { ok: false; error: string } {
  try {
    const raw = JSON.parse(text)
    if (raw?.app !== 'kubernetes-quest' || !raw.data) return { ok: false, error: 'Das ist kein Kubernetes-Quest-Backup.' }
    const err = validate(raw.data)
    if (err) return { ok: false, error: err }
    return { ok: true, state: migrate(raw.data) }
  } catch (e) { return { ok: false, error: 'Datei ist kein gültiges JSON.' } }
}
