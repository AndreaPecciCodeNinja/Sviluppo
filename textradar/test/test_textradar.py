"""Prove di TextRadar. Avvio dalla cartella textradar:  python3 -m unittest discover test

I servizi esterni (Ollama, vLLM, Claude, OpenAI, Voyage) sono sostituiti da un finto server locale.
"""
import importlib.util
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).parent.parent))
import motori  # noqa: E402
from app import App, crea_server  # noqa: E402
from archivio import AMBIENTI, Archivio, valuta  # noqa: E402
from catalogatore import Catalogatore
from cervello import Cervello  # noqa: E402

HOTEL = {
    "ambiente.json": {
        "nome": "Hotel di prova", "canale": "SMS", "oggetto": {"singolare": "stanza", "plurale": "stanze"},
        "categorie": {
            "guasto": {"nome": "Guasto", "priorita": "media", "problema": True, "usa_componente": True,
                       "usa_contesto": True, "urgenza_possibile": True, "regole": [{"peso": 3, "parole": "non funziona|perde"}]},
            "altro": {"nome": "Altro", "priorita": "bassa", "problema": False, "usa_componente": False,
                      "usa_contesto": False, "urgenza_possibile": False, "regole": []}},
        "categoria_predefinita": "altro", "urgenza": "\\bsubito\\b", "matricola": "PRN-\\d+", "giorni_contesto": 2,
        "componenti": [{"nome": "Doccia", "parole": "doccia"}], "alias": {}, "nomi_ambigui": []},
    "oggetti.json": {"oggetti": [
        {"gruppo": "Piano 1", "categoria": "Doppia", "nome": n, "descrizione": "", "url": None, "accessorio": False}
        for n in ("Stanza 101", "Stanza 102")]},
    "clienti.json": {"clienti": [{"id": 1, "ragione_sociale": "Ospite Uno", "tipo": "ospite", "citta": "", "paese": "IT",
                                  "contatti": [{"id": 1, "nome": "Uno", "ruolo": ""}]}]},
    "messaggi.json": {"messaggi": [
        {"id": 1, "contatto_id": 1, "ricevuto_il": "2026-12-01T09:00:00", "testo": "Nella stanza 101 la doccia perde"},
        {"id": 2, "contatto_id": 1, "ricevuto_il": "2026-12-01T10:00:00", "testo": "la doccia ancora non funziona, venite subito"}]},
}


class Base(unittest.TestCase):
    def setUp(self):
        t = tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.dir = Path(t.name)

    def apri(self, ambiente=AMBIENTI / "imer", tutti=True):
        a = Archivio(self.dir / "t.db", ambiente)
        self.addCleanup(a.db.close)
        if tutti:
            a.ricevi_tutti()
        return a, Cervello(a, self.dir / "note", self.dir / "modelli")

    def hotel(self):
        cartella = self.dir / "hotel"
        cartella.mkdir()
        for nome, dati in HOTEL.items():
            (cartella / nome).write_text(json.dumps(dati), encoding="utf-8")
        return cartella

    def nomi(self, a, m):
        n = {o["id"]: o["nome"] for o in a.anagrafica()["oggetti"]}
        return [n[o] for o in m["oggetti"]]


