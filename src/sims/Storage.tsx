// Sektor 15: Diagramme zu Docker-Schichten/Volumes, Pod-Volumes, PV/PVC-Bindung und StorageClasses (echter Simulator).
import { useMemo, useState } from 'react'
import { newSim, run } from '../core/kubesim'
import type { LabSeed } from '../core/types'

const Pre = ({ s }: { s: string }) => <pre className="font-mono text-[11px] text-ink overflow-x-auto whitespace-pre">{s}</pre>
const Chip = ({ on, children, onClick }: { on?: boolean; children: React.ReactNode; onClick: () => void }) => (
  <button onClick={onClick} className={`btn text-[11px] ${on ? 'btn-primary' : ''}`}>{children}</button>
)
const Yes = ({ ok, y = 'ja', n = 'nein' }: { ok: boolean; y?: string; n?: string }) => <span className={ok ? 'text-ok font-semibold' : 'text-bad font-semibold'}>{ok ? y : n}</span>
const NODES = [{ name: 'controlplane', role: 'control-plane' as const }, { name: 'node01' }, { name: 'node02' }]
const sim = (seed: LabSeed, files: Record<string, string> = {}) => { const st = newSim({ nodes: NODES, ...seed }); for (const [k, v] of Object.entries(files)) st.files[k] = { text: v, kind: /^kind: Pod$/m.test(v) ? 'Pod' : 'Object' }; return st }

// ---------- Docker: Schichten und Volumes ----------
export type DockerVariant = 'layer' | 'volume' | 'bind'
export const DOCKER_VARIANTS: { id: DockerVariant; label: string; run: string }[] = [
  { id: 'layer', label: 'ohne Volume (nur Container-Schicht)', run: 'docker run -d --name app1 mysql' },
  { id: 'volume', label: 'Volume data_volume', run: 'docker run -d --name app1 -v data_volume:/var/lib/mysql mysql' },
  { id: 'bind', label: 'Bind-Mount /data/mysql', run: 'docker run -d --name app1 -v /data/mysql:/var/lib/mysql mysql' },
]
export const dockerRun = (v: DockerVariant) => {
  const d = DOCKER_VARIANTS.find(x => x.id === v)!
  const st = sim({ vol: { nodeDirs: { workstation: ['/data/mysql'] } } })
  if (v === 'volume') run(st, 'docker volume create data_volume')
  const steps = [d.run, 'docker exec app1 sh -c "echo bestellung-42 > /var/lib/mysql/orders.db"', 'docker rm -f app1', d.run.replace('app1', 'app2'), 'docker exec app2 cat /var/lib/mysql/orders.db']
  const outs = steps.map(c => run(st, c))
  const found = !outs[4].err && /bestellung-42/.test(outs[4].out)
  return { steps, answer: outs[4].out, found, volumes: run(st, 'docker volume ls').out }
}
export function DockerLayers() {
  const [v, setV] = useState<DockerVariant>('layer')
  const r = useMemo(() => dockerRun(v), [v])
  return (
    <div className="panel p-4 text-xs">
      <div className="flex flex-wrap gap-2 mb-2 items-center"><span className="label">Datenablage</span>{DOCKER_VARIANTS.map(x => <Chip key={x.id} on={v === x.id} onClick={() => setV(x.id)}>{x.label}</Chip>)}</div>
      <div className="grid md:grid-cols-3 gap-2 mb-2 text-[11px]">
        <div className="rounded border border-edge p-2"><div className="label">Container-Schicht (schreibbar)</div>Lebt nur so lange wie der Container. Copy-on-Write kopiert Dateien aus den Image-Schichten hierher.</div>
        <div className="rounded border border-edge p-2 opacity-90"><div className="label">Image-Schichten (nur lesbar)</div>Gemeinsam für alle Container des Images – ändern sich nur durch einen neuen Build.</div>
        <div className="rounded border border-edge p-2"><div className="label">Volume / Bind-Mount</div>Liegt außerhalb des Containers (<code>/var/lib/docker/volumes</code> bzw. beliebiger Host-Pfad).</div>
      </div>
      <div className="label">Ablauf</div><Pre s={r.steps.map(c => '$ ' + c).join('\n')} />
      <div className="label mt-2">Daten im neuen Container <Yes ok={r.found} y="Daten vorhanden" n="Daten verloren" /></div><Pre s={'$ docker exec app2 cat /var/lib/mysql/orders.db\n' + r.answer} />
      <div className="label mt-1">Volumes</div><Pre s={r.volumes} />
      <p className="text-[11px] text-mute mt-2">Der Simulator führt die Befehle wirklich aus: <code>docker rm</code> verwirft die Container-Schicht – nur was auf einem Volume oder im Host-Verzeichnis liegt, überlebt.</p>
    </div>
  )
}

