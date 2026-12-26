"use strict";
/* Dashboard di analisi. Tutti i calcoli arrivano da agente.js, gli stessi della chat. */
let AG=null;const ag=()=>AG||=creaAgente(()=>S,api);
const DASH={panoramica:"Panoramica",macchine:null,agenti:null,clienti:"Clienti",urgenze:"Urgenze"};
const D={scheda:"panoramica",periodo:"",tipo:"",segnalatore:"",cliente:"",canale:""},FILTRID=["periodo","tipo","segnalatore","cliente","canale"];
const pct=x=>Math.round(x*100)+"%",plur=(n,a,b)=>`${n} ${n===1?a:b}`;

/* suggerimento che segue il segno, con il mouse e con la tastiera */
function punta(e,testo){let t=$("#punta");if(!t)document.body.append(t=el("div",{id:"punta",role:"presentation"}));if(!testo)return t.hidden=true;
  t.hidden=false;t.textContent=testo;const r=e.currentTarget.getBoundingClientRect(),w=t.offsetWidth,h=t.offsetHeight;
  t.style.left=Math.max(6,Math.min(innerWidth-w-6,r.left+r.width/2-w/2))+"px";t.style.top=(r.top-h-8>4?r.top-h-8:r.bottom+8)+"px"}
const conPunta=testo=>({onpointerenter:e=>punta(e,testo),onpointerleave:e=>punta(e),onfocus:e=>punta(e,testo),onblur:e=>punta(e)});

/* finestra con i messaggi che stanno dietro a un numero */
function cartaMessaggio(m,prima=()=>{}){const fermo=soloLettura();return el(fermo?"div":"button",{class:fermo?"cartina ferma":"cartina",onclick:fermo?null:()=>{prima();apriMessaggio(m.id)}},el("span",{class:"su"},el("b",{},cli(m)),el("time",{},data(m.ricevuto_il))),seg(m)&&el("span",{class:"muto"},"Segnalato da "+seg(m)),el("span",{class:"testo-m"},m.testo),el("span",{class:"giu"},etichette(m)))}
function dettaglio(titolo,ms,domanda){
  $("#dettaglio")?.remove();const l=[...ms].reverse(),lista=el("div"),d=el("dialog",{id:"dettaglio","aria-label":titolo}),chiudi=()=>d.close();let n=20;
  const dis=()=>lista.replaceChildren(...l.slice(0,n).map(m=>cartaMessaggio(S._msg.get(m.id),chiudi)),l.length>n?el("button",{class:"testo",onclick:()=>{n+=50;dis()}},`Mostra altri ${Math.min(50,l.length-n)}`):"");dis();
  d.append(el("div",{class:"capo-d"},el("div",{},el("h2",{},titolo),el("div",{class:"muto"},plur(l.length,"messaggio","messaggi")+", dal più recente")),el("button",{onclick:chiudi},"Chiudi")),
    domanda&&!soloLettura()?el("p",{},el("button",{onclick:()=>{chiudi();chiediPronta(titolo,domanda)}},"Analizza nella chat")):"",lista);
  d.onclick=e=>{if(e.target===d)chiudi()};d.onclose=()=>d.remove();document.body.append(d);punta();d.showModal()}

