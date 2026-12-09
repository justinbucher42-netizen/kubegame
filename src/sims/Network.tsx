import { useState } from 'react'
import { motion } from 'framer-motion'
import { Md } from '../ui/common'

interface P { name: string; ip: string; labels: Record<string, string> }
const PODS: P[] = [
  { name: 'myapp-1', ip: '10.244.1.3', labels: { app: 'myapp', type: 'front-end' } },
  { name: 'myapp-2', ip: '10.244.2.4', labels: { app: 'myapp', type: 'front-end' } },
  { name: 'myapp-3', ip: '10.244.1.5', labels: { app: 'myapp', type: 'back-end' } },
  { name: 'other-1', ip: '10.244.2.6', labels: { app: 'other' } },
]
const SELECTORS: Record<string, Record<string, string>> = {
  'app=myapp': { app: 'myapp' },
  'app=myapp, type=front-end': { app: 'myapp', type: 'front-end' },
  'app=wrong': { app: 'wrong' },
}
type SvcType = 'ClusterIP' | 'NodePort' | 'LoadBalancer'

/** Service-Simulator: Selektor → Endpoints, Port-Kette, Servicetyp-Schichten */
export function SvcSim({ variant }: { variant?: string }) {
  const [sel, setSel] = useState('app=myapp')
  const [type, setType] = useState<SvcType>(variant === 'clusterip' ? 'ClusterIP' : 'NodePort')
  const [port, setPort] = useState(80); const [target, setTarget] = useState(80); const [nodePort, setNodePort] = useState(30008)
  const [dead, setDead] = useState<string[]>([])
  const [hits, setHits] = useState<{ pod: string; n: number }[]>([])
  const eps = PODS.filter(p => !dead.includes(p.name) && Object.entries(SELECTORS[sel]).every(([k, v]) => p.labels[k] === v))
  const send = () => {
    if (!eps.length) { setHits([{ pod: '— keine Endpoints: Verbindung scheitert —', n: 1 }, ...hits].slice(0, 6)); return }
    const pick = eps[Math.floor(Math.random() * eps.length)]
    setHits([{ pod: `${pick.name} (${pick.ip}:${target})`, n: 1 }, ...hits].slice(0, 6))
  }
  const entry = [
    `Pod → ClusterIP:${port}`,
    ...(type !== 'ClusterIP' ? [`Client → <Node-IP>:${nodePort}`] : []),
    ...(type === 'LoadBalancer' ? ['Client → LB-Adresse (Cloud)'] : []),
  ]
  return (
    <div className="panel p-4">
      <div className="flex flex-wrap gap-3 text-xs mb-3">
        <div><div className="label mb-1">selector</div><div className="flex gap-1 flex-wrap">{Object.keys(SELECTORS).map(k => <button key={k} className={`btn text-[11px] ${sel === k ? 'btn-primary' : ''}`} onClick={() => setSel(k)}>{k}</button>)}</div></div>
        <div><div className="label mb-1">type</div><div className="flex gap-1">{(['ClusterIP', 'NodePort', 'LoadBalancer'] as SvcType[]).map(t => <button key={t} className={`btn text-[11px] ${type === t ? 'btn-primary' : ''}`} onClick={() => setType(t)}>{t}</button>)}</div></div>
        <label className="flex flex-col gap-1">port<input aria-label="port" type="number" className="field w-20" value={port} onChange={e => setPort(Number(e.target.value))} /></label>
        <label className="flex flex-col gap-1">targetPort<input aria-label="targetPort" type="number" className="field w-24" value={target} onChange={e => setTarget(Number(e.target.value))} /></label>
        {type !== 'ClusterIP' && <label className="flex flex-col gap-1">nodePort (30000–32767)<input aria-label="nodePort" type="number" className={`field w-28 ${nodePort < 30000 || nodePort > 32767 ? 'border-bad' : ''}`} value={nodePort} onChange={e => setNodePort(Number(e.target.value))} /></label>}
      </div>
      {type !== 'ClusterIP' && (nodePort < 30000 || nodePort > 32767) && <div className="text-xs text-bad mb-2">Ungültig: nodePort muss im Bereich 30000–32767 liegen (Standard-Bereich).</div>}
      <div className="grid sm:grid-cols-2 gap-3">
        <div>
          <div className="label mb-1">Einstiegspunkte</div>
          <ul className="mono text-[11.5px] space-y-1">{entry.map(e => <li key={e} className="border border-line rounded px-2 py-1">{e}</li>)}</ul>
          <div className="mono text-[11px] text-dim mt-2">Kette: {type !== 'ClusterIP' ? `NodePort ${nodePort} → ` : ''}Service-Port {port} → Pod-Port {target}</div>
          <button className="btn btn-primary mt-3" onClick={send}>Anfrage senden</button>
          <ul className="mt-2 text-xs text-dim space-y-0.5">{hits.map((h, i) => <li key={i} className={i === 0 ? 'text-ink' : 'opacity-60'}>› {h.pod}</li>)}</ul>
        </div>
        <div>
          <div className="label mb-1">Pods (Endpoints = passende Labels, bereit) – klicke zum Entfernen/Hinzufügen</div>
          <div className="grid gap-1.5">
            {PODS.map(p => {
              const ok = eps.includes(p); const isDead = dead.includes(p.name)
              return (
                <motion.button key={p.name} layout onClick={() => setDead(isDead ? dead.filter(d => d !== p.name) : [...dead, p.name])} className={`text-left rounded-lg border px-2 py-1.5 ${isDead ? 'opacity-40 line-through border-line' : ok ? 'border-ok/60 bg-ok/10' : 'border-line bg-raised'}`}>
                  <span className="mono text-[11.5px]">{p.name}</span> <span className="text-[10.5px] text-faint">{p.ip} · {Object.entries(p.labels).map(([k, v]) => `${k}=${v}`).join(', ')}</span>
                  <span className="float-right text-[10.5px]">{isDead ? 'ausgefallen' : ok ? 'Endpoint ✓' : 'kein Treffer'}</span>
                </motion.button>
              )
            })}
          </div>
        </div>
      </div>
      <p className="text-xs text-faint mt-3">Die Verteilung auf Endpoints ist implementierungsabhängig (hier zufällig dargestellt) – verlasse dich nicht auf eine bestimmte Reihenfolge.</p>
    </div>
  )
}

