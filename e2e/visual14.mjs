import { chromium, BASE } from './helpers.mjs'
const shots = process.env.SHOTS
const browser = await chromium.launch(); const errs = []
const click = async (page, name) => { await page.getByRole('button', { name }).first().click({ timeout: 3000 }).catch(() => errs.push('Klick fehlgeschlagen: ' + name)); await page.waitForTimeout(500) }
for (const [tag, vp] of [['d', { width: 1200, height: 900 }], ['m', { width: 390, height: 844 }]]) {
  const ctx = await browser.newContext({ viewport: vp }); const now = Date.now()
  const st = { schema: 1, createdAt: now, updatedAt: now, profile: { name: 'Vis', avatar: 'cpu', title: 'Rekrut', accent: 'cyan', frame: 'none', prompt: 'nexus', onboarded: true }, xp: 0, credits: 0, missions: Object.fromEntries([1, 2, 3, 4, 5].map(i => ['m-14-' + i, { completedAt: now, plays: 1, bestScore: 1, perfect: true }])), bosses: {}, cards: {}, mistakes: {}, taskStats: {}, achievements: {}, inventory: [], settings: { animations: true, sound: false, volume: 0.5, clockOffsetMs: 0 }, log: [], streak: { days: 0, lastDay: '' }, reviews: { sessions: 0, answered: 0, correct: 0, last: 0 } }
  await ctx.addInitScript(s => { if (!localStorage.getItem('kq.save')) localStorage.setItem('kq.save', s) }, JSON.stringify(st))
  const page = await ctx.newPage(); page.on('pageerror', e => errs.push(e.message)); page.on('console', m => m.type() === 'error' && errs.push(m.text()))
  const shot = async (id) => { await page.goto(BASE + '#/codex/' + id); await page.waitForTimeout(800) }
  await shot('m-14-1')
  await click(page, /Secret am ServiceAccount/).catch(() => errs.push('chip sa'))
  await page.screenshot({ path: `${shots}/v14-${tag}-m141.png`, fullPage: true })
  await shot('m-14-3')
  await click(page, /privileged: true/).catch(() => errs.push('chip priv'))
  await page.screenshot({ path: `${shots}/v14-${tag}-m143.png`, fullPage: true })
  await shot('m-14-4')
  await page.screenshot({ path: `${shots}/v14-${tag}-m144.png`, fullPage: true })
  await shot('m-14-5')
  await click(page, /namespaceSelector ODER podSelector/).catch(() => errs.push('chip or'))
  await page.screenshot({ path: `${shots}/v14-${tag}-m145.png`, fullPage: true })
  await shot('m-14-2')
  await page.screenshot({ path: `${shots}/v14-${tag}-m142.png`, fullPage: true })
  await ctx.close()
}
console.log(errs.length ? errs.join('\n') : 'ok'); await browser.close()