/* grafici */
function tacche(max){if(max<=4)return Array.from({length:max+1},(_,i)=>i);const g=10**Math.floor(Math.log10(max/4)),p=[1,2,5,10].map(x=>x*g).find(x=>max/x<=4),passo=Math.max(1,p);return Array.from({length:Math.ceil(max/passo)+1},(_,i)=>i*passo)}
/* Colonne nel tempo. parti: [[campo, nome, colore]] impilate dal basso. */
function colonne(righe,{passo,parti,vai}){
  const tot=r=>parti.reduce((t,[c])=>t+r[c],0),assi=tacche(Math.max(1,...righe.map(tot))),cima=assi.at(-1),A=ag(),ogni=Math.ceil(righe.length/7),nome=r=>A.etichetta(passo,r.k);
  const testo=r=>`${nome(r)}: ${tot(r)}${parti.length>1?` (${parti.map(([c,n])=>`${n.toLowerCase()} ${r[c]}`).join(", ")})`:""}`;
  return el("div",{class:"colonne"},parti.length>1&&legendaC(parti),
    el("div",{class:"area"},assi.map(a=>el("div",{class:"tacca",style:`bottom:${a/cima*100}%`},el("span",{},a))),
      el("div",{class:"pali"},righe.map(r=>el("button",{class:"palo","aria-label":testo(r)+". Apri i messaggi",disabled:!tot(r),onclick:()=>vai(r),...conPunta(testo(r))},
        el("span",{class:"pila",style:`height:${tot(r)/cima*100}%`},[...parti].reverse().map(([c,,col])=>r[c]?el("i",{style:`flex:${r[c]};background:var(--${col})`}):null)))))),
    el("div",{class:"piedi","aria-hidden":"true"},righe.map((r,i)=>el("span",{},i%ogni===0?(passo==="giorno"?A.breve(r.k):passo==="settimana"?"dal "+A.breve(r.k):nome(r).slice(0,3)):""))),
    el("details",{},el("summary",{},"Vedi i numeri"),el("div",{class:"tabella"},el("table",{},el("thead",{},el("tr",{},el("th",{scope:"col"},cap(passo)),parti.map(p=>el("th",{scope:"col"},p[1])))),el("tbody",{},righe.map(r=>el("tr",{},el("td",{},nome(r)),parti.map(([c])=>el("td",{class:"n"},r[c])))))))))}
const legendaC=parti=>el("div",{class:"legenda"},parti.map(([,n,c])=>el("span",{},el("i",{style:`background:var(--${c})`}),n)));
/* Barre orizzontali. voci: [[chiave, numero, parteAlta]]. La parte alta è a sinistra, in rosso. */
function barreD(voci,{nome=k=>k,vai,limite=8,max,valore=n=>n,colore="barra",suggerisci}){
  const M=max||Math.max(1,...voci.map(v=>v[1])),z=el("div",{class:"barreD"});
  const dis=n=>z.replaceChildren(...voci.slice(0,n).map(([k,q,a])=>{const t=suggerisci?suggerisci(k,q,a):`${nome(k)}: ${q}${a!=null?`, di cui ${a} con priorità alta`:""}`;
    return el("button",{class:"rigaD","aria-label":t+". Apri i messaggi",onclick:()=>vai(k),...conPunta(t)},el("span",{class:"nomeD"},nome(k)),el("span",{class:"pista"},a>0&&el("i",{style:`width:${a/M*100}%;background:var(--alta-g)`}),q-(a||0)>0&&el("i",{style:`width:${(q-(a||0))/M*100}%;background:var(--${colore})`}),el("em",{},valore(q))))}),
    voci.length>n?el("button",{class:"testo",onclick:()=>dis(voci.length)},`Mostra tutti e ${voci.length}`):"");dis(limite);return z}
/* Tabella colorata: più scuro, più segnalazioni. */
function calore(t,{a,b,vai}){const A=ag(),max=Math.max(1,...t.celle.flat());
  return el("div",{class:"tabella calore"},el("table",{},el("thead",{},el("tr",{},el("th",{}),t.colonne.map(c=>el("th",{scope:"col"},A.etichetta(b,c))))),el("tbody",{},t.righe.map((r,i)=>el("tr",{},el("th",{scope:"row"},A.etichetta(a,r)),t.celle[i].map((n,j)=>{const q=Math.round(n/max*62),s=`${A.etichetta(a,r)}, ${A.etichetta(b,t.colonne[j])}: ${n}`;
    return el("td",{},n?el("button",{class:"cella",style:`background:color-mix(in srgb,var(--barra) ${q+8}%,var(--carta))`,"aria-label":s+". Apri i messaggi",onclick:()=>vai(r,t.colonne[j]),...conPunta(s)},n):el("span",{class:"cella muto"},"0"))}))))))}
