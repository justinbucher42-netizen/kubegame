let ctx: AudioContext | null = null
let enabled = true
let vol = 0.5
export function configureSound(on: boolean, v: number) { enabled = on; vol = v }
function tone(freq: number, dur: number, type: OscillatorType = 'sine', delay = 0, gain = 0.15) {
  if (!enabled) return
  try {
    ctx ??= new (window.AudioContext || (window as any).webkitAudioContext)()
    const t = ctx.currentTime + delay
    const o = ctx.createOscillator(); const g = ctx.createGain()
    o.type = type; o.frequency.value = freq
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain * vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + dur + 0.02)
  } catch { /* Audio nicht verfügbar */ }
}
export const sfx = {
  click: () => tone(520, 0.05, 'triangle'),
  ok: () => { tone(660, 0.1, 'sine'); tone(880, 0.16, 'sine', 0.09) },
  bad: () => { tone(200, 0.18, 'sawtooth', 0, 0.1); tone(150, 0.2, 'sawtooth', 0.1, 0.1) },
  level: () => [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.22, 'triangle', i * 0.1)),
  boss: () => [196, 147, 196, 262].forEach((f, i) => tone(f, 0.3, 'square', i * 0.12, 0.08)),
}
