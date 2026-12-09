/**
 * Pod-Laufzeit mit Zeitverlauf (Sektor 9): mehrere Container je Pod, initContainers (nacheinander), native Sidecars,
 * Liveness-/Readiness-/Startup-Probes, restartPolicy mit Backoff, gemeinsames localhost und gemeinsame Volumes (emptyDir).
 * Der Zustand wird sekundengenau aus der virtuellen Uhr `st.t` fortgeschrieben (jedes Kommando = 9 s, `sleep N` = N s).
 */
import type { SimState, SPod } from './kubesim'
import { resolveEnv, mountFiles, runContainer, execIn, DEFAULT_IMAGES, type RunResult, type Host, type CfgLookup } from './config'
import { asList, asMap, str, type CSpec, type ProbeSpec, type YMap } from './sched'
import type { ImageDef } from './types'

export interface CRt {
  name: string; init: boolean; state: 'waiting' | 'running' | 'terminated'; reason?: string; msg?: string
  startedAt: number; finishedAt?: number; exit?: number; restarts: number; crashes: number; ready: boolean; started: boolean; everStarted: boolean
  out: string[]; prevOut?: string[]; next: number; run?: RunResult; fxDone: number
  fails: { live: number; ready: number; startup: number }; succ: number; env: Record<string, string>; app: boolean
  /** unbekanntes Image ohne command: Ausgabe liefert der allgemeine Log-Generator */ generic?: boolean
  /** Exit-Code der vorherigen Ausführung (für „Last State“) */ lastExit?: number
}
export interface RichRt { t: number; cs: CRt[]; vols: Record<string, Record<string, string>>; priv: Record<string, Record<string, string>>; phase: 'Init' | 'Running'; failed?: boolean; last?: string }
export interface PodCtx { L: CfgLookup }

const baseName = (img: string) => img.split('/').pop()!.split(':')[0]
const RICH_DEFAULTS: Record<string, ImageDef> = {
  nginx: { entrypoint: ['nginx'], server: true, http: { port: 80, routes: { '/': { status: 200, body: 'Welcome to nginx!' } } } },
}
const defOf = (st: SimState, image: string): ImageDef | undefined => st.images[baseName(image)] ?? RICH_DEFAULTS[baseName(image)] ?? DEFAULT_IMAGES[baseName(image)]
const backoff = (n: number) => Math.min(300, 10 * 2 ** Math.max(0, n - 1))
const PER = (spec: { ics?: CSpec[]; cs?: CSpec[] }) => ({ inits: spec.ics ?? [], apps: spec.cs ?? [] })
const pev = (st: SimState, now: number, type: 'Normal' | 'Warning', reason: string, p: SPod, msg: string) => {
  const obj = `pod/${p.name}`
  if (st.events.some(e => e.obj === obj && e.reason === reason && e.msg === msg)) return
  st.events.push({ t: now, type, reason, obj, from: 'kubelet', msg })
}

// ---------- Dateisystem ----------
const rel = (m: { path: string }, p: string) => (p === m.path ? '' : p.startsWith(m.path + '/') ? p.slice(m.path.length + 1) : null)
function view(st: SimState, p: SPod, c: CSpec, rt: RichRt, ctx: PodCtx): Record<string, string> {
  const v: Record<string, string> = { ...mountFiles(p.ns, c.cfg, ctx.L) }
  for (const m of c.mounts) for (const [k, val] of Object.entries(rt.vols[m.vol] ?? {})) v[`${m.path}/${k}`] = val
  for (const [k, val] of Object.entries(rt.priv[c.name] ?? {})) v[k] = val
  void st
  return v
}
function write(rt: RichRt, c: CSpec, path: string, val: string | null) {
  for (const m of c.mounts) { const r = rel(m, path); if (r) { const d = (rt.vols[m.vol] ??= {}); if (val === null) delete d[r]; else d[r] = val; return } }
  if (c.cfg.some(m => rel(m, path) !== null)) return
  const d = (rt.priv[c.name] ??= {}); if (val === null) delete d[path]; else d[path] = val
}
function persist(rt: RichRt, c: CSpec, before: Record<string, string>, after: Record<string, string>) {
  for (const k of Object.keys(after)) if (before[k] !== after[k]) write(rt, c, k, after[k])
  for (const k of Object.keys(before)) if (!(k in after)) write(rt, c, k, null)
}

