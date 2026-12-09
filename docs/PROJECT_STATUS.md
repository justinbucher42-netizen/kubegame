# PROJECT_STATUS

Letzte Aktualisierung: laufend (siehe Git-Log). Branch: `claude/nifty-dirac-1t06dh`.

## Sektor-Status
| Sektor | Thema | Status |
|---|---|---|
| 01 | Control Plane | ✅ fertig, getestet (Vitest + E2E) |
| 02 | Workloads | ✅ fertig, getestet |
| 03 | Services & Namespaces | ✅ fertig; E2E `node e2e/zone.mjs 3` grün (4 Missionen + Boss, Svc-Sim, NS-DNS, Labs) |
| 04 | Declarative Ops (imperativ/deklarativ, apply-Drei-Wege, kubeadm) | ✅ fertig; E2E `scripts/e2e-snap.sh e2e/zone.mjs 4` grün |
| 05–18 | siehe `docs/CONTENT_MAP.md` | ⬜ offen |

## Vorgehen je Sektor
Quellseiten lesen (Textauszüge: `scratchpad/txt`, ggf. neu von smcgown.com laden) → `src/content/zNN/` (Missionen `mNN.ts`, `boss.ts`, `index.ts`) → Eintrag in `src/content/index.ts` → ggf. Simulator-/Diagramm-Erweiterung → Vitest → E2E (`e2e/zoneN.mjs`) → Commit/Push → diese Datei aktualisieren.

## Nächster Schritt
Sektor 05 (z05 Scheduling I, Quellen 2.1–2.6): Quellen lesen (`scratchpad/txt/2-*.txt`), `src/content/z05/` anlegen, in `src/content/index.ts` registrieren, Simulator ggf. erweitern (Nodes/Labels/Taints), testen mit `scripts/e2e-snap.sh e2e/zone.mjs 5` (geseedet; `--full` = alles per UI).
E2E gegen Snapshot (Hot-Reload-sicher): `scripts/e2e-snap.sh e2e/<skript>`.
Integrationstest steht nach Sektor 6 an (`zone.mjs 6 --full`, `review.mjs`).
