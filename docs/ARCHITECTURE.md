# Architektur, Datenmodell, Plan

## Stack
Vite · React 19 · TypeScript (strict) · Tailwind CSS 4 · Framer Motion · lucide-react · zustand · react-router (HashRouter, läuft auf jedem statischen Hosting).

## Modulstruktur
```
src/
  core/        Spiellogik, UI-unabhängig und testbar
    types.ts       Datenmodell (Inhalt + Spielstand)
    srs.ts         Spaced-Repetition-Engine (Leiter + Ease, Wissensstatus)
    review.ts      Queue-Bau: fällig / Schwächen / gemischte Prüfung
    store.ts       zustand-Store: alle Mutationen, XP/Credits, Erfolge, Persistenz-Hook
    storage.ts     StorageAdapter (localStorage), Schema-Version, Migration, Export/Import
    unlock.ts      Freischaltlogik (Missionen → Boss → nächste Zone)
    achievements.ts, skills.ts, shop.ts, progression.ts, sound.ts
  content/     Inhalte (reine Daten)
    sourceMap.ts   alle 90 Quellseiten + 18 Zonen (Lernziele, Stufe, Voraussetzungen)
    z01/           Sektor 01: m11…m18.ts + boss.ts
    z02/           Sektor 02: m21…m25.ts + boss.ts
    z03…z08/       Sektoren 03–08 (je mNx.ts + boss.ts + index.ts)
    index.ts       Registry – hier neue Zonen eintragen
  sims/        Interaktive Diagramme/Simulationen (Cluster, Pod-Erstellung, Service/DNAT, Scheduler, Controller-Zeitleiste, etcd-Baum, CRI; Workloads.tsx, Network.tsx, Declarative.tsx, Scheduling.tsx, Resources.tsx)
  ui/          Seiten und Aufgaben-Engine (tasks.tsx: 10 Aufgabentypen)
e2e/           Playwright-Durchläufe (Zone 1 komplett, SRS/Import/Export/Mobil)
docs/          CONTENT_MAP.md (Inhaltsübersicht), dieses Dokument
```

## Neues Kapitel hinzufügen (3 Schritte)
1. `src/content/zNN/mXY.ts` je Quellseite als `Mission` schreiben (Auftrag → Theorie-Karten → Aufgaben → Test → Belohnung) und `boss.ts` als `Boss`.
2. In `src/content/index.ts` Missionen und Boss registrieren.
3. `npm test` – der Inhaltstest prüft u. a.: eindeutige IDs, Quellbezug, ≥ 2 Aufgaben je Konzept (für Wiederholungsvarianten), Lösbarkeit jeder Aufgabe, ≥ 3 verschiedene Aufgabentypen je Boss.
Karte, Freischaltung, Wiederholungen, Skill Tree, Codex, Quellenatlas und Erfolge sind datengetrieben und brauchen keine Codeänderung.

## Datenmodell (Auszug)
* **Mission**: `id, zoneId, order, sourceId, difficulty, alert/briefing (Phase A), theory[] (B), challenges[] (C), quiz[] (D), concepts[], reward (E), summary[]`
* **Task** (Union): `choice | multi | order | classify | terminal | yaml | fill | flow | diagnose | schedule` – jede mit `concepts[]`, `hint`, `explain`; Mehrkonzept-Aufgaben sind kapitelübergreifend.
* **Concept**: `id, title, skill, summary` – die Einheit des Wissensstatus.
* **Card** (Spaced Repetition je Konzept): `step, ease, intervalMin, due, reps, lapses, streak, seen, correct, wrong, firstLearned, lastReview`
* **GameState** (persistiert, `schema: 1`): Profil, XP, Credits, `missions`, `bosses`, `cards`, `mistakes`, `taskStats`, `achievements`, `inventory`, `settings`, `log`, `streak`, `reviews`.

