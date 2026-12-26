"""Second brain: note collegate, indice testuale, embedding, ricerca e grafo.

Le note sono file Markdown con collegamenti [[...]], apribili anche con Obsidian.
La parte automatica si riscrive a ogni aggiornamento. Tutto ciò che sta sotto
"## Appunti" è dell'utente e non viene mai toccato.
"""
import hashlib
import re
import time
from array import array
from collections import Counter, defaultdict

import motori

SEGNO = "<!-- textradar -->"
TITOLO_APPUNTI = "## Appunti"
CARTELLE = {"oggetto": None, "cliente": "Clienti", "componente": "Componenti",
            "sintomo": "Problemi segnalati", "problema": "Problemi ricorrenti", "canale": "Canali", "messaggio": "Messaggi", "indice": ""}
SOGLIA_PROBLEMA = 2
ATTESA_EMBEDDING = 30  # secondi prima di riprovare un motore di embedding che non risponde


def _nome_file(titolo):
    return re.sub(r"\s+", " ", re.sub(r'[\\/:*?"<>|#^\[\]]', "-", titolo)).strip()[:100]


def _in_linea(testo):
    """Un messaggio ricevuto non deve creare titoli o collegamenti nelle note."""
    return re.sub(r"\s+", " ", testo).replace("[[", "[ [").strip()


def _radice(parola):
    """Toglie la vocale finale, così "batteria" trova anche "batterie"."""
    return parola[:-1] if len(parola) > 4 and parola[-1].lower() in "aeio" else parola


def _giorno(iso):
    return f"{iso[8:10]}/{iso[5:7]}/{iso[:4]}"