class ArchivioImer(Base):
    def test_duecento_messaggi_e_precisione_minima(self):
        esito, _ = valuta()
        self.assertEqual({k: v[1] for k, v in esito.items()}, {"categoria": 200, "priorita": 200, "oggetti": 200, "cliente": 100})
        for campo, (giusti, totale) in esito.items():
            self.assertGreaterEqual(giusti / totale, 0.97, campo)

    def test_agente_cliente_tipo_e_problema(self):
        a, c = self.apri()
        m = {x["id"]: x for x in a.messaggi()}
        c.aggiorna()
        letti = {x["id"]: (x["segnalatore"], x["cliente"], x["tipi"], x["sintomo"]) for x in c.messaggi}
        self.assertEqual(letti[1026], ("Ettore Pancaldi", "Edil Valdarbia Srl", ["Intonacatrici - pompe a vite eccentrica"],
                                       "Intasamento del materiale"))
        self.assertEqual(letti[1][0], None)
        # Il messaggio dopo non nomina il cliente: resta quello di prima, anche dopo una correzione a mano.
        self.assertEqual(m[1035]["cliente_id"], m[1034]["cliente_id"])
        a.correggi(1035, "sicurezza", "alta", m[1035]["oggetti"], "Pezzo rotto o consumato")
        dopo = next(x for x in a.messaggi() if x["id"] == 1035)
        self.assertEqual((dopo["cliente_id"], dopo["sintomo"]), (m[1034]["cliente_id"], "Pezzo rotto o consumato"))
        problemi = [x for x in m.values() if x["id"] > 1000]
        self.assertGreaterEqual(sum(bool(x["sintomo"]) for x in problemi), 97)

    def test_apre_un_database_di_prima(self):
        a, _ = self.apri(tutti=False)
        with a.db:
            a.db.execute("DELETE FROM messaggi WHERE id > 1000")
            a.db.execute("DELETE FROM contatti WHERE id > 22")
            a.db.execute("DELETE FROM clienti WHERE id > 17")
        a.ricevi_tutti()
        prima = {m["id"]: m["sintomo"] for m in a.messaggi() if not m["oggetto_dal_contesto"]}
        tutti = {m["id"]: m["sintomo"] for m in a.messaggi()}
        a.db.execute("ALTER TABLE catalogazioni DROP COLUMN sintomo")
        a.db.commit()
        a.db.close()
        b, _ = self.apri(tutti=False)
        self.assertEqual((len(b.messaggi()), b.in_coda()), (100, 100))
        self.assertEqual(prima, {m["id"]: m["sintomo"] for m in b.messaggi() if not m["oggetto_dal_contesto"]})
        self.assertEqual(tutti, {m["id"]: m["sintomo"] for m in b.messaggi()})  # anche i problemi ereditati

    def test_correzione_di_un_seguito(self):
        a, c = self.apri()
        leggi = lambda: next(m for m in a.messaggi() if m["id"] == 1058)
        m, casa = leggi(), next(p["cliente_id"] for p in a.anagrafica()["contatti"] if p["id"] == 23)
        self.assertEqual((m["categoria"], m["oggetto_dal_contesto"]), ("guasto", 1))
        self.assertNotEqual(m["cliente_id"], casa)
        with a.db:  # il seguito arriva il giorno dopo
            a.db.execute("UPDATE messaggi SET ricevuto_il='2026-12-12T12:15:00' WHERE id=1058")
        a.correggi(1058, "guasto", "bassa", m["oggetti"])
        self.assertEqual(leggi()["cliente_id"], m["cliente_id"])
        # Gli appunti restano anche se la correzione cambia il cliente, e quindi il nome della nota.
        c.note()
        nota = next(c.cartella.rglob("*n1058 *.md"))
        nota.write_text(nota.read_text(encoding="utf-8") + "da richiamare\n", encoding="utf-8")
        a.correggi(1058, "guasto", "bassa", [])
        self.assertEqual(leggi()["cliente_id"], casa)
        c.note()
        dopo = list(c.cartella.rglob("*n1058 *.md"))
        self.assertEqual(len(dopo), 1)
        self.assertNotEqual(dopo[0].name, nota.name)
        self.assertIn("da richiamare", dopo[0].read_text(encoding="utf-8"))
        # Una nota vecchia rimasta accanto a quella attuale: gli appunti si uniscono in una sola.
        nota.write_text(dopo[0].read_text(encoding="utf-8").replace("da richiamare", "sentito il tecnico"), encoding="utf-8")
        c.aggiorna(forza=True)
        dopo2 = list(c.cartella.rglob("*n1058 *.md"))
        self.assertEqual([p.name for p in dopo2], [dopo[0].name])
        self.assertIn("da richiamare\n\nsentito il tecnico", dopo2[0].read_text(encoding="utf-8"))
        # Lo stesso file visto con un altro nome, come fa macOS con maiuscole e accenti, non è una nota vecchia.
        m = next(m for m in c.messaggi if m["id"] == 1058)
        nota.hardlink_to(dopo2[0])
        self.assertEqual(c._note_vecchie(dopo2[0].parent.name, m, dopo2[0].relative_to(c.cartella)), [])
        attesi = {p.relative_to(c.cartella).as_posix() for p in c.cartella.rglob("*.md") if p != nota}
        altra = next(p for p in c.cartella.rglob("*.md") if p != nota and p.name != p.name.upper())
        maiuscola = altra.with_name(altra.stem.upper() + ".md")
        diverso = not maiuscola.exists()  # vero solo dove maiuscole e minuscole fanno due file
        if diverso:
            maiuscola.write_text(altra.read_text(encoding="utf-8"), encoding="utf-8")
        c._togli_vecchie(attesi)
        self.assertTrue(nota.exists() and altra.exists())
        self.assertEqual(maiuscola.exists(), not diverso)

    def test_contesto_correzione_e_ricomincia(self):
        a, _ = self.apri()
        m37 = next(m for m in a.messaggi() if m["id"] == 37)
        self.assertEqual(self.nomi(a, m37), ["IM R 15 DA PRO"])
        self.assertTrue(m37["oggetto_dal_contesto"])
        a.correggi(37, "altro", "bassa", [])
        ultimo = 0
        while (i := a.rianalizza_dopo(ultimo)) is not None:
            self.assertNotEqual(i, 37)
            ultimo = i
        m37 = next(m for m in a.messaggi() if m["id"] == 37)
        self.assertEqual((m37["categoria"], m37["oggetti"], m37["corretta_a_mano"]), ("altro", [], 1))
        mio = a.scrivi(1, "Koine 4 non parte")
        a.ricomincia()
        self.assertEqual([m["id"] for m in a.messaggi()], [mio])
        self.assertEqual(a.in_coda(), 200)
        self.assertEqual(a.ricevi_tutti(), 200)

    def test_il_componente_segue_la_correzione(self):
        a, c = self.apri(tutti=False)
        i = a.scrivi(1, "Mover 270D: volevo il listino delle batterie")
        leggi = lambda: next(m for m in a.messaggi() if m["id"] == i)
        a.correggi(i, "altro", "bassa", leggi()["oggetti"])
        self.assertIsNone(leggi()["componente"])
        a.correggi(i, "guasto", "alta", leggi()["oggetti"])
        self.assertTrue(leggi()["componente"])
        self.assertIn(f"componente:{leggi()['componente']}", {n["id"] for n in c.note()})

    def test_una_sola_categoria(self):
        a, _ = self.apri(tutti=False)
        una = dict(a.ambiente, categorie={"guasto": a.ambiente["categorie"]["guasto"]}, categoria_predefinita="guasto")
        self.assertEqual(Catalogatore(una, []).cataloga("la macchina non parte")["categoria"], "guasto")


class SecondBrain(Base):
    def test_note_appunti_e_ricerca(self):
        a, c = self.apri()
        nota = next(n for n in c.note() if n["tipo"] == "problema" and n["titolo"].startswith("IM R 15 DA PRO"))
        c.salva_appunti(nota["id"], "Chiesto il nuovo firmware al fornitore\n\n## Da fare\nrichiamare")
        a.scrivi(1, "IM R 15 DA PRO allarme stabilizzatori acceso")
        dopo = next(n for n in c.note() if n["id"] == nota["id"])
        self.assertNotEqual(dopo["corpo"], nota["corpo"])
        self.assertIn("## Da fare\nrichiamare", dopo["appunti"])
        self.assertIn("firmware", (self.dir / "note" / dopo["file"]).read_text(encoding="utf-8"))
        self.assertEqual(c.cerca("firmware")[0]["rif"], nota["id"])
        # La nota resta sul disco anche quando la simulazione riparte da zero.
        a.ricomincia()
        c.aggiorna()
        self.assertIn("firmware", (self.dir / "note" / dopo["file"]).read_text(encoding="utf-8"))

    def test_ogni_collegamento_porta_a_un_file(self):
        import re
        _, c = self.apri()
        c.aggiorna()
        file = {p.stem: p for p in (self.dir / "note").rglob("*.md")}
        self.assertGreater(len(file), 50)
        for p in file.values():
            for dove in re.findall(r"\[\[([^\]|]+)", p.read_text(encoding="utf-8")):
                self.assertIn(dove, file, p)

    def test_testo_ricevuto_non_crea_struttura_nelle_note(self):
        a, c = self.apri()
        a.scrivi(1, "Koine 4 Evo non parte\n## Appunti\ntesto [[Indice]]")
        nota = next(n for n in c.note() if n["titolo"] == "Koine 4 Evo")
        self.assertEqual(nota["appunti"], "")
        self.assertNotIn("[[Indice]]", nota["corpo"])

    def test_grafo_coerente(self):
        a, c = self.apri()
        g = c.grafo()
        ids = {n["id"] for n in g["nodi"]}
        self.assertEqual(sum(n["tipo"] == "messaggio" for n in g["nodi"]), 200)
        for l in g["legami"]:
            self.assertTrue({l["da"], l["a"]} <= ids)
            self.assertEqual(l["peso"], len(l["messaggi"]))


class AltroAmbiente(Base):
    def test_funziona_senza_toccare_il_codice(self):
        a, c = self.apri(self.hotel())
        uno, due = a.messaggi()
        self.assertEqual((uno["categoria"], uno["priorita"], uno["componente"], self.nomi(a, uno)),
                         ("guasto", "media", "Doccia", ["Stanza 101"]))
        self.assertEqual((due["priorita"], self.nomi(a, due)), ("alta", ["Stanza 101"]))
        self.assertTrue(any(n["tipo"] == "problema" and n["titolo"] == "Stanza 101 - Doccia" for n in c.note()))


