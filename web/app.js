'use strict';
const byId = id => document.getElementById(id);
const fmt = (n, digits=0) => new Intl.NumberFormat('fr-FR',{maximumFractionDigits:digits}).format(n);
const date = value => new Date(value).toLocaleDateString('fr-FR');
const elem = (name, value, cls) => {
  const node=document.createElement(name);
  if(value!==undefined) node.textContent=value;
  if(cls) node.className=cls;
  return node;
};
let chosen=[], uploading=false, selection=0, navigation=0;
const inBrowser = document.documentElement.dataset.runtime === 'browser';
let exportUrl;
if (inBrowser) {
  byId('station-label').textContent = 'Station web';
  byId('history-location').textContent = 'Résultats enregistrés dans ce navigateur.';
  byId('browser-mode-note').hidden = false;
}
function notice(message='') {
  byId('notice').textContent=message;
  byId('notice').hidden=!message;
}
async function requestJSON(url,options) {
  const response=await fetch(url,options);
  if(!response.ok) {
    const data=await response.json().catch(()=>({}));
    throw new Error(data.error || 'Impossible de charger cette ressource.');
  }
  return response.json();
}
function view(id) {
  document.querySelectorAll('.view').forEach(s=>s.hidden=s.id!==id);
  document.querySelectorAll('nav a').forEach(a=>{
    if(a.hash==='#'+(id==='run'?'analyses':id)) a.setAttribute('aria-current','page');
    else a.removeAttribute('aria-current');
  });
  byId('crumb').textContent={import:'Nouvelle analyse',references:'Références',analyses:'Mes analyses',run:'Analyse'}[id];
}
async function loadReference() {
  const {trains}=await requestJSON(inBrowser ? '/reference.json' : '/api/reference');
  byId('ready').textContent=inBrowser ? '● Disponibles' : '● Prêts';
  byId('bank').textContent=trains.length+' rames · '+trains.reduce((n,t)=>n+t.passages,0)+' passages';
  const cards=trains.map(train=>{
    const c=elem('article',undefined,'ref-card');
    c.append(elem('h2',train.train),elem('p',date(train.date)),
      elem('strong',train.passages+' passages · '+train.sensors+' capteurs'),elem('p',fmt(train.measures)+' tronçons mesurés'));
    return c;
  });
  byId('reference-list').replaceChildren(...cards);
}
async function choose(files,automatic) {
  if(uploading) return;
  const revision=++selection;
  chosen=Array.from(files);
  notice();
  byId('launch').disabled=true;
  byId('files-list').replaceChildren(...chosen.map(f=>elem('li',f.name+' · '+fmt(f.size/1048576,1)+' Mio')));
  byId('file-summary').textContent=chosen.length ? chosen.length+' fichier'+(chosen.length>1?'s':'')+' sélectionné'+(chosen.length>1?'s':'') : 'Aucun fichier sélectionné';
  byId('sensor-field').hidden=true;
  byId('sensor').value='';
  if(!chosen.length) return;
  if(chosen.length>5 || chosen.some(f=>!(/\.(csv|zip)$/i.test(f.name))) ||
      (chosen.length>1 && chosen.some(f=>/\.zip$/i.test(f.name)))) {
    notice('Sélectionnez un ZIP ou jusqu’à cinq CSV de la même acquisition.');return;
  }
  let needsSensor=false;
  if(chosen.length===1 && /\.csv$/i.test(chosen[0].name) && !/B\d+-TM\d+\.csv$/i.test(chosen[0].name)) {
    const header=(await chosen[0].slice(0,8192).text()).split(/\r?\n/,1)[0].split(';');
    needsSensor=header.includes('accx1');
  }
  if(revision!==selection) return;
  byId('sensor-field').hidden=!needsSensor;
  byId('launch').disabled=needsSensor;
  if(needsSensor) byId('sensor').focus();
  if(automatic && !needsSensor) await launch(false);
}
byId('sensor').onchange=()=>byId('launch').disabled=!byId('sensor').value;
byId('files').onchange=e=>choose(e.target.files,false).catch(e=>notice(e.message));
const drop=byId('drop');
for(const event of ['dragenter','dragover']) drop.addEventListener(event,e=>{e.preventDefault();drop.classList.add('over');});
drop.ondragleave=()=>drop.classList.remove('over');
drop.ondrop=e=>{e.preventDefault();drop.classList.remove('over');choose(e.dataTransfer.files,true).catch(err=>notice(err.message));};
window.addEventListener('dragover',e=>e.preventDefault());
window.addEventListener('drop',e=>e.preventDefault());
function sendFiles(form) {
  return new Promise((resolve,reject)=>{
    const xhr=new XMLHttpRequest();
    xhr.open('POST','/api/runs');
    xhr.upload.onprogress=e=>{
      if(e.lengthComputable) byId('file-summary').textContent='Import en cours · '+fmt(100*e.loaded/e.total)+' %';
    };
    xhr.onload=()=>{
      let result={};
      try {result=JSON.parse(xhr.responseText);} catch {}
      if(xhr.status===202) resolve(result);
      else reject(new Error(result.error||'Échec de l’import. Vérifiez le format et la taille des fichiers.'));
    };
    xhr.onerror=()=>reject(new Error('Connexion à la station interrompue.'));
    xhr.send(form);
  });
}
async function launch(example) {
  if(uploading) return;
  uploading=true;notice();
  byId('launch').disabled=true;byId('sample').disabled=true;byId('files').disabled=true;
  try {
    let answer;
    if(inBrowser) answer=browserStation.start(chosen,byId('sensor').value,example);
    else if(example) answer=await requestJSON('/api/runs?example=dm2',{method:'POST'});
    else {
      const form=new FormData();
      for(const f of chosen) form.append('files',f,f.name);
      form.append('sensor',byId('sensor').value);
      answer=await sendFiles(form);
    }
    chosen=[];byId('files').value='';byId('files-list').replaceChildren();
    byId('sensor-field').hidden=true;byId('file-summary').textContent='Aucun fichier sélectionné';
    location.hash='analyse/'+answer.id;
  } catch(e) {notice(e.message);byId('file-summary').textContent='Import interrompu';}
  finally {uploading=false;byId('launch').disabled=!chosen.length;byId('sample').disabled=false;byId('files').disabled=false;}
}
byId('launch').onclick=()=>launch(false);
byId('sample').onclick=()=>launch(true);
function drawTable(target, titles, data) {
  const t=elem('table'),head=t.createTHead().insertRow(),body=t.createTBody();
  for(const name of titles) {const c=elem('th',name);c.scope='col';head.append(c);}
  for(const row of data) {const line=body.insertRow();for(const cell of row) line.insertCell().textContent=cell;}
  byId(target).replaceChildren(t);
}
function drawChart(data) {
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  const w=780,h=205,l=45,r=16,t=18,b=32;
  svg.setAttribute('viewBox','0 0 '+w+' '+h);svg.setAttribute('role','img');svg.setAttribute('aria-label','Erreur moyenne en mg par passage, valeurs disponibles dans le tableau.');
  const add=(name,attrs,text)=>{
    const node=document.createElementNS(svg.namespaceURI,name);
    Object.entries(attrs).forEach(([k,v])=>node.setAttribute(k,v));if(text)node.textContent=text;svg.append(node);
  };
  const max=Math.max(20,Math.ceil(Math.max(...data.map(x=>Math.max(x.boosting,x.table)))/20)*20);
  const x=i=>data.length===1?(w+l-r)/2:l+i*(w-l-r)/(data.length-1),y=v=>h-b-v*(h-b-t)/max;
  for(let i=0;i<5;i++){
    const v=max*i/4;
    add('line',{x1:l,x2:w-r,y1:y(v),y2:y(v),stroke:'#d6e0d9'});
    add('text',{x:l-6,y:y(v)+4,'text-anchor':'end',fill:'#526766','font-size':11},fmt(v,1));
  }
  data.forEach((v,i)=>{if(i===0||i===data.length-1||i%Math.max(1,Math.ceil(data.length/8))===0)
    add('text',{x:x(i),y:h-8,'text-anchor':'middle',fill:'#526766','font-size':11},String(v.passage));});
  for(const [key,color] of [['table','#00695c'],['boosting','#b95529']]){
    add('polyline',{points:data.map((d,i)=>x(i)+','+y(d[key])).join(' '),fill:'none',stroke:color,'stroke-width':2.8});
    if(data.length<=16) data.forEach((d,i)=>add('circle',{cx:x(i),cy:y(d[key]),r:3.2,fill:color}));
  }
  byId('chart').replaceChildren(svg);
}
function displayResult(r, csv) {
  byId('progress-box').hidden=true;byId('results').hidden=false;byId('export').hidden=false;
  if(csv) exportUrl=URL.createObjectURL(csv);
  byId('export').href=exportUrl || '/api/runs/'+r.id+'/export';
  byId('export').setAttribute('download','neurona-'+r.id.slice(0,8)+'.csv');
  byId('run-title').textContent='Analyse · '+r.train;
  byId('run-desc').textContent=(r.example?'Exemple réel · ':'')+'Référence de départ : '+r.reference.join(' et ')+'. '+
    fmt(r.evaluated)+' passages évalués · '+r.sensors+' capteurs.'+(r.calibration?' Le premier passage a servi au calage.':'');
  byId('stats').replaceChildren(...[
    ['Passages importés',fmt(r.passages)],['Mesures évaluées',fmt(r.measures)],
    ['Erreur · table statistique',fmt(r.scores.table,2)+' mg'],['Erreur · boosting adaptatif',fmt(r.scores.boosting,2)+' mg']
  ].map(([label,value])=>{const c=elem('div',undefined,'stat');c.append(elem('small',label),elem('strong',value));return c;}));
  drawChart(r.evolution);
  byId('fixed-panel').hidden=!r.fixed;
  if(r.fixed) {
    const f=r.fixed;
    byId('fixed-description').textContent=fmt(f.vibration)+' mesures sur '+fmt(f.tested)+' dépassent le seuil de vibration P90 du notebook. '+
      (f.shock_tested ? fmt(f.shocks)+' pics sur '+fmt(f.shock_tested)+' dépassent le seuil de choc P99.' : 'Le seuil de choc demande un pic mesuré et un capteur couvert par la référence.');
  }
  drawTable('passages',['Passage','Mesures','Table (mg)','Boosting (mg)'],r.evolution.map(p=>[p.passage,fmt(p.mesures),fmt(p.table,2),fmt(p.boosting,2)]));
  if(r.sectors.length)drawTable('sectors',['Voie','Sens','Tronçon (km)','Passages','Mesuré / attendu'],r.sectors.map(s=>[
    s.voie,s.direction==='E'?'Est':'Ouest',fmt(s.bin*.02,2)+' – '+fmt((s.bin+1)*.02,2),s.passages,'×'+fmt(s.ratio,2)]));
  else byId('sectors').textContent='Aucun tronçon commun à deux passages dans un même sens.';
}
async function navigate(){
  const rev=++navigation;
  if(exportUrl) {URL.revokeObjectURL(exportUrl);exportUrl=null;}
  let hash=location.hash.slice(1)||'import';
  if(hash==='ligne')hash='import';
  notice();
  if(/^analyse\/[a-f0-9]{32}$/.test(hash)) {
    view('run');byId('results').hidden=true;byId('progress-box').hidden=false;byId('export').hidden=true;
    byId('run-title').textContent='Analyse en cours';byId('run-desc').textContent='';
    byId('stage').textContent='Chargement de l’analyse';byId('progress').value=0;
    while(rev===navigation) {
      const id=hash.split('/')[1];
      const data=inBrowser ? await browserStation.status(id) : await requestJSON('/api/runs/'+id);
      if(rev!==navigation)return;
      if(data.state==='done'){
        displayResult(data.result,data.csv);
        if(data.unsaved) notice('Stockage du navigateur indisponible. Téléchargez les prédictions avant de fermer cet onglet.');
        return;
      }
      if(data.state==='error'){byId('run-title').textContent='Analyse interrompue';byId('progress-box').hidden=true;notice(data.message);return;}
      byId('stage').textContent=data.message;byId('progress').value=data.percent;
      await new Promise(resolve=>setTimeout(resolve,750));
    }
  } else if(hash==='analyses') {
    view(hash);const runs=inBrowser ? await browserStation.history() : await requestJSON('/api/runs');if(rev!==navigation)return;
    const entries=runs.map(r=>{
      const a=elem('a',undefined,'history-row');a.href='#analyse/'+r.id;
      const title=elem('div');title.append(elem('strong',r.train+(r.example?' · Exemple':'')),elem('small',date(r.date)+' · '+fmt(r.measures)+' mesures'));
      a.append(title,elem('span',r.passages+' passages →'));return a;});
    byId('history').replaceChildren(...(entries.length?entries:[elem('p','Vos analyses terminées apparaîtront ici.','empty')]));
  } else view(hash==='references'?'references':'import');
}
window.addEventListener('hashchange',()=>navigate().catch(e=>notice(e.message)));
loadReference().catch(e=>{byId('ready').textContent='Indisponibles';notice(e.message);});
navigate().catch(e=>notice(e.message));