class Cervello:
    def __init__(self, archivio, cartella, cartella_modelli=None):
        self.a = archivio
        self.cartella = cartella
        self.cartella_modelli = cartella_modelli or cartella.parent / "modelli"
        self._fatta = None
        self.avviso = None
        self._riprova = 0

    # --- costruzione -----------------------------------------------------

    def aggiorna(self, forza=False):
        """Rifà note, indice ed embedding se i dati sono cambiati.
        Se mancano solo gli embedding, li riprova dopo una breve attesa."""
        if self._fatta != self.a.versione or forza:
            note, messaggi = self._scrivi_note()
            self._indicizza(note, messaggi)
            self._fatta = self.a.versione
        elif not self.avviso or time.monotonic() < self._riprova:
            return
        try:
            self._incorpora()
            self.avviso = None
        except motori.ErroreMotore as e:
            self.vettori = {}  # non più allineati ai dati
            self._senza_embedding(e)

    def _senza_embedding(self, errore):
        """Note e ricerca per parole funzionano comunque."""
        self.avviso = str(errore)
        self._riprova = time.monotonic() + ATTESA_EMBEDDING

    def _dati(self):
        an = self.a.anagrafica()
        self.contatti = {c["id"]: c for c in an["contatti"]}
        self.oggetti = {o["id"]: o for o in an["oggetti"]}
        self.clienti = {c["id"]: c for c in an["clienti"]}
        self.categorie = self.a.ambiente["categorie"]
        messaggi = self.a.messaggi()
        for m in messaggi:
            m["cliente"] = self.clienti[m["cliente_id"]]["ragione_sociale"] or "Numero sconosciuto"
            m["segnalatore"] = self.contatti[m["segnalatore_id"]]["nome"] if m["segnalatore_id"] else None
            m["tipi"] = list(dict.fromkeys(self.oggetti[o]["categoria"] for o in m["oggetti"]))
            m["problema"] = self.categorie[m["categoria"]]["problema"]
            m["file"] = f"{m['ricevuto_il'][:10]} n{m['id']} {_nome_file(m['cliente'])}"
        return messaggi

    def _scrivi_note(self):
        messaggi = self._dati()
        voci = motori.nomi(self.a.ambiente)
        plurale = self.a.ambiente["oggetto"]["plurale"].capitalize()
        tipi, segnalatori = voci["tipo"]["plurale"].capitalize(), voci["segnalatore"]["plurale"].capitalize()
        cartelle = dict(CARTELLE, oggetto=plurale, tipo=tipi, segnalatore=segnalatori)
        per_oggetto, per_cliente, per_comp, coppie, per_segn, per_tipo, per_sint, per_canale = (defaultdict(list) for _ in range(8))
        for m in messaggi:
            per_cliente[m["cliente_id"]].append(m)
            per_canale[m["canale"]].append(m)
            if m["segnalatore_id"]:
                per_segn[m["segnalatore_id"]].append(m)
            for t in m["tipi"]:
                per_tipo[t].append(m)
            if m["problema"] and m["sintomo"]:
                per_sint[m["sintomo"]].append(m)
            for o in m["oggetti"]:
                per_oggetto[o].append(m)
                if m["problema"] and m["componente"]:
                    coppie[(o, m["componente"])].append(m)
            if m["problema"] and m["componente"]:
                per_comp[m["componente"]].append(m)
        self.piu_canali = len(per_canale) > 1  # con un canale solo, dirlo non aggiunge niente
        ricorrenti = {k: v for k, v in coppie.items() if len(v) >= SOGLIA_PROBLEMA}

        nome = lambda o: self.oggetti[o]["nome"]
        link = lambda t: f"[[{_nome_file(t)}]]"
        titolo_problema = lambda k: f"{nome(k[0])} - {k[1]}"

        def elenco(ms):
            return "\n".join(
                f"- {_giorno(m['ricevuto_il'])}, {link(m['cliente'])}{', segnalato da ' + link(m['segnalatore']) if m['segnalatore'] else ''}, {self.categorie[m['categoria']]['nome'].lower()}"
                f"{', ' + link(m['sintomo']) if m['problema'] and m['sintomo'] else ''}{', priorità alta' if m['priorita'] == 'alta' else ''}: {_in_linea(m['testo'])} ([[{m['file']}|messaggio {m['id']}]])"
                for m in sorted(ms, key=lambda m: m["ricevuto_il"], reverse=True))

        def conta(valori):
            return ", ".join(f"{link(v)} ({n})" for v, n in Counter(valori).most_common()) or "nessuno"

        def riga_numeri(ms):
            p = [m for m in ms if m["problema"]]
            return (f"Messaggi: {len(ms)}. Problemi segnalati: {len(p)}, "
                    f"di cui {sum(m['priorita'] == 'alta' for m in p)} con priorità alta.")

        macchine = lambda ms: conta(nome(o) for m in ms for o in m["oggetti"])
        clienti = lambda ms: conta(m["cliente"] for m in ms)
        tipi_di = lambda ms: conta(t for m in ms for t in m["tipi"])
        sintomi = lambda ms: conta(m["sintomo"] for m in ms if m["problema"] and m["sintomo"])
        chi = lambda ms: (f"\n{segnalatori}: {conta(m['segnalatore'] for m in ms if m['segnalatore'])}"
                          if any(m["segnalatore"] for m in ms) else "")
        note = []

        def nota(tipo, rif, titolo, corpo):
            note.append({"id": f"{tipo}:{rif}", "tipo": tipo, "titolo": titolo,
                         "file": "/".join(x for x in (cartelle[tipo], _nome_file(titolo) + ".md") if x),
                         "corpo": corpo.strip()})

        for o, ms in per_oggetto.items():
            x = self.oggetti[o]
            problemi = [titolo_problema(k) for k in ricorrenti if k[0] == o]
            nota("oggetto", o, x["nome"], f"""
{x['descrizione'] or ''}

{x['gruppo']}, {link(x['categoria'])}.{' [Scheda sul sito](' + x['url'] + ')' if x['url'] else ''}

{riga_numeri(ms)}

Clienti: {clienti(ms)}{chi(ms)}
Problemi segnalati: {sintomi(ms)}
Componenti: {conta(m['componente'] for m in ms if m['problema'] and m['componente'])}
Problemi ricorrenti: {', '.join(map(link, problemi)) or 'nessuno'}

## Messaggi

{elenco(ms)}""")
        for cid, ms in per_cliente.items():
            c = self.clienti[cid]
            persone = ", ".join(p["nome"] + (f" ({p['ruolo']})" if p["ruolo"] else "") for p in self.contatti.values()
                                if p["cliente_id"] == cid and p["nome"])
            nota("cliente", cid, ms[0]["cliente"], f"""
{'. '.join(filter(None, [', '.join(filter(None, [c['tipo'], c['citta']])), persone and 'Contatti: ' + persone]))}

{riga_numeri(ms)}

{plurale}: {macchine(ms)}
Problemi segnalati: {sintomi(ms)}{chi(ms)}

## Messaggi

{elenco(ms)}""")
        for s, ms in per_segn.items():
            p = self.contatti[s]
            nota("segnalatore", s, p["nome"], f"""
{', '.join(filter(None, [p['ruolo'], p['cliente']]))}

{riga_numeri(ms)}

Clienti: {clienti(ms)}
{tipi}: {tipi_di(ms)}
{plurale}: {macchine(ms)}
Problemi segnalati: {sintomi(ms)}

## Messaggi

{elenco(ms)}""")
        for t, ms in per_tipo.items():
            nota("tipo", t, t, f"""
{riga_numeri(ms)}

{plurale}: {conta(nome(o) for m in ms for o in m['oggetti'] if self.oggetti[o]['categoria'] == t)}
Problemi segnalati: {sintomi(ms)}
Clienti: {clienti(ms)}{chi(ms)}

## Messaggi

{elenco(ms)}""")
        for s, ms in per_sint.items():
            nota("sintomo", s, s, f"""
{riga_numeri(ms)}

{tipi}: {tipi_di(ms)}
{plurale}: {macchine(ms)}
Clienti: {clienti(ms)}{chi(ms)}

## Messaggi

{elenco(ms)}""")
        for comp, ms in per_comp.items():
            nota("componente", comp, comp, f"""
{riga_numeri(ms)}

{plurale}: {macchine(ms)}
Clienti: {clienti(ms)}

## Messaggi

{elenco(ms)}""")
        for k, ms in ricorrenti.items():
            n_clienti = len({m['cliente_id'] for m in ms})
            matricole = sorted({x for m in ms if m["matricole"] for x in m["matricole"].split(", ")})
            nota("problema", f"{k[0]}|{k[1]}", titolo_problema(k), f"""
{link(nome(k[0]))} ha {len(ms)} segnalazioni su {link(k[1])}, da {n_clienti} {'cliente' if n_clienti == 1 else 'clienti'}, tra il {_giorno(min(m['ricevuto_il'] for m in ms))} e il {_giorno(max(m['ricevuto_il'] for m in ms))}.

Clienti: {clienti(ms)}
{'Matricole: ' + ', '.join(matricole) if matricole else ''}

## Messaggi

{elenco(ms)}""")

        for c, ms in per_canale.items() if self.piu_canali else ():
            nota("canale", c, c, f"""
{riga_numeri(ms)}

Clienti: {clienti(ms)}{chi(ms)}
{plurale}: {macchine(ms)}
Problemi segnalati: {sintomi(ms)}

## Messaggi

{elenco(ms)}""")

        def sezione(tipo, titolo):
            voci = sorted((n for n in note if n["tipo"] == tipo), key=lambda n: n["titolo"].lower())
            return f"## {titolo}\n\n" + ("\n".join(f"- {link(n['titolo'])}" for n in voci) or "Nessuna nota.")
        nota("indice", "indice", "Indice", f"""
Second brain di {self.a.ambiente['nome']}, costruito da {len(messaggi)} messaggi {self.a.ambiente['canale'] if not self.piu_canali else 'ricevuti da ' + str(len(per_canale)) + ' canali'}.

{sezione('problema', 'Problemi ricorrenti')}

{sezione('sintomo', 'Problemi segnalati')}

{sezione('segnalatore', segnalatori) if per_segn else ''}

{sezione('cliente', 'Clienti')}

{sezione('canale', 'Canali') if self.piu_canali else ''}

{sezione('tipo', tipi)}

{sezione('oggetto', plurale)}

{sezione('componente', 'Componenti')}""")

        attesi = set()
        for n in note:
            n["appunti"] = self._leggi_appunti(self.cartella / n["file"])
            attesi.add(n["file"])
            self._scrivi_file(n["file"], f"{SEGNO}\n# {n['titolo']}\n\n{n['corpo']}\n\n{TITOLO_APPUNTI}\n\n{n['appunti']}\n")
        for m in messaggi:
            f = f"{cartelle['messaggio']}/{m['file']}.md"
            attesi.add(f)
            legami = [link(x) for x in (m["segnalatore"], m["cliente"], *m["tipi"], *map(nome, m["oggetti"]),
                                        m["problema"] and m["sintomo"], self.piu_canali and m["canale"]) if x]
            if m["problema"] and m["componente"]:
                legami.append(link(m["componente"]))
            vecchie = self._note_vecchie(cartelle["messaggio"], m, f)
            appunti = "\n\n".join(dict.fromkeys(filter(None, map(self._leggi_appunti, [self.cartella / f, *vecchie]))))
            self._scrivi_file(f, f"{SEGNO}\n> {_in_linea(m['testo'])}\n\n{self.categorie[m['categoria']]['nome']}, "
                                 f"priorità {m['priorita']}. {' '.join(legami)}\n\n{TITOLO_APPUNTI}\n\n{appunti}\n")
            for p in vecchie:  # solo dopo aver scritto quella nuova, che ne riprende gli appunti
                p.unlink()
        self._togli_vecchie(attesi)
        with self.a.db as db:
            db.execute("DELETE FROM note")
            db.executemany("INSERT INTO note VALUES (:id,:tipo,:titolo,:file,:corpo,:appunti)", note)
        self.messaggi = messaggi
        return note, messaggi

    def _note_vecchie(self, cartella, m, attuale):
        """Il nome del file contiene il cliente: se il cliente cambia, le note con il nome di prima restano indietro."""
        # Su macOS e Windows lo stesso file può comparire con maiuscole o accenti scritti in altro modo.
        nuova = self.cartella / attuale
        return [p for p in sorted((self.cartella / cartella).glob(f"{m['ricevuto_il'][:10]} n{m['id']} *.md"))
                if not (nuova.exists() and p.samefile(nuova)) and p.read_text(encoding="utf-8").startswith(SEGNO)]

    def _leggi_appunti(self, percorso):
        if not percorso.exists():
            return ""
        return percorso.read_text(encoding="utf-8").partition(f"\n{TITOLO_APPUNTI}\n")[2].strip()

    def _scrivi_file(self, relativo, testo):
        p = self.cartella / relativo
        p.parent.mkdir(parents=True, exist_ok=True)
        if not p.exists() or p.read_text(encoding="utf-8") != testo:
            p.write_text(testo, encoding="utf-8")

    def _togli_vecchie(self, attesi):
        """Toglie solo le note generate qui, non più attuali e senza appunti dell'utente."""
        # Si confrontano i file, non i nomi: su macOS e Windows lo stesso file può avere maiuscole o accenti scritti diversamente.
        chi = lambda p: (p.stat().st_dev, p.stat().st_ino)
        attuali = {chi(p) for p in (self.cartella / f for f in attesi) if p.exists()}
        for p in self.cartella.rglob("*.md"):
            if chi(p) in attuali:
                continue
            if p.read_text(encoding="utf-8").startswith(SEGNO) and not self._leggi_appunti(p):
                p.unlink()

    def salva_appunti(self, nota_id, testo):
        r = self.a.db.execute("SELECT * FROM note WHERE id=?", (nota_id,)).fetchone()
        if not r:
            raise KeyError(nota_id)
        self._scrivi_file(r["file"], f"{SEGNO}\n# {r['titolo']}\n\n{r['corpo']}\n\n{TITOLO_APPUNTI}\n\n{testo.strip()}\n")
        self.aggiorna(forza=True)

    # --- indici ----------------------------------------------------------

    def _indicizza(self, note, messaggi):
        righe = [("nota", n["id"], n["titolo"], f"{n['corpo'].split('## Messaggi')[0]}\n{n['appunti']}")
                 for n in note if n["tipo"] != "indice"]
        righe += [("messaggio", str(m["id"]),
                   " ".join([m["cliente"], *([m["segnalatore"]] if m["segnalatore"] else []),
                             *(self.oggetti[o]["nome"] for o in m["oggetti"]), *m["tipi"]]), m["testo"])
                  for m in messaggi]
        with self.a.db as db:
            db.execute("DELETE FROM indice_testo")
            db.executemany("INSERT INTO indice_testo VALUES (?,?,?,?)", righe)

    def _incorpora(self):
        """Calcola solo gli embedding nuovi o cambiati."""
        motore, db = self.a.impostazione("embedding"), self.a.db
        pronti = {(r["tipo"], r["rif"]): r["impronta"] for r in
                  db.execute("SELECT tipo, rif, impronta FROM embedding WHERE motore=?", (motore,))}
        nuovi, presenti = [], set()
        for r in db.execute("SELECT * FROM indice_testo").fetchall():
            testo = r["titolo"] + "\n" + r["testo"].replace("[[", "").replace("]]", "")
            impronta = hashlib.sha256(testo.encode()).hexdigest()
            presenti.add((r["tipo"], r["rif"]))
            if pronti.get((r["tipo"], r["rif"])) != impronta:
                nuovi.append((r["tipo"], r["rif"], impronta, testo))
        vettori = motori.incorpora(motore, [n[3] for n in nuovi], self.cartella_modelli) if nuovi else []
        with db:
            db.executemany("INSERT OR REPLACE INTO embedding VALUES (?,?,?,?,?)",
                           [(t, rif, motore, imp, array("f", v).tobytes()) for (t, rif, imp, _), v in zip(nuovi, vettori)])
            db.executemany("DELETE FROM embedding WHERE tipo=? AND rif=? AND motore=?",
                           [(*k, motore) for k in pronti if k not in presenti])
        self.vettori = {(r["tipo"], r["rif"]): array("f", r["vettore"]) for r in
                        db.execute("SELECT * FROM embedding WHERE motore=?", (motore,))}

    @staticmethod
    def _vicini(vettore, vettori, quanti):
        punti = [(sum(a * b for a, b in zip(vettore, v)), k) for k, v in vettori.items() if len(v) == len(vettore)]
        return sorted(punti, reverse=True)[:quanti]

    # --- lettura ---------------------------------------------------------

    def cerca(self, domanda, quanti=12):
        """Unisce la classifica per parole e quella per significato (reciprocal rank fusion)."""
        self.aggiorna()
        parole = re.findall(r"\w+", domanda)
        if not parole:
            return []
        utili = [p for p in parole if p.lower() not in motori.VUOTE | {"problem", "problema", "problemi"}] or parole
        punti, motivi = Counter(), defaultdict(set)
        fts = " OR ".join(f'"{_radice(p)}"*' for p in utili)
        for i, r in enumerate(self.a.db.execute(
                "SELECT tipo, rif FROM indice_testo WHERE indice_testo MATCH ? ORDER BY rank LIMIT 40", (fts,))):
            punti[(r["tipo"], r["rif"])] += 1 / (60 + i)
            motivi[(r["tipo"], r["rif"])].add("parole")
        if not self.avviso:
            try:
                v = motori.incorpora(self.a.impostazione("embedding"), [domanda], self.cartella_modelli, "query")[0]
                vicini = self._vicini(v, self.vettori, 40)
            except motori.ErroreMotore as e:
                self._senza_embedding(e)
                vicini = []
            for i, (somiglianza, k) in enumerate(vicini):
                if somiglianza > 0.15:
                    punti[k] += 1 / (60 + i)
                    motivi[k].add("somiglianza")
        titoli = {r["id"]: r["titolo"] for r in self.a.db.execute("SELECT id, titolo FROM note")}
        return [{"tipo": t, "rif": rif, "titolo": titoli.get(rif), "motivi": sorted(motivi[(t, rif)])}
                for (t, rif), _ in punti.most_common(quanti)]

    def simili(self, messaggio_id, quanti=4):
        self.aggiorna()
        mio = self.vettori.get(("messaggio", str(messaggio_id)))
        if mio is None:
            return []
        soglia = motori.SOGLIA_SIMILI[self.a.impostazione("embedding")]
        altri = {k: v for k, v in self.vettori.items() if k[0] == "messaggio" and k[1] != str(messaggio_id)}
        return [{"id": int(k[1]), "somiglianza": round(s, 2)} for s, k in self._vicini(mio, altri, quanti) if s >= soglia]

    def note(self):
        self.aggiorna()
        return [dict(r) for r in self.a.db.execute("SELECT * FROM note ORDER BY titolo COLLATE NOCASE")]

    def grafo(self):
        """Nodi e legami. Il peso di un legame è il numero di messaggi che lo sostengono."""
        self.aggiorna()
        nodi, legami = {}, defaultdict(set)

        def nodo(tipo, rif, nome, m):
            n = nodi.setdefault(f"{tipo}:{rif}", {"id": f"{tipo}:{rif}", "tipo": tipo, "nome": nome,
                                                  "messaggi": 0, "problemi": 0})
            n["messaggi"] += 1
            n["problemi"] += m["problema"]
            return n["id"]
        for m in self.messaggi:
            c = nodo("cliente", m["cliente_id"], m["cliente"], m)
            capi = [c]
            if m["segnalatore_id"]:
                s = nodo("segnalatore", m["segnalatore_id"], m["segnalatore"], m)
                capi.append(s)
                legami[(s, c)].add(m["id"])
            if self.piu_canali:
                k = nodo("canale", m["canale"], m["canale"], m)
                capi.append(k)
                legami[(k, c)].add(m["id"])
            tipi = {t: nodo("tipo", t, t, m) for t in m["tipi"]}
            capi += tipi.values()
            problemi = [nodo(t, m[t], m[t], m) for t in ("sintomo", "componente") if m["problema"] and m[t]]
            for o in m["oggetti"]:
                x = nodo("oggetto", o, self.oggetti[o]["nome"], m)
                capi.append(x)
                legami[(c, x)].add(m["id"])
                legami[(x, tipi[self.oggetti[o]["categoria"]])].add(m["id"])
                for p in problemi:
                    legami[(x, p)].add(m["id"])
            capi += problemi
            if not m["oggetti"]:
                for p in problemi:
                    legami[(c, p)].add(m["id"])
            mid = nodo("messaggio", m["id"], f"Messaggio {m['id']}", m)
            for x in capi:
                legami[(x, mid)].add(m["id"])
        return {"nodi": list(nodi.values()),
                "legami": [{"da": a, "a": b, "peso": len(ids), "messaggi": sorted(ids)} for (a, b), ids in legami.items()]}
