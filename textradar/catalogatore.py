"""Motore di TextRadar: cataloga un testo con le regole dell'ambiente.

Il motore non conosce nessuna azienda. Categorie, parole chiave, componenti e nomi
degli oggetti da riconoscere arrivano da ambienti/<nome>/ambiente.json e oggetti.json.
Le regole sono espressioni regolari sul testo normalizzato (minuscolo, senza accenti).
"""
import re
import unicodedata

PRIORITA = ("alta", "media", "bassa")


def normalizza(testo):
    t = unicodedata.normalize("NFKD", testo.lower().replace("’", "'"))
    return re.sub(r"\s+", " ", "".join(c for c in t if not unicodedata.combining(c)))


def _regex_alias(alias):
    """'koine 4' riconosce anche 'Koine4', 'KOINE-4' e 'koine  4', ma non 'koine 45'."""
    pezzi = re.findall(r"[a-z]+|\d+", normalizza(alias))
    return re.compile(r"(?<![a-z0-9])" + r"[\s\-./']*".join(pezzi) + r"(?![a-z0-9])")


ORE_SEGUITO = 4  # mezza giornata: entro quante ore un messaggio può continuare il precedente


class Catalogatore:
    def __init__(self, ambiente, oggetti, clienti=()):
        """oggetti: elenco di dict con almeno id e nome. clienti: con id e alias, per riconoscere chi è citato."""
        self.categorie = ambiente["categorie"]
        self.prevalente = ambiente.get("categoria_prevalente")
        self.predefinita = ambiente["categoria_predefinita"]
        self.urgenza = re.compile(ambiente["urgenza"])
        self.matricola = re.compile(ambiente["matricola"])
        self.regole = {c: [(r["peso"], re.compile(r["parole"])) for r in v["regole"]]
                       for c, v in self.categorie.items()}
        self.componenti = [(c["nome"], re.compile(c["parole"])) for c in ambiente["componenti"]]
        self.sintomi = [(s["nome"], re.compile(s["parole"])) for s in ambiente.get("sintomi", [])]
        self.categoria_sintomi = ambiente.get("categoria_sintomi")
        self.alias_clienti = [(_regex_alias(a), c["id"]) for c in clienti for a in c.get("alias", [])]

        ambigui, coppie = set(ambiente["nomi_ambigui"]), []
        for o in oggetti:
            nome = normalizza(o["nome"])
            corto = re.sub(r"^serie | neo$", "", nome)
            alias = set(ambiente["alias"].get(o["nome"], []))
            if corto not in ambigui:
                alias |= {nome, corto}
            coppie += [(a, o["id"]) for a in alias]
        # I nomi più lunghi vincono: "koine 4 evo hi-flow" prima di "koine 4".
        coppie.sort(key=lambda c: -len(c[0]))
        self.alias = [(_regex_alias(a), oid) for a, oid in coppie]

    def oggetti(self, testo):
        t, trovati = normalizza(testo), []
        for rx, oid in self.alias:
            for m in rx.finditer(t):
                trovati.append((m.start(), oid))
                t = t[: m.start()] + "#" * (m.end() - m.start()) + t[m.end():]
        return list(dict.fromkeys(oid for _, oid in sorted(trovati)))

    def cliente_citato(self, testo):
        """Il primo cliente nominato nel testo. Serve quando chi scrive segnala per conto di altri."""
        t = normalizza(testo)
        trovati = [(m.start(), cid) for rx, cid in self.alias_clienti if (m := rx.search(t))]
        return min(trovati)[1] if trovati else None

    def sintomo(self, testo, categoria):
        """Il problema segnalato: il primo dell'elenco dell'ambiente che compare nel testo."""
        if not self.categorie[categoria]["problema"]:
            return None
        t = normalizza(testo)
        return next((n for n, rx in self.sintomi if rx.search(t)), None)

    def componente(self, testo, categoria):
        if not self.categorie[categoria]["usa_componente"]:
            return None
        t = normalizza(testo)
        return next((n for n, rx in self.componenti if rx.search(t)), None)

    def cataloga(self, testo, precedente=None):
        """precedente: ultimo messaggio recente dello stesso contatto (categoria, sintomo, oggetti, priorita, ore).
        Serve per i messaggi che continuano un discorso senza ripetere di cosa parlano."""
        t = normalizza(testo)
        punti = {c: sum(p for p, rx in regole if rx.search(t)) for c, regole in self.regole.items()}
        if self.categoria_sintomi and any(rx.search(t) for _, rx in self.sintomi):
            punti[self.categoria_sintomi] = max(punti[self.categoria_sintomi], 3)
        categoria = max(punti, key=punti.get)
        if punti.get(self.prevalente):
            categoria = self.prevalente
        trovata = punti[categoria] > 0
        oggetti = self.oggetti(testo)
        # Un testo che da solo non dice niente, subito dopo un problema, ne continua il racconto.
        continua = bool(not trovata and precedente and precedente["ore"] <= ORE_SEGUITO
                        and self.categorie[precedente["categoria"]]["problema"]
                        and (not oggetti or set(oggetti) & set(precedente["oggetti"])))
        if continua:
            categoria = precedente["categoria"]
        elif not trovata:
            categoria = self.predefinita
        tipo = self.categorie[categoria]
        distacco = punti[categoria] - max((v for c, v in punti.items() if c != categoria), default=0)
        confidenza = round(min(0.95, max(0.4, 0.5 + 0.1 * distacco)), 2) if trovata else 0.3

        dal_contesto = False
        if not oggetti and precedente and (trovata or continua) and tipo["usa_contesto"]:
            oggetti, dal_contesto = list(precedente["oggetti"]), True

        priorita = tipo["priorita"]
        if tipo["urgenza_possibile"]:
            # L'urgenza si eredita solo se si parla ancora della stessa cosa.
            seguito = (precedente and precedente["priorita"] == "alta" and precedente["ore"] <= ORE_SEGUITO
                       and set(oggetti) & set(precedente["oggetti"]))
            if seguito or self.urgenza.search(t):
                priorita = "alta"

        sintomo = self.sintomo(testo, categoria)
        if not sintomo and dal_contesto and tipo["problema"]:
            sintomo = precedente["sintomo"]
        return {
            "categoria": categoria, "priorita": priorita, "componente": self.componente(testo, categoria),
            "sintomo": sintomo,
            "oggetti": oggetti, "dal_contesto": dal_contesto,
            "matricole": sorted(set(self.matricola.findall(testo))), "confidenza": confidenza,
        }
