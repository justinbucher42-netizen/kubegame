# Inhaltsübersicht der Lernquelle

Quelle: https://smcgown.com/blog/kubernetes – abgerufen am 2026-12-09. **Alle 90 Seiten waren erreichbar** (HTTP 200); es fehlen keine Unterseiten.

Befund zur Struktur: Die Quelle besteht aus **10 Kapiteln mit 90 Seiten** (89 nummerierte Seiten 1.1–10.1 plus „Kubernetes For Dummies“), nicht aus 18 Kapiteln à 5 Seiten. Um das gewünschte Spielkonzept (18 Zonen/Bosse) umzusetzen, wurden die Kapitel an Themengrenzen auf **18 Sektoren** verteilt (z. B. Kapitel 1 → 4 Sektoren, Kapitel 6 → 4 Sektoren, Kapitel 8 → 2 Sektoren). Die Zuordnung steht unten und in `src/content/sourceMap.ts`.

Lernziele, Konzepte, Schwierigkeit und Voraussetzungen wurden aus den Seitenüberschriften und -inhalten abgeleitet. Für bereits umgesetzte Seiten (Sektor 01) wurde der Seitentext vollständig gelesen und fachlich geprüft; Abweichungen/Präzisierungen gegenüber der Quelle sind dort im Spiel als „Quelle & Einordnung“ gekennzeichnet. Für die übrigen Seiten gilt: Struktur und Lernziele sind erfasst, **die Seiten werden vor der Umsetzung vollständig gelesen** und erst dann in Missionen übertragen.

Umsetzungsstatus: ✅ = als Mission im Spiel · ⬜ = erfasst, noch nicht in eine Mission übertragen.


## Sektor 1 · Control Plane – Das Herz von NEXUS

