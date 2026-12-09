import { useState } from 'react'
import { motion } from 'framer-motion'
import { DEFAULT_IMAGES, runContainer } from '../core/config'

const Chip = ({ on, children, onClick, tone }: { on: boolean; children: React.ReactNode; onClick: () => void; tone?: 'bad' }) => (
  <button onClick={onClick} className={`btn text-[11px] ${on ? (tone === 'bad' ? 'border-bad/60 text-bad' : 'btn-primary') : ''}`}>{children}</button>
)
const Col = ({ title, tone = 'idle', children }: { title: string; tone?: 'idle' | 'ok' | 'bad' | 'warn'; children: React.ReactNode }) => (
  <div className={`rounded-lg border p-2.5 min-w-[9rem] flex-1 ${tone === 'ok' ? 'border-ok/50 bg-ok/5' : tone === 'bad' ? 'border-bad/50 bg-bad/5' : tone === 'warn' ? 'border-warn/50 bg-warn/5' : 'border-line bg-black/30'}`}>
    <div className="label mb-1">{title}</div>{children}
  </div>
)
const code = (s: string) => <div className="font-mono text-[11px] text-ink whitespace-pre-wrap break-words">{s}</div>

type Cmd = 'none' | 'sleep' | 'sleep2.0' | 'echo'
type Args = 'none' | '10' | 'Hallo'
/** ENTRYPOINT/CMD (Dockerfile) gegenüber command/args (Pod): welche Befehlszeile läuft wirklich? */
export function CommandArgs() {
  const [cmd, setCmd] = useState<Cmd>('none')
  const [args, setArgs] = useState<Args>('none')
  const def = DEFAULT_IMAGES['ubuntu-sleeper']
  const command = cmd === 'none' ? undefined : [cmd]
  const a = args === 'none' ? undefined : [args]
  const r = runContainer(def, command, a, {}, {}, 'c')
  const line = r.argv.join(' ')
  const verdict = r.startErr ? { tone: 'bad' as const, text: `Container startet nicht: ${r.startErr}` }
    : r.exit !== 0 ? { tone: 'bad' as const, text: `Programm bricht ab (Exit ${r.exit}): ${r.out.join(' ').split('\n')[0]}` }
      : r.out.length ? { tone: 'ok' as const, text: `Ausgabe: „${r.out.join(' ')}“ – danach endet der Container (Exit 0)` }
        : { tone: 'ok' as const, text: 'Schläft kurz und beendet sich dann (Exit 0) – bei restartPolicy: Always startet das kubelet ihn immer wieder (→ CrashLoopBackOff)' }
  const overC = cmd !== 'none', overA = args !== 'none'
  return (
    <div className="panel p-4 text-xs">
      <div className="flex flex-wrap gap-x-5 gap-y-2 mb-3 items-center">
        <span className="label">command</span>
        {(['none', 'sleep', 'sleep2.0', 'echo'] as Cmd[]).map(c => <Chip key={c} on={cmd === c} onClick={() => setCmd(c)}>{c === 'none' ? '(nicht gesetzt)' : `["${c}"]`}</Chip>)}
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-2 mb-3 items-center">
        <span className="label">args</span>
        {(['none', '10', 'Hallo'] as Args[]).map(c => <Chip key={c} on={args === c} onClick={() => setArgs(c)}>{c === 'none' ? '(nicht gesetzt)' : `["${c}"]`}</Chip>)}
      </div>
      <div className="flex flex-wrap gap-2">
        <Col title="Image (Dockerfile)">{code('ENTRYPOINT ["sleep"]\nCMD ["5"]')}</Col>
        <Col title="Pod-Spezifikation" tone={overC || overA ? 'warn' : 'idle'}>{code(`${overC ? `command: ["${cmd}"]` : '# kein command → ENTRYPOINT bleibt'}\n${overA ? `args: ["${args}"]` : '# kein args → CMD bleibt'}`)}</Col>
        <Col title="Ausgeführt wird" tone={verdict.tone}>{code(line || '(nichts)')}<div className="mt-1.5 text-dim">{verdict.text}</div></Col>
      </div>
      <p className="mt-2 text-dim">
        {overC && !overA ? '**command** ohne **args**: Das CMD des Images wird mit verworfen – es läuft nur der Befehl. (Die Quelle sagt nur „command überschreibt ENTRYPOINT“.)' : overC ? '`command` ersetzt ENTRYPOINT, `args` ersetzt CMD.' : overA ? '`args` ersetzt nur das CMD; der ENTRYPOINT (`sleep`) bleibt.' : 'Ohne Angaben gilt das Image: ENTRYPOINT + CMD.'}
      </p>
    </div>
  )
}

