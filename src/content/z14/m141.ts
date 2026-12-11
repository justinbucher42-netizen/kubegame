import type { Mission } from '../../core/types'
import { NODES, REG, POD_FILE } from './shared'

const APP = (ref: string) => `apiVersion: v1\nkind: Pod\nmetadata:\n  name: internal-app\nspec:\n${ref}  containers:\n  - name: app\n    image: private-registry.io/apps/internal-app\n`
const BADPOD = 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: nginx-pod\nspec:\n  containers:\n  - name: nginx\n    image: private-registry.io/apps/internal-app\n    imagePullSecret:\n    - regcred\n'
const SECRET_CMD = 'kubectl create secret docker-registry regcred --docker-server=private-registry.io --docker-username=ann --docker-password=geheim --docker-email=ann@example.com'

export const m141: Mission = {
  id: 'm-14-1', zoneId: 'z14', order: 1, title: 'Image-Sicherheit: Private Registries', sourceId: '6.14', difficulty: 3, minutes: 50,
  alert: 'FIREWALL-WALL · Nicht jedes Image darf jeder ziehen. Interne Anwendungen liegen in einer privaten Registry – und Kubernetes muss sich dort ausweisen.',
  briefing: 'Ein Image-Name ist eine Adresse: **Registry / Konto / Repository : Tag**. Öffentliche Images kommen ohne Anmeldung, **private** brauchen Zugangsdaten. Für Docker gibt es `docker login`; für Kubernetes ein **Secret vom Typ `docker-registry`**, das der Pod über **`imagePullSecrets`** nutzt.',
  concepts: [
    { id: 'im.name', title: 'Image-Namen lesen', skill: 'security', summary: '`nginx` ist die Kurzform von `docker.io/library/nginx:latest`: **Registry** `docker.io`, **Konto** `library`, **Repository** `nginx`, **Tag** `latest`. Andere Registries stehen vorn im Namen (`gcr.io/…`, `private-registry.io/apps/internal-app`).' },
    { id: 'im.login', title: 'Private Registry & docker login', skill: 'security', summary: 'Ohne Anmeldung scheitert `docker run private-registry.io/apps/internal-app` mit **pull access denied**. `docker login private-registry.io` speichert die Zugangsdaten für den **Docker-Client** – der kubelet im Cluster kennt sie nicht.' },
    { id: 'im.secret', title: 'Secret vom Typ docker-registry', skill: 'security', summary: '`kubectl create secret docker-registry NAME --docker-server=… --docker-username=… --docker-password=… [--docker-email=…]` legt ein Secret vom Typ `kubernetes.io/dockerconfigjson` an. Pflicht: Benutzer und Passwort; der Server ist sonst Docker Hub.' },
    { id: 'im.use', title: 'imagePullSecrets', skill: 'security', summary: 'Im Pod unter `spec.imagePullSecrets: [{name: NAME}]` (**Liste von Objekten**, kein String) – oder einmal am **ServiceAccount** (`kubectl patch serviceaccount default …`), dann gilt es für alle Pods, die ihn nutzen. Das Secret muss im **selben Namespace** liegen.' },
    { id: 'im.debug', title: 'ImagePullBackOff untersuchen', skill: 'security', summary: '`kubectl get pod` zeigt `ErrImagePull`/`ImagePullBackOff`; `kubectl describe pod` (Events) nennt den Grund: **Image existiert nicht**, **Tag falsch** oder **Zugang verweigert** (`authorization failed`). Wirkt wie „kein Secret“: ein Secret mit falschem Passwort oder falschem Server.' },
  ],
  theory: [
    {
      title: 'Wo liegt das Image?', level: 'basics',
      blocks: [
        { t: 'text', md: 'Container-Images liegen in **Registries**. Hinter einem Namen wie `nginx` steckt eine ganze Adresse: Standard-Registry **Docker Hub** (`docker.io`), Standard-Konto **`library`**. Firmen betreiben eigene **private** Registries; wer dort ein Image ziehen will, muss sich **ausweisen**.' },
        { t: 'compare', head: ['Du schreibst', 'Gemeint ist'], rows: [['`nginx`', '`docker.io/library/nginx:latest`'], ['`bitnami/nginx:1.25`', '`docker.io/bitnami/nginx:1.25`'], ['`gcr.io/k8s-staging/dnsutils`', 'Registry `gcr.io`, Konto `k8s-staging`'], ['`private-registry.io/apps/internal-app`', 'private Registry, Konto `apps` (Anmeldung nötig)']] },
        { t: 'code', lang: 'bash', code: 'docker login private-registry.io\ndocker run private-registry.io/apps/internal-app' },
      ],
    },
    {
      title: 'Kubernetes braucht eigene Zugangsdaten', level: 'advanced',
      blocks: [
        { t: 'text', md: '`docker login` gilt nur für den Docker-Client **auf deinem Rechner**. Der **kubelet** auf dem Node zieht das Image – ihm gibst du die Zugangsdaten als **Secret**:' },
        { t: 'code', lang: 'bash', code: 'kubectl create secret docker-registry regcred \\\n  --docker-server=private-registry.io \\\n  --docker-username=registry-user \\\n  --docker-password=registry-password \\\n  --docker-email=registry-user@org.com' },
        { t: 'code', lang: 'yaml', code: 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: nginx-pod\nspec:\n  containers:\n  - name: nginx\n    image: private-registry.io/apps/internal-app\n  imagePullSecrets:\n  - name: regcred' },
        { t: 'diagram', id: 'img-pull', caption: 'Vier Wege, vom Simulator ausgeführt: ohne Secret und mit falschem Passwort bleibt der Pod hängen.' },
        { t: 'callout', kind: 'source', title: 'Fehler und Lücken in der Quelle', md: '(1) In der Beispielzeile steht hinter jedem `=` ein **Leerzeichen** (`--docker-server= private-registry.io`) – so bekommt kubectl ein überzähliges Argument: `error: exactly one NAME is required, got 2`. Flags ohne Leerzeichen schreiben. (2) Der Text verweist auf den „image pull secret section“ des Pods, das **Pod-Beispiel zeigt aber kein `imagePullSecrets`** – ohne den Eintrag nutzt der Pod das Secret nicht. (3) `kuberenetes-e2e-test-images` ist ein Tippfehler (`kubernetes-…`). (4) `gcr.io` ist veraltet: Google hat die Container Registry durch **Artifact Registry** (`…-docker.pkg.dev`) ersetzt. (5) `docker login` fragt interaktiv nach Benutzer und Passwort – in Skripten besser `--password-stdin`; das Passwort steht im Secret nur **base64-kodiert**, nicht verschlüsselt.' },
      ],
    },
    {
      title: 'Betrieb: Secret am ServiceAccount, Fehlersuche', level: 'production',
      blocks: [
        { t: 'code', lang: 'bash', code: "kubectl patch serviceaccount default -p '{\"imagePullSecrets\": [{\"name\": \"regcred\"}]}'\nkubectl get pod internal-app            # ImagePullBackOff?\nkubectl describe pod internal-app       # Events: Failed to pull image … authorization failed" },
        { t: 'callout', kind: 'pitfall', title: 'Gleicher Fehler, viele Ursachen', md: '**Kein** Secret, Secret im **falschen Namespace**, **falscher Server** (`https://index.docker.io/v1/` ist der Standard!), **falsches Passwort** oder **Tippfehler im Tag** führen alle zu `ImagePullBackOff`. Der Fehlertext in den Events unterscheidet „not found“ von „authorization failed“.' },
        { t: 'callout', kind: 'best', title: 'Pull-Secrets zentral und mit minimalen Rechten', md: 'Verwende ein **read-only Registry-Konto** nur für Pulls, lege das Secret je Namespace an und hänge es an den ServiceAccount, statt es in jede Pod-Spec zu kopieren. Rotiere das Passwort regelmäßig – Pods ziehen beim Start neu.' },
        { t: 'callout', kind: 'source', title: 'Vereinfachung im Simulator', md: 'Die Registry `private-registry.io` ist simuliert (Benutzer `ann`, Passwort `geheim`). Echte Pull-Fehlermeldungen unterscheiden sich je nach Container-Runtime im Wortlaut.' },
      ],
    },
  ],
  challenges: [
    {
      id: 'm141-c1', kind: 'terminal', concepts: ['im.secret'],
      prompt: 'Lege das Registry-Secret `regcred` für `private-registry.io` an (Benutzer `ann`, Passwort `geheim`).',
      accept: ['^kubectl create secret docker-registry regcred(?: --docker-(?:server=private-registry\\.io|username=ann|password=geheim|email=\\S+)){3,4}$'],
      example: 'kubectl create secret docker-registry regcred --docker-server=private-registry.io --docker-username=ann --docker-password=geheim',
      output: 'secret/regcred created',
      near: [{ re: '--docker-\\w+= ', msg: 'Nach dem `=` darf kein Leerzeichen stehen – sonst zählt kubectl ein zusätzliches Argument.' }, { re: 'create secret generic', msg: 'Für Registry-Zugangsdaten gibt es einen eigenen Typ: `docker-registry`.' }],
      hint: 'Server, Benutzer und Passwort sind je ein Flag mit `=` ohne Leerzeichen.',
      explain: 'Das Secret hat den Typ `kubernetes.io/dockerconfigjson` und enthält Server, Benutzer und Passwort.',
    },
    {
      id: 'm141-c2', kind: 'lab', concepts: ['im.login', 'im.name'],
      prompt: '**Am Arbeitsplatz.** Starte das private Image `private-registry.io/apps/internal-app` mit Docker. Es scheitert zunächst; melde dich an (`docker login private-registry.io -u ann -p geheim`) und starte es im Hintergrund (`docker run -d …`).',
      seed: { nodes: NODES, wsec: REG },
      goals: [
        { text: 'Der Versuch ohne Anmeldung wurde gemacht', goal: { t: 'ran', re: '^docker run private-registry\\.io/apps/internal-app' } },
        { text: 'Angemeldet', goal: { t: 'ran', re: '^docker login private-registry\\.io -u ann -p geheim' } },
        { text: 'Container läuft im Hintergrund', goal: { t: 'ran', re: '^docker run -d private-registry\\.io/apps/internal-app' } },
      ],
      solution: ['docker run private-registry.io/apps/internal-app', 'docker login private-registry.io -u ann -p geheim', 'docker run -d private-registry.io/apps/internal-app', 'docker ps'],
      hint: 'Erst `docker run …` (Fehler lesen), dann `docker login …`, dann `docker run -d …`.',
      explain: 'Die Anmeldung gilt für den Docker-Client dieses Rechners. Für Kubernetes brauchst du zusätzlich ein Secret im Cluster.',
    },
    {
      id: 'm141-c3', kind: 'lab', concepts: ['im.secret', 'im.use', 'im.debug'],
      prompt: '**Der Pod, der nicht startet.** `app.yaml` startet `internal-app` aus der privaten Registry – ohne Zugangsdaten. Lege den Pod an, lies in `kubectl describe pod internal-app` den Grund, erstelle das Secret `regcred` (ann/geheim) und hänge es an den ServiceAccount `default` (`kubectl patch serviceaccount default -p …`). Der Pod muss danach laufen (kein Neuanlegen nötig).',
      seed: { nodes: NODES, wsec: REG, files: { 'app.yaml': POD_FILE(APP('')) } },
      goals: [
        { text: 'Ursache in den Events gelesen', goal: { t: 'ran', re: '^kubectl describe pod internal-app' } },
        { text: 'Secret `regcred` (private-registry.io, ann)', goal: { t: 'regsecret', name: 'regcred', server: 'private-registry.io', user: 'ann' } },
        { text: 'Der Pod läuft', goal: { t: 'podup', name: 'internal-app' } },
      ],
      solution: ['kubectl create -f app.yaml', 'kubectl describe pod internal-app', SECRET_CMD, `kubectl patch serviceaccount default -p '{"imagePullSecrets":[{"name":"regcred"}]}'`, 'sleep 30', 'kubectl get pod internal-app'],
      hint: 'Der Kubelet versucht den Pull erneut und nutzt dann die Secrets des ServiceAccounts, den der Pod verwendet.',
      explain: 'Ein ServiceAccount kann `imagePullSecrets` tragen; sie gelten für jeden Pod, der ihn nutzt. Der Pod wird nicht neu erstellt – der nächste Pull-Versuch gelingt.',
    },
    {
      id: 'm141-c4', kind: 'lab', concepts: ['im.use', 'im.debug', 'im.secret'],
      prompt: '**Secret da, Pod trotzdem krank.** `app-ref.yaml` verweist auf das Secret `regcred`, das jemand mit **falschem Passwort** angelegt hat (es existiert bereits im Cluster). Lege den Pod an, erkenne das Problem in den Events, lösche das Secret und erstelle es mit dem richtigen Passwort `geheim` neu. Der Pod soll laufen.',
      seed: { nodes: NODES, wsec: REG, secrets: [{ name: 'regcred', type: 'kubernetes.io/dockerconfigjson', data: { '.dockerconfigjson': JSON.stringify({ auths: { 'private-registry.io': { username: 'ann', password: 'falsch' } } }) } }], files: { 'app-ref.yaml': POD_FILE(APP('  imagePullSecrets:\n  - name: regcred\n')) } },
      goals: [
        { text: 'Pod angelegt und untersucht', goal: { t: 'ran', re: '^kubectl describe pod internal-app' } },
        { text: 'Secret regcred mit Benutzer ann existiert', goal: { t: 'regsecret', name: 'regcred', server: 'private-registry.io', user: 'ann' } },
        { text: 'Der Pod läuft', goal: { t: 'podup', name: 'internal-app' } },
      ],
      solution: ['kubectl create -f app-ref.yaml', 'kubectl describe pod internal-app', 'kubectl delete secret regcred', SECRET_CMD, 'sleep 30', 'kubectl get pod internal-app'],
      hint: 'Ein bestehendes Secret ersetzt du mit `kubectl delete secret regcred` und einem neuen `create secret docker-registry …`.',
      explain: 'Ein Secret mit falschem Passwort verhält sich wie gar keins: `authorization failed`. Der Pod holt den Pull nach, sobald ein gültiges Secret unter dem referenzierten Namen existiert.',
    },
    {
      id: 'm141-c5', kind: 'yaml', concepts: ['im.use', 'im.name'],
      prompt: 'Der Pod soll `private-registry.io/apps/internal-app` mit dem Secret `regcred` ziehen. Finde die **zwei** Fehler.',
      code: BADPOD,
      bugs: [
        { line: 9, why: 'Das Feld heißt `imagePullSecrets` (Plural) und gehört in `spec`, nicht in den Container – sonst: `unknown field`.', fixes: ['    imagePullSecret:', '  imagePullSecrets:', '    imagePullSecrets:'], fix: 1 },
        { line: 10, why: 'Die Einträge sind **Objekte** mit `name:`, keine Strings: `- name: regcred`.', fixes: ['    - regcred', '  - name: regcred', '  - secretName: regcred'], fix: 1 },
      ],
      hint: 'Auf welcher Ebene steht das Feld, und wie sieht ein Listeneintrag aus?',
      explain: 'Richtig: unter `spec` (Pod-Ebene) `imagePullSecrets:` mit `- name: regcred`.',
    },
  ],
  quiz: [
    {
      id: 'm141-q1', kind: 'choice', concepts: ['im.name'],
      prompt: 'Wofür steht `image: nginx` in einer Pod-Spec?',
      options: [
        { text: '`docker.io/library/nginx:latest`', why: '' },
        { text: '`registry.k8s.io/nginx:stable`', why: 'Die Standard-Registry ist Docker Hub.' },
        { text: 'Das neueste Image aller Registries.', why: 'Es gibt immer genau eine Registry.' },
        { text: 'Ein lokales Image des Nodes ohne Registry.', why: 'Ohne Registry-Angabe wird Docker Hub verwendet; nur `imagePullPolicy: Never` verlangt ein lokales Image.' },
      ],
      correct: 0,
      hint: 'Registry · Konto · Repository : Tag.',
      explain: 'Fehlen Registry, Konto und Tag, ergänzt der Container-Client `docker.io`, `library` und `latest`.',
    },
    {
      id: 'm141-q2', kind: 'diagnose', concepts: ['im.debug', 'im.use'],
      prompt: 'Der Pod `billing` im Namespace `finance` hängt in `ImagePullBackOff`.',
      scenario: 'Das Image liegt in `private-registry.io`. Der Pod referenziert `imagePullSecrets: [{name: regcred}]`. Das Secret `regcred` hat ein Kollege **im Namespace `default`** angelegt.',
      needClues: 2,
      commands: [
        { label: 'kubectl describe pod billing -n finance', re: '^kubectl describe pod billing -n finance$', out: 'Warning  Failed  kubelet  Failed to pull image "private-registry.io/apps/billing": … authorization failed', clue: true },
        { label: 'kubectl get secret regcred -n finance', re: '^kubectl get secret regcred -n finance$', out: 'Error from server (NotFound): secrets "regcred" not found', clue: true },
        { label: 'kubectl get secret regcred -n default', re: '^kubectl get secret regcred -n default$', out: 'regcred   kubernetes.io/dockerconfigjson   1   3d', clue: true },
        { label: 'kubectl get nodes', re: '^kubectl get nodes$', out: 'alle Nodes Ready' },
      ],
      question: 'Was ist die Ursache?',
      options: [
        { text: 'Das Secret liegt im falschen Namespace: Pull-Secrets müssen im Namespace des Pods existieren.', why: '' },
        { text: 'Die Registry ist offline.', why: 'Dann käme ein Verbindungsfehler, keine Autorisierungsmeldung.' },
        { text: 'Der Tag des Images ist falsch.', why: 'Das wäre `not found`, nicht `authorization failed`.' },
        { text: 'Der Node hat kein Docker installiert.', why: 'Der kubelet nutzt containerd – und der Fehler käme von der Registry.' },
      ],
      correct: 0,
      hint: 'Secrets sind namespaced.',
      explain: '`kubectl create secret docker-registry regcred … -n finance` löst es.',
    },
    {
      id: 'm141-q3', kind: 'multi', concepts: ['im.login', 'im.secret', 'im.use', 'im.name'],
      prompt: 'Welche Aussagen zu privaten Registries stimmen?',
      options: [
        { text: '`docker login` auf deinem Rechner gibt den Kubelet-Nodes automatisch Zugang.', correct: false, why: 'Kubernetes braucht ein eigenes Secret im Cluster.' },
        { text: 'Das Secret hat den Typ `kubernetes.io/dockerconfigjson`.', correct: true, why: 'So erzeugt es `create secret docker-registry`.' },
        { text: '`imagePullSecrets` kann im Pod oder am ServiceAccount stehen.', correct: true, why: 'Am ServiceAccount gilt es für alle seine Pods.' },
        { text: 'Das Passwort im Secret ist verschlüsselt.', correct: false, why: 'Nur base64-kodiert – wer Secrets lesen darf, sieht es.' },
        { text: '`bitnami/nginx` liegt auf Docker Hub.', correct: true, why: 'Ohne Registry-Präfix ist es `docker.io/bitnami/nginx`.' },
      ],
      hint: 'Wer pullt? Wie wird kodiert? Wo steht die Referenz?',
      explain: 'Docker-Client und Kubelet sind getrennt: Zugangsdaten gehören als Secret in den Namespace der Pods.',
    },
  ],
  reward: { xp: 560, credits: 170, item: 'Registry-Schlüssel', lore: 'Du weißt, dass ein Image-Name eine Adresse ist – und dass hinter manchen Adressen eine Tür mit Schloss steht.' },
  summary: [
    'Image = **Registry/Konto/Repository:Tag**; `nginx` heißt `docker.io/library/nginx:latest`.',
    '`docker login` gilt nur für den Docker-Client; der Kubelet braucht ein **Secret** (`create secret docker-registry`, Typ `kubernetes.io/dockerconfigjson`) im **Namespace des Pods**.',
    '`imagePullSecrets: [{name: …}]` im Pod (`spec`) oder am **ServiceAccount**.',
    '`ImagePullBackOff`: Events lesen – `not found` (Image/Tag) oder `authorization failed` (Zugang: kein/falsches Secret, falscher Namespace oder Server).',
    'Quellkorrekturen: Leerzeichen nach `=`, fehlendes `imagePullSecrets` im Pod-Beispiel, `gcr.io` → Artifact Registry, base64 ≠ Verschlüsselung.',
  ],
}
