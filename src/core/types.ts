// ===== Inhalts-Datenmodell (statisch, versioniert im Code) =====
export type SkillId =
  | 'architecture' | 'workloads' | 'networking' | 'storage' | 'scheduling'
  | 'security' | 'configuration' | 'troubleshooting' | 'operations'

/** Unterscheidung laut Anforderung: Grundlagen / Fortgeschritten / Produktion */
export type Level = 'basics' | 'advanced' | 'production'

export type CompId =
  | 'kubectl' | 'api' | 'etcd' | 'sched' | 'cm' | 'kubelet' | 'runtime' | 'proxy' | 'pod'

export interface Concept {
  id: string
  title: string
  skill: SkillId
  /** Kurzdefinition – wird im Codex und in der Wiederholungsplanung angezeigt */
  summary: string
}

export type TheoryBlock =
  | { t: 'text'; md: string }
  | { t: 'callout'; kind: 'why' | 'internal' | 'pitfall' | 'best' | 'source' | 'debug'; title?: string; md: string }
  | { t: 'code'; lang: 'yaml' | 'bash' | 'text'; code: string; caption?: string }
  | { t: 'diagram'; id: DiagramId; caption?: string; variant?: string }
  | { t: 'compare'; head: string[]; rows: string[][]; caption?: string }
  | { t: 'steps'; title?: string; steps: { title: string; md: string }[] }

export type DiagramId =
  | 'drain-sim' | 'skew-matrix' | 'upgrade-flow' | 'etcd-backup'
  | 'auth-pipeline' | 'pki-chain' | 'tls-matrix' | 'cert-health' | 'csr-flow' | 'kubeconfig-map' | 'api-groups' | 'rbac-scope' | 'authz-modes' | 'sa-tokens' | 'docker-layers' | 'vol-persist' | 'pvc-bind' | 'sc-dynamic' | 'net-route' | 'cni-node' | 'svc-rules' | 'k8s-dns' | 'ingress-route' | 'cluster-size' | 'ha-cp' | 'raft-quorum' | 'ns-bridge' | 'dns-flow' | 'docker-net' | 'img-pull' | 'sec-ctx' | 'netpol-flow'
  | 'pod-share' | 'init-flow' | 'probe-sim'
  | 'cluster' | 'cri' | 'etcd-tree' | 'service-proxy' | 'pod-create' | 'scheduler-phases' | 'controller-loop'
  | 'rs-sim' | 'rollout-sim' | 'yaml-anatomy' | 'pod-anatomy' | 'kubectl-lab' | 'svc-sim' | 'ns-dns' | 'apply-merge' | 'kubeadm-flow' | 'sched-sim' | 'res-sim' | 'sched-pipeline' | 'static-pods' | 'metrics-pipeline' | 'log-paths' | 'rollout-strategy' | 'rollout-history' | 'cmd-args' | 'cfg-inject' | 'enc-order'

export interface TheoryPage {
  title: string
  level: Level
  blocks: TheoryBlock[]
}

