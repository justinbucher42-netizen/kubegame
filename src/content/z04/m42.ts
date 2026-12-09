import type { Mission } from '../../core/types'

const WEB = (rep: string) => `apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: web\nspec:\n${rep}  selector:\n    matchLabels:\n      app: web\n  template:\n    metadata:\n      labels:\n        app: web\n    spec:\n      containers:\n      - name: nginx\n        image: nginx:1.19\n`

export const m42: Mission = {
  id: 'm-4-2', zoneId: 'z04', order: 2, title: 'kubectl apply: Der Drei-Wege-Vergleich', sourceId: '1.18', difficulty: 4, minutes: 25,
  alert: 'WERKSTATT-DISTRIKT · Nach dem Deploy steht „replicas“ plötzlich wieder auf 3 – obwohl der Autoscaler gerade auf 8 hochgefahren hatte. Und ein Feld, das niemand mehr will, bleibt trotzdem im Cluster.',
  briefing: 'apply ist klüger als „Datei überschreibt alles“. Es vergleicht **drei** Dinge: deine Datei, das Live-Objekt und die zuletzt angewendete Konfiguration. Daraus folgt, wann ein Feld gesetzt, gelöscht oder in Ruhe gelassen wird – und warum manche Handänderung verschwindet und andere bleibt.',
  concepts: [
    { id: 'apply.three-way', title: 'Drei Quellen: lokal, live, last-applied', skill: 'operations', summary: '`kubectl apply` vergleicht die lokale Datei, das Live-Objekt und die zuletzt angewendete Konfiguration (Annotation `kubectl.kubernetes.io/last-applied-configuration`).' },
    { id: 'apply.rules', title: 'Die Entscheidungsregeln', skill: 'operations', summary: 'Feld in lokaler Datei: Live := lokal. Feld nicht lokal, aber im last-applied: aus Live löschen. Weder lokal noch im last-applied: Live-Wert bleibt.' },
    { id: 'apply.annotation', title: 'Die last-applied-Annotation', skill: 'operations', summary: '`apply` speichert die angewendete Konfiguration als JSON in der Annotation. `kubectl create` setzt sie nicht (außer mit `--save-config`) – `apply` auf so ein Objekt warnt und legt sie nachträglich an.' },
    { id: 'apply.pitfalls', title: 'Fallen und moderne Alternativen', skill: 'operations', summary: 'Mischen von imperativen Änderungen und `apply` führt zu Überraschungen (`replicas` bei HPA). Server-Side Apply (Field Management) ist die modernere Alternative zum Client-Side-Apply der Quelle.' },
  ],
  theory: [
    {
      title: 'Warum drei Quellen?', level: 'basics',
      blocks: [
        { t: 'callout', kind: 'why', title: 'Das Problem', md: 'Würde `apply` einfach alles aus deiner Datei über das Live-Objekt schreiben, wäre es ein `replace`: Felder, die **andere** gesetzt haben (z. B. der Autoscaler die Replikazahl oder ein Admission-Controller Zusatzdaten), gingen verloren. Würde es nur Neues setzen, könntest du **nie ein Feld wieder entfernen**. Um beides richtig zu machen, braucht es eine Erinnerung daran, **was du zuletzt gesagt hast**.' },
        { t: 'compare', head: ['Quelle', 'Was ist das?'], rows: [
          ['① Lokale Konfigurationsdatei', 'Dein YAML/JSON: der **gewünschte** Zustand'],
          ['② Live-Objekt', 'Das Objekt im Cluster **jetzt** (inkl. Status und Fremdänderungen)'],
          ['③ Last-applied-Konfiguration', 'Was du beim **letzten `apply`** geschickt hast – als Annotation am Objekt gespeichert'],
        ] },
        { t: 'text', md: 'Die Annotation heißt **`kubectl.kubernetes.io/last-applied-configuration`** und enthält die zuletzt angewendete Konfiguration als **JSON** (deine YAML-Datei wird beim Anwenden in JSON übersetzt). Sie ist die Erinnerung, mit der `apply` erkennt: „Dieses Feld habe ich früher selbst gesetzt – und jetzt steht es nicht mehr in der Datei.“' },
        { t: 'code', lang: 'bash', code: 'kubectl apply -f web.yml\nkubectl get deployment web -o yaml     # metadata.annotations → last-applied-configuration' },
      ],
    },
    {
      title: 'Die Regeln im Experiment', level: 'basics',
      blocks: [
        { t: 'diagram', id: 'apply-merge', caption: 'Wähle ein Szenario oder stelle die drei Quellen selbst ein – die Aktion folgt den Regeln der Quelle.' },
        { t: 'compare', head: ['Feld in lokaler Datei', 'Feld live', 'Feld in last-applied', 'Aktion'], rows: [
          ['ja', 'ja', '–', 'Live := lokaler Wert'],
          ['ja', 'nein', '–', 'Live := lokaler Wert (Feld wird ergänzt)'],
          ['nein', '–', 'ja', 'Feld aus Live **löschen**'],
          ['nein', '–', 'nein', '**Nichts tun** – Live-Wert bleibt'],
        ] },
        { t: 'text', md: 'Das gilt für einfache Felder (`replicas`, `image`) wie für verschachtelte Strukturen (Maps wie `labels`): Jede **Taste** wird einzeln betrachtet. Für Listen (z. B. `containers`) gelten besondere Merge-Regeln (strategic merge patch mit Schlüssel wie `name`); die Quelle geht darauf nicht ein.' },
        { t: 'callout', kind: 'pitfall', title: 'Handskalierung wird überschrieben', md: 'Steht `replicas: 3` in deiner Datei und jemand skaliert live auf 5, setzt das nächste `apply` wieder **3** (Regel 1). Das ist gewollt – die Datei ist die Wahrheit – kann aber im Betrieb überraschen. Willst du die Replikazahl von außen steuern (HPA), **lass `replicas` aus dem Manifest weg**.' },
        { t: 'callout', kind: 'pitfall', title: 'replicas entfernen setzt auf 1 zurück', md: 'Entfernst du `replicas` aus einer **früher angewendeten** Datei, steht es im last-applied, aber nicht mehr lokal → Regel 3: es wird aus Live gelöscht und der **Standardwert 1** gilt. Beim Umzug auf einen HPA kann das kurz alle Replikate bis auf eins beenden. Prüfe vorher mit `kubectl diff`, plane den Wechsel (z. B. erst HPA aktivieren, dann Feld entfernen) und kontrolliere das Ergebnis.' },
      ],
    },
    {
      title: 'Update im Detail: Image 1.18 → 1.19', level: 'basics',
      blocks: [
        { t: 'steps', steps: [
          { title: 'Datei ändern', md: 'In der lokalen Datei wird `image: nginx:1.18` zu `nginx:1.19`.' },
          { title: 'Vergleich mit Live', md: 'Das Image im Live-Objekt unterscheidet sich → das Live-Objekt wird aktualisiert (Regel 1). Der Deployment-Controller startet einen **Rolling Update** (Sektor 2).' },
          { title: 'last-applied aktualisieren', md: 'Die Annotation wird auf den neuen lokalen Stand gesetzt, damit sie **immer aktuell** ist und der nächste Vergleich stimmt.' },
        ] },
        { t: 'callout', kind: 'source', title: 'Präzisierung zur Quelle', md: 'Die Quelle sagt, die YAML-Datei werde in JSON umgewandelt und als last-applied gespeichert – das gilt für `kubectl apply` (Client-Side Apply). Zudem erwähnt sie, dass der Prozess **nur für `apply`** gilt, nicht für `create` oder `replace`: Diese Befehle **schreiben die Annotation nicht** (außer `create --save-config`). Genau deshalb ist das **Mischen** von `create`/`replace`/`edit` und `apply` riskant.' },
        { t: 'code', lang: 'bash', code: 'kubectl create -f web.yml --save-config    # legt an UND schreibt die Annotation\nkubectl apply -f web.yml                   # funktioniert danach ohne Warnung' },
      ],
    },
    {
      title: 'Grenzen und moderne Alternative', level: 'advanced',
      blocks: [
        { t: 'callout', kind: 'pitfall', title: 'Warnung bei fehlender Annotation', md: 'Wendest du `apply` auf ein per `kubectl create` angelegtes Objekt an, meldet kubectl: *„resource … is missing the kubectl.kubernetes.io/last-applied-configuration annotation … The missing annotation will be patched automatically.“* Es funktioniert, aber der erste Vergleich kennt keine „früheren“ Felder – nichts wird gelöscht, bis die Annotation einmal geschrieben wurde.' },
        { t: 'callout', kind: 'internal', title: 'Grenzen der Annotation', md: 'Die Annotation liegt im Objekt selbst (und damit in etcd). Annotationen sind auf **insgesamt 256 KiB** begrenzt; sehr große Manifeste (große ConfigMaps) sprengen dieses Limit – dafür gibt es `--server-side`.' },
        { t: 'callout', kind: 'best', title: 'Server-Side Apply (über die Quelle hinaus)', md: 'Seit Kubernetes 1.22 stabil: `kubectl apply --server-side`. Hier verfolgt der **API-Server** pro Feld, wer es verwaltet (**Field Manager**, `managedFields`), und erkennt **Konflikte** zwischen mehreren Akteuren (z. B. Pipeline und HPA) – statt einer Annotation. Für viele Teams und Controller ist das die robustere Lösung; der Client-Side-Apply der Quelle bleibt der Standard von `kubectl apply`. Wichtig: Beide Verfahren nicht für dieselben Felder mischen, ohne zu prüfen.' },
        { t: 'callout', kind: 'source', title: 'Zur Quelle', md: 'Die Quelle beschreibt ausschließlich Client-Side Apply. Das ist weiterhin korrekt für den Standard-`kubectl apply` und für das Verständnis der Regeln; Server-Side Apply ist ein ergänzendes, im Spiel nicht vertieftes Thema.' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm42-c1', kind: 'classify', concepts: ['apply.rules', 'apply.three-way'],
      prompt: 'Was macht `kubectl apply` in diesem Fall mit dem Feld? Ordne die Situationen zu.',
      categories: ['Live := lokaler Wert', 'Aus Live löschen', 'Live-Wert bleibt'],
      items: [
        { text: 'Feld steht in der Datei, Live-Wert weicht ab', cat: 0, why: 'Die Datei gewinnt.' },
        { text: 'Feld steht in der Datei, existiert live noch nicht', cat: 0, why: 'Es wird ergänzt.' },
        { text: 'Feld fehlt in der Datei, stand aber im last-applied', cat: 1, why: 'Du hast es bewusst entfernt – apply löscht es live.' },
        { text: 'Feld fehlt in der Datei und fehlt im last-applied (z. B. vom HPA gesetzt)', cat: 2, why: 'Das Manifest hat es nie verwaltet.' },
        { text: 'Feld steht in der Datei und stimmt mit Live überein', cat: 0, why: 'Ergebnis unverändert (`unchanged`), das last-applied wird aktualisiert.' },
      ],
      hint: 'Frage dich: Kennt die Datei das Feld? Kannte es das last-applied?',
      explain: 'lokal ja → Datei gewinnt; lokal nein + last-applied ja → löschen; lokal nein + last-applied nein → in Ruhe lassen.',
    },
    {
      id: 'm42-c2', kind: 'lab', concepts: ['apply.rules', 'apply.three-way', 'decl.drift'],
      prompt: 'Die Datei `web.yml` sagt `replicas: 3`. Wende sie an. Ein Kollege skaliert danach live auf 5 (`kubectl scale deployment web --replicas=5`). Du wendest die Datei erneut an – und stellst den Soll-Zustand wieder her. Prüfe zwischendurch mit `kubectl get deployment web`.',
      seed: { files: { 'web.yml': { text: WEB('  replicas: 3\n'), kind: 'Deployment' } } },
      goals: [
        { text: 'Du hast die Handskalierung auf 5 ausgeführt (`scale … --replicas=5`)', goal: { t: 'peak', deploy: 'web', n: 5 } },
        { text: 'Das Deployment steht wieder auf 3 Replikas (Datei gewinnt)', goal: { t: 'deploy', name: 'web', replicas: 3 } },
      ],
      solution: ['kubectl apply -f web.yml', 'kubectl scale deployment web --replicas=5', 'kubectl get deployment web', 'kubectl apply -f web.yml', 'kubectl get deployment web'],
      hint: 'Datei anwenden, skalieren, dieselbe Datei erneut anwenden.',
      explain: '`replicas` steht in der Datei → Regel 1: Live := 3. Die Handänderung geht verloren. Genau deshalb sollte man bei einem HPA `replicas` im Manifest weglassen.',
    },
    {
      id: 'm42-c3', kind: 'lab', concepts: ['apply.rules', 'apply.pitfalls'],
      prompt: 'Diese Datei besitzt **kein** `replicas`-Feld (ein HPA soll skalieren). Wende `web.yml` an, skaliere live auf 5 (stellvertretend für den HPA) und wende die Datei **noch einmal** an. Beobachte, dass die 5 **bleiben** – das Manifest kennt das Feld nicht.',
      seed: { files: { 'web.yml': { text: WEB(''), kind: 'Deployment' } } },
      goals: [
        { text: 'Das Deployment hat 5 Replikas (Live-Wert blieb erhalten)', goal: { t: 'deploy', name: 'web', replicas: 5 } },
        { text: 'Du hast `apply` mindestens zweimal ausgeführt', goal: { t: 'ran', re: '^kubectl apply -f web\\.yml$' } },
      ],
      solution: ['kubectl apply -f web.yml', 'kubectl scale deployment web --replicas=5', 'kubectl apply -f web.yml', 'kubectl get deployment web'],
      hint: 'Die Reihenfolge: apply → scale → apply.',
      explain: '`replicas` fehlt lokal und im last-applied → Regel 4: Live-Wert bleibt. So koexistieren Manifest und HPA.',
    },
    {
      id: 'm42-c4', kind: 'lab', concepts: ['apply.annotation', 'apply.pitfalls', 'decl.apply'],
      prompt: 'Das Deployment wurde früher per `kubectl create -f web.yml` angelegt (ohne Annotation). Prüfe mit `kubectl get deployment web -o yaml`, dass keine last-applied-Annotation existiert, wende dann `apply` an – beobachte die **Warnung** – und kontrolliere erneut: Jetzt ist die Annotation da.',
      seed: { files: { 'web.yml': { text: WEB('  replicas: 3\n'), kind: 'Deployment' } } },
      goals: [
        { text: 'Das Objekt trägt jetzt die last-applied-Annotation', goal: { t: 'annotated', name: 'web', has: true } },
        { text: 'Du hast das Objekt per `get … -o yaml` inspiziert', goal: { t: 'ran', re: '^kubectl get deployment web -o yaml$' } },
      ],
      solution: ['kubectl create -f web.yml', 'kubectl get deployment web -o yaml', 'kubectl apply -f web.yml', 'kubectl get deployment web -o yaml'],
      hint: 'Erst `create -f` (imperativ), dann `get … -o yaml`, dann `apply -f`.',
      explain: '`create` schreibt keine Annotation (außer mit `--save-config`). Das nachfolgende `apply` warnt und legt sie an. Besser: Objekte von Anfang an mit `apply` erzeugen.',
    },
    {
      id: 'm42-c5', kind: 'yaml', concepts: ['apply.annotation', 'apply.three-way'],
      prompt: 'Dieser Ausschnitt eines Live-Objekts soll die Annotation für `apply` zeigen. Drei Zeilen sind falsch.',
      code: 'apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: web\n  labels:\n    kubectl.kubernetes.io/last-applied-configuration: |\n      {"spec":{"replicas":3}}\nspec:\n  replicas: 3',
      bugs: [
        { line: 5, why: 'Die Konfiguration liegt unter `annotations`, nicht unter `labels` (Labels dienen der Selektion und sind auf kurze Werte begrenzt).', fixes: ['  labels:', '  annotations:', '  data:'], fix: 1 },
        { line: 6, why: 'Der Schlüssel lautet `kubectl.kubernetes.io/last-applied-configuration`.', fixes: ['    kubectl.kubernetes.io/last-applied: |', '    kubectl.kubernetes.io/last-applied-configuration: |', '    kubernetes.io/last-applied-configuration: |'], fix: 1 },
        { line: 7, why: 'Der Inhalt ist die zuletzt angewendete Konfiguration als **JSON**.', fixes: ['      spec: {replicas: 3}', '      {"spec":{"replicas":3}}', '      kubectl apply -f web.yml'], fix: 1 },
      ],
      hint: 'Wo liegt die Annotation? Wie heißt der Schlüssel? Welches Format hat der Inhalt?',
      explain: '`metadata.annotations["kubectl.kubernetes.io/last-applied-configuration"]` enthält JSON. Ändere sie nicht von Hand – sie gehört `kubectl apply`.',
    },
    {
      id: 'm42-c6', kind: 'terminal', concepts: ['apply.annotation', 'decl.apply'],
      prompt: 'Du legst ein neues Objekt mit `kubectl create -f web.yml` an, willst aber später sauber mit `apply` weiterarbeiten. Welches **Flag** schreibt die last-applied-Annotation direkt mit?',
      accept: ['^kubectl create -f web\\.ya?ml --save-config$', '^kubectl create --save-config -f web\\.ya?ml$', '^kubectl create --save-config=true -f web\\.ya?ml$', '^kubectl create -f web\\.ya?ml --save-config=true$'],
      example: 'kubectl create -f web.yml --save-config',
      output: 'deployment.apps/web created',
      near: [{ re: '^kubectl create -f web\\.ya?ml$', msg: 'Ohne Zusatz-Flag fehlt die Annotation – ein späteres `apply` warnt.' }, { re: '--record', msg: '`--record` (veraltet/entfernt) schrieb eine Änderungsursache, nicht die last-applied-Konfiguration.' }],
      hint: 'Das Flag trägt „save“ und „config“ im Namen.',
      explain: '`--save-config` speichert die Konfiguration als Annotation, damit `apply` später korrekt vergleichen kann.',
    },
  ],
  quiz: [
    {
      id: 'm42-q1', kind: 'diagnose', concepts: ['apply.rules', 'apply.pitfalls'],
      prompt: 'Nach dem Umzug auf einen HPA gab es einen Mini-Ausfall: nach dem Deploy lief nur noch **ein** Pod. Finde die Ursache.',
      scenario: 'Dein Team hat `replicas: 3` aus `web.yml` entfernt, weil der HorizontalPodAutoscaler skalieren soll, und die Datei per `kubectl apply` ausgerollt. Danach lief das Deployment kurzzeitig mit 1 Replika (vorher 6).',
      needClues: 2,
      commands: [
        { label: 'git diff HEAD~1 web.yml', re: '^git diff HEAD~1 web\\.yml$', out: '-  replicas: 3\n   selector:', clue: true },
        { label: 'kubectl get deployment web -o yaml', re: '^kubectl get (deployment|deploy) web -o yaml$', out: 'metadata:\n  annotations:\n    kubectl.kubernetes.io/last-applied-configuration: |\n      {"spec":{"replicas":3, …}}\nspec:\n  replicas: 1', clue: true },
        { label: 'kubectl get hpa', re: '^kubectl get hpa$', out: 'NAME   REFERENCE        TARGETS   MINPODS   MAXPODS   REPLICAS\nweb    Deployment/web   20%/50%   2         10        1' },
        { label: 'kubectl get nodes', re: '^kubectl get nodes?$', out: 'NAME   STATUS   ROLES   AGE   VERSION\nw-01   Ready    <none>  3d    v1.30.0' },
      ],
      question: 'Was ist die Ursache?',
      options: [
        { text: 'Das Feld stand im last-applied, fehlte aber in der neuen Datei → `apply` hat es aus Live gelöscht; es gilt der Standardwert 1 (der HPA brauchte dann Zeit, wieder hochzuskalieren).', why: '' },
        { text: 'Der HPA ist defekt und hat auf 1 skaliert.', why: 'Der HPA zeigt MINPODS 2 und REPLICAS 1 – die 1 war die Folge der Löschung, nicht die Ursache.' },
        { text: '`apply` hat einen Node entfernt.', why: 'Die Nodes sind unauffällig.' },
        { text: 'Kubernetes ignoriert gelöschte Felder immer.', why: 'Das Gegenteil: Felder aus dem last-applied werden gelöscht.' },
      ],
      correct: 0, hint: 'Vergleiche die Annotation mit dem Git-Diff.', explain: 'Regel 3: lokal nein, last-applied ja → löschen. Sichere Wege: HPA zuerst aktivieren und `replicas` bewusst auf den Ist-Wert setzen oder Server-Side Apply nutzen; immer vorher `kubectl diff` prüfen.',
    },
    {
      id: 'm42-q2', kind: 'multi', concepts: ['apply.three-way', 'apply.annotation'],
      prompt: 'Welche Aussagen zu `kubectl apply` sind richtig?',
      options: [
        { text: 'Es berücksichtigt lokale Datei, Live-Objekt und die zuletzt angewendete Konfiguration.', correct: true, why: 'Die drei Quellen der Quelle.' },
        { text: 'Die zuletzt angewendete Konfiguration steht als Annotation am Objekt.', correct: true, why: '`kubectl.kubernetes.io/last-applied-configuration`.' },
        { text: '`kubectl create -f` schreibt dieselbe Annotation automatisch.', correct: false, why: 'Nur mit `--save-config`.' },
        { text: 'Ein Feld, das nie im Manifest stand, wird durch `apply` gelöscht.', correct: false, why: 'Es bleibt (Regel 4).' },
      ],
      hint: 'Zwei Aussagen sind falsch: Wer schreibt die Annotation? Was passiert mit unbekannten Feldern?',
      explain: 'Drei Quellen, Annotation im Objekt, `create` nur mit `--save-config`, Fremdfelder bleiben.',
    },
    {
      id: 'm42-q3', kind: 'choice', concepts: ['apply.pitfalls', 'apply.rules'],
      prompt: 'Zwei Teams verwalten dasselbe Deployment: Das eine pflegt das Manifest, das andere lässt einen Operator Felder wie Sidecar-Container einspielen. Welche Eigenschaft von `kubectl apply` verhindert, dass das Manifest die Operator-Felder bei jedem Lauf löscht?',
      options: [
        { text: 'Felder, die weder lokal noch im last-applied stehen, bleiben unangetastet.', why: '' },
        { text: '`apply` ignoriert generell alle Live-Änderungen.', why: 'Felder, die in der Datei stehen, werden überschrieben.' },
        { text: '`apply` fragt bei jedem Unterschied interaktiv nach.', why: '`apply` ist nicht interaktiv.' },
        { text: 'Das Deployment sperrt sich gegen Änderungen.', why: 'Objekte sind nicht gesperrt.' },
      ],
      correct: 0, hint: 'Regel 4 der Tabelle.', explain: 'Fremdfelder bleiben. Für Konflikte zwischen mehreren Akteuren bietet Server-Side Apply zusätzlich Field Ownership.',
    },
  ],
  reward: { xp: 200, credits: 55, item: 'Dreiklang-Kristall', lore: 'Datei, Live-Zustand und Erinnerung: Drei Spiegel zeigen dir jetzt jede Abweichung. In einem davon blinkt eine Warnung – ein Cluster, den niemand mit Absicht gebaut hat. Wie entsteht so etwas überhaupt?' },
  summary: [
    '`apply` vergleicht lokale Datei, Live-Objekt und last-applied (Annotation, JSON) und entscheidet pro Feld.',
    'In Datei → Live := lokal. Nicht lokal, aber im last-applied → aus Live löschen. Weder noch → Live-Wert bleibt.',
    '`create`/`replace` setzen die Annotation nicht (nur `create --save-config`). Fallen: Handskalierung wird überschrieben, `replicas` entfernen setzt auf 1. Moderner: Server-Side Apply.',
  ],
}
