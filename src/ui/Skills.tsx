import { Lock, Check } from 'lucide-react'
import { useGame } from '../core/store'
import { SKILLS, skillProgress } from '../core/skills'
import { Icon, Panel } from './common'

const REQ = ['1 Konzept gelernt', '3 Konzepte gelernt', '2 Konzepte „Sicher“', '5 Konzepte „Sicher“ (oder alle des Bereichs)', '3 Konzepte „Langfristig beherrscht“']

export default function Skills() {
  const s = useGame(g => g.s)
  return (
    <div className="max-w-5xl">
      <div className="label">Skill Tree</div><h1 className="text-2xl font-bold mb-1">Kubernetes-Fachbereiche</h1>
      <p className="text-sm text-dim mb-5">Die ersten Stufen schaltest du durch Lernen frei, die späteren nur durch gefestigtes Wissen (bestandene Wiederholungen). So spiegelt der Baum deine tatsächliche Kompetenz.</p>
      <div className="grid md:grid-cols-2 gap-4">
        {SKILLS.map(sk => { const p = skillProgress(s, sk.id); return (
          <Panel key={sk.id} className="p-5">
            <div className="flex items-center gap-3 mb-1"><div className="w-10 h-10 rounded-xl bg-accent/10 border border-accent/40 text-accent flex items-center justify-center"><Icon name={sk.icon} size={20} /></div>
              <div className="flex-1"><div className="font-bold">{sk.name}</div><div className="text-xs text-faint">{sk.blurb}</div></div><div className="text-right"><div className="label">Stufe</div><div className="text-xl font-bold">{p.level}/5</div></div></div>
            <div className="text-xs text-dim mb-3">{p.total ? `${p.learned}/${p.total} Konzepte gelernt · ${p.secure} sicher · ${p.mastered} langfristig` : 'Noch keine Konzepte in diesem Bereich übertragen.'}</div>
            <div className="relative pl-4 border-l border-line space-y-2">
              {sk.nodes.map((n, i) => (
                <div key={i} className={`flex items-center gap-3 text-sm ${p.nodesUnlocked[i] ? '' : 'opacity-50'}`}>
                  <span className={`-ml-[26px] w-5 h-5 rounded-full border flex items-center justify-center bg-bg ${p.nodesUnlocked[i] ? 'border-accent text-accent' : 'border-line text-faint'}`}>{p.nodesUnlocked[i] ? <Check size={12} /> : <Lock size={10} />}</span>
                  <span className="font-semibold">{n}</span><span className="text-xs text-faint ml-auto text-right">{REQ[i]}</span>
                </div>))}
            </div>
          </Panel>) })}
      </div>
    </div>
  )
}
