// Setzt ein neues Freischalt-Passwort: node scripts/set-pass.mjs "neues passwort"
import fs from 'fs'; import crypto from 'crypto'
const pw = process.argv[2]?.trim(); if (!pw || pw.length < 8) { console.error('Bitte ein Passwort mit mindestens 8 Zeichen angeben.'); process.exit(1) }
const h = crypto.createHash('sha256').update('kq-skip-v1:' + pw).digest('hex')
const f = new URL('../src/core/pass.ts', import.meta.url); const t = fs.readFileSync(f, 'utf8')
fs.writeFileSync(f, t.replace(/PASS_HASH = '[0-9a-f]{64}'/, `PASS_HASH = '${h}'`)); console.log('Hash aktualisiert:', h)
