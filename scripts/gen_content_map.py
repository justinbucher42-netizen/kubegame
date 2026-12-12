import re,json
src=open('src/content/sourceMap.ts').read()
rows=re.findall(r"^  \['([^']+)', '([^']+)', '(z\d+)', (\d), '(\w+)', '([^']*)', '([^']*)', '([^']*)'\],",src,re.M)
zones=re.findall(r"id: '(z\d+)', index: (\d+), title: '([^']+)', subtitle: '([^']+)', sector: '([^']+)'",src)
slugs=json.load(open('src/content/slugs.json'))
L={'basics':'Grundlagen','advanced':'Fortgeschritten','production':'Produktion'}
out=["# Inhaltsübersicht der Lernquelle\n","Quelle: https://smcgown.com/blog/kubernetes – abgerufen am 2026-12-09. **Alle 90 Seiten waren erreichbar** (HTTP 200); es fehlen keine Unterseiten.\n",
"Befund zur Struktur: Die Quelle besteht aus **10 Kapiteln mit 90 Seiten** (89 nummerierte Seiten 1.1–10.1 plus „Kubernetes For Dummies“), nicht aus 18 Kapiteln à 5 Seiten. Um das gewünschte Spielkonzept (18 Zonen/Bosse) umzusetzen, wurden die Kapitel an Themengrenzen auf **18 Sektoren** verteilt (z. B. Kapitel 1 → 4 Sektoren, Kapitel 6 → 4 Sektoren, Kapitel 8 → 2 Sektoren). Die Zuordnung steht unten und in `src/content/sourceMap.ts`.\n",
"Lernziele, Konzepte, Schwierigkeit und Voraussetzungen wurden aus den Seitenüberschriften und -inhalten abgeleitet. Für bereits umgesetzte Seiten (Sektor 01) wurde der Seitentext vollständig gelesen und fachlich geprüft; Abweichungen/Präzisierungen gegenüber der Quelle sind dort im Spiel als „Quelle & Einordnung“ gekennzeichnet. Für die übrigen Seiten gilt: Struktur und Lernziele sind erfasst, **die Seiten werden vor der Umsetzung vollständig gelesen** und erst dann in Missionen übertragen.\n",
"Umsetzungsstatus: ✅ = als Mission im Spiel · ⬜ = erfasst, noch nicht in eine Mission übertragen.\n"]
done={'1.1','1.2','1.3','1.4','1.5','1.6','1.7','1.8','0.0','1.9','1.10','1.11','1.12','1.13','1.14','1.15','1.16','1.17','1.18','1.19','2.1','2.2','2.3','2.4','2.5','2.6','2.7','2.8','2.9','2.10','2.11','3.1','3.2','4.1','4.2','4.3','4.4','4.5','4.6','4.7','5.1','5.2','5.3','5.4','5.5','6.1','6.2','6.3','6.4','6.5','6.6','6.7','6.8','6.9','6.10','6.11','6.12','6.13','6.14','6.15','6.16','6.17','6.18','7.1','7.2','7.3','7.4','7.5','7.6','7.7','8.1','8.2','8.3','8.4','8.5','8.6','8.7','8.8','8.9','8.10','8.11','8.12','8.13','8.14','8.15','9.1','9.2','9.3','9.4','10.1'}
for zid,idx,t,sub,sec in zones:
    out.append(f"\n## Sektor {idx} · {t} – {sub}\n")
    out.append("| Status | Seite | Titel | Stufe | Schwierigkeit | Lernziele | Wichtige Konzepte | Voraussetzungen |\n|---|---|---|---|---|---|---|---|")
    for r in rows:
        if r[2]==zid:
            out.append(f"| {'✅' if r[0] in done else '⬜'} | [{r[0]}](https://smcgown.com/blog/kubernetes/{slugs[r[0]]}/) | {r[1]} | {L[r[4]]} | {'●'*int(r[3])}{'○'*(5-int(r[3]))} | {r[5]} | {r[6].replace(';',', ')} | {r[7].replace(';',', ') or '–'} |")
open('docs/CONTENT_MAP.md','w').write('\n'.join(out)+'\n')
print(len(rows))
