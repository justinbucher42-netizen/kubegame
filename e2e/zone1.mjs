import { chromium, BASE, loadContent, solveTask } from './helpers.mjs'
import fs from 'fs'

const shots = process.env.SHOTS
const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 1360, height: 860 }, deviceScaleFactor: 1 })
const page = await ctx.newPage()
const errors = []
page.on('pageerror', e => errors.push('pageerror: ' + e.message))
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()) })
const log = (...a) => console.log(...a)
const shot = async n => { if (shots) await page.screenshot({ path: `${shots}/${n}.png` }) }

await page.goto(BASE); await page.waitForLoadState('networkidle')
// Onboarding
await page.getByPlaceholder('Operator').fill('Tester'); await page.getByRole('button', { name: /Verbindung aufbauen/ }).click()
await shot('01-dashboard')
log('✓ Onboarding + Dashboard')
const { missions, bosses } = await loadContent(page)
const z1 = missions.filter(m => m.zoneId === 'z01').sort((a, b) => a.order - b.order)

for (const m of z1) {
  await page.goto(BASE + '#/mission/' + m.id); await page.waitForLoadState('networkidle')
  await page.getByRole('button', { name: /Auftrag annehmen/ }).click()
  for (let i = 0; i < m.theory.length; i++) { if (i === 0) await shot(`02-theory-${m.id}`); await page.getByRole('button', { name: /^(Weiter|Zur Herausforderung)/ }).last().click() }
  let first = true
  for (const t of m.challenges) { await solveTask(page, t, { wrongFirst: first && m.id === 'm-1-1' || t.kind === 'terminal' && m.id === 'm-1-3' }); first = false }
  for (const t of m.quiz) await solveTask(page, t, { wrongFirst: t.kind === 'choice' && m.id === 'm-1-2' })
  await page.getByText('Mission abgeschlossen').waitFor()
  if (m.id === 'm-1-1') await shot('03-reward')
  log('✓ Mission', m.id, m.title)
}
// Reload darf nichts zurücksetzen
await page.reload(); await page.waitForLoadState('networkidle')
await page.goto(BASE + '#/zone/z01')
const doneCount = await page.locator('svg.lucide-circle-check-big, svg.lucide-check-circle-2').count()
const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('kq.save')))
if (Object.keys(saved.missions).length !== z1.length) throw new Error('Missionen nicht persistiert: ' + Object.keys(saved.missions).length)
log('✓ Persistenz nach Reload:', Object.keys(saved.missions).length, 'Missionen, XP', saved.xp, 'Karten', Object.keys(saved.cards).length, 'Fehler', Object.keys(saved.mistakes).length)

// Boss
const boss = bosses.find(b => b.zoneId === 'z01')
await page.goto(BASE + '#/boss/z01'); await page.waitForLoadState('networkidle')
await shot('04-boss-intro')
await page.getByRole('button', { name: /Kampf beginnen/ }).click()
for (const [i, st] of boss.stages.entries()) { await solveTask(page, st.task, { wrongFirst: i === 0 }); if (i === 0) await shot('05-boss-after-stage1') }
await page.getByText('Boss besiegt!').waitFor(); await shot('06-boss-victory')
log('✓ Boss besiegt')
await page.waitForTimeout(500)
const after = await page.evaluate(() => JSON.parse(localStorage.getItem('kq.save')))
if (!after.bosses.z01) throw new Error('boss not saved')
log('  Boss-Sterne', after.bosses.z01.bestStars, 'XP', after.xp, 'Level-Titel', after.profile.title, 'Erfolge', Object.keys(after.achievements).join(','))

// Zone 2 darf nun nicht mehr gesperrt sein, aber versiegelt
await page.goto(BASE + '#/zone/z02'); await page.getByText('Pod-Foundry').first().waitFor(); await page.getByText('Die Minikube-Werkbank').waitFor(); await shot('07-zone2-open')
await page.goto(BASE + '#/map'); await page.waitForLoadState('networkidle'); await shot('08-map')
await page.goto(BASE + '#/'); await shot('09-dashboard-after')
await page.goto(BASE + '#/zone/z01'); await shot('10-zone1')

console.log(errors.length ? 'FEHLER:\n' + errors.join('\n') : '✓ keine Konsolenfehler')
await browser.close()
process.exit(errors.length ? 1 : 0)
