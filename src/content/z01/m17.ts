import type { Mission } from '../../core/types'

export const m17: Mission = {
  id: 'm-1-7', zoneId: 'z01', order: 7, title: 'kubelet: der Agent vor Ort', sourceId: '1.7', difficulty: 1, minutes: 8,
  alert: 'STILLE · Node w-04 taucht in `kubectl get nodes` nicht auf. Du hast ihn doch mit kubeadm eingerichtet?!',
  briefing: 'Du prüfst den Node. Ein Detail, das viele übersehen: nicht jede Komponente wird von kubeadm für dich installiert.',
  concepts: [{ id: 'kubelet.role', title: 'Aufgaben des kubelet', skill: 'architecture', summary: 'Das kubelet registriert den Node beim Cluster, lässt die Runtime Images ziehen und Container starten, überwacht Pods und meldet den Status an den API-Server. kubeadm installiert es nicht automatisch.' }],
  theory: [
    {
      title: 'Der Agent auf jedem Node', level: 'basics',
      blocks: [
        { t: 'steps', title: 'Das kubelet tut vier Dinge', steps: [
          { title: '1 · Registrieren', md: 'Das kubelet **registriert den Node** beim Kubernetes-Cluster.' },
          { title: '2 · Aufträge annehmen', md: 'Es erhält über den API-Server Pod-Spezifikationen für seinen Node.' },
          { title: '3 · Ausführen lassen', md: 'Es bittet die **Container Runtime**, das Image zu ziehen und den Container zu starten.' },
          { title: '4 · Berichten', md: 'Es überwacht Pod und Container und **meldet den Status** an den API-Server.' },
        ] },
        { t: 'diagram', id: 'cluster', caption: 'Markiere in der Karte, wo das kubelet sitzt und mit wem es spricht.' },
        { t: 'callout', kind: 'pitfall', title: 'Wichtiger Unterschied', md: '**kubeadm installiert das kubelet nicht.** Es muss manuell auf jedem Node installiert werden (als Systemdienst). Andere Komponenten dagegen deployt kubeadm als Pods.' },
        { t: 'callout', kind: 'internal', title: 'Intern', md: 'Das kubelet läuft meist als **systemd-Dienst auf dem Host**, nicht als Pod. Genau deshalb kann es die Control-Plane-Pods eines kubeadm-Clusters starten (aus Manifest-Dateien, „Static Pods“ – Sektor 06).' },
        { t: 'code', lang: 'bash', code: 'systemctl status kubelet\njournalctl -u kubelet -f' },
        { t: 'callout', kind: 'debug', title: 'Diagnose', md: 'Node fehlt oder ist `NotReady`? Zuerst `systemctl status kubelet` und `journalctl -u kubelet` auf dem Node prüfen – Runtime erreichbar? Zertifikate/Join korrekt?' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm17-c1', kind: 'classify', concepts: ['kubelet.role', 'arch.components'],
      prompt: 'Welche Aktion gehört zum kubelet – und welche zu einer anderen Komponente?', categories: ['kubelet', 'andere Komponente'],
      items: [
        { text: 'Den Node beim Cluster registrieren', cat: 0, why: 'Das kubelet meldet den Node an.' },
        { text: 'Die Container Runtime anweisen, ein Image zu ziehen', cat: 0, why: 'Das kubelet beauftragt die Runtime.' },
        { text: 'Entscheiden, auf welchem Node ein Pod laufen soll', cat: 1, why: 'Das ist die Aufgabe des Schedulers.' },
        { text: 'Den Pod-Status an den API-Server melden', cat: 0, why: 'Status-Reporting gehört zum kubelet.' },
        { text: 'Zustand dauerhaft speichern', cat: 1, why: 'Das ist etcd (über den API-Server).' },
      ],
      hint: 'Was passiert „vor Ort“ auf dem Node?', explain: 'Das kubelet führt aus und berichtet; es entscheidet nicht über Platzierung.',
    },
    {
      id: 'm17-c2', kind: 'terminal', concepts: ['kubelet.role'],
      prompt: 'Auf Node w-04 vermutest du, dass das kubelet nicht läuft. Prüfe den Dienststatus.',
      accept: ['^systemctl status kubelet$', '^sudo systemctl status kubelet$', '^systemctl status kubelet\\.service$'],
      example: 'systemctl status kubelet',
      output: '● kubelet.service - kubelet: The Kubernetes Node Agent\n   Loaded: loaded (/lib/systemd/system/kubelet.service; enabled)\n   Active: inactive (dead) since Tue 2026-12-08 21:14:09 UTC; 4h ago',
      near: [{ re: 'kubectl', msg: 'kubectl fragt den API-Server – der kennt den Node aber nicht. Du musst auf den Node selbst.' }],
      hint: 'Das kubelet ist ein Systemdienst.', explain: 'Das kubelet läuft als systemd-Dienst; `systemctl status kubelet` zeigt, ob er aktiv ist.',
    },
  ],
  quiz: [
    {
      id: 'm17-q1', kind: 'choice', concepts: ['kubelet.role'],
      prompt: 'Du hast mit kubeadm einen Cluster aufgebaut. Welche Komponente musst du auf jedem Node trotzdem selbst installieren?',
      options: [{ text: 'kube-proxy', why: 'kubeadm deployt kube-proxy als DaemonSet.' }, { text: 'kubelet', why: '' }, { text: 'kube-apiserver', why: 'Den deployt kubeadm als Pod.' }],
      correct: 1, hint: 'Eine Komponente läuft als Systemdienst, nicht als Pod.', explain: 'kubeadm installiert das kubelet nicht.',
    },
    {
      id: 'm17-q2', kind: 'multi', concepts: ['kubelet.role', 'cri.interface'],
      prompt: 'Welche Aussagen zum kubelet stimmen?',
      options: [
        { text: 'Es beauftragt die Container Runtime, Images zu ziehen.', correct: true, why: 'Über das CRI.' },
        { text: 'Es entscheidet, welcher Pod auf welchen Node kommt.', correct: false, why: 'Scheduler.' },
        { text: 'Es meldet den Zustand von Pods und Containern an den API-Server.', correct: true, why: 'Status-Reporting.' },
        { text: 'Es registriert den Node im Cluster.', correct: true, why: 'Registrierung beim API-Server.' },
      ],
      hint: 'Eine Aussage verwechselt es mit dem Scheduler.', explain: 'Registrierung, Runtime-Steuerung, Statusmeldung.',
    },
  ],
  reward: { xp: 80, credits: 30, item: 'Agent-Schlüssel', lore: 'Das kubelet auf w-04 war nie installiert worden. Du installierst es, `kubeadm join` läuft – und der Node meldet sich zurück. Fünf der sieben Komponenten sind jetzt verstanden.' },
  summary: ['kubelet registriert den Node, lässt die Runtime Container starten und meldet Status an den API-Server.', 'kubeadm installiert es nicht – es läuft als systemd-Dienst auf dem Host.', 'Diagnose: `systemctl status kubelet`, `journalctl -u kubelet`.'],
}
