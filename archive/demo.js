const byId = id => document.getElementById(id);
const offline = byId('offline') ? JSON.parse(byId('offline').textContent) : null;
const assetURL = path => offline ? offline.assets[path] : path;
const scenes = [...document.querySelectorAll('.scene')];
const names = ['Départ', 'Capteur', 'Référence', 'Rames', 'Ligne', 'Rejeu', 'Modèle', 'Produit', 'Suite'];
const repo = 'https://github.com/EwenBourgeat/neurona';
const number = (value, digits = 0) => value.toLocaleString('fr-FR', {
  minimumFractionDigits: digits, maximumFractionDigits: digits
});
const km = meters => number(meters / 1000, 2);
const models = [
  {key:'table', name:'Table statistique', color:'#4A5560', dash:'8 5'},
  {key:'boosting', name:'Boosting adaptatif', color:'#2E9E6B', dash:''},
  {key:'profond', name:'Réseau profond', color:'#1E2328', dash:'2 4'}
];
const stations = document.querySelector('.stations');
scenes.forEach((s,i) => {
  const link = document.createElement('a');
  link.href = '#' + s.id;
  link.setAttribute('aria-label', names[i]);
  link.innerHTML = '<span>' + names[i] + '</span>';
  stations.append(link);
});
let current = -1;
let data, sensorPoint;
let replayTimer;
let light = matchMedia('(prefers-reduced-motion: reduce)').matches || navigator.connection?.saveData;
let film;
let animationRequest = 0;
const films = document.documentElement.dataset.films.split(' ');
const filmClips = {depart:'roulement', capteur:'moteur'};

function pinPosition() {
  const shot = byId('shot-capteur');
  if (!sensorPoint || current !== 1) return;
  const scale = Math.max(shot.clientWidth / 1280, shot.clientHeight / 720);
  const alignment = getComputedStyle(shot.firstElementChild).objectPosition.split(' ').map(parseFloat);
  byId('pin').style.left = (sensorPoint[0] * 1280 * scale + (shot.clientWidth - 1280 * scale) * alignment[0] / 100) + 'px';
  byId('pin').style.top = (sensorPoint[1] * 720 * scale + (shot.clientHeight - 720 * scale) * alignment[1] / 100) + 'px';
}
function stopFilm() {
  cancelAnimationFrame(animationRequest);
  if (!film) return;
  film.pause();
  film.removeAttribute('src');
  film.load();
  film.remove();
  film = undefined;
}
function syncMotion() {
  document.querySelectorAll('.motion').forEach(button => {
    button.textContent = light ? '▷' : 'Ⅱ';
    button.setAttribute('aria-label', light ? 'Animer la scène' : 'Figer la scène');
    button.title = button.getAttribute('aria-label');
  });
}
document.querySelectorAll('.motion').forEach(button => {
  button.onclick = () => { light = !light; startFilm(-1); };
});
function startFilm(previous) {
  syncMotion();
  stopFilm();
  const id = scenes[current].id;
  byId('pin').hidden = id !== 'capteur' || !sensorPoint;
  pinPosition();
  if (light || document.hidden || !films.includes(filmClips[id])) return;
  const video = document.createElement('video');
  film = video;
  video.muted = true;
  video.playsInline = true;
  video.setAttribute('aria-hidden','true');
  const approach = id === 'capteur' && previous === 0;
  video.poster = assetURL('media/' + (approach || id === 'depart' ? 'train' : 'capteur') + '.webp');
  const fallback = () => {
    if (film !== video) return;
    stopFilm();
    byId('pin').hidden = id !== 'capteur' || !sensorPoint;
  };
  video.addEventListener('error', fallback);
  function play(clip, loop) {
    video.loop = loop;
    video.src = assetURL('media/' + clip + '.mp4');
    video.play().catch(fallback);
  }
  byId('shot-' + (id === 'depart' ? 'train' : 'capteur')).append(video);
  if (approach) {
    byId('pin').hidden = true;
    video.addEventListener('ended', () => {
      byId('pin').hidden = !sensorPoint;
      video.poster = assetURL('media/capteur.webp');
      play('moteur', true);
    }, {once:true});
  }
  play(approach ? 'approche' : filmClips[id], !approach);
  // Adapter aux coûts de décodage ET à la disponibilité du fil d'affichage.
  let start, frames = 0;
  function sample(time) {
    if (video !== film || document.hidden) return;
    start ??= time;
    frames++;
    if (time - start > 2400) {
      const q = video.getVideoPlaybackQuality?.();
      if (frames * 1000 / (time - start) < 22 || (q?.totalVideoFrames > 25 && q.droppedVideoFrames / q.totalVideoFrames > .2)) {
        light = true;
        syncMotion();
        fallback();
        return;
      }
      start = time;
      frames = 0;
    }
    animationRequest = requestAnimationFrame(sample);
  }
  animationRequest = requestAnimationFrame(sample);
}
function stopReplay() {
  clearInterval(replayTimer);
  replayTimer = undefined;
  byId('replay').innerHTML = 'Rejouer les passages <span aria-hidden="true">▷</span>';
}
function show() {
  const found = scenes.findIndex(s => '#' + s.id === location.hash);
  const next = Math.max(0, found);
  if (current === next) return;
  const previous = current;
  current = next;
  scenes.forEach((s,i) => {
    s.hidden = i !== current;
    stations.children[i].toggleAttribute('aria-current', i === current);
    if (i === current) stations.children[i].setAttribute('aria-current','step');
  });
  byId('prev').disabled = !current;
  byId('next').disabled = current === scenes.length - 1;
  stopReplay();
  startFilm(previous);
  if (previous !== -1) scenes[current].querySelector('h1,h2').focus({preventScroll:true});
  window.scrollTo(0,0);
}
function move(step) {
  const next = scenes[current + step];
  if (next) location.hash = next.id;
}
byId('prev').onclick = () => move(-1);
byId('next').onclick = () => move(1);
addEventListener('keydown', e => {
  if (e.target.closest('input,select,button,summary') || e.ctrlKey || e.metaKey || e.altKey) return;
  if (['ArrowLeft','ArrowRight'].includes(e.key)) { e.preventDefault(); move(e.key === 'ArrowLeft' ? -1 : 1); }
});
addEventListener('hashchange', show);
document.addEventListener('visibilitychange', () => { if (document.hidden) {stopReplay(); stopFilm();} else startFilm(-1); });
addEventListener('resize', pinPosition);
matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', e => {
  light = e.matches || navigator.connection?.saveData;
  startFilm(-1);
});
show();

