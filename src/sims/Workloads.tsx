import { useRef, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Minus, Plus, RotateCcw, Skull, Tag } from 'lucide-react'
import { Md } from '../ui/common'
import { Terminal } from '../ui/tasks'
import { newSim, run, type SimState } from '../core/kubesim'

const short = (n: string) => n.split('-').slice(-2).join('-')

/** Selbstheilung & Selektor: Pods anklicken (löschen), skalieren, Label ändern */
export function RsSim() {
  const [st, setSt] = useState<SimState>(() => newSim({ deployments: [{ name: 'web', image: 'nginx:1.16', replicas: 3 }] }))
  const [log, setLog] = useState<string[]>(['ReplicaSet web-… hält 3 Pods mit dem Label app=web am Leben.'])
  const [, force] = useState(0)
  const doRun = (cmd: string, note: string) => { run(st, cmd); setLog(l => [note, ...l].slice(0, 5)); force(x => x + 1) }
  const rs = st.rs[0]
  const mine = st.pods.filter(p => p.owner === rs?.name)
  const orphans = st.pods.filter(p => !p.owner)
  const desired = st.deploys[0]?.replicas ?? 0
  return (
    <div className="panel p-4">
      <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
        <div className="mono text-xs"><span className="text-accent">ReplicaSet</span> {rs?.name} · Soll <b>{desired}</b> · Ist <b className={mine.length === desired ? 'text-ok' : 'text-warn'}>{mine.length}</b> · selector <span className="text-info">app=web</span></div>
        <div className="flex gap-2">
          <button className="btn" aria-label="Replikas verringern" onClick={() => desired > 0 && doRun(`kubectl scale deployment web --replicas=${desired - 1}`, `Soll → ${desired - 1}: überzählige Pods werden gelöscht.`)}><Minus size={14} /></button>
          <button className="btn" aria-label="Replikas erhöhen" onClick={() => desired < 6 && doRun(`kubectl scale deployment web --replicas=${desired + 1}`, `Soll → ${desired + 1}: fehlende Pods werden erzeugt.`)}><Plus size={14} /></button>
          <button className="btn" aria-label="Zurücksetzen" onClick={() => { setSt(newSim({ deployments: [{ name: 'web', image: 'nginx:1.16', replicas: 3 }] })); setLog(['Zurückgesetzt.']) }}><RotateCcw size={14} /></button>
        </div>
      </div>
      <div className="flex flex-wrap gap-2 min-h-[92px] p-3 rounded-xl border border-accent/30 bg-accent/5">
        <AnimatePresence>
          {mine.map(p => (
            <motion.div key={p.name} layout initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.4, opacity: 0 }} className="rounded-lg border border-ok/50 bg-ok/5 p-2 w-[116px]">
              <div className="mono text-[11px] text-ok">…{short(p.name)}</div>
              <div className="text-[10px] text-faint">{p.node} · app={p.labels.app}</div>
              <div className="flex gap-1 mt-1.5">
                <button title="Pod löschen (Absturz simulieren)" aria-label={`Pod ${short(p.name)} löschen`} className="btn px-1.5 py-0.5 text-[10px]" onClick={() => doRun(`kubectl delete pod ${p.name}`, `Pod …${short(p.name)} gelöscht → der ReplicaSet-Controller erzeugt sofort einen Ersatz.`)}><Skull size={12} /></button>
                <button title="Label app=web entfernen/ändern" aria-label={`Label von ${short(p.name)} ändern`} className="btn px-1.5 py-0.5 text-[10px]" onClick={() => doRun(`kubectl label pod ${p.name} app=debug --overwrite`, `Label von …${short(p.name)} geändert → passt nicht mehr zum Selektor: Pod wird freigegeben, ein neuer Pod entsteht.`)}><Tag size={12} /></button>
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
      {orphans.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2 items-center p-2 rounded-lg border border-warn/40 bg-warn/5">
          <span className="label text-warn">Außerhalb des ReplicaSets</span>
          {orphans.map(p => <span key={p.name} className="mono text-[11px] text-warn border border-warn/40 rounded px-1.5 py-0.5">…{short(p.name)} · app={p.labels.app}</span>)}
          <button className="btn text-[11px] px-2 py-0.5" onClick={() => doRun(`kubectl label pod ${orphans[0].name} app=web --overwrite`, 'Label zurückgesetzt → das ReplicaSet übernimmt den Pod wieder (Adoption) und löscht dafür einen überzähligen.')}>app=web zurücksetzen</button>
        </div>
      )}
      <ul className="mt-3 text-xs text-dim space-y-0.5">{log.map((l, i) => <li key={i} className={i === 0 ? 'text-ink' : 'opacity-70'}>› {l}</li>)}</ul>
    </div>
  )
}

