import * as THREE from './vendor/three.module.js';
import { RGBELoader } from './vendor/RGBELoader.js';
import { RoundedBoxGeometry } from './vendor/RoundedBoxGeometry.js';
import { mergeGeometries } from './vendor/BufferGeometryUtils.js';

// Décor, voies, caisses et bogies de la maquette de l’équipe.
export async function ouvrirMonde(canvas) {
const QUAL = {dpr:1.15, ombre:1024, herbe:0.16, cailloux:0.25, ciel:'decor/alps_field_4k.jpg'};
function mulberry32(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
  t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const rnd = mulberry32(11);
const R = (a, b) => a + (b - a) * rnd();
const f = v => v.toFixed(4);
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const DEG = Math.PI / 180;

// dimensions en mètres (voie normale, roue de 840 mm)
const RAIL_TOP = 0.55, RAIL_BASE = 0.378, RAIL_C = 0.7535, WHEEL_R = 0.42, AY = RAIL_TOP + WHEEL_R;
const BODY_Y0 = RAIL_TOP + 0.93, BODY_H = 2.78, BODY_W = 2.80, GAP = 0.72;

/* ================= rendu ================= */
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power', canvas });
renderer.setPixelRatio(Math.min(devicePixelRatio, QUAL.dpr));
renderer.setSize(canvas.clientWidth || innerWidth, canvas.clientHeight || innerHeight, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.0;

const ANISO = Math.min(8, renderer.capabilities.getMaxAnisotropy());

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 0.1, 9000);

const U = { time: { value: 0 }, scroll: { value: 0 }, rot: { value: 0 }, hzV: { value: 0.497 },
  fade: { value: new THREE.Vector2(150, 1500) }, sky: { value: null } };

/* ================= chargement des ressources (Poly Haven, CC0) ================= */
const tl = new THREE.TextureLoader();
const tex = (p, srgb) => tl.loadAsync('decor/' + p).then(t => { t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = ANISO; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; });
const [skyTex, hdr, gD, gN, gR, bD, bN, bR] = await Promise.all([
  tl.loadAsync(QUAL.ciel),
  new RGBELoader().setDataType(THREE.FloatType).loadAsync('decor/lumiere.hdr'),
  tex('leafy_grass_diff_1k.jpg', true), tex('leafy_grass_nor_gl_1k.jpg'), tex('leafy_grass_rough_1k.jpg'),
  tex('rocks_ground_02_col_1k.jpg', true), tex('rocks_ground_02_nor_gl_1k.jpg'), tex('rocks_ground_02_rough_1k.jpg'),
]);
skyTex.colorSpace = THREE.SRGBColorSpace; skyTex.anisotropy = 4;
U.sky.value = skyTex;

// éclairage d'ambiance : le ciel de la photo HDR, soleil retiré (le soleil est une lumière à part, avec ombres)
// le sol de la photo renvoie moins de lumière (sous un train, il est à l'ombre) : plus sombre et moins vert
{ const { data: d, width: w, height: h } = hdr.image;
  for (let p = 0; p < w * h; p++) { const i = p * 4; let r = d[i], g = d[i + 1], b = d[i + 2];
    const m = Math.max(r, g, b); if (m > 4) { const k = 4 / m; r *= k; g *= k; b *= k; }
    if (Math.floor(p / w) > h / 2) { const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      r = (l + (r - l) * 0.5) * 0.6; g = (l + (g - l) * 0.5) * 0.6; b = (l + (b - l) * 0.5) * 0.6; }
    d[i] = r; d[i + 1] = g; d[i + 2] = b; } }
hdr.mapping = THREE.EquirectangularReflectionMapping;
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromEquirectangular(hdr).texture;
scene.environmentIntensity = 1.0;
hdr.dispose(); pmrem.dispose();

/* ================= ciel et montagnes : panorama photo sur une sphère ================= */
const skyGeo = new THREE.SphereGeometry(1, 96, 48); skyGeo.scale(-1, 1, 1); skyGeo.rotateY(Math.PI);
const skyMat = new THREE.ShaderMaterial({
  uniforms: { map: { value: skyTex }, uBias: { value: 0 }, uGrade: { value: 1 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
  fragmentShader: `uniform sampler2D map; uniform float uBias; uniform float uGrade; varying vec2 vUv;
    void main(){
      vec3 c = texture2D(map, vUv, uBias).rgb;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      float bleu = clamp((c.b - max(c.r, c.g)) * 5.0, 0.0, 1.0) * smoothstep(0.06, 0.22, l);
      c = mix(c, c * vec3(0.74, 0.88, 1.03), bleu * uGrade);
      gl_FragColor = vec4(c, 1.0);
      #include <colorspace_fragment>
    }`,
  depthWrite: false,
});
const sky = new THREE.Mesh(skyGeo, skyMat);
sky.frustumCulled = false; sky.renderOrder = -10;
scene.add(sky);

function tournerCiel(r) { sky.rotation.y = r; scene.environmentRotation.set(0, r, 0); U.rot.value = r; }
tournerCiel(81 * DEG);

/* ================= soleil ================= */
const sun = new THREE.DirectionalLight(0xfff3e2, 2.7);
const sunDir = new THREE.Vector3();
function placerSoleil(az, el) { sunDir.set(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)); }
placerSoleil(45 * DEG, 40 * DEG);
sun.castShadow = true;
sun.shadow.mapSize.set(QUAL.ombre, QUAL.ombre);
sun.shadow.bias = -0.0002; sun.shadow.normalBias = 0.02;
scene.add(sun, sun.target);

/* ================= outils de shaders ================= */
const GLSL_OUTILS = `
float covg(float d){ return clamp(0.5 - d / max(fwidth(d), 1e-4), 0.0, 1.0); }
float sdRR(vec2 p, vec2 c, vec2 h, float r){ vec2 q = abs(p - c) - h + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
float bandeY(float y, float a, float b){ return covg(abs(y - 0.5 * (a + b)) - 0.5 * (b - a)); }`;

// fond dans la brume : au loin, chaque objet prend la couleur de l'horizon de la photo dans sa direction
function injecterAerien(sh) {
  sh.uniforms.uSky = U.sky; sh.uniforms.uRot = U.rot; sh.uniforms.uHzV = U.hzV; sh.uniforms.uFade = U.fade;
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vWP;')
    .replace('#include <project_vertex>', `#include <project_vertex>
      { vec4 wq = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          wq = instanceMatrix * wq;
        #endif
        vWP = (modelMatrix * wq).xyz; }`);
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', `#include <common>
      uniform sampler2D uSky; uniform float uRot; uniform float uHzV; uniform vec2 uFade;
      varying vec3 vWP;
      vec3 couleurHorizon(vec3 d){ float c = cos(uRot), s = sin(uRot);
        vec2 dl = vec2(d.x * c - d.z * s, d.x * s + d.z * c);
        float u = atan(dl.y, dl.x) * 0.15915494 + 0.5;
        return textureLod(uSky, vec2(u, uHzV), 4.0).rgb; }`)
    .replace('#include <colorspace_fragment>', `
      { vec3 dd = vWP - cameraPosition; float dist = length(dd);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, couleurHorizon(dd / dist), smoothstep(uFade.x, uFade.y, dist)); }
      #include <colorspace_fragment>`);
}
function aerien(mat, cle, extra) {
  mat.onBeforeCompile = sh => { injecterAerien(sh); if (extra) extra(sh); };
  mat.customProgramCacheKey = () => 'aer-' + cle;
  return mat;
}
function preparer(g) { g = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k); return g; }
const M4 = new THREE.Matrix4(), QT = new THREE.Quaternion(), EU = new THREE.Euler(), UN = V3(1, 1, 1);
function poser(g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) { g = g.clone(); g.applyMatrix4(M4.compose(V3(x, y, z), QT.setFromEuler(EU.set(rx, ry, rz)), UN)); return preparer(g); }
const cylZ = (r1, r2, h, s = 24) => new THREE.CylinderGeometry(r1, r2, h, s).rotateX(Math.PI / 2);
const cylX = (r, h, s = 16) => new THREE.CylinderGeometry(r, r, h, s).rotateZ(Math.PI / 2);
const rbox = (w, h, d, r = 0.02, s = 2) => new RoundedBoxGeometry(w, h, d, s, r);
function lofter(anneaux) {
  const M = anneaux[0].length, pos = [], idx = [];
  for (const a of anneaux) for (const p of a) pos.push(p[0], p[1], p[2]);
  for (let i = 0; i < anneaux.length - 1; i++) for (let j = 0; j < M; j++) {
    const a = i * M + j, b = i * M + (j + 1) % M, c = (i + 1) * M + j, d = (i + 1) * M + (j + 1) % M;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals(); return g;
}

/* ================= sol : prairie ================= */
const SOL_T = 2.4;
gN.offset = gD.offset; gR.offset = gD.offset;
const solGeo = new THREE.PlaneGeometry(6000, 6000); solGeo.rotateX(-Math.PI / 2);
{ const uv = solGeo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 6000 / SOL_T, uv.getY(i) * 6000 / SOL_T); }
const solMat = aerien(new THREE.MeshStandardMaterial({ map: gD, normalMap: gN, roughnessMap: gR, normalScale: new THREE.Vector2(0.9, 0.9) }), 'sol', sh => {
  sh.uniforms.uScroll = U.scroll;
  sh.uniforms.uG1 = { value: new THREE.Color(0x44552b) }; sh.uniforms.uG2 = { value: new THREE.Color(0x8e9c58) };
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', `#include <common>
      uniform float uScroll; uniform vec3 uG1; uniform vec3 uG2;
      float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
      float vn(vec2 p){ vec2 i = floor(p), q = fract(p); vec2 w = q * q * (3.0 - 2.0 * q);
        return mix(mix(h12(i), h12(i + vec2(1, 0)), w.x), mix(h12(i + vec2(0, 1)), h12(i + vec2(1, 1)), w.x), w.y); }`)
    .replace('#include <map_fragment>', `#include <map_fragment>
      { float l = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        vec2 q = vec2(vWP.x + uScroll, vWP.z);
        float m = vn(q * 0.06) * 0.6 + vn(q * 0.23) * 0.4;
        vec3 g = mix(uG1, uG2, smoothstep(0.04, 0.32, l)) * (0.80 + 0.40 * m);
        g = mix(g, g * vec3(1.20, 1.07, 0.74), smoothstep(0.45, 0.80, vn(q * 0.021)) * 0.6);
        diffuseColor.rgb = g; }`);
});
const sol = new THREE.Mesh(solGeo, solMat); sol.receiveShadow = true; scene.add(sol);

/* ================= voie : ballast, traverses béton, attaches, rails ================= */
bN.offset = bD.offset; bR.offset = bD.offset;
const BAL = [[-2.95, -0.03], [-2.55, 0.08], [-1.95, 0.29], [-1.72, 0.33], [1.72, 0.33], [1.95, 0.29], [2.55, 0.08], [2.95, -0.03]];
const hBallast = z => { const a = Math.abs(z); if (a <= 1.72) return 0.33; for (let i = 4; i < BAL.length - 1; i++) { const [z0, y0] = BAL[i], [z1, y1] = BAL[i + 1];
  if (a <= z1) return y0 + (y1 - y0) * (a - z0) / (z1 - z0); } return -0.03; };
{
  const pos = [], uvs = [], idx = [], n = BAL.length;
  for (const x of [-700, 300]) for (const [z, y] of BAL) { pos.push(x, y, z); uvs.push(x / 1.25, z / 1.25); }
  for (let i = 0; i < n - 1; i++) idx.push(i, i + 1, n + i, i + 1, n + i + 1, n + i);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx); g.computeVertexNormals();
  const m = aerien(new THREE.MeshStandardMaterial({ map: bD, normalMap: bN, roughnessMap: bR, normalScale: new THREE.Vector2(1.3, 1.3) }), 'ballast', sh => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      { float l = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114)); diffuseColor.rgb = vec3(l) * vec3(1.02, 1.0, 0.97) * 1.30; }`);
  });
  const ballast = new THREE.Mesh(g, m); ballast.receiveShadow = true; scene.add(ballast);
}
// rails (profil type UIC 60), bande de roulement brillante
{
  const s = new THREE.Shape(); const P1 = [[-0.075, 0], [0.075, 0], [0.075, 0.011], [0.012, 0.026], [0.0085, 0.036], [0.0085, 0.118], [0.028, 0.128], [0.036, 0.136], [0.036, 0.158]];
  s.moveTo(...P1[0]); for (const p of P1.slice(1)) s.lineTo(...p);
  s.quadraticCurveTo(0.036, 0.172, 0.022, 0.172); s.lineTo(-0.022, 0.172); s.quadraticCurveTo(-0.036, 0.172, -0.036, 0.158);
  for (const p of [[-0.036, 0.136], [-0.028, 0.128], [-0.0085, 0.118], [-0.0085, 0.036], [-0.012, 0.026], [-0.075, 0.011]]) s.lineTo(...p);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 1000, bevelEnabled: false, curveSegments: 6 });
  g.rotateY(Math.PI / 2); g.translate(-700, 0, 0);
  const m = aerien(new THREE.MeshStandardMaterial({ color: 0x5f5249, metalness: 0.7, roughness: 0.62 }), 'rail', sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vY;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvY = position.y;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vY;')
      .replace('#include <color_fragment>', '#include <color_fragment>\nfloat bande = smoothstep(0.163, 0.168, vY);\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.64, 0.66), bande);')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.2, bande);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 1.0, bande);');
  });
  for (const z of [-RAIL_C, RAIL_C]) { const r = new THREE.Mesh(g, m); r.position.set(0, RAIL_BASE, z); r.receiveShadow = true; scene.add(r); }
}
// traverses en béton et attaches (groupe qui défile, période 0,60 m)
const voieDefile = new THREE.Group(); scene.add(voieDefile);
{
  const s = new THREE.Shape(); const P2 = [[-1.3, 0], [1.3, 0], [1.3, 0.165], [1.18, 0.21], [0.52, 0.21], [0.32, 0.178], [-0.32, 0.178], [-0.52, 0.21], [-1.18, 0.21], [-1.3, 0.165]];
  s.moveTo(...P2[0]); for (const p of P2.slice(1)) s.lineTo(...p); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.22, bevelEnabled: true, bevelThickness: 0.014, bevelSize: 0.012, bevelSegments: 1 });
  g.translate(0, 0, -0.11); g.rotateY(Math.PI / 2);
  const X0 = -420, N = Math.round((120 - X0) / 0.6) + 2;
  const m = aerien(new THREE.MeshStandardMaterial({ color: 0x9a9892, roughness: 0.95 }), 'traverse');
  const im = new THREE.InstancedMesh(g, m, N), c = new THREE.Color();
  for (let i = 0; i < N; i++) { im.setMatrixAt(i, M4.makeTranslation(X0 + i * 0.6, 0.16, 0)); const l = R(0.78, 1.04); im.setColorAt(i, c.setRGB(l, l * 0.99, l * 0.96)); }
  im.receiveShadow = true; voieDefile.add(im);
  // attaches : semelle, deux attaches élastiques, deux boulons, par appui de rail
  const parts = [];
  for (const sz of [-1, 1]) {
    parts.push(poser(new THREE.BoxGeometry(0.19, 0.009, 0.17), 0, 0.374, 0));
    parts.push(poser(rbox(0.07, 0.05, 0.13, 0.012), 0, 0.395, sz * 0.118));
    parts.push(poser(new THREE.TorusGeometry(0.035, 0.0075, 6, 14, Math.PI * 1.25), 0, 0.41, sz * 0.09, 0, Math.PI / 2, 0));
    parts.push(poser(new THREE.CylinderGeometry(0.016, 0.016, 0.03, 8), 0.05, 0.43, sz * 0.13));
  }
  const ga = mergeGeometries(parts);
  const ma = aerien(new THREE.MeshStandardMaterial({ color: 0x2c2e30, roughness: 0.55, metalness: 0.6 }), 'attache');
  const NA = Math.round(120 / 0.6) * 2;
  const ia = new THREE.InstancedMesh(ga, ma, NA);
  let k = 0; for (let i = 0; i < NA / 2; i++) for (const z of [-RAIL_C, RAIL_C]) ia.setMatrixAt(k++, M4.makeTranslation(-60 + i * 0.6, 0, z));
  ia.receiveShadow = true; voieDefile.add(ia);
}
// cailloux de ballast en relief (près de la caméra seulement)
const cailloux = new THREE.Group(); scene.add(cailloux);
{
  const PER = 12, tuiles = [-4, -3, -2, -1, 0, 1, 2], parTuile = Math.round(800 * QUAL.cailloux);
  if (parTuile > 0) {
    const g = new THREE.IcosahedronGeometry(1, 0);
    const m = new THREE.MeshStandardMaterial({ color: 0x9a9893, roughness: 0.9, flatShading: true });
    const im = new THREE.InstancedMesh(g, m, parTuile * tuiles.length), c = new THREE.Color();
    const base = [];
    while (base.length < parTuile) {
      const x = R(0, PER), z = R(-2.75, 2.75);
      const dx = Math.abs(x - Math.round(x / 0.6) * 0.6);
      if (Math.abs(z) < 1.33 && dx < 0.15) continue;
      base.push([x, z, R(0.022, 0.05), R(0.016, 0.032), R(0.022, 0.05), R(0, 6.3), R(0, 6.3), R(0, 6.3), R(0.75, 1.1)]);
    }
    let k = 0;
    for (const t of tuiles) for (const [x, z, sx, sy, sz, a, b, cc, l] of base) {
      M4.compose(V3(x + t * PER, hBallast(z) + sy * 0.4, z), QT.setFromEuler(EU.set(a, b, cc)), V3(sx, sy, sz));
      im.setMatrixAt(k, M4); im.setColorAt(k++, c.setRGB(l, l, l * 0.98));
    }
    im.receiveShadow = true; cailloux.add(im);
  }
}
// touffes d'herbe en relief, le long de la voie seulement
const herbe = new THREE.Group(); scene.add(herbe);
{
  const PER = 12, tuiles = [-4, -3, -2, -1, 0, 1, 2, 3], parTuile = Math.round(1100 * QUAL.herbe);
  if (parTuile > 0) {
    const pos = [], col = [], nor = [], idx = [];
    const bas = new THREE.Color(0x34481f), haut = new THREE.Color(0x8fa255), sec = new THREE.Color(0x9c9157);
    for (let b = 0; b < 6; b++) {
      const ang = b / 6 * Math.PI * 2 + R(-0.4, 0.4), h = R(0.14, 0.32), w = R(0.010, 0.016), pench = R(0.03, 0.12);
      const ox = Math.cos(ang) * R(0, 0.05), oz = Math.sin(ang) * R(0, 0.05), dx = Math.cos(ang), dz = Math.sin(ang), px = -dz, pz = dx;
      const bout = rnd() < 0.18 ? sec : haut, i0 = pos.length / 3, nrm = V3(dx * 0.35, 1, dz * 0.35).normalize();
      for (let i = 0; i <= 3; i++) {
        const t = i / 3, y = h * t, off = pench * t * t, ww = w * (1 - 0.9 * t), cx = ox + dx * off, cz = oz + dz * off;
        const cc = bas.clone().lerp(bout, Math.pow(t, 0.8));
        if (i < 3) { pos.push(cx - px * ww, y, cz - pz * ww, cx + px * ww, y, cz + pz * ww); col.push(cc.r, cc.g, cc.b, cc.r, cc.g, cc.b); nor.push(nrm.x, nrm.y, nrm.z, nrm.x, nrm.y, nrm.z); }
        else { pos.push(cx, y, cz); col.push(cc.r, cc.g, cc.b); nor.push(nrm.x, nrm.y, nrm.z); }
      }
      for (let i = 0; i < 2; i++) { const a = i0 + i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      idx.push(i0 + 4, i0 + 5, i0 + 6);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.88 });
    m.onBeforeCompile = sh => { sh.uniforms.uTime = U.time;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          { float hh = clamp(position.y / 0.32, 0.0, 1.0);
            #ifdef USE_INSTANCING
              float ph = uTime * 1.6 + instanceMatrix[3][0] * 0.35 + instanceMatrix[3][2] * 0.6;
            #else
              float ph = uTime * 1.6;
            #endif
            transformed.x += (sin(ph) * 0.035 + sin(ph * 2.3) * 0.012) * hh * hh;
            transformed.z += cos(ph * 0.8) * 0.02 * hh * hh; }`); };
    m.customProgramCacheKey = () => 'herbe';
    const im = new THREE.InstancedMesh(g, m, parTuile * tuiles.length), c = new THREE.Color();
    const base = [];
    while (base.length < parTuile) {   // touffes groupées en plaques, plus denses près du ballast
      const cx = R(0, PER), cz = (rnd() < 0.5 ? -1 : 1) * (2.8 + 9.5 * Math.pow(rnd(), 2.2)), nb = 3 + Math.floor(rnd() * 6);
      for (let j = 0; j < nb && base.length < parTuile; j++) {
        const x = ((cx + (rnd() - 0.5) * 0.7) % PER + PER) % PER, z = cz + (rnd() - 0.5) * 0.6;
        if (Math.abs(z) < 2.72) continue;
        base.push([x, z, R(0, 6.3), R(0.45, 1.0), R(0.82, 1.12), R(-0.05, 0.05)]);
      }
    }
    let k = 0;
    for (const t of tuiles) for (const [x, z, a, s, l, h] of base) {
      M4.compose(V3(x + t * PER, 0, z), QT.setFromEuler(EU.set(0, a, 0)), V3(s, s * R(0.8, 1.2), s));
      im.setMatrixAt(k, M4); im.setColorAt(k++, c.setRGB(l * (1 + h), l, l * (1 - h)));
    }
    im.receiveShadow = true; herbe.add(im);
  }
}
// signaux le long de la voie (repères de vitesse), période 60 m
const poteaux = new THREE.Group(); scene.add(poteaux);
{
  const nP = 12, zP = -3.5;
  const mats = [aerien(new THREE.MeshStandardMaterial({ color: 0x9ba1a5, metalness: 0.85, roughness: 0.42 }), 'galva'),
    aerien(new THREE.MeshStandardMaterial({ color: 0x1e2328, roughness: 0.5, metalness: 0.3 }), 'tete'),
    new THREE.MeshBasicMaterial({ color: 0x45d896, toneMapped: false }),
    aerien(new THREE.MeshStandardMaterial({ color: 0x9d9b95, roughness: 0.95 }), 'socle')];
  const geos = [new THREE.CylinderGeometry(0.06, 0.075, 4.6, 12), rbox(0.30, 0.62, 0.24, 0.04), new THREE.SphereGeometry(0.055, 16, 8), new THREE.BoxGeometry(0.42, 0.3, 0.42)];
  const ys = [[2.3, 0], [4.45, 0.06], [4.58, 0.19], [0.15, 0]];
  geos.forEach((g, j) => { const im = new THREE.InstancedMesh(g, mats[j], nP);
    for (let k = 0; k < nP; k++) im.setMatrixAt(k, M4.makeTranslation(-480 + k * 60, ys[j][0], zP + ys[j][1]));
    im.castShadow = j < 2; poteaux.add(im); });
}

/* ================= le train ================= */
const train = new THREE.Group(); scene.add(train);
const chassis = new THREE.Group(); train.add(chassis);   // bogies et roues, sur la voie
const caisses = new THREE.Group(); train.add(caisses);   // caisses, sur la suspension

// --- caisse : section avec rentrée de caisse et toit arrondi, nez de cabine incliné
function profilCaisse(W, H) {
  const demi = [[0, 0], [W / 2 - 0.09, 0]], rb = 0.09, ys = 2.02, rentree = 0.07;
  for (let i = 1; i <= 5; i++) { const a = -Math.PI / 2 + i / 5 * Math.PI / 2; demi.push([W / 2 - rb + rb * Math.cos(a), rb + rb * Math.sin(a)]); }
  demi.push([W / 2, 1.05]);
  for (let i = 1; i <= 7; i++) { const y = 1.05 + i / 7 * (ys - 1.05), t = (y - 1.05) / (ys - 1.05); demi.push([W / 2 - rentree * t * t * (3 - 2 * t), y]); }
  const a = W / 2 - rentree, b = H - ys, n = 2.6;
  for (let i = 1; i <= 16; i++) { const t = i / 16 * Math.PI / 2; demi.push([a * Math.pow(Math.cos(t), 2 / n), ys + b * Math.pow(Math.sin(t), 2 / n)]); }
  demi[demi.length - 1][0] = 0;
  const anneau = demi.slice();
  for (let i = demi.length - 2; i >= 1; i--) anneau.push([-demi[i][0], demi[i][1]]);
  return anneau;
}
const retrait = (an, d, W, H) => { const sz = Math.max(0.004, 1 - d / (W / 2)), sy = Math.max(0.004, 1 - d / (H / 2));
  return an.map(([z, y]) => [z * sz, H / 2 + (y - H / 2) * sy]); };
const inclinaison = y => 0.78 * Math.pow(THREE.MathUtils.smoothstep(y, 1.02, BODY_H), 1.15);

function geometrieCaisse(L, cabine) {
  const W = BODY_W, H = BODY_H, base = profilCaisse(W, H), Dm = Math.min(W, H) / 2, re = 0.12;
  const centre = base.map(() => [0, H / 2]);
  const A = [];
  const pousse = (x, p, nez = 0, w = 0) => A.push(p.map(([z, y]) => [nez ? x - inclinaison(y) - w * 0.10 * (z / (W / 2)) ** 2 : x, y, z]));
  pousse(0, centre);
  for (let k = 6; k >= 0; k--) pousse(0, retrait(base, re + (Dm - re) * k / 7, W, H));
  for (let k = 1; k <= 5; k++) { const t = k / 5 * Math.PI / 2; pousse(re * (1 - Math.cos(t)), retrait(base, re * (1 - Math.sin(t)), W, H)); }
  if (cabine) {
    const Ln = 0.62, Rn = 0.42;
    pousse(L - Ln, base, 1, 0);
    for (let k = 1; k <= 12; k++) { const t = k / 12 * Math.PI / 2; pousse(L - Ln + Ln * Math.sin(t), retrait(base, Rn * (1 - Math.cos(t)), W, H), 1, Math.sin(t)); }
    for (let k = 1; k <= 8; k++) pousse(L, retrait(base, Rn + (Dm - Rn) * k / 8 * 0.985, W, H), 1, 1);
    pousse(L, centre, 1, 1);
  } else {
    pousse(L - re, base);
    for (let k = 4; k >= 0; k--) { const t = k / 5 * Math.PI / 2; pousse(L - re * (1 - Math.cos(t)), retrait(base, re * (1 - Math.sin(t)), W, H)); }
    for (let k = 1; k <= 7; k++) pousse(L, retrait(base, re + (Dm - re) * k / 7 * 0.985, W, H));
    pousse(L, centre);
  }
  return lofter(A);
}

function fenetresEntre(portes, debut, fin) {
  const res = []; let a = debut;
  const segs = [];
  for (const d of [...portes].sort((p, q) => p - q)) { segs.push([a, d - 0.80]); a = d + 0.80; }
  segs.push([a, fin]);
  for (const [p, q] of segs) { const l = q - p; if (l < 0.6) continue;
    if (l < 1.9) res.push([(p + q) / 2, l / 2]); else { const hw = (l - 0.14) / 4; res.push([p + hw, hw], [q - hw, hw]); } }
  return res;
}
// livrée dessinée au pixel près dans le shader : vitres, portes, filet vert, joints, phares
function materiauCaisse(L, cabine, portes) {
  const fen = fenetresEntre(portes, 0.35, cabine ? L - 1.95 : L - 0.35);
  const glFen = fen.map(([cx, hw]) => `vitre = max(vitre, covg(sdRR(ps, vec2(${f(cx)}, 1.71), vec2(${f(hw)}, 0.40), 0.09)));`).join('\n');
  const glPortes = portes.map(d => `
    joint = max(joint, covg(abs(sdRR(ps, vec2(${f(d)}, 1.10), vec2(0.66, 1.06), 0.05)) - 0.006));
    joint = max(joint, covg(abs(P.x - ${f(d)}) - 0.010) * bandeY(P.y, 0.05, 2.15));
    vitre = max(vitre, covg(sdRR(ps, vec2(${f(d - 0.33)}, 1.56), vec2(0.20, 0.47), 0.07)));
    vitre = max(vitre, covg(sdRR(ps, vec2(${f(d + 0.33)}, 1.56), vec2(0.20, 0.47), 0.07)));
    bouton = max(bouton, covg(length(ps - vec2(${f(d + 0.11)}, 1.06)) - 0.026));`).join('\n');
  const glCab = cabine ? `vitre = max(vitre, covg(sdRR(ps, vec2(${f(L - 1.42)}, 1.71), vec2(0.40, 0.40), 0.09)));` : '';
  const m = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.30, metalness: 0.0, clearcoat: 1.0, clearcoatRoughness: 0.06 });
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, { uCaisse: { value: new THREE.Color(0xe4e8e7) }, uToit: { value: new THREE.Color(0xb3b9bc) },
      uSombre: { value: new THREE.Color(0x4a5560) }, uSignal: { value: new THREE.Color(0x2e9e6b) }, uVitre: { value: new THREE.Color(0x070a0c) } });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vObj; varying vec3 vObjN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj = position; vObjN = normal;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vObj; varying vec3 vObjN;
        uniform vec3 uCaisse, uToit, uSombre, uSignal, uVitre;
        ${GLSL_OUTILS}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 P = vObj; vec3 Nn = normalize(vObjN);
        float cote = smoothstep(0.55, 0.78, abs(Nn.z));
        float toit = smoothstep(0.50, 0.78, Nn.y);
        float dessous = smoothstep(0.40, 0.70, -Nn.y);
        float avant = ${cabine ? `smoothstep(0.30, 0.55, Nn.x) * step(${f(L - 2.8)}, P.x)` : '0.0'};
        float bout = smoothstep(0.55, 0.80, -Nn.x)${cabine ? '' : ' + smoothstep(0.55, 0.80, Nn.x)'};
        vec2 ps = P.xy;
        float vitre = 0.0, joint = 0.0, phare = 0.0, bouton = 0.0;
        ${glFen}
        ${glPortes}
        ${glCab}
        vitre *= cote; joint *= cote; bouton *= cote;
        float filet = bandeY(P.y, 1.12, 1.165) * clamp(cote + avant, 0.0, 1.0);
        float jupe = (1.0 - smoothstep(0.30, 0.31, P.y)) * cote;
        joint = max(joint, cote * covg(abs(P.y - 0.305) - 0.004));
        vec2 pf = vec2(P.z, P.y);
        float pb = covg(sdRR(pf, vec2(0.0, 1.80), vec2(1.02, 0.52), 0.24)) * avant;
        float girouette = covg(sdRR(pf, vec2(0.0, 2.45), vec2(0.46, 0.06), 0.03)) * avant;
        float masque = avant * (1.0 - smoothstep(1.06, 1.08, P.y));
        float boitier = avant * max(covg(sdRR(pf, vec2(0.845, 0.64), vec2(0.21, 0.065), 0.06)), covg(sdRR(pf, vec2(-0.845, 0.64), vec2(0.21, 0.065), 0.06)));
        phare = avant * max(max(covg(length(pf - vec2(0.74, 0.64)) - 0.042), covg(length(pf - vec2(0.95, 0.64)) - 0.042)),
                            max(covg(length(pf - vec2(-0.74, 0.64)) - 0.042), covg(length(pf - vec2(-0.95, 0.64)) - 0.042)));
        joint = max(joint, avant * covg(abs(sdRR(pf, vec2(0.0, 1.80), vec2(1.02, 0.52), 0.24)) - 0.014));
        vitre = max(vitre, max(max(pb, girouette), boitier));
        float sombre = clamp(jupe + masque + dessous + bout, 0.0, 1.0);
        vec3 cc = uCaisse;
        cc = mix(cc, uToit, toit);
        cc = mix(cc, uSombre, sombre);
        cc = mix(cc, uSignal, filet);
        cc = mix(cc, vec3(0.010), joint);
        cc = mix(cc, uVitre, vitre);
        cc = mix(cc, vec3(0.92), phare);
        cc = mix(cc, uSignal, bouton);
        cc *= mix(mix(0.80, 1.0, smoothstep(0.0, 1.1, P.y)), 1.0, vitre);
        diffuseColor.rgb = cc;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.5, max(toit, sombre));
        roughnessFactor = mix(roughnessFactor, 0.03, vitre);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += phare * vec3(8.0, 7.7, 7.0) + bouton * vec3(0.05, 0.6, 0.3);`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        material.clearcoat *= 1.0 - 0.85 * clamp(jupe + dessous + bout + toit, 0.0, 1.0);`);
  };
  m.customProgramCacheKey = () => `caisse-${L}-${cabine}-${portes.join('_')}`;
  return m;
}

const matEquip = new THREE.MeshStandardMaterial({ color: 0x30363b, roughness: 0.6, metalness: 0.35 });
const matToitEq = new THREE.MeshStandardMaterial({ color: 0xbfc5c8, roughness: 0.42, metalness: 0.55 });
const matGrille = new THREE.MeshStandardMaterial({ color: 0x3a4045, roughness: 0.7, metalness: 0.4 });
const matSoufflet = new THREE.MeshStandardMaterial({ color: 0x1c1f22, roughness: 0.86 });
function texteHalo() { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.22, 'rgba(255,255,255,.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); }
const HALO = texteHalo();

const VOITURES = [
  { L: 16.2, cab: true, xa: -16.2, inv: false, portes: [3.6, 8.4, 13.2] },
  { L: 15.6, cab: false, xa: -16.2 - GAP - 15.6, inv: false, portes: [3.0, 7.8, 12.6] },
  { L: 16.2, cab: true, xa: -16.2 - GAP - 15.6 - GAP - 16.2, inv: true, portes: [3.6, 8.4, 13.2] },
];
const geoCab = geometrieCaisse(16.2, true), geoMil = geometrieCaisse(15.6, false);
const matCab = materiauCaisse(16.2, true, [3.6, 8.4, 13.2]), matMil = materiauCaisse(15.6, false, [3.0, 7.8, 12.6]);
const BOGIES_X = [];
for (const v of VOITURES) {
  const gv = new THREE.Group();
  gv.position.x = v.inv ? v.xa + v.L : v.xa; if (v.inv) gv.rotation.y = Math.PI;
  const corps = new THREE.Mesh(v.cab ? geoCab : geoMil, v.cab ? matCab : matMil);
  corps.position.y = BODY_Y0; corps.castShadow = true; corps.receiveShadow = true; gv.add(corps);
  // équipements de toiture
  const toit = [], grille = [];
  for (const fx of [0.28, 0.72]) { const x = v.L * fx;
    toit.push(poser(rbox(2.5, 0.30, 1.85, 0.07, 3), x, BODY_Y0 + BODY_H + 0.11, 0));
    grille.push(poser(new THREE.BoxGeometry(1.7, 0.02, 1.3), x, BODY_Y0 + BODY_H + 0.265, 0));
    for (let k = -3; k <= 3; k++) grille.push(poser(new THREE.BoxGeometry(0.03, 0.03, 1.32), x + k * 0.24, BODY_Y0 + BODY_H + 0.28, 0)); }
  const mt = new THREE.Mesh(mergeGeometries(toit), matToitEq); mt.castShadow = true; gv.add(mt);
  gv.add(new THREE.Mesh(mergeGeometries(grille), matGrille));
  // coffres sous caisse
  const eq = [], a0 = 4.35, a1 = v.L - 4.35, lseg = (a1 - a0 - 0.6) / 3;
  for (let k = 0; k < 3; k++) { const x = a0 + lseg / 2 + k * (lseg + 0.3); eq.push(poser(rbox(lseg, 0.5, 2.1, 0.03), x, BODY_Y0 - 0.25, 0));
    for (let r = 0; r < 5; r++) eq.push(poser(new THREE.BoxGeometry(0.02, 0.36, 2.14), x - lseg / 2 + 0.25 + r * 0.12, BODY_Y0 - 0.25, 0)); }
  // chasse-obstacles et caméras de rétrovision côté cabine
  if (v.cab) {
    const s = new THREE.Shape(); [[v.L - 0.95, 0.02], [v.L - 0.05, 0.02], [v.L - 0.11, -0.40], [v.L - 0.27, -0.69], [v.L - 0.95, -0.69]].forEach(([x, y], i) => i ? s.lineTo(x, y) : s.moveTo(x, y)); s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: 1.94, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.025, bevelSegments: 2 });
    g.translate(0, BODY_Y0, -0.97); eq.push(preparer(g));
    for (const sz of [-1, 1]) { eq.push(poser(new THREE.BoxGeometry(0.05, 0.04, 0.14), v.L - 0.95, BODY_Y0 + 2.08, sz * 1.42));
      eq.push(poser(rbox(0.16, 0.11, 0.08, 0.02), v.L - 0.95, BODY_Y0 + 2.08, sz * 1.50)); }
  }
  const me = new THREE.Mesh(mergeGeometries(eq), matEquip); me.castShadow = true; me.receiveShadow = true; gv.add(me);
  // phares allumés (halo léger)
  if (v.cab && !v.inv) for (const sz of [-1, 1]) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: HALO, color: 0xfff6e8, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.55, toneMapped: false }));
    sp.position.set(v.L + 0.04, BODY_Y0 + 0.64, sz * 0.84); sp.scale.set(0.9, 0.9, 1); gv.add(sp); }
  caisses.add(gv);
  BOGIES_X.push(v.xa + 2.75, v.xa + v.L - 2.75);
}
// soufflets d'intercirculation
{
  const parts = [], M = 48, F = 7;
  for (const xa of [VOITURES[1].xa + VOITURES[1].L, VOITURES[2].xa + VOITURES[2].L]) {
    const A = [];
    for (let k = 0; k <= 2 * F; k++) { const ins = k % 2 ? 0.06 : 0, x = xa + k * GAP / (2 * F), a = 1.16 - ins, b = 1.225 - ins, cy = BODY_Y0 + 1.325, ring = [];
      for (let j = 0; j < M; j++) { const t = -Math.PI / 2 + j / M * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
        ring.push([x, cy + b * Math.sign(s) * Math.pow(Math.abs(s), 2 / 6), a * Math.sign(c) * Math.pow(Math.abs(c), 2 / 6)]); }
      A.push(ring); }
    parts.push(preparer(lofter(A)));
  }
  const ms = new THREE.Mesh(mergeGeometries(parts), matSoufflet); ms.castShadow = true; caisses.add(ms);
}

// --- bogie moteur détaillé : longerons, traverses, boîtes d'essieu, ressorts, coussins d'air,
//     deux moteurs de traction (TM1, TM2), réducteurs, freins, amortisseurs, capteurs et câbles
class Helice extends THREE.Curve { constructor(r, h, n) { super(); this.r = r; this.h = h; this.n = n; }
  getPoint(u, t = new THREE.Vector3()) { const a = u * this.n * Math.PI * 2; return t.set(Math.cos(a) * this.r, u * this.h, Math.sin(a) * this.r); } }
const CAPTEURS = [];   // positions locales (bogie) des capteurs, pour les voyants
function geometriesBogie() {
  const P = { cadre: [], moteur: [], caoutchouc: [], sombre: [], clair: [], alu: [], led: [] };
  const add = (k, g, ...t) => P[k].push(poser(g, ...t));
  const sf = new THREE.Shape();
  [[-1.38, AY + 0.17], [-0.66, AY + 0.17], [-0.46, AY], [0.46, AY], [0.66, AY + 0.17], [1.38, AY + 0.17],
   [1.38, AY + 0.40], [0.64, AY + 0.40], [0.44, AY + 0.24], [-0.44, AY + 0.24], [-0.64, AY + 0.40], [-1.38, AY + 0.40]].forEach(([x, y], i) => i ? sf.lineTo(x, y) : sf.moveTo(x, y));
  sf.closePath();
  const sfg = new THREE.ExtrudeGeometry(sf, { depth: 0.12, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 2 }); sfg.translate(0, 0, -0.06);
  for (const s of [-1, 1]) add('cadre', sfg, 0, 0, s * 1.03);
  for (const x of [-0.20, 0.20]) add('cadre', cylZ(0.075, 0.075, 2.0, 20), x, AY + 0.10, 0);
  const ressort = new THREE.TubeGeometry(new Helice(0.068, 0.155, 4.5), 90, 0.0125, 6, false);
  for (const x of [-1.05, 1.05]) for (const s of [-1, 1]) {
    add('cadre', cylZ(0.12, 0.12, 0.20, 24), x, AY, s * 1.02);
    add('sombre', cylZ(0.095, 0.10, 0.03, 24), x, AY, s * 1.135);
    for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; add('clair', cylZ(0.011, 0.011, 0.02, 8), x + Math.cos(a) * 0.072, AY + Math.sin(a) * 0.072, s * 1.155); }
    add('cadre', rbox(0.66, 0.05, 0.15, 0.015), x, AY - 0.03, s * 1.02);
    for (const dx of [-0.24, 0.24]) add('cadre', ressort, x + dx, AY - 0.005, s * 1.02);
  }
  const coussin = new THREE.LatheGeometry([[0, 0], [0.19, 0], [0.235, 0.035], [0.27, 0.10], [0.265, 0.165], [0.225, 0.215], [0.20, 0.235], [0, 0.235]].map(([r, y]) => new THREE.Vector2(r, y)), 32);
  for (const s of [-1, 1]) { add('caoutchouc', coussin, 0, AY + 0.26, s * 1.03); add('cadre', new THREE.CylinderGeometry(0.25, 0.25, 0.02, 32), 0, BODY_Y0 - 0.01, s * 1.03); }
  for (const sg of [1, -1]) {
    const xm = sg * 0.52;
    add('moteur', cylZ(0.24, 0.24, 0.74, 36), xm, AY - 0.02, -0.07);
    for (let k = 0; k < 8; k++) add('moteur', cylZ(0.256, 0.256, 0.014, 36), xm, AY - 0.02, -0.38 + k * 0.08);
    add('moteur', cylZ(0.235, 0.215, 0.05, 36), xm, AY - 0.02, 0.325);
    add('sombre', cylZ(0.075, 0.075, 0.05, 20), xm, AY - 0.02, 0.37);
    for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2 + 0.2; add('clair', cylZ(0.012, 0.012, 0.02, 8), xm + Math.cos(a) * 0.17, AY - 0.02 + Math.sin(a) * 0.17, 0.355); }
    add('moteur', rbox(0.20, 0.12, 0.17, 0.015), xm, AY + 0.27, -0.12);
    add('cadre', rbox(0.14, 0.09, 0.56, 0.012), sg * 0.30, AY + 0.05, -0.07);
    add('moteur', rbox(0.95, 0.40, 0.18, 0.05, 3), sg * 0.785, AY - 0.02, -0.53);
    // capteur : boîtier aluminium, 4 vis, presse-étoupe, câble, voyant vert
    const xs = xm - sg * 0.11, ysn = AY - 0.10;
    add('alu', rbox(0.10, 0.07, 0.045, 0.008), xs, ysn, 0.3725);
    for (const [dx, dy] of [[-0.04, -0.025], [0.04, -0.025], [-0.04, 0.025], [0.04, 0.025]]) add('clair', cylZ(0.005, 0.005, 0.008, 8), xs + dx, ysn + dy, 0.397);
    add('caoutchouc', new THREE.CylinderGeometry(0.010, 0.012, 0.03, 10), xs + sg * 0.02, ysn + 0.05, 0.37);
    const cable = new THREE.CatmullRomCurve3([V3(xs + sg * 0.02, ysn + 0.064, 0.37), V3(xs + sg * 0.02, ysn + 0.13, 0.40), V3(xs - sg * 0.08, ysn + 0.24, 0.55), V3(xs - sg * 0.22, AY + 0.20, 0.80), V3(xs - sg * 0.30, AY + 0.27, 0.94)]);
    add('caoutchouc', new THREE.TubeGeometry(cable, 40, 0.0065, 6, false));
    add('led', new THREE.SphereGeometry(0.0055, 10, 6), xs - sg * 0.03, ysn + 0.012, 0.396);
    CAPTEURS.push({ sg, led: V3(xs - sg * 0.03, ysn + 0.012, 0.40), boite: V3(xs, ysn, 0.395) });
  }
  for (const x of [-1.56, 1.56]) for (const s of [-1, 1]) {
    add('cadre', rbox(0.15, 0.26, 0.20, 0.02), x, AY + 0.02, s * 0.75);
    add('sombre', new THREE.BoxGeometry(0.04, 0.24, 0.11), x - Math.sign(x) * 0.085, AY, s * 0.75);
    add('cadre', new THREE.BoxGeometry(0.10, 0.06, 0.30), x - Math.sign(x) * 0.10, AY + 0.20, s * 0.90);
  }
  for (const s of [-1, 1]) {
    add('cadre', cylX(0.045, 0.50, 14), -0.30, AY + 0.32, s * 1.24);
    add('clair', cylX(0.017, 0.34, 10), -0.70, AY + 0.32, s * 1.24);
    add('cadre', new THREE.BoxGeometry(0.10, 0.12, 0.10), 0.0, AY + 0.32, s * 1.18);
  }
  return Object.fromEntries(Object.entries(P).map(([k, v]) => [k, mergeGeometries(v)]));
}
const MATB = {
  cadre: new THREE.MeshStandardMaterial({ color: 0x2b3034, roughness: 0.55, metalness: 0.3, envMapIntensity: 0.85 }),
  moteur: new THREE.MeshStandardMaterial({ color: 0x3b4248, roughness: 0.5, metalness: 0.45, envMapIntensity: 0.85 }),
  caoutchouc: new THREE.MeshStandardMaterial({ color: 0x18191a, roughness: 0.82, envMapIntensity: 0.6 }),
  sombre: new THREE.MeshStandardMaterial({ color: 0x4a4440, roughness: 0.62, metalness: 0.7, envMapIntensity: 0.8 }),
  clair: new THREE.MeshStandardMaterial({ color: 0xb8bdc1, roughness: 0.26, metalness: 1.0, envMapIntensity: 1.0 }),
  alu: new THREE.MeshStandardMaterial({ color: 0xc9ced3, roughness: 0.32, metalness: 1.0 }),
  led: new THREE.MeshBasicMaterial({ color: 0x5dffb0, toneMapped: false }),
};
{
  const geos = geometriesBogie();
  for (const [k, g] of Object.entries(geos)) {
    const im = new THREE.InstancedMesh(g, MATB[k], BOGIES_X.length);
    BOGIES_X.forEach((x, i) => im.setMatrixAt(i, M4.makeTranslation(x, 0, 0)));
    im.castShadow = k !== 'led'; im.receiveShadow = true; chassis.add(im);
  }
}
// essieux montés (roues profilées : table de roulement polie, boudin, toile)
const essieux = {};
{
  const v2 = a => a.map(([r, h]) => new THREE.Vector2(r, h));
  const roul = v2([[0.430, 0.000], [0.443, 0.006], [0.449, 0.016], [0.446, 0.025], [0.433, 0.033], [0.4245, 0.042], [0.4215, 0.060], [0.4195, 0.085], [0.4170, 0.110], [0.4120, 0.128], [0.4060, 0.135]]);
  const ext = v2([[0.4060, 0.135], [0.372, 0.135], [0.355, 0.118], [0.300, 0.098], [0.200, 0.100], [0.150, 0.115], [0.128, 0.145], [0.125, 0.168], [0.080, 0.168]]);
  const int = v2([[0.080, -0.035], [0.125, -0.035], [0.130, -0.005], [0.160, 0.018], [0.300, 0.034], [0.352, 0.028], [0.366, 0.000], [0.430, 0.000]]);
  const clair = [], sombre = [];
  for (const s of [-1, 1]) {
    const pose = g => preparer(g.rotateX(s * Math.PI / 2).translate(0, 0, s * 0.68));
    clair.push(pose(new THREE.LatheGeometry(roul, 64)));
    sombre.push(pose(new THREE.LatheGeometry(ext, 64)), pose(new THREE.LatheGeometry(int, 64)));
  }
  sombre.push(preparer(cylZ(0.085, 0.085, 2.25, 20)));
  const mats = { clair: new THREE.MeshStandardMaterial({ color: 0x8e9396, metalness: 1, roughness: 0.33, side: THREE.DoubleSide, envMapIntensity: 0.6 }),
    sombre: new THREE.MeshStandardMaterial({ color: 0x4a4440, metalness: 0.7, roughness: 0.62, side: THREE.DoubleSide, envMapIntensity: 0.55 }) };
  for (const k of ['clair', 'sombre']) { const im = new THREE.InstancedMesh(mergeGeometries(k === 'clair' ? clair : sombre), mats[k], BOGIES_X.length * 2);
    im.castShadow = true; im.receiveShadow = true; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); chassis.add(im); essieux[k] = im; }
}
const ESSIEUX_X = BOGIES_X.flatMap(x => [x - 1.05, x + 1.05]);
function tournerRoues(angle) {
  QT.setFromAxisAngle(V3(0, 0, 1), -angle);
  ESSIEUX_X.forEach((x, i) => { M4.compose(V3(x, AY, 0), QT, UN); essieux.clair.setMatrixAt(i, M4); essieux.sombre.setMatrixAt(i, M4); });
  essieux.clair.instanceMatrix.needsUpdate = true; essieux.sombre.instanceMatrix.needsUpdate = true;
}
// voyants verts des capteurs (halo) et marquages peints au pochoir
const voyants = [];
for (const xb of BOGIES_X) for (const c of CAPTEURS) {
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: HALO, color: 0x3dff9a, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false }));
  sp.position.set(xb + c.led.x, c.led.y, c.led.z + 0.004); sp.scale.set(0.05, 0.05, 1); chassis.add(sp); voyants.push(sp);
}
function pochoir(txt, w, h) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128; const x = c.getContext('2d');
  x.fillStyle = '#e7ebe8'; x.font = '700 86px "DIN Condensed","Arial Narrow","Helvetica Neue",Arial,sans-serif'; x.textBaseline = 'middle'; x.fillText(txt, 10, 70);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = ANISO;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2 }));
  return m;
}
const XB1 = BOGIES_X[1];   // bogie avant de la voiture de tête
{ const b1 = pochoir('B1', 0.20, 0.10); b1.position.set(XB1 + 0.98, AY + 0.285, 1.113); chassis.add(b1);
  const tm = pochoir('TM1', 0.12, 0.06); tm.position.set(XB1 + 0.52 + 0.05, AY + 0.10, 0.352); chassis.add(tm); }
const CAPTEUR_HEROS = V3(XB1 + CAPTEURS[0].boite.x, CAPTEURS[0].boite.y, CAPTEURS[0].boite.z);

const projecteur = new THREE.SpotLight(0xfff1dc, 0, 0, .35, .9, 2);
scene.add(projecteur, projecteur.target);

const signal = 0x2e9e6b;
const balises = new THREE.Group();
scene.add(balises);
const peinture = new THREE.MeshBasicMaterial({color:signal,transparent:true,opacity:0,depthWrite:false,toneMapped:false});
const trace = new THREE.MeshBasicMaterial({color:signal,transparent:true,opacity:0,depthWrite:false,toneMapped:false,side:THREE.DoubleSide});
for (const x of [-20,0,20]) {
  const section = new THREE.Group();
  section.position.x = x;
  const bande = new THREE.Mesh(new THREE.PlaneGeometry(1.3,3.8),trace);
  bande.rotation.x = -Math.PI/2;
  bande.position.y = RAIL_TOP + .015;
  section.add(bande);
  for (const z of [-1.6,1.6]) {
    const trait = new THREE.Mesh(new THREE.BoxGeometry(1.3,.04,.12),peinture);
    trait.position.set(0,RAIL_TOP+.04,z);
    section.add(trait);
  }
  const mat = new THREE.Mesh(new THREE.CylinderGeometry(.065,.065,1.1,10),peinture);
  mat.position.set(0,.92,1.77);section.add(mat);
  const point = new THREE.Mesh(new THREE.TorusGeometry(.24,.065,10,32),peinture);
  point.position.set(0,1.65,1.77);section.add(point);
  balises.add(section);
}
function anneau(rx,ry,couleur) {
  const points = Array.from({length:64},(_,i) => V3(rx*Math.cos(i*Math.PI/32),ry*Math.sin(i*Math.PI/32),0));
  const courbe = new THREE.CatmullRomCurve3(points,true);
  return new THREE.Mesh(new THREE.TubeGeometry(courbe,64,Math.max(.006,rx*.012),6,true),
    new THREE.MeshBasicMaterial({color:couleur,transparent:true,depthWrite:false,toneMapped:false}));
}
const XB2 = BOGIES_X[0];
const haloBogie = anneau(1.63,.66,signal);
haloBogie.position.set(XB2,1.01,1.31);
chassis.add(haloBogie);
const lueur = new THREE.Sprite(new THREE.SpriteMaterial({map:HALO,color:signal,transparent:true,depthWrite:false,toneMapped:false}));
lueur.scale.set(3.5,1.3,1);lueur.position.copy(haloBogie.position);chassis.add(lueur);
const haloCapteur = anneau(.083,.064,signal);
haloCapteur.position.copy(CAPTEUR_HEROS);haloCapteur.position.z += .06;chassis.add(haloCapteur);

// Un seul rail de caméra. Les positions et cibles restent dans le repère du train.
// Les abscisses sont des positions de mise en scène, sans rapport avec le réseau réel.
const plans = [
  [0,    [16,3.3,9],  [-6,2.1,0],34],
  [.12,  [11,2.2,7],  [-4,1.9,0],35],
  [.21,  [4.3,1.45,5.1], [XB1,1.25,0],37],
  [.30,  [XB1+.80,.73,1.98], [XB1+.45,.88,.40],33],
  [.36,  [XB1+.73,.71,2.04], [XB1+.44,.88,.39],33],
  [.43,  [4.1,2.5,5.9], [1,.60,.4],40],
  [.53,  [9,4.4,8.2], [1.4,.6,.35],43],
  [.58,  [3,3.7,10], [-4,1.15,0],42],
  [.66,  [XB2+2,.98,4.3], [XB2,.98,.2],44],
  [.71,  [XB2+.9,1.2,4.8], [XB2,1,.15],42],
  [.79,  [XB2+5,3.3,12], [XB2+1,1.4,0],40],
  [.87,  [-30,4.2,22], [-19,1.9,0],40],
  [.94,  [-62,4.4,16], [-33,2.0,0],38],
  [1,    [-100,4.7,18], [-36,2.2,0],38],
];
const eye = new THREE.Vector3(), look = new THREE.Vector3(), lightCenter = new THREE.Vector3();
const smooth = THREE.MathUtils.smoothstep;
function envelope(p,a,b,c,d) { return smooth(p,a,b)*(1-smooth(p,c,d)); }
let lastWidth=0,lastHeight=0,quality=1;
function render(progress,seconds=0) {
  const width = canvas.clientWidth || innerWidth, height = canvas.clientHeight || innerHeight;
  if (width!==lastWidth || height!==lastHeight) {
    lastWidth=width;lastHeight=height;
    renderer.setPixelRatio(Math.min(devicePixelRatio,QUAL.dpr,1280/Math.max(width,height))*quality);
    renderer.setSize(width,height,false);
  }
  const p = THREE.MathUtils.clamp(progress,0,1);
  let i=0;
  while (i<plans.length-2 && p>plans[i+1][0]) i++;
  const a=plans[i], b=plans[i+1], u=smooth(p,a[0],b[0]);
  eye.fromArray(a[1]).lerp(tmpEye.fromArray(b[1]),u);
  look.fromArray(a[2]).lerp(tmpLook.fromArray(b[2]),u);
  const aspect=width/height;
  const s=p*112+seconds*1.35;
  if (aspect<1) {
    const portrait=1-smooth(aspect,.6,1);
    const focus=portrait*envelope(p,.47,.51,.575,.62);
    const marker=9-((s+5)%20);
    const nearest=marker + 20*THREE.MathUtils.clamp(Math.round((64-p*112-marker)/20),-1,1);
    look.x=THREE.MathUtils.lerp(look.x,nearest,focus);
    look.z=THREE.MathUtils.lerp(look.z,1.77,focus);
    eye.z+=portrait*envelope(p,.605,.645,.735,.79)*4.0;
  }
  camera.aspect=aspect;
  camera.fov=THREE.MathUtils.lerp(a[3],b[3],u) + Math.max(0,1.3-aspect)*13;
  camera.position.copy(eye);
  camera.lookAt(look);
  // Laisser le bas de l’écran libre pour la phrase, en paysage comme en portrait.
  camera.setViewOffset(width,height,0,height*.065,width,height);
  camera.updateProjectionMatrix();sky.position.copy(eye);
  U.time.value=s/3;U.scroll.value=s;
  gD.offset.x=(s/SOL_T)%1;bD.offset.x=(s/1.25)%1;
  voieDefile.position.x=-(s%.6);cailloux.position.x=-(s%12);herbe.position.x=-(s%12);poteaux.position.x=-(s%60);
  tournerRoues(s/WHEEL_R);
  caisses.rotation.x=.0018*Math.sin(s*.64);caisses.position.y=.0025*Math.sin(s*1.1);
  const sensor = envelope(p,.22,.28,.36,.405);
  const voie = envelope(p,.415,.465,.575,.62);
  const trainAlert = envelope(p,.595,.64,.738,.79);
  const halo = .75+.25*Math.sin(s*1.1);
  balises.visible=voie>.001;balises.position.x=9-((s+5)%20);
  peinture.opacity=voie*.96;trace.opacity=voie*.48;
  haloBogie.visible=lueur.visible=trainAlert>.001;
  haloBogie.material.opacity=trainAlert*halo;lueur.material.opacity=trainAlert*.27;
  haloCapteur.visible=sensor>.001;haloCapteur.material.opacity=sensor*halo;
  projecteur.position.set(XB1+1.05,1.30,2.45);projecteur.target.position.set(XB1+.45,.90,.35);
  projecteur.intensity=14*sensor;scene.environmentIntensity=1+sensor*.22;
  skyMat.uniforms.uBias.value=2*sensor;
  lightCenter.set(look.x,0,0);
  const radius=Math.min(48,Math.max(6,eye.distanceTo(look)*1.1));
  sun.position.copy(lightCenter).addScaledVector(sunDir,70);sun.target.position.copy(lightCenter);
  const sc=sun.shadow.camera;sc.left=-radius;sc.right=radius;sc.top=radius;sc.bottom=-radius;sc.near=1;sc.far=170;sc.updateProjectionMatrix();
  renderer.render(scene,camera);
}
const tmpEye=new THREE.Vector3(),tmpLook=new THREE.Vector3();
return {render, reduire(){quality=.65;lastWidth=0;renderer.shadowMap.enabled=false;}};
}
