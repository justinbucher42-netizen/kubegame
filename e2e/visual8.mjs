import { chromium, BASE } from './helpers.mjs'
const shots = process.env.SHOTS
const browser = await chromium.launch(); const errs = []
const click = async (page, name) => { await page.getByRole('button', { name }).first().click({ timeout: 3000 }).catch(() => errs.push('Klick fehlgeschlagen: ' + name)); await page.waitForTimeout(300) }
for (const [tag, vp] of [['d', { width: 1200, height: 900 }], ['m', { width: 390, height: 844 }]]) {
  const ctx = await browser.newContext({ viewport: vp }); const now = Date.now()
  const st = { schema: 1, createdAt: now, updatedAt: now, profile: { name: 'Vis', avatar: 'cpu', title: 'Rekrut', accent: 'cyan', frame: 'none', prompt: 'nexus', onboarded: true }, xp: 0, credits: 0, missions: Object.fromEntries([1, 2, 3].map(i => ['m-8-' + i, { completedAt: now, plays: 1, bestScore: 1, perfect: true }])), bosses: {}, cards: {}, mistakes: {}, taskStats: {}, achievements: {}, inventory: [], settings: { animations: true, sound: false, volume: 0.5, clockOffsetMs: 0 }, log: [], streak: { days: 0, lastDay: '' }, reviews: { sessions: 0, answered: 0, correct: 0, last: 0 } }
  await ctx.addInitScript(s => { if (!localStorage.getItem('kq.save')) localStorage.setItem('kq.save', s) }, JSON.stringify(st))
  const page = await ctx.newPage(); page.on('pageerror', e => errs.push(e.message)); page.on('console', m => m.type() === 'error' && errs.push(m.text()))
  await page.goto(BASE + '#/codex/m-8-1'); await page.waitForTimeout(800)
  await click(page, /\["echo"\]/); await click(page, /\["Hallo"\]/)
  await page.screenshot({ path: `${shots}/v8-${tag}-m81.png`, fullPage: true })
  await page.goto(BASE + '#/codex/m-8-2'); await page.waitForTimeout(800)
  await click(page, /Volume/); await click(page, /ConfigMap ändern/); await click(page, /ca\. 1 Minute/)
  await page.screenshot({ path: `${shots}/v8-${tag}-m82.png`, fullPage: true })
  await page.goto(BASE + '#/codex/m-8-3'); await page.waitForTimeout(800)
  await click(page, /Flag --encryption-provider-config/); await click(page, /^aescbc$/); await click(page, /Neues Secret/); await click(page, /neu schreiben/)
  await page.screenshot({ path: `${shots}/v8-${tag}-m83.png`, fullPage: true })
  await ctx.close()
}
console.log(errs.length ? errs.join('\n') : 'ok'); await browser.close()