// ---------- Netzwerk ----------
const listenPorts = (c: CRt, d: ImageDef | undefined): number[] => (c.app && d ? [...(d.http ? [d.http.port] : []), ...(d.tcp ?? [])] : [])
function route(d: ImageDef | undefined, c: CRt, port: number, path: string, now: number): { ok: boolean; status?: number; body?: string } {
  if (c.state !== 'running' || !c.app || !d) return { ok: false }
  const elapsed = now - c.startedAt
  if (d.http && d.http.port === port) {
    if (elapsed < (d.http.startDelay ?? 0)) return { ok: false }
    if (d.http.breakAfter !== undefined && elapsed >= d.http.breakAfter && (d.http.breakPaths ?? ['/healthz']).includes(path)) return { ok: true, status: 500, body: 'Internal Server Error' }
    const r = d.http.routes?.[path] ?? d.http.routes?.['*']
    return { ok: true, status: r?.status ?? 404, body: r?.body ?? (r ? '' : '404 page not found') }
  }
  if ((d.tcp ?? []).includes(port)) return { ok: true, status: 200, body: '' }
  return { ok: false }
}
function hostFor(st: SimState, p: SPod, rt: RichRt, now: number, own?: { argv: string[] }): Host {
  const spec = p.spec!; const all = [...(spec.ics ?? []), ...(spec.cs ?? [])]
  return {
    dns: name => {
      const parts = name.split('.'); const sn = parts[0]; const ns = parts[1] ?? p.ns
      if (parts.length > 2 && !(parts[2] === 'svc')) return null
      const s = st.svcs.find(x => x.name === sn && x.ns === ns); return s ? { ip: s.clusterIP, fqdn: `${s.name}.${s.ns}.svc.cluster.local` } : null
    },
    net: (host, port, path) => {
      if (host === 'localhost' || host === '127.0.0.1' || host === p.ip) {
        for (const c of rt.cs) { if (c.init && !all.find(a => a.name === c.name)?.sidecar) continue; const r = route(defOf(st, all.find(a => a.name === c.name)?.image ?? ''), c, port, path, now); if (r.ok) return r }
        return { ok: false }
      }
      const s = st.svcs.find(x => x.name === host.split('.')[0] && x.ns === (host.split('.')[1] ?? p.ns)); if (!s) return { ok: false }
      const up = st.pods.some(q => q.ns === s.ns && !q.pending && !q.status && !q.unready && Object.entries(s.selector).every(([k, v]) => q.labels[k] === v))
      return up ? { ok: true, status: 200, body: 'OK' } : { ok: false }
    },
    ps: () => (own ? [`    1 root      0:00 ${own.argv.join(' ')}`] : []),
  }
}

// ---------- Probes ----------
function probeOnce(st: SimState, p: SPod, rt: RichRt, cs: CSpec, c: CRt, pr: ProbeSpec, now: number, ctx: PodCtx): { ok: boolean; msg: string } {
  const d = defOf(st, cs.image)
  const portNum = (s: string | undefined) => { const n = Number(s); return Number.isFinite(n) ? n : (cs.ports.find(x => x.name === s)?.port ?? 0) }
  if (pr.kind === 'exec') {
    const v = view(st, p, cs, rt, ctx)
    const r = execIn(pr.command ?? [], c.env, v, hostFor(st, p, rt, now, { argv: c.run?.argv ?? [] }))
    return { ok: r.exit === 0, msg: r.out.join('\n') }
  }
  const port = portNum(pr.port)
  if (pr.kind === 'tcpSocket') {
    const open = c.app && !!d && ((d.http && d.http.port === port && now - c.startedAt >= (d.http.startDelay ?? 0)) || (d.tcp ?? []).includes(port))
    return open ? { ok: true, msg: '' } : { ok: false, msg: `dial tcp ${p.ip}:${port}: connect: connection refused` }
  }
  const r = route(d, c, port, pr.path ?? '/', now)
  if (!r.ok) return { ok: false, msg: `Get "http://${p.ip}:${port}${pr.path ?? '/'}": dial tcp ${p.ip}:${port}: connect: connection refused` }
  const ok = (r.status ?? 0) >= 200 && (r.status ?? 0) < 400
  return { ok, msg: ok ? '' : `HTTP probe failed with statuscode: ${r.status}` }
}

