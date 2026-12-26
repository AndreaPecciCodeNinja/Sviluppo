"use strict";
/* Connettori e agenti dedicati, dimostrativi. Gli agenti sono regole spiegate, senza modelli di AI, e lavorano sui messaggi catalogati.
   Prima i calcoli (creaAgenti, scegliModello), usati anche dai test; poi le pagine. */

// Quale modello lavora con questi volumi, e perché. La stessa regola è in motori.py.
const IN_CLOUD = ["claude", "openai"];
function scegliModello(messaggi, soglia, pochi, molti, cloud) {
  if (messaggi <= soglia) return { motore: pochi, perche: "sotto" };
  if (IN_CLOUD.includes(molti) && !cloud) return { motore: pochi, perche: "cloud_spento" };
  return { motore: molti, perche: "sopra" };
}

/* stato(): i dati di /api/stato.   A: l'agente di agente.js, che dà i messaggi già divisi per dimensione. */
function creaAgenti(stato, A) {
  const unici = l => [...new Set(l)], plur = (n, uno, molti) => `${n} ${n === 1 ? uno : molti}`;
  const tutti = () => A.dati().messaggi, oggi = () => A.dati().oggi, problemi = () => A.problemi(tutti());
  const grezzo = m => stato().messaggi.find(x => x.id === m.id);
  const schede = tipo => (stato().schede || []).filter(s => s.tipo === tipo);
  const nomeCliente = id => stato().clienti.find(c => c.id === id)?.ragione_sociale || "Numero sconosciuto";
  const haUno = (m, dim, valori) => m.v[dim].some(v => valori.includes(v));

  /* Manutenzione predittiva: un punteggio con i suoi motivi. Usa le segnalazioni, non i sensori. */
  function manutenzione() {
    const dal = A.piu(oggi(), -6), P = problemi();
    return A.raggruppa(P, "oggetto").map(([nome]) => {
      const ms = P.filter(m => m.v.oggetto.includes(nome)), clienti = unici(ms.flatMap(m => m.v.cliente)), alta = A.alte(ms).length, recenti = ms.filter(m => m.giorno >= dal).length;
      const parti = A.raggruppa(ms, "componente"), ripetuti = parti.filter(x => x[1] > 1), punti = ms.length + 2 * ripetuti.length + clienti.length - 1 + alta + recenti;
      const componente = parti[0]?.[0] || null, id = stato().oggetti.find(o => o.nome === nome).id;
      const motivi = [plur(ms.length, "segnalazione", "segnalazioni"), clienti.length > 1 && `${clienti.length} clienti diversi`, alta && `${alta} con priorità alta`,
        recenti && `${recenti} negli ultimi 7 giorni`, ripetuti.length && `si ripete: ${ripetuti.map(x => `${x[0]} (${x[1]})`).join(", ")}`].filter(Boolean);
      // Chi ha la stessa macchina e non ha ancora segnalato niente è il primo da avvisare.
      const venduti = schede("Macchina venduta").filter(s => s.oggetto_id === id), daAvvisare = venduti.filter(s => !clienti.includes(nomeCliente(s.cliente_id)));
      return { nome, punti, livello: punti >= 15 ? "alto" : punti >= 8 ? "medio" : "basso", motivi, componente, ms,
        daAvvisare: unici(daAvvisare.map(s => nomeCliente(s.cliente_id))), ricambi: schede("Giacenza").filter(s => s.oggetto_id === id && s.componente === componente).map(s => s.testo) };
    }).sort((a, b) => b.punti - a.punti || a.nome.localeCompare(b.nome, "it"));
  }

  /* Anomalie: gli ultimi 7 giorni contro la media settimanale di prima. */
  const SENSIBILITA = { alta: 1, media: 2, bassa: 3 };
  // fine: guarda la settimana che finisce quel giorno. picco: una macchina a cui aggiungere, solo nel calcolo, 5 segnalazioni finte.
  const PICCO = 5;
  function anomalie(sensibilita = "media", { fine = oggi(), picco } = {}) {
    const primo = tutti()[0]?.giorno, dal = A.piu(fine, -6), P = problemi().filter(m => m.giorno <= fine);
    const settimane = primo ? (new Date(dal) - new Date(primo)) / 864e5 / 7 : 0;
    if (settimane < 1) return { pronte: false, voci: [] };
    const finte = picco ? Array(PICCO).fill({ finta: true, v: { oggetto: [picco], sintomo: [], cliente: [], segnalatore: [], citta: [], canale: [] } }) : [];
    const ora = [...P.filter(m => m.giorno >= dal), ...finte], prima = P.filter(m => m.giorno < dal), voci = [];
    for (const dim of ["oggetto", "sintomo", "cliente", "segnalatore", "citta", ...(A.dati().piuCanali ? ["canale"] : [])]) for (const [nome, n] of A.raggruppa(ora, dim)) {
      const media = prima.filter(m => m.v[dim].includes(nome)).length / settimane, soglia = media + SENSIBILITA[sensibilita] * Math.sqrt(Math.max(media, 1));
      if (n >= 3 && n > soglia) voci.push({ dim, nome, ora: n, media, soglia, ms: ora.filter(m => !m.finta && m.v[dim].includes(nome)), finte: finte.filter(m => m.v[dim].includes(nome)).length });
    }
    return { pronte: true, dal, settimane, voci: voci.sort((a, b) => (b.ora - b.soglia) - (a.ora - a.soglia) || b.ora - a.ora) };
  }

  /* Assistenza: cosa manca, i casi simili, la garanzia, i ricambi e una bozza che nessuno spedisce. */
  function assistenza(id) {
    const m = tutti().find(x => x.id === id), g = grezzo(m), S = stato(), contatto = S.contatti.find(c => c.id === g.contatto_id), cliente = S.clienti.find(c => c.id === g.cliente_id), [macchina] = m.v.oggetto;
    const uno = S.ambiente.oggetto.singolare, mancano = [], domande = [];
    const manca = (cosa, domanda) => { mancano.push(cosa); domande.push(domanda); };
    if (!macchina) manca(uno, `Di quale ${uno} si tratta?`);
    if (!m.matricole) manca("matricola", "Qual è il numero di matricola?");
    if (!m.v.sintomo.length) manca("problema preciso", "Cosa succede esattamente, e da quando?");
    if (!m.v.componente.length) manca("componente", "Quale parte sembra coinvolta? Una foto aiuta.");
    if (!cliente.ragione_sociale) manca("cliente", "Con quale azienda risulta l'acquisto?");
    const precedenti = problemi().filter(x => x.id !== id && x.il <= m.il && haUno(x, "oggetto", m.v.oggetto) && (haUno(x, "sintomo", m.v.sintomo) || haUno(x, "componente", m.v.componente)));
    const garanzie = schede("Macchina venduta").filter(s => s.cliente_id === g.cliente_id && g.oggetti.includes(s.oggetto_id)).map(s => ({ ...s, valida: s.garanzia_fino_al >= m.giorno }));
    const ricambi = schede("Giacenza").filter(s => g.oggetti.includes(s.oggetto_id) && m.v.componente.includes(s.componente));
    const sicurezza = g.categoria === "sicurezza", nome = !g.segnalatore_id && contatto.nome ? " " + contatto.nome.split(" ")[0] : "";
    const bozza = [`Buongiorno${nome},`, `abbiamo ricevuto la segnalazione${macchina ? ` su ${macchina}` : ""}${m.v.sintomo.length ? ` (${m.v.sintomo[0].toLowerCase()})` : ""}.`,
      sicurezza && "Per sicurezza non usatela finché un tecnico non l'ha controllata.", domande.length && "Per aiutarvi più in fretta ci servono queste informazioni:", ...domande.map(d => "- " + d),
      "Un tecnico vi ricontatterà appena possibile."].filter(Boolean).join("\n");
    return { m, cliente: m.v.cliente[0], mancano, domande, precedenti, garanzie, ricambi, bozza, reparto: repartoDi(g), straniero: !!cliente.paese && cliente.paese !== "IT" };
  }

  /* Messaggistica aziendale: ogni messaggio al suo reparto, e il riepilogo da mandare. */
  const repartoDi = g => stato().agenti?.reparti?.[g.categoria] || stato().categorie[g.categoria].nome;
  function smistamento(giorni = 7) {
    const dal = A.piu(oggi(), 1 - giorni), m = new Map(), chi = new Map(stato().messaggi.map(g => [g.id, repartoDi(g)]));
    for (const x of tutti()) if (x.giorno >= dal) m.set(chi.get(x.id), [...(m.get(chi.get(x.id)) || []), x]);
    const peso = x => ["alta", "media", "bassa"].indexOf(x.v.priorita[0]);
    return [...m].map(([reparto, ms]) => {
      const alta = ms.filter(x => x.v.priorita[0] === "alta"), primi = [...ms].sort((a, b) => peso(a) - peso(b) || (a.il < b.il ? 1 : -1)).slice(0, 3);
      const riga = x => `- ${x.v.priorita[0] === "alta" ? "[ALTA] " : ""}${x.v.cliente[0]}${x.v.oggetto.length ? ", " + x.v.oggetto.join(", ") : ""}: ${x.v.sintomo[0] || x.v.categoria[0].toLowerCase()}`;
      return { reparto, ms, alta: alta.length, testo: [`${reparto}, ultimi ${giorni} giorni: ${plur(ms.length, "messaggio", "messaggi")}${alta.length ? `, ${alta.length} con priorità alta` : ""}.`, ...primi.map(riga)].join("\n") };
    }).sort((a, b) => b.alta - a.alta || b.ms.length - a.ms.length);
  }

  /* Supporto agli agenti commerciali: cosa sapere prima di visitare i clienti. */
  const agentiCommerciali = () => A.raggruppa(tutti(), "segnalatore").map(x => x[0]).sort((a, b) => a.localeCompare(b, "it"));
  function visite(agente) {
    const suoi = unici(tutti().filter(m => m.v.segnalatore.includes(agente)).flatMap(m => m.v.cliente)).filter(c => c !== "Numero sconosciuto");
    return suoi.map(cliente => {
      const ms = tutti().filter(m => m.v.cliente.includes(cliente)), P = A.problemi(ms), alta = A.alte(ms).length, id = stato().clienti.find(c => c.ragione_sociale === cliente).id;
      const richieste = ms.filter(m => grezzo(m).categoria === "commerciale"), trattative = schede("Trattativa").filter(s => s.cliente_id === id), [primo] = A.raggruppa(P, "oggetto");
      const consiglio = alta && trattative.length ? "Prima dell'offerta, chiarisci le segnalazioni urgenti." : alta ? "Arriva con una risposta sulle segnalazioni urgenti." : trattative.length ? "Porta avanti la trattativa." : richieste.length ? "Rispondi alla richiesta commerciale." : "Chiedi com'è andata dopo la segnalazione.";
      return { cliente, ms, problemi: P.length, alta, richieste, trattative, consiglio, macchina: primo?.[0] || null, ultimo: ms.at(-1).giorno };
    }).sort((a, b) => b.alta - a.alta || b.trattative.length - a.trattative.length || b.problemi - a.problemi || a.cliente.localeCompare(b.cliente, "it"));
  }

  /* Raccomandazioni per un portale di vendita: parte dal prodotto che il visitatore sta guardando. */
  function raccomanda(nome) {
    const S = stato(), o = S.oggetti.find(x => x.nome === nome), P = problemi(), conta = n => P.filter(m => m.v.oggetto.includes(n)).length;
    const parola = (o.categoria.match(/\p{L}{6,}/u) || [])[0]?.toLowerCase();
    const simili = S.oggetti.filter(x => x.id !== o.id && !x.accessorio && x.categoria === o.categoria).map(x => ({ nome: x.nome, descrizione: x.descrizione, problemi: conta(x.nome) })).sort((a, b) => a.problemi - b.problemi || a.nome.localeCompare(b.nome, "it"));
    const accessori = o.accessorio ? [] : S.oggetti.filter(x => x.accessorio && parola && x.categoria.toLowerCase().includes(parola)).map(x => ({ nome: x.nome, descrizione: x.descrizione }));
    // Di cos'altro parlano i clienti che nominano questo prodotto.
    const clienti = unici(tutti().filter(m => m.v.oggetto.includes(nome)).flatMap(m => m.v.cliente)).filter(c => c !== "Numero sconosciuto"), insieme = new Map();
    for (const c of clienti) for (const n of unici(tutti().filter(m => m.v.cliente.includes(c)).flatMap(m => m.v.oggetto))) if (n !== nome) insieme.set(n, (insieme.get(n) || 0) + 1);
    const ricorrenti = A.ricorrenti(P).filter(r => r.oggetto === nome);
    return { nome, tipo: o.categoria, descrizione: o.descrizione, simili: simili.slice(0, 4), accessori: accessori.slice(0, 6), clienti: clienti.length,
      insieme: [...insieme].filter(x => x[1] > 1).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "it")).slice(0, 4), problemi: conta(nome), ricorrenti };
  }

  /* Sito web: poche domande, poi un messaggio uguale agli altri. */
  const RICHIESTE = { problema: "Ho un problema", preventivo: "Vorrei un preventivo", ricambi: "Mi servono ricambi", documenti: "Cerco un documento" };
  const punto = t => t.trim().replace(/([^.!?])$/, "$1.");
  const testoSito = d => `Richiesta dal sito. ${RICHIESTE[d.tipo]}${d.macchina ? `: ${d.macchina}` : ""}. ${punto(d.testo)}${d.chi?.trim() ? ` ${d.chi.trim()}.` : ""}`;

  return { manutenzione, anomalie, assistenza, smistamento, agentiCommerciali, visite, raccomanda, testoSito, repartoDi, RICHIESTE };
}

