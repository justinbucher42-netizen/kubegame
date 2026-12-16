import { useRef, useState } from 'react'
import { Download, Upload, Trash2, FlaskConical, KeyRound } from 'lucide-react'
import { useGame } from '../core/store'
import { sfx } from '../core/sound'
import { Panel } from './common'

function Toggle({ on, onChange, label, desc }: { on: boolean; onChange: (v: boolean) => void; label: string; desc?: string }) {
  return (
    <div className="flex items-center gap-4 py-2"><div className="flex-1"><div className="font-medium">{label}</div>{desc && <div className="text-xs text-faint">{desc}</div>}</div>
      <button role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} className={`w-11 h-6 rounded-full border transition relative ${on ? 'bg-accent border-accent' : 'bg-raised border-line'}`}><span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all ${on ? 'left-[22px]' : 'left-0.5'}`} /></button></div>
  )
}

export default function Settings() {
  const { s, setSettings, exportData, importData, resetAll, advanceClock, unlockSkip, lockSkip } = useGame()
  const [pw, setPw] = useState(''); const [pwMsg, setPwMsg] = useState<{ ok: boolean; t: string } | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null)
  const [confirmReset, setConfirmReset] = useState('')
  const doExport = () => {
    const blob = new Blob([exportData()], { type: 'application/json' }); const a = document.createElement('a')
    a.href = URL.createObjectURL(blob); a.download = `kubernetes-quest-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click(); URL.revokeObjectURL(a.href)
    setMsg({ ok: true, t: 'Backup heruntergeladen.' })
  }
  const doImport = async (f?: File) => {
    if (!f) return
    const text = await f.text()
    if (!window.confirm('Import ersetzt deinen aktuellen Spielstand vollständig. Fortfahren?')) return
    const r = importData(text); setMsg(r.ok ? { ok: true, t: 'Backup erfolgreich importiert.' } : { ok: false, t: r.error ?? 'Import fehlgeschlagen.' })
    if (file.current) file.current.value = ''
  }
  return (
    <div className="max-w-3xl space-y-5">
      <div><div className="label">Einstellungen</div><h1 className="text-2xl font-bold">Optionen & Daten</h1></div>
      <Panel className="p-5">
        <Toggle label="Animationen" desc="Bewegungen und Übergänge. Ausschalten für ruhige Darstellung / bei Bewegungsempfindlichkeit." on={s.settings.animations} onChange={v => setSettings({ animations: v })} />
        <Toggle label="Sound" desc="Kurze synthetische Signaltöne bei richtig/falsch und Level-Up." on={s.settings.sound} onChange={v => setSettings({ sound: v })} />
        <div className="flex items-center gap-4 py-2"><span className="flex-1 font-medium">Lautstärke</span><input aria-label="Lautstärke" type="range" min={0} max={1} step={0.05} value={s.settings.volume} onChange={e => setSettings({ volume: +e.target.value })} onMouseUp={() => sfx.ok()} className="accent-[rgb(var(--accent-rgb))]" /></div>
      </Panel>
      <Panel className="p-5">
        <div className="label mb-2">Backup</div>
        <p className="text-sm text-dim mb-3">Dein Fortschritt wird automatisch im Browser (localStorage) gespeichert. Exportiere regelmäßig eine Sicherung – etwa vor dem Löschen von Browserdaten oder für einen Gerätewechsel.</p>
        <div className="flex gap-3 flex-wrap"><button className="btn btn-primary" onClick={doExport}><Download size={16} />Fortschritt exportieren</button><button className="btn" onClick={() => file.current?.click()}><Upload size={16} />Backup importieren</button>
          <input ref={file} type="file" accept="application/json,.json" hidden onChange={e => doImport(e.target.files?.[0])} aria-label="Backup-Datei wählen" /></div>
        {msg && <div role="status" className={`mt-3 text-sm ${msg.ok ? 'text-ok' : 'text-bad'}`}>{msg.t}</div>}
      </Panel>
      <Panel className="p-5">
        <div className="label mb-2 flex items-center gap-2"><KeyRound size={13} />Freischalt-Passwort</div>
        <p className="text-sm text-dim mb-3">Mit dem Passwort kannst du jede Mission und jeden Boss direkt spielen – nützlich, wenn du auf einem anderen Gerät ohne deinen Spielstand bist. Übersprungene Missionen geben keine XP; erst durch Spielen werden sie gewertet.</p>
        {s.settings.skipUnlocked
          ? <div className="flex items-center gap-3 flex-wrap"><span className="text-ok text-sm" role="status">Freigeschaltet: alle Sektoren sind spielbar.</span><button className="btn" onClick={() => { lockSkip(); setPwMsg(null) }}>Wieder sperren</button></div>
          : <form className="flex gap-2 flex-wrap" onSubmit={e => { e.preventDefault(); const ok = unlockSkip(pw); setPwMsg(ok ? { ok: true, t: 'Freigeschaltet – alle Sektoren sind jetzt spielbar.' } : { ok: false, t: 'Falsches Passwort.' }); if (ok) setPw('') }}>
              <input type="password" value={pw} onChange={e => setPw(e.target.value)} aria-label="Freischalt-Passwort" autoComplete="off" placeholder="Passwort" className="bg-raised border border-line rounded-lg px-3 py-2 text-sm" />
              <button className="btn btn-primary" type="submit">Freischalten</button></form>}
        {pwMsg && <div role="status" className={`mt-3 text-sm ${pwMsg.ok ? 'text-ok' : 'text-bad'}`}>{pwMsg.t}</div>}
      </Panel>
      <Panel className="p-5">
        <div className="label mb-2 flex items-center gap-2"><FlaskConical size={13} />Zeitmaschine (Test- und Planungswerkzeug)</div>
        <p className="text-sm text-dim mb-3">Verschiebt die interne Uhr, um Wiederholungsintervalle (1 Tag, 1 Woche …) auszuprobieren, ohne zu warten. Aktueller Versatz: <b className="text-ink">{Math.round(s.settings.clockOffsetMs / 86_400_000)} Tage</b>. Zeit zurückzudrehen ist nicht möglich; „Zurücksetzen“ stellt die reale Zeit wieder her – Wiederholungstermine bleiben dabei bestehen.</p>
        <div className="flex gap-2 flex-wrap"><button className="btn" onClick={() => advanceClock(1)}>+1 Tag</button><button className="btn" onClick={() => advanceClock(7)}>+1 Woche</button><button className="btn" onClick={() => advanceClock(30)}>+30 Tage</button><button className="btn btn-ghost" onClick={() => setSettings({ clockOffsetMs: 0 })}>Zurücksetzen</button></div>
      </Panel>
      <Panel className="p-5 border-bad/30">
        <div className="label mb-2 text-bad">Gefahrenzone</div>
        <p className="text-sm text-dim mb-3">Löscht den gesamten Spielstand unwiderruflich. Tippe <code className="mono text-accent">LÖSCHEN</code> zur Bestätigung.</p>
        <div className="flex gap-2"><input value={confirmReset} onChange={e => setConfirmReset(e.target.value)} aria-label="Bestätigung" className="bg-raised border border-line rounded-lg px-3 py-2 text-sm outline-none focus:border-bad" /><button className="btn btn-danger" disabled={confirmReset !== 'LÖSCHEN'} onClick={() => { resetAll(); setConfirmReset(''); setMsg({ ok: true, t: 'Spielstand zurückgesetzt.' }) }}><Trash2 size={15} />Alles löschen</button></div>
      </Panel>
      <p className="text-xs text-faint">Missionen kannst du jederzeit auf der Zonenseite erneut spielen (reduzierte XP). Lerninhalte findest du im Codex.</p>
    </div>
  )
}
