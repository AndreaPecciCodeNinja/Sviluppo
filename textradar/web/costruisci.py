#!/usr/bin/env python3
"""Costruisce la demo web di TextRadar: una pagina sola, senza server.

Uso:  python3 web/costruisci.py [ambiente] [file di uscita]

La pagina contiene l'archivio di prova dell'ambiente: chi può aprirla può leggerlo.
"""
import json
import re
import sys
from pathlib import Path

QUI = Path(__file__).parent
RADICE = QUI.parent
DESCRIZIONE = ("Demo di TextRadar: cataloga messaggi WhatsApp simulati, riconosce agente commerciale, cliente, tipo di "
               "macchina e problema segnalato, e li collega in note e in un grafo. Clienti e messaggi sono inventati. "
               "Connettori e agenti dedicati sono dimostrativi: nessun servizio esterno è collegato.")


def costruisci(ambiente="imer"):
    leggi = lambda n: json.loads((RADICE / "ambienti" / ambiente / n).read_text(encoding="utf-8"))
    dati = {"ambiente": leggi("ambiente.json")}
    for n in ("oggetti", "clienti", "messaggi"):
        dati[n] = leggi(n + ".json")[n]
    # I connettori sono gli stessi per tutti; i loro dati simulati, se ci sono, stanno nell'ambiente.
    dati["connettori"] = json.loads((RADICE / "connettori.json").read_text(encoding="utf-8"))["connettori"]
    dati["esempi"] = leggi("connettori.json") if (RADICE / "ambienti" / ambiente / "connettori.json").exists() else None
    for m in dati["messaggi"] + (dati["esempi"] or {"messaggi": []})["messaggi"]:
        m.pop("atteso", None)
    testo = json.dumps(dati, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    motore = (QUI / "motore.js").read_text(encoding="utf-8")
    memoria = f'const CHIAVE="textradar-demo-{ambiente}";' + """
let ricordo=null;const memoria={leggi(){try{return localStorage.getItem(CHIAVE)}catch{return ricordo}},scrivi(t){ricordo=t;try{localStorage.setItem(CHIAVE,t)}catch{}}};
window.MOTORE=creaMotore(JSON.parse(document.getElementById("dati").textContent),memoria);"""
    pagina = (RADICE / "static" / "index.html").read_text(encoding="utf-8")
    for prima, dopo in (
        ("<title>TextRadar</title>", f'<title>TextRadar</title>\n<meta name="claude:search" content="{DESCRIZIONE}">'),
        ('<script>\n"use strict";', f'<script type="application/json" id="dati">{testo}</script>\n'
                                   f'<script>\n{motore}\n{memoria}\n</script>\n<script>\n"use strict";'),
    ):
        if pagina.count(prima) != 1:
            raise SystemExit(f"static/index.html è cambiata: non trovo {prima!r}")
        pagina = pagina.replace(prima, dopo)
    # Un artifact è un file solo: gli script a parte entrano nella pagina.
    pagina = re.sub(r'<script src="([a-z]+\.js)"></script>', lambda m: f"<script>\n{(RADICE / 'static' / m[1]).read_text(encoding='utf-8')}</script>", pagina)
    return pagina


if __name__ == "__main__":
    ambiente = sys.argv[1] if len(sys.argv) > 1 else "imer"
    uscita = Path(sys.argv[2]) if len(sys.argv) > 2 else RADICE / "dati_locali" / f"textradar-{ambiente}.html"
    uscita.parent.mkdir(parents=True, exist_ok=True)
    uscita.write_text(costruisci(ambiente), encoding="utf-8")
    print(uscita)