const riquadro=(titolo,sotto,corpo,largo)=>el("section",{class:largo?"riquadro largo":"riquadro"},el("h3",{},titolo),sotto&&el("p",{class:"muto"},sotto),corpo);
const numeriD=l=>el("div",{class:"numeriD"},l.map(([n,t,nota,vai])=>el(vai?"button":"div",{class:"numeroD",onclick:vai},el("span",{},t),el("b",{},n),nota&&el("span",{class:"muto"},nota))));

/* pagina */
function filtriDash(){const f={};if(D.periodo){const o=ag().dati().oggi;f.dal=ag().piu(o,1-D.periodo);f.al=o}for(const k of FILTRID.slice(1))if(D[k])f[k]=[D[k]];return f}
function vDashboard(){
  const A=ag(),N=A.dati().nomi,tutti=A.dati().messaggi,z=$("#v-dashboard"),nomiS={...DASH,macchine:cap(N.oggetto[1]),agenti:cap(N.segnalatore[1])};if(!tutti.some(m=>m.v.segnalatore.length)){delete nomiS.agenti;if(D.scheda==="agenti")D.scheda="panoramica"}
  if(!A.dati().piuCanali)D.canale="";
  const scegli=(k,prima,voci)=>{if(D[k]&&!voci.some(v=>v[0]===D[k]))D[k]="";return el("select",{"aria-label":prima,onchange:e=>{D[k]=e.target.value;vDashboard()}},el("option",{value:""},prima),voci.map(([v,t])=>el("option",{value:v,selected:v===D[k]},t)))};
  const nomi=dim=>A.raggruppa(tutti,dim).map(x=>[x[0],x[0]]).sort((a,b)=>a[1].localeCompare(b[1],"it")),f=filtriDash(),ms=A.applica(f),attivi=FILTRID.some(k=>D[k]);
  const testa=[el("div",{class:"schede",role:"tablist","aria-label":"Dashboard"},Object.entries(nomiS).map(([k,t])=>el("button",{role:"tab","aria-selected":String(k===D.scheda),onclick:()=>{D.scheda=k;vDashboard();z.scrollTop=0}},t))),
    el("div",{class:"filtriD"},scegli("periodo","Tutto il periodo",[["7","Ultimi 7 giorni"],["14","Ultimi 14 giorni"],["30","Ultimi 30 giorni"]]),scegli("tipo","Ogni "+N.tipo[0],nomi("tipo")),nomiS.agenti&&scegli("segnalatore","Ogni "+N.segnalatore[0],nomi("segnalatore")),scegli("cliente","Ogni cliente",nomi("cliente")),A.dati().piuCanali&&scegli("canale","Ogni canale",nomi("canale")),
      attivi&&el("button",{class:"testo",onclick:()=>{for(const k of FILTRID)D[k]="";vDashboard()}},"Togli i filtri"),
      el("span",{class:"muto spinto"},tutti.length?`Periodo contato fino all'ultimo messaggio, ${A.giornoIt(A.dati().oggi)}`:""))];
  punta();if(!ms.length)return z.replaceChildren(...testa,el("p",{class:"vuoto"},tutti.length?"Nessun messaggio con questi filtri.":"Nessun messaggio ricevuto. Premi Simula ricezione per farli arrivare."));
  z.replaceChildren(...testa,...VISTED[D.scheda](contesto(A,N,f,ms)))}

