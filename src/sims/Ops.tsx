import { useMemo, useState } from 'react'
import { newSim, run } from '../core/kubesim'
import { SKEW, skewRange, skewOk } from '../core/ops'
import type { LabSeed } from '../core/types'

const Pre = ({ s, wide }: { s: string; wide?: boolean }) => <pre className={`font-mono text-[11px] text-ink overflow-x-auto ${wide ? 'whitespace-pre' : 'whitespace-pre-wrap break-words'}`}>{s}</pre>
const Chip = ({ on, children, onClick }: { on?: boolean; children: React.ReactNode; onClick: () => void }) => (
  <button onClick={onClick} className={`btn text-[11px] ${on ? 'btn-primary' : ''}`}>{children}</button>
)

/** Spielt einen Befehlsverlauf auf einem frischen Simulator ab (deterministisch) und gibt die Ausgaben zurück. */
export const replay = (seed: LabSeed, cmds: string[], show: string[]) => {
  const st = newSim(seed)
  const outs = cmds.map(c => run(st, c).out)
  run(st, 'exit') // Ansicht immer vom Arbeitsplatz aus (ein offenes ssh würde kubectl blockieren)
  return { outs, view: show.map(c => run(st, c).out) }
}

const AGENT = 'apiVersion: apps/v1\nkind: DaemonSet\nmetadata:\n  name: log-agent\nspec:\n  selector:\n    matchLabels:\n      app: log-agent\n  template:\n    metadata:\n      labels:\n        app: log-agent\n    spec:\n      containers:\n      - name: agent\n        image: busybox\n        command: ["sleep", "3600"]\n'
const NODES = [{ name: 'controlplane', role: 'control-plane' as const }, { name: 'node01' }, { name: 'node02' }]

// ---------- cordon / drain / PDB / Ausfall ----------
export const drainSeed = (pdb: 'none' | '4' | '3'): LabSeed => ({
  nodes: NODES,
  deployments: [{ name: 'web', image: 'nginx', replicas: 4, labels: { app: 'web' } }],
  files: { 'agent.yml': { text: AGENT, kind: 'Object' } },
  ...(pdb === 'none' ? {} : { pdbs: [{ name: 'web-pdb', selector: { app: 'web' }, minAvailable: Number(pdb) }] }),
} as LabSeed)

export function DrainSim() {
  const [pdb, setPdb] = useState<'none' | '4' | '3'>('none')
  const [ds, setDs] = useState(true)
  const [hist, setHist] = useState<string[]>([])
  const r = useMemo(() => replay(drainSeed(pdb), ['kubectl apply -f agent.yml', ...hist], ['kubectl get nodes', 'kubectl get pods -o wide']), [pdb, hist])
  const last = hist.length ? r.outs[r.outs.length - 1] : ''
  const add = (c: string) => setHist(h => [...h, c])
  const setP = (p: 'none' | '4' | '3') => { setPdb(p); setHist([]) }
  return (
    <div className="panel p-4 text-xs">
      <div className="flex flex-wrap gap-2 mb-2 items-center">
        <span className="label">PDB für web (4 Replikas)</span>
        <Chip on={pdb === 'none'} onClick={() => setP('none')}>keins</Chip>
        <Chip on={pdb === '4'} onClick={() => setP('4')}>minAvailable 4</Chip>
        <Chip on={pdb === '3'} onClick={() => setP('3')}>minAvailable 3</Chip>
        <label className="flex items-center gap-1 ml-2"><input type="checkbox" checked={ds} onChange={e => setDs(e.target.checked)} />--ignore-daemonsets</label>
      </div>
      <div className="flex flex-wrap gap-2 mb-3">
        <Chip onClick={() => add('kubectl cordon node01')}>cordon node01</Chip>
        <Chip onClick={() => add(`kubectl drain node01${ds ? ' --ignore-daemonsets' : ''} --timeout=20s`)}>drain node01</Chip>
        <Chip onClick={() => add('kubectl uncordon node01')}>uncordon node01</Chip>
        <Chip onClick={() => add('ssh node01')}>ssh node01 → kubelet stop (Ausfall)</Chip>
        <Chip onClick={() => add('sleep 300')}>+5 Min warten</Chip>
        <Chip onClick={() => setHist([])}>↺ Reset</Chip>
      </div>
      {hist.length > 0 && <div className="mb-2"><div className="label">Letzte Ausgabe</div><Pre s={last} /></div>}
      <div className="grid grid-cols-1 gap-3">
        <div><div className="label">kubectl get nodes</div><Pre wide s={r.view[0]} /></div>
        <div><div className="label">kubectl get pods -o wide</div><Pre wide s={r.view[1]} /></div>
      </div>
      <p className="text-[11px] text-mute mt-2">Echte Simulator-Befehle: cordon sperrt nur neue Pods, drain verdrängt bestehende (PDB-geprüft), uncordon gibt frei – Pods kommen nicht von selbst zurück. Der „Ausfall“-Knopf stoppt das kubelet von node01; nach ca. 40 s NotReady, nach ca. 5 Min werden Pods verdrängt.</p>
    </div>
  )
}

