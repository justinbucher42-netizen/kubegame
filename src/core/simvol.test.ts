import { describe, it, expect } from 'vitest'
import { newSim, run, checkGoal } from './kubesim'
import type { LabSeed } from './types'

const NODES = [{ name: 'controlplane', role: 'control-plane' as const }, { name: 'node01' }, { name: 'node02' }]
const sim = (seed: LabSeed = {}) => newSim({ nodes: NODES, ...seed })
type S = ReturnType<typeof sim>
const out = (st: S, c: string) => run(st, c).out
const file = (st: S, name: string, text: string) => { st.files[name] = { text, kind: /^kind: Pod$/m.test(text) ? 'Pod' : /^kind: Deployment$/m.test(text) ? 'Deployment' : 'Object' } }
const PV = (name: string, size = '1Gi', extra = '', modes = 'ReadWriteOnce') => `apiVersion: v1\nkind: PersistentVolume\nmetadata:\n  name: ${name}\nspec:\n  accessModes:\n  - ${modes}\n  capacity:\n    storage: ${size}\n${extra}  hostPath:\n    path: /tmp/${name}\n`
const PVC = (name: string, size = '500Mi', extra = '', ns = '') => `apiVersion: v1\nkind: PersistentVolumeClaim\nmetadata:\n  name: ${name}\n${ns ? `  namespace: ${ns}\n` : ''}spec:\n  accessModes:\n  - ReadWriteOnce\n${extra}  resources:\n    requests:\n      storage: ${size}\n`
const POD = (name: string, vols: string, mounts = '    - name: d\n      mountPath: /opt\n', extra = '') => `apiVersion: v1\nkind: Pod\nmetadata:\n  name: ${name}\nspec:\n${extra}  containers:\n  - name: c\n    image: alpine\n    command: ["sleep", "3600"]\n    volumeMounts:\n${mounts}  volumes:\n${vols}`
const claimVol = (c: string) => `  - name: d\n    persistentVolumeClaim:\n      claimName: ${c}\n`

describe('Docker: Layer, Volumes, Bind-Mounts', () => {
  it('Container-Schicht geht mit dem Container verloren, Volume bleibt', () => {
    const st = sim()
    expect(out(st, 'docker volume create data_volume')).toBe('data_volume')
    run(st, 'docker run -d --name db1 -v data_volume:/var/lib/mysql mysql')
    run(st, 'docker exec db1 sh -c "echo hallo > /var/lib/mysql/db.txt"'); run(st, 'docker exec db1 sh -c "echo temp > /tmp/temp.txt"')
    expect(out(st, 'docker exec db1 cat /var/lib/mysql/db.txt')).toBe('hallo'); expect(out(st, 'docker exec db1 cat /tmp/temp.txt')).toBe('temp')
    run(st, 'docker rm -f db1'); run(st, 'docker run -d --name db2 -v data_volume:/var/lib/mysql mysql')
    expect(out(st, 'docker exec db2 cat /var/lib/mysql/db.txt')).toBe('hallo')
    expect(run(st, 'docker exec db2 cat /tmp/temp.txt').err).toBe(true)
    expect(checkGoal(st, { t: 'vfile', store: 'volume:data_volume', path: '/db.txt', has: 'hallo' })).toBe(true)
    expect(out(st, 'ls /var/lib/docker/volumes')).toContain('data_volume')
  })
  it('-v mit neuem Namen legt das Volume automatisch an; Bind-Mount nutzt ein Host-Verzeichnis; Fehlerfälle', () => {
    const st = sim({ vol: { nodeDirs: { workstation: ['/data/mysql'] } } })
    run(st, 'docker run -d --name a -v data_volume2:/var/lib/mysql mysql')
    expect(out(st, 'docker volume ls')).toContain('data_volume2')
    run(st, 'docker run -d --name b --mount type=bind,source=/data/mysql,target=/var/lib/mysql mysql')
    run(st, 'docker exec b sh -c "echo x > /var/lib/mysql/f"')
    expect(out(st, 'cat /data/mysql/f')).toBe('x')
    expect(run(st, 'docker run -d --mount type=bind,source=/nope,target=/x mysql').out).toMatch(/bind source path does not exist/)
    expect(run(st, 'docker volume rm data_volume2').out).toMatch(/volume is in use/)
    run(st, 'docker rm -f a'); expect(out(st, 'docker volume rm data_volume2')).toBe('data_volume2')
    expect(run(st, 'docker run -d -v rel:path mysql').err).toBe(true)
  })
  it('Volume-Treiber-Plugin muss installiert sein', () => {
    const st = sim()
    expect(run(st, 'docker volume create -d rexray/ebs ebs-vol').out).toMatch(/plugin "rexray\/ebs" not found/)
    run(st, 'docker plugin install rexray/ebs'); expect(out(st, 'docker volume create -d rexray/ebs ebs-vol')).toBe('ebs-vol')
    expect(out(st, 'docker run -d --name m --volume-driver rexray/ebs --mount src=ebs-vol,target=/var/lib/mysql mysql')).toMatch(/[0-9a-f]{64}$/)
  })
})

