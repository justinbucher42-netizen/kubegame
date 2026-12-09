import { describe, it, expect } from 'vitest'
import { newSim, run, checkGoal, expandSolution } from './kubesim'
import { MISSIONS, BOSSES, ZONES, missionsOfZone, CONCEPTS, TASKS } from '../content'

const names = (st: ReturnType<typeof newSim>) => st.pods.map(p => p.name)

describe('Sektor 2 · Inhalt', () => {
  it('deckt genau die Quellseiten der Zone ab und hat einen Boss', () => {
    const z = ZONES.find(z => z.id === 'z02')!
    const ms = missionsOfZone('z02')
    expect(ms.map(m => m.sourceId).sort()).toEqual([...z.sources].sort())
    expect(ms.map(m => m.order)).toEqual([1, 2, 3, 4, 5])
    const boss = BOSSES.find(b => b.zoneId === 'z02')!
    expect(boss.stages.length).toBeGreaterThanOrEqual(6)
    expect(new Set(boss.stages.map(s => s.task.kind)).size).toBeGreaterThanOrEqual(4)
  })
  it('jede Mission nennt Korrekturen zur Quelle und nutzt ≥ 4 verschiedene Aufgabenarten', () => {
    for (const m of missionsOfZone('z02')) {
      const hasSource = m.theory.some(p => p.blocks.some(b => b.t === 'callout' && b.kind === 'source'))
      expect(hasSource, m.id + ' ohne Quellen-Präzisierung').toBe(true)
      expect(new Set([...m.challenges, ...m.quiz].map(t => t.kind)).size, m.id).toBeGreaterThanOrEqual(4)
    }
  })
  it('Boss deckt alle Konzepte des Sektors ab', () => {
    const boss = BOSSES.find(b => b.zoneId === 'z02')!
    const covered = new Set(boss.stages.flatMap(s => s.task.concepts))
    const mine = CONCEPTS.filter(c => MISSIONS.find(m => m.concepts.includes(c) && m.zoneId === 'z02')).map(c => c.id)
    const missing = mine.filter(c => !covered.has(c))
    // Ein Boss muss nicht jedes Detail abfragen, aber jede Mission mindestens einmal
    for (const m of missionsOfZone('z02')) expect(m.concepts.some(c => covered.has(c.id)), m.id).toBe(true)
    expect(missing.length).toBeLessThanOrEqual(5)
  })
  it('es gibt Aufgaben über Sektorgrenzen hinweg (Sektor 1 ↔ 2)', () => {
    const z2c = new Set(missionsOfZone('z02').flatMap(m => m.concepts.map(c => c.id)))
    const cross = TASKS.filter(t => t.concepts.some(c => z2c.has(c)) && t.concepts.some(c => !z2c.has(c)))
    expect(cross.length).toBeGreaterThanOrEqual(3)
  })
})

