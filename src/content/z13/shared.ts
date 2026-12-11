import { apiManifest } from '../../core/auth'
import type { LabSeed } from '../../core/types'

export const MAN = '/etc/kubernetes/manifests/kube-apiserver.yaml'
export const MOUNT = [{ name: 'auth', mountPath: '/opt/auth', hostPath: '/opt/auth' }]
export const NODES = [{ name: 'controlplane', role: 'control-plane' as const }, { name: 'node01' }]
export const RESTART = [`mv ${MAN} /tmp/`, `mv /tmp/kube-apiserver.yaml ${MAN}`]
/** API-Server mit statischer Token-Datei (`tok-u` = Benutzer u1) und optionalem Autorisierungsflag; /opt/auth ist eingehängt. */
export const tokenSeed = (flags: string[] = [], extra: Partial<LabSeed> = {}, tokens = 'tok-u,u1,id1\n'): LabSeed => ({
  nodes: [{ name: 'controlplane', role: 'control-plane', manifests: { 'kube-apiserver.yaml': apiManifest({ remove: ['authorization-mode'], flags: ['--token-auth-file=/opt/auth/tokens.csv', ...flags], mounts: MOUNT }) } }, { name: 'node01' }],
  deployments: [{ name: 'web', image: 'nginx', replicas: 2 }],
  ...extra,
  files: { '/opt/auth/tokens.csv': { text: tokens, kind: 'Object' }, ...(extra.files ?? {}) },
} as LabSeed)
export const ADD_FLAG = (flag: string) => `sed -i 's#    - kube-apiserver#    - kube-apiserver\\n    - ${flag}#' ${MAN}`