## Spaced Repetition
* Erstes Lernen in einer Mission → Status **Gerade gelernt**, erste Wiederholung nach **10 Min**.
* Leiter bei richtigen Antworten: 10 Min → 1 Tag → 3 Tage → 7 Tage, danach `Intervall × Ease` (Ease 1,3–3,0).
* Bewertung je Antwort: `good` (erster Versuch, ohne Hinweis), `hard` (richtig mit Hilfe/Fehlversuch: Ease sinkt, Intervall wächst kaum), `again` (Lösung gezeigt: Rückfall auf 10 Min, Ease −0,2, `lapses++`).
* Status wird **nur aus Leistung abgeleitet**: *In Wiederholung* (≥ 1 erfolgreiche Wiederholung) → *Sicher* (Intervall ≥ 7 Tage, ≥ 3 Erfolge in Folge) → *Langfristig beherrscht* (≥ 30 Tage, ≥ 4 in Folge). Ein Rückfall setzt die Serie zurück.
* Priorität: `(1 + Überfälligkeit) × Schwäche` (Rückfälle, Fehlerquote, niedriger Ease).
* Review fragt nur Aufgaben, deren **alle** Konzepte bereits gelernt sind; wählt bevorzugt zuvor falsch beantwortete und lange nicht gestellte Aufgaben (Abwechslung).
* Reale Wartezeiten lassen sich mit der „Zeitmaschine“ (Einstellungen) simulieren.

## Persistenz & spätere Datenbank
`StorageAdapter { load, save, clear }` kapselt den Speicher (aktuell localStorage mit rotierendem Backup-Slot, Flush bei `visibilitychange`/`beforeunload`). Eine DB-Variante implementiert nur dieses Interface; `GameState` ist ein einziges serialisierbares Objekt mit `schema`-Version und `migrate()`. Export/Import als JSON mit Validierung.

## Entwicklungsphasen
1. ✅ Analyse (Quelle gelesen, 90 Seiten erfasst) 2. ✅ Fundament (Design, Navigation, Dashboard, Karte, Profil, XP, Persistenz, Missionssystem) 3. ✅ Lernsystem (Aufgaben, Tests, SRS, Fehleranalyse, Wissensstatus) 4. ✅ Gameplay (Bosskampf, Skill Tree, Belohnungen, Simulationen für Sektor 01) 5. 🔶 Inhalte: **Sektoren 01–06 vollständig**, Sektoren 07–18 erfasst, aber noch nicht übertragen 6. ✅ QA für Umgesetztes (Vitest + Playwright).

## Sektor 02: Erweiterungen der Engine

- `core/kubesim.ts` – deterministischer **kubectl-Simulator** (Deployment → ReplicaSet → Pods, Selbstheilung, Label-Selektion/Adoption, Rolling Update, `scale`, `set image`, `label`, `delete`, `--dry-run=client`, `apply/create -f` aus virtuellen Dateien). Er bildet *Verhalten* nach, keinen echten Cluster.
- Neuer Aufgabentyp **`lab`** (`LabTask`): Ziele (`LabGoal`) werden gegen den Simulator geprüft; Musterlösung als Befehlsliste (`<pod:NAME>` wird zur Laufzeit aufgelöst, `expandSolution`). Die Vitest-Suite führt jede Musterlösung aus und prüft, dass die Aufgabe nicht schon zu Beginn gelöst ist.
- Neue Diagramme (`sims/Workloads.tsx`): `rs-sim` (Selbstheilung/Selektor), `rollout-sim`, `yaml-anatomy` (Pod/ReplicaSet/Deployment, klickbar), `pod-anatomy`, `kubectl-lab` (freies Labor).

## Sektoren 03–06: Erweiterungen der Engine

