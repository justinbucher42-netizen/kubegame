export const NODES = [{ name: 'controlplane', role: 'control-plane' as const }, { name: 'node01' }]
export const REG = { registries: [{ host: 'private-registry.io', user: 'ann', pass: 'geheim' }] }
export const pod = (name: string, body = '', image = 'ubuntu', labels = '', ns = '') => `apiVersion: v1\nkind: Pod\nmetadata:\n  name: ${name}\n${ns ? `  namespace: ${ns}\n` : ''}${labels}spec:\n${body}  containers:\n  - name: ${name}\n    image: ${image}\n    command: ["sleep", "3600"]\n`
export const POD_FILE = (text: string) => ({ text, kind: 'Pod' as const })
export const OBJ = (text: string) => ({ text, kind: 'Object' as const })