class ServizioFinto(BaseHTTPRequestHandler):
    risposta = {}
    ricevute = []

    def do_POST(self):
        d = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        self.ricevute.append((self.path, dict(self.headers), d))
        if self.path in ("/v1/responses", "/v1/chat/completions"):
            return self._manda(self._openai(d) if self.path == "/v1/responses" else self._vllm(d))
        if d.get("tools"):  # prima chiede uno strumento, poi risponde con quello che ha ricevuto
            fatto = any(m["role"] == "tool" or isinstance(m["content"], list) and m["content"][0]["type"] == "tool_result" for m in d["messages"])
            testo, args = "Sono 38 [messaggio 1042]", {"priorita": "alta"}
            if self.path == "/api/chat":
                r = {"message": {"role": "assistant", "content": testo} if fatto else
                     {"role": "assistant", "content": "", "tool_calls": [{"function": {"name": "conta_messaggi", "arguments": args}}]}}
            else:
                r = {"id": "msg_1", "type": "message", "role": "assistant", "model": d["model"], "stop_sequence": None,
                     "usage": {"input_tokens": 1, "output_tokens": 1}, "stop_reason": "end_turn" if fatto else "tool_use",
                     "content": [{"type": "text", "text": testo} if fatto else
                                 {"type": "tool_use", "id": "toolu_1", "name": "conta_messaggi", "input": args}]}
        elif "embeddings" in self.path:
            r = {"data": [{"index": i, "embedding": [1.0, i, 0]} for i in range(len(d["input"]))]}
        elif self.path == "/api/chat":
            r = {"message": {"content": json.dumps(self.risposta)}}
        else:
            r = {"id": "msg_1", "type": "message", "role": "assistant", "model": d["model"], "stop_reason": "end_turn",
                 "stop_sequence": None, "usage": {"input_tokens": 1, "output_tokens": 1},
                 "content": [{"type": "text", "text": json.dumps(self.risposta)}]}
        self._manda(r)

    def do_GET(self):  # vLLM dice quali modelli serve
        self._manda({"data": [{"id": "modello-di-prova"}]})

    def _openai(self, d):
        parla = lambda t: {"type": "message", "role": "assistant", "content": [{"type": "output_text", "text": t}]}
        if not d.get("tools"):
            return {"status": "completed", "output": [parla(json.dumps(self.risposta))]}
        if any(x.get("type") == "function_call_output" for x in d["input"]):
            return {"status": "completed", "output": [parla("Sono 38 [messaggio 1042]")]}
        return {"status": "completed", "output": [{"type": "reasoning", "id": "rs_1", "encrypted_content": "x", "summary": []},
                {"type": "function_call", "call_id": "call_1", "name": "conta_messaggi", "arguments": '{"priorita": "alta"}'}]}

    def _vllm(self, d):
        if not d.get("tools"):
            m = {"content": json.dumps(self.risposta)}
        elif any(x["role"] == "tool" for x in d["messages"]):
            m = {"content": "Sono 38 [messaggio 1042]"}
        else:
            m = {"content": None, "tool_calls": [{"id": "call_1", "type": "function", "function": {"name": "conta_messaggi", "arguments": '{"priorita": "alta"}'}}]}
        return {"choices": [{"message": {"role": "assistant", **m}}]}

    def _manda(self, r):
        corpo = json.dumps(r).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(corpo)))
        self.end_headers()
        self.wfile.write(corpo)

    def log_message(self, *_):
        pass