/** Namespace-DNS: wer erreicht wen mit welchem Namen? */
const NAMES = ['db-service', 'db-service.dev', 'db-service.prod', 'db-service.dev.svc.cluster.local', 'db-service.Dev']
export function NsDns() {
  const [from, setFrom] = useState<'dev' | 'prod'>('dev')
  const [name, setName] = useState(NAMES[0])
  const parts = name.split('.')
  let res: { ok: boolean; md: string }
  if (/[A-Z]/.test(name)) res = { ok: false, md: 'Namespace-Namen sind **DNS-Labels (kleingeschrieben)** – `Dev` kann nicht existieren, der Name löst nicht auf.' }
  else if (parts.length === 1) res = { ok: true, md: `Der Kurzname löst im **eigenen Namespace** auf: \`db-service.${from}.svc.cluster.local\` → der Service in **${from}**.` }
  else if (parts.length === 2) res = { ok: true, md: `\`db-service.${parts[1]}\` adressiert gezielt den Service im Namespace **${parts[1]}** – auch von **${from}** aus (cluster-übergreifend nutzbar).` }
  else res = { ok: true, md: `Der volle Name (**FQDN**) \`${name}\` adressiert eindeutig den Service in **${parts[1]}**, von überall im Cluster.` }
  return (
    <div className="panel p-4">
      <div className="flex flex-wrap gap-4 text-xs mb-3">
        <div><div className="label mb-1">Aufrufer-Pod läuft in Namespace</div><div className="flex gap-1">{(['dev', 'prod'] as const).map(n => <button key={n} className={`btn ${from === n ? 'btn-primary' : ''}`} onClick={() => setFrom(n)}>{n}</button>)}</div></div>
        <div><div className="label mb-1">Pod ruft auf …</div><div className="flex gap-1 flex-wrap">{NAMES.map(n => <button key={n} className={`btn mono text-[11px] ${name === n ? 'btn-primary' : ''}`} onClick={() => setName(n)}>{n}</button>)}</div></div>
      </div>
      <div className="grid grid-cols-2 gap-3 mb-3">
        {(['dev', 'prod'] as const).map(n => <div key={n} className={`rounded-xl border p-2 ${from === n ? 'border-accent/60' : 'border-line'}`}><div className="label">Namespace {n}</div><div className="mono text-[11px] mt-1">Pod (Aufrufer){from === n ? ' ◀' : ''}</div><div className="mono text-[11px] text-info">Service db-service</div></div>)}
      </div>
      <div className={`rounded-lg border p-3 text-sm ${res.ok ? 'border-ok/50 bg-ok/10' : 'border-bad/50 bg-bad/10'}`}><Md text={res.md} /></div>
    </div>
  )
}
