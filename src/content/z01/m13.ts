import type { Mission } from '../../core/types'

export const m13: Mission = {
  id: 'm-1-3', zoneId: 'z01', order: 3, title: 'etcd – das Gedächtnis', sourceId: '1.3', difficulty: 2, minutes: 12,
  alert: 'KRITISCH · `kubectl get pods` liefert plötzlich eine leere Liste – dabei laufen die Container noch. Jemand hat den Cluster-Gedächtnisspeicher beschädigt.',
  briefing: 'Du musst verstehen, was in etcd liegt, wie du hineinschaust und warum jeder `kubectl get`-Befehl letztlich dort endet. Erst dann kannst du beurteilen, was verloren ist.',
  concepts: [
    { id: 'etcd.role', title: 'Rolle von etcd', skill: 'architecture', summary: 'etcd ist ein verteilter, hochverfügbarer Key-Value-Store, der den gesamten Cluster-Zustand hält. Alle kubectl-get-Daten stammen von dort (über den API-Server).' },
    { id: 'etcd.access', title: 'etcdctl & Schlüsselstruktur', skill: 'troubleshooting', summary: 'etcdctl verwendet API v3 (ETCDCTL_API=3); Kubernetes-Daten liegen unter /registry (pods, minions, replicasets, deployments, secrets …).' },
  ],
  theory: [
    {
      title: 'Was etcd ist – und warum es so wichtig ist', level: 'basics',
      blocks: [
        { t: 'callout', kind: 'why', title: 'Das Problem', md: 'Ein Cluster braucht ein **verlässliches Gedächtnis**: Welche Nodes gibt es? Welche Pods sollen laufen? Welche Secrets existieren? **etcd** ist ein verteilter Key-Value-Store, der genau diesen **Soll- und Ist-Zustand** speichert: Nodes, Pods, Configs, Secrets, Accounts, Roles, Bindings …' },
        { t: 'text', md: 'Jede Änderung (Node hinzufügen, Pod deployen) wird in etcd festgehalten. Alles, was du mit `kubectl get` siehst, kommt von dort – vermittelt durch den API-Server.' },
        { t: 'diagram', id: 'etcd-tree', caption: 'Der Datenbaum unter /registry – klappe die Zweige auf.' },
        { t: 'callout', kind: 'internal', title: 'Intern', md: 'Die Wurzel heißt **registry**. Darunter liegen Objekttypen (`pods`, `replicasets`, `deployments`, `secrets` …); namespace-gebundene Ressourcen sind **nach Namespace gruppiert**. Nodes liegen aus historischen Gründen unter `minions`.' },
      ],
    },
    {
      title: 'Mit etcdctl hineinschauen', level: 'basics',
      blocks: [
        { t: 'text', md: 'etcd hat zwei API-Versionen (v2 und v3) mit deutlichen Unterschieden. Für Kubernetes brauchst du **v3**. Die Version wählst du per Umgebungsvariable:' },
        { t: 'code', lang: 'bash', code: 'export ETCDCTL_API=3\netcdctl put name nexus      # Wert speichern (v3-Syntax)\netcdctl get name           # Wert lesen\n\n# v2 (alt): etcdctl set key value' },
        { t: 'text', md: 'In einem kubeadm-Cluster läuft etcd als Pod in `kube-system`. So listest du alle Schlüssel auf:' },
        { t: 'code', lang: 'bash', code: 'kubectl exec etcd-master -n kube-system -- etcdctl get / --prefix --keys-only' },
        { t: 'callout', kind: 'pitfall', title: 'In der Praxis', md: 'Ein echter etcd verlangt TLS: Du musst `--endpoints`, `--cacert`, `--cert` und `--key` angeben (Details in Sektor 10, „Arbeiten mit etcdctl“). Das Kurzbeispiel der Quelle zeigt die Idee, nicht die vollständige Zertifikatsangabe.' },
        { t: 'callout', kind: 'best', title: 'Setup & HA', md: 'Zwei Wege: **manuell** (Binary laden, als Dienst auf dem Master einrichten) oder **kubeadm** (etcd als Pod). In **Hochverfügbarkeits-Clustern** läuft eine etcd-Instanz je Control-Plane-Node; die Instanzen finden sich über die Option `--initial-cluster`.' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm13-c1', kind: 'terminal', concepts: ['etcd.access'],
      prompt: 'Setze die Umgebungsvariable, damit etcdctl die API-Version 3 verwendet (Kubernetes nutzt v3).',
      accept: ['^export ETCDCTL_API=3$', '^ETCDCTL_API=3$'],
      example: 'export ETCDCTL_API=3', output: '(keine Ausgabe – die Variable ist jetzt in der Shell gesetzt)',
      near: [{ re: 'ETCDCTL_API=2', msg: 'Version 2 hat eine andere Syntax (z. B. `set`). Kubernetes arbeitet mit v3.' }],
      hint: 'Die Variable heißt ETCDCTL_API.', explain: 'Ohne `ETCDCTL_API=3` verwenden ältere etcdctl-Versionen die v2-API.',
    },
    {
      id: 'm13-c2', kind: 'terminal', concepts: ['etcd.access', 'etcd.role'],
      prompt: 'Zeige im etcd-Pod `etcd-master` (Namespace kube-system) alle Schlüssel unterhalb von `/` – ohne Werte, nur die Keys.',
      accept: ['^kubectl exec etcd-master (-n|--namespace)[ =]kube-system -- etcdctl get / --prefix --keys-only$', '^kubectl exec (-n|--namespace)[ =]kube-system etcd-master -- etcdctl get / --prefix --keys-only$'],
      example: 'kubectl exec etcd-master -n kube-system -- etcdctl get / --prefix --keys-only',
      output: '/registry/deployments/default/web\n/registry/minions/node01\n/registry/pods/default/web-5d4f8c7b9-abcde\n/registry/pods/kube-system/etcd-master\n/registry/secrets/default/db-credentials\n/registry/services/specs/default/kubernetes',
      near: [{ re: 'etcdctl get', msg: 'Der Befehl muss im Pod ausgeführt werden: `kubectl exec <pod> -n <ns> -- <befehl>`.' }, { re: 'keys-only', msg: 'Prüfe `get / --prefix --keys-only` und den Pod-/Namespace-Namen.' }],
      hint: 'kubectl exec <pod> -n kube-system -- etcdctl get / --prefix --keys-only', explain: '`--prefix` liefert alle Schlüssel mit dem Präfix `/`, `--keys-only` unterdrückt die Werte.',
    },
    {
      id: 'm13-c3', kind: 'classify', concepts: ['etcd.access'],
      prompt: 'Ordne die etcd-Schlüssel dem Ressourcentyp zu, den sie speichern.',
      categories: ['Pod', 'Node', 'Secret'],
      items: [
        { text: '/registry/pods/default/web-1', cat: 0, why: '`pods/<namespace>/<name>` ist ein Pod.' },
        { text: '/registry/minions/node01', cat: 1, why: '`minions` ist der historische Name für Nodes.' },
        { text: '/registry/secrets/default/db-credentials', cat: 2, why: '`secrets` speichert Secret-Objekte.' },
      ],
      hint: '„minions“ ist ein alter Name – für was könnte er stehen?', explain: 'Struktur: /registry/<typ>/<namespace>/<name>; Nodes sind nicht namespaced: /registry/minions/<node>.',
    },
  ],
  quiz: [
    {
      id: 'm13-q1', kind: 'choice', concepts: ['etcd.role'],
      prompt: '`kubectl get pods` zeigt dir die laufenden Pods. Woher stammen diese Informationen letztlich?',
      options: [
        { text: 'Direkt von jedem kubelet, das kubectl befragt.', why: 'kubectl spricht ausschließlich mit dem API-Server.' },
        { text: 'Aus etcd – vermittelt durch den kube-apiserver.', why: '' },
        { text: 'Aus dem Cache des kube-scheduler.', why: 'Der Scheduler ist kein Datenspeicher.' },
      ],
      correct: 1, hint: 'Wer ist die „Datenbank“ und wer das einzige Tor dorthin?', explain: 'kubectl → kube-apiserver → etcd.',
    },
    {
      id: 'm13-q2', kind: 'choice', concepts: ['etcd.access'],
      prompt: 'Du führst `etcdctl set name nexus` aus und bekommst einen Fehler wie „unknown command“. Was ist die wahrscheinlichste Ursache?',
      options: [
        { text: 'etcdctl nutzt API v3 – dort heißt der Befehl `put`.', why: '' },
        { text: 'etcd läuft nur im Lesemodus.', why: 'Das würde einen anderen Fehler erzeugen; hier fehlt der Befehl.' },
        { text: 'Das Passwort fehlt.', why: 'Ein fehlender Befehl ist keine Authentifizierungsfrage.' },
      ],
      correct: 0, hint: 'Denke an die Versionsunterschiede der API.', explain: 'v2: `set`/`get`; v3: `put`/`get`. Mit `ETCDCTL_API=3` verwendest du v3.',
    },
    {
      id: 'm13-q3', kind: 'multi', concepts: ['etcd.role', 'etcd.access'],
      prompt: 'Was ist über etcd in Kubernetes korrekt?',
      options: [
        { text: 'etcd speichert u. a. Nodes, Pods, ConfigMaps, Secrets, Roles und Bindings.', correct: true, why: 'Der gesamte Cluster-Zustand liegt dort.' },
        { text: 'Mit kubeadm läuft etcd als Pod im Namespace kube-system.', correct: true, why: 'So deployt kubeadm es.' },
        { text: 'In HA-Setups müssen sich die etcd-Instanzen untereinander kennen (--initial-cluster).', correct: true, why: 'Nur so bilden sie einen Cluster.' },
        { text: 'Alle Komponenten lesen und schreiben etcd direkt.', correct: false, why: 'Nur der kube-apiserver greift auf etcd zu.' },
      ],
      hint: 'Eine Aussage verletzt die Grundarchitektur.', explain: 'etcd ist ausschließlich über den API-Server zugänglich.',
    },
  ],
  reward: { xp: 110, credits: 40, item: 'Daten-Siegel', lore: 'Du findest die Ursache: Ein Rotationsskript hat den Datenpfad von etcd überschrieben. Die Pods laufen noch – aber der Cluster hat sein Gedächtnis verloren. Später lernst du, wie man es aus einem Snapshot zurückholt.' },
  summary: [
    'etcd = verteilter, hochverfügbarer Key-Value-Store für den gesamten Cluster-Zustand.',
    'Alle `kubectl get`-Daten stammen aus etcd (über den API-Server).',
    'etcdctl: `ETCDCTL_API=3`; v3 nutzt `put`/`get`. Keys unter `/registry/<typ>/<namespace>/<name>`.',
    'kubeadm: etcd als Pod in kube-system. HA: mehrere Instanzen, verbunden über `--initial-cluster`.',
  ],
}
