/**
 * Konfigurations-Kern des Simulators (Sektor 8): ConfigMaps, Secrets, base64, Umgebungsvariablen,
 * command/args gegenüber ENTRYPOINT/CMD und eine winzige Container-Laufzeit (Mini-Shell), die Logs und `exec` erzeugt.
 * Reine Funktionen; der Zustand lebt im kubesim.
 */
import type { ImageDef } from './types'
import type { EnvSpec, EnvFromSpec, MountSpec } from './sched'

export interface SCm { name: string; ns: string; data: Record<string, string>; created: number }
/** `data` enthält die base64-kodierten Werte – wie im API-Server */
export interface SSecret { name: string; ns: string; type: string; data: Record<string, string>; created: number }

// ---------- base64 ----------
export const b64enc = (s: string): string => { let bin = ''; new TextEncoder().encode(s).forEach(b => { bin += String.fromCharCode(b) }); return btoa(bin) }
export const b64dec = (s: string): string => { const bin = atob(s); return new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0))) }
/** Wie Go's StdEncoding: Position des ersten Fehlers oder null, wenn gültig (Padding Pflicht). */
export function b64err(s: string): number | null {
  const pad = s.endsWith('==') ? 2 : s.endsWith('=') ? 1 : 0
  const body = s.slice(0, s.length - pad)
  const bad = body.search(/[^A-Za-z0-9+/]/)
  if (bad >= 0) return bad
  if (s.length % 4 !== 0) return Math.floor(s.length / 4) * 4
  return null
}

// ---------- Namen & Schlüssel ----------
const DNS_SUB = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?(\.[a-z0-9]([-a-z0-9]*[a-z0-9])?)*$/
export function nameErr(kind: 'ConfigMap' | 'Secret', name: string): string | null {
  if (DNS_SUB.test(name) && name.length <= 253) return null
  return `The ${kind} "${name}" is invalid: metadata.name: Invalid value: "${name}": a lowercase RFC 1123 subdomain must consist of lower case alphanumeric characters, '-' or '.', and must start and end with an alphanumeric character`
}
export function keyErr(kind: 'ConfigMap' | 'Secret', name: string, key: string): string | null {
  if (/^[-._a-zA-Z0-9]+$/.test(key) && key !== '.' && key !== '..') return null
  return `The ${kind} "${name}" is invalid: data[${key}]: Invalid value: "${key}": a valid config key must consist of alphanumeric characters, '-', '_' or '.' (e.g. 'key.name',  or 'KEY_NAME',  or 'key-name', regex used for validation is '[-._a-zA-Z0-9]+')`
}