- **`core/sched.ts`** – Mini-YAML-Parser (`parseYaml`, `specFromYaml`), Scheduling-Pipeline (`evaluate`: Filter nodeName/unschedulable/Taints/Affinity/Ressourcen, Score), Taint-/Toleration-Logik (`tolerates`) und Mengenparser (`parseCpu`, `parseMem`, `fmtCpu`, `fmtMem`).
- **`core/kubesim.ts`** (Sektor 05/06) – zusätzlich: Nodes mit Kapazität (`cpu`/`memory`), `staticPodPath` und `manifests`; Requests/Limits samt QoS und `OOMKilled`; Objekte per YAML-`kind` (`objectOp`): DaemonSet, PriorityClass, LimitRange, ResourceQuota; `admit` (Quota/LimitRange beim Anlegen), Prioritäts-Queue und Preemption; DaemonSet-Controller (`reconcileDs`); kubelet für Static Pods inkl. Mirror-Pods (`reconcileStatic`); mehrere Scheduler (`activeSchedulers`, `schedulerName`, Scheduler-Pods in `kube-system` mit Flag-/Konfigurationsprüfung); `ssh`, `crictl ps`. `newSim` klont `seed.files`, damit `sed -i` in Lösungen den Seed nicht verändert.
- **LabGoal-Arten** (types.ts): u. a. `ran`, `pods`, `podOn`, `dsOn`, `schedBy`, `manifest`, `podStatus`, `podRes`, `exists`.
- Diagramme Sektor 06 (`sims/Resources.tsx`): `res-sim`, `static-pods` (Variante `ds`/`static`), `sched-pipeline`.
- Tests: `simres.test.ts`, `simsched.test.ts`, `simdecl.test.ts`, `sched.test.ts` (Simulator), `content.test.ts`/`zones.test.ts` (Inhalte, Lab-Lösungen, Bosse).
- E2E: `scripts/e2e-snap.sh e2e/zone.mjs N [--full]` (Seed-Snapshot bzw. kompletter UI-Weg), `e2e/visual6.mjs` (Sichtprüfung der Sektor-6-Diagramme, Desktop + Mobil).

## Sektor 7: Rollouts, Metrics, Logs
- `core/rollout.ts`: Strategie (maxSurge/maxUnavailable-Auflösung), Rollout-Planung, `imageFault`, Usage-Formatierung.
- `core/kubesim.ts`: Revisionen je Deployment (ReplicaSet pro Pod-Template-Hash), `rollout status|history|undo|restart`, `annotate` (change-cause), `top node|pod`, metrics-server-Addon, `logs` (-c, --previous, --all-containers, -l, --tail). Goals `rollout` und `metrics`; Platzhalter `<bad:NAME>`.
- `sims/Observability.tsx`: Diagramme `metrics-pipeline`, `log-paths`, `rollout-strategy`, `rollout-history`.

## Sektor 8: Konfiguration
- `core/config.ts`: ConfigMap/Secret-Typen, Base64 (Go-ähnliche Fehleroffsets), Namens-/Schlüsselprüfung, `resolveEnv` (envFrom/env-Vorrang, fehlende Quellen), Mini-Shell und Container-Laufzeit (`runContainer`, command/args-Regeln, `$(VAR)`-Expansion), Default-Images.
- `core/kubesim.ts`: `applyConfig` am Ende von `reconcile` (CreateContainerConfigError, ContainerCreating/FailedMount, CrashLoopBackOff, Completed), `typeCheck` (Zahl statt String), `createCfg`/`cfgObjectOp`, `get/describe` für cm/secret, Pipes (`base64`, `grep`, `| kubectl apply -f -`), `exec deploy/NAME`, `sed` mit Anführungszeichen.
- `core/sched.ts`: PodSpec um `env`, `envFrom`, `mounts`, `restartPolicy` erweitert.
- `sims/Config.tsx`: Diagramme `cmd-args`, `cfg-inject`, `enc-order`. Tests: `core/simconfig.test.ts`.

## Sektor 9: Pod-Laufzeit (Multi-Container, Init, Probes)
- `src/core/pods.ts`: zeitbasierte Container-Laufzeit je Pod (`CRt`: Zustand waiting/running/terminated, Exit, Neustarts, Backoff 10 s → 5 min, Probe-Zähler). `applyPods` läuft je virtueller Sekunde (`tickC`): initContainers nacheinander (`Init:i/N`, `Init:Error`, `Init:CrashLoopBackOff`), App-Container, Startup-/Liveness-/Readiness-Probes, Kill (Exit 137, Event `Killing`). `derive` setzt Status, `READY a/b`, Restarts. `promote` hebt gesäte Images (nur `st.images`) mit `http`/`tcp` auf diese Laufzeit.
- `src/core/sched.ts`: `CSpec`/`ProbeSpec`/`PMount` – Container-, Init- und Volume-Spezifikation aus dem YAML (`cspecOf`, `probeOf`).
- `src/core/config.ts`: erweiterte Mini-Shell (`until/while … do … done`, Redirects, Pipes, `tail -F`, `nslookup`, `git`) über `runContainer`/`execIn` mit Host-Callbacks (DNS, Dateien, Ports).
- Neue Ziele (`LabGoal`): `podReady`, `podCs`, `probe`, `podRestarts`, `podOut` mit `container`, `endpoints`. Tests: `src/core/simpods.test.ts`.
- `src/sims/Pods.tsx`: Diagramme `pod-share`, `init-flow`, `probe-sim` – sie führen reale Simulator-Läufe (`newSim`/`run`) aus, keine Attrappen.