// ---------- Pod-Volumes: Lebensdauer ----------
export type VolKind = 'layer' | 'emptydir' | 'hostpath' | 'pvc'
export const VOL_KINDS: { id: VolKind; label: string }[] = [
  { id: 'layer', label: 'Container-Schicht (/tmp)' }, { id: 'emptydir', label: 'emptyDir' }, { id: 'hostpath', label: 'hostPath /data' }, { id: 'pvc', label: 'PersistentVolumeClaim' },
]
const volPod = (k: VolKind, node: string) => {
  const vols = k === 'emptydir' ? '  - name: d\n    emptyDir: {}\n' : k === 'hostpath' ? '  - name: d\n    hostPath:\n      path: /data\n      type: DirectoryOrCreate\n' : k === 'pvc' ? '  - name: d\n    persistentVolumeClaim:\n      claimName: claim\n' : ''
  return `apiVersion: v1\nkind: Pod\nmetadata:\n  name: app\nspec:\n  nodeName: ${node}\n  containers:\n  - name: c\n    image: alpine\n    command: ["sleep", "3600"]\n${k === 'layer' ? '' : '    volumeMounts:\n    - name: d\n      mountPath: /store\n'}${vols ? '  volumes:\n' + vols : ''}`
}
const PV1 = 'apiVersion: v1\nkind: PersistentVolume\nmetadata:\n  name: pv1\nspec:\n  accessModes:\n  - ReadWriteOnce\n  capacity:\n    storage: 1Gi\n  hostPath:\n    path: /tmp/pv1\n'
const CLAIM = 'apiVersion: v1\nkind: PersistentVolumeClaim\nmetadata:\n  name: claim\nspec:\n  accessModes:\n  - ReadWriteOnce\n  resources:\n    requests:\n      storage: 500Mi\n'
export type VolEvent = 'restart' | 'recreate' | 'move'
export const volRun = (k: VolKind, ev: VolEvent) => {
  const path = k === 'layer' ? '/tmp/file' : '/store/file'
  const st = sim({}, { 'pod.yaml': volPod(k, 'node01'), 'pod2.yaml': volPod(k, ev === 'move' ? 'node02' : 'node01'), 'pv.yaml': PV1, 'claim.yaml': CLAIM })
  if (k === 'pvc') { run(st, 'kubectl create -f pv.yaml'); run(st, 'kubectl create -f claim.yaml') }
  run(st, 'kubectl create -f pod.yaml'); run(st, 'sleep 10')
  const steps = [`kubectl exec app -- sh -c "echo wichtig > ${path}"`]
  run(st, steps[0])
  if (ev === 'restart') steps.push('kubectl exec app -- kill 1')
  else steps.push('kubectl delete pod app', 'kubectl create -f pod.yaml' + (ev === 'move' ? '   # jetzt auf node02' : ''))
  if (ev === 'restart') run(st, 'kubectl exec app -- kill 1')
  else { run(st, 'kubectl delete pod app'); run(st, 'kubectl create -f pod2.yaml') }
  run(st, 'sleep 10')
  const cat = run(st, `kubectl exec app -- cat ${path}`)
  steps.push(`kubectl exec app -- cat ${path}`)
  return { steps, answer: cat.out.replace(/\ncommand terminated.*$/, ''), found: !cat.err && /wichtig/.test(cat.out) }
}
export function VolPersist() {
  const [k, setK] = useState<VolKind>('layer'); const [e, setE] = useState<VolEvent>('recreate')
  const r = useMemo(() => volRun(k, e), [k, e])
  const matrix = useMemo(() => VOL_KINDS.map(x => ({ x, cells: (['restart', 'recreate', 'move'] as VolEvent[]).map(ev => volRun(x.id, ev).found) })), [])
  return (
    <div className="panel p-4 text-xs">
      <div className="flex flex-wrap gap-2 mb-1 items-center"><span className="label">Ablage</span>{VOL_KINDS.map(x => <Chip key={x.id} on={k === x.id} onClick={() => setK(x.id)}>{x.label}</Chip>)}</div>
      <div className="flex flex-wrap gap-2 mb-2 items-center"><span className="label">Ereignis</span>
        <Chip on={e === 'restart'} onClick={() => setE('restart')}>Container-Neustart</Chip><Chip on={e === 'recreate'} onClick={() => setE('recreate')}>Pod löschen und neu anlegen (gleicher Node)</Chip><Chip on={e === 'move'} onClick={() => setE('move')}>Pod landet auf anderem Node</Chip></div>
      <Pre s={r.steps.map(c => '$ ' + c).join('\n') + '\n' + r.answer} />
      <div className="label mt-2">Datei danach <Yes ok={r.found} y="überlebt" n="weg" /></div>
      <table className="w-full mt-2 text-[11px]"><thead><tr className="text-left text-mute"><th className="py-1">Ablage</th><th>Container-Neustart</th><th>Pod neu (gleicher Node)</th><th>Anderer Node</th></tr></thead>
        <tbody>{matrix.map(m => <tr key={m.x.id} className="border-t border-edge"><td className="py-1">{m.x.label}</td>{m.cells.map((c, i) => <td key={i}><Yes ok={c} y="bleibt" n="weg" /></td>)}</tr>)}</tbody></table>
      <p className="text-[11px] text-mute mt-2">Gemessen im Simulator. <b>hostPath</b> und ein <b>hostPath-PV</b> sind an einen Node gebunden – auf einem anderen Node ist das Verzeichnis ein anderes. Echter geteilter Speicher (NFS, CSI) hat dieses Problem nicht.</p>
    </div>
  )
}