/* --- pagine -------------------------------------------------------------- */
let DED = null; const ded = () => DED ||= creaAgenti(() => S, ag());
const NON_COLLEGATO = "Dimostrativo, non collegato";
const elencoA = l => el("ul", { class: "punti" }, l.map(x => el("li", {}, x)));
const apriMs = (titolo, ms) => el("button", { class: "testo", onclick: () => dettaglio(titolo, ms) }, plur(ms.length, "messaggio", "messaggi"));
const datiVeri = l => el("details", { class: "veri" }, el("summary", {}, "Dati necessari per la versione reale"), elencoA(l));
const scegliDa = (etichetta, voci, valore, cambia) => el("label", { class: "conEt" }, etichetta, el("select", { onchange: e => cambia(e.target.value) }, voci.map(([k, t]) => el("option", { value: k, selected: String(k) === String(valore) }, t))));
const tabellaA = (teste, righe) => el("div", { class: "tabella" }, el("table", {}, el("thead", {}, el("tr", {}, teste.map(t => el("th", { scope: "col" }, t)))), el("tbody", {}, righe.map(r => el("tr", {}, r.map(c => el("td", { class: typeof c === "number" ? "n" : null }, c)))))));
async function copia(b, testo) { try { await navigator.clipboard.writeText(testo) } catch { throw new Error("Il browser non permette di copiare da questa pagina.") } b.textContent = "Copiato" }

