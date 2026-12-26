# TextRadar

TextRadar riceve messaggi di testo, li cataloga e ne costruisce un second brain aziendale: note collegate, indici di ricerca, embedding e un grafo di agenti commerciali, clienti, macchine e problemi segnalati.

Il primo ambiente è un archivio di prova per Imer International SpA, con 200 messaggi WhatsApp simulati: 100 di clienti e 100 segnalazioni di malfunzionamenti inviate da 7 agenti commerciali.

**I dati di prova sono inventati.** Clienti, persone, numeri di telefono, matricole e problemi non sono reali. Sono reali solo i nomi delle macchine, letti da imergroup.com il 26 dicembre 2026 (150 voci, 29 categorie). L'app non è collegata a WhatsApp né ad altri servizi.

## Avvio

Serve Python 3.11 o successivo, senza altri pacchetti.

```
cd textradar
python3 app.py
```

Il browser si apre su http://127.0.0.1:8765. L'app risponde solo al computer su cui gira. Il database (`textradar.db`, SQLite) e le note stanno in `dati_locali/imer/`.

## Cosa contiene

- **Messaggi**: conversazioni, filtri, catalogazione da correggere a mano, messaggi simili. Puoi scrivere un messaggio come se arrivasse da un contatto.
- **Chat**: domande in italiano sul second brain, con risposte che citano i messaggi. Vedi sotto.
- **Dashboard**: panoramica, macchine, agenti commerciali, clienti e urgenze, con filtri per periodo, tipo di macchina, agente e cliente. Premendo una barra o una cella si aprono i messaggi che ci sono dietro.
- **Problemi**: segnalazioni degli agenti commerciali (agente, cliente, tipo di macchina, macchina, problema segnalato), problemi ricorrenti (stessa macchina, stesso componente) e conteggi.
- **Cerca**: ricerca per parole e per somiglianza, in messaggi e note.
- **Grafo**: collegamenti tra agenti commerciali, clienti, tipi di macchina e problemi segnalati. Con le caselle aggiungi macchine, componenti e singoli messaggi. Se scegli un nodo si accende tutto quello che compare nei suoi messaggi.
- **Note**: una nota Markdown per ogni agente, cliente, tipo di macchina, macchina, problema segnalato, componente e problema ricorrente. La cartella si apre anche con Obsidian. La parte sotto `## Appunti` è tua e non viene mai riscritta.
- **Connettori**: 11 canali di messaggi e 3 gestionali, tutti dimostrativi. Vedi sotto.
- **Agenti dedicati**: sette agenti che lavorano sull'archivio di prova. Vedi sotto.
- **Simula ricezione**: fa arrivare i messaggi uno alla volta. Per ripartire usa Impostazioni, Ricomincia la simulazione da zero.

## Analisi in locale o in cloud

Si sceglie in Impostazioni. All'inizio tutto è locale.

| Funzione | Motore | Dove | Cosa serve |
|---|---|---|---|
| Analisi | Regole dell'ambiente | locale | niente |
| Analisi | Modello con Ollama | locale | Ollama acceso e `ollama pull llama3.1` |
| Analisi | Modello con vLLM | locale | un server vLLM acceso |
| Analisi | Claude | cloud | `pip install anthropic`, poi `ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart` |
| Analisi | ChatGPT | cloud | variabile `OPENAI_API_KEY` |
| Chat | Analista interno | locale | niente |
| Chat | Modello con Ollama | locale | come sopra, con un modello che sappia usare strumenti |
| Chat | Modello con vLLM | locale | vLLM avviato con `--enable-auto-tool-choice` e `--tool-call-parser` |
| Chat | Claude, ChatGPT | cloud | come sopra |
| Embedding | Somiglianza di parole | locale | niente |
| Embedding | Modello multilingue | locale | `pip install fastembed` (al primo uso scarica circa 240 MB) |
| Embedding | Voyage AI | cloud | variabile `VOYAGE_API_KEY` |

