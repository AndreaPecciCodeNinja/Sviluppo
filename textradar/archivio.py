"""Database SQLite: schema, caricamento dell'archivio di prova, lettura e scrittura."""
import json
import sqlite3
from datetime import datetime
from pathlib import Path

import motori
from catalogatore import ORE_SEGUITO, Catalogatore

QUI = Path(__file__).parent
AMBIENTI = QUI / "ambienti"

SCHEMA = """
CREATE TABLE oggetti (
  id INTEGER PRIMARY KEY, gruppo TEXT NOT NULL, categoria TEXT NOT NULL,
  nome TEXT NOT NULL UNIQUE, descrizione TEXT, url TEXT, accessorio INTEGER NOT NULL);
CREATE TABLE clienti (
  id INTEGER PRIMARY KEY, ragione_sociale TEXT, tipo TEXT, citta TEXT, paese TEXT);
CREATE TABLE contatti (
  id INTEGER PRIMARY KEY, cliente_id INTEGER NOT NULL REFERENCES clienti(id),
  nome TEXT, ruolo TEXT, telefono TEXT NOT NULL UNIQUE);
CREATE TABLE messaggi (
  id INTEGER PRIMARY KEY, contatto_id INTEGER NOT NULL REFERENCES contatti(id),
  testo TEXT NOT NULL, ricevuto_il TEXT NOT NULL,
  origine TEXT NOT NULL CHECK (origine IN ('archivio','manuale')),
  stato TEXT NOT NULL CHECK (stato IN ('in_coda','ricevuto')),
  canale TEXT NOT NULL DEFAULT '');
CREATE INDEX messaggi_contatto ON messaggi(contatto_id, ricevuto_il);
CREATE TABLE catalogazioni (
  messaggio_id INTEGER PRIMARY KEY REFERENCES messaggi(id) ON DELETE CASCADE,
  categoria TEXT NOT NULL, priorita TEXT NOT NULL, componente TEXT, matricole TEXT,
  confidenza REAL, motore TEXT NOT NULL, oggetto_dal_contesto INTEGER NOT NULL DEFAULT 0,
  corretta_a_mano INTEGER NOT NULL DEFAULT 0, sintomo TEXT);
CREATE TABLE messaggio_oggetti (
  messaggio_id INTEGER NOT NULL REFERENCES messaggi(id) ON DELETE CASCADE,
  oggetto_id INTEGER NOT NULL REFERENCES oggetti(id),
  PRIMARY KEY (messaggio_id, oggetto_id));
CREATE TABLE note (
  id TEXT PRIMARY KEY, tipo TEXT NOT NULL, titolo TEXT NOT NULL, file TEXT NOT NULL,
  corpo TEXT NOT NULL, appunti TEXT NOT NULL DEFAULT '');
CREATE VIRTUAL TABLE indice_testo USING fts5(
  tipo UNINDEXED, rif UNINDEXED, titolo, testo, tokenize = "unicode61 remove_diacritics 2");
CREATE TABLE embedding (
  tipo TEXT NOT NULL, rif TEXT NOT NULL, motore TEXT NOT NULL, impronta TEXT NOT NULL,
  vettore BLOB NOT NULL, PRIMARY KEY (tipo, rif, motore));
CREATE TABLE impostazioni (chiave TEXT PRIMARY KEY, valore TEXT NOT NULL);
INSERT INTO impostazioni VALUES ('analisi','regole'), ('embedding','parole'), ('agente','interno'), ('connettori',''),
  ('cloud','no'), ('soglia','1000'), ('pochi','ollama'), ('molti','claude');
"""


def _json(cartella, nome):
    return json.loads((Path(cartella) / nome).read_text(encoding="utf-8"))


def connettori():
    """I connettori che TextRadar conosce, uguali per ogni ambiente. In questa versione nessuno è collegato a un servizio vero."""
    return _json(QUI, "connettori.json")["connettori"]


def _ore(da, a):
    return (datetime.fromisoformat(a) - datetime.fromisoformat(da)).total_seconds() / 3600