// ----- Aufgaben -----
interface TaskBase {
  id: string
  /** Konzepte, die diese Aufgabe prüft (mehrere = gemischte/kapitelübergreifende Aufgabe) */
  concepts: string[]
  prompt: string
  hint?: string
  explain: string
  /** Nur im Bosskampf, nie in Wiederholungen (z. B. Mehrschritt-Szenarien) */
  bossOnly?: boolean
}
export interface ChoiceTask extends TaskBase { kind: 'choice'; code?: string; options: { text: string; why: string }[]; correct: number }
export interface MultiTask extends TaskBase { kind: 'multi'; options: { text: string; correct: boolean; why: string }[] }
export interface OrderTask extends TaskBase { kind: 'order'; items: string[] }
export interface ClassifyTask extends TaskBase { kind: 'classify'; categories: string[]; items: { text: string; cat: number; why: string }[] }
export interface TerminalTask extends TaskBase {
  kind: 'terminal'
  /** Reguläre Ausdrücke (gegen normalisierte Eingabe, ohne führendes "$") */
  accept: string[]
  example: string
  output: string
  near?: { re: string; msg: string }[]
}
export interface YamlTask extends TaskBase {
  kind: 'yaml'
  code: string
  bugs: { line: number; why: string; fixes: string[]; fix: number }[]
}
export interface FillTask extends TaskBase { kind: 'fill'; template: string; blanks: { options: string[]; correct: number; why: string }[] }
export interface FlowTask extends TaskBase {
  kind: 'flow'
  steps: { text: string; actor: CompId; why: string }[]
}
export interface DiagnoseTask extends TaskBase {
  kind: 'diagnose'
  scenario: string
  commands: { label: string; re: string; out: string; clue?: boolean }[]
  needClues: number
  question: string
  options: { text: string; why: string }[]
  correct: number
}
export interface ScheduleTask extends TaskBase {
  kind: 'schedule'
  pod: { name: string; cpu: number; mem: number }
  nodes: { name: string; cpu: number; mem: number; note?: string }[]
}
/** Deklarative Ziele für Labor-Aufgaben (gegen den simulierten Cluster geprüft) */
export type LabGoal =
  | { t: 'tok'; token: string; user: string }                    // Token wird (nach Neustart) als dieser Benutzer erkannt
  | { t: 'apiup'; up: boolean }                                  // Sektor 11: kube-apiserver läuft (nicht abgestürzt/startend)
  | { t: 'flag'; name: string; re?: string; absent?: boolean }   // Flag im kube-apiserver-Manifest
  | { t: 'can'; user: string; groups?: string[]; verb: string; resource: string; group?: string; ns?: string; name?: string; yes?: boolean; live?: boolean }
  | { t: 'kc'; path?: string; current?: string; context?: { name: string; cluster?: string; user?: string; namespace?: string }; cluster?: { name: string; server?: string; ca?: boolean }; user?: { name: string; cert?: boolean; token?: string; embedded?: boolean } }
  | { t: 'whoami'; user: string; path?: string; context?: string }
  | { t: 'tls'; ok?: boolean; host?: string }
  | { t: 'sa'; name: string; ns?: string; absent?: boolean }
  | { t: 'rbacobj'; kind: 'role' | 'binding'; name: string; ns?: string; cluster?: boolean; absent?: boolean }
  | { t: 'satoken'; name: string; ns?: string; kind?: 'request' | 'secret' }
  | { t: 'netpol'; name: string; ns?: string; absent?: boolean }
  | { t: 'net'; from: string; fromNs?: string; to: string; port: number; yes?: boolean }   // Verbindung von Pod zu Host:Port gelingt (bzw. nicht)
  | { t: 'secctx'; pod: string; ns?: string; container?: string; uid?: number; hasCap?: string; noCap?: string; priv?: boolean; ro?: boolean; nonRoot?: boolean; ape?: boolean }
  | { t: 'regsecret'; name: string; ns?: string; server?: string; user?: string }
  | { t: 'nslabel'; ns: string; key: string; value: string }
  | { t: 'podup'; name: string; ns?: string; absent?: boolean }
  | { t: 'pv'; name: string; phase?: 'Available' | 'Bound' | 'Released' | 'Failed' | 'Terminating'; reclaim?: 'Retain' | 'Delete' | 'Recycle'; claim?: string; absent?: boolean }
  | { t: 'pvc'; name: string; ns?: string; phase?: 'Pending' | 'Bound' | 'Terminating'; vol?: string; sc?: string; cap?: string; absent?: boolean }
  | { t: 'sc'; name: string; default?: boolean; expand?: boolean; bind?: 'Immediate' | 'WaitForFirstConsumer'; absent?: boolean }
  | { t: 'dvol'; name: string; absent?: boolean }
  | { t: 'nping'; from: string; to: string; ok?: boolean }
  | { t: 'nconn'; from: string; to: string; port?: number; ok?: boolean }
  | { t: 'nres'; from: string; name: string; ip?: string; ok?: boolean }
  | { t: 'nfwd'; host: string; on?: boolean }
  | { t: 'nns'; host: string; name: string; absent?: boolean }
  | { t: 'nroute'; host: string; dst: string; via?: string; absent?: boolean }
  | { t: 'nrule'; host: string; action: string; chain?: string; dport?: number; absent?: boolean }
  | { t: 'nif'; host: string; name: string; ip?: string; up?: boolean; master?: string; absent?: boolean }
  | { t: 'ncont'; host: string; name: string; mode?: string; absent?: boolean }
  | { t: 'ncontping'; host: string; name: string; to: string; ok?: boolean }
  | { t: 'nlisten'; host: string; port: number }
  | { t: 'kcni'; node?: string; on?: boolean }                    // Sektor 17: CNI-Plug-in arbeitet auf dem Node (allen Nodes)
  | { t: 'kdns'; from: string; ns?: string; name: string; ip?: string; svc?: string; svcNs?: string; ok?: boolean }
  | { t: 'kcore'; replicas?: number; ok?: boolean; pods?: 'disabled' | 'insecure' | 'verified' }
  | { t: 'king'; name: string; ns?: string; host?: string; path?: string; svc?: string; def?: string; absent?: boolean }
  | { t: 'kreq'; cmd: string; has?: string; ok?: boolean }
  | { t: 'kmode'; mode: 'iptables' | 'ipvs' | 'userspace' }
  | { t: 'hetcd'; up?: number; quorum?: boolean; leader?: string; members?: number }     // Sektor 18: etcd-Cluster (Raft)
  | { t: 'hsvc'; host: string; unit: string; active?: boolean }
  | { t: 'hlease'; name: 'kube-controller-manager' | 'kube-scheduler'; holder?: string; notHolder?: string; any?: boolean }
  | { t: 'hlb'; backends?: number; ok?: boolean; up?: boolean }
  | { t: 'hapi'; host: string; etcd?: number; ok?: boolean }
  | { t: 'hvm'; name: string; state: 'running' | 'poweroff' | 'not created' }
  | { t: 'hkube'; ok?: boolean }
  | { t: 'hkv'; key: string; value?: string }
  | { t: 'vfile'; store: string; path: string; ns?: string; has?: string; absent?: boolean }
  | { t: 'csr'; name: string; state?: 'Pending' | 'Approved' | 'Denied'; issued?: boolean; absent?: boolean }
  | { t: 'pki'; path: string; kind: 'key' | 'csr' | 'cert'; valid?: boolean; cn?: string; issuerCn?: string; self?: boolean; ca?: boolean; san?: string[]; org?: string; verifies?: string; bitsMin?: number }
  | { t: 'deploy'; name: string; image?: string; replicas?: number; ns?: string }
  | { t: 'noDeploy'; name: string; ns?: string }
  | { t: 'pods'; label: [string, string]; n: number; ns?: string }   // laufende Pods mit Label
  | { t: 'noPod'; name: string }                               // Pod mit exaktem Namen existiert nicht
  | { t: 'deleted'; n: number }                                // mindestens n Pods wurden gelöscht
  | { t: 'peak'; deploy: string; n: number }                   // Deployment hatte zeitweise >= n Replikate
  | { t: 'orphans'; n: number }                                // Pods ohne Besitzer (kein ReplicaSet)
  | { t: 'rsCount'; deploy: string; n: number }                // Anzahl ReplicaSets eines Deployments
  | { t: 'ran'; re: string }                                   // Befehl (Regex) wurde ausgeführt
  | { t: 'svc'; name: string; type?: string; port?: number; targetPort?: number; nodePort?: number; ns?: string }
  | { t: 'noSvc'; name: string; ns?: string }
  | { t: 'annotated'; name: string; has: boolean; ns?: string }  // last-applied-configuration vorhanden?
  | { t: 'podOn'; pod: string; node: string; ns?: string }       // Pod (Name oder Namenspräfix) läuft auf Node
  | { t: 'podPending'; pod: string; ns?: string }                // Pod (Name/Präfix) ist Pending
  | { t: 'spread'; label: [string, string]; nodes: string[]; n: number; ns?: string }  // mind. n laufende Pods mit Label, alle nur auf den genannten Nodes
  | { t: 'noPodOn'; node: string; label?: [string, string] }
  | { t: 'podLabel'; pod: string; key: string; value: string | null; ns?: string }  // Label eines Pods (null: darf nicht existieren)     // kein (Label-)Pod auf Node
  | { t: 'nodeLabel'; node: string; key: string; value: string | null }  // null: Label darf nicht existieren
  | { t: 'nodeTaint'; node: string; key: string; has: boolean; effect?: string }
  | { t: 'endpoints'; svc: string; n: number; ns?: string }    // Anzahl Backend-Pods eines Service
  | { t: 'ns'; name: string }                                  // Namespace existiert
  | { t: 'noNs'; name: string }
  | { t: 'ctx'; ns: string }                                   // aktueller Standard-Namespace des Kontexts
  | { t: 'podsIn'; ns: string; n: number }                     // Anzahl laufender Pods im Namespace
  | { t: 'quota'; ns: string; pods: number }                   // ResourceQuota mit Pod-Limit
  | { t: 'dsOn'; ds: string; nodes: string[]; ns?: string }      // DaemonSet-Pods laufen genau auf diesen Nodes
  | { t: 'schedBy'; pod: string; by: string; ns?: string }       // Pod wurde von diesem Scheduler platziert
  | { t: 'manifest'; node: string; file: string; has: boolean }  // Static-Pod-Manifest im Manifest-Verzeichnis des Nodes
  | { t: 'podStatus'; pod: string; status: string; ns?: string } // Status-Spalte von `kubectl get pods`
  | { t: 'podRes'; pod: string; cpu?: number; mem?: number; ns?: string } // Request des Pods (Millicores / Bytes)
  | { t: 'rollout'; deploy: string; image?: string; rev?: number; revs?: number; done?: boolean; strategy?: 'Recreate' | 'RollingUpdate'; cause?: string; ns?: string }  // Rollout-Zustand eines Deployments
  | { t: 'metrics'; ready: boolean }                           // Metrics API verfügbar (metrics-server bereit)
  | { t: 'exists'; kind: 'priorityclass' | 'limitrange' | 'resourcequota' | 'daemonset'; name: string; ns?: string }
  | { t: 'cfg'; kind: 'configmap' | 'secret'; name: string; ns?: string; key?: string; value?: string; has?: boolean }  // ConfigMap/Secret vorhanden (optional Schlüssel/Klartextwert); has:false = darf nicht existieren
  | { t: 'podEnv'; pod: string; key: string; value?: string; ns?: string }    // Umgebungsvariable im laufenden Container (value weggelassen: nur vorhanden)
  | { t: 'podOut'; pod: string; re: string; container?: string; ns?: string }                    // Log-Ausgabe des Containers passt auf RegExp
  | { t: 'podFile'; pod: string; path: string; value?: string; container?: string; ns?: string } // Datei im Container (z. B. aus ConfigMap-Volume)
  | { t: 'podReady'; pod: string; ready: string; ns?: string }                // READY-Spalte (z. B. „2/2“)
  | { t: 'podRestarts'; pod: string; min?: number; max?: number; ns?: string } // Neustarts (Summe der App-Container)
  | { t: 'probe'; pod: string; kind: 'liveness' | 'readiness' | 'startup'; container?: string; path?: string; has?: boolean; ns?: string } // Probe in der Pod-Spezifikation vorhanden (has: false = darf nicht vorhanden sein)
  | { t: 'node'; name: string; ver?: string; unschedulable?: boolean; ready?: boolean; cfg?: boolean; kubeadm?: string; pkgKubelet?: string } // Node-Zustand (ver = laufender kubelet)
  | { t: 'api'; ver: string }                                                    // Version der Control Plane
  | { t: 'nodePods'; node: string; min?: number; max?: number }                  // Pods (ohne DaemonSet/Static) auf dem Node
  | { t: 'file'; path: string; re?: string }                                     // Datei im Labor (z. B. Snapshot, Backup-YAML)
  | { t: 'etcd'; active?: string }                                               // aktives etcd-Datenverzeichnis
  | { t: 'pdb'; name: string; ns?: string; min?: string; max?: string }
  | { t: 'podCs'; pod: string; containers: number; inits?: number; ns?: string } // Anzahl Container / initContainers in der Spezifikation
  | { t: 'curlOk'; host: string }                              // erfolgreiche Anfrage an Host (Teilstring)
