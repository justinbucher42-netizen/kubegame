# Kubernetes Quest – The Cluster Chronicles

Singleplayer-Lernspiel (Cyberpunk-Kontrollzentrum) zu Kubernetes, basierend auf <https://smcgown.com/blog/kubernetes>.

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # Inhalts- und Logiktests (Vitest)
npm run build
node e2e/zone1.mjs # Playwright: Sektor 01 komplett durchspielen (Dev-Server muss laufen)
node e2e/zone2.mjs # Playwright: Sektor 01 + 02 komplett durchspielen, Persistenz/Integration prüfen
node e2e/review.mjs
scripts/e2e-snap.sh e2e/zone.mjs N [--full]  # Sektor N gegen eingefrorenen Snapshot testen (startet eigenen Vite-Server)
```

Stand: Sektoren 01–17 komplett spielbar (je Missionen + Boss): Control Plane, Workloads, Services & Namespaces, Declarative Ops, Scheduling I, Scheduling II, Observability & Rollouts, Konfiguration, Pod-Muster (Multi-Container, InitContainers, Probes), Cluster-Wartung (cordon/drain/PDB, Version-Skew, kubeadm-Upgrade, etcd-Backup/Restore), Identität & TLS I (Authentifizierung, PKI, TLS im Cluster), Identität & TLS II (Zertifikate erstellen/prüfen, Certificates API, kubeconfig), Autorisierung (API-Gruppen, Autorisierungsmodi, RBAC, ClusterRoles, ServiceAccounts), Workload-Sicherheit (Image-Registries, Container-Sicherheit, SecurityContext, NetworkPolicies), Storage (Docker-Schichten & Volumes, CSI, hostPath/emptyDir, PV/PVC, StorageClass), Netzwerk-Grundlagen (Routing/Gateway, DNS & CoreDNS, Network Namespaces, Docker-Netzwerk & CNI, Cluster-/Pod-Netzwerk), Cluster-Netzwerk (CNI in K8s, Weave & IPAM, Service-Networking/kube-proxy, Cluster-DNS/CoreDNS, Ingress). Sektor 18 ist in der Weltkarte angelegt und im Codex › Quellenatlas dokumentiert; seine Missionen sind noch nicht übertragen („versiegelt“). Details: `docs/CONTENT_MAP.md`, `docs/ARCHITECTURE.md`, `docs/PROJECT_STATUS.md`.
