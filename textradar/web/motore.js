"use strict";
/* Motore di TextRadar per la versione web: le stesse regole di catalogatore.py, archivio.py e cervello.py,
   eseguite nel browser. Risponde alle stesse richieste di app.py, così l'interfaccia è una sola.
   dati: { ambiente, oggetti, clienti, messaggi }   memoria: { leggi(), scrivi(testo) } */
function creaMotore(dati, memoria) {
  const A = dati.ambiente, DIM = 512, SOGLIA_PROBLEMA = 2, SOGLIA_SIMILI = 0.35;
  const PRIORITA = ["alta", "media", "bassa"];
  const VUOTE = new Set(("il lo la i gli le un uno una di a da in con su per tra fra e o ma che non si mi ci vi ne " +
    "col del della dei delle al alla ai alle dal dalla nel nella sul sulla ho ha abbiamo avete sono " +
    "the and is it our we to of on for les des une est el los las que de").split(" "));

  const errore = t => { throw new Error(t); };
  const normalizza = t => t.toLowerCase().replaceAll("’", "'").normalize("NFKD").replace(/\p{M}/gu, "").replace(/\s+/g, " ");
  const somma = (l, f) => l.reduce((s, x) => s + f(x), 0);
  const gruppi = () => { const m = new Map(); m.metti = (k, v) => m.has(k) ? m.get(k).push(v) : m.set(k, [v]); return m; };

  /* --- anagrafica ------------------------------------------------------ */
  const oggetti = dati.oggetti.map((o, i) => ({ id: i + 1, ...o }));
  const nomeOggetto = new Map(oggetti.map(o => [o.id, o.nome]));
  const contatti = dati.clienti.flatMap(c => c.contatti.map(p => ({
    id: p.id, nome: p.nome, ruolo: p.ruolo, telefono: "+39 000 000 " + String(p.id).padStart(4, "0"),
    cliente_id: c.id, cliente: c.ragione_sociale, tipo: c.tipo, citta: c.citta, paese: c.paese })));
  const contatto = new Map(contatti.map(c => [c.id, c]));

  /* --- catalogatore ---------------------------------------------------- */
  const regole = Object.entries(A.categorie).map(([c, v]) => [c, v.regole.map(r => [r.peso, new RegExp(r.parole)])]);
  const componenti = A.componenti.map(c => [c.nome, new RegExp(c.parole)]);
  const urgenza = new RegExp(A.urgenza);
  const alias = oggetti.flatMap(o => {
    const nome = normalizza(o.nome), corto = nome.replace(/^serie | neo$/g, ""), voci = new Set(A.alias[o.nome] || []);
    if (!A.nomi_ambigui.includes(corto)) voci.add(nome).add(corto);
    return [...voci].map(a => [a, o.id]);
  }).sort((a, b) => b[0].length - a[0].length).map(([a, id]) => [
    new RegExp("(?<![a-z0-9])" + normalizza(a).match(/[a-z]+|\d+/g).join("[\\s\\-./']*") + "(?![a-z0-9])", "g"), id]);

  function trovaOggetti(testo) {
    let t = normalizza(testo); const trovati = [];
    for (const [rx, id] of alias) t = t.replace(rx, (m, dove) => { trovati.push([dove, id]); return "#".repeat(m.length); });
    return [...new Set(trovati.sort((a, b) => a[0] - b[0]).map(x => x[1]))];
  }

  const trovaComponente = (testo, categoria) =>
    A.categorie[categoria].usa_componente ? componenti.find(([, rx]) => rx.test(normalizza(testo)))?.[0] ?? null : null;

  function cataloga(testo, prima) {
    const t = normalizza(testo), punti = new Map(regole.map(([c, l]) => [c, somma(l, ([p, rx]) => rx.test(t) ? p : 0)]));
    let categoria = [...punti].reduce((a, b) => b[1] > a[1] ? b : a)[0];
    if (punti.get(A.categoria_prevalente)) categoria = A.categoria_prevalente;
    const trovata = punti.get(categoria) > 0;
    if (!trovata) categoria = A.categoria_predefinita;
    const tipo = A.categorie[categoria];
    const distacco = punti.get(categoria) - Math.max(0, ...[...punti].filter(([c]) => c !== categoria).map(x => x[1]));
    let ogg = trovaOggetti(testo), contesto = false;
    if (!ogg.length && prima && trovata && tipo.usa_contesto) { ogg = [...prima.oggetti]; contesto = true; }
    let priorita = tipo.priorita;
    if (tipo.urgenza_possibile && ((prima && prima.priorita === "alta" && prima.ore <= 2) || urgenza.test(t))) priorita = "alta";
    return {
      categoria, priorita, oggetti: ogg, oggetto_dal_contesto: contesto,
      componente: trovaComponente(testo, categoria),
      matricole: [...new Set(testo.match(new RegExp(A.matricola, "g")) || [])].sort().join(", ") || null,
      confidenza: trovata ? Math.round(Math.min(.95, Math.max(.4, .5 + .1 * distacco)) * 100) / 100 : .3,
      motore: "regole", corretta_a_mano: false };
  }

  /* --- archivio -------------------------------------------------------- */
  const prova = dati.messaggi.map(({ id, contatto_id, testo, ricevuto_il }) => ({ id, contatto_id, testo, ricevuto_il, origine: "archivio" }));
  const ordine = (a, b) => a.ricevuto_il < b.ricevuto_il ? -1 : a.ricevuto_il > b.ricevuto_il ? 1 : a.id - b.id;
  let manuali = [], schede = new Map(), appunti = {}, versione = 0;

  const tutti = () => [...prova, ...manuali];
  const inCoda = () => tutti().filter(m => !schede.has(m.id)).sort(ordine);
  const ricevuti = () => tutti().filter(m => schede.has(m.id)).sort(ordine)
    .map(m => { const s = schede.get(m.id); return { ...m, ...s, oggetti: [...s.oggetti] }; });
  const salva = () => { versione++; memoria.scrivi(JSON.stringify({ manuali, schede: [...schede], appunti })); };

  function precedente(m) {
    const p = tutti().filter(x => x.contatto_id === m.contatto_id && x.id !== m.id && x.ricevuto_il <= m.ricevuto_il && schede.get(x.id)?.oggetti.length)
      .sort(ordine).at(-1);
    if (!p) return null;
    const ore = (new Date(m.ricevuto_il) - new Date(p.ricevuto_il)) / 36e5, s = schede.get(p.id);
    return ore > A.giorni_contesto * 24 ? null : { oggetti: s.oggetti, priorita: s.priorita, ore };
  }
  const ricevi = m => schede.set(m.id, cataloga(m.testo, precedente(m)));
  const riceviTutti = () => { const coda = inCoda(); coda.forEach(ricevi); return coda.length; };

  function riprendi() {
    try {
      const s = JSON.parse(memoria.leggi()), noti = new Set([...prova, ...s.manuali].map(m => m.id));
      const buoni = s.manuali.every(m => contatto.has(m.contatto_id) && typeof m.testo === "string" && m.ricevuto_il) &&
        s.schede.every(([id, c]) => noti.has(id) && A.categorie[c.categoria] && PRIORITA.includes(c.priorita) && c.oggetti.every(o => nomeOggetto.has(o)));
      if (!buoni) return false;
      manuali = s.manuali; schede = new Map(s.schede); appunti = s.appunti || {};
      return true;
    } catch { return false; }
  }
  if (!riprendi()) riceviTutti();

  /* --- second brain: note ---------------------------------------------- */
  const nomeFile = t => t.replace(/[\\/:*?"<>|#^[\]]/g, "-").replace(/\s+/g, " ").trim().slice(0, 100);
  const inLinea = t => t.replace(/\s+/g, " ").replaceAll("[[", "[ [").trim();
  const giorno = iso => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
  const link = t => `[[${nomeFile(t)}]]`;
  const plurale = A.oggetto.plurale[0].toUpperCase() + A.oggetto.plurale.slice(1);
  let fatto = null;

  function cervello() {
    if (fatto?.versione === versione) return fatto;
    const messaggi = ricevuti().map(m => {
      const c = contatto.get(m.contatto_id), cliente = c.cliente || "Numero sconosciuto";
      return { ...m, cliente_id: c.cliente_id, cliente, problema: A.categorie[m.categoria].problema,
        file: `${m.ricevuto_il.slice(0, 10)} n${m.id} ${nomeFile(cliente)}` };
    });
    const note = scriviNote(messaggi);
    return fatto = { versione, messaggi, note, indice: indicizza(note, messaggi) };
  }

  function scriviNote(messaggi) {
    const perOggetto = gruppi(), perCliente = gruppi(), perComp = gruppi(), coppie = gruppi(), note = [];
    for (const m of messaggi) {
      const comp = m.problema && m.componente;
      perCliente.metti(m.cliente_id, m);
      for (const o of m.oggetti) { perOggetto.metti(o, m); if (comp) coppie.metti(`${o}|${comp}`, m); }
      if (comp) perComp.metti(comp, m);
    }
    const ricorrenti = [...coppie].filter(([, l]) => l.length >= SOGLIA_PROBLEMA).map(([k, l]) => {
      const [o, comp] = k.split("|"); return { k, o: +o, comp, l, titolo: `${nomeOggetto.get(+o)} - ${comp}` }; });
    const elenco = l => [...l].sort((a, b) => a.ricevuto_il < b.ricevuto_il ? 1 : a.ricevuto_il > b.ricevuto_il ? -1 : 0).map(m =>
      `- ${giorno(m.ricevuto_il)}, ${link(m.cliente)}, ${A.categorie[m.categoria].nome.toLowerCase()}${m.priorita === "alta" ? ", priorità alta" : ""}: ` +
      `${inLinea(m.testo)} ([[${m.file}|messaggio ${m.id}]])`).join("\n");
    const conta = v => { const n = new Map(); v.forEach(x => n.set(x, (n.get(x) || 0) + 1));
      return [...n].sort((a, b) => b[1] - a[1]).map(([x, q]) => `${link(x)} (${q})`).join(", ") || "nessuno"; };
    const numeri = l => { const p = l.filter(m => m.problema);
      return `Messaggi: ${l.length}. Problemi segnalati: ${p.length}, di cui ${p.filter(m => m.priorita === "alta").length} con priorità alta.`; };
    const nomi = l => l.flatMap(m => m.oggetti.map(o => nomeOggetto.get(o)));
    const cartelle = { oggetto: plurale, cliente: "Clienti", componente: "Componenti", problema: "Problemi ricorrenti", indice: "" };
    const nota = (tipo, rif, titolo, righe) => {
      const id = `${tipo}:${rif}`;
      note.push({ id, tipo, titolo, file: [cartelle[tipo], nomeFile(titolo) + ".md"].filter(Boolean).join("/"),
        corpo: righe.join("\n\n").trim(), appunti: appunti[id] || "" }); };

    for (const [o, l] of perOggetto) {
      const x = oggetti[o - 1], p = l.filter(m => m.problema && m.componente);
      nota("oggetto", o, x.nome, [x.descrizione || "", `${x.gruppo}, ${x.categoria}. [Scheda sul sito](${x.url})`, numeri(l),
        `Clienti: ${conta(l.map(m => m.cliente))}\nComponenti: ${conta(p.map(m => m.componente))}\n` +
        `Problemi ricorrenti: ${ricorrenti.filter(r => r.o === o).map(r => link(r.titolo)).join(", ") || "nessuno"}`, "## Messaggi", elenco(l)]);
    }
    for (const [cid, l] of perCliente) {
      const persone = contatti.filter(p => p.cliente_id === cid), c = persone[0];
      const chi = persone.filter(p => p.nome).map(p => `${p.nome} (${p.ruolo})`).join(", ");
      nota("cliente", cid, l[0].cliente, [`${c.tipo}${c.citta ? ", " + c.citta : ""}${chi ? ". Contatti: " + chi : ""}`, numeri(l),
        `${plurale}: ${conta(nomi(l))}`, "## Messaggi", elenco(l)]);
    }
    for (const [comp, l] of perComp)
      nota("componente", comp, comp, [numeri(l), `${plurale}: ${conta(nomi(l))}\nClienti: ${conta(l.map(m => m.cliente))}`, "## Messaggi", elenco(l)]);
    for (const { k, o, comp, l, titolo } of ricorrenti) {
      const matricole = [...new Set(l.flatMap(m => m.matricole ? m.matricole.split(", ") : []))].sort(), date = l.map(m => m.ricevuto_il).sort();
      const nClienti = new Set(l.map(m => m.cliente_id)).size;
      nota("problema", k, titolo, [
        `${link(nomeOggetto.get(o))} ha ${l.length} segnalazioni su ${link(comp)}, da ${nClienti} ${nClienti === 1 ? "cliente" : "clienti"}, tra il ${giorno(date[0])} e il ${giorno(date.at(-1))}.`,
        `Clienti: ${conta(l.map(m => m.cliente))}${matricole.length ? "\nMatricole: " + matricole.join(", ") : ""}`, "## Messaggi", elenco(l)]);
    }
    const sezione = (tipo, titolo) => { const voci = note.filter(n => n.tipo === tipo).sort((a, b) => a.titolo.localeCompare(b.titolo, "it"));
      return `## ${titolo}\n\n${voci.map(n => "- " + link(n.titolo)).join("\n") || "Nessuna nota."}`; };
    nota("indice", "indice", "Indice", [`Second brain di ${A.nome}, costruito da ${messaggi.length} messaggi ${A.canale}.`,
      sezione("problema", "Problemi ricorrenti"), sezione("oggetto", plurale), sezione("cliente", "Clienti"), sezione("componente", "Componenti")]);
    return note.sort((a, b) => a.titolo.localeCompare(b.titolo, "it"));
  }

  /* --- indici ---------------------------------------------------------- */
  const paroleDi = t => normalizza(t).match(/[a-z0-9]+/g) || [];
  function impronta(s) { let h = 0x811c9dc5; for (const c of s) h = Math.imul(h ^ c.codePointAt(0), 0x01000193); h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); return (h ^ h >>> 13) >>> 0; }
  function vettore(testo) {
    const v = new Float32Array(DIM);
    for (const p of paroleDi(testo)) {
      if (VUOTE.has(p) || p.length < 2) continue;
      const bordo = `<${p}>`, pezzi = [[p, 1]];
      for (let i = 0; i < Math.max(1, bordo.length - 3); i++) pezzi.push([bordo.slice(i, i + 4), .35]);
      for (const [s, peso] of pezzi) { const h = impronta(s); v[h % DIM] += h >>> 31 ? peso : -peso; }
    }
    const n = Math.hypot(...v) || 1;
    return v.map(x => x / n);
  }
  const scalare = (a, b) => { let s = 0; for (let i = 0; i < DIM; i++) s += a[i] * b[i]; return s; };
  function indicizza(note, messaggi) {
    return [...note.filter(n => n.tipo !== "indice").map(n => ["nota", n.id, n.titolo, n.corpo.split("## Messaggi")[0] + "\n" + n.appunti]),
      ...messaggi.map(m => ["messaggio", String(m.id), [m.cliente, ...m.oggetti.map(o => nomeOggetto.get(o))].join(" "), m.testo])]
      .map(([tipo, rif, titolo, testo]) => { const t = (titolo + "\n" + testo).replaceAll("[[", "").replaceAll("]]", "");
        return { tipo, rif, titolo, parole: paroleDi(t), vettore: vettore(t) }; });
  }

  function cerca(domanda, quanti = 12) {
    const parole = paroleDi(domanda); if (!parole.length) return [];
    const scelte = parole.filter(p => !VUOTE.has(p) && !["problem", "problema", "problemi"].includes(p));
    const radici = (scelte.length ? scelte : parole).map(p => p.length > 4 && "aeio".includes(p.at(-1)) ? p.slice(0, -1) : p);
    const { indice } = cervello(), media = somma(indice, d => d.parole.length) / (indice.length || 1), punti = new Map();
    const aggiungi = (l, motivo) => l.sort((a, b) => b[0] - a[0]).slice(0, 40).forEach(([, d], i) => {
      const p = punti.get(d) || { d, n: 0, motivi: [] }; p.n += 1 / (60 + i); p.motivi.push(motivo); punti.set(d, p); });
    // BM25: conta di più una parola rara e un testo breve.
    const bm = new Map();
    for (const r of radici) {
      const f = indice.map(d => [d, d.parole.filter(p => p.startsWith(r)).length]).filter(x => x[1]);
      const idf = Math.max(1e-6, Math.log((indice.length - f.length + .5) / (f.length + .5)));
      for (const [d, n] of f) bm.set(d, (bm.get(d) || 0) + idf * n * 2.2 / (n + 1.2 * (.25 + .75 * d.parole.length / media)));
    }
    aggiungi([...bm].map(([d, n]) => [n, d]), "parole");
    const v = vettore(domanda);
    aggiungi(indice.map(d => [scalare(v, d.vettore), d]).filter(x => x[0] > .15), "somiglianza");
    return [...punti.values()].sort((a, b) => b.n - a.n).slice(0, quanti)
      .map(({ d, motivi }) => ({ tipo: d.tipo, rif: d.rif, titolo: d.tipo === "nota" ? d.titolo : null, motivi }));
  }

  function simili(id, quanti = 4) {
    const l = cervello().indice.filter(d => d.tipo === "messaggio"), mio = l.find(d => d.rif === String(id));
    if (!mio) return [];
    return l.filter(d => d !== mio).map(d => ({ id: +d.rif, somiglianza: scalare(mio.vettore, d.vettore) }))
      .filter(x => x.somiglianza >= SOGLIA_SIMILI).sort((a, b) => b.somiglianza - a.somiglianza).slice(0, quanti);
  }

  /* --- grafo ----------------------------------------------------------- */
  function grafo() {
    const nodi = new Map(), legami = new Map();
    const nodo = (tipo, rif, nome, m) => { const id = `${tipo}:${rif}`;
      if (!nodi.has(id)) nodi.set(id, { id, tipo, nome, messaggi: 0, problemi: 0 });
      const n = nodi.get(id); n.messaggi++; n.problemi += m.problema ? 1 : 0; return id; };
    const lega = (da, a, m) => { const k = da + "\n" + a; if (!legami.has(k)) legami.set(k, { da, a, ids: new Set() }); legami.get(k).ids.add(m.id); };
    for (const m of cervello().messaggi) {
      const c = nodo("cliente", m.cliente_id, m.cliente, m), capi = [c];
      const comp = m.problema && m.componente ? nodo("componente", m.componente, m.componente, m) : null;
      for (const o of m.oggetti) { const x = nodo("oggetto", o, nomeOggetto.get(o), m); capi.push(x); lega(c, x, m); if (comp) lega(x, comp, m); }
      if (comp) { capi.push(comp); if (!m.oggetti.length) lega(c, comp, m); }
      const mid = nodo("messaggio", m.id, "Messaggio " + m.id, m);
      for (const x of capi) lega(x, mid, m);
    }
    return { nodi: [...nodi.values()], legami: [...legami.values()].map(({ da, a, ids }) => ({ da, a, peso: ids.size, messaggi: [...ids].sort((x, y) => x - y) })) };
  }

  function csv() {
    const cella = v => { v = v == null ? "" : String(v); if (/^[=+\-@\t\r]/.test(v) && !/^\+[\d ]+$/.test(v)) v = "'" + v; return /[;"\n\r]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v; };
    return [["id", "ricevuto_il", "cliente", "contatto", "telefono", "testo", "categoria", "priorita", "componente", A.oggetto.plurale, "matricole", "motore", "corretta_a_mano"],
      ...ricevuti().map(m => { const c = contatto.get(m.contatto_id); return [m.id, m.ricevuto_il, c.cliente, c.nome, c.telefono, m.testo, A.categorie[m.categoria].nome,
        m.priorita, m.componente, m.oggetti.map(o => nomeOggetto.get(o)).join(", "), m.matricole, m.motore, m.corretta_a_mano ? "sì" : "no"]; })]
      .map(r => r.map(cella).join(";")).join("\r\n");
  }

  /* --- richieste ------------------------------------------------------- */
  const leggi = {
    "/api/stato": () => ({
      web: true, ambiente: { nome: A.nome, canale: A.canale, oggetto: A.oggetto },
      categorie: Object.fromEntries(Object.entries(A.categorie).map(([k, v]) => [k, { nome: v.nome, problema: v.problema }])),
      motori: { analisi: { regole: { nome: "Regole dell'ambiente", dove: "locale", nota: "" } }, embedding: { parole: { nome: "Somiglianza di parole", dove: "locale", nota: "" } } },
      impostazioni: { analisi: "regole", embedding: "parole" }, messaggi: ricevuti(), in_coda: inCoda().length, oggetti, contatti }),
    "/api/grafo": grafo,
    "/api/note": () => ({ note: cervello().note }),
    "/api/cerca": q => ({ risultati: cerca((q.get("q") || "").slice(0, 300)) }),
    "/api/simili": q => ({ simili: simili(+q.get("id")) }),
    "/api/esporta.csv": () => ({ csv: csv() }),
  };
  const scrivi = {
    "/api/simula/prossimo": () => { const m = inCoda()[0]; if (m) ricevi(m); return { id: m?.id ?? null }; },
    "/api/simula/tutti": () => ({ ricevuti: riceviTutti() }),
    "/api/simula/ricomincia": () => { for (const m of prova) schede.delete(m.id); return {}; },
    "/api/messaggi": d => {
      const testo = typeof d.testo === "string" ? d.testo.trim() : "";
      if (!testo || testo.length > 4000) errore("Scrivi un testo tra 1 e 4000 caratteri.");
      if (!contatto.has(d.contatto_id)) errore("Contatto sconosciuto.");
      const ora = new Date(), m = { id: Math.max(...tutti().map(x => x.id)) + 1, contatto_id: d.contatto_id, testo,
        ricevuto_il: new Date(ora - ora.getTimezoneOffset() * 6e4).toISOString().slice(0, 19), origine: "manuale" };
      manuali.push(m); ricevi(m); return { id: m.id }; },
    "/api/catalogazione": d => {
      const s = schede.get(d.id); if (!s) errore("Messaggio non trovato.");
      if (!A.categorie[d.categoria] || !PRIORITA.includes(d.priorita) || !d.oggetti.every(o => nomeOggetto.has(o))) errore("Catalogazione non valida.");
      const testo = tutti().find(m => m.id === d.id).testo;
      const componente = A.categorie[d.categoria].usa_componente ? s.componente || trovaComponente(testo, d.categoria) : null;
      schede.set(d.id, { ...s, componente, categoria: d.categoria, priorita: d.priorita, oggetti: [...new Set(d.oggetti)], corretta_a_mano: true, oggetto_dal_contesto: false }); return {}; },
    "/api/rianalizza": d => { const m = tutti().sort((a, b) => a.id - b.id).find(x => x.id > d.dopo && schede.has(x.id) && !schede.get(x.id).corretta_a_mano);
      if (m) ricevi(m); return { id: m?.id ?? null }; },
    "/api/appunti": d => { if (!cervello().note.some(n => n.id === d.id)) errore("Nota non trovata."); appunti[d.id] = d.testo.trim(); return {}; },
  };
  return async (percorso, corpo) => {
    const [p, q] = percorso.split("?"), f = corpo === undefined ? leggi[p] : scrivi[p];
    if (!f) errore("Pagina non trovata.");
    if (corpo === undefined) return f(new URLSearchParams(q));
    const r = f(corpo); salva(); return r;
  };
}
if (typeof module !== "undefined") module.exports = creaMotore;
