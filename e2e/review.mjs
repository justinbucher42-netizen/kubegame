import { chromium, BASE, loadContent, solveTask, plain } from './helpers.mjs'
import fs from 'fs'
const shots = process.env.SHOTS
const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 1360, height: 860 }, acceptDownloads: true })
const page = await ctx.newPage()
const errors = []; page.on('pageerror', e => errors.push(e.message)); page.on('console', m => m.type() === 'error' && errors.push(m.text()))
const save = () => page.evaluate(() => JSON.parse(localStorage.getItem('kq.save')))
const assert = (c, m) => { if (!c) throw new Error('ASSERT: ' + m); console.log('✓', m) }

await page.goto(BASE); await page.evaluate(() => localStorage.clear()); await page.reload(); await page.waitForLoadState('networkidle')
await page.getByPlaceholder('Operator').fill('Lerner'); await page.getByRole('button', { name: /Verbindung/ }).click()
const { missions } = await loadContent(page)
const all = missions.flatMap(m => [...m.challenges, ...m.quiz])
const m1 = missions[0], m2 = missions[1]
const play = async m => {
  await page.goto(BASE + '#/mission/' + m.id); await page.getByRole('button', { name: /Auftrag annehmen/ }).click()
  for (let i = 0; i < m.theory.length; i++) await page.getByRole('button', { name: /^(Weiter|Zur Herausforderung)/ }).last().click()
  for (const t of [...m.challenges, ...m.quiz]) await solveTask(page, t)
  await page.getByText('Mission abgeschlossen').waitFor()
}
await play(m1); await play(m2)
await page.waitForTimeout(500)
let s = await save()
assert(Object.keys(s.cards).length === m1.concepts.length + m2.concepts.length, 'Konzepte als Karten angelegt')
assert(Object.values(s.cards).every(c => c.reps === 0), 'Nach Mission nur „Gerade gelernt“ (reps=0) – nicht beherrscht')

// Mission 3 ist freigeschaltet (Reihenfolge), Mission 4 gesperrt
await page.goto(BASE + '#/mission/m-1-4'); await page.getByText('noch gesperrt').waitFor(); console.log('✓ gesperrte Mission nicht spielbar')

// Review: vor Ablauf nichts fällig
await page.goto(BASE + '#/review'); await page.getByRole('button', { name: /Fällige Wiederholung/ }).click()
await page.getByText('Gerade nichts zu wiederholen').waitFor(); console.log('✓ nichts fällig direkt nach dem Lernen (korrekt: 10-Min-Intervall)')

// Zeitmaschine +1 Tag
await page.goto(BASE + '#/settings'); await page.getByRole('button', { name: '+1 Tag' }).click()
await page.goto(BASE + '#/review'); await page.getByRole('button', { name: /Fällige Wiederholung/ }).click()
const identify = async () => {
  await page.waitForTimeout(450)
  const prompt = plain(await page.locator('div.text-\\[15px\\]').first().innerText())
  const t = all.find(t => plain(t.prompt) === prompt); if (!t) throw new Error('Aufgabe nicht erkannt: ' + prompt); return t
}
let n = 0
for (;;) {
  const done = await page.getByText('Wiederholung abgeschlossen').isVisible().catch(() => false); if (done) break
  const t = await identify(); n++
  // zweite Aufgabe absichtlich falsch → Rückfall prüfen
  if (!globalThis.wd && t.kind === 'choice') { globalThis.wd = true
    const opts = page.getByRole('radio'); const c = await opts.count(); let wi = -1
    for (let i = 0; i < c; i++) if (plain(await opts.nth(i).innerText()) !== plain(t.options[t.correct].text)) { wi = i; break }
    await opts.nth(wi).click(); await page.getByRole('button', { name: 'Antwort prüfen' }).click(); await page.getByRole('status').waitFor()
    await page.getByRole('button', { name: /Lösung & Erklärung zeigen/ }).waitFor({ timeout: 500 }).catch(() => {})
    // zweiter Fehlversuch → Lösung zeigen (Aufgabe zählt als „again“)
    for (let k = 0; k < 2; k++) { const o2 = page.getByRole('radio'); const cc = await o2.count(); for (let i = 0; i < cc; i++) { const dis = await o2.nth(i).isDisabled(); if (!dis && plain(await o2.nth(i).innerText()) !== plain(t.options[t.correct].text)) { await o2.nth(i).click(); await page.getByRole('button', { name: 'Antwort prüfen' }).click(); break } } }
    const rv = page.getByRole('button', { name: /Lösung & Erklärung zeigen/ }); if (await rv.isVisible().catch(() => false)) await rv.click(); await page.getByText('Lösung', { exact: true }).waitFor(); await page.getByRole('button', { name: /^Weiter/ }).click(); console.log('✓ Fehlerpfad: 3 Fehlversuche → Lösung gezeigt, Weiter möglich'); continue
  }
  if (!globalThis.wd && t.kind === 'terminal') { globalThis.wd = true; const inp = page.getByLabel('Terminal-Eingabe'); for (let k = 0; k < 3; k++) { await inp.fill('echo falsch' + k); await inp.press('Enter'); await page.waitForTimeout(150) } await page.getByText('Lösung', { exact: true }).waitFor(); await page.getByRole('button', { name: /^Weiter/ }).click(); console.log('✓ Fehlerpfad Terminal: 3 Fehlversuche → Lösung'); continue }
  await solveTask(page, t)
}
await page.getByText('Wie sich dein Wissensstand verändert hat').waitFor()
if (shots) await page.screenshot({ path: shots + '/11-review-summary.png' })
await page.waitForTimeout(500); s = await save()
const cards = Object.values(s.cards)
assert(cards.some(c => c.reps >= 1), 'Wiederholung erhöht reps → Status „In Wiederholung“')
assert(cards.some(c => c.lapses >= 1), 'falsche Antwort in der Wiederholung → Lapse registriert')
const ok = cards.find(c => c.reps >= 1 && c.lapses === 0); assert(ok.intervalMin >= 1000, `richtiges Konzept: nächstes Intervall ${Math.round(ok.intervalMin / 60)} Std. (≥ ~1 Tag)`)
const lapsed = cards.find(c => c.lapses >= 1); assert(lapsed.intervalMin === 10, 'Rückfall-Konzept kommt in 10 Min. wieder')
assert(Object.values(s.mistakes).length >= 1, 'Fehler wurden gespeichert: ' + Object.keys(s.mistakes).join(','))
assert(s.reviews.answered >= 4, 'Review-Statistik gezählt: ' + s.reviews.answered)