function vConnettori() {
  const gruppo = (g, titolo, sotto) => { const l = S.connettori.filter(c => c.gruppo === g); return l.length ? [el("h3", { style: "margin-top:26px" }, titolo), el("p", { class: "muto", style: "margin:2px 0 10px" }, sotto), el("div", { class: "connettori" }, l.map(carta))] : [] };
  const carta = c => {
    const agente = AGENTI[c.agente], unita = c.gruppo === "messaggi" ? ["messaggio di prova", "messaggi di prova"] : ["scheda di prova", "schede di prova"];
    const stato = c.di_base ? "Canale di partenza dell'archivio di prova" : !c.esempi ? "Nessun dato di prova" : c.acceso ? plur(c.esempi, ...unita) + " nell'archivio" : plur(c.esempi, ...unita) + " da accendere";
    return el("section", { class: "riquadro" }, el("div", { class: "capo-c" }, el("h4", {}, c.nome), !c.di_base && c.esempi ? el("label", { class: "leva" }, el("input", { type: "checkbox", role: "switch", checked: c.acceso, disabled: !!simulando || occupato, "aria-label": "Dati di prova di " + c.nome, onchange: prova(async e => { try { await api("/api/connettori", { id: c.id, acceso: e.target.checked }) } finally { await carica() } }) }), " Dati di prova") : null),
      el("p", { class: "muto" }, NON_COLLEGATO + ". " + stato + "."), el("dl", {}, el("dt", {}, "Cosa legge"), el("dd", {}, c.legge), el("dt", {}, "Cosa serve per collegarlo"), el("dd", {}, c.serve), el("dt", {}, "Limiti"), el("dd", {}, c.limiti, c.fonte ? [" ", el("a", { href: c.fonte, target: "_blank", rel: "noopener" }, "Fonte")] : null)),
      agente ? el("p", {}, el("button", { class: "testo", onclick: () => { AG_VISTA.scheda = c.agente; apri("agenti") } }, "Agente dedicato: " + agente.nome)) : null)
  };
  $("#v-connettori").replaceChildren(el("h2", {}, "Connettori"), el("p", {}, "Nessun connettore è collegato a un servizio vero. Accendendone uno, i suoi dati simulati entrano nell'archivio e si vedono nei messaggi, nelle dashboard, nel grafo e nella chat. Spegnendolo, escono."),
    ...gruppo("messaggi", "Canali di messaggi", "Da dove possono arrivare i testi da leggere e catalogare."), ...gruppo("gestionale", "Gestionali", "Danno contesto agli agenti: trattative, macchine vendute, garanzie e ricambi."))
}

