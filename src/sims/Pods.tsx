import { useMemo, useState } from 'react'
import { Md } from '../ui/common'
import { newSim, run } from '../core/kubesim'
import type { ImageDef } from '../core/types'

const Chip = ({ on, children, onClick }: { on: boolean; children: React.ReactNode; onClick: () => void }) => (
  <button onClick={onClick} className={`btn text-[11px] ${on ? 'btn-primary' : ''}`}>{children}</button>
)
const Box = ({ title, tone = 'idle', children }: { title: string; tone?: 'idle' | 'ok' | 'bad' | 'warn'; children: React.ReactNode }) => (
  <div className={`rounded-lg border p-2.5 min-w-[9rem] flex-1 ${tone === 'ok' ? 'border-ok/50 bg-ok/5' : tone === 'bad' ? 'border-bad/50 bg-bad/5' : tone === 'warn' ? 'border-warn/50 bg-warn/5' : 'border-line bg-black/20'}`}>
    <div className="label mb-1">{title}</div>{children}
  </div>
)
const Pre = ({ s }: { s: string }) => <pre className="font-mono text-[11px] text-ink whitespace-pre-wrap break-words overflow-x-auto">{s}</pre>
const tone = (s: string) => /Running$|Completed/.test(s.split('\n')[1]?.trim().split(/\s+/)[2] ?? '') && /\s(\d+)\/\1\s/.test(s) ? 'ok' as const : /Error|CrashLoop|Init:|0\/|1\/2/.test(s) ? 'bad' as const : 'warn' as const

/** Fügt Dateien in einen frischen Simulator ein, führt Befehle aus und gibt die Ausgaben zurück. */
const exec = (files: Record<string, string>, images: Record<string, ImageDef>, services: { name: string; port: number; targetPort?: number; selector: Record<string, string> }[], cmds: string[]) => {
  const f: Record<string, { text: string; kind: 'Pod' }> = {}
  for (const k of Object.keys(files)) f[k] = { text: files[k], kind: 'Pod' }
  const st = newSim({ files: f, images, services } as never)
  return cmds.map(c => run(st, c).out)
}

// ---------- Pod-Container teilen Netzwerk und Volumes ----------
export const podShareYaml = (mountShipper: boolean, second: 'tail' | 'nginx') =>
  `apiVersion: v1\nkind: Pod\nmetadata:\n  name: web-logger\nspec:\n  volumes:\n  - name: logs\n    emptyDir: {}\n  containers:\n  - name: app\n    image: nginx\n    volumeMounts:\n    - name: logs\n      mountPath: /var/log\n  - name: shipper\n    image: ${second === 'nginx' ? 'nginx' : 'busybox'}\n${second === 'nginx' ? '' : '    command: ["sh", "-c", "tail -F /var/log/app.log"]\n'}${mountShipper ? '    volumeMounts:\n    - name: logs\n      mountPath: /var/log\n' : ''}`
export const podShareRun = (mountShipper: boolean, second: 'tail' | 'nginx') =>
  exec({ 'p.yml': podShareYaml(mountShipper, second) }, {}, [], ['kubectl apply -f p.yml', 'sleep 20', 'kubectl get pods', 'kubectl logs web-logger -c shipper'])

export function PodShare() {
  const [mount, setMount] = useState(true)
  const [second, setSecond] = useState<'tail' | 'nginx'>('tail')
  const [o, setO] = useState<string[]>(() => podShareRun(true, 'tail'))
  const pick = (m: boolean, s: 'tail' | 'nginx') => { setMount(m); setSecond(s); setO(podShareRun(m, s)) }
  const yaml = useMemo(() => podShareYaml(mount, second), [mount, second])
  return (
    <div className="panel p-4 text-xs">
      <div className="flex flex-wrap gap-2 mb-2 items-center">
        <span className="label">Volume im Sidecar</span>
        <Chip on={mount} onClick={() => pick(true, second)}>gemountet</Chip>
        <Chip on={!mount} onClick={() => pick(false, second)}>fehlt</Chip>
      </div>
      <div className="flex flex-wrap gap-2 mb-3 items-center">
        <span className="label">zweiter Container</span>
        <Chip on={second === 'tail'} onClick={() => pick(mount, 'tail')}>busybox · tail -F</Chip>
        <Chip on={second === 'nginx'} onClick={() => pick(mount, 'nginx')}>nginx (Port 80 – wie die App)</Chip>
      </div>
      <div className="flex flex-wrap gap-2">
        <Box title="Pod-Manifest"><Pre s={yaml} /></Box>
        <Box title="kubectl get pods" tone={tone(o[2])}><Pre s={o[2]} /></Box>
        <Box title="logs -c shipper"><Pre s={o[3] || '(leer)'} /></Box>
      </div>
      <p className="mt-2 text-dim"><Md text={second === 'nginx' ? 'Beide Container teilen **einen Netzwerk-Namespace**: Der zweite nginx findet Port 80 belegt (`address already in use`) und stürzt ab – jeder Port gilt pro **Pod** nur einmal.'
          : mount ? 'Das gemeinsame `emptyDir` verbindet die Dateisysteme: Der Sidecar liest, was die App schreibt.'
            : 'Ohne `volumeMount` hat der Sidecar **sein eigenes** Dateisystem: Die Datei, die die App schreibt, existiert für ihn nicht.'} /></p>
    </div>
  )
}

