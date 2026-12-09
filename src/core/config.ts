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
  git: { entrypoint: ['git'], cmd: ['--version'], tools: ['git'] },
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
/** Dateiänderung eines Skripts zu einem Zeitpunkt (Sekunden nach Containerstart); `val: null` = gelöscht */
export interface Fx { at: number; path: string; val: string | null }
export interface RunResult { out: string[]; exit: number; forever: boolean; startErr?: string; argv: string[]
  /** Laufzeit eines endlichen Programms in Sekunden (Summe der `sleep`s) */ dur?: number; fx?: Fx[] }
/** Umgebung des Containers im Pod: DNS, Netzwerk (localhost/Service), Prozessliste – vom Pod-Simulator bereitgestellt */
export interface Host {
  dns?: (name: string) => { ip: string; fqdn: string } | null
  net?: (host: string, port: number, path: string) => { ok: boolean; status?: number; body?: string; err?: string }
  ps?: () => string[]
}
interface Cx { h?: Host; t: number; fx: Fx[]; self?: string; tools?: string[] }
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
const put = (files: Record<string, string>, cx: Cx | undefined, path: string, val: string | null) => {
  if (val === null) delete files[path]; else files[path] = val
  cx?.fx.push({ at: cx.t, path, val })
}
function lookupUrl(u: string): { host: string; port: number; path: string } | null {
  const m = /^(?:https?:\/\/)?([^/:]+)(?::(\d+))?(\/.*)?$/.exec(u); if (!m) return null
  return { host: m[1], port: m[2] ? Number(m[2]) : u.startsWith('https') ? 443 : 80, path: m[3] ?? '/' }
}
function exec1(w: string[], env: Record<string, string>, files: Record<string, string>, shell: boolean, cx?: Cx): RunResult {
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
      for (const p of w.slice(1)) { if (p in files) out.push(files[p].replace(/\n$/, '')); else { out.push(`cat: ${p}: No such file or directory`); return done(1) } }
      return done()
    }
    case 'ls': {
      const dir = (w[1] ?? '/').replace(/\/$/, '')
      const names = Object.keys(files).filter(p => p.startsWith(dir + '/')).map(p => p.slice(dir.length + 1).split('/')[0])
      if (!names.length) { out.push(`ls: cannot access '${w[1] ?? '/'}': No such file or directory`); return done(2) }
      out.push([...new Set(names)].sort().join('  ')); return done()
    }
    case 'hostname': out.push(env.HOSTNAME ?? 'localhost'); return done()
    case 'true': case ':': return done()
    case 'false': return done(1)
    case 'date': out.push('Sun Jan  1 10:00:00 UTC 2024'); return done()
    case 'sleep': {
      if (w.length < 2) { out.push("sleep: missing operand\nTry 'sleep --help' for more information."); return done(1) }
      const n = Number(w[1])
      if (!Number.isFinite(n) || n < 0) { out.push(`sleep: invalid time interval '${w[1]}'\nTry 'sleep --help' for more information.`); return done(1) }
      if (cx) cx.t += n
      return done(0, n >= 60)
    }
    case 'touch': for (const p of w.slice(1).filter(a => !a.startsWith('-'))) if (!(p in files)) put(files, cx, p, ''); return done()
    case 'rm': {
      const force = w.some(a => /^-[a-z]*f/.test(a)); let code = 0
      for (const p of w.slice(1).filter(a => !a.startsWith('-'))) { if (p in files) put(files, cx, p, null); else if (!force) { out.push(`rm: can't remove '${p}': No such file or directory`); code = 1 } }
      return done(code)
    }
    case 'mkdir': return done()
    case 'test': case '[': {
      const a = w.filter(x => x !== ']').slice(1)
      if ((a[0] === '-f' || a[0] === '-e') && a[1]) return done(a[1] in files ? 0 : 1)
      if (a[0] === '-s' && a[1]) return done(files[a[1]] ? 0 : 1)
      if (a[0] === '-z') return done(a[1] ? 1 : 0)
      if (a[0] === '-n') return done(a[1] ? 0 : 1)
      if (a.length === 3 && a[1] === '=') return done(a[0] === a[2] ? 0 : 1)
      return done(a.length ? 0 : 1)
    }
    case 'tail': {
      let n = 10; let f = false; let strict = true; const paths: string[] = []
      for (let i = 1; i < w.length; i++) { const a = w[i]; if (a === '-f') f = true; else if (a === '-F') { f = true; strict = false } else if (a === '-n') n = Number(w[++i]); else if (/^-\d+$/.test(a)) n = Number(a.slice(1)); else paths.push(a) }
      const p = paths[0]
      if (!p || !(p in files)) { if (f && !strict) return done(0, true); out.push(`tail: can't open '${p ?? ''}': No such file or directory`); return done(1) }
      const lines = files[p].split('\n'); if (lines[lines.length - 1] === '') lines.pop()
      out.push(...lines.slice(-n)); return done(0, f)
    }
    case 'grep': {
      const fl = w.slice(1).filter(a => a.startsWith('-')); const pos = w.slice(1).filter(a => !a.startsWith('-'))
      const [pat, f] = pos; if (pat === undefined) return done(2)
      if (f === undefined) return done(1)
      if (!(f in files)) { out.push(`grep: ${f}: No such file or directory`); return done(2) }
      return grepLines(files[f].split('\n'), pat, fl, out, done)
    }
    case 'nslookup': {
      const n = w[1]; const hit = n ? cx?.h?.dns?.(n) : null
      const hdr = 'Server:    10.96.0.10\nAddress 1: 10.96.0.10 kube-dns.kube-system.svc.cluster.local\n'
      if (!hit) { out.push(`${hdr}\nnslookup: can't resolve '${n ?? ''}'`); return done(1) }
      out.push(`${hdr}\nName:      ${n}\nAddress 1: ${hit.ip} ${hit.fqdn}`); return done()
    }
    case 'wget': case 'curl': {
      const u = w.slice(1).find(a => !a.startsWith('-') && a !== '-'); const q = u ? lookupUrl(u) : null
      if (!q) { out.push(base === 'wget' ? 'wget: bad address' : 'curl: (3) URL rejected'); return done(base === 'wget' ? 1 : 3) }
      const r = cx?.h?.net?.(q.host, q.port, q.path) ?? { ok: false, err: 'refused' }
      if (!r.ok) { out.push(base === 'wget' ? `wget: can't connect to remote host (${q.host === 'localhost' ? '127.0.0.1' : q.host}): Connection refused` : `curl: (7) Failed to connect to ${q.host} port ${q.port} after 0 ms: Connection refused`); return done(base === 'wget' ? 1 : 7) }
      if ((r.status ?? 200) >= 400) { if (base === 'wget') { out.push(`wget: server returned error: HTTP/1.1 ${r.status} ${r.status === 404 ? 'Not Found' : 'Internal Server Error'}`); return done(1) } if (w.includes('-f') || w.includes('--fail')) { out.push(`curl: (22) The requested URL returned error: ${r.status}`); return done(22) } }
      if (r.body !== undefined && r.body !== '') out.push(r.body); return done()
    }
    case 'ps': { const own = cx?.self ? [`   99 root      0:00 ${cx.self}`] : []; out.push('PID   USER     TIME  COMMAND', ...(cx?.h?.ps?.() ?? []), ...own); return done() }
    case 'exit': return done(Number(w[1] ?? 0))
    case 'sh': case 'bash': {
      if (w[1] === '-c') return shell1(w.slice(2).join(' '), env, files, cx)
      return done(0)      // ohne Terminal beendet sich die Shell sofort
    }
  }
  if (base === 'git' && cx?.tools?.includes('git')) {
    if (w[1] === 'clone' && w[2]) { const dir = w[3] ?? (w[2].split('/').pop() ?? 'repo').replace(/\.git$/, ''); out.push(`Cloning into '${dir}'...`); put(files, cx, `${dir.replace(/\/$/, '')}/README.md`, `repository ${w[2]}\n`); return done() }
    out.push('git version 2.43.0'); return done()
  }
  if (SERVER_BINS.includes(base)) return done(0, true)
  if (shell) { out.push(`sh: 1: ${w[0]}: not found`); return done(127) }
  return { out, exit: 128, forever: false, argv, startErr: `exec: "${w[0]}": executable file not found in $PATH` }
}
function grepLines(lines: string[], pat: string, fl: string[], out: string[], done: (e?: number, f?: boolean) => RunResult): RunResult {
  let re: RegExp; try { re = new RegExp(pat, fl.includes('-i') ? 'i' : '') } catch { re = new RegExp(pat.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) }
  const inv = fl.includes('-v'); const hit = lines.filter(l => l !== '' && re.test(l) !== inv)
  if (fl.includes('-c')) out.push(String(hit.length)); else if (!fl.includes('-q')) out.push(...hit)
  return done(hit.length ? 0 : 1)
}
/** Eine Anweisung mit Pipe (`a | grep x`) und Umleitung (`> f`, `>> f`). */
function stmt(part: string, env: Record<string, string>, files: Record<string, string>, cx?: Cx): RunResult {
  let cmd = part.trim(); let redir: { app: boolean; path: string } | null = null
  const rm = /^(.*?)\s*(>>|>)\s*([^\s>|]+)\s*$/.exec(cmd); if (rm) { cmd = rm[1]; redir = { app: rm[2] === '>>', path: rm[3] } }
  const segs = cmd.split(/\s+\|\s+/)
  let r: RunResult
  if (segs.length > 1) {
    const first = words(segs[0], env)
    const grepSeg = words(segs[1], env)
    if (BASE(first[0] ?? '') === 'ps' && BASE(grepSeg[0] ?? '') === 'grep') {
      // `ps | grep X` findet sich selbst: der grep-Prozess steht in der Prozessliste
      const saved = cx?.h; const ps = ['PID   USER     TIME  COMMAND', ...(saved?.ps?.() ?? []), `   98 root      0:00 sh -c ${cmd}`, `   99 root      0:00 ${segs[1]}`]
      const o: string[] = []; const pos = grepSeg.slice(1).filter(a => !a.startsWith('-')); const fl = grepSeg.slice(1).filter(a => a.startsWith('-'))
      r = grepLines(ps, pos[0] ?? '', fl, o, (e = 0) => ({ out: o, exit: e, forever: false, argv: grepSeg }))
    } else {
      r = exec1(first, env, files, true, cx)
      for (const sg of segs.slice(1)) {
        const g = words(sg, env); const o: string[] = []; const lines = r.out.flatMap(x => x.split('\n'))
        if (BASE(g[0] ?? '') === 'grep') { const pos = g.slice(1).filter(a => !a.startsWith('-')); r = grepLines(lines, pos[0] ?? '', g.slice(1).filter(a => a.startsWith('-')), o, (e = 0) => ({ out: o, exit: e, forever: false, argv: g })) }
        else if (BASE(g[0] ?? '') === 'wc' && g.includes('-l')) r = { out: [String(lines.filter(l => l !== '').length)], exit: 0, forever: false, argv: g }
        else r = { out: [`sh: 1: ${g[0]}: not found`], exit: 127, forever: false, argv: g }
      }
    }
  } else { const w = words(cmd, env); r = w.length ? exec1(w, env, files, true, cx) : { out: [], exit: 0, forever: false, argv: [] } }
  if (redir) { const txt = r.out.join('\n') + (r.out.length ? '\n' : ''); put(files, cx, redir.path, redir.app ? (files[redir.path] ?? '') + txt : txt); return { ...r, out: [] } }
  return r
}
const LOOP = /\b(until|while)\s+(.+?)\s*;\s*do\s+(.+?)\s*;?\s*done\b/s
export function shell1(script: string, env: Record<string, string>, files: Record<string, string>, cx?: Cx): RunResult {
  const c = cx ?? { t: 0, fx: [] }
  const argv = ['sh', '-c', script]
  const fin = (out: string[], exit: number, forever: boolean): RunResult => ({ out, exit, forever, argv, dur: c.t, fx: c.fx })
  const lm = LOOP.exec(script)
  if (lm) {
    const pre = script.slice(0, lm.index).replace(/[;\s]+$/, ''); const post = script.slice(lm.index + lm[0].length).replace(/^[;\s]+/, '')
    const out: string[] = []
    if (pre) { const r = shell1(pre, env, files, c); out.push(...r.out); if (r.forever) return fin(out, 0, true) }
    const cond = stmt(lm[2], env, files, c)
    if (lm[1] === 'until') {
      out.push(...cond.out)
      if (cond.exit !== 0) { const b = shell1(lm[3], env, files, c); out.push(...b.out); return fin(out, 0, true) }
    } else if (cond.exit === 0) { const b = shell1(lm[3], env, files, c); out.push(...b.out); return fin(out, 0, true) }
    if (post) { const r = shell1(post, env, files, c); return { ...r, out: [...out, ...r.out], argv } }
    return fin(out, 0, false)
  }
  const out: string[] = []; let exit = 0; let skip = false
  const toks = script.split(/(\s*(?:;|&&|\n)\s*)/)
  for (let i = 0; i < toks.length; i += 2) {
    const part = toks[i]; const sepBefore = i > 0 ? toks[i - 1] : ''
    if (sepBefore.includes('&&') && exit !== 0) skip = true; else if (!sepBefore.includes('&&')) skip = false
    if (skip) continue
    if (!words(part, env).length) continue
    if (BASE(words(part, env)[0]) === 'exit') { exit = Number(words(part, env)[1] ?? exit); return fin(out, exit, false) }
    const r = stmt(part, env, files, c)
    out.push(...r.out); exit = r.exit
    if (r.forever) return fin(out, 0, true)
  }
  return fin(out, exit, false)
}
/** Startet den Container: `argv` (nach `$(VAR)`-Ersetzung) → Ausgabe, Exit-Code, Dauerläufer? */
export function runContainer(def: ImageDef | undefined, command: string[] | undefined, args: string[] | undefined, env: Record<string, string>, files: Record<string, string>, name: string, h?: Host): RunResult {
  const argv = argvOf(def, command, args).map(a => expandK8s(a, env))
  if (!argv.length) return { out: [], exit: 0, forever: false, argv }
  const isApp = !!def?.entrypoint && argv[0] === def.entrypoint[0] && !!(def.server || def.reads || def.needs)
  if (isApp && def) {
    const miss = (def.needs ?? []).find(n => !env[n])
    if (miss) return { out: [`FATAL: required environment variable ${miss} is not set`], exit: 1, forever: false, argv }
    const lines = [`[${name}] listening on :${def.http?.port ?? 8080}`, ...(def.reads ?? []).map(k => `[${name}] ${k}=${k in env ? env[k] : '(not set)'}`)]
    return { out: lines, exit: 0, forever: !!def.server, argv }
  }
  const cx: Cx = { h, t: 0, fx: [], tools: def?.tools }
  const r = exec1(argv, env, files, false, cx)
  return { ...r, argv, dur: r.dur ?? cx.t, fx: r.fx ?? cx.fx }
}
/** Befehl in laufendem Container (kubectl exec): wie die Mini-Shell, aber unbekannte Programme melden sich wie eine Shell. */
export function execIn(w: string[], env: Record<string, string>, files: Record<string, string>, h?: Host): RunResult {
  const cx: Cx = { h, t: 0, fx: [] }
  return exec1(w, env, files, true, cx)
}
