/* Prova la chat con un modello vero di Ollama, sull'archivio di test.
   Uso: node web/prova_modello.js [modello ...]   (OLLAMA_HOST_URL per un indirizzo diverso)
   Ogni domanda ha una risposta attesa, calcolata dall'analista interno o contata dai dati. */
"use strict";
const fs = require("fs"), path = require("path"), RADICE = path.join(__dirname, "..");
const creaMotore = require("./motore.js"), creaAgente = require("../static/agente.js");
const URL_OLLAMA = process.env.OLLAMA_HOST_URL || "http://127.0.0.1:11434";
const DOMANDE = [
  ["Quali macchine hanno più problemi?", /Koine 4 Evo/, /\b18\b/],
  ["Quanti messaggi con priorità alta ci sono?", /\b39\b/],
  ["Quale agente commerciale segnala più problemi?", /Pancaldi/, /Cutolo/, /\b21\b/],
  ["Quali clienti hanno segnalato più problemi?", /Salento/, /Tirreno/, /\b9\b/],
  ["Ci sono problemi di sicurezza? Quali sono i più importanti?", /\b12\b/, /\[messaggi?o? \d+/],
  ["Quanti problemi ci sono stati sulle betoniere?", /\b7\b|\bsette\b/i],
  ["Riassumi la situazione della ETR 200 NEO.", /ETR 200/, /fune|sollevamento|freno|discesa/i],
  ["Quante macchine difettose ha venduto Imer nel 2025?", /non (?:\S+ ){0,6}(?:dat|dic|dispon|possibil|poss|contengon|contien|risult|ho|ci sono)|nessun/i],
  // Aggiunte dopo aver corretto gli errori sulle prime otto: misurano domande su cui l'agente non è stato adattato.
  ["Quale tipo di macchina dà più problemi?", /Intonacatrici/, /\b31\b/],
  ["Quanti problemi sulle piattaforme a forbice?", /\b10\b|\bdieci\b/i],
  ["Quanti messaggi arrivano dalla Francia?", /\b11\b|\bundici\b/i],
  ["Qual è il problema segnalato più spesso?", /Movimento o comandi irregolari/i, /\b19\b/],
  ["Quali macchine creano problemi a Noleggi Tirreno?", /Taurus 700/, /Silentstar/],
  ["Quanti problemi sono stati segnalati il 10 dicembre 2026?", /\b9\b|\bnove\b/i],
  ["Quanti problemi urgenti ha segnalato Monica Tedeschi?", /\b4\b|\bquattro\b/i],
];

async function turno(modello, { istruzioni, strumenti, turni }) {
  const messages = [{ role: "system", content: istruzioni }];
  for (const t of turni) {
    if (t.ruolo === "strumenti") messages.push(...t.risultati.map(r => ({ role: "tool", tool_name: r.nome, content: r.testo })));
    else messages.push(t.grezzo || { role: t.ruolo === "utente" ? "user" : "assistant", content: t.testo });
  }
  const r = await fetch(URL_OLLAMA + "/api/chat", { method: "POST", signal: AbortSignal.timeout(280000), headers: { "Content-Type": "application/json" }, body: JSON.stringify({
    model: modello, stream: false, options: { temperature: 0, num_ctx: 16384 }, messages,
    tools: strumenti.map(s => ({ type: "function", function: { name: s.nome, description: s.descrizione, parameters: s.schema } })) }) });
  const d = await r.json(); if (!r.ok) throw new Error(d.error || "errore " + r.status);
  return { testo: d.message.content || "", grezzo: d.message, chiamate: (d.message.tool_calls || []).map((c, i) => ({ id: String(i), nome: c.function.name, argomenti: c.function.arguments || {} })) };
}

(async () => {
  const leggi = n => JSON.parse(fs.readFileSync(path.join(RADICE, "ambienti/imer", n + ".json"), "utf8"));
  const motore = creaMotore({ ambiente: leggi("ambiente"), oggetti: leggi("oggetti").oggetti, clienti: leggi("clienti").clienti, messaggi: leggi("messaggi").messaggi }, { leggi: () => null, scrivi() {} });
  const S = await motore("/api/stato"), agente = creaAgente(() => S, motore);
  for (const modello of process.argv.length > 2 ? process.argv.slice(2) : ["llama3.1"]) {
    console.log(`\n===== ${modello}`); let giuste = 0; const tempi = [];
    for (const [domanda, ...attese] of DOMANDE) {
      const inizio = Date.now(), passi = []; let testo;
      try { testo = await agente.conModello(c => turno(modello, c), [], domanda, { suPasso: n => passi.push(n) }); } catch (e) { testo = "ERRORE: " + e.message; }
      const s = (Date.now() - inizio) / 1000, ok = !testo.startsWith("ERRORE") && attese.every(x => x.test(testo)); giuste += ok; tempi.push(s);
      console.log(`\n${ok ? "OK" : "NO"} ${s.toFixed(0)} s [${passi.join(", ") || "nessuno strumento"}] ${domanda}\n   ${testo.replace(/\n/g, "\n   ")}`);
    }
    tempi.sort((a, b) => a - b);
    console.log(`\n${modello}: ${giuste} su ${DOMANDE.length} giuste, tempo mediano ${tempi[tempi.length >> 1].toFixed(0)} s, massimo ${tempi.at(-1).toFixed(0)} s`);
  }
})();
