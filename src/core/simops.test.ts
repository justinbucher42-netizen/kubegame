import { describe, it, expect } from 'vitest'
import { newSim, run, checkGoal } from './kubesim'
import type { LabSeed } from './types'

const seed3: LabSeed = {
  nodes: [{ name: 'cp', role: 'control-plane' }, { name: 'w1' }, { name: 'w2' }],
  deployments: [{ name: 'blue', image: 'nginx', replicas: 4, labels: { app: 'blue' } }],
}
const sh = (st: ReturnType<typeof newSim>, ...c: string[]) => c.map(x => run(st, x))
const onNode = (st: ReturnType<typeof newSim>, n: string) => st.pods.filter(p => p.node === n && !p.ds && !p.static).length

describe('cordon / uncordon', () => {
  it('markiert Nodes und zeigt SchedulingDisabled; bestehende Pods bleiben', () => {
    const st = newSim(seed3); const before = onNode(st, 'w1')
    expect(run(st, 'kubectl cordon w1').out).toBe('node/w1 cordoned')
    expect(run(st, 'kubectl cordon w1').out).toBe('node/w1 already cordoned')
    expect(run(st, 'kubectl get nodes').out).toMatch(/w1\s+Ready,SchedulingDisabled/)
    expect(onNode(st, 'w1')).toBe(before)
    run(st, 'kubectl scale deployment blue --replicas=8')
    expect(onNode(st, 'w1')).toBe(before)            // neue Pods landen nicht auf dem cordoned Node
    expect(run(st, 'kubectl describe node w1').out).toMatch(/node.kubernetes.io\/unschedulable:NoSchedule/)
    expect(run(st, 'kubectl uncordon w1').out).toBe('node/w1 uncordoned')
    expect(run(st, 'kubectl uncordon w1').out).toBe('node/w1 already uncordoned')
    expect(run(st, 'kubectl get nodes').out).not.toMatch(/SchedulingDisabled/)
  })
  it('unbekannter Node → NotFound, kein Zustand verändert', () => {
    const st = newSim(seed3); const r = run(st, 'kubectl cordon nope'); expect(r.err).toBe(true); expect(r.out).toMatch(/nodes "nope" not found/)
    expect(st.nodes.some(n => n.unschedulable)).toBe(false)
  })
})