function svg(width,height,title,body) {
  return `<svg role="img" aria-label="${title}" viewBox="0 0 ${width} ${height}"><title>${title}</title>${body}</svg>`;
}
function line(x1,y1,x2,y2,stroke,dash='') {
  return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" stroke-dasharray="${dash}" vector-effect="non-scaling-stroke"/>`;
}
function label(x,y,value,anchor='start') {
  return `<text x="${x}" y="${y}" text-anchor="${anchor}" font-family="monospace" font-size="12" fill="#4A5560">${value}</text>`;
}
function charts() {
  const p = data.top[0], max = Math.max(p.expected,p.measured);
  byId('normal-bars').innerHTML = [['Niveau attendu',p.expected],['Niveau mesuré',p.measured]].map(([name,value]) =>
    `<div class="bar-row"><div><span>${name}</span><strong>${number(value*1000,1)}</strong></div><i style="width:${100*value/max}%"></i></div>`).join('');
  byId('normal-caption').textContent = `Au premier lieu classé, de ${km(p.start)} à ${km(p.end)} km vers l’${p.direction === 'O' ? 'ouest' : 'est'}. Médianes des observations concordantes. L’écart motive une comparaison avec les autres passages.`;
  const sectors = data.sectors;
  byId('sector-count').textContent = number(sectors.filter(s => Object.values(s).every(v=>v>1)).length) + ' / ' + number(sectors.length);
  const w = 450, h = 146, left = 34, bottom = 115;
  const step = (w-left) / sectors.length;
  const ymax = Math.ceil(Math.max(...sectors.flatMap(Object.values)));
  const y = v => bottom - v/ymax*(bottom-8);
  let body = line(left,y(1),w,y(1),'#4A5560','4 3') + label(0,y(1)+4,'×1');
  sectors.forEach((s,i) => {
    ['B2-TM1','B2-TM2'].forEach((m,j) => {
      const x = left + step*i + (j ? .48 : .12)*step;
      body += `<rect x="${x}" y="${y(s[m])}" width="${step*.29}" height="${bottom-y(s[m])}" fill="${j ? '#4A5560' : '#2E9E6B'}"><title>Secteur ${i+1}, ${m} · ×${number(s[m],2)}</title></rect>`;
    });
  });
  body += label(left,h-5,'TM1 · vert') + label(w,h-5,'TM2 · gris','end');
  byId('sector-chart').innerHTML = svg(w,h,'Rapport de vibration DM2 sur M1 par secteur',body);
}
function fleetChart() {
  const {motor, speed, curve} = data.fleetProfile;
  const point = curve.find(row => row.speed === speed);
  const series = [
    {key:'m1', name:'Train 1 · M1', color:'#4A5560', dash:'6 3'},
    {key:'fleet', name:'Flotte indicative', color:'#78838A', dash:'2 4'},
    {key:'dm2', name:'Train 2 · DM2', color:'#237B54', dash:''}
  ];
  const width = 460, height = 180, left = 40, right = width-12, bottom = height-29;
  const limit = Math.ceil(Math.max(...curve.flatMap(r => series.map(s => r[s.key] ?? 0))) / 200) * 200;
  const x = value => left + (value-curve[0].speed) / (curve.at(-1).speed-curve[0].speed) * (right-left);
  const y = value => bottom - value / limit * (bottom-12);
  let body = '';
  for (let tick = 0; tick <= limit; tick += 200) {
    body += line(left,y(tick),right,y(tick),'#ced2d2') + label(left-8,y(tick)+4,number(tick),'end');
  }
  for (const tick of curve.filter(r => r.speed % 20 === 0)) {
    body += label(x(tick.speed),bottom+18,number(tick.speed),'middle');
  }
  body += line(x(speed),6,x(speed),bottom,'#9AA3AB','3 3');
  for (const s of series) {
    let path = '', connected = false;
    for (const row of curve) {
      if (row[s.key] === null) {connected=false; continue;}
      path += (connected ? 'L' : 'M') + x(row.speed).toFixed(2) + ' ' + y(row[s.key]).toFixed(2);
      connected=true;
    }
    body += `<path d="${path}" fill="none" stroke="${s.color}" stroke-width="2.4" stroke-dasharray="${s.dash}"/><circle cx="${x(speed)}" cy="${y(point[s.key])}" r="4" fill="${s.color}"/>`;
  }
  byId('fleet-chart').innerHTML = svg(width,height,'Niveau vibratoire selon la classe de vitesse en km/h',body);
  byId('fleet-title').textContent = motor + ' · voie commune';
  byId('fleet-legend').innerHTML = `<p>Vitesse (km/h) · lecture à ${speed} km/h</p>` + series.map(s =>
    `<div><span>${s.name}</span><b>${number(point[s.key],s.key === 'fleet' ? 1 : 0)} mg</b></div>`).join('');
  byId('fleet-finding').textContent = `À ${speed} km/h, le moteur ${motor} vibre à ${number(point.m1)} mg sur M1 et à ${number(point.dm2)} mg sur DM2. L’excès du bogie B2 de DM2 se retrouve dans les ${data.sectors.length} secteurs comparés de la voie commune. L’inspection revient à l’équipe matériel roulant.`;
}