// ---------- Version-Skew ----------
const COMP = Object.keys(SKEW)
export function SkewMatrix() {
  const [api, setApi] = useState(30)
  const [kubelet, setKubelet] = useState(28)
  return (
    <div className="panel p-4 text-xs">
      <div className="flex flex-wrap gap-3 items-center mb-3">
        <label className="flex items-center gap-2"><span className="label">kube-apiserver</span><input type="range" min={26} max={34} value={api} onChange={e => setApi(+e.target.value)} /><b className="font-mono">1.{api}</b></label>
        <label className="flex items-center gap-2"><span className="label">dein kubelet</span><input type="range" min={24} max={36} value={kubelet} onChange={e => setKubelet(+e.target.value)} /><b className="font-mono">1.{kubelet}</b></label>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[26rem] text-left">
          <thead><tr className="text-mute"><th className="py-1 pr-2">Komponente</th><th className="pr-2">erlaubt</th><th>dein kubelet</th></tr></thead>
          <tbody>
            {COMP.map(c => { const [a, b] = skewRange(c, api); const ok = skewOk(c, api, kubelet); return (
              <tr key={c} className="border-t border-line">
                <td className="py-1 pr-2">{c}</td>
                <td className="pr-2 font-mono">{a === b ? `1.${a}` : `1.${a} – 1.${b}`}</td>
                <td className={ok ? 'text-ok' : 'text-bad'}>{ok ? '✓ passt' : '✗ außerhalb'}</td>
              </tr>) })}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-mute mt-2">Die Regel gilt relativ zum kube-apiserver: Komponenten dürfen **älter** sein (kubelet/kube-proxy bis n−3, controller-manager/scheduler n−1), nie **neuer**; nur kubectl darf ±1. Deshalb zuerst die Control-Plane, dann die Worker. (Stand der Skew-Policy der Upstream-Doku; prüfe sie für deine Zielversion.)</p>
    </div>
  )
}

// ---------- Upgrade eines Worker-Nodes ----------
const UP_SEED: LabSeed = {
  nodes: NODES,
  ops: { version: 'v1.30.0', avail: ['1.29.6', '1.30.0'], nodes: { controlplane: { kubelet: 'v1.30.0' }, node01: { kubelet: 'v1.29.6' }, node02: { kubelet: 'v1.29.6' } } },
  deployments: [{ name: 'web', image: 'nginx', replicas: 2, labels: { app: 'web' } }],
} as LabSeed
export const UP_STEPS: { label: string; cmds: string[] }[] = [
  { label: 'drain', cmds: ['kubectl drain node01 --ignore-daemonsets'] },
  { label: 'kubeadm', cmds: ['ssh node01', 'apt-mark unhold kubeadm kubelet', 'apt-get update', 'apt-get install -y kubeadm=1.30.0-1.1'] },
  { label: 'upgrade node', cmds: ['kubeadm upgrade node'] },
  { label: 'kubelet', cmds: ['apt-get install -y kubelet=1.30.0-1.1', 'systemctl daemon-reload', 'systemctl restart kubelet', 'exit'] },
  { label: 'uncordon', cmds: ['kubectl uncordon node01'] },
]
export const upgradeRun = (n: number) => replay(UP_SEED, UP_STEPS.slice(0, n).flatMap(s => s.cmds), ['kubectl get nodes', 'kubectl get pods -o wide'])
export function UpgradeFlow() {
  const [n, setN] = useState(0)
  const r = useMemo(() => upgradeRun(n), [n])
  const cmds = UP_STEPS.slice(0, n).flatMap(s => s.cmds)
  return (
    <div className="panel p-4 text-xs">
      <div className="flex flex-wrap gap-2 mb-3">
        {UP_STEPS.map((s, i) => <Chip key={s.label} on={i < n} onClick={() => setN(i + 1 === n ? i : i + 1)}>{i + 1} · {s.label}</Chip>)}
        <Chip onClick={() => setN(0)}>↺ Reset</Chip>
      </div>
      <div className="grid grid-cols-1 gap-3">
        <div><div className="label">Befehle bisher (Worker node01; Control-Plane bereits 1.30.0, node02 noch 1.29.6)</div><Pre s={cmds.length ? cmds.join('\n') : '(noch nichts ausgeführt)'} /></div>
        <div><div className="label">kubectl get nodes</div><Pre wide s={r.view[0]} /><div className="label mt-2">kubectl get pods -o wide</div><Pre wide s={r.view[1]} /></div>
      </div>
      <p className="text-[11px] text-mute mt-2">Klicke die Schritte der Reihe nach: Nach dem drain ist node01 SchedulingDisabled, nach dem kubelet-Neustart zeigt VERSION v1.30.0, erst uncordon macht ihn wieder schedulbar.</p>
    </div>
  )
}

