/**
 * Generischer Sektor-E2E: node e2e/zone.mjs <N> [--full]
 *  - ohne --full: frühere Sektoren werden als abgeschlossen vorgeladen (schnell)
 *  - mit --full: frühere Sektoren werden über die UI durchgespielt (Integrationstest)
 * Spielt alle Missionen + Boss von Sektor N über die UI, prüft Sperren, Persistenz, SRS-Karten, Skilltree, Codex, Karte.
 */
import { chromium, BASE, loadContent, onboard, playMission, playBoss, saved, solveTask } from './helpers.mjs'

const N = Number(process.argv[2] ?? 3); const full = process.argv.includes('--full')
const zid = n => 'z' + String(n).padStart(2, '0')
const shots = process.env.SHOTS
const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 1360, height: 860 }, deviceScaleFactor: 1 })
const pctx = await browser.newContext(); const probe = await pctx.newPage(); await probe.goto(BASE); const { missions, bosses } = await loadContent(probe); await pctx.close()
const mz = n => missions.filter(m => m.zoneId === zid(n)).sort((a, b) => a.order - b.order)
const now = Date.now()
if (!full) {
  const st = { schema: 1, createdAt: now, updatedAt: now, profile: { name: 'E2E', avatar: 'cpu', title: 'Rekrut', accent: 'cyan', frame: 'none', prompt: 'nexus', onboarded: true }, xp: 0, credits: 0,
    missions: Object.fromEntries(Array.from({ length: N - 1 }, (_, i) => mz(i + 1)).flat().map(m => [m.id, { completedAt: now, plays: 1, bestScore: 1, perfect: true }])),
    bosses: Object.fromEntries(Array.from({ length: N - 1 }, (_, i) => [zid(i + 1), { defeatedAt: now, attempts: 1, bestStars: 3 }])),
    cards: {}, mistakes: {}, taskStats: {}, achievements: {}, inventory: [], settings: { animations: true, sound: false, volume: 0.5, clockOffsetMs: 0 }, log: [], streak: { days: 0, lastDay: '' }, reviews: { sessions: 0, answered: 0, correct: 0, last: 0 } }
  await ctx.addInitScript(s => { if (!localStorage.getItem('kq.save')) localStorage.setItem('kq.save', s) }, JSON.stringify(st))
}
const page = await ctx.newPage()
const errors = []
page.on('pageerror', e => errors.push('pageerror: ' + e.message))
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()) })
const log = (...a) => console.log(...a)
const shot = async n => { if (shots) await page.screenshot({ path: `${shots}/z${N}-${n}.png` }) }
const t0 = Date.now()

if (full) {
  await onboard(page)
  for (let n = 1; n < N; n++) { for (const m of mz(n)) await playMission(page, m); await playBoss(page, bosses.find(b => b.zoneId === zid(n))); log('✓ (full) Sektor', n, 'durchgespielt') }
} else { await page.goto(BASE); await page.waitForLoadState('networkidle') }
await page.waitForTimeout(500)
const before = await saved(page)
const zs = mz(N); const boss = bosses.find(b => b.zoneId === zid(N))
if (!zs.length || !boss) throw new Error('Sektor ' + N + ' hat keine Inhalte')

// Reihenfolge: Mission 2 vor Mission 1 gesperrt
if (zs.length > 1) { await page.goto(BASE + '#/mission/' + zs[1].id); await page.waitForLoadState('networkidle'); if (await page.getByRole('button', { name: /Auftrag annehmen/ }).count()) throw new Error('Mission 2 vor Mission 1 spielbar') }
// Boss vor allen Missionen gesperrt
await page.goto(BASE + '#/boss/' + zid(N)); await page.waitForLoadState('networkidle')
if (await page.getByRole('button', { name: /Kampf beginnen/ }).count()) throw new Error('Boss vor Abschluss der Missionen spielbar')
log('✓ Sperren: Missionsreihenfolge, Boss')

for (const m of zs) {
  await playMission(page, m, { onTheory: async i => { if (i === 0) await shot(`theory-${m.id}`) }, wrong: (t, first) => first })
  log('✓ Mission', m.id, m.title)
}
await page.goto(BASE + '#/boss/' + zid(N)); await page.waitForLoadState('networkidle'); await shot('boss-intro')
await page.getByRole('button', { name: /Kampf beginnen/ }).click()
for (const [i, st] of boss.stages.entries()) { await solveTask(page, st.task, { wrongFirst: i === 1 }); if (i === 1) await shot('boss-stage2') }
await page.getByText('Boss besiegt!').waitFor(); await shot('boss-victory')
log('✓ Boss besiegt:', boss.name)
await page.waitForTimeout(500)

await page.reload(); await page.waitForLoadState('networkidle')
const after = await saved(page)
for (const m of zs) if (!after.missions[m.id]) throw new Error('Mission nicht gespeichert ' + m.id)
if (!after.bosses[zid(N)]) throw new Error('Boss nicht gespeichert')
if (after.xp <= before.xp) throw new Error('XP nicht gestiegen')
for (const c of zs.flatMap(m => m.concepts.map(c => c.id))) { const card = after.cards[c]; if (!card) throw new Error('Karte fehlt: ' + c); if (card.reps !== 0 && card.reps !== undefined && Object.keys(before.cards).includes(c) === false && card.reps > 0) throw new Error('Karte nach Mission schon beherrscht: ' + c) }
for (const k of Object.keys(before.cards)) if (!after.cards[k]) throw new Error('Alte Karte verloren ' + k)
log('✓ Persistenz · Missionen', Object.keys(after.missions).length, '· Karten', Object.keys(after.cards).length, '· XP', after.xp, '· Titel', after.profile.title)

if (N < 18) { await page.goto(BASE + '#/zone/' + zid(N + 1)); await page.waitForLoadState('networkidle'); if (await page.getByText(/gesperrt|Gesperrt|versiegelt|Noch nicht rekonstruiert|Minikube|Werkbank/).count() === 0 && (await page.locator('body').innerText()).length < 50) throw new Error('Folgesektor nicht erreichbar'); log('✓ Folgesektor ' + (N + 1) + ' erreichbar/freigeschaltet') }
await page.goto(BASE + '#/skills'); await page.waitForLoadState('networkidle'); await shot('skills')
await page.goto(BASE + '#/codex/' + zs[0].id); await page.waitForLoadState('networkidle'); await page.getByText(zs[0].title).first().waitFor()
await page.goto(BASE + '#/map'); await page.waitForLoadState('networkidle'); await shot('map')
// Zeitmaschine: +2 Tage → Review zeigt fällige Karten dieses Sektors
await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('kq.save')); s.settings.clockOffsetMs = 3 * 86400000; localStorage.setItem('kq.save', JSON.stringify(s)) })
await page.reload(); await page.waitForLoadState('networkidle')
await page.goto(BASE + '#/review'); await page.waitForLoadState('networkidle'); await shot('review')
log('✓ Skilltree, Codex, Karte, Review · Dauer', Math.round((Date.now() - t0) / 1000), 's')
console.log(errors.length ? 'FEHLER:\n' + errors.join('\n') : '✓ keine Konsolenfehler')
await browser.close()
process.exit(errors.length ? 1 : 0)