function notebookTable(title, dataTable) {
  const table = document.createElement('table');
  table.createCaption().textContent = title;
  const header = table.createTHead().insertRow();
  dataTable.headers.forEach(name => {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = name;
    header.append(th);
  });
  const body = table.createTBody();
  for (const values of dataTable.rows) {
    const tr = body.insertRow();
    const name = document.createElement('th');
    name.scope = 'row';
    name.textContent = values[0];
    tr.append(name);
    values.slice(1).forEach(v => { tr.insertCell().textContent = v; });
  }
  return table;
}

function modelChoice() {
  const {adaptive, fixed} = data.modelTables;
  const last = data.horizons.at(-1), first = data.horizons.find(row => row.k === 1);
  const boost = adaptive.rows.find(r => r[0] === 'Boosting adaptatif');
  const network = adaptive.rows.find(r => r[0] === 'Réseau profond');
  const mae = adaptive.headers.indexOf(last.k + ' passages');
  const energy = adaptive.headers.indexOf('Énergie par réentraînement');
  const duration = adaptive.headers.indexOf('Durée');
  byId('first-choice').innerHTML = `Nous retenons le <b>boosting adaptatif</b>. Après un seul passage de DM2, son erreur est de <b>${number(first.boosting,1)} mg</b>, contre ${number(first.table,1)} mg pour la table.`;
  byId('fit-choice').textContent = `Après ${last.k} passages, le boosting atteint ${number(last.boosting,2)} mg, la table ${number(last.table,2)} mg. Réentraîner le boosting consomme ${boost[energy]}, contre ${network[energy]} pour le réseau profond, dont l’erreur atteint ${network[mae]} mg.`;
  byId('choice-rule').textContent = `Règles fixées avant les tests. Gain utile ≥ ${number(data.minGain)} mg. Les passages et les blocs de voie restent entiers, sans tirage aléatoire des lignes. À précision équivalente, le modèle le plus sobre l’emporte.`;
  byId('models-caption').textContent = `Modèles réentraînés après ${last.k} passages`;
  const tables = byId('model-tables');
  tables.append(notebookTable('Modèles appris une fois sur les deux trains · erreurs en mg · ordinateur Ubuntu',fixed),
                notebookTable('Modèles adaptatifs · erreurs en mg · réentraînement sur un nœud de calcul',adaptive));
  const select = byId('comparison-metric');
  function draw() {
    const column = {mae,energy,time:duration}[select.value];
    const rows = adaptive.rows.map(r => {
      const printed = r[column] + (select.value === 'mae' ? ' mg' : '');
      return {name:r[0], printed, value:parseFloat(printed.replace(',','.'))};
    }).sort((a,b) => a.value-b.value);
    const max = rows.at(-1).value;
    byId('model-bars').replaceChildren(...rows.map(row => {
      const item = document.createElement('div');
      item.className = 'metric-row' + (row.name === boost[0] ? ' selected' : '');
      const name = document.createElement('span');
      name.textContent = row.name;
      const bar = document.createElement('i');
      bar.style.width = 100 * row.value / max + '%';
      const value = document.createElement('b');
      value.textContent = row.printed;
      item.append(name,bar,value);
      return item;
    }));
  }
  select.onchange = draw;
  draw();
}