/** Rolling-Update mit zwei ReplicaSets (vereinfacht für 4 Replikas, maxSurge = maxUnavailable = 25 %) */
const STEPS = [[4, 0], [4, 1], [3, 1], [3, 2], [2, 2], [2, 3], [1, 3], [1, 4], [0, 4]] as const
export function RolloutSim() {
  const [i, setI] = useState(0)
  const [rev, setRev] = useState<'fwd' | 'back'>('fwd')
  const [oldN, newN] = STEPS[i]
  const [from, to] = rev === 'fwd' ? ['nginx:1.16', 'nginx:1.17'] : ['nginx:1.17', 'nginx:1.16']
  const Row = ({ name, img, n, tone }: { name: string; img: string; n: number; tone: string }) => (
    <div className={`rounded-lg border p-2 ${tone}`}>
      <div className="mono text-[11px]">ReplicaSet <b>{name}</b> · {img} · Replikas {n}</div>
      <div className="flex gap-1.5 mt-1.5 min-h-[26px]">{Array.from({ length: n }).map((_, k) => <motion.i key={k} layout initial={{ scale: 0 }} animate={{ scale: 1 }} className="w-6 h-6 rounded-md border border-current/50 bg-current/10" />)}{n === 0 && <span className="text-[11px] text-faint self-center">bleibt als Verlauf erhalten (0 Replikas)</span>}</div>
    </div>
  )
  return (
    <div className="panel p-4">
      <div className="mono text-xs mb-2"><span className="text-accent">Deployment</span> web · Soll 4 · Template-Image: <b>{i === 0 ? from : to}</b></div>
      <div className="grid gap-2">
        <Row name="…6d4cf56db6" img={from} n={oldN} tone="border-line text-dim" />
        <Row name="…7f8b9c5d4" img={to} n={newN} tone="border-ok/50 text-ok" />
      </div>
      <div className="flex flex-wrap items-center gap-2 mt-3">
        <button className="btn btn-primary" onClick={() => setI(Math.min(STEPS.length - 1, i + 1))} disabled={i === STEPS.length - 1}>{i === 0 ? `Image ändern (${from} → ${to})` : 'Nächster Schritt'}</button>
        {i === STEPS.length - 1 && <button className="btn" onClick={() => { setRev(rev === 'fwd' ? 'back' : 'fwd'); setI(0) }}>Zurück-/Vorwärts-Update spielen</button>}
        <button className="btn btn-ghost" onClick={() => { setI(0); setRev('fwd') }}><RotateCcw size={14} />Reset</button>
        <span className="text-xs text-faint">Schritt {i}/{STEPS.length - 1} · Pods insgesamt: {oldN + newN} (kurzzeitig 5 = maxSurge)</span>
      </div>
      <p className="text-xs text-faint mt-2">Vereinfachte Darstellung: Der Deployment-Controller skaliert das neue ReplicaSet hoch und das alte herunter. Die genauen Schrittgrößen steuern <code>maxSurge</code>/<code>maxUnavailable</code> (Standard je 25 %).</p>
    </div>
  )
}