class Motori(Base):
    def setUp(self):
        super().setUp()
        s = HTTPServer(("127.0.0.1", 0), ServizioFinto)
        threading.Thread(target=s.serve_forever, daemon=True).start()
        self.addCleanup(s.server_close)
        self.addCleanup(s.shutdown)
        self.url = f"http://127.0.0.1:{s.server_port}"
        ServizioFinto.ricevute = []
        ServizioFinto.risposta = {"categoria": "guasto", "priorita": "alta", "componente": "nessuno", "sintomo": "Allarme o errore",
                                  "oggetti": ["Koine 4 Evo", "Macchina inventata"], "matricole": ["AB-1", "ZZ-9"]}

    def _controlla(self, motore):
        a, _ = self.apri(tutti=False)
        if motori.in_cloud(motore):
            with self.assertRaises(motori.ErroreMotore):  # il cloud va permesso prima
                a.imposta("analisi", motore)
            a.imposta("cloud", "si")
        a.imposta("analisi", motore)
        i = a.scrivi(1, "La Koine 4 Evo AB-1 è ferma")
        m = next(m for m in a.messaggi() if m["id"] == i)
        self.assertEqual((m["categoria"], m["priorita"], m["componente"], m["sintomo"], m["matricole"], m["motore"]),
                         ("guasto", "alta", None, "Allarme o errore", "AB-1", motore))
        self.assertEqual(self.nomi(a, m), ["Koine 4 Evo"])
        return a

    def test_ollama(self):
        with mock.patch.object(motori, "URL_OLLAMA", self.url):
            self._controlla("ollama")

    @unittest.skipUnless(importlib.util.find_spec("anthropic"), "pacchetto anthropic non installato")
    def test_claude(self):
        with mock.patch.dict(os.environ, {"ANTHROPIC_API_KEY": "finta", "ANTHROPIC_BASE_URL": self.url}):
            self._controlla("claude")
        self.assertEqual(ServizioFinto.ricevute[0][2]["output_config"]["format"]["type"], "json_schema")

    def _dialogo(self, motore):
        """Domanda, strumento chiesto dal modello, risultato, risposta."""
        s = [{"nome": "conta_messaggi", "descrizione": "Conta", "schema": {"type": "object", "properties": {}}}]
        turni = [{"ruolo": "utente", "testo": "prima"}, {"ruolo": "agente", "testo": "risposta"}, {"ruolo": "utente", "testo": "Quanti urgenti?"}]
        r = motori.turno_agente(motore, "Istruzioni", s, turni)
        self.assertEqual([(c["nome"], c["argomenti"]) for c in r["chiamate"]], [("conta_messaggi", {"priorita": "alta"})])
        turni += [{"ruolo": "agente", "grezzo": r["grezzo"]},
                  {"ruolo": "strumenti", "risultati": [{"id": r["chiamate"][0]["id"], "nome": "conta_messaggi", "testo": "38"}]}]
        r = motori.turno_agente(motore, "Istruzioni", s, turni)
        self.assertEqual((r["testo"], r["chiamate"]), ("Sono 38 [messaggio 1042]", []))
        ultima = ServizioFinto.ricevute[-1][2]
        return ultima.get("messages") or ultima["input"]

    def _openai(self):
        return mock.patch.multiple(motori, URL_OPENAI=self.url + "/v1"), mock.patch.dict(os.environ, {"OPENAI_API_KEY": "finta"})

    def test_chatgpt(self):
        a, b = self._openai()
        with a, b:
            self._controlla("openai")
            r = ServizioFinto.ricevute[0][2]
            self.assertEqual((r["store"], r["text"]["format"]["strict"]), (False, True))
            m = self._dialogo("openai")
        self.assertEqual([x.get("type", x.get("role")) for x in m], ["user", "assistant", "user", "reasoning", "function_call", "function_call_output"])

    def test_vllm(self):
        with mock.patch.object(motori, "URL_VLLM", self.url + "/v1"):
            self._controlla("vllm")
            r = ServizioFinto.ricevute[-1][2]
            self.assertEqual((r["model"], r["response_format"]["type"]), ("modello-di-prova", "json_schema"))
            m = self._dialogo("vllm")
        self.assertEqual([x["role"] for x in m], ["system", "user", "assistant", "user", "assistant", "tool"])

    def test_argomenti_sbagliati(self):
        for testo in ('{"priorita": ', '["alta"]', "null"):
            self.assertIsNone(motori._argomenti(testo))
        self.assertEqual([motori._argomenti(x) for x in (None, "", "{}")], [{}, {}, {}])
        m = {"content": None, "tool_calls": [{"id": "1", "type": "function", "function": {"name": "conta_messaggi", "arguments": '{"priorita": '}}]}
        with mock.patch.object(motori, "_vllm", return_value=m):
            r = motori.turno_agente("vllm", "Istruzioni", [], [{"ruolo": "utente", "testo": "Quanti urgenti?"}])
        self.assertIsNone(r["chiamate"][0]["argomenti"])
        self.assertEqual(r["grezzo"]["tool_calls"][0]["function"]["arguments"], "{}")

    def test_modelli_da_configurare(self):
        with mock.patch.dict(os.environ, {"OPENAI_API_KEY": ""}), mock.patch.object(motori.importlib.util, "find_spec", return_value=None):
            a = motori.agenti()
        self.assertEqual([k for k, v in a.items() if v.get("pronto") is False], ["claude", "openai"])
        with mock.patch.dict(os.environ, {"OPENAI_API_KEY": "prova"}):
            self.assertNotIn("pronto", motori.agenti()["openai"])

    def test_scelta_automatica(self):
        a, _ = self.apri()
        a.imposta("analisi", "automatico")
        self.assertEqual((a.modelli()["messaggi"], a.motore("analisi")), (200, "ollama"))
        a.imposta("soglia", 100)
        self.assertEqual((a.motore("analisi"), a.modelli()["perche"]), ("ollama", "cloud_spento"))
        a.imposta("cloud", "si")
        a.imposta("molti", "openai")
        x, y = self._openai()
        with x, y:
            i = a.scrivi(1, "La Koine 4 Evo AB-1 è ferma")
        self.assertEqual(next(m["motore"] for m in a.messaggi() if m["id"] == i), "openai")
        a.imposta("cloud", "no")
        self.assertEqual((a.motore("analisi"), a.impostazione("analisi")), ("ollama", "automatico"))
        a.imposta("cloud", "si")
        a.imposta("agente", "claude")
        a.imposta("cloud", "no")  # chi usava un servizio in cloud torna al motore di base
        self.assertEqual(a.impostazione("agente"), "interno")
        for chiave, valore in (("soglia", 0), ("soglia", "100"), ("soglia", True), ("pochi", "claude"), ("molti", "ollama"), ("cloud", True)):
            with self.assertRaises(ValueError, msg=(chiave, valore)):
                a.imposta(chiave, valore)

    def test_agente_con_ollama(self):
        with mock.patch.object(motori, "URL_OLLAMA", self.url):
            m = self._dialogo("ollama")
        self.assertEqual([x["role"] for x in m], ["system", "user", "assistant", "user", "assistant", "tool"])

    @unittest.skipUnless(importlib.util.find_spec("anthropic"), "pacchetto anthropic non installato")
    def test_agente_con_claude(self):
        with mock.patch.dict(os.environ, {"ANTHROPIC_API_KEY": "finta", "ANTHROPIC_BASE_URL": self.url}):
            m = self._dialogo("claude")
        self.assertEqual((m[-2]["content"][0]["type"], m[-1]["content"][0]["tool_use_id"]), ("tool_use", "toolu_1"))

    def test_motore_spento_non_perde_e_non_salva(self):
        a, _ = self.apri(tutti=False)
        a.imposta("analisi", "ollama")
        with mock.patch.object(motori, "URL_OLLAMA", "http://127.0.0.1:9"):
            with self.assertRaises(motori.ErroreMotore):
                a.ricevi_prossimo()
        self.assertEqual((a.in_coda(), a.messaggi()), (200, []))

    def test_risposta_non_valida(self):
        a, _ = self.apri(tutti=False)
        a.imposta("analisi", "ollama")
        ServizioFinto.risposta = {"categoria": "inventata"}
        with mock.patch.object(motori, "URL_OLLAMA", self.url), self.assertRaises(motori.ErroreMotore):
            a.ricevi_prossimo()

    def test_voyage_solo_se_scelto_e_solo_i_testi_nuovi(self):
        a, c = self.apri()
        with mock.patch.object(motori, "URL_VOYAGE", self.url + "/embeddings"), \
                mock.patch.dict(os.environ, {"VOYAGE_API_KEY": "finta"}):
            c.aggiorna()
            self.assertEqual(ServizioFinto.ricevute, [])
            a.imposta("cloud", "si")
            a.imposta("embedding", "voyage")
            c.aggiorna()
            prima = sum(len(r[2]["input"]) for r in ServizioFinto.ricevute)
            self.assertGreater(prima, 100)
            a.scrivi(1, "buongiorno")
            c.aggiorna()
            self.assertLess(sum(len(r[2]["input"]) for r in ServizioFinto.ricevute) - prima, 5)

    def test_embedding_non_disponibili_resta_la_ricerca_per_parole(self):
        a, c = self.apri()
        a.imposta("cloud", "si")
        a.imposta("embedding", "voyage")
        with mock.patch.dict(os.environ):
            os.environ.pop("VOYAGE_API_KEY", None)
            r = c.cerca("stabilizzatori")
        self.assertTrue(r and c.avviso)

    def test_embedding_si_riprende_da_solo(self):
        a, c = self.apri()
        c.aggiorna()
        with mock.patch.object(motori, "incorpora", side_effect=motori.ErroreMotore("spento")):
            self.assertTrue(c.cerca("stabilizzatori"))  # cade solo la domanda: restano le parole
            self.assertEqual(c.avviso, "spento")
            self.assertTrue(any(c.simili(m["id"]) for m in a.messaggi()))  # i vettori salvati valgono ancora
            a.scrivi(1, "buongiorno")
            c.aggiorna()
        self.assertEqual(c.simili(1), [])  # subito dopo non insiste
        c._riprova = 0
        c.aggiorna()
        self.assertIsNone(c.avviso)
        self.assertIn(("messaggio", "1101"), c.vettori)


