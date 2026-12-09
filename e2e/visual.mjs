import { chromium, BASE } from './helpers.mjs'
const shots = process.env.SHOTS
const browser = await chromium.launch(); const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 } })
const now = Date.now()
const st = { schema: 1, createdAt: now, updatedAt: now, profile: { name: 'Vis', avatar: 'cpu', title: 'Rekrut', accent: 'cyan', frame: 'none', prompt: 'nexus', onboarded: true }, xp: 0, credits: 0,
  missions: Object.fromEntries([1,2,3,4,5,6,7,8].map(i => ['m-1-' + i, { completedAt: now, plays: 1, bestScore: 1, perfect: true }])), bosses: {}, cards: {}, mistakes: {}, taskStats: {}, achievements: {}, inventory: [], settings: { animations: true, sound: false, volume: 0.5, clockOffsetMs: 0 }, log: [], streak: { days: 0, lastDay: '' }, reviews: { sessions: 0, answered: 0, correct: 0, last: 0 } }
await ctx.addInitScript(s => { if (!localStorage.getItem('kq.save')) localStorage.setItem('kq.save', s) }, JSON.stringify(st))
const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => m.type() === 'error' && errs.push(m.text()))
for (const id of ['m-1-1', 'm-1-4', 'm-1-8', 'm-1-6', 'm-1-5', 'm-1-3', 'm-1-2']) {
  await page.goto(BASE + '#/codex/' + id); await page.waitForTimeout(500)
  // Interaktionen auslösen
  if (id === 'm-1-4') { for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Weiter', exact: true }).first().click() }
  if (id === 'm-1-8') { for (let i = 0; i < 3; i++) await page.getByRole('button', { name: /Paket senden|Nächster Schritt/ }).click() }
  if (id === 'm-1-6') { await page.locator('button.btn', { hasText: '1 · Filtern' }).click(); await page.locator('button.btn', { hasText: '2 · Bewerten' }).click() }
  if (id === 'm-1-5') { await page.getByLabel('Sekunden seit dem letzten Lebenszeichen').fill('120') }
  if (id === 'm-1-1') { await page.locator('svg g[aria-label="etcd"]').click() }
  await page.waitForTimeout(900); await page.screenshot({ path: `${shots}/v-${id}.png`, fullPage: true })
}
console.log(errs.length ? errs.join('\n') : 'ok'); await browser.close()
