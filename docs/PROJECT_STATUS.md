# PROJECT_STATUS

Letzte Aktualisierung: laufend (siehe Git-Log). Branch: `claude/nifty-dirac-1t06dh`.

## Sektor-Status
| Sektor | Thema | Status |
|---|---|---|
| 01 | Control Plane | ✅ fertig, getestet (Vitest + E2E) |
| 02 | Workloads | ✅ fertig, getestet |
| 03 | Services & Namespaces | ✅ fertig; E2E `node e2e/zone.mjs 3` grün (4 Missionen + Boss, Svc-Sim, NS-DNS, Labs) |
| 04 | Declarative Ops (imperativ/deklarativ, apply-Drei-Wege, kubeadm) | ✅ fertig; E2E `scripts/e2e-snap.sh e2e/zone.mjs 4` grün |
| 05 | Scheduling I (nodeName/Binding, Labels, Taints, nodeSelector, Node Affinity, dedizierte Nodes) | ✅ Inhalt + Unit-Tests (Scheduler-Simulator `core/sched.ts`, SchedSim); E2E siehe Git-Log |
| 06 | Scheduling II (Requests/Limits/Quota, DaemonSets, Static Pods, mehrere Scheduler, Prioritäten/Profile) | ✅ 5 Missionen + Boss; E2E `zone.mjs 6` und `zone.mjs 6 --full` (Sektoren 1–6 über die UI) grün, `e2e/review.mjs` grün, Diagramme visuell geprüft (Desktop + Mobil, `e2e/visual6.mjs`) |
| 07 | Observability & Rollouts (metrics-server/top, Logs, Rolling Updates/Rollbacks) | ✅ 3 Missionen + Boss ECHO-HYDRA H-7 (6 Stufen); E2E `zone.mjs 7` grün, Regression `zone.mjs 6` grün, Diagramme visuell geprüft (`e2e/visual7.mjs`) |
| 08 | Konfiguration (Befehle/Args/Env, ConfigMaps, Secrets, Encryption at Rest) | ✅ 3 Missionen + Boss TRESORWÄCHTER K-8 (6 Stufen); Simulator `core/config.ts`; E2E `zone.mjs 8` grün, Regression `zone.mjs 7` grün, Diagramme `cmd-args`, `cfg-inject`, `enc-order` visuell geprüft (Desktop + Mobil) |
| 09 | Pod-Muster (Multi-Container, InitContainers, Probes/restartPolicy) | ✅ 3 Missionen + Boss SYMBIONT SIGMA (5 Stufen); Simulator `core/pods.ts` (Container-Laufzeit, Probes, Init) + Mini-Shell-Erweiterungen in `config.ts`; Diagramme `sims/Pods.tsx`; E2E `zone.mjs 9` und `--full` (Sektoren 1–9, 510 s) grün, `review.mjs` grün, Visual-Check Desktop/Mobil (`e2e/visual9.mjs`) |
| 10 | Cluster-Wartung (Node-Wartung/PDB, Version-Skew, kubeadm-Upgrade, etcdctl, Backup & Restore) | ✅ 5 Missionen + Boss WARTUNGSMEISTER OMEGA (5 Phasen: Lab, Diagnose, Lab, Reihenfolge, Multi); Simulator `core/ops.ts` (Node-Zustand/Ausfall/Eviction, cordon/drain/PDB, apt/kubeadm/kubelet, etcd-Snapshot/Restore) + 160+ Unit-Tests; Diagramme `sims/Ops.tsx` (echter Simulator); E2E `zone.mjs 10`, Regression `zone.mjs 9`/`8`, `review.mjs` grün, visuell geprüft (`e2e/visual10.mjs`, Desktop + Mobil) |
| 11 | Identität & TLS I (Sicherheits-Primitive, Authentifizierung, TLS/PKI, TLS in Kubernetes) | ✅ 4 Missionen + Boss TRESORWÄCHTER ARGUS (5 Phasen: Lab, YAML, Diagnose, Choice, Lab); Simulator `core/pki.ts` (openssl, Zertifikatsdateien, Uhr) + `core/auth.ts` (API-Server-Manifest/Neustart/Absturz, Token-Datei, RBAC-Kern, curl, crictl) + 24 Unit-Tests; Diagramme `sims/Security.tsx` (`auth-pipeline`, `pki-chain`, `tls-matrix`, echter Simulator); E2E `zone.mjs 11`, Regression `zone.mjs 10` grün, visuell geprüft (`e2e/visual11.mjs`, Desktop + Mobil) |
| 12 | Identität & TLS II (Zertifikate erstellen, prüfen, Certificates API, kubeconfig) | ✅ 4 Missionen + Boss SIEGELMEISTER KRONOS (6 Phasen: Lab, Lab, Choice, Diagnose, YAML, Lab); Simulator `core/certs.ts` + `core/kcfg.ts` + PKI-Szenarien (19 Unit-Tests); Diagramme `sims/Certs.tsx` (`cert-health`, `csr-flow`, `kubeconfig-map`); E2E `zone.mjs 12`, Regression `zone.mjs 11` grün, visuell geprüft (`e2e/visual12.mjs`, Desktop + Mobil) |
| 13 | Autorisierung (API-Gruppen, Autorisierungsmodi, RBAC, ClusterRoles, ServiceAccounts) | ✅ 5 Missionen + Boss TORHÜTER HEIMDALL (6 Phasen: Lab, Lab, Diagnose, YAML, Lab, Choice); Simulator `core/apigroups.ts` + `core/rbac.ts` + Modulkette in `core/auth.ts` (21 Unit-Tests); Diagramme `sims/Authz.tsx` (`api-groups`, `rbac-scope`, `authz-modes`, `sa-tokens`); E2E `zone.mjs 13` und Regression `zone.mjs 12` grün; Sichtprüfung Desktop/Mobil (`e2e/visual13.mjs`). |
| 14 | Workload-Sicherheit (Image-Registries, Container-Sicherheit, SecurityContext, NetworkPolicies) | ✅ 5 Missionen + Boss WALL-WÄCHTER BASTION (6 Phasen: Lab, Lab, Diagnose, YAML, Lab, Order); Simulator `core/wsec.ts` (19 Unit-Tests inkl. Diagramm); Diagramme `sims/Wsec.tsx` (`img-pull`, `sec-ctx`, `netpol-flow`); E2E `zone.mjs 14`, Regression `zone.mjs 13` grün; Sichtprüfung Desktop/Mobil (`e2e/visual14.mjs`). |
| 15 | Storage (Docker-Storage, CSI, Volumes, PV, PVC, StorageClass) | ✅ 5 Missionen + Boss DATEN-GOLEM ARCHIVAR-9 (6 Phasen: Lab, Diagnose, YAML, Lab, Lab, Order); Simulator `core/vol.ts` (17 Unit-Tests); Diagramme `sims/Storage.tsx` (`docker-layers`, `vol-persist`, `pvc-bind`, `sc-dynamic`); Quellen 7.1+7.2 und 7.3+7.4 per `alsoSources` gebündelt; E2E `zone.mjs 15` grün (Regression 14 siehe unten); Sichtprüfung `e2e/visual15.mjs`. |
| 16–18 | siehe `docs/CONTENT_MAP.md` | ⬜ offen |