describe('drain', () => {
  it('cordont, verdrängt Deployment-Pods und erzeugt sie auf anderen Nodes neu', () => {
    const st = newSim(seed3); expect(onNode(st, 'w1')).toBeGreaterThan(0)
    const r = run(st, 'kubectl drain w1 --ignore-daemonsets')
    expect(r.err).toBeFalsy(); expect(r.out).toMatch(/node\/w1 cordoned/); expect(r.out).toMatch(/evicting pod default\/blue-/); expect(r.out).toMatch(/node\/w1 drained$/)
    expect(onNode(st, 'w1')).toBe(0); expect(st.pods.filter(p => p.labels.app === 'blue').length).toBe(4)
    run(st, 'kubectl uncordon w1')
    expect(onNode(st, 'w1')).toBe(0)                  // Pods kommen nicht von selbst zurück
    run(st, 'kubectl scale deployment blue --replicas=8')
    expect(onNode(st, 'w1')).toBeGreaterThan(0)
  })
  it('DaemonSet-Pods verlangen --ignore-daemonsets; der Node bleibt trotzdem cordoned', () => {
    const st = newSim({ ...seed3, files: { 'ds.yml': { text: 'apiVersion: apps/v1\nkind: DaemonSet\nmetadata:\n  name: agent\nspec:\n  selector:\n    matchLabels:\n      app: agent\n  template:\n    metadata:\n      labels:\n        app: agent\n    spec:\n      containers:\n      - name: agent\n        image: busybox\n', kind: 'Object' } } })
    run(st, 'kubectl apply -f ds.yml')
    const r = run(st, 'kubectl drain w1')
    expect(r.err).toBe(true); expect(r.out).toMatch(/cannot delete DaemonSet-managed Pods \(use --ignore-daemonsets to ignore\)/)
    expect(st.nodes.find(n => n.name === 'w1')!.unschedulable).toBe(true)
    expect(onNode(st, 'w1')).toBeGreaterThan(0)       // nichts wurde verdrängt
    expect(run(st, 'kubectl drain w1 --ignore-daemonsets').out).toMatch(/Warning: ignoring DaemonSet-managed Pods/)
  })
  it('Pods ohne Controller: nur mit --force (und dann sind sie weg)', () => {
    const st = newSim({ ...seed3, barePods: [{ name: 'green', image: 'nginx' }] })
    const node = st.pods.find(p => p.name === 'green')!.node
    const r = run(st, `kubectl drain ${node} --ignore-daemonsets`)
    expect(r.err).toBe(true); expect(r.out).toMatch(/cannot delete Pods declare no controller \(use --force to override\): default\/green/)
    expect(st.pods.some(p => p.name === 'green')).toBe(true)
    expect(run(st, `kubectl drain ${node} --ignore-daemonsets --force`).out).toMatch(/Warning: deleting Pods that declare no controller/)
    expect(st.pods.some(p => p.name === 'green')).toBe(false)   // einzelner Pod: für immer weg
  })
  it('emptyDir verlangt --delete-emptydir-data', () => {
    const y = 'apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: cache\nspec:\n  replicas: 2\n  selector:\n    matchLabels:\n      app: cache\n  template:\n    metadata:\n      labels:\n        app: cache\n    spec:\n      volumes:\n      - name: tmp\n        emptyDir: {}\n      containers:\n      - name: c\n        image: nginx\n'
    const st = newSim({ nodes: [{ name: 'cp', role: 'control-plane' }, { name: 'w1' }, { name: 'w2' }], files: { 'c.yml': { text: y, kind: 'Deployment' } } })
    run(st, 'kubectl apply -f c.yml'); const node = st.pods.find(p => p.labels.app === 'cache')!.node
    const r = run(st, `kubectl drain ${node}`); expect(r.out).toMatch(/cannot delete Pods with local storage \(use --delete-emptydir-data to override\)/)
    expect(run(st, `kubectl drain ${node} --ignore-daemonsets --delete-emptydir-data`).out).toMatch(/drained$/)
  })
})

