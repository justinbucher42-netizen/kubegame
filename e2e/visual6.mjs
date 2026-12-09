import { chromium, BASE } from './helpers.mjs'
const shots = process.env.SHOTS
const browser = await chromium.launch(); const errs = []
for (const [tag, vp] of [['d', { width: 1200, height: 900 }], ['m', { width: 390, height: 844 }]]) {
  const ctx = await browser.newContext({ viewport: vp })
  const now = Date.now()
  const st = { schema: 1, createdAt: now, updatedAt: now, profile: { name: 'Vis', avatar: 'cpu', title: 'Rekrut', accent: 'cyan', frame: 'none', prompt: 'nexus', onboarded: true }, xp: 0, credits: 0, missions: Object.fromEntries([1,2,3,4,5].map(i => ['m-6-' + i, { completedAt: now, plays: 1, bestScore: 1, perfect: true }])), bosses: {}, cards: {}, mistakes: {}, taskStats: {}, achievements: {}, inventory: [], settings: { animations: true, sound: false, volume: 0.5, clockOffsetMs: 0 }, log: [], streak: { days: 0, lastDay: '' }, reviews: { sessions: 0, answered: 0, correct: 0, last: 0 } }
  await ctx.addInitScript(s => { if (!localStorage.getItem('kq.save')) localStorage.setItem('kq.save', s) }, JSON.stringify(st))
  const page = await ctx.newPage(); page.on('pageerror', e => errs.push(e.message)); page.on('console', m => m.type() === 'error' && errs.push(m.text()))
  for (const id of ['m-6-1', 'm-6-2', 'm-6-3', 'm-6-5']) {
    await page.goto(BASE + '#/codex/' + id); await page.waitForTimeout(800)
    // alle Buttons im ersten Diagramm einmal drücken (belebt Simulation)
    const fig = page.locator('figure, .diagram').first()
    const btns = fig.locator('button'); const n = Math.min(await btns.count(), 6)
    for (let i = 0; i < n; i++) { await btns.nth(i).click({ timeout: 1500 }).catch(() => {}); await page.waitForTimeout(250) }
    await page.waitForTimeout(500); await page.screenshot({ path: `${shots}/v6-${tag}-${id}.png`, fullPage: true })
  }
  await ctx.close()
}
console.log(errs.length ? errs.join('\n') : 'ok'); await browser.close()
