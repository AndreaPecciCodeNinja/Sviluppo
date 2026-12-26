"use strict";
/* Chat con l'agente. L'analista interno risponde da solo; un modello, se scelto, usa gli strumenti di agente.js. */
const CH={giri:[],prima:null,ferma:null,motore:null,campione:null,cercato:false,hub:null,cercatoHub:false,attesa:null};
const STRUMENTO={conta_messaggi:"Conto i messaggi",leggi_messaggi:"Leggo i messaggi",analizza:"Analizzo i dati",problemi_ricorrenti:"Cerco i problemi ricorrenti",cerca:"Cerco nel second brain",leggi_nota:"Leggo una nota"};
const motoreChat=()=>S.web?CH.motore||"interno":S.impostazioni.agente;
// Quale modello risponde davvero quando è scelta la voce automatica. Nell'Hub la regola è quella scritta in Impostazioni.
const veroMotore=m=>m!=="automatico"?m:S.web?scegliModello(PROVA_M.messaggi,PROVA_M.soglia,PROVA_M.pochi,PROVA_M.molti,PROVA_M.cloud).motore:S.modelli.motore;

/* Nella versione web aperta dentro Claude si può usare Claude, con l'account di chi guarda. */
async function cercaClaude(){if(CH.cercato||!S.web||!window.claude?.use)return;CH.cercato=true;
  try{const c=await window.claude.use("sample");if(c&&(await c.limits()).tools){CH.campione=c;if(vista==="chat")motoriChat()}}catch{}}
async function chiediClaude(domanda,storia,segna){
  const s=ag().strumenti().map(t=>({...t,execute:async i=>{segna(t.name);
    // Un errore torna al modello, che può correggere la richiesta.
    try{const r=JSON.stringify(await t.execute(i||{}));return r.length>30000?r.slice(0,30000)+"… (tagliato)":r}catch(e){return"Errore: "+e.message}}}));
  const turni=[{role:"user",content:ag().istruzioni()},{role:"assistant",content:"D'accordo. Quale domanda hai?"},...storia.map(t=>({role:t.ruolo==="utente"?"user":"assistant",content:t.testo})),{role:"user",content:domanda}];
  try{return(await CH.campione(turni,{tools:s,signal:CH.ferma.signal,cache:false})).text}
  catch(e){const c=e?.code;if(["not_granted","sampling_disabled","capability_disabled"].includes(c)){CH.campione=null;CH.motore="interno";throw new Error("Claude non è disponibile in questa pagina. Ho rimesso l'analista interno.")}
    throw new Error(c==="cancelled"?"Interrotto.":c==="rate_limited"?"Hai raggiunto il limite di richieste a Claude. Riprova più tardi.":c==="refused"?"Claude non ha voluto rispondere a questa domanda.":"Claude non ha risposto. Riprova.")}}

/* Nell'Hub della suite si sceglie tra Ollama sul computer dell'Hub, Claude e ChatGPT, solo per chi ha fatto l'accesso.
   Le chiavi dei servizi in cloud stanno sull'Hub: qui arriva solo se ci sono. */
const ROTTA_HUB="/api/textradar/agente";
async function cercaHub(){if(CH.cercatoHub||!S.web||!location.pathname.startsWith("/textradar/"))return;CH.cercatoHub=true;
  try{const r=await fetch(ROTTA_HUB,{cache:"no-store"}),d=await r.json();if(r.ok&&d.motori){CH.hub=d.motori;if(vista==="chat")motoriChat()}}catch{}}
async function turnoHub(motore,corpo){
  let r;try{r=await fetch(ROTTA_HUB,{method:"POST",signal:CH.ferma.signal,headers:{"Content-Type":"application/json"},body:JSON.stringify({motore,...corpo})})}
  catch{throw new Error("L'Hub non risponde. Riprova tra poco.")}
  // Con la sessione scaduta l'Hub rimanda alla pagina di accesso, che non è JSON.
  const d=await r.json().catch(()=>({errore:r.redirected?"L'accesso all'Hub è scaduto. Rientra e riprova.":"L'Hub non ha risposto come previsto. Riprova."}));
  if(!r.ok||!Array.isArray(d.chiamate))throw new Error(d.errore||"L'Hub non ha risposto come previsto. Riprova.");return d}