// ---------- YAML-Ausgabe ----------
const yq = (v: string) => (v === '' || /^[\s]|[\s]$|^[-?:,\[\]{}#&*!|>'"%@`]|: | #|^(true|false|null|yes|no|on|off|~)$|^[0-9.+-]+$/i.test(v) || v.includes('\n') ? JSON.stringify(v) : v)
export function dumpObj(kind: 'ConfigMap' | 'Secret', o: { name: string; ns?: string; data: Record<string, string>; type?: string }, live: boolean): string {
  const keys = Object.keys(o.data).sort()
  const data = keys.length ? `data:\n${keys.map(k => `  ${k}: ${yq(o.data[k])}`).join('\n')}\n` : ''
  const meta = live
    ? `metadata:\n  creationTimestamp: "2024-01-01T10:00:00Z"\n  name: ${o.name}\n  namespace: ${o.ns ?? 'default'}\n  resourceVersion: "${1000 + o.name.length * 37}"\n  uid: 3f1c9d2e-${(o.name.length * 1117).toString(16).padStart(4, '0')}-4b7a-9c1e-6d0f2a8b5e41\n`
    : `metadata:\n  creationTimestamp: null\n  name: ${o.name}\n`
  return `apiVersion: v1\n${data}kind: ${kind}\n${meta}${kind === 'Secret' ? `type: ${o.type ?? 'Opaque'}\n` : ''}`.trimEnd()
}

// ---------- Auflösung der Umgebung ----------
export interface CfgLookup { cm: (ns: string, name: string) => SCm | undefined; secret: (ns: string, name: string) => SSecret | undefined }
export interface EnvResult { env: Record<string, string>; /** fehlende Referenz → Pod kann nicht starten */ missing?: { msg: string; mount?: boolean; vol?: string } }

/** Umgebung des Containers wie das kubelet sie beim Start baut: envFrom zuerst (später gewinnt), dann env (gewinnt immer). */
export function resolveEnv(ns: string, podName: string, envFrom: EnvFromSpec[] | undefined, env: EnvSpec[] | undefined, mounts: MountSpec[] | undefined, L: CfgLookup): EnvResult {
  const out: Record<string, string> = { HOSTNAME: podName, PATH: '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin' }
  const getSrc = (kind: 'configMap' | 'secret', name: string) => kind === 'configMap' ? L.cm(ns, name) : L.secret(ns, name)
  const nf = (kind: 'configMap' | 'secret', name: string) => kind === 'configMap' ? `configmap "${name}" not found` : `secret "${name}" not found`
  // Volumes zuerst: ein fehlendes (nicht optionales) Volume hält den Pod in ContainerCreating
  for (const m of mounts ?? []) {
    if (!getSrc(m.kind, m.src) && !m.optional) return { env: out, missing: { msg: `MountVolume.SetUp failed for volume "${m.vol}" : ${nf(m.kind, m.src)}`, mount: true, vol: m.vol } }
  }
  for (const f of envFrom ?? []) {
    const src = getSrc(f.kind, f.name)
    if (!src) { if (f.optional) continue; return { env: out, missing: { msg: `Error: ${nf(f.kind, f.name)}` } } }
    for (const [k, v] of Object.entries(src.data)) out[(f.prefix ?? '') + k] = f.kind === 'secret' ? b64dec(v) : v
  }
  for (const e of env ?? []) {
    if (e.ref) {
      const src = getSrc(e.ref.kind, e.ref.name)
      if (!src) { if (e.ref.optional) continue; return { env: out, missing: { msg: `Error: ${nf(e.ref.kind, e.ref.name)}` } } }
      if (!(e.ref.key in src.data)) { if (e.ref.optional) continue; return { env: out, missing: { msg: `Error: couldn't find key ${e.ref.key} in ${e.ref.kind === 'configMap' ? 'ConfigMap' : 'Secret'} ${ns}/${e.ref.name}` } } }
      out[e.name] = e.ref.kind === 'secret' ? b64dec(src.data[e.ref.key]) : src.data[e.ref.key]
    } else out[e.name] = e.value ?? ''
  }
  return { env: out }
}

/** Dateien im Container aus ConfigMap-/Secret-Volumes (Pfad → Inhalt); Secrets liegen entschlüsselt (base64-dekodiert) vor. */
export function mountFiles(ns: string, mounts: MountSpec[] | undefined, L: CfgLookup): Record<string, string> {
  const files: Record<string, string> = {}
  for (const m of mounts ?? []) {
    const src = m.kind === 'configMap' ? L.cm(ns, m.src) : L.secret(ns, m.src); if (!src) continue
    const val = (k: string) => (m.kind === 'secret' ? b64dec(src.data[k]) : src.data[k])
    if (m.subPath) { if (m.subPath in src.data) files[m.path] = val(m.subPath); continue }
    const keys = m.items?.length ? m.items.filter(i => i.key in src.data) : Object.keys(src.data).map(k => ({ key: k, path: k }))
    for (const i of keys) files[`${m.path}/${i.path}`] = val(i.key)
  }
  return files
}

// ---------- ENTRYPOINT/CMD gegenüber command/args ----------
export const DEFAULT_IMAGES: Record<string, ImageDef> = {
  'ubuntu-sleeper': { entrypoint: ['sleep'], cmd: ['5'] },
  ubuntu: { cmd: ['bash'] },
  busybox: { cmd: ['sh'] },
  alpine: { cmd: ['/bin/sh'] },
  'simple-webapp-color': { entrypoint: ['python', 'app.py'], server: true, reads: ['APP_COLOR', 'APP_MODE'] },
}
/** Die ausgeführte Befehlszeile (Kubernetes-Regeln): command ersetzt ENTRYPOINT und verwirft dabei auch CMD; args ersetzt nur CMD. */
export function argvOf(def: ImageDef | undefined, command?: string[], args?: string[]): string[] {
  if (command?.length) return [...command, ...(args ?? [])]
  if (args?.length) return [...(def?.entrypoint ?? []), ...args]
  return [...(def?.entrypoint ?? []), ...(def?.cmd ?? [])]
}
/** `$(VAR)`-Ersetzung durch das kubelet (vor jeder Shell); `$$` ist das Escape für ein literales `$`. */
export const expandK8s = (a: string, env: Record<string, string>) => a.replace(/\$\$|\$\(([A-Za-z_][A-Za-z0-9_.-]*)\)/g, (m, n) => (m === '$$' ? '$' : n in env ? env[n] : m))

// ---------- Mini-Shell ----------
export interface RunResult { out: string[]; exit: number; forever: boolean; startErr?: string; argv: string[] }
const SERVER_BINS = ['nginx', 'python', 'python3', 'node', 'java', 'httpd', 'mysqld', 'redis-server', 'flask']
const BASE = (s: string) => s.split('/').pop() ?? s
function words(s: string, env: Record<string, string>): string[] {
  const out: string[] = []; let cur = ''; let has = false; let q = ''
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (q === "'") { if (c === "'") q = ''; else cur += c; continue }
    if (c === "'" && !q) { q = "'"; has = true; continue }
    if (c === '"') { q = q === '"' ? '' : '"'; has = true; continue }
    if (c === '$' && s[i + 1] !== undefined) {
      const m = /^\$(?:\{([A-Za-z_][A-Za-z0-9_]*)\}|([A-Za-z_][A-Za-z0-9_]*))/.exec(s.slice(i))
      if (m) { cur += env[m[1] ?? m[2]] ?? ''; i += m[0].length - 1; has = true; continue }
    }
    if (/\s/.test(c) && !q) { if (cur || has) out.push(cur); cur = ''; has = false; continue }
    cur += c
  }
  if (cur || has) out.push(cur)
  return out
}
function exec1(w: string[], env: Record<string, string>, files: Record<string, string>, shell: boolean): RunResult {
  const out: string[] = []; const base = BASE(w[0] ?? ''); const argv = w
  const done = (exit = 0, forever = false): RunResult => ({ out, exit, forever, argv })
  switch (base) {
    case 'echo': out.push(w.slice(w[1] === '-n' ? 2 : 1).join(' ')); return done()
    case 'printenv': {
      if (w[1]) { if (w[1] in env) { out.push(env[w[1]]); return done() } return done(1) }
      for (const k of Object.keys(env).sort()) out.push(`${k}=${env[k]}`); return done()
    }
    case 'env': for (const k of Object.keys(env).sort()) out.push(`${k}=${env[k]}`); return done()
    case 'cat': {
      if (!w[1]) return done()
      for (const p of w.slice(1)) { if (p in files) out.push(files[p]); else { out.push(`cat: ${p}: No such file or directory`); return done(1) } }
      return done()
    }
    case 'ls': {
      const dir = (w[1] ?? '/').replace(/\/$/, '')
      const names = Object.keys(files).filter(p => p.startsWith(dir + '/')).map(p => p.slice(dir.length + 1).split('/')[0])
      if (!names.length) { out.push(`ls: cannot access '${w[1] ?? '/'}': No such file or directory`); return done(2) }
      out.push([...new Set(names)].sort().join('  ')); return done()
    }
    case 'hostname': out.push(env.HOSTNAME ?? 'localhost'); return done()
    case 'true': return done()
    case 'false': return done(1)
    case 'date': out.push('Sun Jan  1 10:00:00 UTC 2024'); return done()
    case 'sleep': {
      if (w.length < 2) { out.push("sleep: missing operand\nTry 'sleep --help' for more information."); return done(1) }
      const n = Number(w[1])
      if (!Number.isFinite(n) || n < 0) { out.push(`sleep: invalid time interval '${w[1]}'\nTry 'sleep --help' for more information.`); return done(1) }
      return done(0, n >= 60)
    }
    case 'sh': case 'bash': {
      if (w[1] === '-c') return shell1(w.slice(2).join(' '), env, files)
      return done(0)      // ohne Terminal beendet sich die Shell sofort
    }
  }
  if (SERVER_BINS.includes(base)) return done(0, true)
  if (shell) { out.push(`sh: 1: ${w[0]}: not found`); return done(127) }
  return { out, exit: 128, forever: false, argv, startErr: `exec: "${w[0]}": executable file not found in $PATH` }
}
export function shell1(script: string, env: Record<string, string>, files: Record<string, string>): RunResult {
  const out: string[] = []; let exit = 0; let skip = false
  const toks = script.split(/(\s*(?:;|&&|\n)\s*)/)
  for (let i = 0; i < toks.length; i += 2) {
    const part = toks[i]; const sepBefore = i > 0 ? toks[i - 1] : ''
    if (sepBefore.includes('&&') && exit !== 0) skip = true; else if (!sepBefore.includes('&&')) skip = false
    if (skip) continue
    const w = words(part, env); if (!w.length) continue
    const r = exec1(w, env, files, true)
    out.push(...r.out); exit = r.exit
    if (r.forever) return { out, exit: 0, forever: true, argv: ['sh', '-c', script] }
  }
  return { out, exit, forever: false, argv: ['sh', '-c', script] }
}
/** Startet den Container: `argv` (nach `$(VAR)`-Ersetzung) → Ausgabe, Exit-Code, Dauerläufer? */
export function runContainer(def: ImageDef | undefined, command: string[] | undefined, args: string[] | undefined, env: Record<string, string>, files: Record<string, string>, name: string): RunResult {
  const argv = argvOf(def, command, args).map(a => expandK8s(a, env))
  if (!argv.length) return { out: [], exit: 0, forever: false, argv }
  const isApp = !!def?.entrypoint && argv[0] === def.entrypoint[0] && !!(def.server || def.reads || def.needs)
  if (isApp && def) {
    const miss = (def.needs ?? []).find(n => !env[n])
    if (miss) return { out: [`FATAL: required environment variable ${miss} is not set`], exit: 1, forever: false, argv }
    const lines = [`[${name}] listening on :8080`, ...(def.reads ?? []).map(k => `[${name}] ${k}=${k in env ? env[k] : '(not set)'}`)]
    return { out: lines, exit: 0, forever: !!def.server, argv }
  }
  const r = exec1(argv, env, files, false)
  return { ...r, argv }
}
/** Befehl in laufendem Container (kubectl exec): wie die Mini-Shell, aber unbekannte Programme melden sich wie eine Shell. */
export function execIn(w: string[], env: Record<string, string>, files: Record<string, string>): RunResult {
  if (BASE(w[0] ?? '') === 'sh' || BASE(w[0] ?? '') === 'bash') return exec1(w, env, files, true)
  return exec1(w, env, files, true)
}