I servizi in cloud si possono scegliere solo dopo averli permessi in Impostazioni. Con la **scelta automatica** il modello dipende da quanti messaggi arrivano al mese: fino alla soglia (1.000 all'inizio) lavora Ollama o vLLM, oltre lavora Claude, ChatGPT o vLLM. Se il cloud non è permesso, resta locale anche oltre la soglia. Si contano i messaggi degli ultimi 30 giorni in archivio.

Con un motore in cloud il testo dei messaggi esce dal computer, e i servizi si pagano a consumo. Con gli embedding in cloud escono anche le note, compresi i tuoi appunti, e le domande che scrivi in Cerca. Per usare altri modelli: `TEXTRADAR_MODELLO_LOCALE`, `TEXTRADAR_MODELLO_VLLM`, `TEXTRADAR_MODELLO_CLOUD`, `TEXTRADAR_MODELLO_OPENAI`. L'indirizzo di vLLM si cambia con `TEXTRADAR_URL_VLLM`.

## Connettori

Nessuno è collegato a un servizio vero. Accendendone uno, i suoi dati inventati entrano nell'archivio; spegnendolo, escono. `connettori.json` dice per ciascuno che cosa legge, che cosa serve per collegarlo e quali limiti ha, con la fonte.

- Canali: WhatsApp, posta elettronica, Messenger, Facebook, Instagram, LinkedIn, X, Telegram, sito web, Microsoft Teams, messaggistica aziendale.
- Gestionali: CRM generico, SAP, Business Central. Portano schede: trattative, macchine vendute, garanzie, giacenze.

## Agenti dedicati

Usano regole spiegate nella pagina, senza AI, e non inviano niente a nessuno. Per ognuno la pagina elenca i dati che servirebbero nella versione reale.

- **Sito web**: accoglie chi scrive, fa poche domande e mette la richiesta in archivio.
- **Assistenza**: informazioni che mancano, casi simili, garanzia, ricambi, bozza di risposta.
- **Messaggistica aziendale**: smista i messaggi ai reparti (`agenti.reparti` in `ambiente.json`) e prepara un riepilogo per ciascuno.
- **Manutenzione predittiva**: ordina le macchine da controllare. Si basa sulle segnalazioni, non sui sensori: non prevede la data di un guasto.
- **Supporto agenti commerciali**: prepara le visite.
- **Raccomandazioni B2C**: alternative e accessori accanto a un prodotto. Senza storico degli acquisti si basa sul catalogo e sui messaggi.
- **Anomaly detection**: avvisa quando una voce riceve molte più segnalazioni del solito. Con meno di due settimane di storico non dà avvisi.

## Utenti in sola lettura

`python3 app.py --sola-lettura` avvia l'app con le sole pagine Dashboard e Problemi e l'esportazione. Il server rifiuta tutto il resto, comprese chat e note. Accessi con nome e password non esistono ancora.

## Indicatori per un cruscotto esterno

`python3 app.py --riepilogo FILE` scrive in JSON i totali: messaggi, problemi, priorità alta, problemi ricorrenti, ultimi 7 giorni, macchine più segnalate. Non contiene nomi di clienti né testi, e dice che sono dati di prova. Con l'app accesa gli stessi dati sono in `/api/riepilogo`.

## Chat

L'analista interno riconosce il tipo di domanda e calcola la risposta sui dati catalogati: conteggi, classifiche, incroci, confronti, andamenti, problemi ricorrenti, urgenze, riassunti. Sotto ogni risposta scrive che cosa ha capito e quali parole ha ignorato. Accetta domande che seguono la precedente, come «e per cliente?». Non ragiona e non conosce altro: se non capisce, cerca nel second brain.

Un modello linguistico capisce domande più libere. Non riceve l'archivio intero: chiede i dati con sei strumenti di sola lettura (`static/agente.js`) e vede i messaggi che questi restituiscono. Può sbagliare, quindi i messaggi citati si aprono con un clic. Nella demo web aperta dentro Claude si può scegliere Claude, con l'account di chi guarda.

Su 60 domande scritte prima di provarle, l'analista interno ha risposto bene a circa 7 su 10 al primo tentativo. Quasi tutti gli errori trovati sono stati corretti, ma su domande nuove aspettatevi un risultato simile. Con un modello vero, gemma4 su Ollama, 13-14 risposte su 15 hanno passato la prova di `web/prova_modello.js`; llama3.1 e qwen2.5:7b si erano fermati a 3 su 8. Il modello può comunque sbagliare un conteggio: i numeri importanti vanno controllati.

## Demo web

`python3 web/costruisci.py` crea in `dati_locali/` una pagina sola, che funziona senza server e senza collegamenti. È la demo dell'Hub CodeNinja. Usa la stessa interfaccia, con il motore riscritto in JavaScript (`web/motore.js`) e solo i motori locali di base. Le modifiche restano nel browser di chi la usa.

Nell'Hub della suite chi usa la chat sceglie tra l'analista interno, Ollama acceso sul computer dell'Hub, Claude e ChatGPT. C'è anche la scelta automatica in base al numero di messaggi. Un modello che manca si vede come «spento» o «da configurare». La pagina, se è servita da `/textradar/`, chiede a `/api/textradar/agente` quali modelli ci sono: GET risponde `{motori}`, POST fa un turno come `/api/agente` dell'app locale, con in più il campo `motore`. Le chiavi di Claude e ChatGPT stanno solo sul server dell'Hub: senza chiave quei modelli non partono. Con Claude o ChatGPT le domande e i messaggi letti escono dall'azienda. La rotta sta nel server dell'Hub, fuori da questo repository, e risponde solo a chi ha fatto l'accesso. Altrove la chat resta com'è.

`node web/prova_modello.js qwen2.5:7b` fa a un modello vero di Ollama quindici domande con risposta attesa e misura i tempi.

La fonte dei dati è separata dal motore: `creaMotore(dati, memoria)` riceve l'archivio da fuori. Per passare ai dati veri si cambia quella fonte. Il collegamento e la licenza non esistono ancora.

La pagina contiene tutto l'archivio dell'ambiente: chi può aprirla può leggerlo.

## Precisione

`python3 app.py --valuta` confronta le regole con la catalogazione scritta a mano: categoria 199 su 200, priorità 198, macchine 199, cliente citato dagli agenti 100 su 100.

Sono numeri ottimistici, perché le regole sono state scritte guardando questi stessi messaggi. Quando i 100 messaggi degli agenti erano nuovi per le regole, la categoria giusta era circa 30 su 100, la priorità circa 25 e la macchina circa 95. Su messaggi veri aspettatevi un risultato simile a questo secondo, finché le regole non vengono adattate. Il problema segnalato non ha una risposta scritta a mano con cui confrontarlo. Per una misura vera serve un campione di messaggi reali catalogati da voi.

## Aggiungere un ambiente

Crea `ambienti/<nome>/` con quattro file (più `connettori.json`, facoltativo, con i dati di prova dei connettori), prendendo `ambienti/imer/` come modello, e avvia con `--ambiente <nome>`:

- `ambiente.json`: categorie, parole chiave, componenti, come si chiama l'oggetto (macchina, stanza, contratto). Facoltativi: `sintomi`, l'elenco dei problemi da riconoscere (vale il primo che corrisponde), `categoria_sintomi`, `tipo_oggetto` e `segnalatore`
- `oggetti.json`: l'elenco da riconoscere nei testi
- `clienti.json`: clienti e contatti. Con `segnala_per_altri` i contatti scrivono per conto di altri clienti, riconosciuti nel testo con i loro `alias`
- `messaggi.json`: i messaggi da far arrivare

Il codice non va modificato.

## Prove

```
python3 -m unittest discover test
```

Con Node installato, le prove confrontano anche il motore web con quello Python. Ollama, vLLM, Claude, ChatGPT e Voyage sono provati contro un server finto, non contro i servizi veri.
