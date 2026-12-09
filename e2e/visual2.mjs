import { chromium, BASE } from './helpers.mjs'
const shots = process.env.SHOTS
const browser = await chromium.launch(); const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 } })
const now = Date.now()
const st = { schema: 1, createdAt: now, updatedAt: now, profile: { name: 'Vis', avatar: 'cpu', title: 'Rekrut', accent: 'cyan', frame: 'none', prompt: 'nexus', onboarded: true }, xp: 0, credits: 0,
  missions: Object.fromEntries([1,2,3,4,5].map(i => ['m-2-' + i, { completedAt: now, plays: 1, bestScore: 1, perfect: true }])), bosses: {}, cards: {}, mistakes: {}, taskStats: {}, achievements: {}, inventory: [], settings: { animations: true, sound: false, volume: 0.5, clockOffsetMs: 0 }, log: [], streak: { days: 0, lastDay: '' }, reviews: { sessions: 0, answered: 0, correct: 0, last: 0 } }
await ctx.addInitScript(s => { if (!localStorage.getItem('kq.save')) localStorage.setItem('kq.save', s) }, JSON.stringify(st))
const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => m.type() === 'error' && errs.push(m.text()))
for (const id of ['m-2-1', 'm-2-2', 'm-2-3', 'm-2-4', 'm-2-5']) {
  await page.goto(BASE + '#/codex/' + id); await page.waitForTimeout(600)
  if (id === 'm-2-2') { await page.getByRole('button', { name: /log-sidecar/ }).click(); await page.locator('.code button', { hasText: 'kind: Pod' }).click() }
  if (id === 'm-2-3') { await page.getByRole('button', { name: /löschen/ }).first().click(); await page.getByRole('button', { name: /Label von .* ändern/ }).first().click(); await page.locator('.code button', { hasText: 'selector:' }).first().click() }
  if (id === 'm-2-4') { for (let i = 0; i < 4; i++) await page.getByRole('button', { name: /Image ändern|Nächster Schritt/ }).click(); await page.getByLabel('Terminal-Eingabe').first().fill('kubectl get all'); await page.getByLabel('Terminal-Eingabe').first().press('Enter') }
  if (id === 'm-2-1') { const t = page.getByLabel('Terminal-Eingabe').first(); await t.fill('kubectl create deployment web --image=nginx'); await t.press('Enter'); await t.fill('kubectl get pods'); await t.press('Enter') }
  await page.waitForTimeout(700); await page.screenshot({ path: `${shots}/v-${id}.png`, fullPage: true })
}
console.log(errs.length ? errs.join('\n') : 'ok'); await browser.close()
