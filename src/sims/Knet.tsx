// Sektor 17: Diagramme zu CNI auf den Nodes, kube-proxy-Regeln, Cluster-DNS und Ingress – alle auf dem echten Simulator-Zustand.
import { useMemo, useState } from 'react'
import { newSim, run } from '../core/kubesim'
import { natRules, resolveIn } from '../core/knet'
import type { LabSeed } from '../core/types'

const Pre = ({ s }: { s: string }) => <pre className="font-mono text-[11px] text-ink overflow-x-auto whitespace-pre">{s}</pre>
const Chip = ({ on, children, onClick }: { on?: boolean; children: React.ReactNode; onClick: () => void }) => (
  <button onClick={onClick} className={`btn text-[11px] ${on ? 'btn-primary' : ''}`}>{children}</button>
)
const Yes = ({ ok, y = 'ja', n = 'nein' }: { ok: boolean; y?: string; n?: string }) => <span className={ok ? 'text-ok font-semibold' : 'text-bad font-semibold'}>{ok ? y : n}</span>
const file = (st: ReturnType<typeof newSim>, name: string, text: string) => { st.files[name] = { text, kind: 'Object' } }
const WEAVE = (tol: boolean) => `apiVersion: apps/v1\nkind: DaemonSet\nmetadata:\n  name: weave-net\n  namespace: kube-system\nspec:\n  selector:\n    matchLabels:\n      name: weave-net\n  template:\n    metadata:\n      labels:\n        name: weave-net\n    spec:\n${tol ? '      tolerations:\n      - operator: Exists\n' : ''}      containers:\n      - name: weave\n        image: weaveworks/weave-kube:2.8.1\n`
const lastLine = (o: string) => o.split('\n').filter(Boolean).pop() ?? ''

