#!/usr/bin/env python3
"""TextRadar: riceve messaggi di testo, li cataloga e ne costruisce un second brain.

Avvio:  python3 app.py            poi apri http://127.0.0.1:8765
Prova:  python3 app.py --valuta   precisione del catalogatore sull'archivio di prova
"""
import argparse
import contextlib
import csv
import io
import json
import re
import sys
import threading
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import motori
from archivio import AMBIENTI, Archivio, valuta
from catalogatore import PRIORITA
from cervello import Cervello

QUI = Path(__file__).parent
MAX_CORPO = 100_000
MAX_CORPO_AGENTE = 2_000_000  # la conversazione con i risultati degli strumenti
PAGINE_JS = ("agente.js", "chat.js", "dashboard.js")


class Errore(Exception):
    def __init__(self, codice, testo):
        super().__init__(testo)
        self.codice = codice


class App:
    def __init__(self, archivio, cervello):
        self.a, self.c = archivio, cervello
        self.serratura = threading.Lock()

    def stato(self):
        return {
            "ambiente": {k: self.a.ambiente[k] for k in ("nome", "canale", "oggetto")},
            "nomi": motori.nomi(self.a.ambiente), "sintomi": [s["nome"] for s in self.a.ambiente.get("sintomi", [])],
            "categorie": {k: {"nome": v["nome"], "problema": v["problema"]} for k, v in self.a.ambiente["categorie"].items()},
            "motori": {"analisi": motori.ANALISI, "embedding": motori.EMBEDDING, "agente": motori.AGENTE},
            "impostazioni": {k: self.a.impostazione(k) for k in ("analisi", "embedding", "agente")},
            "lessico": self.a.lessico, "segnalatori": sorted(self.a.segnalatori),
            "cartella_note": str(self.c.cartella),
            "messaggi": self.a.messaggi(), "in_coda": self.a.in_coda(), **self.a.anagrafica(),
        }

    def leggi(self, percorso, q):
        if percorso == "/api/stato":
            return self.stato()
        if percorso == "/api/grafo":
            return {**self.c.grafo(), "avviso": self.c.avviso}
        if percorso == "/api/note":
            return {"note": self.c.note(), "avviso": self.c.avviso}
        if percorso == "/api/cerca":
            return {"risultati": self.c.cerca(q.get("q", [""])[0][:300]), "avviso": self.c.avviso}
        if percorso == "/api/simili":
            return {"simili": self.c.simili(self._intero(q.get("id", [""])[0])), "avviso": self.c.avviso}
        raise Errore(404, "Pagina non trovata.")

    def agente(self, d):
        """Un passo del modello scelto per la chat. Non tiene la serratura: la risposta può richiedere minuti."""
        with self.serratura:
            motore = self.a.impostazione("agente")
        if motore == "interno":
            raise Errore(400, "Per usare un modello sceglilo prima nelle impostazioni.")
        testo, elenco = lambda v: isinstance(v, str), lambda v, f: isinstance(v, list) and all(isinstance(x, dict) and f(x) for x in v)
        turno = lambda t: (t.get("ruolo") == "strumenti" and elenco(t.get("risultati"), lambda r: all(testo(r.get(k)) for k in ("id", "nome", "testo")))
                           or t.get("ruolo") == "agente" and isinstance(t.get("grezzo"), (dict, list))
                           or t.get("ruolo") in ("utente", "agente") and testo(t.get("testo")))
        if not (testo(d.get("istruzioni")) and d.get("turni") and elenco(d["turni"], turno)
                and elenco(d.get("strumenti"), lambda s: testo(s.get("nome")) and testo(s.get("descrizione")) and isinstance(s.get("schema"), dict))):
            raise Errore(400, "Domanda non valida.")
        return motori.turno_agente(motore, d["istruzioni"], d["strumenti"], d["turni"])

    def scrivi(self, percorso, d):
        if percorso == "/api/simula/prossimo":
            return {"id": self.a.ricevi_prossimo()}
        if percorso == "/api/simula/tutti":
            return {"ricevuti": self.a.ricevi_tutti()}
        if percorso == "/api/simula/ricomincia":
            self.a.ricomincia()
            return {}
        if percorso == "/api/messaggi":
            testo = d.get("testo")
            if not isinstance(testo, str) or not testo.strip() or len(testo) > 4000:
                raise Errore(400, "Scrivi un testo tra 1 e 4000 caratteri.")
            contatto = self._intero(d.get("contatto_id"))
            if contatto not in {c["id"] for c in self.a.anagrafica()["contatti"]}:
                raise Errore(400, "Contatto sconosciuto.")
            return {"id": self.a.scrivi(contatto, testo.strip())}
        if percorso == "/api/catalogazione":
            oggetti = d.get("oggetti")
            validi = {o["id"] for o in self.a.anagrafica()["oggetti"]}
            if (d.get("categoria") not in self.a.ambiente["categorie"] or d.get("priorita") not in PRIORITA
                    or d.get("sintomo") not in {None, "", *(s["nome"] for s in self.a.ambiente.get("sintomi", []))}
                    or not isinstance(oggetti, list) or not all(isinstance(o, int) and o in validi for o in oggetti)):
                raise Errore(400, "Catalogazione non valida.")
            try:
                self.a.correggi(self._intero(d.get("id")), d["categoria"], d["priorita"], oggetti, d.get("sintomo"))
            except KeyError:
                raise Errore(404, "Messaggio non trovato.") from None
            return {}
        if percorso == "/api/rianalizza":
            return {"id": self.a.rianalizza_dopo(self._intero(d.get("dopo", 0)))}
        if percorso == "/api/impostazioni":
            try:
                self.a.imposta(d.get("chiave"), d.get("valore"))
            except (KeyError, ValueError, TypeError):
                raise Errore(400, "Impostazione non valida.") from None
            return {}
        if percorso == "/api/appunti":
            if not isinstance(d.get("testo"), str):
                raise Errore(400, "Testo mancante.")
            try:
                self.c.salva_appunti(str(d.get("id")), d["testo"])
            except KeyError:
                raise Errore(404, "Nota non trovata.") from None
            return {}
        raise Errore(404, "Pagina non trovata.")

    @staticmethod
    def _intero(v):
        try:
            return int(v)
        except (TypeError, ValueError):
            raise Errore(400, "Numero non valido.") from None

    @staticmethod
    def _cella(v):
        """Un testo ricevuto non deve diventare una formula in Excel. I numeri di telefono restano come sono."""
        if isinstance(v, str) and v and v[0] in "=+-@\t\r" and not re.fullmatch(r"\+[0-9 ]+", v):
            return "'" + v
        return v

    def csv(self):
        an = self.a.anagrafica()
        contatti = {c["id"]: c for c in an["contatti"]}
        clienti = {c["id"]: c["ragione_sociale"] for c in an["clienti"]}
        ogg, voci = {o["id"]: o for o in an["oggetti"]}, motori.nomi(self.a.ambiente)
        f = io.StringIO()
        w = csv.writer(f, delimiter=";")
        w.writerow(["id", "ricevuto_il", voci["segnalatore"]["singolare"], "cliente", "contatto", "telefono", "testo",
                    "categoria", "priorita", voci["tipo"]["singolare"], "problema segnalato", "componente", self.a.ambiente["oggetto"]["plurale"], "matricole", "motore", "corretta_a_mano"])
        for m in self.a.messaggi():
            c = contatti[m["contatto_id"]]
            riga = [m["id"], m["ricevuto_il"], c["nome"] if m["segnalatore_id"] else None, clienti[m["cliente_id"]],
                    c["nome"], c["telefono"], m["testo"], self.a.ambiente["categorie"][m["categoria"]]["nome"],
                    m["priorita"], ", ".join(dict.fromkeys(ogg[o]["categoria"] for o in m["oggetti"])), m["sintomo"],
                    m["componente"], ", ".join(ogg[o]["nome"] for o in m["oggetti"]), m["matricole"], m["motore"],
                    "sì" if m["corretta_a_mano"] else "no"]
            w.writerow([self._cella(v) for v in riga])
        return "\ufeff" + f.getvalue()