// ---------- Container starten / beenden ----------
function startC(st: SimState, p: SPod, rt: RichRt, cs: CSpec, c: CRt, now: number, ctx: PodCtx): boolean {
  const res = resolveEnv(p.ns, p.name, cs.envFrom, cs.env, cs.cfg, ctx.L)
  if (res.missing) {
    c.state = 'waiting'; c.reason = res.missing.mount ? 'ContainerCreating' : 'CreateContainerConfigError'; c.msg = res.missing.msg; c.next = now + 1
    pev(st, now, 'Warning', res.missing.mount ? 'FailedMount' : 'Failed', p, res.missing.msg); return false
  }
  const d = defOf(st, cs.image); const v = view(st, p, cs, rt, ctx)
  let run: RunResult
  const hasCmd = !!(cs.command?.length || cs.args?.length)
  if (!d && !hasCmd) run = { out: [`${cs.name} gestartet`], exit: 0, forever: true, argv: [cs.image] }
  else run = runContainer(d, cs.command, cs.args, res.env, v, cs.name, hostFor(st, p, rt, now, { argv: [] }))
  c.generic = !d && !hasCmd
  c.app = !!d && !!d.entrypoint && run.argv[0] === d.entrypoint[0] && !!(d.server || d.reads || d.needs)
  // Port-Konflikt im gemeinsamen Netzwerk-Namespace des Pods
  const mine = listenPorts(c, d)
  if (c.app && mine.length) {
    for (const o of rt.cs) {
      if (o === c || o.state !== 'running') continue
      const oc = [...(p.spec!.cs ?? []), ...(p.spec!.ics ?? [])].find(a => a.name === o.name); const od = oc ? defOf(st, oc.image) : undefined
      if (listenPorts(o, od).some(x => mine.includes(x))) { run = { out: [`[${cs.name}] bind: address already in use (:${mine.join(',')})`], exit: 1, forever: false, argv: run.argv, dur: 0 }; c.app = false; break }
    }
  }
  if (run.startErr) {
    c.state = 'waiting'; c.reason = 'RunContainerError'; c.msg = run.startErr; c.next = now + 10
    pev(st, now, 'Warning', 'Failed', p, `Error: failed to create containerd task: failed to create shim task: OCI runtime create failed: runc create failed: unable to start container process: ${run.startErr}`); return false
  }
  if (c.everStarted) c.restarts++
  pev(st, now, 'Normal', 'Pulled', p, `Container image "${cs.image}" already present on machine`)
  pev(st, now, 'Normal', 'Created', p, `Created container ${cs.name}`)
  pev(st, now, 'Normal', 'Started', p, `Started container ${cs.name}`)
  if (c.everStarted && c.out.length) c.prevOut = c.out
  if (c.everStarted) c.lastExit = c.exit
  Object.assign(c, { state: 'running', reason: undefined, msg: undefined, startedAt: now, finishedAt: undefined, exit: undefined, ready: false, started: !cs.startup, everStarted: true, out: run.out, run, fxDone: 0, env: res.env, fails: { live: 0, ready: 0, startup: 0 }, succ: 0 })
  applyFx(rt, cs, c, 0)
  return true
}
function applyFx(rt: RichRt, cs: CSpec, c: CRt, elapsed: number) {
  const fx = c.run?.fx ?? []
  while (c.fxDone < fx.length && fx[c.fxDone].at <= elapsed) { const f = fx[c.fxDone++]; write(rt, cs, f.path, f.val) }
}
function stopped(c: CRt, now: number, exit: number) {
  c.finishedAt = now; c.exit = exit; c.ready = false; c.state = 'terminated'; c.reason = exit === 0 ? 'Completed' : 'Error'
}
function scheduleRestart(c: CRt, now: number) {
  c.crashes++; c.reason = c.crashes === 1 ? (c.exit === 0 ? 'Completed' : 'Error') : 'CrashLoopBackOff'; c.state = 'waiting'; c.next = now + backoff(c.crashes)
}
function kill(st: SimState, p: SPod, c: CRt, kind: 'liveness' | 'startup', now: number) {
  pev(st, now, 'Normal', 'Killing', p, `Container ${c.name} failed ${kind} probe, will be restarted`)
  c.prevOut = c.out; c.exit = 137; c.ready = false; c.state = 'waiting'; c.reason = 'Killing'; c.next = now + 1; c.finishedAt = now
}

