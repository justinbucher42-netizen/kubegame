import type { Mission } from '../../core/types'

export const m16: Mission = {
  id: 'm-1-6', zoneId: 'z01', order: 6, title: 'Der Scheduler entscheidet', sourceId: '1.6', difficulty: 2, minutes: 12,
  alert: 'ENGPASS · Ein speicherhungriger Pod soll starten. Drei Nodes haben unterschiedlich viel CPU frei. Der Scheduler muss sich in Millisekunden entscheiden – du sollst nachvollziehen, wie.',
  briefing: 'Schlüpfe in die Rolle des Schedulers: erst aussortieren, dann bewerten. Und merke dir: Er platziert nur auf dem Papier.',
  concepts: [
    { id: 'sched.phases', title: 'Filtern und Bewerten', skill: 'scheduling', summary: 'Der Scheduler filtert zunächst Nodes heraus, die den Pod nicht aufnehmen können (z. B. zu wenig CPU), und bewertet die übrigen mit einer Priority-Funktion; der beste Score gewinnt.' },
    { id: 'sched.role', title: 'Scheduler bindet nur', skill: 'scheduling', summary: 'Der Scheduler entscheidet nur, welcher Pod auf welchen Node kommt. Er startet nichts – das tut das kubelet auf dem gewählten Node.' },
  ],
  theory: [
    {
      title: 'Zwei Phasen: Filter und Score', level: 'basics',
      blocks: [
        { t: 'callout', kind: 'why', title: 'Das Problem', md: 'Pods haben unterschiedliche Ressourcenanforderungen, Nodes sind für bestimmte Anwendungen reserviert. Jemand muss entscheiden, **welcher Pod auf welchen Node** soll. Das ist die Aufgabe des **kube-scheduler**, dem Standard-Scheduler.' },
        { t: 'diagram', id: 'scheduler-phases', caption: 'Spiele beide Phasen durch.' },
        { t: 'steps', title: 'Die zwei Phasen', steps: [
          { title: '1 · Filtern', md: 'Nodes, die das Profil des Pods nicht erfüllen (z. B. **nicht genug CPU**), scheiden aus.' },
          { title: '2 · Bewerten (Ranking)', md: 'Die verbleibenden Nodes erhalten einen Score. Beispiel der Quelle: Wie viele Ressourcen wären **nach der Platzierung noch frei**? Wer am meisten übrig hat, gewinnt.' },
        ] },
        { t: 'callout', kind: 'source', title: 'Zur Einordnung', md: 'Die Quelle nennt Scores von 0 bis 10 (ältere Priority-Funktionen). Im heutigen **Scheduling Framework** normalisieren Score-Plugins auf **0–100** und gewichten mehrere Kriterien. Das Prinzip ist gleich: filtern, dann bewerten.' },
      ],
    },
    {
      title: 'Wichtig: Der Scheduler startet nichts', level: 'basics',
      blocks: [
        { t: 'text', md: 'Der Scheduler **platziert den Pod nicht physisch**. Er schreibt (über den API-Server) die Zuordnung zu einem Node – das **kubelet** dieses Nodes startet daraufhin den Pod.' },
        { t: 'code', lang: 'bash', code: '# kubeadm: als Pod in kube-system, Manifest hier:\ncat /etc/kubernetes/manifests/kube-scheduler.yaml\n\n# manuell installiert: als Dienst\nps -aux | grep kube-scheduler' },
        { t: 'callout', kind: 'debug', title: 'Diagnose', md: 'Pod „Pending“? `kubectl describe pod <name>` zeigt Events wie `0/3 nodes are available: 3 Insufficient cpu`. Das ist die **Filterphase**, die alle Nodes verworfen hat.' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm16-c1', kind: 'schedule', concepts: ['sched.phases'],
      prompt: 'Ein Pod fordert 2 CPU und 2 GiB Speicher an. Phase 1: Markiere alle Nodes, die herausgefiltert werden. Phase 2: Wähle von den übrigen den Node, auf dem nach der Platzierung am meisten CPU frei bleibt.',
      pod: { name: 'report-job', cpu: 2, mem: 2 },
      nodes: [
        { name: 'node-a', cpu: 1, mem: 8 }, { name: 'node-b', cpu: 4, mem: 8 }, { name: 'node-c', cpu: 12, mem: 16 }, { name: 'node-d', cpu: 6, mem: 1 },
      ],
      hint: 'Ein Node scheidet aus, wenn CPU **oder** Speicher nicht reicht.', explain: 'node-a (1 CPU) und node-d (1 GiB RAM) scheiden aus. node-c hat nach Platzierung 10 CPU frei (node-b nur 2) → node-c.',
    },
    {
      id: 'm16-c2', kind: 'multi', concepts: ['sched.role'],
      prompt: 'Was ist Aufgabe des kube-scheduler?',
      options: [
        { text: 'Entscheiden, auf welchem Node ein neuer Pod laufen soll.', correct: true, why: 'Das ist sein Kern.' },
        { text: 'Den Container auf dem Node starten.', correct: false, why: 'Das macht das kubelet über die Runtime.' },
        { text: 'Nodes anhand der Ressourcenanforderung des Pods filtern.', correct: true, why: 'Phase 1.' },
        { text: 'Pod-Daten in etcd schreiben.', correct: false, why: 'Der API-Server schreibt in etcd.' },
      ],
      hint: 'Entscheidung ≠ Ausführung.', explain: 'Scheduler: filtern + bewerten + Zuordnung melden. Ausführung: kubelet.',
    },
  ],
  quiz: [
    {
      id: 'm16-q1', kind: 'choice', concepts: ['sched.phases'],
      prompt: '`kubectl describe pod` zeigt: „0/3 nodes are available: 3 Insufficient cpu.“ In welcher Scheduler-Phase wurde der Pod abgewiesen?',
      options: [{ text: 'Filterphase', why: '' }, { text: 'Bewertungsphase', why: 'In der Bewertung werden nur Nodes verglichen, die den Filter bestanden haben.' }, { text: 'Kubelet-Phase', why: 'Das kubelet ist noch gar nicht beteiligt.' }],
      correct: 0, hint: 'Alle Nodes wurden aussortiert, nicht gerankt.', explain: 'Wenn kein Node den Filter besteht, bleibt der Pod Pending.',
    },
    {
      id: 'm16-q2', kind: 'order', concepts: ['sched.phases', 'sched.role'],
      prompt: 'Ordne die Schritte, die den Pod bis zum laufenden Container bringen.',
      items: ['Nodes ohne ausreichende Ressourcen werden herausgefiltert', 'Verbleibende Nodes werden bewertet', 'Der Scheduler meldet den besten Node an den API-Server', 'Das kubelet des gewählten Nodes startet den Pod'],
      hint: 'Aussortieren → Ranken → Melden → Ausführen.', explain: 'Der Scheduler plant nur; das kubelet führt aus.',
    },
    {
      id: 'm16-q3', kind: 'choice', concepts: ['sched.role', 'arch.components'],
      prompt: 'Der kube-scheduler ist ausgefallen, bestehende Pods laufen aber weiter. Was funktioniert NICHT mehr?',
      options: [
        { text: 'Bereits laufende Pods werden sofort beendet.', why: 'Laufende Container laufen über das kubelet weiter.' },
        { text: 'Neue Pods bekommen keinen Node zugewiesen und bleiben Pending.', why: '' },
        { text: 'kubectl get nodes liefert keine Daten mehr.', why: 'Das hängt am API-Server/etcd, nicht am Scheduler.' },
      ],
      correct: 1, hint: 'Wer ist für neue Platzierungen verantwortlich?', explain: 'Ohne Scheduler: neue Pods bleiben Pending; Bestehendes läuft weiter.',
    },
  ],
  reward: { xp: 120, credits: 45, item: 'Platzierungs-Lupe', lore: 'Du erkennst im Log des NEXUS-Schedulers ein seltsames Muster: Seit Tagen wird jeder neue Pod auf demselben Node geplant. Jemand hat die Bewertung manipuliert.' },
  summary: [
    'Scheduler: (1) filtern – Nodes ohne ausreichend Ressourcen scheiden aus; (2) bewerten – bester Score gewinnt.',
    'Er startet nichts: Er meldet die Zuordnung über den API-Server, das kubelet führt aus.',
    'Pending + „Insufficient cpu“ = Filterphase hat alle Nodes verworfen. kubeadm: Manifest unter /etc/kubernetes/manifests/kube-scheduler.yaml.',
  ],
}