function evidence(p) {
  if (!p) {
    byId('evidence').innerHTML = '<h3>Hors classement</h3><p class="reason">Ce tronçon ne figure pas parmi les priorités publiées. Choisissez un candidat pour ouvrir sa fiche.</p>';
    return;
  }
  const signal = [p.zone && 'Vibration répétée', p.shock && 'choc'].filter(Boolean).join(' + ');
  byId('evidence').innerHTML = `<span class="tag">${signal} · ${p.attribution === 'voie' ? 'équipe voie' : 'origine indéterminée'}</span><h3>Pourquoi inspecter ici&nbsp;?</h3><p class="reason"></p><p class="proof"><strong>${p.matches} / ${p.observed}</strong> passages concordants sur le secteur<br>${km(p.start)}–${km(p.end)} km · vers l’${p.direction === 'O' ? 'ouest' : 'est'}</p>`;
  byId('evidence').querySelector('.reason').textContent = p.reason;
}
const position = byId('position'), route = byId('route'), direction = byId('direction'), candidate = byId('candidate');
let profile, routeWidth, plotShape, positionX, chartWidth;
function prepareRoute() {
  profile = data.profiles[route.value + '-' + direction.value];
  position.max = profile.length - 1;
  routeWidth = profile.length * data.width;
  const w = 580, height = 94, left = 34, right = w - 5, base = 85;
  chartWidth = w;
  positionX = bin => left + (bin + .5)/profile.length*(right-left);
  // The range thumb travels between the centres of the first and last plotted bins.
  const first = positionX(0), last = positionX(profile.length - 1);
  position.style.setProperty('--first-bin', `${100 * first / w}%`);
  position.style.setProperty('--bin-span', `${100 * (last - first) / w}%`);
  const max = Math.max(1,...profile.map(cell=>cell[0] ?? 0));
  const y = ratio => base - ratio / max * (base-10);
  let d = '', continuous = false;
  profile.forEach(([ratio], i) => {
    if (ratio === null) {continuous=false; return;}
    d += (continuous ? 'L' : 'M') + positionX(i).toFixed(2) + ' ' + y(ratio).toFixed(2);
    continuous=true;
  });
  plotShape = line(left,y(1),right,y(1),'#9AA3AB','4 4') + label(1,y(1)+4,'×1')
    + `<path d="${d}" fill="none" stroke="#4A5560" stroke-width="1.5" vector-effect="non-scaling-stroke"/>`;
  for (const p of data.top.filter(p=>p.route===route.value && p.direction===direction.value)) {
    const x = left + (p.start / routeWidth) * (right-left);
    plotShape += `<rect x="${x}" y="${height-7}" width="${(p.end-p.start)/routeWidth*(right-left)}" height="5" fill="#2E9E6B"><title>Candidat de rang ${p.rank}</title></rect>`;
  }
  byId('route-ends').innerHTML = `<span>0 km</span><span>${km(routeWidth)} km</span>`;
}
function updateRoute() {
  const bin = Number(position.value), m = bin * data.width;
  position.style.setProperty('--progress', `${100 * bin / Math.max(1, profile.length - 1)}%`);
  const [ratio,n,shocks] = profile[bin];
  byId('km').textContent = km(m) + ' km';
  position.setAttribute('aria-valuetext',`${km(m)} kilomètres`);
  byId('ratio').textContent = ratio === null ? 'Insuffisant' : '×' + number(ratio,2);
  byId('shocks').textContent = n ? number(shocks) + ' / ' + number(n) : 'Non observé';
  const x = positionX(bin);
  byId('route-chart').innerHTML = svg(chartWidth,94,'Rapport médian par tronçon. Les repères verts indiquent les candidats.',
    plotShape + line(x,1,x,93,'#2E9E6B') + `<circle cx="${x}" cy="4" r="3" fill="#2E9E6B"/>`);
  const p = data.top.find(p=>p.route===route.value && p.direction===direction.value && p.start <= m && m < p.end);
  candidate.value = p ? p.rank : '';
  evidence(p);
}
function selectCandidate(rank) {
  const p = data.top.find(p=>p.rank === Number(rank));
  if (!p) return;
  route.value = p.route;
  direction.value = p.direction;
  prepareRoute();
  position.value = Math.floor((p.start + p.end) / (2 * data.width));
  updateRoute();
}
function wireRoute() {
  candidate.add(new Option('Choisir un candidat…',''));
  candidate.options[0].disabled = true;
  data.top.forEach(p => candidate.add(new Option(`Rang ${p.rank} · ${km(p.start)} km · ${p.route} ${p.direction}`,p.rank)));
  candidate.onchange = () => selectCandidate(candidate.value);
  position.oninput = updateRoute;
  for (const control of [route,direction]) control.onchange = () => {prepareRoute();updateRoute();};
  byId('route-chart').onclick = event => {
    const box = event.currentTarget.getBoundingClientRect();
    const plotX = (event.clientX - box.left) / box.width * chartWidth;
    const bin = Math.round((plotX - positionX(0)) / (positionX(1) - positionX(0)));
    position.value = Math.max(0, Math.min(profile.length - 1, bin));
    updateRoute();
  };
  selectCandidate(data.top[0].rank);
}

