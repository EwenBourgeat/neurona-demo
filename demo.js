const byId = id => document.getElementById(id);
const scenes = [...document.querySelectorAll('.scene')];
const names = ['Départ', 'Capteur', 'Référence', 'Rames', 'Ligne', 'Apprentissage', 'Choix', 'Suite'];
const repo = 'https://github.com/EwenBourgeat/neurona';
const number = (value, digits = 0) => value.toLocaleString('fr-FR', {
  minimumFractionDigits: digits, maximumFractionDigits: digits
});
const km = meters => number(meters / 1000, 2);
const models = [
  {key:'table', name:'Table statistique', color:'#4A5560', dash:'8 5'},
  {key:'boosting', name:'Boosting', color:'#2E9E6B', dash:''},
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
  video.poster = 'media/' + (approach || id === 'depart' ? 'train' : 'capteur') + '.webp';
  const fallback = () => {
    if (film !== video) return;
    stopFilm();
    byId('pin').hidden = id !== 'capteur' || !sensorPoint;
  };
  video.addEventListener('error', fallback);
  function play(clip, loop) {
    video.loop = loop;
    video.src = 'media/' + clip + '.mp4';
    video.play().catch(fallback);
  }
  byId('shot-' + (id === 'depart' ? 'train' : 'capteur')).append(video);
  if (approach) {
    byId('pin').hidden = true;
    video.addEventListener('ended', () => {
      byId('pin').hidden = !sensorPoint;
      video.poster = 'media/capteur.webp';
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
function evidence(p) {
  if (!p) {
    byId('evidence').innerHTML = '<h3>Hors classement</h3><p class="reason">Ce tronçon ne figure pas parmi les priorités publiées. Choisissez un candidat pour ouvrir sa fiche.</p>';
    return;
  }
  const signal = [p.zone && 'Vibration répétée', p.shock && 'choc'].filter(Boolean).join(' + ');
  byId('evidence').innerHTML = `<span class="tag">${signal} · ${p.attribution === 'voie' ? 'équipe voie' : 'origine indéterminée'}</span><h3>Pourquoi inspecter ici&nbsp;?</h3><p class="reason"></p><p class="proof"><strong>${p.matches} / ${p.observed}</strong> passages concordants sur le secteur<br>${km(p.start)}–${km(p.end)} km · vers l’${p.direction === 'O' ? 'ouest' : 'est'}</p>`;
  byId('evidence').querySelector('.reason').textContent = p.reason;
}
const position = byId('position'), route = byId('route'), direction = byId('direction'), candidates = byId('candidates');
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
  for (const radio of candidates.querySelectorAll('input')) {
    radio.checked = Number(radio.value) === p?.rank;
  }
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
  for (const p of data.top) {
    const label = document.createElement('label');
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'candidate';
    radio.value = p.rank;
    const rank = document.createElement('b');
    rank.textContent = p.rank;
    const place = document.createElement('span');
    place.textContent = `${km(p.start)} km`;
    const way = document.createElement('small');
    const heading = p.direction === 'O' ? 'ouest' : 'est';
    way.textContent = `${p.route} · ${heading}`;
    radio.setAttribute('aria-label', `Rang ${p.rank}, ${km(p.start)} km, voie ${p.route} vers l’${heading}`);
    place.append(way);
    label.append(radio, rank, place);
    candidates.append(label);
  }
  candidates.onchange = event => selectCandidate(event.target.value);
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
  byId('model-choice').textContent = `Sur ${data.spatialBlocks} blocs de voie tenus à l’écart, le boosting réduit l’erreur moyenne de ${number(data.spatialGainMg,2)} mg face à la table. Le seuil de gain utile fixé par l’équipe était de ${number(data.minGain)} mg.`;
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
  const response = await fetch(path);
  if (!response.ok) throw new Error(path + ' · ' + response.status);
  return response.json();
}
try {
  data = await loadJSON('resultats.json');
  document.querySelectorAll('[data-fact]').forEach(n => {
    n.textContent = data[n.dataset.fact].toLocaleString('fr-FR',{maximumFractionDigits:5});
  });
  charts();wireRoute();wireLearning();
  const files = [['Classement et preuves','reports/final/top.csv'],['Comparaison des rames','experiments/ft3-decouverte/b2_secteurs.csv'],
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
