import { useState } from 'react'
import { motion } from 'framer-motion'
import { Md } from '../ui/common'

/** Drei-Wege-Vergleich von kubectl apply: lokal / live / last-applied → Aktion */
type Loc = 'set' | 'absent'
type Live = '3' | '5' | 'absent'
type Last = 'set' | 'absent'
const PRESETS: { label: string; loc: Loc; live: Live; last: Last; note: string }[] = [
  { label: 'Image-Update', loc: 'set', live: '3', last: 'set', note: 'Normalfall: Du änderst das Manifest und wendest es an.' },
  { label: 'Hand-Skalierung', loc: 'set', live: '5', last: 'set', note: 'Jemand hat live von Hand auf 5 skaliert; das Manifest sagt 3.' },
  { label: 'replicas entfernt (HPA)', loc: 'absent', live: '5', last: 'set', note: 'Du hast replicas aus dem Manifest gelöscht, weil ein HPA skalieren soll.' },
  { label: 'Nur live gesetzt', loc: 'absent', live: '5', last: 'absent', note: 'Ein Wert, den das Manifest nie kannte (z. B. vom HPA oder per scale).' },
]
function decide(loc: Loc, live: Live, last: Last): { action: string; liveAfter: string; md: string; tone: 'ok' | 'warn' | 'dim' } {
  if (loc === 'set') {
    const same = live === '3'
    return { action: 'Live := Lokal', liveAfter: '3', tone: same ? 'dim' : 'warn', md: same ? 'Lokal und live stimmen überein → `unchanged`. Das last-applied wird trotzdem auf den lokalen Stand gesetzt.' : live === 'absent' ? 'Das Feld fehlt live, steht aber lokal → wird gesetzt.' : 'Lokal gesetzt und live **abweichend** → apply **überschreibt** den Live-Wert (`configured`). Handänderungen an Feldern, die im Manifest stehen, gehen verloren.' }
  }
  if (last === 'set') return { action: 'Aus Live löschen', liveAfter: 'absent → Standard (1)', tone: 'warn', md: 'Lokal fehlt, last-applied kennt das Feld: Du hast es **bewusst entfernt** → apply löscht es live; es gilt wieder der Standardwert (bei `replicas`: **1**). Das ist die klassische Falle beim Umzug auf einen HPA – entferne `replicas` schrittweise bzw. mit Bedacht.' }
  return { action: 'Nichts tun', liveAfter: live === 'absent' ? 'absent' : live, tone: 'ok', md: 'Weder lokal noch in last-applied: Das Feld gehört nicht dem Manifest → **der Live-Wert bleibt**. So können andere Akteure (HPA, Admission, Operatoren) eigene Felder verwalten.' }
}
export function ApplyMerge() {
  const [loc, setLoc] = useState<Loc>('set'); const [live, setLive] = useState<Live>('5'); const [last, setLast] = useState<Last>('set')
  const r = decide(loc, live, last)
  const Seg = <T extends string>({ v, set, opts }: { v: T; set: (x: T) => void; opts: [T, string][] }) => (
    <div className="flex flex-wrap gap-1">{opts.map(([o, l]) => <button key={o} className={`btn text-[11px] ${v === o ? 'btn-primary' : ''}`} onClick={() => set(o)}>{l}</button>)}</div>)
  return (
    <div className="panel p-4">
      <div className="label mb-1">Szenario laden</div>
      <div className="flex flex-wrap gap-1.5 mb-3">{PRESETS.map(p => <button key={p.label} className="btn text-[11px]" title={p.note} onClick={() => { setLoc(p.loc); setLive(p.live); setLast(p.last) }}>{p.label}</button>)}</div>
      <div className="text-xs text-dim mb-2">Feld: <span className="mono text-accent">spec.replicas</span></div>
      <div className="grid sm:grid-cols-3 gap-3 mb-3">
        <div className="rounded-xl border border-line p-3"><div className="label mb-1.5">① Lokale Datei</div><Seg v={loc} set={setLoc} opts={[['set', 'replicas: 3'], ['absent', 'fehlt']]} /></div>
        <div className="rounded-xl border border-line p-3"><div className="label mb-1.5">② Live-Objekt</div><Seg v={live} set={setLive} opts={[['3', '3'], ['5', '5 (von Hand)'], ['absent', 'fehlt']]} /></div>
        <div className="rounded-xl border border-line p-3"><div className="label mb-1.5">③ Last-applied (Annotation)</div><Seg v={last} set={setLast} opts={[['set', 'replicas: 3'], ['absent', 'fehlt']]} /></div>
      </div>
      <motion.div key={loc + live + last} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }}
        className={`rounded-lg border p-3 text-sm ${r.tone === 'warn' ? 'border-warn/50 bg-warn/10' : r.tone === 'ok' ? 'border-ok/50 bg-ok/10' : 'border-line bg-white/5'}`}>
        <div className="flex flex-wrap gap-x-6 gap-y-1 mb-1.5"><span><span className="label">Aktion</span> <b className="mono">{r.action}</b></span><span><span className="label">Live danach</span> <b className="mono">{r.liveAfter}</b></span></div>
        <Md text={r.md} />
      </motion.div>
      <p className="text-[11px] text-faint mt-2">Die Annotation heißt <span className="mono">kubectl.kubernetes.io/last-applied-configuration</span>; sie enthält die zuletzt angewendete Konfiguration als JSON.</p>
    </div>
  )
}

