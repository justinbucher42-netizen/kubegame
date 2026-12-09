import { useState } from 'react'
import { motion } from 'framer-motion'
import type { TheoryBlock } from '../core/types'
import { CALLOUT, Code, Md } from './common'
import { Diagram } from '../sims/Diagrams'

function Steps({ b }: { b: Extract<TheoryBlock, { t: 'steps' }> }) {
  const [i, setI] = useState(0)
  return (
    <div className="panel p-4 my-3">
      {b.title && <div className="label mb-3">{b.title}</div>}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="flex sm:flex-col gap-1.5 sm:w-56 shrink-0 overflow-x-auto">
          {b.steps.map((s, k) => (
            <button key={k} onClick={() => setI(k)} className={`text-left text-sm px-3 py-2 rounded-lg border whitespace-nowrap sm:whitespace-normal ${k === i ? 'border-accent bg-accent/10 text-accent' : k < i ? 'border-ok/30 text-dim' : 'border-line text-dim hover:border-accent/40'}`}>{s.title}</button>
          ))}
        </div>
        <motion.div key={i} initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }} className="flex-1 text-sm leading-relaxed text-dim"><Md text={b.steps[i].md} />
          <div className="mt-3 flex gap-2"><button className="btn" disabled={i === 0} onClick={() => setI(i - 1)}>Zurück</button><button className="btn btn-primary" disabled={i === b.steps.length - 1} onClick={() => setI(i + 1)}>Weiter</button></div>
        </motion.div>
      </div>
    </div>
  )
}

export function Block({ b }: { b: TheoryBlock }) {
  switch (b.t) {
    case 'text': return <p className="my-3 leading-relaxed text-[15px] text-ink/90"><Md text={b.md} /></p>
    case 'callout': { const c = CALLOUT[b.kind]; const I = c.icon
      return (
        <div className={`my-3 rounded-xl border p-4 ${c.cls}`}>
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider mb-1.5 text-dim"><I size={15} />{b.title ?? c.label}<span className="font-normal normal-case tracking-normal text-faint">· {c.label}</span></div>
          <div className="text-sm leading-relaxed text-ink/90"><Md text={b.md} /></div>
        </div>
      ) }
    case 'code': return <Code code={b.code} lang={b.lang} caption={b.caption} />
    case 'diagram': return <div className="my-4"><Diagram id={b.id} variant={b.variant} />{b.caption && <div className="text-xs text-faint mt-1.5">{b.caption}</div>}</div>
    case 'compare': return (
      <div className="my-4 overflow-x-auto panel">
        <table className="w-full text-sm"><thead><tr>{b.head.map(h => <th key={h} className="label text-left px-4 py-2.5 border-b border-line">{h}</th>)}</tr></thead>
          <tbody>{b.rows.map((r, i) => <tr key={i} className="border-b border-line/60 last:border-0">{r.map((c, k) => <td key={k} className={`px-4 py-2.5 align-top ${k === 0 ? 'mono text-accent whitespace-nowrap' : 'text-dim'}`}><Md text={c} /></td>)}</tr>)}</tbody></table>
        {b.caption && <div className="text-xs text-faint px-4 pb-2">{b.caption}</div>}
      </div>) 
    case 'steps': return <Steps b={b} />
  }
}