class Archivio:
    def __init__(self, percorso, cartella=AMBIENTI / "imer"):
        self.cartella = cartella
        self.ambiente = _json(cartella, "ambiente.json")
        self.connettori = connettori()
        self.canali = {c["id"]: c["nome"] for c in self.connettori if c["gruppo"] == "messaggi"}
        # Messaggi e schede simulati dei connettori: entrano nell'archivio solo quando il connettore viene acceso.
        self.esempi = _json(cartella, "connettori.json") if (Path(cartella) / "connettori.json").exists() else {"messaggi": [], "schede": []}
        self.db = sqlite3.connect(percorso, check_same_thread=False)
        self.db.row_factory = sqlite3.Row
        self.db.execute("PRAGMA foreign_keys = ON")
        vecchio = False
        if not self.db.execute("SELECT 1 FROM sqlite_master WHERE name='messaggi'").fetchone():
            self.db.executescript(SCHEMA)
        elif "sintomo" not in {r["name"] for r in self.db.execute("PRAGMA table_info(catalogazioni)")}:
            self.db.execute("ALTER TABLE catalogazioni ADD COLUMN sintomo TEXT")
            vecchio = True
        if "canale" not in {r["name"] for r in self.db.execute("PRAGMA table_info(messaggi)")}:
            self.db.execute("ALTER TABLE messaggi ADD COLUMN canale TEXT NOT NULL DEFAULT ''")
        # Database nati prima della chat o dei connettori.
        self.db.execute("INSERT OR IGNORE INTO impostazioni VALUES ('agente','interno'), ('connettori','')")
        self.db.execute("INSERT OR IGNORE INTO impostazioni VALUES ('soglia','1000'), ('pochi','ollama'), ('molti','claude')")
        # Chi usava già un servizio in cloud lo aveva scelto: resta permesso. Negli altri casi il cloud parte spento.
        gia = any(motori.in_cloud(self.impostazione(k)) for k in ("analisi", "embedding", "agente"))
        self.db.execute("INSERT OR IGNORE INTO impostazioni VALUES ('cloud',?)", ("si" if gia else "no",))
        self.db.execute("UPDATE messaggi SET canale=? WHERE canale=''", (self.ambiente["canale"],))
        self.db.commit()
        self._carica()
        self._elenco_oggetti = self._righe("SELECT id, nome FROM oggetti WHERE accessorio = 0")
        clienti = _json(cartella, "clienti.json")["clienti"]
        self.catalogatore = Catalogatore(self.ambiente, self._righe("SELECT id, nome FROM oggetti"), clienti)
        if vecchio:
            with self.db:
                for r in self._righe("SELECT id, testo, categoria FROM messaggi JOIN catalogazioni ON messaggio_id = id"):
                    self.db.execute("UPDATE catalogazioni SET sintomo=? WHERE messaggio_id=?",
                                    (self.catalogatore.sintomo(r["testo"], r["categoria"]), r["id"]))
                # Chi continuava un discorso riprende il problema del messaggio precedente, come in una nuova analisi.
                for r in self._righe("""SELECT id, contatto_id, ricevuto_il, categoria FROM messaggi JOIN catalogazioni
                                        ON messaggio_id = id WHERE sintomo IS NULL AND oggetto_dal_contesto = 1
                                        ORDER BY ricevuto_il, id"""):
                    prima = self._precedente(r["contatto_id"], r["id"], r["ricevuto_il"])
                    if prima and self.ambiente["categorie"][r["categoria"]]["problema"]:
                        self.db.execute("UPDATE catalogazioni SET sintomo=? WHERE messaggio_id=?", (prima["sintomo"], r["id"]))
        # I contatti di questi clienti (per esempio gli agenti di vendita) scrivono per conto di altri.
        self.segnalatori = {p["id"] for c in clienti if c.get("segnala_per_altri") for p in c["contatti"]}
        # Come si nominano le cose in questo ambiente: serve all'agente per capire le domande.
        self.lessico = {
            "oggetti": self.ambiente["alias"], "nomi_ambigui": self.ambiente["nomi_ambigui"], "tipi": self.ambiente.get("alias_tipi", {}),
            "clienti": {str(c["id"]): c["alias"] for c in clienti if c.get("alias")},
            "sintomi": self.ambiente.get("sintomi", []), "componenti": self.ambiente["componenti"]}
        self.versione = 0  # cresce a ogni modifica: dice al second brain quando rifarsi

    # --- impostazioni ----------------------------------------------------

    def impostazione(self, chiave):
        return self.db.execute("SELECT valore FROM impostazioni WHERE chiave=?", (chiave,)).fetchone()[0]

    def imposta(self, chiave, valore):
        ammessi = {"analisi": motori.ANALISI, "embedding": motori.EMBEDDING, "agente": motori.AGENTE,
                   "cloud": ("si", "no"), "pochi": motori.POCHI, "molti": motori.MOLTI, "soglia": None}[chiave]
        if chiave == "soglia":
            if isinstance(valore, bool) or not isinstance(valore, int) or not 1 <= valore <= 10_000_000:
                raise ValueError(valore)
        elif valore not in ammessi:
            raise ValueError(valore)
        if chiave in ("analisi", "embedding", "agente") and motori.in_cloud(valore) and self.impostazione("cloud") != "si":
            raise motori.ErroreMotore("I servizi in cloud sono spenti. Prima permettili nelle impostazioni: il testo dei messaggi uscirà dal computer.")
        with self.db:
            self.db.execute("UPDATE impostazioni SET valore=? WHERE chiave=?", (str(valore), chiave))
            if chiave == "cloud" and valore == "no":  # chi usa il cloud torna al motore locale di base
                for k, base in (("analisi", "regole"), ("embedding", "parole"), ("agente", "interno")):
                    if motori.in_cloud(self.impostazione(k)):
                        self.db.execute("UPDATE impostazioni SET valore=? WHERE chiave=?", (base, k))
        self.versione += 1

    def messaggi_al_mese(self):
        """I messaggi ricevuti nei 30 giorni che finiscono con l'ultimo."""
        return self.db.execute("""SELECT COUNT(*) FROM messaggi WHERE stato='ricevuto' AND julianday(ricevuto_il) >
                                  (SELECT julianday(MAX(ricevuto_il)) - 30 FROM messaggi WHERE stato='ricevuto')""").fetchone()[0]

    def modelli(self):
        """Le regole della scelta automatica e il modello che userebbe adesso."""
        r = {k: self.impostazione(k) for k in ("pochi", "molti")}
        r.update(soglia=int(self.impostazione("soglia")), cloud=self.impostazione("cloud") == "si", messaggi=self.messaggi_al_mese())
        return {**r, **motori.scegli_modello(r["messaggi"], r["soglia"], r["pochi"], r["molti"], r["cloud"])}

    def motore(self, funzione):
        """Il motore che lavora davvero: la scelta automatica diventa uno dei due modelli."""
        scelto = self.impostazione(funzione)
        return self.modelli()["motore"] if scelto == "automatico" else scelto

    def _righe(self, sql, *args):
        return [dict(r) for r in self.db.execute(sql, args)]

    def _carica(self):
        """Carica l'archivio di prova. In un database già pieno aggiunge solo quello che manca."""
        with self.db:
            for m in _json(self.cartella, "oggetti.json")["oggetti"]:
                self.db.execute(
                    "INSERT OR IGNORE INTO oggetti (gruppo,categoria,nome,descrizione,url,accessorio) VALUES (?,?,?,?,?,?)",
                    (m["gruppo"], m["categoria"], m["nome"], m["descrizione"], m["url"], m["accessorio"]))
            for c in _json(self.cartella, "clienti.json")["clienti"]:
                self.db.execute("INSERT OR IGNORE INTO clienti VALUES (?,?,?,?,?)",
                                (c["id"], c["ragione_sociale"], c["tipo"], c["citta"], c["paese"]))
                for p in c["contatti"]:
                    self.db.execute("INSERT OR IGNORE INTO contatti VALUES (?,?,?,?,?)",
                                    (p["id"], c["id"], p["nome"], p["ruolo"], f"+39 000 000 {p['id']:04d}"))
            for m in _json(self.cartella, "messaggi.json")["messaggi"]:
                self._metti_in_coda(m, self.ambiente["canale"])

    def _metti_in_coda(self, m, canale):
        self.db.execute("""INSERT OR IGNORE INTO messaggi (id,contatto_id,testo,ricevuto_il,origine,stato,canale)
                           VALUES (?,?,?,?,'archivio','in_coda',?)""", (m["id"], m["contatto_id"], m["testo"], m["ricevuto_il"], canale))

    # --- connettori ------------------------------------------------------

    def accesi(self):
        return [x for x in self.impostazione("connettori").split(",") if x]

    def stato_connettori(self):
        accesi, quanti = self.accesi(), {}
        for m in self.esempi["messaggi"]:
            quanti[m["canale"]] = quanti.get(m["canale"], 0) + 1
        for s in self.esempi["schede"]:
            quanti[s["connettore"]] = quanti.get(s["connettore"], 0) + 1
        return [{**c, "acceso": c["id"] in accesi, "di_base": c["nome"] == self.ambiente["canale"],
                 "esempi": quanti.get(c["id"], 0)} for c in self.connettori]

    def schede_gestionali(self):
        """Le schede simulate dei gestionali accesi (trattative, macchine vendute, giacenze)."""
        accesi, ids = self.accesi(), {r["nome"]: r["id"] for r in self._righe("SELECT id, nome FROM oggetti")}
        return [{**s, "oggetto_id": ids.get(s["oggetto"])} for s in self.esempi["schede"] if s["connettore"] in accesi]

    def collega(self, connettore, acceso):
        """Accende o spegne un connettore dimostrativo. Acceso, porta i suoi dati simulati; spento, li toglie."""
        c = next((c for c in self.stato_connettori() if c["id"] == connettore), None)
        if not c or c["di_base"] or not c["esempi"]:
            raise ValueError(connettore)
        nuovi = [m for m in self.esempi["messaggi"] if m["canale"] == connettore]
        with self.db:
            if acceso:
                for m in nuovi:
                    self._metti_in_coda(m, c["nome"])
                for m in sorted(nuovi, key=lambda m: (m["ricevuto_il"], m["id"])):
                    if not self.db.execute("SELECT 1 FROM catalogazioni WHERE messaggio_id=?", (m["id"],)).fetchone():
                        self._ricevi(m["id"])
            else:
                self.db.executemany("DELETE FROM messaggi WHERE id=? AND origine='archivio'", [(m["id"],) for m in nuovi])
            accesi = [x for x in self.accesi() if x != connettore] + ([connettore] if acceso else [])
            self.db.execute("UPDATE impostazioni SET valore=? WHERE chiave='connettori'", (",".join(accesi),))
        self.versione += 1

    # --- ricezione -------------------------------------------------------

    def _precedente(self, contatto_id, messaggio_id, quando):
        """L'ultimo messaggio dello stesso contatto, sullo stesso canale, che nomina un oggetto."""
        r = self.db.execute(
            """SELECT m.id, m.testo, m.ricevuto_il, c.categoria, c.priorita, c.sintomo FROM messaggi m
               JOIN catalogazioni c ON c.messaggio_id = m.id
               WHERE m.contatto_id = ? AND m.id <> ? AND m.ricevuto_il <= ? AND m.canale = (SELECT canale FROM messaggi WHERE id = ?)
                 AND EXISTS (SELECT 1 FROM messaggio_oggetti x WHERE x.messaggio_id = m.id)
               ORDER BY m.ricevuto_il DESC LIMIT 1""", (contatto_id, messaggio_id, quando, messaggio_id)).fetchone()
        if not r:
            return None
        ore = _ore(r["ricevuto_il"], quando)
        if ore > self.ambiente["giorni_contesto"] * 24:
            return None
        oggetti = [x["oggetto_id"] for x in self._righe(
            "SELECT oggetto_id FROM messaggio_oggetti WHERE messaggio_id = ?", r["id"])]
        return {"oggetti": oggetti, "testo": r["testo"], "sintomo": r["sintomo"],
                "categoria": r["categoria"], "priorita": r["priorita"], "ore": ore}

    def _analizza(self, messaggio_id):
        """Cataloga un messaggio con il motore scelto e salva il risultato."""
        m = self.db.execute("SELECT * FROM messaggi WHERE id = ?", (messaggio_id,)).fetchone()
        prima = self._precedente(m["contatto_id"], m["id"], m["ricevuto_il"])
        motore = self.motore("analisi")
        if motore == "regole":
            c = self.catalogatore.cataloga(m["testo"], prima)
        else:
            c = motori.analizza_con_modello(motore, self.ambiente, self._elenco_oggetti,
                                            self.catalogatore.oggetti, m["testo"], prima)
        self.db.execute(
            "INSERT OR REPLACE INTO catalogazioni VALUES (?,?,?,?,?,?,?,?,0,?)",
            (messaggio_id, c["categoria"], c["priorita"], c["componente"],
             ", ".join(c["matricole"]) or None, c["confidenza"], motore, c["dal_contesto"], c["sintomo"]))
        self._collega(messaggio_id, c["oggetti"])
        self.versione += 1

    def _ricevi(self, messaggio_id):
        self._analizza(messaggio_id)
        self.db.execute("UPDATE messaggi SET stato='ricevuto' WHERE id = ?", (messaggio_id,))

    def rianalizza_dopo(self, messaggio_id):
        """Ricataloga il primo messaggio dopo quello indicato, saltando le correzioni a mano."""
        with self.db:
            r = self.db.execute(
                """SELECT m.id FROM messaggi m JOIN catalogazioni c ON c.messaggio_id = m.id
                   WHERE m.id > ? AND c.corretta_a_mano = 0 ORDER BY m.id LIMIT 1""", (messaggio_id,)).fetchone()
            if not r:
                return None
            self._analizza(r["id"])
            return r["id"]

    def _collega(self, messaggio_id, oggetti):
        self.db.execute("DELETE FROM messaggio_oggetti WHERE messaggio_id = ?", (messaggio_id,))
        self.db.executemany("INSERT INTO messaggio_oggetti VALUES (?,?)",
                            [(messaggio_id, x) for x in dict.fromkeys(oggetti)])

    def ricevi_prossimo(self):
        """Consegna il prossimo messaggio in coda. Ritorna il suo id, o None a coda vuota."""
        with self.db:
            r = self.db.execute(
                "SELECT id FROM messaggi WHERE stato='in_coda' ORDER BY ricevuto_il, id LIMIT 1").fetchone()
            if not r:
                return None
            self._ricevi(r["id"])
            return r["id"]

    def ricevi_tutti(self):
        n = 0
        while self.ricevi_prossimo() is not None:
            n += 1
        return n

    def ricomincia(self):
        """Rimette in coda l'archivio. I messaggi scritti a mano restano."""
        with self.db:
            for tabella in ("messaggio_oggetti", "catalogazioni"):
                self.db.execute(
                    f"DELETE FROM {tabella} WHERE messaggio_id IN (SELECT id FROM messaggi WHERE origine='archivio')")
            self.db.execute("UPDATE messaggi SET stato='in_coda' WHERE origine='archivio'")
        self.versione += 1

    def scrivi(self, contatto_id, testo, canale=None):
        with self.db:
            cur = self.db.execute(
                "INSERT INTO messaggi (contatto_id,testo,ricevuto_il,origine,stato,canale) VALUES (?,?,?,'manuale','in_coda',?)",
                (contatto_id, testo, datetime.now().isoformat(timespec="seconds"), canale or self.ambiente["canale"]))
            self._ricevi(cur.lastrowid)
            return cur.lastrowid

    def correggi(self, messaggio_id, categoria, priorita, oggetti, sintomo=None):
        """sintomo: None lo ricava dal testo, "" vuol dire da precisare."""
        r = self.db.execute("""SELECT m.testo, c.componente FROM messaggi m JOIN catalogazioni c
                               ON c.messaggio_id = m.id WHERE m.id=?""", (messaggio_id,)).fetchone()
        if not r:
            raise KeyError(messaggio_id)
        # Il componente segue la nuova categoria: si toglie se non serve, si cerca nel testo se manca.
        usa = self.ambiente["categorie"][categoria]["usa_componente"]
        componente = (r["componente"] or self.catalogatore.componente(r["testo"], categoria)) if usa else None
        if sintomo is None:
            sintomo = self.catalogatore.sintomo(r["testo"], categoria)
        if not self.ambiente["categorie"][categoria]["problema"]:
            sintomo = None
        # Se la correzione lascia gli stessi oggetti, il messaggio continua ancora il discorso precedente.
        uguali = set(oggetti) == {x["oggetto_id"] for x in self._righe(
            "SELECT oggetto_id FROM messaggio_oggetti WHERE messaggio_id = ?", messaggio_id)}
        with self.db:
            self.db.execute(
                """UPDATE catalogazioni SET categoria=?, priorita=?, componente=?, sintomo=?, corretta_a_mano=1,
                   oggetto_dal_contesto=oggetto_dal_contesto AND ? WHERE messaggio_id=?""",
                (categoria, priorita, componente, sintomo or None, uguali, messaggio_id))
            self._collega(messaggio_id, oggetti)
        self.versione += 1

    # --- lettura ---------------------------------------------------------

    def messaggi(self):
        """Messaggi ricevuti e catalogati. Se chi scrive segnala per altri, segnalatore_id è il suo contatto
        e cliente_id è il cliente citato nel testo, o quello del messaggio che sta continuando."""
        legami = {}
        for r in self._righe("SELECT * FROM messaggio_oggetti ORDER BY rowid"):
            legami.setdefault(r["messaggio_id"], []).append(r["oggetto_id"])
        righe = self._righe(
            """SELECT m.id, m.contatto_id, m.testo, m.ricevuto_il, m.origine, m.canale, c.categoria, c.priorita,
                      c.componente, c.matricole, c.confidenza, c.motore, c.oggetto_dal_contesto, c.corretta_a_mano,
                      c.sintomo, p.cliente_id
               FROM messaggi m JOIN catalogazioni c ON c.messaggio_id = m.id JOIN contatti p ON p.id = m.contatto_id
               WHERE m.stato='ricevuto' ORDER BY m.ricevuto_il, m.id""")
        ultimo = {}
        for r in righe:
            r["oggetti"], r["segnalatore_id"] = legami.get(r["id"], []), None
            if r["contatto_id"] in self.segnalatori:
                r["segnalatore_id"] = r["contatto_id"]
                citato = self.catalogatore.cliente_citato(r["testo"])
                p = ultimo.get((r["contatto_id"], r["canale"]))
                if not citato and p and set(r["oggetti"]) & set(p["oggetti"]) and (
                        r["oggetto_dal_contesto"] or _ore(p["ricevuto_il"], r["ricevuto_il"]) <= ORE_SEGUITO):
                    citato = p["cliente_id"]
                r["cliente_id"] = citato or r["cliente_id"]
                if r["oggetti"]:
                    ultimo[(r["contatto_id"], r["canale"])] = r
        return righe

    def in_coda(self):
        return self.db.execute("SELECT COUNT(*) FROM messaggi WHERE stato='in_coda'").fetchone()[0]

    def anagrafica(self):
        return {
            "oggetti": self._righe("SELECT * FROM oggetti ORDER BY id"),
            "clienti": self._righe("SELECT * FROM clienti ORDER BY id"),
            "contatti": self._righe(
                """SELECT p.id, p.nome, p.ruolo, p.telefono, p.cliente_id, c.ragione_sociale AS cliente,
                          c.tipo, c.citta, c.paese FROM contatti p JOIN clienti c ON c.id = p.cliente_id"""),
        }


