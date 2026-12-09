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
| 09–18 | siehe `docs/CONTENT_MAP.md` | ⬜ offen |

## Vorgehen je Sektor
Quellseiten lesen (Textauszüge: `scratchpad/txt`, ggf. neu von smcgown.com laden) → `src/content/zNN/` (Missionen `mNN.ts`, `boss.ts`, `index.ts`) → Eintrag in `src/content/index.ts` → ggf. Simulator-/Diagramm-Erweiterung → Vitest → E2E (`e2e/zoneN.mjs`) → Commit/Push → diese Datei aktualisieren.

## Nächster Schritt
Sektor 09 (z09 Pod-Muster, Quellen 4.5–4.7): Quellen lesen (`scratchpad/txt/`), `src/content/z09/` anlegen, registrieren, Simulator ggf. erweitern, testen mit `scripts/e2e-snap.sh e2e/zone.mjs 9`.
E2E gegen Snapshot (Hot-Reload-sicher): `scripts/e2e-snap.sh e2e/<skript>`.
Integrationstest (`zone.mjs N --full`, `review.mjs`) steht nach Sektor 9/10 an.
