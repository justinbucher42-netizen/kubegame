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
export async function solveTask(page, t, { wrongFirst = false } = {}) {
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
  } else throw new Error('unsupported kind ' + k)
  await page.getByRole('button', { name: /^Weiter/ }).last().click()
}