const AG_VISTA = { scheda: "sito", sito: { passo: 0 }, assistenza: null, giorni: 7, agente: null, prodotto: null, sensibilita: "media", fine: null, picco: null };
const rifai = () => vAgenti();
const accendi = (id, cosa) => { const c = S.connettori.find(x => x.id === id); return c && c.esempi && !c.acceso ? el("p", { class: "muto" }, `Con il connettore ${c.nome} acceso qui compaiono anche ${cosa}. `, el("button", { class: "testo", onclick: () => apri("connettori") }, "Vai ai connettori")) : null };
const AGENTI = {
  sito: { nome: "Sito web", cosa: "Accoglie chi scrive dal sito, fa poche domande e passa la richiesta al reparto giusto.", reale: ["Un riquadro da inserire nelle pagine del sito", "Informativa privacy e consenso di chi scrive", "Un indirizzo o un reparto a cui consegnare le richieste"], vista: vSito },
  assistenza: { nome: "Assistenza", cosa: "Prepara la risposta a una segnalazione: cosa manca, casi simili, garanzia, ricambi e una bozza da rivedere.", reale: ["Ticket con stato e soluzione, per sapere come si sono chiusi i casi simili", "Matricole, date di consegna e garanzie dal gestionale", "Giacenze dei ricambi", "Manuali e procedure tecniche"], vista: vAssistenza },
  aziendale: { nome: "Messaggistica aziendale", cosa: "Smista i messaggi ai reparti e prepara un riepilogo per ciascuno.", reale: ["Il sistema di messaggistica usato in azienda e un modo per scriverci", "L'elenco dei reparti e chi riceve gli avvisi", "Gli orari in cui mandare i riepiloghi"], vista: vAziendale },
  manutenzione: { nome: "Manutenzione predittiva", cosa: "Mette in ordine le macchine da controllare per prime e dice perché. Si basa sulle segnalazioni, non sui sensori.", reale: ["Ore di lavoro e allarmi delle macchine, da sensori o telemetria", "Storico di guasti e interventi, almeno uno o due anni", "Parco installato con matricole e date", "Quante macchine sono in uso per modello, per calcolare un vero tasso di guasto"], vista: vManutenzione },
  commerciale: { nome: "Supporto agenti commerciali", cosa: "Prepara la visita: per ogni cliente dell'agente, segnalazioni, richieste, trattative e da dove cominciare.", reale: ["Clienti, trattative e attività dal CRM", "Ordini e fatturato per cliente dal gestionale", "Il calendario delle visite"], vista: vCommerciale },
  raccomandazioni: { nome: "Raccomandazioni B2C", cosa: "Suggerisce cosa mostrare accanto a un prodotto su un portale di vendita online.", reale: ["Catalogo del portale con prezzi e disponibilità", "Compatibilità tra macchine e accessori", "Ordini e prodotti visti, raccolti con il consenso dei visitatori"], vista: vRaccomandazioni },
  anomalie: { nome: "Anomaly detection", cosa: "Avvisa quando una voce riceve molte più segnalazioni del solito.", reale: ["Messaggi in arrivo continuo, non un archivio fermo", "Almeno qualche mese di storico, per distinguere le stagioni", "A chi mandare l'avviso, e con quale soglia"], vista: vAnomalie }
};
function vAgenti() {
  const z = $("#v-agenti"), a = AGENTI[AG_VISTA.scheda], vuoto = !S.messaggi.length;
  z.replaceChildren(el("h2", {}, "Agenti dedicati"), el("p", { class: "muto", style: "margin:4px 0 14px" }, "Lavorano sull'archivio di prova con regole spiegate, senza AI. Non inviano niente a nessuno."),
    el("div", { class: "schede", role: "tablist", "aria-label": "Agenti dedicati" }, Object.entries(AGENTI).map(([k, x]) => el("button", { role: "tab", "aria-selected": String(k === AG_VISTA.scheda), onclick: () => { AG_VISTA.scheda = k; rifai(); z.scrollTop = 0 } }, x.nome))),
    el("p", {}, a.cosa), ...(vuoto && AG_VISTA.scheda !== "sito" ? [el("p", { class: "vuoto" }, "Nessun messaggio ricevuto. Premi Simula ricezione per farli arrivare.")] : a.vista().filter(Boolean)), datiVeri(a.reale))
}