// ---------- CNI auf den Nodes ----------
export interface CniOpts { plugin: boolean; tol: boolean }
export const cniRun = (o: CniOpts) => {
  const nodes = [{ name: 'controlplane', role: 'control-plane' as const }, { name: 'node01' }, { name: 'node02', taints: ['gpu=true:NoSchedule'] }]
  const st = newSim({ nodes, knet: { cni: 'none' }, deployments: [{ name: 'web', image: 'nginx', replicas: 2, labels: { app: 'web' } }] })
  file(st, 'gpu.yaml', 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: gpu-job\nspec:\n  nodeName: node02\n  tolerations:\n  - operator: Exists\n  containers:\n  - name: c\n    image: nginx\n'); st.files['gpu.yaml'].kind = 'Pod'
  run(st, 'kubectl apply -f gpu.yaml')
  if (o.plugin) { file(st, 'weave.yaml', WEAVE(o.tol)); run(st, 'kubectl apply -f weave.yaml') }
  for (let i = 0; i < 3; i++) run(st, 'kubectl get pods')
  const rows = st.nodes.map(n => {
    const ls = (cmd: string) => { st.host = n.name; const r = run(st, cmd); st.host = undefined; return r }
    const conf = ls('ls /etc/cni/net.d').out.trim(); const pods = st.pods.filter(p => p.node === n.name && !p.ds)
    const cp = st.pods.find(p => p.node === n.name && p.ds === 'weave-net')
    return { node: n.name, taint: n.taints.length > 0, cniPod: !!cp, conf: conf || '(leer)', bin: lastLine(ls('ls /opt/cni/bin').out) || '(leer)', pods: pods.length, ready: pods.filter(p => !p.status).length }
  })
  const ev = st.events.find(e => e.reason === 'FailedCreatePodSandBox')?.msg ?? ''
  return { rows, ev, allReady: rows.every(r => r.ready === r.pods) }
}
export function CniNode() {
  const [o, setO] = useState<CniOpts>({ plugin: false, tol: false })
  const r = useMemo(() => cniRun(o), [o])
  return (
    <div className="panel p-4 text-xs">
      <div className="flex flex-wrap gap-2 mb-2 items-center"><span className="label">Cluster</span>
        <Chip on={o.plugin} onClick={() => setO({ ...o, plugin: !o.plugin })}>Weave als DaemonSet</Chip><Chip on={o.tol} onClick={() => setO({ ...o, tol: !o.tol })}>mit Toleration (GPU-Node)</Chip></div>
      <table className="w-full text-[11px]"><thead><tr className="text-mute text-left"><th>Node</th><th>CNI-Pod</th><th>/etc/cni/net.d</th><th>App-Pods bereit</th></tr></thead><tbody>
        {r.rows.map(x => <tr key={x.node} className="border-t border-edge"><td className="py-1 font-mono">{x.node}{x.taint ? ' (Taint)' : ''}</td><td><Yes ok={x.cniPod} y="läuft" n="fehlt" /></td><td className="font-mono text-mute">{x.conf}</td><td>{x.pods ? <Yes ok={x.ready === x.pods} y={`${x.ready}/${x.pods}`} n={`${x.ready}/${x.pods}`} /> : <span className="text-mute">–</span>}</td></tr>)}
      </tbody></table>
      {r.ev && <div className="mt-2 text-mute">Event: <span className="font-mono">{r.ev.slice(0, 120)}…</span></div>}
      <div className="label mt-2">Alle Pods starten <Yes ok={r.allReady} y="ja" n="nein – ContainerCreating" /></div>
    </div>
  )
}

// ---------- kube-proxy-Regeln ----------
export interface SvcOpts { replicas: number; nodePort: boolean; ipvs: boolean }
export const svcRun = (o: SvcOpts) => {
  const st = newSim({ nodes: [{ name: 'controlplane', role: 'control-plane' }, { name: 'node01' }, { name: 'node02' }], knet: { cni: 'bridge', proxyMode: o.ipvs ? 'ipvs' : 'iptables' },
    deployments: [{ name: 'redis', image: 'redis', replicas: o.replicas, labels: { app: 'redis' } }], services: [{ name: 'redis-service', port: 6379, type: o.nodePort ? 'NodePort' : 'ClusterIP', nodePort: 30379, selector: { app: 'redis' } }] })
  run(st, 'kubectl get pods')
  const svc = st.svcs[0]
  st.host = 'node01'; const text = o.ipvs ? run(st, 'ipvsadm -Ln').out : natRules(st); st.host = undefined
  const lines = text.split('\n').filter(l => /redis|DNAT|KUBE-SERVICES|KUBE-NODEPORTS|rr|->/.test(l) && !/^Chain (PREROUTING|OUTPUT)/.test(l))
  const dnat = text.split('\n').filter(l => /DNAT|^\s+-> \d/.test(l)).length
  return { ip: svc.clusterIP, lines, dnat, pods: st.pods.filter(p => p.labels.app === 'redis').map(p => p.ip), text }
}
export function SvcRules() {
  const [o, setO] = useState<SvcOpts>({ replicas: 2, nodePort: false, ipvs: false })
  const r = useMemo(() => svcRun(o), [o])
  return (
    <div className="panel p-4 text-xs">
      <div className="flex flex-wrap gap-2 mb-2 items-center"><span className="label">redis-service</span>
        {[0, 1, 2, 3].map(n => <Chip key={n} on={o.replicas === n} onClick={() => setO({ ...o, replicas: n })}>{n} Pod{n === 1 ? '' : 's'}</Chip>)}
        <Chip on={o.nodePort} onClick={() => setO({ ...o, nodePort: !o.nodePort })}>NodePort 30379</Chip><Chip on={o.ipvs} onClick={() => setO({ ...o, ipvs: !o.ipvs })}>IPVS-Modus</Chip></div>
      <div className="font-mono text-[11px] text-mute mb-2">Service-IP {r.ip}:6379 ─ kube-proxy ─▶ {r.pods.length ? r.pods.map(p => p + ':6379').join(', ') : '(keine Endpoints)'}</div>
      <Pre s={'$ ssh node01\n$ ' + (o.ipvs ? 'ipvsadm -Ln' : 'iptables -t nat -L -n') + '\n' + (r.lines.join('\n') || '(keine Regeln)')} />
      <div className="label mt-2">Weiterleitungsziele <Yes ok={r.dnat > 0} y={`${r.dnat} Pod-Ziel(e) – Traffic wird verteilt`} n="keine – Service ohne Endpoints verwirft Verbindungen" /></div>
    </div>
  )
}

// ---------- Cluster-DNS ----------
export interface DnsKOpts { fromApps: boolean; pods: boolean; coredns: boolean }
export const dnsKRun = (o: DnsKOpts) => {
  const st = newSim({ namespaces: ['apps'], knet: { cni: 'bridge', dns: {} }, barePods: [{ name: 'test', image: 'busybox' }, { name: 'testapps', image: 'busybox', ns: 'apps' }, { name: 'web', image: 'nginx', ns: 'apps', labels: { app: 'web' } }], services: [{ name: 'web-service', ns: 'apps', port: 80, selector: { app: 'web' } }] })
  const cm = st.cms.find(c => c.name === 'coredns')!; if (!o.pods) cm.data.Corefile = cm.data.Corefile.replace('pods insecure', 'pods disabled')
  if (!o.coredns) run(st, 'kubectl -n kube-system scale deployment coredns --replicas=0')
  const ns = o.fromApps ? 'apps' : 'default'; const pip = st.pods.find(p => p.name === 'web')!.ip
  const names = ['web-service', 'web-service.apps', 'web-service.apps.svc', 'web-service.apps.svc.cluster.local', `${pip.replace(/\./g, '-')}.apps.pod.cluster.local`, 'www.google.com']
  const rows = names.map(n => { const r = resolveIn(st, ns, n); return { n, res: r.st === 'ok' ? r.ip : r.st === 'nx' ? 'NXDOMAIN' : 'Timeout', ok: r.st === 'ok' } })
  return { ns, rows, resolv: run(st, `kubectl exec ${o.fromApps ? 'testapps -n apps' : 'test'} -- cat /etc/resolv.conf`).out }
}
export function K8sDns() {
  const [o, setO] = useState<DnsKOpts>({ fromApps: false, pods: true, coredns: true })
  const r = useMemo(() => dnsKRun(o), [o])
  return (
    <div className="panel p-4 text-xs">
      <div className="flex flex-wrap gap-2 mb-2 items-center"><span className="label">Anfrage aus dem Pod im Namespace</span>
        <Chip on={!o.fromApps} onClick={() => setO({ ...o, fromApps: false })}>default</Chip><Chip on={o.fromApps} onClick={() => setO({ ...o, fromApps: true })}>apps</Chip>
        <Chip on={o.pods} onClick={() => setO({ ...o, pods: !o.pods })}>Corefile: pods insecure</Chip><Chip on={o.coredns} onClick={() => setO({ ...o, coredns: !o.coredns })}>CoreDNS läuft</Chip></div>
      <Pre s={'$ cat /etc/resolv.conf   (im Pod, Namespace ' + r.ns + ')\n' + r.resolv} />
      <table className="w-full text-[11px] mt-2"><thead><tr className="text-mute text-left"><th>Name (web-service liegt in „apps“)</th><th>Ergebnis</th></tr></thead><tbody>
        {r.rows.map(x => <tr key={x.n} className="border-t border-edge"><td className="py-1 font-mono">{x.n}</td><td><Yes ok={x.ok} y={x.res} n={x.res} /></td></tr>)}</tbody></table>
    </div>
  )
}

// ---------- Ingress ----------
export interface IngOpts { host: string; path: string; watchSvc: boolean; defBackend: boolean }
const INGRESS_YAML = (def: boolean) => `apiVersion: networking.k8s.io/v1\nkind: Ingress\nmetadata:\n  name: shop\nspec:\n${def ? '  defaultBackend:\n    service:\n      name: default-backend\n      port:\n        number: 80\n' : ''}  rules:\n  - host: myonlinestore.com\n    http:\n      paths:\n      - path: /wear\n        pathType: Prefix\n        backend:\n          service:\n            name: wear-service\n            port:\n              number: 80\n      - path: /watch\n        pathType: Prefix\n        backend:\n          service:\n            name: watch-service\n            port:\n              number: 80\n`
export const ingressRun = (o: IngOpts) => {
  const seed: LabSeed = { knet: { cni: 'bridge', ingress: true }, deployments: [{ name: 'wear', image: 'nginx', replicas: 2, labels: { app: 'wear' } }, { name: 'watch', image: 'nginx', replicas: 1, labels: { app: 'watch' } }, { name: 'default-backend', image: 'nginx', replicas: 1, labels: { app: 'default-backend' } }, { name: 'ingress-ctl', image: 'nginx-ingress-controller', replicas: 1, labels: { name: 'nginx-ingress' } }],
    services: [{ name: 'wear-service', port: 80, selector: { app: 'wear' } }, ...(o.watchSvc ? [{ name: 'watch-service', port: 80, selector: { app: 'watch' } }] : []), { name: 'default-backend', port: 80, selector: { app: 'default-backend' } }, { name: 'nginx-ingress', type: 'NodePort' as const, port: 80, nodePort: 30080, selector: { name: 'nginx-ingress' } }] }
  const st = newSim(seed); file(st, 'i.yaml', INGRESS_YAML(o.defBackend)); run(st, 'kubectl apply -f i.yaml')
  const ip = st.nodes[1].ip; const cmd = `curl -H "Host: ${o.host}" http://${ip}:30080${o.path}`
  const r = run(st, cmd)
  return { cmd, out: r.out, ok: !r.err, describe: run(st, 'kubectl describe ingress shop').out }
}
export function IngressRoute() {
  const [o, setO] = useState<IngOpts>({ host: 'myonlinestore.com', path: '/wear', watchSvc: true, defBackend: false })
  const r = useMemo(() => ingressRun(o), [o])
  return (
    <div className="panel p-4 text-xs">
      <div className="flex flex-wrap gap-2 mb-2 items-center"><span className="label">Anfrage</span>
        {['/wear', '/watch', '/shop'].map(p => <Chip key={p} on={o.path === p} onClick={() => setO({ ...o, path: p })}>{p}</Chip>)}
        <Chip on={o.host !== 'myonlinestore.com'} onClick={() => setO({ ...o, host: o.host === 'myonlinestore.com' ? 'other.example.org' : 'myonlinestore.com' })}>Host: {o.host}</Chip></div>
      <div className="flex flex-wrap gap-2 mb-2 items-center"><span className="label">Cluster</span>
        <Chip on={o.watchSvc} onClick={() => setO({ ...o, watchSvc: !o.watchSvc })}>watch-service existiert</Chip><Chip on={o.defBackend} onClick={() => setO({ ...o, defBackend: !o.defBackend })}>defaultBackend</Chip></div>
      <Pre s={'$ ' + r.cmd + '\n' + r.out} />
      <div className="label mt-2">Antwort <Yes ok={r.ok} y="200 – Backend erreicht" n="Fehler (404/503)" /></div>
      <details className="mt-2"><summary className="cursor-pointer text-mute">kubectl describe ingress shop</summary><Pre s={r.describe} /></details>
    </div>
  )
}