## Sektor 10: Cluster-Wartung (`core/ops.ts`)
- **Node-Zustand**: `NodeOps` (kubeadm-/kubelet-/kubectl-Paketversion, gehaltene Pakete, Ausfall-/Bootzeit); `lifecycle` lässt ab 40 s `NotReady` (unreachable-Taints), ab ca. 340 s Eviction (nicht Static/DaemonSet/tolerierend) und Reboot-Erholung zeitgesteuert laufen (Hook in `advance`).
- **cordon/uncordon/drain**: aggregierte Fehler (DaemonSet, ohne Controller, emptyDir), PDB-bewusste Eviction mit Wiederholung (+5 s), `--timeout`; Cordon bleibt bei Fehlschlag. **PDB**: nur `policy/v1`, `minAvailable` xor `maxUnavailable`.
- **Host-Befehle** (`hostOps`): apt-mark/apt-get/apt-cache, systemctl kubelet, reboot, `kubeadm version/upgrade plan|apply|node`, `etcdctl`/`etcdutl` (TLS-Pflichtoptionen, snapshot save/status/restore, member/endpoint/get). Restore wird erst über den hostPath im Static-Pod-Manifest aktiv (`etcdWatch`); Tippfehler im Pfad = leerer etcd.
- **Version-Skew**: `SKEW`, `skewRange`, `skewOk`.
- **Neue Goal-Typen**: `node`, `api`, `nodePods`, `file`, `etcd`, `pdb`.
- **Diagramme** (`sims/Ops.tsx`, jeweils echter Simulator über `replay`): `drain-sim`, `skew-matrix`, `upgrade-flow`, `etcd-backup`.
- **Vereinfachungen** (in den Missionen benannt): verdrängte Pods werden gelöscht, kubeadm-Meldungen sind sinngemäß, nur ein etcd-Mitglied.
- Tests: `simops.test.ts`, `opsdiagram.test.ts`, `diagnose.test.ts` (Label passt zur eigenen Regex).

## Sektor 11: Identität & TLS I (`core/pki.ts`, `core/auth.ts`)
- **`pki.ts`**: simulierte PKI. PEM-Dateien (echte Header, Metadaten als Base64-JSON: Schlüssel, öffentlicher Schlüssel, CSR, Zertifikat), Simulationsuhr (`nowMs`), pro Node ein virtuelles Zertifikatsdateisystem (kubeadm-Layout unter `/etc/kubernetes/pki` inkl. etcd-CA, front-proxy, sa.key/sa.pub; kubelet-Dateien). `openssl`: `genrsa`, `rsa`, `req -new|-x509`, `x509 -req` (mit `-extfile`/`-copy_extensions`, CA-Schlüsselprüfung, `.srl`), `x509 -text|-subject|-issuer|-dates|-ext|-checkend`, `verify` (Fehler 18/20/9/10/62/24, `-verify_hostname`).
- **`auth.ts`**: kube-apiserver-Static-Pod-Manifest (`apiManifest`), Auswertung (unbekannte Flags wie `--basic-auth-file`, nicht eingehängte Dateien, <3 CSV-Spalten, Zertifikat/Schlüssel-Mismatch), Neustartmodell (30 s `starting`, Absturz → `crictl ps -a`/`crictl logs`, konstante Container-ID), Token-Datei (nur beim Start gelesen, Go-CSV ohne Trimmen), `curl` gegen den API-Server (TLS-Prüfung mit `-k`/`--cacert`/SAN, Client-Zertifikate gegen `--client-ca-file`, Bearer-Token, 401/403/200), `kubectl --token`, RBAC-Kern (`can`, Role/RoleBinding/ClusterRole/-Binding, Anwendung per `apply`; in Sektor 13 ausgebaut).
- **Neue Ziele** (`LabGoal`): `apiup`, `tok`, `flag`, `can`, `pki`. Mehrdokument-YAML (`---`) in `kubectl apply -f`.
- **Diagramme** (`sims/Security.tsx`, jeweils echter Simulator über `replay`): `auth-pipeline`, `pki-chain`, `tls-matrix`.
- **Vereinfachungen** (in den Missionen benannt): Kryptografie nur als Metadaten, `openssl verify` mit CN-Fallback (Go/Browser nicht), kubelet-Serverzertifikat nicht gegen eine CA geprüft, Neustart pauschal 30 s.
- Tests: `simsec.test.ts` (21), `secdiagram.test.ts` (3).

