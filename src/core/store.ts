import { create } from 'zustand'
import type { Boss, GameState, Mission, Task } from './types'
import { checkPass } from './pass'
import { LocalStorageAdapter, defaultState, exportBackup, parseBackup, type StorageAdapter } from './storage'
import { newCard, review, isDue, type Grade, STATE_RANK, knowledgeState } from './srs'
import { levelFromXp } from './progression'
import { ACHIEVEMENTS, TITLES, unlockedTitles } from './achievements'
import { SHOP, shopById } from './shop'
import { configureSound, sfx } from './sound'
import { dayKey } from './util'
import { REPLAY_FACTOR } from './progression'

export const adapter: StorageAdapter = new LocalStorageAdapter()

export interface Reward { xp: number; credits: number; levelBefore: number; levelAfter: number; newAchievements: string[]; newTitles: string[]; replay: boolean; stars?: number }

interface Store {
  s: GameState
  now: () => number
  // Profil / Einstellungen
  setName: (name: string) => void
  finishOnboarding: (name: string) => void
  setSettings: (p: Partial<GameState['settings']>) => void
  /** Passwort prüfen und bei Erfolg alle Sektoren freischalten */
  unlockSkip: (pw: string) => boolean
  lockSkip: () => void
  addExam: (r: NonNullable<GameState['exams']>[number]) => void
  setTitle: (t: string) => void
  buy: (id: string) => string | null
  equip: (id: string) => void
  // Lernen
  logMistake: (task: Task, given: string, context: 'mission' | 'review' | 'boss' | 'exam') => void
  taskResult: (task: Task, grade: Grade, context: 'mission' | 'review' | 'boss' | 'exam') => void
  completeMission: (m: Mission, r: { firstTry: number; total: number; wrong: number; grades: Record<string, Grade> }) => Reward
  defeatBoss: (b: Boss, r: { wrong: number; grades: Record<string, Grade> }) => Reward
  reviewAnswer: (task: Task, grade: Grade) => { xp: number }
  finishReview: (answered: number, correct: number) => Reward
  // Daten
  exportData: () => string
  importData: (text: string) => { ok: boolean; error?: string }
  resetAll: () => void
  advanceClock: (days: number) => void
}

function touchStreak(s: GameState, now: number) {
  const today = dayKey(now)
  if (s.streak.lastDay === today) return
  const yesterday = dayKey(now - 86_400_000)
  s.streak = { days: s.streak.lastDay === yesterday ? s.streak.days + 1 : 1, lastDay: today }
}

function pushLog(s: GameState, text: string, kind: GameState['log'][number]['kind'], now: number) {
  s.log = [...s.log.slice(-59), { at: now, text, kind }]
}

function applyGrade(s: GameState, cid: string, grade: Grade, now: number, allowLearn: boolean) {
  const card = s.cards[cid]
  if (!card) { if (allowLearn) s.cards[cid] = newCard(cid, now, grade); return }
  if (isDue(card, now) || grade === 'again') s.cards[cid] = review(card, grade, now)
  else s.cards[cid] = { ...card, seen: card.seen + 1, correct: card.correct + 1, lastReview: now } // vorzeitig richtig: nur Statistik, kein Intervall-Sprung
}

function evalMeta(s: GameState, now: number): { ach: string[]; titles: string[] } {
  const ach: string[] = []
  for (const a of ACHIEVEMENTS) if (!s.achievements[a.id] && a.check(s)) { s.achievements[a.id] = now; ach.push(a.id); s.credits += 15; pushLog(s, `Erfolg: ${a.name}`, 'ach', now) }
  const have = new Set(s.inventory)
  const titles: string[] = []
  for (const t of TITLES) if (t.check(s) && !have.has('title.' + t.id)) { s.inventory = [...s.inventory, 'title.' + t.id]; if (t.id !== 'Rekrut') titles.push(t.id) }
  if (titles.length) s.profile.title = titles[titles.length - 1] // höchster neu verdienter Titel wird angelegt
  return { ach, titles }
}

function gradeToWorst(grades: Grade[]): Grade { return grades.includes('again') ? 'again' : grades.includes('hard') ? 'hard' : 'good' }