function tickC(st: SimState, p: SPod, rt: RichRt, cs: CSpec, c: CRt, now: number, ctx: PodCtx, policy: string): 'done' | 'failed' | 'run' | 'wait' {
  if (c.state === 'waiting') { if (now >= c.next) startC(st, p, rt, cs, c, now, ctx); if ((c.state as CRt['state']) !== 'running') return 'wait' }
  if (c.state === 'terminated') return c.exit === 0 ? 'done' : 'failed'
  const el = now - c.startedAt; const r = c.run!
  if (r.forever && c.init && !cs.sidecar) {
    // wartende Init-Schleife (z. B. `until nslookup …`): jede Sekunde erneut prüfen
    const v = view(st, p, cs, rt, ctx); const d = defOf(st, cs.image)
    const again = runContainer(d, cs.command, cs.args, c.env, v, cs.name, hostFor(st, p, rt, now, { argv: [] }))
    c.run = again; c.out = again.out
    if (again.forever) return 'wait'
    c.startedAt = now - 1; c.fxDone = 0
  }
  const run = c.run!
  applyFx(rt, cs, c, el)
  if (!run.forever && el >= Math.max(1, run.dur ?? 0)) {
    applyFx(rt, cs, c, 1e9); stopped(c, now, run.exit)
    if (c.init && !cs.sidecar) {
      if (run.exit === 0) return 'done'
      if (policy === 'Never') return 'failed'
      c.out = run.out; scheduleRestart(c, now); return 'wait'
    }
    const pol = cs.sidecar ? 'Always' : policy
    if (pol === 'Always' || (pol === 'OnFailure' && run.exit !== 0)) scheduleRestart(c, now)
    return 'wait'
  }
  // Probes
  const due = (pr: ProbeSpec) => el >= Math.max(pr.delay, 1) && (el - Math.max(pr.delay, 1)) % pr.period === 0
  if (cs.startup && !c.started && due(cs.startup)) {
    const r2 = probeOnce(st, p, rt, cs, c, cs.startup, now, ctx)
    if (r2.ok) c.started = true
    else { c.fails.startup++; pev(st, now, 'Warning', 'Unhealthy', p, `Startup probe failed: ${r2.msg}`); if (c.fails.startup >= cs.startup.failure) { kill(st, p, c, 'startup', now); return 'wait' } }
  }
  if (!c.started) return 'run'
  if (cs.live && due(cs.live)) {
    const r2 = probeOnce(st, p, rt, cs, c, cs.live, now, ctx)
    if (r2.ok) c.fails.live = 0
    else { c.fails.live++; pev(st, now, 'Warning', 'Unhealthy', p, `Liveness probe failed: ${r2.msg}`); if (c.fails.live >= cs.live.failure) { kill(st, p, c, 'liveness', now); return 'wait' } }
  }
  if (cs.ready) {
    if (due(cs.ready)) {
      const r2 = probeOnce(st, p, rt, cs, c, cs.ready, now, ctx)
      if (r2.ok) { c.fails.ready = 0; c.succ++; if (c.succ >= cs.ready.success) c.ready = true }
      else { c.succ = 0; c.fails.ready++; pev(st, now, 'Warning', 'Unhealthy', p, `Readiness probe failed: ${r2.msg}`); if (c.fails.ready >= cs.ready.failure) c.ready = false }
    }
  } else c.ready = true
  return 'run'
}