function vSito() {
  const d = AG_VISTA.sito, R = ded().RICHIESTE, uno = S.ambiente.oggetto.singolare, avanti = () => { d.passo++; rifai(); $("#v-agenti .passo input, #v-agenti .passo textarea, #v-agenti .passo button")?.focus() };
  const agente = t => el("p", { class: "bolla" }, t), visitatore = t => el("p", { class: "domanda" }, t), ricomincia = el("button", { onclick: () => { AG_VISTA.sito = { passo: 0 }; rifai() } }, "Ricomincia"), f = [agente("Ciao, sono l'assistente del sito. Di cosa hai bisogno?")];
  if (d.passo > 0) f.push(visitatore(R[d.tipo]), agente(`Di quale ${uno} si tratta?`));
  if (d.passo > 1) f.push(visitatore(d.macchina || "Non lo so"), agente(d.tipo === "problema" ? "Cosa succede, e da quando? Se puoi, scrivi anche la matricola." : "Raccontami in breve cosa ti serve."));
  if (d.passo > 2) f.push(visitatore(d.testo), agente("Con quale nome e da quale città scrivi? Nella demo usa un nome inventato."));
  if (d.passo > 3 && d.chi) f.push(visitatore(d.chi));
  const campo = (e, bottone, fatto) => el("form", { class: "passo", onsubmit: prova(async ev => { ev.preventDefault(); await fatto(e.value) }) }, e, el("button", { class: "primo" }, bottone)); let passo;
  if (d.passo === 0) passo = el("div", { class: "passo" }, Object.entries(R).map(([k, t]) => el("button", { onclick: () => { d.tipo = k; avanti() } }, t)));
  else if (d.passo === 1) { const i = el("input", { "aria-label": cap(uno), placeholder: "Scegli dal catalogo, o lascia vuoto" }); i.setAttribute("list", "d-ogg"); passo = campo(i, "Avanti", v => { d.macchina = v.trim(); avanti() }) }
  else if (d.passo === 2) passo = campo(el("textarea", { "aria-label": "Descrizione", maxLength: 1500, required: true }), "Avanti", v => { if (!v.trim()) return; d.testo = v; avanti() });
  else if (d.passo === 3) passo = campo(el("input", { "aria-label": "Nome e città", maxLength: 120, placeholder: "Impresa Bianchi, Verona" }), "Invia la richiesta", async v => {
    d.chi = v.trim(); const senza = S.clienti.find(c => !c.ragione_sociale), chi = S.contatti.find(c => c.cliente_id === senza?.id) || S.contatti[0], canale = S.connettori.find(c => c.id === "sito")?.nome;
    const r = await api("/api/messaggi", { contatto_id: chi.id, testo: ded().testoSito(d), ...(canale ? { canale } : {}) }); d.id = r.id; d.passo = 4; await carica() });
  else { const m = S._msg.get(d.id); if (m) f.push(agente((m.categoria === "sicurezza" ? "Per sicurezza non usare la macchina finché un tecnico non l'ha controllata. " : "") + `Grazie. Ho passato la richiesta a: ${ded().repartoDi(m)}.`));
    passo = m ? el("div", {}, el("p", { class: "muto" }, "La richiesta è entrata nell'archivio di prova, catalogata così:"), cartaMessaggio(m)) : el("p", { class: "muto" }, "Il messaggio non è più nell'archivio.") }
  return [el("div", { class: "dialogo" }, f, passo, d.passo ? el("p", {}, ricomincia) : null)]
}