function contesto(A,N,f,ms){
  const p=A.problemi(ms),alta=A.alte(ms),qui=(titolo,l,extra)=>dettaglio(titolo,l,{intento:"riassunto",filtri:{...f,...extra}});
  const barreDi=(dim,base=p,opz={})=>{const v=A.raggruppa(base,dim).map(([k,n])=>[k,n,A.alte(base.filter(m=>m.v[dim].includes(k))).length]);
    return v.length?barreD(v,{nome:k=>A.etichetta(dim,k),vai:k=>qui(A.etichetta(dim,k),base.filter(m=>m.v[dim].includes(k)),{[dim]:[k],...(base===p?{problemi:true}:{})}),...opz}):el("p",{class:"muto"},"Nessun dato con questi filtri.")};
  const mappa=(a,b,base=p,r=10,c=8)=>{const t=A.incrocio(base,a,b,r,c);if(!t.righe.length||!t.colonne.length)return el("p",{class:"muto"},"Nessun dato con questi filtri.");return calore(t,{a,b,vai:(x,y)=>qui(`${x}, ${y}`,base.filter(m=>m.v[a].includes(x)&&m.v[b].includes(y)),{[a]:[x],[b]:[y],problemi:true})})};
  const giorni=(new Date(f.al||A.dati().oggi)-new Date(f.dal||A.dati().messaggi[0].giorno))/864e5+1,passo=giorni>120?"mese":giorni>45?"settimana":"giorno";
  const tempo=(base,parti)=>colonne(A.serie(base,passo,f.dal,f.al).map(r=>({...r,resto:r.problemi-r.alta})),{passo,parti,vai:r=>{const l=base.filter(m=>m.v[passo].includes(r.k)&&m.problema);qui(A.etichetta(passo,r.k),l,{dal:l[0].giorno,al:l.at(-1).giorno,problemi:true})}});
  const T=A.tendenza(ms,f);
  return{A,N,f,ms,p,alta,qui,barreDi,mappa,tempo,T,passo,unici:(l,dim)=>new Set(l.flatMap(m=>m.v[dim])).size}}
const ROSSO=["alta","Priorità alta","alta-g"],BLU=["resto","Altre priorità","barra"];
const nota2=x=>x.T?`${x.T.prima} nei 7 giorni prima`:null;
function tabellaDi(x,dim,righe,colonne){return el("div",{class:"tabella"},el("table",{},el("thead",{},el("tr",{},colonne.map(c=>el("th",{scope:"col"},c[0])))),el("tbody",{},righe.map(k=>{const l=x.ms.filter(m=>m.v[dim].includes(k)),p=x.A.problemi(l);return el("tr",{},colonne.map(([,f],i)=>i?el("td",{class:typeof f(l,p)==="number"?"n":null},f(l,p)):el("td",{},el("button",{class:"testo",onclick:()=>x.qui(k,l,{[dim]:[k]})},el("b",{},k)))))}))))}
const primoDi=(x,l,dim)=>{const v=x.A.raggruppa(l,dim)[0];return v?`${v[0]} (${v[1]})`:"nessuno"};