describe('Pod-Volumes: emptyDir, hostPath', () => {
  it('Container-Schicht verschwindet beim Löschen des Pods, hostPath bleibt auf dem Node', () => {
    const st = sim({ vol: { nodeDirs: { node01: ['/data'], node02: ['/data'] } } })
    file(st, 'p.yaml', POD('gen', '  - name: d\n    hostPath:\n      path: /data\n      type: Directory\n', '    - name: d\n      mountPath: /opt\n', '  nodeName: node01\n'))
    run(st, 'kubectl create -f p.yaml'); run(st, 'sleep 5')
    run(st, 'kubectl exec gen -- sh -c "echo 42 > /opt/number.out"'); run(st, 'kubectl exec gen -- sh -c "echo tmp > /tmp/t"')
    expect(out(st, 'kubectl exec gen -- cat /opt/number.out')).toBe('42')
    run(st, 'kubectl delete pod gen'); run(st, 'sleep 5')
    run(st, 'ssh node01'); expect(out(st, 'cat /data/number.out')).toBe('42'); run(st, 'exit')
    run(st, 'ssh node02'); expect(run(st, 'ls /data').out).toBe(''); run(st, 'exit')   // anderer Node: eigenes /data
    expect(checkGoal(st, { t: 'vfile', store: 'node:node01', path: '/data/number.out', has: '42' })).toBe(true)
    file(st, 'p.yaml', POD('gen', '  - name: d\n    hostPath:\n      path: /data\n', '    - name: d\n      mountPath: /opt\n', '  nodeName: node01\n')); run(st, 'kubectl create -f p.yaml'); run(st, 'sleep 5')
    expect(out(st, 'kubectl exec gen -- cat /opt/number.out')).toBe('42'); expect(run(st, 'kubectl exec gen -- cat /tmp/t').err).toBe(true)
  })
  it('hostPath type Directory ohne vorhandenes Verzeichnis: ContainerCreating mit FailedMount; DirectoryOrCreate legt es an', () => {
    const st = sim()
    file(st, 'p.yaml', POD('gen', '  - name: d\n    hostPath:\n      path: /data\n      type: Directory\n', undefined, '  nodeName: node01\n')); run(st, 'kubectl create -f p.yaml'); run(st, 'sleep 5')
    expect(out(st, 'kubectl get pod gen')).toMatch(/ContainerCreating/); expect(out(st, 'kubectl describe pod gen')).toMatch(/hostPath type check failed: \/data is not a directory/)
    run(st, 'kubectl delete pod gen')
    file(st, 'p.yaml', POD('gen', '  - name: d\n    hostPath:\n      path: /data\n      type: DirectoryOrCreate\n', undefined, '  nodeName: node01\n')); run(st, 'kubectl create -f p.yaml'); run(st, 'sleep 5')
    expect(out(st, 'kubectl get pod gen')).toMatch(/Running/)
  })
  it('emptyDir überlebt einen Container-Neustart, die Container-Schicht nicht; Pod löschen räumt auf', () => {
    const st = sim()
    file(st, 'p.yaml', POD('e', '  - name: d\n    emptyDir: {}\n')); run(st, 'kubectl create -f p.yaml'); run(st, 'sleep 5')
    run(st, 'kubectl exec e -- sh -c "echo a > /opt/f"'); run(st, 'kubectl exec e -- sh -c "echo b > /tmp/g"')
    expect(run(st, 'kubectl exec e -- kill 1').err).toBe(true)
    expect(out(st, 'kubectl exec e -- cat /opt/f')).toBe('a'); expect(run(st, 'kubectl exec e -- cat /tmp/g').err).toBe(true)
    expect(out(st, 'kubectl get pod e')).toMatch(/\s1\s/)
    run(st, 'kubectl delete pod e'); run(st, 'kubectl create -f p.yaml'); run(st, 'sleep 5')
    expect(run(st, 'kubectl exec e -- cat /opt/f').err).toBe(true)
  })
  it('Pod-Validierung: unbekanntes Volume, fehlender Typ, doppelter Name', () => {
    const st = sim()
    file(st, 'a.yaml', POD('x', '  - name: other\n    emptyDir: {}\n')); expect(run(st, 'kubectl create -f a.yaml').out).toMatch(/volumeMounts\[0\]\.name: Not found: "d"/)
    file(st, 'b.yaml', POD('x', '  - name: d\n')); expect(run(st, 'kubectl create -f b.yaml').out).toMatch(/Required value: must specify a volume type/)
    file(st, 'c.yaml', POD('x', '  - name: d\n    emptyDir: {}\n  - name: d\n    emptyDir: {}\n')); expect(run(st, 'kubectl create -f c.yaml').out).toMatch(/Duplicate value/)
  })
})

