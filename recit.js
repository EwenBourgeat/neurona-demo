const canvas = document.querySelector('#monde');
const film = document.querySelector('#film');
const play = document.querySelector('#lecture');
const advance = document.querySelector('#suivant');
const invite = document.querySelector('#invite');
const captions = [...document.querySelectorAll('#phrases p')];
const starts = captions.map(p => Number(p.dataset.debut));
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const offline = document.querySelector('#film-autonome');
const maxScroll = () => Math.max(1,document.documentElement.scrollHeight-innerHeight);
const clamp = (x,lo=0,hi=1) => Math.min(hi,Math.max(lo,x));
let progress = clamp(scrollY/maxScroll()), active = -1, auto = false;
let world, filmLoaded = false, rendering = false, previousTime = 0, seconds = 0;
let quality = 0, sampleTime = 0, frames = 0;
const duration = 57;

function showCaption(p) {
  let index = 0;
  while (index+1 < starts.length && p >= starts[index+1]) index++;
  const enter = index===0 ? 1 : clamp((p-starts[index])/.012);
  const leave = index===starts.length-1 ? 1 : clamp((starts[index+1]-p)/.012);
  const opacity = Math.min(enter,leave);
  if (index!==active) {
    captions.forEach((c,i) => {
      c.style.opacity='0';c.classList.toggle('lisible',i===index);
      c.setAttribute('aria-hidden',String(i!==index));
    });
    active=index;
    const end = active===captions.length-1;
    document.querySelector('#projet').tabIndex = end ? 0 : -1;
    document.querySelector('#credit').hidden = !end;
    invite.textContent = end ? 'Revenir au départ' : active===0 ? 'Défiler pour suivre le train' : 'Continuer';
    advance.firstElementChild.textContent = end ? '↑' : '↓';
    updatePlay();
  }
  captions[index].style.opacity=String(opacity);
  captions[index].style.transform = reduced.matches ? '' : `translateY(${(1-opacity)*5}px)`;
}
function updatePlay() {
  play.classList.toggle('actif',auto);
  play.lastElementChild.textContent=auto ? 'Pause' : progress>.985 ? 'Rejouer' : 'Lire le récit';
  play.setAttribute('aria-pressed',String(auto));
}
function stopAuto() {auto=false;film.pause();updatePlay();}
function to(p) {scrollTo({top:clamp(p)*maxScroll(),behavior:'instant'});}
function next(dir) {
  stopAuto();
  const nextIndex = dir>0 && active===starts.length-1 ? 0 : clamp(active+dir,0,starts.length-1);
  scrollTo({top:(starts[nextIndex]+(nextIndex ? .023 : 0))*maxScroll(),behavior:reduced.matches?'instant':'smooth'});
}
advance.addEventListener('click',()=>next(1));
play.addEventListener('click',()=>{
  if (auto) {stopAuto();return;}
  if (progress>.985) {to(0);progress=0;}
  autoPosition=clamp(scrollY/maxScroll());
  auto=true;previousTime=performance.now();
  if (filmLoaded) {seek(autoPosition);film.play().catch(()=>{});}
  updatePlay();schedule();
});
for (const name of ['wheel','touchstart','pointerdown']) {
  addEventListener(name,e=>{if (!play.contains(e.target)) stopAuto();},{passive:true});
}
addEventListener('keydown',e=>{
  if (e.altKey||e.ctrlKey||e.metaKey||e.target.closest('button,a')) return;
  if (['ArrowDown','ArrowRight','PageDown',' ','ArrowUp','ArrowLeft','PageUp'].includes(e.key)) {
    e.preventDefault();next(['ArrowUp','ArrowLeft','PageUp'].includes(e.key)?-1:1);
  } else if (['Home','End'].includes(e.key)) {
    e.preventDefault();stopAuto();to(e.key==='Home'?0:1);schedule();
  }
});
function seek(p) {
  if (!filmLoaded||film.seeking) return;
  const time=p*Math.max(0,film.duration-1/24);
  if (Math.abs(film.currentTime-time)>.035) film.currentTime=time;
}
let loadingFilm = false;
async function useFilm() {
  world=undefined;canvas.classList.remove('pret');
  if (loadingFilm) {seek(progress);return;}
  loadingFilm = true;
  film.addEventListener('loadeddata',()=>{
    filmLoaded=Number.isFinite(film.duration);
    film.classList.add('pret');seek(progress);schedule();
  });
  film.addEventListener('seeked',()=>{if (film.paused) seek(progress);});
  film.addEventListener('ended',()=>{to(1);stopAuto();schedule();});
  if (offline) {
    film.src = 'data:video/mp4;base64,'+offline.textContent.trim();
  } else {
    // Un Blob permet aussi le déplacement dans le film sur les serveurs sans requêtes Range.
    const url = 'film/travelling.mp4';
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(String(response.status));
      film.src = URL.createObjectURL(await response.blob());
    } catch { film.src = url; }
  }
  film.load();
}
// Abscisse du repère sur les images du travelling large, pour le recadrage portrait.
const cadrages = [[0,.5],[.47,.5],[.50,.97],[.51,.86],[.515,.78],[.52,.715],
                  [.53,.62],[.54,.58],[.55,.60],[.565,.66],[.58,.62],[.595,.54],[.62,.50],[1,.50]];
