export function shuffle<T>(arr: T[], rnd: () => number = Math.random): T[] {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] }
  return a
}
export function dayKey(ts: number) { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
export function pct(n: number) { return Math.round(n * 100) + ' %' }
export function normCmd(s: string) { return s.trim().replace(/^\$\s*/, '').replace(/\s+/g, ' ') }