function vAssistenza() {
  const P = ag().problemi(ag().dati().messaggi).slice().reverse(); if (!P.length) return [el("p", { class: "vuoto" }, "Nessuna segnalazione da preparare.")];
  if (!P.some(m => m.id === AG_VISTA.assistenza)) AG_VISTA.assistenza = P[0].id;
  const r = ded().assistenza(AG_VISTA.assistenza), bozza = el("textarea", { class: "bozza", "aria-label": "Bozza di risposta", value: r.bozza });
  return [scegliDa("Segnalazione", P.map(m => [m.id, `${ag().breve(m.giorno)}, ${m.v.cliente[0]}: ${m.v.sintomo[0] || m.v.categoria[0]}`]), r.m.id, v => { AG_VISTA.assistenza = +v; rifai() }), cartaMessaggio(S._msg.get(r.m.id)),
    el("div", { class: "griglia", style: "margin-top:14px" }, riquadro("Informazioni che mancano", null, r.mancano.length ? elencoA(r.mancano.map(cap)) : el("p", {}, "Nessuna: c'è tutto per cominciare.")),
      riquadro("Casi simili", "Stessa macchina e stesso problema o componente, prima di questo.", r.precedenti.length ? el("p", {}, apriMs("Casi simili", r.precedenti), ` di ${plur(new Set(r.precedenti.flatMap(m => m.v.cliente)).size, "cliente", "clienti")}. L'archivio non dice come sono stati risolti.`) : el("p", {}, "Nessuno.")),
      riquadro("Garanzia e ricambi", null, el("div", {}, r.garanzie.map(g => el("p", {}, el("b", {}, g.valida ? "In garanzia" : "Garanzia scaduta"), ` (fino al ${ag().giornoIt(g.garanzia_fino_al)}). ${g.testo}`)), r.ricambi.map(x => el("p", {}, x.testo)), !r.garanzie.length && !r.ricambi.length ? el("p", { class: "muto" }, "Nessuna scheda per questa macchina.") : null, accendi("sap", "le garanzie"), accendi("bc", "i ricambi a magazzino"))),
      riquadro("Bozza di risposta", `Da rivedere. Passa a: ${r.reparto}.${r.straniero ? " Il cliente è all'estero: la bozza va tradotta." : ""}`, el("div", {}, bozza, el("p", {}, el("button", { onclick: prova(e => copia(e.currentTarget, bozza.value)) }, "Copia la bozza")))))]
}

