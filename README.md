# Kubernetes Quest – The Cluster Chronicles

Singleplayer-Lernspiel (Cyberpunk-Kontrollzentrum) zu Kubernetes, basierend auf <https://smcgown.com/blog/kubernetes>.

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # Inhalts- und Logiktests (Vitest)
npm run build
node e2e/zone1.mjs # Playwright: Sektor 01 komplett durchspielen (Dev-Server muss laufen)
node e2e/review.mjs
```

Stand: Sektor 01 „Control Plane“ komplett spielbar (8 Missionen + Boss). Die übrigen 17 Sektoren sind in der Weltkarte angelegt und im Codex › Quellenatlas dokumentiert; ihre Missionen sind noch nicht übertragen („versiegelt“). Details: `docs/CONTENT_MAP.md`, `docs/ARCHITECTURE.md`.