## Vorgehen je Sektor
Quellseiten lesen (Textauszüge: `scratchpad/txt`, ggf. neu von smcgown.com laden) → `src/content/zNN/` (Missionen `mNN.ts`, `boss.ts`, `index.ts`) → Eintrag in `src/content/index.ts` → ggf. Simulator-/Diagramm-Erweiterung → Vitest → E2E (`e2e/zoneN.mjs`) → Commit/Push → diese Datei aktualisieren.

## Nächster Schritt
Sektor 16 laut `docs/CONTENT_MAP.md` (z16, Quellen 8.1–8.8). Sektoren 16–18 sind noch versiegelt.
E2E gegen Snapshot (Hot-Reload-sicher, nie zwei Läufe gleichzeitig auf einem Port): `scripts/e2e-snap.sh e2e/<skript>`.
Integrationstest nach Sektor 12 grün: `zone.mjs 12 --full` (Sektoren 1–12 durchgespielt, Persistenz 53 Missionen, keine Konsolenfehler) und `review.mjs` (SRS, Export/Import/Reset). Dabei gefunden und behoben: Klassifizierungs-Texte in m-11-4 (`ca.crt` war Teilstring von `etcd/ca.crt`, flaky). Nächster Integrationstest nach Sektor 14.
Integrationstest nach Sektor 14 grün: `zone.mjs 14 --full` (Sektoren 1–14 durchgespielt, 763 s, keine Konsolenfehler) und `review.mjs` (SRS, Export/Import/Reset). Dabei gefunden und behoben: Classify-Texte in m-13-4 (`roles` war Teilstring von `clusterroles`). Nächster Integrationstest nach Sektor 18 bzw. bei größeren Änderungen am Kern.