## Sektor 12: Identität & TLS II (`core/certs.ts`, `core/kcfg.ts`)
- **`pki.ts` erweitert**: `PkiSeed` (`days` je Zertifikat, `wrongCa`, `noSan`, `noSigner`) für Fehlerszenarien in Labs; `openssl req -config`, `x509 -req -signkey`, `subjectAltName = @alt_names`-Abschnitte, `--out` (Doppelstrich).
- **`certs.ts`**: `kubeadm certs check-expiration|renew`, `kubeadm init phase certs apiserver --apiserver-cert-extra-sans`, `base64 FILE`; Certificates API (`CertificateSigningRequest` per `apply`, `get/describe/delete csr`, `certificate approve|deny`, Signer `kube-apiserver-client` mit Usage-Prüfung → `Approved,Failed`, `expirationSeconds` ≥ 600, v1beta1/`signerName`-Fehler).
- **`auth.ts` erweitert**: der laufende API-Server präsentiert das beim (Neu-)Start gelesene Zertifikat (`servedCert`); Erneuern wirkt erst nach Neustart; etcd-Prüfung (falsche/abgelaufene CA/Clientzertifikate → Absturz mit `x509`-Log).
- **`kcfg.ts`**: kubeconfig als YAML (`/root/.kube/config`, `--kubeconfig`, `$KUBECONFIG`, `--context`), `kubectl config view|get-contexts|current-context|use-context|set-cluster|set-credentials|set-context|delete-*|rename-context`; Anmeldung: Server-URL, Host, TLS-Prüfung (Go-Meldungen), Zertifikat/Schlüssel/Token → Identität; Nicht-Admins laufen über die RBAC-Grundlage.
- **Neue Ziele** (`LabGoal`): `kc`, `whoami`, `tls`, `csr`, `pki.valid`. `sed -i` am Arbeitsplatz unterstützt zusätzlich die Trennzeichen `#` und `|`.
- **Diagramme** (`sims/Certs.tsx`, echter Simulator über `replay`): `cert-health`, `csr-flow`, `kubeconfig-map`.
- **Vereinfachungen** (in den Missionen benannt): `$(cat … | base64 | tr -d '\n')` im CSR-Feld wird vom Simulator aufgelöst; Wortlaut der Meldung bei ungültiger Server-URL sinngemäß; kubelet-CA-Prüfung nicht simuliert; etcd-Zertifikatsfehler wirken beim (Neu-)Start des API-Servers.
- Tests: `simcerts.test.ts` (15), `certdiagram.test.ts` (4).

