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
| 06 | Scheduling II (Requests/Limits/Quota, DaemonSets, Static Pods, mehrere Scheduler, Prioritäten/Profile) | ✅ 5 Missionen + Boss; Vitest 72/72, E2E `zone.mjs 6` grün (Diagramme noch nicht visuell geprüft) |
| 07–18 | siehe `docs/CONTENT_MAP.md` | ⬜ offen |

## Vorgehen je Sektor
Quellseiten lesen (Textauszüge: `scratchpad/txt`, ggf. neu von smcgown.com laden) → `src/content/zNN/` (Missionen `mNN.ts`, `boss.ts`, `index.ts`) → Eintrag in `src/content/index.ts` → ggf. Simulator-/Diagramm-Erweiterung → Vitest → E2E (`e2e/zoneN.mjs`) → Commit/Push → diese Datei aktualisieren.

## Nächster Schritt
Sektor 07 (z07 Observability & Rollouts, Quellen 3.1, 3.2, 4.1): Quellen lesen (`scratchpad/txt/`), `src/content/z07/` anlegen, registrieren, Simulator ggf. erweitern, testen mit `scripts/e2e-snap.sh e2e/zone.mjs 7`. Außerdem offen: Browser-Sichtprüfung der Diagramme `res-sim`, `static-pods`, `sched-pipeline`; README/ARCHITECTURE für Sektoren 3–6 nachziehen.
E2E gegen Snapshot (Hot-Reload-sicher): `scripts/e2e-snap.sh e2e/<skript>`.
Integrationstest steht nach Sektor 6 an (`zone.mjs 6 --full`, `review.mjs`).