function vAziendale() {
  const l = ded().smistamento(+AG_VISTA.giorni);
  return [scegliDa("Periodo", [[1, "Ultimo giorno"], [7, "Ultimi 7 giorni"], [30, "Ultimi 30 giorni"]], AG_VISTA.giorni, v => { AG_VISTA.giorni = +v; rifai() }),
    el("div", { class: "griglia" }, l.map(x => riquadro(x.reparto, null, el("div", {}, el("p", {}, apriMs(x.reparto, x.ms), x.alta ? [" ", el("span", { class: "et alta" }, `▲ ${x.alta} con priorità alta`)] : null), el("pre", { class: "riepilogo" }, x.testo), el("button", { onclick: prova(e => copia(e.currentTarget, x.testo)) }, "Copia il riepilogo")))))]
}

function vManutenzione() {
  const l = ded().manutenzione(), z = el("div", { class: "cartine" }); if (!l.length) return [el("p", { class: "vuoto" }, "Nessun problema segnalato.")];
  const carta = x => el("section", { class: "riquadro" }, el("div", { class: "capo-c" }, el("h4", {}, x.nome), el("span", { class: "et" + (x.livello === "alto" ? " alta" : "") }, `${x.livello === "alto" ? "▲ " : ""}Rischio ${x.livello}, ${x.punti} punti`)), el("p", {}, cap(x.motivi.join(", ")) + "."),
    el("p", {}, el("b", {}, "Da controllare: "), x.componente || "componente non indicato nei messaggi", ". ", apriMs(x.nome, x.ms)), x.daAvvisare.length ? el("p", {}, el("b", {}, "Hanno la stessa macchina e non hanno ancora segnalato: "), x.daAvvisare.join(", ") + ".") : null, x.ricambi.map(r => el("p", {}, el("b", {}, "Ricambi: "), r)));
  const dis = n => z.replaceChildren(...l.slice(0, n).map(carta), l.length > n ? el("button", { class: "testo", onclick: () => dis(l.length) }, `Mostra tutte e ${l.length}`) : ""); dis(6);
  return [accendi("sap", "i clienti che hanno la stessa macchina"), el("details", { class: "veri" }, el("summary", {}, "Come si calcola il punteggio"), elencoA(["1 punto per ogni segnalazione", "1 punto in più per ogni segnalazione con priorità alta", "1 punto in più per ogni segnalazione degli ultimi 7 giorni", "1 punto per ogni cliente oltre il primo", "2 punti per ogni componente segnalato più di una volta", "Da 15 punti il rischio è alto, da 8 è medio. Sono soglie scelte per la demo."])), z]
}

function vCommerciale() {
  const nomi = ded().agentiCommerciali(); if (!nomi.length) return [el("p", { class: "vuoto" }, `Nessun messaggio degli ${S.nomi.segnalatore.plurale}.`)]; if (!nomi.includes(AG_VISTA.agente)) AG_VISTA.agente = nomi[0];
  const l = ded().visite(AG_VISTA.agente);
  return [scegliDa(cap(S.nomi.segnalatore.singolare), nomi.map(n => [n, n]), AG_VISTA.agente, v => { AG_VISTA.agente = v; rifai() }), accendi("crm", "le trattative aperte"),
    tabellaA(["Cliente", "Segnalazioni", "Priorità alta", cap(S.ambiente.oggetto.singolare) + " più segnalata", "Richieste e trattative", "Da dove cominciare"], l.map(x => [el("button", { class: "testo", onclick: () => dettaglio(x.cliente, x.ms) }, el("b", {}, x.cliente)), x.problemi, x.alta, x.macchina || "nessuna",
      x.richieste.length || x.trattative.length ? el("div", {}, x.trattative.map(t => el("div", {}, el("b", {}, t.oggetto + ": "), t.testo)), x.richieste.length ? el("div", {}, `${plur(x.richieste.length, "richiesta commerciale", "richieste commerciali")} nei messaggi`) : null) : "nessuna", x.consiglio]))]
}