describe('PersistentVolume & Claim', () => {
  it('PV-Validierung: Pflichtfelder, accessMode, Mengenformat, mehrere Quellen', () => {
    const st = sim()
    file(st, 'a.yaml', 'apiVersion: v1\nkind: PersistentVolume\nmetadata:\n  name: a\nspec:\n  accessModes:\n  - ReadWriteOnse\n  capacity:\n    storage: 1Gi\n  hostPath:\n    path: /tmp/a\n')
    expect(run(st, 'kubectl create -f a.yaml').out).toMatch(/Unsupported value: "ReadWriteOnse"/)
    file(st, 'b.yaml', PV('b', '1 GB')); expect(run(st, 'kubectl create -f b.yaml').out).toMatch(/quantities must match/)
    file(st, 'c.yaml', 'apiVersion: v1\nkind: PersistentVolume\nmetadata:\n  name: c\nspec:\n  accessModes:\n  - ReadWriteOnce\n  capacity:\n    storage: 1Gi\n')
    expect(run(st, 'kubectl create -f c.yaml').out).toMatch(/must specify a volume type/)
    file(st, 'd.yaml', PV('d')); expect(run(st, 'kubectl create -f d.yaml').out).toBe('persistentvolume/d created')
    expect(out(st, 'kubectl get pv')).toMatch(/d\s+1Gi\s+RWO\s+Retain\s+Available/)
  })
  it('PVC bindet an kleinstes passendes PV; Rest bleibt ungenutzt; zu große/ falscher Modus bleibt Pending, bis ein PV erscheint', () => {
    const st = sim()
    for (const [n, sz] of [['big', '5Gi'], ['mid', '1Gi'], ['small', '100Mi']]) { file(st, `${n}.yaml`, PV(n, sz)); run(st, `kubectl create -f ${n}.yaml`) }
    file(st, 'c.yaml', PVC('c1', '500Mi')); run(st, 'kubectl create -f c.yaml')
    expect(out(st, 'kubectl get pvc')).toMatch(/c1\s+Bound\s+mid\s+1Gi\s+RWO/)
    file(st, 'c2.yaml', PVC('c2', '10Gi')); run(st, 'kubectl create -f c2.yaml')
    expect(out(st, 'kubectl get pvc c2')).toMatch(/Pending/); expect(out(st, 'kubectl describe pvc c2')).toMatch(/no persistent volumes available for this claim and no storage class is set/)
    file(st, 'huge.yaml', PV('huge', '20Gi')); run(st, 'kubectl create -f huge.yaml')
    expect(out(st, 'kubectl get pvc c2')).toMatch(/Bound\s+huge/)
    expect(checkGoal(st, { t: 'pvc', name: 'c1', phase: 'Bound', vol: 'mid' })).toBe(true)
    expect(checkGoal(st, { t: 'pv', name: 'big', phase: 'Available' })).toBe(true)
  })
  it('Selektor und volumeName wählen ein bestimmtes PV; accessModes müssen enthalten sein', () => {
    const st = sim()
    file(st, 'a.yaml', 'apiVersion: v1\nkind: PersistentVolume\nmetadata:\n  name: a\n  labels:\n    tier: fast\nspec:\n  accessModes:\n  - ReadWriteOnce\n  capacity:\n    storage: 2Gi\n  hostPath:\n    path: /tmp/a\n')
    file(st, 'b.yaml', PV('b', '1Gi', '', 'ReadWriteMany'))
    run(st, 'kubectl create -f a.yaml'); run(st, 'kubectl create -f b.yaml')
    file(st, 'c.yaml', PVC('c', '500Mi', '  selector:\n    matchLabels:\n      tier: fast\n')); run(st, 'kubectl create -f c.yaml')
    expect(out(st, 'kubectl get pvc c')).toMatch(/Bound\s+a/)
    file(st, 'd.yaml', PVC('d', '500Mi').replace('ReadWriteOnce', 'ReadWriteMany')); run(st, 'kubectl create -f d.yaml')
    expect(out(st, 'kubectl get pvc d')).toMatch(/Bound\s+b\s+1Gi\s+RWX/)
  })
  it('Pod mit PVC: Daten überleben Pod-Löschung; Pod mit fehlendem/ungebundenem PVC bleibt Pending', () => {
    const st = sim()
    file(st, 'p.yaml', POD('app', claimVol('c'))); run(st, 'kubectl create -f p.yaml')
    expect(out(st, 'kubectl get pod app')).toMatch(/Pending/); expect(out(st, 'kubectl describe pod app')).toMatch(/persistentvolumeclaim "c" not found/)
    file(st, 'c.yaml', PVC('c')); run(st, 'kubectl create -f c.yaml'); run(st, 'sleep 10')
    expect(out(st, 'kubectl describe pod app')).toMatch(/unbound immediate PersistentVolumeClaims/)
    file(st, 'pv.yaml', PV('pv1')); run(st, 'kubectl create -f pv.yaml'); run(st, 'sleep 10')
    expect(out(st, 'kubectl get pod app')).toMatch(/Running/)
    run(st, 'kubectl exec app -- sh -c "echo wichtig > /opt/data.txt"')
    run(st, 'kubectl delete pod app'); run(st, 'kubectl create -f p.yaml'); run(st, 'sleep 10')
    expect(out(st, 'kubectl exec app -- cat /opt/data.txt')).toBe('wichtig')
    expect(out(st, 'kubectl describe pod app')).toMatch(/ClaimName:\s+c/)
  })
  it('PVC löschen: Retain → Released (Daten bleiben, claimRef auf null macht frei); Delete auf hostPath außerhalb /tmp → Failed; Pod blockiert das Löschen', () => {
    const st = sim()
    file(st, 'pv.yaml', PV('keep')); file(st, 'c.yaml', PVC('c')); file(st, 'p.yaml', POD('app', claimVol('c')))
    run(st, 'kubectl create -f pv.yaml'); run(st, 'kubectl create -f c.yaml'); run(st, 'kubectl create -f p.yaml'); run(st, 'sleep 10')
    run(st, 'kubectl exec app -- sh -c "echo d > /opt/x"')
    expect(out(st, 'kubectl delete pvc c')).toMatch(/pvc-protection/); expect(out(st, 'kubectl get pvc c')).toMatch(/Terminating/)
    run(st, 'kubectl delete pod app'); run(st, 'sleep 5')
    expect(run(st, 'kubectl get pvc c').err).toBe(true)
    expect(out(st, 'kubectl get pv keep')).toMatch(/Retain\s+Released\s+default\/c/)
    file(st, 'c2.yaml', PVC('c2')); run(st, 'kubectl create -f c2.yaml'); expect(out(st, 'kubectl get pvc c2')).toMatch(/Pending/)
    run(st, `kubectl patch pv keep -p '{"spec":{"claimRef":null}}'`); expect(out(st, 'kubectl get pvc c2')).toMatch(/Bound\s+keep/)
    expect(checkGoal(st, { t: 'vfile', store: 'pv:keep', path: '/x', has: 'd' })).toBe(true)   // Daten blieben erhalten
    const st2 = sim(); file(st2, 'pv.yaml', PV('del').replace('storage: 1Gi', 'storage: 1Gi').replace('  hostPath:\n    path: /tmp/del', '  persistentVolumeReclaimPolicy: Delete\n  hostPath:\n    path: /data/del')); file(st2, 'c.yaml', PVC('c'))
    run(st2, 'kubectl create -f pv.yaml'); run(st2, 'kubectl create -f c.yaml'); run(st2, 'kubectl delete pvc c')
    expect(out(st2, 'kubectl get pv del')).toMatch(/Failed/); expect(out(st2, 'kubectl describe pv del')).toMatch(/host_path deleter only supports \/tmp/)
  })
  it('PVC-Update: Größe nur bei dynamischem PV mit allowVolumeExpansion', () => {
    const st = sim(); file(st, 'pv.yaml', PV('p')); file(st, 'c.yaml', PVC('c')); run(st, 'kubectl create -f pv.yaml'); run(st, 'kubectl create -f c.yaml')
    expect(run(st, `kubectl patch pvc c -p '{"spec":{"resources":{"requests":{"storage":"2Gi"}}}}'`).out).toMatch(/only dynamically provisioned pvc can be resized/)
  })
})