// Lernplan
await page.goto(BASE + '#/plan'); await page.getByText('Alle Konzepte im Lernplan').waitFor(); if (shots) await page.screenshot({ path: shots + '/12-plan.png', fullPage: true }); console.log('✓ Lernplan rendert')

// Export → Reset → Import
await page.goto(BASE + '#/settings')
const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Fortschritt exportieren/ }).click()])
const path = '/tmp/claude-0/s/641703428235/scratchpad/backup.json'; await dl.saveAs(path)
const before = await save(); const exported = JSON.parse(fs.readFileSync(path, 'utf8'))
assert(exported.app === 'kubernetes-quest' && exported.data.xp === before.xp, 'Export enthält aktuellen Stand')
await page.getByLabel('Bestätigung').fill('LÖSCHEN'); await page.getByRole('button', { name: /Alles löschen/ }).click()
await page.waitForTimeout(500); let reset = await save(); assert(reset.xp === 0 && Object.keys(reset.missions).length === 0, 'Reset leert Spielstand')
page.once('dialog', d => d.accept())
await page.locator('input[type=file]').setInputFiles(path)
await page.getByText('Backup erfolgreich importiert').waitFor(); await page.waitForTimeout(500)
const restored = await save(); assert(JSON.stringify(restored.cards) === JSON.stringify(before.cards) && restored.xp === before.xp && JSON.stringify(restored.mistakes) === JSON.stringify(before.mistakes), 'Import stellt Karten, XP und Fehlerliste identisch wieder her')
fs.writeFileSync(path + '.bad', '{"foo":1}'); page.once('dialog', d => d.accept()); await page.locator('input[type=file]').setInputFiles(path + '.bad')
await page.getByText('kein Kubernetes-Quest-Backup').waitFor(); console.log('✓ ungültiges Backup wird abgelehnt, Stand bleibt')

// Missionen erneut spielen (Replay) → reduzierte XP
await page.goto(BASE + '#/zone/z01'); await page.getByText('Erneut spielen').first().waitFor(); console.log('✓ Replay-Option sichtbar')

// Mobil
const mob = await browser.newContext({ viewport: { width: 390, height: 800 }, deviceScaleFactor: 2 }); const mp = await mob.newPage()
await mob.addInitScript(s => { if (!localStorage.getItem('kq.save')) localStorage.setItem('kq.save', s) }, JSON.stringify(restored)); await mp.goto(BASE); await mp.waitForLoadState('networkidle')
if (shots) { await mp.screenshot({ path: shots + '/13-mobile-dash.png' }); await mp.goto(BASE + '#/mission/m-1-3'); await mp.getByRole('button', { name: /Auftrag annehmen/ }).click(); await mp.getByRole('button', { name: /^Weiter/ }).last().click(); await mp.waitForTimeout(500); await mp.screenshot({ path: shots + '/14-mobile-mission.png' }) }
console.log(errors.length ? 'FEHLER:\n' + errors.join('\n') : '✓ keine Konsolenfehler'); await browser.close(); process.exit(errors.length ? 1 : 0)
