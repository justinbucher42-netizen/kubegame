import { describe, it, expect } from 'vitest'
import { newSim, run, checkGoal } from './kubesim'
import { b64enc, b64dec, b64err, argvOf, expandK8s, DEFAULT_IMAGES } from './config'

const out = (st: ReturnType<typeof newSim>, c: string) => run(st, c).out
const file = (text: string, kind: 'Pod' | 'Object' | 'Deployment' = 'Object') => ({ text, kind })
const pod = (name: string, body: string, image = 'busybox') => `apiVersion: v1\nkind: Pod\nmetadata:\n  name: ${name}\nspec:\n${body}\n  containers:\n  - name: c\n    image: ${image}\n`

describe('base64', () => {
  it('kodiert/dekodiert, erkennt ungültige Daten wie Go', () => {
    expect(b64enc('p@ssw0rd')).toBe('cEBzc3cwcmQ='); expect(b64dec('cEBzc3cwcmQ=')).toBe('p@ssw0rd')
    expect(b64err('mysql')).toBe(4); expect(b64err('p@ssw0rd')).toBe(1); expect(b64err('root')).toBeNull(); expect(b64err('bXlzcWw=')).toBeNull()
  })
  it('echo mit/ohne -n und Pipe', () => {
    const st = newSim()
    expect(out(st, "echo -n 'mysql' | base64")).toBe('bXlzcWw=')
    expect(out(st, "echo 'mysql' | base64")).toBe('bXlzcWwK')
    expect(out(st, "echo -n 'bXlzcWw=' | base64 --decode")).toBe('mysql')
  })
})

describe('ConfigMap', () => {
  it('imperativ anlegen, anzeigen, describe, yaml', () => {
    const st = newSim()
    expect(out(st, 'kubectl create configmap app-config --from-literal=APP_COLOR=blue --from-literal=APP_MODE=prod')).toBe('configmap/app-config created')
    expect(out(st, 'kubectl get cm')).toMatch(/app-config\s+2\s/); expect(out(st, 'kubectl get cm')).toContain('kube-root-ca.crt')
    expect(out(st, 'kubectl describe cm app-config')).toContain('APP_COLOR:\n----\nblue')
    expect(out(st, 'kubectl get configmap app-config -o yaml')).toMatch(/data:\n {2}APP_COLOR: blue\n {2}APP_MODE: prod\nkind: ConfigMap/)
    expect(out(st, 'kubectl create configmap app-config --from-literal=A=b')).toContain('AlreadyExists')
  })
  it('Quellfehler: doppelter Name im Befehl wird abgelehnt', () => {
    const st = newSim()
    expect(run(st, 'kubectl create configmap appconfig --from-literal=APP_COLOR=blue appconfig --from-literal=APP_MODE=prod').out).toBe('error: exactly one NAME is required, got 2')
  })
  it('dry-run liefert YAML ohne Anlegen', () => {
    const st = newSim()
    expect(out(st, 'kubectl create configmap x --from-literal=a=b --dry-run=client -o yaml')).toContain('creationTimestamp: null')
    expect(out(st, 'kubectl get cm x')).toContain('NotFound')
  })
  it('Zahlen und Wahrheitswerte in data müssen Strings sein', () => {
    const st = newSim({ files: { 'bad.yaml': file('apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: db\ndata:\n  port: 3306\n'), 'ok.yaml': file('apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: db\ndata:\n  port: "3306"\n') } })
    expect(run(st, 'kubectl apply -f bad.yaml').out).toContain('cannot unmarshal number into Go struct field ConfigMap.data of type string')
    expect(out(st, 'kubectl apply -f ok.yaml')).toBe('configmap/db created'); expect(out(st, 'kubectl apply -f ok.yaml')).toBe('configmap/db unchanged')
  })
  it('--from-file speichert unter dem Dateinamen', () => {
    const st = newSim({ files: { 'app_config.properties': file('APP_COLOR=blue\nAPP_MODE=prod') } })
    out(st, 'kubectl create configmap c --from-file=app_config.properties'); expect(out(st, 'kubectl describe cm c')).toContain('app_config.properties:\n----\nAPP_COLOR=blue')
    out(st, 'kubectl create configmap e --from-env-file=app_config.properties'); expect(out(st, 'kubectl get cm e -o jsonpath={.data.APP_MODE}')).toBe('prod')
  })
})