// ---------- PV/PVC-Bindung ----------
const PVS = [
  { name: 'pv-small', size: '100Mi', modes: 'ReadWriteOnce', labels: '' },
  { name: 'pv-medium', size: '1Gi', modes: 'ReadWriteOnce', labels: '' },
  { name: 'pv-shared', size: '5Gi', modes: 'ReadWriteMany', labels: '' },
  { name: 'pv-fast', size: '10Gi', modes: 'ReadWriteOnce', labels: '  labels:\n    tier: fast\n' },
]
export type ClaimVariant = 'small' | 'rwx' | 'huge' | 'fast'
export const CLAIM_VARIANTS: { id: ClaimVariant; label: string; size: string; modes: string; extra: string }[] = [
  { id: 'small', label: '500Mi · RWO', size: '500Mi', modes: 'ReadWriteOnce', extra: '' },
  { id: 'rwx', label: '2Gi · RWX', size: '2Gi', modes: 'ReadWriteMany', extra: '' },
  { id: 'huge', label: '20Gi · RWO', size: '20Gi', modes: 'ReadWriteOnce', extra: '' },
  { id: 'fast', label: '500Mi · RWO · selector tier=fast', size: '500Mi', modes: 'ReadWriteOnce', extra: '  selector:\n    matchLabels:\n      tier: fast\n' },
]
export const bindRun = (v: ClaimVariant, late: boolean) => {
  const c = CLAIM_VARIANTS.find(x => x.id === v)!
  const files: Record<string, string> = {}
  for (const p of PVS) files[`${p.name}.yaml`] = `apiVersion: v1\nkind: PersistentVolume\nmetadata:\n  name: ${p.name}\n${p.labels}spec:\n  accessModes:\n  - ${p.modes}\n  capacity:\n    storage: ${p.size}\n  hostPath:\n    path: /tmp/${p.name}\n`
  files['claim.yaml'] = `apiVersion: v1\nkind: PersistentVolumeClaim\nmetadata:\n  name: claim\nspec:\n  accessModes:\n  - ${c.modes}\n${c.extra}  resources:\n    requests:\n      storage: ${c.size}\n`
  files['late.yaml'] = `apiVersion: v1\nkind: PersistentVolume\nmetadata:\n  name: pv-late\nspec:\n  accessModes:\n  - ReadWriteOnce\n  capacity:\n    storage: 20Gi\n  hostPath:\n    path: /tmp/pv-late\n`
  const st = sim({}, files)
  for (const p of PVS) run(st, `kubectl create -f ${p.name}.yaml`)
  run(st, 'kubectl create -f claim.yaml')
  if (late) run(st, 'kubectl create -f late.yaml')
  const pvc = run(st, 'kubectl get pvc').out; const pv = run(st, 'kubectl get pv').out
  return { pvc, pv, bound: /\bBound\b/.test(pvc), why: late ? '' : run(st, 'kubectl describe pvc claim').out.split('\n').filter(l => /FailedBinding|no persistent/.test(l)).map(l => l.replace(/\s+/g, ' ')).join('\n') }
}
export function PvcBind() {
  const [v, setV] = useState<ClaimVariant>('small'); const [late, setLate] = useState(false)
  const r = useMemo(() => bindRun(v, late), [v, late])
  return (
    <div className="panel p-4 text-xs">
      <div className="flex flex-wrap gap-2 mb-1 items-center"><span className="label">Claim</span>{CLAIM_VARIANTS.map(x => <Chip key={x.id} on={v === x.id} onClick={() => setV(x.id)}>{x.label}</Chip>)}</div>
      <div className="flex flex-wrap gap-2 mb-2 items-center"><span className="label">Admin</span><Chip on={late} onClick={() => setLate(!late)}>danach ein PV mit 20Gi anlegen</Chip></div>
      <div className="label">PVs im Cluster</div><Pre s={r.pv} />
      <div className="label mt-2">PVC <Yes ok={r.bound} y="gebunden" n="Pending" /></div><Pre s={r.pvc} />
      {r.why && <Pre s={r.why} />}
      <p className="text-[11px] text-mute mt-2">Der Binder wählt das <b>kleinste PV</b>, das Größe, Zugriffsmodus (<code>RWO</code>, <code>ROX</code>, <code>RWX</code>) und ggf. Label-Selektor erfüllt. Ein größeres PV wird ganz belegt – der Rest ist für andere Claims verloren. Ohne passendes PV bleibt der Claim <b>Pending</b>, bis eines erscheint.</p>
    </div>
  )
}