const testoDi=g=>g.modello??[g.r.capito&&`(${g.r.capito})`,...g.r.testo,...(g.r.voci?.righe||[]).map(([k,n])=>`- ${k}: ${n}`)].filter(Boolean).join("\n");
async function invia(domanda,pronta){
  domanda=domanda.trim();if(!domanda||CH.ferma)return;
  const m=pronta?"interno":motoreChat(),g={domanda,motore:veroMotore(m),passi:[]},prima=CH.prima;
  // Al modello arrivano le ultime domande e risposte come testo.
  const storia=CH.giri.filter(x=>x.r||x.modello).slice(-6).flatMap(x=>[{ruolo:"utente",testo:x.domanda},{ruolo:"agente",testo:testoDi(x)}]);
  CH.giri.push(g);CH.ferma=new AbortController();disChat();
  try{
    if(m==="interno"){g.r=pronta?ag().esegui({testo:domanda,...pronta}):await ag().rispondi(domanda,prima);if(!["saluto","grazie","aiuto"].includes(g.r.domanda.intento))CH.prima=g.r.domanda}
    else{const segna=n=>{g.passi.push(n);disChat()};
      g.modello=(m==="claude"&&CH.campione?await chiediClaude(domanda,storia,segna):await ag().conModello(S.web?c=>turnoHub(g.motore,c):c=>api("/api/agente",c,CH.ferma.signal),storia,domanda,{suPasso:segna,segnale:CH.ferma.signal}))}
  }catch(e){g.errore=CH.ferma.signal.aborted?"Interrotto.":e.message}
  CH.ferma=null;const a=CH.attesa;CH.attesa=null;disChat();if(a)invia(...a)}
// Una domanda che parte da un grafico: i filtri sono già esatti.
function chiediPronta(titolo,q){apri("chat");if(CH.ferma){CH.attesa=[titolo,q];disChat()}else invia(titolo,q)}