def crea_server(app, porta):
    class Gestore(BaseHTTPRequestHandler):
        def _rispondi(self, codice, corpo, tipo="application/json; charset=utf-8", extra=()):
            dati = corpo.encode() if isinstance(corpo, str) else json.dumps(corpo, ensure_ascii=False).encode()
            self.send_response(codice)
            self.send_header("Content-Type", tipo)
            self.send_header("Content-Length", str(len(dati)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Content-Security-Policy",
                             "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'")
            for k, v in extra:
                self.send_header(k, v)
            self.end_headers()
            self.wfile.write(dati)

        def _gestisci(self, azione, blocca=True):
            # Solo richieste dirette a questo computer: blocca pagine esterne e DNS rebinding.
            if self.headers.get("Host", "").rsplit(":", 1)[0] not in ("127.0.0.1", "localhost"):
                return self._rispondi(403, {"errore": "Accesso consentito solo da questo computer."})
            try:
                with app.serratura if blocca else contextlib.nullcontext():
                    azione()
            except ConnectionError:  # chi ha chiesto ha chiuso la pagina o interrotto la risposta
                pass
            except Errore as e:
                self._rispondi(e.codice, {"errore": str(e)})
            except motori.ErroreMotore as e:
                self._rispondi(502, {"errore": str(e)})

        def do_GET(self):
            u = urlparse(self.path)

            def azione():
                if u.path == "/":
                    self._rispondi(200, (QUI / "static" / "index.html").read_text(encoding="utf-8"), "text/html; charset=utf-8")
                elif u.path[1:] in PAGINE_JS:
                    self._rispondi(200, (QUI / "static" / u.path[1:]).read_text(encoding="utf-8"), "text/javascript; charset=utf-8")
                elif u.path == "/api/esporta.csv":
                    self._rispondi(200, app.csv(), "text/csv; charset=utf-8",
                                   [("Content-Disposition", 'attachment; filename="messaggi_catalogati.csv"')])
                else:
                    self._rispondi(200, app.leggi(u.path, parse_qs(u.query)))
            self._gestisci(azione)

        def do_POST(self):
            percorso = urlparse(self.path).path
            agente = percorso == "/api/agente"

            def azione():
                if self.headers.get("Content-Type", "").split(";")[0] != "application/json":
                    raise Errore(415, "Serve un corpo JSON.")
                lunghezza = App._intero(self.headers.get("Content-Length", 0))
                if not 0 <= lunghezza <= (MAX_CORPO_AGENTE if agente else MAX_CORPO):
                    raise Errore(413, "Richiesta troppo grande.")
                try:
                    d = json.loads(self.rfile.read(lunghezza) or b"{}")
                except ValueError:
                    raise Errore(400, "JSON non valido.") from None
                if not isinstance(d, dict):
                    raise Errore(400, "JSON non valido.")
                self._rispondi(200, app.agente(d) if agente else app.scrivi(percorso, d))
            self._gestisci(azione, blocca=not agente)

        def log_message(self, *_):
            pass

    return ThreadingHTTPServer(("127.0.0.1", porta), Gestore)


def main():
    p = argparse.ArgumentParser(description="TextRadar")
    p.add_argument("--ambiente", default="imer", choices=sorted(x.name for x in AMBIENTI.iterdir() if x.is_dir()))
    p.add_argument("--porta", type=int, default=8765)
    p.add_argument("--valuta", action="store_true", help="misura la precisione sull'archivio di prova")
    p.add_argument("--senza-browser", action="store_true")
    o = p.parse_args()
    if o.valuta:
        esito, errori = valuta(AMBIENTI / o.ambiente)
        for campo, (giusti, totale) in esito.items():
            print(f"{campo}: {giusti} su {totale}")
        for mid, campo, atteso, trovato, testo in errori:
            print(f"  messaggio {mid}, {campo}: atteso {atteso}, trovato {trovato}. {testo[:80]}")
        return
    dati = QUI / "dati_locali" / o.ambiente
    dati.mkdir(parents=True, exist_ok=True)
    nuovo = not (dati / "textradar.db").exists()
    a = Archivio(dati / "textradar.db", AMBIENTI / o.ambiente)
    if nuovo:
        a.ricevi_tutti()
    c = Cervello(a, dati / "note", QUI / "dati_locali" / "modelli")
    c.aggiorna()
    try:
        server = crea_server(App(a, c), o.porta)
    except OSError:
        sys.exit(f"La porta {o.porta} è già in uso. Prova con --porta {o.porta + 1}")
    url = f"http://127.0.0.1:{o.porta}"
    print(f"TextRadar è pronto: {url}\nPer chiudere premi Ctrl+C.")
    if not o.senza_browser:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
