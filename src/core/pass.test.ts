import { describe, it, expect } from 'vitest'
import { sha256, checkPass, PASS_HASH } from './pass'
import { defaultState } from './storage'
import { ZONES, missionsOfZone } from '../content'
import { zoneUnlocked, missionStatus, bossStatus, nextMission } from './unlock'

describe('Freischalt-Passwort', () => {
  it('sha256 liefert die Standard-Testvektoren (leer, abc, Zwei-Block-Nachricht)', () => {
    expect(sha256('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
    expect(sha256('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
    expect(sha256('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')).toBe('248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1')
  })
  it('falsches Passwort wird abgelehnt, Hash ist gesetzt', () => {
    expect(PASS_HASH).toMatch(/^[0-9a-f]{64}$/); expect(checkPass('falsch')).toBe(false); expect(checkPass('')).toBe(false)
  })
  it('ohne Flag gesperrt, mit Flag alles spielbar; XP/Fortschritt bleiben unberührt', () => {
    const s = defaultState(); const z18 = ZONES[17]; const m = missionsOfZone(z18.id)[2]
    expect(zoneUnlocked(s, z18)).toBe(false); expect(missionStatus(s, m)).toBe('locked'); expect(bossStatus(s, z18.id)).toBe('locked')
    s.settings.skipUnlocked = true
    expect(zoneUnlocked(s, z18)).toBe(true); expect(missionStatus(s, m)).toBe('available'); expect(bossStatus(s, z18.id)).toBe('available')
    expect(s.xp).toBe(0); expect(Object.keys(s.missions).length).toBe(0)
    expect(nextMission(s)?.zoneId).toBe(ZONES[0].id)
    s.missions[missionsOfZone(ZONES[4].id)[0].id] = { completedAt: 1, plays: 1, bestScore: 1, perfect: true }
    expect(nextMission(s)?.zoneId).toBe(ZONES[4].id)
  })
})