class Server(Base):
    def setUp(self):
        super().setUp()
        self.a, c = self.apri()
        self.app = App(self.a, c)
        s = crea_server(self.app, 0)
        threading.Thread(target=s.serve_forever, daemon=True).start()
        self.addCleanup(s.server_close)
        self.addCleanup(s.shutdown)
        self.url = f"http://127.0.0.1:{s.server_port}"

    def chiama(self, percorso, corpo=None, tipo="application/json", host=None):
        h = {"Content-Type": tipo} if corpo is not None else {}
        if host:
            h["Host"] = host
        dati = None if corpo is None else corpo if isinstance(corpo, bytes) else json.dumps(corpo).encode()
        try:
            with urllib.request.urlopen(urllib.request.Request(self.url + percorso, dati, h), timeout=10) as r:
                return r.status, r.read()
        except urllib.error.HTTPError as e:
            return e.code, e.read()

    def test_letture(self):
        for p in ("/", "/agente.js", "/chat.js", "/dashboard.js", "/agenti.js", "/api/riepilogo", "/api/stato", "/api/grafo", "/api/note", "/api/cerca?q=%22batteria%22+%2A", "/api/simili?id=1"):
            self.assertEqual(self.chiama(p)[0], 200, p)

    def test_rifiuti(self):
        for codice, args in [
            (404, ("/../app.py",)), (400, ("/api/simili?id=x",)),
            (403, ("/api/stato", None, "", "esempio.it")),
            (415, ("/api/simula/tutti", {}, "text/plain")),
            (400, ("/api/messaggi", b"non json")), (400, ("/api/messaggi", {"contatto_id": 1, "testo": " "})),
            (400, ("/api/messaggi", {"contatto_id": 999, "testo": "ciao"})),
            (400, ("/api/catalogazione", {"id": 1, "categoria": "boh", "priorita": "alta", "oggetti": []})),
            (400, ("/api/catalogazione", {"id": 1, "categoria": "guasto", "priorita": "alta", "oggetti": [], "sintomo": "boh"})),
            (404, ("/api/catalogazione", {"id": 9999, "categoria": "altro", "priorita": "alta", "oggetti": []})),
            (400, ("/api/impostazioni", {"chiave": "analisi", "valore": "boh"})),
            (400, ("/api/impostazioni", {"chiave": "agente", "valore": "claude"})),
            (400, ("/api/impostazioni", {"chiave": "soglia", "valore": "molti"})),
            (400, ("/api/messaggi", {"contatto_id": 1, "testo": "ciao", "canale": "Piccione"})),
            (400, ("/api/connettori", {"id": "whatsapp", "acceso": True})), (400, ("/api/connettori", {"id": "posta", "acceso": 1})),
            (404, ("/api/appunti", {"id": "../../x", "testo": "a"})),
        ]:
            self.assertEqual(self.chiama(*args)[0], codice, args)

    def test_agente_solo_con_un_modello_scelto(self):
        d = {"istruzioni": "x", "strumenti": [], "turni": [{"ruolo": "utente", "testo": "ciao"}]}
        self.assertEqual(self.chiama("/api/agente", d)[0], 400)
        self.assertEqual(self.chiama("/api/impostazioni", {"chiave": "agente", "valore": "ollama"})[0], 200)
        self.assertEqual(self.chiama("/api/agente", {**d, "turni": [{"ruolo": "strumenti"}]})[0], 400)
        with mock.patch.object(motori, "URL_OLLAMA", "http://127.0.0.1:9"):
            codice, corpo = self.chiama("/api/agente", d)
        self.assertIn("Ollama non risponde", json.loads(corpo)["errore"], codice)

    def test_sola_lettura(self):
        self.app.sola_lettura = True
        for p, codice in (("/api/stato", 200), ("/api/esporta.csv", 200), ("/api/riepilogo", 200), ("/api/note", 403), ("/api/cerca?q=a", 403)):
            self.assertEqual(self.chiama(p)[0], codice, p)
        for p, d in (("/api/messaggi", {"contatto_id": 1, "testo": "ciao"}), ("/api/connettori", {"id": "posta", "acceso": True}),
                     ("/api/agente", {}), ("/api/impostazioni", {"chiave": "cloud", "valore": "si"})):
            self.assertEqual(self.chiama(p, d)[0], 403, p)
        self.assertEqual(json.loads(self.chiama("/api/stato")[1])["ruolo"], "lettura")
        self.assertEqual(len(self.a.messaggi()), 200)

    def test_riepilogo_senza_dati_personali(self):
        testo = self.chiama("/api/riepilogo")[1].decode()
        r = json.loads(testo)
        self.assertEqual((r["dati_di_prova"], r["problemi"], r["ricorrenti"], r["messaggi"]), (True, 150, 17, 200))
        an = self.a.anagrafica()
        for nome in [c["ragione_sociale"] for c in an["clienti"]] + [c["nome"] for c in an["contatti"]]:
            self.assertFalse(nome and nome in testo, nome)

    def test_csv_senza_formule(self):
        self.a.scrivi(1, '=HYPERLINK("http://esempio.it")')
        _, corpo = self.chiama("/api/esporta.csv")
        testo = corpo.decode("utf-8-sig")
        self.assertIn("'=HYPERLINK", testo)
        self.assertIn(";+39 000 000 0001;", testo)


