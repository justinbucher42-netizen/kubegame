import type { GameState, SkillId } from './types'
import { CONCEPTS } from '../content'
import { knowledgeState, STATE_RANK } from './srs'

export const SKILLS: { id: SkillId; name: string; blurb: string; icon: string; nodes: string[] }[] = [
  { id: 'architecture', name: 'Kubernetes Architecture', blurb: 'Control Plane, Worker, CRI, etcd, HA', icon: 'cpu', nodes: ['Komponenten-Kenner', 'API-Flow-Leser', 'Plane-Architekt', 'Cluster-Designer', 'Master der Architektur'] },
  { id: 'workloads', name: 'Pods & Workloads', blurb: 'Pods, ReplicaSets, Deployments, Muster', icon: 'boxes', nodes: ['Pod-Lehrling', 'Replikations-Meister', 'Rollout-Pilot', 'Pattern-Schmied', 'Workload-Virtuose'] },
  { id: 'networking', name: 'Networking', blurb: 'Services, CNI, DNS, Ingress', icon: 'network', nodes: ['Service-Scout', 'Paket-Verfolger', 'CNI-Techniker', 'Ingress-Lotse', 'Netzwerk-Architekt'] },
  { id: 'storage', name: 'Storage', blurb: 'Volumes, PV/PVC, StorageClass, CSI', icon: 'database', nodes: ['Volume-Lehrling', 'Claim-Meister', 'Provisioner', 'CSI-Kenner', 'Daten-Hüter'] },
  { id: 'scheduling', name: 'Scheduling', blurb: 'Filter/Score, Taints, Affinity, Ressourcen', icon: 'target', nodes: ['Platzierungs-Lehrling', 'Taint-Taktiker', 'Affinity-Stratege', 'Ressourcen-Planer', 'Scheduler-Meister'] },
  { id: 'security', name: 'Security', blurb: 'TLS, RBAC, SecurityContext, NetworkPolicy', icon: 'shield', nodes: ['Zugriffs-Wächter', 'Zertifikats-Schmied', 'RBAC-Ritter', 'Policy-Autor', 'Security-Architekt'] },
  { id: 'configuration', name: 'Configuration', blurb: 'ConfigMaps, Secrets, Env, Args', icon: 'sliders', nodes: ['Env-Einsteiger', 'ConfigMap-Kenner', 'Secret-Hüter', 'Config-Profi', 'Config-Meister'] },
  { id: 'troubleshooting', name: 'Troubleshooting', blurb: 'Logs, Events, describe, Diagnose-Tools', icon: 'bug', nodes: ['Log-Leser', 'Event-Detektiv', 'Tool-Kundiger', 'Root-Cause-Jäger', 'Incident-Commander'] },
  { id: 'operations', name: 'Cluster Operations', blurb: 'Upgrades, Backup, kubeadm, HA', icon: 'wrench', nodes: ['kubectl-Praktiker', 'Manifest-Autor', 'Upgrade-Pilot', 'Backup-Wächter', 'Operations-Meister'] },
]

const W = { new: 0, learned: 1, reviewing: 2, secure: 3, mastered: 5 } as const

export interface SkillProgress {
  id: SkillId; total: number; learned: number; secure: number; mastered: number; points: number; level: number; nodesUnlocked: boolean[]
}
/** Knoten schalten durch tatsächliche Leistung frei: Stufe 1-2 durch Lernen, 3-5 durch gefestigtes Wissen (Wiederholungen). */
export function skillProgress(s: GameState, skill: SkillId): SkillProgress {
  const cs = CONCEPTS.filter(c => c.skill === skill)
  let learned = 0, secure = 0, mastered = 0, points = 0
  for (const c of cs) {
    const st = knowledgeState(s.cards[c.id]); points += W[st]
    if (STATE_RANK[st] >= 1) learned++
    if (STATE_RANK[st] >= 3) secure++
    if (st === 'mastered') mastered++
  }
  const nodesUnlocked = [learned >= 1, learned >= 3, secure >= 2, secure >= 5 || (cs.length > 0 && secure >= cs.length && cs.length >= 3), mastered >= 3]
  return { id: skill, total: cs.length, learned, secure, mastered, points, level: nodesUnlocked.filter(Boolean).length, nodesUnlocked }
}