## Sektor 13: Autorisierung (`core/apigroups.ts`, `core/rbac.ts`, `core/auth.ts`)
- **`apigroups.ts`**: Tabelle `API_RESOURCES` (Name, Kurzname, Gruppe, Version, namespaced, Kind, Verben) für `kubectl api-resources|api-versions` und die Discovery-Pfade `/api`, `/apis`, `/apis/G`, `/api/v1`, `/apis/G/V`, `/version`, `/healthz` (curl mit Zertifikaten und `kubectl proxy`).
- **`auth.ts`**: `can()` ist eine geordnete Modulkette (AlwaysAllow, ABAC, Node, RBAC, `system:masters` umgeht; erste Zustimmung gewinnt). ABAC liest die Policy-Datei beim API-Server-Start (`cfg.abac`); fehlt `--authorization-policy-file`, stürzt der Server ab. Tokens von ServiceAccounts (`stoks`, Ablauf über die Simulatoruhr), Identität `system:serviceaccount:NS:NAME`, Gruppen `system:serviceaccounts[:NS]`. `kubectlAs` führt `--token`/`--as` für get/describe/delete aus.
- **`rbac.ts`**: `kubectl auth can-i` (auch `--list`, `-A`), `create role|clusterrole|rolebinding|clusterrolebinding`, `create serviceaccount`, `create token` (min. 10 min, Standard 1 h), `describe/get` der RBAC-Objekte, Secrets vom Typ `kubernetes.io/service-account-token`, `kubectl proxy`. Reale Eigenheiten: RBAC validiert Ressourcennamen nicht (`"ConfigMap"` ist wirkungslos), `resourceNames` wirkt nicht bei list/create, ein RoleBinding auf eine ClusterRole gilt nur im Namespace.
- **Neue Ziele** (`LabGoal`): `sa`, `rbacobj`, `satoken`; `can` mit `live: true` nutzt die echten Modi des API-Servers (ABAC-Labore).
- **Diagramme** (`sims/Authz.tsx`, echter Simulator): `api-groups`, `rbac-scope`, `authz-modes`, `sa-tokens`.
- **Vereinfachungen** (in den Missionen benannt): Webhook-Modus ohne Wirkung; Node-Autorisierer vereinfacht (nur `system:node:`-Identitäten); Pods mit ServiceAccount werden nicht ausgeführt (Zugriff aus dem Pod wird mit `kubectl --token` nachgestellt); `kubectl proxy` nähert nur GET an; ABAC-Policy wird erst beim Neustart gelesen.
- Tests: `simrbac.test.ts` (17), `authzdiagram.test.ts` (4).

## Sektor 14: Workload-Sicherheit (`core/wsec.ts`)
- **Zustand**: `ensureSec(st).w` (Seed `LabSeed.wsec`: `cni` calico|flannel, `registries`, `externals`, `imageUsers`). `PodSpec.raw` (sched.ts) hält die Pod-Spezifikation ohne Images, damit Image-Updates keine Spec-Änderung sind; `strictCheck` lehnt unbekannte Felder ab (`spec.securityContext.capabilities`, `spec.imagePullSecret`).
- **Registry**: `create secret docker-registry` (Typ `kubernetes.io/dockerconfigjson`), `patch serviceaccount` mit `imagePullSecrets`, Pull-Authentifizierung über Pod und ServiceAccount; falsche/fehlende Zugangsdaten → `ImagePullBackOff` mit Event, Heilung sobald gültige Daten existieren (`wsecTick` in `reconcile` und `advance`).
- **Container-Sicherheit**: `runAsNonRoot` mit Root-Image/`runAsUser: 0` → `CreateContainerConfigError`; Exec-Engine (`id`, `whoami`, `ps`, `/proc/1/status` mit CapInh/Prm/Eff/Bnd/Amb, `capsh --decode`, `ping`, `chown`, `date -s`, `ip`, `mount`, `touch`); Standard-Capabilities (14), privileged = alle. Mini-`docker` nur auf der Workstation (`login`, `run` mit `--user/--cap-add/--cap-drop/--privileged/--read-only`, `ps`, `exec`, `stop`, `rm`).
- **NetworkPolicy**: Validierung (`podSelector` Pflicht, `ports` als Liste, CIDR/ipBlock), `get/describe/delete netpol`, `kubectl label namespace`, automatisches Label `kubernetes.io/metadata.name`; Auswerter `netCheck`/`connect` (Ingress/Egress, podSelector/namespaceSelector UND/ODER, ipBlock mit except, Ports/endPort/benannte Ports, Service-Auflösung, DNS-Falle: Namen brauchen Egress zu kube-dns UDP 53); `curl`/`wget`/`nc -zv` im Pod. Mit `cni: flannel` werden Policies angenommen, aber nicht durchgesetzt.
- **Neue Ziele** (`LabGoal`): `netpol`, `net`, `secctx`, `regsecret`, `nslabel`, `podup`.
- **Diagramme** (`sims/Wsec.tsx`, echter Simulator): `img-pull`, `sec-ctx`, `netpol-flow`.
- **Vereinfachungen**: Mini-docker ohne `build`; SCTP und port-forward nicht modelliert (NodePort existiert seit Sektor 17, NetworkPolicies wirken darauf aber nicht); ipBlock gegen Pod-IPs vereinfacht; seccomp, SELinux/AppArmor und Pod Security Admission nicht modelliert; Netzwerk-Plugin nur als Schalter calico/flannel.
- Tests: `simwsec.test.ts` (16), `wsecdiagram.test.ts` (3).