// ---------- InitContainers ----------
export const initYaml = `apiVersion: v1\nkind: Pod\nmetadata:\n  name: myapp-pod\n  labels:\n    app: myapp\nspec:\n  containers:\n  - name: myapp-container\n    image: busybox:1.28\n    command: ['sh', '-c', 'echo The app is running! && sleep 3600']\n  initContainers:\n  - name: init-myservice\n    image: busybox:1.28\n    command: ['sh', '-c', 'until nslookup myservice; do echo waiting for myservice; sleep 2; done;']\n  - name: init-mydb\n    image: busybox:1.28\n    command: ['sh', '-c', 'until nslookup mydb; do echo waiting for mydb; sleep 2; done;']\n`
export const initRun = (svc: boolean, db: boolean, wait: number) => {
  const services = [...(svc ? [{ name: 'myservice', port: 80, selector: { app: 'myapp' } }] : []), ...(db ? [{ name: 'mydb', port: 3306, selector: { app: 'myapp' } }] : [])]
  return exec({ 'p.yml': initYaml }, {}, services, ['kubectl apply -f p.yml', ...(wait ? [`sleep ${wait}`] : []), 'kubectl get pods', 'kubectl logs myapp-pod -c init-mydb'])
}
export function InitFlow() {
  const [svc, setSvc] = useState(false)
  const [db, setDb] = useState(false)
  const [wait, setWait] = useState(10)
  const o = useMemo(() => initRun(svc, db, wait), [svc, db, wait])
  const get = o[o.length - 2]
  const log = o[o.length - 1]
  return (
    <div className="panel p-4 text-xs">
      <div className="flex flex-wrap gap-2 mb-2 items-center">
        <span className="label">Dienste existieren</span>
        <Chip on={svc} onClick={() => setSvc(v => !v)}>myservice {svc ? '✓' : '✗'}</Chip>
        <Chip on={db} onClick={() => setDb(v => !v)}>mydb {db ? '✓' : '✗'}</Chip>
      </div>
      <label className="flex flex-wrap items-center gap-2 mb-3">
        <span className="label">vergangene Zeit</span>
        <input type="range" min={0} max={60} step={5} value={wait} onChange={e => setWait(+e.target.value)} className="w-40 accent-cyan-400" aria-label="Zeit in Sekunden" />
        <span className="font-mono">{wait} s</span>
      </label>
      <div className="flex flex-wrap gap-2">
        <Box title="kubectl get pods" tone={tone(get)}><Pre s={get} /></Box>
        <Box title="logs myapp-pod -c init-mydb"><Pre s={log.split('\n').slice(-4).join('\n') || '(noch nicht gestartet)'} /></Box>
      </div>
      <p className="mt-2 text-dim"><Md text={!svc ? '`Init:0/2` – der **erste** initContainer wartet auf `myservice`; die App und der zweite initContainer bleiben unberührt.'
          : !db ? '`Init:1/2` – der erste Schritt ist beendet (Exit 0), jetzt wartet `init-mydb`. Reihenfolge: strikt nacheinander.'
            : 'Beide Dienste sind auflösbar: Beide initContainers enden mit Exit 0, danach startet die App (`Running`).'} /></p>
    </div>
  )
}

// ---------- Probes ----------
export const probeYaml = (live: boolean, ready: boolean, startup: boolean) =>
  `apiVersion: v1\nkind: Pod\nmetadata:\n  name: webapp\n  labels:\n    app: webapp\nspec:\n  containers:\n  - name: webapp\n    image: webapp\n    ports:\n    - containerPort: 8080\n${startup ? '    startupProbe:\n      httpGet:\n        path: /healthz\n        port: 8080\n      periodSeconds: 10\n      failureThreshold: 12\n' : ''}${live ? '    livenessProbe:\n      httpGet:\n        path: /healthz\n        port: 8080\n      periodSeconds: 5\n      failureThreshold: 3\n' : ''}${ready ? '    readinessProbe:\n      httpGet:\n        path: /ready\n        port: 8080\n      periodSeconds: 5\n' : ''}`