| Status | Seite | Titel | Stufe | Schwierigkeit | Lernziele | Wichtige Konzepte | Voraussetzungen |
|---|---|---|---|---|---|---|---|
| ✅ | [1.1](https://smcgown.com/blog/kubernetes/1-1-kubernetes-architecture/) | Architektur-Überblick | Grundlagen | ●○○○○ | Control-Plane- und Worker-Komponenten benennen und ihre Aufgaben zuordnen | Master/Worker, etcd, kube-apiserver, controller-manager, kubelet, kube-proxy, Runtime | – |
| ✅ | [1.2](https://smcgown.com/blog/kubernetes/1-2-kubernetes-cri/) | Container Runtime Interface (CRI) | Fortgeschritten | ●●○○○ | Warum CRI/OCI existieren; containerd vs. Docker; ctr, nerdctl, crictl | CRI, OCI, containerd, Dockershim, crictl, nerdctl | 1.1 |
| ✅ | [1.3](https://smcgown.com/blog/kubernetes/1-3-etcd-clusters/) | etcd | Grundlagen | ●●○○○ | etcd als Zustandsspeicher; etcdctl API v3; Schlüsselstruktur /registry; etcd im kubeadm-Cluster | etcd, etcdctl, /registry, ETCDCTL_API, HA-Option --initial-cluster | 1.1 |
| ✅ | [1.4](https://smcgown.com/blog/kubernetes/1-4-kube-api-server/) | kube-apiserver | Grundlagen | ●●○○○ | Der API-Server als einziges Gateway; Ablauf der Pod-Erstellung über API, Scheduler, kubelet | REST-API, Authentifizierung, Validierung, etcd-Zugriff | 1.1, 1.3 |
| ✅ | [1.5](https://smcgown.com/blog/kubernetes/1-5-kube-controller-manager/) | kube-controller-manager | Grundlagen | ●●○○○ | Controller-Prinzip (Reconciliation); Node- und Replication-Controller; Zeitwerte | Controller, Node Controller (5s/40s/5min), Replication Controller | 1.4 |
| ✅ | [1.6](https://smcgown.com/blog/kubernetes/1-6-kube-scheduler/) | kube-scheduler | Grundlagen | ●●○○○ | Filter- und Ranking-Phase; Scheduler platziert nicht selbst | Filtern, Bewerten, Binding | 1.4 |
| ✅ | [1.7](https://smcgown.com/blog/kubernetes/1-7-kubelet/) | kubelet | Grundlagen | ●○○○○ | Knoten-Registrierung, Pod-Start über die Runtime, Statusmeldung; wird nicht von kubeadm installiert | kubelet, Node-Registrierung | 1.2, 1.4 |
| ✅ | [1.8](https://smcgown.com/blog/kubernetes/1-8-kube-proxy/) | kube-proxy | Grundlagen | ●●○○○ | Pod-Netz vs. Service-Netz; kube-proxy erzeugt iptables-Regeln; läuft als DaemonSet | kube-proxy, Service-IP, iptables, DaemonSet | 1.4 |

## Sektor 2 · Workloads – Pods, ReplicaSets, Deployments

| Status | Seite | Titel | Stufe | Schwierigkeit | Lernziele | Wichtige Konzepte | Voraussetzungen |
|---|---|---|---|---|---|---|---|
| ✅ | [0.0](https://smcgown.com/blog/kubernetes/kubernetes-for-dummies/) | Kubernetes für Einsteiger (Minikube-Praxis) | Grundlagen | ●○○○○ | Minikube starten, Deployment erstellen, bearbeiten, debuggen, löschen, Konfigurationsdateien anwenden | Minikube, Deployment, kubectl-Grundbefehle, Debugging | – |
| ✅ | [1.9](https://smcgown.com/blog/kubernetes/1-9-pods/) | Pods | Grundlagen | ●○○○○ | Pod als kleinste Einheit; Pod-YAML mit apiVersion/kind/metadata/spec | Pod, YAML-Grundstruktur, kubectl run/create | 1.1 |
| ✅ | [1.10](https://smcgown.com/blog/kubernetes/1-10-replicasets/) | ReplicaSets | Grundlagen | ●●○○○ | Replikation, Selector/Labels, Skalierung | ReplicaSet, Replication Controller, selector, scale | 1.9, 2.2 |
| ✅ | [1.11](https://smcgown.com/blog/kubernetes/1-11-deployments/) | Deployments | Grundlagen | ●●○○○ | Deployment als Schicht über ReplicaSets; Rolling Updates | Deployment, ReplicaSet | 1.10 |
| ✅ | [1.12](https://smcgown.com/blog/kubernetes/1-12-certification-tips/) | Zertifizierungs-Tipps | Grundlagen | ●○○○○ | Imperative Kurzbefehle und Schnellzugriff auf YAML (dry-run) | --dry-run=client -o yaml, Aliase | 1.11 |

## Sektor 3 · Services & Namespaces – Adressierbarkeit und Isolation

| Status | Seite | Titel | Stufe | Schwierigkeit | Lernziele | Wichtige Konzepte | Voraussetzungen |
|---|---|---|---|---|---|---|---|
| ✅ | [1.13](https://smcgown.com/blog/kubernetes/1-13-services/) | Services | Grundlagen | ●●○○○ | Services entkoppeln Clients von Pods; NodePort | Service, NodePort, Selector | 1.9 |
| ✅ | [1.14](https://smcgown.com/blog/kubernetes/1-14-services-cluster-ip/) | Services: ClusterIP | Grundlagen | ●●○○○ | Interne Service-IP und Backend-Pools | ClusterIP, Endpoints | 1.13 |
| ✅ | [1.15](https://smcgown.com/blog/kubernetes/1-15-services-load-balancer/) | Services: LoadBalancer | Grundlagen | ●●○○○ | Externer Load Balancer in der Cloud | LoadBalancer | 1.13 |
| ✅ | [1.16](https://smcgown.com/blog/kubernetes/1-16-namespaces/) | Namespaces | Grundlagen | ●●○○○ | Isolation, DNS-Namen, ResourceQuota, Kontextwechsel | Namespace, ResourceQuota, FQDN | 1.13 |

## Sektor 4 · Declarative Ops – apply, kubeadm & die Kunst des Wunschzustands

| Status | Seite | Titel | Stufe | Schwierigkeit | Lernziele | Wichtige Konzepte | Voraussetzungen |
|---|---|---|---|---|---|---|---|
| ✅ | [1.17](https://smcgown.com/blog/kubernetes/1-17-imperative-vs-declarative/) | Imperativ vs. deklarativ | Grundlagen | ●●○○○ | Ansätze unterscheiden und sinnvoll einsetzen | create, replace, apply | 1.9 |
| ✅ | [1.18](https://smcgown.com/blog/kubernetes/1-18-kubectl-apply-command/) | kubectl apply | Fortgeschritten | ●●●○○ | Three-Way-Merge, last-applied-configuration | apply, last-applied-configuration | 1.17 |
| ✅ | [1.19](https://smcgown.com/blog/kubernetes/1-19-kubeadm/) | kubeadm | Fortgeschritten | ●●●○○ | Cluster mit kubeadm initialisieren; Netzwerk-Add-on; Worker joinen | kubeadm init, join, CNI | 1.1, 1.7 |

## Sektor 5 · Scheduling I – Labels, Taints, Affinity

| Status | Seite | Titel | Stufe | Schwierigkeit | Lernziele | Wichtige Konzepte | Voraussetzungen |
|---|---|---|---|---|---|---|---|
| ✅ | [2.1](https://smcgown.com/blog/kubernetes/2-1-manual-scheduling/) | Manuelles Scheduling | Grundlagen | ●●○○○ | nodeName und Binding-Objekt | nodeName, Binding | 1.6 |
| ✅ | [2.2](https://smcgown.com/blog/kubernetes/2-2-labels-and-selectors/) | Labels & Selectors | Grundlagen | ●○○○○ | Gruppieren und Auswählen von Objekten | labels, selectors, annotations | 1.9 |
| ✅ | [2.3](https://smcgown.com/blog/kubernetes/2-3-taints-and-tolerations/) | Taints & Tolerations | Fortgeschritten | ●●●○○ | Knoten stoßen Pods ab; Tolerations erlauben Platzierung | taint, toleration, NoSchedule, PreferNoSchedule, NoExecute | 2.1 |
| ✅ | [2.4](https://smcgown.com/blog/kubernetes/2-4-node-selectors/) | Node Selectors | Grundlagen | ●●○○○ | Pods mittels Node-Labels auf Knoten festlegen | nodeSelector, Node-Labels | 2.2 |
| ✅ | [2.5](https://smcgown.com/blog/kubernetes/2-5-node-affinity/) | Node Affinity | Fortgeschritten | ●●●○○ | Ausdrucksstärkere Platzierungsregeln | nodeAffinity, required/preferred, operators | 2.4 |
| ✅ | [2.6](https://smcgown.com/blog/kubernetes/2-6-taints-and-tolerations-vs-node-affinity/) | Taints vs. Node Affinity | Fortgeschritten | ●●●○○ | Beides kombinieren für dedizierte Knoten | Kombination Taints+Affinity | 2.3, 2.5 |

## Sektor 6 · Scheduling II – Ressourcen, DaemonSets, Scheduler

| Status | Seite | Titel | Stufe | Schwierigkeit | Lernziele | Wichtige Konzepte | Voraussetzungen |
|---|---|---|---|---|---|---|---|
| ✅ | [2.7](https://smcgown.com/blog/kubernetes/2-7-resource-requirements-and-limits/) | Ressourcen: Requests & Limits | Fortgeschritten | ●●●○○ | CPU/Memory requests, limits, LimitRange, ResourceQuota | requests, limits, OOMKill, Throttling, LimitRange | 1.9 |
| ✅ | [2.8](https://smcgown.com/blog/kubernetes/2-8-daemonsets/) | DaemonSets | Grundlagen | ●●○○○ | Ein Pod pro Knoten | DaemonSet | 1.10 |
| ✅ | [2.9](https://smcgown.com/blog/kubernetes/2-9-static-pods/) | Static Pods | Fortgeschritten | ●●●○○ | kubelet startet Pods aus Manifest-Verzeichnis ohne API-Server | static pod, staticPodPath, /etc/kubernetes/manifests | 1.7 |
| ✅ | [2.10](https://smcgown.com/blog/kubernetes/2-10-multiple-schedulers/) | Mehrere Scheduler | Produktion | ●●●●○ | Eigene Scheduler betreiben und Pods zuweisen (schedulerName) | schedulerName, leader-elect | 1.6 |
| ✅ | [2.11](https://smcgown.com/blog/kubernetes/2-11-configuring-scheduler-profiles/) | Scheduler-Profile | Produktion | ●●●●○ | Scheduling Framework: Extension-Points und Plugins | KubeSchedulerConfiguration, Plugins | 2.10 |

## Sektor 7 · Observability & Rollouts – Monitoring, Logs, Updates

| Status | Seite | Titel | Stufe | Schwierigkeit | Lernziele | Wichtige Konzepte | Voraussetzungen |
|---|---|---|---|---|---|---|---|
| ✅ | [3.1](https://smcgown.com/blog/kubernetes/3-1-monitor-cluster-components/) | Cluster-Komponenten überwachen | Grundlagen | ●●○○○ | Metrics Server, kubectl top | Metrics Server, kubectl top | 1.7 |
| ✅ | [3.2](https://smcgown.com/blog/kubernetes/3-2-managing-application-logs/) | Anwendungs-Logs | Grundlagen | ●○○○○ | kubectl logs, mehrere Container | kubectl logs, -c | 1.9 |
| ✅ | [4.1](https://smcgown.com/blog/kubernetes/4-1-rolling-updates-and-rollbacks/) | Rolling Updates & Rollbacks | Fortgeschritten | ●●●○○ | Strategien Recreate/RollingUpdate; rollout status/undo | rollout, strategy, undo | 1.11 |

## Sektor 8 · Konfiguration – Commands, ConfigMaps, Secrets

| Status | Seite | Titel | Stufe | Schwierigkeit | Lernziele | Wichtige Konzepte | Voraussetzungen |
|---|---|---|---|---|---|---|---|
| ✅ | [4.2](https://smcgown.com/blog/kubernetes/4-2-configuring-applications/) | Anwendungen konfigurieren | Grundlagen | ●●○○○ | command/args vs. ENTRYPOINT/CMD; Umgebungsvariablen | command, args, env | 1.9 |
| ✅ | [4.3](https://smcgown.com/blog/kubernetes/4-3-configuring-configmaps/) | ConfigMaps | Grundlagen | ●●○○○ | Konfiguration entkoppeln, env/envFrom/Volume | ConfigMap | 4.2 |
| ✅ | [4.4](https://smcgown.com/blog/kubernetes/4-4-configuring-secrets/) | Secrets | Produktion | ●●●○○ | Base64 ist keine Verschlüsselung; Encryption at Rest | Secret, base64, EncryptionConfiguration | 4.3, 1.3 |

## Sektor 9 · Pod-Muster – Multi-Container, Init, Self-Healing

| Status | Seite | Titel | Stufe | Schwierigkeit | Lernziele | Wichtige Konzepte | Voraussetzungen |
|---|---|---|---|---|---|---|---|
| ✅ | [4.5](https://smcgown.com/blog/kubernetes/4-5-multi-container-pods/) | Multi-Container-Pods | Fortgeschritten | ●●●○○ | Sidecar, Adapter, Ambassador | sidecar, adapter, ambassador | 1.9 |
| ✅ | [4.6](https://smcgown.com/blog/kubernetes/4-6-initcontainers/) | InitContainers | Fortgeschritten | ●●●○○ | Vorbedingungen vor App-Start | initContainers | 4.5 |
| ✅ | [4.7](https://smcgown.com/blog/kubernetes/4-7-self-healing-applications/) | Self-Healing | Fortgeschritten | ●●●○○ | Probes und Restart-Policy | liveness, readiness, restartPolicy | 1.9 |

## Sektor 10 · Cluster-Wartung – Upgrades, Backup, Restore

| Status | Seite | Titel | Stufe | Schwierigkeit | Lernziele | Wichtige Konzepte | Voraussetzungen |
|---|---|---|---|---|---|---|---|
| ✅ | [5.1](https://smcgown.com/blog/kubernetes/5-1-operating-system-upgrade/) | OS-Upgrade | Produktion | ●●●○○ | drain, cordon, uncordon; Eviction-Timeout | drain, cordon, uncordon | 1.5 |
| ✅ | [5.2](https://smcgown.com/blog/kubernetes/5-2-kubernetes-software-versions/) | Kubernetes-Versionen | Grundlagen | ●●○○○ | Semantic Versioning, Version-Skew | Release, Skew | 1.1 |
| ✅ | [5.3](https://smcgown.com/blog/kubernetes/5-3-cluster-upgrade-process/) | Cluster-Upgrade | Produktion | ●●●●○ | kubeadm upgrade: Control Plane zuerst, dann Worker | kubeadm upgrade, Reihenfolge | 5.1, 5.2 |
| ✅ | [5.4](https://smcgown.com/blog/kubernetes/5-4-working-with-etcdctl/) | Arbeiten mit etcdctl | Fortgeschritten | ●●●○○ | etcdctl-Grundlagen mit Zertifikaten | etcdctl, Zertifikatsparameter | 1.3 |
| ✅ | [5.5](https://smcgown.com/blog/kubernetes/5-5-backup-and-restore-methods/) | Backup & Restore | Produktion | ●●●●○ | etcd-Snapshot, Restore, Ressourcen-Backup | snapshot save/restore, data-dir | 5.4 |

## Sektor 11 · Identität & TLS I – Primitive, Authentication, PKI

| Status | Seite | Titel | Stufe | Schwierigkeit | Lernziele | Wichtige Konzepte | Voraussetzungen |
|---|---|---|---|---|---|---|---|
| ✅ | [6.1](https://smcgown.com/blog/kubernetes/6-1-security-primitives/) | Sicherheits-Primitive | Grundlagen | ●●○○○ | Wer darf was? Authentifizierung vs. Autorisierung | AuthN, AuthZ | 1.4 |
| ✅ | [6.2](https://smcgown.com/blog/kubernetes/6-2-authentication/) | Authentication | Fortgeschritten | ●●●○○ | Mechanismen: statische Dateien, Zertifikate, Tokens | Auth-Mechanismen | 6.1 |
| ✅ | [6.3](https://smcgown.com/blog/kubernetes/6-3-tls-certification-creation/) | TLS & PKI-Grundlagen | Fortgeschritten | ●●●○○ | Asymmetrische Verschlüsselung, Zertifikate, CAs | Schlüsselpaar, Zertifikat, CA | 6.1 |
| ✅ | [6.4](https://smcgown.com/blog/kubernetes/6-4-tls-in-k8s/) | TLS in Kubernetes | Fortgeschritten | ●●●○○ | Server- und Client-Zertifikate der Komponenten | Server-/Client-Certs | 6.3 |

## Sektor 12 · Identität & TLS II – Zertifikate erstellen, Certificates API, kubeconfig

| Status | Seite | Titel | Stufe | Schwierigkeit | Lernziele | Wichtige Konzepte | Voraussetzungen |
|---|---|---|---|---|---|---|---|
| ✅ | [6.5](https://smcgown.com/blog/kubernetes/6-5-tls-in-k8s-certificate-creation/) | Zertifikate erstellen | Produktion | ●●●●○ | openssl: Key, CSR, Signatur; Zertifikate pro Komponente | openssl, CSR | 6.4 |
| ✅ | [6.6](https://smcgown.com/blog/kubernetes/6-6-view-certificate-details/) | Zertifikatsdetails prüfen | Produktion | ●●●○○ | Zertifikate lesen und Fehler finden | openssl x509, Audit | 6.5 |
| ✅ | [6.7](https://smcgown.com/blog/kubernetes/6-7-certificates-api/) | Certificates API | Fortgeschritten | ●●●○○ | CertificateSigningRequest anlegen, approven | CSR-Objekt, approve | 6.5 |
| ✅ | [6.8](https://smcgown.com/blog/kubernetes/6-8-kubeconfig/) | kubeconfig | Grundlagen | ●●○○○ | clusters/users/contexts; Kontextwechsel | kubeconfig, context | 6.2 |

## Sektor 13 · Autorisierung – API Groups, RBAC, ServiceAccounts

| Status | Seite | Titel | Stufe | Schwierigkeit | Lernziele | Wichtige Konzepte | Voraussetzungen |
|---|---|---|---|---|---|---|---|
| ⬜ | [6.9](https://smcgown.com/blog/kubernetes/6-9-api-groups/) | API Groups | Fortgeschritten | ●●●○○ | core vs. named groups; kubectl proxy | API groups, kubectl proxy | 1.4 |
| ⬜ | [6.10](https://smcgown.com/blog/kubernetes/6-10-authorization/) | Autorisierung | Fortgeschritten | ●●●○○ | Node, ABAC, RBAC, Webhook; AlwaysAllow/Deny | Authorization modes | 6.1 |
| ⬜ | [6.11](https://smcgown.com/blog/kubernetes/6-11-rbac/) | RBAC | Fortgeschritten | ●●●○○ | Role, RoleBinding, auth can-i | Role, RoleBinding | 6.10 |
| ⬜ | [6.12](https://smcgown.com/blog/kubernetes/6-12-cluster-roles-and-role-bindings/) | ClusterRoles & Bindings | Fortgeschritten | ●●●○○ | Cluster-weite Ressourcen vs. Namespaces | ClusterRole, ClusterRoleBinding | 6.11 |
| ⬜ | [6.13](https://smcgown.com/blog/kubernetes/6-13-service-accounts/) | ServiceAccounts | Produktion | ●●●●○ | Token-Änderungen in 1.22 und 1.24 | ServiceAccount, TokenRequest | 6.11 |

## Sektor 14 · Workload-Sicherheit – Images, SecurityContext, NetworkPolicies

| Status | Seite | Titel | Stufe | Schwierigkeit | Lernziele | Wichtige Konzepte | Voraussetzungen |
|---|---|---|---|---|---|---|---|
| ⬜ | [6.14](https://smcgown.com/blog/kubernetes/6-14-image-security/) | Image-Sicherheit | Produktion | ●●●○○ | Registries, Private Images, imagePullSecrets | imagePullSecrets, Registry | 4.4 |
| ⬜ | [6.15](https://smcgown.com/blog/kubernetes/6-15-docker-security/) | Container-Sicherheit | Produktion | ●●●○○ | Linux-Benutzer, Capabilities | Root, capabilities | 6.14 |
| ⬜ | [6.16](https://smcgown.com/blog/kubernetes/6-16-security-contexts/) | SecurityContext | Produktion | ●●●○○ | runAsUser, capabilities auf Pod-/Containerebene | securityContext | 6.15 |
| ⬜ | [6.17](https://smcgown.com/blog/kubernetes/6-17-network-policies/) | NetworkPolicies | Produktion | ●●●○○ | Ingress/Egress-Regeln, Selektoren | NetworkPolicy | 2.2, 8.8 |
| ⬜ | [6.18](https://smcgown.com/blog/kubernetes/6-18-developing-network-policies/) | NetworkPolicies entwickeln | Produktion | ●●●●○ | Konkrete Regeln mit Namespace/IP-Block-Selektoren | podSelector, namespaceSelector, ipBlock | 6.17 |

## Sektor 15 · Storage – Volumes, PV, PVC, StorageClass

| Status | Seite | Titel | Stufe | Schwierigkeit | Lernziele | Wichtige Konzepte | Voraussetzungen |
|---|---|---|---|---|---|---|---|
| ⬜ | [7.1](https://smcgown.com/blog/kubernetes/7-1-storage-in-docker/) | Storage in Docker | Grundlagen | ●●○○○ | Layer, Copy-on-Write, Volumes, Bind Mounts, Storage-Treiber | Layers, Volumes, Bind Mounts | 1.2 |
| ⬜ | [7.2](https://smcgown.com/blog/kubernetes/7-2-volume-driver-plugins/) | Volume-Treiber | Grundlagen | ●●○○○ | Volume-Plugins | Volume Driver | 7.1 |
| ⬜ | [7.3](https://smcgown.com/blog/kubernetes/7-3-container-storage-interface-csi/) | Container Storage Interface | Fortgeschritten | ●●●○○ | CSI als Standard für Storage-Anbieter | CSI | 7.2, 1.2 |
| ⬜ | [7.4](https://smcgown.com/blog/kubernetes/7-4-volumes/) | Volumes in Kubernetes | Grundlagen | ●●○○○ | hostPath, EBS und weitere | volumes, volumeMounts | 7.1, 1.9 |
| ⬜ | [7.5](https://smcgown.com/blog/kubernetes/7-5-persistent-volumes/) | PersistentVolumes | Fortgeschritten | ●●●○○ | Zentral verwalteter Speicher | PV, accessModes | 7.4 |
| ⬜ | [7.6](https://smcgown.com/blog/kubernetes/7-6-persistent-volume-claims/) | PersistentVolumeClaims | Fortgeschritten | ●●●○○ | Binding, Nutzung im Pod, Löschen | PVC, Binding, persistentVolumeReclaimPolicy | 7.5 |
| ⬜ | [7.7](https://smcgown.com/blog/kubernetes/7-7-storage-class/) | StorageClasses | Produktion | ●●●○○ | Dynamische Bereitstellung | StorageClass, Dynamic Provisioning | 7.6 |

## Sektor 16 · Netzwerk-Grundlagen – Switching, DNS, Namespaces, CNI

| Status | Seite | Titel | Stufe | Schwierigkeit | Lernziele | Wichtige Konzepte | Voraussetzungen |
|---|---|---|---|---|---|---|---|
| ⬜ | [8.1](https://smcgown.com/blog/kubernetes/8-1-switching-and-routing/) | Switching & Routing | Grundlagen | ●●○○○ | Switch, Router, Gateway, Linux-Host als Router | Switch, Router, Gateway, ip route | – |
| ⬜ | [8.2](https://smcgown.com/blog/kubernetes/8-2-dns/) | DNS | Grundlagen | ●●○○○ | Auflösung, /etc/hosts, Record-Typen, nslookup/dig | DNS, A/AAAA/CNAME | 8.1 |
| ⬜ | [8.3](https://smcgown.com/blog/kubernetes/8-3-core-dns/) | CoreDNS (Grundlagen) | Grundlagen | ●●○○○ | CoreDNS als DNS-Server | CoreDNS, Corefile | 8.2 |
| ⬜ | [8.4](https://smcgown.com/blog/kubernetes/8-4-network-namespaces/) | Network Namespaces | Fortgeschritten | ●●●●○ | ip netns, veth, Bridge, NAT, Port-Forwarding | netns, veth, bridge, NAT | 8.1 |
| ⬜ | [8.5](https://smcgown.com/blog/kubernetes/8-5-docker-networking/) | Docker Networking | Fortgeschritten | ●●●○○ | none/host/bridge; Port-Mapping via iptables | none, host, bridge | 8.4 |
| ⬜ | [8.6](https://smcgown.com/blog/kubernetes/8-6-container-network-interfaces/) | CNI | Fortgeschritten | ●●●○○ | Standardisiertes Container-Netzwerk | CNI Plugins | 8.4, 8.5 |
| ⬜ | [8.7](https://smcgown.com/blog/kubernetes/8-7-cluster-networking/) | Cluster-Netzwerk | Grundlagen | ●●○○○ | Knoten-Anforderungen und Ports | Ports (6443, 10250, 2379 ...) | 1.1 |
| ⬜ | [8.8](https://smcgown.com/blog/kubernetes/8-8-pod-networking/) | Pod-Netzwerk | Fortgeschritten | ●●●●○ | Bridge, veth, Routen; Automatisierung durch CNI | Pod-Netz-Modell | 8.4, 8.6 |

## Sektor 17 · Cluster-Netzwerk – CNI, IPAM, Services, CoreDNS, Ingress

| Status | Seite | Titel | Stufe | Schwierigkeit | Lernziele | Wichtige Konzepte | Voraussetzungen |
|---|---|---|---|---|---|---|---|
| ⬜ | [8.9](https://smcgown.com/blog/kubernetes/8-9-cni-in-kubernetes/) | CNI in Kubernetes | Fortgeschritten | ●●●○○ | CNI-Konfiguration auf Knoten | /etc/cni/net.d, /opt/cni/bin | 8.6 |
| ⬜ | [8.10](https://smcgown.com/blog/kubernetes/8-10-cni-weave/) | Weave | Fortgeschritten | ●●●○○ | Weave-CNI als DaemonSet | Weave | 8.9 |
| ⬜ | [8.11](https://smcgown.com/blog/kubernetes/8-11-ip-address-management/) | IP-Address-Management | Fortgeschritten | ●●●○○ | IPAM, host-local | IPAM | 8.9 |
| ⬜ | [8.12](https://smcgown.com/blog/kubernetes/8-12-service-networking/) | Service-Netzwerk | Fortgeschritten | ●●●●○ | ClusterIP/NodePort, kube-proxy-Modi | userspace, iptables, ipvs | 1.8, 8.8 |
| ⬜ | [8.13](https://smcgown.com/blog/kubernetes/8-13-dns-in-kubernetes/) | DNS im Cluster | Fortgeschritten | ●●●○○ | Service- und Pod-DNS-Einträge | FQDN | 8.12 |
| ⬜ | [8.14](https://smcgown.com/blog/kubernetes/8-14-core-dns-in-kubernetes/) | CoreDNS im Cluster | Fortgeschritten | ●●●○○ | Deployment, Corefile, resolv.conf | CoreDNS, kube-dns | 8.13 |
| ⬜ | [8.15](https://smcgown.com/blog/kubernetes/8-15-ingress/) | Ingress | Produktion | ●●●●○ | Ingress-Controller, path-/host-basiertes Routing | Ingress, Ingress Controller | 8.12 |

## Sektor 18 · Design & High Availability – Cluster entwerfen, HA, etcd-Quorum, kubeadm-Lab

| Status | Seite | Titel | Stufe | Schwierigkeit | Lernziele | Wichtige Konzepte | Voraussetzungen |
|---|---|---|---|---|---|---|---|
| ⬜ | [9.1](https://smcgown.com/blog/kubernetes/9-1-design-a-kubernetes-cluster/) | Cluster entwerfen | Produktion | ●●●○○ | Zweck, Größe, Hosting | Design | 1.1 |
| ⬜ | [9.2](https://smcgown.com/blog/kubernetes/9-2-k8s-hosting-infrastructure/) | Hosting-Infrastruktur | Grundlagen | ●●○○○ | Lokal vs. Cloud; Turnkey vs. Hosted | Turnkey, Hosted | 9.1 |
| ⬜ | [9.3](https://smcgown.com/blog/kubernetes/9-3-high-availability/) | High Availability | Produktion | ●●●●○ | Mehrere Control-Plane-Knoten, Load Balancer | HA | 1.4, 1.5, 1.6 |
| ⬜ | [9.4](https://smcgown.com/blog/kubernetes/9-4-etcd-in-high-availability/) | etcd in HA | Produktion | ●●●●○ | Raft, Quorum, ungerade Clustergrößen | Quorum, Leader | 1.3, 9.3 |
| ⬜ | [10.1](https://smcgown.com/blog/kubernetes/10-1-kubeadm-vagrant-deployment/) | Cluster-Lab mit Vagrant | Grundlagen | ●●○○○ | VMs für kubeadm-Übungen bereitstellen | Vagrant, libvirt | 1.19 |