export const useGame = create<Store>((set, get) => {
  const initial = adapter.load() ?? defaultState()
  const mut = (fn: (s: GameState, now: number) => void) => {
    const cur = get().s
    const s: GameState = structuredClone(cur)
    const now = get().now()
    fn(s, now)
    s.updatedAt = Date.now()
    set({ s })
  }
  return {
    s: initial,
    now: () => Date.now() + get().s.settings.clockOffsetMs,

    setName: name => mut(s => { s.profile.name = name.trim().slice(0, 24) || 'Operator' }),
    finishOnboarding: name => mut(s => { s.profile.name = name.trim().slice(0, 24) || 'Operator'; s.profile.onboarded = true }),
    setSettings: p => mut(s => { s.settings = { ...s.settings, ...p } }),
    unlockSkip: pw => { if (!checkPass(pw)) return false; mut(s => { s.settings.skipUnlocked = true }); return true },
    lockSkip: () => mut(s => { s.settings.skipUnlocked = false }),
    addExam: r => mut(s => { s.exams = [...(s.exams ?? []), r].slice(-20) }),
    setTitle: t => mut(s => { if (s.inventory.includes('title.' + t)) s.profile.title = t }),
    buy: id => {
      const item = shopById(id); const s0 = get().s
      if (!item) return 'Unbekannter Gegenstand.'
      if (s0.inventory.includes(id)) return 'Bereits im Besitz.'
      if (item.minLevel && levelFromXp(s0.xp) < item.minLevel) return `Benötigt Level ${item.minLevel}.`
      if (s0.credits < item.price) return 'Nicht genug Credits.'
      mut(s => { s.credits -= item.price; s.inventory = [...s.inventory, id] })
      return null
    },
    equip: id => mut(s => {
      const item = shopById(id)
      if (!item || !s.inventory.includes(id)) return
      if (item.kind === 'accent') s.profile.accent = id.split('.')[1]
      if (item.kind === 'avatar') s.profile.avatar = item.value
      if (item.kind === 'frame') s.profile.frame = item.value
      if (item.kind === 'prompt') s.profile.prompt = id.split('.')[1]
    }),

    logMistake: (task, given, context) => mut((s, now) => {
      const m = s.mistakes[task.id]
      s.mistakes[task.id] = { taskId: task.id, prompt: task.prompt.slice(0, 160), concepts: task.concepts, count: (m?.count ?? 0) + 1, lastAt: now, lastAnswer: given.slice(0, 120), resolved: m?.resolved ?? 0 }
      void context
    }),
    taskResult: (task, grade, context) => mut((s, now) => {
      const st = s.taskStats[task.id] ?? { seen: 0, correct: 0, wrong: 0, last: 0 }
      s.taskStats[task.id] = { seen: st.seen + 1, correct: st.correct + (grade === 'again' ? 0 : 1), wrong: st.wrong + (grade === 'again' ? 1 : 0), last: now }
      if (context === 'review' && grade !== 'again' && s.mistakes[task.id]) s.mistakes[task.id] = { ...s.mistakes[task.id], resolved: s.mistakes[task.id].resolved + 1 }
    }),

    completeMission: (m, r) => {
      let out!: Reward
      mut((s, now) => {
        const before = levelFromXp(s.xp)
        const replay = !!s.missions[m.id]
        const perfect = r.wrong === 0
        let xp = m.reward.xp + r.firstTry * 4 + (perfect ? 25 : 0)
        let credits = m.reward.credits + (perfect ? 10 : 0)
        if (replay) { xp = Math.round(xp * REPLAY_FACTOR); credits = 0 }
        s.xp += xp; s.credits += credits
        const prev = s.missions[m.id]
        const score = r.total ? r.firstTry / r.total : 1
        s.missions[m.id] = { completedAt: prev?.completedAt ?? now, plays: (prev?.plays ?? 0) + 1, bestScore: Math.max(prev?.bestScore ?? 0, score), perfect: (prev?.perfect ?? false) || perfect }
        for (const [cid, g] of Object.entries(r.grades)) applyGrade(s, cid, g, now, !replay || !s.cards[cid])
        if (m.reward.item && !replay) s.inventory = [...s.inventory, 'gear.' + m.id]
        touchStreak(s, now)
        pushLog(s, `${replay ? 'Wiederholt' : 'Mission abgeschlossen'}: ${m.title} (+${xp} XP)`, 'mission', now)
        const meta = evalMeta(s, now)
        out = { xp, credits, levelBefore: before, levelAfter: levelFromXp(s.xp), newAchievements: meta.ach, newTitles: meta.titles, replay }
      })
      if (out.levelAfter > out.levelBefore) sfx.level(); else sfx.ok()
      return out
    },

    defeatBoss: (b, r) => {
      let out!: Reward
      mut((s, now) => {
        const before = levelFromXp(s.xp)
        const replay = !!s.bosses[b.zoneId]
        const stars = r.wrong === 0 ? 3 : r.wrong <= 4 ? 2 : 1
        let xp = Math.round(b.reward.xp * [0.7, 0.85, 1][stars - 1])
        let credits = Math.round(b.reward.credits * [0.7, 0.85, 1][stars - 1])
        if (replay) { xp = Math.round(xp * REPLAY_FACTOR); credits = 0 }
        s.xp += xp; s.credits += credits
        const prev = s.bosses[b.zoneId]
        s.bosses[b.zoneId] = { defeatedAt: prev?.defeatedAt ?? now, attempts: (prev?.attempts ?? 0) + 1, bestStars: Math.max(prev?.bestStars ?? 0, stars) }
        for (const [cid, g] of Object.entries(r.grades)) applyGrade(s, cid, g, now, false)
        if (b.reward.item && !replay) s.inventory = [...s.inventory, 'gear.boss.' + b.zoneId]
        touchStreak(s, now)
        pushLog(s, `Boss besiegt: ${b.name} (${stars}★, +${xp} XP)`, 'boss', now)
        const meta = evalMeta(s, now)
        out = { xp, credits, levelBefore: before, levelAfter: levelFromXp(s.xp), newAchievements: meta.ach, newTitles: meta.titles, replay, stars }
      })
      sfx.level()
      return out
    },

    reviewAnswer: (task, grade) => {
      let xp = 0
      mut((s, now) => {
        for (const cid of task.concepts) applyGrade(s, cid, grade, now, false)
        xp = grade === 'good' ? 6 : grade === 'hard' ? 3 : 1
        s.xp += xp
        s.reviews = { ...s.reviews, answered: s.reviews.answered + 1, correct: s.reviews.correct + (grade === 'again' ? 0 : 1) }
        touchStreak(s, now)
      })
      return { xp }
    },
    finishReview: (answered, correct) => {
      let out!: Reward
      mut((s, now) => {
        const before = levelFromXp(s.xp)
        const bonus = answered >= 5 ? Math.round(10 + correct * 2) : 0
        s.xp += bonus; s.credits += Math.round(correct * 2)
        s.reviews = { ...s.reviews, sessions: s.reviews.sessions + 1, last: now }
        pushLog(s, `Wiederholung: ${correct}/${answered} richtig`, 'review', now)
        const meta = evalMeta(s, now)
        out = { xp: bonus, credits: Math.round(correct * 2), levelBefore: before, levelAfter: levelFromXp(s.xp), newAchievements: meta.ach, newTitles: meta.titles, replay: false }
      })
      return out
    },

    exportData: () => exportBackup(get().s),
    importData: text => {
      const r = parseBackup(text)
      if (!r.ok) return { ok: false, error: r.error }
      set({ s: r.state }); return { ok: true }
    },
    resetAll: () => { adapter.clear(); set({ s: defaultState() }) },
    advanceClock: days => mut(s => { s.settings.clockOffsetMs += days * 86_400_000 }),
  }
})

// ----- Persistenz: debounced + Flush beim Verlassen -----
let timer: number | undefined
useGame.subscribe((st, prev) => {
  if (st.s === prev.s) return
  configureSound(st.s.settings.sound, st.s.settings.volume)
  window.clearTimeout(timer)
  timer = window.setTimeout(() => adapter.save(useGame.getState().s), 250)
})
const flush = () => { window.clearTimeout(timer); adapter.save(useGame.getState().s) }
window.addEventListener('beforeunload', flush)
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush() })
configureSound(useGame.getState().s.settings.sound, useGame.getState().s.settings.volume)

export { SHOP, gradeToWorst, STATE_RANK, knowledgeState, unlockedTitles }