describe('Secret', () => {
  it('base64 im YAML, describe verbirgt Werte, Pipe-Dekodierung', () => {
    const st = newSim()
    out(st, 'kubectl create secret generic app-secret --from-literal=DB_Password=p@ssw0rd')
    expect(out(st, 'kubectl get secret app-secret -o yaml')).toContain('DB_Password: cEBzc3cwcmQ=')
    expect(out(st, 'kubectl describe secret app-secret')).toMatch(/DB_Password:\s+8 bytes/)
    expect(out(st, 'kubectl describe secret app-secret')).not.toContain('p@ssw0rd')
    expect(out(st, "kubectl get secret app-secret -o jsonpath='{.data.DB_Password}' | base64 --decode")).toBe('p@ssw0rd')
    expect(out(st, 'kubectl get secrets')).toMatch(/app-secret\s+Opaque\s+1/)
  })
  it('keine automatischen Service-Account-Secrets mehr', () => { expect(out(newSim(), 'kubectl get secrets')).toContain('No resources found') })
  it('YAML mit Klartext in data: ungültiges base64; "root" ist zufällig gültig; stringData geht', () => {
    const st = newSim({ files: {
      'plain.yaml': file('apiVersion: v1\nkind: Secret\nmetadata:\n  name: s\ndata:\n  DB_Password: p@ssw0rd\n'),
      'five.yaml': file('apiVersion: v1\nkind: Secret\nmetadata:\n  name: s\ndata:\n  DB_Host: mysql\n'),
      'root.yaml': file('apiVersion: v1\nkind: Secret\nmetadata:\n  name: s\ndata:\n  DB_User: root\n'),
      'sd.yaml': file('apiVersion: v1\nkind: Secret\nmetadata:\n  name: s2\nstringData:\n  DB_Password: p@ssw0rd\n') } })
    expect(run(st, 'kubectl apply -f plain.yaml').out).toContain('illegal base64 data at input byte 1')
    expect(run(st, 'kubectl apply -f five.yaml').out).toContain('illegal base64 data at input byte 4')
    expect(out(st, 'kubectl apply -f root.yaml')).toBe('secret/s created')
    expect(out(st, 'kubectl apply -f sd.yaml')).toBe('secret/s2 created')
    expect(out(st, 'kubectl get secret s2 -o jsonpath={.data.DB_Password}')).toBe('cEBzc3cwcmQ=')
  })
  it('Secret-Typ ist unveränderlich', () => {
    const st = newSim({ files: { 'a.yaml': file('apiVersion: v1\nkind: Secret\nmetadata:\n  name: s\ntype: Opaque\n'), 'b.yaml': file('apiVersion: v1\nkind: Secret\nmetadata:\n  name: s\ntype: kubernetes.io/basic-auth\n') } })
    out(st, 'kubectl apply -f a.yaml'); expect(run(st, 'kubectl apply -f b.yaml').out).toContain('field is immutable')
  })
})

