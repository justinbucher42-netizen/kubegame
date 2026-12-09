import type { Mission } from '../../core/types'

const DEPLOY_YAML = 'apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  labels:\n    app: nginx\n  name: nginx\nspec:\n  replicas: 4\n  selector:\n    matchLabels:\n      app: nginx\n  template:\n    metadata:\n      labels:\n        app: nginx\n    spec:\n      containers:\n      - image: nginx\n        name: nginx'

export const m25: Mission = {
  id: 'm-2-5', zoneId: 'z02', order: 5, title: 'Manifest-Werkstatt: Schablonen per Kommandozeile', sourceId: '1.12', difficulty: 2, minutes: 14,
  alert: 'WERKSTATT · Ein Auftrag verlangt ein 40-zeiliges Manifest – in zehn Minuten. Niemand will es von Hand tippen. Es muss einen Weg geben, die Schablone vom Cluster-Werkzeug schreiben zu lassen.',
  briefing: 'Mit `kubectl run` und `kubectl create … --dry-run=client -o yaml` erzeugst du Manifeste, ohne etwas im Cluster zu verändern. Du lernst den Werkstatt-Ablauf: generieren, anpassen, erzeugen – und den Unterschied zwischen Befehl und Manifest.',
  concepts: [
    { id: 'cli.dryrun', title: 'Manifest generieren mit --dry-run=client -o yaml', skill: 'operations', summary: '`--dry-run=client` simuliert den Befehl ohne Änderung am Cluster, `-o yaml` gibt das Objekt als YAML aus. So entstehen Vorlagen: `kubectl run nginx --image=nginx --dry-run=client -o yaml`.' },
    { id: 'cli.manifest-flow', title: 'Ablauf: generieren → anpassen → erzeugen', skill: 'operations', summary: 'Ausgabe in eine Datei umleiten (`> datei.yaml`), z. B. `replicas` ändern und mit `kubectl create -f` (oder `apply -f`) anlegen. `create deployment … --replicas` gibt es ab Kubernetes 1.19.' },
  ],
  theory: [
    {
      title: 'Vorlagen, die sich selbst schreiben', level: 'basics',
      blocks: [
        { t: 'callout', kind: 'why', title: 'Das Problem', md: 'Manifeste sind lang und fehleranfällig (Einrückung, Feldnamen, API-Versionen). Statt sie aus dem Gedächtnis zu tippen, lässt du **kubectl eine Vorlage erzeugen**. Gerade bei Prüfungen und im Betriebsalltag spart das Zeit und vermeidet Tippfehler.' },
        { t: 'code', lang: 'bash', code: '# Pod sofort erzeugen\nkubectl run nginx --image=nginx\n\n# Nur die Vorlage ausgeben – nichts wird erzeugt\nkubectl run nginx --image=nginx --dry-run=client -o yaml' },
        { t: 'compare', head: ['Option', 'Wirkung'], rows: [
          ['`--dry-run=client`', 'Simuliert den Befehl **lokal im Client**, ohne Änderung am Cluster'],
          ['`-o yaml`', 'Ausgabeformat YAML (statt der kurzen Tabelle)'],
        ] },
        { t: 'diagram', id: 'kubectl-lab', variant: 'empty', caption: 'Probiere `kubectl create deployment web --image=nginx --dry-run=client -o yaml` und kontrolliere mit `kubectl get deployments`, dass nichts entstanden ist.' },
        { t: 'callout', kind: 'source', title: 'Präzisierung zur Quelle', md: 'Die Quelle sagt nur `--dry-run`. Moderne kubectl-Versionen verlangen einen **Wert**: --dry-run=client (lokal simulieren) oder --dry-run=server (die Anfrage geht an den API-Server, der sie validiert, ohne zu speichern). Die alte Kurzform --dry-run ohne Wert ist veraltet. Beachte außerdem: Die Ausgabe ist eine **Vorlage** – sie enthält Felder wie `status: {}` oder `creationTimestamp: null`, die du für ein sauberes Manifest löschen kannst.' },
      ],
    },
    {
      title: 'Generieren, anpassen, erzeugen', level: 'basics',
      blocks: [
        { t: 'steps', steps: [{ title: 'Generieren', md: '**Generieren:** kubectl create deployment --image=nginx nginx --dry-run=client -o yaml > nginx-deployment.yaml' }, { title: 'Anpassen', md: '**Anpassen:** Datei im Editor öffnen und z. B. replicas ändern.' }, { title: 'Erzeugen', md: '**Erzeugen:** `kubectl create -f nginx-deployment.yaml`' }] },
        { t: 'code', lang: 'yaml', caption: 'Beispiel einer erzeugten (und bereinigten) Vorlage', code: DEPLOY_YAML },
        { t: 'callout', kind: 'internal', title: 'Seit Version 1.19', md: 'Ab **Kubernetes 1.19** kennt kubectl create deployment die Option **`--replicas`**. Dann geht es in einem Schritt: `kubectl create deployment --image=nginx nginx --replicas=4 --dry-run=client -o yaml > nginx-deployment.yaml`. In älteren Versionen musstest du `replicas` nachträglich in der Datei ändern.' },
        { t: 'callout', kind: 'best', title: 'create oder apply?', md: 'Beide lesen ein Manifest. `kubectl create -f` **legt neu an** und schlägt fehl, wenn das Objekt schon existiert. kubectl apply -f ist **deklarativ**: Es legt an *oder* gleicht ein bestehendes Objekt an die Datei an (so nutzt es die Einführungsseite der Quelle). In Teams mit Dateien in Git ist `apply` üblich.' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm25-c1', kind: 'terminal', concepts: ['cli.dryrun', 'pod.yaml'],
      prompt: 'Gib die **Pod-Vorlage** für einen Pod `nginx` mit Image `nginx` als YAML aus – ohne etwas im Cluster zu erzeugen.',
      accept: ['^kubectl run nginx --image[= ]nginx --dry-run=client (-o|--output)[= ]yaml$', '^kubectl run nginx --image[= ]nginx (-o|--output)[= ]yaml --dry-run=client$', '^kubectl run nginx --dry-run=client (-o|--output)[= ]yaml --image[= ]nginx$'],
      example: 'kubectl run nginx --image=nginx --dry-run=client -o yaml',
      output: 'apiVersion: v1\nkind: Pod\nmetadata:\n  labels:\n    run: nginx\n  name: nginx\nspec:\n  containers:\n  - image: nginx\n    name: nginx\n  restartPolicy: Always',
      near: [
        { re: '^kubectl run nginx --image[= ]nginx$', msg: 'Das **erzeugt** den Pod tatsächlich. Ergänze `--dry-run=client` (nichts ändern) und `-o yaml` (Ausgabe als YAML).' },
        { re: '--dry-run(?!=client)', msg: 'Nutze `--dry-run=client` – moderne kubectl-Versionen erwarten den Wert.' },
        { re: 'dry-run=client(?!.*yaml)', msg: 'Der Befehl wird simuliert, aber die Ausgabe ist nicht YAML. Ergänze `-o yaml`.' },
      ],
      hint: 'Zwei Optionen: simulieren und Ausgabeformat YAML.',
      explain: '`--dry-run=client -o yaml` simuliert den Befehl und gibt das Objekt als YAML aus. Das ist die Vorlage für eine eigene Pod-Datei.',
    },
    {
      id: 'm25-c2', kind: 'terminal', concepts: ['cli.manifest-flow', 'dep.yaml'],
      prompt: 'Erzeuge die **Deployment-Vorlage** für nginx (Image nginx) mit **4 Replikas** als YAML und schreibe sie in die Datei `nginx-deployment.yaml` – ohne das Deployment anzulegen.',
      accept: ['^kubectl create deployment(?=.* --image[= ]nginx\\b)(?=.* --replicas[= ]4\\b)(?=.* --dry-run=client\\b)(?=.* (-o|--output)[= ]yaml\\b)(?=.* nginx\\b).* ?> ?nginx-deployment\\.yaml$'],
      example: 'kubectl create deployment --image=nginx nginx --replicas=4 --dry-run=client -o yaml > nginx-deployment.yaml',
      output: '(Die Vorlage wurde in nginx-deployment.yaml geschrieben)',
      near: [
        { re: '^kubectl create deployment(?!.*>)', msg: 'Ohne Umleitung (`> nginx-deployment.yaml`) landet das YAML nur auf dem Bildschirm.' },
        { re: '^kubectl create deployment(?!.*--replicas)', msg: 'Es fehlt `--replicas=4` (ab Kubernetes 1.19 beim `create deployment` möglich).' },
        { re: '^kubectl create deployment(?!.*dry-run)', msg: 'Ohne `--dry-run=client` würde das Deployment sofort im Cluster angelegt – du willst nur die Vorlage.' },
      ],
      hint: 'Du brauchst vier Dinge: Image, Replikas, Simulation + YAML-Ausgabe und Umleitung in die Datei.',
      explain: 'Das Ergebnis ist eine Datei, die du prüfen, anpassen und mit `kubectl create -f` bzw. `apply -f` anlegen kannst – ohne den Cluster vorher zu verändern.',
    },
    {
      id: 'm25-c3', kind: 'order', concepts: ['cli.manifest-flow'],
      prompt: 'Bringe den Werkstatt-Ablauf in die richtige Reihenfolge.',
      items: ['Vorlage mit `--dry-run=client -o yaml > datei.yaml` erzeugen', 'Datei im Editor ansehen und anpassen (z. B. `replicas`)', 'Mit `kubectl create -f datei.yaml` anlegen', 'Mit `kubectl get deployments` prüfen'],
      hint: 'Erst die Vorlage, dann Anpassung, dann Anlegen, dann Kontrolle.',
      explain: 'Generieren → Anpassen → Erzeugen → Prüfen. Der Cluster wird erst im dritten Schritt verändert.',
    },
    {
      id: 'm25-c4', kind: 'lab', concepts: ['cli.manifest-flow', 'dep.yaml', 'dep.layers'],
      prompt: 'Die Vorlage `nginx-deployment.yaml` liegt bereit (mit `cat nginx-deployment.yaml` ansehen). Lege daraus das Deployment an und prüfe es mit `kubectl get deployments`.',
      seed: { files: { 'nginx-deployment.yaml': { text: DEPLOY_YAML, kind: 'Deployment', name: 'nginx', image: 'nginx', replicas: 4 } } },
      goals: [
        { text: 'Deployment `nginx` läuft mit 4 Replikas', goal: { t: 'deploy', name: 'nginx', image: 'nginx', replicas: 4 } },
        { text: 'Du hast `kubectl get deployments` ausgeführt', goal: { t: 'ran', re: '^kubectl get (deployments?|deploy)$' } },
      ],
      solution: ['cat nginx-deployment.yaml', 'kubectl create -f nginx-deployment.yaml', 'kubectl get deployments'],
      hint: 'Aus einer Datei erzeugst du mit `-f`.',
      explain: '`kubectl create -f` legt das Deployment (und darüber ReplicaSet + 4 Pods) an. Die Replikazahl steht in der Datei – das ist der Soll-Zustand.',
    },
    {
      id: 'm25-c5', kind: 'lab', concepts: ['cli.dryrun'],
      prompt: 'Erzeuge die YAML-Vorlage für ein Deployment `web` (Image `nginx`) – so, dass **kein** Deployment im Cluster entsteht.',
      seed: {},
      goals: [
        { text: 'Du hast `kubectl create deployment web … --dry-run=client` ausgeführt', goal: { t: 'ran', re: '^kubectl create deployment web .*--dry-run=client' } },
        { text: 'Im Cluster existiert kein Deployment `web`', goal: { t: 'noDeploy', name: 'web' } },
      ],
      solution: ['kubectl create deployment web --image=nginx --dry-run=client -o yaml', 'kubectl get deployments'],
      hint: '`--dry-run=client` verhindert die Änderung am Cluster.',
      explain: 'Der Dry-Run gibt nur das Objekt aus. Mit `kubectl get deployments` kannst du kontrollieren, dass nichts angelegt wurde.',
    },
    {
      id: 'm25-c6', kind: 'classify', concepts: ['cli.manifest-flow', 'cli.dryrun'],
      prompt: 'Ordne die Befehle zu: Gibt es dafür Argumente auf der Kommandozeile – oder kommt die Beschreibung aus einer Manifest-Datei?',
      categories: ['Argumente auf der Kommandozeile', 'Manifest-Datei'],
      items: [
        { text: 'kubectl run nginx --image=nginx', cat: 0, why: 'Image und Name stehen im Befehl.' },
        { text: 'kubectl create deployment web --image=nginx', cat: 0, why: 'Alles steht im Befehl.' },
        { text: 'kubectl create -f nginx-deployment.yaml', cat: 1, why: '`-f` liest ein Manifest.' },
        { text: 'kubectl apply -f nginx-deployment.yaml', cat: 1, why: 'Deklarativ aus der Datei.' },
        { text: 'kubectl scale --replicas=6 -f replica-set-definition.yml', cat: 1, why: 'Die Datei dient nur zur Identifikation des Objekts.' },
      ],
      hint: 'Gibt es ein `-f`?',
      explain: '`-f` = Datei. Alles andere übergibst du als Argumente. Beides erzeugt Objekte; Dateien lassen sich versionieren und wiederverwenden.',
    },
  ],
  quiz: [
    {
      id: 'm25-q1', kind: 'choice', concepts: ['cli.dryrun'],
      prompt: 'Was bewirkt `--dry-run=client` bei `kubectl create deployment web --image=nginx --dry-run=client -o yaml`?',
      options: [
        { text: 'Der Befehl wird simuliert; es entsteht nichts im Cluster, die YAML-Vorlage wird ausgegeben.', why: '' },
        { text: 'Das Deployment wird erzeugt und danach sofort gelöscht.', why: 'Es wird gar nichts erzeugt.' },
        { text: 'Das Deployment entsteht mit 0 Replikas.', why: 'Es entsteht kein Objekt.' },
        { text: 'Der API-Server validiert die Anfrage und speichert sie in etcd.', why: 'Das wäre `--dry-run=server` – und auch dann wird nichts gespeichert.' },
      ],
      correct: 0, hint: 'Dry run = Probelauf.', explain: 'Probelauf lokal im Client: nur die Ausgabe, keine Änderung.',
    },
    {
      id: 'm25-q2', kind: 'multi', concepts: ['cli.manifest-flow', 'rs.scale'],
      prompt: 'Welche Aussagen sind korrekt?',
      options: [
        { text: '`kubectl create deployment … --replicas=4` ist ab Kubernetes 1.19 möglich.', correct: true, why: 'Davor musste man die Datei nachbearbeiten.' },
        { text: '`> datei.yaml` schreibt die ausgegebene Vorlage in eine Datei.', correct: true, why: 'Umleitung der Standardausgabe durch die Shell.' },
        { text: '`kubectl create -f datei.yaml` ändert ein bereits bestehendes Objekt ab.', correct: false, why: '`create` schlägt bei bestehenden Objekten mit AlreadyExists fehl. Zum Angleichen dient `apply`.' },
        { text: '`kubectl apply -f datei.yaml` legt das Objekt an oder gleicht es an die Datei an.', correct: true, why: 'Das ist der deklarative Weg.' },
      ],
      hint: 'Eine Aussage verwechselt create und apply.',
      explain: 'create = neu anlegen (Fehler, wenn vorhanden); apply = anlegen oder angleichen.',
    },
    {
      id: 'm25-q3', kind: 'fill', concepts: ['cli.manifest-flow', 'dep.yaml'],
      prompt: 'Setze den Werkstatt-Befehl zusammen.',
      template: 'kubectl create deployment --image=nginx nginx {0} --dry-run=client {1} yaml {2} nginx-deployment.yaml',
      blanks: [
        { options: ['--replicas=4', '--scale=4', '--copies 4'], correct: 0, why: '`--replicas` gibt es ab Kubernetes 1.19.' },
        { options: ['-o', '-f', '-n'], correct: 0, why: '`-o` wählt das Ausgabeformat (`-o yaml`).' },
        { options: ['>', '|', '<'], correct: 0, why: '`>` leitet die Ausgabe in eine Datei um.' },
      ],
      hint: 'Anzahl · Ausgabeformat · Umleitung.',
      explain: 'Replikazahl, Ausgabeformat YAML, Umleitung in die Datei – danach anpassen und mit `create -f` anlegen.',
    },
  ],
  reward: { xp: 90, credits: 30, item: 'Schablonen-Presse', lore: 'Die Presse stanzt Manifest um Manifest in die Werkbank, fehlerfrei und eingerückt. Die Werkstatt wird zum Labor – und plötzlich blinkt die Hauptleitung: Alle Bänder der Foundry melden gleichzeitig Störungen. Der Wächter der Kapseln erwacht.' },
  summary: [
    '`kubectl run … --dry-run=client -o yaml` und `kubectl create deployment … --dry-run=client -o yaml` erzeugen Vorlagen ohne Änderung am Cluster.',
    'Ablauf: generieren (`> datei.yaml`) → anpassen → `kubectl create -f` / `apply -f` → prüfen.',
    '`--replicas` beim `create deployment` ab 1.19. `create` schlägt bei Vorhandenem fehl, `apply` gleicht an.',
  ],
}