def valuta(cartella=AMBIENTI / "imer", canali=False):
    """Confronta la catalogazione automatica con quella scritta a mano nell'archivio, o nei messaggi dei connettori.
    Ritorna {campo: (giusti, totale)} e l'elenco degli errori."""
    a = Archivio(":memory:", cartella)
    a.ricevi_tutti()
    for c in a.stato_connettori() if canali else ():
        if c["gruppo"] == "messaggi" and c["esempi"]:
            a.collega(c["id"], True)
    an = a.anagrafica()
    nomi = {o["id"]: o["nome"] for o in an["oggetti"]}
    clienti = {c["id"]: c["ragione_sociale"] for c in an["clienti"]}
    attesi = {m["id"]: m["atteso"] for m in (a.esempi["messaggi"] if canali else _json(cartella, "messaggi.json")["messaggi"])}
    esito, errori = {}, []
    for m in a.messaggi():
        trovato = {**m, "oggetti": sorted(nomi[x] for x in m["oggetti"]), "cliente": clienti[m["cliente_id"]]}
        for campo, atteso in attesi.get(m["id"], {}).items():
            atteso = sorted(atteso) if campo == "oggetti" else atteso
            giusti, totale = esito.get(campo, (0, 0))
            esito[campo] = (giusti + (trovato[campo] == atteso), totale + 1)
            if trovato[campo] != atteso:
                errori.append((m["id"], campo, atteso, trovato[campo], m["testo"]))
    return esito, errori