/** kubeadm: Cluster-Bootstrap in Etappen */
const PHASES: { title: string; where: 'cp' | 'worker' | 'both'; cmd: string; md: string }[] = [
  { title: 'Vorbereitung', where: 'both', cmd: 'Container-Runtime, kubelet, kubeadm, kubectl installieren; Swap aus', md: 'kubeadm installiert **weder** Runtime noch kubelet. Das musst du vorher tun (Paketquellen, `containerd`, kubelet, kubeadm, kubectl). Außerdem: Swap aus, Ports/Firewall frei, eindeutige Hostnamen.' },
  { title: 'kubeadm init (Control Plane)', where: 'cp', cmd: 'sudo kubeadm init --pod-network-cidr=10.244.0.0/16', md: 'Preflight-Checks → Zertifikate (`/etc/kubernetes/pki`) → kubeconfig-Dateien → **Static Pods** für etcd, kube-apiserver, kube-controller-manager, kube-scheduler (Manifeste in `/etc/kubernetes/manifests`, vom kubelet gestartet) → Token & `kubeadm join`-Ausgabe.' },
  { title: 'kubeconfig einrichten', where: 'cp', cmd: 'mkdir -p $HOME/.kube && sudo cp -i /etc/kubernetes/admin.conf $HOME/.kube/config', md: '`admin.conf` enthält Zugangsdaten für den Cluster-Admin. Kopiere sie in `~/.kube/config`, damit `kubectl` funktioniert – und behandle sie wie ein Passwort.' },
  { title: 'Worker beitreten', where: 'worker', cmd: 'sudo kubeadm join <cp>:6443 --token … --discovery-token-ca-cert-hash sha256:…', md: 'Der Worker prüft über den **CA-Hash** die Identität des Control Planes, authentifiziert sich per **Bootstrap-Token** und erhält Zertifikate. Tokens laufen nach **24 h** ab; neuen Befehl: `kubeadm token create --print-join-command`.' },
  { title: 'Pod-Netzwerk (CNI) installieren', where: 'both', cmd: 'kubectl apply -f <cni-manifest>.yaml', md: 'Erst mit einem **CNI-Plugin** (Calico, Flannel, Cilium …) werden Pod-Netz und Node-Bereitschaft hergestellt. Davor sind die Nodes **NotReady**, CoreDNS bleibt `Pending`.' },
]
export function KubeadmFlow() {
  const [i, setI] = useState(0)
  const ready = i >= 5
  const cpUp = i >= 2; const joined = i >= 4
  const nodeSt = (n: 'cp' | 'worker') => (n === 'cp' ? (cpUp ? (ready ? 'Ready' : 'NotReady') : '–') : (joined ? (ready ? 'Ready' : 'NotReady') : '–'))
  const pc = (st: string) => st === 'Ready' ? 'border-ok/60 text-ok' : st === 'NotReady' ? 'border-warn/60 text-warn' : 'border-line text-faint'
  const ph = PHASES[Math.min(i, PHASES.length - 1)]
  return (
    <div className="panel p-4">
      <div className="flex flex-wrap gap-1.5 mb-3">{PHASES.map((p, k) => <button key={k} className={`btn text-[11px] ${i === k ? 'btn-primary' : k < i ? 'opacity-80' : ''}`} onClick={() => setI(k)}>{k + 1}. {p.title}</button>)}
        <button className={`btn text-[11px] ${i === 5 ? 'btn-primary' : ''}`} onClick={() => setI(5)}>✓ Fertig</button></div>
      <div className="grid sm:grid-cols-2 gap-3 mb-3">
        <div className="rounded-xl border border-line p-3"><div className="flex justify-between"><span className="label">Control-Plane-Node</span><span className={`text-[11px] px-2 rounded-full border ${pc(nodeSt('cp'))}`}>{nodeSt('cp')}</span></div>
          <div className="flex flex-wrap gap-1 mt-2 min-h-[28px]">{(cpUp ? ['etcd', 'kube-apiserver', 'controller-manager', 'scheduler', 'kubelet'] : i >= 1 ? ['kubelet (wartet)'] : []).map(c => <motion.span key={c} initial={{ scale: 0.7, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="mono text-[11px] px-1.5 py-0.5 rounded bg-accent/10 border border-accent/30">{c}</motion.span>)}
            {ready && <span className="mono text-[11px] px-1.5 py-0.5 rounded bg-ok/10 border border-ok/30">kube-proxy · CNI · CoreDNS</span>}</div></div>
        <div className="rounded-xl border border-line p-3"><div className="flex justify-between"><span className="label">Worker-Node</span><span className={`text-[11px] px-2 rounded-full border ${pc(nodeSt('worker'))}`}>{nodeSt('worker')}</span></div>
          <div className="flex flex-wrap gap-1 mt-2 min-h-[28px]">{(joined ? ['kubelet', 'kube-proxy'] : []).map(c => <motion.span key={c} initial={{ scale: 0.7, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="mono text-[11px] px-1.5 py-0.5 rounded bg-accent/10 border border-accent/30">{c}</motion.span>)}{ready && <span className="mono text-[11px] px-1.5 py-0.5 rounded bg-ok/10 border border-ok/30">CNI</span>}</div></div>
      </div>
      {i < 5 ? <div className="rounded-lg border border-line p-3 text-sm"><div className="mono text-[12px] text-accent mb-1.5 break-all">$ {ph.cmd}</div><Md text={ph.md} /></div>
        : <div className="rounded-lg border border-ok/50 bg-ok/10 p-3 text-sm"><Md text="Beide Nodes sind **Ready**. Prüfe mit `kubectl get nodes` und `kubectl get pods -n kube-system`. Danach: Add-ons, Monitoring, Backups für etcd – und ein Upgrade-Plan (`kubeadm upgrade`)." /></div>}
      <div className="flex gap-2 mt-3"><button className="btn" disabled={i === 0} onClick={() => setI(i - 1)}>Zurück</button><button className="btn btn-primary" disabled={i >= 5} onClick={() => setI(i + 1)}>Nächster Schritt</button></div>
    </div>
  )
}