export const probeRun = (live: boolean, ready: boolean, startup: boolean, delay: number, breakAfter: number, t: number) => {
  const img: ImageDef = { entrypoint: ['python', 'app.py'], server: true, http: { port: 8080, routes: { '/': { status: 200, body: 'hello' }, '/healthz': { status: 200, body: 'ok' }, '/ready': { status: 200, body: 'ok' } }, startDelay: delay || undefined, breakAfter: breakAfter || undefined } }
  const o = exec({ 'p.yml': probeYaml(live, ready, startup) }, { webapp: img }, [{ name: 'web', port: 80, targetPort: 8080, selector: { app: 'webapp' } }],
    ['kubectl apply -f p.yml', `sleep ${t}`, 'kubectl get pods', 'kubectl describe svc web', 'kubectl describe pod webapp'])
  const ep = (o[3].match(/Endpoints:\s*(.*)/)?.[1] ?? '').trim()
  const ev = o[4].split('Events:')[1]?.split('\n').filter(l => l.trim() && !/^\s*(Type|----)/.test(l)).slice(-4).join('\n') ?? ''
  return { pods: o[2], endpoints: ep, events: ev }
}
export function ProbeSim() {
  const [live, setLive] = useState(false)
  const [ready, setReady] = useState(false)
  const [startup, setStartup] = useState(false)
  const [delay, setDelay] = useState(60)
  const [broken, setBroken] = useState(0)
  const [t, setT] = useState(30)
  const r = useMemo(() => probeRun(live, ready, startup, delay, broken, t), [live, ready, startup, delay, broken, t])
  return (
    <div className="panel p-4 text-xs">
      <div className="flex flex-wrap gap-2 mb-2 items-center">
        <span className="label">Probes</span>
        <Chip on={live} onClick={() => setLive(v => !v)}>liveness</Chip>
        <Chip on={ready} onClick={() => setReady(v => !v)}>readiness</Chip>
        <Chip on={startup} onClick={() => setStartup(v => !v)}>startup</Chip>
      </div>
      <div className="flex flex-wrap gap-2 mb-2 items-center">
        <span className="label">Start dauert</span>
        {[0, 20, 60].map(d => <Chip key={d} on={delay === d} onClick={() => setDelay(d)}>{d ? `${d} s` : 'sofort'}</Chip>)}
        <span className="label ml-2">hängt sich auf</span>
        {[0, 60].map(b => <Chip key={b} on={broken === b} onClick={() => setBroken(b)}>{b ? `nach ${b} s` : 'nie'}</Chip>)}
      </div>
      <label className="flex flex-wrap items-center gap-2 mb-3">
        <span className="label">vergangene Zeit</span>
        <input type="range" min={0} max={240} step={10} value={t} onChange={e => setT(+e.target.value)} className="w-40 accent-cyan-400" aria-label="Zeit in Sekunden" />
        <span className="font-mono">{t} s</span>
      </label>
      <div className="flex flex-wrap gap-2">
        <Box title="kubectl get pods" tone={tone(r.pods)}><Pre s={r.pods} /></Box>
        <Box title="Service-Endpoints" tone={r.endpoints && !r.endpoints.includes('none') ? 'ok' : 'warn'}><Pre s={r.endpoints || '(keine)'} /></Box>
        <Box title="Events (letzte)"><Pre s={r.events || '(keine)'} /></Box>
      </div>
      <p className="mt-2 text-dim"><Md text={!live && !ready && !startup ? 'Ohne Probes sieht Kubernetes nur, dass der **Prozess** läuft: Ein hängender oder noch startender Container gilt als gesund und bekommt Verkehr.'
          : startup ? 'Die **Startup-Probe** hält Liveness und Readiness zurück, bis die App erstmals antwortet – lange Starts führen nicht zum Neustart.'
            : live && delay > 20 ? 'Die Liveness-Probe schlägt während des langsamen Starts fehl und tötet den Container immer wieder (Exit 137) – hier hilft eine **Startup-Probe**.'
              : ready ? 'Readiness steuert nur die **Endpoints**: Nicht bereit = kein Verkehr, aber **kein** Neustart.' : 'Liveness startet bei dreimaligem Fehlschlag in Folge **neu**.'} /></p>
    </div>
  )
}
