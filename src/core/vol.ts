// Sektor 15: Storage – Docker-Volumes/Layer, Pod-Volumes (emptyDir, hostPath), PersistentVolume/-Claim, StorageClass.
// Ein kleiner Dateisystem-Kern (`fsExec`) dient Pods UND Docker-Containern: Container-Schicht, Mounts, Persistenz.
import type { SimState, Result, SPod } from './kubesim'
import type { LabGoal, LabSeed } from './types'
import type { Hooks } from './ops'
import { asMap, asList, str, parseYaml } from './sched'
import { ensureSec } from './pki'
import { podCtx } from './wsec'

type YM = Record<string, unknown>
type Rec = Record<string, string>
type Emit = (st: SimState, type: 'Normal' | 'Warning', reason: string, obj: string, from: string, msg: string, once?: boolean) => void
let EMIT: Emit = () => {}
export const setVolEmit = (e: Emit, retry?: (st: SimState) => void) => { EMIT = e; if (retry) RETRY = retry }
let RETRY: (st: SimState) => void = () => {}
let RETRYING = false

export type VSeed = NonNullable<LabSeed['vol']>
export interface PV { name: string; cap: number; capTxt: string; modes: string[]; reclaim: 'Retain' | 'Delete' | 'Recycle'; sc: string; phase: 'Available' | 'Bound' | 'Released' | 'Failed'; claim?: { ns: string; name: string }; pre?: { ns: string; name: string }; src: string; path?: string; srcDetail: string; node?: string; labels: Record<string, string>; mode: string; created: number; dyn?: boolean; msg?: string; term?: boolean }
export interface PVC { name: string; ns: string; req: number; reqTxt: string; modes: string[]; sc?: string; selector?: YM; vol?: string; phase: 'Pending' | 'Bound'; term?: boolean; mode: string; created: number; cap?: number; capTxt?: string; dyn?: boolean }
export interface SC { name: string; prov: string; params: Rec; reclaim: 'Delete' | 'Retain'; bind: 'Immediate' | 'WaitForFirstConsumer'; expand: boolean; def: boolean; created: number }
export interface DMount { path: string; vol?: string; bind?: string; ro?: boolean }
interface DV { name: string; driver: string; files: Rec; created: number }
interface VX { seed: VSeed; pvs: PV[]; pvcs: PVC[]; scs: SC[]; nodeFs: Record<string, Rec>; nodeDirs: Record<string, string[]>; pvFs: Record<string, Rec>; layers: Record<string, Rec>; empties: Record<string, Rec>; started: Record<string, boolean>; mfail: Record<string, string>; dvols: DV[]; plugins: string[]; seq: number }
export const vx = (st: SimState): VX => {
  const s = ensureSec(st) as unknown as { v?: VX }
  return (s.v ??= { seed: {}, pvs: [], pvcs: [], scs: [], nodeFs: {}, nodeDirs: {}, pvFs: {}, layers: {}, empties: {}, started: {}, mfail: {}, dvols: [], plugins: [], seq: 0 })
}
const WS = 'workstation'
export function volInit(st: SimState, seed: VSeed) {
  const v = vx(st); v.seed = seed
  for (const [n, d] of Object.entries(seed.nodeDirs ?? {})) v.nodeDirs[n] = [...d]
  for (const [n, f] of Object.entries(seed.nodeFiles ?? {})) v.nodeFs[n] = { ...f }
  for (const d of seed.dvolumes ?? []) v.dvols.push({ name: d.name, driver: 'local', files: { ...(d.files ?? {}) }, created: 0 })
  v.plugins.push(...(seed.plugins ?? []))
  for (const y of seed.apply ?? []) for (const doc of y.split(/^---\s*$/m)) { if (!doc.trim()) continue; try { const d = asMap(parseYaml(doc)) as YM; volObject(st, 'create', d, 'default', 'seed', doc) } catch { /* Seed-Fehler fallen im Test auf */ } }
}