// ---------- Pod-Takt ----------
const newC = (cs: CSpec, init: boolean): CRt => ({ name: cs.name, init, state: 'waiting', startedAt: 0, restarts: 0, crashes: 0, ready: false, started: false, everStarted: false, out: [], next: 0, fxDone: 0, fails: { live: 0, ready: 0, startup: 0 }, succ: 0, env: {}, app: false })
export function ensureRt(st: SimState, p: SPod): RichRt {
  if (p.rich) return p.rich
  const { inits, apps } = PER(p.spec!)
  const rt: RichRt = { t: st.t, cs: [...inits.map(c => newC(c, true)), ...apps.map(c => newC(c, false))], vols: {}, priv: {}, phase: inits.length ? 'Init' : 'Running' }
  for (const v of p.spec!.vols ?? []) rt.vols[v] = {}
  for (const c of rt.cs) c.next = rt.t
  return (p.rich = rt)
}
function tick(st: SimState, p: SPod, rt: RichRt, now: number, ctx: PodCtx) {
  const spec = p.spec!; const { inits, apps } = PER(spec); const policy = spec.restartPolicy ?? 'Always'
  if (rt.phase === 'Init' && !rt.failed) {
    for (let i = 0; i < inits.length; i++) {
      const c = rt.cs[i]; const cs = inits[i]
      if (cs.sidecar) {   // natives Sidecar: gilt als „gestartet“, sobald es läuft; startet die nächsten Init-Container
        const r = tickC(st, p, rt, cs, c, now, ctx, policy)
        if (c.state !== 'running' || !c.started) { if (r === 'wait' || r === 'run') return }
        continue
      }
      if (c.state === 'terminated' && c.exit === 0) continue
      const r = tickC(st, p, rt, cs, c, now, ctx, policy)
      if (r === 'failed') { rt.failed = true; return }
      if (r !== 'done') return
    }
    rt.phase = 'Running'; for (const c of rt.cs.filter(x => !x.init)) c.next = now
  }
  if (rt.phase !== 'Running') return
  // native Sidecars laufen weiter (Probes, Neustarts)
  inits.forEach((cs, i) => { if (cs.sidecar) tickC(st, p, rt, cs, rt.cs[i], now, ctx, policy) })
  apps.forEach((cs, i) => { tickC(st, p, rt, cs, rt.cs[inits.length + i], now, ctx, policy) })
}
function derive(st: SimState, p: SPod, rt: RichRt) {
  const spec = p.spec!; const { inits, apps } = PER(spec)
  const sidecars = rt.cs.filter(c => c.init && inits.find(i => i.name === c.name)?.sidecar)
  const appC = [...sidecars, ...rt.cs.filter(c => !c.init)]
  const nInit = inits.filter(i => !i.sidecar).length
  const doneInit = rt.cs.filter(c => c.init && !inits.find(i => i.name === c.name)?.sidecar && c.state === 'terminated' && c.exit === 0).length
  let status: string | undefined
  if (rt.phase === 'Init') {
    const cur = rt.cs.find(c => c.init && !(c.state === 'terminated' && c.exit === 0) && !inits.find(i => i.name === c.name)?.sidecar)
    if (cur?.reason === 'CreateContainerConfigError' || cur?.reason === 'RunContainerError') status = `Init:${cur.reason}`
    else if (rt.failed || (cur && cur.state === 'terminated' && cur.exit !== 0)) status = 'Init:Error'
    else if (cur && cur.state === 'waiting' && cur.reason === 'CrashLoopBackOff') status = 'Init:CrashLoopBackOff'
    else if (cur && cur.state === 'waiting' && cur.reason === 'Error') status = 'Init:Error'
    else status = `Init:${doneInit}/${nInit}`
  } else {
    const w = appC.find(c => c.state === 'waiting' && (c.reason === 'CrashLoopBackOff' || c.reason === 'CreateContainerConfigError' || c.reason === 'RunContainerError'))
    const err = appC.find(c => (c.state === 'waiting' && c.reason === 'Error') || (c.state === 'terminated' && c.exit !== 0))
    const running = appC.filter(c => c.state === 'running' || (c.state === 'waiting' && c.reason === 'Killing'))
    const ended = appC.filter(c => c.state === 'terminated' || (c.state === 'waiting' && (c.reason === 'Completed' || c.reason === 'Error')))
    if (w) status = w.reason === 'CrashLoopBackOff' ? 'CrashLoopBackOff' : w.reason
    else if (err && !running.length) status = 'Error'
    else if (err) status = 'NotReady'
    else if (ended.length && !running.length) status = appC.every(c => c.state === 'terminated' && c.exit === 0) ? 'Completed' : 'Completed'
    else if (ended.length) status = 'NotReady'
  }
  const readyN = appC.filter(c => c.ready && c.state === 'running').length
  p.rdy = `${readyN}/${appC.length}`
  p.restarts = appC.reduce((a, c) => a + c.restarts, 0)
  rt.last = status
  p.status = status
  p.unready = !status && readyN < appC.length
  void apps; void st
}
/** Pods, deren Image einen Netzwerkdienst bereitstellt (`http`/`tcp`), brauchen die Zeit-Laufzeit ebenfalls (localhost, Probes per exec/wget). */
export function promote(st: SimState) {
  for (const p of st.pods) {
    if (!p.spec || p.spec.rich || !p.spec.cs?.length || p.static) continue
    if (p.spec.cs.some(c => { const d = st.images[baseName(c.image)]; return !!d && !!(d.http || d.tcp) })) p.spec = { ...p.spec, rich: true }
  }
}
/** Schreibt alle „reichen“ Pods bis zur aktuellen virtuellen Zeit fort. */
export function applyPods(st: SimState, ctx: PodCtx) {
  promote(st)
  for (const p of st.pods) {
    if (!p.spec?.rich || p.pending || p.static) continue
    if (p.status && p.status !== p.rich?.last && !p.rich) continue   // von anderer Stelle gesetzter Fehler (z. B. Image)
    const rt = ensureRt(st, p)
    if (st.t - rt.t > 3000) rt.t = st.t - 3000
    for (let now = rt.t + 1; now <= st.t; now++) tick(st, p, rt, now, ctx)
    rt.t = st.t
    derive(st, p, rt)
  }
}

