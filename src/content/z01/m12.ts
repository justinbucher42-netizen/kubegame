import type { Mission } from '../../core/types'

export const m12: Mission = {
  id: 'm-1-2', zoneId: 'z01', order: 2, title: 'Container Runtime & CRI', sourceId: '1.2', difficulty: 2, minutes: 10,
  alert: 'WARNUNG · Auf Node w-03 meldet das kubelet: „container runtime is not running“. Ein Kollege schlägt vor, einfach `docker ps` zu tippen – aber Docker ist dort gar nicht installiert.',
  briefing: 'Der Knoten läuft mit containerd. Du musst verstehen, wie Kubernetes überhaupt mit Container-Runtimes spricht und welche Werkzeuge dir bei einer Störung zur Verfügung stehen.',
  concepts: [
    { id: 'cri.interface', title: 'CRI und OCI', skill: 'architecture', summary: 'Das Container Runtime Interface erlaubt jeder OCI-konformen Runtime den Einsatz mit Kubernetes. Dockershim wurde mit Kubernetes 1.24 entfernt.' },
    { id: 'cri.tools', title: 'ctr, nerdctl, crictl', skill: 'troubleshooting', summary: 'ctr = Debug-Tool von containerd, nerdctl = Docker-ähnliche CLI für containerd, crictl = CRI-Debugging-Tool für alle CRI-Runtimes.' },
  ],
  theory: [
    {
      title: 'Warum es das CRI gibt', level: 'advanced',
      blocks: [
        { t: 'callout', kind: 'why', title: 'Das Problem', md: 'Kubernetes wurde zuerst für **Docker** gebaut. Als weitere Runtimes (z. B. rkt) aufkamen, musste Kubernetes nicht für jede einzeln angepasst werden. Lösung: das **Container Runtime Interface (CRI)** – eine Schnittstelle, hinter der jede **OCI-konforme** Runtime laufen kann.' },
        { t: 'text', md: 'Die **Open Container Initiative (OCI)** definiert zwei Spezifikationen: **imagespec** (wie ein Image aufgebaut ist) und **runtimespec** (wie sich Container zur Laufzeit verhalten).' },
        { t: 'diagram', id: 'cri', caption: 'Wechsle zwischen „früher“ (Docker + Dockershim) und „heute“ (containerd über CRI).' },
        { t: 'callout', kind: 'internal', title: 'Dockershim', md: 'Docker selbst sprach **nicht** CRI. Deshalb gab es **dockershim** als Übersetzungsschicht innerhalb von Kubernetes. Sie wurde mit **Kubernetes 1.24 entfernt**. Mit Docker gebaute Images laufen weiterhin: Sie sind OCI-konform und laufen auf containerd oder CRI-O.' },
      ],
    },
    {
      title: 'Werkzeuge: ctr, nerdctl, crictl', level: 'advanced',
      blocks: [
        { t: 'compare', head: ['Tool', 'Zweck', 'Einsatz'], rows: [
          ['ctr', 'Mitgelieferte CLI von containerd, nur zum Debuggen', 'Nicht benutzerfreundlich, nicht für Produktion'],
          ['nerdctl', 'Docker-ähnliche CLI für containerd (Community)', 'Befehle wie bei Docker, plus containerd-Features (verschlüsselte Images, Lazy Pulling, P2P-Verteilung, Image-Signierung, Namespaces)'],
          ['crictl', 'Debugging-Tool für **alle** CRI-Runtimes', 'Inspizieren und Debuggen, nicht zum Erstellen von Workloads'],
        ] },
        { t: 'code', lang: 'bash', caption: 'Docker-Befehl → nerdctl', code: 'docker run --name redis redis:alpine\nnerdctl run --name redis redis:alpine\n\n# CRI-Ebene (so sieht das kubelet die Welt):\ncrictl ps\ncrictl pods' },
        { t: 'callout', kind: 'pitfall', title: 'Typischer Fehler', md: 'Mit `crictl` von Hand gestartete Container sind dem **kubelet unbekannt** und werden von ihm wieder entfernt. `crictl` ist ein Diagnosewerkzeug – keine Möglichkeit, Workloads zu betreiben.' },
        { t: 'callout', kind: 'source', title: 'Präzisierung zur Quelle', md: 'Die Quelle beschreibt `runc` als CLI für containerd. Fachlich genauer: **runc** ist die OCI-Low-Level-Runtime, die containerd intern zum Starten der Container nutzt. Die Docker-ähnliche **Benutzer-CLI** für containerd ist **nerdctl**.' },
        { t: 'callout', kind: 'debug', title: 'Diagnose', md: 'Knoten meldet Runtime-Probleme? Auf dem Node: `crictl ps -a`, `crictl pods`, Logs der Runtime mit `journalctl -u containerd`.' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm12-c1', kind: 'order', concepts: ['cri.interface'],
      prompt: 'Bringe die Schichten in die Reihenfolge, in der ein Befehl vom Cluster bis zum laufenden Container durchgereicht wird.',
      items: ['kube-apiserver (Pod-Spezifikation)', 'kubelet auf dem Node', 'CRI (Schnittstelle)', 'containerd', 'runc (OCI-Runtime)', 'Laufender Container'],
      hint: 'Von der Steuerungsebene zum Prozess: Wer fordert an, wer übersetzt, wer startet wirklich?',
      explain: 'API-Server → kubelet → CRI → containerd → runc → Container. Genau diese Austauschbarkeit hinter dem CRI ist der Zweck der Schnittstelle.',
    },
    {
      id: 'm12-c2', kind: 'terminal', concepts: ['cri.tools'],
      prompt: 'Auf Node w-03 gibt es kein Docker. Du willst über die CRI-Ebene alle Container auflisten, die das kubelet sieht. Welcher Befehl?',
      accept: ['^crictl ps$', '^crictl ps -a$', '^sudo crictl ps( -a)?$'],
      example: 'crictl ps',
      output: 'CONTAINER      IMAGE          CREATED       STATE     NAME            POD ID\n3f2a9c1d8b7e   a8758716bb6aa  2 hours ago   Running   kube-proxy      9c1d4e\n7b1e0d5a2c44   e9ac4f5d1a20c  2 hours ago   Running   coredns         1a77f3',
      near: [
        { re: '^docker ', msg: 'Docker ist auf dem Node nicht installiert – und seit Kubernetes 1.24 nutzt das kubelet es nicht mehr direkt.' },
        { re: '^ctr ', msg: '`ctr` spricht containerd direkt und ist nur zum Debuggen von containerd gedacht – nicht die CRI-Sicht des kubelets.' },
      ],
      hint: 'Das Werkzeug, das auf allen CRI-Runtimes funktioniert, beginnt mit „cri“.',
      explain: '`crictl ps` zeigt Container aus Sicht der CRI – unabhängig von der konkreten Runtime.',
    },
  ],
  quiz: [
    {
      id: 'm12-q1', kind: 'choice', concepts: ['cri.interface'],
      prompt: 'Ein Kollege behauptet: „Seit Kubernetes 1.24 laufen meine mit Docker gebauten Images nicht mehr.“ Was stimmt?',
      options: [
        { text: 'Richtig, Docker-Images sind nicht mehr kompatibel.', why: 'Docker-Images folgen der OCI-imagespec und laufen auf jeder OCI-Runtime.' },
        { text: 'Falsch – entfernt wurde dockershim; OCI-Images laufen weiter auf containerd oder CRI-O.', why: '' },
        { text: 'Falsch – Kubernetes unterstützt weiterhin Docker direkt über das CRI.', why: 'Docker spricht kein CRI; die Übersetzung (dockershim) wurde entfernt.' },
      ],
      correct: 1, hint: 'Unterscheide Image-Format und Runtime-Anbindung.', explain: 'Entfernt wurde die Anbindung der Docker-Engine (dockershim), nicht die Image-Kompatibilität.',
    },
    {
      id: 'm12-q2', kind: 'classify', concepts: ['cri.tools'],
      prompt: 'Ordne die Aussage dem passenden Werkzeug zu.', categories: ['ctr', 'nerdctl', 'crictl'],
      items: [
        { text: 'Docker-ähnliche CLI für containerd mit Lazy Pulling und Image-Verschlüsselung', cat: 1, why: 'nerdctl bringt Docker-Syntax plus containerd-Features.' },
        { text: 'Debugging-Tool für alle CRI-kompatiblen Runtimes', cat: 2, why: 'crictl spricht das CRI und ist runtime-unabhängig.' },
        { text: 'Rudimentäre containerd-CLI, nur zum Debuggen', cat: 0, why: 'ctr ist nicht für den Produktionseinsatz gedacht.' },
      ],
      hint: 'Denke an Namen: ctr = „containerd“, nerdctl = „Docker-Ersatz“, crictl = „CRI“.', explain: 'ctr (containerd-Debug), nerdctl (Docker-Ersatz), crictl (CRI-Debug).',
    },
    {
      id: 'm12-q3', kind: 'multi', concepts: ['cri.interface', 'cri.tools'],
      prompt: 'Welche Aussagen sind korrekt?',
      options: [
        { text: 'Die OCI definiert imagespec und runtimespec.', correct: true, why: 'Image-Aufbau und Laufzeitverhalten.' },
        { text: 'Mit crictl gestartete Container werden vom kubelet verwaltet und dauerhaft betrieben.', correct: false, why: 'Das kubelet kennt sie nicht und entfernt sie.' },
        { text: 'Das CRI macht Kubernetes unabhängig von einer konkreten Runtime.', correct: true, why: 'Genau das ist sein Zweck.' },
        { text: 'dockershim ist in Kubernetes 1.24 weggefallen.', correct: true, why: 'Seit 1.24 gibt es keine Docker-Unterstützung via dockershim mehr.' },
      ],
      hint: 'Eine Aussage ist falsch und betrifft Produktion vs. Debugging.', explain: 'crictl ist ein Debug-Werkzeug, kein Weg, Workloads zu betreiben.',
    },
  ],
  reward: { xp: 100, credits: 35, item: 'Runtime-Sonde', lore: 'Die Sonde zeigt: Auf w-03 läuft containerd – nur der Dienst ist gestoppt. Ein `systemctl restart containerd` später atmet der Node wieder.' },
  summary: [
    'CRI erlaubt jeder OCI-konformen Runtime den Einsatz; OCI = imagespec + runtimespec.',
    'Docker lief nie nativ über CRI → dockershim, entfernt in Kubernetes 1.24. Docker-Images bleiben kompatibel.',
    'ctr: containerd-Debug. nerdctl: Docker-ähnlich für containerd. crictl: CRI-Debugging für alle Runtimes – nicht für Produktiv-Workloads.',
  ],
}
