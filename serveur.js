const express=require('express');const path=require('path');const app=express();app.use(express.json());
// ====== CONFIG ======
const UNITS=8, AGENTS_PER_UNIT=12;
const TEL=[{c:'T1',l:'T1 (9h–11h)'},{c:'T2',l:'T2 (10h30–12h30)'},{c:'T3',l:'T3 (12h30–14h30)'},{c:'T4',l:'T4 (14h–16h)'},{c:'T5',l:'T5 (15h–17h)'}];
const CHAT=[{c:'L1',l:'L1 (9h–11h)'},{c:'L2',l:'L2 (10h30–12h30)'},{c:'L3',l:'L3 (12h30–14h30)'},{c:'L4',l:'L4 (14h–16h)'},{c:'L5',l:'L5 (15h–17h)'}];
// ====== DONNÉES EN MÉMOIRE ======
let agents=[];for(let u=1;u<=UNITS;u++){for(let i=1;i<=AGENTS_PER_UNIT;i++){const id=(u-1)*AGENTS_PER_UNIT+i;agents.push({id,unite:u,prenom:'Agent',nom:String(id),live_chat:id%3===0,eviter:[]});}}
// besoins par mois: { '2025-10': { 1: {T1:{tel:8,chat:3}, ...}, 2: {...}, ... } }
let besoinsParMois={};
function moisCourant(){const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;}
function initMois(m){if(!besoinsParMois[m]){besoinsParMois[m]={};for(let u=1;u<=UNITS;u++){besoinsParMois[m][u]={};for(let i=0;i<5;i++){besoinsParMois[m][u][TEL[i].c]={tel:6,chat:2,chatCode:CHAT[i].c};}}}}
let planning={}; // par mois
let souhaits=[]; let alertes=[]; let audits=[];
function nomComplet(a){return `${a.prenom} ${a.nom}`.trim();}
// ====== AUTH DÉMO ======
app.post('/api/login',(req,res)=>{const {role,password}=req.body;if(role==='manager'&&password==='manager123')return res.json({ok:true,role});if(role==='agent'&&password==='agent123')return res.json({ok:true,role});return res.status(401).json({ok:false,message:'Identifiants invalides'});});
// ====== API AGENTS ======
app.get('/api/agents',(req,res)=>res.json({agents}));
app.post('/api/agents/update',(req,res)=>{(req.body.agents||[]).forEach(up=>{const a=agents.find(x=>x.id===up.id);if(a){if(typeof up.prenom==='string')a.prenom=up.prenom;if(typeof up.nom==='string')a.nom=up.nom;if(typeof up.live_chat==='boolean')a.live_chat=up.live_chat;if(Array.isArray(up.eviter))a.eviter=up.eviter;}});
audits.push({qui:'Manager',action:'maj_agents',details:{nb:(req.body.agents||[]).length},date:new Date().toISOString()});res.json({ok:true,agents});});
// ====== API BESOINS (par mois) ======
app.get('/api/besoins',(req,res)=>{const m=req.query.mois||moisCourant();initMois(m);res.json({mois:m,besoins:besoinsParMois[m]});});
app.post('/api/besoins',(req,res)=>{const {mois,unite,code,tel,chat}=req.body;initMois(mois);if(!besoinsParMois[mois][unite]||!besoinsParMois[mois][unite][code])return res.status(400).json({ok:false,message:'Plage inconnue'});if(typeof tel==='number')besoinsParMois[mois][unite][code].tel=tel;if(typeof chat==='number')besoinsParMois[mois][unite][code].chat=chat;
audits.push({qui:'Manager',action:'maj_besoins',details:{mois,unite,code,tel,chat},date:new Date().toISOString()});res.json({ok:true,besoins:besoinsParMois[mois]});});
// ====== GÉNÉRATION PLANNING ======
function generePlanningPourMois(m){initMois(m);const plan=[];let blocages=0;for(let u=1;u<=UNITS;u++){const unitAgents=agents.filter(a=>a.unite===u);const remaining=new Set(unitAgents.map(a=>a.id));const tr=[];for(let i=0;i<5;i++){const tel=TEL[i], chat=CHAT[i];const besoin=besoinsParMois[m][u][tel.c];
const prefer=unitAgents.filter(a=>remaining.has(a.id)&&!a.eviter.includes(tel.c));const autres=unitAgents.filter(a=>remaining.has(a.id)&&a.eviter.includes(tel.c));const ordre=[...prefer,...autres];
const telAgents=ordre.slice(0,besoin.tel);telAgents.forEach(a=>remaining.delete(a.id));
const prefChat=unitAgents.filter(a=>remaining.has(a.id)&&a.live_chat&&!a.eviter.includes(tel.c));const autresChat=unitAgents.filter(a=>remaining.has(a.id)&&a.live_chat&&a.eviter.includes(tel.c));const ordreChat=[...prefChat,...autresChat];
const chatAgents=ordreChat.slice(0,besoin.chat);chatAgents.forEach(a=>remaining.delete(a.id));
if(telAgents.length<besoin.tel||chatAgents.length<besoin.chat)blocages++;
tr.push({telephone:tel.l,agents_tel:telAgents.map(nomComplet),livechat:chat.l,agents_chat:chatAgents.map(nomComplet)});}plan.push({unite:`Unité ${u}`,tranches:tr});}
planning[m]=plan; // set pour le mois
// recompute alerts
alertes=[];for(let u=1;u<=UNITS;u++){const unitPlan=plan[u-1];for(let i=0;i<5;i++){const besoin=besoinsParMois[m][u][TEL[i].c];const tr=unitPlan.tranches[i];
if(tr.agents_tel.length<besoin.tel)alertes.push({unite:u,type:'Sous-couverture TEL',message:`U${u} ${TEL[i].c} : besoin ${besoin.tel}, actuel ${tr.agents_tel.length}`,date:new Date().toISOString()});
if(tr.agents_chat.length<besoin.chat)alertes.push({unite:u,type:'Sous-couverture CHAT',message:`U${u} ${CHAT[i].c} : besoin ${besoin.chat}, actuel ${tr.agents_chat.length}`,date:new Date().toISOString()});}}
if(blocages>0)alertes.push({unite:'*',type:'Blocage',message:`Certaines plages n'ont pas pu être remplies (manque d'agents ou préférences incompatibles).`,date:new Date().toISOString()});
}
app.post('/api/generer',(req,res)=>{const m=req.body.mois||moisCourant();generePlanningPourMois(m);audits.push({qui:'Système',action:'generer_planning',details:{mois:m},date:new Date().toISOString()});res.json({ok:true,mois:m,planning:planning[m]});});
app.get('/api/planning',(req,res)=>{const m=req.query.mois||moisCourant();res.json({mois:m,planning:planning[m]||[]});});
app.get('/api/alertes',(req,res)=>res.json({alertes}));
app.get('/api/audits',(req,res)=>res.json({audits}));
app.get('/api/stats',(req,res)=>{const m=req.query.mois||moisCourant();initMois(m);const plan=planning[m]||[];let telC=0,telN=0,chatC=0,chatN=0;
for(let u=1;u<=UNITS;u++){const up=plan[u-1]||{tranches:[]};for(let i=0;i<5;i++){const besoin=besoinsParMois[m][u][TEL[i].c];const tr=(up.tranches&&up.tranches[i])?up.tranches[i]:{agents_tel:[],agents_chat:[]};telC+=tr.agents_tel.length;chatC+=tr.agents_chat.length;telN+=besoin.tel;chatN+=besoin.chat;}}
res.json({mois:m,stats:{agents_total:agents.length,couv_tel:telN?Math.round(100*telC/telN):0,couv_chat:chatN?Math.round(100*chatC/chatN):0,alertes:alertes.length}});});
// ====== SOUHAITS ======
app.get('/api/souhaits',(req,res)=>res.json({souhaits}));
app.post('/api/souhaits',(req,res)=>{const {agentId,depuis,vers}=req.body;const a=agents.find(x=>x.id===agentId);if(!a)return res.status(400).json({ok:false,message:'Agent introuvable'});
const sw={id:souhaits.length+1,agentId,agent:nomComplet(a),unite:a.unite,depuis,vers,statut:'en attente',date:new Date().toISOString()};souhaits.push(sw);
audits.push({qui:nomComplet(a),action:'souhait',details:sw,date:new Date().toISOString()});res.json({ok:true,souhait:sw});});
app.post('/api/souhaits/traiter',(req,res)=>{const {id,action}=req.body;const s=souhaits.find(x=>x.id===id);if(!s)return res.status(400).json({ok:false});s.statut=(action==='approuver')?'approuvé':'refusé';
audits.push({qui:'Manager',action:`souhait_${s.statut}`,details:s,date:new Date().toISOString()});res.json({ok:true,souhait:s});});
// ====== STATIC ======
app.use('/',express.static(path.join(__dirname,'public')));app.get('/',(req,res)=>res.sendFile(path.join(__dirname,'public','index.html')));
const PORT=process.env.PORT||4000;app.listen(PORT,()=>console.log('🇫🇷 CallPlanner PRO FR sur port',PORT));