## Sektor 15: Storage (`core/vol.ts`)
- **Zustand**: `vx(st)` (Seed `LabSeed.vol`: `provisioners`, `nodeDirs`, `nodeFiles`, `apply`, `dvolumes`, `plugins`). Dateisystem-Kern `fsExec` (sh -c, echo/cat/ls/touch/mkdir/rm/cp/df/shuf, `kill 1` = Container-Neustart) für Pods und Docker-Container; Container-Schicht, emptyDir, hostPath, PV-Pfade sind getrennt gespeichert.
- **Docker**: `-v`/`--mount` (volume, bind, tmpfs), `docker volume create/ls/inspect/rm`, `docker plugin install`, `--volume-driver`, `docker rm/stop/start`.
- **Kubernetes**: PV/PVC/StorageClass-Validierung, Bindung (kleinstes passendes PV, Modi, Klasse, Selector, claimRef), Reclaim (Retain→Released, Delete, Recycle), PVC-Schutz (Terminating), Default-Klasse, `storageClassName: ""`, WaitForFirstConsumer, Erweiterung, hostPath-`type`-Prüfung, Multi-Attach (RWO), RWOP; `kubectl get/describe/delete/patch pv|pvc|sc`.
- **Ziele** (`LabGoal`): `pv`, `pvc`, `sc`, `dvol`, `vfile`. **Diagramme** (`sims/Storage.tsx`): `docker-layers`, `vol-persist`, `pvc-bind`, `sc-dynamic`.
- **Mission↔Quelle**: `Mission.alsoSources` bündelt kurze Folgeseiten (7.2, 7.3) in einer Mission; `missionForSource` berücksichtigt sie.
- **Vereinfachungen**: Cloud-Provisioner (EBS u. ä.) nicht real; In-Tree-Cloud-Volumes bleiben in ContainerCreating; Snapshots, Topologie/Zonen, Block-Volumes nur validiert, nicht simuliert.
- Tests: `simvol.test.ts` (17), `storagediagram.test.ts` (4).

## Sektor 16: Netzwerk (`core/net.ts`)
- **Zustand**: `LabSeed.net` (`hosts` mit Interfaces/Segmenten, Routen, `fwd`, iptables-Regeln, Namespaces, `docker`, `cni`, `setup`-Befehle; `dns`-Server). Hosts/Namespaces werden über `ssh HOST` bzw. `ip netns exec`/`docker exec` angesprochen.
- **Paketweg**: `walk`/`roundTrip` folgen Routen und L2-Domänen (Bridge/veth/Segmente), wenden DNAT (PREROUTING/DOCKER/OUTPUT), MASQUERADE/SNAT, FORWARD-/INPUT-Regeln und `ip_forward` an; Rückweg über die NAT-Kette.
- **Befehle**: `ip addr|link|route|netns|-n`, `route`, `arp`, `ping`, `nc -zv`, `curl`, `ss`, `iptables`, `sysctl`, `nslookup|dig|host`, `docker run|ps|rm|stop|inspect|network|exec`, `coredns -conf`, CNI `bridge add|del`, `python3 -m http.server`.
- **Ziele** (`LabGoal`): `nping`, `nconn`, `nres`, `nfwd`, `nns`, `nroute`, `nrule`, `nif`, `ncont`, `ncontping`, `nlisten`. **Diagramme** (`sims/Net.tsx`): `net-route`, `dns-flow`, `ns-bridge`, `docker-net`.
- **Vereinfachungen**: kein IPv6, kein STP/VLAN, keine echten Ports außer TCP/ICMP; Docker-Netze nur `none|host|bridge`.
- Tests: `simnet.test.ts` (10), `netdiagram.test.ts` (4).