describe('Pods, env und command/args', () => {
  it('Kubernetes-Regeln für command/args', () => {
    const d = DEFAULT_IMAGES['ubuntu-sleeper']
    expect(argvOf(d)).toEqual(['sleep', '5']); expect(argvOf(d, undefined, ['10'])).toEqual(['sleep', '10'])
    expect(argvOf(d, ['sleep2.0'], ['10'])).toEqual(['sleep2.0', '10']); expect(argvOf(d, ['sleep'])).toEqual(['sleep'])
    expect(expandK8s('hi $(NAME) $$(NAME) $(X)', { NAME: 'bob' })).toBe('hi bob $(NAME) $(X)')
  })
  it('Quellbeispiel ubuntu-sleeper: args ["10"], aber ohne restartPolicy startet der Container immer wieder', () => {
    const st = newSim({ files: { 'p.yaml': file(pod('s', '  restartPolicy: Never', 'ubuntu-sleeper').replace('image: ubuntu-sleeper', 'image: ubuntu-sleeper\n    args: ["10"]'), 'Pod'), 'q.yaml': file(pod('q', '', 'ubuntu-sleeper').replace('image: ubuntu-sleeper', 'image: ubuntu-sleeper\n    args: ["10"]'), 'Pod') } })
    out(st, 'kubectl apply -f p.yaml'); out(st, 'kubectl apply -f q.yaml')
    expect(out(st, 'kubectl get pod s')).toContain('Completed'); expect(out(st, 'kubectl get pod q')).toContain('CrashLoopBackOff')
    expect(out(st, 'kubectl describe pod s')).toMatch(/Args:\n\s+10/); expect(out(st, 'kubectl describe pod q')).toContain('Exit Code:    0')
  })
  it('args mit Zahl statt String wird abgelehnt', () => {
    const st = newSim({ files: { 'p.yaml': file(pod('s', '', 'ubuntu-sleeper').replace('image: ubuntu-sleeper', 'image: ubuntu-sleeper\n    args: [10]'), 'Pod') } })
    expect(run(st, 'kubectl apply -f p.yaml').out).toContain('cannot unmarshal number into Go struct field Container.spec.containers.args of type string')
  })
  it('unbekanntes Programm in command → RunContainerError', () => {
    const st = newSim({ files: { 'p.yaml': file(pod('s', '', 'ubuntu-sleeper').replace('image: ubuntu-sleeper', 'image: ubuntu-sleeper\n    command: ["sleep2.0"]\n    args: ["10"]'), 'Pod') } })
    out(st, 'kubectl apply -f p.yaml'); expect(out(st, 'kubectl get pod s')).toContain('RunContainerError'); expect(out(st, 'kubectl describe pod s')).toContain('executable file not found in $PATH')
  })
  it('env, $(VAR) in args und Logs', () => {
    const st = newSim({ files: { 'p.yaml': file(pod('e', '  restartPolicy: Never', 'busybox').replace('image: busybox', 'image: busybox\n    command: ["echo"]\n    args: ["Farbe=$(APP_COLOR)"]\n    env:\n    - name: APP_COLOR\n      value: pink'), 'Pod') } })
    out(st, 'kubectl apply -f p.yaml'); expect(out(st, 'kubectl logs e')).toBe('Farbe=pink'); expect(out(st, 'kubectl get pod e')).toContain('Completed')
  })
  it('env-Wert als Zahl wird abgelehnt', () => {
    const st = newSim({ files: { 'p.yaml': file(pod('e', '', 'busybox').replace('image: busybox', 'image: busybox\n    env:\n    - name: PORT\n      value: 3306'), 'Pod') } })
    expect(run(st, 'kubectl apply -f p.yaml').out).toContain('Go struct field EnvVar.spec.containers.env.value of type string')
  })
})

