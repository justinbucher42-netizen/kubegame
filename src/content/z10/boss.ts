import type { Boss } from '../../core/types'

const NODES = [{ name: 'controlplane', role: 'control-plane' as const }, { name: 'node01' }, { name: 'node02' }]
const CP = [{ name: 'controlplane', role: 'control-plane' as const }, { name: 'node01' }]
const AGENT = 'apiVersion: apps/v1\nkind: DaemonSet\nmetadata:\n  name: log-agent\nspec:\n  selector:\n    matchLabels:\n      app: log-agent\n  template:\n    metadata:\n      labels:\n        app: log-agent\n    spec:\n      containers:\n      - name: agent\n        image: busybox\n        command: [\'sleep\', \'3600\']\n'
const TLS = '--endpoints=https://127.0.0.1:2379 --cacert=/etc/kubernetes/pki/etcd/ca.crt --cert=/etc/kubernetes/pki/etcd/server.crt --key=/etc/kubernetes/pki/etcd/server.key'

export const boss10: Boss = {
  zoneId: 'z10',
  name: 'WARTUNGSMEISTER OMEGA',
  tagline: 'Wer das Dock betreibt, wartet im laufenden Betrieb – und hat immer einen Weg zurück.',
  intro: 'Am Ende des Wartungsdocks wacht **Omega**, die Steuerung aller Wartungsfenster. Sie verlangt den ganzen Zyklus: einen **Node sicher leeren** (cordon, drain, PodDisruptionBudget), eine **Upgrade-Entscheidung** nach den Versionsregeln treffen, ein **etcd-Backup** ziehen und nach einem Unfall **wiederherstellen** – und zum Schluss Wissen, das nicht auswendig gelernt werden kann.',
  stages: [
    {
      title: 'Phase 1 · Das Wartungsfenster',
      story: 'node01 braucht Patches. Auf jedem Node läuft der Log-Agent (`agent.yml`, DaemonSet), `web` hat 4 Replikas – und das PDB `web-pdb` verlangt `minAvailable: 4`. Omega beobachtet, ob du den Node leerst, ohne die Verfügbarkeit zu opfern.',
      task: {
        id: 'b10-s1', kind: 'lab', bossOnly: true, concepts: ['nm.cordon', 'nm.drain', 'nm.pdb', 'nm.outage'],
        prompt: 'Wende `agent.yml` an. Leere `node01` mit `kubectl drain node01 --ignore-daemonsets --timeout=20s` – es scheitert am PDB (lies `kubectl get pdb`: ALLOWED DISRUPTIONS). Ersetze das PDB durch eines mit `--min-available=3`, leere den Node, und gib ihn danach wieder frei. `web` muss mit 4 Replikas laufen, auf `node01` darf kein Anwendungs-Pod stehen.',
        seed: { nodes: NODES, deployments: [{ name: 'web', image: 'nginx', replicas: 4, labels: { app: 'web' } }], pdbs: [{ name: 'web-pdb', selector: { app: 'web' }, minAvailable: 4 }], files: { 'agent.yml': { text: AGENT, kind: 'Object' } } },
        goals: [
          { text: 'Du hast das Budget geprüft', goal: { t: 'ran', re: '^kubectl (get|describe) pdb' } },
          { text: 'Das PDB erlaubt eine Störung (`minAvailable` 3)', goal: { t: 'pdb', name: 'web-pdb', min: '3' } },
          { text: 'node01 ist freigegeben (schedulbar)', goal: { t: 'node', name: 'node01', unschedulable: false } },
          { text: 'Auf node01 laufen keine Anwendungs-Pods', goal: { t: 'nodePods', node: 'node01', max: 0 } },
          { text: '`web` läuft mit 4 Replikas', goal: { t: 'deploy', name: 'web', replicas: 4 } },
        ],
        solution: ['kubectl apply -f agent.yml', 'kubectl get pdb', 'kubectl drain node01 --ignore-daemonsets --timeout=20s', 'kubectl delete pdb web-pdb', 'kubectl create pdb web-pdb --selector=app=web --min-available=3', 'kubectl drain node01 --ignore-daemonsets', 'kubectl uncordon node01', 'kubectl get pods -o wide'],
        hint: 'Auch der gescheiterte drain sperrt node01 schon. Bei 4 Replikas und `minAvailable: 4` darf nichts freiwillig gehen.',
        explain: 'Das PDB schützt die Verfügbarkeit, kann aber jede Wartung blockieren. Mit `minAvailable: 3` darf ein Pod gleichzeitig gehen; drain verdrängt ihn, wartet auf den Ersatz und macht weiter. DaemonSet-Pods bleiben (`--ignore-daemonsets`), und nach `uncordon` kehrt nichts von selbst zurück.',
      },
    },
    {
      title: 'Phase 2 · Die Versionsfrage',
      story: 'Ein Kollege will den Cluster „schnell“ von 1.29.6 auf 1.31 bringen und hat `kubeadm upgrade apply v1.31.0` ausgeführt. Omega zeigt dir das Protokoll.',
      task: {
        id: 'b10-s2', kind: 'diagnose', bossOnly: true, concepts: ['ver.skew', 'ver.support', 'upg.order', 'upg.pitfalls'],
        prompt: 'Der Upgrade-Versuch bricht ab. Finde die Ursache.',
        scenario: 'Control-Plane und Worker laufen auf v1.29.6. Ziel war v1.31.0 in einem Schritt.',
        needClues: 2,
        commands: [
          { label: 'kubectl get nodes', re: '^kubectl get nodes$', out: 'NAME           STATUS   ROLES           AGE   VERSION\ncontrolplane   Ready    control-plane   40d   v1.29.6\nnode01         Ready    <none>          40d   v1.29.6', clue: true },
          { label: 'kubeadm version -o short', re: '^kubeadm version( -o short)?$', out: 'v1.31.0', clue: true },
          { label: 'kubeadm upgrade apply v1.31.0', re: '^(sudo )?kubeadm upgrade apply v?1\\.31\\.0$', out: '[upgrade/health] FATAL: [preflight] Some fatal errors occurred:\n  Specified version to upgrade to "v1.31.0" is not supported: Minor-Version darf nur um 1 steigen (1.29 → 1.30). Please upgrade one minor version at a time', clue: true },
          { label: 'kubectl get pods -A', re: '^kubectl get pods( -A| --all-namespaces)$', out: 'alle Pods Running' },
        ],
        question: 'Was ist die Ursache und wie geht es richtig?',
        options: [
          { text: 'kubeadm verbietet das Überspringen einer Minor-Version: erst 1.29 → 1.30, dann 1.30 → 1.31 – jeweils Control-Plane zuerst, dann die Worker.', why: '' },
          { text: 'Das Netzwerk-Plugin fehlt, deshalb scheitert der Preflight.', why: 'Die Meldung nennt die Versionsdifferenz, nicht das Netzwerk.' },
          { text: 'Man muss die Worker vor der Control-Plane aktualisieren.', why: 'Die Control-Plane darf nie älter sein als ihre Clients – sie kommt zuerst.' },
          { text: 'Es fehlt `--force`; damit wäre der Sprung erlaubt.', why: '`--force` umgeht keine Skew-Regel; ein Sprung über mehrere Minor-Versionen wird nicht unterstützt.' },
        ],
        correct: 0,
        hint: 'Vergleiche die Cluster-Version mit dem Ziel.',
        explain: 'Upgrades gehen **eine Minor-Version nach der anderen**, Control-Plane zuerst, dann die Worker. Die Skew-Regeln (kubelet bis n−3, kubectl ±1) erlauben es, die Worker etwas später nachzuziehen – nicht aber, Minor-Versionen auszulassen.',
      },
    },
    {
      title: 'Phase 3 · Das Archiv',
      story: 'Omega verlangt ein Backup – und einen Beweis, dass du es brauchen kannst. Erst sichern, dann geht „aus Versehen“ etwas verloren.',
      task: {
        id: 'b10-s3', kind: 'lab', bossOnly: true, concepts: ['etcdctl.api', 'etcdctl.tls', 'etcdctl.cmds', 'bak.snap', 'bak.restore'],
        prompt: 'Sichere etcd per Snapshot `/opt/omega.db` (alle TLS-Optionen) auf dem Control-Plane-Node. Prüfe ihn mit `etcdutl snapshot status`. Lösche danach `kubectl delete deployment ledger`. Stelle den Snapshot nach `/var/lib/etcd-from-backup` wieder her und zeige etcd das neue Verzeichnis (hostPath im Manifest `/etc/kubernetes/manifests/etcd.yaml`, per `sed -i \'s#path: /var/lib/etcd#path: /var/lib/etcd-from-backup#\'`). Warte (`sleep 30`) und prüfe, dass `ledger` zurück ist.',
        seed: { nodes: CP, ops: { etcd: true }, deployments: [{ name: 'ledger', image: 'nginx', replicas: 2 }, { name: 'web', image: 'nginx', replicas: 1 }] },
        goals: [
          { text: 'Snapshot erstellt', goal: { t: 'file', path: '/opt/omega.db' } },
          { text: 'Snapshot geprüft', goal: { t: 'ran', re: '^etcd(ctl|utl) snapshot status /opt/omega\\.db' } },
          { text: 'etcd nutzt das wiederhergestellte Verzeichnis', goal: { t: 'etcd', active: '/var/lib/etcd-from-backup' } },
          { text: '`ledger` ist zurück (2 Replikas)', goal: { t: 'deploy', name: 'ledger', replicas: 2 } },
        ],
        solution: ['ssh controlplane', `etcdctl snapshot save /opt/omega.db ${TLS}`, 'etcdutl snapshot status /opt/omega.db -w table', 'exit', 'kubectl delete deployment ledger', 'kubectl get deployments', 'ssh controlplane', 'etcdutl snapshot restore /opt/omega.db --data-dir /var/lib/etcd-from-backup', "sed -i 's#path: /var/lib/etcd#path: /var/lib/etcd-from-backup#' /etc/kubernetes/manifests/etcd.yaml", 'exit', 'sleep 30', 'kubectl get deployments'],
        hint: 'Ohne TLS-Optionen scheitert der Snapshot mit „context deadline exceeded“. Der Restore allein ändert nichts – erst das Manifest aktiviert das neue Verzeichnis.',
        explain: 'Snapshot mit `--endpoints/--cacert/--cert/--key`, Restore in ein **neues** Verzeichnis, danach den **hostPath** im Static-Pod-Manifest umstellen. Der Cluster kehrt auf den Stand des Snapshots zurück.',
      },
    },
    {
      title: 'Phase 4 · Die Reihenfolge',
      story: 'node01 ist als Nächster dran: Die Control-Plane läuft bereits auf 1.30.0, der Worker noch auf 1.29.6. Omega verlangt den korrekten Ablauf – ohne Lücke in der Verfügbarkeit.',
      task: {
        id: 'b10-s4', kind: 'order', bossOnly: true, concepts: ['upg.worker', 'upg.order', 'upg.strategy', 'nm.drain'],
        prompt: 'Bringe das Upgrade eines Worker-Nodes in die richtige Reihenfolge.',
        items: [
          '`kubectl drain node01 --ignore-daemonsets` (vom Control-Plane aus)',
          'Auf node01: kubeadm-Paket auf 1.30.0 aktualisieren (`apt-mark unhold`, `apt-get install kubeadm=…`)',
          'Auf node01: `kubeadm upgrade node`',
          'Auf node01: kubelet-/kubectl-Pakete aktualisieren, `systemctl daemon-reload`, `systemctl restart kubelet`',
          '`kubectl uncordon node01` und `kubectl get nodes` prüfen',
        ],
        hint: 'Erst Workloads weg, dann Software, dann Kubelet-Neustart, dann zurück in den Betrieb.',
        explain: 'Drain zuerst, damit kein Pod beim kubelet-Neustart betroffen ist. `kubeadm upgrade node` aktualisiert die lokale Konfiguration, erst danach kommen kubelet-Paket und Neustart. Zum Schluss uncordon und Version prüfen.',
      },
    },
    {
      title: 'Phase 5 · Das Urteil',
      story: 'Omegas letzte Prüfung lässt sich nicht erarbeiten, nur begründen: Was gilt wirklich?',
      task: {
        id: 'b10-s5', kind: 'multi', bossOnly: true, concepts: ['ver.semver', 'ver.cli', 'bak.what', 'bak.api', 'bak.pitfalls', 'nm.outage', 'upg.cp'],
        prompt: 'Welche Aussagen sind richtig?',
        options: [
          { text: 'Fällt ein Node aus, werden seine Pods erst nach rund 5 Minuten (Toleranz der unreachable-Taints) auf andere Nodes verdrängt.', correct: true, why: 'Standard: `tolerationSeconds: 300`.' },
          { text: '`kubectl get all -A -o yaml` ist ein vollständiges Backup – es enthält auch ConfigMaps und Secrets.', correct: false, why: '`all` ist nur eine Auswahl (Pods, Services, Deployments …).' },
          { text: 'Ein Tippfehler im neuen hostPath beim etcd-Restore ergibt dank `DirectoryOrCreate` einen leeren Cluster.', correct: true, why: 'etcd startet mit leerem Verzeichnis.' },
          { text: 'kubectl darf eine Minor-Version höher oder niedriger als der API-Server sein.', correct: true, why: 'Skew-Regel für kubectl: ±1.' },
          { text: 'Eine Patch-Version (1.30.0 → 1.30.1) darf Minor-Features entfernen.', correct: false, why: 'Patch-Releases bringen nur Fehlerkorrekturen (SemVer).' },
          { text: 'Beim Upgrade wird zuerst `kubeadm upgrade apply` auf der Control-Plane ausgeführt, die Worker folgen danach.', correct: true, why: 'Control-Plane zuerst.' },
          { text: 'Ein etcd-Snapshot sichert auch die Daten in Persistent Volumes.', correct: false, why: 'Nur API-Objekte, keine Volume-Inhalte.' },
        ],
        hint: 'Denke an die 5-Minuten-Toleranz, `all`, DirectoryOrCreate, Skew und SemVer.',
        explain: 'Wartung bedeutet Verfügbarkeit planen (Toleranz, PDB), Versionsregeln einhalten (SemVer, Skew, Reihenfolge) und Backups kennen: ihre Lücken (`all`, Volumes) und ihre Fallen (hostPath-Tippfehler).',
      },
    },
  ],
  victory: 'Omega verstummt. Du hast Nodes geleert, ohne Dienste zu stören, eine riskante Versionsentscheidung korrigiert und NEXUS aus einem Snapshot zurückgeholt. Das Wartungsdock gehört dir.',
  reward: { xp: 900, credits: 300, item: 'Wartungsmeister-Siegel' },
}