describe('PodDisruptionBudget', () => {
  const pdbYaml = (v: string) => `apiVersion: ${v}\nkind: PodDisruptionBudget\nmetadata:\n  name: blue-pdb\nspec:\n  minAvailable: 4\n  selector:\n    matchLabels:\n      app: blue\n`
  it('create/get/describe; Allowed disruptions folgt der Gesundheit', () => {
    const st = newSim(seed3)
    expect(run(st, 'kubectl create pdb blue-pdb --selector=app=blue --min-available=3').out).toMatch(/created/)
    expect(run(st, 'kubectl get pdb').out).toMatch(/blue-pdb\s+3\s+N\/A\s+1/)
    expect(run(st, 'kubectl describe pdb blue-pdb').out).toMatch(/Allowed disruptions:\s+1/)
    expect(run(st, 'kubectl create pdb x --selector=app=blue').err).toBe(true)
    expect(run(st, 'kubectl delete pdb blue-pdb').out).toMatch(/deleted/)
  })
  it('apply: policy/v1 ok, policy/v1beta1 (entfernt in 1.25) wird abgelehnt', () => {
    const st = newSim({ ...seed3, files: { 'a.yml': { text: pdbYaml('policy/v1'), kind: 'Object' }, 'b.yml': { text: pdbYaml('policy/v1beta1'), kind: 'Object' } } })
    expect(run(st, 'kubectl apply -f b.yml').out).toMatch(/no matches for kind "PodDisruptionBudget" in version "policy\/v1beta1"/)
    expect(run(st, 'kubectl apply -f a.yml').out).toMatch(/created/)
    expect(st.pdbs.length).toBe(1)
  })
  it('drain wird blockiert, wenn kein Pod verdrängt werden darf (minAvailable = replicas)', () => {
    const st = newSim({ ...seed3, pdbs: [{ name: 'blue-pdb', selector: { app: 'blue' }, minAvailable: 4 }] })
    const node = st.nodes.find(n => n.name !== 'cp' && onNode(st, n.name) > 0)!.name
    const r = run(st, `kubectl drain ${node} --ignore-daemonsets --timeout=30s`)
    expect(r.err).toBe(true); expect(r.out).toMatch(/Cannot evict pod as it would violate the pod's disruption budget/); expect(r.out).toMatch(/global timeout reached: 30s/)
    expect(onNode(st, node)).toBeGreaterThan(0); expect(st.nodes.find(n => n.name === node)!.unschedulable).toBe(true)
    // Budget lockern → drain gelingt
    run(st, 'kubectl delete pdb blue-pdb'); run(st, 'kubectl create pdb blue-pdb --selector=app=blue --min-available=2')
    expect(run(st, `kubectl drain ${node} --ignore-daemonsets`).out).toMatch(/drained$/)
  })
  it('mit Spielraum wird Pod für Pod verdrängt, ohne das Budget zu verletzen', () => {
    const st = newSim({ ...seed3, pdbs: [{ name: 'b', selector: { app: 'blue' }, minAvailable: 3 }] })
    const node = st.nodes.find(n => n.name !== 'cp' && onNode(st, n.name) > 0)!.name
    expect(run(st, `kubectl drain ${node} --ignore-daemonsets`).out).toMatch(/drained$/)
    expect(st.pods.filter(p => p.labels.app === 'blue').length).toBe(4)
  })
})

describe('Node-Ausfall', () => {
  it('<5 min: Pods bleiben; >5 min: Eviction und Neuanlage; Node kommt leer zurück', () => {
    const st = newSim({ ...seed3, barePods: [{ name: 'green', image: 'nginx' }] })
    const w = st.pods.find(p => p.name === 'green')!.node; const nBlue = st.pods.filter(p => p.node === w && p.labels.app === 'blue').length
    run(st, `ssh ${w}`); run(st, 'sudo systemctl stop kubelet'); run(st, 'exit')
    run(st, 'sleep 60'); expect(run(st, 'kubectl get nodes').out).toMatch(new RegExp(`${w}\\s+NotReady`))
    expect(run(st, 'kubectl describe node ' + w).out).toMatch(/node.kubernetes.io\/unreachable:NoExecute/)
    expect(st.pods.some(p => p.name === 'green')).toBe(true)
    run(st, 'sleep 200'); expect(st.pods.some(p => p.name === 'green')).toBe(true)       // 260 s < 340 s
    run(st, 'sleep 120')
    expect(st.pods.some(p => p.name === 'green')).toBe(false)                              // ohne ReplicaSet für immer weg
    expect(st.pods.filter(p => p.labels.app === 'blue').length).toBe(4)                    // Deployment hat ersetzt
    expect(onNode(st, w)).toBe(0)
    run(st, `ssh ${w}`); run(st, 'sudo systemctl start kubelet'); run(st, 'exit')
    expect(run(st, 'kubectl get nodes').out).toMatch(new RegExp(`${w}\\s+Ready`)); expect(onNode(st, w)).toBe(0)   // kommt leer zurück
    expect(nBlue).toBeGreaterThan(0)
  })
  it('kurzer Neustart (reboot): Pods bleiben erhalten, Node meldet sich zurück', () => {
    const st = newSim(seed3); const w = st.pods.find(p => p.labels.app === 'blue')!.node === 'cp' ? 'w1' : st.pods.find(p => p.labels.app === 'blue')!.node
    const before = onNode(st, w)
    run(st, `ssh ${w}`); expect(run(st, 'sudo reboot').out).toMatch(/closed by remote host/); expect(st.host).toBeUndefined()
    run(st, 'sleep 50'); expect(run(st, 'kubectl get nodes').out).toMatch(new RegExp(`${w}\\s+NotReady`))
    run(st, 'sleep 30'); expect(run(st, 'kubectl get nodes').out).toMatch(new RegExp(`${w}\\s+Ready`)); expect(onNode(st, w)).toBe(before)
  })
})

describe('Versionen und kubeadm-Upgrade', () => {
  const up: LabSeed = { nodes: [{ name: 'cp', role: 'control-plane' }, { name: 'w1' }], ops: { version: 'v1.29.6', avail: ['1.29.6', '1.30.0', '1.30.2'] }, deployments: [{ name: 'web', image: 'nginx', replicas: 2 }] }
  const ssh = (st: ReturnType<typeof newSim>, n: string, ...c: string[]) => { run(st, `ssh ${n}`); const r = c.map(x => run(st, x)); run(st, 'exit'); return r }
  it('Befehle außerhalb von ssh sind nicht verfügbar', () => {
    const st = newSim(up); expect(run(st, 'kubeadm version').out).toMatch(/ssh NODE/)
  })
  it('apt: gehaltene Pakete, falsche Suffixe, unbekannte Versionen', () => {
    const st = newSim(up)
    const [a, b, c, d, e] = ssh(st, 'cp', 'apt-get install -y kubeadm=1.30.0-1.1', 'apt-mark unhold kubeadm', 'apt-get install -y kubeadm=1.30.0-00', 'apt-get install -y kubeadm=1.31.0-1.1', 'apt-get upgrade -y kubeadm=1.30.0-1.1')
    expect(a.err).toBe(true); expect(a.out).toMatch(/Held packages were changed/)
    expect(b.out).toMatch(/Canceled hold on kubeadm/)
    expect(c.out).toMatch(/Version '1.30.0-00' for 'kubeadm' was not found/); expect(c.out).toMatch(/apt.kubernetes.io/)
    expect(d.out).toMatch(/Version '1.31.0-1.1'/); expect(e.err).toBe(true)
    expect(ssh(st, 'cp', 'apt-get install -y kubeadm=1.30.0-1.1', 'kubeadm version -o short')[1].out).toBe('v1.30.0')
  })
  it('kompletter Ablauf: plan → apply → kubelet; Worker: drain, upgrade node, kubelet, uncordon', () => {
    const st = newSim(up)
    expect(ssh(st, 'cp', 'kubeadm upgrade plan')[0].out).toMatch(/up-to-date/)
    ssh(st, 'cp', 'apt-mark unhold kubeadm kubelet kubectl', 'apt-get install -y kubeadm=1.30.0-1.1')
    const plan = ssh(st, 'cp', 'kubeadm upgrade plan')[0].out; expect(plan).toMatch(/kubeadm upgrade apply v1.30.0/); expect(plan).toMatch(/kubelet\s+cp\s+v1.29.6\s+v1.30.0/)
    expect(ssh(st, 'cp', 'kubeadm upgrade apply v1.31.0')[0].out).toMatch(/higher than the kubeadm version|at least one minor/)
    expect(ssh(st, 'cp', 'kubeadm upgrade apply v1.30.0')[0].out).toMatch(/SUCCESS! Your cluster was upgraded to "v1.30.0"/)
    expect(run(st, 'kubectl version').out).toMatch(/Server Version: v1.30.0/)
    expect(run(st, 'kubectl get nodes').out).toMatch(/cp\s+Ready\s+control-plane\s+2d\s+v1.29.6/)   // kubelet-Version, nicht Control Plane
    run(st, 'kubectl drain cp --ignore-daemonsets')
    ssh(st, 'cp', 'apt-get install -y kubelet=1.30.0-1.1 kubectl=1.30.0-1.1', 'systemctl daemon-reload', 'systemctl restart kubelet')
    run(st, 'kubectl uncordon cp'); expect(run(st, 'kubectl get nodes').out).toMatch(/cp\s+Ready\s+control-plane\s+2d\s+v1.30.0/)
    // Worker
    expect(ssh(st, 'w1', 'kubeadm upgrade node')[0].out).toMatch(/older than the cluster version/)
    run(st, 'kubectl drain w1 --ignore-daemonsets')
    const w = ssh(st, 'w1', 'apt-mark unhold kubeadm kubelet', 'apt-get install -y kubeadm=1.30.0-1.1', 'kubeadm upgrade node config --kubelet-version v1.30.0', 'kubeadm upgrade node', 'apt-get install -y kubelet=1.30.0-1.1', 'systemctl restart kubelet')
    expect(w[2].out).toMatch(/unknown command "config"/); expect(w[3].out).toMatch(/successfully updated/)
    run(st, 'kubectl uncordon w1')
    for (const n of ['cp', 'w1']) expect(checkGoal(st, { t: 'node', name: n, ver: 'v1.30.0', unschedulable: false })).toBe(true)
    expect(checkGoal(st, { t: 'api', ver: 'v1.30.0' })).toBe(true)
  })
  it('keine Minor-Version überspringen: 1.29 → 1.31 abgelehnt', () => {
    const st = newSim({ ...up, ops: { ...up.ops, avail: ['1.29.6', '1.31.0'] } })
    ssh(st, 'cp', 'apt-mark unhold kubeadm', 'apt-get install -y kubeadm=1.31.0-1.1')
    expect(ssh(st, 'cp', 'kubeadm upgrade apply v1.31.0')[0].out).toMatch(/at least one minor release higher/)
    expect(st.ops.api).toBe('v1.29.6')
  })
  it('kubelet-Version im get nodes bleibt alt bis zum Neustart des kubelet', () => {
    const st = newSim(up); ssh(st, 'w1', 'apt-mark unhold kubelet', 'apt-get install -y kubelet=1.30.0-1.1')
    expect(run(st, 'kubectl get nodes').out).toMatch(/w1\s+Ready\s+<none>\s+2d\s+v1.29.6/)
    ssh(st, 'w1', 'systemctl restart kubelet'); expect(run(st, 'kubectl get nodes').out).toMatch(/w1\s+Ready\s+<none>\s+2d\s+v1.30.0/)
  })
})

describe('etcd: Snapshot und Restore', () => {
  const seed: LabSeed = { nodes: [{ name: 'cp', role: 'control-plane' }, { name: 'w1' }], ops: { etcd: true }, deployments: [{ name: 'web', image: 'nginx', replicas: 2 }], configMaps: [{ name: 'app', data: { a: '1' } }] }
  const TLS = '--endpoints=https://127.0.0.1:2379 --cacert=/etc/kubernetes/pki/etcd/ca.crt --cert=/etc/kubernetes/pki/etcd/server.crt --key=/etc/kubernetes/pki/etcd/server.key'
  const cp = (st: ReturnType<typeof newSim>, ...c: string[]) => { run(st, 'ssh cp'); const r = c.map(x => run(st, x)); run(st, 'exit'); return r }
  it('save braucht alle TLS-Optionen, status/restore sind dateibasiert', () => {
    const st = newSim(seed)
    const r = cp(st, 'etcdctl snapshot save /opt/snap.db', `etcdctl snapshot save /opt/snap.db --endpoints=https://127.0.0.1:2379 --cacert=/etc/etcd/ca.crt --cert=/etc/kubernetes/pki/etcd/server.crt --key=/etc/kubernetes/pki/etcd/server.key`, `etcdctl snapshot save /opt/snap.db ${TLS}`, 'etcdctl snapshot status /opt/snap.db')
    expect(r[0].out).toMatch(/--cacert, --cert und --key|context deadline exceeded/); expect(r[0].err).toBe(true)
    expect(r[1].out).toMatch(/open \/etc\/etcd\/ca.crt: no such file/)
    expect(r[2].out).toMatch(/Snapshot saved at \/opt\/snap.db/); expect(checkGoal(st, { t: 'file', path: '/opt/snap.db' })).toBe(true)
    expect(r[3].out).toMatch(/Deprecated: Use `etcdutl snapshot status`/); expect(r[3].out).toMatch(/[0-9a-f]{8}, \d+, \d+,/)
    expect(cp(st, 'etcdutl snapshot status /opt/snap.db')[0].out).not.toMatch(/Deprecated/)
  })
  it('etcdctl get --prefix --keys-only listet Registry-Schlüssel (Zertifikate nötig)', () => {
    const st = newSim(seed)
    expect(cp(st, 'etcdctl get /registry/deployments --prefix --keys-only')[0].err).toBe(true)
    expect(cp(st, `etcdctl get /registry/deployments --prefix --keys-only ${TLS}`)[0].out).toBe('/registry/deployments/default/web')
    expect(cp(st, `etcdctl member list ${TLS}`)[0].out).toMatch(/started, cp/)
  })
  it('Restore: neuer Datenpfad, Manifest ändern → Zustand wie zur Sicherung (gelöschte Objekte kehren zurück)', () => {
    const st = newSim(seed)
    cp(st, `etcdctl snapshot save /opt/snap.db ${TLS}`)
    run(st, 'kubectl delete deployment web'); run(st, 'kubectl delete configmap app'); expect(st.deploys.length).toBe(0)
    const rs = cp(st, 'etcdctl snapshot restore /opt/snap.db --data-dir /var/lib/etcd', 'etcdutl snapshot restore /opt/snap.db --data-dir /var/lib/etcd-from-backup')
    expect(rs[0].out).toMatch(/data-dir "\/var\/lib\/etcd" exists/); expect(rs[1].out).toMatch(/restored snapshot/)
    expect(st.deploys.length).toBe(0)                                  // noch nicht aktiv: das Manifest zeigt weiter auf /var/lib/etcd
    cp(st, "sed -i 's#path: /var/lib/etcd#path: /var/lib/etcd-from-backup#' /etc/kubernetes/manifests/etcd.yaml")
    run(st, 'sleep 20')
    expect(st.deploys.map(d => d.name)).toEqual(['web']); expect(st.cms.map(c => c.name)).toEqual(['app'])
    expect(checkGoal(st, { t: 'etcd', active: '/var/lib/etcd-from-backup' })).toBe(true)
    expect(st.pods.filter(p => p.labels.app === 'web' || p.name.startsWith('web-')).length).toBe(2)
  })
  it('Tippfehler im hostPath: etcd startet leer – der Cluster wirkt wie gelöscht; Pfad zurück stellt alles wieder her', () => {
    const st = newSim(seed)
    cp(st, "sed -i 's#path: /var/lib/etcd#path: /var/lib/etcd-typo#' /etc/kubernetes/manifests/etcd.yaml"); run(st, 'sleep 20')
    expect(st.deploys.length).toBe(0)
    cp(st, "sed -i 's#etcd-typo#etcd#' /etc/kubernetes/manifests/etcd.yaml"); run(st, 'sleep 20')
    expect(st.deploys.map(d => d.name)).toEqual(['web'])
  })
  it('sed über ALLE Vorkommen (auch --data-dir/mountPath) ist konsistent und funktioniert; nur --data-dir zu ändern führt zu leerem etcd', () => {
    const st = newSim(seed); cp(st, `etcdctl snapshot save /opt/s.db ${TLS}`, 'etcdutl snapshot restore /opt/s.db --data-dir /var/lib/etcd-new')
    run(st, 'kubectl delete deployment web')
    cp(st, "sed -i 's#--data-dir=/var/lib/etcd#--data-dir=/var/lib/etcd-new#' /etc/kubernetes/manifests/etcd.yaml"); run(st, 'sleep 20')
    expect(st.deploys.length).toBe(0); expect(st.ops.etcd.active).toMatch(/container-lokal/)
  })
})

describe('Backup per API-Server', () => {
  it('kubectl get all -A -o yaml > Datei: enthält Deployments/Services, aber keine ConfigMaps/Secrets', () => {
    const st = newSim({ ...seed3, configMaps: [{ name: 'cfg', data: { a: '1' } }], services: [{ name: 's', port: 80, selector: { app: 'blue' } }] })
    expect(run(st, 'kubectl get all --all-namespaces -o yaml > backup.yaml').out).toBe('')
    expect(checkGoal(st, { t: 'file', path: 'backup.yaml', re: 'kind: Deployment' })).toBe(true)
    expect(checkGoal(st, { t: 'file', path: 'backup.yaml', re: 'kind: ConfigMap' })).toBe(false)
    run(st, 'kubectl get all,cm -A -o yaml > b2.yaml')
    expect(st.files['b2.yaml']).toBeUndefined()   // „all,cm“ ist kein gültiger Ressourcenname → eigener Fehlerpfad, keine halbe Datei
  })
})

describe('Version-Skew', () => {
  it('Bereiche gemäß Richtlinie', async () => {
    const { skewOk, skewRange } = await import('./ops')
    expect(skewRange('kubelet', 30)).toEqual([27, 30]); expect(skewRange('kubectl', 30)).toEqual([29, 31]); expect(skewRange('kube-scheduler', 30)).toEqual([29, 30])
    expect(skewOk('kubelet', 30, 31)).toBe(false); expect(skewOk('kube-proxy', 30, 26)).toBe(false); expect(skewOk('kubectl', 30, 32)).toBe(false); expect(skewOk('kube-controller-manager', 30, 29)).toBe(true)
  })
})