// ---------- Lesende Befehle ----------
const csOf = (p: SPod, name: string): { cs: CSpec; c: CRt } | null => {
  const rt = p.rich; if (!rt) return null
  const all = [...(p.spec!.ics ?? []), ...(p.spec!.cs ?? [])]; const cs = all.find(x => x.name === name); const c = rt.cs.find(x => x.name === name)
  return cs && c ? { cs, c } : null
}
export const containerNames = (p: SPod) => ({ apps: (p.spec?.cs ?? []).map(c => c.name), inits: (p.spec?.ics ?? []).map(c => c.name) })
const defaultedNote = (p: SPod, chosen: string) => { const n = containerNames(p); return `Defaulted container "${chosen}" out of: ${[...n.apps, ...(n.inits.length ? [] : [])].join(', ')}${n.inits.length ? ` (init: ${n.inits.join(', ')})` : ''}` }
export function richLogs(st: SimState, p: SPod, cname: string | undefined, previous: boolean, ctx: PodCtx, fb?: (name: string, image: string) => string): { out: string; err?: boolean; note?: string } {
  const n = containerNames(p); const multi = n.apps.length + n.inits.length > 1
  const chosen = cname ?? n.apps[0]
  const hit = csOf(p, chosen)
  if (!hit) return { out: `Error from server (BadRequest): container ${chosen} is not valid for pod ${p.name}`, err: true }
  const { cs, c } = hit; const note = !cname && multi ? defaultedNote(p, chosen) : undefined
  if (previous) {
    if (!c.prevOut && !(c.generic && fb && c.restarts > 0)) return { out: `Error from server (BadRequest): previous terminated container "${chosen}" in pod "${p.name}" not found`, err: true }
    return { out: c.generic && fb ? fb(chosen, cs.image) : (c.prevOut ?? []).join('\n'), note }
  }
  if (c.state === 'waiting' && !c.everStarted) {
    const why = !c.init && p.rich!.phase === 'Init' ? 'PodInitializing' : c.reason ?? 'ContainerCreating'
    return { out: `Error from server (BadRequest): container "${chosen}" in pod "${p.name}" is waiting to start: ${why}`, err: true, note }
  }
  if (c.state === 'running' && c.run && /\b(tail|cat)\b/.test(c.run.argv.join(' '))) {   // Sidecar, der Dateien ausliest: aktueller Inhalt
    const again = runContainer(defOf(st, cs.image), cs.command, cs.args, c.env, view(st, p, cs, p.rich!, ctx), cs.name, hostFor(st, p, p.rich!, st.t))
    return { out: again.out.join('\n'), note }
  }
  if (c.generic && fb) return { out: fb(chosen, cs.image), note }
  return { out: c.out.join('\n'), note }
}
export function richExec(st: SimState, p: SPod, cname: string | undefined, w: string[], ctx: PodCtx): { out: string; err?: boolean; trail?: boolean; note?: string } {
  const n = containerNames(p); const chosen = cname ?? n.apps[0]
  const hit = csOf(p, chosen)
  if (!hit) return { out: `Error from server (BadRequest): container ${cname} is not valid for pod ${p.name}`, err: true }
  const { cs, c } = hit; const note = !cname && n.apps.length + n.inits.length > 1 ? defaultedNote(p, chosen) : undefined
  if (c.state !== 'running') return { out: `error: unable to upgrade connection: container not found ("${chosen}")`, err: true, note }
  const rt = p.rich!; const v = view(st, p, cs, rt, ctx); const before = { ...v }
  const r = execIn(w, c.env, v, hostFor(st, p, rt, st.t, { argv: c.run?.argv ?? [] }))
  persist(rt, cs, before, v)
  return { out: r.out.join('\n') + (r.exit !== 0 ? `${r.out.length ? '\n' : ''}command terminated with exit code ${r.exit}` : ''), err: r.exit !== 0, trail: r.out.length > 0 && w[0] === 'echo', note }
}
/** Datei im Container (für Lab-Ziele) */
export function richFile(st: SimState, p: SPod, cname: string | undefined, path: string, ctx: PodCtx): string | undefined {
  const chosen = cname ?? containerNames(p).apps[0]; const hit = csOf(p, chosen); if (!hit) return undefined
  return view(st, p, hit.cs, p.rich!, ctx)[path]
}
export function richOut(st: SimState, p: SPod, cname: string | undefined, ctx: PodCtx): string {
  const r = richLogs(st, p, cname, false, ctx); return r.err ? '' : r.out
}
export const readyOf = (p: SPod) => p.rdy ?? '0/1'

