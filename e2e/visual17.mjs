import { chromium, BASE } from './helpers.mjs'
const shots = process.env.SHOTS
const browser = await chromium.launch(); const errs = []
const click = async (page, name) => { await page.getByRole('button', { name }).first().click({ timeout: 3000 }).catch(() => errs.push('Klick fehlgeschlagen: ' + name)); await page.waitForTimeout(500) }
for (const [tag, vp] of [['d', { width: 1200, height: 900 }], ['m', { width: 390, height: 844 }]]) {
  const ctx = await browser.newContext({ viewport: vp }); const now = Date.now()
  const st = { schema: 1, createdAt: now, updatedAt: now, profile: { name: 'Vis', avatar: 'cpu', title: 'Rekrut', accent: 'cyan', frame: 'none', prompt: 'nexus', onboarded: true }, xp: 0, credits: 0, missions: Object.fromEntries([1, 2, 3, 4, 5].map(i => ['m-17-' + i, { completedAt: now, plays: 1, bestScore: 1, perfect: true }])), bosses: {}, cards: {}, mistakes: {}, taskStats: {}, achievements: {}, inventory: [], settings: { animations: true, sound: false, volume: 0.5, clockOffsetMs: 0 }, log: [], streak: { days: 0, lastDay: '' }, reviews: { sessions: 0, answered: 0, correct: 0, last: 0 } }
  await ctx.addInitScript(s => { if (!localStorage.getItem('kq.save')) localStorage.setItem('kq.save', s) }, JSON.stringify(st))
  const page = await ctx.newPage(); page.on('pageerror', e => errs.push(e.message)); page.on('console', m => m.type() === 'error' && errs.push(m.text()))
  const shot = async (id) => { await page.goto(BASE + '#/codex/' + id); await page.waitForTimeout(800) }
  for (const [id, chip] of [['m-17-1', /Weave als DaemonSet/], ['m-17-2', null], ['m-17-3', /IPVS/], ['m-17-4', /pods insecure/], ['m-17-5', /defaultBackend/]]) {
    await shot(id)
    if (chip) await click(page, chip)
    await page.screenshot({ path: `${shots}/v17-${tag}-${id.replace(/-/g, '')}.png`, fullPage: true })
  }
  await ctx.close()
}
console.log(errs.length ? errs.join('\n') : 'ok'); await browser.close()