// ---------- etcd-Backup & Restore ----------
const ET_SEED: LabSeed = { nodes: [{ name: 'controlplane', role: 'control-plane' as const }, { name: 'node01' }], ops: { etcd: true }, deployments: [{ name: 'payments', image: 'nginx', replicas: 2 }], configMaps: [{ name: 'app-config', data: { MODE: 'prod' } }] } as LabSeed
const TLS = '--endpoints=https://127.0.0.1:2379 --cacert=/etc/kubernetes/pki/etcd/ca.crt --cert=/etc/kubernetes/pki/etcd/server.crt --key=/etc/kubernetes/pki/etcd/server.key'
export const ET_STEPS: Record<string, string[]> = {
  backup: ['ssh controlplane', `etcdctl snapshot save /opt/snapshot.db ${TLS}`, 'exit'],
  accident: ['kubectl delete deployment payments', 'kubectl delete configmap app-config'],
  restore: ['ssh controlplane', 'etcdutl snapshot restore /opt/snapshot.db --data-dir /var/lib/etcd-from-backup', 'exit'],
  good: ['ssh controlplane', "sed -i 's#path: /var/lib/etcd#path: /var/lib/etcd-from-backup#' /etc/kubernetes/manifests/etcd.yaml", 'exit', 'sleep 30'],
  typo: ['ssh controlplane', "sed -i 's#path: /var/lib/etcd#path: /var/lib/etcd-from-backp#' /etc/kubernetes/manifests/etcd.yaml", 'exit', 'sleep 30'],
}
export const etcdRun = (steps: string[]) => replay(ET_SEED, steps.flatMap(k => ET_STEPS[k]), ['kubectl get deployments', 'kubectl get configmaps'])
export function EtcdBackup() {
  const [steps, setSteps] = useState<string[]>([])
  const r = useMemo(() => etcdRun(steps), [steps])
  const add = (k: string) => setSteps(s => [...s, k])
  const names: Record<string, string> = { backup: 'Snapshot', accident: 'Unfall', restore: 'Restore', good: 'hostPath korrekt', typo: 'hostPath mit Tippfehler' }
  return (
    <div className="panel p-4 text-xs">
      <div className="flex flex-wrap gap-2 mb-3">
        <Chip onClick={() => add('backup')}>1 · Snapshot speichern</Chip>
        <Chip onClick={() => add('accident')}>2 · Unfall: Deployment + ConfigMap löschen</Chip>
        <Chip onClick={() => add('restore')}>3 · snapshot restore (neues Verzeichnis)</Chip>
        <Chip onClick={() => add('good')}>4a · hostPath → etcd-from-backup</Chip>
        <Chip onClick={() => add('typo')}>4b · hostPath mit Tippfehler</Chip>
        <Chip onClick={() => setSteps([])}>↺ Reset</Chip>
      </div>
      <div className="label">Ablauf: {steps.length ? steps.map(s => names[s]).join(' → ') : '–'}</div>
      <div className="grid grid-cols-1 gap-3 mt-2">
        <div><div className="label">kubectl get deployments</div><Pre wide s={r.view[0]} /></div>
        <div><div className="label">kubectl get configmaps</div><Pre wide s={r.view[1]} /></div>
      </div>
      <p className="text-[11px] text-mute mt-2">Ein Restore allein ändert nichts: erst der hostPath im Static-Pod-Manifest aktiviert das neue Verzeichnis. Mit Tippfehler (4b) legt DirectoryOrCreate ein leeres Verzeichnis an – der Cluster antwortet, ist aber leer.</p>
    </div>
  )
}