/** Beschreibung eines Images für den Container-Laufzeit-Simulator (ENTRYPOINT/CMD und Verhalten der App) */
export interface ImageDef { entrypoint?: string[]; cmd?: string[]
  /** Variablen, die die App beim Start ins Log schreibt */ reads?: string[]
  /** Pflicht-Variablen: fehlt eine, beendet sich die App mit Fehlercode 1 */ needs?: string[]
  /** dauerhaft laufender Server (statt kurzlebigem Programm) */ server?: boolean
  /** HTTP-Dienst im Container: Port, Antworten je Pfad, Sekunden bis er lauscht, Ausfall der Pfade `breakPaths` (Standard `/healthz`) nach N Sekunden (Deadlock) */
  http?: { port: number; routes?: Record<string, { status: number; body?: string }>; startDelay?: number; breakAfter?: number; breakPaths?: string[] }
  /** weitere lauschende TCP-Ports */ tcp?: number[]
  /** zusätzliche Programme im Image (z. B. `git`); sonst meldet die Shell „not found“ */ tools?: string[] }
export interface LabSeed {
  /** ConfigMaps (`data` als Klartext) und Secrets (`data` als Klartext, der Simulator kodiert sie nach base64) */
  configMaps?: { name: string; ns?: string; data: Record<string, string> }[]
  secrets?: { name: string; ns?: string; type?: string; data: Record<string, string> }[]
  /** zusätzliche/überschriebene Images (Schlüssel: Image-Name ohne Registry/Tag) */
  images?: Record<string, ImageDef>
  namespaces?: string[]
  deployments?: { name: string; image: string; replicas: number; ns?: string; labels?: Record<string, string>
    /** frühere Revisionen (älteste zuerst) mit optionaler change-cause; `image` ist die aktuelle */
    history?: { image: string; cause?: string }[]; cause?: string
    strategy?: 'Recreate' | 'RollingUpdate'; maxSurge?: string; maxUnavailable?: string }[]
  barePods?: { name: string; image: string; labels?: Record<string, string>; ns?: string }[]
  services?: { name: string; ns?: string; type?: 'ClusterIP' | 'NodePort' | 'LoadBalancer'; port: number; targetPort?: number; nodePort?: number; selector: Record<string, string> }[]
  quotas?: { name: string; ns: string; pods: number }[]
  ctxNs?: string
  files?: Record<string, { text: string; kind: 'Deployment' | 'Pod' | 'Binding' | 'Object'; name?: string; image?: string; replicas?: number }>
  /** eigene Nodes (ersetzt die Standardnodes); taints im Format `key=value:Effect` */
  nodes?: { name: string; role?: 'control-plane' | 'worker'; labels?: Record<string, string>; taints?: string[]
    /** Kapazität: CPU-Kerne (Standard 4) und Speicher (Standard `8Gi`) */
    cpu?: number; memory?: string
    /** Static-Pod-Verzeichnis des kubelet (Standard `/etc/kubernetes/manifests`) und vorhandene Manifeste (Dateiname → YAML) */
    staticPodPath?: string; manifests?: Record<string, string> }[]
  /** Sektor 10: Versionen/Pakete, etcd-Static-Pod und PodDisruptionBudgets */
  ops?: { version?: string; avail?: string[]; held?: boolean; etcd?: boolean; nodes?: Record<string, { kubelet?: string; kubeadm?: string }> }
  /** Sektor 12: Zertifikats-Szenarien (Gültigkeit in Tagen je Zertifikat, falsche CA, fehlendes SAN, defekter Signer) */
  pki?: { days?: Record<string, number>; wrongCa?: string[]; noSan?: string[]; noSigner?: boolean }
  /** Sektor 14: private Registries, externe Hosts, Netzwerk-Plugin (`flannel` erzwingt NetworkPolicies nicht), Standardbenutzer von Images */
  /** Sektor 18: HA-Control-Plane (Mitglieder mit etcd/API/Controller/Scheduler), Load Balancer, Vagrant-VMs */
  ha?: { members?: { name: string; ip?: string; etcd?: boolean; api?: boolean; cm?: boolean; sch?: boolean }[]; lb?: { name?: string; backends?: string[] }; etcdServers?: Record<string, string[]>; vagrant?: { vms: string[]; created?: boolean }; down?: string[]; stopped?: string[] }
  knet?: { cni?: 'none' | 'bridge' | 'weave' | 'flannel'; cniConf?: { file: string; text: string }; proxyMode?: 'iptables' | 'ipvs' | 'userspace'; dns?: { replicas?: number; corefile?: string }; ingress?: boolean }
  net?: { hosts: Record<string, { ifaces?: { name: string; ip?: string; seg?: string; up?: boolean; type?: 'phys' | 'veth' | 'bridge' }[]; routes?: string[]; fwd?: boolean; hosts?: string; resolv?: string; nss?: string; listen?: { port: number; text?: string }[]; docker?: boolean; rules?: string[]; netns?: string[]; setup?: string[]; cni?: { name: string; bridge: string; subnet: string; ipMasq?: boolean } }>; dns?: Record<string, { records: string[]; forward?: string }> }
  vol?: { provisioners?: string[]; nodeDirs?: Record<string, string[]>; nodeFiles?: Record<string, Record<string, string>>; apply?: string[]; dvolumes?: { name: string; files?: Record<string, string> }[]; plugins?: string[] }
  wsec?: { cni?: 'calico' | 'flannel'; registries?: { host: string; user: string; pass: string }[]; externals?: { name?: string; ip: string; ports: number[] }[]; imageUsers?: Record<string, number> }
  pdbs?: { name: string; ns?: string; selector: Record<string, string>; minAvailable?: string | number; maxUnavailable?: string | number }[]
  /** Cluster ohne Scheduler: Pods ohne nodeName bleiben Pending */
  noScheduler?: boolean
  /** Simulierter Verbrauch je Pod-Namenspräfix (CPU in Millicores, Speicher z. B. `700Mi`) für `kubectl top` */
  usage?: Record<string, { cpu: number; mem: string }>
  /** Zusätzliche Images, die sich nicht ziehen lassen (`:crash…`-Tags starten und stürzen ab) */
  badImages?: string[]
  /** kubelet-Zertifikate ohne IP-SANs (typisch minikube/kind): metrics-server wird ohne `--kubelet-insecure-tls` nie bereit */
  strictKubeletTls?: boolean
  /** Eigene Log-Ausgaben: Schlüssel `POD[/CONTAINER]` (Präfix des Pod-Namens) oder `@IMAGE` (alle Pods mit diesem Image), jeweils optional mit Suffix `:previous` */
  logs?: Record<string, string>
}
export interface LabTask extends TaskBase {
  kind: 'lab'
  seed: LabSeed
  goals: { text: string; goal: LabGoal }[]
  /** Musterlösung; `<pod:NAME>` wird zur Laufzeit durch einen Pod-Namen des Deployments NAME ersetzt, `<bad:NAME>` durch einen fehlerhaften (nicht bereiten) Pod */
  solution: string[]
}
export type Task = LabTask | ChoiceTask | MultiTask | OrderTask | ClassifyTask | TerminalTask | YamlTask | FillTask | FlowTask | DiagnoseTask | ScheduleTask

