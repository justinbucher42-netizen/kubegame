import { useState } from 'react'
import { motion } from 'framer-motion'
import type { CompId } from '../core/types'

export const COMP: Record<CompId, { name: string; x: number; y: number; w: number; h: number; plane: 'cp' | 'wk' | 'ext'; role: string; talks: string }> = {
  kubectl: { name: 'kubectl', x: 20, y: 14, w: 110, h: 36, plane: 'ext', role: 'CLI-Client. Sendet REST-Anfragen an den API-Server.', talks: 'kube-apiserver' },
  api: { name: 'kube-apiserver', x: 165, y: 100, w: 120, h: 46, plane: 'cp', role: 'Zentrales Gateway: authentifiziert, validiert, liest/schreibt etcd. Alle anderen reden mit ihm.', talks: 'etcd, Scheduler, Controller-Manager, kubelet, kubectl' },
  etcd: { name: 'etcd', x: 30, y: 100, w: 100, h: 46, plane: 'cp', role: 'Verteilter Key-Value-Store: der gesamte Cluster-Zustand.', talks: 'nur kube-apiserver' },
  sched: { name: 'kube-scheduler', x: 40, y: 205, w: 140, h: 46, plane: 'cp', role: 'Wählt für Pods ohne Node einen passenden Node (filtern, bewerten). Startet nichts.', talks: 'kube-apiserver' },
  cm: { name: 'controller-manager', x: 215, y: 205, w: 170, h: 46, plane: 'cp', role: 'Bündelt Controller (Node, Replication, …), die den Soll-Zustand herstellen.', talks: 'kube-apiserver' },
  kubelet: { name: 'kubelet', x: 465, y: 100, w: 110, h: 46, plane: 'wk', role: 'Node-Agent: registriert den Node, lässt Container starten, meldet Status.', talks: 'kube-apiserver, Container Runtime' },
  runtime: { name: 'Container Runtime', x: 600, y: 100, w: 130, h: 46, plane: 'wk', role: 'Zieht Images, startet/stoppt Container (containerd, CRI-O …).', talks: 'kubelet (über CRI)' },
  pod: { name: 'Pods', x: 465, y: 205, w: 110, h: 46, plane: 'wk', role: 'Die laufenden Container deiner Anwendung.', talks: 'Pod-Netz, Services' },
  proxy: { name: 'kube-proxy', x: 600, y: 205, w: 130, h: 46, plane: 'wk', role: 'Pflegt Netzwerkregeln für Services (z. B. iptables).', talks: 'kube-apiserver (beobachtet Services)' },
}
const EDGES: [CompId, CompId][] = [['kubectl', 'api'], ['api', 'etcd'], ['api', 'sched'], ['api', 'cm'], ['api', 'kubelet'], ['kubelet', 'runtime'], ['runtime', 'pod'], ['proxy', 'api'], ['kubelet', 'pod']]
const ctr = (c: CompId) => ({ x: COMP[c].x + COMP[c].w / 2, y: COMP[c].y + COMP[c].h / 2 })

interface Props {
  active?: CompId[]
  edge?: [CompId, CompId] | null
  onPick?: (c: CompId) => void
  explorer?: boolean
  wrong?: CompId | null
  correct?: CompId | null
  dim?: CompId[]
}
export default function ClusterDiagram({ active = [], edge = null, onPick, explorer, wrong, correct, dim = [] }: Props) {
  const [sel, setSel] = useState<CompId | null>(null)
  const pick = (c: CompId) => { setSel(c); onPick?.(c) }
  const isEdge = (a: CompId, b: CompId) => !!edge && ((edge[0] === a && edge[1] === b) || (edge[0] === b && edge[1] === a))
  return (
    <div>
      <svg viewBox="0 0 760 290" className="w-full h-auto select-none" role="img" aria-label="Kubernetes-Clusterarchitektur">
        <rect x="12" y="68" width="395" height="200" rx="14" fill="rgba(56,189,248,.04)" stroke="#1c2b40" />
        <text x="26" y="88" className="fill-faint" fontSize="11" letterSpacing="2" fontWeight="700">CONTROL PLANE</text>
        <rect x="440" y="68" width="308" height="200" rx="14" fill="rgba(52,211,153,.035)" stroke="#1c2b40" />
        <text x="454" y="88" className="fill-faint" fontSize="11" letterSpacing="2" fontWeight="700">WORKER NODE</text>
        {EDGES.map(([a, b], i) => {
          const A = ctr(a), B = ctr(b); const on = isEdge(a, b)
          return <line key={i} x1={A.x} y1={A.y} x2={B.x} y2={B.y} stroke={on ? 'rgb(var(--accent-rgb))' : '#27405f'} strokeWidth={on ? 2.5 : 1.3} className={on ? 'flow-line' : ''} />
        })}
        {(Object.keys(COMP) as CompId[]).map(id => {
          const c = COMP[id]; const isActive = active.includes(id) || sel === id && explorer
          const color = id === wrong ? '#fb7185' : id === correct ? '#34d399' : isActive ? 'rgb(var(--accent-rgb))' : '#2a4262'
          return (
            <g key={id} onClick={() => pick(id)} style={{ cursor: onPick || explorer ? 'pointer' : 'default' }} opacity={dim.includes(id) ? 0.35 : 1}
               tabIndex={onPick || explorer ? 0 : -1} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') pick(id) }} role={onPick ? 'button' : undefined} aria-label={c.name}>
              <motion.rect x={c.x} y={c.y} width={c.w} height={c.h} rx="10" fill="#0d1624" stroke={color} strokeWidth={isActive || id === wrong || id === correct ? 2 : 1.2}
                animate={isActive ? { filter: ['drop-shadow(0 0 0px rgba(34,211,238,0))', 'drop-shadow(0 0 10px rgba(34,211,238,.6))', 'drop-shadow(0 0 0px rgba(34,211,238,0))'] } : {}} transition={{ repeat: Infinity, duration: 1.6 }} />
              <text x={c.x + c.w / 2} y={c.y + c.h / 2 + 4} textAnchor="middle" fontSize="12.5" fontWeight="600" className="fill-ink">{c.name}</text>
            </g>
          )
        })}
      </svg>
      {explorer && (
        <div className="panel p-4 mt-2 min-h-[84px]">
          {sel ? (
            <div><div className="font-semibold text-accent">{COMP[sel].name} <span className="label ml-2">{COMP[sel].plane === 'cp' ? 'Control Plane' : COMP[sel].plane === 'wk' ? 'Worker' : 'Client'}</span></div>
              <p className="text-sm text-dim mt-1">{COMP[sel].role}</p>
              <p className="text-xs text-faint mt-1">Spricht mit: {COMP[sel].talks}</p></div>
          ) : <p className="text-sm text-faint">Klicke auf eine Komponente.</p>}
        </div>
      )}
    </div>
  )
}
