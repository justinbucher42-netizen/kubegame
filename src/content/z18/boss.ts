import type { Boss } from '../../core/types'
import { CP3, HA3 } from './shared'

export const boss18: Boss = {
  zoneId: 'z18',
  name: 'NEXUS-KERN-WÄCHTER ORACLE-18',
  tagline: 'Er überlebt jeden Ausfall – solange die Mehrheit zusammensteht.',
  intro: 'Im Herzen von NEXUS wartet **Oracle-18**, der Wächter des Kerns. Er prüft, ob du einen Cluster **planen**, **hosten**, **hochverfügbar** machen und seinen **etcd-Verbund** am Leben halten kannst. Bestehst du, ist der Kern gerettet.',
  stages: [
    {
      title: 'Phase 1 · Der einsame Backend-Server',
      story: 'Der Load Balancer `lb01` reicht alles an `cp1` weiter – und dessen API-Server ist gestoppt. `cp2` und `cp3` laufen unbeachtet.',
      task: {
        id: 'b18-s1', kind: 'lab', bossOnly: true, concepts: ['ha.lb', 'ha.api', 'ha.why'],
        prompt: 'Lies die HAProxy-Konfiguration auf `lb01`, ergänze `server cp2 192.168.56.12:6443 check` und `server cp3 192.168.56.13:6443 check`, lade HAProxy neu. `kubectl` muss wieder antworten.',
        seed: { nodes: CP3, ha: { ...HA3, lb: { name: 'lb01', backends: ['cp1'] }, stopped: ['cp1:kube-apiserver'] } },
        goals: [
          { text: 'Konfiguration gelesen', goal: { t: 'ran', re: '^cat /etc/haproxy/haproxy\\.cfg' } },
          { text: 'Drei Backends aktiv', goal: { t: 'hlb', backends: 3, up: true } },
          { text: 'kubectl erreicht einen API-Server', goal: { t: 'hlb', ok: true } },
        ],
        solution: ['ssh lb01', 'cat /etc/haproxy/haproxy.cfg', "echo '    server cp2 192.168.56.12:6443 check' >> /etc/haproxy/haproxy.cfg", "echo '    server cp3 192.168.56.13:6443 check' >> /etc/haproxy/haproxy.cfg", 'systemctl restart haproxy', 'exit', 'kubectl get nodes'],
        hint: 'Backends anhängen, HAProxy neu starten.',
        explain: 'Der Load Balancer verteilt nur an bekannte Backends; mit drei Master ist der Zugang wieder redundant.',
      },
    },
    {
      title: 'Phase 2 · Das verlorene Quorum',
      story: 'Zwei der drei etcd-Knoten sind dunkel. `kubectl` meldet Timeouts, und Schreibzugriffe schlagen fehl.',
      task: {
        id: 'b18-s2', kind: 'lab', bossOnly: true, concepts: ['raft.quorum', 'raft.write', 'raft.election'],
        prompt: 'Starte etcd auf `cp2` wieder und schreibe `nexus=online` (zeige vorher, dass der Write ohne Quorum scheitert). Danach muss `kubectl` wieder funktionieren.',
        seed: { nodes: CP3, ha: { ...HA3, stopped: ['cp2:etcd', 'cp3:etcd'] } },
        goals: [
          { text: 'Fehlschlag gesehen', goal: { t: 'ran', re: '^etcdctl put ' } },
          { text: 'Quorum besteht (2 von 3)', goal: { t: 'hetcd', up: 2, quorum: true, leader: 'any' } },
          { text: 'Key geschrieben', goal: { t: 'hkv', key: 'nexus', value: 'online' } },
          { text: 'kubectl funktioniert', goal: { t: 'hkube', ok: true } },
        ],
        solution: ['ssh cp1', 'etcdctl put nexus online', 'exit', 'ssh cp2', 'systemctl start etcd', 'etcdctl put nexus online', 'exit', 'kubectl get nodes'],
        hint: 'Du brauchst mindestens 2 von 3 etcd-Knoten.',
        explain: 'Mit zwei von drei Knoten hat der Verbund wieder eine Mehrheit: Leader-Wahl, Schreiben und API sind zurück.',
      },
    },
    {
      title: 'Phase 3 · Die richtige Bauweise',
      story: 'Drei Teams stellen Anforderungen. Wähle für jedes die passende Infrastruktur.',
      task: {
        id: 'b18-s3', kind: 'classify', bossOnly: true, concepts: ['design.purpose', 'design.nodes', 'host.hosted', 'host.turnkey'],
        prompt: 'Ordne jedes Vorhaben dem passenden Aufbau zu.',
        categories: ['Ein-Node-Lerncluster', 'Mehr-Node-Cluster mit kubeadm (Turnkey)', 'Hosted-Dienst (GKE/EKS/AKS)'],
        items: [
          { text: 'Ein Azubi übt kubectl auf dem Laptop', cat: 0, why: 'Ein Node genügt – Taint entfernen.' },
          { text: 'Ein Rechenzentrumsteam will volle Kontrolle über Hardware und Konfiguration', cat: 1, why: 'Selbst betrieben mit kubeadm.' },
          { text: 'Ein Start-up will keine Control Plane betreiben', cat: 2, why: 'Der Anbieter übernimmt Betrieb und Updates.' },
          { text: 'Ein Entwicklerteam testet Releases auf drei VMs', cat: 1, why: 'Ein Master plus Worker.' },
          { text: 'Ein Selbstlernkurs auf einer einzelnen VM', cat: 0, why: 'Lernen: ein Node.' },
          { text: 'Ein Online-Shop in der Cloud, Betrieb soll abgegeben werden', cat: 2, why: 'Kubernetes as a Service.' },
        ],
        hint: 'Lernen · Kontrolle · Betrieb abgeben.',
        explain: 'Zweck und Verantwortung bestimmen die Bauweise.',
      },
    },
    {
      title: 'Phase 4 · Der verstummte Verbund',
      story: 'Ein neuer etcd-Knoten tritt dem Cluster nicht bei, obwohl alle Zertifikate vorhanden sind.',
      task: {
        id: 'b18-s4', kind: 'diagnose', bossOnly: true, concepts: ['etcd.tls', 'etcd.install', 'vagrant.flow'],
        prompt: 'Finde die Ursache.',
        scenario: 'Ein 3-Knoten-etcd, aufgebaut auf drei Vagrant-VMs. `etcd3` startet, bleibt aber isoliert: Die anderen Knoten melden *peer connection refused*. Die VMs laufen (`vagrant status`), die Zertifikate liegen auf allen Knoten.',
        needClues: 2,
        commands: [
          { label: 'systemctl status etcd (etcd3)', re: '^systemctl status etcd \\(etcd3\\)$', out: 'Active: active (running)\n"listening on http://10.0.0.13:2380 for peers"', clue: true },
          { label: 'cat /etc/systemd/system/etcd.service', re: '^cat /etc/systemd/system/etcd\\.service$', out: '--listen-peer-urls http://${INTERNAL_IP}:2380\n--initial-advertise-peer-urls https://${INTERNAL_IP}:2380', clue: true },
          { label: 'vagrant status', re: '^vagrant status$', out: 'alle drei VMs running' },
          { label: 'ls -l /etc/etcd/certs (etcd3)', re: '^ls -l /etc/etcd/certs \\(etcd3\\)$', out: 'ca.crt  peer.crt  peer.key  server.crt  server.key (Rechte korrekt)' },
        ],
        question: 'Was ist die Ursache?',
        options: [
          { text: '`--listen-peer-urls` verwendet `http` statt `https` – der Knoten spricht kein Peer-TLS.', why: '' },
          { text: 'Die VM ist ausgeschaltet.', why: '`vagrant status` zeigt running.' },
          { text: 'Die Zertifikate fehlen.', why: 'Sie liegen vor.' },
          { text: 'Das Quorum fehlt.', why: 'Die anderen beiden Knoten bilden ein Quorum; das erklärt die Isolation von etcd3 nicht.' },
        ],
        correct: 0,
        hint: 'Vergleiche das Schema der Peer-URLs.',
        explain: 'Peer-URLs müssen bei aktivem Peer-TLS `https` nutzen – sonst lehnen die anderen Knoten die Verbindung ab.',
      },
    },
    {
      title: 'Phase 5 · Die Größe des Kerns',
      story: 'Oracle-18 verlangt Zahlen: Wie viele Knoten, welches Quorum?',
      task: {
        id: 'b18-s5', kind: 'fill', bossOnly: true, concepts: ['raft.quorum', 'raft.size', 'raft.odd', 'design.sizing', 'design.limits'],
        prompt: 'Ergänze die Planung.',
        template: 'Ein HA-etcd braucht mindestens {0} Knoten. Bei 5 Knoten ist das Quorum {1}; es dürfen {2} ausfallen. Vier Knoten sind {3}. Ein Cluster mit 120 Nodes braucht laut Quelle den Typ {4}; die Grenze liegt bei {5} Nodes.',
        blanks: [
          { options: ['3', '1', '2', '4'], correct: 0, why: 'Minimum für HA.' },
          { options: ['3', '2', '4', '5'], correct: 0, why: '⌊5/2⌋ + 1.' },
          { options: ['2', '1', '3', '0'], correct: 0, why: '5 − 3.' },
          { options: ['nicht empfehlenswert', 'ideal', 'Pflicht', 'das Minimum'], correct: 0, why: 'Gerade Größe ohne Vorteil.' },
          { options: ['m3.2xlarge', 'm3.medium', 'c4.8xlarge', 'm3.large'], correct: 0, why: '101–250 Nodes.' },
          { options: ['5 000', '500', '50 000', '150 000'], correct: 0, why: 'Knotenlimit.' },
        ],
        hint: '3 · 3 · 2 · ungerade · 101–250 · 5 000.',
        explain: 'Quorum-Rechnung und Planungswerte stehen im Kern jeder HA-Entscheidung.',
      },
    },
    {
      title: 'Phase 6 · Der Weg zur Führung',
      story: 'Der aktive Scheduler stirbt. Wer führt als Nächstes – und wie?',
      task: {
        id: 'b18-s6', kind: 'order', bossOnly: true, concepts: ['ha.leader', 'raft.election', 'ha.topology'],
        prompt: 'Ordne den Ablauf: Ein Master mit stacked etcd fällt aus; Scheduler-Leader und etcd-Leader lagen auf diesem Node.',
        items: ['Der Node fällt aus: Scheduler-Leader und etcd-Leader sind weg', 'etcd-Knoten stellen ausbleibende Heartbeats fest und starten eine Neuwahl', 'Zwei von drei etcd-Knoten wählen einen neuen Leader (Quorum)', 'Der API-Server kann wieder in etcd schreiben', 'Die Scheduler-Lease läuft ab (`lease-duration`)', 'Ein Standby-Scheduler übernimmt die Lease und plant wieder'],
        hint: 'Erst etcd (Grundlage), dann die Lease.',
        explain: 'Stacked bedeutet: Ein Node-Ausfall trifft etcd und Control Plane. Das Quorum bewahrt die Daten, die Lease-Übernahme die Handlungsfähigkeit.',
      },
    },
  ],
  victory: 'Oracle-18 verneigt sich – der Kern leuchtet in drei gleichmäßigen Pulsen. Du hast den Cluster entworfen, gehostet, hochverfügbar gemacht und seine Mehrheit gesichert. Die Chroniken sind vollständig: **NEXUS ist gerettet.**',
  reward: { xp: 1400, credits: 420, item: 'Nexus-Kern' },
}