// ---------- describe ----------
const ageS = (st: SimState, t: number) => { const s = Math.max(0, st.t - t); return s < 120 ? `${s}s` : `${Math.floor(s / 60)}m${s % 60 ? `${s % 60}s` : ''}` }
const probeTxt = (pr: ProbeSpec | undefined, label: string) => !pr ? '' : `    ${label}:`.padEnd(20) + `${pr.kind === 'exec' ? `exec [${(pr.command ?? []).join(' ')}]` : pr.kind === 'httpGet' ? `http-get http://:${pr.port}${pr.path}` : `tcp-socket :${pr.port}`} delay=${pr.delay}s timeout=${pr.timeout}s period=${pr.period}s #success=${pr.success} #failure=${pr.failure}\n`
export function describeRich(st: SimState, p: SPod, extra: { owner: string; sname: string; nsel: string; tols: string }): string {
  const rt = p.rich!; const spec = p.spec!; const { inits, apps } = PER(spec)
  const block = (cs: CSpec, init: boolean) => {
    const c = rt.cs.find(x => x.name === cs.name && x.init === init)!
    const state = c.state === 'running' ? `Running\n      Started:      ${ageS(st, c.startedAt)} ago`
      : c.state === 'terminated' ? `Terminated\n      Reason:       ${c.reason}\n      Exit Code:    ${c.exit}`
      : `Waiting\n      Reason:       ${c.reason ?? 'PodInitializing'}`
    const le = c.state === 'running' ? c.lastExit : c.exit
    const lastState = le !== undefined && (c.restarts > 0 || c.state !== 'running') && c.state !== 'terminated' ? `    Last State:     Terminated\n      Reason:       ${le === 0 ? 'Completed' : 'Error'}\n      Exit Code:    ${le}\n` : ''
    const env = [...cs.envFrom.map(f => `      ${f.name}  ${f.kind === 'configMap' ? 'ConfigMap' : 'Secret'}  Optional: ${!!f.optional}`)]
    const ev = cs.env.map(e => e.ref ? `      ${e.name}:  <set to the key '${e.ref.key}' of ${e.ref.kind === 'configMap' ? 'config map' : 'secret'} '${e.ref.name}'>  Optional: ${!!e.ref.optional}` : `      ${e.name}:  ${e.value}`)
    const mounts = [...cs.mounts.map(m => `      ${m.path} from ${m.vol} (${m.readOnly ? 'ro' : 'rw'})`), ...cs.cfg.map(m => `      ${m.path} from ${m.vol} (rw)`)]
    return `  ${cs.name}:\n    Image:          ${cs.image}\n    State:          ${state}\n${lastState}    Ready:          ${init ? (c.state === 'terminated' && c.exit === 0 ? 'True' : 'False') : c.ready ? 'True' : 'False'}\n    Restart Count:  ${c.restarts}\n${cs.command?.length ? `    Command:\n${cs.command.map(x => '      ' + x).join('\n')}\n` : ''}${cs.args?.length ? `    Args:\n${cs.args.map(x => '      ' + x).join('\n')}\n` : ''}${probeTxt(cs.live, 'Liveness')}${probeTxt(cs.ready, 'Readiness')}${probeTxt(cs.startup, 'Startup')}${env.length ? `    Environment Variables from:\n${env.join('\n')}\n` : ''}${ev.length ? `    Environment:\n${ev.join('\n')}\n` : ''}${mounts.length ? `    Mounts:\n${mounts.join('\n')}\n` : ''}`
  }
  const initOk = rt.phase === 'Running'; const readyAll = !p.status && !p.unready
  const vols = (spec.vols ?? []).length ? `Volumes:\n${(spec.vols ?? []).map(v => `  ${v}:\n    Type:       ${rt.vols[v] !== undefined && ![...inits, ...apps].some(c => c.cfg.some(m => m.vol === v)) ? 'EmptyDir (a temporary directory that shares a pod\'s lifetime)' : 'ConfigMap/Secret'}`).join('\n')}\n` : ''
  const evs = st.events.filter(e => e.obj === `pod/${p.name}` && e.t >= p.created)
  const evTxt = evs.length ? `Events:\n  Type     Reason     Age   From     Message\n  ----     ------     ----  ----     -------\n${[...(evs.some(e => e.reason === 'Scheduled') ? [] : [{ t: p.created, type: 'Normal', reason: 'Scheduled', from: 'default-scheduler', msg: `Successfully assigned ${p.ns}/${p.name} to ${p.node}` }]), ...evs].map(e => `  ${e.type.padEnd(8)} ${e.reason.padEnd(10)} ${ageS(st, e.t).padEnd(5)} ${e.from.padEnd(8)} ${e.msg}`).join('\n')}` : 'Events:            <none>'
  return `Name:             ${p.name}\nNamespace:        ${p.ns}\nNode:             ${p.node}/${st.nodes.find(n => n.name === p.node)?.ip ?? ''}\nLabels:           ${Object.entries(p.labels).map(([k, v]) => `${k}=${v}`).join(', ') || '<none>'}\nStatus:           ${p.status ?? 'Running'}\nIP:               ${p.ip}\nControlled By:    ${extra.owner}\n${inits.length ? `Init Containers:\n${inits.map(c => block(c, true)).join('')}` : ''}Containers:\n${apps.map(c => block(c, false)).join('')}Conditions:\n  Type                        Status\n  Initialized                 ${initOk ? 'True' : 'False'}\n  Ready                       ${readyAll && initOk ? 'True' : 'False'}\n  ContainersReady             ${readyAll && initOk ? 'True' : 'False'}\n  PodScheduled                True\n${vols}Node-Selectors:  ${extra.nsel}\nTolerations:      ${extra.tols}\n${evTxt}`
}

