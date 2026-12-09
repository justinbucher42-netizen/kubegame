import { Link } from 'react-router-dom'
import { AlertTriangle, CalendarClock, Target } from 'lucide-react'
import { useGame } from '../core/store'
import { CONCEPTS, zoneById, missionOfConcept, taskById } from '../content'
import { knowledgeState, priority, fmtDue, fmtInterval, STATE_RANK } from '../core/srs'
import { openMistakes, weakCards, dueCards, conceptLabel } from '../core/review'
import { KBadge, Panel } from './common'
import { useNow } from './hooks'

export default function Plan() {
  const s = useGame(g => g.s); const now = useNow()
  const rows = CONCEPTS.map(c => ({ c, card: s.cards[c.id] })).filter(r => r.card).sort((a, b) => priority(b.card!, now) - priority(a.card!, now))
  const open = openMistakes(s); const weak = weakCards(s); const due = dueCards(s, now)
  // Verteilung der Fälligkeiten (nächste 7 Tage)
  const days = Array.from({ length: 8 }, (_, d) => ({ d, n: 0 }))
  Object.values(s.cards).forEach(c => { const k = c.due <= now ? 0 : Math.min(7, Math.max(1, Math.ceil((c.due - now) / 86_400_000))); days[k].n++ })
  const max = Math.max(1, ...days.map(x => x.n))
  const all = Object.values(s.mistakes)
  return (
    <div className="max-w-5xl space-y-5">
      <div><div className="label">Lernplan & Fehleranalyse</div><h1 className="text-2xl font-bold">Dein dynamischer Wiederholungsplan</h1>
        <p className="text-sm text-dim mt-1">Intervalle passen sich deiner Leistung an: richtige Antworten verlängern sie, Fehler bringen ein Konzept zurück an den Anfang der Leiter (10 Min → 1 Tag → 3 Tage → 1 Woche → …).</p></div>

      <Panel className="p-5">
        <div className="flex items-center gap-2 label mb-3"><CalendarClock size={13} />Fälligkeiten der nächsten Tage</div>
        <div className="flex items-end gap-2 h-24">{days.map(x => (
          <div key={x.d} className="flex-1 h-full flex flex-col items-center justify-end gap-1"><span className="text-xs mono text-dim">{x.n || ''}</span><div className={`w-full rounded-t ${x.d === 0 ? 'bg-warn' : 'bg-accent/60'}`} style={{ height: `${(x.n / max) * 100}%`, minHeight: x.n ? 4 : 1 }} /><span className="text-[10px] text-faint">{x.d === 0 ? 'jetzt' : x.d === 7 ? '7+ Tage' : `+${x.d} T.`}</span></div>))}</div>
        {due.length > 0 && <Link to="/review" className="btn btn-primary mt-4">{due.length} fällige Wiederholung{due.length > 1 ? 'en' : ''} starten</Link>}
      </Panel>

      <div className="grid md:grid-cols-2 gap-5">
        <Panel className="p-5">
          <div className="flex items-center gap-2 label mb-3"><AlertTriangle size={13} />Unsichere Konzepte</div>
          {weak.length === 0 ? <p className="text-sm text-faint">Aktuell keine auffälligen Konzepte.</p> : <ul className="space-y-2">{weak.slice(0, 6).map(c => <li key={c.conceptId} className="text-sm flex gap-2"><span className="flex-1">{conceptLabel(c.conceptId)}</span><span className="text-xs text-faint">{c.lapses} Rückfälle · {c.wrong} Fehler</span></li>)}</ul>}
          {weak.length > 0 && <Link to="/review?mode=weak" className="btn mt-4"><Target size={15} />Schwächen trainieren</Link>}
        </Panel>
        <Panel className="p-5">
          <div className="label mb-3">Häufige Fehler ({open.length} offen / {all.length} gesamt)</div>
          {all.length === 0 ? <p className="text-sm text-faint">Noch keine Fehler gespeichert – jeder Fehlversuch wird hier mit Aufgabe, deiner Antwort und Häufigkeit festgehalten.</p> :
            <ul className="space-y-3 max-h-80 overflow-auto pr-1">{[...all].sort((a, b) => b.count - a.count).slice(0, 12).map(m => (
              <li key={m.taskId} className="text-sm"><div className="line-clamp-2">{m.prompt.replace(/`/g, '')}</div>
                <div className="text-xs text-faint mt-0.5">{m.count}× falsch · zuletzt: „{m.lastAnswer}“ · {m.resolved >= m.count ? <span className="text-ok">gelöst</span> : <span className="text-warn">offen</span>}{taskById(m.taskId) ? '' : ' · (Aufgabe nicht mehr im Katalog)'}</div></li>))}</ul>}
        </Panel>
      </div>

      <Panel className="p-5 overflow-x-auto">
        <div className="label mb-3">Alle Konzepte im Lernplan</div>
        {rows.length === 0 ? <p className="text-sm text-faint">Noch keine Konzepte gelernt.</p> :
          <table className="w-full text-sm min-w-[720px]"><thead><tr className="text-left label">{['Konzept', 'Sektor', 'Status', 'Wdh.', 'Rückfälle', 'Trefferquote', 'Letzte Prüfung', 'Nächste'].map(h => <th key={h} className="pb-2 pr-3">{h}</th>)}</tr></thead>
            <tbody>{rows.map(({ c, card }) => { const st = knowledgeState(card); const z = missionOfConcept(c.id)?.zoneId; return (
              <tr key={c.id} className="border-t border-line/60"><td className="py-2 pr-3 font-medium">{c.title}</td><td className="pr-3 text-dim">{z ? zoneById(z).index : ''}</td><td className="pr-3"><KBadge state={st} /></td><td className="pr-3 mono">{card!.reps}</td><td className="pr-3 mono">{card!.lapses}</td>
                <td className="pr-3 mono">{card!.seen ? Math.round((card!.correct / card!.seen) * 100) : 0} %</td><td className="pr-3 text-dim text-xs">{card!.lastReview ? new Date(card!.lastReview).toLocaleDateString('de-DE') : '—'}</td>
                <td className={`text-xs ${card!.due <= now ? 'text-warn font-semibold' : 'text-dim'}`}>{fmtDue(card!.due, now)} <span className="text-faint">(Intervall {fmtInterval(card!.intervalMin)})</span></td></tr>) })}</tbody></table>}
      </Panel>
    </div>
  )
}