export interface Mission {
  id: string
  zoneId: string
  order: number
  title: string
  /** Quellseite, z. B. "1.4" */
  sourceId: string
  /** Weitere Quellseiten, die diese Mission mit abdeckt (z. B. kurze Folgeseiten) */
  alsoSources?: string[]
  difficulty: 1 | 2 | 3 | 4 | 5
  minutes: number
  alert: string
  briefing: string
  theory: TheoryPage[]
  challenges: Task[]
  quiz: Task[]
  concepts: Concept[]
  reward: { xp: number; credits: number; item?: string; lore: string }
  summary: string[]
}

export interface BossStage { title: string; story: string; task: Task }
export interface Boss {
  zoneId: string
  name: string
  tagline: string
  intro: string
  stages: BossStage[]
  victory: string
  reward: { xp: number; credits: number; item?: string }
}

export interface Zone {
  id: string
  index: number
  title: string
  subtitle: string
  sector: string
  skill: SkillId
  sources: string[] // Quellseiten-IDs
  story: string
  icon: string
}

export interface SourcePage {
  id: string // "1.4"
  slug: string
  title: string
  zoneId: string
  difficulty: 1 | 2 | 3 | 4 | 5
  level: Level
  goals: string
  concepts: string[]
  needs: string[]
}

// ===== Spielstand (persistiert) =====
export type KState = 'new' | 'learned' | 'reviewing' | 'secure' | 'mastered'