/** Anatomie eines Manifests – klickbare Bereiche */
interface Region { from: number; to: number; title: string; md: string }
const MANIFESTS: Record<string, { code: string; regions: Region[] }> = {
  pod: {
    code: 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: myapp-pod\n  labels:\n    app: myapp\n    type: front-end\nspec:\n  containers:\n    - name: nginx-container\n      image: nginx',
    regions: [
      { from: 1, to: 1, title: 'apiVersion', md: 'Version der API, in der das Objekt definiert ist. Für **Pod** ist es `v1` (Core-Gruppe).' },
      { from: 2, to: 2, title: 'kind', md: 'Welche Art Objekt entsteht: `Pod`, `ReplicaSet`, `Deployment`, `Service` … – **Groß-/Kleinschreibung zählt**.' },
      { from: 3, to: 7, title: 'metadata', md: 'Ein **Dictionary** (Schlüssel-Wert-Struktur) mit Daten *über* das Objekt: `name` (Pflicht) und `labels`. Labels sind frei wählbare Schlüssel-Wert-Paare – später die Grundlage für Selektoren.' },
      { from: 8, to: 11, title: 'spec', md: 'Die Spezifikation = **Soll-Zustand**. Beim Pod enthält sie die Liste (`-`) der `containers`, jeweils mit `name` und `image`.' },
    ],
  },
  rs: {
    code: 'apiVersion: apps/v1\nkind: ReplicaSet\nmetadata:\n  name: myapp-rs\n  labels:\n    app: myapp\nspec:\n  replicas: 3\n  selector:\n    matchLabels:\n      app: myapp\n  template:\n    metadata:\n      labels:\n        app: myapp\n    spec:\n      containers:\n        - name: nginx\n          image: nginx',
    regions: [
      { from: 1, to: 2, title: 'apps/v1 · ReplicaSet', md: 'ReplicaSet liegt in der API-Gruppe **`apps`**: `apiVersion: apps/v1`. (Die Quelle schreibt hier fälschlich `v1` und `ReplicationSet` – beides führt zu einem Fehler.)' },
      { from: 3, to: 6, title: 'metadata', md: 'Name und Labels **des ReplicaSets selbst**.' },
      { from: 8, to: 8, title: 'replicas', md: 'Soll-Anzahl der Pods. Gehört **unter `spec`**.' },
      { from: 9, to: 11, title: 'selector.matchLabels', md: 'Der **Selektor** sagt, welche Pods zu diesem ReplicaSet gehören. Er ist beim ReplicaSet **Pflicht** und muss zu den Template-Labels passen.' },
      { from: 12, to: 19, title: 'template', md: 'Die **Pod-Vorlage**: Hier steht, was das ReplicaSet erzeugt, wenn Pods fehlen. `template.metadata.labels` **muss** den `selector` erfüllen, sonst lehnt die API das Objekt ab.' },
    ],
  },
  deploy: {
    code: 'apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: nginx-deployment\n  labels:\n    app: nginx\nspec:\n  replicas: 4\n  selector:\n    matchLabels:\n      app: nginx\n  template:\n    metadata:\n      labels:\n        app: nginx\n    spec:\n      containers:\n      - name: nginx\n        image: nginx:1.16\n        ports:\n        - containerPort: 80',
    regions: [
      { from: 1, to: 2, title: 'apps/v1 · Deployment', md: 'Wie beim ReplicaSet: API-Gruppe `apps`, also `apps/v1`. Struktur ist fast identisch – nur `kind` unterscheidet sich.' },
      { from: 3, to: 6, title: 'metadata', md: 'Name und Labels des Deployments.' },
      { from: 8, to: 8, title: 'replicas', md: 'Gewünschte Pod-Anzahl – **innerhalb von `spec`**. Das Deployment reicht sie an sein ReplicaSet weiter.' },
      { from: 9, to: 11, title: 'selector', md: 'Welche Pods gehören dazu? Muss mit den Template-Labels übereinstimmen.' },
      { from: 12, to: 19, title: 'template', md: 'Die Pod-Vorlage. Wird **dieses Template** geändert (z. B. das Image), legt das Deployment ein **neues ReplicaSet** an – ein Rollout. Nur `replicas` zu ändern, erzeugt kein neues ReplicaSet.' },
      { from: 20, to: 21, title: 'ports.containerPort', md: '`containerPort` ist **dokumentierend** – er dokumentiert, welchen Port der Container bedient. Er öffnet den Port nicht und schränkt ihn auch nicht ein.' },
    ],
  },
}
export function YamlAnatomy({ variant = 'deploy' }: { variant?: string }) {
  const m = MANIFESTS[variant] ?? MANIFESTS.deploy
  const [sel, setSel] = useState<number | null>(null)
  const lines = m.code.split('\n')
  const active = sel === null ? null : m.regions[sel]
  return (
    <div className="panel p-4">
      <div className="label mb-2">Klicke auf einen Abschnitt</div>
      <div className="code p-0 overflow-hidden">
        {lines.map((l, i) => {
          const n = i + 1
          const ri = m.regions.findIndex(r => n >= r.from && n <= r.to)
          const on = active && n >= active.from && n <= active.to
          return <button key={i} onClick={() => ri >= 0 && setSel(m.regions.findIndex(r => n >= r.from && n <= r.to))} className={`flex w-full text-left px-3 ${on ? 'bg-accent/20' : 'hover:bg-white/5'}`}><span className="w-7 shrink-0 text-faint select-none">{n}</span><span className="whitespace-pre">{l}</span></button>
        })}
      </div>
      <div className="mt-3 text-sm min-h-[56px] rounded-lg border border-line p-3">
        {active ? <><b className="text-accent">{active.title}</b><div className="mt-1"><Md text={active.md} /></div></> : <span className="text-faint">Tipp: Jedes Kubernetes-Manifest hat die vier Felder <code>apiVersion</code>, <code>kind</code>, <code>metadata</code>, <code>spec</code>.</span>}
      </div>
    </div>
  )
}