function vRaccomandazioni() {
  const l = S.oggetti.filter(o => !o.accessorio).map(o => o.nome).sort((a, b) => a.localeCompare(b, "it")); if (!l.includes(AG_VISTA.prodotto)) AG_VISTA.prodotto = ag().raggruppa(ag().dati().messaggi, "oggetto").map(x => x[0]).find(n => l.includes(n)) || l[0];
  const r = ded().raccomanda(AG_VISTA.prodotto), voce = x => [el("b", {}, x.nome), x.descrizione ? ". " + x.descrizione : ""];
  return [scegliDa("Prodotto che il visitatore sta guardando", l.map(n => [n, n]), r.nome, v => { AG_VISTA.prodotto = v; rifai() }), el("p", { class: "muto" }, r.tipo + (r.descrizione ? ". " + r.descrizione : "")),
    el("div", { class: "griglia" }, riquadro("Alternative dello stesso tipo", "Prima quelle con meno segnalazioni in archivio.", r.simili.length ? elencoA(r.simili.map(voce)) : el("p", {}, "Nessuna.")),
      riquadro("Accessori da proporre", "Dalla stessa famiglia del catalogo. La compatibilità va confermata.", r.accessori.length ? elencoA(r.accessori.map(voce)) : el("p", {}, "Nessun accessorio di questa famiglia nel catalogo.")),
      riquadro("Chi parla di questo prodotto parla anche di", "Contati i clienti che nominano entrambi. Nei dati veri conterebbero gli acquisti.", r.insieme.length ? elencoA(r.insieme.map(([n, q]) => `${n} (${plur(q, "cliente", "clienti")})`)) : el("p", {}, "Troppo pochi clienti in comune.")),
      riquadro("Nota interna, da non mostrare sul portale", null, el("p", {}, r.problemi ? `${plur(r.problemi, "segnalazione", "segnalazioni")} di problemi in archivio${r.ricorrenti.length ? `, di cui si ripete: ${r.ricorrenti.map(x => x.componente).join(", ")}. Meglio verificare prima di metterlo in evidenza.` : "."}` : "Nessun problema segnalato in archivio.")))]
}

function vAnomalie() {
  const D0 = ag().dati(), giorni = [...new Set(D0.messaggi.map(m => m.giorno))].reverse(), macchine = ag().raggruppa(ag().problemi(D0.messaggi), "oggetto").map(x => x[0]).sort((a, b) => a.localeCompare(b, "it"));
  if (!giorni.includes(AG_VISTA.fine)) AG_VISTA.fine = giorni[0]; if (!macchine.includes(AG_VISTA.picco)) AG_VISTA.picco = null;
  const r = ded().anomalie(AG_VISTA.sensibilita, AG_VISTA), N = D0.nomi;
  const scelta = scegliDa("Sensibilità", [["alta", "Alta: avvisa prima"], ["media", "Media"], ["bassa", "Bassa: solo i casi evidenti"]], AG_VISTA.sensibilita, v => { AG_VISTA.sensibilita = v; rifai() });
  const comandi = el("div", { class: "filtriD" }, scelta, scegliDa("Settimana che finisce il", giorni.map(g => [g, ag().giornoIt(g)]), AG_VISTA.fine, v => { AG_VISTA.fine = v; rifai() }),
    scegliDa("Prova con 5 segnalazioni finte su", [["", "nessuna"], ...macchine.map(n => [n, n])], AG_VISTA.picco || "", v => { AG_VISTA.picco = v || null; rifai() }));
  if (!r.pronte) return [comandi, el("p", { class: "vuoto" }, "Servono almeno due settimane di messaggi per sapere cosa è normale.")]; const dec = n => n.toLocaleString("it-IT", { maximumFractionDigits: 1 });
  return [comandi, el("p", { class: "muto" }, `7 giorni dal ${ag().giornoIt(r.dal)}, a confronto con la media delle ${dec(r.settimane)} settimane prima. Avvisa da 3 segnalazioni in su, quando superano la variazione normale.`),
    r.voci.length ? tabellaA(["Cosa", "Nome", "In questi 7 giorni", "Media a settimana prima", "Avvisa sopra", ""], r.voci.map(v => [cap(N[v.dim][0]), el("b", {}, v.nome), v.ora, dec(v.media), dec(v.soglia), [v.ms.length ? apriMs(v.nome, v.ms) : null, v.finte ? ` ${v.finte} finte, per prova` : null].filter(Boolean)])) : el("p", { class: "vuoto" }, "Niente fuori dal normale con questa sensibilità.")]
}

if (typeof module !== "undefined") module.exports = { creaAgenti, scegliModello };