type Way = 'envFrom' | 'keyRef' | 'volume'
/** ConfigMap → Pod: drei Wege, und was bei einer Änderung passiert. */
export function ConfigInject() {
  const [way, setWay] = useState<Way>('envFrom')
  const [cm, setCm] = useState('blue')
  const [env, setEnv] = useState('blue')
  const [file, setFile] = useState('blue')
  const [started, setStarted] = useState(1)
  const change = () => setCm(v => (v === 'blue' ? 'red' : 'blue'))
  const sync = () => setFile(cm)
  const restart = () => { setEnv(cm); setFile(cm); setStarted(n => n + 1) }
  const stale = way === 'volume' ? file !== cm : env !== cm
  return (
    <div className="panel p-4 text-xs">
      <div className="flex flex-wrap gap-2 mb-3">
        <Chip on={way === 'envFrom'} onClick={() => setWay('envFrom')}>envFrom: configMapRef</Chip>
        <Chip on={way === 'keyRef'} onClick={() => setWay('keyRef')}>env: configMapKeyRef</Chip>
        <Chip on={way === 'volume'} onClick={() => setWay('volume')}>Volume</Chip>
      </div>
      <div className="flex flex-wrap gap-2 items-stretch">
        <Col title="ConfigMap app-config">{code(`APP_COLOR: ${cm}`)}</Col>
        <motion.div className="self-center text-accent hidden sm:block" animate={{ x: [0, 6, 0] }} transition={{ repeat: Infinity, duration: 1.4 }}>→</motion.div>
        <Col title={`Pod (Start Nr. ${started})`} tone={stale ? 'warn' : 'ok'}>
          {way === 'volume' ? code(`/etc/config/APP_COLOR\n→ ${file}`) : code(`${way === 'envFrom' ? 'APP_COLOR' : 'APP_COLOR (aus Schlüssel APP_COLOR)'}\n→ ${env}`)}
          <div className="mt-1.5 text-dim">{way === 'volume' ? 'Datei im Container' : 'Umgebungsvariable (beim Start fixiert)'}</div>
        </Col>
      </div>
      <div className="flex flex-wrap gap-2 mt-3">
        <button className="btn text-[11px]" onClick={change}>ConfigMap ändern ({cm} → {cm === 'blue' ? 'red' : 'blue'})</button>
        {way === 'volume' && <button className="btn text-[11px]" onClick={sync} disabled={file === cm}>⏱ ca. 1 Minute warten (kubelet synchronisiert)</button>}
        <button className="btn text-[11px]" onClick={restart}>Pod neu starten</button>
      </div>
      <p className="mt-2 text-dim">{way === 'volume'
        ? (stale ? 'Die ConfigMap ist neu, die Datei im Pod noch nicht – das kubelet gleicht erst nach einer Weile ab (nicht bei `subPath`-Mounts). Programme müssen die Datei neu einlesen.' : 'Datei und ConfigMap stimmen überein.')
        : (stale ? 'Die ConfigMap ist neu, die Umgebungsvariable im laufenden Container **nicht**: Env-Werte werden nur beim Start gelesen. Erst ein Neustart (Pod löschen / `rollout restart`) übernimmt sie.' : 'Variable und ConfigMap stimmen überein.')}</p>
    </div>
  )
}

/** Encryption at Rest: Reihenfolge der Provider, neu angelegte und bestehende Secrets. */
export function EncryptionOrder() {
  const [enabled, setEnabled] = useState(false)
  const [first, setFirst] = useState<'identity' | 'aescbc'>('identity')
  const [secrets, setSecrets] = useState<{ n: string; enc: boolean }[]>([{ n: 'my-secret', enc: false }])
  const active = enabled && first === 'aescbc'
  const add = () => setSecrets(s => [...s, { n: `my-secret-${s.length + 1}`, enc: active }])
  const rewrite = () => setSecrets(s => s.map(x => ({ ...x, enc: active })))
  return (
    <div className="panel p-4 text-xs">
      <div className="flex flex-wrap gap-2 mb-3 items-center">
        <Chip on={enabled} onClick={() => setEnabled(v => !v)}>{enabled ? '✓ kube-apiserver --encryption-provider-config gesetzt' : 'Flag --encryption-provider-config setzen'}</Chip>
        <span className="label">erster Provider</span>
        <Chip on={first === 'identity'} tone="bad" onClick={() => setFirst('identity')}>identity: {'{}'}</Chip>
        <Chip on={first === 'aescbc'} onClick={() => setFirst('aescbc')}>aescbc</Chip>
      </div>
      <div className="rounded-lg border border-line bg-black/30 p-2.5 mb-3">
        <div className="label mb-1">etcd (/registry/secrets/default/…)</div>
        {secrets.map(s => (
          <div key={s.n} className={`font-mono text-[11px] flex flex-wrap gap-x-3 ${s.enc ? 'text-ok' : 'text-bad'}`}>
            <span className="w-28 shrink-0">{s.n}</span><span className="break-all">{s.enc ? 'k8s:enc:aescbc:v1:key1:······· (verschlüsselt)' : '…supersecret… (Klartext, nur base64 im Objekt)'}</span>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <button className="btn text-[11px]" onClick={add}>Neues Secret anlegen</button>
        <button className="btn text-[11px]" onClick={rewrite}>Alle Secrets neu schreiben (<code>kubectl replace</code>)</button>
        <button className="btn text-[11px]" onClick={() => { setSecrets([{ n: 'my-secret', enc: false }]); setEnabled(false); setFirst('identity') }}>Zurücksetzen</button>
      </div>
      <p className="mt-2 text-dim">{!enabled ? 'Ohne das Flag am kube-apiserver passiert nichts: alles liegt im Klartext in etcd.' : first === 'identity' ? '**identity** steht vorn: Der erste Provider verschlüsselt – und „identity“ heißt *keine* Verschlüsselung. Er muss ans Ende (als Fallback zum Lesen alter Daten).' : 'Neu angelegte und neu geschriebene Secrets werden verschlüsselt; alte bleiben im Klartext, bis sie einmal neu geschrieben werden.'}</p>
    </div>
  )
}
