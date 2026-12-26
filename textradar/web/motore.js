"use strict";
/* Motore di TextRadar per la versione web: le stesse regole di catalogatore.py, archivio.py e cervello.py,
   eseguite nel browser. Risponde alle stesse richieste di app.py, così l'interfaccia è una sola.
   dati: { ambiente, oggetti, clienti, messaggi, connettori, esempi }   memoria: { leggi(), scrivi(testo) } */
function creaMotore(dati, memoria) {
  const A = dati.ambiente, DIM = 512, ORE_SEGUITO = 4, SOGLIA_PROBLEMA = 2, SOGLIA_SIMILI = 0.35;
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
  const clienti = dati.clienti.map(({ id, ragione_sociale, tipo, citta, paese }) => ({ id, ragione_sociale, tipo, citta, paese }));
  const cliente = new Map(clienti.map(c => [c.id, c]));
  // I contatti di questi clienti (per esempio gli agenti di vendita) scrivono per conto di altri.
  const segnalatori = new Set(dati.clienti.filter(c => c.segnala_per_altri).flatMap(c => c.contatti.map(p => p.id)));
  const ogg1 = A.oggetto.singolare, nomi = {
    tipo: A.tipo_oggetto || { singolare: `tipo di ${ogg1}`, plurale: `tipi di ${ogg1}` },
    segnalatore: A.segnalatore || { singolare: "segnalatore", plurale: "segnalatori" } };

  /* --- catalogatore ---------------------------------------------------- */
  const regole = Object.entries(A.categorie).map(([c, v]) => [c, v.regole.map(r => [r.peso, new RegExp(r.parole)])]);
  const componenti = A.componenti.map(c => [c.nome, new RegExp(c.parole)]);
  const sintomi = (A.sintomi || []).map(s => [s.nome, new RegExp(s.parole)]);
  const urgenza = new RegExp(A.urgenza);
  const regexAlias = a => new RegExp("(?<![a-z0-9])" + normalizza(a).match(/[a-z]+|\d+/g).join("[\\s\\-./']*") + "(?![a-z0-9])", "g");
  const alias = oggetti.flatMap(o => {
    const nome = normalizza(o.nome), corto = nome.replace(/^serie | neo$/g, ""), voci = new Set(A.alias[o.nome] || []);
    if (!A.nomi_ambigui.includes(corto)) voci.add(nome).add(corto);
    return [...voci].map(a => [a, o.id]);
  }).sort((a, b) => b[0].length - a[0].length).map(([a, id]) => [regexAlias(a), id]);
  const aliasClienti = dati.clienti.flatMap(c => (c.alias || []).map(a => [regexAlias(a), c.id]));

  function trovaOggetti(testo) {
    let t = normalizza(testo); const trovati = [];
    for (const [rx, id] of alias) t = t.replace(rx, (m, dove) => { trovati.push([dove, id]); return "#".repeat(m.length); });
    return [...new Set(trovati.sort((a, b) => a[0] - b[0]).map(x => x[1]))];
  }

  // Il primo cliente nominato nel testo: serve quando chi scrive segnala per conto di altri.
  function clienteCitato(testo) {
    const t = normalizza(testo), trovati = aliasClienti.map(([rx, id]) => [t.search(rx), id]).filter(x => x[0] >= 0);
    return trovati.sort((a, b) => a[0] - b[0] || a[1] - b[1])[0]?.[1] ?? null;
  }
  const trovaSintomo = (testo, categoria) =>
    A.categorie[categoria].problema ? sintomi.find(([, rx]) => rx.test(normalizza(testo)))?.[0] ?? null : null;
  const siToccano = (a, b) => a.some(x => b.includes(x));

  const trovaComponente = (testo, categoria) =>
    A.categorie[categoria].usa_componente ? componenti.find(([, rx]) => rx.test(normalizza(testo)))?.[0] ?? null : null;

  function cataloga(testo, prima) {
    const t = normalizza(testo), punti = new Map(regole.map(([c, l]) => [c, somma(l, ([p, rx]) => rx.test(t) ? p : 0)]));
    const cs = A.categoria_sintomi;
    if (cs && sintomi.some(([, rx]) => rx.test(t))) punti.set(cs, Math.max(punti.get(cs), 3));
    let categoria = [...punti].reduce((a, b) => b[1] > a[1] ? b : a)[0];
    if (punti.get(A.categoria_prevalente)) categoria = A.categoria_prevalente;
    const trovata = punti.get(categoria) > 0;
    let ogg = trovaOggetti(testo), contesto = false;
    // Un testo che da solo non dice niente, subito dopo un problema, ne continua il racconto.
    const continua = !trovata && prima && prima.ore <= ORE_SEGUITO && A.categorie[prima.categoria].problema &&
      (!ogg.length || siToccano(ogg, prima.oggetti));
    if (continua) categoria = prima.categoria; else if (!trovata) categoria = A.categoria_predefinita;
    const tipo = A.categorie[categoria];
    const distacco = punti.get(categoria) - Math.max(0, ...[...punti].filter(([c]) => c !== categoria).map(x => x[1]));
    if (!ogg.length && prima && (trovata || continua) && tipo.usa_contesto) { ogg = [...prima.oggetti]; contesto = true; }
    let priorita = tipo.priorita;
    // L'urgenza si eredita solo se si parla ancora della stessa cosa.
    const seguito = prima && prima.priorita === "alta" && prima.ore <= ORE_SEGUITO && siToccano(ogg, prima.oggetti);
    if (tipo.urgenza_possibile && (seguito || urgenza.test(t))) priorita = "alta";
    return {
      categoria, priorita, oggetti: ogg, oggetto_dal_contesto: contesto,
      componente: trovaComponente(testo, categoria),
      sintomo: trovaSintomo(testo, categoria) || (contesto && tipo.problema ? prima.sintomo : null),
      matricole: [...new Set(testo.match(new RegExp(A.matricola, "g")) || [])].sort().join(", ") || null,
      confidenza: trovata ? Math.round(Math.min(.95, Math.max(.4, .5 + .1 * distacco)) * 100) / 100 : .3,
      motore: "regole", corretta_a_mano: false };
  }

  /* --- archivio -------------------------------------------------------- */
  const prova = dati.messaggi.map(({ id, contatto_id, testo, ricevuto_il }) => ({ id, contatto_id, testo, ricevuto_il, origine: "archivio", canale: A.canale }));
  const ordine = (a, b) => a.ricevuto_il < b.ricevuto_il ? -1 : a.ricevuto_il > b.ricevuto_il ? 1 : a.id - b.id;
  let manuali = [], schede = new Map(), appunti = {}, accesi = [], versione = 0;
  // Messaggi e schede simulati dei connettori: entrano nell'archivio solo quando il connettore viene acceso.
  const connettori = dati.connettori || [], esempi = dati.esempi || { messaggi: [], schede: [] };
  const nomeCanale = Object.fromEntries(connettori.filter(c => c.gruppo === "messaggi").map(c => [c.id, c.nome]));
  const provaCanali = esempi.messaggi.map(({ id, contatto_id, testo, ricevuto_il, canale }) => ({ id, contatto_id, testo, ricevuto_il, origine: "archivio", canale: nomeCanale[canale], connettore: canale }));
  const statoConnettori = () => connettori.map(c => ({ ...c, acceso: accesi.includes(c.id), di_base: c.nome === A.canale,
    esempi: esempi.messaggi.filter(m => m.canale === c.id).length + esempi.schede.filter(s => s.connettore === c.id).length }));
  const schedeGestionali = () => esempi.schede.filter(s => accesi.includes(s.connettore)).map(s => ({ ...s, oggetto_id: oggetti.find(o => o.nome === s.oggetto)?.id ?? null }));

  const tutti = () => [...prova, ...provaCanali.filter(m => accesi.includes(m.connettore)).map(({ connettore, ...m }) => m), ...manuali];
  const inCoda = () => tutti().filter(m => !schede.has(m.id)).sort(ordine);
  const ore = (da, a) => (new Date(a) - new Date(da)) / 36e5;
  // Se chi scrive segnala per altri, cliente_id è il cliente citato nel testo, o quello del messaggio che sta continuando.
  function ricevuti() {
    const ultimo = new Map();
    return tutti().filter(m => schede.has(m.id)).sort(ordine).map(m => {
      const s = schede.get(m.id), r = { ...m, ...s, oggetti: [...s.oggetti], segnalatore_id: null, cliente_id: contatto.get(m.contatto_id).cliente_id };
      if (!segnalatori.has(m.contatto_id)) return r;
      r.segnalatore_id = m.contatto_id;
      let citato = clienteCitato(m.testo); const p = ultimo.get(m.contatto_id + m.canale);
      if (!citato && p && siToccano(r.oggetti, p.oggetti) && (r.oggetto_dal_contesto || ore(p.ricevuto_il, r.ricevuto_il) <= ORE_SEGUITO)) citato = p.cliente_id;
      r.cliente_id = citato || r.cliente_id;
      if (r.oggetti.length) ultimo.set(m.contatto_id + m.canale, r);
      return r;
    });
  }
  const salva = () => { versione++; memoria.scrivi(JSON.stringify({ manuali, schede: [...schede], appunti, accesi })); };

  // L'ultimo messaggio dello stesso contatto, sullo stesso canale, che nomina un oggetto.
  function precedente(m) {
    const p = tutti().filter(x => x.contatto_id === m.contatto_id && x.canale === m.canale && x.id !== m.id && x.ricevuto_il <= m.ricevuto_il && schede.get(x.id)?.oggetti.length)
      .sort(ordine).at(-1);
    if (!p) return null;
    const passate = ore(p.ricevuto_il, m.ricevuto_il), { oggetti, priorita, categoria, sintomo } = schede.get(p.id);
    return passate > A.giorni_contesto * 24 ? null : { oggetti, priorita, categoria, sintomo, ore: passate };
  }
  const ricevi = m => schede.set(m.id, cataloga(m.testo, precedente(m)));
  const riceviTutti = () => { const coda = inCoda(); coda.forEach(ricevi); return coda.length; };

  function riprendi() {
    try {
      const s = JSON.parse(memoria.leggi()), noti = new Set([...prova, ...provaCanali, ...s.manuali].map(m => m.id));
      const buoni = s.manuali.every(m => contatto.has(m.contatto_id) && typeof m.testo === "string" && m.ricevuto_il) &&
        s.schede.every(([id, c]) => noti.has(id) && A.categorie[c.categoria] && PRIORITA.includes(c.priorita) && c.oggetti.every(o => nomeOggetto.has(o)));
      if (!buoni) return false;
      const base = new Set(statoConnettori().filter(c => c.esempi && !c.di_base).map(c => c.id));
      accesi = (Array.isArray(s.accesi) ? s.accesi : []).filter(x => base.has(x));
      manuali = s.manuali.map(m => ({ canale: A.canale, ...m })); schede = new Map(s.schede); appunti = s.appunti || {};
      // Le schede salvate prima che esistesse il problema segnalato si rifanno; quelle corrette a mano si completano.
      const vecchie = s.schede.filter(([, c]) => c.sintomo === undefined);
      for (const [id, c] of vecchie)
        if (c.corretta_a_mano) c.sintomo = trovaSintomo(tutti().find(m => m.id === id).testo, c.categoria); else schede.delete(id);
      if (vecchie.length) riceviTutti();
      return true;
    } catch { return false; }
  }
  if (!riprendi()) riceviTutti();

  /* --- second brain: note ---------------------------------------------- */
  const nomeFile = t => t.replace(/[\\/:*?"<>|#^[\]]/g, "-").replace(/\s+/g, " ").trim().slice(0, 100);
  const inLinea = t => t.replace(/\s+/g, " ").replaceAll("[[", "[ [").trim();
  const giorno = iso => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
  const link = t => `[[${nomeFile(t)}]]`;
  const cap = s => s[0].toUpperCase() + s.slice(1).toLowerCase();
  const plurale = cap(A.oggetto.plurale), tipiN = cap(nomi.tipo.plurale), segnalatoriN = cap(nomi.segnalatore.plurale);
  let fatto = null;

  function cervello() {
    if (fatto?.versione === versione) return fatto;
    const messaggi = ricevuti().map(m => {
      const nome = cliente.get(m.cliente_id).ragione_sociale || "Numero sconosciuto";
      return { ...m, cliente: nome, problema: A.categorie[m.categoria].problema,
        segnalatore: m.segnalatore_id && contatto.get(m.segnalatore_id).nome, tipi: [...new Set(m.oggetti.map(o => oggetti[o - 1].categoria))],
        file: `${m.ricevuto_il.slice(0, 10)} n${m.id} ${nomeFile(nome)}` };
    });
    const note = scriviNote(messaggi);
    return fatto = { versione, messaggi, note, indice: indicizza(note, messaggi) };
  }

  function scriviNote(messaggi) {
    const perOggetto = gruppi(), perCliente = gruppi(), perComp = gruppi(), coppie = gruppi(), perSegn = gruppi(), perTipo = gruppi(), perSint = gruppi(), perCanale = gruppi(), note = [];
    for (const m of messaggi) {
      const comp = m.problema && m.componente;
      perCliente.metti(m.cliente_id, m); perCanale.metti(m.canale, m);
      if (m.segnalatore_id) perSegn.metti(m.segnalatore_id, m);
      for (const t of m.tipi) perTipo.metti(t, m);
      if (m.problema && m.sintomo) perSint.metti(m.sintomo, m);
      for (const o of m.oggetti) { perOggetto.metti(o, m); if (comp) coppie.metti(`${o}|${comp}`, m); }
      if (comp) perComp.metti(comp, m);
    }
    const ricorrenti = [...coppie].filter(([, l]) => l.length >= SOGLIA_PROBLEMA).map(([k, l]) => {
      const [o, comp] = k.split("|"); return { k, o: +o, comp, l, titolo: `${nomeOggetto.get(+o)} - ${comp}` }; });
    const elenco = l => [...l].sort((a, b) => a.ricevuto_il < b.ricevuto_il ? 1 : a.ricevuto_il > b.ricevuto_il ? -1 : 0).map(m =>
      `- ${giorno(m.ricevuto_il)}, ${link(m.cliente)}${m.segnalatore ? ", segnalato da " + link(m.segnalatore) : ""}, ${A.categorie[m.categoria].nome.toLowerCase()}` +
      `${m.problema && m.sintomo ? ", " + link(m.sintomo) : ""}${m.priorita === "alta" ? ", priorità alta" : ""}: ` +
      `${inLinea(m.testo)} ([[${m.file}|messaggio ${m.id}]])`).join("\n");
    const conta = v => { const n = new Map(); v.forEach(x => n.set(x, (n.get(x) || 0) + 1));
      return [...n].sort((a, b) => b[1] - a[1]).map(([x, q]) => `${link(x)} (${q})`).join(", ") || "nessuno"; };
    const numeri = l => { const p = l.filter(m => m.problema);
      return `Messaggi: ${l.length}. Problemi segnalati: ${p.length}, di cui ${p.filter(m => m.priorita === "alta").length} con priorità alta.`; };
    const macchine = l => conta(l.flatMap(m => m.oggetti.map(o => nomeOggetto.get(o)))), diClienti = l => conta(l.map(m => m.cliente));
    const tipiDi = l => conta(l.flatMap(m => m.tipi)), sintomiDi = l => conta(l.filter(m => m.problema && m.sintomo).map(m => m.sintomo));
    const chi = l => l.some(m => m.segnalatore) ? `\n${segnalatoriN}: ${conta(l.filter(m => m.segnalatore).map(m => m.segnalatore))}` : "";
    const cartelle = { oggetto: plurale, cliente: "Clienti", componente: "Componenti", problema: "Problemi ricorrenti",
      sintomo: "Problemi segnalati", tipo: tipiN, segnalatore: segnalatoriN, canale: "Canali", indice: "" };
    const nota = (tipo, rif, titolo, righe) => {
      const id = `${tipo}:${rif}`;
      note.push({ id, tipo, titolo, file: [cartelle[tipo], nomeFile(titolo) + ".md"].filter(Boolean).join("/"),
        corpo: righe.join("\n\n").trim(), appunti: appunti[id] || "" }); };

    for (const [o, l] of perOggetto) {
      const x = oggetti[o - 1], p = l.filter(m => m.problema && m.componente);
      nota("oggetto", o, x.nome, [x.descrizione || "", `${x.gruppo}, ${link(x.categoria)}.${x.url ? ` [Scheda sul sito](${x.url})` : ""}`, numeri(l),
        `Clienti: ${diClienti(l)}${chi(l)}\nProblemi segnalati: ${sintomiDi(l)}\nComponenti: ${conta(p.map(m => m.componente))}\n` +
        `Problemi ricorrenti: ${ricorrenti.filter(r => r.o === o).map(r => link(r.titolo)).join(", ") || "nessuno"}`, "## Messaggi", elenco(l)]);
    }
    for (const [cid, l] of perCliente) {
      const c = cliente.get(cid), persone = contatti.filter(p => p.cliente_id === cid && p.nome).map(p => p.nome + (p.ruolo ? ` (${p.ruolo})` : "")).join(", ");
      nota("cliente", cid, l[0].cliente, [[[c.tipo, c.citta].filter(Boolean).join(", "), persone && "Contatti: " + persone].filter(Boolean).join(". "), numeri(l),
        `${plurale}: ${macchine(l)}\nProblemi segnalati: ${sintomiDi(l)}${chi(l)}`, "## Messaggi", elenco(l)]);
    }
    for (const [s, l] of perSegn) {
      const p = contatto.get(s);
      nota("segnalatore", s, p.nome, [[p.ruolo, p.cliente].filter(Boolean).join(", "), numeri(l), `Clienti: ${diClienti(l)}\n${tipiN}: ${tipiDi(l)}\n` +
        `${plurale}: ${macchine(l)}\nProblemi segnalati: ${sintomiDi(l)}`, "## Messaggi", elenco(l)]);
    }
    for (const [t, l] of perTipo)
      nota("tipo", t, t, [numeri(l), `${plurale}: ${conta(l.flatMap(m => m.oggetti.filter(o => oggetti[o - 1].categoria === t).map(o => nomeOggetto.get(o))))}\n` +
        `Problemi segnalati: ${sintomiDi(l)}\nClienti: ${diClienti(l)}${chi(l)}`, "## Messaggi", elenco(l)]);
    for (const [s, l] of perSint)
      nota("sintomo", s, s, [numeri(l), `${tipiN}: ${tipiDi(l)}\n${plurale}: ${macchine(l)}\nClienti: ${diClienti(l)}${chi(l)}`, "## Messaggi", elenco(l)]);
    for (const [comp, l] of perComp)
      nota("componente", comp, comp, [numeri(l), `${plurale}: ${macchine(l)}\nClienti: ${diClienti(l)}`, "## Messaggi", elenco(l)]);
    for (const { k, o, comp, l, titolo } of ricorrenti) {
      const matricole = [...new Set(l.flatMap(m => m.matricole ? m.matricole.split(", ") : []))].sort(), date = l.map(m => m.ricevuto_il).sort();
      const nClienti = new Set(l.map(m => m.cliente_id)).size;
      nota("problema", k, titolo, [
        `${link(nomeOggetto.get(o))} ha ${l.length} segnalazioni su ${link(comp)}, da ${nClienti} ${nClienti === 1 ? "cliente" : "clienti"}, tra il ${giorno(date[0])} e il ${giorno(date.at(-1))}.`,
        `Clienti: ${diClienti(l)}${matricole.length ? "\nMatricole: " + matricole.join(", ") : ""}`, "## Messaggi", elenco(l)]);
    }
    const piuCanali = perCanale.size > 1; // con un canale solo, dirlo non aggiunge niente
    if (piuCanali) for (const [c, l] of perCanale)
      nota("canale", c, c, [numeri(l), `Clienti: ${diClienti(l)}${chi(l)}\n${plurale}: ${macchine(l)}\nProblemi segnalati: ${sintomiDi(l)}`, "## Messaggi", elenco(l)]);
    const sezione = (tipo, titolo) => { const voci = note.filter(n => n.tipo === tipo).sort((a, b) => a.titolo.localeCompare(b.titolo, "it"));
      return `## ${titolo}\n\n${voci.map(n => "- " + link(n.titolo)).join("\n") || "Nessuna nota."}`; };
    nota("indice", "indice", "Indice", [`Second brain di ${A.nome}, costruito da ${messaggi.length} messaggi ${piuCanali ? `ricevuti da ${perCanale.size} canali` : A.canale}.`,
      sezione("problema", "Problemi ricorrenti"), sezione("sintomo", "Problemi segnalati"), ...(perSegn.size ? [sezione("segnalatore", segnalatoriN)] : []),
      sezione("cliente", "Clienti"), ...(piuCanali ? [sezione("canale", "Canali")] : []), sezione("tipo", tipiN), sezione("oggetto", plurale), sezione("componente", "Componenti")]);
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
      ...messaggi.map(m => ["messaggio", String(m.id), [m.cliente, m.segnalatore, ...m.oggetti.map(o => nomeOggetto.get(o)), ...m.tipi].filter(Boolean).join(" "), m.testo])]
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
    const piuCanali = new Set(cervello().messaggi.map(m => m.canale)).size > 1;
    for (const m of cervello().messaggi) {
      const c = nodo("cliente", m.cliente_id, m.cliente, m), capi = [c];
      if (m.segnalatore_id) { const s = nodo("segnalatore", m.segnalatore_id, m.segnalatore, m); capi.push(s); lega(s, c, m); }
      if (piuCanali) { const k = nodo("canale", m.canale, m.canale, m); capi.push(k); lega(k, c, m); }
      const tipi = new Map(m.tipi.map(t => [t, nodo("tipo", t, t, m)]));
      const problemi = ["sintomo", "componente"].filter(t => m.problema && m[t]).map(t => nodo(t, m[t], m[t], m));
      for (const o of m.oggetti) { const x = nodo("oggetto", o, nomeOggetto.get(o), m); capi.push(x); lega(c, x, m);
        lega(x, tipi.get(oggetti[o - 1].categoria), m); for (const p of problemi) lega(x, p, m); }
      capi.push(...tipi.values(), ...problemi);
      if (!m.oggetti.length) for (const p of problemi) lega(c, p, m);
      const mid = nodo("messaggio", m.id, "Messaggio " + m.id, m);
      for (const x of capi) lega(x, mid, m);
    }
    return { nodi: [...nodi.values()], legami: [...legami.values()].map(({ da, a, ids }) => ({ da, a, peso: ids.size, messaggi: [...ids].sort((x, y) => x - y) })) };
  }

  function csv() {
    const cella = v => { v = v == null ? "" : String(v); if (/^[=+\-@\t\r]/.test(v) && !/^\+[\d ]+$/.test(v)) v = "'" + v; return /[;"\n\r]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v; };
    return [["id", "ricevuto_il", nomi.segnalatore.singolare, "cliente", "contatto", "telefono", "testo", "categoria", "priorita", nomi.tipo.singolare, "problema segnalato", "componente", A.oggetto.plurale, "matricole", "motore", "corretta_a_mano", "canale"],
      ...ricevuti().map(m => { const c = contatto.get(m.contatto_id); return [m.id, m.ricevuto_il, m.segnalatore_id && c.nome, cliente.get(m.cliente_id).ragione_sociale, c.nome, c.telefono, m.testo, A.categorie[m.categoria].nome,
        m.priorita, [...new Set(m.oggetti.map(o => oggetti[o - 1].categoria))].join(", "), m.sintomo, m.componente, m.oggetti.map(o => nomeOggetto.get(o)).join(", "), m.matricole, m.motore, m.corretta_a_mano ? "sì" : "no", m.canale]; })]
      .map(r => r.map(cella).join(";")).join("\r\n");
  }

  /* --- richieste ------------------------------------------------------- */
  const leggi = {
    "/api/stato": () => ({
      web: true, ruolo: "standard", ambiente: { nome: A.nome, canale: A.canale, oggetto: A.oggetto },
      categorie: Object.fromEntries(Object.entries(A.categorie).map(([k, v]) => [k, { nome: v.nome, problema: v.problema }])),
      lessico: { oggetti: A.alias, nomi_ambigui: A.nomi_ambigui, tipi: A.alias_tipi || {}, sintomi: A.sintomi || [], componenti: A.componenti,
        clienti: Object.fromEntries(dati.clienti.filter(c => c.alias?.length).map(c => [c.id, c.alias])) },
      segnalatori: [...segnalatori].sort((a, b) => a - b),
      motori: { agente: { interno: { nome: "Analista interno", dove: "locale", nota: "" } }, analisi: { regole: { nome: "Regole dell'ambiente", dove: "locale", nota: "" } }, embedding: { parole: { nome: "Somiglianza di parole", dove: "locale", nota: "" } } },
      impostazioni: { agente: "interno", analisi: "regole", embedding: "parole" }, messaggi: ricevuti(), in_coda: inCoda().length, oggetti, contatti,
      clienti, connettori: statoConnettori(), schede: schedeGestionali(), agenti: A.agenti || {}, nomi, sintomi: sintomi.map(s => s[0]) }),
    "/api/grafo": grafo,
    "/api/note": () => ({ note: cervello().note }),
    "/api/cerca": q => ({ risultati: cerca((q.get("q") || "").slice(0, 300)) }),
    "/api/simili": q => ({ simili: simili(+q.get("id")) }),
    "/api/esporta.csv": () => ({ csv: csv() }),
  };
  const scrivi = {
    "/api/simula/prossimo": () => { const m = inCoda()[0]; if (m) ricevi(m); return { id: m?.id ?? null }; },
    "/api/simula/tutti": () => ({ ricevuti: riceviTutti() }),
    "/api/simula/ricomincia": () => { for (const m of [...prova, ...provaCanali]) schede.delete(m.id); return {}; },
    "/api/messaggi": d => {
      const testo = typeof d.testo === "string" ? d.testo.trim() : "";
      if (!testo || testo.length > 4000) errore("Scrivi un testo tra 1 e 4000 caratteri.");
      if (!contatto.has(d.contatto_id)) errore("Contatto sconosciuto.");
      if (d.canale != null && d.canale !== A.canale && !Object.values(nomeCanale).includes(d.canale)) errore("Canale sconosciuto.");
      const ora = new Date(), m = { id: Math.max(...tutti().map(x => x.id)) + 1, contatto_id: d.contatto_id, testo, canale: d.canale || A.canale,
        ricevuto_il: new Date(ora - ora.getTimezoneOffset() * 6e4).toISOString().slice(0, 19), origine: "manuale" };
      manuali.push(m); ricevi(m); return { id: m.id }; },
    "/api/connettori": d => {
      const c = statoConnettori().find(x => x.id === d.id);
      if (typeof d.acceso !== "boolean") errore("Connettore non valido.");
      if (!c || c.di_base || !c.esempi) errore("Questo connettore non ha dati di prova.");
      accesi = accesi.filter(x => x !== c.id).concat(d.acceso ? c.id : []);
      const suoi = provaCanali.filter(m => m.connettore === c.id).sort(ordine);
      if (d.acceso) suoi.filter(m => !schede.has(m.id)).forEach(ricevi); else suoi.forEach(m => schede.delete(m.id));
      return {}; },
    "/api/catalogazione": d => {
      const s = schede.get(d.id); if (!s) errore("Messaggio non trovato.");
      if (!A.categorie[d.categoria] || !PRIORITA.includes(d.priorita) || !d.oggetti.every(o => nomeOggetto.has(o)) ||
        (d.sintomo && !sintomi.some(x => x[0] === d.sintomo))) errore("Catalogazione non valida.");
      const testo = tutti().find(m => m.id === d.id).testo;
      const componente = A.categorie[d.categoria].usa_componente ? s.componente || trovaComponente(testo, d.categoria) : null;
      // sintomo: se manca si ricava dal testo, "" vuol dire da precisare.
      const sintomo = A.categorie[d.categoria].problema ? (d.sintomo ?? trovaSintomo(testo, d.categoria)) || null : null;
      schede.set(d.id, { ...s, componente, sintomo, categoria: d.categoria, priorita: d.priorita, oggetti: [...new Set(d.oggetti)], corretta_a_mano: true,
        oggetto_dal_contesto: s.oggetto_dal_contesto && new Set(d.oggetti).size === s.oggetti.length && s.oggetti.every(o => d.oggetti.includes(o)) }); return {}; },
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