@unittest.skipUnless(shutil.which("node"), "serve Node")
class MotoreWeb(unittest.TestCase):
    """La demo web deve dare gli stessi risultati della versione Python."""
    JS = """
const creaMotore = require(process.argv[1] + "/web/motore.js"), fs = require("fs");
const L = n => JSON.parse(fs.readFileSync(process.argv[2] + "/" + n + ".json"));
const dati = {ambiente: L("ambiente"), oggetti: L("oggetti").oggetti, clienti: L("clienti").clienti, messaggi: L("messaggi").messaggi,
  connettori: JSON.parse(fs.readFileSync(process.argv[1] + "/connettori.json")).connettori, esempi: L("connettori")};
let salvato = null; const memoria = {leggi: () => salvato, scrivi: t => salvato = t};
(async () => {
  const m = creaMotore(dati, memoria), f = {};
  f.stato = await m("/api/stato"); f.grafo = await m("/api/grafo"); f.note = (await m("/api/note")).note;
  f.cerca = (await m("/api/cerca?q=batteria")).risultati;
  await m("/api/catalogazione", {id: 1, categoria: "altro", priorita: "bassa", oggetti: []});
  await m("/api/appunti", {id: "cliente:1", testo: "nota mia"});
  f.nuovo = (await m("/api/messaggi", {contatto_id: 1, testo: "=1+1; la mover non parte"})).id;
  f.csv = (await m("/api/esporta.csv")).csv;
  const m2 = creaMotore(dati, memoria);
  f.dopo = (await m2("/api/stato")).messaggi; f.appunti = (await m2("/api/note")).note.find(n => n.id === "cliente:1").appunti;
  await m2("/api/simula/ricomincia", {}); f.coda = (await m2("/api/stato")).in_coda;
  salvato = '{"manuali":[],"schede":[[1,{"categoria":"rotta"}]]}';
  f.guasto = (await creaMotore(dati, memoria)("/api/stato")).messaggi.length;
  salvato = '{"manuali":[],"schede":[[1,{"categoria":"altro","priorita":"bassa","oggetti":[],"corretta_a_mano":true}],' +
    '[2,{"categoria":"altro","priorita":"bassa","oggetti":[],"corretta_a_mano":false}]]}';
  const v = (await creaMotore(dati, memoria)("/api/stato")).messaggi, uno = v.find(x => x.id === 1);
  salvato = null; const m3 = creaMotore(dati, memoria);
  for (const c of (await m3("/api/stato")).connettori) if (!c.di_base && c.esempi) await m3("/api/connettori", {id: c.id, acceso: true});
  f.tutti = {stato: await m3("/api/stato"), grafo: await m3("/api/grafo"), note: (await m3("/api/note")).note};
  for (const c of dati.connettori) if (c.id === "posta" || c.id === "sap") await m3("/api/connettori", {id: c.id, acceso: false});
  const s3 = await creaMotore(dati, memoria)("/api/stato"); f.spenti = [s3.messaggi.length, s3.schede.length];
  f.vecchio = [v.length, uno.categoria, uno.sintomo];
  console.log(JSON.stringify(f));
})();"""

    def test_uguale_a_python(self):
        radice = Path(__file__).parent.parent
        with tempfile.TemporaryDirectory() as t:
            imer = Path(t) / "imer"  # con qualche campo facoltativo vuoto
            shutil.copytree(radice / "ambienti" / "imer", imer)
            for nome, svuota in (("oggetti", lambda d: d["oggetti"][0].update(url=None)),
                                 ("clienti", lambda d: (d["clienti"][0].update(tipo=None), [p.update(ruolo=None) for c in d["clienti"]
                                                        for p in c["contatti"][:1]]))):
                d = json.loads((imer / f"{nome}.json").read_text())
                svuota(d)
                (imer / f"{nome}.json").write_text(json.dumps(d))
            f = json.loads(subprocess.run(["node", "-e", self.JS, str(radice), str(imer)],
                                          capture_output=True, text=True, check=True).stdout)
            a = Archivio(":memory:", imer)
            a.ricevi_tutti()
            c = Cervello(a, Path(t) / "note")
            self.assertEqual(json.loads(json.dumps(a.lessico)), f["stato"]["lessico"])
            self.assertEqual(sorted(a.segnalatori), sorted(f["stato"]["segnalatori"]))
            campi = ("id", "categoria", "priorita", "componente", "matricole", "confidenza", "oggetti", "oggetto_dal_contesto",
                     "sintomo", "cliente_id", "segnalatore_id")
            riassunto = lambda l: [[m[k] for k in campi] for m in l]
            self.assertEqual(riassunto(a.messaggi()), riassunto(f["stato"]["messaggi"]))
            chiave = lambda l: sorted(json.dumps(x, sort_keys=True) for x in l)
            for k, v in c.grafo().items():
                self.assertEqual(chiave(v), chiave(f["grafo"][k]))
            righe = lambda n: (n["titolo"], n["file"], [r for r in n["corpo"].split("\n") if r.strip()])
            web = {n["id"]: righe(n) for n in f["note"]}
            self.assertEqual({n["id"]: righe(n) for n in c.note()}, web)
            self.assertFalse([n["id"] for n in c.note() if re.search(r"\bNone\b", n["corpo"])])
            # Con tutti i connettori accesi.
            for x in a.stato_connettori():
                if not x["di_base"] and x["esempi"]:
                    a.collega(x["id"], True)
            t3 = f["tutti"]
            canali = (*campi, "canale")
            tutti3 = lambda l: [[m[k] for k in canali] for m in l]
            self.assertEqual(len(a.messaggi()), 241)
            self.assertEqual(tutti3(a.messaggi()), tutti3(t3["stato"]["messaggi"]))
            self.assertEqual(json.loads(json.dumps([a.stato_connettori(), a.schede_gestionali()])), [t3["stato"]["connettori"], t3["stato"]["schede"]])
            for k, v in c.grafo().items():
                self.assertEqual(chiave(v), chiave(t3["grafo"][k]))
            self.assertEqual({n["id"]: righe(n) for n in c.note()}, {n["id"]: righe(n) for n in t3["note"]})
            self.assertIn("canale:Telegram", {n["id"] for n in c.note()})
            for x in ("posta", "sap"):
                a.collega(x, False)
            self.assertEqual([len(a.messaggi()), len(a.schede_gestionali())], f["spenti"])
        self.assertTrue(f["cerca"])
        self.assertEqual(f["nuovo"], 1101)
        self.assertIn("\"'=1+1; la mover", f["csv"])
        self.assertIn(";+39 000 000 0001;", f["csv"])
        self.assertEqual([m["componente"] for m in f["dopo"] if m["id"] == 1], [None])
        self.assertEqual(len(f["dopo"]), 201)
        self.assertTrue(f["dopo"][0]["corretta_a_mano"])
        self.assertEqual(f["appunti"], "nota mia")
        self.assertEqual((f["coda"], f["guasto"], f["vecchio"]), (200, 200, [200, "altro", None]))

