import type { Mission } from '../../core/types'

const SHOP: { name: string; image: string; labels: Record<string, string> }[] = [
  { name: 'frontend-1', image: 'nginx', labels: { app: 'shop', tier: 'front', env: 'prod' } },
  { name: 'frontend-2', image: 'nginx', labels: { app: 'shop', tier: 'front', env: 'dev' } },
  { name: 'backend-1', image: 'nginx', labels: { app: 'shop', tier: 'back', env: 'prod' } },
  { name: 'cache-1', image: 'nginx', labels: { app: 'cache', env: 'prod' } },
]

export const m52: Mission = {
  id: 'm-5-2', zoneId: 'z05', order: 2, title: 'Labels und Selektoren: Ordnung im Hangar', sourceId: '2.2', difficulty: 2, minutes: 20,
  alert: 'ORBITAL-WERFT · 400 Pods, 60 Services, 30 Deployments – und kein System. Jemand soll „alle Frontend-Pods der Produktion“ neu starten. Wie findest du sie?',
  briefing: 'Labels sind das Ordnungssystem von Kubernetes – und der Kleber, der Objekte miteinander verbindet. Du lernst Aufbau und Regeln von Labels, die Selektor-Syntax in kubectl und in Manifesten, den Unterschied zu Annotations und die klassischen Fallen bei Selektoren.',
  concepts: [
    { id: 'label.basics', title: 'Labels: Schlüssel-Wert-Paare zum Ordnen', skill: 'configuration', summary: 'Labels sind beliebige Schlüssel-Wert-Paare an Objekten (Pods, Nodes, Services …). Sie sind identifizierende Metadaten: Wertvoll zum Gruppieren und Auswählen. Syntax: Schlüssel mit optionalem Präfix, max. 63 Zeichen pro Teil, alphanumerisch plus `-`, `_`, `.`.' },
    { id: 'label.selectors', title: 'Selektoren: Gleichheit und Mengen', skill: 'configuration', summary: 'Gleichheitsbasiert: `key=value`, `key!=value`; mengenbasiert: `key in (a,b)`, `key notin (a,b)`, `key`, `!key`. Mehrere Bedingungen (Komma) sind UND-verknüpft. kubectl nutzt `-l`; Manifeste nutzen `matchLabels` und `matchExpressions`.' },
    { id: 'label.links', title: 'Labels verbinden Objekte', skill: 'configuration', summary: 'ReplicaSet/Deployment und Service wählen Pods über Selektoren aus. Im Pod-Template müssen die Labels zum Selektor passen; Labels am Objekt selbst (metadata.labels) sind unabhängig von den Pod-Labels im Template.' },
    { id: 'label.annotations', title: 'Annotations: nicht-identifizierende Metadaten', skill: 'configuration', summary: 'Annotations speichern Zusatzinfos (Build-Version, Tool-Daten, Kontakt). Sie sind für Selektoren nicht nutzbar; Werte müssen Strings sein (`"1.34"`, nicht 1.34).' },
    { id: 'label.cli', title: 'Labels mit kubectl', skill: 'operations', summary: '`kubectl get pods --show-labels`, `-l SELEKTOR`, `kubectl label pod NAME k=v` (`--overwrite` zum Ändern, `k-` zum Entfernen).' },
  ],
  theory: [
    {
      title: 'Labels: ein Ordnungssystem', level: 'basics',
      blocks: [
        { t: 'callout', kind: 'why', title: 'Das Problem', md: 'In einem Cluster liegen schnell Hunderte oder Tausende Objekte: Pods, Services, ReplicaSets, Deployments. Kubernetes kennt von sich aus **keine Ordnung** außer Namen. Du brauchst eine Möglichkeit zu sagen: „alle Pods der Shop-Anwendung“, „alles in Produktion“, „nur das Frontend“. Das leisten **Labels** – beliebige Schlüssel-Wert-Paare an Objekten, nach denen man filtern kann.' },
        { t: 'code', lang: 'yaml', code: 'metadata:\n  name: frontend-1\n  labels:\n    app: shop\n    tier: front\n    env: prod' },
        { t: 'compare', head: ['', 'Label', 'Annotation'], rows: [
          ['Zweck', 'Objekte **identifizieren und auswählen**', 'Zusätzliche **Informationen** (Build, Tool, Kontakt)'],
          ['Selektierbar?', '**Ja** (Selektoren, kubectl `-l`)', '**Nein**'],
          ['Wert', 'kurz, strenges Format', 'beliebige Strings, auch lang (bis zu 256 KiB gesamt)'],
          ['Beispiel', '`app: shop`', '`buildversion: "1.34"`, `contact: team-shop@example.com`'],
        ] },
        { t: 'callout', kind: 'internal', title: 'Regeln für Labels', md: 'Schlüssel: optionales **Präfix** (DNS-Name, z. B. `example.com/`) plus **Name**; Name und Wert höchstens **63 Zeichen**, Anfang und Ende alphanumerisch, dazwischen auch `-`, `_`, `.`. Das Präfix `kubernetes.io/` und `k8s.io/` ist für das System reserviert. Werte dürfen leer sein.' },
      ],
    },
    {
      title: 'Selektoren: auswählen statt aufzählen', level: 'basics',
      blocks: [
        { t: 'compare', head: ['Art', 'Beispiel', 'Bedeutung'], rows: [
          ['Gleichheit', '`env=prod` (auch `==`)', 'Label hat genau diesen Wert'],
          ['Ungleichheit', '`tier!=back`', 'Label fehlt **oder** hat einen anderen Wert'],
          ['Menge: in', '`env in (prod,qa)`', 'Wert ist einer der genannten'],
          ['Menge: notin', '`env notin (dev)`', 'Wert nicht genannt (oder Label fehlt)'],
          ['Existenz', '`tier` / `!tier`', 'Label vorhanden / nicht vorhanden'],
        ] },
        { t: 'code', lang: 'bash', code: 'kubectl get pods --show-labels\nkubectl get pods -l app=shop\nkubectl get pods -l app=shop,tier=front          # UND\nkubectl get pods -l \'env in (prod,qa),tier!=back\'\nkubectl get nodes -l size=Large' },
        { t: 'callout', kind: 'pitfall', title: 'Mehrere Bedingungen = UND', md: 'Das Komma ist ein **UND**. Ein „ODER“ über verschiedene Schlüssel gibt es in Selektoren nicht – nutze `in (…)` für mehrere Werte **eines** Schlüssels. Und Vorsicht mit `!=`: Objekte **ohne** das Label zählen ebenfalls als „ungleich“.' },
        { t: 'diagram', id: 'kubectl-lab', variant: 'empty', caption: 'Lege Pods an (`kubectl run a --image=nginx`), vergib Labels (`kubectl label pod a tier=front`) und filtere mit `-l`.' },
      ],
    },
    {
      title: 'Labels verbinden Objekte', level: 'basics',
      blocks: [
        { t: 'code', lang: 'yaml', caption: 'simple-webapp.yaml (korrigierte Fassung der Quelle)', code: 'apiVersion: apps/v1\nkind: ReplicaSet\nmetadata:\n  name: simple-webapp\n  labels:                  # Labels des ReplicaSets selbst\n    app: App1\n    function: Front-end\n  annotations:             # nur Information, nicht selektierbar\n    buildversion: "1.34"\nspec:\n  replicas: 3\n  selector:\n    matchLabels:           # welche Pods gehören dazu?\n      app: App1\n  template:\n    metadata:\n      labels:              # Labels der Pods (müssen zum Selektor passen)\n        app: App1\n        function: Front-end\n    spec:\n      containers:\n      - name: simple-webapp\n        image: simple-webapp:21' },
        { t: 'callout', kind: 'source', title: 'Präzisierung zur Quelle', md: 'In der Quelle sind zwei Dinge fehlerhaft: (1) `template` steht auf der falschen Ebene – es gehört **unter `spec`** (auf eine Ebene mit `replicas` und `selector`). (2) `buildversion: 1.34` ist eine **Zahl**; Annotation-Werte müssen **Strings** sein – schreibe `"1.34"`, sonst lehnt der API-Server das Manifest ab. Außerdem: Die Quelle sagt nur „mit `-l` filtern“; das Flag funktioniert für fast alle Ressourcen und akzeptiert auch Mengen-Selektoren.' },
        { t: 'callout', kind: 'internal', title: 'Drei Stellen für Labels', md: '`metadata.labels` am ReplicaSet beschreibt das **ReplicaSet**. `template.metadata.labels` beschreibt die **Pods**, die es erzeugt. `spec.selector` legt fest, **welche Pods** das ReplicaSet als seine eigenen ansieht – und muss auf die Pod-Labels passen, sonst lehnt der API-Server das Manifest ab (apps/v1). Dasselbe Muster nutzt ein Service (Sektor 3): `selector` auf Pod-Labels.' },
        { t: 'callout', kind: 'best', title: 'Empfohlene Labels', md: 'Kubernetes empfiehlt gemeinsame Labels, z. B. `app.kubernetes.io/name`, `app.kubernetes.io/instance`, `app.kubernetes.io/version`, `app.kubernetes.io/component`. Einheitliche Namen erleichtern Werkzeuge und Dashboards.' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm52-c1', kind: 'lab', concepts: ['label.cli', 'label.selectors'],
      prompt: 'Im Cluster laufen vier Pods. Zeige zuerst alle Labels (`kubectl get pods --show-labels`) und liste dann **nur die Pods der Produktion im Frontend** auf: `app=shop`, `tier=front` **und** `env=prod`.',
      seed: { barePods: SHOP },
      goals: [
        { text: 'Du hast die Labels angezeigt (`--show-labels`)', goal: { t: 'ran', re: '^kubectl get pods? --show-labels$' } },
        { text: 'Du hast mit einem Selektor `app=shop,tier=front,env=prod` gefiltert', goal: { t: 'ran', re: '^kubectl get pods? (-l|--selector)[= ]app=shop,(tier=front,env=prod|env=prod,tier=front)( --show-labels)?$' } },
      ],
      solution: ['kubectl get pods --show-labels', 'kubectl get pods -l app=shop,tier=front,env=prod'],
      hint: 'Mehrere Bedingungen werden durch Kommas getrennt (UND-verknüpft).',
      explain: '`-l a=1,b=2` filtert mit UND. So landest du bei genau `frontend-1`.',
    },
    {
      id: 'm52-c2', kind: 'lab', concepts: ['label.cli', 'label.links'],
      prompt: '`frontend-2` (aktuell `env=dev`) wurde getestet und geht in Produktion. Ändere das Label auf `env=prod` (Achtung: ein vorhandener Wert braucht `--overwrite`). Entferne außerdem das Label `tier` vom Pod `cache-1` – es gehört dort nicht hin – und prüfe das Ergebnis.',
      seed: { barePods: [...SHOP.slice(0, 3), { name: 'cache-1', image: 'nginx', labels: { app: 'cache', env: 'prod', tier: 'front' } }] },
      goals: [
        { text: '`frontend-2` hat `env=prod`', goal: { t: 'podLabel', pod: 'frontend-2', key: 'env', value: 'prod' } },
        { text: '`cache-1` hat kein Label `tier` mehr', goal: { t: 'podLabel', pod: 'cache-1', key: 'tier', value: null } },
      ],
      solution: ['kubectl label pod frontend-2 env=prod --overwrite', 'kubectl label pod cache-1 tier-', 'kubectl get pods --show-labels'],
      hint: 'Ändern: `kubectl label pod NAME key=wert --overwrite`. Entfernen: der Schlüssel mit angehängtem Minus.',
      explain: 'Ohne `--overwrite` lehnt kubectl das Überschreiben ab. `tier-` entfernt das Label.',
    },
    {
      id: 'm52-c3', kind: 'terminal', concepts: ['label.selectors', 'label.cli'],
      prompt: 'Liste alle Pods von `app=shop`, die **nicht** zum Backend (`tier=back`) gehören – in einem Befehl.',
      accept: ['^kubectl get pods? (-l|--selector)[= ]["\']?app=shop,tier!=back["\']?$', '^kubectl get pods? (-l|--selector)[= ]["\']?tier!=back,app=shop["\']?$'],
      example: "kubectl get pods -l 'app=shop,tier!=back'",
      output: 'NAME         READY   STATUS    RESTARTS   AGE\nfrontend-1   1/1     Running   0          5m\nfrontend-2   1/1     Running   0          5m',
      near: [{ re: 'tier=front', msg: 'Das trifft nur Pods mit `tier=front` – ein Pod ganz ohne `tier`-Label würde fehlen. „Nicht Backend“ heißt `tier!=back`.' }, { re: 'tier=!back|tier!back|NOT', msg: 'Die Syntax für „nicht gleich“ ist `tier!=back`.' }],
      hint: 'Gleichheit `=`, Ungleichheit `!=`, UND mit Komma.',
      explain: '`-l \'app=shop,tier!=back\'`. Das Komma ist UND; `!=` schließt auch Pods ohne `tier`-Label ein.',
    },
    {
      id: 'm52-c4', kind: 'terminal', concepts: ['label.selectors', 'label.cli'],
      prompt: 'Zeige Pods, deren `env` entweder `prod` **oder** `qa` ist, mit einem **mengenbasierten** Selektor.',
      accept: ['^kubectl get pods? (-l|--selector)[= ]["\']?env in \\(prod, ?qa\\)["\']?$', '^kubectl get pods? (-l|--selector)[= ]["\']?env in \\(qa, ?prod\\)["\']?$'],
      example: "kubectl get pods -l 'env in (prod,qa)'",
      output: 'NAME         READY   STATUS    RESTARTS   AGE\nfrontend-1   1/1     Running   0          5m\nbackend-1    1/1     Running   0          5m\ncache-1      1/1     Running   0          5m',
      near: [{ re: 'env=prod,env=qa', msg: 'Das Komma ist ein UND: Ein Pod kann nicht gleichzeitig `env=prod` und `env=qa` haben. Verwende `in (prod,qa)`.' }, { re: 'env=prod\\|qa', msg: 'Ein „oder“ mit `|` gibt es nicht. Mengen schreibst du als `env in (prod,qa)`.' }],
      hint: 'Wortoperator `in` mit Klammern.',
      explain: 'Mengenbasiert: `env in (prod,qa)`. Für ein ODER über Werte desselben Schlüssels.',
    },
    {
      id: 'm52-c5', kind: 'classify', concepts: ['label.annotations', 'label.basics'],
      prompt: 'Label oder Annotation? Ordne die Informationen zu.',
      categories: ['Label', 'Annotation'],
      items: [
        { text: 'app=shop (alle Pods der Anwendung auswählen)', cat: 0, why: 'Auswahl braucht ein Label.' },
        { text: 'env=prod (Produktions-Pods filtern)', cat: 0, why: 'Filterbar: Label.' },
        { text: 'buildversion: "1.34" (informativ)', cat: 1, why: 'Reine Information, nicht zum Auswählen.' },
        { text: 'Kontakt des verantwortlichen Teams (E-Mail)', cat: 1, why: 'Zu lang/offen und nicht zur Selektion gedacht.' },
        { text: 'Der Service soll genau diese Pods erreichen', cat: 0, why: 'Services wählen per Label-Selektor.' },
        { text: 'Link zum Build-Protokoll der CI', cat: 1, why: 'Informationsfeld, keine Auswahl.' },
      ],
      hint: 'Wonach soll man später filtern oder auswählen?',
      explain: 'Labels = identifizieren und auswählen; Annotations = zusätzliche, beschreibende Daten.',
    },
    {
      id: 'm52-c6', kind: 'yaml', concepts: ['label.links', 'label.annotations', 'label.selectors'],
      prompt: 'Dieses ReplicaSet wird abgelehnt bzw. würde keine Pods verwalten. Finde die drei Fehler.',
      code: 'apiVersion: apps/v1\nkind: ReplicaSet\nmetadata:\n  name: simple-webapp\n  annotations:\n    buildversion: 1.34\nspec:\n  replicas: 3\n  selector:\n    matchLabel:\n      app: App1\n  template:\n    metadata:\n      labels:\n        app: App2\n    spec:\n      containers:\n      - name: simple-webapp\n        image: simple-webapp:21',
      bugs: [
        { line: 6, why: 'Annotation-Werte müssen Strings sein: `"1.34"` in Anführungszeichen.', fixes: ['    buildversion: 1.34', '    buildversion: "1.34"', '    buildversion: [1.34]'], fix: 1 },
        { line: 10, why: 'Das Feld heißt `matchLabels` (Plural).', fixes: ['    matchLabel:', '    matchLabels:', '    labels:'], fix: 1 },
        { line: 14, why: 'Die Pod-Labels im Template müssen zum Selektor passen: `app: App1`.', fixes: ['        app: App2', '        app: App1', '        app: app1'], fix: 1 },
      ],
      hint: 'Typ des Annotation-Werts, Feldname des Selektors, Übereinstimmung Selektor ↔ Template-Labels.',
      explain: 'String-Annotation, `matchLabels`, und Template-Labels = Selektor. Sonst verwaltet das ReplicaSet seine Pods nicht (bzw. der API-Server lehnt es ab).',
    },
  ],
  quiz: [
    {
      id: 'm52-q1', kind: 'diagnose', concepts: ['label.selectors', 'label.links', 'label.cli'],
      prompt: 'Der Service `shop` leitet nur auf 2 statt 3 Pods weiter. Finde den Grund.',
      scenario: 'Das Deployment `shop` hat 3 Replikas, alle `Running`. Der Service `shop` hat Selektor `app=shop`, `kubectl get endpoints shop` zeigt aber nur zwei Adressen.',
      needClues: 2,
      commands: [
        { label: 'kubectl get pods --show-labels', re: '^kubectl get pods? --show-labels$', out: 'NAME         READY   STATUS    LABELS\nshop-1       1/1     Running   app=shop,tier=front\nshop-2       1/1     Running   app=shop,tier=front\nshop-3       1/1     Running   App=shop,tier=front', clue: true },
        { label: 'kubectl get pods -l app=shop', re: '^kubectl get pods? (-l|--selector)[= ]app=shop$', out: 'NAME     READY   STATUS    AGE\nshop-1   1/1     Running   10m\nshop-2   1/1     Running   10m', clue: true },
        { label: 'kubectl describe svc shop', re: '^kubectl describe (svc|service) shop$', out: 'Name:      shop\nSelector:  app=shop\nEndpoints: 10.244.1.3:80,10.244.2.4:80', clue: true },
        { label: 'kubectl get nodes', re: '^kubectl get nodes?$', out: 'NAME   STATUS   ROLES   AGE\nw-01   Ready    <none>  2d' },
      ],
      question: 'Was ist passiert?',
      options: [
        { text: '`shop-3` trägt das Label `App=shop` (großes A). Label-Schlüssel sind **case-sensitiv** – der Selektor `app=shop` trifft den Pod nicht.', why: '' },
        { text: 'Der dritte Pod ist nicht Ready.', why: 'Er ist `Running (1/1)`; er fehlt wegen des Labels.' },
        { text: 'Ein Service darf höchstens zwei Pods haben.', why: 'Es gibt kein solches Limit.' },
        { text: 'Der Service sollte vom Typ NodePort sein.', why: 'Der Typ beeinflusst die Endpoints nicht.' },
      ],
      correct: 0, hint: 'Vergleiche die Schreibweise der Labels.', explain: 'Labels sind case-sensitiv. Dass der dritte Pod fehlt, zeigt `-l app=shop`. Das Label korrigieren (`kubectl label pod shop-3 App- app=shop`) und – wichtiger – die Quelle in der Pod-Vorlage beheben, sonst steckt der Fehler im nächsten Pod wieder.',
    },
    {
      id: 'm52-q2', kind: 'multi', concepts: ['label.selectors', 'label.annotations'],
      prompt: 'Welche Aussagen sind richtig?',
      options: [
        { text: 'Mehrere durch Komma getrennte Bedingungen in `-l` sind UND-verknüpft.', correct: true, why: 'Es gibt kein ODER über verschiedene Schlüssel.' },
        { text: '`tier!=back` trifft auch Pods, die gar kein `tier`-Label haben.', correct: true, why: 'Fehlendes Label zählt als „ungleich“.' },
        { text: 'Annotations lassen sich mit `-l` filtern.', correct: false, why: 'Nur Labels sind selektierbar.' },
        { text: 'Der Wert einer Annotation darf eine Zahl ohne Anführungszeichen sein.', correct: false, why: 'Annotation-Werte sind Strings.' },
      ],
      hint: 'Zwei Aussagen beschreiben Selektor-Eigenheiten, zwei Verwechslungen mit Annotations.',
      explain: 'Komma = UND, `!=` schließt fehlende Labels ein, Annotations sind nicht selektierbar und string-wertig.',
    },
    {
      id: 'm52-q3', kind: 'choice', concepts: ['label.links', 'label.basics'],
      prompt: 'Du ergänzt das Label `env: prod` nur unter `metadata.labels` eines Deployments (nicht im Pod-Template). Was ist die Folge?',
      options: [
        { text: 'Das Deployment trägt das Label, die Pods nicht – `kubectl get pods -l env=prod` findet sie nicht.', why: '' },
        { text: 'Alle Pods erhalten das Label automatisch.', why: 'Pod-Labels kommen aus `template.metadata.labels`.' },
        { text: 'Der API-Server lehnt das Deployment ab.', why: 'Zusätzliche Labels am Deployment sind erlaubt.' },
        { text: 'Das Deployment wird nicht mehr ausgerollt.', why: 'Das Rollout ist unabhängig davon.' },
      ],
      correct: 0, hint: 'Wo stehen die Pod-Labels?', explain: '`metadata.labels` gehört dem Deployment, `spec.template.metadata.labels` den Pods. Nur der Selektor muss auf die Template-Labels passen.',
    },
  ],
  reward: { xp: 150, credits: 45, item: 'Etikettiergerät', lore: 'Jeder Container im Hangar trägt jetzt ein Etikett – und du kannst mit einer einzigen Zeile ganze Flotten ansprechen. Doch auf Dock 3 blinkt ein schwarzes Siegel: Dieses Dock nimmt keine fremden Pods mehr an.' },
  summary: [
    'Labels = identifizierende Schlüssel-Wert-Paare zum Auswählen; Annotations = nicht selektierbare Zusatzinformationen (Strings).',
    'Selektoren: `a=b`, `a!=b`, `a in (x,y)`, `a notin (…)`, `a`, `!a`. Komma = UND. kubectl: `-l`, `--show-labels`, `kubectl label … (--overwrite, key-)`.',
    'ReplicaSet/Deployment/Service wählen Pods über `selector`; Template-Labels müssen passen; Labels sind case-sensitiv.',
  ],
}