const VISTED={
  panoramica:x=>[numeriD([[x.ms.length,"Messaggi",`${x.unici(x.ms,"cliente")} clienti`],[x.p.length,"Problemi",pct(x.p.length/x.ms.length)+" dei messaggi",()=>x.p.length&&x.qui("Problemi",x.p,{problemi:true})],[x.alta.length,"Con priorità alta",x.p.length?pct(x.alta.length/x.p.length)+" dei problemi":null,()=>x.alta.length&&x.qui("Priorità alta",x.alta,{priorita:["alta"],problemi:true})],...(x.T?[[x.T.ora,"Problemi negli ultimi 7 giorni",nota2(x)]]:[])]),
    el("div",{class:"griglia"},riquadro("Problemi nel tempo",`Per ${x.passo}, secondo la priorità.`,x.tempo(x.p,[ROSSO,BLU]),true),
      riquadro("In evidenza","Quello che si nota nei dati filtrati.",(l=>l.length?el("ul",{class:"evidenze"},l.map(s=>el("li",{},el("button",{onclick:()=>dettaglio(s.testo.replaceAll("**","").split(/: | è /)[0],s.ms)},grassetti(s.testo))))):el("p",{class:"muto"},"Troppo pochi problemi per trarne qualcosa."))(x.A.segnali(x.ms,x.f))),
      riquadro("Di cosa parlano i messaggi","Tutti i messaggi, per categoria.",x.barreDi("categoria",x.ms)),
      riquadro("Problemi più segnalati",null,x.barreDi("sintomo")),riquadro("Problemi per "+x.N.tipo[0],null,x.barreDi("tipo")),x.A.dati().piuCanali?riquadro("Messaggi per canale","Da dove arrivano i messaggi.",x.barreDi("canale",x.ms)):null)],
  macchine:x=>{const r=x.A.ricorrenti(x.p);return[numeriD([[x.unici(x.p,"oggetto"),cap(x.N.oggetto[1])+" con problemi",`su ${S.oggetti.length} a catalogo`],[x.unici(x.p,"tipo"),cap(x.N.tipo[1])+" con problemi"],[r.length,"Problemi ricorrenti",`stessa ${x.N.oggetto[0]} e stesso componente`]]),legendaC([ROSSO,BLU]),
    el("div",{class:"griglia"},riquadro(`${cap(x.N.tipo[0])} e problema segnalato`,"Più il colore è pieno, più segnalazioni ci sono. Sono mostrati i valori più frequenti.",x.mappa("tipo","sintomo"),true),
      riquadro(`Le ${x.N.oggetto[1]} più segnalate`.replace(/^Le (?!macchine|stanze)/,""),"Numero di segnalazioni, non tasso di guasto.",x.barreDi("oggetto")),riquadro("Componenti coinvolti",`${x.p.filter(m=>!m.v.componente.length).length} problemi non nominano un componente.`,x.barreDi("componente")),
      riquadro("Problemi ricorrenti","Almeno due segnalazioni per la stessa coppia.",r.length?el("div",{class:"tabella"},el("table",{},el("thead",{},el("tr",{},[cap(x.N.oggetto[0]),"Componente","Segnalazioni","Clienti","Ultima"].map(t=>el("th",{scope:"col"},t)))),el("tbody",{},r.slice(0,12).map(y=>el("tr",{},el("td",{},el("button",{class:"testo",onclick:()=>x.qui(`${y.oggetto}, ${y.componente}`,y.ms,{oggetto:[y.oggetto],componente:[y.componente],problemi:true})},el("b",{},y.oggetto))),el("td",{},y.componente),el("td",{class:"n"},y.ms.length),el("td",{},y.clienti.join(", ")),el("td",{class:"n"},x.A.giornoIt(y.ms.at(-1).giorno))))))):el("p",{class:"muto"},"Nessuno con questi filtri."),true))]},
  agenti:x=>{const l=x.ms.filter(m=>m.v.segnalatore.length),p=x.A.problemi(l),nomi=x.A.raggruppa(l,"segnalatore").map(v=>v[0]);if(!l.length)return[el("p",{class:"vuoto"},`Nessuna segnalazione degli ${x.N.segnalatore[1]} con questi filtri.`)];
    return[numeriD([[p.length,"Problemi segnalati",`da ${plur(nomi.length,...x.N.segnalatore)}`],[x.A.alte(l).length,"Con priorità alta",p.length?pct(x.A.alte(l).length/p.length)+" dei problemi":null],[x.unici(l,"cliente"),"Clienti seguiti"],[x.unici(l,"oggetto"),cap(x.N.oggetto[1])+" segnalate"]]),
      el("div",{class:"griglia"},riquadro("Problemi per "+x.N.segnalatore[0],null,x.barreDi("segnalatore",p)),riquadro("Problemi nel tempo",`Segnalati dagli ${x.N.segnalatore[1]}, per ${x.passo}.`,x.tempo(p,[ROSSO,BLU])),
        riquadro(`${cap(x.N.segnalatore[0])} e ${x.N.tipo[0]}`,"Più il colore è pieno, più segnalazioni ci sono. Sono mostrati i valori più frequenti.",x.mappa("segnalatore","tipo",p),true),
        riquadro("Riepilogo",null,tabellaDi(x,"segnalatore",nomi,[[cap(x.N.segnalatore[0])],["Problemi",(l,p)=>p.length],["Priorità alta",(l,p)=>x.A.alte(p).length],["Cliente principale",l=>primoDi(x,l,"cliente")],[cap(x.N.tipo[0])+" principale",(l,p)=>primoDi(x,p,"tipo")],["Problema principale",(l,p)=>primoDi(x,p,"sintomo")]]),true))]},
  clienti:x=>{const nomi=x.A.raggruppa(x.p,"cliente").map(v=>v[0]);return[numeriD([[x.unici(x.ms,"cliente"),"Clienti che scrivono o sono citati"],[nomi.length,"Con almeno un problema"],[x.A.raggruppa(x.alta,"cliente").filter(v=>v[1]>1).length,"Con più di un'urgenza"]]),legendaC([ROSSO,BLU]),
    el("div",{class:"griglia"},riquadro("Clienti con più problemi",null,x.barreDi("cliente")),riquadro("Per tipo di cliente",null,x.barreDi("tipo_cliente")),riquadro("Per paese",null,x.barreDi("paese")),riquadro("Per città",null,x.barreDi("citta")),
      riquadro(`Tipo di cliente e problema segnalato`,"Più il colore è pieno, più segnalazioni ci sono. Sono mostrati i valori più frequenti.",x.mappa("tipo_cliente","sintomo"),true),
      riquadro("Riepilogo dei primi 12",null,tabellaDi(x,"cliente",nomi.slice(0,12),[["Cliente"],["Messaggi",l=>l.length],["Problemi",(l,p)=>p.length],["Priorità alta",(l,p)=>x.A.alte(p).length],[cap(x.N.oggetto[0])+" principale",(l,p)=>primoDi(x,p,"oggetto")],["Problema principale",(l,p)=>primoDi(x,p,"sintomo")],["Ultimo messaggio",l=>x.A.giornoIt(l.at(-1).giorno)]]),true))]},
  urgenze:x=>{if(!x.alta.length)return[el("p",{class:"vuoto"},"Nessun problema con priorità alta con questi filtri.")];const quote=x.A.raggruppa(x.p,"tipo").filter(v=>v[1]>=5).map(([k,n])=>[k,x.alta.filter(m=>m.v.tipo.includes(k)).length/n,n]).filter(v=>v[1]).sort((a,b)=>b[1]-a[1]),l=[...x.alta].reverse(),z=el("div",{class:"cartine"}),
      dis=n=>z.replaceChildren(...l.slice(0,n).map(m=>cartaMessaggio(S._msg.get(m.id))),l.length>n?el("button",{class:"testo",onclick:()=>dis(l.length)},`Mostra tutti e ${l.length}`):"");dis(8);
    return[numeriD([[x.alta.length,"Problemi con priorità alta",pct(x.alta.length/x.p.length)+" dei problemi"],[x.unici(x.alta,"cliente"),"Clienti coinvolti"],[x.unici(x.alta,"oggetto"),cap(x.N.oggetto[1])+" coinvolte"]]),
      el("div",{class:"griglia"},riquadro("Priorità alta nel tempo",`Per ${x.passo}.`,x.tempo(x.alta,[ROSSO]),true),riquadro("Problemi più urgenti",null,x.barreDi("sintomo",x.alta,{colore:"alta-g"})),riquadro("Clienti con più urgenze",null,x.barreDi("cliente",x.alta,{colore:"alta-g"})),riquadro("Componenti con più urgenze",null,x.barreDi("componente",x.alta,{colore:"alta-g"})),
        riquadro(`Quota di urgenze per ${x.N.tipo[0]}`,"Quanti problemi su cento hanno priorità alta. Solo dove ci sono almeno 5 problemi.",quote.length?barreD(quote.map(v=>[v[0],v[1]]),{max:1,valore:pct,colore:"alta-g",suggerisci:(k,q)=>`${k}: ${pct(q)} di ${quote.find(v=>v[0]===k)[2]} problemi`,vai:k=>x.qui(k,x.alta.filter(m=>m.v.tipo.includes(k)),{tipo:[k],priorita:["alta"],problemi:true})}):el("p",{class:"muto"},"Troppo pochi problemi con questi filtri.")),
        riquadro("Da guardare per primi","Dal più recente. I dati non dicono se una segnalazione è già stata risolta.",z,true))]}
};
// "**nome**: testo" diventa grassetto senza passare da HTML.
const grassetti=t=>t.split("**").map((p,i)=>i%2?el("b",{},p):p);