describe('StorageClass & dynamische Bereitstellung', () => {
  const SC = (name: string, extra = '', prov = 'rancher.io/local-path', ann = '') => `apiVersion: storage.k8s.io/v1\nkind: StorageClass\nmetadata:\n  name: ${name}\n${ann}provisioner: ${prov}\n${extra}`
  it('PVC mit storageClassName erzeugt PV automatisch (Immediate); Standard-Klasse wird eingesetzt; "" schaltet sie ab', () => {
    const st = sim()
    file(st, 'sc.yaml', SC('std', 'reclaimPolicy: Delete\nallowVolumeExpansion: true\n', 'rancher.io/local-path', '  annotations:\n    storageclass.kubernetes.io/is-default-class: "true"\n')); expect(run(st, 'kubectl apply -f sc.yaml').out).toBe('storageclass.storage.k8s.io/std created')
    expect(out(st, 'kubectl get sc')).toMatch(/std \(default\)\s+rancher\.io\/local-path\s+Delete\s+Immediate\s+true/)
    file(st, 'c.yaml', PVC('c')); run(st, 'kubectl create -f c.yaml')
    expect(out(st, 'kubectl get pvc c')).toMatch(/Bound\s+pvc-\S+\s+500Mi\s+RWO\s+std/)
    file(st, 'c0.yaml', PVC('c0', '1Gi', '  storageClassName: ""\n')); run(st, 'kubectl create -f c0.yaml'); expect(out(st, 'kubectl get pvc c0')).toMatch(/Pending/)
    // Größe ändern
    expect(run(st, `kubectl patch pvc c -p '{"spec":{"resources":{"requests":{"storage":"2Gi"}}}}'`).out).toBe('persistentvolumeclaim/c patched')
    expect(out(st, 'kubectl get pvc c')).toMatch(/2Gi/)
    expect(run(st, `kubectl patch pvc c -p '{"spec":{"resources":{"requests":{"storage":"1Gi"}}}}'`).out).toMatch(/can not be less than/)
    // Löschen: reclaim Delete entfernt das PV
    run(st, 'kubectl delete pvc c'); expect(out(st, 'kubectl get pv')).not.toMatch(/pvc-/)
  })
  it('WaitForFirstConsumer: PVC bleibt Pending bis ein Pod es nutzt; PV landet auf dem Node des Pods', () => {
    const st = sim()
    file(st, 'sc.yaml', SC('wffc', 'volumeBindingMode: WaitForFirstConsumer\n')); run(st, 'kubectl create -f sc.yaml')
    file(st, 'c.yaml', PVC('c', '1Gi', '  storageClassName: wffc\n')); run(st, 'kubectl create -f c.yaml'); run(st, 'sleep 10')
    expect(out(st, 'kubectl get pvc c')).toMatch(/Pending/); expect(out(st, 'kubectl describe pvc c')).toMatch(/waiting for first consumer/)
    file(st, 'p.yaml', POD('app', claimVol('c'))); run(st, 'kubectl create -f p.yaml'); run(st, 'sleep 10')
    expect(out(st, 'kubectl get pvc c')).toMatch(/Bound/); expect(out(st, 'kubectl get pod app')).toMatch(/Running/)
    const node = /node0\d/.exec(out(st, 'kubectl get pod app -o wide'))?.[0]
    expect(out(st, 'kubectl describe pv ' + /pvc-\S+/.exec(out(st, 'kubectl get pvc c'))![0])).toContain(`kubernetes.io/hostname in [${node}]`)
  })
  it('Provisioner ohne Treiber (z. B. AWS in der Laborumgebung): PVC bleibt Pending mit Hinweis; unbekannte Klasse; Updates unveränderlich', () => {
    const st = sim()
    file(st, 'sc.yaml', SC('ebs', 'parameters:\n  type: gp2\n', 'kubernetes.io/aws-ebs')); run(st, 'kubectl create -f sc.yaml')
    file(st, 'c.yaml', PVC('c', '1Gi', '  storageClassName: ebs\n')); run(st, 'kubectl create -f c.yaml')
    expect(out(st, 'kubectl get pvc c')).toMatch(/Pending/); expect(out(st, 'kubectl describe pvc c')).toMatch(/external provisioner 'kubernetes\.io\/aws-ebs'/)
    file(st, 'c2.yaml', PVC('c2', '1Gi', '  storageClassName: nope\n')); run(st, 'kubectl create -f c2.yaml'); expect(out(st, 'kubectl describe pvc c2')).toMatch(/storageclass\.storage\.k8s\.io "nope" not found/)
    file(st, 'sc2.yaml', SC('ebs', 'parameters:\n  type: io1\n', 'kubernetes.io/aws-ebs')); expect(run(st, 'kubectl apply -f sc2.yaml').out).toMatch(/updates to parameters, provisioner, reclaimPolicy and volumeBindingMode are forbidden/)
    file(st, 'sc3.yaml', SC('bad', 'reclaimPolicy: Recycle\n')); expect(run(st, 'kubectl create -f sc3.yaml').out).toMatch(/Unsupported value: "Recycle"/)
    const st2 = sim({ vol: { provisioners: ['ebs.csi.aws.com'] } }); file(st2, 'sc.yaml', SC('ebs', '', 'ebs.csi.aws.com')); run(st2, 'kubectl create -f sc.yaml'); file(st2, 'c.yaml', PVC('c', '1Gi', '  storageClassName: ebs\n')); run(st2, 'kubectl create -f c.yaml')
    expect(out(st2, 'kubectl get pvc c')).toMatch(/Bound/)
  })
  it('RWO-Volume eines CSI-Treibers lässt sich nicht auf zwei Nodes zugleich einhängen (Multi-Attach)', () => {
    const st = sim({ vol: { provisioners: ['ebs.csi.aws.com'] } })
    file(st, 'sc.yaml', SC('ebs', '', 'ebs.csi.aws.com')); run(st, 'kubectl create -f sc.yaml'); file(st, 'c.yaml', PVC('c', '1Gi', '  storageClassName: ebs\n')); run(st, 'kubectl create -f c.yaml')
    file(st, 'p1.yaml', POD('p1', claimVol('c'), undefined, '  nodeName: node01\n')); file(st, 'p2.yaml', POD('p2', claimVol('c'), undefined, '  nodeName: node02\n'))
    run(st, 'kubectl create -f p1.yaml'); run(st, 'sleep 5'); run(st, 'kubectl create -f p2.yaml'); run(st, 'sleep 5')
    expect(out(st, 'kubectl get pod p1')).toMatch(/Running/); expect(out(st, 'kubectl get pod p2')).toMatch(/ContainerCreating/); expect(out(st, 'kubectl describe pod p2')).toMatch(/Multi-Attach error/)
    run(st, 'kubectl delete pod p1'); run(st, 'sleep 10'); expect(out(st, 'kubectl get pod p2')).toMatch(/Running/)
  })
})