// ---------- Mengen ----------
const UNITS: Record<string, number> = { '': 1, k: 1e3, M: 1e6, G: 1e9, T: 1e12, P: 1e15, Ki: 1024, Mi: 1024 ** 2, Gi: 1024 ** 3, Ti: 1024 ** 4, Pi: 1024 ** 5 }
export const qty = (s: unknown): number => { const m = /^(\d+(?:\.\d+)?)(Ki|Mi|Gi|Ti|Pi|k|M|G|T|P)?$/.exec(String(s ?? '')); return m ? Number(m[1]) * UNITS[m[2] ?? ''] : NaN }
const QERR = (path: string, v: unknown) => `${path}: Invalid value: "${String(v)}": quantities must match the regular expression '^([+-]?[0-9.]+)([eEinumkKMGTP]*[-+]?[0-9]*)$'`
const MODES = ['ReadWriteOnce', 'ReadOnlyMany', 'ReadWriteMany', 'ReadWriteOncePod']
const MSHORT: Record<string, string> = { ReadWriteOnce: 'RWO', ReadOnlyMany: 'ROX', ReadWriteMany: 'RWX', ReadWriteOncePod: 'RWOP' }
const words = (line: string) => (line.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? []).map(t => t.replace(/^(["'])(.*)\1$/, '$2'))
const nsFlag = (a: string[], st: SimState) => { const i = a.findIndex(x => x === '-n' || x === '--namespace'); return i >= 0 ? a[i + 1] : st.ctxNs }
const kind = (s: string | undefined): 'pv' | 'pvc' | 'sc' | null => {
  const k = (s ?? '').toLowerCase().replace(/\.(storage\.k8s\.io|v1)$/, '')
  if (['pv', 'persistentvolume', 'persistentvolumes'].includes(k)) return 'pv'
  if (['pvc', 'persistentvolumeclaim', 'persistentvolumeclaims'].includes(k)) return 'pvc'
  if (['sc', 'storageclass', 'storageclasses'].includes(k)) return 'sc'
  return null
}

// ---------- Dateisystem-Kern ----------
interface Store { m: Rec; base: string; ro?: boolean }
interface Mnt { path: string; store: Store; ro?: boolean; label: string }
export interface FsEnv { uid?: number; layer: Rec; mounts: Mnt[]; rootRo: boolean; foreign: string[]; t: number; dirs: string[]; onKill?: () => void; noRoot?: boolean }
const norm = (p: string) => { const out: string[] = []; for (const s of p.split('/')) { if (!s || s === '.') continue; if (s === '..') out.pop(); else out.push(s) } return '/' + out.join('/') }
const BASE_DIRS = ['/', '/bin', '/dev', '/etc', '/home', '/lib', '/mnt', '/opt', '/proc', '/root', '/run', '/sbin', '/tmp', '/usr', '/var', '/var/lib', '/var/log', '/var/www', '/var/www/html']
function resolve(env: FsEnv, path: string): { store: Store; key: string; mount?: Mnt } {
  const p = norm(path); let best: Mnt | undefined
  for (const m of env.mounts) { const mp = norm(m.path); if ((p === mp || p.startsWith(mp === '/' ? '/' : mp + '/')) && (!best || mp.length > norm(best.path).length)) best = m }
  if (best) { const rest = p.slice(norm(best.path) === '/' ? 0 : norm(best.path).length); return { store: best.store, key: norm(best.store.base + rest), mount: best } }
  return { store: { m: env.layer, base: '' }, key: p }
}
const isForeign = (env: FsEnv, p: string) => env.foreign.some(f => norm(p) === norm(f) || norm(p).startsWith(norm(f) + '/'))
function dirExists(env: FsEnv, path: string): boolean {
  const p = norm(path); const r = resolve(env, p)
  if (r.mount && norm(r.mount.path) === p) return true
  if (env.mounts.some(m => norm(m.path).startsWith(p === '/' ? '/' : p + '/'))) return true
  if (!r.mount && (BASE_DIRS.includes(p) || env.dirs.includes(p))) return true
  const pre = r.key === '/' ? '/' : r.key + '/'
  return Object.keys(r.store.m).some(k => k.startsWith(pre)) || (r.store.m[pre] !== undefined)
}
const fileGet = (env: FsEnv, p: string): string | undefined => { const r = resolve(env, p); return r.key.endsWith('/') ? undefined : r.store.m[r.key] }
function writable(env: FsEnv, p: string): string | null {
  const r = resolve(env, p)
  if (r.mount ? (r.mount.ro || r.store.ro) : env.rootRo) return 'Read-only file system'
  if (!r.mount && env.uid !== undefined && env.uid !== 0 && !norm(p).startsWith('/tmp')) return 'Permission denied'
  return null
}
const parentOk = (env: FsEnv, p: string) => dirExists(env, norm(p).replace(/\/[^/]*$/, '') || '/')
function lsDir(env: FsEnv, path: string): string[] {
  const p = norm(path); const r = resolve(env, p); const pre = r.key === '/' ? '/' : r.key + '/'; const out = new Set<string>()
  for (const k of Object.keys(r.store.m)) if (k.startsWith(pre)) { const rest = k.slice(pre.length); if (rest) out.add(rest.split('/')[0]) }
  for (const m of env.mounts) { const mp = norm(m.path); if (mp.startsWith(p === '/' ? '/' : p + '/')) out.add(mp.slice(p === '/' ? 1 : p.length + 1).split('/')[0]) }
  if (!r.mount) for (const d of [...BASE_DIRS, ...env.dirs]) if (d !== p && d.startsWith(p === '/' ? '/' : p + '/') && !d.slice(p === '/' ? 1 : p.length + 1).includes('/')) out.add(d.slice(p === '/' ? 1 : p.length + 1))
  return [...out].filter(Boolean).sort()
}
const tokenize = (s: string): { t: string; op: boolean }[] => {
  const out: { t: string; op: boolean }[] = []; let cur = ''; let has = false; let q = ''
  const push = () => { if (has) out.push({ t: cur, op: false }); cur = ''; has = false }
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (q) { if (c === q) q = ''; else cur += c; continue }
    if (c === '"' || c === "'") { q = c; has = true; continue }
    if (/\s/.test(c)) { push(); continue }
    if (c === '>') { push(); if (s[i + 1] === '>') { out.push({ t: '>>', op: true }); i++ } else out.push({ t: '>', op: true }); continue }
    if (c === '|') { push(); out.push({ t: '|', op: true }); continue }
    cur += c; has = true
  }
  push(); return out
}
const splitStmts = (s: string): string[] => { const out: string[] = []; let cur = ''; let q = ''; for (let i = 0; i < s.length; i++) { const c = s[i]; if (q) { cur += c; if (c === q) q = ''; continue } if (c === '"' || c === "'") { q = c; cur += c; continue } if (c === ';' || (c === '&' && s[i + 1] === '&')) { if (c === '&') i++; out.push(cur); cur = ''; continue } cur += c } out.push(cur); return out.map(x => x.trim()).filter(Boolean) }
const shuf = (t: number, lo: number, hi: number) => lo + ((t * 2654435761) >>> 0) % (hi - lo + 1)

/** Führt einen Befehl im Container-Dateisystem aus. `undefined` = nicht zuständig. */
export function fsExec(env: FsEnv, argv: string[]): Result | undefined {
  if (!argv.length) return undefined
  if (/^(\/bin\/)?(ba)?sh$/.test(argv[0])) {
    if (argv[1] !== '-c' || argv[2] === undefined) return undefined
    const outs: string[] = []; let failed = false
    for (const s of splitStmts(argv[2])) {
      if (failed) break
      const r = stmt(env, tokenize(s))
      if (r === undefined) return undefined
      if (r.out) outs.push(r.out); if (r.err) failed = true
    }
    return { out: outs.join('\n'), err: failed }
  }
  return stmt(env, argv.map(t => ({ t, op: false })))
}
function stmt(env: FsEnv, toks: { t: string; op: boolean }[]): Result | undefined {
  if (toks.some(x => x.op && x.t === '|')) return undefined
  let target: string | undefined; let append = false; const w: string[] = []
  for (let i = 0; i < toks.length; i++) { const x = toks[i]; if (x.op && (x.t === '>' || x.t === '>>')) { target = toks[++i]?.t; append = x.t === '>>'; continue } w.push(x.t) }
  const [cmd, ...a] = w; if (!cmd) return { out: '' }
  const fa = a.filter(x => !x.startsWith('-'))
  if ([...fa, ...(target ? [target] : [])].some(p => p.startsWith('/') && isForeign(env, p))) return undefined
  const rel = (p: string) => (p.startsWith('/') ? p : '/' + p)
  const write = (text: string): Result => {
    if (!target) return { out: text.replace(/\n$/, '') }
    const p = rel(target); const ro = writable(env, p); if (ro) return { out: `sh: can't create ${target}: ${ro}`, err: true }
    if (!parentOk(env, p)) return { out: `sh: can't create ${target}: nonexistent directory`, err: true }
    const r = resolve(env, p); r.store.m[r.key] = (append ? (r.store.m[r.key] ?? '') : '') + text; return { out: '' }
  }
  switch (cmd) {
    case 'echo': { const n = a[0] === '-n'; return write((n ? a.slice(1) : a).join(' ') + (n ? '' : '\n')) }
    case 'shuf': { const i = a.indexOf('-i'); const m = i >= 0 ? /^(\d+)-(\d+)$/.exec(a[i + 1] ?? '') : null; if (!m) return undefined; return write(`${shuf(env.t, Number(m[1]), Number(m[2]))}\n`) }
    case 'date': return write('Mon Jun  1 09:00:00 UTC 2026\n')
    case 'hostname': return write('pod\n')
    case 'pwd': return write('/\n')
    case 'cat': {
      if (!fa.length) return undefined
      if (fa.some(f => f.startsWith('/proc') || f.startsWith('/sys'))) return undefined
      const outs: string[] = []
      for (const f of fa) { const c = fileGet(env, rel(f)); if (c === undefined) return { out: `cat: ${f}: ${dirExists(env, rel(f)) ? 'Is a directory' : 'No such file or directory'}`, err: true }; outs.push(c.replace(/\n$/, '')) }
      return write(outs.join('\n') + '\n')
    }
    case 'ls': {
      const d = fa[0] ?? '/'; const p = rel(d)
      if (fileGet(env, p) !== undefined) return write(d + '\n')
      if (!dirExists(env, p)) return { out: `ls: cannot access '${d}': No such file or directory`, err: true }
      const l = lsDir(env, p).filter(n => a.some(x => /^-.*a/.test(x)) || !n.startsWith('.')); return write(l.join('\n') + (l.length ? '\n' : ''))
    }
    case 'touch': { for (const f of fa) { const p = rel(f); const ro = writable(env, p); if (ro) return { out: `touch: cannot touch '${f}': ${ro}`, err: true }; if (!parentOk(env, p)) return { out: `touch: cannot touch '${f}': No such file or directory`, err: true }; const r = resolve(env, p); if (r.store.m[r.key] === undefined) r.store.m[r.key] = '' } return { out: '' } }
    case 'mkdir': { for (const f of fa) { const p = rel(f); const ro = writable(env, p); if (ro) return { out: `mkdir: cannot create directory '${f}': ${ro}`, err: true }; if (!a.includes('-p') && !parentOk(env, p)) return { out: `mkdir: cannot create directory '${f}': No such file or directory`, err: true }; if (dirExists(env, p) && !a.includes('-p')) return { out: `mkdir: cannot create directory '${f}': File exists`, err: true }; const r = resolve(env, p); r.store.m[r.key + '/'] = '' } return { out: '' } }
    case 'rm': {
      for (const f of fa) {
        const p = rel(f); const ro = writable(env, p); if (ro) return { out: `rm: cannot remove '${f}': ${ro}`, err: true }
        const r = resolve(env, p); const has = r.store.m[r.key] !== undefined
        if (has) { delete r.store.m[r.key]; continue }
        if (dirExists(env, p) && a.some(x => /^-.*[rR]/.test(x))) { for (const k of Object.keys(r.store.m)) if (k.startsWith(r.key + '/')) delete r.store.m[k]; continue }
        if (!a.some(x => /^-.*f/.test(x))) return { out: `rm: cannot remove '${f}': No such file or directory`, err: true }
      }
      return { out: '' }
    }
    case 'cp': { const [s, d] = fa; if (!s || !d) return undefined; const c = fileGet(env, rel(s)); if (c === undefined) return { out: `cp: cannot stat '${s}': No such file or directory`, err: true }; const ro = writable(env, rel(d)); if (ro) return { out: `cp: cannot create regular file '${d}': ${ro}`, err: true }; const r = resolve(env, rel(d)); r.store.m[r.key] = c; return { out: '' } }
    case 'df': {
      const rows = [['Filesystem', 'Size', 'Used', 'Avail', 'Use%', 'Mounted on'], ['overlay', '20G', '3.1G', '16G', '16%', '/'], ...env.mounts.map(m => [m.label, '1.0G', '24K', '1.0G', '1%', m.path])]
      const wd = rows[0].map((_, i) => Math.max(...rows.map(r => r[i].length))); return write(rows.map(r => r.map((c, i) => (i === 0 || i === 5 ? c.padEnd(wd[i]) : c.padStart(wd[i]))).join(' ')).join('\n') + '\n')
    }
    case 'kill': { if (fa[fa.length - 1] === '1' && env.onKill) { env.onKill(); return { out: '', err: true, killed: true } as Result } return undefined }
  }
  return undefined
}

// ---------- Pod-Dateisystem ----------
const podKey = (p: SPod) => `${p.ns}/${p.name}@${p.created}`
const rawOf = (p: SPod) => (p.spec?.raw ?? {}) as YM
const volsOf = (p: SPod) => asList(rawOf(p).volumes as never).map(v => asMap(v as never) as YM)
const claimOf = (v: YM) => asMap(v.persistentVolumeClaim as never) as YM
const nodeFiles = (st: SimState, node: string) => (vx(st).nodeFs[node] ??= {})
const pvFor = (st: SimState, p: SPod, vol: YM): { pvc?: PVC; pv?: PV } => { const c = claimOf(vol); const name = str(c.claimName as never); if (!name) return {}; const pvc = vx(st).pvcs.find(x => x.name === name && x.ns === p.ns); const pv = pvc?.vol ? vx(st).pvs.find(x => x.name === pvc.vol) : undefined; return { pvc, pv } }
const LOCALISH = ['hostPath', 'local']
function pvStore(st: SimState, p: SPod, pv: PV): Store { return LOCALISH.includes(pv.src) ? { m: nodeFiles(st, p.node), base: pv.path ?? '/' } : { m: (vx(st).pvFs[pv.name] ??= {}), base: '' } }
export function podEnv(st: SimState, p: SPod, cn?: string): FsEnv {
  const v = vx(st); const raw = rawOf(p); const cs = asList(raw.containers as never).map(c => asMap(c as never) as YM)
  const c = (cn ? cs.find(x => str(x.name as never) === cn) : cs[0]) ?? {}
  const vols = new Map(volsOf(p).map(x => [str(x.name as never) ?? '', x]))
  const mounts: Mnt[] = []; const foreign: string[] = []
  for (const m of asList(c.volumeMounts as never).map(x => asMap(x as never) as YM)) {
    const vn = str(m.name as never) ?? ''; const mp = str(m.mountPath as never) ?? ''; const vol = vols.get(vn); if (!vol || !mp) continue
    const ro = m.readOnly === true
    if (vol.emptyDir !== undefined) mounts.push({ path: mp, store: { m: (v.empties[`${podKey(p)}/${vn}`] ??= {}), base: '' }, ro, label: asMap(vol.emptyDir as never).medium === 'Memory' ? 'tmpfs' : '/dev/sda1' })
    else if (vol.hostPath !== undefined) mounts.push({ path: mp, store: { m: nodeFiles(st, p.node), base: str(asMap(vol.hostPath as never).path as never) ?? '/' }, ro, label: '/dev/sda1' })
    else if (vol.persistentVolumeClaim !== undefined) { const { pv } = pvFor(st, p, vol); if (pv) mounts.push({ path: mp, store: pvStore(st, p, pv), ro: ro || claimOf(vol).readOnly === true, label: LOCALISH.includes(pv.src) ? '/dev/sda1' : '/dev/xvdf' }); else foreign.push(mp) }
    else foreign.push(mp)
  }
  const layerKey = `${podKey(p)}#${str(c.name as never) ?? ''}`
  const csc = asMap(c.securityContext as never) as YM
  return { uid: podCtx(st, p, cn).uid, layer: (v.layers[layerKey] ??= {}), mounts, rootRo: csc.readOnlyRootFilesystem === true, foreign, t: st.t, dirs: [], onKill: () => { delete v.layers[layerKey]; p.restarts++ } }
}
const SH = /^(\/bin\/)?(ba)?sh$/
function startScript(p: SPod): string | undefined {
  const cs = asList(rawOf(p).containers as never).map(c => asMap(c as never) as YM); const c = cs[0]; if (!c) return undefined
  const cmd = asList(c.command as never).map(String); const args = asList(c.args as never).map(String)
  if (cmd.length >= 3 && SH.test(cmd[0]) && cmd[1] === '-c') return cmd[2]
  if (cmd.length === 2 && SH.test(cmd[0]) && cmd[1] === '-c' && args.length) return args[0]
  if (!cmd.length && args.length === 0) return undefined
  return undefined
}

// ---------- Docker (Volumes, Layer, Bind-Mounts) ----------
const dvDriverOk = (st: SimState, d: string | undefined) => !d || d === 'local' || vx(st).plugins.includes(d)
export function parseDockerMounts(st: SimState, specs: string[], driver?: string): { mounts: DMount[]; err?: string } {
  const v = vx(st); const out: DMount[] = []
  if (!dvDriverOk(st, driver)) return { mounts: [], err: `docker: Error response from daemon: error looking up volume plugin ${driver}: plugin "${driver}" not found.` }
  for (const s of specs) {
    if (s.startsWith('type=') || s.includes(',')) {
      const kv = Object.fromEntries(s.split(',').map(x => { const i = x.indexOf('='); return i < 0 ? [x, 'true'] : [x.slice(0, i), x.slice(i + 1)] })) as Rec
      const target = kv.target ?? kv.dst ?? kv.destination; const source = kv.source ?? kv.src; const type = kv.type ?? 'volume'
      if (!target) return { mounts: [], err: 'docker: Error response from daemon: invalid mount config: mount path must not be empty.' }
      if (type === 'bind') { if (!source) return { mounts: [], err: 'docker: Error response from daemon: invalid mount config for type "bind": field Source must not be empty' }; if (!source.startsWith('/')) return { mounts: [], err: `docker: Error response from daemon: invalid mount config for type "bind": invalid mount path: '${source}' mount path must be absolute` }; if (!dirKnown(st, WS, source)) return { mounts: [], err: `docker: Error response from daemon: invalid mount config for type "bind": bind source path does not exist: ${source}` }; out.push({ path: target, bind: source, ro: 'readonly' in kv || 'ro' in kv }) }
      else if (type === 'volume') { const name = source ?? `anon${++v.seq}`; if (!v.dvols.some(d => d.name === name)) v.dvols.push({ name, driver: driver ?? 'local', files: {}, created: 0 }); out.push({ path: target, vol: name, ro: 'readonly' in kv || 'ro' in kv }) }
      else if (type === 'tmpfs') out.push({ path: target })
      else return { mounts: [], err: `docker: Error response from daemon: invalid mount config: mount type unknown: ${type}` }
      continue
    }
    const parts = s.split(':'); const src = parts.length > 1 ? parts[0] : undefined; const tgt = parts.length > 1 ? parts[1] : parts[0]; const ro = parts[2] === 'ro'
    if (!tgt.startsWith('/')) return { mounts: [], err: `docker: Error response from daemon: invalid volume specification: '${s}': invalid mount config for type "volume": invalid mount path: '${tgt}' mount path must be absolute.` }
    if (src && src.startsWith('/')) { out.push({ path: tgt, bind: src, ro }); if (!dirKnown(st, WS, src)) (v.nodeDirs[WS] ??= []).push(src) }
    else { const name = src ?? `anon${++v.seq}`; if (!v.dvols.some(d => d.name === name)) v.dvols.push({ name, driver: driver ?? 'local', files: {}, created: st.t }); out.push({ path: tgt, vol: name, ro }) }
  }
  return { mounts: out }
}
export function dockerEnv(st: SimState, layer: Rec, vm: DMount[], ro: boolean): FsEnv {
  const v = vx(st)
  const mounts: Mnt[] = vm.map(m => m.bind !== undefined ? { path: m.path, ro: m.ro, store: { m: (v.nodeFs[WS] ??= {}), base: m.bind }, label: '/dev/sda1' } : m.vol !== undefined ? { path: m.path, ro: m.ro, store: { m: (v.dvols.find(d => d.name === m.vol) ?? { files: {} }).files, base: '' }, label: '/dev/sda1' } : { path: m.path, ro: m.ro, store: { m: {}, base: '' }, label: 'tmpfs' })
  return { layer, mounts, rootRo: ro, foreign: [], t: st.t, dirs: [] }
}
export const dockerLayer = (): Rec => ({})
export function dockerVolume(st: SimState, a: string[], inUse: (name: string) => string[]): Result {
  const v = vx(st); const sub = a[2]; const rest = a.slice(3)
  const name = rest.filter((x, i, l) => !x.startsWith('-') && !(i > 0 && ['-d', '--driver', '--name', '--label', '-o', '--opt', '--format', '-f', '--filter'].includes(l[i - 1])))[0]
  const flagv = (n: string, s: string) => { const i = rest.findIndex(x => x === n || x === s); if (i >= 0) return rest[i + 1]; const e = rest.find(x => x.startsWith(n + '=')); return e?.slice(n.length + 1) }
  switch (sub) {
    case 'create': {
      const drv = flagv('--driver', '-d'); const nm = flagv('--name', '--name') ?? name ?? `v${(++v.seq).toString(16).padStart(8, '0')}${'0'.repeat(56)}`
      if (!dvDriverOk(st, drv)) return { out: `Error response from daemon: error looking up volume plugin ${drv}: plugin "${drv}" not found`, err: true }
      if (!v.dvols.some(d => d.name === nm)) v.dvols.push({ name: nm, driver: drv ?? 'local', files: {}, created: st.t })
      return { out: nm }
    }
    case 'ls': case 'list': { const rows = [['DRIVER', 'VOLUME NAME'], ...v.dvols.map(d => [d.driver, d.name])]; const w0 = Math.max(...rows.map(r => r[0].length)); return { out: rows.map(r => `${r[0].padEnd(w0)}  ${r[1]}`).join('\n') } }
    case 'inspect': {
      if (!name) return { out: '"docker volume inspect" requires at least 1 argument.', err: true }
      const d = v.dvols.find(x => x.name === name); if (!d) return { out: `[]\nError response from daemon: get ${name}: no such volume`, err: true }
      return { out: JSON.stringify([{ CreatedAt: '2026-06-01T09:00:00Z', Driver: d.driver, Labels: null, Mountpoint: `/var/lib/docker/volumes/${d.name}/_data`, Name: d.name, Options: null, Scope: 'local' }], null, 4) }
    }
    case 'rm': case 'remove': {
      if (!name) return { out: '"docker volume rm" requires at least 1 argument.', err: true }
      const d = v.dvols.find(x => x.name === name); if (!d) return { out: `Error response from daemon: get ${name}: no such volume`, err: true }
      const users = inUse(name); if (users.length) return { out: `Error response from daemon: remove ${name}: volume is in use - [${users.join(', ')}]`, err: true }
      v.dvols = v.dvols.filter(x => x !== d); return { out: name }
    }
    default: return { out: `docker volume ${sub ?? ''}: Im Labor werden \`docker volume create|ls|inspect|rm\` unterstützt.`, err: true }
  }
}
export function dockerPlugin(st: SimState, a: string[]): Result {
  const v = vx(st); const sub = a[2]
  if (sub === 'install') { const n = a[3]?.replace(/:.*$/, ''); if (!n) return { out: '"docker plugin install" requires at least 1 argument.', err: true }; if (!/^[\w.-]+\/[\w.-]+$/.test(n)) return { out: `Error response from daemon: invalid reference format`, err: true }; if (!v.plugins.includes(n)) v.plugins.push(n); return { out: `Installed plugin ${n}` } }
  if (sub === 'ls') { const rows = [['ID', 'NAME', 'DESCRIPTION', 'ENABLED'], ...v.plugins.map((p, i) => [`a1b2c3d4e5f${i}`, `${p}:latest`, 'Volume Driver', 'true'])]; const w = rows[0].map((_, i) => Math.max(...rows.map(r => r[i].length))); return { out: rows.map(r => r.map((c, i) => c.padEnd(w[i])).join('  ').trimEnd()).join('\n') } }
  return { out: 'docker plugin: Im Labor werden `docker plugin install|ls` unterstützt.', err: true }
}

// ---------- Arbeitsplatz/Node-Dateisystem ----------
const dirKnown = (st: SimState, host: string, p: string): boolean => {
  const v = vx(st); const q = norm(p); const fs = v.nodeFs[host] ?? {}
  if (['/', '/tmp', '/var', '/var/lib', '/var/lib/docker', '/var/lib/docker/volumes', '/home', '/opt', '/etc', '/mnt'].includes(q)) return true
  if ((v.nodeDirs[host] ?? []).some(d => q === d || q.startsWith(d + '/'))) return true
  return Object.keys(fs).some(k => k.startsWith(q + '/'))
}
const managed = (st: SimState, host: string, p: string): boolean => {
  const v = vx(st); const q = norm(p)
  if (host === WS && /^\/var\/lib\/docker\/volumes(\/|$)/.test(q)) return true
  if ((v.nodeDirs[host] ?? []).some(d => q === d || q.startsWith(d + '/') || d.startsWith(q + '/'))) return true
  return Object.keys(v.nodeFs[host] ?? {}).some(k => k === q || k.startsWith(q + '/'))
}
function hostFs(st: SimState, host: string, line: string): Result | undefined {
  const v = vx(st); const toks = tokenize(line); const w = toks.filter(x => !(x.op)).map(x => x.t)
  if (toks.some(x => x.op && x.t === '|')) return undefined
  const [cmd, ...a] = w; const fa = a.filter(x => !x.startsWith('-')); const fs = (v.nodeFs[host] ??= {})
  const tIdx = toks.findIndex(x => x.op && (x.t === '>' || x.t === '>>')); const target = tIdx >= 0 ? toks[tIdx + 1]?.t : undefined; const append = tIdx >= 0 && toks[tIdx].t === '>>'
  const docker = (p: string) => /^\/var\/lib\/docker\/volumes(\/|$)/.test(p)
  if (cmd === 'ls') {
    const d = norm(fa[0] ?? '/')
    if (host === WS && docker(d)) {
      if (d === '/var/lib/docker/volumes') return { out: v.dvols.map(x => x.name).sort().join('\n') }
      const m = /^\/var\/lib\/docker\/volumes\/([^/]+)(?:\/_data(\/.*)?)?$/.exec(d); const dv = m && v.dvols.find(x => x.name === m[1]); if (!dv) return { out: `ls: cannot access '${d}': No such file or directory`, err: true }
      if (!m![0].includes('_data')) return { out: '_data' }
      const pre = norm(m![2] ?? '/') === '/' ? '/' : norm(m![2]!) + '/'; return { out: [...new Set(Object.keys(dv.files).filter(k => k.startsWith(pre)).map(k => k.slice(pre.length).split('/')[0]).filter(Boolean))].sort().join('\n') }
    }
    if (!dirKnown(st, host, d)) return host === WS || (v.nodeDirs[host] ?? []).length || Object.keys(fs).length ? { out: `ls: cannot access '${fa[0] ?? d}': No such file or directory`, err: true } : undefined
    const pre = d === '/' ? '/' : d + '/'; const names = new Set(Object.keys(fs).filter(k => k.startsWith(pre)).map(k => k.slice(pre.length).split('/')[0]).filter(Boolean))
    for (const dd of v.nodeDirs[host] ?? []) if (dd.startsWith(pre)) names.add(dd.slice(pre.length).split('/')[0])
    return { out: [...names].filter(n => a.some(x => /^-.*a/.test(x)) || !n.startsWith('.')).sort().join('\n') }
  }
  if (cmd === 'cat') {
    if (!fa.length) return undefined
    const m = host === WS ? /^\/var\/lib\/docker\/volumes\/([^/]+)\/_data(\/.*)$/.exec(norm(fa[0])) : null
    if (m) { const c = v.dvols.find(x => x.name === m[1])?.files[norm(m[2])]; return c === undefined ? { out: `cat: ${fa[0]}: No such file or directory`, err: true } : { out: c.replace(/\n$/, '') } }
    const outs: string[] = []; for (const f of fa) { const c = fs[norm(f)]; if (c === undefined) { if (!Object.keys(fs).length && host !== WS) return undefined; return { out: `cat: ${f}: ${dirKnown(st, host, f) ? 'Is a directory' : 'No such file or directory'}`, err: true } } outs.push(c.replace(/\n$/, '')) }
    return { out: outs.join('\n') }
  }
  if (cmd === 'mkdir') { for (const f of fa) { const d = norm(f); (v.nodeDirs[host] ??= []).push(d) } return { out: '' } }
  if (cmd === 'echo' && target) { const t = norm(target); const parent = t.replace(/\/[^/]*$/, '') || '/'; if (!dirKnown(st, host, parent)) return { out: `-bash: ${target}: No such file or directory`, err: true }; const text = a.filter(x => x !== '-n').join(' ') + '\n'; fs[t] = (append ? (fs[t] ?? '') : '') + text; return { out: '' } }
  if (cmd === 'touch') { for (const f of fa) { const t = norm(f); if (fs[t] === undefined) fs[t] = '' } return { out: '' } }
  if (cmd === 'rm') { for (const f of fa) { const t = norm(f); delete fs[t]; if (a.some(x => /^-.*r/.test(x))) for (const k of Object.keys(fs)) if (k.startsWith(t + '/')) delete fs[k] } return { out: '' } }
  return undefined
}

// ---------- Objekte ----------
const SRC_KEYS = ['hostPath', 'nfs', 'csi', 'local', 'awsElasticBlockStore', 'gcePersistentDisk', 'azureDisk', 'azureFile', 'cephfs', 'iscsi', 'fc', 'flocker', 'rbd', 'vsphereVolume']
const PV_KEYS = ['capacity', 'accessModes', 'persistentVolumeReclaimPolicy', 'storageClassName', 'volumeMode', 'claimRef', 'nodeAffinity', 'mountOptions', ...SRC_KEYS]
const PVC_KEYS = ['accessModes', 'resources', 'storageClassName', 'selector', 'volumeName', 'volumeMode', 'dataSource', 'dataSourceRef']
const SC_TOP = ['apiVersion', 'kind', 'metadata', 'provisioner', 'parameters', 'reclaimPolicy', 'volumeBindingMode', 'allowVolumeExpansion', 'mountOptions', 'allowedTopologies']
const DEFAULT_ANN = 'storageclass.kubernetes.io/is-default-class'
const sel = (s: unknown, labels: Record<string, string>): boolean => {
  const m = asMap(s as never) as YM
  for (const [k, v] of Object.entries(asMap(m.matchLabels as never) as YM)) if (labels[k] !== String(v)) return false
  for (const e of asList(m.matchExpressions as never)) { const x = asMap(e as never) as YM; const k = str(x.key as never) ?? ''; const vals = asList(x.values as never).map(String); const has = labels[k] !== undefined
    const op = str(x.operator as never); if (op === 'In' && (!has || !vals.includes(labels[k]))) return false; if (op === 'NotIn' && has && vals.includes(labels[k])) return false; if (op === 'Exists' && !has) return false; if (op === 'DoesNotExist' && has) return false }
  return true
}
const labelsOf = (meta: YM) => Object.fromEntries(Object.entries(asMap(meta.labels as never) as YM).map(([k, v]) => [k, String(v)]))
const defaultSc = (st: SimState) => vx(st).scs.find(s => s.def)
const cloud = ['awsElasticBlockStore', 'gcePersistentDisk', 'azureDisk', 'azureFile', 'vsphereVolume']
function srcOf(spec: YM): { src: string; path?: string; detail: string } {
  const k = SRC_KEYS.find(x => spec[x] !== undefined) ?? 'hostPath'; const o = asMap(spec[k] as never) as YM
  if (k === 'hostPath' || k === 'local') return { src: k, path: str(o.path as never), detail: `Type:          ${k === 'hostPath' ? 'HostPath (bare host directory volume)' : 'LocalVolume (a persistent volume backed by local storage on a node)'}\n    Path:          ${str(o.path as never) ?? ''}\n    HostPathType:  ${str(o.type as never) ?? ''}` }
  if (k === 'nfs') return { src: k, detail: `Type:      NFS (an NFS mount that lasts the lifetime of a pod)\n    Server:    ${str(o.server as never) ?? ''}\n    Path:      ${str(o.path as never) ?? ''}\n    ReadOnly:  ${o.readOnly === true}` }
  if (k === 'csi') return { src: k, detail: `Type:              CSI (a Container Storage Interface (CSI) volume source)\n    Driver:            ${str(o.driver as never) ?? ''}\n    FSType:            ${str(o.fsType as never) ?? ''}\n    VolumeHandle:      ${str(o.volumeHandle as never) ?? ''}\n    ReadOnly:          false` }
  if (k === 'awsElasticBlockStore') return { src: k, detail: `Type:       AWSElasticBlockStore (a Persistent Disk resource in AWS)\n    VolumeID:   ${str(o.volumeID as never) ?? ''}\n    FSType:     ${str(o.fsType as never) ?? ''}\n    Partition:  0\n    ReadOnly:   false` }
  return { src: k, detail: `Type:  ${k}` }
}
function volObject(st: SimState, cmd: string, doc: YM, ns: string, fname: string, text: string): Result {
  const k = str(doc.kind as never) ?? ''; const meta = asMap(doc.metadata as never) as YM; const spec = asMap(doc.spec as never) as YM; const name = str(meta.name as never)
  const v = vx(st); const verb = cmd === 'create' ? 'creating' : 'applying'
  const inv = (what: string, msg: string): Result => ({ out: `The ${what} is invalid: ${msg}`, err: true })
  if (!name) return { out: `error: error validating "${fname}": metadata.name fehlt`, err: true }
  if (cmd === 'delete') return volDelete(st, kind(k) ?? 'pv', name, str(meta.namespace as never) ?? ns)
  if (k === 'PersistentVolume') {
    const what = `PersistentVolume "${name}"`
    for (const key of Object.keys(spec)) if (!PV_KEYS.includes(key)) return { out: `Error from server (BadRequest): error when ${verb} "${fname}": PersistentVolume in version "v1" cannot be handled as a PersistentVolume: strict decoding error: unknown field "spec.${key}"`, err: true }
    const cap = asMap(spec.capacity as never) as YM; if (cap.storage === undefined) return inv(what, 'spec.capacity: Required value: must specify capacity.storage')
    const c = qty(cap.storage); if (isNaN(c)) return inv(what, QERR('spec.capacity[storage]', cap.storage))
    const modes = asList(spec.accessModes as never).map(String); if (!modes.length) return inv(what, 'spec.accessModes: Required value: at least 1 access mode is required')
    const bm = modes.find(m => !MODES.includes(m)); if (bm) return inv(what, `spec.accessModes: Unsupported value: "${bm}": supported values: "ReadOnlyMany", "ReadWriteMany", "ReadWriteOnce", "ReadWriteOncePod"`)
    const srcs = SRC_KEYS.filter(x => spec[x] !== undefined); if (!srcs.length) return inv(what, 'spec: Required value: must specify a volume type')
    if (srcs.length > 1) return inv(what, 'spec: Forbidden: may not specify more than 1 volume type')
    const so = asMap(spec[srcs[0]] as never) as YM
    if ((srcs[0] === 'hostPath' || srcs[0] === 'local') && !str(so.path as never)) return inv(what, `spec.${srcs[0]}.path: Required value: path is required`)
    if (srcs[0] === 'nfs' && (!str(so.server as never) || !str(so.path as never))) return inv(what, 'spec.nfs.server: Required value: server is required')
    const rp = str(spec.persistentVolumeReclaimPolicy as never); if (rp && !['Retain', 'Delete', 'Recycle'].includes(rp)) return inv(what, `spec.persistentVolumeReclaimPolicy: Unsupported value: "${rp}": supported values: "Delete", "Recycle", "Retain"`)
    const sc = spec.storageClassName === undefined || spec.storageClassName === null ? '' : String(spec.storageClassName)
    const s = srcOf(spec); const cr = asMap(spec.claimRef as never) as YM
    const ex = v.pvs.find(p => p.name === name)
    const np: PV = { name, cap: c, capTxt: String(cap.storage), modes, reclaim: (rp as PV['reclaim']) ?? 'Retain', sc, phase: 'Available', src: s.src, path: s.path, srcDetail: s.detail, labels: labelsOf(meta), mode: str(spec.volumeMode as never) ?? 'Filesystem', created: st.t, pre: str(cr.name as never) ? { ns: str(cr.namespace as never) ?? 'default', name: str(cr.name as never)! } : undefined }
    if (ex) { if (cmd === 'create') return { out: `Error from server (AlreadyExists): error when creating "${fname}": persistentvolumes "${name}" already exists`, err: true }
      if (ex.phase === 'Bound' && (ex.cap !== np.cap || ex.src !== np.src || ex.path !== np.path)) return inv(what, 'spec.persistentvolumesource: Forbidden: spec.persistentvolumesource is immutable after creation')
      const same = ex.capTxt === np.capTxt && ex.reclaim === np.reclaim && ex.modes.join() === np.modes.join() && ex.path === np.path
      Object.assign(ex, { cap: np.cap, capTxt: np.capTxt, modes: np.modes, reclaim: np.reclaim, labels: np.labels, srcDetail: np.srcDetail, path: np.path, src: np.src }); volReconcile(st); return { out: `persistentvolume/${name} ${same ? 'unchanged' : 'configured'}` } }
    v.pvs.push(np); volReconcile(st); return { out: `persistentvolume/${name} created` }
  }
  if (k === 'PersistentVolumeClaim') {
    const what = `PersistentVolumeClaim "${name}"`; const pns = str(meta.namespace as never) ?? ns
    if (!st.namespaces.includes(pns)) return { out: `Error from server (NotFound): error when ${verb} "${fname}": namespaces "${pns}" not found`, err: true }
    for (const key of Object.keys(spec)) if (!PVC_KEYS.includes(key)) return { out: `Error from server (BadRequest): error when ${verb} "${fname}": PersistentVolumeClaim in version "v1" cannot be handled as a PersistentVolumeClaim: strict decoding error: unknown field "spec.${key}"`, err: true }
    const modes = asList(spec.accessModes as never); const mm = modes.map(String)
    if (!modes.length) return inv(what, 'spec.accessModes: Required value: at least 1 access mode is required')
    const bm = mm.find(m => !MODES.includes(m)); if (bm) return inv(what, `spec.accessModes: Unsupported value: "${bm}": supported values: "ReadOnlyMany", "ReadWriteMany", "ReadWriteOnce", "ReadWriteOncePod"`)
    const rq = asMap(asMap(spec.resources as never).requests as never) as YM; if (rq.storage === undefined) return inv(what, 'spec.resources[storage]: Required value')
    const q = qty(rq.storage); if (isNaN(q)) return inv(what, QERR('spec.resources[storage]', rq.storage))
    const ex = v.pvcs.find(c => c.name === name && c.ns === pns)
    const scSet = spec.storageClassName !== undefined && spec.storageClassName !== null
    if (ex) {
      if (cmd === 'create') return { out: `Error from server (AlreadyExists): error when creating "${fname}": persistentvolumeclaims "${name}" already exists`, err: true }
      if (scSet && (String(spec.storageClassName) !== (ex.sc ?? '')) || mm.join() !== ex.modes.join()) return inv(what, 'spec: Forbidden: spec is immutable after creation except resources.requests and volumeAttributesClassName for bound claims')
      if (q !== ex.req) { const r = resize(st, ex, q, String(rq.storage)); if (r) return r; return { out: `persistentvolumeclaim/${name} configured` } }
      return { out: `persistentvolumeclaim/${name} unchanged` }
    }
    const np: PVC = { name, ns: pns, req: q, reqTxt: String(rq.storage), modes: mm, sc: scSet ? String(spec.storageClassName) : defaultSc(st)?.name, selector: spec.selector as YM | undefined, phase: 'Pending', mode: str(spec.volumeMode as never) ?? 'Filesystem', created: st.t }
    ;(np as PVC & { wantVol?: string }).wantVol = str(spec.volumeName as never)
    v.pvcs.push(np); volReconcile(st); return { out: `persistentvolumeclaim/${name} created` }
  }
  if (k === 'StorageClass') {
    const what = `StorageClass.storage.k8s.io "${name}"`
    for (const key of Object.keys(doc)) if (!SC_TOP.includes(key)) return { out: `Error from server (BadRequest): error when ${verb} "${fname}": StorageClass in version "v1" cannot be handled as a StorageClass: strict decoding error: unknown field "${key}"`, err: true }
    const prov = str(doc.provisioner as never); if (!prov) return inv(what, 'provisioner: Required value')
    const rp = str(doc.reclaimPolicy as never); if (rp && !['Delete', 'Retain'].includes(rp)) return inv(what, `reclaimPolicy: Unsupported value: "${rp}": supported values: "Delete", "Retain"`)
    const bmode = str(doc.volumeBindingMode as never); if (bmode && !['Immediate', 'WaitForFirstConsumer'].includes(bmode)) return inv(what, `volumeBindingMode: Unsupported value: "${bmode}": supported values: "Immediate", "WaitForFirstConsumer"`)
    const def = String(asMap(meta.annotations as never)[DEFAULT_ANN] ?? '') === 'true'
    const params = Object.fromEntries(Object.entries(asMap(doc.parameters as never) as YM).map(([a, b]) => [a, String(b)]))
    const ex = v.scs.find(s => s.name === name)
    const n: SC = { name, prov, params, reclaim: (rp as SC['reclaim']) ?? 'Delete', bind: (bmode as SC['bind']) ?? 'Immediate', expand: doc.allowVolumeExpansion === true, def, created: st.t }
    if (ex) { if (cmd === 'create') return { out: `Error from server (AlreadyExists): error when creating "${fname}": storageclasses.storage.k8s.io "${name}" already exists`, err: true }
      if (ex.prov !== n.prov || ex.reclaim !== n.reclaim || ex.bind !== n.bind || JSON.stringify(ex.params) !== JSON.stringify(n.params)) return { out: `StorageClass.storage.k8s.io "${name}" is invalid: Forbidden: updates to parameters, provisioner, reclaimPolicy and volumeBindingMode are forbidden.`, err: true }
      const same = ex.expand === n.expand && ex.def === n.def; ex.expand = n.expand; if (n.def) setDefault(st, name); else ex.def = false; return { out: `storageclass.storage.k8s.io/${name} ${same ? 'unchanged' : 'configured'}` } }
    v.scs.push(n); if (def) setDefault(st, name); volReconcile(st); return { out: `storageclass.storage.k8s.io/${name} created` }
  }
  void text; return { out: `Für ${k} ist im Labor kein Speicher-Objekt hinterlegt.`, err: true }
}
export const volObjectOp = (st: SimState, cmd: string, doc: YM, ns: string, fname: string, text: string) => volObject(st, cmd, doc, ns, fname, text)
function setDefault(st: SimState, name: string) { for (const s of vx(st).scs) s.def = s.name === name }
function resize(st: SimState, c: PVC, q: number, txt: string): Result | null {
  const sc = vx(st).scs.find(s => s.name === c.sc)
  if (c.phase === 'Pending') { c.req = q; c.reqTxt = txt; volReconcile(st); return null }
  if (q < (c.cap ?? c.req)) return { out: `The PersistentVolumeClaim "${c.name}" is invalid: spec.resources.requests.storage: Forbidden: field can not be less than status.capacity`, err: true }
  const pv = vx(st).pvs.find(p => p.name === c.vol)
  if (!pv?.dyn || !sc?.expand) return { out: `The PersistentVolumeClaim "${c.name}" is invalid: spec: Forbidden: only dynamically provisioned pvc can be resized and the storageclass that provisions the pvc must support resize`, err: true }
  c.req = q; c.reqTxt = txt; c.cap = q; c.capTxt = txt; pv.cap = q; pv.capTxt = txt
  EMIT(st, 'Normal', 'VolumeResizeSuccessful', `persistentvolumeclaim/${c.name}`, 'external-resizer', `Resize volume succeeded`)
  return null
}

// ---------- Bindung, Provisionierung, Freigabe ----------
const provOk = (st: SimState, prov: string) => (vx(st).seed.provisioners ?? ['rancher.io/local-path']).includes(prov)
const worker = (st: SimState) => st.nodes.find(n => !n.unschedulable && !n.notReady && n.role !== 'control-plane') ?? st.nodes.find(n => !n.unschedulable && !n.notReady)
const pvMatches = (pv: PV, c: PVC, wantVol?: string): boolean => {
  if (pv.phase !== 'Available') return false
  if (wantVol && pv.name !== wantVol) return false
  if (pv.pre && !(pv.pre.name === c.name && pv.pre.ns === c.ns)) return false
  if ((pv.sc ?? '') !== (c.sc ?? '')) return false
  if (pv.mode !== c.mode) return false
  if (!c.modes.every(m => pv.modes.includes(m))) return false
  if (pv.cap < c.req) return false
  if (c.selector && !sel(c.selector, pv.labels)) return false
  return true
}
function bindTo(st: SimState, c: PVC, pv: PV) {
  pv.phase = 'Bound'; pv.claim = { ns: c.ns, name: c.name }; c.phase = 'Bound'; c.vol = pv.name; c.cap = pv.cap; c.capTxt = pv.capTxt
}
function provision(st: SimState, c: PVC, sc: SC, node?: string): PV {
  const v = vx(st); const name = `pvc-${(++v.seq * 2654435761 >>> 0).toString(16).padStart(8, '0')}-${(v.seq * 40503 >>> 0).toString(16).padStart(4, '0')}`
  const local = sc.prov === 'rancher.io/local-path'; const path = `/var/local-path-provisioner/${name}_${c.ns}_${c.name}`
  const n = node ?? worker(st)?.name
  const pv: PV = { name, cap: c.req, capTxt: c.reqTxt, modes: [...c.modes], reclaim: sc.reclaim, sc: sc.name, phase: 'Available', src: local ? 'hostPath' : 'csi', path: local ? path : undefined, srcDetail: local ? `Type:          HostPath (bare host directory volume)\n    Path:          ${path}\n    HostPathType:  DirectoryOrCreate` : `Type:              CSI (a Container Storage Interface (CSI) volume source)\n    Driver:            ${sc.prov}\n    FSType:            ext4\n    VolumeHandle:      vol-${name.slice(4, 12)}\n    ReadOnly:          false`, node: local ? n : undefined, labels: {}, mode: c.mode, created: st.t, dyn: true }
  v.pvs.push(pv); bindTo(st, c, pv)
  EMIT(st, 'Normal', 'ProvisioningSucceeded', `persistentvolumeclaim/${c.name}`, sc.prov, `Successfully provisioned volume ${name}`)
  return pv
}
/** Versucht ein PVC zu binden. `node` ist gesetzt, wenn ein Pod bereits eingeplant wird (WaitForFirstConsumer). */
function tryBind(st: SimState, c: PVC, node?: string): 'bound' | 'wait' | 'none' {
  const v = vx(st); const sc = c.sc ? v.scs.find(s => s.name === c.sc) : undefined
  const wantVol = (c as PVC & { wantVol?: string }).wantVol
  if (sc?.bind === 'WaitForFirstConsumer' && node === undefined) return 'wait'
  const cands = v.pvs.filter(p => pvMatches(p, c, wantVol) && (!p.node || node === undefined || p.node === node)).sort((a, b) => a.cap - b.cap)
  if (cands.length) { bindTo(st, c, cands[0]); EMIT(st, 'Normal', 'VolumeBound', `persistentvolumeclaim/${c.name}`, 'persistentvolume-controller', `Volume ${cands[0].name} bound`, true); return 'bound' }
  if (wantVol) return 'none'
  if (c.sc && sc && sc.prov !== 'kubernetes.io/no-provisioner' && provOk(st, sc.prov)) { provision(st, c, sc, node ?? undefined); c.dyn = true; return 'bound' }
  return 'none'
}
const pendingMsg = (st: SimState, c: PVC): { reason: string; msg: string } => {
  const sc = c.sc ? vx(st).scs.find(s => s.name === c.sc) : undefined
  if (c.sc && !sc) return { reason: 'ProvisioningFailed', msg: `storageclass.storage.k8s.io "${c.sc}" not found` }
  if (!sc) return { reason: 'FailedBinding', msg: 'no persistent volumes available for this claim and no storage class is set' }
  if (sc.bind === 'WaitForFirstConsumer') return { reason: 'WaitForFirstConsumer', msg: 'waiting for first consumer to be created before binding' }
  if (sc.prov === 'kubernetes.io/no-provisioner') return { reason: 'FailedBinding', msg: 'no persistent volumes available for this claim and no storage class is set'.replace('and no storage class is set', 'and the storage class has no provisioner') }
  return { reason: 'ExternalProvisioning', msg: `Waiting for a volume to be created either by the external provisioner '${sc.prov}' or manually by the system administrator. If volume creation is delayed, please verify that the provisioner is running and correctly registered.` }
}
const usersOf = (st: SimState, c: PVC) => st.pods.filter(p => p.ns === c.ns && volsOf(p).some(x => str(claimOf(x).claimName as never) === c.name))
function release(st: SimState, c: PVC) {
  const v = vx(st); const pv = v.pvs.find(p => p.name === c.vol); v.pvcs = v.pvcs.filter(x => x !== c); if (!pv) return
  const gone = () => { v.pvs = v.pvs.filter(x => x !== pv); delete v.pvFs[pv.name]; if (pv.path && pv.node && v.nodeFs[pv.node]) for (const k of Object.keys(v.nodeFs[pv.node])) if (k.startsWith(pv.path + '/')) delete v.nodeFs[pv.node][k] }
  if (pv.term) { gone(); return }
  const tmp = pv.src === 'hostPath' && /^\/tmp\/.+/.test(pv.path ?? '')
  if (pv.reclaim === 'Retain') { pv.phase = 'Released'; return }
  if (pv.reclaim === 'Delete') {
    if (pv.dyn || pv.src === 'csi' || tmp) { gone(); EMIT(st, 'Normal', 'VolumeDeleted', `persistentvolume/${pv.name}`, 'persistentvolume-controller', `Volume ${pv.name} deleted`); return }
    pv.phase = 'Failed'; pv.msg = pv.src === 'hostPath' ? `host_path deleter only supports /tmp/.+ but received provided ${pv.path}` : `error getting deleter volume plugin for volume "${pv.name}": no deletable volume plugin matched`
    EMIT(st, 'Warning', 'VolumeFailedDelete', `persistentvolume/${pv.name}`, 'persistentvolume-controller', pv.msg); return
  }
  if (tmp || pv.src === 'nfs') { delete v.pvFs[pv.name]; if (pv.path && pv.node && v.nodeFs[pv.node]) for (const k of Object.keys(v.nodeFs[pv.node])) if (k.startsWith(pv.path + '/')) delete v.nodeFs[pv.node][k]; pv.phase = 'Available'; pv.claim = undefined; pv.pre = undefined; EMIT(st, 'Normal', 'VolumeRecycled', `persistentvolume/${pv.name}`, 'persistentvolume-controller', 'Volume recycled'); return }
  pv.phase = 'Failed'; pv.msg = `no volume plugin matched`; EMIT(st, 'Warning', 'VolumeFailedRecycle', `persistentvolume/${pv.name}`, 'persistentvolume-controller', 'Volume failed to recycle: no recycler plugin')
}
export function volReconcile(st: SimState) {
  const v = vx(st)
  for (const c of [...v.pvcs]) if (c.term && !usersOf(st, c).length) release(st, c)
  for (const c of v.pvcs) {
    if (c.phase !== 'Pending' || c.term) continue
    if (tryBind(st, c) === 'none') { const m = pendingMsg(st, c); EMIT(st, 'Normal', m.reason, `persistentvolumeclaim/${c.name}`, 'persistentvolume-controller', m.msg, true) }
    else if (c.phase === 'Pending') { const m = pendingMsg(st, c); EMIT(st, 'Normal', m.reason, `persistentvolumeclaim/${c.name}`, 'persistentvolume-controller', m.msg, true) }
  }
  if (!RETRYING && st.pods.some(p => p.pending && volsOf(p).some(x => x.persistentVolumeClaim !== undefined))) { RETRYING = true; try { RETRY(st) } finally { RETRYING = false } }
  // PV, deren Claim verschwunden ist (z. B. per Seed)
  for (const pv of v.pvs) if (pv.phase === 'Bound' && !v.pvcs.some(c => c.vol === pv.name)) { pv.phase = 'Released' }
}

// ---------- Scheduler-Anbindung ----------
export function volGate(st: SimState, p: SPod): string | null {
  const n = st.nodes.length; const pre = `0/${n} nodes are available: `; const post = `. preemption: 0/${n} nodes are available: ${n} Preemption is not helpful for scheduling.`
  for (const vol of volsOf(p)) {
    if (vol.persistentVolumeClaim === undefined) continue
    const cn = str(claimOf(vol).claimName as never) ?? ''; const c = vx(st).pvcs.find(x => x.name === cn && x.ns === p.ns)
    if (!c) return `${pre}persistentvolumeclaim "${cn}" not found${post}`.replace(`${pre}persistentvolumeclaim "${cn}" not found${post}`, `persistentvolumeclaim "${cn}" not found`)
    if (c.term) return `persistentvolumeclaim "${cn}" is being deleted`
    const sc = c.sc ? vx(st).scs.find(s => s.name === c.sc) : undefined
    if (c.phase === 'Pending' && sc?.bind !== 'WaitForFirstConsumer') return `${pre}pod has unbound immediate PersistentVolumeClaims${post}`
    if (c.modes.includes('ReadWriteOncePod') && usersOf(st, c).some(o => o !== p && !o.pending && o.node !== '')) return `${pre}${n} node(s) unavailable due to PersistentVolumeClaim with ReadWriteOncePod access mode already in use${post}`
  }
  return null
}
export function volPlace(st: SimState, p: SPod, node: string): { node?: string; fail?: string } {
  const n = st.nodes.length; const post = `. preemption: 0/${n} nodes are available: ${n} Preemption is not helpful for scheduling.`
  let target = node; const pinned = new Set<string>()
  for (const vol of volsOf(p)) {
    if (vol.persistentVolumeClaim === undefined) continue
    const c = vx(st).pvcs.find(x => x.name === str(claimOf(vol).claimName as never) && x.ns === p.ns); if (!c) continue
    if (c.phase === 'Bound') { const pv = vx(st).pvs.find(x => x.name === c.vol); if (pv?.node) pinned.add(pv.node) }
  }
  if (pinned.size > 1) return { fail: `0/${n} nodes are available: ${n} node(s) had volume node affinity conflict${post}` }
  if (pinned.size === 1) { target = [...pinned][0]; if (!st.nodes.some(x => x.name === target && !x.notReady)) return { fail: `0/${n} nodes are available: ${n} node(s) had volume node affinity conflict${post}` } }
  for (const vol of volsOf(p)) {
    if (vol.persistentVolumeClaim === undefined) continue
    const c = vx(st).pvcs.find(x => x.name === str(claimOf(vol).claimName as never) && x.ns === p.ns); if (!c || c.phase !== 'Pending') continue
    if (tryBind(st, c, target) === 'none') return { fail: `0/${n} nodes are available: ${n} node(s) didn't find available persistent volumes to bind${post}` }
  }
  return { node: target }
}

// ---------- Takt: Mounts prüfen, Startskript ----------
const ptype = (x: unknown) => str(x as never) ?? ''
export function volTick(st: SimState) {
  const v = vx(st); volReconcile(st)
  const live = new Set(st.pods.map(podKey))
  for (const m of [v.layers, v.empties, v.started, v.mfail] as Record<string, unknown>[]) for (const k of Object.keys(m)) { const bk = (/^[^/]+\/[^@]+@-?[\d.]+/.exec(k) ?? [''])[0]; if (!live.has(bk)) delete m[k] }
  const claimUsers: Record<string, SPod[]> = {}
  for (const p of st.pods) { if (p.pending || p.node === '') continue; for (const vol of volsOf(p)) { const c = vol.persistentVolumeClaim !== undefined ? vx(st).pvcs.find(x => x.name === str(claimOf(vol).claimName as never) && x.ns === p.ns) : undefined; if (c?.vol) (claimUsers[c.vol] ??= []).push(p) } }
  for (const p of st.pods) {
    if (p.pending || p.node === '' || !p.spec?.raw || p.static) continue
    const vols = volsOf(p); if (!vols.length && !startScript(p)) continue
    const key = podKey(p); let fail: { reason: string; msg: string } | undefined
    for (const vol of vols) {
      const vn = str(vol.name as never) ?? ''
      if (vol.hostPath !== undefined) {
        const hp = asMap(vol.hostPath as never) as YM; const path = norm(ptype(hp.path)); const type = ptype(hp.type); const fs = nodeFiles(st, p.node)
        const isDir = dirKnown(st, p.node, path), isFile = fs[path] !== undefined
        if (type === 'DirectoryOrCreate' && !isDir && !isFile) (v.nodeDirs[p.node] ??= []).push(path)
        else if (type === 'FileOrCreate' && !isFile) { if (isDir) fail = { reason: 'FailedMount', msg: `MountVolume.SetUp failed for volume "${vn}" : hostPath type check failed: ${path} is not a file` }; else fs[path] = '' }
        else if (type === 'Directory' && !isDir) fail = { reason: 'FailedMount', msg: `MountVolume.SetUp failed for volume "${vn}" : hostPath type check failed: ${path} is not a directory` }
        else if (type === 'File' && !isFile) fail = { reason: 'FailedMount', msg: `MountVolume.SetUp failed for volume "${vn}" : hostPath type check failed: ${path} is not a file` }
      } else if (vol.persistentVolumeClaim !== undefined) {
        const { pvc, pv } = pvFor(st, p, vol)
        if (!pvc || !pv) fail = { reason: 'FailedMount', msg: `persistentvolumeclaim "${str(claimOf(vol).claimName as never) ?? ''}" not found` }
        else if (cloud.includes(pv.src)) fail = { reason: 'FailedAttachVolume', msg: `AttachVolume.Attach failed for volume "${pv.name}" : the in-tree ${pv.src} plugin is not available and this cluster has no cloud provider (use a CSI driver)` }
        else if (pv.src === 'nfs') fail = undefined
        else if (!LOCALISH.includes(pv.src) && pv.modes.includes('ReadWriteOnce') && !pv.modes.includes('ReadWriteMany')) {
          const us = (claimUsers[pv.name] ?? []).sort((a, b) => a.created - b.created); const first = us[0]
          if (first && first.node !== p.node) fail = { reason: 'FailedAttachVolume', msg: `Multi-Attach error for volume "${pv.name}" Volume is already used by pod(s) ${first.name}` }
        }
        if (!fail && pv?.node && pv.node !== p.node) fail = { reason: 'FailedMount', msg: `MountVolume.SetUp failed for volume "${pv.name}" : volume node affinity conflict (data lives on ${pv.node})` }
      }
      if (fail) break
    }
    if (fail) { if (!p.status) { p.status = 'ContainerCreating'; v.mfail[key] = fail.reason }; EMIT(st, 'Warning', fail.reason, `pod/${p.name}`, 'kubelet', fail.msg, true); continue }
    if (v.mfail[key] && p.status === 'ContainerCreating') { delete v.mfail[key]; p.status = undefined }
    if (p.status || v.started[key]) continue
    v.started[key] = true
    const sc = startScript(p)
    if (sc) { const env = podEnv(st, p); fsExec(env, ['sh', '-c', sc]) }
  }
}

// ---------- Ausgabe ----------
const abbr = (m: string[]) => m.map(x => MSHORT[x] ?? x).join(',')
const tab = (h: Hooks, rows: string[][]) => h.table(rows)
const pvRow = (st: SimState, h: Hooks, p: PV) => [p.name, p.capTxt, abbr(p.modes), p.reclaim, p.term ? 'Terminating' : p.phase, p.claim ? `${p.claim.ns}/${p.claim.name}` : '', p.sc, '<unset>', p.msg ?? '', h.age(st, p.created)]
const pvcRow = (st: SimState, h: Hooks, c: PVC, all: boolean) => [...(all ? [c.ns] : []), c.name, c.term ? 'Terminating' : c.phase, c.vol ?? '', c.capTxt ?? '', c.cap ? abbr(c.modes) : '', c.sc ?? '', '<unset>', h.age(st, c.created)]
const evOf = (st: SimState, obj: string, h: Hooks) => { const e = st.events.filter(x => x.obj === obj); return e.length ? `Events:\n  Type    Reason  Age  From  Message\n  ----    ------  ---  ----  -------\n${e.map(x => `  ${x.type.padEnd(7)} ${x.reason}  ${h.age(st, x.t)}  ${x.from}  ${x.msg}`).join('\n')}` : 'Events:  <none>' }
function describe(st: SimState, k: 'pv' | 'pvc' | 'sc', name: string | undefined, ns: string, h: Hooks): Result {
  const v = vx(st)
  if (k === 'pv') {
    const l = v.pvs.filter(p => !name || p.name === name); if (name && !l.length) return { out: `Error from server (NotFound): persistentvolumes "${name}" not found`, err: true }
    return { out: l.map(p => `Name:            ${p.name}\nLabels:          ${Object.entries(p.labels).map(([a, b]) => `${a}=${b}`).join('\n                 ') || '<none>'}\nAnnotations:     ${p.dyn ? 'pv.kubernetes.io/provisioned-by: ' + (v.scs.find(s => s.name === p.sc)?.prov ?? '') : p.claim ? 'pv.kubernetes.io/bound-by-controller: yes' : '<none>'}\nFinalizers:      [kubernetes.io/pv-protection]\nStorageClass:    ${p.sc}\nStatus:          ${p.term ? 'Terminating' : p.phase}\nClaim:           ${p.claim ? `${p.claim.ns}/${p.claim.name}` : ''}\nReclaim Policy:  ${p.reclaim}\nAccess Modes:    ${abbr(p.modes)}\nVolumeMode:      ${p.mode}\nCapacity:        ${p.capTxt}\nNode Affinity:   ${p.node ? `\n  Required Terms:  \n    Term 0:        kubernetes.io/hostname in [${p.node}]` : '<none>'}\nMessage:         ${p.msg ?? ''}\nSource:\n    ${p.srcDetail}\n${evOf(st, `persistentvolume/${p.name}`, h)}`).join('\n\n') }
  }
  if (k === 'pvc') {
    const l = v.pvcs.filter(c => c.ns === ns && (!name || c.name === name)); if (name && !l.length) return { out: `Error from server (NotFound): persistentvolumeclaims "${name}" not found`, err: true }
    if (!l.length) return { out: `No resources found in ${ns} namespace.` }
    return { out: l.map(c => `Name:          ${c.name}\nNamespace:     ${c.ns}\nStorageClass:  ${c.sc ?? ''}\nStatus:        ${c.term ? 'Terminating' : c.phase}\nVolume:        ${c.vol ?? ''}\nLabels:        <none>\nAnnotations:   ${c.dyn ? 'volume.kubernetes.io/storage-provisioner: ' + (v.scs.find(s => s.name === c.sc)?.prov ?? '') : c.vol ? 'pv.kubernetes.io/bind-completed: yes' : '<none>'}\nFinalizers:    [kubernetes.io/pvc-protection]\nCapacity:      ${c.capTxt ?? ''}\nAccess Modes:  ${c.cap ? abbr(c.modes) : ''}\nVolumeMode:    ${c.mode}\nUsed By:       ${usersOf(st, c).map(p => p.name).join('\n               ') || '<none>'}\n${evOf(st, `persistentvolumeclaim/${c.name}`, h)}`).join('\n\n') }
  }
  const l = v.scs.filter(s => !name || s.name === name); if (name && !l.length) return { out: `Error from server (NotFound): storageclasses.storage.k8s.io "${name}" not found`, err: true }
  return { out: l.map(s => `Name:            ${s.name}\nIsDefaultClass:  ${s.def ? 'Yes' : 'No'}\nAnnotations:     ${s.def ? `${DEFAULT_ANN}=true` : '<none>'}\nProvisioner:           ${s.prov}\nParameters:            ${Object.entries(s.params).map(([a, b]) => `${a}=${b}`).join(',') || '<none>'}\nAllowVolumeExpansion:  ${s.expand}\nMountOptions:          <none>\nReclaimPolicy:         ${s.reclaim}\nVolumeBindingMode:     ${s.bind}\nEvents:                <none>`).join('\n\n') }
}
function toYaml(st: SimState, k: 'pv' | 'pvc' | 'sc', name: string | undefined, ns: string): Result {
  const v = vx(st)
  if (k === 'pv') { const p = v.pvs.find(x => x.name === name); if (!p) return { out: `Error from server (NotFound): persistentvolumes "${name ?? ''}" not found`, err: true }; return { out: `apiVersion: v1\nkind: PersistentVolume\nmetadata:\n  name: ${p.name}\nspec:\n  accessModes:\n${p.modes.map(m => `  - ${m}`).join('\n')}\n  capacity:\n    storage: ${p.capTxt}\n${p.claim ? `  claimRef:\n    name: ${p.claim.name}\n    namespace: ${p.claim.ns}\n` : ''}  persistentVolumeReclaimPolicy: ${p.reclaim}\n  storageClassName: ${p.sc}\n  volumeMode: ${p.mode}\n${p.src === 'hostPath' ? `  hostPath:\n    path: ${p.path}\n` : ''}status:\n  phase: ${p.phase}` } }
  if (k === 'pvc') { const c = v.pvcs.find(x => x.name === name && x.ns === ns); if (!c) return { out: `Error from server (NotFound): persistentvolumeclaims "${name ?? ''}" not found`, err: true }; return { out: `apiVersion: v1\nkind: PersistentVolumeClaim\nmetadata:\n  name: ${c.name}\n  namespace: ${c.ns}\nspec:\n  accessModes:\n${c.modes.map(m => `  - ${m}`).join('\n')}\n  resources:\n    requests:\n      storage: ${c.reqTxt}\n${c.sc !== undefined ? `  storageClassName: ${c.sc}\n` : ''}${c.vol ? `  volumeName: ${c.vol}\n` : ''}  volumeMode: ${c.mode}\nstatus:\n  phase: ${c.phase}${c.cap ? `\n  capacity:\n    storage: ${c.capTxt}` : ''}` } }
  const s = v.scs.find(x => x.name === name); if (!s) return { out: `Error from server (NotFound): storageclasses.storage.k8s.io "${name ?? ''}" not found`, err: true }
  return { out: `apiVersion: storage.k8s.io/v1\nkind: StorageClass\nmetadata:\n  name: ${s.name}\n${s.def ? `  annotations:\n    ${DEFAULT_ANN}: "true"\n` : ''}provisioner: ${s.prov}\nreclaimPolicy: ${s.reclaim}\nvolumeBindingMode: ${s.bind}\nallowVolumeExpansion: ${s.expand}` }
}
function volDelete(st: SimState, k: 'pv' | 'pvc' | 'sc', name: string, ns: string): Result {
  const v = vx(st)
  if (k === 'pv') { const p = v.pvs.find(x => x.name === name); if (!p) return { out: `Error from server (NotFound): persistentvolumes "${name}" not found`, err: true }
    if (p.phase === 'Bound') { p.term = true; return { out: `persistentvolume "${name}" deleted\n(Der Löschvorgang hängt: Finalizer kubernetes.io/pv-protection – das PV bleibt \`Terminating\`, solange es an ein PVC gebunden ist.)` } }
    v.pvs = v.pvs.filter(x => x !== p); delete v.pvFs[name]; return { out: `persistentvolume "${name}" deleted` } }
  if (k === 'pvc') { const c = v.pvcs.find(x => x.name === name && x.ns === ns); if (!c) return { out: `Error from server (NotFound): persistentvolumeclaims "${name}" not found`, err: true }
    c.term = true; volReconcile(st)
    return v.pvcs.includes(c) ? { out: `persistentvolumeclaim "${name}" deleted\n(Der Löschvorgang hängt: Finalizer kubernetes.io/pvc-protection – das PVC bleibt \`Terminating\`, bis kein Pod es mehr nutzt: ${usersOf(st, c).map(p => p.name).join(', ')}.)` } : { out: `persistentvolumeclaim "${name}" deleted` } }
  const s = v.scs.find(x => x.name === name); if (!s) return { out: `Error from server (NotFound): storageclasses.storage.k8s.io "${name}" not found`, err: true }
  v.scs = v.scs.filter(x => x !== s); return { out: `storageclass.storage.k8s.io "${name}" deleted` }
}
const fixJson = (t: string) => t.replace(/"[^"]*"|[A-Za-z0-9_./-]+/g, m => (m.startsWith('"') || /^(true|false|null|-?\d+)$/.test(m) ? m : `"${m}"`))
function patch(st: SimState, k: 'pv' | 'pvc' | 'sc', name: string, ns: string, pj: string): Result {
  const v = vx(st); let j: YM; try { j = JSON.parse(/"/.test(pj) ? pj : fixJson(pj)) as YM } catch { try { j = JSON.parse(fixJson(pj)) as YM } catch { return { out: `error: unable to parse "${pj}": invalid JSON`, err: true } } }
  const spec = asMap(j.spec as never) as YM
  if (k === 'pv') {
    const p = v.pvs.find(x => x.name === name); if (!p) return { out: `Error from server (NotFound): persistentvolumes "${name}" not found`, err: true }
    const rp = str(spec.persistentVolumeReclaimPolicy as never); if (rp) { if (!['Retain', 'Delete', 'Recycle'].includes(rp)) return { out: `The PersistentVolume "${name}" is invalid: spec.persistentVolumeReclaimPolicy: Unsupported value: "${rp}": supported values: "Delete", "Recycle", "Retain"`, err: true }; p.reclaim = rp as PV['reclaim'] }
    if ('claimRef' in spec && (spec.claimRef === null || spec.claimRef === undefined)) { if (p.phase === 'Released') { p.phase = 'Available'; p.claim = undefined; p.pre = undefined; volReconcile(st) } else if (p.phase === 'Bound') return { out: `persistentvolume/${name} patched (no change)\n(Ein gebundenes PV behält seinen claimRef, solange das PVC existiert.)` } }
    return { out: `persistentvolume/${name} patched` }
  }
  if (k === 'pvc') {
    const c = v.pvcs.find(x => x.name === name && x.ns === ns); if (!c) return { out: `Error from server (NotFound): persistentvolumeclaims "${name}" not found`, err: true }
    const rq = asMap(asMap(spec.resources as never).requests as never) as YM
    if (rq.storage !== undefined) { const q = qty(rq.storage); if (isNaN(q)) return { out: `The PersistentVolumeClaim "${name}" is invalid: ${QERR('spec.resources[storage]', rq.storage)}`, err: true }; if (q === c.req) return { out: `persistentvolumeclaim/${name} patched (no change)` }; const r = resize(st, c, q, String(rq.storage)); if (r) return r }
    return { out: `persistentvolumeclaim/${name} patched` }
  }
  const s = v.scs.find(x => x.name === name); if (!s) return { out: `Error from server (NotFound): storageclasses.storage.k8s.io "${name}" not found`, err: true }
  const ann = asMap(asMap(j.metadata as never).annotations as never) as YM
  if (ann[DEFAULT_ANN] !== undefined) { if (String(ann[DEFAULT_ANN]) === 'true') setDefault(st, name); else s.def = false }
  return { out: `storageclass.storage.k8s.io/${name} patched` }
}
export function podVolCheck(spec: YM, podName: string): string | null {
  const vols = asList(spec.volumes as never).map(x => asMap(x as never) as YM); const names = new Set<string>(); const bad = (m: string) => `The Pod "${podName}" is invalid: ${m}`
  const KNOWN = ['emptyDir', 'hostPath', 'persistentVolumeClaim', 'configMap', 'secret', 'projected', 'downwardAPI', 'nfs', 'csi', 'awsElasticBlockStore', 'gcePersistentDisk', 'azureDisk', 'azureFile', 'ephemeral', 'image']
  for (let i = 0; i < vols.length; i++) {
    const x = vols[i]; const n = str(x.name as never)
    if (!n) return bad(`spec.volumes[${i}].name: Required value`)
    if (names.has(n)) return bad(`spec.volumes[${i}].name: Duplicate value: "${n}"`)
    names.add(n)
    const kinds = Object.keys(x).filter(k => k !== 'name'); if (!kinds.length) return bad(`spec.volumes[${i}]: Required value: must specify a volume type`)
    const unk = kinds.find(k => !KNOWN.includes(k)); if (unk) return `Error from server (BadRequest): error when creating: Pod in version "v1" cannot be handled as a Pod: strict decoding error: unknown field "spec.volumes[${i}].${unk}"`
    if (kinds.length > 1) return bad(`spec.volumes[${i}]: Forbidden: may not specify more than 1 volume type`)
    if (x.hostPath !== undefined) { const hp = asMap(x.hostPath as never) as YM; if (!str(hp.path as never)) return bad(`spec.volumes[${i}].hostPath.path: Required value: path is required`); const t = str(hp.type as never); if (t !== undefined && !['', 'DirectoryOrCreate', 'Directory', 'FileOrCreate', 'File', 'Socket', 'CharDevice', 'BlockDevice'].includes(t)) return bad(`spec.volumes[${i}].hostPath.type: Unsupported value: "${t}": supported values: "", "BlockDevice", "CharDevice", "Directory", "DirectoryOrCreate", "File", "FileOrCreate", "Socket"`) }
    if (x.persistentVolumeClaim !== undefined && !str(claimOf(x).claimName as never)) return bad(`spec.volumes[${i}].persistentVolumeClaim.claimName: Required value`)
  }
  const cs = asList(spec.containers as never).map(c => asMap(c as never) as YM)
  for (let ci = 0; ci < cs.length; ci++) { const ms = asList(cs[ci].volumeMounts as never).map(m => asMap(m as never) as YM); for (let i = 0; i < ms.length; i++) { const mn = str(ms[i].name as never); if (!str(ms[i].mountPath as never)) return bad(`spec.containers[${ci}].volumeMounts[${i}].mountPath: Required value`); if (!mn || !names.has(mn)) return bad(`spec.containers[${ci}].volumeMounts[${i}].name: Not found: "${mn ?? ''}"`) } }
  return null
}

// ---------- kubectl ----------
let GUARD = false
export function volCmd(st: SimState, line: string, args: string[], h: Hooks, runFn: (l: string) => Result): Result | null {
  const a = args.length ? args : words(line)
  if (a[0] === 'docker' && !st.host) {
    if (a[1] === 'volume') return dockerVolume(st, a, name => { const d = ensureSec(st) as unknown as { w?: { docker?: { id: string; name?: string; vm?: DMount[] }[] } }; return (d.w?.docker ?? []).filter(c => c.vm?.some(m => m.vol === name)).map(c => c.name ?? c.id.slice(0, 12)) })
    if (a[1] === 'plugin') return dockerPlugin(st, a)
  }
  if (a[0] !== 'kubectl') return hostCmd(st, line, a)
  const w = words(line); const sub = w[1]; const ns = nsFlag(w, st)
  const pos = w.slice(1).filter((x, i, l) => !x.startsWith('-') && !(i > 0 && ['-n', '--namespace', '-o', '--output', '-p', '--patch', '-c', '--container'].includes(l[i - 1])))
  const all = w.includes('-A') || w.includes('--all-namespaces')
  const oi = w.findIndex(x => x === '-o' || x === '--output'); const ofmt = oi >= 0 ? w[oi + 1] : w.find(x => x.startsWith('--output='))?.slice(9) ?? (w.find(x => x.startsWith('-o') && x.length > 2)?.slice(2))
  if (sub === 'get' && pos[1] && pos[1].includes(',') && pos[1].split(',').every(x => kind(x))) {
    const outs = pos[1].split(',').map(x => runFn(`kubectl get ${x}${all ? ' -A' : ` -n ${ns}`}`)); return { out: outs.map(o => o.out).join('\n\n') }
  }
  const k = kind(pos[1])
  if (k && sub === 'get') {
    const name = pos[2]; const v = vx(st)
    if (ofmt === 'yaml' || ofmt === 'json') { if (!name) return null; return toYaml(st, k, name, ns) }
    if (k === 'pv') { const l = v.pvs.filter(p => !name || p.name === name); if (name && !l.length) return { out: `Error from server (NotFound): persistentvolumes "${name}" not found`, err: true }; return l.length ? { out: tab(h, [['NAME', 'CAPACITY', 'ACCESS MODES', 'RECLAIM POLICY', 'STATUS', 'CLAIM', 'STORAGECLASS', 'VOLUMEATTRIBUTESCLASS', 'REASON', 'AGE'], ...l.map(p => pvRow(st, h, p))]) } : { out: 'No resources found' } }
    if (k === 'pvc') { const l = v.pvcs.filter(c => (all || c.ns === ns) && (!name || c.name === name)); if (name && !l.length) return { out: `Error from server (NotFound): persistentvolumeclaims "${name}" not found`, err: true }; return l.length ? { out: tab(h, [[...(all ? ['NAMESPACE'] : []), 'NAME', 'STATUS', 'VOLUME', 'CAPACITY', 'ACCESS MODES', 'STORAGECLASS', 'VOLUMEATTRIBUTESCLASS', 'AGE'], ...l.map(c => pvcRow(st, h, c, all))]) } : { out: all ? 'No resources found' : `No resources found in ${ns} namespace.` } }
    const l = v.scs.filter(s => !name || s.name === name); if (name && !l.length) return { out: `Error from server (NotFound): storageclasses.storage.k8s.io "${name}" not found`, err: true }
    return l.length ? { out: tab(h, [['NAME', 'PROVISIONER', 'RECLAIMPOLICY', 'VOLUMEBINDINGMODE', 'ALLOWVOLUMEEXPANSION', 'AGE'], ...l.map(s => [s.def ? `${s.name} (default)` : s.name, s.prov, s.reclaim, s.bind, String(s.expand), h.age(st, s.created)])]) } : { out: 'No resources found' }
  }
  if (k && sub === 'describe') return describe(st, k, pos[2], ns, h)
  if (k && sub === 'delete') { if (!pos[2]) return { out: 'error: resource(s) were provided, but no name was specified', err: true }; return volDelete(st, k, pos[2], ns) }
  if (k && sub === 'patch') { const pm = /(?:\s-p|\s--patch)[ =]\s*(?:'([^']*)'|"((?:[^"\\]|\\.)*)"|(\S+))/.exec(line); const pj = pm ? (pm[1] ?? pm[2]?.replace(/\\"/g, '"') ?? pm[3]) : undefined; if (!pos[2] || !pj) return null; return patch(st, k, pos[2], ns, pj) }
  if (sub === 'annotate' && kind(pos[1]) === 'sc') { const an = w.find(x => x.startsWith(DEFAULT_ANN + '=')); const s = vx(st).scs.find(x => x.name === pos[2]); if (!s) return { out: `Error from server (NotFound): storageclasses.storage.k8s.io "${pos[2] ?? ''}" not found`, err: true }; if (an) { if (an.endsWith('=true')) setDefault(st, s.name); else s.def = false; return { out: `storageclass.storage.k8s.io/${s.name} annotated` } } }
  if (sub === 'describe' && ['pod', 'pods', 'po'].includes(pos[1] ?? '')) {
    if (GUARD) return null
    GUARD = true; let r: Result; try { r = runFn(line) } finally { GUARD = false }
    const p = st.pods.find(x => x.name === pos[2] && x.ns === ns); if (!p || r.err || !volsOf(p).length || /\nVolumes:\n/.test(r.out)) return null
    const lines = volsOf(p).map(x => { const n = str(x.name as never); if (x.emptyDir !== undefined) return `  ${n}:\n    Type:       EmptyDir (a temporary directory that shares a pod's lifetime)\n    Medium:     \n    SizeLimit:  <unset>`; if (x.hostPath !== undefined) { const hp = asMap(x.hostPath as never) as YM; return `  ${n}:\n    Type:          HostPath (bare host directory volume)\n    Path:          ${str(hp.path as never)}\n    HostPathType:  ${str(hp.type as never) ?? ''}` } if (x.persistentVolumeClaim !== undefined) return `  ${n}:\n    Type:       PersistentVolumeClaim (a reference to a PersistentVolumeClaim in the same namespace)\n    ClaimName:  ${str(claimOf(x).claimName as never)}\n    ReadOnly:   ${claimOf(x).readOnly === true}`; return `  ${n}:\n    Type:  ${Object.keys(x).find(y => y !== 'name')}` })
    const block = `Volumes:\n${lines.join('\n')}\n`; const res = /\nQoS Class:/.test(r.out) ? r.out.replace(/\nQoS Class:/, `\n${block}QoS Class:`) : /\nEvents:/.test(r.out) ? r.out.replace(/\nEvents:/, `\n${block}Events:`) : r.out
    return { out: res }
  }
  if (sub === 'exec') {
    const di = w.indexOf('--'); if (di < 0) return null
    const pn = w.slice(2, di).find((x, i, l) => !x.startsWith('-') && !(i > 0 && ['-n', '--namespace', '-c', '--container'].includes(l[i - 1])))
    const p = st.pods.find(x => x.name === pn && x.ns === ns); if (!p || p.pending || p.status || p.node === '') return null
    const ci = w.findIndex(x => x === '-c' || x === '--container'); const cn = ci >= 0 && ci < di ? w[ci + 1] : undefined
    const env = podEnv(st, p, cn); const r = fsExec(env, w.slice(di + 1)); if (!r) return null
    if ((r as Result & { killed?: boolean }).killed) return { out: 'command terminated with exit code 137', err: true }
    return r.err ? { ...r, out: r.out + '\ncommand terminated with exit code 1' } : r
  }
  return null
}
const OWN = /^\/(data|mnt|srv|volumes|var\/local-path-provisioner|var\/lib\/docker|opt\/data)(\/|$)/
function hostCmd(st: SimState, line: string, a: string[]): Result | null {
  const first = a[0]; if (!['ls', 'cat', 'mkdir', 'echo', 'touch', 'rm'].includes(first)) return null
  const host = st.host ?? WS; const toks = tokenize(line)
  if (toks.some(x => x.op && x.t === '|')) return null
  const tIdx = toks.findIndex(x => x.op && (x.t === '>' || x.t === '>>')); const target = tIdx >= 0 ? toks[tIdx + 1]?.t : undefined
  const paths = toks.filter(x => !x.op).map(x => x.t).slice(1).filter(x => x.startsWith('/'))
  if (target?.startsWith('/')) paths.push(target)
  if (!paths.length) return null
  if (first === 'mkdir') { if (!paths.every(x => OWN.test(x) || managed(st, host, x))) return null; return hostFs(st, host, line) ?? null }
  if (first === 'echo') { if (!target) return null; return paths.every(x => managed(st, host, x.replace(/\/[^/]*$/, '') || '/')) ? hostFs(st, host, line) ?? null : null }
  if (first === 'touch') return paths.every(x => managed(st, host, x.replace(/\/[^/]*$/, '') || '/')) ? hostFs(st, host, line) ?? null : null
  return paths.some(x => managed(st, host, x)) ? hostFs(st, host, line) ?? null : null
}

// ---------- Ziele ----------
export function volGoal(st: SimState, g: LabGoal): boolean | undefined {
  const gg = g as unknown as Record<string, unknown>; const v = vx(st)
  switch (g.t as string) {
    case 'pv': { const p = v.pvs.find(x => x.name === gg.name); if (gg.absent) return !p; if (!p) return false; if (gg.phase && (p.term ? 'Terminating' : p.phase) !== gg.phase) return false; if (gg.reclaim && p.reclaim !== gg.reclaim) return false; if (gg.claim && `${p.claim?.ns}/${p.claim?.name}` !== gg.claim) return false; return true }
    case 'pvc': { const c = v.pvcs.find(x => x.name === gg.name && x.ns === ((gg.ns as string) ?? 'default')); if (gg.absent) return !c; if (!c) return false; if (gg.phase && (c.term ? 'Terminating' : c.phase) !== gg.phase) return false; if (gg.vol && c.vol !== gg.vol) return false; if (gg.sc !== undefined && (c.sc ?? '') !== gg.sc) return false; if (gg.cap && c.capTxt !== gg.cap) return false; return true }
    case 'sc': { const s = v.scs.find(x => x.name === gg.name); if (gg.absent) return !s; if (!s) return false; if (gg.default !== undefined && s.def !== gg.default) return false; if (gg.expand !== undefined && s.expand !== gg.expand) return false; if (gg.bind && s.bind !== gg.bind) return false; return true }
    case 'dvol': { const d = v.dvols.some(x => x.name === gg.name); return d === (gg.absent !== true) }
    case 'vfile': {
      const store = String(gg.store ?? ''); const path = norm(String(gg.path ?? '/')); let c: string | undefined
      if (store.startsWith('node:')) c = (v.nodeFs[store.slice(5)] ?? {})[path]
      else if (store === 'ws') c = (v.nodeFs[WS] ?? {})[path]
      else if (store.startsWith('volume:')) c = v.dvols.find(d => d.name === store.slice(7))?.files[path]
      else if (store.startsWith('pv:')) { const pv = v.pvs.find(x => x.name === store.slice(3)); if (pv) { if (LOCALISH.includes(pv.src)) { for (const n of Object.keys(v.nodeFs)) { const k = norm((pv.path ?? '') + path); if (v.nodeFs[n][k] !== undefined) c = v.nodeFs[n][k] } } else c = (v.pvFs[pv.name] ?? {})[path] } }
      else if (store.startsWith('pod:')) { const p = st.pods.find(x => x.name === store.slice(4) && x.ns === ((gg.ns as string) ?? 'default')); if (p) { const env = podEnv(st, p); c = fileGet(env, path) } }
      if (gg.absent) return c === undefined
      if (c === undefined) return false
      return gg.has === undefined || c.includes(String(gg.has))
    }
  }
  return undefined
}