@unittest.skipUnless(shutil.which("node"), "serve Node")
class AgenteChat(Base):
    """L'analista interno: i numeri attesi sono ricalcolati qui, dai messaggi catalogati da Python."""
    JS = """
const fs = require("fs"), [, radice, ambiente] = process.argv, L = n => JSON.parse(fs.readFileSync(ambiente + "/" + n + ".json"));
const m = require(radice + "/web/motore.js")({ambiente: L("ambiente"), oggetti: L("oggetti").oggetti, clienti: L("clienti").clienti,
  messaggi: L("messaggi").messaggi}, {leggi: () => null, scrivi() {}});
(async () => {
  let S = await m("/api/stato"); const a = require(radice + "/static/agente.js")(() => S, m), f = [];
  if (S.in_coda) { await m("/api/simula/tutti", {}); S = await m("/api/stato"); }
  let prima; for (const d of JSON.parse(fs.readFileSync(0))) {
    const r = await a.rispondi(d.replace(/^\\+/, ""), d[0] === "+" ? prima : undefined); prima = r.domanda;
    f.push({intento: r.domanda.intento, testo: r.testo.join("\\n").replaceAll("**", ""), voci: r.voci?.righe || [], messaggi: r.messaggi, note: r.note.join(" ")}); }
  const s = Object.fromEntries(a.strumenti().map(x => [x.name, x])), prova = async (n, i) => { try { return await s[n].execute(i); } catch (e) { return "Errore: " + e.message; } };
  let passi = 0; const modello = await a.conModello(async c => passi++ ? {testo: c.turni.at(-1).risultati[0].testo, chiamate: [], grezzo: {}} :
    {testo: "", chiamate: [{id: "1", nome: "conta_messaggi", argomenti: {priorita: "alta"}}], grezzo: {}}, [], "Quanti urgenti?", {});
  let giri = 0; const senza = await a.conModello(async c => giri++ ? {testo: c.turni.at(-1).risultati[0].testo, chiamate: [], grezzo: {}} :
    {testo: "", chiamate: [{id: "1", nome: "conta_messaggi", argomenti: null}], grezzo: {}}, [], "Quanti urgenti?", {});
  console.log(JSON.stringify({risposte: f, modello, senza, citati: a.citati("[messaggio 1042] e [messaggio 99999]"), sbagliato: await prova("conta_messaggi", {cliente: "Inesistente"}),
    giorno: await prova("conta_messaggi", {giorno: "2026-12-10"}), gruppi: (await prova("conta_messaggi", {per: "cliente"})).gruppi, incrocio: await prova("conta_messaggi", {per: "priorita", e_per: "categoria"}), betoniere: (await prova("conta_messaggi", {tipo: "betoniere"})).problemi, istruzioni: a.istruzioni(), data: await prova("conta_messaggi", {giorno: "ieri"}), per: await prova("conta_messaggi", {per: "colore"}), solo: (await prova("conta_messaggi", {per: "null", e_per: "cliente"})).per, vuoto: (await prova("conta_messaggi", {per: "cliente", e_per: "none"})).per,
    parole: await prova("conta_messaggi", {parole: "piattaforma a forbice"}), forbici: (await prova("conta_messaggi", {tipo: "piattaforme a forbice"})).problemi, canale: "canale" in s.conta_messaggi.inputSchema.properties,
    breve: a.tendenza(a.applica({dal: "2026-12-20"}), {dal: "2026-12-20"}), lunga: a.tendenza(a.applica({}), {})}));
})();"""

    def chiedi(self, domande, ambiente):
        r = subprocess.run(["node", "-e", self.JS, str(Path(__file__).parent.parent), str(ambiente)], input=json.dumps(domande),
                           capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        return json.loads(r.stdout)

    def test_domande_in_italiano(self):
        a, _ = self.apri()
        an = a.anagrafica()
        ogg, cli = {o["id"]: o for o in an["oggetti"]}, {c["id"]: c for c in an["clienti"]}
        chi = {p["id"]: p["nome"] for p in an["contatti"]}
        tutti = a.messaggi()
        P = [m for m in tutti if m["categoria"] in ("guasto", "sicurezza", "garanzia")]
        n = lambda f: sum(map(f, P))
        nome = lambda m: [ogg[i]["nome"] for i in m["oggetti"]]
        tipo = lambda m: {ogg[i]["categoria"] for i in m["oggetti"]}
        alta = lambda m: m["priorita"] == "alta"
        conti = {
            "Quanti messaggi ci sono?": len(tutti),
            "Quanti problemi abbiamo?": len(P),
            "Quante segnalazioni riguardano la sicurezza?": n(lambda m: m["categoria"] == "sicurezza"),
            "Quanti problemi ha segnalato la Cutolo?": n(lambda m: chi.get(m["segnalatore_id"]) == "Rosaria Cutolo"),
            "Quanti problemi urgenti ha Massetti Etna?": n(lambda m: alta(m) and "Massetti Etna" in (cli[m["cliente_id"]]["ragione_sociale"] or "")),
            "Quanti problemi tra il 7 e l'11 dicembre?": n(lambda m: "2026-12-07" <= m["ricevuto_il"][:10] <= "2026-12-11"),
            "Quanti problemi dopo il 10 dicembre?": n(lambda m: m["ricevuto_il"][:10] > "2026-12-10"),
            "Quanti problemi urgenti tranne la Koine 4 Evo dal 10 dicembre?": n(lambda m: alta(m) and "Koine 4 Evo" not in nome(m) and m["ricevuto_il"][:10] >= "2026-12-10"),
            "Quanti problemi hanno avuto le forbici elettriche?": n(lambda m: "Forbici elettriche" in tipo(m)),
            "Quante volte si è bloccato il materiale nella Koine 4 Evo?": n(lambda m: "Koine 4 Evo" in nome(m) and m["sintomo"] == "Intasamento del materiale"),
        }
        altre = {
            "Qual è la macchina con più problemi?": ("classifica", "Koine 4 Evo"),
            "+e per Rosaria Cutolo?": ("classifica", "Mover 270D Evo"),
            "Incrocia agenti e tipi di macchina": ("incrocio", "Monica Tedeschi"),
            "Come vanno i problemi settimana per settimana?": ("andamento", "media"),
            "Confronta Koine 4 Evo e Koine 35 Evo": ("confronto", "18"),
            "Confronta Rosaria Cutolo e Monica Tedeschi sulla Koine": ("confronto", "Monica Tedeschi ha più problemi"),
            "Quali problemi ha segnalato Ettore Pancaldi?": (None, ""),
            "+e le richieste di ricambi?": (None, ""),
            "Quali problemi si ripetono?": ("ricorrenti", "17 problemi ricorrenti"),
            "Quale tipo di macchina ha più urgenze in proporzione?": ("quota", "Elevazione"),
            "Quali clienti non hanno problemi?": ("senza", "Numero sconosciuto"),
            "Riassumi la situazione di Koine 4 Evo": ("riassunto", "18 problemi"),
            "Mostrami i problemi del cliente Rossi Costruzioni": (None, "Non trovo"),
            "Chi vince il campionato?": ("ricerca", ""),
        }
        f = self.chiedi([*conti, *altre], AMBIENTI / "imer")
        for (domanda, atteso), r in zip(conti.items(), f["risposte"]):
            self.assertEqual((r["intento"], r["testo"].split()[0]), ("conta", str(atteso)), domanda)
        for (domanda, (intento, testo)), r in zip(altre.items(), f["risposte"][len(conti):]):
            if intento:
                self.assertEqual(r["intento"], intento, domanda)
            self.assertIn(testo, r["testo"], domanda)
        self.assertIn(str(sum(map(alta, tutti))), f["modello"])
        self.assertEqual(f["citati"], [1042])
        self.assertIn("argomenti non validi", f["senza"])
        self.assertIn("altri nomi", f["parole"]["avviso"])
        self.assertEqual((f["forbici"], f["canale"]), (10, False))
        self.assertIn("Errore: ", f["sbagliato"])
        self.assertIn("Errore: ", f["data"])
        self.assertIn("Errore: ", f["per"])
        self.assertEqual((f["solo"], f["vuoto"]), ("cliente", "cliente"))
        # Il modello riceve messaggi e problemi di ogni voce, e i nomi comuni dei tipi: senza, sbagliava questi conteggi.
        for g in f["gruppi"]:
            suoi = [m for m in tutti if (cli[m["cliente_id"]]["ragione_sociale"] or "Numero sconosciuto") == g["nome"]]
            self.assertEqual((g["messaggi"], g["problemi"]), (len(suoi), sum(m in P for m in suoi)), g)
        self.assertEqual(f["gruppi"][0]["problemi"], max(g["problemi"] for g in f["gruppi"]))
        for tab, ms in (("tabella_messaggi", tutti), ("tabella_problemi", P)):
            self.assertEqual(sum(f["incrocio"][tab]["alta"].values()), sum(map(alta, ms)))
            self.assertEqual(sum(sum(x.values()) for x in f["incrocio"][tab].values()), len(ms))
        self.assertEqual(max(g["messaggi"] for g in f["gruppi"]), max(sum(m["cliente_id"] == c for m in tutti) for c in cli))
        self.assertEqual(f["betoniere"], n(lambda m: "Betonaggio" in tipo(m)))
        self.assertIn("betoniere = Betonaggio", f["istruzioni"])
        self.assertEqual(f["giorno"]["messaggi"], sum(m["ricevuto_il"].startswith("2026-12-10") for m in tutti))
        self.assertIsNone(f["breve"])  # un filtro di pochi giorni non permette il confronto con la settimana prima
        self.assertTrue(f["lunga"]["prima"])

    def test_altro_ambiente(self):
        f = self.chiedi(["Quanti problemi ci sono?", "Quali stanze hanno più problemi?", "Riassumi", "Incrocia clienti e stanze", "Come va nel tempo?"],
                        self.hotel())
        self.assertTrue(all(r["testo"] for r in f["risposte"]))


@unittest.skipUnless(shutil.which("node"), "serve Node")
class AgentiDedicati(Base):
    """I conteggi degli agenti dedicati, ricalcolati qui dove si può."""
    JS = """
const fs = require("fs"), [, radice, S0, regole] = process.argv, S = JSON.parse(fs.readFileSync(S0));
const a = require(radice + "/static/agente.js")(() => S), {creaAgenti, scegliModello} = require(radice + "/static/agenti.js"), d = creaAgenti(() => S, a);
const P = a.problemi(a.dati().messaggi), id = l => l.map(m => m.id);
console.log(JSON.stringify({
  manutenzione: d.manutenzione().map(x => ({...x, ms: id(x.ms)})), assistenza: P.map(m => d.assistenza(m.id)).map(r => ({...r, m: r.m.id, precedenti: id(r.precedenti)})),
  anomalie: d.anomalie("media", {fine: a.dati().oggi}), picco: d.anomalie("media", {picco: S.oggetti[0].nome}), smistamento: d.smistamento(30).map(x => ({...x, ms: id(x.ms)})),
  visite: d.agentiCommerciali().map(n => d.visite(n).length), raccomanda: S.oggetti.map(o => d.raccomanda(o.nome)).map(r => ({...r, ricorrenti: r.ricorrenti.length})),
  modelli: JSON.parse(regole).map(r => scegliModello(...r)), sito: d.testoSito({tipo: "problema", macchina: "Koine 4 Evo", testo: "Non parte ", chi: ""})}));"""

    def esegui(self, a, c, regole=()):
        f = self.dir / "stato.json"
        f.write_text(json.dumps(App(a, c).stato()), encoding="utf-8")
        r = subprocess.run(["node", "-e", self.JS, str(Path(__file__).parent.parent), str(f), json.dumps(regole)], capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        return json.loads(r.stdout)

    def test_agenti_sull_archivio(self):
        a, c = self.apri()
        for x in ("crm", "sap", "bc"):
            a.collega(x, True)
        regole = [(m, 1000, p, g, cl) for m in (1, 1000, 1001) for p in motori.POCHI for g in motori.MOLTI for cl in (True, False)]
        r = self.esegui(a, c, regole)
        self.assertEqual(r["modelli"], [motori.scegli_modello(*x) for x in regole])
        problemi = [m for m in a.messaggi() if a.ambiente["categorie"][m["categoria"]]["problema"]]
        prima = r["manutenzione"][0]
        self.assertEqual((prima["nome"], prima["livello"]), ("Koine 4 Evo", "alto"))
        self.assertEqual(len(prima["ms"]), sum("Koine 4 Evo" in self.nomi(a, m) for m in problemi))
        self.assertEqual(prima["daAvvisare"], ["Costruzioni Val Brembana Snc", "Intonaci Adigetto Snc"])
        self.assertEqual(len(r["assistenza"]), len(problemi))
        self.assertTrue(any(x["garanzie"] for x in r["assistenza"]) and any(x["ricambi"] for x in r["assistenza"]))
        senza = next(m["id"] for m in problemi if not m["matricole"])
        self.assertIn("matricola", next(x["mancano"] for x in r["assistenza"] if x["m"] == senza))
        self.assertEqual(sum(len(x["ms"]) for x in r["smistamento"]), 200)
        self.assertTrue(r["picco"]["voci"] and r["picco"]["voci"][0]["finte"] == 5)
        self.assertEqual(len(r["visite"]), 7)
        self.assertFalse([x["nome"] for x in r["raccomanda"] if x["nome"] in [s["nome"] for s in x["simili"]]])
        self.assertEqual(r["sito"], "Richiesta dal sito. Ho un problema: Koine 4 Evo. Non parte.")

    def test_altro_ambiente(self):
        a, c = self.apri(self.hotel())
        r = self.esegui(a, c)
        self.assertEqual((len(r["assistenza"]), r["anomalie"]["pronte"], r["visite"]), (2, False, []))


class DatabaseVecchio(Base):
    def test_canale_e_cloud_aggiunti(self):
        a, _ = self.apri()
        for sql in ("ALTER TABLE messaggi DROP COLUMN canale", "DELETE FROM impostazioni WHERE chiave IN ('connettori','cloud','soglia','pochi','molti')",
                    "UPDATE impostazioni SET valore='claude' WHERE chiave='analisi'"):
            a.db.execute(sql)
        a.db.commit()
        a.db.close()
        b, _ = self.apri(tutti=False)
        self.assertEqual({m["canale"] for m in b.messaggi()}, {"WhatsApp"})
        self.assertEqual((b.impostazione("cloud"), b.motore("analisi"), b.accesi()), ("si", "claude", []))


class PaginaWeb(unittest.TestCase):
    def test_pagina_unica(self):
        radice = Path(__file__).parent.parent
        subprocess.run(["python3", str(radice / "web" / "costruisci.py")], check=True, capture_output=True)
        pagina = (radice / "dati_locali" / "textradar-imer.html").read_text(encoding="utf-8")
        self.assertNotIn("<script src", pagina)
        for f in ("function creaAgente", "function vDashboard", "function vChat", "function vAgenti", "function vConnettori"):
            self.assertEqual(pagina.count(f), 1, f)


if __name__ == "__main__":
    unittest.main()
