import { chromium, BASE, loadContent, onboard, playMission, playBoss, saved, solveTask } from './helpers.mjs'

const shots = process.env.SHOTS
const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 1360, height: 860 }, deviceScaleFactor: 1 })
const page = await ctx.newPage()
const errors = []
page.on('pageerror', e => errors.push('pageerror: ' + e.message))
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()) })
const log = (...a) => console.log(...a)
const shot = async n => { if (shots) await page.screenshot({ path: `${shots}/${n}.png` }) }

await onboard(page)
const { missions, bosses } = await loadContent(page)
const z1 = missions.filter(m => m.zoneId === 'z01').sort((a, b) => a.order - b.order)
const z2 = missions.filter(m => m.zoneId === 'z02').sort((a, b) => a.order - b.order)

// ---- Gate: Sektor 2 ist vor dem Sektor-1-Boss gesperrt
await page.goto(BASE + '#/mission/' + z2[0].id); await page.waitForLoadState('networkidle')
if (await page.getByRole('button', { name: /Auftrag annehmen/ }).count()) throw new Error('Mission 2-1 darf vor dem Boss von Sektor 1 nicht spielbar sein')
log('✓ Sektor 2 ist vor dem Sektor-1-Boss gesperrt')

// ---- Sektor 1 abschließen (Fortschritt, der erhalten bleiben muss)
for (const m of z1) await playMission(page, m)
await playBoss(page, bosses.find(b => b.zoneId === 'z01'))
await page.waitForTimeout(500)
const s1 = await saved(page)
const xp1 = s1.xp, cards1 = Object.keys(s1.cards).length
log('✓ Sektor 1 abgeschlossen · XP', xp1, '· Karten', cards1)

// ---- Reihenfolge innerhalb von Sektor 2
await page.goto(BASE + '#/mission/' + z2[1].id); await page.waitForLoadState('networkidle')
if (await page.getByRole('button', { name: /Auftrag annehmen/ }).count()) throw new Error('Mission 2-2 darf nicht vor 2-1 spielbar sein')
await page.goto(BASE + '#/zone/z02'); await page.waitForLoadState('networkidle'); await shot('z2-01-zone')

// ---- Sektor 2: alle Missionen über die UI
for (const m of z2) {
  await playMission(page, m, {
    onTheory: async i => { if (i === 0) await shot(`z2-theory-${m.id}`) },
    wrong: (t, first) => first || t.kind === 'terminal' && m.id === 'm-2-3',
  })
  log('✓ Mission', m.id, m.title)
  if (m.id === 'm-2-4') await shot('z2-reward-m24')
}
// Boss gesperrt-Test entfällt (alle Missionen erledigt) – Boss spielen
await page.goto(BASE + '#/boss/z02'); await page.waitForLoadState('networkidle'); await shot('z2-boss-intro')
await page.getByRole('button', { name: /Kampf beginnen/ }).click()
const boss = bosses.find(b => b.zoneId === 'z02')
for (const [i, st] of boss.stages.entries()) { await solveTask(page, st.task, { wrongFirst: i === 1 }); if (i === 3) await shot('z2-boss-lab-done') }
await page.getByText('Boss besiegt!').waitFor(); await shot('z2-boss-victory')
log('✓ Boss besiegt')
await page.waitForTimeout(500)

// ---- Persistenz & Integration
await page.reload(); await page.waitForLoadState('networkidle')
const s2 = await saved(page)
for (const m of [...z1, ...z2]) if (!s2.missions[m.id]) throw new Error('Mission nicht gespeichert: ' + m.id)
if (!s2.bosses.z01 || !s2.bosses.z02) throw new Error('Boss nicht gespeichert')
if (s2.xp <= xp1) throw new Error('XP nicht gestiegen')
const z2concepts = z2.flatMap(m => m.concepts.map(c => c.id))
for (const c of z2concepts) if (!s2.cards[c]) throw new Error('Karte fehlt für ' + c)
for (const c of Object.keys(s1.cards)) if (!s2.cards[c]) throw new Error('Sektor-1-Karte verloren: ' + c)
log('✓ Persistenz: Missionen', Object.keys(s2.missions).length, '· Karten', Object.keys(s2.cards).length, '(neu', Object.keys(s2.cards).length - cards1 + ')', '· XP', s2.xp, '· Titel', s2.profile.title)
if (!Object.keys(s2.achievements).length) throw new Error('keine Erfolge')

// Zone 3 darf jetzt freigeschaltet, aber versiegelt sein
await page.goto(BASE + '#/zone/z03'); await page.waitForLoadState('networkidle')
await page.getByText('Noch nicht rekonstruiert').waitFor()
log('✓ Sektor 3 freigeschaltet (versiegelt, noch ohne Inhalt)')

// Skilltree, Codex, Karte
await page.goto(BASE + '#/skills'); await page.waitForLoadState('networkidle'); await shot('z2-skills')
await page.getByText('Pods & Workloads').first().waitFor()
await page.goto(BASE + '#/codex'); await page.waitForLoadState('networkidle')
await page.goto(BASE + '#/codex/m-2-3'); await page.waitForLoadState('networkidle'); await shot('z2-codex-m23')
await page.getByText('ReplicaSets: Fließbänder').first().waitFor()
await page.goto(BASE + '#/map'); await page.waitForLoadState('networkidle'); await shot('z2-map')

// ---- Wiederholung enthält Sektor-2-Konzepte (Zeitmaschine: +2 Tage)
await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('kq.save')); s.settings.clockOffsetMs = 2 * 86400000; localStorage.setItem('kq.save', JSON.stringify(s)) })
await page.reload(); await page.waitForLoadState('networkidle')
await page.goto(BASE + '#/review'); await page.waitForLoadState('networkidle'); await shot('z2-review')
const dueText = await page.locator('body').innerText()
if (!/fällig|Wiederholung/i.test(dueText)) throw new Error('Review-Seite zeigt keine fälligen Karten')
log('✓ Skilltree, Codex, Karte, Review erreichbar')

console.log(errors.length ? 'FEHLER:\n' + errors.join('\n') : '✓ keine Konsolenfehler')
await browser.close()
process.exit(errors.length ? 1 : 0)