function scrittura(righe){const f=[];let ul=null;const riga=t=>t.split(/(\*\*[^*]+\*\*|\[messaggi?o? [\d, e]+\])/g).flatMap(p=>{if(/^\*\*[^*]+\*\*$/.test(p))return el("b",{},p.slice(2,-2));if(/^\[messagg/.test(p)){const n=ag().citati(p);if(n.length)return n.flatMap((i,j)=>[j?", ":"",el("button",{class:"testo cita",onclick:()=>apriMessaggio(i)},"messaggio "+i)])}return p});
  for(const t of righe){if(/^\s*[-•*] /.test(t)){if(!ul)f.push(ul=el("ul"));ul.append(el("li",{},riga(t.replace(/^\s*[-•*] /,""))));continue}ul=null;if(t.trim())f.push(el("p",{},riga(t.replace(/^#+ /,""))))}return f}

function rispostaInterna(g){const r=g.r,A=ag(),drill=(titolo,extra)=>chiediPronta(titolo,{intento:"elenco",filtri:{...(r.domanda.filtri||{}),...extra}}),f=[...scrittura(r.testo)];
  if(r.voci){const{dim,righe,altri}=r.voci;f.push(el("div",{class:"grafico-c"},barreD(righe,{nome:k=>A.etichetta(dim,k),limite:20,vai:k=>drill(A.etichetta(dim,k),{[dim]:[k]}),suggerisci:(k,n)=>`${A.etichetta(dim,k)}: ${n}`}),altri?el("p",{class:"muto"},altri===1?"e un'altra voce":`e altre ${altri}`):""))}
  if(r.tabella?.chiavi){const{a,b,chiavi}=r.tabella;f.push(calore(chiavi,{a,b,vai:(x,y)=>drill(`${A.etichetta(a,x)}, ${A.etichetta(b,y)}`,{[a]:[x],[b]:[y]})}))}
  else if(r.tabella)f.push(el("div",{class:"tabella"},el("table",{},el("thead",{},el("tr",{},r.tabella.colonne.map(c=>el("th",{scope:"col"},c)))),el("tbody",{},r.tabella.righe.map(x=>el("tr",{},x.map((c,i)=>i?el("td",{class:typeof c==="number"?"n":null},c):el("th",{scope:"row"},c))))))));
  if(r.serie){const{passo,campo,righe}=r.serie;f.push(el("div",{class:"grafico-c"},colonne(righe,{passo,parti:[[campo,campo==="tutti"?"Messaggi":"Problemi","barra"]],vai:x=>drill(A.etichetta(passo,x.k),{[passo]:[x.k]})})))}
  if(r.noteTrovate?.length)f.push(el("p",{},"Note: ",r.noteTrovate.flatMap((n,i)=>[i?", ":"",el("button",{class:"testo",onclick:()=>apriNota(n.id)},n.titolo)])));
  if(r.messaggi.length)f.push(elencoCitati(r.messaggi,r.mostra||3,r.titolo));
  const righe=[r.capito&&el("p",{},"Ho capito: "+r.capito+"."),...r.note.map(n=>el("p",{},n))].filter(Boolean);if(righe.length)f.push(el("div",{class:"piccolo"},righe));
  return f}
function elencoCitati(ids,n,titolo){const z=el("div",{class:"cartine"}),dis=q=>z.replaceChildren(titolo?el("p",{class:"muto"},titolo):"",...ids.slice(0,q).filter(i=>S._msg.has(i)).map(i=>cartaMessaggio(S._msg.get(i))),ids.length>q?el("button",{class:"testo",onclick:()=>dis(q+20)},ids.length-q>20?"Mostra altri 20":ids.length-q===1?"Mostra l'altro messaggio":`Mostra gli altri ${ids.length-q}`):"");dis(n);return z}
function rispostaModello(g){const c=ag().citati(g.modello);return[...scrittura(g.modello.split("\n")),c.length?el("details",{},el("summary",{},c.length===1?"Il messaggio citato":`I ${c.length} messaggi citati`),elencoCitati(c,10)):"",el("div",{class:"piccolo"},el("p",{},`Risposta di ${nomeMotore(g.motore)}. Può sbagliare: controlla i messaggi citati.`))]}
const nomeMotore=k=>k==="automatico"?nomeMotore(veroMotore(k)):S.motori.agente[k]?.nome||CH.hub?.[k]?.nome||MODELLI[k];

function disChat(){
  const z=$("#giri"),ultimo=CH.giri.at(-1);
  z.replaceChildren(...(CH.giri.length?CH.giri.map(g=>{if(g._el&&!(g===ultimo))return g._el;
    const corpo=g.errore?[el("p",{class:"errore"},g.errore)]:g.r?rispostaInterna(g):g.modello!=null?rispostaModello(g):[el("p",{class:"muto",role:"status"},(g.passi.length?STRUMENTO[g.passi.at(-1)]||"Lavoro sui dati":"Ci penso")+"…")];
    const e=el("div",{class:"giro"},el("p",{class:"domanda"},g.domanda),el("div",{class:"risposta"},corpo));if(g.r||g.modello!=null||g.errore)g._el=e;return e})
    :[el("div",{class:"benvenuto"},el("h2",{},"Chiedi al second brain"),el("p",{class:"muto"},"Fai una domanda con parole tue. Le risposte vengono dai messaggi catalogati e li citano."),el("div",{class:"spunti"},ag().esempi().map(t=>el("button",{onclick:()=>invia(t)},t))))]));
  const s=ultimo?.r?.suggerimenti||[];$("#seguiti").replaceChildren(...(CH.ferma?CH.attesa?[el("p",{class:"muto",role:"status"},`Subito dopo questa risposta: ${CH.attesa[0]}`)]:[]:s.map(t=>el("button",{onclick:()=>invia(t)},t))));
  const b=$("#domanda button");b.textContent=CH.ferma?"Interrompi":"Chiedi";b.className=CH.ferma?"":"primo";
  if(vista==="chat")motoriChat();
  $("#pulisci").hidden=!CH.giri.length||!!CH.ferma;
  const e=z.lastElementChild;if(CH.giri.length&&e&&vista==="chat"){if(z.scrollHeight>z.clientHeight+1)z.scrollTop+=e.getBoundingClientRect().top-z.getBoundingClientRect().top-12;else if(innerWidth<=980)e.scrollIntoView({block:"start"})}}
// Le voci che si possono scegliere. Quelle non pronte si vedono lo stesso, con il motivo.
const NEL_HUB=(nome,dove)=>({nome,dove,pronto:false,manca:"solo nell'Hub"});
// La scelta automatica è pronta solo se lo è il modello che userebbe adesso.
function conAutomatica(voci){const k=veroMotore("automatico"),v=voci[k];
  return{...voci,automatico:{nome:"Scelta automatica",dove:"automatico",...(v&&v.pronto!==false?{}:{pronto:false,manca:v?`${v.nome}: ${v.manca}`:`${MODELLI[k]} non c'è nell'Hub`})}}}
function vociChat(){if(!S.web)return conAutomatica(Object.fromEntries(Object.entries(S.motori.agente).map(([k,v])=>[k,v.dove==="cloud"&&!S.modelli.cloud&&k!==S.impostazioni.agente?{...v,pronto:false,manca:"permetti il cloud in Impostazioni"}:v])));
  const h=CH.hub||{ollama:NEL_HUB("Ollama locale","locale"),claude:NEL_HUB("Claude","cloud"),openai:NEL_HUB("ChatGPT","cloud")};
  const voci={interno:S.motori.agente.interno,...h,...(CH.campione?{claude:{nome:"Claude",dove:"cloud"}}:{})};return CH.hub?conAutomatica(voci):voci}
function motoriChat(){const voci=vociChat(),m=motoreChat(),vero=veroMotore(m),dove=IN_CLOUD.includes(vero)?"cloud":"locale",z=$("#motore-chat");
  z.replaceChildren(el("label",{htmlFor:"scegli-motore"},"Risponde"),el("select",{id:"scegli-motore",disabled:!!CH.ferma,onchange:prova(async e=>{const v=e.target.value;if(S.web)CH.motore=v;else{try{await api("/api/impostazioni",{chiave:"agente",valore:v})}finally{await carica()}}motoriChat()})},Object.entries(voci).map(([k,v])=>el("option",{value:k,selected:k===m,disabled:v.pronto===false},v.pronto===false?`${v.nome} (${v.manca})`:v.nome))),
    el("span",{class:"muto"},(voci[m]?.pronto===false?`Non disponibile (${voci[m].manca}): scegli un altro modello. `:"")+(m==="automatico"?`Adesso: ${nomeMotore(m)}. `:"")+(dove==="cloud"?(m==="claude"&&CH.campione?"Usa il tuo account Claude. Domande e messaggi vengono inviati a Claude.":S.web?`In cloud: questa chat e i messaggi letti per rispondere vengono inviati ${vero==="openai"?"a OpenAI":"ad Anthropic"}.`:"In cloud: domande e messaggi escono da questo computer."):vero!=="interno"?"In locale: domande e messaggi restano "+(S.web?"sul computer dell'Hub.":"su questo computer.")+" La prima risposta può essere lenta.":"Niente esce da "+(S.web?"questa pagina.":"questo computer."))))}
function vChat(){cercaClaude();cercaHub();disChat()}
function avviaChat(){const a=$("#domanda textarea");
  $("#domanda").onsubmit=e=>{e.preventDefault();if(CH.ferma)return CH.ferma.abort();const t=a.value;if(!t.trim())return;a.value="";invia(t)};
  a.onkeydown=e=>{if(e.key==="Enter"&&!e.shiftKey&&!e.isComposing){e.preventDefault();if(!CH.ferma)$("#domanda").requestSubmit()}};
  $("#pulisci").onclick=()=>{CH.giri=[];CH.prima=null;disChat();a.focus()}}
