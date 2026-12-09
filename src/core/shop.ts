export type ShopKind = 'accent' | 'avatar' | 'frame' | 'prompt'
export interface ShopItem { id: string; kind: ShopKind; name: string; price: number; minLevel?: number; value: string }

/** Ausschließlich kosmetisch – Credits verschaffen niemals Lernvorteile (keine Hinweise, keine Lösungen, kein XP). */
export const SHOP: ShopItem[] = [
  { id: 'accent.cyan', kind: 'accent', name: 'Cyan (Standard)', price: 0, value: '34 211 238' },
  { id: 'accent.violet', kind: 'accent', name: 'Violett', price: 120, value: '167 139 250' },
  { id: 'accent.emerald', kind: 'accent', name: 'Smaragd', price: 120, value: '52 211 153' },
  { id: 'accent.amber', kind: 'accent', name: 'Bernstein', price: 160, value: '251 191 36' },
  { id: 'accent.rose', kind: 'accent', name: 'Rosé', price: 200, minLevel: 4, value: '251 113 133' },
  { id: 'avatar.cpu', kind: 'avatar', name: 'CPU-Kern', price: 0, value: 'cpu' },
  { id: 'avatar.terminal', kind: 'avatar', name: 'Terminal', price: 60, value: 'terminal' },
  { id: 'avatar.shield', kind: 'avatar', name: 'Schild', price: 100, value: 'shield' },
  { id: 'avatar.rocket', kind: 'avatar', name: 'Rakete', price: 140, value: 'rocket' },
  { id: 'avatar.ghost', kind: 'avatar', name: 'Phantom', price: 180, minLevel: 3, value: 'ghost' },
  { id: 'avatar.atom', kind: 'avatar', name: 'Atom', price: 240, minLevel: 5, value: 'atom' },
  { id: 'frame.none', kind: 'frame', name: 'Kein Rahmen', price: 0, value: 'none' },
  { id: 'frame.glow', kind: 'frame', name: 'Leuchtrahmen', price: 150, value: 'glow' },
  { id: 'frame.double', kind: 'frame', name: 'Doppelrahmen', price: 220, minLevel: 3, value: 'double' },
  { id: 'prompt.nexus', kind: 'prompt', name: 'operator@nexus:~$', price: 0, value: 'operator@nexus:~$' },
  { id: 'prompt.root', kind: 'prompt', name: 'root@cluster:/#', price: 80, value: 'root@cluster:/#' },
  { id: 'prompt.k8s', kind: 'prompt', name: 'k8s ❯', price: 100, value: 'k8s ❯' },
]
export const shopById = (id: string) => SHOP.find(s => s.id === id)
