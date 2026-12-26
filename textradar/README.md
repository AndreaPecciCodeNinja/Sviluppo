# TextRadar

TextRadar riceve messaggi di testo, li cataloga e ne costruisce un second brain aziendale: note collegate, indici di ricerca, embedding e un grafo di clienti, macchine e componenti.

Il primo ambiente è un archivio di prova per Imer International SpA, con 100 messaggi WhatsApp simulati.

**I dati di prova sono inventati.** Clienti, persone, numeri di telefono, matricole e problemi non sono reali. Sono reali solo i nomi delle macchine, letti da imergroup.com il 26 dicembre 2026 (150 voci, 29 categorie). L'app non è collegata a WhatsApp.

## Avvio

Serve Python 3.11 o successivo, senza altri pacchetti.

```
cd textradar
python3 app.py
```

Il browser si apre su http://127.0.0.1:8765. L'app risponde solo al computer su cui gira. Il database (`textradar.db`, SQLite) e le note stanno in `dati_locali/imer/`.

## Cosa contiene

- **Messaggi**: conversazioni, filtri, catalogazione da correggere a mano, messaggi simili. Puoi scrivere un messaggio come se arrivasse da un contatto.
- **Problemi**: problemi ricorrenti (stessa macchina, stesso componente) e conteggi per macchina, cliente e componente.
- **Cerca**: ricerca per parole e per somiglianza, in messaggi e note.
- **Grafo**: collegamenti tra clienti, macchine, componenti e, se vuoi, singoli messaggi.
- **Note**: una nota Markdown per ogni cliente, macchina, componente e problema ricorrente. La cartella si apre anche con Obsidian. La parte sotto `## Appunti` è tua e non viene mai riscritta.
- **Simula ricezione**: fa arrivare i messaggi uno alla volta. Per ripartire usa Impostazioni, Ricomincia la simulazione da zero.

## Analisi in locale o in cloud

Si sceglie in Impostazioni. All'inizio tutto è locale.

| Funzione | Motore | Dove | Cosa serve |
|---|---|---|---|
| Analisi | Regole dell'ambiente | locale | niente |
| Analisi | Modello con Ollama | locale | Ollama acceso e `ollama pull llama3.1` |
| Analisi | Claude | cloud | `pip install anthropic`, poi `ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart` |
| Embedding | Somiglianza di parole | locale | niente |
| Embedding | Modello multilingue | locale | `pip install fastembed` (al primo uso scarica circa 240 MB) |
| Embedding | Voyage AI | cloud | variabile `VOYAGE_API_KEY` |

Con un motore in cloud il testo dei messaggi esce dal computer, e i servizi si pagano a consumo. Con gli embedding in cloud escono anche le note, compresi i tuoi appunti, e le domande che scrivi in Cerca. Per usare altri modelli: `TEXTRADAR_MODELLO_LOCALE`, `TEXTRADAR_MODELLO_CLOUD`.

## Demo web

`python3 web/costruisci.py` crea in `dati_locali/` una pagina sola, che funziona senza server e senza collegamenti. È la demo dell'Hub CodeNinja. Usa la stessa interfaccia, con il motore riscritto in JavaScript (`web/motore.js`) e solo i motori locali di base. Le modifiche restano nel browser di chi la usa.

La fonte dei dati è separata dal motore: `creaMotore(dati, memoria)` riceve l'archivio da fuori. Per passare ai dati veri si cambia quella fonte. Il collegamento e la licenza non esistono ancora.

La pagina contiene tutto l'archivio dell'ambiente: chi può aprirla può leggerlo.

## Precisione

`python3 app.py --valuta` confronta le regole con la catalogazione scritta a mano: categoria 99 su 100, priorità 98, macchine 99. Messaggi e regole hanno però lo stesso autore, quindi il risultato su messaggi veri sarà più basso. Per misurarlo serve un campione di messaggi reali catalogati da voi.

## Aggiungere un ambiente

Crea `ambienti/<nome>/` con quattro file, prendendo `ambienti/imer/` come modello, e avvia con `--ambiente <nome>`:

- `ambiente.json`: categorie, parole chiave, componenti, come si chiama l'oggetto (macchina, stanza, contratto)
- `oggetti.json`: l'elenco da riconoscere nei testi
- `clienti.json`: clienti e contatti
- `messaggi.json`: i messaggi da far arrivare

Il codice non va modificato.

## Prove

```
python3 -m unittest discover test
```

Con Node installato, le prove confrontano anche il motore web con quello Python. Ollama, Claude e Voyage sono provati contro un server finto, non contro i servizi veri.
