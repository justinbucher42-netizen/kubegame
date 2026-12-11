import { chromium, BASE } from './helpers.mjs'
const shots = process.env.SHOTS
const browser = await chromium.launch(); const errs = []
const click = async (page, name) => { await page.getByRole('button', { name }).first().click({ timeout: 3000 }).catch(() => errs.push('Klick fehlgeschlagen: ' + name)); await page.waitForTimeout(500) }
for (const [tag, vp] of [['d', { width: 1200, height: 900 }], ['m', { width: 390, height: 844 }]]) {
  const ctx = await browser.newContext({ viewport: vp }); const now = Date.now()
  const st = { schema: 1, createdAt: now, updatedAt: now, profile: { name: 'Vis', avatar: 'cpu', title: 'Rekrut', accent: 'cyan', frame: 'none', prompt: 'nexus', onboarded: true }, xp: 0, credits: 0, missions: Object.fromEntries([1, 2, 3, 4, 5].map(i => ['m-13-' + i, { completedAt: now, plays: 1, bestScore: 1, perfect: true }])), bosses: {}, cards: {}, mistakes: {}, taskStats: {}, achievements: {}, inventory: [], settings: { animations: true, sound: false, volume: 0.5, clockOffsetMs: 0 }, log: [], streak: { days: 0, lastDay: '' }, reviews: { sessions: 0, answered: 0, correct: 0, last: 0 } }
  await ctx.addInitScript(s => { if (!localStorage.getItem('kq.save')) localStorage.setItem('kq.save', s) }, JSON.stringify(st))
  const page = await ctx.newPage(); page.on('pageerror', e => errs.push(e.message)); page.on('console', m => m.type() === 'error' && errs.push(m.text()))
  const shot = async (id, n) => { await page.goto(BASE + '#/codex/' + id); await page.waitForTimeout(800) }
  await shot('m-13-1')
  await click(page, /^\/apis\/apps\/v1/).catch(() => errs.push('chip apis'))
  await page.screenshot({ path: `${shots}/v13-${tag}-m131.png`, fullPage: true })
  await shot('m-13-2')
  await click(page, /ABAC \(Policy/).catch(() => errs.push('chip abac'))
  await page.screenshot({ path: `${shots}/v13-${tag}-m132.png`, fullPage: true })
  await shot('m-13-3')
  await click(page, /ClusterRole \+ RoleBinding \(dev\)/).catch(() => errs.push('chip crole'))
  await page.screenshot({ path: `${shots}/v13-${tag}-m133.png`, fullPage: true })
  await shot('m-13-4')
  await click(page, /ClusterRole \+ ClusterRoleBinding/).catch(() => errs.push('chip crb'))
  await page.screenshot({ path: `${shots}/v13-${tag}-m134.png`, fullPage: true })
  await shot('m-13-5')
  await click(page, /von Hand: Secret/).catch(() => errs.push('chip secret'))
  await page.screenshot({ path: `${shots}/v13-${tag}-m135.png`, fullPage: true })
  await ctx.close()
}
console.log(errs.length ? errs.join('\n') : 'ok'); await browser.close()