describe('Pods mit ConfigMap/Secret', () => {
  const app = (extra: string) => pod('web', '', 'simple-webapp-color').replace('image: simple-webapp-color', `image: simple-webapp-color\n${extra}`)
  it('fehlende ConfigMap → CreateContainerConfigError, nach Anlegen läuft der Pod', () => {
    const st = newSim({ files: { 'p.yaml': file(app('    envFrom:\n    - configMapRef:\n        name: app-config'), 'Pod') } })
    out(st, 'kubectl apply -f p.yaml')
    expect(out(st, 'kubectl get pod web')).toContain('CreateContainerConfigError')
    expect(out(st, 'kubectl describe pod web')).toContain('Error: configmap "app-config" not found')
    expect(run(st, 'kubectl logs web').out).toContain('waiting to start: CreateContainerConfigError')
    out(st, 'kubectl create configmap app-config --from-literal=APP_COLOR=blue --from-literal=APP_MODE=prod')
    expect(out(st, 'kubectl get pod web')).toMatch(/1\/1\s+Running/)
    expect(out(st, 'kubectl exec web -- printenv APP_COLOR')).toBe('blue'); expect(out(st, 'kubectl logs web')).toContain('APP_COLOR=blue')
    expect(checkGoal(st, { t: 'podEnv', pod: 'web', key: 'APP_MODE', value: 'prod' })).toBe(true)
  })
  it('fehlender Schlüssel in configMapKeyRef', () => {
    const st = newSim({ configMaps: [{ name: 'app-config', data: { APP_COLOR: 'blue' } }], files: { 'p.yaml': file(app('    env:\n    - name: APP_MODE\n      valueFrom:\n        configMapKeyRef:\n          name: app-config\n          key: APP_MODE'), 'Pod') } })
    out(st, 'kubectl apply -f p.yaml'); expect(out(st, 'kubectl describe pod web')).toContain("couldn't find key APP_MODE in ConfigMap default/app-config")
  })
  it('Secret als env und als Volume (entschlüsselt); describe zeigt keine Werte', () => {
    const st = newSim({ secrets: [{ name: 'app-secret', data: { DB_Password: 'p@ssw0rd' } }], files: { 'p.yaml': file(pod('web', '  volumes:\n  - name: sec\n    secret:\n      secretName: app-secret', 'busybox').replace('image: busybox', 'image: busybox\n    command: ["sleep"]\n    args: ["3600"]\n    envFrom:\n    - secretRef:\n        name: app-secret\n    volumeMounts:\n    - name: sec\n      mountPath: /etc/secret'), 'Pod') } })
    out(st, 'kubectl apply -f p.yaml')
    expect(out(st, 'kubectl exec web -- printenv DB_Password')).toBe('p@ssw0rd')
    expect(out(st, 'kubectl exec web -- cat /etc/secret/DB_Password')).toBe('p@ssw0rd'); expect(out(st, 'kubectl exec web -- ls /etc/secret')).toBe('DB_Password')
    const d = out(st, 'kubectl describe pod web'); expect(d).toContain('app-secret  Secret  Optional: false'); expect(d).not.toContain('p@ssw0rd'); expect(d).toContain('/etc/secret from sec')
  })
  it('Env bleibt nach ConfigMap-Änderung alt, Datei im Volume ändert sich', () => {
    const st = newSim({ configMaps: [{ name: 'c', data: { APP_COLOR: 'blue' } }], files: {
      'p.yaml': file(pod('web', '  volumes:\n  - name: cfg\n    configMap:\n      name: c', 'busybox').replace('image: busybox', 'image: busybox\n    command: ["sleep"]\n    args: ["3600"]\n    envFrom:\n    - configMapRef:\n        name: c\n    volumeMounts:\n    - name: cfg\n      mountPath: /etc/cfg'), 'Pod'),
      'c.yaml': file('apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: c\ndata:\n  APP_COLOR: red\n') } })
    out(st, 'kubectl apply -f p.yaml'); expect(out(st, 'kubectl exec web -- printenv APP_COLOR')).toBe('blue')
    expect(out(st, 'kubectl apply -f c.yaml')).toBe('configmap/c configured')
    expect(out(st, 'kubectl exec web -- printenv APP_COLOR')).toBe('blue')
    expect(out(st, 'kubectl exec web -- cat /etc/cfg/APP_COLOR')).toBe('red')
    out(st, 'kubectl delete pod web'); out(st, 'kubectl apply -f p.yaml'); expect(out(st, 'kubectl exec web -- printenv APP_COLOR')).toBe('red')
  })
  it('fehlendes Volume → ContainerCreating mit FailedMount; Pflicht-Variable fehlt → CrashLoopBackOff', () => {
    const st = newSim({ images: { 'mysql-client': { entrypoint: ['mysql-client'], needs: ['DB_Password'] } }, files: {
      'v.yaml': file(pod('v', '  volumes:\n  - name: cfg\n    configMap:\n      name: nope', 'busybox').replace('image: busybox', 'image: busybox\n    volumeMounts:\n    - name: cfg\n      mountPath: /etc/cfg'), 'Pod'),
      'm.yaml': file(pod('m', '', 'mysql-client'), 'Pod') } })
    out(st, 'kubectl apply -f v.yaml'); expect(out(st, 'kubectl get pod v')).toContain('ContainerCreating'); expect(out(st, 'kubectl describe pod v')).toContain('MountVolume.SetUp failed for volume "cfg" : configmap "nope" not found')
    out(st, 'kubectl apply -f m.yaml'); expect(out(st, 'kubectl get pod m')).toContain('CrashLoopBackOff'); expect(out(st, 'kubectl logs m')).toContain('required environment variable DB_Password is not set')
  })
  it('envFrom: env gewinnt, späteres envFrom gewinnt, prefix', () => {
    const st = newSim({ configMaps: [{ name: 'a', data: { K: '1', X: 'ax' } }, { name: 'b', data: { K: '2' } }], files: { 'p.yaml': file(pod('web', '', 'busybox').replace('image: busybox', 'image: busybox\n    command: ["sleep"]\n    args: ["3600"]\n    envFrom:\n    - configMapRef:\n        name: a\n    - configMapRef:\n        name: b\n      prefix: P_\n    env:\n    - name: X\n      value: explicit'), 'Pod') } })
    out(st, 'kubectl apply -f p.yaml'); expect(out(st, 'kubectl exec web -- printenv K')).toBe('1'); expect(out(st, 'kubectl exec web -- printenv P_K')).toBe('2'); expect(out(st, 'kubectl exec web -- printenv X')).toBe('explicit')
    expect(out(st, 'kubectl exec web -- env | grep P_')).toBe('P_K=2')
  })
  it('stdin-Pipe: dry-run | apply, Secrets neu schreiben', () => {
    const st = newSim()
    expect(out(st, 'kubectl create configmap x --from-literal=a=b --dry-run=client -o yaml | kubectl apply -f -')).toBe('configmap/x created')
    out(st, 'kubectl create secret generic s --from-literal=a=b'); expect(out(st, 'kubectl get secrets --all-namespaces -o json | kubectl replace -f -')).toBe('secret/s replaced')
  })
})