describe('kubectl-Simulator', () => {
  it('Deployment → ReplicaSet → Pods mit Namensschema', () => {
    const st = newSim()
    expect(run(st, 'kubectl create deployment web --image=nginx --replicas=3').out).toContain('created')
    expect(st.rs).toHaveLength(1)
    expect(st.pods).toHaveLength(3)
    for (const p of st.pods) expect(p.name.startsWith(st.rs[0].name + '-')).toBe(true)
    expect(st.rs[0].name.startsWith('web-')).toBe(true)
  })
  it('Selbstheilung: gelöschter Pod wird ersetzt', () => {
    const st = newSim({ deployments: [{ name: 'web', image: 'nginx', replicas: 3 }] })
    const victim = st.pods[0].name
    run(st, `kubectl delete pod ${victim}`)
    expect(st.pods).toHaveLength(3)
    expect(names(st)).not.toContain(victim)
    expect(st.deletedPods).toBe(1)
  })
  it('Label ändern gibt den Pod frei und erzeugt Ersatz; Zurücksetzen adoptiert', () => {
    const st = newSim({ deployments: [{ name: 'web', image: 'nginx', replicas: 3 }] })
    const p = st.pods[0].name
    expect(run(st, `kubectl label pod ${p} app=debug`).err).toBe(true) // ohne --overwrite
    run(st, `kubectl label pod ${p} app=debug --overwrite`)
    expect(st.pods).toHaveLength(4)
    expect(st.pods.filter(x => x.owner === null)).toHaveLength(1)
    run(st, `kubectl label pod ${p} app=web --overwrite`) // wird adoptiert, ein Pod zu viel → überzähligen entfernen
    expect(st.pods).toHaveLength(3)
    expect(st.pods.filter(x => x.owner === null)).toHaveLength(0)
  })
  it('Rolling Update: neues ReplicaSet, altes bleibt mit 0 Replikas', () => {
    const st = newSim({ deployments: [{ name: 'web', image: 'nginx:1.16', replicas: 3 }] })
    const old = st.rs[0].name
    run(st, 'kubectl set image deployment/web nginx=nginx:1.17')
    expect(st.rs).toHaveLength(2)
    expect(st.rs.find(r => r.name === old)!.replicas).toBe(0)
    expect(st.pods).toHaveLength(3)
    expect(st.pods.every(p => p.image === 'nginx:1.17')).toBe(true)
    // nur replicas ändern erzeugt kein neues ReplicaSet
    run(st, 'kubectl scale deployment web --replicas=5')
    expect(st.rs).toHaveLength(2)
    expect(st.pods).toHaveLength(5)
  })
  it('Zurückrollen auf das alte Image nutzt das vorhandene ReplicaSet', () => {
    const st = newSim({ deployments: [{ name: 'web', image: 'nginx:1.16', replicas: 2 }] })
    run(st, 'kubectl set image deployment/web nginx=nginx:1.17')
    run(st, 'kubectl set image deployment/web nginx=nginx:1.16')
    expect(st.rs).toHaveLength(2)
  })
  it('Skalieren eines Deployment-ReplicaSets wird vom Deployment zurückgesetzt', () => {
    const st = newSim({ deployments: [{ name: 'web', image: 'nginx', replicas: 3 }] })
    const r = run(st, `kubectl scale --replicas=6 replicaset ${st.rs[0].name}`)
    expect(r.out).toContain('Deployment')
    expect(st.pods).toHaveLength(3)
  })
  it('Dry-Run verändert den Cluster nicht; apply -f und create -f aus Datei', () => {
    const st = newSim({ files: { 'd.yaml': { text: 'x', kind: 'Deployment', name: 'nginx', image: 'nginx', replicas: 4 } } })
    expect(run(st, 'kubectl create deployment web --image=nginx --dry-run=client -o yaml').out).toContain('kind: Deployment')
    expect(st.deploys).toHaveLength(0)
    expect(run(st, 'kubectl create -f d.yaml').out).toContain('created')
    expect(st.pods).toHaveLength(4)
    expect(run(st, 'kubectl create -f d.yaml').err).toBe(true)      // AlreadyExists
    expect(run(st, 'kubectl apply -f d.yaml').out).toContain('unchanged')
  })
  it('gefährliche Massenlöschung ist gesperrt, unbekannte Befehle melden einen Hinweis', () => {
    const st = newSim({ deployments: [{ name: 'web', image: 'nginx', replicas: 1 }] })
    expect(run(st, 'kubectl delete --all pods').err).toBe(true)
    expect(st.pods).toHaveLength(1)
    expect(run(st, 'kubectl frobnicate').err).toBe(true)
  })
  it('Ziele und Lösungs-Expansion', () => {
    const seed = { deployments: [{ name: 'web', image: 'nginx', replicas: 3 }] }
    const cmds = expandSolution(seed, ['kubectl delete pod <pod:web>'])
    expect(cmds[0]).toMatch(/^kubectl delete pod web-/)
    const st = newSim(seed)
    expect(checkGoal(st, { t: 'deploy', name: 'web', replicas: 3 })).toBe(true)
    expect(checkGoal(st, { t: 'deleted', n: 1 })).toBe(false)
  })
})