/** Pod-Anatomie: was Container sich teilen */
export function PodAnatomy() {
  const [sel, setSel] = useState<'app' | 'side' | null>(null)
  const info = {
    app: '**Container „app“** (nginx): eigenes Dateisystem und eigener Prozessbaum. Lauscht auf Port 80 – für den Sidecar erreichbar unter `localhost:80`.',
    side: '**Container „log-sidecar“**: eigenes Image, eigener Prozess. Er erreicht „app“ über `localhost`, weil beide **dasselbe Netzwerk-Namespace** nutzen – und kann ein gemeinsames Volume lesen.',
  }
  return (
    <div className="panel p-4">
      <div className="rounded-2xl border-2 border-dashed border-accent/50 p-3 relative">
        <div className="mono text-[11px] text-accent mb-2">Pod · IP 10.244.1.7 (eine IP für alle Container) · läuft komplett auf <b>einem</b> Node</div>
        <div className="grid sm:grid-cols-2 gap-2">
          {(['app', 'side'] as const).map(k => (
            <button key={k} onClick={() => setSel(k)} className={`rounded-lg border p-3 text-left ${sel === k ? 'border-accent bg-accent/10' : 'border-line bg-raised hover:border-accent/50'}`}>
              <div className="mono text-sm">{k === 'app' ? 'app · nginx' : 'log-sidecar · busybox'}</div>
              <div className="text-[11px] text-faint">{k === 'app' ? 'Port 80' : 'liest Logs, ruft localhost:80'}</div>
            </button>
          ))}
        </div>
        <div className="mt-2 rounded-lg border border-info/40 bg-info/5 text-info text-[11px] px-2 py-1.5">Geteilt: Netzwerk (IP, Ports, localhost) · optionale Volumes · Lebenszyklus (zusammen geplant, gestartet, beendet)</div>
      </div>
      <div className="mt-3 text-sm min-h-[48px]">{sel ? <Md text={info[sel]} /> : <span className="text-faint">Klicke einen Container an.</span>}</div>
    </div>
  )
}

/** Freies kubectl-Labor im Theorieteil */
export function KubectlLab({ variant }: { variant?: string }) {
  const sim = useRef<SimState>(newSim(variant === 'empty' ? {} : { deployments: [{ name: 'nginx-depl', image: 'nginx', replicas: 1 }] }))
  const [lines, setLines] = useState<{ kind: 'in' | 'out' | 'err'; text: string }[]>([{ kind: 'out', text: 'Freies Labor: Probiere kubectl aus. Beispiele: kubectl get pods · kubectl create deployment web --image=nginx · kubectl scale deployment web --replicas=3 · kubectl get all' }])
  return (
    <div className="panel p-3">
      <Terminal lines={lines} placeholder="kubectl get pods" onCommand={raw => { const r = run(sim.current, raw); setLines(l => [...l, { kind: 'in', text: raw }, { kind: r.err ? 'err' : 'out', text: r.out }]) }} />
    </div>
  )
}