// ---------- StorageClass ----------
export type ScVariant = 'static' | 'immediate' | 'wffc' | 'cloud'
export const SC_VARIANTS: { id: ScVariant; label: string }[] = [
  { id: 'static', label: 'keine StorageClass (statisch)' }, { id: 'immediate', label: 'StorageClass (Immediate)' }, { id: 'wffc', label: 'WaitForFirstConsumer' }, { id: 'cloud', label: 'Cloud-Provisioner ohne Treiber' },
]
const SC = (name: string, prov: string, extra = '') => `apiVersion: storage.k8s.io/v1\nkind: StorageClass\nmetadata:\n  name: ${name}\nprovisioner: ${prov}\n${extra}`
export const scRun = (v: ScVariant) => {
  const cls = v === 'static' ? '' : v === 'cloud' ? '  storageClassName: ebs\n' : '  storageClassName: fast\n'
  const files: Record<string, string> = {
    'sc.yaml': v === 'cloud' ? SC('ebs', 'kubernetes.io/aws-ebs', 'parameters:\n  type: gp2\n') : SC('fast', 'rancher.io/local-path', v === 'wffc' ? 'volumeBindingMode: WaitForFirstConsumer\n' : ''),
    'claim.yaml': `apiVersion: v1\nkind: PersistentVolumeClaim\nmetadata:\n  name: claim\nspec:\n  accessModes:\n  - ReadWriteOnce\n${cls}  resources:\n    requests:\n      storage: 1Gi\n`,
    'pod.yaml': 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: app\nspec:\n  containers:\n  - name: c\n    image: alpine\n    command: ["sleep", "3600"]\n    volumeMounts:\n    - name: d\n      mountPath: /store\n  volumes:\n  - name: d\n    persistentVolumeClaim:\n      claimName: claim\n',
  }
  const st = sim({}, files); const cmds: string[] = []
  const x = (c: string) => { cmds.push(c); return run(st, c) }
  if (v !== 'static') x('kubectl create -f sc.yaml')
  x('kubectl create -f claim.yaml'); x('sleep 10')
  const before = x('kubectl get pvc').out
  let after = ''
  if (v === 'wffc') { x('kubectl create -f pod.yaml'); x('sleep 10'); after = x('kubectl get pvc,pv').out }
  else after = x('kubectl get pv').out
  const why = run(st, 'kubectl describe pvc claim').out.split('\n').filter(l => /Normal|Warning/.test(l)).map(l => l.replace(/\s+/g, ' ').slice(0, 170)).join('\n')
  return { cmds, before, after, why, bound: /\bBound\b/.test(v === 'wffc' ? after : before) }
}
export function ScDynamic() {
  const [v, setV] = useState<ScVariant>('static')
  const r = useMemo(() => scRun(v), [v])
  return (
    <div className="panel p-4 text-xs">
      <div className="flex flex-wrap gap-2 mb-2 items-center"><span className="label">Szenario</span>{SC_VARIANTS.map(x => <Chip key={x.id} on={v === x.id} onClick={() => setV(x.id)}>{x.label}</Chip>)}</div>
      <div className="label">Befehle</div><Pre s={r.cmds.map(c => '$ ' + c).join('\n')} />
      <div className="label mt-2">PVC nach dem Anlegen <Yes ok={/\bBound\b/.test(r.before)} y="gebunden" n="Pending" /></div><Pre s={r.before} />
      <div className="label mt-1">{v === 'wffc' ? 'Nach dem ersten Pod' : 'PersistentVolumes'}</div><Pre s={r.after} />
      {r.why && <><div className="label mt-1">Events des PVC</div><Pre s={r.why} /></>}
      <p className="text-[11px] text-mute mt-2">Mit StorageClass entsteht das PV <b>automatisch</b>, sobald der Claim es braucht – bei <code>WaitForFirstConsumer</code> erst, wenn ein Pod den Claim nutzt (dann am passenden Node). Ein Provisioner ohne installierten Treiber (hier ein AWS-Beispiel auf einem Cluster ohne Cloud) lässt den Claim <b>Pending</b>.</p>
    </div>
  )
}