export interface Card {
  conceptId: string
  step: number
  ease: number
  intervalMin: number
  due: number
  reps: number
  lapses: number
  streak: number
  seen: number
  correct: number
  wrong: number
  firstLearned: number
  lastReview: number | null
}

export interface MissionRecord { completedAt: number; plays: number; bestScore: number; perfect: boolean }
export interface BossRecord { defeatedAt: number; attempts: number; bestStars: number }
export interface MistakeEntry { taskId: string; prompt: string; concepts: string[]; count: number; lastAt: number; lastAnswer: string; resolved: number }
export interface TaskStat { seen: number; correct: number; wrong: number; last: number }
export interface LogEntry { at: number; text: string; kind: 'xp' | 'mission' | 'boss' | 'review' | 'ach' | 'sys' }

export interface Settings {
  animations: boolean
  sound: boolean
  volume: number
  clockOffsetMs: number
  /** Per Passwort freigeschaltet: alle Missionen/Bosse direkt spielbar (Sektoren überspringen) */
  skipUnlocked?: boolean
}

export interface GameState {
  schema: number
  createdAt: number
  updatedAt: number
  profile: { name: string; avatar: string; title: string; accent: string; frame: string; prompt: string; onboarded: boolean }
  xp: number
  credits: number
  missions: Record<string, MissionRecord>
  bosses: Record<string, BossRecord>
  cards: Record<string, Card>
  mistakes: Record<string, MistakeEntry>
  taskStats: Record<string, TaskStat>
  achievements: Record<string, number>
  inventory: string[]
  settings: Settings
  log: LogEntry[]
  streak: { days: number; lastDay: string }
  reviews: { sessions: number; answered: number; correct: number; last: number }
  /** Ergebnisse abgeschlossener Prüfungen (Prüfungsmodus) */
  exams?: { at: number; preset: string; correct: number; total: number; pct: number; minutes: number; passed: boolean }[]
}