const budget = byId('budget');
let learningBase, learningX, learningY;
function prepareLearning() {
  const last = data.horizons.at(-1), max = last.k;
  const w = 570, h = 204, left = 35, right = w-10, bottom = h-24;
  const values = data.horizons.flatMap(row=>models.map(m=>row[m.key]));
  const low = Math.floor(Math.min(...values)/10)*10, high = Math.ceil(Math.max(...values)/10)*10;
  learningX = k => left + (right-left)*k/max;
  learningY = v => bottom - (v-low)/(high-low)*(bottom-10);
  learningBase = '';
  for (let tick = low; tick <= high; tick += 10) {
    const y = learningY(tick);
    learningBase += line(left,y,right,y,'#ced2d2') + label(left-8,y+4,number(tick),'end');
  }
  const ticks = data.horizons.filter((r,i,rows)=>i === 0 || learningX(r.k) - learningX(rows[i-1].k) > 42);
  for (const {k} of ticks) {
    learningBase += label(learningX(k),h-4,number(k),'middle');
  }
  for (const m of models) {
    const samples = m.key === 'table' ? data.tableCurve.map((value,k)=>[k,value]) : data.horizons.map(r=>[r.k,r[m.key]]);
    const points = samples.map(([k,value])=>learningX(k)+','+learningY(value)).join(' ');
    learningBase += `<polyline points="${points}" fill="none" stroke="${m.color}" stroke-width="2" stroke-dasharray="${m.dash}"/>`;
    for (const [k,value] of samples) learningBase += `<circle cx="${learningX(k)}" cy="${learningY(value)}" r="${m.key === 'table' ? 1.8 : 2.6}" fill="${m.color}"/>`;
  }
  budget.max = max;
  byId('budget-ends').innerHTML = `<span>À froid</span><span>${max} passages</span>`;
  byId('model-choice').textContent = `La table statistique produit la carte et les ${data.candidates} candidats prioritaires. Elle coûte peu et reste presque aussi précise une fois la rame connue. Sur ${data.spatialBlocks} blocs de voie retirés, le boosting gagne en moyenne ${number(data.spatialGainMg,2)} mg.`;
}
function learn() {
  const k = Number(budget.value);
  const row = data.horizons.filter(r=>r.k<=k).at(-1);
  byId('budget-text').textContent = number(k);
  budget.setAttribute('aria-valuetext', `${k} passages terminés`);
  const x = learningX(k);
  let body = learningBase + line(x,6,x,180,'#1E2328','3 3');
  const scores = {table:data.tableCurve[k], boosting:k === row.k ? row.boosting : null, profond:k === row.k ? row.profond : null};
  for (const m of models) {
    if (scores[m.key] !== null) body += `<circle cx="${x}" cy="${learningY(scores[m.key])}" r="4" fill="${m.color}" stroke="#EEF0EE" stroke-width="1"/>`;
  }
  byId('learn-chart').innerHTML = svg(570,204,"Erreur en mg selon le nombre de passages d’apprentissage",body);
  byId('learn-k').textContent = k ? `Après ${k} passage${k>1?'s':''}` : 'À froid';
  byId('scores').innerHTML = models.map(m=>`<div class="score"><span><i class="keyline ${m.key}"></i>${m.name}</span><b>${scores[m.key] === null ? '—' : number(scores[m.key],2) + ' mg'}</b></div>`).join('');
  const next = data.horizons.find(r=>r.k>k);
  byId('learn-note').textContent = k !== row.k ? `Seule la table a été évaluée à ce passage. Prochaine comparaison des trois modèles à ${next.k} passages.` :
    k === 0 ? 'Les modèles connaissent la rame M1. DM2 arrive pour son premier passage.' :
    k === 1 ? 'Dès le premier passage de DM2, le boosting s’ajuste le plus vite.' :
    k === Number(budget.max) ? `Sur cette rame, le boosting et le réseau finissent à ${number(row.profond - row.boosting,2)} mg d’écart.` :
    'Une erreur plus faible correspond à une meilleure estimation de la vibration.';
}
function wireLearning() {
  prepareLearning(); learn();
  budget.oninput = () => {stopReplay();learn();};
  byId('replay').onclick = () => {
    if (replayTimer) {stopReplay();return;}
    if (Number(budget.value) === Number(budget.max)) budget.value = 0;
    learn();
    byId('replay').textContent = 'Mettre en pause';
    replayTimer = setInterval(()=>{
      budget.stepUp();learn();
      if (budget.value === budget.max) stopReplay();
    },420);
  };
}
async function loadJSON(path) {
  if (offline) return offline.json[path];
  const response = await fetch(path);
  if (!response.ok) throw new Error(path + ' · ' + response.status);
  return response.json();
}
try {
  data = await loadJSON('resultats.json');
  document.querySelectorAll('[data-fact]').forEach(n => {
    n.textContent = data[n.dataset.fact].toLocaleString('fr-FR',{maximumFractionDigits:5});
  });
  charts();fleetChart();wireRoute();wireLearning();modelChoice();
  const files = [['Choix du modèle et deux tableaux','notebooks/comparaison_ia.ipynb'],['Tables par train et repère de flotte','notebooks/neurona_alstom.ipynb'],['Classement et preuves','reports/final/top.csv'],['Comparaison des rames','experiments/ft3-decouverte/b2_secteurs.csv'],
    ['Comparaison des trois modèles','experiments/ft3-decouverte/apprentissage_horizons.csv'],['Table après chaque passage','experiments/ft3-decouverte/jumeau_horizon.csv'],['Validation sur les blocs de voie','experiments/comparatif-modeles/resultats.csv'],['Énergie du produit fini','reports/final/energie.md']];
  byId('sources').innerHTML = files.map(([name,file])=>`<p><a href="${repo}/blob/${data.revision}/${file}">${name} ↗</a></p>`).join('');
  sensorPoint = await loadJSON('media/repere.json');
  pinPosition();
  if (current === 1 && (!film || film.loop)) byId('pin').hidden = false;
} catch (error) {
  const message = document.createElement('p');
  message.role = 'alert';
  message.textContent = 'Le chargement des résultats a échoué. Rechargez la page pour réessayer.';
  document.querySelector('main').prepend(message);
  console.error(error);
}
