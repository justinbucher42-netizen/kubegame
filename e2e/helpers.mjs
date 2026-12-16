import { createRequire } from 'module'
const require = createRequire(import.meta.url)
export const { chromium } = require('playwright')
export const BASE = process.env.BASE ?? 'http://127.0.0.1:5173/'
export const plain = s => s.replace(/[`*]/g, '').replace(/\s+/g, ' ').trim()

export async function loadContent(page) {
  return page.evaluate(async () => {
    const c = await import('/src/content/index.ts')
    return JSON.parse(JSON.stringify({ missions: c.MISSIONS, bosses: c.BOSSES }))
  })
}

/** Löst die gerade angezeigte Aufgabe über die UI (korrekt) und klickt „Weiter“. */
export async function solveTask(page, t, { wrongFirst = false, exam = false } = {}) {
  const root = page.locator('.panel', { has: page.getByRole('button', { name: /Weiter/ }) })
  const k = t.kind
  await page.waitForTimeout(450) // Übergangsanimation der Phasen abwarten
  if (k === 'choice') {
    const opts = page.getByRole('radio')
    const n = await opts.count()
    const texts = []
    for (let i = 0; i < n; i++) texts.push(plain(await opts.nth(i).innerText()))
    if (wrongFirst) {
      const wrongIdx = texts.findIndex(x => x !== plain(t.options[t.correct].text))
      await opts.nth(wrongIdx).click(); await page.getByRole('button', { name: 'Antwort prüfen' }).click()
      await page.getByRole('status').waitFor()
    }
    const idx = texts.findIndex(x => x === plain(t.options[t.correct].text))
    if (idx < 0) throw new Error('choice option not found: ' + t.id)
    await opts.nth(idx).click(); await page.getByRole('button', { name: 'Antwort prüfen' }).click()
  } else if (k === 'multi') {
    const labels = page.locator('label:has(input[type=checkbox])')
    const n = await labels.count()
    for (let i = 0; i < n; i++) {
      const txt = plain(await labels.nth(i).innerText())
      const o = t.options.find(o => plain(o.text) === txt)
      if (o?.correct) await labels.nth(i).locator('input').check()
    }
    await page.getByRole('button', { name: 'Antwort prüfen' }).click()
  } else if (k === 'order') {
    for (let target = 0; target < t.items.length; target++) {
      const items = page.locator('ol > li')
      const n = await items.count(); let pos = -1
      for (let i = 0; i < n; i++) if (plain(await items.nth(i).innerText()).includes(plain(t.items[target]).slice(0, 40)) && plain((await items.nth(i).innerText()).replace(/^\d+\s*/, '')) === plain(t.items[target])) pos = i
      if (pos < 0) throw new Error('order item not found ' + t.items[target])
      while (pos > target) { await items.nth(pos).getByLabel('nach oben').click(); pos-- }
    }
    await page.getByRole('button', { name: 'Reihenfolge prüfen' }).click()
  } else if (k === 'classify') {
    for (const it of t.items) {
      const row = page.locator('div.flex-wrap', { hasText: plain(it.text) }).filter({ has: page.locator('button') }).last()
      await row.getByRole('button', { name: t.categories[it.cat], exact: true }).click()
    }
    await page.getByRole('button', { name: 'Zuordnung prüfen' }).click()
  } else if (k === 'terminal') {
    const inp = page.getByLabel('Terminal-Eingabe')
    if (wrongFirst) { await inp.fill('echo falsch'); await inp.press('Enter'); await page.getByRole('status').waitFor() }
    await inp.fill(t.example); await inp.press('Enter')
  } else if (k === 'fill') {
    for (let i = 0; i < t.blanks.length; i++) await page.getByLabel(`Lücke ${i + 1}`).selectOption(String(t.blanks[i].correct))
    await page.getByRole('button', { name: 'Prüfen', exact: true }).click()
  } else if (k === 'flow') {
    for (const s of t.steps) { await page.getByRole('button', { name: new RegExp('^' + ({ kubectl: 'kubectl', api: 'kube-apiserver', etcd: 'etcd', sched: 'kube-scheduler', cm: 'controller-manager', kubelet: 'kubelet', runtime: 'Container Runtime', proxy: 'kube-proxy', pod: 'Pods' })[s.actor] + '$') }).click(); await page.waitForTimeout(60) }
  } else if (k === 'diagnose') {
    const inp = page.getByLabel('Terminal-Eingabe')
    for (const c of t.commands.filter(c => c.clue).slice(0, t.needClues)) { await inp.fill(c.label); await inp.press('Enter') }
    const btn = page.locator('button', { hasText: plain(t.options[t.correct].text).slice(0, 30) }).last()
    await btn.click()
  } else if (k === 'schedule') {
    const fails = n => n.cpu < t.pod.cpu || n.mem < t.pod.mem
    for (const n of t.nodes.filter(fails)) await page.locator('button.text-left', { hasText: n.name }).click()
    await page.getByRole('button', { name: 'Filter prüfen' }).click()
    const best = t.nodes.filter(n => !fails(n)).sort((a, b) => (b.cpu - t.pod.cpu) - (a.cpu - t.pod.cpu))[0]
    await page.locator('button.text-left', { hasText: best.name }).click()
    await page.getByRole('button', { name: 'Node wählen' }).click()
  } else if (k === 'yaml') {
    const bugs = [...t.bugs].sort((a, b) => a.line - b.line)
    if (wrongFirst) { await page.locator('div.code button').first().click(); await page.getByRole('button', { name: 'Markierte Zeilen prüfen' }).click(); await page.getByRole('status').waitFor(); await page.locator('div.code button').first().click() }
    for (const b of bugs) await page.locator('div.code button').nth(b.line - 1).click()
    await page.getByRole('button', { name: 'Markierte Zeilen prüfen' }).click()
    for (const b of bugs) {
      const want = b.fixes[b.fix]
      const btns = page.locator('button.btn.mono')
      await btns.first().waitFor()
      const n = await btns.count(); let hit = -1
      for (let i = 0; i < n; i++) if ((await btns.nth(i).textContent()) === want) hit = i
      if (hit < 0) throw new Error('yaml fix not found: ' + want)
      await btns.nth(hit).click(); await page.waitForTimeout(80)
    }
  } else if (k === 'lab') {
    const cmds = await page.evaluate(async ({ seed, solution }) => { const m = await import('/src/core/kubesim.ts'); return m.expandSolution(seed, solution) }, { seed: t.seed, solution: t.solution })
    const inp = page.getByLabel('Terminal-Eingabe')
    for (const c of cmds) { await inp.fill(c); await inp.press('Enter'); await page.waitForTimeout(40) }
    await page.getByRole('button', { name: 'Ziele abgeben' }).click()
  } else throw new Error('unsupported kind ' + k)
  if (!exam) await page.getByRole('button', { name: /^Weiter/ }).last().click()
}

export async function onboard(page, name = 'Tester') {
  await page.goto(BASE); await page.waitForLoadState('networkidle')
  await page.getByPlaceholder('Operator').fill(name); await page.getByRole('button', { name: /Verbindung aufbauen/ }).click()
}
export async function playMission(page, m, opts = {}) {
  await page.goto(BASE + '#/mission/' + m.id); await page.waitForLoadState('networkidle')
  await page.getByRole('button', { name: /Auftrag annehmen/ }).click()
  for (let i = 0; i < m.theory.length; i++) { if (opts.onTheory) await opts.onTheory(i); await page.getByRole('button', { name: /^(Weiter|Zur Herausforderung)/ }).last().click() }
  let first = true
  for (const t of m.challenges) { await solveTask(page, t, { wrongFirst: opts.wrong?.(t, first) ?? false }); first = false }
  for (const t of m.quiz) await solveTask(page, t, { wrongFirst: opts.wrong?.(t, false) ?? false })
  await page.getByText('Mission abgeschlossen').waitFor()
}
export async function playBoss(page, boss) {
  await page.goto(BASE + '#/boss/' + boss.zoneId); await page.waitForLoadState('networkidle')
  await page.getByRole('button', { name: /Kampf beginnen/ }).click()
  for (const [i, st] of boss.stages.entries()) await solveTask(page, st.task, { wrongFirst: i === 0 })
  await page.getByText('Boss besiegt!').waitFor()
}
export const saved = page => page.evaluate(() => JSON.parse(localStorage.getItem('kq.save')))