function cadrerFilm(p) {
  const visible = (innerWidth/innerHeight)/(16/9);
  if (visible>=1) {film.style.objectPosition='center';return;}
  const i=cadrages.findIndex(c=>c[0]>=p);
  const [a,x]=cadrages[Math.max(i-1,0)], [b,y]=cadrages[Math.max(i,0)];
  const centre=b===a ? x : x+(y-x)*(p-a)/(b-a);
  film.style.objectPosition=`${100*clamp((centre-visible/2)/(1-visible))}% center`;
}
async function startScene() {
  if (offline || navigator.connection?.saveData) {useFilm();return;}
  // Ne charger le moteur 3D que si le navigateur dispose d’un rendu accéléré.
  const gl=canvas.getContext('webgl2',{alpha:false,antialias:true,powerPreference:'low-power'});
  if (!gl) {useFilm();return;}
  const info=gl.getExtension('WEBGL_debug_renderer_info');
  const gpu=info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  if (/swiftshader|llvmpipe|software rasterizer/i.test(gpu)) {useFilm();return;}
  try {
    const {ouvrirMonde}=await import('./monde.js');
    world=await ouvrirMonde(canvas);
    world.render(progress,0);canvas.classList.add('pret');schedule();
  } catch {useFilm();}
}
canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();useFilm();});
function schedule() {
  if (rendering||document.hidden) return;
  rendering=true;requestAnimationFrame(frame);
}
function frame(now) {
  rendering=false;
  const dt=previousTime ? Math.min((now-previousTime)/1000,.08) : 0;
  previousTime=now;
  let target=clamp(scrollY/maxScroll());
  if (auto) {
    autoPosition=filmLoaded && !film.paused ? clamp(film.currentTime/film.duration) : clamp(Math.max(autoPosition,target)+dt/duration);
    to(autoPosition);target=autoPosition;
    if (target>=1) stopAuto();
  } else autoPosition=target;
  const difference=target-progress;
  progress=reduced.matches || Math.abs(difference)<.00015 ? target : progress+difference*(1-Math.exp(-dt*13));
  showCaption(progress);
  if (world) {
    if (!reduced.matches) seconds+=dt;
    world.render(progress,seconds);
    if (!sampleTime) sampleTime=now;
    frames++;
    if (now-sampleTime>2400) {
      if (!reduced.matches && frames*1000/(now-sampleTime)<22) {
        if (!quality) {quality++;world.reduire();}
        else useFilm();
      }
      sampleTime=now;frames=0;
    }
  } else {
    cadrerFilm(progress);
    if (film.paused) seek(progress);
  }
  if (auto || (world&&!reduced.matches) || Math.abs(target-progress)>.0001) schedule();
}
let autoPosition=progress;
addEventListener('scroll',schedule,{passive:true});
addEventListener('resize',schedule);
reduced.addEventListener('change',schedule);
document.addEventListener('visibilitychange',()=>{
  previousTime=0;sampleTime=0;frames=0;
  if (document.hidden) stopAuto(); else schedule();
});
showCaption(progress);
schedule();
startScene().catch(useFilm);