## Sektor 17: Cluster-Netzwerk (`core/knet.ts`)
- **Zustand**: `ensureSec(st).k` mit `{seed, core, gated, ings}`; `LabSeed.knet = {cni?, cniConf?, proxyMode?, dns?, ingress?}`. Hooks in `kubesim.ts`: `knetInit`, `knetCmd` (nach `netCmd`), `knetTick` (in `advance`), `knetCurl`, objectOp-Kinds `Ingress`/`Service`.
- **CNI-Gate**: Pods außerhalb von kube-system/DaemonSets bleiben ohne Plugin (DaemonSet weave-net/flannel/calico-node/cilium oder Seed) in `ContainerCreating` (Event `FailedCreatePodSandBox`); `/opt/cni/bin` und `/etc/cni/net.d` werden in `nodeFs` gespiegelt.
- **kube-proxy**: `iptables -t nat -L/-S` (KUBE-SERVICES/SVC/SEP/NODEPORTS), `ipvsadm -Ln`, Logs; Weave-Logs mit IPAM-Range 10.32.0.0/12 (Pod-IPs bleiben aus Vereinfachungsgründen 10.244.x).
- **DNS**: Corefile aus ConfigMap `coredns` (Parser mit Block-Scalaren in `sched.ts parseYaml`), `nslookup|host|cat /etc/resolv.conf|curl|wget` per `kubectl exec`, CoreDNS-Skalierung, CrashLoopBackOff bei Syntaxfehler, Timeout vs. NXDOMAIN.
- **Ingress**: Validierung (apiVersion, pathType, Pfad, Backend), Longest-Match, defaultBackend, 404/503, `curl -H "Host: …"` gegen Node-IP+NodePort.
- **Ziele**: `kcni`, `kdns`, `kcore`, `king`, `kreq`, `kmode`. **Diagramme** (`sims/Knet.tsx`): `cni-node`, `svc-rules`, `k8s-dns`, `ingress-route`.
- **Vereinfachungen**: Service-YAML nur erster Port; kein echtes userspace-Proxy-Modell; Ingress-Controller nur als NodePort 30080.
- Tests: `simknet.test.ts` (7), `knetdiagram.test.ts` (4).

## Sektor 18: Hochverfügbarkeit (`core/ha.ts`)
- **Zustand**: `ensureSec(st).h`; `LabSeed.ha = {members, lb, etcdServers, vagrant, down, stopped}`. Mitglieder haben Rollen (etcd/api/cm/sch) und Laufzeitflags (`run`). Hooks in `kubesim.ts`: `haInit`, `haCmd` (vor `ssh`), `haGate` (neben `apiGate`), `haTick`, Goals `hetcd|hsvc|hlease|hlb|hapi|hvm|hkube|hkv`.
- **Raft**: Quorum ⌊n/2⌋+1; Leader = erstes laufendes Mitglied, Term steigt beim Wechsel; ohne Quorum kein `etcdctl put/get`, `kubectl` → Timeout.
- **Control Plane**: HAProxy-Konfiguration und `kube-apiserver.service` sind editierbare Textdateien (`cat`, `sed -i`, `echo >>`); Änderungen wirken erst nach `systemctl restart`. Leases (`kubectl get lease -n kube-system`) wechseln nach 15 s ohne Leader.
- **Hosts ohne Kubernetes-Node** (lb01, externe etcd-Knoten) werden per `ssh` betreten; dort sind nur systemctl/etcdctl/cat/sed/echo/curl verfügbar.
- **Vagrant**: `vagrant status|up|halt|ssh|destroy -f`, `virsh list --all`; steuert VM-Zustand (und Node-Bereitschaft).
- **Vereinfachungen**: kein TLS bei etcdctl, kein Netzwerkpartitions-Modell (nur Zählung), Leader-Wahl deterministisch, Load Balancer wählt reihum.
- Tests: `simha.test.ts` (6), `hadiagram.test.ts` (3).

## Prüfungsmodus (`core/exam.ts`, `ui/Exam.tsx`)
- `buildExam(pool, n, state)` zieht reihum über gemischte Sektoren; praktische Typen (lab/terminal/yaml/diagnose) und offene Fehler zuerst; max. 20 % choice/multi.
- `TaskRunner context="exam"`: kein Feedback/Hinweis/Lösung, Erstabgabe endgültig, meldet das Ergebnis über `onResolved`. Alle Runner bleiben gemountet (hidden), damit Labzustände beim Navigieren erhalten bleiben.
- Lauf wird in `localStorage['kq.exam']` persistiert (Start, Dauer, Antworten, Markierungen); Ergebnisse in `GameState.exams` (letzte 20). Keine XP.
- Tests: `exam.test.ts`, `e2e/exam.mjs`.