// ---------- Validierung (API-Server) ----------
export function validateContainers(spec: YMap, prefix: string): string | null {
  const names = new Set<string>()
  for (const key of ['initContainers', 'containers'] as const) {
    const list = asList(spec[key]).map(c => asMap(c))
    for (let i = 0; i < list.length; i++) {
      const c = list[i]; const at = `${prefix}.${key}[${i}]`; const nm = str(c.name)
      if (key === 'initContainers' && !str(c.image)) return `${at}.image: Required value`
      if (nm) { if (names.has(nm)) return `${at}.name: Duplicate value: "${nm}"`; names.add(nm) }
      for (const [pk, label] of [['livenessProbe', 'livenessProbe'], ['readinessProbe', 'readinessProbe'], ['startupProbe', 'startupProbe']] as const) {
        const pr = asMap(c[pk]); if (!c[pk]) continue
        if (key === 'initContainers' && str(c.restartPolicy) !== 'Always') return `${at}.${label}: Invalid value: ${JSON.stringify({})}: may not be set for init containers without restartPolicy=Always`
        const hs = ['exec', 'httpGet', 'tcpSocket', 'grpc'].filter(h => Object.keys(asMap(pr[h])).length)
        if (!hs.length) return `${at}.${label}: Required value: must specify a handler type`
        if (hs.length > 1) return `${at}.${label}: Required value: may not specify more than 1 handler type`
        if ((label === 'livenessProbe' || label === 'startupProbe') && pr.successThreshold !== undefined && Number(pr.successThreshold) !== 1) return `${at}.${label}.successThreshold: Invalid value: ${pr.successThreshold}: must be 1`
        if (pr.periodSeconds !== undefined && Number(pr.periodSeconds) < 1) return `${at}.${label}.periodSeconds: Invalid value: ${pr.periodSeconds}: must be greater than or equal to 1`
      }
    }
  }
  return null
}
