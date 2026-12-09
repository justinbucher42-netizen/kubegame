import { describe, it, expect } from 'vitest'
import { newSim, run } from './kubesim'

const FILE = 'apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: web\nspec:\n  replicas: 3\n  template:\n    spec:\n      containers:\n      - name: nginx\n        image: nginx:1.18\n'
const mk = (text = FILE) => newSim({ files: { 'web.yml': { text, kind: 'Deployment' } } })
const r = (st: ReturnType<typeof mk>, c: string) => run(st, c).out

describe('kubesim: deklarativ (create / apply / replace / diff)', () => {
  it('apply ist idempotent, create nicht', () => {
    const st = mk()
    expect(r(st, 'kubectl apply -f web.yml')).toContain('created')
    expect(r(st, 'kubectl apply -f web.yml')).toContain('unchanged')
    expect(r(st, 'kubectl create -f web.yml')).toContain('AlreadyExists')
  })
  it('replace scheitert für nicht vorhandene Objekte', () => {
    const st = mk(); expect(r(st, 'kubectl replace -f web.yml')).toContain('NotFound')
  })
  it('sed + diff + apply rollt neues Image aus', () => {
    const st = mk(); r(st, 'kubectl apply -f web.yml')
    r(st, "sed -i 's/nginx:1.18/nginx:1.19/' web.yml")
    expect(r(st, 'kubectl diff -f web.yml')).toContain('+        image: nginx:1.19')
    expect(r(st, 'kubectl apply -f web.yml')).toContain('configured')
    expect(st.deploys[0].image).toBe('nginx:1.19')
  })
  it('Drei-Wege: Handskalierung wird zurückgesetzt, fehlendes Feld nie angewendet bleibt', () => {
    const st = mk(); r(st, 'kubectl apply -f web.yml'); r(st, 'kubectl scale deployment web --replicas=5')
    expect(r(st, 'kubectl apply -f web.yml')).toContain('configured'); expect(st.deploys[0].replicas).toBe(3)
    // replicas aus Manifest entfernt, zuvor angewendet → Standard 1
    const t = mk(FILE.replace('  replicas: 3\n', '')); r(t, 'kubectl apply -f web.yml')
    expect(t.deploys[0].replicas).toBe(1); r(t, 'kubectl scale deployment web --replicas=5'); r(t, 'kubectl apply -f web.yml')
    expect(t.deploys[0].replicas).toBe(5)
  })
  it('create ohne save-config → apply warnt; mit save-config keine Warnung', () => {
    const a = mk(); r(a, 'kubectl create -f web.yml'); expect(r(a, 'kubectl apply -f web.yml')).toContain('last-applied-configuration')
    const b = mk(); r(b, 'kubectl create -f web.yml --save-config'); expect(r(b, 'kubectl apply -f web.yml')).not.toContain('Warning')
  })
  it('edit ist im Labor gesperrt', () => { expect(run(mk(), 'kubectl edit deployment web').err).toBe(true) })
})
