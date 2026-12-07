// GTA VII - San Varsavia (centrum Warszawy z danych OpenStreetMap)
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import * as D from './dialogi.js';

// ================= ustawienia =================
const MOBILE = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
if (MOBILE) document.body.classList.add('mobile');
const GFXL = (() => { try { return localStorage.getItem('gta7_gfx'); } catch (e) { return null; } })() || (MOBILE ? 'med' : 'high');
const Q = {
  trees: { low: 2500, med: 7000, high: 30000 }[GFXL],
  traffic: { low: 10, med: 14, high: 34 }[GFXL],
  peds: { low: 30, med: 44, high: 64 }[GFXL],
  shadows: GFXL === 'high',
  bloom: GFXL === 'high',
  pixel: GFXL === 'low' ? 0.7 : GFXL === 'med' ? 1 : Math.min(devicePixelRatio, 1.75),
  mapScale: GFXL === 'high' ? 1.5 : 2.5,
};
const CASH = 30;

// ================= pomocnicze =================
const rand = (a, b) => a + Math.random() * (b - a);
const randi = (a, b) => Math.floor(rand(a, b + 1));
const pick = arr => arr[Math.floor(Math.random() * arr.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const fwd = h => new THREE.Vector3(-Math.sin(h), 0, -Math.cos(h));           // przod modeli = -Z
const headingOf = (dx, dz) => Math.atan2(-dx, -dz);
const dist2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const $ = id => document.getElementById(id);
const setLoad = t => { $('loadtxt').textContent = t; };
const frame = () => new Promise(r => setTimeout(r, 0));

// ================= renderer / scena =================
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Q.pixel);
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = Q.shadows;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.75;
renderer.domElement.id = 'game';
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xd9cfc0, 260, 1700);
const camera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.5, 2200);

const sunDir = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - 26), THREE.MathUtils.degToRad(215));
const SKYP = { turbidity: 5, rayleigh: 1.4, mieCoefficient: 0.006, mieDirectionalG: 0.85 };
function makeSky(scale) {
  const s = new Sky(); s.scale.setScalar(scale);
  for (const k in SKYP) s.material.uniforms[k].value = SKYP[k];
  s.material.uniforms.sunPosition.value.copy(sunDir);
  // noc: ciemne niebo i gwiazdy
  s.material.uniforms.uNight = { value: 0 };
  s.material.fragmentShader = s.material.fragmentShader
    .replace('void main() {', 'uniform float uNight;\nfloat hash3(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }\nvoid main() {')
    .replace('gl_FragColor = vec4( retColor, 1.0 );', `vec3 dirS = normalize(vWorldPosition - cameraPosition);
      vec3 nightCol = mix(vec3(0.02, 0.035, 0.07), vec3(0.004, 0.008, 0.02), clamp(dirS.y * 2.0, 0.0, 1.0)) + retColor * 0.06;
      float star = step(0.9975, hash3(floor(dirS * 380.0))) * smoothstep(0.02, 0.25, dirS.y);
      retColor = mix(retColor, nightCol + star * vec3(0.9, 0.95, 1.0), uNight);
      gl_FragColor = vec4( retColor, 1.0 );`);
  return s;
}
const sky = makeSky(3000); scene.add(sky);
const pmrem = new THREE.PMREMGenerator(renderer);
const envScene = new THREE.Scene(), envSky = makeSky(1000), envGround = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000), new THREE.MeshBasicMaterial({ color: 0x57524b }));
envGround.rotation.x = -Math.PI / 2; envGround.position.y = -5; envScene.add(envSky, envGround);
let envRT = null;
function bakeEnv(dayF) {
  envSky.material.uniforms.sunPosition.value.copy(sunDir);
  envGround.material.color.setRGB(0.34 * dayF + 0.02, 0.32 * dayF + 0.02, 0.29 * dayF + 0.03);
  const rt = pmrem.fromScene(envScene, 0.02);
  scene.environment = rt.texture; if (envRT) envRT.dispose(); envRT = rt;
}
bakeEnv(1);
const hemi = new THREE.HemisphereLight(0xc8d4f0, 0x7a6248, 0.45); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffd8ac, 2.6);
sun.castShadow = Q.shadows;
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.04;
Object.assign(sun.shadow.camera, { left: -95, right: 95, top: 95, bottom: -95, near: 1, far: 700 });
scene.add(sun, sun.target);

let composer = null;
// filtr kolorow w stylu GTA: wiecej kontrastu i nasycenia, cieple swiatla, chlodniejsze cienie
const GRADE = { uniforms: { tDiffuse: { value: null }, uNight: { value: 0 } }, vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uNight; varying vec2 vUv;
    void main() { vec4 c = texture2D(tDiffuse, vUv); vec3 col = c.rgb; float L = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(vec3(L), col, 1.22 - 0.1 * uNight);
      col = (col - 0.5) * 1.1 + 0.5;
      col += mix(vec3(-0.012, 0.0, 0.03), vec3(0.035, 0.012, -0.03), smoothstep(0.15, 0.75, L)) * (1.0 - 0.5 * uNight);
      col += vec3(-0.01, 0.0, 0.025) * uNight;
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), c.a); }` };
let gradePass = null;
if (GFXL !== 'low') {
  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  if (Q.bloom) composer.addPass(new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.3, 0.55, 0.93));
  composer.addPass(new OutputPass());
  gradePass = new ShaderPass(GRADE); composer.addPass(gradePass);
}
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  if (composer) composer.setSize(innerWidth, innerHeight);
});

// ================= tekstury =================
function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return t;
}
function noise(g, w, h, n, a) {
  for (let i = 0; i < n; i++) { const v = Math.random() < 0.5 ? 0 : 255; g.fillStyle = `rgba(${v},${v},${v},${Math.random() * a})`; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 2); }
}
// fasada + mapa swiecacych okien z tym samym ukladem
// wypuklosci i polysk z jasnosci tekstury: ciemne szyby wglebione i gladkie, jasne ramy i parapety wystaja
function deriveMaps(src) {
  const W = src.width, H = src.height, d = src.getContext('2d').getImageData(0, 0, W, H).data;
  const L = new Float32Array(W * H); for (let i = 0; i < W * H; i++) L[i] = (d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11) / 255;
  const nc = document.createElement('canvas'); nc.width = W; nc.height = H; const ng = nc.getContext('2d'), nd = ng.createImageData(W, H);
  const rc = document.createElement('canvas'); rc.width = W; rc.height = H; const rg = rc.getContext('2d'), rd = rg.createImageData(W, H);
  const at = (x, y) => L[((y + H) % H) * W + ((x + W) % W)], k = 2.2;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const dx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1)) * k;
    const dy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1)) * k;
    const il = 1 / Math.hypot(dx, dy, 1), o = (y * W + x) * 4;
    nd.data[o] = (-dx * il * 0.5 + 0.5) * 255; nd.data[o + 1] = (dy * il * 0.5 + 0.5) * 255; nd.data[o + 2] = (il * 0.5 + 0.5) * 255; nd.data[o + 3] = 255;
    const l = L[y * W + x], r = l < 0.22 ? 0.12 + l * 0.6 : 0.92 - (l - 0.22) * 0.12;
    rd.data[o] = rd.data[o + 1] = rd.data[o + 2] = r * 255; rd.data[o + 3] = 255;
  }
  ng.putImageData(nd, 0, 0); rg.putImageData(rd, 0, 0);
  const mk = c => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = renderer.capabilities.getMaxAnisotropy(); return t; };
  return { nrm: mk(nc), rough: mk(rc) };
}
// wspolne detale okien: glebokosc (cien w ościeżu), zaslony, rolety, odbicie nieba, zacieki pod parapetem
function windowDetails(g, cells, w, h) {
  for (const [x, y, cw, ch] of cells) {
    const r = Math.random();
    const sky = g.createLinearGradient(x, y, x + cw, y + ch); sky.addColorStop(0, 'rgba(170,190,215,0.22)'); sky.addColorStop(0.5, 'rgba(255,255,255,0.03)'); sky.addColorStop(1, 'rgba(0,0,0,0.12)');
    g.fillStyle = sky; g.fillRect(x, y, cw, ch);
    if (r < 0.28) { g.fillStyle = pick(['rgba(235,228,210,0.55)', 'rgba(210,200,185,0.5)', 'rgba(240,240,240,0.5)']); g.fillRect(x + 1, y + 1, cw * 0.32, ch - 2); g.fillRect(x + cw * 0.68, y + 1, cw * 0.32 - 1, ch - 2); }
    else if (r < 0.45) { g.fillStyle = 'rgba(225,220,205,0.6)'; const bh = ch * rand(0.2, 0.7); g.fillRect(x + 1, y + 1, cw - 2, bh); g.fillStyle = 'rgba(0,0,0,0.12)'; for (let yy = y + 3; yy < y + bh; yy += 3) g.fillRect(x + 1, yy, cw - 2, 1); }
    else if (r < 0.55) { g.fillStyle = 'rgba(60,140,60,0.5)'; g.fillRect(x + cw * 0.15, y + ch * 0.75, cw * 0.2, ch * 0.2); }
    g.fillStyle = 'rgba(0,0,0,0.38)'; g.fillRect(x, y, cw, Math.max(2, ch * 0.07)); g.fillRect(x, y, Math.max(2, cw * 0.06), ch);
    g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(x + cw - Math.max(1, cw * 0.03), y, Math.max(1, cw * 0.03), ch);
    const st = g.createLinearGradient(0, y + ch, 0, y + ch + ch * 0.9); st.addColorStop(0, 'rgba(60,55,45,0.10)'); st.addColorStop(1, 'rgba(60,55,45,0)');
    g.fillStyle = st; g.fillRect(x + cw * 0.1, y + ch + 3, cw * 0.8, ch * 0.9);
  }
  const dirt = g.createLinearGradient(0, h * 0.75, 0, h); dirt.addColorStop(0, 'rgba(50,45,40,0)'); dirt.addColorStop(1, 'rgba(50,45,40,0.10)'); g.fillStyle = dirt; g.fillRect(0, h * 0.75, w, h * 0.25);
}
const FS = MOBILE ? 1 : 2;   // rozdzielczosc fasad
function facade(w, h, drawBase, cells) {
  const litMap = cells.map(() => Math.random() < 0.1);
  const litN = litMap.map(l => l || Math.random() < 0.38);
  const map = canvasTex(w * FS, h * FS, (g) => { g.scale(FS, FS); drawBase(g, w, h, litMap); windowDetails(g, cells, w, h); });
  const { nrm, rough } = deriveMaps(map.image);
  const em = canvasTex(w, h, (g) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
    cells.forEach(([x, y, cw, ch], i) => { if (litMap[i]) { g.fillStyle = pick(['#ffd9a3', '#ffe6bf', '#ffcf8a', '#e8f0ff']); g.fillRect(x, y, cw, ch); } });
  });
  const emN = canvasTex(w, h, (g) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
    cells.forEach(([x, y, cw, ch], i) => { if (litN[i]) { g.fillStyle = pick(['#ffd9a3', '#ffe6bf', '#ffcf8a', '#e8f0ff', '#ffc070']); g.fillRect(x, y, cw, ch); } });
  });
  return { map, em, emN, nrm, rough };
}
function grid(cols, rows, w, h, fx, fy, fw, fh) {
  const out = [], cw = w / cols, ch = h / rows;
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) out.push([i * cw + cw * fx, j * ch + ch * fy, cw * fw, ch * fh]);
  return out;
}
// 0: niski tynk (16m x 6.4m)
const FAC = [];
{
  const cells = grid(4, 2, 512, 256, 0.3, 0.25, 0.4, 0.45);
  FAC[0] = { ...facade(512, 256, (g, w, h) => {
    g.fillStyle = '#efeae0'; g.fillRect(0, 0, w, h); noise(g, w, h, 4000, 0.07);
    for (const [x, y, cw, ch] of cells) { g.fillStyle = '#f9f9f4'; g.fillRect(x - 4, y - 4, cw + 8, ch + 8); g.fillStyle = '#2a333d'; g.fillRect(x, y, cw, ch); g.fillStyle = 'rgba(255,255,255,0.15)'; g.fillRect(x, y, cw * 0.4, ch); }
    g.fillStyle = '#cfc6b6'; g.fillRect(0, h - 14, w, 14);
  }, cells), tw: 16, th: 6.4 };
}
// 1: kamienica (6 x 5 = 21.6m x 19m)
{
  const cells = grid(6, 5, 512, 512, 0.27, 0.18, 0.46, 0.58);
  FAC[1] = { ...facade(512, 512, (g, w, h) => {
    g.fillStyle = '#f2ece2'; g.fillRect(0, 0, w, h); noise(g, w, h, 5000, 0.06);
    const ch = h / 5;
    for (let j = 0; j < 5; j++) { g.fillStyle = '#d8cfbf'; g.fillRect(0, j * ch + ch - 10, w, 10); g.fillStyle = '#e6dccb'; g.fillRect(0, j * ch + ch - 14, w, 4); }
    for (const [x, y, ww, hh] of cells) {
      g.fillStyle = '#cfc4b0'; g.fillRect(x - 6, y - 12, ww + 12, 8);
      g.fillStyle = '#fbfbf6'; g.fillRect(x - 4, y - 4, ww + 8, hh + 8);
      g.fillStyle = '#26303b'; g.fillRect(x, y, ww, hh);
      g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(x, y, ww * 0.45, hh);
      g.fillStyle = '#fbfbf6'; g.fillRect(x + ww / 2 - 2, y, 4, hh); g.fillRect(x, y + hh * 0.33, ww, 4);
      g.fillStyle = '#bfb3a0'; g.fillRect(x - 6, y + hh + 4, ww + 12, 6);
    }
  }, cells), tw: 21.6, th: 19 };
}
// 2: szklany biurowiec (8 x 8 = 24m x 28m)
{
  const cells = grid(8, 8, 512, 512, 0.06, 0.08, 0.88, 0.84);
  FAC[2] = { ...facade(512, 512, (g, w, h) => {
    const c = 64;
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
      const v = 70 + Math.random() * 30; g.fillStyle = `rgb(${v * 0.75},${v * 0.9},${v * 1.1})`; g.fillRect(i * c, j * c, c, c);
      const gr = g.createLinearGradient(i * c, j * c, i * c + c, j * c + c); gr.addColorStop(0, 'rgba(255,255,255,0.12)'); gr.addColorStop(1, 'rgba(0,0,0,0.1)');
      g.fillStyle = gr; g.fillRect(i * c, j * c, c, c);
    }
    g.fillStyle = '#cfd6dc';
    for (let i = 0; i <= 8; i++) { g.fillRect(i * c - 2, 0, 4, h); g.fillRect(0, i * c - 3, w, 6); }
  }, cells), tw: 24, th: 28 };
}
// 3: blok PRL (8 x 8 = 25.6m x 23.2m)
{
  const cells = grid(8, 8, 512, 512, 0.16, 0.22, 0.68, 0.48);
  FAC[3] = { ...facade(512, 512, (g, w, h) => {
    g.fillStyle = '#e4e2dc'; g.fillRect(0, 0, w, h); noise(g, w, h, 6000, 0.07);
    const c = 64;
    for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) {
      const x = i * c, y = j * c;
      g.fillStyle = '#2a3139'; g.fillRect(x + 10, y + 14, c - 20, c * 0.48);
      g.fillStyle = 'rgba(255,255,255,0.15)'; g.fillRect(x + 10, y + 14, (c - 20) * 0.4, c * 0.48);
      g.fillStyle = '#f4f4f0'; g.fillRect(x + c / 2 - 2, y + 14, 4, c * 0.48);
      if (i % 4 === 1 || i % 4 === 2) { g.fillStyle = '#b4b1aa'; g.fillRect(x, y + c * 0.62, c, c * 0.3); g.fillStyle = '#9b988f'; g.fillRect(x, y + c * 0.9, c, 4); }
    }
    g.fillStyle = 'rgba(120,118,110,0.6)';
    for (let i = 0; i <= 8; i++) { g.fillRect(i * c - 1, 0, 2, h); g.fillRect(0, i * c - 1, w, 2); }
  }, cells), tw: 25.6, th: 23.2 };
}
// 4: kamien (socrealizm, koscioly) 6 x 4 = 15m x 14m
{
  const cells = grid(6, 4, 512, 512, 0.32, 0.2, 0.36, 0.6);
  FAC[4] = { ...facade(512, 512, (g, w, h) => {
    g.fillStyle = '#e8dcc2'; g.fillRect(0, 0, w, h); noise(g, w, h, 7000, 0.08);
    g.strokeStyle = 'rgba(150,130,100,0.35)'; g.lineWidth = 1;
    for (let y = 0; y < h; y += 16) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    const cw = w / 6;
    for (let i = 0; i < 6; i++) { g.fillStyle = 'rgba(255,250,235,0.5)'; g.fillRect(i * cw, 0, 10, h); g.fillStyle = 'rgba(120,100,70,0.25)'; g.fillRect(i * cw + 10, 0, 4, h); }
    for (const [x, y, ww, hh] of cells) {
      g.fillStyle = '#2b2f33'; g.fillRect(x, y, ww, hh);
      g.beginPath(); g.arc(x + ww / 2, y, ww / 2, Math.PI, 0); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(x, y, ww * 0.4, hh);
      g.fillStyle = '#cdbf9f'; g.fillRect(x - 5, y + hh, ww + 10, 7);
    }
  }, cells), tw: 15, th: 14 };
}
// --- dodatkowe warianty fasad ---
FAC[0].rows = 2; FAC[1].rows = 5; FAC[2].rows = 8; FAC[3].rows = 8; FAC[4].rows = 4;
// kamienica B: balkony francuskie, frontony
const KAM_B = (() => {
  const cells = grid(5, 4, 512, 512, 0.3, 0.2, 0.4, 0.6);
  return { ...facade(512, 512, (g, w, h) => {
    g.fillStyle = '#f4efe6'; g.fillRect(0, 0, w, h); noise(g, w, h, 5000, 0.06);
    const ch = h / 4;
    for (let j = 0; j < 4; j++) { g.fillStyle = '#ddd3c2'; g.fillRect(0, j * ch + ch - 12, w, 12); g.fillStyle = 'rgba(0,0,0,0.08)'; g.fillRect(0, j * ch + ch - 2, w, 2); }
    cells.forEach(([x, y, ww, hh], i) => {
      const row = Math.floor(i / 5);
      if (row === 1) { g.fillStyle = '#e2d8c6'; g.beginPath(); g.moveTo(x - 10, y - 8); g.lineTo(x + ww / 2, y - 26); g.lineTo(x + ww + 10, y - 8); g.closePath(); g.fill(); }
      else { g.fillStyle = '#d6cbb7'; g.fillRect(x - 8, y - 14, ww + 16, 8); }
      g.fillStyle = '#fafaf5'; g.fillRect(x - 4, y - 4, ww + 8, hh + 8);
      g.fillStyle = '#28313b'; g.fillRect(x, y, ww, hh);
      g.fillStyle = 'rgba(255,255,255,0.16)'; g.fillRect(x, y, ww * 0.45, hh);
      g.fillStyle = '#fafaf5'; g.fillRect(x + ww / 2 - 2, y, 4, hh);
      g.strokeStyle = '#1d1d1d'; g.lineWidth = 2;
      for (let k = 0; k <= 8; k++) { g.beginPath(); g.moveTo(x - 6 + k * (ww + 12) / 8, y + hh * 0.68); g.lineTo(x - 6 + k * (ww + 12) / 8, y + hh + 6); g.stroke(); }
      g.beginPath(); g.moveTo(x - 6, y + hh * 0.68); g.lineTo(x + ww + 6, y + hh * 0.68); g.stroke();
    });
  }, cells), tw: 18, th: 16, rows: 4 };
})();
// biurowiec B: poziome pasy szkla
const GLASS_B = (() => {
  const cells = grid(8, 8, 512, 512, 0.02, 0.08, 0.96, 0.6);
  return { ...facade(512, 512, (g, w, h) => {
    const ch = h / 8;
    for (let j = 0; j < 8; j++) {
      g.fillStyle = '#e8eaec'; g.fillRect(0, j * ch, w, ch);
      for (let i = 0; i < 8; i++) { const v = 55 + Math.random() * 25; g.fillStyle = `rgb(${v * 0.8},${v * 0.92},${v * 1.05})`; g.fillRect(i * 64 + 1, j * ch + ch * 0.08, 62, ch * 0.62); }
      g.fillStyle = 'rgba(255,255,255,0.1)'; g.fillRect(0, j * ch + ch * 0.08, w, ch * 0.2);
    }
  }, cells), tw: 28, th: 30, rows: 8 };
})();
// blok B: pasmowe okna i loggie
const BLOK_B = (() => {
  const cells = grid(6, 8, 512, 512, 0.08, 0.2, 0.84, 0.42);
  return { ...facade(512, 512, (g, w, h) => {
    g.fillStyle = '#ebe9e3'; g.fillRect(0, 0, w, h); noise(g, w, h, 6000, 0.06);
    const ch = h / 8, cw = w / 6;
    for (let j = 0; j < 8; j++) for (let i = 0; i < 6; i++) {
      const x = i * cw, y = j * ch;
      if (i % 3 === 1) { g.fillStyle = '#c9c5bb'; g.fillRect(x + 4, y + ch * 0.62, cw - 8, ch * 0.38); g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x + 4, y + ch * 0.62, cw - 8, 3); }
      g.fillStyle = '#2b3239'; g.fillRect(x + cw * 0.08, y + ch * 0.2, cw * 0.84, ch * 0.42);
      g.fillStyle = 'rgba(255,255,255,0.14)'; g.fillRect(x + cw * 0.08, y + ch * 0.2, cw * 0.3, ch * 0.42);
      g.fillStyle = '#f2f2ee'; g.fillRect(x + cw * 0.5 - 2, y + ch * 0.2, 4, ch * 0.42);
    }
  }, cells), tw: 24, th: 22.4, rows: 8 };
})();
// cegla
const BRICK = (() => {
  const cells = grid(5, 4, 512, 512, 0.3, 0.22, 0.4, 0.55);
  return { ...facade(512, 512, (g, w, h) => {
    g.fillStyle = '#8f8077'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 8) for (let x = (y / 8 % 2) * 8; x < w; x += 16) { const v = Math.random() * 30; g.fillStyle = `rgb(${150 + v},${70 + v * 0.6},${50 + v * 0.4})`; g.fillRect(x - 8, y + 1, 15, 6); }
    for (const [x, y, ww, hh] of cells) {
      g.fillStyle = '#e8e2d6'; g.fillRect(x - 6, y - 6, ww + 12, hh + 12);
      g.fillStyle = '#263039'; g.fillRect(x, y, ww, hh);
      g.fillStyle = 'rgba(255,255,255,0.15)'; g.fillRect(x, y, ww * 0.4, hh);
      g.fillStyle = '#e8e2d6'; g.fillRect(x + ww / 2 - 2, y, 4, hh); g.fillRect(x, y + hh * 0.3, ww, 4);
    }
  }, cells), tw: 18, th: 14, rows: 4 };
})();
const FACV = [[FAC[0]], [FAC[1], KAM_B], [FAC[2], GLASS_B], [FAC[3], BLOK_B], [FAC[4]], [BRICK]];

// parter ze sklepami (4 sklepy = 32m x 4.5m)
const shopCols = ['#e8343c', '#22a5e8', '#f2b705', '#27c46b', '#c040e0', '#ff7a1a', '#ffffff', '#ff4fa3'];
const SHOP_NAMES = [['SPOŻYWCZY', '#1e7a3a'], ['APTEKA', '#0f8a4a'], ['KEBAB', '#c81e1e'], ['PIEKARNIA', '#8a5a2a'], ['KANTOR', '#1a3a8a'], ['LOMBARD', '#222222'], ['FRYZJER', '#7a2a8a'], ['WARZYWNIAK', '#3a8a2a'], ['MONOPOLOWY 24h', '#b01818'], ['KWIACIARNIA', '#d04a8a'], ['CIUCHY NA WAGĘ', '#e07010'], ['SERWIS GSM', '#1a6ad0'], ['PIZZERIA', '#c03018'], ['KAWIARNIA', '#5a3a22'], ['OPTYK', '#20507a'], ['DROGERIA', '#e0307a']];
// regaly sklepowe za szyba: butelki, puszki, kartony z etykietami, cenowki, swiatlo z sufitu
function drawShelves(g, wx, wy, ww, wh, em) {
  let sd = (wx * 9301 + 49297) | 0; const R = () => { sd = (sd * 1103515245 + 12345) & 0x7fffffff; return sd / 0x7fffffff; }; const P = arr => arr[(R() * arr.length) | 0];
  g.save(); g.beginPath(); g.rect(wx, wy, ww, wh); g.clip();
  const back = g.createLinearGradient(0, wy, 0, wy + wh); back.addColorStop(0, em ? '#fff4dc' : '#d8d4c8'); back.addColorStop(1, em ? '#c8b898' : '#8a867c'); g.fillStyle = back; g.fillRect(wx, wy, ww, wh);
  const rows = 4, rh = wh / rows, LAB = ['#d01818', '#1a5ad0', '#f2c500', '#18a040', '#ffffff', '#ff7a10', '#7a2a8a', '#111111', '#e8e0c8'];
  for (let r = 0; r < rows; r++) {
    const base = wy + (r + 1) * rh - 6; let x = wx + 4;
    while (x < wx + ww - 6) {
      const kind = R(), col = P(LAB), col2 = P(LAB), n = 2 + (R() * 4 | 0);
      for (let k = 0; k < n && x < wx + ww - 6; k++) {
        if (kind < 0.35) { const bw = 9, bh = rh * 0.72; g.fillStyle = em ? 'rgba(120,170,90,0.9)' : 'rgba(70,110,60,0.9)'; g.beginPath(); g.roundRect(x, base - bh * 0.7, bw, bh * 0.7, 3); g.fill(); g.fillRect(x + 3, base - bh, 3, bh * 0.32); g.fillStyle = col; g.fillRect(x + 3, base - bh - 2, 3, 3); g.fillRect(x, base - bh * 0.5, bw, bh * 0.22); x += bw + 2; }
        else if (kind < 0.6) { const bw = 10, bh = rh * 0.42; g.fillStyle = col; g.fillRect(x, base - bh, bw, bh); g.fillStyle = 'rgba(255,255,255,0.45)'; g.fillRect(x + 1, base - bh, 2, bh); g.fillStyle = '#c8c8c8'; g.fillRect(x, base - bh - 2, bw, 2); x += bw + 1; }
        else { const bw = 18 + R() * 8, bh = rh * (0.5 + R() * 0.25); g.fillStyle = col; g.fillRect(x, base - bh, bw, bh); g.fillStyle = col2; g.fillRect(x, base - bh * 0.62, bw, bh * 0.25); g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(x + bw - 3, base - bh, 3, bh); x += bw + 1; }
      }
      x += 3;
    }
    g.fillStyle = '#e8e8e8'; g.fillRect(wx, base, ww, 4); g.fillStyle = '#b8b8b8'; g.fillRect(wx, base + 4, ww, 2);
    for (let px = wx + 10; px < wx + ww - 20; px += 34) { g.fillStyle = R() < 0.3 ? '#ffd400' : '#ffffff'; g.fillRect(px, base, 14, 6); }
  }
  const lg = g.createLinearGradient(0, wy, 0, wy + wh * 0.5); lg.addColorStop(0, em ? 'rgba(255,255,240,0.35)' : 'rgba(255,255,255,0.12)'); lg.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = lg; g.fillRect(wx, wy, ww, wh);
  g.restore();
}
const SHOP = (() => {
  const N = 4, S = 512, H = 256, list = shuffle(SHOP_NAMES.slice()).slice(0, N);
  const drawFront = (g, em) => {
    list.forEach(([name, col], i) => {
      const x = i * S;
      if (!em) {
        g.fillStyle = '#6a6560'; g.fillRect(x, 0, S, H);                                   // tynk parteru
        g.fillStyle = '#58534e'; g.fillRect(x, H - 14, S, 14);                              // cokol
        g.fillStyle = '#3a3835'; g.fillRect(x + 14, 8, S - 28, 52);
      }
      if (!em) { g.fillStyle = '#2e2c2a'; g.fillRect(x + 18, 12, S - 36, 44); }               // pas pod szyld (szyldy sa osobno, z prawdziwych sklepow)
      // witryna i drzwi
      const wx = x + 22, wy = 72, ww = S - 160, wh = H - 92, dx = x + S - 124, dw = 96;
      if (!em) { g.fillStyle = '#9aa0a6'; g.fillRect(wx - 6, wy - 6, ww + 12, wh + 12); g.fillRect(dx - 6, wy - 6, dw + 12, wh + 6); }
      const glow = g.createLinearGradient(0, wy, 0, wy + wh); glow.addColorStop(0, em ? '#5a4a30' : '#3a3a36'); glow.addColorStop(1, em ? '#2a2216' : '#1c1d1e');
      g.fillStyle = glow; g.fillRect(wx, wy, ww, wh); g.fillRect(dx, wy, dw, wh - 6);
      // polki z towarem za szyba
      drawShelves(g, wx, wy, ww, wh, em);
      g.fillStyle = em ? 'rgba(0,0,0,0.35)' : 'rgba(12,16,20,0.55)'; g.fillRect(wx, wy, ww, wh);   // szyba przyciemnia wnetrze
      if (!em) {
        const ref = g.createLinearGradient(wx, wy, wx + ww, wy + wh); ref.addColorStop(0, 'rgba(255,255,255,0.22)'); ref.addColorStop(0.4, 'rgba(255,255,255,0.02)'); ref.addColorStop(0.7, 'rgba(255,255,255,0.10)'); ref.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = ref; g.fillRect(wx, wy, ww, wh); g.fillRect(dx, wy, dw, wh - 6);
        g.fillStyle = '#9aa0a6'; g.fillRect(wx + ww / 2 - 3, wy, 6, wh); g.fillRect(dx + dw - 16, wy + wh / 2 - 20, 5, 40);
        g.fillStyle = col; g.fillRect(wx + 8, wy + wh - 40, 90, 28); g.fillStyle = '#fff'; g.font = 'bold 16px Arial'; g.textAlign = 'center'; g.fillText(pick(['PROMOCJA', 'OTWARTE', '-30%', 'CZYNNE 24h']), wx + 53, wy + wh - 26);
      }
    });
  };
  const map = canvasTex(N * S, H, g => drawFront(g, false));
  const em = canvasTex(N * S, H, g => { g.fillStyle = '#000'; g.fillRect(0, 0, N * S, H); drawFront(g, true); });
  const { nrm, rough } = deriveMaps(map.image);
  return { map, em, nrm, rough, tw: 32, th: 4.5 };
})();
// markizy (paski) i gzymsy
const AWN = canvasTex(256, 64, (g, w, h) => { for (let x = 0; x < w; x += 32) { g.fillStyle = '#ffffff'; g.fillRect(x, 0, 16, h); g.fillStyle = '#d8d8d8'; g.fillRect(x + 16, 0, 16, h); } g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, h - 6, w, 6); });

// nawierzchnie: u = w poprzek (0..1), v = wzdluz (metry / 8)
const ASF = '#4a4a4d';
const roadTex2 = canvasTex(256, 256, (g, w, h) => {      // dwukierunkowa: przerywana srodkowa
  g.fillStyle = ASF; g.fillRect(0, 0, w, h); noise(g, w, h, 8000, 0.12);
  g.fillStyle = 'rgba(25,25,28,0.3)'; g.fillRect(w * 0.18, 0, w * 0.12, h); g.fillRect(w * 0.7, 0, w * 0.12, h);
  g.fillStyle = '#e9e7e0'; g.fillRect(6, 0, 4, h); g.fillRect(w - 10, 0, 4, h); g.fillRect(w / 2 - 3, 0, 6, h * 0.55);
});
const roadTex1 = canvasTex(256, 256, (g, w, h) => {      // jednokierunkowa: pasy
  g.fillStyle = ASF; g.fillRect(0, 0, w, h); noise(g, w, h, 8000, 0.12);
  g.fillStyle = 'rgba(25,25,28,0.3)'; g.fillRect(w * 0.2, 0, w * 0.1, h); g.fillRect(w * 0.7, 0, w * 0.1, h);
  g.fillStyle = '#e9e7e0'; g.fillRect(6, 0, 4, h); g.fillRect(w - 10, 0, 4, h); g.fillRect(w / 2 - 2, 0, 4, h * 0.4);
});
const asphaltTex = canvasTex(256, 256, (g, w, h) => { g.fillStyle = ASF; g.fillRect(0, 0, w, h); noise(g, w, h, 7000, 0.12); });
const paveTex = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#a69f94'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) { const v = 158 + Math.random() * 20; g.fillStyle = `rgb(${v},${v - 6},${v - 15})`; g.fillRect(i * 32 + 1, j * 32 + 1, 30, 30); }
  noise(g, w, h, 4000, 0.08);
});
const bikeTex = canvasTex(128, 128, (g, w, h) => { g.fillStyle = '#9a5a4e'; g.fillRect(0, 0, w, h); noise(g, w, h, 2500, 0.12); });
const tramTex = canvasTex(128, 256, (g, w, h) => {
  g.fillStyle = '#6d6a64'; g.fillRect(0, 0, w, h); noise(g, w, h, 3000, 0.15);
  for (let y = 0; y < h; y += 16) { g.fillStyle = '#5a5047'; g.fillRect(10, y, w - 20, 7); }
  g.fillStyle = '#c9ccd0'; g.fillRect(w * 0.27, 0, 5, h); g.fillRect(w * 0.73 - 5, 0, 5, h);
});
const grassTex = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#5b8338'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 9000; i++) { const v = Math.random(); g.fillStyle = `rgba(${40 + v * 60},${88 + v * 70},${28 + v * 20},0.5)`; g.fillRect(Math.random() * w, Math.random() * h, 1, 2 + Math.random() * 2); }
});
const groundTex = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#7d8064'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 9000; i++) { const v = Math.random(); g.fillStyle = `rgba(${90 + v * 50},${100 + v * 50},${60 + v * 30},0.45)`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
});
const forestTex = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#4a5a2c'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 8000; i++) { const v = Math.random(); g.fillStyle = `rgba(${60 + v * 50},${60 + v * 50},${25 + v * 20},0.5)`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
});
const roofTex = canvasTex(256, 256, (g, w, h) => { g.fillStyle = '#5a5753'; g.fillRect(0, 0, w, h); noise(g, w, h, 9000, 0.15); });
const waterNormal = canvasTex(256, 256, (g, w, h) => {
  const H = new Float32Array(w * h);
  for (let k = 0; k < 60; k++) { const fx = rand(1, 6) | 0, fy = rand(1, 6) | 0, ph = rand(0, 6.28), a = rand(0.2, 1) / (fx + fy);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) H[y * w + x] += a * Math.sin((fx * x / w + fy * y / h) * 6.283 + ph); }
  const img = g.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = H[y * w + (x + 1) % w] - H[y * w + (x + w - 1) % w], dy = H[((y + 1) % h) * w + x] - H[((y + h - 1) % h) * w + x];
    const n = new THREE.Vector3(-dx * 3, -dy * 3, 1).normalize(), i = (y * w + x) * 4;
    img.data[i] = (n.x * 0.5 + 0.5) * 255; img.data[i + 1] = (n.y * 0.5 + 0.5) * 255; img.data[i + 2] = (n.z * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
}, false);

// drzewa: korony z kepek lisci (z przezroczystoscia)
// przezroczyste piksele liści maja czarny kolor -> przy zmniejszaniu tekstury robi sie czarna obwodka; wypelniamy je zielenia
function bleed(t, hex) {
  const c = t.image, g = c.getContext('2d'), d = g.getImageData(0, 0, c.width, c.height), p = d.data;
  const col = new THREE.Color(hex), r = col.r * 255, gg = col.g * 255, b = col.b * 255;
  for (let i = 0; i < p.length; i += 4) if (p[i + 3] < 250) { const a = p[i + 3] / 255; p[i] = p[i] * a + r * (1 - a); p[i + 1] = p[i + 1] * a + gg * (1 - a); p[i + 2] = p[i + 2] * a + b * (1 - a); }
  g.putImageData(d, 0, 0); t.needsUpdate = true; return t;
}
function crownTex(palette, seed) {
  return canvasTex(512, 512, (g, w, h) => {
    const cx = w / 2, cy = h * 0.42, rx = w * 0.44, ry = h * 0.4;
    g.lineCap = 'round';
    // galezie
    for (let i = 0; i < 9; i++) {
      const a = rand(-2.6, -0.5), len = rand(0.5, 0.95);
      g.strokeStyle = '#3b2b1f'; g.lineWidth = rand(5, 10);
      g.beginPath(); g.moveTo(cx + rand(-6, 6), h);
      g.quadraticCurveTo(cx + Math.cos(a) * rx * 0.3, cy + 60, cx + Math.cos(a) * rx * len, cy + Math.sin(a) * ry * len); g.stroke();
    }
    g.strokeStyle = '#3b2b1f'; g.lineWidth = 16; g.beginPath(); g.moveTo(cx, h); g.lineTo(cx, cy + 40); g.stroke();
    // kepki lisci
    const clusters = [];
    for (let i = 0; i < 34; i++) { const a = rand(0, 6.283), r = Math.sqrt(Math.random()) * 0.82; clusters.push([cx + Math.cos(a) * rx * r, cy + Math.sin(a) * ry * r, rand(30, 62)]); }
    clusters.sort((a, b) => a[1] - b[1]);
    for (let pass = 0; pass < 2; pass++) for (const [x0, y0, s] of clusters) {
      const n = pass ? 160 : 110;
      for (let k = 0; k < n; k++) {
        const a = rand(0, 6.283), r = Math.abs(rand(-1, 1) * rand(0, 1)) * s;
        const x = x0 + Math.cos(a) * r, y = y0 + Math.sin(a) * r * 0.85;
        const light = clamp(0.45 + (cy - y) / ry * 0.35 + (x - cx) / rx * -0.15 + rand(-0.15, 0.15) + (pass ? 0.12 : -0.15), 0, 1);
        const c = palette[Math.min(palette.length - 1, Math.floor(light * palette.length))];
        g.fillStyle = c; g.save(); g.translate(x, y); g.rotate(rand(0, 3.14));
        g.beginPath(); g.ellipse(0, 0, rand(3, 6.5), rand(1.8, 3.5), 0, 0, 6.283); g.fill(); g.restore();
      }
    }
  });
}
const TREE_TEX = [
  crownTex(['#1f3a17', '#2c4d1d', '#3b6224', '#4d772c', '#64903a', '#80a84c']),
  crownTex(['#24401c', '#355a23', '#47702c', '#5c8a34', '#77a243', '#9cbd5c']),
  crownTex(['#4a2e12', '#7a4a16', '#a8661d', '#c98a2a', '#dba843', '#e9c46a']),   // jesien
];

function bushTex(palette) {
  return canvasTex(256, 256, (g, w, h) => {
    const cx = w / 2, cy = h * 0.55, rx = w * 0.46, ry = h * 0.42;
    const clusters = [];
    for (let i = 0; i < 22; i++) { const a = rand(0, 6.283), r = Math.sqrt(Math.random()) * 0.8; clusters.push([cx + Math.cos(a) * rx * r, cy + Math.sin(a) * ry * r, rand(18, 34)]); }
    clusters.sort((a, b) => a[1] - b[1]);
    for (const [x0, y0, s] of clusters) for (let k = 0; k < 140; k++) {
      const a = rand(0, 6.283), r = Math.abs(rand(-1, 1) * rand(0, 1)) * s, x = x0 + Math.cos(a) * r, y = y0 + Math.sin(a) * r * 0.85;
      const light = clamp(0.5 + (cy - y) / ry * 0.4 + rand(-0.2, 0.2), 0, 1);
      g.fillStyle = palette[Math.min(palette.length - 1, Math.floor(light * palette.length))];
      g.save(); g.translate(x, y); g.rotate(rand(0, 3.14)); g.beginPath(); g.ellipse(0, 0, rand(2, 4), rand(1.2, 2.4), 0, 0, 6.283); g.fill(); g.restore();
    }
  });
}
const BUSH_TEX = [bleed(bushTex(['#2a4a1c', '#3a6224', '#4e7a2e', '#679540', '#86ad55']), '#3a6224'), bleed(bushTex(['#34522a', '#4a6e36', '#628a44', '#7c9e52', '#a2c070']), '#4a6e36')];
for (const t of TREE_TEX) bleed(t, '#3b5a24');

// ================= dane mapy =================
let MAP;                            // surowe dane
let BX0, BZ0, BX1, BZ1;             // granice swiata (m)
const XY = a => { const o = new Float32Array(a.length); for (let i = 0; i < a.length; i++) o[i] = a[i] / 10; return o; };

// ---- teren (wysokosci) ----
let TER, WATER_Y = 0, WMASK, WM = { x0: 0, z0: 0, s: 4, w: 0, h: 0 };
function terrainY(x, z) {
  const T = TER; if (!T) return 0;
  let fx = (x - T.x0) / T.cell, fz = (z - T.z0) / T.cell;
  fx = clamp(fx, 0, T.nx - 1.001); fz = clamp(fz, 0, T.nz - 1.001);
  const ix = fx | 0, iz = fz | 0, tx = fx - ix, tz = fz - iz, i = iz * T.nx + ix, h = T.h;
  return (h[i] * (1 - tx) + h[i + 1] * tx) * (1 - tz) + (h[i + T.nx] * (1 - tx) + h[i + T.nx + 1] * tx) * tz;
}
function waterAt(x, z) {
  if (!WMASK) return false;
  const ix = Math.floor((x - WM.x0) / WM.s), iz = Math.floor((z - WM.z0) / WM.s);
  if (ix < 0 || iz < 0 || ix >= WM.w || iz >= WM.h) return false;
  return WMASK[iz * WM.w + ix] > 0;
}
// rysowanie wielokatow mapy na kanwie (maski)
function rasterCanvas(w, h, x0, z0, s) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.setTransform(1 / s, 0, 0, 1 / s, -x0 / s, -z0 / s);
  return { c, g };
}
function pathRings(g, rings) { g.beginPath(); for (const r of rings) { g.moveTo(r[0], r[1]); for (let i = 2; i < r.length; i += 2) g.lineTo(r[i], r[i + 1]); g.closePath(); } }

// ---- mosty: wysokosci pomostow ----
let NY;                                     // wysokosc kazdego wezla
const bridgeGrid = new Map(); const BSEG = [];
function addBridgeSeg(ax, az, ay, bx, bz, by, hw) {
  const id = BSEG.length / 7; BSEG.push(ax, az, ay, bx, bz, by, hw);
  for (let x = Math.floor((Math.min(ax, bx) - hw) / 16); x <= Math.floor((Math.max(ax, bx) + hw) / 16); x++)
    for (let z = Math.floor((Math.min(az, bz) - hw) / 16); z <= Math.floor((Math.max(az, bz) + hw) / 16); z++) {
      const k = x * 100003 + z; let c = bridgeGrid.get(k); if (!c) bridgeGrid.set(k, c = []); c.push(id);
    }
}
// wysokosc nawierzchni: teren albo most (najwyzszy, na ktory da sie wjechac z obecnej wysokosci)
function surfaceY(x, z, cur = 1e9) {
  let best = terrainY(x, z);
  const c = bridgeGrid.get(Math.floor(x / 16) * 100003 + Math.floor(z / 16));
  if (c) for (const id of c) {
    const o = id * 7, ax = BSEG[o], az = BSEG[o + 1], bx = BSEG[o + 3], bz = BSEG[o + 4], hw = BSEG[o + 6];
    const ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez || 1, t = clamp(((x - ax) * ex + (z - az) * ez) / l2, 0, 1);
    if (Math.hypot(x - ax - ex * t, z - az - ez * t) > hw + 0.8) continue;
    const y = BSEG[o + 2] + (BSEG[o + 5] - BSEG[o + 2]) * t;
    if (y > best && y <= cur + 1.5) best = y;
  }
  if (KOMIS && inKomis(x, z, 0)) best = Math.max(best, KOMIS.y);
  return best;
}
function onBridge(x, z, y) { return surfaceY(x, z, y) > terrainY(x, z) + 0.5; }

// ---- bufory geometrii scalane w kawalki ----
const CHUNK = 400;
const buckets = new Map();
function bucket(mat, x, z) {
  const key = mat.uuid + '|' + Math.floor(x / CHUNK) + '|' + Math.floor(z / CHUNK);
  let b = buckets.get(key);
  if (!b) { b = { mat, p: [], n: [], uv: [], c: [], idx: [] }; buckets.set(key, b); }
  return b;
}
function flush() {
  for (const b of buckets.values()) {
    if (!b.idx.length) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(b.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(b.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
    if (b.c.length) g.setAttribute('color', new THREE.Float32BufferAttribute(b.c, 3));
    g.setIndex(b.p.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(b.idx, 1) : new THREE.Uint16BufferAttribute(b.idx, 1));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, b.mat);
    m.castShadow = !!b.mat.userData.cast; m.receiveShadow = true; m.matrixAutoUpdate = false;
    scene.add(m);
  }
  buckets.clear();
}
function quad(b, A, Bv, C, Dv, nx, ny, nz, uvs, col) {
  const i = b.p.length / 3;
  for (const v of [A, Bv, C, Dv]) b.p.push(v[0], v[1], v[2]);
  for (let k = 0; k < 4; k++) b.n.push(nx, ny, nz);
  b.uv.push(...uvs);
  if (col) for (let k = 0; k < 4; k++) b.c.push(col.r, col.g, col.b);
  const ux = Bv[0] - A[0], uy = Bv[1] - A[1], uz = Bv[2] - A[2], vx = Dv[0] - A[0], vy = Dv[1] - A[1], vz = Dv[2] - A[2];
  const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
  if (cx * nx + cy * ny + cz * nz >= 0) b.idx.push(i, i + 1, i + 3, i + 1, i + 2, i + 3);
  else b.idx.push(i, i + 3, i + 1, i + 1, i + 3, i + 2);
}
function fillPoly(b, rings, y, uvScale, col, down = false) {
  const contour = [], holes = [];
  rings.forEach((r, k) => {
    const pts = []; for (let i = 0; i < r.length; i += 2) pts.push(new THREE.Vector2(r[i], r[i + 1]));
    if (pts.length > 1 && pts[0].equals(pts[pts.length - 1])) pts.pop();
    if (k === 0) contour.push(...pts); else if (pts.length >= 3) holes.push(pts);
  });
  if (contour.length < 3) return;
  let tris;
  try { tris = THREE.ShapeUtils.triangulateShape(contour, holes); } catch (e) { return; }
  const all = contour.concat(...holes), base = b.p.length / 3, ny = down ? -1 : 1;
  for (const v of all) { b.p.push(v.x, y, v.y); b.n.push(0, ny, 0); b.uv.push(v.x / uvScale, v.y / uvScale); if (col) b.c.push(col.r, col.g, col.b); }
  for (const [a, c, d] of tris) {
    const A = all[a], C = all[c], Dd = all[d];
    const cr = (C.x - A.x) * (Dd.y - A.y) - (C.y - A.y) * (Dd.x - A.x);
    if ((cr > 0) !== down) b.idx.push(base + a, base + d, base + c); else b.idx.push(base + a, base + c, base + d);
  }
}
// zageszczenie linii; wysokosci z funkcji
function densify(pts, ys, maxLen) {
  const P = [pts[0], pts[1]], Y = [ys[0]];
  for (let i = 1; i < pts.length / 2; i++) {
    const ax = pts[i * 2 - 2], az = pts[i * 2 - 1], bx = pts[i * 2], bz = pts[i * 2 + 1];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / maxLen));
    for (let k = 1; k <= n; k++) { const f = k / n; P.push(ax + (bx - ax) * f, az + (bz - az) * f); Y.push(ys[i - 1] + (ys[i] - ys[i - 1]) * f); }
  }
  return [P, Y];
}
// wstega wzdluz linii, z wysokoscia w kazdym punkcie
function ribbon(b, pts, ys, width, yOff, vScale = 8, onTerrain = true) {
  const n = pts.length / 2; if (n < 2) return;
  const L = [], R = [], vs = []; let dist = 0;
  for (let i = 0; i < n; i++) {
    const x = pts[i * 2], z = pts[i * 2 + 1];
    const px = pts[Math.max(0, i - 1) * 2], pz = pts[Math.max(0, i - 1) * 2 + 1];
    const nx2 = pts[Math.min(n - 1, i + 1) * 2], nz2 = pts[Math.min(n - 1, i + 1) * 2 + 1];
    let d1x = x - px, d1z = z - pz, d2x = nx2 - x, d2z = nz2 - z;
    const l1 = Math.hypot(d1x, d1z) || 1, l2 = Math.hypot(d2x, d2z) || 1;
    d1x /= l1; d1z /= l1; d2x /= l2; d2z /= l2;
    if (i === 0) { d1x = d2x; d1z = d2z; } if (i === n - 1) { d2x = d1x; d2z = d1z; }
    let tx = d1x + d2x, tz = d1z + d2z; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
    const cos = clamp(tx * d2x + tz * d2z, 0.5, 1);
    const ox = -tz * width / 2 / cos, oz = tx * width / 2 / cos;
    if (i > 0) dist += l1;
    const lx = x + ox, lz = z + oz, rx = x - ox, rz = z - oz;
    const ly = onTerrain ? Math.max(ys[i], terrainY(lx, lz)) : ys[i], ry = onTerrain ? Math.max(ys[i], terrainY(rx, rz)) : ys[i];
    L.push([lx, ly + yOff, lz]); R.push([rx, ry + yOff, rz]); vs.push(dist / vScale);
  }
  for (let i = 0; i < n - 1; i++) quad(b, L[i], R[i], R[i + 1], L[i + 1], 0, 1, 0, [0, vs[i], 1, vs[i], 1, vs[i + 1], 0, vs[i + 1]]);
  return [L, R];
}
// pionowa sciana wzdluz krawedzi (balustrady, boki mostow)
function edgeWall(b, E, y0, y1, out, vScale = 4) {
  let u = 0;
  for (let i = 0; i < E.length - 1; i++) {
    const a = E[i], c = E[i + 1], len = Math.hypot(c[0] - a[0], c[2] - a[2]); if (len < 0.01) continue;
    let nx = (c[2] - a[2]) / len, nz = -(c[0] - a[0]) / len; if (nx * out[i][0] + nz * out[i][1] < 0) { nx = -nx; nz = -nz; }
    quad(b, [a[0], a[1] + y0, a[2]], [c[0], c[1] + y0, c[2]], [c[0], c[1] + y1, c[2]], [a[0], a[1] + y1, a[2]], nx, 0, nz, [u / vScale, 0, (u + len) / vScale, 0, (u + len) / vScale, 1, u / vScale, 1]);
    u += len;
  }
}
function box(b, x, z, w, d, y0, y1, rot = 0) {
  const c = Math.cos(rot), s = Math.sin(rot), P = (dx, dz, y) => [x + dx * c - dz * s, y, z + dx * s + dz * c];
  const hw = w / 2, hd = d / 2;
  const corners = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
  for (let i = 0; i < 4; i++) {
    const [ax, az] = corners[i], [bx, bz] = corners[(i + 1) % 4];
    const mx = (ax + bx) / 2, mz = (az + bz) / 2, l = Math.hypot(mx, mz) || 1;
    const nx = (mx * c - mz * s) / l, nz = (mx * s + mz * c) / l;
    const len = Math.hypot(bx - ax, bz - az);
    quad(b, P(ax, az, y0), P(bx, bz, y0), P(bx, bz, y1), P(ax, az, y1), nx, 0, nz, [0, 0, len / 4, 0, len / 4, (y1 - y0) / 4, 0, (y1 - y0) / 4]);
  }
}

// ---- materialy ----
const std = o => new THREE.MeshStandardMaterial({ envMapIntensity: 0.45, ...o });
// zdjeciowe tekstury PBR (Poly Haven, CC0): tynk, cegla, plyta betonowa, kamien, dachowka, papa
const texLoader = new THREE.TextureLoader();
const PH = {};
for (const n of ['white_plaster_rough_02', 'brick_wall_02', 'concrete_panels', 'castle_brick_02_white', 'clay_roof_tiles_02', 'concrete_floor_02', 'concrete_pavers_02', 'cobblestone_floor_05', 'gravel_floor_02']) {
  const d = texLoader.load(`textures/${n}_d.jpg`), nn = texLoader.load(`textures/${n}_n.jpg`);
  d.colorSpace = THREE.SRGBColorSpace; for (const t of [d, nn]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; }
  PH[n] = { d, n: nn };
}
// detal ze zdjecia nakladany na sciany fasady (nie na szyby); sc = ile powtorzen na jeden kafel fasady
function addDetail(m, tex, sc, k = 1, nk = 1) {
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, { tDet: { value: tex.d }, tDetN: { value: tex.n }, uDetS: { value: new THREE.Vector2(sc[0], sc[1]) }, uDetK: { value: k }, uDetNK: { value: nk } });
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D tDet, tDetN; uniform vec2 uDetS; uniform float uDetK, uDetNK; float detMask = 0.0;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        detMask = smoothstep(0.2, 0.42, dot(sampledDiffuseColor.rgb, vec3(0.3, 0.59, 0.11)));
        vec3 det = texture2D(tDet, vMapUv * uDetS).rgb / 0.745;
        diffuseColor.rgb *= mix(vec3(1.0), det, detMask * uDetK);`)
      .replace('#include <normal_fragment_maps>', `
        vec3 mapN = texture2D(normalMap, vNormalMapUv).xyz * 2.0 - 1.0; mapN.xy *= normalScale;
        vec3 dN = texture2D(tDetN, vNormalMapUv * uDetS).xyz * 2.0 - 1.0; mapN.xy += dN.xy * uDetNK * detMask;
        normal = normalize(tbn * mapN);`);
  };
  m.customProgramCacheKey = () => 'det' + tex.d.uuid + sc.join();
  return m;
}
function layer(mat, k) { mat.polygonOffset = true; mat.polygonOffsetFactor = -1; mat.polygonOffsetUnits = -2 * k; return mat; }
const concreteTex = canvasTex(256, 256, (g, w, h) => { g.fillStyle = '#a8a49c'; g.fillRect(0, 0, w, h); noise(g, w, h, 8000, 0.12); g.fillStyle = 'rgba(0,0,0,0.12)'; for (let y = 0; y < h; y += 64) g.fillRect(0, y, w, 2); });
const M = {
  water: layer(new THREE.MeshPhysicalMaterial({ color: 0x2a4a52, roughness: 0.07, metalness: 0, ior: 1.33, normalMap: waterNormal, normalScale: new THREE.Vector2(0.35, 0.35), envMapIntensity: 0.95 }), 1),
  walk: layer(std({ map: PH.concrete_pavers_02.d, normalMap: PH.concrete_pavers_02.n, roughness: 0.9 }), 3),
  foot: layer(std({ map: PH.concrete_pavers_02.d, normalMap: PH.concrete_pavers_02.n, roughness: 0.9 }), 4),
  bike: layer(std({ map: bikeTex, roughness: 0.95 }), 4),
  asph: layer(std({ map: asphaltTex, roughness: 0.92 }), 5),
  road1: layer(std({ map: roadTex1, roughness: 0.9 }), 6),
  road2: layer(std({ map: roadTex2, roughness: 0.9 }), 6),
  tram: layer(addDetail(std({ map: tramTex, normalMap: PH.gravel_floor_02.n, roughness: 0.85, metalness: 0.2 }), PH.gravel_floor_02, [1.2, 2.4], 0.9, 1.2), 8),
  roof: std({ map: PH.concrete_floor_02.d, normalMap: PH.concrete_floor_02.n, roughness: 0.95, vertexColors: true }),
  tiles: std({ map: PH.clay_roof_tiles_02.d, normalMap: PH.clay_roof_tiles_02.n, roughness: 0.8, vertexColors: true, side: THREE.DoubleSide }),
  brick: std({ map: PH.brick_wall_02.d, normalMap: PH.brick_wall_02.n, roughness: 0.9 }),
  concrete: std({ map: concreteTex, roughness: 0.9 }),
  rail: std({ color: 0x2f3236, metalness: 0.7, roughness: 0.4 }),
  shop: std({ map: SHOP.map, emissiveMap: SHOP.em, emissive: 0xffffff, emissiveIntensity: 1.5, roughness: 1, roughnessMap: SHOP.rough, normalMap: SHOP.nrm, normalScale: new THREE.Vector2(1, -1), metalness: 0.1 }),
  signs: std({ roughness: 0.5, emissive: 0xffffff, emissiveIntensity: 0.4, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }),
  awning: std({ map: AWN, roughness: 0.85, vertexColors: true, side: THREE.DoubleSide }),
  cornice: std({ color: 0xffffff, roughness: 0.85, vertexColors: true }),
};
waterNormal.repeat.set(1, 1);
// ---- woda: kolor wg glebokosci (odleglosc od brzegu), piana przy brzegu, 3 warstwy fal, krople deszczu ----
const WATER_U = { uTime: { value: 0 }, uRain: { value: 0 }, uShore: { value: null }, uShoreR: { value: new THREE.Vector4(0, 0, 1, 1) }, uDeep: { value: new THREE.Color(0x0f2a2c) }, uShallow: { value: new THREE.Color(0x3d5a48) } };
M.water.onBeforeCompile = sh => {
  Object.assign(sh.uniforms, WATER_U);
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos;').replace('#include <fog_vertex>', '#include <fog_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos; uniform float uTime, uRain; uniform sampler2D uShore; uniform vec4 uShoreR; uniform vec3 uDeep, uShallow;')
    .replace('#include <color_fragment>', `#include <color_fragment>
      vec2 suv = (vWPos.xz - uShoreR.xy) / uShoreR.zw;
      float sd = texture2D(uShore, suv).r;
      float deep = smoothstep(0.0, 0.45, sd);
      diffuseColor.rgb = mix(uShallow, uDeep, deep);
      float fn = texture2D(normalMap, vWPos.xz / 6.0 + vec2(uTime * 0.03, -uTime * 0.02)).r;
      float band = 1.0 - smoothstep(0.0, 0.045, sd);
      float wv = 0.5 + 0.5 * sin(sd * 260.0 - uTime * 1.4 + fn * 5.0);
      float foam = band * smoothstep(0.55, 0.85, wv * 0.7 + fn * 0.6) + (1.0 - smoothstep(0.0, 0.012, sd)) * 0.6;
      foam = clamp(foam, 0.0, 1.0);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.9, 0.9), foam * 0.8);`)
    .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n      roughnessFactor = mix(roughnessFactor, 0.75, foam);')
    .replace('#include <normal_fragment_maps>', `
      vec2 wp = vWPos.xz;
      vec3 n1 = texture2D(normalMap, wp / 42.0 + vec2(uTime * 0.011, uTime * 0.006)).xyz * 2.0 - 1.0;
      vec3 n2 = texture2D(normalMap, mat2(0.8, -0.6, 0.6, 0.8) * wp / 12.0 + vec2(-uTime * 0.024, uTime * 0.017)).xyz * 2.0 - 1.0;
      vec3 n3 = texture2D(normalMap, wp / 3.4 + vec2(uTime * 0.05, uTime * 0.043)).xyz * 2.0 - 1.0;
      vec3 n4 = texture2D(normalMap, wp / 0.9 + vec2(-uTime * 0.11, uTime * 0.08)).xyz * 2.0 - 1.0;
      vec2 sl = n1.xy * 0.55 + n2.xy * 0.35 + n3.xy * 0.18 + n4.xy * uRain * 0.7;
      sl *= mix(0.55, 1.0, deep);
      vec3 wn = normalize(vec3(-sl.x * 0.5, 1.0, -sl.y * 0.5));
      normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);`);
};
M.water.customProgramCacheKey = () => 'woda2';
// odleglosc od brzegu (transformata odleglosci na masce wody) -> tekstura
function buildShoreTex() {
  const w = WM.w, h = WM.h, D = new Float32Array(w * h), INF = 1e9;
  for (let i = 0; i < w * h; i++) D[i] = WMASK[i] ? INF : 0;
  const a = 1, b = 1.414;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (!D[i]) continue; let v = D[i]; if (x > 0) v = Math.min(v, D[i - 1] + a); if (y > 0) { v = Math.min(v, D[i - w] + a); if (x > 0) v = Math.min(v, D[i - w - 1] + b); if (x < w - 1) v = Math.min(v, D[i - w + 1] + b); } D[i] = v; }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const i = y * w + x; if (!D[i]) continue; let v = D[i]; if (x < w - 1) v = Math.min(v, D[i + 1] + a); if (y < h - 1) { v = Math.min(v, D[i + w] + a); if (x < w - 1) v = Math.min(v, D[i + w + 1] + b); if (x > 0) v = Math.min(v, D[i + w - 1] + b); } D[i] = v; }
  const out = new Uint8Array(w * h), maxC = 160 / WM.s; for (let i = 0; i < w * h; i++) out[i] = Math.min(255, D[i] / maxC * 255);
  const t = new THREE.DataTexture(out, w, h, THREE.RedFormat, THREE.UnsignedByteType); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
  WATER_U.uShore.value = t; WATER_U.uShoreR.value.set(WM.x0, WM.z0, w * WM.s, h * WM.s);
}
M.signs.userData.cast = false; M.tiles.userData.cast = M.brick.userData.cast = M.awning.userData.cast = M.cornice.userData.cast = M.roof.userData.cast = M.shop.userData.cast = M.concrete.userData.cast = M.rail.userData.cast = true;
// warianty fasad dla kazdego rodzaju budynku
const FMATS = FACV.map((list, kind) => list.map(f => {
  const glass = kind === 2;
  const m = std({ map: f.map, emissiveMap: f.em, emissive: 0xffffff, emissiveIntensity: 0.35, vertexColors: true, roughness: glass ? 0.12 : 1, metalness: glass ? 0.65 : 0, normalMap: f.nrm, normalScale: new THREE.Vector2(1.3, -1.3) });
  if (!glass) m.roughnessMap = f.rough;
  const DET = [['white_plaster_rough_02', 3.5], ['white_plaster_rough_02', 3.5], null, ['concrete_panels', 4], ['castle_brick_02_white', 4], ['brick_wall_02', 6]][kind];
  if (DET) addDetail(m, PH[DET[0]], [f.tw / DET[1], f.th / DET[1]], kind === 5 ? 0.8 : kind === 3 ? 0.6 : 0.5, kind === 3 ? 0.6 : 0.9);
  if (glass) m.envMapIntensity = 1.1;
  m.userData.cast = true; m.userData.fac = f; return m;
}));
const KCOL = [
  [0xefe6d6, 0xe8d6c0, 0xdcdcd4, 0xf0e2b0, 0xd8c2a8],
  [0xf0dcb8, 0xe8bfa4, 0xddd4c4, 0xf2e2a0, 0xd6b394, 0xc8d6c0, 0xe6e0d6, 0xd9a68c],
  [0x9fc0dc, 0x8aa6b4, 0xb0bcc6, 0x7f9fc0, 0xa8b8c0],
  [0xe2e0d8, 0xc6d8ea, 0xeedcc0, 0xcfe2c6, 0xe8cccc, 0xd8d8d8],
  [0xf0e6d0, 0xe6d8b8, 0xd8ccb4],
  [0xffffff, 0xf0e0d8, 0xe8d0c8],
];

// teren: mieszanie tekstur wg maski (trawa / las / bruk)
let splatTex;
const terrMat = std({ map: groundTex, roughness: 1, envMapIntensity: 0.35 });
terrMat.onBeforeCompile = sh => {
  Object.assign(sh.uniforms, { tGrass: { value: grassTex }, tForest: { value: forestTex }, tPave: { value: paveTex }, tSplat: { value: splatTex }, uSplat: { value: terrMat.userData.splat } });
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vWXZ;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vWXZ;\nuniform sampler2D tGrass, tForest, tPave, tSplat;\nuniform vec4 uSplat;')
    .replace('#include <map_fragment>', `
      vec3 sp = texture2D(tSplat, (vWXZ - uSplat.xy) / uSplat.zw).rgb;
      vec3 c = texture2D(map, vMapUv).rgb;
      c = mix(c, texture2D(tGrass, vMapUv).rgb, sp.r);
      c = mix(c, texture2D(tForest, vMapUv).rgb, sp.g);
      c = mix(c, texture2D(tPave, vMapUv * 2.0).rgb, sp.b);
      diffuseColor.rgb *= c;`);
};

// ---- kolizje: siatka krawedzi budynkow ----
const CELL = 16;
const edgeGrid = new Map(); const EDGES = []; let stamp = 1; let edgeStamp;
function addEdge(ax, az, bx, bz) {
  const id = EDGES.length / 4; EDGES.push(ax, az, bx, bz);
  const x0 = Math.floor(Math.min(ax, bx) / CELL), x1 = Math.floor(Math.max(ax, bx) / CELL);
  const z0 = Math.floor(Math.min(az, bz) / CELL), z1 = Math.floor(Math.max(az, bz) / CELL);
  for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) { const k = x * 100003 + z; let c = edgeGrid.get(k); if (!c) edgeGrid.set(k, c = []); c.push(id); }
}
function pushOut(x, z, r) {
  let hit = false;
  for (let it = 0; it < 2; it++) {
    stamp++;
    const x0 = Math.floor((x - r) / CELL), x1 = Math.floor((x + r) / CELL), z0 = Math.floor((z - r) / CELL), z1 = Math.floor((z + r) / CELL);
    for (let gx = x0; gx <= x1; gx++) for (let gz = z0; gz <= z1; gz++) {
      const c = edgeGrid.get(gx * 100003 + gz); if (!c) continue;
      for (const id of c) {
        if (edgeStamp[id] === stamp) continue; edgeStamp[id] = stamp;
        const ax = EDGES[id * 4], az = EDGES[id * 4 + 1], bx = EDGES[id * 4 + 2], bz = EDGES[id * 4 + 3];
        const ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez || 1;
        const t = clamp(((x - ax) * ex + (z - az) * ez) / l2, 0, 1);
        const px = ax + ex * t, pz = az + ez * t, dx = x - px, dz = z - pz, d = Math.hypot(dx, dz);
        if (d < r && d > 1e-5) { x = px + dx / d * r; z = pz + dz / d * r; hit = true; }
      }
    }
  }
  x = clamp(x, BX0 + 5, BX1 - 5); z = clamp(z, BZ0 + 5, BZ1 - 5);
  return { x, z, hit };
}
function segHit(ax, az, bx, bz) {
  let best = 1; stamp++;
  const len = Math.hypot(bx - ax, bz - az), steps = Math.ceil(len / (CELL / 2)) + 1;
  for (let s = 0; s <= steps; s++) {
    const x = ax + (bx - ax) * s / steps, z = az + (bz - az) * s / steps;
    const c = edgeGrid.get(Math.floor(x / CELL) * 100003 + Math.floor(z / CELL)); if (!c) continue;
    for (const id of c) {
      if (edgeStamp[id] === stamp) continue; edgeStamp[id] = stamp;
      const cx = EDGES[id * 4], cz = EDGES[id * 4 + 1], dx = EDGES[id * 4 + 2], dz = EDGES[id * 4 + 3];
      const r_x = bx - ax, r_z = bz - az, s_x = dx - cx, s_z = dz - cz;
      const den = r_x * s_z - r_z * s_x; if (Math.abs(den) < 1e-9) continue;
      const t = ((cx - ax) * s_z - (cz - az) * s_x) / den, u = ((cx - ax) * r_z - (cz - az) * r_x) / den;
      if (t >= 0 && t < best && u >= 0 && u <= 1) best = t;
    }
  }
  return best;
}

// ---- grafy drog (auta) i chodnikow (piesi) ----
function makeGraph() { return { adj: [], grid: new Map(), edges: [] }; }
const CAR = makeGraph(), PED = makeGraph();
let NX, NZ;
function gAdd(G, a, b, oneway, cls, w) {
  (G.adj[a] ||= []); (G.adj[b] ||= []);
  if (oneway >= 0) G.adj[a].push({ to: b, cls, w, ow: oneway !== 0 });
  if (oneway <= 0) G.adj[b].push({ to: a, cls, w, ow: oneway !== 0 });
  G.edges.push([a, b, cls, w, oneway]);
}
function gIndex(G) {
  for (let i = 0; i < G.adj.length; i++) if (G.adj[i]) {
    const k = Math.floor(NX[i] / 40) * 100003 + Math.floor(NZ[i] / 40);
    let c = G.grid.get(k); if (!c) G.grid.set(k, c = []); c.push(i);
  }
}
function nearestNode(G, x, z, maxR = 200) {
  let best = -1, bd = maxR;
  const r = Math.ceil(maxR / 40), cx = Math.floor(x / 40), cz = Math.floor(z / 40);
  for (let ring = 0; ring <= r; ring++) {
    for (let gx = cx - ring; gx <= cx + ring; gx++) for (let gz = cz - ring; gz <= cz + ring; gz++) {
      if (Math.max(Math.abs(gx - cx), Math.abs(gz - cz)) !== ring) continue;
      const c = G.grid.get(gx * 100003 + gz); if (!c) continue;
      for (const i of c) { const d = Math.hypot(NX[i] - x, NZ[i] - z); if (d < bd) { bd = d; best = i; } }
    }
    if (best >= 0 && bd < ring * 40) break;
  }
  return best;
}
function astar(G, s, t, ignoreOneway) {
  if (s < 0 || t < 0) return null;
  const g = new Map([[s, 0]]), came = new Map(), open = [[Math.hypot(NX[s] - NX[t], NZ[s] - NZ[t]), s]], closed = new Set();
  let it = 0;
  while (open.length && it++ < 6000) {
    let bi = 0; for (let i = 1; i < open.length; i++) if (open[i][0] < open[bi][0]) bi = i;
    const [, u] = open[bi]; open[bi] = open[open.length - 1]; open.pop();
    if (u === t) { const path = [t]; let c = t; while (came.has(c)) { c = came.get(c); path.push(c); } return path.reverse(); }
    if (closed.has(u)) continue; closed.add(u);
    const nb = ignoreOneway ? G.both[u] : G.adj[u];
    if (!nb) continue;
    for (const e of nb) {
      const v = e.to, ng = g.get(u) + Math.hypot(NX[u] - NX[v], NZ[u] - NZ[v]);
      if (ng < (g.get(v) ?? Infinity)) { g.set(v, ng); came.set(v, u); open.push([ng + Math.hypot(NX[v] - NX[t], NZ[v] - NZ[t]), v]); }
    }
  }
  return null;
}

// ================= budowa miasta =================
const jobs = [];          // kawalki do zbudowania (najblizsze najpierw)
let chunkJobs = new Map();
function job(x, z, fn) {
  const k = Math.floor(x / CHUNK) + ',' + Math.floor(z / CHUNK);
  let j = chunkJobs.get(k);
  if (!j) { j = { cx: (Math.floor(x / CHUNK) + 0.5) * CHUNK, cz: (Math.floor(z / CHUNK) + 0.5) * CHUNK, fns: [] }; chunkJobs.set(k, j); jobs.push(j); }
  j.fns.push(fn);
}
function runJob(j) {
  const n0 = scene.children.length; for (const f of j.fns) f(); flush();
  const k = Math.floor(j.cx / CHUNK) + ',' + Math.floor(j.cz / CHUNK); let L = CH_OBJ.get(k); if (!L) CH_OBJ.set(k, L = []);
  for (let i = n0; i < scene.children.length; i++) { const o = scene.children[i]; if (o.material === terrMat || o.material === M.water) continue; L.push(o); o.visible = !CH_HIDE.has(k); }
  BUILT.add(k);
}
// ---- zasieg widzenia + dalekie horyzonty (prosta, lekka wersja calego miasta poza zasiegiem, jak Distant Horizons w MC) ----
const CH_OBJ = new Map(), BUILT = new Set(), CH_HIDE = new Set();
let RD = (() => { try { return +localStorage.getItem('gta7_rd') || 0; } catch (e) { return 0; } })() || { low: 350, med: 550, high: 850 }[GFXL];
let DH = (() => { try { return localStorage.getItem('gta7_dh') !== '0'; } catch (e) { return true; } })();
let FOG_NEAR = 260, FOG_FAR = 1700, LOD = null, lodT = 0;
const LODFLAG = new Uint8Array(32 * 32), LODTEX = new THREE.DataTexture(LODFLAG, 32, 32, THREE.RedFormat, THREE.UnsignedByteType); LODTEX.magFilter = LODTEX.minFilter = THREE.NearestFilter;
const LOD_U = { uLodTex: { value: LODTEX }, uNight: { value: 0 } };
function buildLOD() {
  const G = new Map(); const col = new THREE.Color(), roofC = new THREE.Color();
  MAP.b.forEach((bd, bi) => {
    const h = bd[0] / 10, kind = bd[2], hex = bd[3], r = XY(bd[6]), m = r.length / 2; if (m < 3 || h < 2) return;
    const key = Math.floor(r[0] / CHUNK) + ',' + Math.floor(r[1] / CHUNK); let Gb = G.get(key); if (!Gb) G.set(key, Gb = { P: [], N: [], C: [], A: [], I: [] }); const { P, N, C, A, I } = Gb;
    let gmin = Infinity; for (let i = 0; i < m; i++) gmin = Math.min(gmin, terrainY(r[i * 2], r[i * 2 + 1]));
    const sk = stareKind(r[0], r[1]); if (sk === 1) col.setHex(STARE_COLS[Math.floor(hashI(bi * 3) * STARE_COLS.length)]); else if (sk === 2) col.setHex(0xd8603e); else if (hex) col.set(hex).lerp(new THREE.Color(1, 1, 1), 0.25); else col.setHex(KCOL[kind][Math.floor(hashI(bi * 5) * KCOL[kind].length)]);
    if (kind === 2) col.multiplyScalar(0.75); col.multiplyScalar(0.85);
    roofC.setHex(bd[5] || 0x6a6763);
    let ar = 0; for (let i = 0; i < m; i++) { const j = (i + 1) % m; ar += r[i * 2] * r[j * 2 + 1] - r[j * 2] * r[i * 2 + 1]; } const sg = ar > 0 ? 1 : -1;
    const top = gmin + h; let u = 0;
    for (let i = 0; i < m; i++) { const j = (i + 1) % m, ax = r[i * 2], az = r[i * 2 + 1], bx = r[j * 2], bz = r[j * 2 + 1], len = Math.hypot(bx - ax, bz - az); if (len < 0.1) continue;
      const fx = (bz - az) / len * sg, fz = -(bx - ax) / len * sg, b0 = P.length / 3;
      P.push(ax, gmin - 1, az, bx, gmin - 1, bz, bx, top, bz, ax, top, az); for (let k = 0; k < 4; k++) { N.push(fx, 0, fz); C.push(col.r, col.g, col.b); }
      A.push(u, 0, u + len, 0, u + len, h + 1, u, h + 1); u += len;
      I.push(b0, b0 + 1, b0 + 2, b0, b0 + 2, b0 + 3); }
    const pts = []; for (let i = 0; i < m; i++) pts.push(new THREE.Vector2(r[i * 2], r[i * 2 + 1])); if (pts[0].equals(pts[pts.length - 1])) pts.pop();
    let tris; try { tris = THREE.ShapeUtils.triangulateShape(pts, []); } catch (e) { return; }
    const b0 = P.length / 3; for (const v of pts) { P.push(v.x, top, v.y); N.push(0, 1, 0); C.push(roofC.r, roofC.g, roofC.b); A.push(0, -5); }
    for (const [a, c, d] of tris) { const Aa = pts[a], Cc = pts[c], Dd = pts[d]; const cr = (Cc.x - Aa.x) * (Dd.y - Aa.y) - (Cc.y - Aa.y) * (Dd.x - Aa.x); if (cr > 0) I.push(b0 + a, b0 + d, b0 + c); else I.push(b0 + a, b0 + c, b0 + d); }
  });
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, LOD_U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aw; varying vec2 vAw; varying vec3 vWP;').replace('#include <fog_vertex>', '#include <fog_vertex>\nvAw = aw; vWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vAw; varying vec3 vWP; uniform sampler2D uLodTex; uniform float uNight;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float lit = 0.0;
        if (vAw.y >= 0.0) { vec2 gq = vec2(vAw.x / 3.4, vAw.y / 3.2); vec2 fq = fract(gq); float win = step(0.28, fq.x) * step(fq.x, 0.72) * step(0.3, fq.y) * step(fq.y, 0.82) * step(1.5, vAw.y);
          diffuseColor.rgb *= 1.0 - 0.5 * win; float rr = fract(sin(dot(floor(gq), vec2(12.9898, 78.233))) * 43758.5453); lit = win * step(0.6, rr) * uNight; }`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n        totalEmissiveRadiance += vec3(1.0, 0.8, 0.5) * lit * 1.4;');
  };
  mat.customProgramCacheKey = () => 'lod1';
  LOD = new Map();
  for (const [k, { P, N, C, A, I }] of G) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setAttribute('aw', new THREE.Float32BufferAttribute(A, 2)); g.setIndex(P.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(I, 1) : new THREE.Uint16BufferAttribute(I, 1)); g.computeBoundingSphere();
    const ms = new THREE.Mesh(g, mat); ms.matrixAutoUpdate = false; ms.visible = false; scene.add(ms); LOD.set(k, ms); }
}
function updateLOD(dt) {
  lodT -= dt; if (lodT > 0) return; lodT = INTRO ? 0 : 0.4; const p = INTRO ? camera.position : playerPos();
  CH_HIDE.clear();
  for (const [k, L] of CH_OBJ) { const [ci, cj] = k.split(',').map(Number), d = Math.hypot((ci + 0.5) * CHUNK - p.x, (cj + 0.5) * CHUNK - p.z), vis = d < RD + 200;
    if (!vis) CH_HIDE.add(k); for (const o of L) { const v = vis && (!o.userData.near || d < o.userData.near * PROP_K); if (o.visible !== v) o.visible = v; } }
  if (LOD) for (const [k, ms] of LOD) { const [ci, cj] = k.split(',').map(Number), d = Math.hypot((ci + 0.5) * CHUNK - p.x, (cj + 0.5) * CHUNK - p.z); ms.visible = DH && !INTRO && !(d < RD + 200 && BUILT.has(k)); }
  LOD_U.uNight.value = smooth(0.35, 0.8, night);
  FOG_NEAR = DH ? Math.max(260, RD * 0.6) : RD * 0.45; FOG_FAR = DH ? 3600 : RD + 250;
  const far = DH ? 4200 : RD + 450; if (camera.far !== far && !INTRO) { camera.far = far; camera.updateProjectionMatrix(); }
}
function nextJob(x, z) {
  let bi = -1, bd = Infinity;
  for (let i = 0; i < jobs.length; i++) { const d = Math.hypot(jobs[i].cx - x, jobs[i].cz - z); if (d < bd) { bd = d; bi = i; } }
  if (bi < 0) return null;
  const j = jobs[bi]; jobs[bi] = jobs[jobs.length - 1]; jobs.pop(); return [j, bd];
}

async function loadData() {
  setLoad('Pobieranie mapy Warszawy...');
  const [js, tb, sk] = await Promise.all([fetch('data/warszawa.json').then(r => r.json()), fetch('data/teren.bin').then(r => r.arrayBuffer()), fetch('data/sklepy.json').then(r => r.json()).catch(() => null), fetch('data/poi.json').then(r => r.json()).catch(() => null)]).then(a => { POI = a[3]; return a; });
  SHOPS = sk;
  MAP = js;
  const dv = new DataView(tb), nx = dv.getInt32(0, true), nz = dv.getInt32(4, true);
  TER = { nx, nz, x0: dv.getFloat32(8, true), z0: dv.getFloat32(12, true), cell: dv.getFloat32(16, true), h: new Float32Array(nx * nz) };
  const raw = new Int16Array(tb, 24, nx * nz); for (let i = 0; i < raw.length; i++) TER.h[i] = raw[i] / 10;
  [BX0, BZ0, BX1, BZ1] = MAP.bounds.map(v => v / 10);
  const nodes = XY(MAP.n); NX = new Float32Array(nodes.length / 2); NZ = new Float32Array(nodes.length / 2);
  for (let i = 0; i < NX.length; i++) { NX[i] = nodes[i * 2]; NZ[i] = nodes[i * 2 + 1]; }
}

function prepareWorld() {
  // maska wody, poziom Wisly, wyzlobienie koryta
  WM.x0 = BX0; WM.z0 = BZ0; WM.w = Math.ceil((BX1 - BX0) / WM.s); WM.h = Math.ceil((BZ1 - BZ0) / WM.s);
  { const { c, g } = rasterCanvas(WM.w, WM.h, BX0, BZ0, WM.s); g.fillStyle = '#fff'; for (const w of MAP.water) { pathRings(g, w.map(XY)); g.fill('evenodd'); }
    const d = g.getImageData(0, 0, WM.w, WM.h).data; WMASK = new Uint8Array(WM.w * WM.h); for (let i = 0; i < WMASK.length; i++) WMASK[i] = d[i * 4] > 127 ? 1 : 0; buildShoreTex(); }
  const T = TER, wh = [];
  for (let iz = 0; iz < T.nz; iz++) for (let ix = 0; ix < T.nx; ix++) { const x = T.x0 + ix * T.cell, z = T.z0 + iz * T.cell; if (waterAt(x, z) && waterAt(x + 8, z) && waterAt(x - 8, z) && waterAt(x, z + 8) && waterAt(x, z - 8)) wh.push(T.h[iz * T.nx + ix]); }
  wh.sort((a, b) => a - b); WATER_Y = wh.length ? wh[Math.floor(wh.length * 0.15)] + 0.3 : 0;
  for (let iz = 0; iz < T.nz; iz++) for (let ix = 0; ix < T.nx; ix++) {
    const x = T.x0 + ix * T.cell, z = T.z0 + iz * T.cell, i = iz * T.nx + ix;
    if (waterAt(x, z)) T.h[i] = Math.min(T.h[i], WATER_Y - (waterAt(x + 10, z) && waterAt(x - 10, z) && waterAt(x, z + 10) && waterAt(x, z - 10) ? 4 : 1.5));
  }
  // maska pokrycia terenu (trawa / las / bruk)
  const S = MOBILE ? 4 : 2, sw = Math.ceil((BX1 - BX0) / S), sh = Math.ceil((BZ1 - BZ0) / S);
  const { c: sc, g: sg } = rasterCanvas(sw, sh, BX0, BZ0, S);
  sg.fillStyle = '#000'; sg.fillRect(BX0, BZ0, BX1 - BX0, BZ1 - BZ0);
  for (const gr of MAP.green) { sg.fillStyle = ['#ff0000', '#00ff00', '#50c800', '#ff0000'][gr[0]]; pathRings(sg, gr.slice(1).map(XY)); sg.fill('evenodd'); }
  sg.fillStyle = '#0000ff'; for (const p of MAP.plaza) { pathRings(sg, [XY(p)]); sg.fill(); }
  const blur = document.createElement('canvas'); blur.width = sw; blur.height = sh;
  const bg = blur.getContext('2d'); bg.filter = 'blur(1.2px)'; bg.drawImage(sc, 0, 0);
  splatTex = new THREE.CanvasTexture(blur); splatTex.colorSpace = THREE.NoColorSpace; splatTex.flipY = false;
  splatTex.magFilter = THREE.LinearFilter; splatTex.minFilter = THREE.LinearFilter; splatTex.generateMipmaps = false;
  terrMat.userData.splat = new THREE.Vector4(BX0, BZ0, sw * S, sh * S);

  // wysokosci wezlow i mostow
  NY = new Float32Array(NX.length);
  for (let i = 0; i < NX.length; i++) NY[i] = terrainY(NX[i], NZ[i]);
  const onGround = new Uint8Array(NX.length), badj = new Map();
  for (const [cls, wdm, ow, bridge, idx] of MAP.w) {
    if (!bridge) { for (const n of idx) onGround[n] = 1; continue; }
    for (let i = 0; i < idx.length - 1; i++) { const a = idx[i], b = idx[i + 1]; (badj.get(a) || badj.set(a, []).get(a)).push(b); (badj.get(b) || badj.set(b, []).get(b)).push(a); }
  }
  const dist = new Map(), anchorH = new Map(), q = [];
  for (const n of badj.keys()) if (onGround[n] || badj.get(n).length === 1) { dist.set(n, 0); anchorH.set(n, NY[n]); q.push(n); }
  for (let qi = 0; qi < q.length; qi++) {   // BFS z odlegloscia (wystarczy przy krotkich odcinkach)
    const u = q[qi];
    for (const v of badj.get(u)) { const d = dist.get(u) + Math.hypot(NX[u] - NX[v], NZ[u] - NZ[v]); if (d < (dist.get(v) ?? Infinity)) { dist.set(v, d); anchorH.set(v, anchorH.get(u)); q.push(v); } }
  }
  for (const [n, d] of dist) {
    if (d === 0) continue;
    const target = waterAt(NX[n], NZ[n]) ? WATER_Y + 10 : terrainY(NX[n], NZ[n]) + 6.5, a = anchorH.get(n);
    const f = Math.min(1, d / 55), s = f * f * (3 - 2 * f);
    NY[n] = a + (Math.max(target, a) - a) * s;
  }
  for (let it = 0; it < 6; it++) for (const [n, d] of dist) { if (d === 0) continue; const nb = badj.get(n); let s = 0; for (const v of nb) s += NY[v]; NY[n] = NY[n] * 0.5 + s / nb.length * 0.5; }
  for (const [cls, wdm, ow, bridge, idx] of MAP.w) if (bridge && cls <= 6) for (let i = 0; i < idx.length - 1; i++) { const a = idx[i], b = idx[i + 1]; addBridgeSeg(NX[a], NZ[a], NY[a], NX[b], NZ[b], NY[b], wdm / 20 + (cls <= 3 ? 3 : 0.3)); }

  // grafy
  for (const [cls, wdm, ow, bridge, idx] of MAP.w) { const G = cls <= 4 ? CAR : PED; for (let i = 0; i < idx.length - 1; i++) gAdd(G, idx[i], idx[i + 1], cls <= 4 ? ow : 0, cls, wdm / 10); }
  for (const G of [CAR, PED]) {
    gIndex(G); G.both = [];
    for (const [a, b, cls, w] of G.edges) { (G.both[a] ||= []).push({ to: b, cls, w }); (G.both[b] ||= []).push({ to: a, cls, w }); }
  }
  CAR.trafficEdges = CAR.edges.filter(e => e[2] <= 3);
  PED.walkEdges = PED.edges.length ? PED.edges : CAR.edges;

  // kolizje budynkow (od razu dla calej mapy)
  MAP.b.forEach((bd, bi) => { if (bd[1] > 15) return; for (const r of bd.slice(6)) { const m = r.length / 2; for (let i = 0; i < m; i++) { const j = (i + 1) % m; addEdge(r[i * 2] / 10, r[i * 2 + 1] / 10, r[j * 2] / 10, r[j * 2 + 1] / 10); EDGEB.push(bi); } } });
  edgeStamp = new Uint32Array(EDGES.length / 4 + 1);
  assignShops();
  placeKomis(START[0], START[1]);
  // szyldy prawdziwych sklepow (w tych miejscach co w Warszawie)
  if (SHOPS) SHOPS.p.forEach((p, i) => { if (p.e !== undefined) job(p[0] / 10, p[1] / 10, () => buildShopSign(i)); });

  // ---- zadania budowy, pogrupowane w kawalki ----
  // woda
  for (const w of MAP.water) { const r = w.map(XY); job(r[0][0], r[0][1], () => fillPoly(bucket(M.water, r[0][0], r[0][1]), r, WATER_Y, 30)); }
  // teren
  const step = MOBILE ? 2 : 1, CC = Math.round(CHUNK / T.cell);
  for (let cz = 0; cz < T.nz - 1; cz += CC) for (let cx = 0; cx < T.nx - 1; cx += CC) {
    job(T.x0 + (cx + CC / 2) * T.cell, T.z0 + (cz + CC / 2) * T.cell, () => terrainChunk(cx, cz, Math.min(cx + CC, T.nx - 1), Math.min(cz + CC, T.nz - 1), step));
  }
  // drogi
  for (const way of MAP.w) { const n0 = way[4][0]; job(NX[n0], NZ[n0], () => buildWay(way)); }
  for (const r of MAP.rail) { const pts = XY(r[2]); if (r[0] === 1) job(pts[0], pts[1], () => buildRail(pts, r[1])); }
  // budynki
  MAP.b.forEach((bd, bi) => job(bd[6][0] / 10, bd[6][1] / 10, () => buildBuilding(bd, bi)));
  // roslinnosc
  buildVegetation();
}

function terrainChunk(x0, z0, x1, z1, step) {
  const T = TER, g = new THREE.BufferGeometry(), p = [], n = [], uv = [], idx = [];
  const cols = Math.floor((x1 - x0) / step) + 1, rows = Math.floor((z1 - z0) / step) + 1;
  const H = (ix, iz) => T.h[clamp(iz, 0, T.nz - 1) * T.nx + clamp(ix, 0, T.nx - 1)];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const ix = Math.min(x0 + c * step, x1), iz = Math.min(z0 + r * step, z1), x = T.x0 + ix * T.cell, z = T.z0 + iz * T.cell;
    p.push(x, H(ix, iz), z);
    const nv = new THREE.Vector3(H(ix - 1, iz) - H(ix + 1, iz), 2 * T.cell, H(ix, iz - 1) - H(ix, iz + 1)).normalize();
    n.push(nv.x, nv.y, nv.z); uv.push(x / 8, z / 8);
  }
  for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols - 1; c++) { const a = r * cols + c; idx.push(a, a + cols, a + 1, a + 1, a + cols, a + cols + 1); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeBoundingSphere();
  const m = new THREE.Mesh(g, terrMat); m.receiveShadow = true; m.matrixAutoUpdate = false; scene.add(m);
}
// teren poza mapa (rzadka siatka do horyzontu)
function outerTerrain() {
  const S = 96, ext = 3000, g = new THREE.BufferGeometry(), p = [], n = [], uv = [], idx = [];
  const xs = [], zs = [];
  for (let x = BX0 - ext; x <= BX1 + ext; x += S) xs.push(x);
  for (let z = BZ0 - ext; z <= BZ1 + ext; z += S) zs.push(z);
  zs.forEach(z => xs.forEach(x => { p.push(x, terrainY(x, z) - 0.6, z); n.push(0, 1, 0); uv.push(x / 8, z / 8); }));
  for (let r = 0; r < zs.length - 1; r++) for (let c = 0; c < xs.length - 1; c++) {
    if (xs[c] >= BX0 && xs[c + 1] <= BX1 && zs[r] >= BZ0 && zs[r + 1] <= BZ1) continue;
    const a = r * xs.length + c; idx.push(a, a + xs.length, a + 1, a + 1, a + xs.length, a + xs.length + 1);
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeBoundingSphere();
  const m = new THREE.Mesh(g, terrMat); m.receiveShadow = true; scene.add(m);
}

function buildWay([cls, wdm, ow, bridge, idx]) {
  const w = wdm / 10, raw = new Float32Array(idx.length * 2), ys = [];
  idx.forEach((n, i) => { raw[i * 2] = NX[n]; raw[i * 2 + 1] = NZ[n]; ys.push(NY[n]); });
  let [pts, Y] = densify(raw, ys, bridge ? 4 : 6);
  if (!bridge) Y = Y.map((y, i) => terrainY(pts[i * 2], pts[i * 2 + 1]));
  const x = raw[0], z = raw[1];
  let edges;
  if (cls <= 3) {
    edges = ribbon(bucket(M.walk, x, z), pts, Y, w + 6, 0.06, 4, !bridge);
    ribbon(bucket(cls <= 2 ? (ow ? M.road1 : M.road2) : M.asph, x, z), pts, Y, w, 0.1, 8, !bridge);
  } else if (cls === 4) edges = ribbon(bucket(M.asph, x, z), pts, Y, w, 0.09, 8, !bridge);
  else if (cls === 7) edges = ribbon(bucket(M.bike, x, z), pts, Y, w, 0.08, 4, !bridge);
  else edges = ribbon(bucket(M.foot, x, z), pts, Y, w, 0.07, 4, !bridge);
  if (bridge && edges) bridgeDeck(pts, Y, edges, cls);
}
function bridgeDeck(pts, Y, [L, R], cls) {
  const b = bucket(M.concrete, pts[0], pts[1]), n = pts.length / 2;
  const outL = [], outR = [];
  for (let i = 0; i < n; i++) { outL.push([L[i][0] - R[i][0], L[i][2] - R[i][2]]); outR.push([R[i][0] - L[i][0], R[i][2] - L[i][2]]); }
  edgeWall(b, L, -1.4, 1.0, outL); edgeWall(b, R, -1.4, 1.0, outR);
  // spod pomostu
  for (let i = 0; i < n - 1; i++) quad(b, [L[i][0], L[i][1] - 1.4, L[i][2]], [R[i][0], R[i][1] - 1.4, R[i][2]], [R[i + 1][0], R[i + 1][1] - 1.4, R[i + 1][2]], [L[i + 1][0], L[i + 1][1] - 1.4, L[i + 1][2]], 0, -1, 0, [0, 0, 1, 0, 1, 1, 0, 1]);
  // filary
  let acc = 20;
  for (let i = 1; i < n; i++) {
    const ax = pts[i * 2 - 2], az = pts[i * 2 - 1], bx = pts[i * 2], bz = pts[i * 2 + 1], len = Math.hypot(bx - ax, bz - az);
    acc += len;
    if (acc < 42) continue; acc = 0;
    const ground = terrainY(bx, bz), top = Y[i] - 1.4;
    if (top - ground < 3) continue;
    const wdt = Math.hypot(L[i][0] - R[i][0], L[i][2] - R[i][2]);
    box(bucket(M.concrete, pts[0], pts[1]), bx, bz, Math.max(2, wdt * 0.7), 2.2, ground - 2, top, Math.atan2(bz - az, bx - ax) + Math.PI / 2);
  }
}
function buildRail(pts, bridge) {
  const Y = []; for (let i = 0; i < pts.length; i += 2) Y.push(surfaceY(pts[i], pts[i + 1]));
  const [P, YY] = densify(pts, Y, 6);
  const Y2 = YY.map((y, i) => bridge ? surfaceY(P[i * 2], P[i * 2 + 1]) : terrainY(P[i * 2], P[i * 2 + 1]));
  ribbon(bucket(M.tram, pts[0], pts[1]), P, Y2, 2.6, 0.13, 3, !bridge);
}

// pudelko z kolorem wierzcholkow (sciany + gora)
function boxC(b, x, z, w, d, y0, y1, rot, col) {
  const c = Math.cos(rot), s = Math.sin(rot), P = (dx, dz, y) => [x + dx * c - dz * s, y, z + dx * s + dz * c], hw = w / 2, hd = d / 2;
  const cs = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
  for (let i = 0; i < 4; i++) {
    const [ax, az] = cs[i], [bx, bz] = cs[(i + 1) % 4], mx = (ax + bx) / 2, mz = (az + bz) / 2, l = Math.hypot(mx, mz) || 1, len = Math.hypot(bx - ax, bz - az);
    quad(b, P(ax, az, y0), P(bx, bz, y0), P(bx, bz, y1), P(ax, az, y1), (mx * c - mz * s) / l, 0, (mx * s + mz * c) / l, [0, 0, len / 3, 0, len / 3, (y1 - y0) / 3, 0, (y1 - y0) / 3], col);
  }
  quad(b, P(-hw, -hd, y1), P(hw, -hd, y1), P(hw, hd, y1), P(-hw, hd, y1), 0, 1, 0, [0, 0, w / 3, 0, w / 3, d / 3, 0, d / 3], col);
}
function polyArea(r) { let a = 0; const m = r.length / 2; for (let i = 0; i < m; i++) { const j = (i + 1) % m; a += r[i * 2] * r[j * 2 + 1] - r[j * 2] * r[i * 2 + 1]; } return a / 2; }
function inRing(r, x, z) { let c = false; const n = r.length / 2; for (let i = 0, j = n - 1; i < n; j = i++) { const xi = r[i * 2], zi = r[i * 2 + 1], xj = r[j * 2], zj = r[j * 2 + 1]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; }
// dach: dwuspadowy dla malych domow, attyka + kominy + wentylatory + szyby wind na plaskich, balkony na blokach
function buildRoofDetails(bi, kind, rings, r0, gmin, h, top, mh, levels, col, cx, cz) {
  const m = r0.length / 2, area = Math.abs(polyArea(r0)), rnd = k => hashI(bi * 7 + k);
  // --- dach dwuspadowy (prostokatny maly budynek) ---
  if (rings.length === 1 && m === 4 && area < 450 && h < 15 && kind !== 2 && kind !== 3) {
    const P = i => [r0[(i % 4) * 2], r0[(i % 4) * 2 + 1]];
    const L = i => { const a = P(i), b = P(i + 1); return Math.hypot(b[0] - a[0], b[1] - a[1]); };
    const o = L(0) + L(2) >= L(1) + L(3) ? 0 : 1;                       // kalenica wzdluz dluzszych bokow
    const A = P(o), B = P(o + 1), C = P(o + 2), D = P(o + 3);
    const short = (L(o + 1) + L(o + 3)) / 2, rh = Math.min(4.5, short * 0.45);
    const m1 = [(A[0] + D[0]) / 2, (A[1] + D[1]) / 2], m2 = [(B[0] + C[0]) / 2, (B[1] + C[1]) / 2], ov = 0.4;
    const rcol = new THREE.Color(rnd(1) < 0.6 ? 0xb85a3a : rnd(2) < 0.5 ? 0x5a5a5e : 0x7a4a3a).offsetHSL(0, 0, (rnd(3) - 0.5) * 0.1);
    const t = bucket(M.tiles, cx, cz), lenR = Math.hypot(m2[0] - m1[0], m2[1] - m1[1]);
    for (const [p, q] of [[A, B], [C, D]]) {
      const mm = p === A ? [m1, m2] : [m2, m1], sl = Math.hypot(short / 2, rh);
      const ox = (p[0] - mm[0][0]) / (short / 2) * ov, oz = (p[1] - mm[0][1]) / (short / 2) * ov;
      const nx = (p[0] - mm[0][0]), nz = (p[1] - mm[0][1]), nl = Math.hypot(nx, nz) || 1;
      quad(t, [p[0] + ox, top - ov * rh / (short / 2), p[1] + oz], [q[0] + ox, top - ov * rh / (short / 2), q[1] + oz], [mm[1][0], top + rh, mm[1][1]], [mm[0][0], top + rh, mm[0][1]], nx / nl * 0.6, 0.8, nz / nl * 0.6, [0, 0, lenR / 2.5, 0, lenR / 2.5, sl / 2.5, 0, sl / 2.5], rcol);
    }
    // szczyty (trojkaty) w kolorze sciany
    const w = bucket(M.cornice, cx, cz);
    for (const [p, q, mm] of [[D, A, m1], [B, C, m2]]) { const ex = q[0] - p[0], ez = q[1] - p[1], el = Math.hypot(ex, ez) || 1; let fx = ez / el, fz = -ex / el; if (inRing(r0, mm[0] + fx, mm[1] + fz)) { fx = -fx; fz = -fz; }
      quad(w, [p[0], top, p[1]], [q[0], top, q[1]], [mm[0], top + rh, mm[1]], [mm[0], top + rh, mm[1]], fx, 0, fz, [0, 0, 1, 0, 1, 1, 0, 1], col); }
    if (rnd(4) < 0.7) { const f = 0.3 + rnd(5) * 0.4; boxC(bucket(M.cornice, cx, cz), m1[0] + (m2[0] - m1[0]) * f + (A[0] - m1[0]) * 0.25, m1[1] + (m2[1] - m1[1]) * f + (A[1] - m1[1]) * 0.25, 0.6, 0.6, top, top + rh + 0.9, 0, new THREE.Color(0x8a5040)); }
    return true;
  }
  if (h < 5) return false;
  // --- attyka wokol plaskiego dachu ---
  const ph = kind === 2 ? 1.1 : 0.8, pc = col.clone().multiplyScalar(0.97), wb = bucket(M.cornice, cx, cz);
  {
    let ar = 0; for (let i = 0; i < m; i++) { const j = (i + 1) % m; ar += r0[i * 2] * r0[j * 2 + 1] - r0[j * 2] * r0[i * 2 + 1]; } const sg = ar > 0 ? 1 : -1;
    for (let i = 0; i < m; i++) { const j = (i + 1) % m, ax = r0[i * 2], az = r0[i * 2 + 1], bx = r0[j * 2], bz = r0[j * 2 + 1], len = Math.hypot(bx - ax, bz - az); if (len < 0.1) continue;
      const fx = (bz - az) / len * sg, fz = -(bx - ax) / len * sg, t = 0.25;
      quad(wb, [ax, top, az], [bx, top, bz], [bx, top + ph, bz], [ax, top + ph, az], fx, 0, fz, [0, 0, len / 3, 0, len / 3, ph / 3, 0, ph / 3], pc);
      quad(wb, [ax - fx * t, top, az - fz * t], [bx - fx * t, top, bz - fz * t], [bx - fx * t, top + ph, bz - fz * t], [ax - fx * t, top + ph, az - fz * t], -fx, 0, -fz, [0, 0, len / 3, 0, len / 3, ph / 3, 0, ph / 3], pc.clone().multiplyScalar(0.85));
      quad(wb, [ax, top + ph, az], [bx, top + ph, bz], [bx - fx * t, top + ph, bz - fz * t], [ax - fx * t, top + ph, az - fz * t], 0, 1, 0, [0, 0, 1, 0, 1, 1, 0, 1], pc.clone().multiplyScalar(1.05)); }
  }
  // --- urzadzenia na dachu ---
  if (area > 120) {
    let sx = 0, sz = 0; for (let i = 0; i < m; i++) { sx += r0[i * 2]; sz += r0[i * 2 + 1]; } sx /= m; sz /= m;
    const grey = new THREE.Color(0xb0b0ac), dark = new THREE.Color(0x6a6a68), rot = Math.atan2(r0[3] - r0[1], r0[2] - r0[0]);
    const n = Math.min(6, 1 + Math.floor(area / 400));
    for (let k = 0; k < n; k++) {
      const px = sx + (rnd(10 + k) - 0.5) * Math.sqrt(area) * 0.5, pz = sz + (rnd(20 + k) - 0.5) * Math.sqrt(area) * 0.5;
      if (!inRing(r0, px, pz) || !inRing(r0, px + 2, pz) || !inRing(r0, px - 2, pz) || !inRing(r0, px, pz + 2) || !inRing(r0, px, pz - 2)) continue;
      const kk = rnd(30 + k);
      if (kind === 3 && k === 0) boxC(wb, px, pz, 4, 3, top, top + 3.2, rot, col.clone().multiplyScalar(0.9));          // maszynownia windy
      else if (kk < 0.45) boxC(wb, px, pz, 1.4, 1, top, top + 1.1, rot + kk, grey);                                       // klimatyzator
      else if (kk < 0.75 && (kind === 1 || kind === 5 || kind === 0)) boxC(bucket(M.brick, cx, cz), px, pz, 0.8, 0.6, top, top + 1.6, rot, null); // komin
      else boxC(wb, px, pz, 0.7, 0.7, top, top + 0.9, rot, dark);                                                         // wywietrznik
    }
  }
  // --- balkony na blokach ---
  const lv = levels > 0 ? levels : Math.round((h - mh) / 2.9);
  if (kind === 3 && lv > 3) {
    const fh = (h - mh) / lv, slab = new THREE.Color(0xcfcbc2), rail = col.clone().multiplyScalar(0.92);
    let ar = 0; for (let i = 0; i < m; i++) { const j = (i + 1) % m; ar += r0[i * 2] * r0[j * 2 + 1] - r0[j * 2] * r0[i * 2 + 1]; } const sg = ar > 0 ? 1 : -1;
    for (let i = 0; i < m; i++) {
      const j = (i + 1) % m, ax = r0[i * 2], az = r0[i * 2 + 1], bx = r0[j * 2], bz = r0[j * 2 + 1], len = Math.hypot(bx - ax, bz - az);
      if (len < 12 || rnd(40 + i) < 0.2) continue;
      const ux = (bx - ax) / len, uz = (bz - az) / len, fx = uz * sg, fz = -ux * sg, rot = Math.atan2(uz, ux), cnt = Math.max(1, Math.min(10, Math.floor((len - 4) / 6.4)));
      const off = (len - (cnt - 1) * 6.4) / 2;
      for (let f = 1; f < lv; f++) { const y = gmin + mh + f * fh;
        for (let k = 0; k < cnt; k++) { const d = off + k * 6.4, px = ax + ux * d + fx * 0.6, pz = az + uz * d + fz * 0.6;
          boxC(wb, px, pz, 3.0, 1.2, y - 0.15, y, rot, slab);
          boxC(wb, px + fx * 0.56, pz + fz * 0.56, 3.0, 0.08, y, y + 1.0, rot, rail); } }
    }
  }
  return false;
}
function buildBuilding(bd, bi) {
  const h = bd[0] / 10, mh = bd[1] / 10, kind = bd[2], hex = bd[3], levels = bd[4], roofHex = bd[5];
  const rings = bd.slice(6).map(XY);
  let gmin = Infinity; const r0 = rings[0];
  for (let i = 0; i < r0.length; i += 2) gmin = Math.min(gmin, terrainY(r0[i], r0[i + 1]));
  const col = new THREE.Color();
  if (hex) col.set(hex).lerp(new THREE.Color(1, 1, 1), 0.25); else col.setHex(pick(KCOL[kind]));
  let mat = pick(FMATS[kind]);
  { const r00 = XY(bd[6]), sk = stareKind(r00[0], r00[1]); if (sk === 1 && kind !== 2 && kind !== 3) { mat = pick(FMATS[1]); col.setHex(STARE_COLS[Math.floor(hashI(bi * 3) * STARE_COLS.length)]); } else if (sk === 2) { mat = FMATS[1][0]; col.setHex(0xd8603e); } else if (sk === 3) { mat = FMATS[5][0]; col.setHex(0xd07050); } }
  const F = mat.userData.fac;
  const cx = r0[0], cz = r0[1], wall = bucket(mat, cx, cz);
  const shop = hasShop(bi);
  const facadeBase = gmin + (shop ? 4.5 : mh), wallBottom = mh > 0.5 ? gmin + mh : (shop ? gmin + 4.5 : gmin - 2), top = gmin + h;
  // dopasowanie pieter do prawdziwej liczby kondygnacji
  let th = F.th;
  if (levels > 0 && kind !== 2) th = (h - mh) / levels * F.rows;
  for (const r of rings) {
    const m = r.length / 2;
    let ar = 0; for (let i = 0; i < m; i++) { const j = (i + 1) % m; ar += r[i * 2] * r[j * 2 + 1] - r[j * 2] * r[i * 2 + 1]; }
    const s = ar > 0 ? 1 : -1, outer = r === rings[0];
    let u = 0;
    for (let i = 0; i < m; i++) {
      const j = (i + 1) % m, ax = r[i * 2], az = r[i * 2 + 1], bx = r[j * 2], bz = r[j * 2 + 1];
      const len = Math.hypot(bx - ax, bz - az); if (len < 0.05) continue;
      let fx = (bz - az) / len * s, fz = -(bx - ax) / len * s; if (!outer) { fx = -fx; fz = -fz; }
      const u0 = u / F.tw, u1 = (u + len) / F.tw;
      const v0 = (wallBottom - facadeBase) / th, v1 = (top - facadeBase) / th;
      quad(wall, [ax, wallBottom, az], [bx, wallBottom, bz], [bx, top, bz], [ax, top, az], fx, 0, fz, [u0, v0, u1, v0, u1, v1, u0, v1], col);
      if (shop) {
        const mir = (bx - ax) * fz - (bz - az) * fx < 0, su0 = (mir ? u + len : u) / SHOP.tw, su1 = (mir ? u : u + len) / SHOP.tw;   // napisy zawsze czytelne z ulicy
        quad(bucket(M.shop, cx, cz), [ax, gmin - 2, az], [bx, gmin - 2, bz], [bx, gmin + 4.5, bz], [ax, gmin + 4.5, az], fx, 0, fz, [su0, -2 / 6.5, su1, -2 / 6.5, su1, 1, su0, 1]);
        if (outer && len > 5 && len < 70) {                      // markiza nad witrynami
          const ac = new THREE.Color(pick([0xc81e1e, 0x1e6a3a, 0x1a3a8a, 0x8a5a2a, 0x333333, 0xd87a10])), e = 0.8, o = 1.3, y0 = gmin + 3.75, y1 = gmin + 3.05;
          const ux = (bx - ax) / len, uz = (bz - az) / len, a2x = ax + ux * e, a2z = az + uz * e, b2x = bx - ux * e, b2z = bz - uz * e, ul = (len - 2 * e) / 4;
          quad(bucket(M.awning, cx, cz), [a2x + fx * o, y1, a2z + fz * o], [b2x + fx * o, y1, b2z + fz * o], [b2x + fx * 0.05, y0, b2z + fz * 0.05], [a2x + fx * 0.05, y0, a2z + fz * 0.05], fx * 0.47, 0.88, fz * 0.47, [0, 0, ul, 0, ul, 1, 0, 1], ac);
          quad(bucket(M.awning, cx, cz), [a2x + fx * o, y1 - 0.3, a2z + fz * o], [b2x + fx * o, y1 - 0.3, b2z + fz * o], [b2x + fx * o, y1, b2z + fz * o], [a2x + fx * o, y1, a2z + fz * o], fx, 0, fz, [0, 0.8, ul, 0.8, ul, 1, 0, 1], ac);
        }
      }
      if (outer && kind !== 2 && kind !== 3 && h > 6) {           // gzyms pod dachem i pas nad parterem
        const cc = col.clone().multiplyScalar(1.06), o = 0.32;
        quad(bucket(M.cornice, cx, cz), [ax + fx * o, top - 0.55, az + fz * o], [bx + fx * o, top - 0.55, bz + fz * o], [bx + fx * o, top, bz + fz * o], [ax + fx * o, top, az + fz * o], fx, 0, fz, [0, 0, 1, 0, 1, 1, 0, 1], cc);
        quad(bucket(M.cornice, cx, cz), [ax, top - 0.55, az], [bx, top - 0.55, bz], [bx + fx * o, top - 0.55, bz + fz * o], [ax + fx * o, top - 0.55, az + fz * o], 0, -1, 0, [0, 0, 1, 0, 1, 1, 0, 1], cc.clone().multiplyScalar(0.7));
        quad(bucket(M.cornice, cx, cz), [ax + fx * o, top, az + fz * o], [bx + fx * o, top, bz + fz * o], [bx, top, bz], [ax, top, az], 0, 1, 0, [0, 0, 1, 0, 1, 1, 0, 1], cc);
        if (kind === 1 || kind === 4) { const yb = (shop ? gmin + 4.5 : facadeBase + th / F.rows) ; const ob = 0.15;
          quad(bucket(M.cornice, cx, cz), [ax + fx * ob, yb - 0.3, az + fz * ob], [bx + fx * ob, yb - 0.3, bz + fz * ob], [bx + fx * ob, yb, bz + fz * ob], [ax + fx * ob, yb, az + fz * ob], fx, 0, fz, [0, 0, 1, 0, 1, 1, 0, 1], cc);
          quad(bucket(M.cornice, cx, cz), [ax + fx * ob, yb, az + fz * ob], [bx + fx * ob, yb, bz + fz * ob], [bx, yb, bz], [ax, yb, az], 0, 1, 0, [0, 0, 1, 0, 1, 1, 0, 1], cc); }
      }
      u += len;
    }
  }
  const rc = new THREE.Color(roofHex || 0x8a8580); if (!roofHex) rc.offsetHSL(0, 0, rand(-0.08, 0.06));
  if (!buildRoofDetails(bi, kind, rings, r0, gmin, h, top, mh, levels, col, cx, cz)) fillPoly(bucket(M.roof, cx, cz), rings, top, 10, rc);
  if (mh > 1.5) fillPoly(bucket(M.roof, cx, cz), rings, gmin + mh, 10, rc, true);
}

// ---- drzewa i krzaki ----
function crownGeo() {
  const g = new THREE.BufferGeometry(), p = [], nrm = [], uv = [], idx = [];
  const C = new THREE.Vector3(0, 0.45, 0);
  const planes = [[0, 0], [Math.PI / 3, 0], [2 * Math.PI / 3, 0], [Math.PI / 6, 0.5], [Math.PI / 2 + Math.PI / 6, -0.5]];
  for (const [ry, tilt] of planes) {
    const base = p.length / 3;
    for (const [x, y] of [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]]) {
      const v = new THREE.Vector3(x, y - 0.5, 0).applyAxisAngle(new THREE.Vector3(1, 0, 0), tilt * 0.6).add(new THREE.Vector3(0, 0.5, 0)).applyAxisAngle(new THREE.Vector3(0, 1, 0), ry);
      p.push(v.x, v.y, v.z);
      const n = v.clone().sub(C).normalize().lerp(new THREE.Vector3(0, 1, 0), 0.3).normalize();
      nrm.push(n.x, n.y, n.z); uv.push(x + 0.5, y);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function pairs(arr, scale = 1) { const o = []; for (let i = 0; i < arr.length; i += 2) o.push([arr[i] * scale, arr[i + 1] * scale]); return o; }
const VCH = 800;   // kawalki roslinnosci (zeby kamera odrzucala niewidoczne)
const vegChunks = [];
// ================= rosliny (23) i detale ulic jako osobne modele: models/rosliny, models/detale =================
const PROPM = { rosliny: {}, detale: {} };
let PROPS_LOAD = null, PROP_K = { low: 0.6, med: 1, high: 1.4 }[GFXL] || 1;
async function loadPropModels() {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, envMapIntensity: 0.4 });
  const metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.4, envMapIntensity: 0.6 });
  await Promise.all(Object.keys(PROPM).map(async folder => {
    let list = []; try { list = await (await fetch(`models/${folder}/lista.json`)).json(); } catch (e) { console.warn('brak listy', folder); return; }
    await Promise.all(list.map(async it => { try { const g = await new Promise((ok, err) => loader.load(it.plik, ok, undefined, err)); let geo = null; g.scene.traverse(o => { if (o.isMesh && !geo) geo = o.geometry; });
      if (geo) PROPM[folder][it.id] = { geo, mat: folder === 'detale' && /barierka|slupek|stojak|znak|hydrant|latarnia|skrzynka/.test(it.id) ? metal : mat, opis: it.opis }; } catch (e) { console.warn('brak modelu', it.id); } }));
  }));
}
// rozstawia instancje: lista [model, x, y, z, rotY, skala, (skalaZ)] -> InstancedMesh na kawalek mapy
function placeProps(list, folder, near, shadow = true) {
  const groups = new Map();
  for (const it of list) { if (!PROPM[folder][it[0]]) continue; const k = it[0] + '|' + Math.floor(it[1] / VCH) + '|' + Math.floor(it[3] / VCH); let g = groups.get(k); if (!g) groups.set(k, g = []); g.push(it); }
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  for (const g of groups.values()) job(g[0][1], g[0][3], () => {
    const P = PROPM[folder][g[0][0]], im = new THREE.InstancedMesh(P.geo, P.mat, g.length);
    g.forEach(([, x, y, z, r, k, kz], i) => { q.setFromAxisAngle(up, r); m.compose(v.set(x, y, z), q, s.set(k, k, kz || k)); im.setMatrixAt(i, m); });
    im.castShadow = shadow; im.receiveShadow = true; im.computeBoundingSphere(); im.userData.near = near; im.userData.prop = g[0][0]; scene.add(im);
  });
}
const pickW = W => { let r = Math.random() * W.reduce((a, w) => a + w[1], 0); for (const w of W) if ((r -= w[1]) <= 0) return w[0]; return W[0][0]; };
function buildProps() {
  const R = PROPM.rosliny, D_ = PROPM.detale; if (!Object.keys(R).length && !Object.keys(D_).length) return;
  const ok = (x, z) => !inKomis(x, z, 2);
  // --- rosliny w parkach i na zieleni ---
  const plants = [], mob = MOBILE ? 0.4 : 1;
  const TREES = [['dab', 3], ['klon', 3], ['lipa', 3], ['kasztanowiec', 2], ['brzoza', 2], ['sosna', 1.5], ['swierk', 1.5], ['topola', 1], ['wierzba_placzaca', 0.7], ['jarzab', 1], ['wisnia', 1]];
  const LOWP = [['krzew_okragly', 3], ['zywoplot', 2], ['bez', 1.5], ['jalowiec', 1.5], ['tulipany', 1.2], ['roze', 1.5], ['sloneczniki', 0.6], ['trawa_ozdobna', 2], ['paproc', 1.5], ['trzcina', 0.5], ['bratki', 0.8], ['donica_kwiaty', 0.4]];
  for (const [x, z] of shuffle(pairs(MAP.t)).slice(0, 3200 * mob)) if (ok(x, z)) plants.push([pickW(TREES), x, terrainY(x, z) - 0.1, z, rand(0, 6.28), rand(0.8, 1.25)]);
  for (const [x, z] of shuffle(pairs(MAP.k)).slice(0, 6000 * mob)) if (ok(x, z)) { const id = pickW(LOWP); plants.push([id, x + rand(-1, 1), terrainY(x, z) - 0.02, z + rand(-1, 1), rand(0, 6.28), rand(0.85, 1.2)]); }
  // lipy, klony i donice przy ulicach
  for (const [x, z] of shuffle(pairs(MAP.st)).slice(0, 1500 * mob)) if (ok(x, z)) plants.push([pick(['lipa', 'klon', 'lipa', 'kasztanowiec']), x, terrainY(x, z) - 0.1, z, rand(0, 6.28), rand(0.75, 1.0)]);
  // --- detale ulic ---
  const det = [], curbs = [];
  const STREET = [['kosz', 3], ['slupek', 3], ['hydrant', 1], ['studzienka', 0], ['stojak_rowerowy', 0.6], ['skrzynka_pocztowa', 0.3], ['slup_ogloszeniowy', 0.4], ['automat_biletowy', 0.25], ['kontener_pck', 0.35], ['donica_beton', 1], ['donica_kwiaty', 0.8], ['znak_przejscie', 0.5], ['znak_stop', 0.25]];
  for (const [cls, wdm, ow, bridge, idx] of MAP.w) {
    const hw = wdm / 20;
    if (cls <= 3 && !bridge) {
      let acc = rand(5, 30), accB = rand(40, 160), accS = rand(10, 40);
      for (let i = 0; i < idx.length - 1; i++) {
        const a = idx[i], b = idx[i + 1], L = Math.hypot(NX[b] - NX[a], NZ[b] - NZ[a]); if (L < 0.5) continue;
        const dx = (NX[b] - NX[a]) / L, dz = (NZ[b] - NZ[a]) / L, ang = Math.atan2(dx, dz);
        // kraweznik po obu stronach, kawalki max 6 m
        const nP = Math.ceil(L / 6), pl = L / nP;
        for (let k = 0; k < nP; k++) for (const sd of [-1, 1]) { const t = (k + 0.5) * pl, x = NX[a] + dx * t - dz * sd * (hw + 0.05), z = NZ[a] + dz * t + dx * sd * (hw + 0.05); if (ok(x, z)) curbs.push(['kraweznik', x, terrainY(x, z), z, ang + (sd > 0 ? Math.PI : 0), 1, pl * 1.01]); }
        // sprzet na chodniku
        while (acc < L) { const sd = Math.random() < 0.5 ? -1 : 1, id = pickW(STREET), off = id === 'slupek' ? hw + 0.45 : hw + 2.3 + rand(-0.2, 0.3);
          const x = NX[a] + dx * acc - dz * sd * off, z = NZ[a] + dz * acc + dx * sd * off;
          if (ok(x, z)) { if (id === 'slupek') for (let j = 0; j < 4; j++) det.push(['slupek', x + dx * j * 1.4, terrainY(x, z) + 0.05, z + dz * j * 1.4, 0, 1]); else det.push([id, x, terrainY(x, z) + 0.05, z, ang + (sd > 0 ? Math.PI / 2 : -Math.PI / 2), 1]); }
          acc += rand(22, 45) * (cls <= 1 ? 0.8 : 1.2); }
        acc -= L;
        // studzienki na jezdni
        while (accS < L) { const x = NX[a] + dx * accS - dz * hw * 0.5, z = NZ[a] + dz * accS + dx * hw * 0.5; det.push(['studzienka', x, terrainY(x, z) + 0.115, z, rand(0, 6.28), 1]); accS += rand(35, 70); }
        accS -= L;
        // barierki przy duzych ulicach (ciagi po 5 przesel) i barierki U
        if (cls <= 2) { while (accB < L) { const sd = Math.random() < 0.5 ? -1 : 1, n = Math.min(5, Math.floor((L - accB) / 2));
            for (let j = 0; j < n; j++) { const t = accB + j * 2 + 1, x = NX[a] + dx * t - dz * sd * (hw + 0.35), z = NZ[a] + dz * t + dx * sd * (hw + 0.35); if (ok(x, z)) det.push(['barierka', x, terrainY(x, z) + 0.05, z, ang + Math.PI / 2, 1]); }
            if (n < 1) { const x = NX[a] + dx * accB - dz * sd * (hw + 0.35), z = NZ[a] + dz * accB + dx * sd * (hw + 0.35); if (ok(x, z)) det.push(['barierka_ub', x, terrainY(x, z) + 0.05, z, ang + Math.PI / 2, 1]); }
            accB += rand(90, 220); } accB -= L; }
      }
    } else if (cls >= 5 && cls !== 7 && !bridge) {
      // alejki w parkach: lawki, latarnie parkowe, kosze
      let acc = rand(10, 30);
      for (let i = 0; i < idx.length - 1; i++) {
        const a = idx[i], b = idx[i + 1], L = Math.hypot(NX[b] - NX[a], NZ[b] - NZ[a]); if (L < 0.5) continue;
        const dx = (NX[b] - NX[a]) / L, dz = (NZ[b] - NZ[a]) / L, ang = Math.atan2(dx, dz);
        while (acc < L) { const sd = Math.random() < 0.5 ? -1 : 1, id = pickW([['lawka_parkowa', 3], ['latarnia_parkowa', 3], ['kosz', 1.5]]), off = hw + (id === 'lawka_parkowa' ? 0.7 : 0.5);
          const x = NX[a] + dx * acc - dz * sd * off, z = NZ[a] + dz * acc + dx * sd * off;
          if (ok(x, z)) det.push([id, x, terrainY(x, z), z, ang + (sd > 0 ? -Math.PI / 2 : Math.PI / 2), 1]);
          acc += rand(25, 55); }
        acc -= L;
      }
    }
  }
  // pacholki: male "roboty drogowe" tu i owdzie
  for (let i = 0; i < 40 * mob; i++) { const w = pick(MAP.w); if (w[0] > 3) continue; const n = pick(w[4]), x = NX[n] + rand(-2, 2), z = NZ[n] + rand(-2, 2); for (let j = 0; j < 5; j++) det.push(['pacholek', x + j * 1.2, terrainY(x, z) + 0.1, z + j * 0.3, rand(0, 6.28), 1]); }
  placeProps(plants, 'rosliny', 420);
  placeProps(det.filter(d => R[d[0]] && d[0].startsWith('donica_kwiaty')).map(d => d), 'rosliny', 220);
  placeProps(det, 'detale', 240);
  placeProps(curbs, 'detale', 200, false);
  window.PROPS_STAT = { rosliny: plants.length, detale: det.length, krawezniki: curbs.length };
}

function buildVegetation() {
  const street = shuffle(pairs(MAP.st).filter(p => !inKomis(p[0], p[1]))).slice(0, MOBILE ? 3500 : 16000);
  const other = shuffle(pairs(MAP.t).filter(p => !inKomis(p[0], p[1]))).slice(0, MOBILE ? 3500 : 26000);
  const bushes = shuffle(pairs(MAP.k).filter(p => !inKomis(p[0], p[1]))).slice(0, MOBILE ? 6000 : 45000);
  const cg = crownGeo();
  const trunkGeo = new THREE.CylinderGeometry(0.5, 0.7, 1, 5, 1, true).translate(0, 0.5, 0);
  const trunkMat = std({ color: 0x4a3626, roughness: 1 });
  const leafMats = TREE_TEX.map(t => new THREE.MeshStandardMaterial({ map: t, alphaTest: 0.5, alphaToCoverage: !MOBILE, side: THREE.DoubleSide, roughness: 0.85, envMapIntensity: 0.35 }));
  const AUT = (() => { const m = new Date().getMonth(); return m >= 8 && m <= 10; })(), WIN = (() => { const m = new Date().getMonth(); return m === 11 || m <= 1; })();
  const bushMats = BUSH_TEX.map(t => new THREE.MeshStandardMaterial({ map: t, alphaTest: 0.5, alphaToCoverage: !MOBILE, side: THREE.DoubleSide, roughness: 0.9, envMapIntensity: 0.3 }));
  const groups = new Map();
  const G = (key, x, z) => { const k = key + '|' + Math.floor(x / VCH) + '|' + Math.floor(z / VCH); let g = groups.get(k); if (!g) groups.set(k, g = { key, list: [] }); return g; };
  for (const [x, z] of street) G('t' + (Math.random() < 0.15 ? 2 : Math.random() < 0.5 ? 0 : 1), x, z).list.push([x, z, rand(0.7, 1.05)]);
  for (const [x, z] of other) G('t' + (Math.random() < 0.22 ? 2 : Math.random() < 0.5 ? 0 : 1), x, z).list.push([x, z, rand(0.75, 1.35)]);
  for (const [x, z] of bushes) G('b' + (Math.random() < 0.5 ? 0 : 1), x, z).list.push([x, z, rand(0.7, 1.4)]);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3(), col = new THREE.Color(), up = new THREE.Vector3(0, 1, 0);
  for (const g of groups.values()) {
    const [x0, z0] = g.list[0];
    job(x0, z0, () => {
      const isTree = g.key[0] === 't', vi = +g.key[1];
      const im = new THREE.InstancedMesh(cg, isTree ? leafMats[vi] : bushMats[vi], g.list.length);
      const tr = isTree ? new THREE.InstancedMesh(trunkGeo, trunkMat, g.list.length) : null;
      g.list.forEach(([x, z, k], i) => {
        const y = terrainY(x, z);
        q.setFromAxisAngle(up, rand(0, 6.28));
        if (isTree) {
          const hgt = 9 * k * rand(0.9, 1.15);
          m.compose(v.set(x, y + hgt * 0.22, z), q, s.set(hgt * 0.85, hgt * 0.85, hgt * 0.85)); im.setMatrixAt(i, m);
          m.compose(v.set(x, y - 0.3, z), q, s.set(0.35 * k, hgt * 0.4, 0.35 * k)); tr.setMatrixAt(i, m);
        } else {
          m.compose(v.set(x, y - 0.15, z), q, s.set(1.7 * k, 1.25 * k, 1.7 * k)); im.setMatrixAt(i, m);
        }
        if (isTree && AUT) col.setRGB(rand(1.5, 2.3), rand(0.85, 1.2), rand(0.25, 0.45)); else if (isTree && WIN) col.setRGB(0.75, 0.72, 0.66); else col.setHSL(0, 0, rand(0.8, 1.1)); im.setColorAt(i, col);
      });
      im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere(); scene.add(im);
      if (tr) { tr.castShadow = true; tr.computeBoundingSphere(); scene.add(tr); }
    });
  }
}

async function buildCity(sx, sz) {
  await loadData();
  setLoad('Przygotowanie terenu...'); await frame();
  prepareWorld();
  outerTerrain();
  buildMinimap();
  // najblizsza okolica przed startem, reszta w trakcie gry
  let t0 = performance.now(), total = jobs.length, n;
  while ((n = nextJob(sx, sz)) && n[1] < (MOBILE ? 600 : 900)) {
    runJob(n[0]);
    if (performance.now() - t0 > 60) { setLoad(`Budowanie okolicy ${Math.round((total - jobs.length) / total * 100)}%`); await frame(); t0 = performance.now(); }
  }
}
function streamCity(budgetMs) {
  const t0 = performance.now(), p = playerPos();
  while (jobs.length && performance.now() - t0 < budgetMs) runJob(nextJob(p.x, p.z)[0]);
}

// ================= wejscie =================
const keys = {};
addEventListener('keydown', e => { keys[e.code] = true; if ((e.code === 'KeyF' || e.code === 'Enter') && !e.repeat) action(); });
addEventListener('keyup', e => { keys[e.code] = false; });
let camYaw = 0, camDragT = 0;
{
  let down = false, lx = 0;
  renderer.domElement.addEventListener('mousedown', e => { down = true; lx = e.clientX; });
  addEventListener('mouseup', () => down = false);
  addEventListener('mousemove', e => {
    if (document.pointerLockElement === renderer.domElement) { camYaw -= e.movementX * 0.0025; camPitch = clamp(camPitch - e.movementY * 0.0025, -1.3, 1.3); camDragT = 1.5; return; }
    if (!down) return; camYaw -= (e.clientX - lx) * 0.006; camPitch = clamp(camPitch - (e.clientY - (window.__ly ?? e.clientY)) * 0.004, -1.3, 1.3); window.__ly = e.clientY; lx = e.clientX; camDragT = 1.5; });
  renderer.domElement.addEventListener('click', () => { if (!MOBILE && !INTRO && !talk && renderer.domElement.requestPointerLock) try { renderer.domElement.requestPointerLock(); } catch (e) { } });
  addEventListener('mouseup', () => { window.__ly = undefined; });
}
const stick = { x: 0, y: 0, id: null };
const touchBtn = { sprint: false, brake: false };
if (MOBILE) {
  const st = $('stick'), knob = $('knob'), camTouches = {}, camTouchY = {};
  const setKnob = () => { knob.style.left = (45 + stick.x * 45) + 'px'; knob.style.top = (45 + stick.y * 45) + 'px'; };
  st.addEventListener('touchstart', e => { stick.id = e.changedTouches[0].identifier; e.preventDefault(); }, { passive: false });
  addEventListener('touchmove', e => {
    for (const t of e.changedTouches) {
      if (t.identifier === stick.id) {
        const r = st.getBoundingClientRect();
        let x = (t.clientX - r.left - r.width / 2) / (r.width / 2), y = (t.clientY - r.top - r.height / 2) / (r.height / 2);
        const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
        stick.x = x; stick.y = y; setKnob();
      } else if (camTouches[t.identifier] !== undefined) {
        camYaw -= (t.clientX - camTouches[t.identifier]) * 0.008; camTouches[t.identifier] = t.clientX; if (camTouchY[t.identifier] !== undefined) camPitch = clamp(camPitch - (t.clientY - camTouchY[t.identifier]) * 0.006, -1.3, 1.3); camTouchY[t.identifier] = t.clientY; camDragT = 1.5;
      }
    }
    e.preventDefault();
  }, { passive: false });
  const end = e => { for (const t of e.changedTouches) { if (t.identifier === stick.id) { stick.id = null; stick.x = stick.y = 0; setKnob(); } delete camTouches[t.identifier]; } };
  addEventListener('touchend', end); addEventListener('touchcancel', end);
  renderer.domElement.addEventListener('touchstart', e => { for (const t of e.changedTouches) { camTouches[t.identifier] = t.clientX; camTouchY[t.identifier] = t.clientY; } }, { passive: true });
  const hold = (id, k) => {
    const b = $(id);
    b.addEventListener('touchstart', e => { touchBtn[k] = true; b.classList.add('on'); e.preventDefault(); }, { passive: false });
    b.addEventListener('touchend', () => { touchBtn[k] = false; b.classList.remove('on'); });
  };
  hold('bSprint', 'sprint'); hold('bBrake', 'brake');
  $('bEnter').addEventListener('touchstart', e => { action(); e.preventDefault(); }, { passive: false });
}
function inputAxes() {
  let x = 0, y = 0;
  if (keys.KeyW || keys.ArrowUp) y += 1;
  if (keys.KeyS || keys.ArrowDown) y -= 1;
  if (keys.KeyA || keys.ArrowLeft) x -= 1;
  if (keys.KeyD || keys.ArrowRight) x += 1;
  x += stick.x; y -= stick.y; x += PAD.x; y += PAD.y + (player.car || BOAT ? PAD.gas - PAD.brake : 0);
  return { x: clamp(x, -1, 1), y: clamp(y, -1, 1) };
}

// ================= HUD i napisy =================
let money = 0;
try { money = parseInt(localStorage.getItem('gta7_money')) || 0; } catch (e) { }
let stars = 0, msgT = 0, seenT = 0, spawnT = 0, bustT = 0, jamT = 0;
function saveMoney() { try { localStorage.setItem('gta7_money', money); } catch (e) { } }
function showMsg(t, s = 2.5, color = '#f5c400') { const m = $('msg'); m.textContent = t; m.style.color = color; m.style.display = 'block'; msgT = s; }
function addMoney(v, why) { const m0 = money; money = Math.max(0, Math.round((money + v) * 100) / 100); saveMoney(); if (money !== m0) bankLog(money - m0, why); }
function addStars(v) { if (v > 0) say('Łysy', pick(D.UCIECZKA), 8); stars = clamp(stars + v, 0, 5); seenT = 0; }
const subQ = []; let subT = 0; const lastSaid = {};
function say(who, text, cooldown = 0) {
  const now = performance.now() / 1000;
  if (cooldown && lastSaid[who + cooldown] && now - lastSaid[who + cooldown] < cooldown) return;
  lastSaid[who + cooldown] = now;
  if (subQ.length > 3) return;
  subQ.push([who, text]);
}
function updateSubs(dt) {
  const el = $('sub');
  if (subT > 0) { subT -= dt; if (subT > 0) return; }
  if (!subQ.length) { el.style.display = 'none'; return; }
  const [who, text] = subQ.shift();
  const col = who === 'Łysy' ? '#f5c400' : who === 'Mirek' ? '#7fd4ff' : '#ff9c7a';
  el.innerHTML = '';
  const n = document.createElement('b'); n.style.color = col; n.textContent = who + ': ';
  el.append(n, document.createTextNode(text));
  el.style.display = 'block';
  subT = 1.6 + text.length * 0.055;
}

// ================= modele =================
const loader = new GLTFLoader();
const draco = new DRACOLoader(); draco.setDecoderPath('./lib/jsm/libs/draco/gltf/');
loader.setDRACOLoader(draco);
const loadGLB = url => new Promise((ok, err) => loader.load(url, ok, p => { if (p.total) setLoad(`Ładowanie ${url.split('/').pop()} ${Math.round(p.loaded / p.total * 100)}%`); }, err));
let carTemplate, conceptTemplate = null;

// ================= realistyczni ludzie (skany 3D) ze szkieletem =================
// Skany nie maja kosci, wiec szkielet i wagi skory liczymy sami przy ladowaniu.
const HUM = {};   // szablony: reggie, bonita, man, woman
const BONES = ['hips', 'spine', 'chest', 'neck', 'head', 'armR', 'elR', 'handR', 'armL', 'elL', 'handL', 'legR', 'knR', 'ftR', 'legL', 'knL', 'ftL'];
const BI = Object.fromEntries(BONES.map((n, i) => [n, i]));
function joints(H) {
  return { hip: H * 0.53, spine: H * 0.6, chest: H * 0.7, neck: H * 0.83, head: H * 0.875, sh: H * 0.79, shX: H * 0.1, el: H * 0.61, wr: H * 0.465, legX: H * 0.05, knee: H * 0.285, ankle: H * 0.055 };
}
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function bakeHuman(scene3, height, armsRig = true) {
  scene3.updateMatrixWorld(true);
  const parts = [];
  scene3.traverse(o => { if (o.isMesh) { const g = o.geometry.clone(); g.applyMatrix4(o.matrixWorld);
    let m = o.material; if (m.isMeshBasicMaterial) m = new THREE.MeshStandardMaterial({ map: m.map, roughness: 0.78, metalness: 0, envMapIntensity: 0.6 });   // skan mial KHR_materials_unlit (plaska, swiecaca twarz)
    if (!g.attributes.normal) g.computeVertexNormals();
    parts.push([g, m]); } });
  const box = new THREE.Box3(); for (const [g] of parts) { g.computeBoundingBox(); box.union(g.boundingBox); }
  const k = height / (box.max.y - box.min.y), cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2;
  const J = joints(height), armTop = J.sh + 0.05, armLow = J.hip - 0.3, pit = height * 0.715, band = pit;   // ponizej pachy reka jest oddzielona od tulowia, powyzej (rekaw, bark) plynne przejscie
  for (const [g, mat] of parts) {
    // kolory tekstury pod wierzcholkami: dlonie (skora) vs dzinsy przy udach - zeby reka nie zabierala kawalka spodni
    let px = null, PW = 0, PH = 0;
    try { const im = mat.map && mat.map.image; if (im) { PW = Math.min(512, im.width); PH = Math.min(512, im.height); const cv = document.createElement('canvas'); cv.width = PW; cv.height = PH; const cx2 = cv.getContext('2d'); cx2.drawImage(im, 0, 0, PW, PH); px = cx2.getImageData(0, 0, PW, PH).data; } } catch (e) { px = null; }
    const UV = g.attributes.uv;
    const texel = i => { if (!px || !UV) return null; const u = UV.getX(i), v = UV.getY(i); const o = ((Math.min(PH - 1, Math.max(0, (v - Math.floor(v)) * PH | 0)) * PW) + Math.min(PW - 1, Math.max(0, (u - Math.floor(u)) * PW | 0))) * 4; return [px[o], px[o + 1], px[o + 2]]; };
    const isSkin = i => { const c = texel(i); return !c || (c[0] > c[2] + 12 && (c[0] + c[1] + c[2]) / 3 > 55); };
    const isShirt = i => { const c = texel(i); return !!c && (c[0] + c[1] + c[2]) / 3 > 140 && Math.abs(c[0] - c[2]) < 35; };
    const isDenim = i => { if (!px || !UV) return false; const u = UV.getX(i), v = UV.getY(i); const o = ((Math.min(PH - 1, Math.max(0, (v - Math.floor(v)) * PH | 0)) * PW) + Math.min(PW - 1, Math.max(0, (u - Math.floor(u)) * PW | 0))) * 4; const r = px[o], gg = px[o + 1], b = px[o + 2]; return b > r + 6 && (r + gg + b) / 3 < 120; };
    g.translate(-cx, -box.min.y, -cz); g.scale(k, k, k); g.rotateY(Math.PI);    // przod na -Z
    const P = g.attributes.position, n = P.count, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), region = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const x = P.getX(i), y = P.getY(i), ax = Math.abs(x), R = x > 0;
      let a = 0, b = 0, w = 0;                        // kosc a z waga (1-w), kosc b z waga w
      if (armsRig && y > pit && y < armTop + 0.04 && ax >= J.shX - 0.08) {           // bark i rekaw: miekkie wagi, bez rozrywania koszulki
        region[i] = ax >= J.shX - 0.004 ? 1 : 0;
        a = BI.chest; b = BI[R ? 'armR' : 'armL'];
        w = sstep(J.shX - 0.08, J.shX + 0.03, ax) * sstep(armTop + 0.04, J.sh - 0.05, y);
      } else if (armsRig && ax >= J.shX - 0.004 && y < armTop && y > armLow && !(y < J.hip + 0.03 && (isDenim(i) || !isSkin(i))) && !(y < J.hip + 0.16 && isShirt(i))) {
        region[i] = 1;
        const up = BI[R ? 'armR' : 'armL'], el = BI[R ? 'elR' : 'elL'], hd = BI[R ? 'handR' : 'handL'];
        if (y > J.sh - 0.06) { a = BI.chest; b = up; w = sstep(armTop, J.sh - 0.06, y); }
        else if (y > (J.el + J.wr) / 2) { a = up; b = el; w = sstep(J.el + 0.035, J.el - 0.035, y); }
        else { a = el; b = hd; w = sstep(J.wr + 0.03, J.wr - 0.03, y); }
      } else if (y < J.hip + 0.04) {
        const lg = BI[R ? 'legR' : 'legL'], kn = BI[R ? 'knR' : 'knL'], ft = BI[R ? 'ftR' : 'ftL'];
        if (y > (J.hip + J.knee) / 2) { a = BI.hips; b = lg; w = sstep(J.hip + 0.04, J.hip - 0.1, y) * sstep(0, 0.05, ax); }
        else if (y > (J.knee + J.ankle) / 2) { a = lg; b = kn; w = sstep(J.knee + 0.04, J.knee - 0.04, y); }
        else { a = kn; b = ft; w = sstep(J.ankle + 0.04, J.ankle - 0.01, y); }
      } else if (y < J.spine) { a = BI.hips; b = BI.spine; w = sstep(J.spine - 0.05, J.spine + 0.03, y); }
      else if (y < J.chest) { a = BI.spine; b = BI.chest; w = sstep(J.chest - 0.05, J.chest + 0.03, y); }
      else if (y < J.neck) { a = BI.chest; b = BI.neck; w = sstep(J.neck - 0.04, J.neck + 0.02, y); }
      else { a = BI.neck; b = BI.head; w = sstep(J.head - 0.03, J.head + 0.03, y); }
      si[i * 4] = a; si[i * 4 + 1] = b; sw[i * 4] = 1 - w; sw[i * 4 + 1] = w;
    }
    { const cl = new Float32Array(n); for (let i = 0; i < n; i++) { const x = P.getX(i), y = P.getY(i), z = P.getZ(i), sk = isSkin(i);
        cl[i] = y > J.head + 0.055 || (y > J.head - 0.03 && z > 0.03) ? 5 : y > J.neck - 0.01 ? (sk && z < -0.02 && y < J.head - 0.005 && y > J.neck + 0.02 ? 6 : sk ? 0 : 5) : sk && (px || y > J.hip) ? 0 : y < J.ankle + 0.06 ? 3 : y < J.hip + 0.02 ? 2 : 1; }
      g.setAttribute('cls', new THREE.Float32BufferAttribute(cl, 1)); }
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    // trojkaty laczace reke z tulowiem (skan ma reke przyklejona do boku) usuwamy, poza pasem przy barku
    if (armsRig && g.index) {
      const I = g.index.array, out = [];
      for (let i = 0; i < I.length; i += 3) {
        const p = I[i], q = I[i + 1], r = I[i + 2];
        if (region[p] === region[q] && region[q] === region[r]) { out.push(p, q, r); continue; }
        if (Math.min(P.getY(p), P.getY(q), P.getY(r)) > band) out.push(p, q, r);
      }
      g.setIndex(out);
    }
    g.computeBoundingSphere();
  }
  return { parts, height, armsRig, J };
}
function makeSkeleton(J) {
  const b = {}, mk = (name, parent, x, y, z, px = 0, py = 0, pz = 0) => { const o = new THREE.Bone(); o.name = name; o.position.set(x - px, y - py, z - pz); if (parent) parent.add(o); b[name] = o; o.userData.abs = [x, y, z]; return o; };
  const A = n => b[n].userData.abs;
  mk('hips', null, 0, J.hip, 0);
  mk('spine', b.hips, 0, J.spine, 0, ...A('hips')); mk('chest', b.spine, 0, J.chest, 0, ...A('spine'));
  mk('neck', b.chest, 0, J.neck, 0, ...A('chest')); mk('head', b.neck, 0, J.head, 0, ...A('neck'));
  for (const [s, sx] of [['R', 1], ['L', -1]]) {
    mk('arm' + s, b.chest, sx * J.shX, J.sh, 0, ...A('chest'));
    mk('el' + s, b['arm' + s], sx * (J.shX + 0.03), J.el, 0, ...A('arm' + s));
    mk('hand' + s, b['el' + s], sx * (J.shX + 0.04), J.wr, 0, ...A('el' + s));
    mk('leg' + s, b.hips, sx * J.legX, J.hip - 0.02, 0, ...A('hips'));
    mk('kn' + s, b['leg' + s], sx * J.legX, J.knee, 0, ...A('leg' + s));
    mk('ft' + s, b['kn' + s], sx * J.legX, J.ankle, 0, ...A('kn' + s));
  }
  return { bones: BONES.map(n => b[n]), b };
}
// nowa postac: kind = reggie | bonita | man | woman
// siwe wlosy i broda: ciemne teksele na glowie robimy szare
function greyHair(m, y0) {
  m.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vHy;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvHy = position.y;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vHy;').replace('#include <map_fragment>', `#include <map_fragment>
      float hl = dot(sampledDiffuseColor.rgb, vec3(0.3, 0.59, 0.11));
      if (vHy > ${y0.toFixed(3)}) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.24, 0.24, 0.235) * (0.75 + hl * 8.0), smoothstep(0.035, 0.01, hl));`);
  };
  m.customProgramCacheKey = () => 'grey' + y0.toFixed(3);
}
function makeHuman(kind, tint = null, opt = {}) {
  const T = HUM[kind], H = T.height;
  const root = new THREE.Group(), model = new THREE.Group(); root.add(model);
  const sk = makeSkeleton(T.J);
  model.add(sk.b.hips); root.updateMatrixWorld(true);
  const skel = new THREE.Skeleton(sk.bones);
  for (const [g, m0] of T.parts) {
    const m = m0.clone(); if (tint !== null && !opt.look) m.color = new THREE.Color(tint); if (T.armsRig) m.side = THREE.DoubleSide; if (opt.grey) greyHair(m, H * 0.83); if (opt.look && g.attributes.cls) applyLook(m, opt.look);
    const mesh = new THREE.SkinnedMesh(g, m); mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
    model.add(mesh); mesh.bind(skel, new THREE.Matrix4());
  }
  if (opt.look) model.scale.set(opt.look.sx, opt.look.sy, opt.look.sx);
  const h = { root, model, b: sk.b, H, kind, phase: Math.random() * 6, seed: Math.random() * 6, t: Math.random() * 10, arms: T.armsRig, armDown: T.armDown || 0, static: T.static };
  h.setPose = p => applyPose(h, p);
  h.anim = (dt, name) => { h.t += dt; applyPose(h, animPose(h, name, dt)); };
  h.anim(0, 'Idle');
  return h;
}
// wyglad przechodnia: inne ubrania, wlosy, broda, kolor skory i sylwetka niz u Lysego / Bonity
const SHIRTS = [0x2a3a6a, 0x8a1a1a, 0x1a5a3a, 0x222222, 0xd8d8d0, 0x6a4a8a, 0xc8a040, 0x3a6aa8, 0x8a5a3a, 0x4a4a4a, 0xe07030, 0x2a8a8a, 0xb0b8c0, 0x5a1a3a];
const PANTS = [0x1a2440, 0x222222, 0x3a3a3a, 0x5a4a3a, 0x2a3a5a, 0x6a6a60, 0x1a1a1a, 0x4a5a3a];
const HAIRS = [0x1a1410, 0x2a1a10, 0x4a3020, 0x6a4a2a, 0x8a6a40, 0xc8a060, 0x9a3a1a, 0x101010, 0x8a8a88];
function randomLook(kind, tint = null) {
  const male = kind === 'man' || kind === 'chlopak' || kind === 'biznesmen';
  const sk = pick([1.0, 0.95, 0.85, 0.72, 0.58, 1.05]);
  return { shirt: new THREE.Color(tint !== null ? tint : pick(SHIRTS)), pants: new THREE.Color(pick(PANTS)), shoes: new THREE.Color(pick([0x111111, 0x3a2a1a, 0xe8e8e8, 0x5a5a5a])),
    hair: new THREE.Color(pick(HAIRS)), hairK: male ? (Math.random() < 0.85 ? rand(0.85, 1) : 0.5) : rand(0.7, 1), beard: male && Math.random() < 0.45 ? rand(0.5, 0.85) : 0,
    skin: new THREE.Color(sk, sk * rand(0.93, 0.98), sk * rand(0.86, 0.95)), sx: rand(0.9, 1.15), sy: male ? rand(0.93, 1.06) : rand(0.92, 1.04) };
}
function teenLook(hoodie) { const L = randomLook('man'); L.shirt = new THREE.Color(hoodie); L.pants = new THREE.Color(pick([0x1a2440, 0x222222, 0x3a3a46])); L.shoes = new THREE.Color(0xf0f0f0); L.hairK = 1; L.beard = 0; L.sx = 0.9; L.sy = 1; return L; }
function applyLook(m, L) {
  m.color.set(0xffffff);
  const U = { uShirt: { value: L.shirt }, uPants: { value: L.pants }, uShoes: { value: L.shoes }, uHair: { value: L.hair }, uHairK: { value: L.hairK }, uBeard: { value: L.beard }, uSkin: { value: L.skin } };
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float cls; flat varying float vCls;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvCls = cls;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nflat varying float vCls; uniform vec3 uShirt, uPants, uShoes, uHair, uSkin; uniform float uHairK, uBeard;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        { float L = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11)); int c = int(vCls + 0.5);
          if (c == 1) diffuseColor.rgb = uShirt * (0.3 + L * 1.4);
          else if (c == 2) diffuseColor.rgb = uPants * (0.35 + L * 1.3);
          else if (c == 3) diffuseColor.rgb = uShoes * (0.4 + L);
          else if (c == 5) diffuseColor.rgb = mix(diffuseColor.rgb * uSkin, uHair * (0.55 + 0.6 * L), uHairK);
          else if (c == 6) diffuseColor.rgb = mix(diffuseColor.rgb * uSkin, uHair * 0.6, uBeard);
          else diffuseColor.rgb *= uSkin; }`);
  };
  m.customProgramCacheKey = () => 'look1';
}
// poza: kazdy klucz to [x, y, z] (radiany). Konwencja dla obu stron: x+ = do przodu, z+ = na zewnatrz, y+ = skret na zewnatrz.
// kn* = zgiecie kolana (do tylu), el* = [x, y, z] loket; hipY = obnizenie bioder
function applyPose(h, p) {
  for (const n of BONES) { const bo = h.b[n], v = p[n]; if (!v) { bo.rotation.set(0, 0, 0); continue; }
    if (typeof v === 'number') { bo.rotation.set(n.startsWith('kn') ? -v : v, 0, 0); continue; }
    const side = n.endsWith('L') ? -1 : 1; bo.rotation.set(v[0], (v[1] || 0) * side, ((v[2] || 0) - ((n === 'armR' || n === 'armL') ? h.armDown || 0 : 0)) * side); }
  if (h.armDown) for (const n of ['armR', 'armL']) if (!p[n]) h.b[n].rotation.z = -h.armDown * (n === 'armL' ? -1 : 1);
  if (!h.arms) for (const n of ['armR', 'armL', 'elR', 'elL', 'handR', 'handL']) h.b[n].rotation.set(0, 0, 0);
  h.b.hips.position.y = h.b.hips.userData.abs[1] + (p.hipY || 0);
  h.b.hips.position.x = p.hipX || 0;
}
const lerpPose = (a, b, t) => { const o = {}; for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) { const x = a[k] ?? (typeof b[k] === 'number' ? 0 : [0, 0, 0]), y = b[k] ?? (typeof a[k] === 'number' ? 0 : [0, 0, 0]); o[k] = typeof x === 'number' ? x + (y - x) * t : [0, 1, 2].map(i => (x[i] || 0) + ((y[i] || 0) - (x[i] || 0)) * t); } return o; };
function idlePose(t, seed = 0) {
  const br = Math.sin(t * 1.7 + seed), sw = Math.sin(t * 0.45 + seed * 2);
  return { hips: [0, 0, sw * 0.02], spine: [0.02 * br, 0, -sw * 0.015], chest: [-0.025 * br, 0, 0], head: [0.03 * Math.sin(t * 0.6), 0.12 * Math.sin(t * 0.33 + seed), 0],
    armR: [0.04 * br + 0.04 * sw, 0, -0.07], armL: [0.04 * br - 0.04 * sw, 0, -0.07], elR: [0.28 + 0.04 * br, 0, 0], elL: [0.28 - 0.04 * br, 0, 0], legR: [0, 0, 0.02 + sw * 0.01], legL: [0, 0, 0.02 - sw * 0.01], knR: 0.04, knL: 0.04 };
}
function walkPose(ph, run) {
  const A = run ? 0.78 : 0.45, s = Math.sin(ph), c = Math.cos(ph);
  const leg = (sg) => { const ss = s * sg, cc = c * sg; return [[A * ss, 0, 0.02], (run ? 0.25 : 0.08) + (run ? 1.55 : 0.85) * Math.max(0, cc) ** 1.3, -0.25 * Math.max(0, cc) + 0.12 * Math.max(0, -ss)]; };
  const [lR, kR, fR] = leg(1), [lL, kL, fL] = leg(-1);
  const arm = sg => [-(run ? 0.7 : 0.38) * s * sg, 0, 0.1];
  const elb = sg => [(run ? 1.35 : 0.22) + (run ? 0.2 : 0.35) * Math.max(0, -s * sg), 0, 0];
  return { hips: [run ? 0.05 : 0, 0.09 * s, 0.03 * s], hipY: -(run ? 0.06 : 0.025) * Math.abs(s), spine: [run ? 0.18 : 0.03, -0.06 * s, 0], chest: [0, -0.1 * s, 0], head: [run ? -0.15 : -0.02, 0.06 * s, 0],
    legR: lR, legL: lL, knR: kR, knL: kL, ftR: fR, ftL: fL, armR: arm(1), armL: arm(-1), elR: elb(1), elL: elb(-1) };
}
function animPose(h, name, dt) {
  // plynne przejscia stoi -> idzie -> biegnie, przechylanie na zakretach
  const tgt = name === 'Run' ? 2 : name === 'Walk' ? 1 : 0;
  if (h.sp === undefined) h.sp = tgt;
  h.sp += (tgt - h.sp) * Math.min(1, dt * 7);
  const rate = h.sp < 1 ? 6.2 * Math.max(0.35, h.sp) : 6.2 + 4.3 * (h.sp - 1);
  if (h.sp > 0.02) h.phase += dt * rate;
  const p = h.sp < 1 ? lerpPose(idlePose(h.t, h.seed), walkPose(h.phase, false), h.sp) : lerpPose(walkPose(h.phase, false), walkPose(h.phase, true), h.sp - 1);
  const yaw = h.root.rotation.y, dy = dt > 0 && h.lastYaw !== undefined ? wrap(yaw - h.lastYaw) / dt : 0; h.lastYaw = yaw;
  h.lean = (h.lean || 0) + (clamp(-dy * 0.07 * h.sp, -0.28, 0.28) - (h.lean || 0)) * Math.min(1, dt * 6);
  p.hips = [p.hips[0], p.hips[1], (p.hips[2] || 0) + h.lean * 0.6]; p.spine = [p.spine[0], p.spine[1], (p.spine[2] || 0) + h.lean * 0.5];
  p.head = [p.head[0], (p.head[1] || 0) + clamp(-dy * 0.05, -0.3, 0.3), p.head[2] || 0];
  return p;
}
// obiekt zgodny z dawnymi postaciami (root, model, mixer, actions); playAnim ustawia tylko nazwe
function npcHuman(kind, tint = null, who = {}, opt = {}) {
  const h = makeHuman(kind, tint, opt);
  return Object.assign(who, { root: h.root, model: h.model, human: h, actions: {}, cur: 'Idle', mixer: { update: dt => { if (who.poseOver) { h.t += dt; applyPose(h, who.poseOver(h, dt)); } else h.anim(dt, who.cur); } } });
}
// postacie z wlasnym szkieletem i animacjami (Sketchfab, CC BY 4.0)
const RIG = {};
const RIG_FILES = { chlopak: 'chlopak' };   // skan z wlasnym szkieletem i animacja stania
async function loadRigs() {
  await Promise.all(Object.entries(RIG_FILES).map(async ([k, f]) => {
    try { const g = await loadGLB(`models/ludzie/${f}.glb`); g.scene.updateMatrixWorld(true);
      const b = new THREE.Box3().setFromObject(g.scene), sc = (k === 'gracy' ? 1.66 : k === 'lisa' ? 1.68 : 1.8) / (b.max.y - b.min.y);
      RIG[k] = { scene: g.scene, clips: g.animations, sc, y0: -b.min.y * sc }; } catch (e) { console.warn('brak modelu', k); }
  }));
}
function rigNPC(kind, who = {}) {
  const R0 = RIG[kind]; if (!R0) return npcHuman('man', null, who);
  const m = SkeletonUtils.clone(R0.scene); m.traverse(o => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
  const model = new THREE.Group(); model.add(m); m.scale.setScalar(R0.sc); m.position.y = R0.y0; m.rotation.y = Math.PI;   // przod na -Z
  const root = new THREE.Group(); root.add(model);
  Object.assign(who, { root, model, rig: kind, actions: {}, cur: null });
  who.mixer = new THREE.AnimationMixer(m);
  const find = re => R0.clips.find(c => re.test(c.name));
  const idle = find(/idle/i) || R0.clips[0], walk = find(/walk/i), run = find(/\|run|run$/i);
  if (idle) who.actions.Idle = who.mixer.clipAction(idle);
  if (walk) who.actions.Walk = who.mixer.clipAction(walk); else if (idle) who.actions.Walk = who.actions.Idle;
  if (run) who.actions.Run = who.mixer.clipAction(run); else who.actions.Run = who.actions.Walk;
  for (const c of R0.clips) who.actions[c.name] = who.actions[c.name] || who.mixer.clipAction(c);
  playAnim(who, 'Idle', 0); who.mixer.update(Math.random() * 3);
  return who;
}
const MAN_TINTS = [null, null, 0xd0d4dc, 0xe4d4c4, 0xc8d8c8, 0xdcc8b8, 0xb8bcc4];
// losowy przechodzien z wielu skanow (static = tylko stojacy, np. w budynkach)
// ---- typy NPC z folderow npc/<kategoria>/kategoria.json ----
const NPCK = {};
async function loadNpcTypes() {
  try { const idx = await (await fetch('npc/index.json')).json();
    await Promise.all(idx.map(async k => { try { NPCK[k] = await (await fetch(`npc/${k}/kategoria.json`)).json(); } catch (e) { console.warn('brak kategorii', k); } }));
  } catch (e) { console.warn('brak npc/index.json'); }
}
const hexC = (v, def) => (v && v[0] === '#') ? new THREE.Color(v) : def;
function npcType(cat, id = null) {
  const K = NPCK[cat]; if (!K) return null;
  const L = K.typy.filter(t => (id ? t.id === id : true) && (HUM[t.model] || t.model === 'reggie' || t.model === 'bonita'));
  if (!L.length) return null; let r = Math.random() * L.reduce((a, t) => a + (t.waga || 1), 0);
  for (const t of L) if ((r -= (t.waga || 1)) <= 0) return t; return L[0];
}
function lookFromType(t) {
  const L = randomLook(t.model);
  L.shirt = hexC(t.koszula, L.shirt); L.pants = hexC(t.spodnie, L.pants); L.shoes = hexC(t.buty, L.shoes);
  if (t.wlosy && t.wlosy[0] === '#') { L.hair = new THREE.Color(t.wlosy); L.hairK = Math.max(L.hairK, 0.85); }
  if (typeof t.broda === 'number' && t.model === 'man') L.beard = t.broda > 0 ? t.broda : (Math.random() < 0.3 ? rand(0.4, 0.7) : 0);
  if (t.sylwetka) { L.sx = t.sylwetka[0]; L.sy = t.sylwetka[1]; }
  // drobne roznice miedzy osobami tego samego typu
  for (const c of [L.shirt, L.pants]) c.offsetHSL(rand(-0.015, 0.015), 0, rand(-0.04, 0.04));
  return L;
}
function accessory(n, a) {
  if (!n.human || !n.human.b) return;
  const H = n.H || 1.75, M = (c, r = 0.7, met = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: met });
  switch (a) {
    case 'czapka': hat(n, pick([0x111111, 0x8a1a1a, 0x1a3a6a, 0x3a3a3a, 0xd8d8d8, 0x2a5a2a])); break;
    case 'czapka_policyjna': hat(n, 0x1a2244); break;
    case 'kask': helmet(n, pick([0xf2c200, 0xf2f2f2, 0xff7a20])); break;
    case 'kapelusz': { const g = new THREE.Group(), c = pick([0x3a2a1a, 0x5a3a5a, 0x2a2a2a, 0x6a2a3a]); const t = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.1, 14), M(c, 0.9)); const b = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.012, 18), M(c, 0.9)); b.position.y = -0.045; g.add(t, b); addProp(n, 'head', g, 0, H * 0.105, 0); break; }
    case 'kaptur': { const m = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 8, 0, 6.29, 0, 1.9), M(n.human.look ? n.human.look.shirt : 0x222222, 0.95)); m.rotation.x = 0.25; addProp(n, 'head', m, 0, H * 0.06, 0.03); break; }
    case 'okulary': { const g = new THREE.Group(); for (const x of [-0.035, 0.035]) { const l = box3(0.055, 0.03, 0.01, 0x050505, 0.15); l.position.x = x; g.add(l); } g.add(box3(0.13, 0.008, 0.008, 0x111111)); addProp(n, 'head', g, 0, H * 0.035, -0.105); break; }
    case 'lancuch': { const m = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.008, 6, 20), M(0xd8b040, 0.25, 1)); m.rotation.x = Math.PI / 2 - 0.5; addProp(n, 'neck', m, 0, -0.07, -0.03); break; }
    case 'plecak': { const c = pick([0x1a1a1e, 0x2a4a8a, 0x8a1a1a, 0x3a5a3a, 0x5a5a5a]); const g = new THREE.Group(); g.add(box3(0.3, 0.4, 0.15, c, 0.9)); const k = box3(0.24, 0.16, 0.05, c, 0.9); k.position.set(0, -0.08, 0.09); g.add(k); addProp(n, 'chest', g, 0, -0.12, 0.2); break; }
    case 'torba': { const g = new THREE.Group(), c = pick([0x3a2a1a, 0x8a1a2a, 0x111111, 0xc8a070]); g.add(box3(0.26, 0.2, 0.09, c, 0.6)); const u = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.008, 4, 10, Math.PI), M(c)); u.position.y = 0.1; g.add(u); addProp(n, 'handR', g, 0, -0.16, 0); break; }
    case 'teczka': { const g = new THREE.Group(); g.add(box3(0.38, 0.28, 0.08, 0x2a1a10, 0.4)); addProp(n, 'handR', g, 0, -0.2, 0); break; }
    case 'paczka': addProp(n, 'chest', box3(0.42, 0.3, 0.32, 0xc89a5a), 0, -0.1, -0.38); break;
    case 'aparat': { const g = new THREE.Group(); g.add(box3(0.13, 0.08, 0.06, 0x111111, 0.3)); const o = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.06, 10), M(0x222222, 0.2)); o.rotation.x = Math.PI / 2; o.position.z = -0.05; g.add(o); addProp(n, 'chest', g, 0, -0.15, -0.16); break; }
    case 'szalik': scarf(n, pick([0x2a6a2a, 0xc81e1e, 0x1a3a8a]), 0xffffff); break;
  }
}
// zbuduj NPC wedlug typu z kategorii (null jesli brak danych / modelu)
function npcFromType(cat, who = {}, id = null) {
  const t = npcType(cat, id); if (!t) return null;
  const L = lookFromType(t);
  npcHuman(t.model, null, who, { look: L }); who.H = who.human.H; who.human.look = L;
  if (t.wzrost && t.wzrost !== 1 && who.model) who.model.scale.multiplyScalar(t.wzrost);
  for (const a of t.dodatki || []) accessory(who, a);
  who.name = t.nazwa; who.typ = t.id; who.kat = cat; if (t.teksty && t.teksty.length) who.lines = t.teksty;
  return who;
}
const STREET_CATS = [['mieszkancy', 6], ['seniorzy', 2], ['studenci', 2], ['pracownicy', 2], ['turysci', 1]];
function randomNPC(who = {}, standing = false) {
  if (!standing && Math.random() < 0.6 && Object.keys(NPCK).length) {
    let r = Math.random() * 13, cat = 'mieszkancy'; for (const [k, w] of STREET_CATS) if ((r -= w) <= 0) { cat = k; break; }
    if (npcFromType(cat, who)) { who.fromType = true; return who; }
  }
  const pool = [['man', 3], ['woman', 3], ['larisa', 2], ['sukienka', 2], ['dziewczynka', 1]].concat(standing ? [['biznesmen', 2], ['spacer', 2], ['chlopak', 2]] : []).filter(([k]) => HUM[k] || RIG[k]);
  let r = Math.random() * pool.reduce((a, [, w]) => a + w, 0), k = pool[0][0]; for (const [kk, w] of pool) { if ((r -= w) <= 0) { k = kk; break; } }
  if (RIG[k]) return rigNPC(k, who);
  const tint = k === 'man' ? pick(MAN_TINTS) : k === 'woman' ? pick([null, null, 0xd8dce8, 0xecd8d8, 0xd0d8c8]) : (Math.random() < 0.6 ? null : pick([0xe8e0d8, 0xd8dce8, 0xe8d8d0]));
  const w = npcHuman(k, null, who, { look: randomLook(k) }); if (k === 'man' && Math.random() < 0.3) hat(w, pick([0x111111, 0x8a1a1a, 0x1a3a6a, 0x3a3a3a, 0xd8d8d8])); return w;
}
// przechodnie: realistyczne skany (Sketchfab, CC BY 4.0). armDown = rece w A-pozie opuszczamy przy ciele, static = stoi w miejscu (skan w pozie)
const NPC_KINDS = {
  larisa: { f: 'ludzie/larisa', h: 1.7, armDown: 0.8 }, sukienka: { f: 'ludzie/sukienka', h: 1.68, armDown: 0.85 },
  dziewczynka: { f: 'ludzie/dziewczynka', h: 1.35, arms: false },
  biznesmen: { f: 'ludzie/biznesmen', h: 1.82, arms: false, static: true }, spacer: { f: 'ludzie/spacer', h: 1.7, arms: false, static: true },
};
async function loadHumans() {
  const [r, b, m, w] = await Promise.all(['models/reggie.glb', 'models/bonita.glb', 'models/man_lod.glb', 'models/woman_lod.glb'].map(u => loadGLB(u)));
  HUM.reggie = bakeHuman(r.scene, 1.8); HUM.bonita = bakeHuman(b.scene, 1.7, false);
  HUM.man = bakeHuman(m.scene, 1.78); HUM.woman = bakeHuman(w.scene, 1.68, false);
  await Promise.all(Object.entries(NPC_KINDS).map(async ([k, c]) => { try { const g = await loadGLB(`models/${c.f}.glb`); HUM[k] = bakeHuman(g.scene, c.h, c.arms !== false); HUM[k].armDown = c.armDown || 0; HUM[k].static = !!c.static; } catch (e) { console.warn('brak modelu', k); } }));
}

const V3c = (x, y, z) => new THREE.Vector3(x, y, z);
const carColors = [0x9e1b1b, 0x1d3f8a, 0x0f0f10, 0x0f0f10, 0xd8d8d8, 0xf2f2f0, 0x8a8f96, 0x2f5a3a, 0xc9a227, 0x5a1d6e, 0xd65a14];
const cars = [];
const LIGHT_GEO = new THREE.BoxGeometry(0.32, 0.1, 0.06);
const HEAD_MAT = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xfff4dd, emissiveIntensity: 0.2 });
const TAIL_MAT = new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xff1a1a, emissiveIntensity: 0.3 });
const headLight = new THREE.SpotLight(0xfff0d8, 0, 60, 0.55, 0.5, 1.4); headLight.position.set(0, 0.8, -2.3);
const headTarget = new THREE.Object3D(); headTarget.position.set(0, 0, -20); headLight.target = headTarget;
function makeCar(color, police = false, model = 'ferrari') {
  const def = CAR_DEFS[model];
  let obj, wheels, roof = 1.15;
  if (model === 'ferrari') {
    obj = carTemplate.clone(true);
    const bodyMat = new THREE.MeshPhysicalMaterial({ color, metalness: 0.55, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.04 });
    obj.traverse(o => { if (!o.isMesh) return; o.castShadow = true; if (o.material.name === 'Body_Color') o.material = bodyMat; });
    wheels = ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'].map(n => obj.getObjectByName(n)).filter(Boolean);
    for (const sx of [-0.62, 0.62]) {
      const hl = new THREE.Mesh(LIGHT_GEO, HEAD_MAT); hl.position.set(sx, 0.68, -2.18); obj.add(hl);
      const tl = new THREE.Mesh(LIGHT_GEO, TAIL_MAT); tl.position.set(sx, 0.78, 2.2); obj.add(tl);
    }
  } else if (model === 'concept' && conceptTemplate) {
    obj = new THREE.Group(); const inner = conceptTemplate.clone(true); obj.add(inner); wheels = []; roof = 1.32;
    const paint = new THREE.MeshPhysicalMaterial({ color, metalness: 0.6, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.03 });
    inner.traverse(o => { if (!o.isMesh) return; o.castShadow = true; if (o.material && /Paint/i.test(o.material.name)) o.material = paint; });
  } else { const b = buildPolishCar(def.concept ? CAR_DEFS.tesla : def, color); obj = b.g; wheels = b.wheels; roof = b.roof; }
  const car = { roof, obj, heading: 0, speed: 0, kind: 'parked', driver: false, stun: 0, police, wheels, def, model, color, half: model === 'ferrari' ? 1.25 : def.L / 2 - 0.8 };
  if (police) {
    const bar = new THREE.Group();
    car.lights = [new THREE.MeshBasicMaterial({ color: 0xff0000 }), new THREE.MeshBasicMaterial({ color: 0x0044ff })];
    const l1 = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.15, 0.25), car.lights[0]); l1.position.x = -0.3;
    const l2 = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.15, 0.25), car.lights[1]); l2.position.x = 0.3;
    bar.add(l1, l2); bar.position.set(0, roof + 0.1, model === 'ferrari' ? 0.25 : 0.2); obj.add(bar);
    const blue = new THREE.MeshStandardMaterial({ color: 0x0a2a8a, roughness: 0.4 });
    const W = def.W || 2, L = def.L || 4.5;
    for (const s of [-1, 1]) {
      const st = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.3, L * 0.92), blue); st.position.set(s * (W / 2 + 0.06), 0.62, 0); obj.add(st);
      const tx = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.34), policjaMat); tx.rotation.y = s * Math.PI / 2; tx.position.set(s * (W / 2 + 0.08), 0.62, 0.1); obj.add(tx);
    }
  }
  scene.add(obj); cars.push(car);
  return car;
}
function removeCar(car) { scene.remove(car.obj); cars.splice(cars.indexOf(car), 1); }
function setCarPos(car, x, z, h) { car.obj.position.set(x, surfaceY(x, z), z); car.heading = h; car.obj.rotation.y = h; groundCar(car, 0, true); }
// wysokosc i pochylenie auta wg terenu / mostu
function groundCar(car, dt, snap) {
  const f = fwd(car.heading), p = car.obj.position;
  const yf = surfaceY(p.x + f.x * 1.3, p.z + f.z * 1.3, p.y), yb = surfaceY(p.x - f.x * 1.3, p.z - f.z * 1.3, p.y);
  const ty = (yf + yb) / 2 + 0.05;
  p.y = snap ? ty : p.y + (ty - p.y) * Math.min(1, 15 * dt);
  car.obj.rotation.order = 'YXZ'; car.obj.rotation.x = Math.atan2(yf - yb, 2.6);
}
function carCircles(car) { const f = fwd(car.heading), p = car.obj.position, h = car.half || 1.25; return [[p.x + f.x * h, p.z + f.z * h], [p.x - f.x * h, p.z - f.z * h]]; }

const player = { obj: null, heading: 0, car: null, mixer: null, actions: {}, cur: null };
function playAnim(who, name, fade = 0.25) {
  if (who.human) { who.cur = name; return; }
  if (who.cur === name) return;
  const next = who.actions[name]; if (!next) return;
  next.reset().setEffectiveWeight(1).fadeIn(fade).play();
  if (who.cur) who.actions[who.cur].fadeOut(fade);
  who.cur = name;
}
function setupAnims(who, root, clips) { who.mixer = new THREE.AnimationMixer(root); who.actions = {}; for (const c of clips) who.actions[c.name] = who.mixer.clipAction(c); }
function playerPos() { return player.car ? player.car.obj.position : player.obj.position; }

// ================= ruch po grafie =================
// agent: { a, b, t, len, laneOff } jedzie z wezla a do b
function rightOf(a, b) { const dx = NX[b] - NX[a], dz = NZ[b] - NZ[a], l = Math.hypot(dx, dz) || 1; return [-dz / l, dx / l]; }
function agentTarget(ag) {
  const { a, b } = ag, f = ag.t / ag.len;
  const [rx, rz] = rightOf(a, b);
  return { x: NX[a] + (NX[b] - NX[a]) * f + rx * ag.laneOff, z: NZ[a] + (NZ[b] - NZ[a]) * f + rz * ag.laneOff, h: headingOf(NX[b] - NX[a], NZ[b] - NZ[a]) };
}
function nextEdge(G, ag, carRules) {
  const { a, b } = ag;
  let opts = (G.adj[b] || []).filter(e => e.to !== a && (!carRules || e.cls <= 3));
  if (!opts.length) opts = (G.adj[b] || []).filter(e => !carRules || e.cls <= 3);
  if (!opts.length) return false;
  const hin = Math.atan2(NZ[b] - NZ[a], NX[b] - NX[a]);
  const ws = opts.map(e => { const d = Math.abs(wrap(Math.atan2(NZ[e.to] - NZ[b], NX[e.to] - NX[b]) - hin)); return Math.exp(-d * 1.2) + 0.08; });
  let r = Math.random() * ws.reduce((s, w) => s + w, 0), k = 0;
  while (r > ws[k] && k < ws.length - 1) r -= ws[k++];
  const e = opts[k];
  ag.a = b; ag.b = e.to; ag.t = 0; ag.len = Math.hypot(NX[e.to] - NX[b], NZ[e.to] - NZ[b]) || 0.1;
  ag.cls = e.cls; ag.width = e.w; ag.ow = e.ow;
  return true;
}
function randomEdgeNear(list, x, z, rmin, rmax) {
  for (let k = 0; k < 80; k++) {
    const e = pick(list), d = Math.hypot(NX[e[0]] - x, NZ[e[0]] - z);
    if (d >= rmin && d <= rmax) return e;
  }
  return null;
}
function placeAgent(ag, e, forward = true) {
  let [a, b, cls, w, ow] = e;
  if (ow < 0 || (ow === 0 && !forward)) [a, b] = [b, a];
  ag.a = a; ag.b = b; ag.cls = cls; ag.width = w; ag.ow = ow !== 0;
  ag.len = Math.hypot(NX[b] - NX[a], NZ[b] - NZ[a]) || 0.1; ag.t = Math.random() * ag.len;
}
function laneFor(ag) { return ag.ow ? rand(-0.2, 0.2) * ag.width : clamp(ag.width / 4, 1.3, 3.4); }

// ---- ruch uliczny ----
function placeTraffic(car, near) {
  const p = playerPos();
  const e = randomEdgeNear(CAR.trafficEdges, p.x, p.z, near ? 40 : 90, 330);
  if (!e) return;
  car.kind = 'traffic'; car.driver = true; car.ag = {};
  placeAgent(car.ag, e, Math.random() < 0.5); car.ag.laneOff = laneFor(car.ag);
  const t = agentTarget(car.ag); setCarPos(car, t.x, t.z, t.h); car.speed = 8;
}
const SPEED = [15, 13, 11, 8, 5];
function updateTraffic(car, dt) {
  const ag = car.ag;
  if (car.stun > 0) { car.stun -= dt; car.speed = Math.max(0, car.speed - 20 * dt); }
  else {
    const f = fwd(car.heading), p = car.obj.position;
    let block = false;
    const look = 6 + car.speed * 0.8;
    for (const o of cars) {
      if (o === car) continue;
      const dx = o.obj.position.x - p.x, dz = o.obj.position.z - p.z;
      if (Math.abs(dx) > look || Math.abs(dz) > look) continue;
      const ahead = dx * f.x + dz * f.z, side = Math.abs(dx * f.z - dz * f.x);
      if (ahead > 0 && ahead < look && side < 2.4) { block = true; break; }
    }
    const pp = player.obj.position;
    if (!player.car) { const dx = pp.x - p.x, dz = pp.z - p.z, ahead = dx * f.x + dz * f.z, side = Math.abs(dx * f.z - dz * f.x); if (ahead > 0 && ahead < 7 && side < 2) block = true; }
    if (!block) for (const pd of peds) { const dx = pd.root.position.x - p.x, dz = pd.root.position.z - p.z; if (Math.abs(dx) > 7 || Math.abs(dz) > 7) continue; const ahead = dx * f.x + dz * f.z, side = Math.abs(dx * f.z - dz * f.x); if (ahead > 0 && ahead < 6 && side < 1.8) { block = true; break; } }
    const target = block ? 0 : SPEED[ag.cls] || 8;
    car.speed += clamp(target - car.speed, -22 * dt, 5 * dt);
  }
  ag.t += car.speed * dt;
  while (ag.t >= ag.len) {
    const rest = ag.t - ag.len;
    if (!nextEdge(CAR, ag, true)) { placeTraffic(car, false); return; }
    ag.laneOff += (laneFor(ag) - ag.laneOff) * 0.5; ag.t = rest;
  }
  const tg = agentTarget(ag), k = 1 - Math.exp(-7 * dt), p = car.obj.position;
  p.x += (tg.x - p.x) * k; p.z += (tg.z - p.z) * k;
  car.heading += wrap(tg.h - car.heading) * Math.min(1, 5 * dt);
  car.obj.rotation.y = car.heading;
  for (const w of car.wheels) w.rotation.x -= car.speed * dt / 0.35;
  groundCar(car, dt);
}

// ---- fizyka auta gracza / policji ----
function driveCar(car, thr, steer, hand, dt, vmax) {
  const A = car.def ? car.def.acc : 13, ST = car.def ? car.def.steer : 1.9;
  if (thr > 0) car.speed += (car.speed < 0 ? 28 : A) * thr * dt;
  else if (thr < 0) car.speed += (car.speed > 0.5 ? 28 : 9) * thr * dt;
  else car.speed -= Math.sign(car.speed) * Math.min(Math.abs(car.speed), 4 * dt);
  if (hand) car.speed -= Math.sign(car.speed) * Math.min(Math.abs(car.speed), 22 * dt);
  car.speed = clamp(car.speed, -10, vmax);
  const grip = clamp(car.speed / 7, -1, 1) * (1 - 0.45 * Math.min(Math.abs(car.speed) / vmax, 1));
  car.heading -= steer * ST * grip * dt * (hand ? 1.5 : 1);
  const f = fwd(car.heading), p = car.obj.position;
  p.x += f.x * car.speed * dt; p.z += f.z * car.speed * dt;
  let hit = false;
  for (const [cx, cz] of carCircles(car)) { const r = pushOut(cx, cz, 1.1); if (r.hit || r.x !== cx || r.z !== cz) { p.x += r.x - cx; p.z += r.z - cz; hit = hit || r.hit; } }
  if (hit && Math.abs(car.speed) > 3) car.speed *= -0.3;
  for (const o of cars) {
    if (o === car) continue;
    if (Math.abs(o.obj.position.x - p.x) > 6 || Math.abs(o.obj.position.z - p.z) > 6) continue;
    for (const [ax, az] of carCircles(car)) for (const [bx, bz] of carCircles(o)) {
      const dx = ax - bx, dz = az - bz, d = Math.hypot(dx, dz);
      if (d < 2.2 && d > 1e-4) {
        const push = (2.2 - d) / d;
        p.x += dx * push * 0.6; p.z += dz * push * 0.6;
        if (o.kind !== 'player' && o.kind !== 'traffic') { o.obj.position.x -= dx * push * 0.4; o.obj.position.z -= dz * push * 0.4; }
        if (Math.abs(car.speed) > 6) { if (o.kind === 'traffic') o.stun = 2.5; if (car === player.car && o.police && stars < 1) addStars(1); }
        car.speed *= 0.6;
      }
    }
  }
  car.obj.rotation.y = car.heading;
  for (const w of car.wheels) w.rotation.x -= car.speed * dt / 0.35;
  groundCar(car, dt);
}

// ---- piesi na chodnikach ----
const peds = [];
function makePed() {
  const ped = randomNPC({ heading: 0, state: 'walk', timer: 0, ag: {} }); scene.add(ped.root);
  if (ped.human) dressPed(ped); if (peds.length % 9 === 4) ped.dog = makeDog();
  placePed(ped, 15, 140);
  peds.push(ped);
}
function placePed(ped, rmin, rmax) {
  const p = playerPos();
  const e = randomEdgeNear(PED.walkEdges, p.x, p.z, rmin, rmax) || pick(PED.walkEdges);
  placeAgent(ped.ag, e, Math.random() < 0.5); ped.ag.laneOff = rand(-0.6, 0.6);
  const t = agentTarget(ped.ag); ped.root.position.set(t.x, surfaceY(t.x, t.z), t.z);
  ped.state = 'walk'; ped.model.rotation.x = 0; ped.model.position.y = 0; playAnim(ped, 'Walk', 0);
}
// ---- tramwaje (model z sieci) jezdzace po prawdziwych torach ----
let tramTemplate = null, salonTemplate = null;
const trams = [];
function tramLine(near, rmin, rmax) {
  const cand = [];
  for (const [kind, , c] of MAP.rail) {
    if (kind !== 1) continue; const pts = pairs(c, 0.1); if (pts.length < 2) continue;
    let L = 0; const cum = [0]; for (let i = 1; i < pts.length; i++) { L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); cum.push(L); }
    if (L < 120) continue;
    for (let i = 0; i < pts.length; i += 3) { const d = Math.hypot(pts[i][0] - near.x, pts[i][1] - near.z); if (d > rmin && d < rmax) { cand.push({ pts, cum, L, s: cum[i] }); break; } }
  }
  return cand.length ? pick(cand) : null;
}
function railAt(T, s) {
  s = clamp(s, 0, T.L); let i = 1; while (i < T.cum.length - 1 && T.cum[i] < s) i++;
  const a = T.pts[i - 1], b = T.pts[i], f = (s - T.cum[i - 1]) / ((T.cum[i] - T.cum[i - 1]) || 1);
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
}
function placeTram(tr, rmin, rmax) {
  const line = tramLine(playerPos(), rmin, rmax); if (!line) { tr.obj.visible = false; tr.line = null; return; }
  Object.assign(tr, { line, s: clamp(line.s, 18, line.L - 18), dir: Math.random() < 0.5 ? 1 : -1, v: 9, stop: 0, nextStop: rand(120, 260) }); tr.obj.visible = true;
  const [x, z] = railAt(line, tr.s); tr.obj.position.set(x, surfaceY(x, z), z);
}
function makeTrams() {
  if (!tramTemplate) return;
  for (let i = 0; i < (MOBILE ? 2 : 5); i++) { const obj = tramTemplate.clone(); scene.add(obj); const tr = { obj }; trams.push(tr); placeTram(tr, 30, 500); }
}
function updateTram(tr, dt) {
  const pp = playerPos();
  if (INTRO) { tr.obj.visible = false; return; }
  if (!tr.line) { if (Math.random() < 0.01) placeTram(tr, 200, 500); return; }
  tr.obj.visible = true;
  if (dist2(tr.obj.position, pp) > 700) { placeTram(tr, 250, 550); return; }
  // przystanki co kilkaset metrow
  if (tr.stop > 0) { tr.stop -= dt; tr.v = 0; } else { tr.v = Math.min(11, tr.v + 1.6 * dt); tr.nextStop -= tr.v * dt; if (tr.nextStop < 0) { tr.stop = rand(5, 9); tr.nextStop = rand(180, 320); } }
  tr.s += tr.dir * tr.v * dt;
  if (tr.s > tr.line.L - 18 || tr.s < 18) { tr.dir = -tr.dir; tr.s = clamp(tr.s, 18, tr.line.L - 18); tr.stop = 6; }
  const [fx, fz] = railAt(tr.line, tr.s + 12 * tr.dir), [bx, bz] = railAt(tr.line, tr.s - 12 * tr.dir);
  const cx = (fx + bx) / 2, cz = (fz + bz) / 2, p = tr.obj.position;
  p.set(cx, surfaceY(cx, cz, p.y) + 0.12, cz); tr.obj.rotation.y = headingOf(fx - bx, fz - bz);
  // kolizja z graczem / autem gracza
  const hx = fx - bx, hz = fz - bz, hl = Math.hypot(hx, hz) || 1, ux = hx / hl, uz = hz / hl;
  const q = player.car ? player.car.obj.position : player.obj.position, dx = q.x - cx, dz = q.z - cz, al = dx * ux + dz * uz, sd = dx * -uz + dz * ux, rr = player.car ? 2.2 : 0.5;
  if (Math.abs(al) < 17.6 && Math.abs(sd) < 1.35 + rr && Math.abs(q.y - p.y) < 3) {
    const push = (1.35 + rr - Math.abs(sd)) * Math.sign(sd || 1); q.x += -uz * push; q.z += ux * push;
    if (player.car) player.car.speed *= -0.3;
  }
}
// ---- ludzie stojacy przed sklepami (gadaja, czekaja, pala) ----
const standers = [];
function placeStander(s) {
  if (!SHOPS) return;
  const pp = playerPos(), list = [];
  for (const p of SHOPS.p) { if (p.e === undefined) continue; const d = Math.hypot(p[0] / 10 - pp.x, p[1] / 10 - pp.z); if (d > 40 && d < 160) list.push(p); if (list.length > 60) break; }
  if (!list.length) { s.root.visible = false; return; }
  const p = pick(list), id = p.e, ax = EDGES[id * 4], az = EDGES[id * 4 + 1], bx = EDGES[id * 4 + 2], bz = EDGES[id * 4 + 3], l = Math.hypot(bx - ax, bz - az) || 1;
  let nx = (bz - az) / l, nz = -(bx - ax) / l; const cx = p[0] / 10, cz = p[1] / 10; if (pipBuilding(EDGEB[id], cx + nx * 0.8, cz + nz * 0.8)) { nx = -nx; nz = -nz; }
  const o = rand(1.4, 2.6), x = cx + nx * o + (bx - ax) / l * rand(-1.5, 1.5), z = cz + nz * o + (bz - az) / l * rand(-1.5, 1.5);
  if (!freeSpot(x, z)) { s.root.visible = false; return; }
  s.root.visible = true; s.root.position.set(x, surfaceY(x, z), z); s.root.rotation.y = headingOf(-nx + rand(-0.8, 0.8), -nz + rand(-0.8, 0.8));
}
function makeStanders() { for (let i = 0; i < (MOBILE ? 4 : 10); i++) { const s = randomNPC({}, true); scene.add(s.root); standers.push(s); placeStander(s); } }
function updateStanders(dt) {
  const pp = playerPos();
  for (const s of standers) { if (INTRO) { s.root.visible = false; continue; } const d = dist2(s.root.position, pp); if (d > 190 || !s.root.visible && Math.random() < 0.01) { placeStander(s); continue; } if (d < 90) s.mixer.update(dt); }
}
function updatePed(ped, dt) {
  const p = ped.root.position, pp = playerPos();
  const dp = dist2(p, pp);
  if (dp > 170 && !ped.task) { if (ped.state === 'inbld') { ped.root.visible = true; } ped.goal = null; placePed(ped, 80, 150); return; }
  if (pedExt(ped, dt)) return;
  if (ped.state === 'down') {
    ped.timer -= dt;
    if (ped.timer <= 0) { ped.state = 'flee'; ped.timer = 4; ped.model.rotation.x = 0; ped.model.position.y = 0; playAnim(ped, 'Run'); }
    return;
  }
  if (player.car && Math.abs(player.car.speed) > 4 && dist2(p, player.car.obj.position) < 10 && ped.state === 'walk') { ped.state = 'flee'; ped.timer = 3; playAnim(ped, 'Run'); }
  if (ped.state === 'flee') {
    ped.timer -= dt;
    const dx = p.x - pp.x, dz = p.z - pp.z, d = Math.hypot(dx, dz) || 1;
    p.x += dx / d * 5 * dt; p.z += dz / d * 5 * dt;
    const r = pushOut(p.x, p.z, 0.4); p.x = r.x; p.z = r.z;
    ped.heading += wrap(headingOf(dx, dz) - ped.heading) * Math.min(1, 8 * dt);
    if (ped.timer <= 0) { const n = nearestNode(PED, p.x, p.z, 60); if (n >= 0 && (PED.adj[n] || []).length) { const e = PED.adj[n][0]; ped.ag = { a: n, b: e.to, t: 0, len: Math.hypot(NX[e.to] - NX[n], NZ[e.to] - NZ[n]) || 0.1, laneOff: 0, cls: e.cls, width: e.w }; } ped.state = 'walk'; playAnim(ped, 'Walk'); }
  } else {
    const ag = ped.ag;
    ag.t += 1.4 * dt;
    while (ag.t >= ag.len) { const rest = ag.t - ag.len; if (!nextEdge(PED, ag, false)) { placePed(ped, 30, 140); return; } ag.t = rest; }
    const tg = agentTarget(ag), k = 1 - Math.exp(-5 * dt);
    p.x += (tg.x - p.x) * k; p.z += (tg.z - p.z) * k;
    ped.heading += wrap(tg.h - ped.heading) * Math.min(1, 6 * dt);
  }
  if (waterAt(p.x, p.z) && !onBridge(p.x, p.z, p.y)) { placePed(ped, 30, 140); return; }
  p.y += (surfaceY(p.x, p.z, p.y) - p.y) * Math.min(1, 12 * dt);
  ped.root.rotation.y = ped.heading;
  if (dp < 90) ped.mixer.update(dt);
  if (player.car && Math.abs(player.car.speed) > 5) for (const [cx, cz] of carCircles(player.car)) if (Math.hypot(cx - p.x, cz - p.z) < 1.5) {
    ped.state = 'down'; ped.timer = 3; ped.model.rotation.x = -Math.PI / 2; ped.model.position.y = 0.3;
    if (stars < 2) addStars(1); gawkAt(p.x, p.z); crime(p.x, p.z, 1); if (Math.random() < 0.5) SFX.scream(1);
    player.car.speed *= 0.85; break;
  }
}

// ---- policja ----
function spawnPolice() {
  const pp = playerPos();
  const e = randomEdgeNear(CAR.edges, pp.x, pp.z, 160, 320); if (!e) return;
  const c = makeCar(0xc8ccd2, true, Math.random() < 0.6 ? 'corolla' : 'octavia'); c.kind = 'police';
  setCarPos(c, NX[e[0]], NZ[e[0]], headingOf(pp.x - NX[e[0]], pp.z - NZ[e[0]]));
  c.stuckT = 0; c.revT = 0; c.path = null; c.pathT = 0;
}
function updatePolice(car, dt, t) {
  car.lights[0].color.setHex(Math.sin(t * 12) > 0 ? 0xff2020 : 0x220000);
  car.lights[1].color.setHex(Math.sin(t * 12) > 0 ? 0x000822 : 0x2060ff);
  const pp = playerPos(), p = car.obj.position, d = dist2(p, pp);
  if (stars === 0) { driveCar(car, 0, 0, true, dt, 30); if (d > 150) removeCar(car); return; }
  let tx = pp.x, tz = pp.z;
  if (d > 45) {
    car.pathT -= dt;
    if (!car.path || car.pathT <= 0) {
      car.pathT = 2 + Math.random();
      car.path = astar(CAR, nearestNode(CAR, p.x, p.z), nearestNode(CAR, pp.x, pp.z), true); car.pi = 0;
    }
    if (car.path) {
      while (car.pi < car.path.length - 1 && Math.hypot(NX[car.path[car.pi]] - p.x, NZ[car.path[car.pi]] - p.z) < 9) car.pi++;
      const n = car.path[Math.min(car.pi, car.path.length - 1)]; tx = NX[n]; tz = NZ[n];
    }
  }
  const diff = wrap(headingOf(tx - p.x, tz - p.z) - car.heading);
  let steer = clamp(-diff * 2.2, -1, 1), thr = 1;
  if (Math.abs(diff) > 1.2 && car.speed > 9) thr = -0.6;
  if (d < 9) thr = 0.25;
  if (car.revT > 0) { car.revT -= dt; thr = -1; steer = -steer; }
  else if (thr > 0 && Math.abs(car.speed) < 1.5) { car.stuckT += dt; if (car.stuckT > 1.3) { car.revT = 1.1; car.stuckT = 0; } }
  else car.stuckT = 0;
  driveCar(car, thr, steer, false, dt, 24 + stars * 2.5);
}

// ---- kasa i misje ----
const cashItems = [];
const cashGeo = new THREE.BoxGeometry(0.7, 0.35, 0.35);
const cashMat = new THREE.MeshStandardMaterial({ color: 0x2ecc40, emissive: 0x1a8a2a, emissiveIntensity: 1.2 });
function placeCash(c) {
  const p = playerPos();
  const e = randomEdgeNear(PED.walkEdges, p.x, p.z, 25, 260) || pick(PED.walkEdges);
  const f = Math.random(), x = NX[e[0]] + (NX[e[1]] - NX[e[0]]) * f, z = NZ[e[0]] + (NZ[e[1]] - NZ[e[0]]) * f; c.userData.y = (NY[e[0]] + (NY[e[1]] - NY[e[0]]) * f) + 0.9; c.position.set(x, c.userData.y, z);
}
const marker = new THREE.Group();
{
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 120, 24, 1, true), new THREE.MeshBasicMaterial({ color: 0xffd400, transparent: true, opacity: 0.3, side: THREE.FrontSide, depthWrite: false, fog: false }));
  beam.position.y = 60; marker.add(beam); scene.add(marker);
}
function newMission() {
  const p = playerPos();
  const e = randomEdgeNear(CAR.trafficEdges, p.x, p.z, 400, 1600) || pick(CAR.trafficEdges);
  marker.position.set((NX[e[0]] + NX[e[1]]) / 2, (NY[e[0]] + NY[e[1]]) / 2, (NZ[e[0]] + NZ[e[1]]) / 2);
}

// ---- wsiadanie / BUSTED ----
function enterExit() {
  if (!player.obj) return;
  if (player.car) {
    const c = player.car, lx = -Math.cos(c.heading), lz = Math.sin(c.heading);
    const r = pushOut(c.obj.position.x + lx * 2.3, c.obj.position.z + lz * 2.3, 0.4);
    player.obj.position.set(r.x, surfaceY(r.x, r.z, c.obj.position.y), r.z); player.heading = c.heading; player.obj.visible = true;
    c.kind = 'parked'; c.speed = 0; c.driver = false; player.car = null;
    return;
  }
  let best = null, bd = 4.5;
  for (const c of cars) { const d = dist2(c.obj.position, player.obj.position); if (d < bd) { bd = d; best = c; } }
  if (!best) return;
  if (best.kind === 'traffic' && best.driver) {
    const ped = peds.reduce((a, b) => dist2(a.root.position, player.obj.position) > dist2(b.root.position, player.obj.position) ? a : b);
    const f = fwd(best.heading);
    ped.root.position.set(best.obj.position.x + f.z * 2.5, best.obj.position.y, best.obj.position.z - f.x * 2.5);
    ped.state = 'flee'; ped.timer = 4; ped.model.rotation.x = 0; playAnim(ped, 'Run');
    showMsg('Kradzież auta!', 1.5, '#ff5544');
    if (stars < 1) addStars(1);
  }
  if (best.police) { addStars(2); showMsg('Radiowóz!', 1.5, '#5599ff'); best.police = false; best.lights.forEach(l => l.color.setHex(0x222222)); }
  best.kind = 'player'; best.driver = true; best.stun = 0; best.ag = null;
  say('Łysy', pick(D.WSIADANIE), 12);
  if (best.def) showMsg(best.def.name, 1.6, '#ffffff');
  player.car = best; player.obj.visible = false;
  best.obj.add(headLight, headTarget);
}
let SPAWN, START = [0, 0];
function drown() {
  { const q = playerPos(); splash(q.x, q.z, 14); }
  endMission();
  showMsg('WASTED', 3, '#d33'); say('Łysy', 'K***a, stary... ja nie umiem pływać!');
  addMoney(-Math.min(money, 100)); stars = 0;
  for (const c of [...cars]) if (c.kind === 'police') removeCar(c);
  removeCar(player.car); player.car = null;
  player.obj.visible = true; player.obj.position.copy(SPAWN); camYaw = 0;
}
function busted() {
  endMission();
  showMsg('BUSTED', 3, '#5599ff'); say('Łysy', pick(D.ZLAPANY));
  addMoney(-Math.min(money, 200));
  stars = 0; bustT = 0;
  for (const c of [...cars]) if (c.kind === 'police') removeCar(c);
  if (player.car) { player.car.kind = 'parked'; player.car.speed = 0; player.car = null; }
  player.obj.visible = true; player.obj.position.copy(SPAWN); camYaw = 0;
}

// ---- kamera ----
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
// kamera z pierwszej osoby (pieszo: oczy Lysego, w aucie: fotel kierowcy)
let camPitch = 0; let CAMMODE = (() => { try { return localStorage.getItem('gta7_cam') || 'fpp'; } catch (e) { return 'fpp'; } })();
function restoreCars(except) { for (const o of cars) if (o !== except) { if (o.dash) o.dash.visible = false; if (o.fppHidden) { o.fppHidden = false; for (const ch of o.obj.children) if (ch !== o.dash && ch.userData.fppVis !== undefined) ch.visible = ch.userData.fppVis; } } }
function tppCamera(dt) { restoreCars(null); player.model.visible = true; if (FP_GUN) FP_GUN.visible = false; if (gunMesh) gunMesh.visible = armed && !player.car; if (camera.near !== 0.3) { camera.near = 0.3; camera.updateProjectionMatrix(); } updateCamera(dt); }
function gameCamera(dt) { if (CAMMODE === 'tpp') tppCamera(dt); else fppCamera(dt); }
addEventListener('keydown', e => { if (e.code === 'KeyV' && !e.repeat && !INTRO) { CAMMODE = CAMMODE === 'fpp' ? 'tpp' : 'fpp'; try { localStorage.setItem('gta7_cam', CAMMODE); } catch (er) { } showMsg(CAMMODE === 'fpp' ? 'Pierwsza osoba' : 'Kamera zza pleców', 1, '#fff'); } });
function fppCamera(dt) {
  if (window.gta && gta.free) { camera.position.set(...gta.free[0]); camera.lookAt(...gta.free[1]); sky.position.copy(camera.position); return; }
  if (camera.near !== 0.12) { camera.near = 0.12; camera.updateProjectionMatrix(); }
  const c = player.car, eye = new THREE.Vector3();
  if (c) {
    if (camDragT <= 0) camYaw += wrap(c.heading - camYaw) * Math.min(1, 6 * dt);
    camDragT -= dt; camPitch += (-0.05 - camPitch) * Math.min(1, dt * (camDragT > 0 ? 0 : 3));
    eye.set(-0.36, (c.roof || 1.3) - 0.3, 0.15); c.obj.localToWorld(eye);
    if (!c.dash) { const d = new THREE.Group(), dm = new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.7 }); const W = (c.def && c.def.W) || 1.8; const pnl = new THREE.Mesh(new THREE.BoxGeometry(W * 0.9, 0.22, 0.5), dm); pnl.position.set(0, (c.roof || 1.3) - 0.72, -0.66); d.add(pnl); const wh = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.022, 8, 24), dm); wh.position.set(-0.36, (c.roof || 1.3) - 0.62, -0.34); wh.rotation.x = -0.35; d.add(wh);
      const L = (c.def && c.def.L) || 4.4, hood = new THREE.Mesh(new THREE.BoxGeometry(W * 0.95, 0.06, L * 0.36), new THREE.MeshPhysicalMaterial({ color: c.color, metalness: 0.5, roughness: 0.3, clearcoat: 1 })); hood.position.set(0, (c.roof || 1.3) - 0.66, -0.62 - L * 0.18 - 0.25); d.add(hood);
      for (const sx of [-1, 1]) { const pil = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.75, 0.07), dm); pil.position.set(sx * W * 0.46, (c.roof || 1.3) - 0.3, -0.55); pil.rotation.x = -0.45; d.add(pil); }
      const rf = new THREE.Mesh(new THREE.BoxGeometry(W * 0.95, 0.05, 1.6), dm); rf.position.set(0, (c.roof || 1.3) + 0.02, 0.15); d.add(rf);
      c.obj.add(d); c.dash = d; }
    c.dash.visible = true;
    if (!c.fppHidden) { c.fppHidden = true; for (const ch of c.obj.children) if (ch !== c.dash && ch !== headLight && ch !== headTarget) { ch.userData.fppVis = ch.visible; ch.visible = false; } }
  } else {
    camDragT -= dt; const p = player.obj.position, H = 1.66;
    const bob = (player.cur === 'Walk' ? 0.035 : player.cur === 'Run' ? 0.06 : 0) * Math.sin(simT * (player.cur === 'Run' ? 13 : 8.5));
    eye.set(p.x, p.y + H + bob + (PLAYER_RIDE ? (PLAYER_RIDE.r.type === 'hul' ? 0.17 : PLAYER_RIDE.r.type === 'kuki' ? 0.35 : -0.05) : 0), p.z); const f = fwd(camYaw); eye.x += f.x * 0.12; eye.z += f.z * 0.12;
    if (!PLAYER_RIDE && !inside) player.heading = camYaw;
  }
  restoreCars(c);
  camera.position.copy(eye);
  const cp = Math.cos(camPitch), d = fwd(camYaw); camera.lookAt(eye.x + d.x * cp, eye.y + Math.sin(camPitch), eye.z + d.z * cp);
  player.model.visible = false; if (gunMesh) gunMesh.visible = false; if (FP_GUN) FP_GUN.visible = armed && !c;
  const fov = 72 + (c ? Math.min(Math.abs(c.speed), 40) * 0.3 : 0); if (Math.abs(camera.fov - fov) > 0.1) { camera.fov += (fov - camera.fov) * 0.1; camera.updateProjectionMatrix(); }
  const tgt = playerPos(), ld = sun.userData.dir || sunDir; sun.position.set(tgt.x + ld.x * 300, tgt.y + ld.y * 300, tgt.z + ld.z * 300); sun.target.position.set(tgt.x, tgt.y, tgt.z);
  sky.position.copy(camera.position);
}
// pistolet widoczny w kadrze
let FP_GUN = null;
function makeFpGun() { const g = new THREE.Group(), m = new THREE.MeshStandardMaterial({ color: 0x1a1a1c, metalness: 0.7, roughness: 0.35 }); const sl = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.05, 0.24), m); g.add(sl); const gr = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.12, 0.06), m); gr.position.set(0, -0.07, 0.07); gr.rotation.x = 0.25; g.add(gr); const hand = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.09, 0.11), new THREE.MeshStandardMaterial({ color: 0x8a5a40, roughness: 0.8 })); hand.position.set(0, -0.09, 0.1); g.add(hand); g.position.set(0.18, -0.17, -0.42); g.visible = false; g.add(muzzle); muzzle.position.set(0, 0, -0.2); camera.add(g); scene.add(camera); return g; }
function updateCamera(dt) {
  if (window.gta && gta.free) { camera.position.set(...gta.free[0]); camera.lookAt(...gta.free[1]); sky.position.copy(camera.position); return; }
  const inCar = !!player.car, tgt = playerPos();
  if (inCar && camDragT <= 0 && Math.abs(player.car.speed) > 1.5) camYaw += wrap(player.car.heading - camYaw) * Math.min(1, 3 * dt);
  camDragT -= dt;
  let dist = inCar ? 9 : 5; const hgt = inCar ? 3.6 : 2.4;
  const back = fwd(camYaw).negate();
  const t = segHit(tgt.x, tgt.z, tgt.x + back.x * dist, tgt.z + back.z * dist);
  if (t < 1) dist = Math.max(1.4, dist * t - 0.6);
  const want = new THREE.Vector3(tgt.x + back.x * dist, tgt.y + hgt, tgt.z + back.z * dist);
  want.y = Math.max(want.y, terrainY(want.x, want.z) + 1.2);
  camPos.lerp(want, 1 - Math.exp(-10 * dt));
  camLook.lerp(new THREE.Vector3(tgt.x, tgt.y + (inCar ? 1.2 : 1.5), tgt.z), 1 - Math.exp(-14 * dt));
  camera.position.copy(camPos); camera.lookAt(camLook);
  const fov = 65 + (inCar ? Math.min(Math.abs(player.car.speed), 40) * 0.35 : 0);
  if (Math.abs(camera.fov - fov) > 0.1) { camera.fov += (fov - camera.fov) * 0.1; camera.updateProjectionMatrix(); }
  const ld = sun.userData.dir || sunDir; sun.position.set(tgt.x + ld.x * 300, tgt.y + ld.y * 300, tgt.z + ld.z * 300); sun.target.position.set(tgt.x, tgt.y, tgt.z);
  sky.position.copy(camera.position);
}

// ---- minimapa (gotowy obraz calej mapy) ----
let mapImg;
function buildMinimap() {
  const s = 1 / Q.mapScale, W = Math.ceil((BX1 - BX0) * s), H = Math.ceil((BZ1 - BZ0) * s);
  mapImg = document.createElement('canvas'); mapImg.width = W; mapImg.height = H;
  const g = mapImg.getContext('2d');
  g.setTransform(s, 0, 0, s, -BX0 * s, -BZ0 * s);
  g.fillStyle = '#39443a'; g.fillRect(BX0, BZ0, BX1 - BX0, BZ1 - BZ0);
  const poly = (rings, col) => { g.fillStyle = col; g.beginPath(); for (const r of rings) { g.moveTo(r[0], r[1]); for (let i = 2; i < r.length; i += 2) g.lineTo(r[i], r[i + 1]); g.closePath(); } g.fill('evenodd'); };
  for (const gr of MAP.green) poly(gr.slice(1).map(XY), ['#3f6b35', '#2f5a2a', '#3d5a3a', '#4a7a3a'][gr[0]]);
  for (const w of MAP.water) poly(w.map(XY), '#3a6fa0');
  for (const b of MAP.b) poly(b.slice(6).map(XY), '#5e6660');
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (const [cls, wdm, , , idx] of MAP.w) {
    if (cls >= 5) continue;
    g.strokeStyle = cls <= 1 ? '#f0d68a' : '#d8d8d4'; g.lineWidth = Math.max(wdm / 10, 4);
    g.beginPath(); g.moveTo(NX[idx[0]], NZ[idx[0]]); for (let i = 1; i < idx.length; i++) g.lineTo(NX[idx[i]], NZ[idx[i]]); g.stroke();
  }
}
const mm = $('minimap').getContext('2d');
function drawMinimap() {
  const S = 180, s = 0.55, p = playerPos(), c = Math.cos(camYaw), sn = Math.sin(camYaw);
  mm.setTransform(1, 0, 0, 1, 0, 0); mm.fillStyle = '#39443a'; mm.fillRect(0, 0, S, S);
  mm.setTransform(s * c, s * sn, -s * sn, s * c, S / 2 - s * (p.x * c - p.z * sn), S / 2 - s * (p.x * sn + p.z * c));
  mm.drawImage(mapImg, BX0, BZ0, BX1 - BX0, BZ1 - BZ0);
  const dot = (x, z, r, col) => { mm.fillStyle = col; mm.beginPath(); mm.arc(x, z, r, 0, 7); mm.fill(); };
  for (const ci of cashItems) dot(ci.position.x, ci.position.z, 4, '#2ecc40');
  for (const car of cars) if (car.kind === 'police') dot(car.obj.position.x, car.obj.position.z, 6, Math.sin(performance.now() / 120) > 0 ? '#ff2222' : '#2255ff');
  dot(marker.position.x, marker.position.z, 9, '#ffd400');
  for (const b of MBLIP) { dot(b.x, b.z, 10, b.bg); mm.save(); mm.translate(b.x, b.z); mm.rotate(-camYaw); mm.fillStyle = b.type === 'taxi' ? '#111' : '#fff'; mm.font = 'bold 15px Arial'; mm.textAlign = 'center'; mm.textBaseline = 'middle'; mm.fillText(b.letter, 0, 1); mm.restore(); }
  if (MIS && MIS.type === 'race') { const n = MIS.path[MIS.cps[MIS.cp]]; if (n !== undefined) dot(NX[n], NZ[n], 9, '#ff2020'); }
  if (MIS && MIS.type === 'taxi') dot(MIS.tx, MIS.tz, 9, MIS.stage === 'pickup' ? '#40ff70' : '#ffd400');
  extMinimap(dot);
  if (KOMIS) { dot(KOMIS.x, KOMIS.z, 10, '#1e5ad8'); mm.save(); mm.translate(KOMIS.x, KOMIS.z); mm.rotate(-camYaw); mm.fillStyle = '#fff'; mm.font = 'bold 15px Arial'; mm.textAlign = 'center'; mm.textBaseline = 'middle'; mm.fillText('K', 0, 1); mm.restore(); }
  mm.setTransform(1, 0, 0, 1, 0, 0);
  let gx = marker.position.x, gz = marker.position.z;
  if (MIS && MIS.type === 'taxi') { gx = MIS.tx; gz = MIS.tz; } else if (MIS && MIS.type === 'race') { const n = MIS.path[MIS.cps[Math.min(MIS.cp, MIS.cps.length - 1)]]; gx = NX[n]; gz = NZ[n]; } else if (MIS && MIS.type === 'order' && KOMIS) { gx = KOMIS.x; gz = KOMIS.z; }
  { const eg = extGoal(); if (eg) { gx = eg[0]; gz = eg[1]; } }
  const dx = gx - p.x, dz = gz - p.z, sx = s * (dx * c - dz * sn), sy = s * (dx * sn + dz * c);
  if (Math.hypot(sx, sy) > S / 2 - 8) { const a = Math.atan2(sy, sx); dot(S / 2 + Math.cos(a) * (S / 2 - 10), S / 2 + Math.sin(a) * (S / 2 - 10), 6, '#ffd400'); }
  const ph = (player.car ? player.car.heading : player.heading) - camYaw;
  mm.translate(S / 2, S / 2); mm.rotate(-ph);
  mm.fillStyle = '#fff'; mm.strokeStyle = '#000'; mm.lineWidth = 2;
  mm.beginPath(); mm.moveTo(0, -9); mm.lineTo(6, 7); mm.lineTo(-6, 7); mm.closePath(); mm.fill(); mm.stroke();
  mm.setTransform(1, 0, 0, 1, 0, 0);
}


// ================= RADIO (w aucie i w domach) =================
// stacje jak w GTA: kazda gra caly czas "na zywo" (po powrocie leci dalej); tylko wbudowana muzyka
const STATIONS = [
  { id: 'blokowisko', name: 'Radio Blokowisko 97.3', sub: 'hip-hop z osiedla', files: ['blokowisko-lofi-jam', 'blokowisko-lofi-hip-hop', 'blokowisko-piano-hip-hop'] },
  { id: 'disco', name: 'Disco Varsavia FM', sub: 'parkiet do rana', files: ['disco-funky-house', 'disco-funky-disco', 'disco-electro-opening'] },
  { id: 'rock', name: 'Rock Praga 101', sub: 'gitary z prawego brzegu', files: ['rock-fight-for-better-future', 'rock-action-track', 'rock-funked-up'] },
  { id: 'nocna', name: 'Nocna Jazda FM', sub: 'synthwave na Wisłostradę', files: ['nocna-midnight-cruiser', 'nocna-drive'] },
  { id: 'parodia', name: 'Radio Parodia 69.0', sub: 'twoje piosenki (tylko na tym komputerze)', files: [], local: true },
  { id: 'off', name: 'Radio wyłączone', sub: '', files: [] },
];
// stacja z wlasnymi piosenkami: pliki dodaje skrypt dodaj_radio.sh do radio/parodia (nie trafiaja na GitHuba)
fetch('radio/parodia/lista.json').then(r => r.ok ? r.json() : []).then(L => { const S = STATIONS.find(x => x.id === 'parodia'); S.files = (L || []).map(f => 'parodia/' + f); S.names = L; renderRadioMenu(); }).catch(() => { });
const stationOn = S => S.id === 'off' || S.files.length > 0;
const RADIO = { audio: new Audio(), st: 0, playing: null, durs: {}, nameT: 0 };
RADIO.audio.preload = 'auto'; RADIO.audio.loop = false;
try { const v = localStorage.getItem('gta7_radio'); if (v !== null) RADIO.st = clamp(+v, 0, STATIONS.length - 1); } catch (e) { }
function stationTracks(S) { return S.files.map(f => ({ url: `radio/${encodeURI(f)}.mp3`, name: f.replace(/^parodia\//, '').replace(/^[a-z]+-/, '').replace(/[-_]/g, ' ') })); }
// ktory utwor i ktora sekunda "leci teraz" (czas wspolny dla calej gry)
function radioNow(S) {
  const tr = stationTracks(S); if (!tr.length) return null;
  const durs = tr.map(t => RADIO.durs[t.url] || 150), total = durs.reduce((a, b) => a + b, 0);
  let t = (performance.now() / 1000 + S.id.length * 37) % total, i = 0;
  while (t > durs[i]) { t -= durs[i]; i++; }
  return { ...tr[i], t };
}
function radioShowName() { const S = STATIONS[RADIO.st], el = $('radioname'); el.innerHTML = S.name + (S.sub ? `<small>${S.sub}</small>` : ''); el.style.opacity = 1; RADIO.nameT = 2.8; }
function radioNext(dir = 1) { do { RADIO.st = (RADIO.st + dir + STATIONS.length) % STATIONS.length; } while (!stationOn(STATIONS[RADIO.st]));
  try { localStorage.setItem('gta7_radio', RADIO.st); } catch (e) { } RADIO.playing = null; radioShowName(); radioStatic(); renderRadioMenu(); }
let radioCtx = null;
function radioStatic() { try { radioCtx = radioCtx || new AudioContext(); const n = radioCtx.sampleRate * 0.25, b = radioCtx.createBuffer(1, n, radioCtx.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * 0.25 * (1 - i / n);
  const s = radioCtx.createBufferSource(); s.buffer = b; s.connect(radioCtx.destination); s.start(); } catch (e) { } }
// gra w aucie (glosno) i w budynkach (ciszej, stacja zalezy od miejsca); nie w intrze i nie na ulicy
function updateRadio(dt) {
  const A = RADIO.audio;
  if (RADIO.nameT > 0) { RADIO.nameT -= dt; if (RADIO.nameT <= 0) $('radioname').style.opacity = 0; }
  const where = INTRO ? null : player.car ? 'car' : inside ? 'in' : null;
  if (where === 'in' && RADIO.where !== 'in' && inside.radio) { const k = STATIONS.findIndex(S => S.id === inside.radio); if (k >= 0 && STATIONS[RADIO.st].id !== 'off') { RADIO.st = k; RADIO.playing = null; radioShowName(); } }
  if (where && where !== RADIO.where && STATIONS[RADIO.st].id !== 'off') radioShowName();
  RADIO.where = where;
  const S = STATIONS[RADIO.st];
  if (!where || S.id === 'off') { if (!A.paused) A.pause(); RADIO.playing = null; return; }
  const vol = (where === 'car' ? 0.75 : 0.35) * (adOn ? 0.15 : 1); A.volume += (vol - A.volume) * Math.min(1, dt * 3);
  const now = radioNow(S); if (!now) { if (!A.paused) A.pause(); return; }
  if (RADIO.playing !== now.url) {
    RADIO.playing = now.url; A.src = now.url;
    A.onloadedmetadata = () => { if (isFinite(A.duration)) RADIO.durs[now.url] = A.duration; const n2 = radioNow(S); if (n2 && n2.url === now.url) A.currentTime = Math.min(n2.t, Math.max(0, A.duration - 1)); };
    A.onended = () => { RADIO.playing = null; };
    A.play().catch(() => { });
  } else if (A.paused) A.play().catch(() => { });
}
function renderRadioMenu() {
  const L = $('radiolist'); if (!L) return; L.innerHTML = '';
  STATIONS.forEach((S, i) => { if (!stationOn(S)) return; const b = document.createElement('button'); b.textContent = S.name; if (i === RADIO.st) b.className = 'on';
    b.onclick = () => { RADIO.st = i; try { localStorage.setItem('gta7_radio', i); } catch (e) { } RADIO.playing = null; radioShowName(); renderRadioMenu(); }; L.appendChild(b); });
}
function openRadioMenu(open) { const m = $('radiomenu'); if (!m) return; m.style.display = open ? 'block' : 'none'; if (open) renderRadioMenu(); }
{
  $('radiobtn').addEventListener('click', e => { e.preventDefault(); openRadioMenu($('radiomenu').style.display !== 'block'); });
  $('radioclose').addEventListener('click', () => openRadioMenu(false));
  addEventListener('keydown', e => { if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName)) return; if (e.code === 'KeyR' && !e.repeat && !INTRO) radioNext(e.shiftKey ? -1 : 1); if (e.code === 'KeyM' && !e.repeat && !INTRO) openRadioMenu($('radiomenu').style.display !== 'block'); });
}

// ================= dzien i noc + automatyczna ekspozycja =================
let tod = 17.5;                         // godzina w grze; 1 godzina = 1 minuta
let night = 0, envT = 0, lastDayF = -1;
const C_DAY = new THREE.Color(0xc9c3b8), C_SET = new THREE.Color(0xd99a6c), C_NIGHT = new THREE.Color(0x0b1220);
const SUN_DAY = new THREE.Color(0xfff2e0), SUN_SET = new THREE.Color(0xff9a50), MOON = new THREE.Color(0x8ea6e0);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
addEventListener('keydown', e => { if (INTRO && ['Space', 'Enter', 'Escape'].includes(e.code)) { endIntro(); return; } if (e.code === 'KeyT') tod = (tod + 1) % 24; });
const lampMats = [];
// niebo ze zdjec (Poly Haven, CC0): osobne na dzien i na noc
const SKYTEX = {};
for (const [k, f] of [['day', 'niebo_dzien'], ['night', 'niebo_noc']]) texLoader.load(`textures/${f}.jpg`, t => { t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace; SKYTEX[k] = t; });
function updateDayNight(dt) {
  tod = (tod + dt / 60) % 24;
  const elev = 52 * Math.sin((tod - 6) / 24 * Math.PI * 2), az = 180 + (tod - 12) * 15;
  sunDir.setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - elev), THREE.MathUtils.degToRad(az));
  sky.material.uniforms.sunPosition.value.copy(sunDir);
  const dayF0 = smooth(-7, 9, elev); sky.material.uniforms.uNight.value = envSky.material.uniforms.uNight.value = smooth(0.25, 1, 1 - dayF0);
  const dayF = smooth(-7, 9, elev), setF = clamp(1 - Math.abs(elev - 4) / 14, 0, 1);
  night = 1 - dayF;
  // slonce w dzien, ksiezyc w nocy (to samo swiatlo, zeby nie przebudowywac cieni)
  if (elev > -2) { sun.color.copy(SUN_DAY).lerp(SUN_SET, setF); sun.intensity = 2.4 * smooth(-2, 10, elev); }
  else { sun.color.copy(MOON); sun.intensity = 0.35 * smooth(-2, -12, elev); }
  sun.userData.dir = elev > -2 ? sunDir : sunDir.clone().negate().setY(Math.abs(sunDir.y) + 0.4).normalize();
  hemi.intensity = 0.2 + 0.25 * dayF; if (dayF < 0.5) hemi.color.setRGB(0.55, 0.5, 0.62);
  hemi.color.setRGB(0.55 + 0.25 * dayF, 0.6 + 0.23 * dayF, 0.8 + 0.14 * dayF);
  const fog = C_NIGHT.clone().lerp(C_DAY, dayF).lerp(C_SET, setF * 0.6);
  scene.fog.color.copy(fog);
  // okna, sklepy, latarnie, swiatla aut
  const nightOn = night > 0.5;
  for (const list of FMATS) for (const m of list) { m.emissiveIntensity = 0.25 + 1.5 * night; const want = nightOn ? m.userData.fac.emN : m.userData.fac.em; if (m.emissiveMap !== want) { m.emissiveMap = want; } }
  M.shop.emissiveIntensity = 0.3 + 2.0 * night; if (gradePass) gradePass.uniforms.uNight.value = night; if (SHOPS && !M.signs.map) { M.signs.map = M.signs.emissiveMap = signAtlas(); M.signs.needsUpdate = true; } M.signs.emissiveIntensity = 0.35 + 1.8 * night;
  for (const m of [M.road1, M.road2, M.asph]) { m.roughness = 0.9 - 0.5 * smooth(0.3, 0.9, night); m.envMapIntensity = 0.45 + 0.9 * night; }
  if (SKYTEX.day && SKYTEX.night) {
    sky.visible = false;
    const useNight = dayF < 0.3; scene.background = useNight ? SKYTEX.night : SKYTEX.day;
    scene.backgroundIntensity = useNight ? 0.6 : 0.25 + 0.85 * smooth(0.3, 0.9, dayF);
  }
  for (const m of lampMats) { if (m.userData.pool) m.opacity = 0.85 * smooth(0.35, 0.8, night); else m.emissiveIntensity = 0.1 + 4 * smooth(0.3, 0.8, night); }
  HEAD_MAT.emissiveIntensity = 0.2 + 3 * night; TAIL_MAT.emissiveIntensity = 0.3 + 2.5 * night;
  headLight.intensity = 60 * smooth(0.4, 0.9, night);
  // odbicia otoczenia - co jakis czas od nowa
  envT -= dt;
  if (envT <= 0 && Math.abs(dayF - lastDayF) > 0.02) { bakeEnv(dayF); lastDayF = dayF; envT = 6; }
  const hh = Math.floor(tod), mi = Math.floor((tod - hh) * 60);
  $('clock').textContent = String(hh).padStart(2, '0') + ':' + String(mi).padStart(2, '0');
}
// automatyczna ekspozycja: mierzy jasnosc obrazu i dopasowuje (jak oko)
let aeT = 0, exposure = 0.75;
const aeBuf = new Uint8Array(256 * 4);
function autoExposure(dt) {
  aeT -= dt;
  if (aeT <= 0) {
    aeT = 0.35;
    const gl = renderer.getContext(), W = gl.drawingBufferWidth, H = gl.drawingBufferHeight;
    let sum = 0, n = 0;
    for (const fy of [0.3, 0.5, 0.7]) {
      const w = Math.min(256, W);
      gl.readPixels(Math.floor((W - w) / 2), Math.floor(H * fy), w, 1, gl.RGBA, gl.UNSIGNED_BYTE, aeBuf);
      for (let i = 0; i < w; i += 2) { const r = aeBuf[i * 4] / 255, g = aeBuf[i * 4 + 1] / 255, b = aeBuf[i * 4 + 2] / 255; sum += 0.2126 * r * r + 0.7152 * g * g + 0.0722 * b * b; n++; }
    }
    const avg = Math.max(0.002, sum / n), target = 0.16 * (0.5 + 0.5 * (1 - night));
    autoExposure.want = clamp(exposure * Math.sqrt(target / avg), 0.35, 2.2);
  }
  if (autoExposure.want) exposure *= Math.pow(autoExposure.want / exposure, Math.min(1, dt * 1.2));
  renderer.toneMappingExposure = exposure;
}

// ---- latarnie wzdluz ulic ----
function buildLamps() {
  const poolTex = canvasTex(128, 128, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    gr.addColorStop(0, 'rgba(255,200,130,0.9)'); gr.addColorStop(0.4, 'rgba(255,180,100,0.35)'); gr.addColorStop(1, 'rgba(255,160,80,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
  const poleMat = std({ color: 0x2c2f33, metalness: 0.6, roughness: 0.5 });
  const headMat = std({ color: 0x333333, emissive: 0xffd49a, emissiveIntensity: 0.1 });
  const poolMat = new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: true });
  poolMat.userData.pool = true; lampMats.push(headMat, poolMat);
  layer(poolMat, 10);
  const list = [];
  for (const [cls, wdm, ow, bridge, idx] of MAP.w) {
    if (cls > 3) continue;
    const hw = wdm / 20, step = cls <= 1 ? 26 : 32;
    let acc = Math.random() * step, side = 1;
    for (let i = 0; i < idx.length - 1; i++) {
      const a = idx[i], b = idx[i + 1], L = Math.hypot(NX[b] - NX[a], NZ[b] - NZ[a]); if (L < 0.5) continue;
      const dx = (NX[b] - NX[a]) / L, dz = (NZ[b] - NZ[a]) / L;
      while (acc < L) {
        const f = acc / L, rx = -dz * side, rz = dx * side;
        const x = NX[a] + dx * acc + rx * (hw + 1.6), z = NZ[a] + dz * acc + rz * (hw + 1.6), y = bridge ? NY[a] + (NY[b] - NY[a]) * f : terrainY(x, z);
        list.push([x, y, z, Math.atan2(rx, rz)]);
        acc += step; side = cls <= 1 ? side : -side;
      }
      acc -= L;
    }
  }
  const use = shuffle(list.filter(l => !inKomis(l[0], l[2], 1))).slice(0, MOBILE ? 2500 : 9000);
  const groups = new Map();
  for (const l of use) { const k = Math.floor(l[0] / VCH) + '|' + Math.floor(l[2] / VCH); let g = groups.get(k); if (!g) groups.set(k, g = []); g.push(l); }
  const poleGeo = new THREE.CylinderGeometry(0.07, 0.11, 7, 6).translate(0, 3.5, 0);
  const headGeo = new THREE.BoxGeometry(0.35, 0.16, 1.6).translate(0, 7, -0.6);
  const poolGeo = new THREE.PlaneGeometry(16, 16).rotateX(-Math.PI / 2);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1), v = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  for (const g of groups.values()) job(g[0][0], g[0][2], () => {
    const pole = new THREE.InstancedMesh(poleGeo, poleMat, g.length), head = new THREE.InstancedMesh(headGeo, headMat, g.length), pool = new THREE.InstancedMesh(poolGeo, poolMat, g.length);
    g.forEach(([x, y, z, r], i) => {
      q.setFromAxisAngle(up, r);
      m.compose(v.set(x, y, z), q, s); pole.setMatrixAt(i, m); head.setMatrixAt(i, m);
      const f = fwd(r); m.compose(v.set(x + f.x * 2.5, y + 0.2, z + f.z * 2.5), q, s); pool.setMatrixAt(i, m);
    });
    pole.castShadow = true;
    for (const im of [pole, head, pool]) { im.computeBoundingSphere(); scene.add(im); }
  });
}


// ================= polskie auta (budowane z profili) =================
const CAR_DEFS = {
  // ---- wspolczesne auta (najpopularniejsze w Polsce: Corolla, Octavia, Sportage) ----
  corolla: { name: 'Toyota Corolla Hybrid', modern: true, L: 4.37, W: 1.79, r: 0.33, axF: 1.36, axR: -1.28,
    low: [[2.18, 0.36], [2.2, 0.6], [1.95, 0.75], [1.2, 0.87], [-1.9, 0.93], [-2.16, 0.85], [-2.2, 0.45]],
    cab: [[1.15, 0.87], [0.25, 1.39], [-1.3, 1.43], [-2.05, 0.96]],
    vmax: 50, acc: 11, steer: 2.0, price: 72000, cols: [0xf2f2f0, 0x1a1a1c, 0x9aa0a8, 0x3a3f46, 0x6a0f14, 0x1f3a6a], gloss: 0.9, tag: 'HYBRYDA! PALI 4 LITRY!' },
  octavia: { name: 'Škoda Octavia III kombi', modern: true, L: 4.69, W: 1.81, r: 0.33, axF: 1.45, axR: -1.33,
    low: [[2.34, 0.38], [2.36, 0.62], [2.1, 0.78], [1.3, 0.92], [-2.15, 0.98], [-2.32, 0.9], [-2.36, 0.45]],
    cab: [[1.25, 0.92], [0.35, 1.44], [-1.95, 1.47], [-2.28, 0.99]],
    vmax: 52, acc: 11, steer: 1.9, price: 45000, cols: [0xd8d8d6, 0x111214, 0x6a7078, 0x1d2f52, 0x5a5f66], gloss: 0.8, tag: 'SALON POLSKA, FAKTURA!' },
  sportage: { name: 'Kia Sportage', modern: true, L: 4.52, W: 1.86, r: 0.37, axF: 1.38, axR: -1.3,
    low: [[2.26, 0.5], [2.28, 0.84], [2.0, 0.99], [1.35, 1.09], [-2.1, 1.13], [-2.25, 1.06], [-2.27, 0.55]],
    cab: [[1.3, 1.09], [0.45, 1.62], [-1.85, 1.66], [-2.2, 1.13]],
    vmax: 50, acc: 10, steer: 1.8, price: 85000, cols: [0xe8e8e6, 0x2b2e33, 0x8a9096, 0x4a5a48, 0x7a1a20], gloss: 0.85, tag: 'SUV! WYSOKO SIĘ SIEDZI!' },
  golf8: { name: 'VW Golf VIII', modern: true, L: 4.28, W: 1.79, r: 0.33, axF: 1.33, axR: -1.3,
    low: [[2.13, 0.36], [2.15, 0.64], [1.9, 0.78], [1.15, 0.89], [-1.95, 0.95], [-2.13, 0.88], [-2.15, 0.42]],
    cab: [[1.1, 0.89], [0.3, 1.42], [-1.6, 1.46], [-2.0, 0.97]],
    vmax: 52, acc: 12, steer: 2.1, price: 79000, cols: [0x1d3f8a, 0xf0f0ee, 0x16171a, 0x8a9096, 0xb01818], gloss: 0.85, tag: 'Z NIEMIEC, OPŁACONY!' },
  tesla: { name: 'Tesla Model 3', modern: true, ev: true, L: 4.69, W: 1.85, r: 0.34, axF: 1.45, axR: -1.42,
    low: [[2.34, 0.34], [2.36, 0.56], [2.05, 0.7], [1.2, 0.82], [-1.9, 0.92], [-2.32, 0.88], [-2.35, 0.42]],
    cab: [[1.15, 0.82], [0.2, 1.42], [-0.7, 1.44], [-2.1, 0.94]],
    vmax: 62, acc: 17, steer: 2.1, price: 109000, cols: [0xf4f4f4, 0x0f0f10, 0x9a1010, 0x1f3d7a, 0x7a7e84], gloss: 1, tag: 'ELEKTRYK! ZERO SPALIN!' },
  ducato: { name: 'Fiat Ducato (bus)', modern: true, L: 5.4, W: 2.05, r: 0.36, axF: 1.95, axR: -1.65,
    low: [[2.7, 0.45], [2.72, 1.0], [2.35, 1.16], [-2.7, 1.16], [-2.7, 0.45]],
    cab: [[2.35, 1.16], [1.8, 2.0], [1.2, 2.1], [1.2, 1.16]],
    box: [[1.2, 1.16], [1.2, 2.45], [-2.7, 2.45], [-2.7, 1.16]],
    vmax: 40, acc: 7, steer: 1.6, price: 69000, cols: [0xf2f2f0, 0xe6e6e4, 0x9aa0a8, 0x1f3a6a], gloss: 0.5, tag: 'DLA FIRMY! KURIERKA!' },
  // ---- starsze i klasyki ----
  passat: { name: 'VW Passat B5 kombi', L: 4.68, W: 1.74, r: 0.32, axF: 1.38, axR: -1.32,
    low: [[2.34, 0.35], [2.3, 0.68], [1.3, 0.86], [-2.2, 0.9], [-2.34, 0.82], [-2.34, 0.36]],
    cab: [[1.25, 0.86], [0.42, 1.43], [-2.05, 1.46], [-2.27, 0.92]],
    vmax: 55, acc: 12, steer: 1.9, price: 6900, cols: [0x9aa0a8, 0x1a1a1c, 0x2a3a5a, 0x5a5a5e, 0x6a1a1a], gloss: 0.6, tag: 'NIEMIEC PŁAKAŁ JAK SPRZEDAWAŁ!' },
  lanos: { name: 'Daewoo Lanos', L: 4.24, W: 1.68, r: 0.3, axF: 1.28, axR: -1.25,
    low: [[2.12, 0.34], [2.1, 0.66], [1.2, 0.82], [-1.45, 0.86], [-2.1, 0.86], [-2.12, 0.38]],
    cab: [[1.15, 0.82], [0.35, 1.38], [-0.8, 1.4], [-1.5, 0.88]],
    vmax: 46, acc: 10, steer: 2.0, price: 3500, cols: [0x6a8aa8, 0x2a2a2c, 0xd8d8d4, 0x7a2a3a, 0x4a7a4a], gloss: 0.5, tag: 'PIERWSZY WŁAŚCICIEL!' },
  polonez: { name: 'FSO Polonez Caro', L: 4.32, W: 1.65, r: 0.31, axF: 1.32, axR: -1.25,
    low: [[2.16, 0.34], [2.17, 0.64], [1.15, 0.79], [-1.6, 0.83], [-2.12, 0.78], [-2.16, 0.36]],
    cab: [[1.1, 0.79], [0.28, 1.32], [-0.6, 1.36], [-2.02, 0.85]],
    vmax: 42, acc: 9, steer: 1.9, price: 16000, cols: [0xb8b8b4, 0x7a1e1e, 0x1e3a6a, 0x2e2e30, 0x4a6a5a], gloss: 0.3, tag: 'KLASYK! YOUNGTIMER!' },
  maluch: { name: 'Fiat 126p „Maluch”', L: 3.05, W: 1.38, r: 0.27, axF: 0.95, axR: -0.98,
    low: [[1.52, 0.3], [1.53, 0.52], [1.38, 0.7], [0.65, 0.76], [-0.95, 0.79], [-1.45, 0.72], [-1.54, 0.5], [-1.5, 0.3]],
    cab: [[0.62, 0.76], [0.22, 1.24], [-0.72, 1.29], [-1.25, 0.79]],
    vmax: 30, acc: 7, steer: 2.3, price: 18000, cols: [0xd8b23a, 0xb02020, 0x2a6a3a, 0xe8e4d8, 0x3a5a9a], gloss: 0.2, chrome: true, tag: 'KLASYK! KOLEKCJONERSKI!' },
  ferrari: { name: 'Ferrari 458', L: 4.5, W: 1.95, ferrari: true, vmax: 62, acc: 18, steer: 1.9, price: 650000, cols: [0x9e1b1b, 0xd8b020, 0x111111], tag: 'PO JEDNYM PIŁKARZU!' },
  concept: { name: 'Concept GT', L: 4.36, W: 2.0, concept: true, vmax: 75, acc: 22, steer: 2.0, price: 450000, cols: [0x8a0c14, 0x0e0e10, 0xe8e8e8, 0x14306a], tag: 'JEDYNY TAKI W WARSZAWIE!' },
};
const TRAFFIC_MIX = [['corolla', 18], ['octavia', 18], ['sportage', 13], ['golf8', 12], ['tesla', 7], ['ducato', 8], ['passat', 9], ['lanos', 6], ['polonez', 3], ['maluch', 2], ['ferrari', 2], ['concept', 2]];
function randomModel() { let r = Math.random() * 100; for (const [m, w] of TRAFFIC_MIX) { if ((r -= w) < 0) return (m === 'concept' && !conceptTemplate) ? 'tesla' : m; } return 'corolla'; }
const GLASS = new THREE.MeshPhysicalMaterial({ color: 0x0e141a, metalness: 0.2, roughness: 0.05, envMapIntensity: 1.3, side: THREE.DoubleSide });
const TIRE = std({ color: 0x161616, roughness: 0.9 }), HUB = std({ color: 0xb4b4b4, metalness: 0.8, roughness: 0.3 });
const HUB_DARK = std({ color: 0x3a3c40, metalness: 0.9, roughness: 0.25 });
const TRIM = std({ color: 0x1c1c1c, roughness: 0.6 }), CHROME = std({ color: 0xd0d0d0, metalness: 1, roughness: 0.15 });
const WHEEL_GEO = new THREE.CylinderGeometry(1, 1, 0.22, 16).rotateZ(Math.PI / 2), HUB_GEO = new THREE.CylinderGeometry(0.6, 0.6, 0.235, 12).rotateZ(Math.PI / 2);
// profil boczny (x = dlugosc, przod na +x; y = wysokosc) -> bryla auta (przod na -Z)
function extrudeProfile(pts, width, mat, bevel) {
  const sh = new THREE.Shape(pts.map(p => new THREE.Vector2(p[0], p[1])));
  const d = Math.max(0.01, width - 2 * bevel);
  const g = new THREE.ExtrudeGeometry(sh, { depth: d, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel * 0.8, bevelSegments: 2, curveSegments: 3 });
  g.translate(0, 0, -d / 2); g.rotateY(Math.PI / 2);
  const m = new THREE.Mesh(g, mat); m.castShadow = true; return m;
}
function slopeGlass(A, B, width, c) {
  const mx = (A[0] + B[0]) / 2, my = (A[1] + B[1]) / 2, s = 0.9;
  const a = [mx + (A[0] - mx) * s, my + (A[1] - my) * s], b = [mx + (B[0] - mx) * s, my + (B[1] - my) * s];
  let nx = B[1] - A[1], ny = -(B[0] - A[0]); const l = Math.hypot(nx, ny); nx /= l; ny /= l;
  if (nx * (mx - c[0]) + ny * (my - c[1]) < 0) { nx = -nx; ny = -ny; }
  const o = 0.015, P = (x, y, z) => [z, y + ny * o, -(x + nx * o)];
  const v = [P(a[0], a[1], -width / 2), P(a[0], a[1], width / 2), P(b[0], b[1], width / 2), P(b[0], b[1], -width / 2)].flat();
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.computeVertexNormals();
  return new THREE.Mesh(g, GLASS);
}
function buildPolishCar(def, color) {
  const g = new THREE.Group();
  const body = new THREE.MeshPhysicalMaterial({ color, metalness: 0.3, roughness: 0.42, clearcoat: def.gloss, clearcoatRoughness: 0.25 });
  g.add(extrudeProfile(def.low, def.W, body, def.modern ? 0.11 : 0.06));
  g.add(extrudeProfile(def.cab, def.W - 0.2, body, 0.05));
  if (def.box) g.add(extrudeProfile(def.box, def.W, body, 0.05));
  const c = [def.cab.reduce((s, p) => s + p[0], 0) / def.cab.length, def.cab.reduce((s, p) => s + p[1], 0) / def.cab.length];
  g.add(extrudeProfile(def.cab.map(([x, y]) => [c[0] + (x - c[0]) * 0.86, c[1] + (y - c[1]) * 0.78]), def.W - 0.13, GLASS, 0));
  g.add(slopeGlass(def.cab[0], def.cab[1], def.W - 0.34, c));
  if (!def.box) g.add(slopeGlass(def.cab[2], def.cab[3], def.W - 0.34, c));
  const fy = def.low[0][1] + 0.08, ry = def.low[def.low.length - 1][1] + 0.08, bm = def.chrome ? CHROME : TRIM;
  if (def.modern) {   // LED-y, pasek swiatel z tylu, grill, lusterka, ciemne felgi
    const fz = -def.L / 2 - 0.05, rz = def.L / 2 + 0.05, hy0 = def.low[1][1] - 0.06;
    for (const sx of [-1, 1]) { const led = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.05, 0.05), HEAD_MAT); led.position.set(sx * (def.W / 2 - 0.36), hy0, fz); g.add(led); }
    const bar = new THREE.Mesh(new THREE.BoxGeometry(def.W - 0.2, 0.05, 0.05), TAIL_MAT); bar.position.set(0, def.low[def.low.length - 2][1] - 0.08, rz); g.add(bar);
    if (!def.ev) { const gr = new THREE.Mesh(new THREE.BoxGeometry(def.W * 0.5, 0.18, 0.06), TRIM); gr.position.set(0, def.low[0][1] + 0.2, fz + 0.01); g.add(gr); }
    const cy = def.cab[0][1] + 0.12, cz = -def.cab[0][0] + 0.1;
    for (const sx of [-1, 1]) { const mr = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.12, 0.1), body); mr.position.set(sx * (def.W / 2 + 0.06), cy, cz); g.add(mr); }
  }
  for (const [z, y] of [[-def.L / 2 - 0.03, fy], [def.L / 2 + 0.03, ry]]) { const b = new THREE.Mesh(new THREE.BoxGeometry(def.W + 0.04, 0.13, 0.14), bm); b.position.set(0, y, z); g.add(b); }
  const hy = def.low[1][1] - 0.1, ty = def.low[def.low.length - 2][1] - 0.12;
  for (const sx of [-1, 1]) {
    if (def.modern) continue;
    const hl = new THREE.Mesh(LIGHT_GEO, HEAD_MAT); hl.position.set(sx * (def.W / 2 - 0.3), hy, -def.L / 2 - 0.02); hl.scale.set(0.8, 1.6, 1); g.add(hl);
    const tl = new THREE.Mesh(LIGHT_GEO, TAIL_MAT); tl.position.set(sx * (def.W / 2 - 0.3), ty, def.L / 2 + 0.02); tl.scale.set(0.8, 1.3, 1); g.add(tl);
  }
  const wheels = [];
  for (const [ax, sx] of [[def.axF, -1], [def.axF, 1], [def.axR, -1], [def.axR, 1]]) {
    const w = new THREE.Group(); w.position.set(sx * (def.W / 2 - 0.07), def.r, -ax);
    const t = new THREE.Mesh(WHEEL_GEO, TIRE); t.scale.set(1, def.r, def.r); t.castShadow = true;
    const h = new THREE.Mesh(HUB_GEO, def.modern ? HUB_DARK : HUB); h.scale.set(1, def.r * 1.15, def.r * 1.15);
    w.add(t, h); g.add(w); wheels.push(w);
  }
  const roof = Math.max(...def.cab.map(p => p[1]), ...(def.box || []).map(p => p[1]));
  return { g, wheels, roof };
}
const policjaTex = canvasTex(512, 96, (g, w, h) => { g.clearRect(0, 0, w, h); g.fillStyle = '#fff'; g.font = 'bold 70px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('POLICJA', w / 2, h / 2 + 4); });
const policjaMat = new THREE.MeshBasicMaterial({ map: policjaTex, transparent: true, depthWrite: false });
function makeTrafficCar() { const m = randomModel(); return makeCar(pick(CAR_DEFS[m].cols), false, m); }

// ================= komis samochodowy =================
let KOMIS = null;
const KOMIS_LINES = ['Panie, Niemiec płakał jak sprzedawał!', 'Szwajcar trzymał pod kocem, słowo honoru!', 'Lakierowane tylko drzwi, od zarysowania. To się nie liczy jako wypadek!', 'Ja tu nic nie kręciłem. Licznik sam tak pokazuje.', 'Starszy Niemiec jeździł nim tylko w niedzielę do kościoła.', 'Bezwypadkowy, igła! Tylko raz dachował, ale delikatnie.', 'Silnik suchy jak pieprz, szefie.', 'Przebieg oryginalny, 98 tysięcy. Od nowości. Trzeci raz.', 'Zamiana? Biorę wszystko, nawet rower.', 'Kredyt bez BIK-u, na dowód!', 'Do poprawek lakierniczych, ale jeździ jak marzenie.', 'Klima do nabicia, ale to drobiazg.'];
const roadSegs = new Map();
function roadClear(x, z, margin) {
  const c = roadSegs.get(Math.floor(x / 24) * 100003 + Math.floor(z / 24)); if (!c) return true;
  for (const [a, b, hw] of c) {
    const ax = NX[a], az = NZ[a], ex = NX[b] - ax, ez = NZ[b] - az, l2 = ex * ex + ez * ez || 1, t = clamp(((x - ax) * ex + (z - az) * ez) / l2, 0, 1);
    if (Math.hypot(x - ax - ex * t, z - az - ez * t) < hw + margin) return false;
  }
  return true;
}
function insideBuilding(x, z) {   // liczenie przeciec promienia z krawedziami
  let n = 0; stamp++;
  for (let gx = Math.floor(x / CELL); gx <= Math.floor((x + 400) / CELL); gx++) {
    const c = edgeGrid.get(gx * 100003 + Math.floor(z / CELL)); if (!c) continue;
    for (const id of c) {
      if (edgeStamp[id] === stamp) continue; edgeStamp[id] = stamp;
      const az = EDGES[id * 4 + 1], bz = EDGES[id * 4 + 3];
      if ((az > z) === (bz > z)) continue;
      const ix = EDGES[id * 4] + (z - az) / (bz - az) * (EDGES[id * 4 + 2] - EDGES[id * 4]);
      if (ix > x && ix <= x + 400) n++;
    }
  }
  return n % 2 === 1;
}
function placeKomis(sx, sz) {
  for (const [a, b, cls, w] of CAR.edges) {
    if (cls > 4) continue;
    for (let gx = Math.floor((Math.min(NX[a], NX[b]) - 10) / 24); gx <= Math.floor((Math.max(NX[a], NX[b]) + 10) / 24); gx++)
      for (let gz = Math.floor((Math.min(NZ[a], NZ[b]) - 10) / 24); gz <= Math.floor((Math.max(NZ[a], NZ[b]) + 10) / 24); gz++) {
        const k = gx * 100003 + gz; let c = roadSegs.get(k); if (!c) roadSegs.set(k, c = []); c.push([a, b, w / 2]);
      }
  }
  for (let r = 50; r <= 420; r += 15) for (let k = 0; k < 24; k++) {
    const an = k / 24 * Math.PI * 2 + r * 0.1, cx = sx + Math.cos(an) * r, cz = sz + Math.sin(an) * r;
    const n = nearestNode(CAR, cx, cz, 60); if (n < 0 || !CAR.adj[n] || !CAR.adj[n].length) continue;
    const e = CAR.adj[n][0], rot = Math.atan2(NZ[e.to] - NZ[n], NX[e.to] - NX[n]);
    const ux = Math.cos(rot), uz = Math.sin(rot), vx = -uz, vz = ux;
    let ok = true, ymin = Infinity, ymax = -Infinity;
    for (let u = -19; u <= 19 && ok; u += 4) for (let v = -14; v <= 14 && ok; v += 4) {
      const x = cx + ux * u + vx * v, z = cz + uz * u + vz * v;
      if (waterAt(x, z) || !roadClear(x, z, 1.5) || pushOut(x, z, 2.5).hit || insideBuilding(x, z)) ok = false;
      const y = terrainY(x, z); ymin = Math.min(ymin, y); ymax = Math.max(ymax, y);
    }
    if (!ok || ymax - ymin > 3) continue;
    const front = Math.hypot(NX[n] - (cx + vx * 12), NZ[n] - (cz + vz * 12)) < Math.hypot(NX[n] - (cx - vx * 12), NZ[n] - (cz - vz * 12)) ? 1 : -1;
    KOMIS = { x: cx, z: cz, rot, ux, uz, vx, vz, y: ymax + 0.05, front, cars: [] };
    return;
  }
}
function inKomis(x, z, m = 3) {
  if (!KOMIS) return false;
  const dx = x - KOMIS.x, dz = z - KOMIS.z, u = dx * KOMIS.ux + dz * KOMIS.uz, v = dx * KOMIS.vx + dz * KOMIS.vz;
  return Math.abs(u) < 17 + m && Math.abs(v) < 12 + m;
}
function komisWorld(u, v) { return [KOMIS.x + KOMIS.ux * u + KOMIS.vx * v, KOMIS.z + KOMIS.uz * u + KOMIS.vz * v]; }
function textCanvas(w, h, draw) { const t = canvasTex(w, h, draw); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t; }
function buildKomis() {
  if (!KOMIS) return;
  const K = KOMIS, G = new THREE.Group(); G.position.set(K.x, K.y, K.z); G.rotation.y = -K.rot; scene.add(G);
  const f = K.front;
  const gravel = canvasTex(256, 256, (g, w, h) => { g.fillStyle = '#7d776c'; g.fillRect(0, 0, w, h); for (let i = 0; i < 9000; i++) { const v = 90 + Math.random() * 90; g.fillStyle = `rgb(${v},${v - 6},${v - 14})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); } });
  gravel.repeat.set(6, 4);
  const ground = new THREE.Mesh(new THREE.BoxGeometry(34, 4, 24), [std({ color: 0x777066 }), std({ color: 0x777066 }), std({ map: gravel, roughness: 1 }), std({ color: 0x555 }), std({ color: 0x777066 }), std({ color: 0x777066 })]);
  ground.position.y = -2; ground.receiveShadow = true; G.add(ground);
  const metal = std({ color: 0x2f4a32, metalness: 0.5, roughness: 0.5 });
  const addBox = (w, h, d, x, y, z, mat) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; G.add(m); return m; };
  // plot z brama od ulicy
  const fenceSides = [[-17, -12, 17, -12], [17, -12, 17, 12], [17, 12, -17, 12], [-17, 12, -17, -12]];
  for (const [ax, az, bx, bz] of fenceSides) {
    const len = Math.hypot(bx - ax, bz - az), n = Math.round(len / 3), front = Math.abs(az - f * 12) < 0.1 && Math.abs(bz - f * 12) < 0.1;
    for (let i = 0; i <= n; i++) { const x = ax + (bx - ax) * i / n, z = az + (bz - az) * i / n; if (front && Math.abs(x) < 5.4) continue; addBox(0.08, 1.4, 0.08, x, 0.7, z, metal); }
    const segs = front ? [[ax, -5.5 * Math.sign(bx - ax)], [5.5 * Math.sign(bx - ax), bx]] : null;
    for (const y of [0.45, 1.15]) {
      if (segs) for (const [p, q] of segs) addBox(Math.abs(q - p), 0.05, 0.05, (p + q) / 2, y, az, metal);
      else addBox(Math.abs(bx - ax) + 0.05, 0.05, Math.abs(bz - az) + 0.05, (ax + bx) / 2, y, (az + bz) / 2, metal);
    }
  }
  // szyld
  const signTex = textCanvas(1024, 256, (g, w, h) => {
    g.fillStyle = '#f2d21a'; g.fillRect(0, 0, w, h); g.strokeStyle = '#c81e1e'; g.lineWidth = 14; g.strokeRect(7, 7, w - 14, h - 14);
    g.fillStyle = '#c81e1e'; g.font = 'bold 112px Impact, Arial Black, sans-serif'; g.textAlign = 'center'; g.fillText('KOMIS AUTO-MIREX', w / 2, 125);
    g.fillStyle = '#111'; g.font = 'bold 38px Arial'; g.fillText('SPROWADZANE Z NIEMIEC • ZAMIANA • KREDYT', w / 2, 185); g.fillText('SKUP ZA GOTÓWKĘ • TEL. 600 *** ***', w / 2, 228);
  });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(10, 2.5), std({ map: signTex, emissiveMap: signTex, emissive: 0xffffff, emissiveIntensity: 0.15, side: THREE.DoubleSide }));
  sign.position.set(0, 4.6, f * 12.6); if (f < 0) sign.rotation.y = Math.PI; G.add(sign);
  for (const x of [-4.6, 4.6]) addBox(0.15, 5.8, 0.15, x, 2.9, f * 12.6, metal);
  // proporczyki
  const flagCols = [0xe02020, 0xf0d020, 0x2050d0, 0xf4f4f4, 0x20a040];
  const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.Float32BufferAttribute([-0.22, 0, 0, 0.22, 0, 0, 0, -0.45, 0], 3)); tri.computeVertexNormals();
  const flags = new THREE.InstancedMesh(tri, new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.8 }), 400);
  addBox(0.12, 7, 0.12, 0, 3.5, 0, metal);
  let fi = 0; const m4 = new THREE.Matrix4(), col = new THREE.Color();
  for (const [cx, cz] of [[-17, -12], [17, -12], [17, 12], [-17, 12]]) {
    const len = Math.hypot(cx, cz), n = Math.floor(len / 0.6);
    for (let i = 0; i < n && fi < 400; i++) {
      const t = i / n, x = cx * (1 - t), z = cz * (1 - t), y = 1.6 + (7 - 1.6) * t - Math.sin(t * Math.PI) * 0.8;
      m4.makeRotationY(Math.atan2(-cz, cx)).setPosition(x, y, z); flags.setMatrixAt(fi, m4); flags.setColorAt(fi++, col.setHex(flagCols[i % flagCols.length]));
    }
  }
  flags.count = fi; G.add(flags);
  // kontener biura
  const contTex = textCanvas(512, 256, (g, w, h) => {
    g.fillStyle = '#3d5e44'; g.fillRect(0, 0, w, h); for (let x = 0; x < w; x += 12) { g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(x, 0, 4, h); }
    g.fillStyle = '#cfe6ff'; g.fillRect(60, 70, 150, 90); g.fillStyle = '#ddd'; g.fillRect(300, 40, 110, 216); g.fillStyle = '#7a1010'; g.fillRect(300, 40, 110, 40);
    g.fillStyle = '#fff'; g.font = 'bold 34px Arial'; g.textAlign = 'center'; g.fillText('BIURO', 355, 72);
  });
  const cont = addBox(6, 2.6, 2.4, 11, 1.3, -f * 8.5, [std({ color: 0x3d5e44 }), std({ color: 0x3d5e44 }), std({ color: 0x2a2a2a }), std({ color: 0x2a2a2a }), std({ map: contTex }), std({ map: contTex })]);
  // halogeny
  for (const x of [-15, 15]) { addBox(0.12, 6, 0.12, x, 3, f * 10.5, metal); addBox(0.8, 0.3, 0.4, x, 6, f * 10.2, lampMats[0] || TRIM); }
  // kolizje: kontener i plot (bez bramy)
  const E = (au, av, bu, bv) => { const [ax, az] = komisWorld(au, av), [bx, bz] = komisWorld(bu, bv); addEdge(ax, az, bx, bz); };
  const cz0 = -f * 8.5;
  E(8, cz0 - 1.2, 14, cz0 - 1.2); E(14, cz0 - 1.2, 14, cz0 + 1.2); E(14, cz0 + 1.2, 8, cz0 + 1.2); E(8, cz0 + 1.2, 8, cz0 - 1.2);
  const fz = f * 12;
  E(-17, -fz, 17, -fz); E(17, -fz, 17, fz); E(-17, -fz, -17, fz); E(-17, fz, -5.5, fz); E(5.5, fz, 17, fz);
  edgeStamp = new Uint32Array(EDGES.length / 4 + 1);
  // auta na sprzedaz
  const models = ['octavia', 'corolla', 'golf8', 'sportage', 'tesla', 'ducato', 'passat', 'maluch', conceptTemplate ? 'concept' : 'ferrari'];
  models.forEach((m, i) => {
    const def = CAR_DEFS[m], u = -15.2 + i * 3.8, v = -f * 1.5, [x, z] = komisWorld(u, v);
    const c = makeCar(pick(def.cols), false, m); c.kind = 'forsale'; c.price = def.price;
    const dir = [K.vx * f, K.vz * f]; setCarPos(c, x, z, headingOf(dir[0], dir[1]));
    c.obj.position.y = K.y + 0.05;
    const tag = textCanvas(256, 160, (g, w, h) => {
      g.fillStyle = '#fff36a'; g.fillRect(0, 0, w, h); g.strokeStyle = '#111'; g.lineWidth = 6; g.strokeRect(3, 3, w - 6, h - 6);
      g.fillStyle = '#111'; g.textAlign = 'center'; g.font = 'bold 26px Arial'; g.fillText(def.name.replace(/„.*”/, '').trim().toUpperCase(), w / 2, 38);
      g.fillStyle = '#c81e1e'; g.font = 'bold 50px Impact, Arial Black, sans-serif'; g.fillText(def.price.toLocaleString('pl-PL') + ' zł', w / 2, 98);
      g.fillStyle = '#111'; g.font = 'bold 19px Arial'; g.fillText(def.tag, w / 2, 138);
    });
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tag, depthWrite: false })); sp.scale.set(2.3, 1.45, 1); sp.position.set(0, (def.ferrari ? 1.3 : 2.0) + 0.9, 0); c.obj.add(sp); c.tag = sp;
    K.cars.push(c);
  });
  // sprzedawca
  K.seller = npcHuman('man', 0xe8d0b0); const model = K.seller.root;
  const [px, pz] = komisWorld(7, -f * 7); model.position.set(px, K.y, pz); model.rotation.y = headingOf(K.vx * f, K.vz * f);
  scene.add(model);
}
function garage() { try { return JSON.parse(localStorage.getItem('gta7_garage') || '[]'); } catch (e) { return []; } }
function buyCar(c) {
  const def = c.def;
  if (money < c.price) { showMsg('Brakuje ' + (c.price - money).toLocaleString('pl-PL') + ' zł', 2, '#ff6b5a'); say('Pan Zdzisiu', 'Panie, za takie pieniądze to mogę dać choinkę zapachową.', 4); return; }
  addMoney(-c.price); c.kind = 'parked'; c.owned = true; c.obj.remove(c.tag);
  KOMIS.cars.splice(KOMIS.cars.indexOf(c), 1);
  const gar = garage(); gar.push({ m: c.model, c: c.color }); try { localStorage.setItem('gta7_garage', JSON.stringify(gar.slice(-5))); } catch (e) { }
  showMsg('KUPIONE: ' + def.name, 3, '#7ee07e'); say('Pan Zdzisiu', 'Dobry wybór, szefie! Niemiec płakał jak sprzedawał.');
}

// ================= wnetrza budynkow =================
let inside = null;
const EDGEB = [];                         // numer budynku dla kazdej krawedzi
function nearestEdge(x, z, r) {
  let best = -1, bd = r; stamp++;
  for (let gx = Math.floor((x - r) / CELL); gx <= Math.floor((x + r) / CELL); gx++) for (let gz = Math.floor((z - r) / CELL); gz <= Math.floor((z + r) / CELL); gz++) {
    const c = edgeGrid.get(gx * 100003 + gz); if (!c) continue;
    for (const id of c) {
      if (edgeStamp[id] === stamp) continue; edgeStamp[id] = stamp;
      const ax = EDGES[id * 4], az = EDGES[id * 4 + 1], ex = EDGES[id * 4 + 2] - ax, ez = EDGES[id * 4 + 3] - az, l2 = ex * ex + ez * ez || 1, t = clamp(((x - ax) * ex + (z - az) * ez) / l2, 0, 1);
      const d = Math.hypot(x - ax - ex * t, z - az - ez * t); if (d < bd) { bd = d; best = id; }
    }
  }
  return best;
}
function hashI(i) { return ((i * 2654435761) >>> 0) / 4294967296; }
// ---- sklepy z OpenStreetMap: kazdy punkt przypisany do najblizszej sciany budynku ----
let SHOPS = null; const SHOPB = new Map();
function assignShops() {
  if (!SHOPS) return;
  SHOPS.p.forEach((p, i) => { const sg = SHOPS.signs[p[2]], brand = !/^[A-ZĄĆĘŁŃÓŚŹŻ0-9 ]+$/.test(sg[0]); if (hashI(i * 17 + 5) > (brand ? 0.55 : 0.2)) return; const x = p[0] / 10, z = p[1] / 10, id = nearestEdge(x, z, 18); if (id < 0) return; const bi = EDGEB[id]; if (MAP.b[bi][1] > 10) return; if (MAP.b[bi][2] === 3 && hashI(i * 7) < 0.7) return; p.e = id; let l = SHOPB.get(bi); if (!l) SHOPB.set(bi, l = []); l.push(i); });
}
function hasShop(i) { return SHOPB.has(i) && MAP.b[i][0] > 28; }
function shopSignOf(bi) { const l = SHOPB.get(bi); if (!l || !SHOPS) return null; const sg = SHOPS.signs[SHOPS.p[l[0]][2]]; return { name: sg[0], bg: sg[1], fg: sg[2], cat: sg[3] }; }
// atlas szyldow (parodie marek jak w GTA + rodzaje sklepow)
let SIGN_ATLAS = null, SIGN_COLS = 4, SIGN_ROWS = 1;
function signAtlas() {
  if (SIGN_ATLAS) return SIGN_ATLAS;
  const n = SHOPS.signs.length; SIGN_ROWS = Math.ceil(n / SIGN_COLS);
  SIGN_ATLAS = canvasTex(SIGN_COLS * 512, SIGN_ROWS * 96, (g) => SHOPS.signs.forEach(([t, bg, fg], i) => {
    const x = (i % SIGN_COLS) * 512, y = Math.floor(i / SIGN_COLS) * 96;
    g.fillStyle = bg; g.fillRect(x, y, 512, 96); g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(x, y, 512, 10); g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x, y + 86, 512, 10);
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle'; let fs = 62; g.font = `bold ${fs}px Arial, Helvetica, sans-serif`; while (g.measureText(t).width > 470 && fs > 20) { fs -= 2; g.font = `bold ${fs}px Arial, Helvetica, sans-serif`; } g.fillText(t, x + 256, y + 50);
  }));
  SIGN_ATLAS.wrapS = SIGN_ATLAS.wrapT = THREE.ClampToEdgeWrapping; return SIGN_ATLAS;
}
function buildShopSign(i) {
  const p = SHOPS.p[i], id = p.e, bi = EDGEB[id];
  if (!hasShop(bi)) return;
  const ax = EDGES[id * 4], az = EDGES[id * 4 + 1], bx = EDGES[id * 4 + 2], bz = EDGES[id * 4 + 3], len = Math.hypot(bx - ax, bz - az); if (len < 2) return;
  const ux = (bx - ax) / len, uz = (bz - az) / len; let nx = uz, nz = -ux;
  let t = clamp(((p[0] / 10 - ax) * ux + (p[1] / 10 - az) * uz), 0, len);
  const w = Math.min(len - 0.4, 4.2); t = clamp(t, w / 2 + 0.2, len - w / 2 - 0.2);
  const cx = ax + ux * t, cz = az + uz * t; if (pipBuilding(bi, cx + nx * 0.8, cz + nz * 0.8)) { nx = -nx; nz = -nz; }
  const y = terrainY(cx + nx, cz + nz), o = 0.1, k = p[2], c0 = (k % SIGN_COLS) / SIGN_COLS, c1 = c0 + 1 / SIGN_COLS, r0 = 1 - (Math.floor(k / SIGN_COLS) + 1) / SIGN_ROWS, r1 = r0 + 1 / SIGN_ROWS;
  const mir = ux * nz - uz * nx < 0;                                // zeby napis nie byl lustrzany
  const L = [cx - ux * w / 2 + nx * o, cz - uz * w / 2 + nz * o], Rr = [cx + ux * w / 2 + nx * o, cz + uz * w / 2 + nz * o];
  const [A, B] = mir ? [Rr, L] : [L, Rr];
  quad(bucket(M.signs, cx, cz), [A[0], y + 3.45, A[1]], [B[0], y + 3.45, B[1]], [B[0], y + 4.25, B[1]], [A[0], y + 4.25, A[1]], nx, 0, nz, [c0, r0, c1, r0, c1, r1, c0, r1]);
  // daszek nad szyldem (gleboki pasek)
}
function interiorType(bi) { if (bi === undefined || bi < 0 || !MAP.b[bi]) return null; const k = MAP.b[bi][2]; if (hasShop(bi)) return 'shop'; if (k === 0) return 'house'; if (k === 2 || k === 4) return 'office'; return 'flat'; }
const INT_NAMES = { shop: 'Wejdź do sklepu', office: 'Wejdź do biurowca', flat: 'Wejdź do bloku (mieszkanie)', house: 'Wejdź do domu' };
let ITX = null;
function intTextures() {
  if (ITX) return ITX;
  const T = (w, h, fn, rx = 1, ry = 1) => { const t = canvasTex(w, h, fn); t.repeat.set(rx, ry); return t; };
  ITX = {
    tiles: T(256, 256, (g, w, h) => { for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { g.fillStyle = (i + j) % 2 ? '#d8d8d2' : '#b8b8b0'; g.fillRect(i * 64, j * 64, 64, 64); } g.strokeStyle = 'rgba(0,0,0,0.25)'; for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * 64, 0); g.lineTo(i * 64, h); g.moveTo(0, i * 64); g.lineTo(w, i * 64); g.stroke(); } }),
    lastryko: T(256, 256, (g, w, h) => { g.fillStyle = '#9a948a'; g.fillRect(0, 0, w, h); for (let i = 0; i < 5000; i++) { g.fillStyle = pick(['#6a645a', '#c8c0b0', '#3a3630', '#b09070', '#e8e0d0']); g.fillRect(Math.random() * w, Math.random() * h, 2 + Math.random() * 3, 2 + Math.random() * 3); } }),
    lamperia: T(256, 256, (g, w, h) => { g.fillStyle = '#ece8dc'; g.fillRect(0, 0, w, h); g.fillStyle = '#4a7a6a'; g.fillRect(0, h * 0.5, w, h * 0.5); g.fillStyle = '#2e4e44'; g.fillRect(0, h * 0.5 - 4, w, 4); noise(g, w, h, 2000, 0.05); }),
    parquet: T(256, 256, (g, w, h) => { for (let y = -32; y < h + 32; y += 16) for (let x = -64; x < w + 64; x += 32) { const v = 120 + Math.random() * 50; g.fillStyle = `rgb(${v},${v * 0.66},${v * 0.38})`; g.save(); g.translate(x + ((y / 16) % 2) * 16, y); g.rotate(((y / 16) % 2 ? 1 : -1) * Math.PI / 4); g.fillRect(0, 0, 40, 12); g.strokeStyle = 'rgba(0,0,0,0.3)'; g.strokeRect(0, 0, 40, 12); g.restore(); } }),
    wallpaper: T(256, 256, (g, w, h) => { g.fillStyle = '#d8c69a'; g.fillRect(0, 0, w, h); g.strokeStyle = '#a88c52'; g.lineWidth = 3; for (let x = 0; x < w; x += 32) for (let y = 0; y < h; y += 32) { g.beginPath(); g.arc(x + 16, y + 16, 9, 0, 6.283); g.stroke(); g.beginPath(); g.moveTo(x + 16, y); g.lineTo(x + 16, y + 6); g.stroke(); } }),
    carpet: T(512, 340, (g, w, h) => {
      g.fillStyle = '#7a1418'; g.fillRect(0, 0, w, h); g.strokeStyle = '#e0b860'; g.lineWidth = 10; g.strokeRect(16, 16, w - 32, h - 32); g.strokeStyle = '#1a2a5a'; g.lineWidth = 8; g.strokeRect(34, 34, w - 68, h - 68);
      g.fillStyle = '#1a2a5a'; g.beginPath(); g.ellipse(w / 2, h / 2, 110, 75, 0, 0, 6.283); g.fill(); g.fillStyle = '#e0b860'; g.beginPath(); g.ellipse(w / 2, h / 2, 60, 40, 0, 0, 6.283); g.fill();
      for (let i = 0; i < 40; i++) { g.fillStyle = pick(['#e0b860', '#1a2a5a', '#f0e8d0', '#3a6a3a']); const x = 60 + Math.random() * (w - 120), y = 60 + Math.random() * (h - 120); g.beginPath(); g.moveTo(x, y - 8); g.lineTo(x + 8, y); g.lineTo(x, y + 8); g.lineTo(x - 8, y); g.fill(); }
    }),
    marble: T(512, 512, (g, w, h) => { g.fillStyle = '#e8e6e0'; g.fillRect(0, 0, w, h); g.strokeStyle = 'rgba(120,120,130,0.35)'; for (let i = 0; i < 30; i++) { g.lineWidth = Math.random() * 3; g.beginPath(); let x = Math.random() * w, y = 0; g.moveTo(x, y); while (y < h) { x += rand(-20, 20); y += rand(10, 30); g.lineTo(x, y); } g.stroke(); } g.strokeStyle = 'rgba(0,0,0,0.15)'; g.lineWidth = 2; g.strokeRect(0, 0, w, h); }),
    wood: T(256, 256, (g, w, h) => { g.fillStyle = '#5a3418'; g.fillRect(0, 0, w, h); for (let i = 0; i < 80; i++) { g.strokeStyle = `rgba(30,15,5,${Math.random() * 0.4})`; g.beginPath(); const y = Math.random() * h; g.moveTo(0, y); g.bezierCurveTo(w / 3, y + rand(-8, 8), w * 2 / 3, y + rand(-8, 8), w, y); g.stroke(); } }),
    fridge: T(512, 256, (g, w, h) => { g.fillStyle = '#dff0ff'; g.fillRect(0, 0, w, h); for (let r = 0; r < 4; r++) { g.fillStyle = '#9ab'; g.fillRect(0, r * 64 + 58, w, 6); for (let x = 6; x < w; x += 18) { g.fillStyle = pick(['#d02020', '#20a040', '#f0c020', '#2050c0', '#e07010', '#7a2a8a', '#f4f4f4']); g.fillRect(x, r * 64 + 14, 12, 44); g.fillRect(x + 3, r * 64 + 6, 6, 10); } } for (let x = 0; x < w; x += 128) { g.fillStyle = '#8899a8'; g.fillRect(x, 0, 5, h); } }),
    shelfWall: T(512, 256, (g, w, h) => { g.fillStyle = '#6a4a2a'; g.fillRect(0, 0, w, h); for (let r = 0; r < 5; r++) { g.fillStyle = '#3a2a1a'; g.fillRect(0, r * 51 + 46, w, 5); for (let x = 4; x < w; x += 14) { g.fillStyle = pick(['#e8d020', '#d02020', '#2050c0', '#20a060', '#f08020', '#f4f4f4', '#c040a0']); g.fillRect(x, r * 51 + 16, 11, 30); } } }),
    metal: T(256, 256, (g, w, h) => { const gr = g.createLinearGradient(0, 0, w, 0); gr.addColorStop(0, '#9aa0a6'); gr.addColorStop(0.5, '#d4d8dc'); gr.addColorStop(1, '#9aa0a6'); g.fillStyle = gr; g.fillRect(0, 0, w, h); g.fillStyle = '#555'; g.fillRect(w / 2 - 2, 0, 4, h); noise(g, w, h, 1500, 0.06); }),
    mailbox: T(256, 256, (g, w, h) => { g.fillStyle = '#5a6a5a'; g.fillRect(0, 0, w, h); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { g.fillStyle = '#7a8a7a'; g.fillRect(i * 64 + 4, j * 64 + 4, 56, 56); g.fillStyle = '#222'; g.fillRect(i * 64 + 12, j * 64 + 14, 40, 5); g.fillStyle = '#eee'; g.fillRect(i * 64 + 22, j * 64 + 36, 20, 10); } }),
  };
  return ITX;
}
function shopSign(text, bg, fg, w = 1024, h = 160) { return textCanvas(w, h, (g) => { g.fillStyle = bg; g.fillRect(0, 0, w, h); g.fillStyle = fg; g.font = `bold ${h * 0.55}px Impact, Arial Black, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, h / 2 + 4); }); }

// ---- produkty w sklepach: wlasne opakowania z nazwa, obrazkiem i cena ----
const PRODUCTS = [
  // [nazwa, cena, kolor tla, kategoria, ksztalt: k=karton, b=butelka, p=paczka, s=sloik, rozmiar [szer, wys, gl]]
  ['Mleko 3,2%', 3.49, '#ffffff', 'food', 'k', [0.08, 0.2, 0.08]], ['Chleb wiejski', 5.99, '#c89050', 'food', 'p', [0.24, 0.12, 0.12]], ['Masło ekstra', 7.99, '#f4e070', 'food', 'p', [0.12, 0.05, 0.07]],
  ['Jajka 10 szt.', 11.49, '#e8d8b8', 'food', 'p', [0.25, 0.07, 0.11]], ['Ser żółty', 6.49, '#f2c500', 'food', 'p', [0.14, 0.03, 0.1]], ['Kiełbasa śląska', 12.99, '#b83a2a', 'food', 'p', [0.22, 0.05, 0.06]],
  ['Woda mineralna', 1.99, '#7ac0f0', 'food', 'b', [0.08, 0.3, 0.08]], ['Sok pomarańczowy', 4.99, '#ff9a20', 'food', 'k', [0.09, 0.24, 0.06]], ['Napój cola', 6.49, '#c8101e', 'food', 'b', [0.09, 0.32, 0.09]],
  ['Piwo jasne', 3.79, '#e8b820', 'food', 'b', [0.07, 0.25, 0.07]], ['Chipsy paprykowe', 6.99, '#e05010', 'food', 'p', [0.2, 0.26, 0.06]], ['Czekolada mleczna', 4.79, '#5a2a8a', 'food', 'p', [0.16, 0.08, 0.02]],
  ['Kawa mielona', 19.99, '#3a2210', 'food', 'p', [0.1, 0.18, 0.06]], ['Herbata czarna', 8.49, '#1a5a2a', 'food', 'p', [0.12, 0.07, 0.07]], ['Makaron świderki', 4.29, '#f0d060', 'food', 'p', [0.16, 0.22, 0.05]],
  ['Pierogi ruskie', 9.99, '#f4f0e8', 'food', 'p', [0.2, 0.05, 0.14]], ['Ogórki kiszone', 7.49, '#5a8a2a', 'food', 's', [0.1, 0.16, 0.1]], ['Ketchup łagodny', 5.49, '#d01818', 'food', 'b', [0.07, 0.2, 0.05]],
  ['Jabłka 1 kg', 3.99, '#c8202a', 'food', 'p', [0.22, 0.12, 0.16]], ['Banany', 5.99, '#f2d020', 'food', 'p', [0.24, 0.08, 0.12]], ['Pączek z różą', 2.49, '#d89040', 'food', 'p', [0.1, 0.06, 0.1]],
  ['Wódka czysta', 32.99, '#e8eef4', 'food', 'b', [0.08, 0.3, 0.08]], ['Hot-dog', 4.99, '#e0a040', 'food', 'p', [0.18, 0.06, 0.06]], ['Lody waniliowe', 11.99, '#f8f0d8', 'food', 'p', [0.18, 0.1, 0.12]],
  ['Szampon', 14.99, '#2a9ad0', 'drug', 'b', [0.07, 0.22, 0.05]], ['Pasta do zębów', 7.99, '#e8f4ff', 'drug', 'p', [0.18, 0.04, 0.04]], ['Dezodorant', 12.99, '#1a1a3a', 'drug', 'b', [0.05, 0.18, 0.05]],
  ['Krem do rąk', 9.49, '#f4d8e0', 'drug', 's', [0.07, 0.07, 0.07]], ['Mydło', 3.49, '#e8f8e0', 'drug', 'p', [0.09, 0.03, 0.06]], ['Papier toaletowy', 15.99, '#ffffff', 'drug', 'p', [0.25, 0.22, 0.22]],
  ['Perfumy', 89.99, '#d0a0c0', 'drug', 'b', [0.06, 0.12, 0.04]], ['Szczoteczka', 8.99, '#40a0e0', 'drug', 'p', [0.04, 0.22, 0.02]],
  ['Bluza z kapturem', 79.99, '#333333', 'other', 'p', [0.3, 0.06, 0.25]], ['Czapka', 29.99, '#a01818', 'other', 'p', [0.2, 0.1, 0.2]], ['Prezent', 49.99, '#d02050', 'other', 'p', [0.2, 0.2, 0.2]],
  ['Ładowarka', 39.99, '#ffffff', 'other', 'p', [0.12, 0.16, 0.04]], ['Okulary', 149.99, '#1a1a1a', 'other', 'p', [0.15, 0.06, 0.06]], ['Książka', 39.99, '#20507a', 'other', 'p', [0.15, 0.22, 0.03]],
];
const PCOLS = 8, PROWS = Math.ceil(PRODUCTS.length / PCOLS);
let PROD_ATLAS = null;
function drawProductIcon(g, name, x, y, w, h) {
  const n = name.toLowerCase(); g.save(); g.translate(x + w / 2, y + h / 2);
  const circ = (cx, cy, r, c) => { g.fillStyle = c; g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fill(); };
  if (n.includes('mleko')) { g.fillStyle = '#fff'; g.fillRect(-28, -18, 56, 30); circ(-14, -6, 7, '#222'); circ(10, 4, 6, '#222'); circ(20, -22, 9, '#f0c0c0'); }
  else if (n.includes('chleb') || n.includes('pączek')) { g.fillStyle = '#a0602a'; g.beginPath(); g.ellipse(0, 0, 34, 20, 0, 0, 7); g.fill(); g.strokeStyle = '#6a3a14'; g.lineWidth = 3; for (const k of [-14, 0, 14]) { g.beginPath(); g.moveTo(k - 6, -10); g.lineTo(k + 6, 10); g.stroke(); } }
  else if (n.includes('jaj')) { for (const k of [-20, 0, 20]) { g.fillStyle = '#f4e8d0'; g.beginPath(); g.ellipse(k, 0, 9, 13, 0, 0, 7); g.fill(); } }
  else if (n.includes('ser')) { g.fillStyle = '#f8d020'; g.beginPath(); g.moveTo(-30, 16); g.lineTo(30, 16); g.lineTo(30, -6); g.lineTo(-30, -18); g.closePath(); g.fill(); circ(-8, 4, 5, '#d8a800'); circ(12, 6, 4, '#d8a800'); }
  else if (n.includes('kiełbas') || n.includes('hot-dog')) { g.fillStyle = '#a0301a'; g.beginPath(); g.ellipse(0, 0, 36, 10, -0.2, 0, 7); g.fill(); g.strokeStyle = '#f2c500'; g.lineWidth = 3; g.beginPath(); g.moveTo(-20, -2); g.lineTo(20, -8); g.stroke(); }
  else if (n.includes('woda')) { for (let k = 0; k < 3; k++) { g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.arc(-14 + k * 14, 0, 8, Math.PI, 0); g.stroke(); } }
  else if (n.includes('pomarańcz')) { circ(0, 0, 20, '#ff8a10'); circ(-6, -6, 5, '#ffc060'); g.fillStyle = '#2a8a2a'; g.fillRect(-3, -26, 6, 8); }
  else if (n.includes('cola')) { g.fillStyle = '#fff'; g.font = 'italic bold 22px Georgia'; g.textAlign = 'center'; g.fillText('Cola', 0, 8); }
  else if (n.includes('piwo')) { g.fillStyle = '#f2c500'; g.fillRect(-14, -14, 28, 30); g.fillStyle = '#fff'; g.fillRect(-16, -22, 32, 10); }
  else if (n.includes('chips')) { for (let k = 0; k < 5; k++) { g.fillStyle = '#f8c840'; g.beginPath(); g.ellipse(-22 + k * 11, (k % 2) * 8 - 4, 10, 7, k, 0, 7); g.fill(); } }
  else if (n.includes('czekolad')) { g.fillStyle = '#5a2a10'; for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) g.fillRect(-30 + i * 15, -12 + j * 13, 13, 11); }
  else if (n.includes('kawa')) { circ(-8, 0, 9, '#6a3a10'); circ(10, 4, 9, '#6a3a10'); g.strokeStyle = '#3a1a00'; g.lineWidth = 2; g.beginPath(); g.moveTo(-8, -8); g.lineTo(-8, 8); g.stroke(); }
  else if (n.includes('herbata')) { g.fillStyle = '#4a8a3a'; g.beginPath(); g.ellipse(0, 0, 12, 22, 0.6, 0, 7); g.fill(); }
  else if (n.includes('makaron')) { g.strokeStyle = '#f8e080'; g.lineWidth = 6; for (const k of [-16, 0, 16]) { g.beginPath(); for (let a = 0; a < 6; a += 0.3) g.lineTo(k + Math.sin(a * 2) * 5, -20 + a * 6); g.stroke(); } }
  else if (n.includes('pierogi')) { for (const k of [-16, 16]) { g.fillStyle = '#f4e8c8'; g.beginPath(); g.arc(k, 6, 14, Math.PI, 0); g.fill(); } }
  else if (n.includes('ogórk')) { for (const k of [-12, 0, 12]) { g.fillStyle = '#3a7a1a'; g.beginPath(); g.ellipse(k, 0, 6, 20, 0.2, 0, 7); g.fill(); } }
  else if (n.includes('ketchup') || n.includes('jabłk')) { circ(0, 2, 18, '#d01818'); g.fillStyle = '#2a8a2a'; g.beginPath(); g.ellipse(8, -18, 8, 4, 0.5, 0, 7); g.fill(); }
  else if (n.includes('banan')) { g.strokeStyle = '#f8d820'; g.lineWidth = 10; g.beginPath(); g.arc(0, -18, 28, 0.4, 2.7); g.stroke(); }
  else if (n.includes('wódka')) { g.fillStyle = '#c8102e'; g.fillRect(-26, -8, 52, 16); g.fillStyle = '#fff'; g.font = 'bold 12px Arial'; g.textAlign = 'center'; g.fillText('40%', 0, 4); }
  else if (n.includes('lody')) { g.fillStyle = '#d8a060'; g.beginPath(); g.moveTo(-10, 0); g.lineTo(10, 0); g.lineTo(0, 26); g.closePath(); g.fill(); circ(0, -6, 12, '#fff4d0'); }
  else if (n.includes('szampon') || n.includes('dezodorant') || n.includes('perfum')) { g.fillStyle = '#fff'; g.fillRect(-10, -16, 20, 34); g.fillStyle = 'rgba(255,255,255,0.5)'; g.fillRect(-6, -26, 12, 10); }
  else if (n.includes('pasta') || n.includes('szczotecz')) { g.fillStyle = '#fff'; g.fillRect(-30, -6, 60, 12); g.fillStyle = '#e02020'; g.fillRect(-30, -6, 20, 12); }
  else if (n.includes('papier')) { circ(0, 0, 20, '#fff'); circ(0, 0, 6, '#ccc'); }
  else { g.fillStyle = 'rgba(255,255,255,0.8)'; g.font = 'bold 30px Arial'; g.textAlign = 'center'; g.fillText('★', 0, 10); }
  g.restore();
}
function prodAtlas() {
  if (PROD_ATLAS) return PROD_ATLAS;
  PROD_ATLAS = canvasTex(PCOLS * 128, PROWS * 160, g => PRODUCTS.forEach(([name, price, bg], i) => {
    const x = (i % PCOLS) * 128, y = Math.floor(i / PCOLS) * 160;
    g.fillStyle = bg; g.fillRect(x, y, 128, 160);
    const dark = parseInt(bg.slice(1, 3), 16) + parseInt(bg.slice(3, 5), 16) + parseInt(bg.slice(5, 7), 16) < 360;
    g.fillStyle = dark ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.08)'; g.fillRect(x, y + 104, 128, 56);
    drawProductIcon(g, name, x + 8, y + 18, 112, 80);
    g.fillStyle = dark ? '#ffffff' : '#1a1a1a'; g.textAlign = 'center'; g.textBaseline = 'middle';
    let fs = 17; g.font = `bold ${fs}px Arial`; while (g.measureText(name).width > 120 && fs > 10) { fs--; g.font = `bold ${fs}px Arial`; } g.fillText(name, x + 64, y + 122);
    g.font = 'bold 12px Arial'; g.fillText('SAN VARSAVIA', x + 64, y + 10);
    g.fillStyle = '#ffd400'; g.fillRect(x + 30, y + 136, 68, 20); g.fillStyle = '#1a1a1a'; g.font = 'bold 15px Arial'; g.fillText(price.toFixed(2).replace('.', ',') + ' zł', x + 64, y + 147);
  }));
  PROD_ATLAS.wrapS = PROD_ATLAS.wrapT = THREE.ClampToEdgeWrapping; return PROD_ATLAS;
}
// jedna siatka z wieloma produktami (kazde opakowanie ma swoja etykiete z atlasu)
function productShelves(sc, cat, shelves, I) {
  const list = PRODUCTS.map((p, i) => [p, i]).filter(([p]) => p[3] === cat); if (!list.length) return;
  const pos = [], nrm = [], uv = [], idx = []; I.products = [];
  for (const [sx, z0, z1, levels, side] of shelves) {
    let k = (Math.abs(sx * 7 + side * 3) | 0) % list.length;
    for (const lv of levels) {
      let z = z0;
      while (z < z1) {
        const [p, pi] = list[k % list.length]; k++; const [w, h, d] = p[5], cnt = Math.max(1, Math.round(0.5 / (w + 0.01)));
        for (let n = 0; n < cnt && z + w < z1; n++) {
          const c0 = (pi % PCOLS) / PCOLS, c1 = c0 + 1 / PCOLS, r0 = 1 - (Math.floor(pi / PCOLS) + 1) / PROWS, r1 = r0 + 1 / PROWS;
          const g = new THREE.BoxGeometry(w, h, d); const u = g.attributes.uv;
          for (let v = 0; v < u.count; v++) u.setXY(v, c0 + u.getX(v) * (c1 - c0), r0 + u.getY(v) * (r1 - r0));
          g.rotateY(side > 0 ? Math.PI / 2 : -Math.PI / 2); g.translate(sx + side * (0.5 - d / 2 - 0.02), lv + h / 2 + 0.02, z + w / 2);
          const base = pos.length / 3; pos.push(...g.attributes.position.array); nrm.push(...g.attributes.normal.array); uv.push(...g.attributes.uv.array); for (const ii of g.index.array) idx.push(base + ii);
          z += w + 0.012;
        }
        I.products.push({ x: sx + side * 0.6, z: z - 0.25, y: lv, p, side });
        z += 0.05;
      }
    }
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx);
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: prodAtlas(), roughness: 0.55 })); m.castShadow = true; sc.add(m);
}
function buildInterior(type, seed) {
  const X = intTextures(), sc = new THREE.Scene(), I = { scene: sc, walk: [], solid: [], H: 3, npcs: [], cash: null, lines: [] };
  sc.background = new THREE.Color(0x0a0a0a);
  const S = (o) => new THREE.MeshStandardMaterial({ roughness: 0.8, envMapIntensity: 0.3, ...o });
  const add = (geo, mat, x, y, z, ry = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.y = ry; sc.add(m); return m; };
  const boxM = (w, h, d, mat, x, y, z, solid = true) => { const m = add(new THREE.BoxGeometry(w, h, d), mat, x, y, z); if (solid) I.solid.push([x - w / 2, x + w / 2, z - d / 2, z + d / 2]); return m; };
  const tex = (t, rx, ry) => { const c = t.clone(); c.needsUpdate = true; c.repeat.set(rx, ry); return c; };
  // pokoj: podloga, sufit, sciany (od srodka); drzwi = przerwy w scianach
  const room = (x0, x1, z0, z1, H, floorT, wallM, gaps = []) => {
    const W = x1 - x0, Dd = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const fl = add(new THREE.PlaneGeometry(W, Dd).rotateX(-Math.PI / 2), S({ map: tex(floorT, W / 2, Dd / 2), roughness: 0.5 }), cx, 0, cz);
    add(new THREE.PlaneGeometry(W, Dd).rotateX(Math.PI / 2), S({ color: 0xf2f0ea }), cx, H, cz);
    const wall = (ax, az, bx, bz) => {
      const len = Math.hypot(bx - ax, bz - az); if (len < 0.05) return;
      const m = add(new THREE.PlaneGeometry(len, H), wallM(len, H), (ax + bx) / 2, H / 2, (az + bz) / 2, Math.atan2(-(bz - az), bx - ax));
      return m;
    };
    // sciany w kierunku przeciwnym do wskazowek (normalne do srodka)
    const sides = [[x1, z1, x0, z1, 'S'], [x0, z1, x0, z0, 'W'], [x0, z0, x1, z0, 'N'], [x1, z0, x1, z1, 'E']];
    for (const [ax, az, bx, bz, nm] of sides) {
      const gs = gaps.filter(g => g[0] === nm).sort((a, b) => a[1] - b[1]);
      const horiz = az === bz, a0 = horiz ? ax : az, b0 = horiz ? bx : bz, dir = Math.sign(b0 - a0);
      let cur = a0;
      const seg = (p, q) => horiz ? wall(p, az, q, bz) : wall(ax, p, bx, q);
      const ordered = gs.map(g => [g[1], g[2]]).sort((a, b) => dir * (a[0] - b[0]));
      for (const [g0, g1] of ordered) { const s0 = dir > 0 ? Math.min(g0, g1) : Math.max(g0, g1), s1 = dir > 0 ? Math.max(g0, g1) : Math.min(g0, g1); seg(cur, s0); cur = s1; }
      seg(cur, b0);
    }
    I.walk.push([x0, x1, z0, z1]);
  };
  const wallMat = (t, hScale = 1) => (len, H) => S({ map: tex(t, len / 2.5, hScale) });
  const plain = c => () => S({ color: c });
  const light = (x, y, z, c = 0xfff2dd, i = 30) => { const l = new THREE.PointLight(c, i, 0, 2); l.position.set(x, y, z); sc.add(l); return l; };
  const npc = (x, z, h, color, lines, name) => {
    const n = randomNPC({ lines, name }, true), model = n.root;
    model.position.set(x, 0, z); model.rotation.y = h; sc.add(model); I.npcs.push(n);
    I.solid.push([x - 0.4, x + 0.4, z - 0.4, z + 0.4]);
  };
  const exitDoor = (x, z, ry) => {
    const d = add(new THREE.PlaneGeometry(1.6, 2.3), new THREE.MeshBasicMaterial({ color: night > 0.5 ? 0x223048 : 0xdfe8f0 }), x, 1.15, z, ry);
    const mk = add(new THREE.RingGeometry(0.45, 0.6, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x40ff70, transparent: true, opacity: 0.7 }), x + Math.sin(ry) * 0.9, 0.02, z + Math.cos(ry) * 0.9);
    I.door = { x: mk.position.x, z: mk.position.z, ring: mk };
  };
  sc.add(new THREE.HemisphereLight(0xffffff, 0x554433, 0.7));
  if (type === 'house' && salonTemplate) {
    // dom: gotowy model salonu (kanapa, telewizor, okna)
    const room = salonTemplate.clone(); room.position.y = 0.2; sc.add(room);
    room.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    sc.add(new THREE.HemisphereLight(0xfff2e0, 0x504538, 1.1));
    light(-1.8, 2.3, -1.9, 0xffd8a8, 12); light(1.5, 2.3, 0.5, 0xffd8a8, 12); light(4.2, 2.3, 0, 0xffe8c8, 8);
    I.walk.push([-5.6, 5.6, -2.2, 2.3]);
    I.solid.push([-2.4, 1.5, 1.35, 2.4], [-2.45, -1.45, -1.65, 2.4], [-0.65, 0.15, -0.75, 0.75], [-0.65, 1.55, -2.55, -2.1], [-2.35, -1.25, -2.35, -1.55]);
    exitDoor(5.82, 0, -Math.PI / 2); I.spawn = [4.6, 0, Math.PI / 2];
    I.tv = add(new THREE.PlaneGeometry(2.0, 1.05), S({ color: 0x000000, emissive: 0x6080b0, emissiveIntensity: 1.2 }), 0.45, 1.55, -2.38);
    if (hashI(seed + 3) < 0.5) I.cash = [3.5, -1.5];
    I.lines = ['Ładnie tu. Ciekawe czyje to.', 'Kanapa jak z katalogu.'];
    I.radio = 'nocna';
  } else if (type === 'shop') {
    const W = 14, Dd = 10, H = 3.4; I.H = H;
    room(-W / 2, W / 2, -Dd / 2, Dd / 2, H, X.tiles, plain(0xe8e4da));
    exitDoor(0, Dd / 2 - 0.01, Math.PI); I.spawn = [0, Dd / 2 - 1.4, 0];
    for (const x of [-4, 0, 4]) { boxM(0.2, 0.05, 4, S({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 2 }), x, H - 0.03, 0, false); light(x, H - 0.4, -1, 0xf4f8ff, 26); }
    const shelfMat = S({ color: 0xb8c4cc, metalness: 0, roughness: 0.6 });
    I.radio = 'disco';
    const SG = shopSignOf(seed) || { name: 'SPOŻYWCZY 24h', bg: '#1e7a3a', fg: '#ffffff', cat: 'food' }; I.shopName = SG.name;
    const shelves = [];
    for (const sx of [-4.5, -1.5, 1.5]) {
      boxM(1.0, 0.08, 6, shelfMat, sx, 0.04, -0.6); boxM(0.06, 1.95, 6, shelfMat, sx, 0.98, -0.6);
      for (const lv of [0.3, 0.75, 1.2, 1.65]) boxM(1.0, 0.03, 6, shelfMat, sx, lv, -0.6, false);
      for (const side of [-1, 1]) shelves.push([sx, -3.55, 2.35, [0.31, 0.76, 1.21, 1.66], side]);
    }
    productShelves(sc, SG.cat === 'drug' ? 'drug' : SG.cat === 'other' ? 'other' : 'food', shelves, I);
    boxM(9, 2.1, 0.8, S({ color: 0xdadfe4, metalness: 0.5 }), -1.5, 1.05, -Dd / 2 + 0.42);
    add(new THREE.PlaneGeometry(8.6, 1.8), S({ map: X.fridge, emissiveMap: X.fridge, emissive: 0xffffff, emissiveIntensity: 0.7 }), -1.5, 1.05, -Dd / 2 + 0.83);
    boxM(0.9, 1.05, 3.2, S({ map: X.wood }), 4.6, 0.52, 2.4);
    boxM(0.45, 0.25, 0.35, S({ color: 0x222222 }), 4.6, 1.17, 2.8, false);
    add(new THREE.PlaneGeometry(4, 2.2), S({ map: X.shelfWall }), W / 2 - 0.02, 1.6, 2.4, -Math.PI / 2);
    I.solid.push([5.0, W / 2, 0.6, 4.2]);
    npc(5.9, 2.4, -Math.PI / 2, 0x3a6ac0, ['Dzień dobry! Coś podać?', 'Reklamówkę dać? 50 groszy.', 'Karta czy gotówka?', 'Hot-dogi się skończyły, są tylko zapiekanki.'], 'Pani Grażynka');
    { const st = shopSign(SG.name, SG.bg, SG.fg); add(new THREE.PlaneGeometry(6, 0.9), S({ map: st, emissiveMap: st, emissive: 0xffffff, emissiveIntensity: 0.5 }), -1.5, H - 0.6, -Dd / 2 + 0.02); }
    add(new THREE.PlaneGeometry(1.6, 0.8).rotateX(-Math.PI / 2), S({ color: 0x3a3a3a }), 0, 0.01, Dd / 2 - 0.6);
    if (hashI(seed + 7) < 0.4) I.cash = [rand(-6, 6), rand(-4, 4)];
  } else if (type === 'office') {
    I.radio = 'nocna';
    const W = 18, Dd = 12, H = 5; I.H = H;
    room(-W / 2, W / 2, -Dd / 2, Dd / 2, H, X.marble, plain(0xdcd6cc));
    exitDoor(0, Dd / 2 - 0.01, Math.PI); I.spawn = [0, Dd / 2 - 1.5, 0];
    for (let x = -6; x <= 6; x += 4) for (let z = -3; z <= 3; z += 3) { boxM(0.6, 0.04, 0.6, S({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 1.6 }), x, H - 0.02, z, false); }
    for (const x of [-5, 0, 5]) light(x, H - 0.6, 0, 0xfff4e6, 45);
    boxM(4.5, 1.1, 1.0, S({ map: X.wood, roughness: 0.4 }), 0, 0.55, -1.2);
    boxM(4.6, 0.06, 1.1, S({ color: 0xf0f0f0, roughness: 0.2 }), 0, 1.13, -1.2, false);
    npc(0, -2.2, 0, 0x22264a, ['Dzień dobry, w czym mogę pomóc?', 'Windy tylko dla pracowników, przepraszam.', 'Prezes jest na spotkaniu. Do odwołania.'], 'Recepcja');
    const metalM = S({ map: X.metal, metalness: 0.9, roughness: 0.25 });
    for (const x of [-5, 0, 5]) { add(new THREE.PlaneGeometry(1.4, 2.4), metalM, x, 1.2, -Dd / 2 + 0.02); boxM(0.5, 0.12, 0.05, S({ color: 0x111, emissive: 0xff5020, emissiveIntensity: 2 }), x, 2.65, -Dd / 2 + 0.05, false); }
    for (const [x, z] of [[-8, 4.5], [8, 4.5], [-8, -4.5], [8, -4.5]]) { boxM(0.7, 0.6, 0.7, S({ color: 0x3a3a3a }), x, 0.3, z); add(new THREE.IcosahedronGeometry(0.75, 1), S({ color: 0x2f6a2a, flatShading: true }), x, 1.2, z); }
    for (const x of [-5.5, 5.5]) boxM(2.4, 0.5, 0.9, S({ color: 0x2a2a2e }), x, 0.25, 2.5);
    if (seed % 2 === 0 || MAP.b[seed]?.[2] === 4) for (const x of [-4.5, 4.5]) for (const z of [-3.5, 3.5]) { add(new THREE.CylinderGeometry(0.35, 0.35, H, 16), S({ map: X.marble }), x, H / 2, z); I.solid.push([x - 0.4, x + 0.4, z - 0.4, z + 0.4]); }
    const lt = shopSign('SAN VARSAVIA BUSINESS CENTER', '#1a1a1e', '#d8c080', 1536, 160);
    add(new THREE.PlaneGeometry(9, 0.95), S({ map: lt, emissiveMap: lt, emissive: 0xffffff, emissiveIntensity: 0.4 }), 0, 3.6, -Dd / 2 + 0.02);
  } else {
    I.radio = 'blokowisko';
    // klatka schodowa + mieszkanie z PRL
    const H = 3; I.H = H;
    room(-2, 2, -6, 6, H, X.lastryko, wallMat(X.lamperia), [['W', -3.6, -1.9]]);
    room(-9, -2, -6.5, 1, H, X.parquet, wallMat(X.wallpaper), [['E', -3.6, -1.9]]);
    I.walk.push([-2.8, -1.2, -3.6, -1.9]);
    exitDoor(0, 6 - 0.01, Math.PI); I.spawn = [0, 4.6, 0];
    light(0, H - 0.3, 2, 0xffe2b0, 14); light(0, H - 0.3, -3, 0xffe2b0, 10);
    add(new THREE.SphereGeometry(0.08, 8, 8), S({ emissive: 0xffd890, emissiveIntensity: 3 }), 0, H - 0.25, 2);
    const stepM = S({ map: X.lastryko });
    for (let i = 0; i < 16; i++) boxM(1.6, 0.18 * (i + 1), 0.3, stepM, 1.1, 0.09 * (i + 1), -1.4 - i * 0.3, i === 0);
    I.solid.push([0.3, 2, -6, -1.2]);
    boxM(0.05, 0.05, 4.8, S({ color: 0x3a2a1a }), 0.28, 1.0, -3.8, false);
    add(new THREE.PlaneGeometry(1.4, 1.1), S({ map: X.mailbox, metalness: 0.4 }), -1.99, 1.5, 3, Math.PI / 2);
    { const bd = MAP.b[seed] || [100, 0, 3, 0, 4], lev = bd[4] || Math.max(2, Math.round(bd[0] / 10 / 2.9)); I.floors = clamp(lev, 2, 16); I.floor = 0; I.klatka = true; I.lift = I.floors > 5;
      const doorM = n => S({ map: textCanvas(128, 256, (g, w, h) => { g.fillStyle = pick(['#6a4a2a', '#5a3a1a', '#7a5a3a', '#3a3a40']); g.fillRect(0, 0, w, h); g.strokeStyle = 'rgba(0,0,0,.4)'; g.lineWidth = 4; g.strokeRect(12, 12, w - 24, h - 24); g.fillStyle = '#c8a040'; g.beginPath(); g.arc(w - 26, h / 2, 7, 0, 7); g.fill(); g.fillStyle = '#e8e0c8'; g.fillRect(w / 2 - 22, 40, 44, 26); g.fillStyle = '#222'; g.font = 'bold 20px Arial'; g.textAlign = 'center'; g.fillText(n, w / 2, 60); }) });
      I.doorMeshes = []; I.doorsAt = [[-1.99, 4.6, Math.PI / 2], [1.99, 1.0, -Math.PI / 2], [1.99, 3.4, -Math.PI / 2]];
      for (const [x, z, r] of I.doorsAt) { const d = add(new THREE.PlaneGeometry(1.0, 2.1), doorM('1'), x, 1.05, z, r); I.doorMeshes.push(d); }
      I.floorSign = add(new THREE.PlaneGeometry(0.9, 0.45), S({ color: 0xffffff }), 0, 2.3, 5.98, Math.PI);
      I.setFloor = f => { I.floor = f; I.doorMeshes.forEach((d, k) => { d.material.dispose(); d.material = doorM(String(f * 3 + k + 1)); }); I.floorSign.material.map = textCanvas(128, 64, (g, w, h) => { g.fillStyle = '#1a3a6a'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.font = 'bold 32px Arial'; g.textAlign = 'center'; g.fillText(f ? 'PIĘTRO ' + f : 'PARTER', w / 2, 43); }); I.floorSign.material.needsUpdate = true; if (I.door0 === undefined) I.door0 = I.door; I.door = f ? null : I.door0; if (I.door0 && I.door0.ring) I.door0.ring.visible = !f; };
      I.knocked = {}; }
    // pokoj
    light(-5.5, H - 0.5, -2.8, 0xffe0b0, 30);
    for (let k = 0; k < 5; k++) add(new THREE.SphereGeometry(0.09, 8, 8), S({ emissive: 0xffe0a0, emissiveIntensity: 2.5 }), -5.5 + Math.cos(k * 1.256) * 0.3, H - 0.55, -2.8 + Math.sin(k * 1.256) * 0.3);
    const wood = S({ map: X.wood, roughness: 0.5 });
    boxM(5.5, 2.3, 0.55, wood, -5.5, 1.15, -6.2);                         // meblosciankla
    for (const x of [-7.2, -3.8]) add(new THREE.PlaneGeometry(1.2, 0.9), S({ color: 0x9ab, metalness: 0.6, roughness: 0.1, emissive: 0x445566, emissiveIntensity: 0.3 }), x, 1.5, -5.91);
    add(new THREE.PlaneGeometry(3.2, 2.1), S({ map: X.carpet }), -8.98, 1.6, -2.8, Math.PI / 2);   // dywan na scianie
    boxM(0.9, 0.45, 2.6, S({ color: 0x8a4a22 }), -8.45, 0.25, -2.8);      // wersalka
    boxM(0.25, 0.5, 2.6, S({ color: 0x7a3a1a }), -8.85, 0.7, -2.8, false);
    boxM(1.2, 0.45, 0.7, S({ map: X.wood }), -5.5, 0.23, -2.8);           // lawa
    add(new THREE.CylinderGeometry(0.08, 0.12, 0.3, 12), S({ color: 0xccddee, metalness: 0.2, roughness: 0.05, transparent: true, opacity: 0.6 }), -5.5, 0.6, -2.8);
    boxM(0.8, 0.5, 0.5, wood, -2.5, 0.25, -4.5);                           // szafka + telewizor
    boxM(0.7, 0.55, 0.55, S({ color: 0x2a2a2a }), -2.5, 0.78, -4.5, false);
    const tv = add(new THREE.PlaneGeometry(0.5, 0.38), S({ color: 0x000000, emissive: 0x7090c0, emissiveIntensity: 1.5 }), -2.79, 0.8, -4.5, -Math.PI / 2); I.tv = tv;
    add(new THREE.PlaneGeometry(2.2, 1.6), new THREE.MeshBasicMaterial({ color: night > 0.5 ? 0x0e1830 : 0xcfe0f0 }), -5.5, 1.6, 0.99, Math.PI);   // okno
    add(new THREE.PlaneGeometry(3, 2).rotateX(-Math.PI / 2), S({ map: X.carpet }), -5.5, 0.01, -2.8);
    if (hashI(seed + 3) < 0.5) I.cash = [-7.6, -0.5];
    I.lines = ['Sąsiad z góry znowu wierci...', 'Pachnie tu pomidorówką.', 'Winda znowu nie działa.', 'Kto zostawił rower na klatce?!', 'Spółdzielnia znowu podniosła czynsz.'];
    if (I.klatka) { I.setFloor(0); const r = randomNPC({}, true); r.name = pick(['Sąsiadka', 'Sąsiad', 'Pani Halinka z parteru', 'Pan Rysiek']); r.lines = I.lines; r.root.position.set(-1.2, 0, 2.2); r.root.rotation.y = Math.PI / 2; sc.add(r.root); I.npcs.push(r); }
  }
  if (I.cash) { const c = new THREE.Mesh(cashGeo, cashMat); c.position.set(I.cash[0], 0.4, I.cash[1]); sc.add(c); I.cashMesh = c; }
  return I;
}
const fadeEl = () => $('fade');
function enterBuilding(bi, eid) {
  const type = interiorType(bi); if (!type) return;
  const ax = EDGES[eid * 4], az = EDGES[eid * 4 + 1], bx = EDGES[eid * 4 + 2], bz = EDGES[eid * 4 + 3];
  const p = player.obj.position, ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez || 1, t = clamp(((p.x - ax) * ex + (p.z - az) * ez) / l2, 0, 1);
  const qx = ax + ex * t, qz = az + ez * t; let nx = p.x - qx, nz = p.z - qz; const nl = Math.hypot(nx, nz) || 1; nx /= nl; nz /= nl;
  fadeEl().style.opacity = 1;
  setTimeout(() => {
    inside = (STATE.flat && STATE.flat.bi === bi) ? buildMyFlat() : buildInterior(type, bi); onEnterBuilding(inside, type, bi);
    inside.ret = [qx + nx * 1.3, qz + nz * 1.3, headingOf(nx, nz)];
    player.obj.position.set(inside.spawn[0], 0, inside.spawn[1]); player.heading = inside.spawn[2]; camYaw = inside.spawn[2];
    inside.scene.add(player.obj);
    camPos.set(player.obj.position.x, 1.9, player.obj.position.z + 3); camLook.copy(player.obj.position);
    fadeEl().style.opacity = 0;
    showMsg({ shop: 'SKLEP', office: 'BIUROWIEC', flat: 'KLATKA SCHODOWA' }[type], 1.5, '#ffffff');
  }, 250);
}
function exitBuilding() {
  fadeEl().style.opacity = 1;
  setTimeout(() => {
    const [x, z, h] = inside.ret;
    scene.add(player.obj); player.obj.position.set(x, surfaceY(x, z), z); player.heading = h; camYaw = h;
    inside.scene.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    inside = null;
    camPos.set(x, player.obj.position.y + 2.4, z); camLook.copy(player.obj.position);
    fadeEl().style.opacity = 0;
  }, 250);
}
function updateInside(dt, ax, sprint) {
  const I = inside, p = player.obj.position;
  const f = fwd(camYaw), r = new THREE.Vector3(Math.cos(camYaw), 0, -Math.sin(camYaw));
  const mv = f.multiplyScalar(ax.y).add(r.multiplyScalar(ax.x)), l = Math.min(1, mv.length()), spd = l * (sprint ? 5 : 2.4);
  const ox = p.x, oz = p.z;
  if (l > 0.05) { player.heading += wrap(headingOf(mv.x, mv.z) - player.heading) * Math.min(1, 12 * dt); p.x += mv.x / mv.length() * spd * dt; p.z += mv.z / mv.length() * spd * dt; }
  const R = 0.3, okWalk = (x, z) => I.walk.some(([x0, x1, z0, z1]) => x > x0 + R && x < x1 - R && z > z0 + R && z < z1 - R) || I.walk.some(([x0, x1, z0, z1]) => x > x0 && x < x1 && z > z0 && z < z1 && (x1 - x0 < 1 || z1 - z0 < 1));
  const okSolid = (x, z) => !I.solid.some(([x0, x1, z0, z1]) => x > x0 - R && x < x1 + R && z > z0 - R && z < z1 + R);
  if (!okWalk(p.x, p.z) || !okSolid(p.x, p.z)) { if (okWalk(p.x, oz) && okSolid(p.x, oz)) p.z = oz; else if (okWalk(ox, p.z) && okSolid(ox, p.z)) p.x = ox; else { p.x = ox; p.z = oz; } }
  player.obj.rotation.y = player.heading; p.y = 0;
  playAnim(player, l < 0.05 ? 'Idle' : (sprint ? 'Run' : 'Walk')); player.mixer.update(dt * (sprint ? 1 : Math.max(0.6, l)));
  for (const n of I.npcs) { n.mixer.update(dt); if (Math.hypot(n.root.position.x - p.x, n.root.position.z - p.z) < 2.8) say(n.name, pick(n.lines), 10); }
  if (I.cashMesh) { I.cashMesh.rotation.y += dt * 2; if (Math.hypot(I.cash[0] - p.x, I.cash[1] - p.z) < 1) { addMoney(500); showMsg('+500 zł', 1, '#7ee07e'); I.scene.remove(I.cashMesh); I.cashMesh = null; } }
  if (I.tv) I.tv.material.emissiveIntensity = 1.2 + Math.sin(performance.now() / 90) * 0.3 + Math.random() * 0.2;
  if (I.door) I.door.ring.material.opacity = 0.5 + Math.sin(performance.now() / 200) * 0.3;
  // kamera w pomieszczeniu
  const back = fwd(camYaw).negate(); let d = 3.0;
  const inAny = (x, z) => I.walk.some(([x0, x1, z0, z1]) => x > x0 + 0.15 && x < x1 - 0.15 && z > z0 + 0.15 && z < z1 - 0.15);
  while (d > 0.6 && !inAny(p.x + back.x * d, p.z + back.z * d)) d -= 0.2;
  const want = new THREE.Vector3(p.x + back.x * d, Math.min(I.H - 0.25, 1.9), p.z + back.z * d);
  camPos.lerp(want, 1 - Math.exp(-12 * dt)); camLook.lerp(new THREE.Vector3(p.x, 1.4, p.z), 1 - Math.exp(-14 * dt));
  camera.position.copy(camPos); camera.lookAt(camLook); camDragT -= dt;
  if (stars > 0) { seenT += dt; if (seenT > 10) { stars--; seenT = 0; if (stars === 0) showMsg('Zgubiłeś policję', 2, '#7ee07e'); } }
}


// ================= rozmowa ze sprzedawca =================
const CAR_TALK = {
  corolla: ['Najpopularniejsze auto w Polsce, panie! Hybryda, w mieście pali tyle co nic.', 'Pół Warszawy takimi jeździ na aplikacje. Niezniszczalna jak Lanos, tylko cicha.'],
  octavia: ['Octavia kombi, salon Polska, faktura VAT. Przedstawiciel handlowy jeździł, ale tylko autostradą.', 'Bagażnik jak stodoła. Wejdzie lodówka, rower i teściowa.'],
  sportage: ['SUV, panie! Wysoko się siedzi, wszystko widać. Teraz każdy chce SUV-a.', 'Kia ma długą gwarancję. No, ten akurat już nie, ale i tak jeździ.'],
  golf8: ['Golf ósemka, sprowadzony z Niemiec. Niemiec płakał, jak sprzedawał, bo leasing mu się skończył.', 'Ekrany wszędzie, nawet klimę się dotykiem włącza. Przyszłość!'],
  tesla: ['Elektryk! Ładujesz w nocy i jeździsz za grosze. Przyspiesza jak samolot.', 'Autopilot jest, ale ja bym trzymał ręce na kierownicy. Na Wisłostradzie zwłaszcza.'],
  ducato: ['Bus dla firmy! Kurierzy takimi jeżdżą. Paczki, przeprowadzki, co pan chce.', 'Przebieg duży, ale to bus, one są do jeżdżenia, nie do patrzenia.'],
  maluch: ['Maluch to dziś klasyk dla kolekcjonerów! Droższy od Passata, a co pan myślał?', 'Silnik z tyłu, bagażnik z przodu. Na zlot klasyków jak znalazł.'],
  polonez: ['Polonez to teraz youngtimer. Kiedyś go nikt nie chciał, dziś kolekcjonerzy się biją.'],
  lanos: ['Najtańsze auto na placu, a jeździ! Lanos to taki karaluch motoryzacji.', 'Pierwszy właściciel, starsza pani. Garażowany. Pachnie trochę kotem.'],
  passat: ['Szwajcar trzymał go pod kocem. Przebieg 148 tysięcy, jak wszystkie Passaty na tym placu.', 'Passat B5, dwa litry TDI... no dobra, 1.9. Okazja dla studenta.'],
  ferrari: ['Ferrari! Po jednym piłkarzu. Rysa tylko jedna, od Żabki.', 'Jedyne takie w San Varsavii, poza tymi pięcioma na Mokotowie.'],
  concept: ['Concept GT, panie, takiego nie ma nikt w Warszawie. Prosto z targów motoryzacyjnych.', 'Lakier zmienia kolor w słońcu. Ja bym za to wziął i mieszkanie, i garaż.'],
};
let talk = null;      // { car, haggled }
function updateTag(c) {
  const def = c.def;
  const t = textCanvas(256, 160, (g, w, h) => {
    g.fillStyle = '#fff36a'; g.fillRect(0, 0, w, h); g.strokeStyle = '#111'; g.lineWidth = 6; g.strokeRect(3, 3, w - 6, h - 6);
    g.fillStyle = '#111'; g.textAlign = 'center'; g.font = 'bold 26px Arial'; g.fillText(def.name.replace(/„.*”/, '').trim().toUpperCase(), w / 2, 38);
    g.fillStyle = '#c81e1e'; g.font = 'bold 50px Impact, Arial Black, sans-serif'; g.fillText(c.price.toLocaleString('pl-PL') + ' zł', w / 2, 98);
    g.fillStyle = c.price < def.price ? '#1a7a2a' : '#111'; g.font = 'bold 19px Arial'; g.fillText(c.price < def.price ? 'PROMOCJA DLA SZEFA!' : def.tag, w / 2, 138);
  });
  if (c.tag) { c.tag.material.map.dispose(); c.tag.material.map = t; c.tag.material.needsUpdate = true; }
}
function shortName(def) { return def.name.replace(/„.*”/, '').replace(/^(FSO|FSC|VW|Daewoo|Polski)\s/, '').trim(); }
function openTalk() { talk = { haggle: {} }; showTalk('Dzień dobry, szefie! Pan Zdzisiu, do usług. Co pana interesuje?', mainOptions()); }
function closeTalk() { talk = null; $('talk').style.display = 'none'; }
function mainOptions() {
  const opts = KOMIS.cars.map(c => [`Ile za ${shortName(c.def)}?`, () => askCar(c)]);
  opts.push(['Ma pan dla mnie jakąś robotę?', orderOffer], ['Co mi pan poleci?', recommend], ['Do widzenia', () => { say('Pan Zdzisiu', 'Zapraszam ponownie! Zamiana, kredyt, wszystko się da!'); closeTalk(); }]);
  return opts;
}
function askCar(c) {
  const def = c.def, lines = CAR_TALK[c.model] || [def.tag];
  const sale = c.price < def.price ? ` (było ${def.price.toLocaleString('pl-PL')} zł, dla pana taniej)` : '';
  const txt = `${def.name}: ${c.price.toLocaleString('pl-PL')} zł${sale}. ${pick(lines)} Maksymalnie ${Math.round(def.vmax * 3.6)} km/h.`;
  const opts = [[`Kupuję za ${c.price.toLocaleString('pl-PL')} zł`, () => { closeTalk(); buyCar(c); }]];
  if ((talk.haggle[c.model] || 0) < 2) opts.push(['Za drogo, opuść pan trochę', () => haggle(c)]);
  opts.push(['Pokaż mi coś innego', () => showTalk('No to proszę, wszystko stoi na placu. Co pana interesuje?', mainOptions())], ['Do widzenia', closeTalk]);
  showTalk(txt, opts);
}
function haggle(c) {
  const n = (talk.haggle[c.model] = (talk.haggle[c.model] || 0) + 1);
  let txt;
  if (n === 1 && Math.random() < 0.65) {
    const cut = Math.round(c.price * rand(0.08, 0.22) / 50) * 50; c.price -= cut; updateTag(c);
    txt = pick(['Dobra, dla pana opuszczę ' + cut + ' zł. Ale tylko dlatego, że ma pan uczciwe oczy.', 'Ech, zabija mnie pan... ' + cut + ' zł mniej i ani grosza więcej!', 'Niech stracę! Minus ' + cut + ' zł, ale żona mnie zabije.']);
  } else if (n === 1) txt = pick(['Panie, to już cena dla rodziny! Taniej nie będzie.', 'Taniej? Sam bym go wtedy kupił!']);
  else if (Math.random() < 0.35) { const up = Math.round(c.price * 0.1 / 50) * 50; c.price += up; updateTag(c); txt = 'No to teraz pan przesadził. Cena idzie w górę o ' + up + ' zł. Za nerwy.'; }
  else txt = 'Panie, ja tu nie mam promocji jak w markecie. Ostateczna cena!';
  say('Pan Zdzisiu', txt);
  askCarAfter(c, txt);
}
function askCarAfter(c, txt) {
  const opts = [[`Kupuję za ${c.price.toLocaleString('pl-PL')} zł`, () => { closeTalk(); buyCar(c); }]];
  if ((talk.haggle[c.model] || 0) < 2) opts.push(['Jeszcze trochę taniej?', () => haggle(c)]);
  opts.push(['Pokaż mi coś innego', () => showTalk('No to proszę, co jeszcze?', mainOptions())], ['Do widzenia', closeTalk]);
  showTalk(txt + ` Teraz: ${c.price.toLocaleString('pl-PL')} zł.`, opts);
}
function recommend() {
  const can = KOMIS.cars.filter(c => c.price <= money).sort((a, b) => b.price - a.price);
  if (!can.length) {
    const cheap = KOMIS.cars.slice().sort((a, b) => a.price - b.price)[0];
    showTalk(cheap ? `Na razie pana stać na zapach do auta. Brakuje ${(cheap.price - money).toLocaleString('pl-PL')} zł do ${shortName(cheap.def)}. Niech pan wróci z gotówką!` : 'Wszystko sprzedane, szefie!', mainOptions());
  } else { const c = can[0]; showTalk(`Za pana ${money.toLocaleString('pl-PL')} zł polecam ${c.def.name} za ${c.price.toLocaleString('pl-PL')} zł. ${pick(CAR_TALK[c.model] || [''])}`, [[`Biorę ${shortName(c.def)}`, () => { closeTalk(); buyCar(c); }], ...mainOptions()]); }
}
function showTalk(text, opts, who = 'Pan Zdzisiu — Komis Auto-Mirex') {
  if (document.exitPointerLock && document.pointerLockElement) document.exitPointerLock();
  const el = $('talk'); el.innerHTML = '';
  const h = document.createElement('div'); h.className = 'who'; h.textContent = who;
  const p = document.createElement('div'); p.className = 'txt'; p.textContent = text;
  el.append(h, p);
  talk.opts = opts;
  opts.forEach(([label, fn], i) => {
    const b = document.createElement('button'); b.textContent = (MOBILE || i > 9 ? '' : ((i + 1) % 10) + '. ') + label;
    const go = e => { e.preventDefault(); e.stopPropagation(); fn(); };
    b.addEventListener('click', go); b.addEventListener('touchstart', go, { passive: false });
    el.append(b);
  });
  el.style.display = 'block';
}
addEventListener('keydown', e => {
  if (!talk) return;
  if (e.code === 'Escape') closeTalk();
  const n = e.key === '0' ? 10 : parseInt(e.key); if (n >= 1 && n <= (talk.opts || []).length) talk.opts[n - 1][1]();
});


// ================= misje w stylu GTA =================
// miejsca w Warszawie (cele kursow taksowki)
const PLACES = [
  ['Dworzec Centralny', 52.2287, 21.0035], ['Pałac Kultury', 52.2318, 21.0060], ['Plac Zamkowy', 52.2477, 21.0137],
  ['Stadion Narodowy', 52.2395, 21.0458], ['Rondo ONZ', 52.2329, 20.9981], ['Nowy Świat', 52.2337, 21.0186],
  ['Plac Trzech Krzyży', 52.2286, 21.0233], ['Hala Mirowska', 52.2393, 20.9952], ['Centrum Nauki Kopernik', 52.2419, 21.0287],
  ['Plac Bankowy', 52.2442, 21.0034], ['Ogród Saski', 52.2410, 21.0089], ['Plac Konstytucji', 52.2228, 21.0157],
  ['Dworzec Wileński', 52.2547, 21.0353], ['Bazar Różyckiego', 52.2510, 21.0390], ['Uniwersytet Warszawski', 52.2403, 21.0189],
];
const TAXI_HELLO = ['Na {d}, szybko, bo się spóźnię!', 'Dzień dobry, {d} poproszę. Tylko nie przez Wisłostradę!', 'Panie kierowco, {d}. Ile to będzie kosztować?', '{d}! Żona czeka z obiadem!', 'Do {d} i proszę nie gadać o polityce.'];
const TAXI_OK = ['Dziękuję, reszty nie trzeba!', 'No, szybciej niż autobusem!', 'Pierwszy raz jechałam z takim kierowcą... chyba ostatni.'];
const TAXI_FAIL = ['Wysiadam! Pan jedzie jak Maluchem pod górę!', 'Spóźniłem się przez pana! Nie płacę!'];
let MIS = null;                                  // aktywna misja
const MBLIP = [];                                // punkty startu misji
function lonlatXZ(lat, lon) { return lonlat(lat, lon); }
function beam(color, h = 90, r = 3) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 20, 1, true), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.32, side: THREE.FrontSide, depthWrite: false, fog: false }));
  m.geometry.translate(0, h / 2, 0); scene.add(m); return m;
}
function labelSprite(text, bg, fg) {
  const t = textCanvas(512, 128, (g, w, h) => { g.fillStyle = bg; g.fillRect(0, 0, w, h); g.strokeStyle = '#000'; g.lineWidth = 8; g.strokeRect(4, 4, w - 8, h - 8); g.fillStyle = fg; g.font = 'bold 72px Impact, Arial Black, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, h / 2 + 4); });
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthWrite: false, fog: false })); s.scale.set(8, 2, 1); return s;
}
function nodeNear(x, z, rmin, rmax, cls = 2) {
  for (let k = 0; k < 120; k++) { const e = pick(CAR.trafficEdges); if (e[2] > cls) continue; const d = Math.hypot(NX[e[0]] - x, NZ[e[0]] - z); if (d >= rmin && d <= rmax) return e[0]; }
  return nearestNode(CAR, x, z, 400);
}
function setupMissionBlips(sx, sz) {
  // postoj taksowek pod Dworcem Centralnym, start wyscigow na Rondzie ONZ
  const defs = [['taxi', 'T', 'TAXI', '#f5c400', '#111', 0xffd400, 52.2290, 21.0060], ['race', 'W', 'WYŚCIG', '#d01818', '#fff', 0xff2020, 52.2335, 20.9995]];
  for (const [type, letter, label, bg, fg, col, lat, lon] of defs) {
    const [x, z] = lonlat(lat, lon), n = nearestNode(CAR, x, z, 300); if (n < 0) continue;
    const b = beam(col, 60, 4); b.position.set(NX[n], NY[n], NZ[n]);
    const s = labelSprite(label, bg, fg); s.position.set(NX[n], NY[n] + 9, NZ[n]); scene.add(s);
    MBLIP.push({ type, letter, x: NX[n], z: NZ[n], y: NY[n], node: n, beam: b, sprite: s, bg });
  }
}
const MNAME = { taxi: 'Taksówkarz', race: 'Wyścig uliczny' };
function missionAtPlayer() {
  if (MIS || !player.car) return null;
  const p = player.car.obj.position;
  for (const b of MBLIP) if (Math.hypot(b.x - p.x, b.z - p.z) < 9) return b;
  return null;
}
function startMission(b) { if (b.type === 'taxi') startTaxi(); else startRace(b); }
function endMission(text, color = '#7ee07e') {
  if (!MIS) return;
  if (MIS.cleanup) MIS.cleanup();
  MIS = null; if (text) showMsg(text, 3, color);
  $('timer').style.display = 'none';
}
function fmtTime(s) { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }

// ---- Taksowkarz (jak Taxi Driver w GTA) ----
function startTaxi() {
  const car = player.car;
  const sign = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.22, 0.3), [std({ color: 0xf5c400 }), std({ color: 0xf5c400 }), std({ color: 0xf5c400 }), std({ color: 0xf5c400 }),
    std({ map: shopSign('TAXI', '#f5c400', '#111', 256, 80), emissiveMap: shopSign('TAXI', '#f5c400', '#111', 256, 80), emissive: 0xffffff, emissiveIntensity: 0.8 }), std({ map: shopSign('TAXI', '#f5c400', '#111', 256, 80) })]);
  sign.position.set(0, (car.roof || 1.2) + 0.12, 0.1); car.obj.add(sign);
  MIS = { type: 'taxi', car, sign, fares: 0, earned: 0, cleanup() { car.obj.remove(sign); if (MIS.pass) scene.remove(MIS.pass.root); if (MIS.mark) scene.remove(MIS.mark); } };
  showMsg('TAKSÓWKARZ', 2, '#f5c400'); say('Łysy', 'Dobra, pobawimy się w taksówkę. Bez licencji, ale z sercem!');
  newFare();
}
function newFare() {
  const p = player.car.obj.position;
  const e = randomEdgeNear(PED.walkEdges, p.x, p.z, 150, 500) || randomEdgeNear(CAR.trafficEdges, p.x, p.z, 150, 500);
  const x = NX[e[0]], z = NZ[e[0]], y = NY[e[0]];
  const pass = randomNPC(); pass.root.position.set(x, y, z); scene.add(pass.root);
  if (MIS.mark) scene.remove(MIS.mark);
  MIS.mark = beam(0x40ff70, 40, 2.5); MIS.mark.position.set(x, y, z);
  Object.assign(MIS, { stage: 'pickup', pass, tx: x, tz: z, time: 75 });
}
function updateTaxi(dt) {
  const M_ = MIS, car = M_.car, p = car.obj.position;
  M_.time -= dt;
  if (M_.pass) M_.pass.mixer.update(dt);
  if (M_.stage === 'pickup') {
    $('mission').textContent = 'Taksówka: odbierz pasażera (zielony znacznik)';
    if (M_.pass) { const pp = M_.pass.root.position; M_.pass.root.rotation.y = headingOf(p.x - pp.x, p.z - pp.z); }
    if (Math.hypot(M_.tx - p.x, M_.tz - p.z) < 8 && Math.abs(car.speed) < 3) {
      scene.remove(M_.pass.root); M_.pass = null;
      const [name, lat, lon] = pick(PLACES.filter(pl => { const [x, z] = lonlat(pl[1], pl[2]); return Math.hypot(x - p.x, z - p.z) > 400; }) || PLACES);
      const [dx, dz] = lonlat(lat, lon), n = nearestNode(CAR, dx, dz, 300);
      M_.dest = name; M_.tx = NX[n]; M_.tz = NZ[n]; M_.stage = 'drive';
      const dist = Math.hypot(M_.tx - p.x, M_.tz - p.z); M_.dist = dist; M_.time = dist / 8.5 + 25;
      M_.mark.material.color.setHex(0xffd400); M_.mark.position.set(M_.tx, NY[n], M_.tz);
      say('Pasażer', pick(TAXI_HELLO).replace('{d}', name));
    } else if (M_.time <= 0) { say('Łysy', 'Klient się zmył. Następny!'); scene.remove(M_.pass.root); newFare(); }
  } else {
    $('mission').textContent = `Taksówka: zawieź pasażera — ${M_.dest}`;
    if (Math.hypot(M_.tx - p.x, M_.tz - p.z) < 10 && Math.abs(car.speed) < 4) {
      const fare = Math.round(M_.dist * 4 / 10) * 10, tip = Math.min(Math.round(fare * 0.5 / 10) * 10, Math.round(Math.max(0, M_.time) * 8 / 10) * 10);
      addMoney(fare + tip); M_.fares++; M_.earned += fare + tip;
      showMsg(`Kurs: +${fare} zł` + (tip ? ` (napiwek ${tip})` : ''), 2.5, '#7ee07e'); say('Pasażer', pick(TAXI_OK));
      newFare();
    } else if (M_.time <= 0) { say('Pasażer', pick(TAXI_FAIL)); showMsg('Za wolno! Bez zapłaty', 2, '#ff6b5a'); newFare(); }
  }
  $('timer').textContent = fmtTime(M_.time); $('timer').style.display = 'block';
  M_.mark.material.opacity = 0.25 + Math.sin(performance.now() / 150) * 0.1;
}

// ---- Wyscig uliczny ----
function startRace(b) {
  const start = b.node, p = player.car.obj.position;
  let path = null;
  for (let k = 0; k < 12 && !path; k++) { const tgt = nodeNear(NX[start], NZ[start], 900, 1500, 2); const pth = astar(CAR, start, tgt, true); if (pth && pth.length > 8) path = pth; }
  if (!path) { showMsg('Dziś nie ma chętnych na wyścig', 2); return; }
  // punkty kontrolne co ok. 150 m
  const cps = []; let acc = 0;
  for (let i = 1; i < path.length; i++) { acc += Math.hypot(NX[path[i]] - NX[path[i - 1]], NZ[path[i]] - NZ[path[i - 1]]); if (acc > 150 || i === path.length - 1) { cps.push(i); acc = 0; } }
  const h = headingOf(NX[path[1]] - NX[path[0]], NZ[path[1]] - NZ[path[0]]), r = [Math.cos(h), -Math.sin(h)], f = fwd(h);
  const car = player.car; setCarPos(car, NX[start], NZ[start], h); car.speed = 0; camYaw = h;
  const rivals = [];
  const names = [['golf8', 'Seba w Golfie'], ['octavia', 'Janusz w Octavii'], ['tesla', 'Kuba w Tesli']];
  names.forEach(([m, nm], i) => {
    const c = makeCar(pick(CAR_DEFS[m].cols), false, m); c.kind = 'racer'; c.rname = nm; c.pi = 1; c.cp = 0; c.stuckT = 0; c.revT = 0; c.skill = rand(0.86, 0.97);
    const side = (i % 2 ? 1 : -1) * 3.2, back = i === 2 ? -6 : 0;
    setCarPos(c, NX[start] + r[0] * side - f.x * back, NZ[start] + r[1] * side - f.z * back, h); rivals.push(c);
  });
  const cpBeam = beam(0xff2020, 50, 4);
  MIS = { type: 'race', path, cps, cp: 0, rivals, cpBeam, count: 3.5, t: 0, done: [], cleanup() { scene.remove(cpBeam); for (const c of rivals) if (cars.includes(c)) removeCar(c); } };
  placeCp();
  say('Łysy', 'Panowie, kto przegra, ten stawia kebaba!');
}
function placeCp() { const n = MIS.path[MIS.cps[MIS.cp]]; MIS.cpBeam.position.set(NX[n], NY[n], NZ[n]); MIS.cpBeam.material.color.setHex(MIS.cp === MIS.cps.length - 1 ? 0xffffff : 0xff2020); }
function updateRacer(c, dt) {
  const M_ = MIS; if (!M_ || M_.type !== 'race' || M_.count > 0) { c.speed = 0; return; }
  const p = c.obj.position, path = M_.path;
  while (c.pi < path.length - 1 && Math.hypot(NX[path[c.pi]] - p.x, NZ[path[c.pi]] - p.z) < 11) c.pi++;
  if (c.pi >= path.length - 1 && Math.hypot(NX[path[c.pi]] - p.x, NZ[path[c.pi]] - p.z) < 12) { if (!M_.done.includes(c)) M_.done.push(c); driveCar(c, 0, 0, true, dt, 10); return; }
  const n = path[c.pi], diff = wrap(headingOf(NX[n] - p.x, NZ[n] - p.z) - c.heading);
  let steer = clamp(-diff * 2.4, -1, 1), thr = Math.abs(diff) > 1.0 && c.speed > 12 ? -0.5 : 1;
  if (c.revT > 0) { c.revT -= dt; thr = -1; steer = -steer; } else if (Math.abs(c.speed) < 1.5) { c.stuckT += dt; if (c.stuckT > 1.5) { c.revT = 1; c.stuckT = 0; } } else c.stuckT = 0;
  driveCar(c, thr, steer, false, dt, c.def.vmax * c.skill);
}
function updateRace(dt) {
  const M_ = MIS, car = player.car, p = car.obj.position;
  if (M_.count > 0) {
    M_.count -= dt; car.speed = 0;
    const n = Math.ceil(M_.count); if (n !== M_.lastN) { M_.lastN = n; showMsg(n > 3 ? '' : n > 0 ? String(n) : 'START!', 0.9, n > 0 ? '#ffffff' : '#7ee07e'); }
    $('mission').textContent = 'Wyścig: przygotuj się!'; $('timer').style.display = 'none'; return;
  }
  M_.t += dt;
  const cpn = M_.path[M_.cps[M_.cp]];
  if (Math.hypot(NX[cpn] - p.x, NZ[cpn] - p.z) < 14) {
    M_.cp++;
    if (M_.cp >= M_.cps.length) {
      const place = M_.done.length + 1, prize = [8000, 3000, 1000, 0][place - 1];
      addMoney(prize); endMission(`META! Miejsce ${place}/4` + (prize ? ` +${prize} zł` : ''), place === 1 ? '#7ee07e' : '#ffffff');
      say('Łysy', place === 1 ? 'Kebab na wasz koszt, frajerzy!' : 'Następnym razem was wyprzedzę, zobaczycie!');
      return;
    }
    placeCp();
  }
  // pozycja w wyscigu
  const prog = c => c.pi + (c.done ? 1000 : 0);
  let myIdx = M_.cps[Math.max(0, M_.cp - 1)] || 0;
  let pos = 1 + M_.rivals.filter(c => M_.done.includes(c) || c.pi > myIdx + 1).length;
  $('mission').textContent = `Wyścig: punkt ${M_.cp + 1}/${M_.cps.length} • miejsce ${Math.min(pos, 4)}/4`;
  $('timer').textContent = fmtTime(M_.t); $('timer').style.display = 'block';
  if (M_.t > 300) endMission('Wyścig przerwany', '#ff6b5a');
}

// ---- Zamowienia Pana Zdzisia (jak Import/Export w GTA SA) ----
function orderOffer() {
  if (MIS && MIS.type === 'order') { showTalk(`Szefie, czekam na ${CAR_DEFS[MIS.model].name}. Klient się niecierpliwi!`, [['Rezygnuję z zamówienia', () => { endMission('Zamówienie anulowane', '#ff6b5a'); showTalk('Szkoda. Jak pan zmieni zdanie, to wiadomo gdzie mnie szukać.', mainOptions()); }], ...mainOptions()]); return; }
  if (MIS) { showTalk('Najpierw pan skończy, co pan zaczął, potem pogadamy.', mainOptions()); return; }
  const m = pick(['corolla', 'octavia', 'sportage', 'golf8', 'tesla', 'ducato', 'passat']), def = CAR_DEFS[m];
  const reward = Math.round((def.price * 0.2 + 1500) / 100) * 100;
  showTalk(`Mam klienta, szuka ${def.name}. Jeździ ich trochę po mieście. Przyprowadź mi taki na plac, płacę ${reward.toLocaleString('pl-PL')} zł. Papiery? Panie, papiery to ja załatwię.`,
    [['Biorę tę robotę!', () => { MIS = { type: 'order', model: m, reward, cleanup() { } }; closeTalk(); showMsg('ZAMÓWIENIE: ' + def.name, 2.5, '#5aa0ff'); }], ['Nie dziś', () => showTalk('Jak pan woli. Robota nie zając.', mainOptions())]]);
}
function updateOrder() {
  const def = CAR_DEFS[MIS.model];
  $('mission').textContent = `Zamówienie: przyprowadź ${def.name} do komisu (niebieskie K)`;
  const c = player.car;
  if (c && c.model === MIS.model && !c.owned && KOMIS && inKomis(c.obj.position.x, c.obj.position.z, 0) && Math.abs(c.speed) < 3) {
    const reward = MIS.reward; endMission(`Zamówienie: +${reward.toLocaleString('pl-PL')} zł`);
    addMoney(reward); say('Pan Zdzisiu', 'Piękny! Niemiec... znaczy klient będzie zachwycony. Kluczyki proszę.');
    enterExit(); removeCar(c);
  }
}
function updateMissions(dt) {
  if (!MIS) return false;
  if (MIS.type === 'taxi') { if (player.car !== MIS.car) { endMission(`Koniec zmiany. Kursy: ${MIS.fares}, zarobek: ${MIS.earned} zł`); return false; } updateTaxi(dt); }
  else if (MIS.type === 'race') { if (!player.car) { endMission('Wyścig przerwany — wysiadłeś z auta', '#ff6b5a'); return false; } updateRace(dt); }
  else if (MIS.type === 'order') updateOrder();
  return !!MIS;
}

// ================= akcja (F / przycisk) =================
function currentAction() {
  if (!player.obj) return null;
  if (inside) { const d = inside.door, pp = player.obj.position; if (d && Math.hypot(d.x - pp.x, d.z - pp.z) < 1.4) return { text: 'Wyjdź na zewnątrz', fn: exitBuilding };
    { const xa = extInsideAction(); if (xa) return xa; }
    if (inside.products) { let best = null, bd = 1.1; for (const it of inside.products) { const dd = Math.hypot(it.x - pp.x, it.z - pp.z); if (dd < bd) { bd = dd; best = it; } }
      if (best) { const [nm, pr] = best.p; return { text: `Kup: ${nm} — ${pr.toFixed(2).replace('.', ',')} zł`, fn: () => { const c = Math.ceil(pr * discFor(inside)); if (money < c) { showMsg('Za mało kasy', 1.5, '#ff6b5a'); return; } addMoney(-c, 'Zakupy'); onShopBuy(c); SFX.cash(); showMsg(nm + ' do koszyka', 1.8, '#7ee07e'); say('Łysy', pick(['O, to się przyda.', 'Biorę, raz się żyje.', 'Na mieście drożej.', 'Paragon niepotrzebny.']), 8); } }; } }
    return null; }
  const mb = missionAtPlayer(); if (mb) return { text: 'Zacznij: ' + (mb.night ? 'Nocny wyścig' : MNAME[mb.type]), fn: () => startMission(mb) };
  { const xa = extAction(); if (xa) return xa; }
  if (player.car) return { text: 'Wysiądź', fn: enterExit, quiet: true };
  const p = player.obj.position;
  let best = null, bd = 4.5;
  for (const c of cars) { const d = dist2(c.obj.position, p); if (d < bd) { bd = d; best = c; } }
  if (KOMIS && KOMIS.seller && dist2(KOMIS.seller.root.position, p) < 3) return { text: 'Zapytaj Pana Zdzisia o ceny', fn: openTalk };
  if (best && best.kind === 'forsale' && bd < 3.4) return { text: `Kup ${best.def.name} — ${best.price.toLocaleString('pl-PL')} zł`, fn: () => buyCar(best) };
  if (best && best.kind !== 'forsale') return { text: best.kind === 'traffic' && best.driver ? 'Ukradnij auto' : 'Wsiądź', fn: enterExit };
  const eid = nearestEdge(p.x, p.z, 2.2);
  if (eid >= 0) { const bi = EDGEB[eid], tp = interiorType(bi); if (tp) return { text: STATE.flat && STATE.flat.bi === bi ? 'Wejdź do swojego mieszkania' : INT_NAMES[tp], fn: () => enterBuilding(bi, eid) }; }
  return extActionLow();
}
let actNow = null;
function action() { if (talk || INTRO || uiOpen()) return; const a = currentAction(); if (a) a.fn(); }



// ================= intro: historia Lysego (sceny jak w nagraniu, w rytm muzyki) =================
// czasy ciec wziete z nagrania: 2.0, 5.7, 8.33, 15.93, 17.73, 19.77, 21.17, 23.2, 30.37 (wybuch)
const BOOM = 29.35, INTRO_END = 31.4, BEAT = 0.511, BEAT0 = 0.26;
const CUTS = [0, 2.0, 5.7, 8.33, 15.93, 17.73, 19.77, 21.17, 23.2, BOOM, INTRO_END];
// narracja (wlasnymi slowami, w tych samych momentach co napisy w nagraniu)
const NARR = [];   // intro bez napisow (sama muzyka i obraz)
let INTRO = null;
// ---- intro jako nagrany film (intro.mp4): rusza od razu po kliknieciu GRAJ, a miasto laduje sie w tle ----
const REC = /[?&]rec/.test(location.search);
let WORLD_READY = false, VIDEO_STARTED = false, POWITANIE_GO = null, videoDoneRes;
const VIDEO_DONE = new Promise(r => videoDoneRes = r);
function playIntroVideo(again = false) {
  const v = $('ivideo'), box = $('ivbox'); if (!v) { videoDoneRes(); return; }
  VIDEO_STARTED = true; box.style.display = 'block'; v.currentTime = 0; v.muted = false; v.volume = 1;
  const fin = () => { v.pause(); box.style.display = 'none'; if (again) return; if (WORLD_READY) videoDoneRes(); else { $('loadtxt').textContent = 'Kończę ładowanie miasta...'; $('playbtn').style.display = 'none'; const iv = setInterval(() => { if (WORLD_READY) { clearInterval(iv); videoDoneRes(); } }, 200); } };
  v.onended = fin; v.onerror = () => { box.style.display = 'none'; if (!again) videoDoneRes(); };
  $('ivskip').onclick = $('ivskip').ontouchstart = e => { e.preventDefault(); fin(); };
  v.play().catch(() => { v.muted = true; v.play().catch(fin); });
}
if (!REC) { const b0 = document.getElementById('playbtn'); if (b0) { b0.style.display = 'block'; b0.textContent = '▶ GRAJ'; const go = e => { e.preventDefault(); if (VIDEO_STARTED) return; b0.style.display = 'none'; playIntroVideo(); }; b0.addEventListener('click', go); b0.addEventListener('touchstart', go, { passive: false }); } }
const introAudio = new Audio('audio/intro.m4a'); introAudio.preload = 'auto';
const ease = t => t * t * (3 - 2 * t);
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

function actor(sc, kind = 'reggie', tint = null, scale = 1, opt = {}) {
  const a = RIG_FILES[kind] ? rigNPC(kind) : npcHuman(kind, tint, {}, opt); a.root.scale.setScalar(scale); a.root.rotation.order = 'YXZ'; sc.add(a.root);
  INTRO.actors.push(a); return a;
}
// poza: nogi/rece (radiany): legL, legR (+ = do przodu), armLX, armRX (+ = do przodu), armLZ, armRZ (+ = w bok/do gory)
// stoi i rozglada sie (glowa, przenoszenie ciezaru, drapanie po karku od czasu do czasu)
function lookAround(t) {
  const look = Math.sin(t * 0.9) * 0.55 + Math.sin(t * 2.3) * 0.1, w = Math.sin(t * 0.6);
  const scratch = clamp(Math.sin(t * 0.45) * 3 - 2.2, 0, 1);
  return { head: [0.05 + 0.05 * Math.sin(t * 1.7), look, 0.04 * w], chest: [0, look * 0.25, 0], hips: [0, 0, 0.04 * w], hipX: 0.03 * w, legR: [0, 0, 0.03 + 0.03 * w], legL: [0, 0, 0.03 - 0.03 * w], knR: 0.05 + 0.08 * Math.max(0, -w), knL: 0.05 + 0.08 * Math.max(0, w),
    armR: [0.05 + 1.1 * scratch, 0, -0.07 + 0.6 * scratch], elR: [0.3 + 1.8 * scratch, 0, 0], armL: [0.04 + 0.03 * w, 0, -0.07], elL: [0.3, 0, 0] };
}
function pose(a, p) { if (!a.human) return; a.human.setPose(Object.assign(idlePose(a.human.t, a.human.seed), p)); }
function buildScooter(sc) {
  const g = new THREE.Group(), m = std({ color: 0x1a1a1c, roughness: 0.5, metalness: 0.4 }), wm = std({ color: 0x0a0a0a, roughness: 0.8 });
  const add = (geo, mat, x, y, z) => { const b = new THREE.Mesh(geo, mat); b.position.set(x, y, z); b.castShadow = true; g.add(b); return b; };
  add(new THREE.BoxGeometry(0.17, 0.06, 0.85), m, 0, 0.12, 0);
  add(new THREE.CylinderGeometry(0.025, 0.025, 1.0, 8), m, 0, 0.62, -0.45).rotation.x = -0.12;
  add(new THREE.CylinderGeometry(0.02, 0.02, 0.55, 8).rotateZ(Math.PI / 2), m, 0, 1.12, -0.5);
  for (const z of [-0.45, 0.42]) add(new THREE.CylinderGeometry(0.1, 0.1, 0.05, 14).rotateZ(Math.PI / 2), wm, 0, 0.1, z);
  const l = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.04, 0.02), HEAD_MAT); l.position.set(0, 1.0, -0.52); g.add(l);
  sc.add(g); INTRO.props.push([g, sc]); return g;
}
function cobbleTex() {
  const t = canvasTex(512, 512, (g, w, h) => { g.fillStyle = '#3a3836'; g.fillRect(0, 0, w, h); for (let y = 0; y < h; y += 32) for (let x = -((y / 32) % 2) * 16; x < w; x += 32) { const v = 70 + Math.random() * 45 | 0; g.fillStyle = `rgb(${v},${v - 3},${v - 7})`; g.beginPath(); g.ellipse(x + 16, y + 16, 14, 13, 0, 0, Math.PI * 2); g.fill(); } });
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(4, 3); return t;
}
function face(a, x, z) { const p = a.root.position; a.root.rotation.y = headingOf(x - p.x, z - p.z); }
function propMesh(geo, mat, x, y, z, sc = scene) { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; sc.add(m); INTRO.props.push([m, sc]); return m; }
// sciana budynku blisko startu (sklep albo blok)
function pipBuilding(bi, x, z) {
  let c = false;
  for (const r of MAP.b[bi].slice(6)) { const n = r.length / 2; for (let i = 0, j = n - 1; i < n; j = i++) { const xi = r[i * 2] / 10, zi = r[i * 2 + 1] / 10, xj = r[j * 2] / 10, zj = r[j * 2 + 1] / 10; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } }
  return c;
}
function freeSpot(x, z) { return !insideBuilding(x, z) && !pushOut(x, z, 1.5).hit && !waterAt(x, z); }
let treeGrid = null;
function treesNear(x, z, r) {
  if (!treeGrid) { treeGrid = new Map(); for (const arr of [MAP.t, MAP.st]) for (let i = 0; i < arr.length; i += 2) { const k = Math.floor(arr[i] / 10) * 100003 + Math.floor(arr[i + 1] / 10); let c = treeGrid.get(k); if (!c) treeGrid.set(k, c = []); c.push(arr[i], arr[i + 1]); } }
  for (let gx = Math.floor((x - r) / 10); gx <= Math.floor((x + r) / 10); gx++) for (let gz = Math.floor((z - r) / 10); gz <= Math.floor((z + r) / 10); gz++) { const c = treeGrid.get(gx * 100003 + gz); if (c) for (let i = 0; i < c.length; i += 2) if (Math.hypot(c[i] - x, c[i + 1] - z) < r) return true; }
  return false;
}
function findWall(test, rmax = 450, clearTrees = 0) {
  let best = null, bd = Infinity; const S = SPAWN;
  for (let id = 0; id < EDGES.length / 4; id++) {
    const ax = EDGES[id * 4], az = EDGES[id * 4 + 1], bx = EDGES[id * 4 + 2], bz = EDGES[id * 4 + 3];
    const mx = (ax + bx) / 2, mz = (az + bz) / 2, d = Math.hypot(mx - S.x, mz - S.z), len = Math.hypot(bx - ax, bz - az);
    if (d > rmax || d >= bd || len < 10 || len > 45 || !test(EDGEB[id])) continue;
    let nx = (bz - az) / len, nz = -(bx - ax) / len;
    if (pipBuilding(EDGEB[id], mx + nx * 1.5, mz + nz * 1.5)) { nx = -nx; nz = -nz; }
    if (clearTrees && (treesNear(mx + nx * 5, mz + nz * 5, clearTrees) || treesNear(mx + nx * 2, mz + nz * 2, 4))) continue;
    if (pipBuilding(EDGEB[id], mx + nx * 1.5, mz + nz * 1.5) || insideBuilding(mx + nx * 4, mz + nz * 4) || pushOut(mx + nx * 6, mz + nz * 6, 3).hit || waterAt(mx + nx * 6, mz + nz * 6)) continue;
    bd = d; best = { mx, mz, nx, nz, ex: (bx - ax) / len, ez: (bz - az) / len, len, y: terrainY(mx + nx * 3, mz + nz * 3), bi: EDGEB[id] };
  }
  return best;
}
// prosty odcinek torow tramwajowych
function findTram(rmin, rmax, need = 110) {
  const S = SPAWN; let best = null, bd = Infinity;
  for (const [kind, bridge, c] of MAP.rail) {
    if (kind !== 1 || bridge) continue;
    const pts = pairs(c, 0.1);
    for (let i = 0; i < pts.length - 1; i++) {
      const d = Math.hypot(pts[i][0] - S.x, pts[i][1] - S.z); if (d < rmin || d > rmax || d >= bd) continue;
      let L = 0, j = i; while (j < pts.length - 1 && L < need) { L += Math.hypot(pts[j + 1][0] - pts[j][0], pts[j + 1][1] - pts[j][1]); j++; }
      if (L < need) continue;
      const dx = pts[j][0] - pts[i][0], dz = pts[j][1] - pts[i][1], dl = Math.hypot(dx, dz);
      if (dl < L * 0.97) continue;                     // musi byc prosto
      const cx = (pts[i][0] + pts[j][0]) / 2, cz = (pts[i][1] + pts[j][1]) / 2;
      if (insideBuilding(cx, cz)) continue;
      const ux = dx / dl, uz = dz / dl; let side = 0;
      for (const s of [1, -1]) if (!side && freeSpot(cx - uz * 9 * s, cz + ux * 9 * s) && freeSpot(cx - uz * 13 * s, cz + ux * 13 * s)) side = s;
      if (!side) continue;
      bd = d; best = { cx, cz, dx: ux, dz: uz, L: dl, y: terrainY(cx, cz), side };
    }
  }
  return best;
}
function buildTrain(top, bottom, cars, carLen, nose = top, sc = scene) {
  // wspolczesny tramwaj / pociag: niska podloga, duze okna, zaokraglony nos
  const g = new THREE.Group();
  const mTop = std({ color: top, roughness: 0.35, metalness: 0.2 }), mBot = std({ color: bottom, roughness: 0.4 }), mNose = std({ color: nose, roughness: 0.35 });
  const mWin = std({ color: 0x0c1014, emissive: 0xfff0d8, emissiveIntensity: 0.9, roughness: 0.1, metalness: 0.3 });
  const mSkirt = std({ color: 0x2a2c30, roughness: 0.7 }), mRoof = std({ color: 0xb8bcc0, roughness: 0.5 });
  for (let k = 0; k < cars; k++) {
    const z = k * (carLen + 0.4);
    const add = (geo, m, x, y, zz = 0) => { const b = new THREE.Mesh(geo, m); b.position.set(x, y, z + zz); b.castShadow = true; g.add(b); return b; };
    add(new THREE.BoxGeometry(2.5, 0.45, carLen), mSkirt, 0, 0.45);
    add(new THREE.BoxGeometry(2.5, 0.7, carLen), mBot, 0, 1.0);
    add(new THREE.BoxGeometry(2.52, 1.25, carLen - 0.4), mWin, 0, 1.95);
    add(new THREE.BoxGeometry(2.5, 0.35, carLen), mTop, 0, 2.75);
    add(new THREE.BoxGeometry(2.1, 0.3, carLen * 0.6), mRoof, 0, 3.05);
    if (k === 0) {
      const n = add(new THREE.CylinderGeometry(1.25, 1.25, 2.6, 16, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateY(Math.PI / 2), mNose, 0, 1.6, -carLen / 2);
      n.scale.set(1, 1, 0.6);
      const ws = add(new THREE.PlaneGeometry(2.0, 1.1), mWin, 0, 2.1, -carLen / 2 - 0.66); ws.rotation.set(-0.35, Math.PI, 0);
      for (const sx of [-0.8, 0.8]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.1, 0.05), HEAD_MAT); l.position.set(sx, 0.95, z - carLen / 2 - 0.72); g.add(l); }
    }
  }
  sc.add(g); INTRO.props.push([g, sc]); return g;
}
// wspolczesny elektryczny zespol trakcyjny (biel, zielony pas, zolte czolo i drzwi)
function buildEMU(cars = 3, L = 22) {
  const g = new THREE.Group(), W = 2.9;
  const side = canvasTex(1024, 128, (c, w, h) => {
    c.fillStyle = '#f4f4f2'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#1e8a3a'; c.fillRect(0, h * 0.74, w, h * 0.12); c.fillStyle = '#f2c500'; c.fillRect(0, h * 0.86, w, h * 0.04);
    const win = (x, ww) => { c.fillStyle = '#12181e'; c.beginPath(); c.roundRect(x, h * 0.22, ww, h * 0.36, 6); c.fill(); c.fillStyle = 'rgba(160,190,220,0.25)'; c.fillRect(x + 2, h * 0.23, ww * 0.35, h * 0.3); };
    for (let x = 30; x < w - 60; x += 70) if (Math.abs(x - w * 0.25) > 60 && Math.abs(x - w * 0.75) > 60) win(x, 56);
    for (const dx of [0.25, 0.75]) { const x = w * dx - 34; c.fillStyle = '#f2c500'; c.fillRect(x, h * 0.12, 68, h * 0.74); c.fillStyle = '#12181e'; c.fillRect(x + 6, h * 0.2, 25, h * 0.4); c.fillRect(x + 37, h * 0.2, 25, h * 0.4); c.fillStyle = '#333'; c.fillRect(x + 33, h * 0.12, 2, h * 0.74); }
    c.fillStyle = '#1e8a3a'; c.font = 'bold 22px Arial'; c.fillText('KM', w * 0.5 - 14, h * 0.68);
  });
  side.wrapS = side.wrapT = THREE.ClampToEdgeWrapping;
  const sideEm = canvasTex(1024, 128, (c, w, h) => { c.fillStyle = '#000'; c.fillRect(0, 0, w, h); c.fillStyle = '#6a6050'; for (let x = 30; x < w - 60; x += 70) if (Math.abs(x - w * 0.25) > 60 && Math.abs(x - w * 0.75) > 60) c.fillRect(x, h * 0.22, 56, h * 0.36); });
  const mSide = std({ map: side, emissiveMap: sideEm, emissive: 0xffffff, emissiveIntensity: 0.6, roughness: 0.35, metalness: 0.15 });
  const mWhite = std({ color: 0xf2f2f0, roughness: 0.35, metalness: 0.15 }), mDark = std({ color: 0x24272b, roughness: 0.7 }), mYel = std({ color: 0xf2c500, roughness: 0.35 });
  const mGlass = std({ color: 0x0a0e12, roughness: 0.05, metalness: 0.6 }), mRoof = std({ color: 0xb4b8bc, roughness: 0.55, metalness: 0.3 });
  const add = (geo, m, x, y, z, ry = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.y = ry; o.castShadow = true; g.add(o); return o; };
  for (let k = 0; k < cars; k++) {
    const z = k * (L + 0.8);
    add(new THREE.BoxGeometry(W - 0.1, 0.5, L - 0.2), mDark, 0, 0.75, z);                       // podwozie
    add(new THREE.BoxGeometry(W, 2.7, L), mWhite, 0, 2.35, z);
    for (const sx of [-1, 1]) { const p = add(new THREE.PlaneGeometry(L, 2.7), mSide, sx * (W / 2 + 0.005), 2.35, z, sx * Math.PI / 2); p.castShadow = false; if (sx < 0) p.scale.x = -1; }
    const roof = add(new THREE.CylinderGeometry(W / 2, W / 2, L, 20, 1, false, -Math.PI / 2, Math.PI).rotateX(Math.PI / 2), mRoof, 0, 3.7, z); roof.scale.set(1, 0.22, 1);
    for (const bz of [-L / 2 + 3, L / 2 - 3]) { add(new THREE.BoxGeometry(2.3, 0.45, 2.8), mDark, 0, 0.45, z + bz); for (const wz of [-0.9, 0.9]) for (const wx of [-0.75, 0.75]) add(new THREE.CylinderGeometry(0.42, 0.42, 0.12, 14).rotateZ(Math.PI / 2), mDark, wx, 0.42, z + bz + wz); }
    if (k > 0) add(new THREE.BoxGeometry(2.2, 2.4, 0.9), mDark, 0, 2.2, z - L / 2 - 0.4);
    if (k === 1) { for (const [a, y] of [[0.5, 4.2], [-0.5, 4.6]]) { const b = add(new THREE.BoxGeometry(0.05, 0.05, 1.6), mDark, 0, y, z + a); b.rotation.x = a > 0 ? 0.6 : -0.6; } add(new THREE.BoxGeometry(1.8, 0.06, 0.12), mDark, 0, 4.95, z); }
    if (k === 0) {                                                                                   // czolo
      const zf = z - L / 2;
      // profil kabiny (z boku) wyciagniety na szerokosc pociagu
      const sh = new THREE.Shape(); sh.moveTo(0, 0.55); sh.lineTo(1.55, 0.55); sh.quadraticCurveTo(1.85, 0.6, 1.8, 1.25); sh.lineTo(1.55, 2.05); sh.lineTo(0.35, 3.55); sh.quadraticCurveTo(0.15, 3.72, 0, 3.72); sh.lineTo(0, 0.55);
      const cg = new THREE.ExtrudeGeometry(sh, { depth: W, bevelEnabled: true, bevelSize: 0.12, bevelThickness: 0.12, bevelSegments: 3, curveSegments: 8 });
      cg.translate(0, 0, -W / 2); cg.rotateY(Math.PI / 2);                     // profil: x->-z (do przodu), extrude wzdluz x
      const cab = add(cg, mYel, 0, 0, zf); cab.scale.set(1, 1, 1);
      const wsl = Math.hypot(1.2, 1.5), ws = add(new THREE.PlaneGeometry(W * 0.84, wsl * 0.85), mGlass, 0, 2.9, zf - 1.09); ws.lookAt(0, 2.9 + 0.625, zf - 1.09 - 0.78); ws.castShadow = false;
      add(new THREE.BoxGeometry(W + 0.02, 0.18, 1.9), mWhite, 0, 2.02, zf - 0.85).rotation.x = 0;
      add(new THREE.BoxGeometry(W * 0.5, 0.18, 0.04), std({ color: 0x111111, emissive: 0xffa020, emissiveIntensity: 1.5 }), 0, 3.42, zf - 0.32);   // tablica kierunkowa
      const hm = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4e0, emissiveIntensity: 4 });
      for (const sx of [-0.95, 0.95]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.14, 0.06), hm); l.position.set(sx, 1.05, z - L / 2 - 1.93); g.add(l); }
      const sp = new THREE.SpotLight(0xfff2d8, 0, 120, 0.45, 0.6, 1.5); sp.position.set(0, 1.4, z - L / 2 - 2.1); sp.target.position.set(0, 0, z - L / 2 - 40); g.add(sp, sp.target); g.userData.head = sp;
    }
  }
  scene.add(g); INTRO.props.push([g, scene]); return g;
}
function fireTex() {
  return canvasTex(128, 128, (g, w, h) => { const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,250,210,1)'); gr.addColorStop(0.3, 'rgba(255,170,40,0.95)'); gr.addColorStop(0.65, 'rgba(220,60,10,0.6)'); gr.addColorStop(1, 'rgba(80,20,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
}
function prepIntro() {
  const I = INTRO, S = SPAWN;
  // ---- sklep z zielonym szyldem (scena 0, 2, 7) ----
  const shop = findWall(bi => hasShop(bi) && (shopSignOf(bi) || {}).name === 'Żabcia') || findWall(bi => hasShop(bi)) || { mx: S.x, mz: S.z - 5, nx: 0, nz: 1, ex: 1, ez: 0, len: 20, y: S.y };
  I.shop = shop;
  const signT = textCanvas(1024, 192, (g, w, h) => { g.fillStyle = '#0d7a35'; g.fillRect(0, 0, w, h); g.fillStyle = '#ffffff'; g.font = 'bold 120px Arial, Helvetica, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('ŻABCIA 24h', w / 2, h / 2 + 6); });
  const sign = propMesh(new THREE.PlaneGeometry(8, 1.5), std({ map: signT, emissiveMap: signT, emissive: 0xffffff, emissiveIntensity: 2.2 }), shop.mx + shop.nx * 0.35, shop.y + 3.9, shop.mz + shop.nz * 0.35);
  sign.rotation.y = Math.atan2(shop.nx, shop.nz);
  const glow = new THREE.PointLight(0x30ff70, 14, 0, 2); glow.position.set(shop.mx + shop.nx * 2, shop.y + 4.5, shop.mz + shop.nz * 2); scene.add(glow); I.props.push([glow, scene]);
  const pT = textCanvas(128, 128, (g, w, h) => { g.fillStyle = '#1a4fd0'; g.fillRect(0, 0, w, h); g.strokeStyle = '#fff'; g.lineWidth = 8; g.strokeRect(6, 6, w - 12, h - 12); g.fillStyle = '#fff'; g.font = 'bold 96px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('P', w / 2, h / 2 + 6); });
  const px = shop.mx + shop.nx * 4.5 - shop.ex * 6, pz = shop.mz + shop.nz * 4.5 - shop.ez * 6;
  propMesh(new THREE.CylinderGeometry(0.05, 0.05, 2.6, 8), std({ color: 0x888888, metalness: 0.7 }), px, shop.y + 1.3, pz);
  const ps = propMesh(new THREE.PlaneGeometry(0.6, 0.6), std({ map: pT, side: THREE.DoubleSide }), px, shop.y + 2.5, pz); ps.rotation.y = Math.atan2(shop.nx, shop.nz);
  I.cars = [];
  for (const [d, s2, m] of [[4.6, -9.5, 'corolla'], [4.6, 9.5, 'sportage'], [4.6, 14.8, 'tesla']]) {
    const x = shop.mx + shop.nx * d + shop.ex * s2, z = shop.mz + shop.nz * d + shop.ez * s2;
    if (!freeSpot(x, z)) continue;
    const c = makeCar(pick(CAR_DEFS[m].cols), false, m); setCarPos(c, x, z, headingOf(shop.ex, shop.ez)); c.kind = 'intro'; I.cars.push(c);
  }
  // prawdziwa (3D) witryna z regalami i towarem przed sciana sklepu - przy zblizeniu nie jest plaska
  {
    const ry = Math.atan2(shop.ex, shop.ez) - Math.PI / 2, W0 = -6.5, W1 = 3.5, L = W1 - W0, mid = (W0 + W1) / 2;
    const P = (d, sd) => [shop.mx + shop.nx * d + shop.ex * sd, shop.mz + shop.nz * d + shop.ez * sd];
    const grp = new THREE.Group(); const [gx, gz] = P(0, mid); grp.position.set(gx, shop.y, gz); grp.rotation.y = Math.atan2(shop.nx, shop.nz); scene.add(grp); I.props.push([grp, scene]);
    // w grupie: z = od sciany (na zewnatrz), x = wzdluz sciany
    const add = (geo, m, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); grp.add(o); return o; };
    add(new THREE.PlaneGeometry(L, 2.9), new THREE.MeshStandardMaterial({ color: 0xf4efe4, emissive: 0xfff2dc, emissiveIntensity: 0.55 }), 0, 1.8, 0.04);
    const shelfM = std({ color: 0xe8e8e8, roughness: 0.4, metalness: 0.3 });
    for (const y of [0.42, 1.05, 1.68, 2.31]) { add(new THREE.BoxGeometry(L, 0.03, 0.42), shelfM, 0, y, 0.26); add(new THREE.BoxGeometry(L, 0.06, 0.01), std({ color: 0xffffff }), 0, y - 0.01, 0.475); }
    for (let x = -L / 2; x <= L / 2 + 0.01; x += 1.25) add(new THREE.BoxGeometry(0.04, 2.6, 0.42), shelfM, x, 1.6, 0.26);
    const cols = [0xd01818, 0x1a5ad0, 0xf2c500, 0x18a040, 0xffffff, 0xff7a10, 0x7a2a8a, 0x222222, 0xe8e0c8, 0x2a8a8a];
    const boxG = new THREE.BoxGeometry(1, 1, 1), botG = new THREE.CylinderGeometry(0.5, 0.5, 1, 10), canG = new THREE.CylinderGeometry(0.5, 0.5, 1, 12);
    const mats = { box: std({ roughness: 0.6 }), bot: std({ roughness: 0.1, metalness: 0.1, transparent: true, opacity: 0.85 }), can: std({ roughness: 0.3, metalness: 0.7 }) };
    const items = { box: [], bot: [], can: [] };
    let sd = 12345; const R1 = () => { sd = (sd * 1103515245 + 12345) & 0x7fffffff; return sd / 0x7fffffff; };
    for (const y of [0.42, 1.05, 1.68, 2.31]) { let x = -L / 2 + 0.06;
      while (x < L / 2 - 0.1) { const kind = R1() < 0.4 ? 'box' : R1() < 0.6 ? 'bot' : 'can', col = cols[(R1() * cols.length) | 0], n = 2 + ((R1() * 5) | 0);
        for (let k = 0; k < n && x < L / 2 - 0.1; k++) {
          const [w, h, dd] = kind === 'box' ? [0.16 + R1() * 0.08, 0.22 + R1() * 0.14, 0.12] : kind === 'bot' ? [0.08, 0.3 + R1() * 0.06, 0.08] : [0.07, 0.12, 0.07];
          for (const zz of [0.38, 0.22]) items[kind].push([x + w / 2, y + 0.015 + h / 2, zz, w, h, dd, col]);
          x += w + 0.012; }
        x += 0.04; } }
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
    for (const [k, list] of Object.entries(items)) {
      const im = new THREE.InstancedMesh(k === 'box' ? boxG : k === 'bot' ? botG : canG, mats[k], list.length);
      list.forEach(([x, y, z, w, h, dd, col], i) => { m4.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(w, h, dd)); im.setMatrixAt(i, m4); im.setColorAt(i, c.setHex(col)); });
      im.castShadow = true; grp.add(im);
    }
    for (const y of [0.42, 1.05, 1.68, 2.31]) for (let x = -L / 2 + 0.3; x < L / 2; x += 0.55) add(new THREE.PlaneGeometry(0.1, 0.05), new THREE.MeshBasicMaterial({ color: R1() < 0.3 ? 0xffd400 : 0xffffff }), x, y - 0.015, 0.482);
    const glass = add(new THREE.PlaneGeometry(L, 3.0), std({ color: 0xaac0d0, transparent: true, opacity: 0.12, roughness: 0.03, metalness: 0.9, envMapIntensity: 1.4, depthWrite: false }), 0, 1.75, 0.62);
    add(new THREE.BoxGeometry(L, 0.08, 0.08), std({ color: 0x9aa0a6, metalness: 0.8, roughness: 0.3 }), 0, 0.28, 0.62);
    add(new THREE.BoxGeometry(L, 0.08, 0.08), std({ color: 0x9aa0a6, metalness: 0.8, roughness: 0.3 }), 0, 3.22, 0.62);
    for (let x = -L / 2; x <= L / 2 + 0.01; x += L / 4) add(new THREE.BoxGeometry(0.07, 3.0, 0.08), std({ color: 0x9aa0a6, metalness: 0.8, roughness: 0.3 }), x, 1.75, 0.62);
    const inner = new THREE.PointLight(0xfff0d8, 6, 6, 2); inner.position.set(0, 2.9, 0.35); grp.add(inner);
  }
  I.lysy = actor(scene, 'reggie');
  I.kumple = [actor(scene, 'man', null, 0.86, { look: teenLook(0xd8dce4) }), actor(scene, 'man', null, 0.84, { look: teenLook(0x2a2a30) })];
  // nastolatki pod Zabka (jeden na zaparkowanym KuKiRunie, jeden z energetykiem, jeden z telefonem) i przechodnie
  I.teens = [0x1a1a1e, 0xd83a2a, 0x2a6ad8].map((c, i) => { const a = actor(scene, 'man', null, 0.86 + i * 0.02, { look: teenLook(c) }); if (i !== 1) { const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.08, 14), std({ color: i ? 0xf2f2f2 : 0x111111, roughness: 0.6 })); cap.position.set(0, 1.74, 0); a.model.add(cap); } return a; });
  { const can = new THREE.Mesh(new THREE.CylinderGeometry(0.033, 0.033, 0.12, 10), std({ color: 0x20c040, metalness: 0.6, roughness: 0.3 })); addProp(I.teens[1], 'handR', can, 0, -0.08, -0.03);
    const ph = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.012, 0.15), std({ color: 0x111111, emissive: 0x80b0ff, emissiveIntensity: 1.6 })); addProp(I.teens[2], 'handR', ph, 0, -0.08, -0.04);
    const k = kukiMesh(0xf07a10); scene.add(k.g); INTRO.props.push([k.g, scene]); I.teenKuki = k.g; }
  I.crowd = [0, 1, 2, 3, 4].map(i => actor(scene, i % 2 ? 'man' : (HUM.larisa && i === 2 ? 'larisa' : 'woman'), null, 1, { look: randomLook(i % 2 ? 'man' : 'woman') }));
  for (const w of I.crowd) w.cur = 'Walk';
  I.dziadek = actor(scene, 'man', 0x9a7a5a, 0.97, { grey: true });
  // bruk przed sklepem
  const cobT = PH.cobblestone_floor_05.d.clone(), cobN = PH.cobblestone_floor_05.n.clone(); for (const t of [cobT, cobN]) { t.repeat.set(9, 3); t.needsUpdate = true; }
  const cob = propMesh(new THREE.PlaneGeometry(26, 9), std({ map: cobT, normalMap: cobN, roughness: 0.6 }), shop.mx + shop.nx * 4.5, shop.y + 0.04, shop.mz + shop.nz * 4.5);
  cob.rotation.set(-Math.PI / 2, 0, Math.atan2(shop.ex, shop.ez) - Math.PI / 2); cob.receiveShadow = true; cob.castShadow = false;
  // ---- flaga PRL wysoko nad miastem (scena 1) ----
  const F = V3(S.x, S.y + 600, S.z); I.flag = F;
  propMesh(new THREE.PlaneGeometry(90, 26), new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false }), F.x, F.y + 13, F.z);
  propMesh(new THREE.PlaneGeometry(90, 26), new THREE.MeshBasicMaterial({ color: 0xdc143c, fog: false }), F.x, F.y - 13, F.z);
  I.faller = actor(scene, 'reggie');
  // ---- tramwaj (scena 3) ----
  I.tram = findTram(30, 700, 120);
  { const [ax, az] = lonlat(52.24745, 21.01455), [bx, bz] = lonlat(52.24690, 21.01470), L = Math.hypot(bx - ax, bz - az); I.tram = { cx: ax, cz: az, dx: (bx - ax) / L, dz: (bz - az) / L, y: terrainY(ax, az), side: -1, stare: true }; }
  if (I.tram) {
    if (tramTemplate) { I.tramObj = tramTemplate.clone(); scene.add(I.tramObj); I.props.push([I.tramObj, scene]); } else I.tramObj = buildTrain(0xd01c1c, 0xb01414, 3, 10, 0xe8e8e8);
    I.rider1 = actor(scene, 'man', null, 0.9, { look: teenLook(0x1a1a1e) }); I.rider2 = actor(scene, 'man', null, 0.88, { look: teenLook(0xd83a2a) }); { const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.08, 14), std({ color: 0xf2f2f2, roughness: 0.6 })); cap.position.set(0, 1.74, 0); I.rider2.model.add(cap); const v = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.015, 0.11), std({ color: 0xf2f2f2 })); v.position.set(0, 1.71, 0.12); I.rider2.model.add(v); }
    if (I.rider1.rig) { const a = I.rider1.actions.Idle; a.time = a.getClip().duration * 0.4; a.paused = true; }
    { const kk = col => { const k = kukiMesh(col); scene.add(k.g); INTRO.props.push([k.g, scene]); return k.g; }; I.sc1 = kk(0xf07a10); I.sc2 = kk(0x30c060); }
    I.walkers = [actor(scene, 'woman', null, 1, { look: randomLook('woman') }), actor(scene, 'man', null, 1, { look: randomLook('man') }), actor(scene, 'woman', null, 1, { look: randomLook('woman') })]; for (const w of I.walkers.slice(1)) { if (w.rig) playAnim(w, 'Walk', 0); else w.cur = 'Walk'; }
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.6), std({ color: 0x111114, roughness: 0.3, metalness: 0.2 }));
    helmet.position.set(0, 1.71, 0.0); helmet.scale.set(1, 1.05, 1.2); I.rider1.model.add(helmet);
    // wiata przystankowa
    const T = I.tram, pxn = -T.dz * T.side, pzn = T.dx * T.side, cx = T.cx + pxn * 7.6 + T.dx * 4.5, cz = T.cz + pzn * 7.6 + T.dz * 4.5, ry = Math.atan2(T.dx, T.dz);
    const glass = std({ color: 0x9fb8c8, transparent: true, opacity: 0.3, roughness: 0.05 }), frame = std({ color: 0x3a3e44, metalness: 0.6 });
    propMesh(new THREE.BoxGeometry(1.5, 0.08, 4), frame, cx, T.y + 2.45, cz).rotation.y = ry;
    const back = propMesh(new THREE.BoxGeometry(0.04, 2.1, 4), glass, cx + pxn * 0.7, T.y + 1.2, cz + pzn * 0.7); back.rotation.y = ry; back.castShadow = false;
    for (const s2 of [-1.95, 1.95]) propMesh(new THREE.BoxGeometry(0.08, 2.45, 0.08), frame, cx + pxn * 0.7 + T.dx * s2, T.y + 1.22, cz + pzn * 0.7 + T.dz * s2);
    propMesh(new THREE.BoxGeometry(0.4, 0.06, 2.4), std({ color: 0x6a4a2a }), cx + pxn * 0.45, T.y + 0.48, cz + pzn * 0.45).rotation.y = ry;
    const zT = textCanvas(128, 128, (g, w, h) => { g.fillStyle = '#ffd400'; g.beginPath(); g.arc(64, 64, 60, 0, 7); g.fill(); g.fillStyle = '#1a7a32'; g.font = 'bold 80px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('T', 64, 70); });
    const zs = propMesh(new THREE.PlaneGeometry(0.6, 0.6), std({ map: zT, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: zT, emissiveIntensity: 0.6 }), cx - T.dx * 2.6, T.y + 2.9, cz - T.dz * 2.6); zs.rotation.y = Math.atan2(pxn, pzn);
    propMesh(new THREE.CylinderGeometry(0.04, 0.04, 2.9, 8), frame, cx - T.dx * 2.6, T.y + 1.45, cz - T.dz * 2.6);
  }
  // ---- blok (scena 4) ----
  const blok = findWall(bi => MAP.b[bi][2] === 3, 1200, 9) || shop; I.blok = blok;
  propMesh(new THREE.BoxGeometry(4.5, 0.25, 2.2), std({ color: 0x8a8580 }), blok.mx + blok.nx * 1.1, blok.y + 3.0, blok.mz + blok.nz * 1.1).rotation.y = Math.atan2(blok.nx, blok.nz);

  // ---- przejazd kolejowy (scena 8) ----
  I.cross = findTram(150, 1200, 160) || I.tram;
  if (I.cross) {
    const C = I.cross, px2 = -C.dz, pz2 = C.dx;           // prostopadle do torow (droga)
    I.crossTrain = buildEMU();
    const stripe = textCanvas(256, 32, (g, w, h) => { for (let x = 0; x < w; x += 64) { g.fillStyle = '#d01010'; g.fillRect(x, 0, 32, h); g.fillStyle = '#ffffff'; g.fillRect(x + 32, 0, 32, h); } });
    const armMat = std({ map: stripe });
    I.arms = [];
    for (const s of [-1, 1]) {
      const bx = C.cx - px2 * 5.5 * s + C.dx * 4 * s, bz = C.cz - pz2 * 5.5 * s + C.dz * 4 * s;
      propMesh(new THREE.BoxGeometry(0.4, 1.2, 0.4), std({ color: 0xdddddd }), bx, C.y + 0.6, bz);
      const pivot = new THREE.Group(); pivot.position.set(bx, C.y + 1.1, bz); pivot.rotation.y = Math.atan2(C.dx, C.dz) + (s > 0 ? Math.PI : 0); scene.add(pivot); I.props.push([pivot, scene]);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 7.5).translate(0, 0, 3.75), armMat); arm.castShadow = true; pivot.add(arm);
      I.arms.push(pivot);
      // krzyz sw. Andrzeja
      const post = C.cx - px2 * 6.5 * s - C.dx * 3 * s, postz = C.cz - pz2 * 6.5 * s - C.dz * 3 * s;
      propMesh(new THREE.CylinderGeometry(0.06, 0.06, 3, 8), std({ color: 0x777777 }), post, C.y + 1.5, postz);
      for (const r of [0.6, -0.6]) { const b = propMesh(new THREE.BoxGeometry(1.6, 0.2, 0.04), std({ map: stripe }), post, C.y + 2.8, postz); b.rotation.set(0, Math.atan2(px2, pz2) + (s > 0 ? Math.PI : 0), r); }
      const ry = Math.atan2(px2, pz2) + (s > 0 ? Math.PI : 0), bx2 = Math.sin(ry) * 0.06, bz2 = Math.cos(ry) * 0.06;
      propMesh(new THREE.BoxGeometry(1.0, 0.45, 0.05), std({ color: 0x111111 }), post + bx2, C.y + 2.05, postz + bz2).rotation.y = ry;
      I.sig = I.sig || [];
      for (const lx of [-0.27, 0.27]) {
        const lm = std({ color: 0x300000, emissive: 0xff1a10, emissiveIntensity: 0 });
        const lamp = propMesh(new THREE.CircleGeometry(0.13, 18), lm, post + bx2 * 2 + Math.cos(ry) * lx, C.y + 2.05, postz + bz2 * 2 - Math.sin(ry) * lx); lamp.rotation.y = ry;
        const pl = new THREE.PointLight(0xff2010, 0, 9, 2); pl.position.set(post + bx2 * 5 + Math.cos(ry) * lx, C.y + 2.05, postz + bz2 * 5 - Math.sin(ry) * lx); scene.add(pl); I.props.push([pl, scene]);
        I.sig.push({ m: lm, l: pl, ph: lx < 0 ? 0 : 1 });
      }
    }
    I.boomFx = { mat: new THREE.SpriteMaterial({ map: fireTex(), blending: THREE.NormalBlending, depthWrite: false, transparent: true, fog: false }), parts: [] };
    for (let i = 0; i < 70; i++) { const sp = new THREE.Sprite(I.boomFx.mat.clone()); sp.visible = false; scene.add(sp); I.props.push([sp, scene]); I.boomFx.parts.push({ sp, v: V3(rand(-1, 1), rand(0.2, 1.4), rand(-1, 1)).normalize().multiplyScalar(rand(6, 22)), s: rand(4, 10) }); }
    { const qx = -C.dz * C.side, qz = C.dx * C.side; I.crossOff = -2.5;
      for (const o of [-2.5, -4.5, -1, -6.5, 1.5, -8.5, 3.5]) { const x = C.cx + qx * 7.6 + C.dx * o, z = C.cz + qz * 7.6 + C.dz * o; if (!treesNear(x, z, 3.5) && !treesNear(x + qx * 4, z + qz * 4, 3) && freeSpot(x, z)) { I.crossOff = o; break; } } }
    I.boomLight = new THREE.PointLight(0xffa040, 0, 0, 2); scene.add(I.boomLight); I.props.push([I.boomLight, scene]);
    const smokeT = canvasTex(128, 128, (g, w, h) => { const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(70,66,62,0.9)'); gr.addColorStop(0.6, 'rgba(50,48,46,0.5)'); gr.addColorStop(1, 'rgba(40,40,40,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
    I.smoke = []; for (let i = 0; i < 26; i++) { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeT, transparent: true, depthWrite: false, opacity: 0 })); sp.visible = false; scene.add(sp); I.props.push([sp, scene]); I.smoke.push({ sp, v: V3(rand(-1, 1), rand(1.5, 3.5), rand(-1, 1)), s: rand(5, 9), d: rand(0, 0.5) }); }
  }
  // ---- mieszkanie (sceny 5, 6): typowe polskie M3 w stylu „Swiata wedlug Kiepskich” ----
  { const S2 = new THREE.Scene(); I.flat = S2; I.salonOn = true; const X = intTextures();
    const M = o => std({ roughness: 0.85, ...o }), add2 = (geo, m, x, y, z, ry = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.y = ry; o.castShadow = o.receiveShadow = true; S2.add(o); return o; };
    const tx = (t, rx, ry) => { const c = t.clone(); c.needsUpdate = true; c.repeat.set(rx, ry); c.wrapS = c.wrapT = THREE.RepeatWrapping; return c; };
    const paper = canvasTex(256, 256, (g, w, h) => { g.fillStyle = '#c89a5a'; g.fillRect(0, 0, w, h); for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { const cx = x * 64 + (y % 2) * 32 + 16, cy = y * 64 + 32; g.fillStyle = '#8a4a1e'; for (let k = 0; k < 6; k++) { g.beginPath(); g.ellipse(cx + Math.cos(k) * 9, cy + Math.sin(k) * 9, 8, 4, k, 0, 7); g.fill(); } g.fillStyle = '#e8c070'; g.beginPath(); g.arc(cx, cy, 5, 0, 7); g.fill(); g.strokeStyle = '#6a3a14'; g.lineWidth = 2; g.beginPath(); g.moveTo(cx, cy + 12); g.quadraticCurveTo(cx + 10, cy + 25, cx, cy + 32); g.stroke(); } });
    const wallM = M({ map: tx(paper, 4, 2) });
    add2(new THREE.PlaneGeometry(6, 5).rotateX(-Math.PI / 2), M({ map: tx(X.parquet, 4, 3) }), 0, 0, 0);
    add2(new THREE.PlaneGeometry(6, 5).rotateX(Math.PI / 2), M({ color: 0xece4d4 }), 0, 2.6, 0);
    add2(new THREE.PlaneGeometry(6, 2.6), wallM, 0, 1.3, 2.5, Math.PI); add2(new THREE.PlaneGeometry(5, 2.6), wallM, -3, 1.3, 0, Math.PI / 2); add2(new THREE.PlaneGeometry(5, 2.6), wallM, 3, 1.3, 0, -Math.PI / 2);
    // tylna sciana z przejsciem do kuchni (po prawej)
    add2(new THREE.PlaneGeometry(4.6, 2.6), wallM, -0.7, 1.3, -2.5); add2(new THREE.PlaneGeometry(0.4, 2.6), wallM, 2.8, 1.3, -2.5); add2(new THREE.PlaneGeometry(1.0, 0.5), wallM, 2.1, 2.35, -2.5);
    // kuchnia: kafelki, kuchenka z garnkiem, szafki
    const tiles = canvasTex(128, 128, (g, w, h) => { g.fillStyle = '#e8e8dc'; g.fillRect(0, 0, w, h); g.strokeStyle = '#a8b8a8'; g.lineWidth = 2; for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * 32, 0); g.lineTo(i * 32, h); g.moveTo(0, i * 32); g.lineTo(w, i * 32); g.stroke(); } g.fillStyle = '#5a8a6a'; for (let i = 0; i < 4; i++) g.fillRect(i * 32 + 12, 12 + (i % 2) * 64, 8, 8); });
    add2(new THREE.PlaneGeometry(3, 2.6), M({ map: tx(tiles, 6, 5) }), 2.1, 1.3, -4.4); add2(new THREE.PlaneGeometry(3, 2).rotateX(-Math.PI / 2), M({ color: 0x9a7a5a }), 2.1, 0.001, -3.5);
    add2(new THREE.BoxGeometry(0.6, 0.85, 0.6), M({ color: 0xe8e8e0, roughness: 0.4 }), 2.1, 0.43, -4.05); add2(new THREE.BoxGeometry(0.62, 0.02, 0.62), M({ color: 0x222222 }), 2.1, 0.87, -4.05);
    I.pot = add2(new THREE.CylinderGeometry(0.15, 0.14, 0.2, 16), M({ color: 0xc8c8d0, metalness: 0.6, roughness: 0.3 }), 2.0, 0.98, -4.0);
    add2(new THREE.BoxGeometry(1.0, 0.85, 0.55), M({ map: tx(X.wood, 1, 1) }), 1.1, 0.43, -4.1); add2(new THREE.BoxGeometry(1.0, 0.7, 0.35), M({ map: tx(X.wood, 1, 1) }), 1.1, 1.9, -4.25);
    I.steam = add2(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.25, depthWrite: false }), 2.0, 1.25, -4.0);
    // meblosciankla z krysztalami i ksiazkami
    const wood = M({ map: tx(X.wood, 2, 1), roughness: 0.5 });
    add2(new THREE.BoxGeometry(3.6, 2.2, 0.5), wood, -0.9, 1.1, -2.25);
    for (let k = 0; k < 3; k++) { const gl = add2(new THREE.PlaneGeometry(0.95, 0.75), std({ color: 0x9ab0c0, metalness: 0.7, roughness: 0.08, transparent: true, opacity: 0.45 }), -2.1 + k * 1.2, 1.55, -1.99); for (let j = 0; j < 4; j++) add2(new THREE.CylinderGeometry(0.04, 0.03, 0.12, 8), std({ color: 0xeaf4ff, transparent: true, opacity: 0.55, roughness: 0.05 }), -2.4 + k * 1.2 + j * 0.2, 1.3, -2.12); }
    for (let j = 0; j < 14; j++) add2(new THREE.BoxGeometry(0.05, 0.24, 0.17), M({ color: pick([0x8a1a1a, 0x1a3a6a, 0x2a5a2a, 0xc8a040, 0x5a3a1a]) }), -2.55 + j * 0.06, 0.6, -2.08);
    // telewizor kineskopowy na szafce (prawa sciana)
    add2(new THREE.BoxGeometry(0.55, 0.5, 1.1), M({ map: tx(X.wood, 1, 1) }), 2.65, 0.25, 0.3);
    add2(new THREE.BoxGeometry(0.55, 0.55, 0.7), M({ color: 0x2a2a2c, roughness: 0.4 }), 2.62, 0.78, 0.3);
    I.tvScreen = add2(new THREE.PlaneGeometry(0.55, 0.42), std({ color: 0x111111, emissive: 0x6080c0, emissiveIntensity: 1.4 }), 2.34, 0.8, 0.3, -Math.PI / 2);
    add2(new THREE.CylinderGeometry(0.005, 0.005, 0.5, 4), M({ color: 0x888888 }), 2.62, 1.25, 0.2).rotation.z = 0.5;
    // wersalka, dywan na scianie, lawa z piwem, fotel
    const fab = canvasTex(128, 128, (g, w, h) => { g.fillStyle = '#8a4a1a'; g.fillRect(0, 0, w, h); g.strokeStyle = '#a8682a'; g.lineWidth = 3; for (let i = -h; i < w; i += 12) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + h, h); g.stroke(); } });
    const fabM = M({ map: tx(fab, 3, 1) });
    add2(new THREE.BoxGeometry(0.95, 0.42, 2.2), fabM, -2.5, 0.21, 0.2); add2(new THREE.BoxGeometry(0.25, 0.55, 2.2), fabM, -2.88, 0.65, 0.2);
    for (const z of [-0.6, 1.0]) add2(new THREE.BoxGeometry(0.75, 0.25, 0.2), fabM, -2.5, 0.55, z * 1.05);
    add2(new THREE.PlaneGeometry(2.4, 1.6), M({ map: X.carpet }), -2.99, 1.55, 0.2, Math.PI / 2);
    add2(new THREE.PlaneGeometry(2.6, 1.9).rotateX(-Math.PI / 2), M({ map: X.carpet }), -0.6, 0.01, 0.2);
    add2(new THREE.BoxGeometry(1.1, 0.42, 0.6), M({ map: tx(X.wood, 1, 1), roughness: 0.4 }), -1.3, 0.21, 0.2);
    for (const [bx, bz] of [[-1.55, 0.05], [-1.4, 0.32], [-1.1, 0.1]]) { add2(new THREE.CylinderGeometry(0.035, 0.035, 0.2, 10), std({ color: 0x5a2a0a, roughness: 0.15, transparent: true, opacity: 0.85 }), bx, 0.52, bz); add2(new THREE.CylinderGeometry(0.012, 0.03, 0.06, 8), std({ color: 0x5a2a0a, roughness: 0.15 }), bx, 0.65, bz); }
    add2(new THREE.BoxGeometry(0.4, 0.01, 0.3), M({ color: 0xe8e4d8 }), -1.0, 0.425, 0.35).rotation.y = 0.3;
    add2(new THREE.CylinderGeometry(0.08, 0.06, 0.03, 12), std({ color: 0x9ab0b8, metalness: 0.4, roughness: 0.2 }), -1.7, 0.43, 0.4);
    const fot = M({ color: 0x6a3a1a }); add2(new THREE.BoxGeometry(0.8, 0.42, 0.75), fot, 0.6, 0.21, -1.4); add2(new THREE.BoxGeometry(0.8, 0.55, 0.15), fot, 0.6, 0.65, -1.72); for (const sx of [-1, 1]) add2(new THREE.BoxGeometry(0.12, 0.25, 0.75), fot, 0.6 + sx * 0.4, 0.55, -1.4);
    // okno z firanka i zaslonami, kaloryfer, kwiatek
    add2(new THREE.PlaneGeometry(1.4, 1.3), new THREE.MeshBasicMaterial({ color: 0x0c1428 }), 0.9, 1.5, 2.49, Math.PI);
    add2(new THREE.PlaneGeometry(1.5, 1.5), std({ color: 0xffffff, transparent: true, opacity: 0.55, side: THREE.DoubleSide, roughness: 1 }), 0.9, 1.45, 2.44, Math.PI);
    for (const sx of [-1, 1]) add2(new THREE.BoxGeometry(0.5, 2.0, 0.06), M({ color: 0xc86a1a }), 0.9 + sx * 0.95, 1.4, 2.4);
    for (let k = 0; k < 9; k++) add2(new THREE.BoxGeometry(0.06, 0.5, 0.08), M({ color: 0xe8e8e0, roughness: 0.4 }), 0.5 + k * 0.1, 0.45, 2.4);
    add2(new THREE.CylinderGeometry(0.12, 0.09, 0.2, 10), M({ color: 0xb05a30 }), 1.6, 0.8, 2.38); add2(new THREE.SphereGeometry(0.22, 8, 6), M({ color: 0x2a6a2a }), 1.6, 1.05, 2.38);
    // zegar i kalendarz, plafon
    add2(new THREE.CylinderGeometry(0.16, 0.16, 0.04, 20), M({ color: 0xe8e0c8 }), 0.4, 2.0, 2.47).rotation.x = Math.PI / 2;
    add2(new THREE.SphereGeometry(0.28, 14, 8, 0, 6.29, 0, 1.4), std({ color: 0xfff0d0, emissive: 0xffd890, emissiveIntensity: 1.2, transparent: true, opacity: 0.9 }), 0, 2.45, 0).rotation.x = Math.PI;
    S2.add(new THREE.HemisphereLight(0xfff0d8, 0x5a4030, 0.9));
    const lamp = new THREE.PointLight(0xffd8a0, 14, 9, 1.6); lamp.position.set(0, 2.2, 0); lamp.castShadow = true; lamp.shadow.mapSize.set(1024, 1024); S2.add(lamp);
    const kl = new THREE.PointLight(0xfff0e0, 6, 5, 2); kl.position.set(2.1, 2.2, -3.6); S2.add(kl);
    I.tvLight = new THREE.PointLight(0x7090ff, 4, 5, 2); I.tvLight.position.set(2.1, 0.9, 0.3); S2.add(I.tvLight);
    // Lysy na wersalce (scena 5)
    I.lezy = actor(S2, 'reggie'); I.lezy.root.position.set(-2.4, 0.62, 1.15); I.lezy.root.rotation.set(Math.PI / 2, Math.PI, 0.3);
    // rodzina: tata w podkoszulku z piwem przed TV, mama gotuje w kuchni, Bonita w fotelu z telefonem
    const dad = randomLook('man'); Object.assign(dad, { shirt: new THREE.Color(0xf2f0ea), pants: new THREE.Color(0x3a3a46), hair: new THREE.Color(0x5a4a3a), hairK: 0.9, beard: 0.6, sx: 1.25, sy: 0.96 });
    const mom = randomLook('woman'); Object.assign(mom, { shirt: new THREE.Color(0x3a6aa8), pants: new THREE.Color(0x6a2a4a), hair: new THREE.Color(0x8a3a1a), hairK: 0.95, sx: 1.08 });
    I.tata = actor(S2, 'man', null, 1, { look: dad }); I.mama = actor(S2, HUM.sukienka ? 'sukienka' : 'woman', null, 0.97, { look: mom }); I.bonita = actor(S2, 'bonita');
    I.tata.root.position.set(-2.35, 0, 0.0); I.tata.root.rotation.y = -Math.PI / 2;
    I.mama.root.position.set(2.05, 0, -3.55); I.mama.root.rotation.y = 0;
    I.bonita.root.position.set(0.6, 0, -1.35); I.bonita.root.rotation.y = Math.PI - 0.35;
    const beer = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.2, 10), std({ color: 0x5a2a0a, roughness: 0.15 })); addProp(I.tata, 'handR', beer, 0, -0.1, -0.03);
    const ladle = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.02, 0.35), std({ color: 0xc8c8d0, metalness: 0.6 })); addProp(I.mama, 'handR', ladle, 0, -0.1, -0.1);
    const apron = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.55), std({ color: 0xe8e0c0, side: THREE.DoubleSide })); addProp(I.mama, 'chest', apron, 0, -0.25, -0.14);
    I.phone = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.012, 0.15), std({ color: 0x111111, emissive: 0x80b0ff, emissiveIntensity: 1.6 })); addProp(I.bonita, 'handR', I.phone, 0, -0.08, -0.04);
  }
}
function startIntro(manual = false) {
  INTRO = { t: 0, actors: [], props: [], manual, lastShot: -1 };
  prepIntro();
  document.body.classList.add('intro');
  tod = 18.3;
  if (!manual) { introAudio.currentTime = 0; introAudio.volume = 1; introAudio.play().catch(() => { }); }
}
function endIntro() {
  if (!INTRO) return;
  for (const [m, sc] of INTRO.props) sc.remove(m);
  for (const c of INTRO.cars || []) if (cars.includes(c)) removeCar(c);
  for (const a of INTRO.actors) a.root.parent && a.root.parent.remove(a.root);
  INTRO = null;
  document.body.classList.remove('intro');
  for (const id of ['ilogo', 'iflag', 'inarr', 'iflash', 'itrans']) { const e = $(id); e.style.opacity = 0; }
  const fade = setInterval(() => { introAudio.volume = Math.max(0, introAudio.volume - 0.08); if (introAudio.volume <= 0.01) { introAudio.pause(); clearInterval(fade); } }, 60);
  const p = playerPos(), back = fwd(camYaw).negate();
  camPos.set(p.x + back.x * 5, p.y + 2.4, p.z + back.z * 5); camLook.set(p.x, p.y + 1.5, p.z);
  showMsg('Witaj w San Varsavia', 3);
  subQ.push(['Łysy', pick(D.POWITANIE)]);
}
function place(a, x, y, z, fx, fz) { a.root.visible = true; a.root.position.set(x, y, z); if (fx !== undefined) face(a, fx, fz); }
let introScene = null;
function updateIntro(dt) {
  const I = INTRO;
  if (!I.manual) I.t = !introAudio.paused && introAudio.currentTime > 0 ? introAudio.currentTime : I.t + dt;
  const t = I.t;
  if (t >= INTRO_END || (!I.manual && introAudio.ended)) { endIntro(); return; }
  let k = 0; while (k < CUTS.length - 2 && t >= CUTS[k + 1]) k++;
  const u = clamp((t - CUTS[k]) / (CUTS[k + 1] - CUTS[k]), 0, 1);
  const TODS = [21.5, 21.5, 21.5, 20.1, 13, 20, 20, 12.5, 14.5, 14.5], EXPS = [0.62, 0.75, 0.7, 1.1, 0.6, 0.9, 0.9, 0.75, 0.6, 0.6];
  tod = TODS[k] + u * 0.05; I.exp = EXPS[k];
  if (k !== I.lastShot) { I.lastShot = k; envT = 0; lastDayF = -1; }
  for (const a of I.actors) { a.root.visible = false; a.mixer.update(dt); }
  introScene = scene;
  const sh = I.shop, cam = V3(0, 0, 0), look = V3(0, 0, 0);
  const at = (d, side, h) => V3(sh.mx + sh.nx * d + sh.ex * side, sh.y + h, sh.mz + sh.nz * d + sh.ez * side);
  // ekipa nastolatkow i przechodnie przed Zabka (sceny 0, 2, 7)
  if (k === 0 || k === 2 || k === 7) {
    const T0 = at(1.5, -8.6, 0), T1 = at(2.3, -9.5, 0), T2 = at(1.3, -10.4, 0), Kp = at(1.6, -8.8, 0), mid = at(1.9, -9.5, 0);
    I.teenKuki.visible = true; I.teenKuki.position.set(Kp.x, Kp.y, Kp.z); I.teenKuki.rotation.y = headingOf(sh.ex, sh.ez);
    place(I.teens[0], T0.x, T0.y + 0.3, T0.z, mid.x, mid.z); place(I.teens[1], T1.x, T1.y, T1.z, mid.x, mid.z); place(I.teens[2], T2.x, T2.y, T2.z, mid.x, mid.z);
    const lol = Math.max(0, Math.sin(t * 2.5)) * Math.sin(t * 15) * 0.07;
    pose(I.teens[0], { ...POSES.sit(I.teens[0].human, 0.05), legR: [1.2, 0, 0.2], legL: [1.0, 0, 0.25], knR: 1.0, knL: 1.3, armR: [0.5, 0, 0.1], elR: [0.8, 0, 0], head: [0.1 + lol, 0.3 * Math.sin(t * 0.7), 0], spine: [0.1 + lol, 0, 0] });
    const sip = clamp(Math.sin(t * 1.3) * 2 - 1, 0, 1); pose(I.teens[1], { ...lookAround(t + 3), armR: [0.5 + 1.0 * sip, 0, 0.2], elR: [1.4 + 0.8 * sip, 0, 0], head: [-0.4 * sip, 0, 0] });
    pose(I.teens[2], { ...lookAround(t + 6), armR: [0.75, 0, 0.1], elR: [1.5, 0, 0], armL: [0.6, 0, 0.1], elL: [1.3, 0, 0], head: [0.5 - lol, 0, 0], spine: [0.12 + lol, 0, 0] });
    I.crowd.forEach((w, i) => { const dir = i % 2 ? 1 : -1, sd = (((t * 1.3 + i * 5.3) % 26) - 13) * dir, P = at(1.0 + (i % 3) * 0.45, sd, 0); place(w, P.x, P.y, P.z, P.x + sh.ex * dir, P.z + sh.ez * dir); });
  } else if (I.teenKuki) I.teenKuki.visible = false;
  for (const a of I.actors) { a.root.rotation.x = 0; a.root.rotation.z = 0; a.root.scale.setScalar(a === I.faller ? 9 : a.root.scale.x); }
  if (k === 0) {                                     // noc, bruk, Reggie przed Zabka
    const L = at(2.4, 0, 0); place(I.lysy, L.x, L.y, L.z, L.x + sh.nx, L.z + sh.nz);
    pose(I.lysy, lookAround(t));
    cam.copy(at(4.4 - 0.5 * u, 0.35, 1.4)); look.copy(at(2.4, 0, 1.3));
  } else if (k === 1) {                              // flaga, Reggie wskakuje do gory nogami
    const F = I.flag; cam.set(F.x, F.y, F.z + 48); look.copy(F);
    const f = ease(clamp((t - 3.9) / 1.3, 0, 1));
    place(I.faller, F.x - 40 + 24 * f, F.y + 40 - 30 * f, F.z + 8, F.x - 40 + 24 * f, F.z + 60);
    I.faller.root.rotation.z = Math.PI + Math.sin(t * 3) * 0.12;
    pose(I.faller, { armR: [0, 0, 1.2 + 0.2 * Math.sin(t * 5)], armL: [0, 0, 1.2 - 0.2 * Math.sin(t * 5)], elR: [0, 0, 0.6], elL: [0, 0, 0.6], legR: [0.35, 0, 0.25], legL: [-0.2, 0, 0.25], knR: 0.7, knL: 0.3, head: [-0.2, 0, 0] });
  } else if (k === 2) {                              // bruk, dwoch chlopakow, jeden zatyka nos
    const L = at(2.6, -1.4, 0); place(I.lysy, L.x, L.y, L.z, L.x + sh.nx, L.z + sh.nz);
    const k1 = at(1.5, -5.0, 0), k2 = at(1.3, -6.4, 0);
    place(I.kumple[0], k1.x, k1.y, k1.z, L.x, L.z); place(I.kumple[1], k2.x, k2.y, k2.z, L.x + sh.nx * 2, L.z + sh.nz * 2);
    pose(I.kumple[0], { armR: [1.25, 0, -0.35], elR: [2.1, 0, 0], head: [-0.12, 0.2, 0], spine: [-0.08, 0, 0] });
    const lol = Math.sin(t * 14) * 0.06;
    pose(I.kumple[1], { armL: [0.9, 0, 0.1], elL: [0.35, 0, 0], armR: [0.3, 0, 0.1], elR: [1.4, 0, 0], head: [0.1 + lol, -0.3, 0], spine: [0.2 + lol, 0, 0], knR: 0.15, knL: 0.15 });
    pose(I.lysy, lookAround(t + 2));
    cam.copy(at(4.7 - 0.5 * u, -0.2, 1.4)); look.copy(at(2.3, -2.6, 1.3));
  } else if (k === 3 && I.tram) {                    // przystanek wieczorem, czerwony tramwaj, hulajnogi
    const T = I.tram, pxn = -T.dz * T.side, pzn = T.dx * T.side, side = 9;
    const C = V3(T.cx + pxn * side, T.y, T.cz + pzn * side);
    const R0 = V3(C.x - pxn * 3.5, T.y, C.z - pzn * 3.5);
    place(I.lysy, R0.x, R0.y, R0.z, C.x + T.dx * 2, C.z + T.dz * 2);
    // pchniecia: 11.3 (pierwszy) i 12.4 (drugi) -> chwieje sie, trzyma sie za reke
    const p1 = clamp((t - 11.3) / 0.25, 0, 1) * Math.exp(-Math.max(0, t - 11.55) * 3), p2 = clamp((t - 12.4) / 0.2, 0, 1) * Math.exp(-Math.max(0, t - 12.6) * 1.2);
    const hurt = clamp((t - 12.6) / 0.4, 0, 1);
    I.lysy.root.rotation.z = (p1 * 0.25 + p2 * 0.45) * Math.sin(t * 9) * 0.5 + p2 * 0.15 * (1 - hurt);
    I.lysy.root.rotation.x = -0.06 * hurt;
    I.lysy.root.position.x += -pxn * p2 * 0.4; I.lysy.root.position.z += -pzn * p2 * 0.4;
    const flail = { armR: [0.3, 0, 0.1 + 1.3 * (p1 + p2)], armL: [0.2, 0, 0.1 + 1.0 * (p1 + p2)], elR: [0.6, 0, 0.4], elL: [0.5, 0, 0.3], legL: [0.5 * p2, 0, 0.2 * p2], knL: 0.5 * p2, spine: [0, 0, 0.15 * p2] };
    const clutch = { armL: [0.85, 0, -0.55], elL: [1.75, 0, 0], armR: [0.25, 0, 0.12], elR: [0.45, 0, 0], spine: [0.22, 0.15, 0], head: [0.3, 0.25, 0.1], knR: 0.2, knL: 0.25, hipY: -0.03 };
    const fp = clamp((t - 8.9) / 0.4, 0, 1) * clamp((11.1 - t) / 0.3, 0, 1);              // facepalm przy "gangsterem mozesz zostac"
    const palm = { armR: [1.3, 0, -0.38], elR: [2.25, 0, 0], head: [0.32, 0, 0.05 * Math.sin(t * 3)], spine: [0.1, 0, 0], armL: [0.05, 0, 0.1] };
    pose(I.lysy, t < 11.3 ? lerpPose(lookAround(t), palm, fp) : lerpPose(flail, clutch, hurt));
    // przechodnie w tle (przy torach)
    I.crowd.forEach((w, i) => { const dir = i % 2 ? 1 : -1, d = (((t * 1.2 + i * 6.1) % 30) - 15) * dir, lat = 8 + i * 1.3, x = C.x - pxn * lat + T.dx * d, z = C.z - pzn * lat + T.dz * d; place(w, x, terrainY(x, z), z, x + T.dx * dir, z + T.dz * dir); });
    I.walkers.forEach((w, i) => { if (i === 0) { const x = C.x - pxn * 1.2 + T.dx * 4.8, z = C.z - pzn * 1.2 + T.dz * 4.8; place(w, x, T.y, z, x - pxn, z - pzn); return; } const d = -14 + ((t - 8.33) * 1.35 + i * 7) % 28 * (i % 2 ? -1 : 1) + (i % 2 ? 14 : 0), lat = 5.6 + i * 0.7, dir = i % 2 ? -1 : 1;
      const x = C.x - pxn * lat + T.dx * d, z = C.z - pzn * lat + T.dz * d; place(w, x, T.y, z, x + T.dx * dir, z + T.dz * dir); });
    const tr = I.tramObj, s2 = -60 + 120 * u;
    tr.visible = !T.stare; tr.position.set(T.cx + T.dx * s2, T.y + 0.1, T.cz + T.dz * s2); tr.rotation.y = headingOf(-T.dx, -T.dz);
    for (const [r, sc, t0, lat, v] of [[I.rider1, I.sc1, 11.3, 3.05, 7.5], [I.rider2, I.sc2, 12.4, 3.0, 6.5]]) {
      const d = (t - t0) * v; if (Math.abs(d) > 30) { sc.visible = false; continue; }
      const x = C.x - pxn * lat + T.dx * d, z = C.z - pzn * lat + T.dz * d;
      sc.visible = true; sc.position.set(x, T.y, z); sc.rotation.y = headingOf(T.dx, T.dz);
      place(r, x, T.y + 0.36, z, x + T.dx, z + T.dz); r.root.rotation.z = (r === I.rider1 ? 1 : -1) * 0.05;
      const ride = { armR: [0.95, 0, 0.15 + (Math.abs(d) < 2 ? 0.9 : 0)], armL: [0.95, 0, 0.15], elR: [0.5, 0, 0], elL: [0.5, 0, 0], spine: [0.12, 0, 0], head: [-0.1, Math.abs(d) < 3 ? -0.5 : 0, 0], knR: 0.15, knL: 0.15, legR: [0.05, 0, 0], legL: [-0.1, 0, 0] };
      if (d > 2.5) { const b = Math.sin(t * (r === I.rider1 ? 12 : 10));                         // koles w kasku tanczy na hulajnodze
        Object.assign(ride, { armL: [0.4, 0, 2.3 + 0.4 * b], elL: [0, 0, 0.8 + 0.5 * b], hips: [0, 0.3 * b, 0], spine: [0.05, -0.25 * b, 0.1 * b], head: [0.15 * Math.abs(b), 0.4 * b, 0], knR: 0.3 + 0.2 * Math.abs(b), knL: 0.3 + 0.2 * Math.abs(b), hipY: -0.06 * Math.abs(b) }); }
      pose(r, ride);
    }
    const cd = 2.3 - 0.5 * u; cam.set(R0.x + pxn * cd + T.dx * 0.9, T.y + 1.4, R0.z + pzn * cd + T.dz * 0.9); look.set(R0.x - T.dx * 0.3, T.y + 1.3, R0.z - T.dz * 0.3);
    if (I.tramObj.userData.head === undefined) { const sp = new THREE.SpotLight(0xfff0d0, 140, 80, 0.5, 0.6, 1.5); sp.position.set(0, 1.8, 17.8); sp.target.position.set(0, 0, 40); I.tramObj.add(sp, sp.target); I.tramObj.userData.head = sp; }
  } else if (k === 4) {                              // blok, Reggie na daszku, ktos w oknie
    const B = I.blok; place(I.lysy, B.mx + B.nx * 1.1, B.y + 3.13, B.mz + B.nz * 1.1, B.mx + B.nx * 10, B.mz + B.nz * 10);
    pose(I.lysy, { ...lookAround(t), armR: [0, 0, 0.35 + 0.1 * Math.sin(t * 3)], armL: [0, 0, 0.35 - 0.1 * Math.sin(t * 3)], elR: [0.3, 0, 0], elL: [0.3, 0, 0] });
    const cd = 3.4 - 0.5 * u; cam.set(B.mx + B.nx * (1.1 + cd) + B.ex * 0.9, B.y + 3.13 + 1.5, B.mz + B.nz * (1.1 + cd) + B.ez * 0.9); look.set(B.mx + B.nx * 1.1 + B.ex * 0.7, B.y + 3.13 + 1.55, B.mz + B.nz * 1.1 + B.ez * 0.7);
  } else if (k === 5) {                              // wykrecony na brazowej kanapie, nogi do gory, ziewa
    introScene = I.flat; I.lezy.root.visible = true; I.lezy.root.rotation.set(Math.PI / 2, Math.PI, 0.3); for (const a of [I.tata, I.bonita, I.mama]) a.root.visible = false;
    const yawn = clamp((t - 18.3) / 0.4, 0, 1) * clamp((19.5 - t) / 0.3, 0, 1);
    pose(I.lezy, { legR: [1.35, 0, 0.15], legL: [1.55, 0, 0.3], knR: 0.35, knL: 0.95, armL: [0.55, 0, -0.2], elL: [1.3, 0, 0], armR: [0.35 + 0.85 * yawn, 0, -0.2 * yawn], elR: [0.4 + 1.5 * yawn, 0, 0], head: [-0.3 * yawn, 0.3, 0], spine: [0, 0.25, 0] });
    cam.set(-0.4 + 0.15 * u, 1.45, -0.9 + 0.3 * u); look.set(-2.4, 0.7, 0.9); I.tvLight.intensity = 3 + 2 * Math.abs(Math.sin(t * 7) * Math.sin(t * 2.3));
  } else if (k === 6) {                              // pokoj: tata z brzuchem, Bonita, Reggie
    introScene = I.flat; for (const a of [I.tata, I.bonita, I.mama]) a.root.visible = true;
    const tk = Math.sin(t * 6.5), tk2 = Math.sin(t * 3.1);
    I.lezy.root.visible = false;
    const sip = clamp(Math.sin(t * 1.6) * 1.6 - 0.4, 0, 1), laugh = Math.max(0, Math.sin(t * 2.2)) * Math.abs(Math.sin(t * 14)), st = Math.sin(t * 5);
    // tata pol-lezy na wersalce, nogi na lawie, popija piwo i drapie sie po brzuchu
    pose(I.tata, { ...POSES.sit(I.tata.human, 0.42), spine: [-0.45 - 0.08 * laugh, 0, 0], chest: [-0.1, 0, 0], head: [0.35 - 0.6 * sip, 0.15, 0], legR: [1.35, 0, 0.12], legL: [1.3, 0, 0.18], knR: 0.25, knL: 0.35, armR: [0.6 + 1.2 * sip, 0, 0.25], elR: [1.3 + 0.9 * sip, 0, 0], armL: [0.25, 0, 0.15], elL: [1.4 + 0.25 * Math.sin(t * 9), 0, 0] });
    // mama w kuchni miesza w garnku i odwraca glowe, jakby krzyczala do pokoju
    pose(I.mama, { armR: [0.95, 0, 0.15 + 0.12 * st], elR: [0.9 + 0.15 * Math.cos(t * 5), 0, 0], armL: [0.4, 0, 0.25], elL: [1.6, 0, 0], spine: [0.15, 0, 0], head: [0.25, Math.sin(t * 0.8) > 0.3 ? 1.1 : 0.1, 0], chest: [0, 0.1 * st, 0] });
    // Bonita w fotelu, noga na noge, scrolluje telefon i sie smieje
    pose(I.bonita, { ...POSES.sit(I.bonita.human, 0.43), legR: [1.65, 0, -0.25], knR: 1.0, armR: [0.75, 0, 0.1], elR: [1.5, 0, 0], armL: [0.6, 0, 0.1], elL: [1.3, 0, 0], head: [0.55 - 0.15 * laugh, 0.08 * Math.sin(t * 3), 0], spine: [0.12, 0, 0] });
    I.tata.root.position.y = 0; I.bonita.root.position.y = 0;
    I.tvLight.intensity = 3 + 2 * Math.abs(Math.sin(t * 7) * Math.sin(t * 2.3)); I.tvScreen.material.emissiveIntensity = 1 + 0.8 * Math.abs(Math.sin(t * 6)); I.phone.material.emissiveIntensity = 1.2 + 0.4 * Math.sin(t * 5);
    I.steam.position.y = 1.2 + ((t * 0.4) % 0.4); I.steam.material.opacity = 0.3 - ((t * 0.4) % 0.4) * 0.6;
    cam.set(1.4 - 0.5 * u, 1.45, 2.1 - 0.2 * u); look.set(-0.6, 0.85, -1.4);
  } else if (k === 7) {                              // dzien, Zabka, Reggie macha do dziadka
    const L = at(2.4, -1.0, 0), D2 = at(2.6, 1.3, 0);
    place(I.lysy, L.x, L.y, L.z, D2.x, D2.z); place(I.dziadek, D2.x, D2.y, D2.z, L.x, L.z);
    pose(I.lysy, { armR: [0, 0, 1.35], elR: [0, 0, 1.5 + 0.35 * Math.sin(t * 10)], head: [0, -0.15, 0] });
    const wv = clamp((t - 21.8) / 0.3, 0, 1), talk = Math.sin(t * 7);                       // dziadek macha i gada
    pose(I.dziadek, { spine: [0.25, 0, 0], chest: [0.12, 0, 0], head: [-0.25 + 0.06 * talk, 0.1, 0], knR: 0.18, knL: 0.15, hipY: -0.03, armR: [0.25 + 0.5 * wv, 0, -0.05 + 0.35 * wv], elR: [0.45 + 0.9 * wv + 0.15 * wv * Math.sin(t * 8), 0, 0], armL: [0.3 + 0.12 * talk, 0, -0.05], elL: [0.8 + 0.25 * talk, 0, 0] });
    cam.copy(at(4.8 - 0.5 * u, 0.15, 1.45)); look.copy(at(2.5, 0.15, 1.4));
  } else if (k === 8 && I.cross) {                   // Reggie na torach, szlaban opada i go zaslania, pociag zza plecow
    const C = I.cross, qx = -C.dz * C.side, qz = C.dx * C.side;       // strona drogi z kamera
    place(I.lysy, C.cx, C.y + 0.15, C.cz, C.cx + qx * 10, C.cz + qz * 10);
    const turn = clamp((t - 26.2) / 0.6, 0, 1), want = wrap(headingOf(C.dx, C.dz) - I.lysy.root.rotation.y);         // odwraca glowe do pociagu
    pose(I.lysy, { ...lookAround(t), head: [0, clamp(want, -1.25, 1.25) * turn, 0], chest: [0, clamp(want, -1, 1) * 0.3 * turn, 0] });
    for (const sg of I.sig || []) { const on = t > 23.4 && (Math.floor((t - 23.4) / 0.5) + sg.ph) % 2 === 0; sg.m.emissiveIntensity = on ? 6 : 0; sg.l.intensity = on ? 18 : 0; }
    if (I.crossTrain.userData.head) I.crossTrain.userData.head.intensity = 300;
    for (const a of I.arms) { const f = ease(clamp((t - 24.0) / 0.9, 0, 1)); a.children[0].rotation.x = -Math.PI / 2 * (1 - f); }
    const tr = I.crossTrain, s3 = 190 - 190 * clamp((t - 24.5) / (BOOM - 24.5), 0, 1);
    tr.visible = true; tr.position.set(C.cx + C.dx * s3, C.y + 0.1, C.cz + C.dz * s3); tr.rotation.y = headingOf(-C.dx, -C.dz);
    const back = 7.6 - 0.8 * u;
    cam.set(C.cx + qx * back + C.dx * I.crossOff, C.y + 1.3, C.cz + qz * back + C.dz * I.crossOff); look.set(C.cx + C.dx * 1.8, C.y + 1.25, C.cz + C.dz * 1.8);
  } else if (k >= 9 && I.cross) {                    // WYBUCH
    const C = I.cross, qx = -C.dz * C.side, qz = C.dx * C.side, e = t - BOOM;
    I.crossTrain.visible = true;
    const shake = Math.max(0, 1 - e) * 0.6;
    cam.set(C.cx + qx * 9 + C.dx * I.crossOff + rand(-shake, shake), C.y + 1.45 + rand(-shake, shake), C.cz + qz * 9 + C.dz * I.crossOff); look.set(C.cx + C.dx * 2, C.y + 3, C.cz + C.dz * 2);
    for (const p of I.boomFx.parts) { p.sp.visible = true; const r = e * 1.0; p.sp.position.set(C.cx + p.v.x * r, C.y + 1.5 + p.v.y * r, C.cz + p.v.z * r); p.sp.scale.setScalar(p.s * (0.6 + e * 2.2)); p.sp.material.opacity = clamp(1.2 - e * 0.7, 0, 1); }
    I.boomLight.position.set(C.cx, C.y + 4, C.cz); I.boomLight.intensity = 600 * Math.max(0, 1 - e * 0.8);
    for (const p of I.smoke) { const ee = Math.max(0, e - p.d); p.sp.visible = ee > 0; p.sp.position.set(C.cx + p.v.x * ee * 2, C.y + 2 + p.v.y * ee * 2.2, C.cz + p.v.z * ee * 2); p.sp.scale.setScalar(p.s * (0.8 + ee * 1.6)); p.sp.material.opacity = clamp(ee * 2, 0, 0.85) * clamp(1.8 - ee * 0.5, 0, 1); }
    for (const sg of I.sig || []) { const on = Math.floor(e / 0.5) % 2 === sg.ph; sg.m.emissiveIntensity = on ? 6 : 0; sg.l.intensity = on ? 18 : 0; }
  } else { const S = SPAWN; cam.set(S.x + 10, S.y + 6, S.z + 10); look.copy(S); }
  if (k < 9 && I.boomFx) { for (const p of I.boomFx.parts) p.sp.visible = false; for (const p of I.smoke) p.sp.visible = false; }
  if (I.tramObj && k !== 3) { I.tramObj.visible = false; I.sc1.visible = I.sc2.visible = false; }
  if (I.crossTrain && k < 8) I.crossTrain.visible = false;
  if (introScene === scene) cam.y = Math.max(cam.y, terrainY(cam.x, cam.z) + 0.8);
  if (!I.key) { I.key = new THREE.PointLight(0xffd6a8, 0, 0, 2); scene.add(I.key); I.props.push([I.key, scene]); }
  const nightShot = [0, 2, 3].includes(k); I.key.intensity = nightShot ? (k === 3 ? 90 : 25) : 0;
  if (k === 0 || k === 2) M.shop.emissiveIntensity = 0.9;
  I.key.position.copy(look).lerp(cam, 0.45).add(V3(0, 2.6, 0));
  camera.position.copy(cam); camera.lookAt(look);
  // przejscia: blysk w czern na cieciu, szybki najazd i 'smigniecie' kamery tuz po cieciu
  let tr = 0, sinceCut = Infinity;
  for (let c = 1; c < CUTS.length - 1; c++) { const d = t - CUTS[c]; if (CUTS[c] === BOOM) continue; tr = Math.max(tr, 1 - Math.abs(d) / 0.1); if (d >= 0) sinceCut = Math.min(sinceCut, d); }
  const te = $('itrans'); if (te) te.style.opacity = clamp(tr, 0, 1) * 0.9;
  if (sinceCut < 0.35) { const w = Math.exp(-sinceCut * 12) * (k % 2 ? 1 : -1) * 0.9; const rx = look.x - cam.x, rz = look.z - cam.z; look.x += -rz * w * 0.25; look.z += rx * w * 0.25; camera.lookAt(look); }
  const ph = ((t - BEAT0) % BEAT) / BEAT, fov = (k === 8 ? 32 : 55) + Math.exp(-ph * 6) * 1.5 + (sinceCut < 0.5 ? Math.exp(-sinceCut * 7) * 7 : 0);
  if (Math.abs(camera.fov - fov) > 0.05) { camera.fov = fov; camera.updateProjectionMatrix(); }
  // nakladki (sterowane czasem, zeby nagranie klatka po klatce wygladalo tak samo)
  const flagEl = $('iflag'); flagEl.style.opacity = k === 1 ? 1 : 0;
  const w = ['ipl1', 'ipl2', 'ipl3']; [2.5, 3.1, 3.7].forEach((tt, i) => { const e = $(w[i]); const f = clamp((t - tt) / 0.25, 0, 1); e.style.opacity = f; e.style.transform = `translateY(${(1 - f) * 20}px)`; });
  const nr = $('inarr'); const cur = NARR.find(n => t >= n[0] && t < n[1]);
  if (cur) { const n = Math.floor(clamp((t - cur[0]) / 0.9, 0, 1) * cur[2].length); nr.textContent = cur[2].slice(0, n); nr.style.opacity = 1; } else nr.style.opacity = 0;
  const lg = $('ilogo'), le = t - (BOOM + 0.25);
  lg.style.opacity = le > 0 ? 1 : 0; lg.style.transform = `scale(${le > 0 ? 1 + Math.max(0, 0.25 - le) * 4 : 2})`;
  const fl = $('iflash'), fe = t - BOOM; fl.style.opacity = fe > 0 ? Math.max(0, 0.6 - fe * 3) : 0;
  sky.position.copy(camera.position);
  const ld = sun.userData.dir || sunDir; sun.position.set(camera.position.x + ld.x * 300, camera.position.y + ld.y * 300, camera.position.z + ld.z * 300); sun.target.position.copy(camera.position);
}
// nagrywanie klatka po klatce (do filmu)
function introFrame(t, dt) { INTRO.t = t; step(dt); }

// ================= ROZSZERZENIA (NPC, swiat, pojazdy, rozgrywka, dzwiek) =================
let POI = null;                        // data/poi.json: lawki, przystanki, stacje, metro, budowy, silownie, kasyna
const XN = [];                         // dodatkowe postacie (pary, grupy, zlodzieje, specjalni...)
let hp = 100, hurtT = 0, stamina = 1, armed = false;
const STATE = { pistol: false, story: 0, sila: 0, kondycja: 0, flat: null, furn: [], fuel: 1, tune: {}, ach: {}, ver: 1 };
try { Object.assign(STATE, JSON.parse(localStorage.getItem('gta7_state') || '{}')); } catch (e) { }
function saveState() { try { localStorage.setItem('gta7_state', JSON.stringify(STATE)); } catch (e) { } }

// ---- dzwieki syntetyczne (WebAudio, bez plikow) ----
let AC = null, SFXV = 1;
function ac() { if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; } } if (AC.state === 'suspended') AC.resume(); return AC; }
function tone(f, d, type = 'sine', v = 0.15, f2 = null, when = 0) {
  const a = ac(); if (!a || v * SFXV < 0.002) return; const o = a.createOscillator(), g = a.createGain(), t = a.currentTime + when;
  o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d);
  g.gain.setValueAtTime(v * SFXV, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d); o.connect(g).connect(a.destination); o.start(t); o.stop(t + d + 0.05);
}
let NBUF = null;
function noiseBurst(d, v = 0.2, fc = 1000, q = 1, when = 0, type = 'bandpass') {
  const a = ac(); if (!a || v * SFXV < 0.002) return;
  if (!NBUF) { NBUF = a.createBuffer(1, a.sampleRate * 2, a.sampleRate); const c = NBUF.getChannelData(0); for (let i = 0; i < c.length; i++) c[i] = Math.random() * 2 - 1; }
  const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain(), t = a.currentTime + when;
  s.buffer = NBUF; f.type = type; f.frequency.value = fc; f.Q.value = q; g.gain.setValueAtTime(v * SFXV, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
  s.connect(f).connect(g).connect(a.destination); s.start(t, Math.random()); s.stop(t + d + 0.05);
}
const SFX = {
  punch(v = 1) { noiseBurst(0.12, 0.5 * v, 300, 0.8); tone(95, 0.13, 'sine', 0.45 * v, 40); },
  shot(v = 1) { noiseBurst(0.3, 0.8 * v, 2200, 0.4, 0, 'lowpass'); tone(150, 0.16, 'square', 0.25 * v, 45); },
  horn(v = 1) { tone(415, 0.42, 'sawtooth', 0.07 * v); tone(523, 0.42, 'sawtooth', 0.06 * v); },
  bell(v = 1) { tone(2600, 0.28, 'triangle', 0.09 * v, 2500); tone(2600, 0.3, 'triangle', 0.08 * v, 2500, 0.17); },
  bark(v = 1) { tone(560, 0.11, 'sawtooth', 0.12 * v, 250); noiseBurst(0.09, 0.14 * v, 900, 2, 0.01); tone(500, 0.1, 'sawtooth', 0.1 * v, 240, 0.2); },
  coin(v = 1) { tone(1320, 0.07, 'square', 0.05 * v); tone(1760, 0.22, 'square', 0.05 * v, null, 0.07); },
  shutter(v = 1) { noiseBurst(0.05, 0.3 * v, 4200, 1); noiseBurst(0.05, 0.25 * v, 3000, 1, 0.09); },
  scream(v = 1) { tone(850 + Math.random() * 300, 0.55, 'sawtooth', 0.035 * v, 1250); },
  cash(v = 1) { tone(2100, 0.07, 'square', 0.05 * v); tone(2700, 0.3, 'triangle', 0.06 * v, null, 0.07); },
  tram(v = 1) { tone(1850, 0.3, 'triangle', 0.05 * v, 1800); tone(1850, 0.32, 'triangle', 0.05 * v, 1800, 0.24); },
  pigeon(v = 1) { tone(430, 0.24, 'sine', 0.05 * v, 320); tone(390, 0.3, 'sine', 0.045 * v, 300, 0.3); },
  siren(v = 1) { for (let i = 0; i < 2; i++) { tone(650, 0.45, 'sawtooth', 0.025 * v, 950, i * 0.9); tone(950, 0.45, 'sawtooth', 0.025 * v, 650, i * 0.9 + 0.45); } },
  squeal(v = 1) { noiseBurst(0.5, 0.12 * v, 2600, 6); },
  door() { noiseBurst(0.15, 0.25, 500, 1); },
  beep() { tone(880, 0.12, 'square', 0.05); },
  win() { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.25, 'triangle', 0.07, null, i * 0.11)); },
  lose() { [400, 330, 260].forEach((f, i) => tone(f, 0.3, 'triangle', 0.07, null, i * 0.15)); },
};
const vAt = (x, z, R = 45) => { const p = camera.position, d = Math.hypot(p.x - x, p.z - z); return clamp(1 - d / R, 0, 1) ** 2; };

// ---- ogolny dialog z wyborem (jak z Panem Zdzisiem) ----
function chat(who, text, opts, anchor = null) { talk = { haggle: {}, generic: true, anchor }; showTalk(text, opts, who); }
const bye = (label = 'Nara') => [label, closeTalk];

// ---- postacie pomocnicze ----
function mkH(kind = 'man', tint = null, opt = {}) {
  const who = { heading: 0, state: 'idle', timer: 0, hits: 0 };
  if (!HUM[kind]) kind = 'man';
  if (kind !== 'reggie' && kind !== 'bonita' && !opt.noLook) opt = Object.assign({ look: randomLook(kind, tint) }, opt);
  npcHuman(kind, tint, who, opt); who.H = who.human.H; if (kind === 'man' && !opt.grey && who.human.b && Math.random() < 0.3) hat(who, pick([0x111111, 0x8a1a1a, 0x1a3a6a, 0x3a3a3a, 0xd8d8d8]));
  return who;
}
const box3 = (w, h, d, col, rough = 0.8) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color: col, roughness: rough }));
function addProp(n, bone, mesh, x = 0, y = 0, z = 0) { if (!n.human) return mesh; mesh.position.set(x, y, z); mesh.castShadow = true; n.human.b[bone].add(mesh); return mesh; }
function hat(n, col, cap = true) { const H = n.H || 1.75, g = new THREE.Group(); const c = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.12, 0.09, 14), new THREE.MeshStandardMaterial({ color: col, roughness: 0.7 })); g.add(c); if (cap) { const v = box3(0.2, 0.015, 0.1, col); v.position.set(0, -0.03, -0.12); g.add(v); } return addProp(n, 'head', g, 0, H * 0.105, 0.005); }
function helmet(n, col = 0xf2c200) { const H = n.H || 1.75, m = new THREE.Mesh(new THREE.SphereGeometry(0.135, 14, 8, 0, 6.29, 0, 1.6), new THREE.MeshStandardMaterial({ color: col, roughness: 0.4 })); return addProp(n, 'head', m, 0, H * 0.075, 0); }
function scarf(n, c1, c2) { const H = n.H || 1.75, g = new THREE.Group(); for (let i = 0; i < 4; i++) { const r = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.025, 6, 14), new THREE.MeshStandardMaterial({ color: i % 2 ? c2 : c1 })); r.rotation.x = Math.PI / 2; r.position.y = i * 0.022; g.add(r); } const tail = box3(0.07, 0.3, 0.02, c1); tail.position.set(0.05, -0.14, -0.1); g.add(tail); return addProp(n, 'neck', g, 0, -0.02, 0); }
function placeAt(n, x, z, h = 0) { n.root.position.set(x, surfaceY(x, z), z); n.heading = h; n.root.rotation.y = h; }
function moveTo(n, tx, tz, spd, dt) {
  const p = n.root.position, dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz);
  if (d > 0.05) { const s = Math.min(d, spd * dt); p.x += dx / d * s; p.z += dz / d * s; const r = pushOut(p.x, p.z, 0.35); p.x = r.x; p.z = r.z; n.heading += wrap(headingOf(dx, dz) - n.heading) * Math.min(1, 9 * dt); }
  p.y += (surfaceY(p.x, p.z, p.y) - p.y) * Math.min(1, 12 * dt); n.root.rotation.y = n.heading;
  playAnim(n, spd > 4.5 ? 'Run' : spd > 0.1 && d > 0.3 ? 'Walk' : 'Idle'); return d;
}
function faceTo(n, x, z, dt = 1) { const p = n.root.position; n.heading += wrap(headingOf(x - p.x, z - p.z) - n.heading) * Math.min(1, 6 * dt); n.root.rotation.y = n.heading; }
function addXN(n, kind, extra = {}) { Object.assign(n, { xkind: kind }, extra); scene.add(n.root); XN.push(n); return n; }
function delXN(n) { scene.remove(n.root); const i = XN.indexOf(n); if (i >= 0) XN.splice(i, 1); if (n.dog) scene.remove(n.dog.g); }
const sitH = (h, seat) => seat + 0.03 - h.b.hips.userData.abs[1];
// pozy (konwencja jak w applyPose)
const POSES = {
  sit: (h, seat = 0.46) => ({ hipY: sitH(h, seat), spine: [-0.06, 0, 0], legR: [1.5, 0, 0.07], legL: [1.5, 0, 0.07], knR: 1.5, knL: 1.5, ftR: [-0.1, 0, 0], ftL: [-0.1, 0, 0], armR: [0.5, 0, -0.04], armL: [0.5, 0, -0.04], elR: [0.6, 0, 0], elL: [0.6, 0, 0], head: [0.04, 0.25 * Math.sin(h.t * 0.4 + h.seed), 0] }),
  ground: h => ({ hipY: sitH(h, 0.1), spine: [0.15, 0, 0], legR: [1.45, 0, 0.15], legL: [1.45, 0, 0.15], knR: 0.25, knL: 0.25, armR: [0.7, 0, 0.1], armL: [0.7, 0, 0.1], elR: [0.6, 0, 0], elL: [0.6, 0, 0], head: [0.25, 0, 0] }),
  punch: (h, k) => Object.assign(idlePose(h.t, h.seed), { armR: [1.55 * k, 0, 0.05], elR: [1.5 - 1.4 * k, 0, 0], chest: [0, -0.4 * k, 0], spine: [0.12 * k, 0, 0], armL: [0.6, 0, 0.1], elL: [1.8, 0, 0] }),
  aim: h => Object.assign(idlePose(h.t, h.seed), { armR: [1.5, 0, 0.05], elR: [0.05, 0, 0], chest: [0, -0.15, 0] }),
  argue: h => Object.assign(idlePose(h.t, h.seed), { armR: [0.7 + 0.5 * Math.sin(h.t * 5), 0, 0.35], elR: [1.1, 0, 0], armL: [0.5 + 0.4 * Math.sin(h.t * 4 + 1), 0, 0.3], elL: [1.0, 0, 0], head: [0, 0.15 * Math.sin(h.t * 3), 0] }),
  phone: h => Object.assign(idlePose(h.t, h.seed), { armR: [0.25, 0, 0.45], elR: [2.3, 0, 0], head: [0, 0, -0.12] }),
  photo: h => Object.assign(idlePose(h.t, h.seed), { armR: [1.25, 0, 0.25], elR: [1.5, 0, 0], armL: [1.25, 0, 0.25], elL: [1.5, 0, 0] }),
  guitar: h => Object.assign(idlePose(h.t, h.seed), { armL: [0.9, 0, 0.1], elL: [1.3, 0, 0], armR: [0.45, 0, 0.25], elR: [1.25 + 0.3 * Math.sin(h.t * 13), 0, 0], head: [0.15 + 0.08 * Math.sin(h.t * 2.6), 0, 0] }),
  chant: h => Object.assign(idlePose(h.t, h.seed), { armR: [2.6 + 0.3 * Math.sin(h.t * 7), 0, 0.2], elR: [0.3, 0, 0], armL: [2.6 + 0.3 * Math.sin(h.t * 7 + 1), 0, 0.2], elL: [0.3, 0, 0], hipY: -0.04 * Math.abs(Math.sin(h.t * 7)) }),
  carry: { armR: [0.75, 0, 0.12], elR: [1.0, 0, 0], armL: [0.75, 0, 0.12], elL: [1.0, 0, 0] },
  pray: h => Object.assign(idlePose(h.t, h.seed), { armR: [0.6, 0, -0.1], elR: [1.4, 0, 0], armL: [0.6, 0, -0.1], elL: [1.4, 0, 0] }),
  lift: h => { const k = (Math.sin(h.t * 3) + 1) / 2; return Object.assign(idlePose(h.t, h.seed), { armR: [0.2, 0, 1.2 + 1.2 * k], elR: [1.7 - 1.5 * k, 0, 0], armL: [0.2, 0, 1.2 + 1.2 * k], elL: [1.7 - 1.5 * k, 0, 0], knR: 0.1, knL: 0.1 }); },
  dance: h => Object.assign(walkPose(h.t * 4, false), { armR: [1.2 + 0.8 * Math.sin(h.t * 4), 0, 0.5], elR: [1, 0, 0], armL: [1.2 + 0.8 * Math.sin(h.t * 4 + 3), 0, 0.5], elL: [1, 0, 0], hips: [0, 0.3 * Math.sin(h.t * 4), 0.1 * Math.sin(h.t * 8)] }),
};
const ride = (h, ph, lean = 0.35) => ({ hipY: -0.02, spine: [lean, 0, 0], chest: [0.05, 0, 0], head: [-lean * 0.6, 0, 0], armR: [1.0, 0, 0.12], armL: [1.0, 0, 0.12], elR: [0.35, 0, 0], elL: [0.35, 0, 0],
  legR: [1.0 + 0.45 * Math.sin(ph), 0, 0.05], legL: [1.0 + 0.45 * Math.sin(ph + Math.PI), 0, 0.05], knR: 1.25 + 0.45 * Math.cos(ph), knL: 1.25 + 0.45 * Math.cos(ph + Math.PI) });

// ---- lawka ----
let BENCH_GEO = null;
function benchMesh() {
  if (!BENCH_GEO) {
    const wood = new THREE.MeshStandardMaterial({ color: 0x7a5232, roughness: 0.85 }), iron = new THREE.MeshStandardMaterial({ color: 0x1c1f22, roughness: 0.5, metalness: 0.6 });
    BENCH_GEO = [];
    for (let i = 0; i < 3; i++) BENCH_GEO.push([new THREE.BoxGeometry(1.7, 0.035, 0.12), wood, 0, 0.45, -0.14 + i * 0.13]);
    for (let i = 0; i < 2; i++) BENCH_GEO.push([new THREE.BoxGeometry(1.7, 0.1, 0.03).rotateX(-0.2), wood, 0, 0.66 + i * 0.13, 0.25 + i * 0.03]);
    for (const x of [-0.72, 0.72]) { BENCH_GEO.push([new THREE.BoxGeometry(0.05, 0.45, 0.45), iron, x, 0.22, 0.02]); BENCH_GEO.push([new THREE.BoxGeometry(0.05, 0.5, 0.05), iron, x, 0.66, 0.27]); }
  }
  const g = new THREE.Group(); for (const [geo, m, x, y, z] of BENCH_GEO) { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; g.add(o); } return g;
}
function benchNear(rmin, rmax) {
  if (!POI) return null; const pp = playerPos(), c = [];
  for (const b of POI.bench) { const x = b[0] / 10, z = b[1] / 10, d = Math.hypot(x - pp.x, z - pp.z); if (d > rmin && d < rmax && freeSpot(x, z) && !XN.some(n => n.bench && Math.hypot(n.root.position.x - x, n.root.position.z - z) < 3)) c.push([x, z]); if (c.length > 40) break; }
  if (!c.length) return null; const [x, z] = pick(c), n = nearestNode(PED, x, z, 25);
  const h = n >= 0 ? headingOf(NX[n] - x, NZ[n] - z) : rand(0, 6.28); return { x, z, h };
}
// punkt przed sklepem (wejscie z mapy sklepow)
function shopFront(filter = null, rmin = 30, rmax = 160) {
  if (!SHOPS) return null; const pp = playerPos(), list = [];
  for (const p of SHOPS.p) { if (p.e === undefined) continue; if (filter && !filter(SHOPS.signs[p[2]])) continue; const d = Math.hypot(p[0] / 10 - pp.x, p[1] / 10 - pp.z); if (d > rmin && d < rmax) list.push(p); if (list.length > 60) break; }
  if (!list.length) return null; const p = pick(list), id = p.e;
  const ax = EDGES[id * 4], az = EDGES[id * 4 + 1], bx = EDGES[id * 4 + 2], bz = EDGES[id * 4 + 3], l = Math.hypot(bx - ax, bz - az) || 1;
  let nx = (bz - az) / l, nz = -(bx - ax) / l; const cx = p[0] / 10, cz = p[1] / 10; if (pipBuilding(EDGEB[id], cx + nx * 0.8, cz + nz * 0.8)) { nx = -nx; nz = -nz; }
  return { x: cx + nx * 1.8, z: cz + nz * 1.8, nx, nz, ux: (bx - ax) / l, uz: (bz - az) / l, sign: SHOPS.signs[p[2]] };
}
function walkPoint(rmin, rmax) { const pp = playerPos(), e = randomEdgeNear(PED.walkEdges, pp.x, pp.z, rmin, rmax); if (!e) return null; const f = Math.random(); return { x: NX[e[0]] + (NX[e[1]] - NX[e[0]]) * f, z: NZ[e[0]] + (NZ[e[1]] - NZ[e[0]]) * f, h: headingOf(NX[e[1]] - NX[e[0]], NZ[e[1]] - NZ[e[0]]) }; }
function spotNear(x, z, r = 25) { for (let i = 0; i < 40; i++) { const a = rand(0, 6.28), d = rand(0, r), qx = x + Math.cos(a) * d, qz = z + Math.sin(a) * d; if (freeSpot(qx, qz)) return [qx, qz]; } const n = nearestNode(PED, x, z, 200); return n >= 0 ? [NX[n], NZ[n]] : [x, z]; }

// ---- zdrowie, walka, bron ----
function hurtPlayer(v, from = null) {
  if (INTRO || inside) return; hp -= v; hurtT = 6; SFX.punch(0.7);
  const f = $('hurt'); if (f) { f.style.opacity = 0.55; setTimeout(() => f.style.opacity = 0, 160); }
  if (hp <= 0) wasted();
}
function wasted() {
  endMission(); if (TASK) endTask(); showMsg('WASTED', 3, '#d33'); say('Łysy', pick(['Ała... chyba coś mi pękło.', 'Szpital na Banacha, znowu...', 'Dobra, dobra, dzisiaj nie mój dzień.']));
  addMoney(-Math.min(money, 300)); stars = 0; hp = 100;
  for (const c of [...cars]) if (c.kind === 'police') removeCar(c);
  for (const n of XN) if (n.state === 'fight') n.state = 'idle';
  for (const p of peds) if (p.state === 'fight') { p.state = 'flee'; p.timer = 2; }
  if (player.car) { player.car.kind = 'parked'; player.car.speed = 0; player.car = null; }
  player.obj.visible = true; player.obj.position.copy(SPAWN); camYaw = 0;
}
const allNPC = () => peds.concat(XN, standers);
let punchT = 0, shootT = 0, flashT = 0;
const muzzle = new THREE.PointLight(0xffc060, 0, 6);
let gunMesh = null;
function playerAttack() {
  if (INTRO || inside || talk || player.car || !player.obj || player.ride) return;
  if (armed && STATE.pistol) { if (shootT > 0) return; shootT = 0.35; return shoot(); }
  if (punchT > 0) return; punchT = 0.45;
  const p = player.obj.position, f = fwd(player.heading); let best = null, bd = 1.6;
  for (const n of allNPC()) { if (!n.root.visible || n.state === 'down') continue; const dx = n.root.position.x - p.x, dz = n.root.position.z - p.z, d = Math.hypot(dx, dz); if (d < bd && (dx * f.x + dz * f.z) / (d || 1) > 0.4) { bd = d; best = n; } }
  setTimeout(() => { SFX.punch(best ? 1 : 0.3); if (best) punchHit(best, 1 + STATE.sila * 0.1); }, 140);
}
function knockDown(n, t = 3) { n.state = 'down'; n.timer = t; n.model.rotation.x = -Math.PI / 2; n.model.position.y = 0.3; n.poseOver = null; }
function standUp(n) { n.model.rotation.x = 0; n.model.position.y = 0; }
function punchHit(n, power = 1, gun = false) {
  n.hits = (n.hits || 0) + power; const p = n.root.position;
  if (n.onHit && n.onHit(n, gun) === false) return;
  if (n.isCop) addStars(gun ? 3 : 2);
  knockDown(n, gun ? 6 : 2.2 + Math.random());
  n.fightBack = !gun && !n.isCop && (n.tough || Math.random() < 0.3);
  crime(p.x, p.z, gun ? 2 : 1);
  gawkAt(p.x, p.z);
  say(n.name || 'Przechodzień', pick(gun ? ['Aaa!'] : ['Ała! Co ty robisz?!', 'Pomocy!', 'Ej, odbiło ci?!', 'Policja!']), 2);
}
function shoot() {
  const p = player.obj.position, f = fwd(player.heading); SFX.shot(); flashT = 0.06;
  player.poseOver = h => POSES.aim(h); setTimeout(() => { if (player.poseOver) player.poseOver = armed ? ((h, d2) => Object.assign(animPose(h, player.cur, d2), { armR: [0.3, 0, 0.05], elR: [0.4, 0, 0] })) : null; }, 300);
  let best = null, bd = 32;
  for (const n of allNPC()) { if (!n.root.visible || n.state === 'down') continue; const dx = n.root.position.x - p.x, dz = n.root.position.z - p.z, d = Math.hypot(dx, dz); if (d < bd && (dx * f.x + dz * f.z) / (d || 1) > 0.97 && segHit(p.x, p.z, n.root.position.x, n.root.position.z) >= 1) { bd = d; best = n; } }
  for (const c of cars) if (c.kind === 'police') { const dx = c.obj.position.x - p.x, dz = c.obj.position.z - p.z, d = Math.hypot(dx, dz); if (d < 30 && (dx * f.x + dz * f.z) / d > 0.96) { addStars(1); c.stun = 1; } }
  if (best) punchHit(best, 3, true);
  panic(p.x, p.z, 60); crime(p.x, p.z, 2, 70);
}
function panic(x, z, r) {
  for (const pd of peds) if (pd.state !== 'down' && Math.hypot(pd.root.position.x - x, pd.root.position.z - z) < r && !pd.isCop) { if (pd.state !== 'flee') { pd.state = 'flee'; pd.timer = 5 + Math.random() * 3; playAnim(pd, 'Run'); pd.poseOver = null; if (Math.random() < 0.3) SFX.scream(vAt(pd.root.position.x, pd.root.position.z)); } }
  for (const n of XN) if (n.panicky && n.state !== 'down' && Math.hypot(n.root.position.x - x, n.root.position.z - z) < r) { n.state = 'flee'; n.timer = 6; n.poseOver = null; }
}
function gawkAt(x, z) { let k = 0; for (const pd of peds) if (pd.state === 'walk' && !pd.task && Math.hypot(pd.root.position.x - x, pd.root.position.z - z) < 22 && k++ < 4) { pd.state = 'gawk'; pd.timer = 6 + Math.random() * 4; pd.gx = x; pd.gz = z; playAnim(pd, 'Idle'); } }
// swiadkowie: babcie i policja piesza dzwonia / reaguja
let callT = 0, callLvl = 0;
function crime(x, z, lvl = 1, R = 25) {
  let wit = null;
  for (const n of XN) if ((n.xkind === 'babcia' || n.isCop) && n.root.visible && Math.hypot(n.root.position.x - x, n.root.position.z - z) < 40) { wit = n; break; }
  if (!wit) for (const pd of peds) if (pd.root.visible && pd.state !== 'down' && Math.hypot(pd.root.position.x - x, pd.root.position.z - z) < R && (pd.isCop || Math.random() < (R > 25 ? 1 : 0.25))) { wit = pd; break; }
  if (!wit) return;
  if (wit.isCop) { addStars(lvl); return; }
  if (callT <= 0) { callT = wit.xkind === 'babcia' ? 2.5 : 5; callLvl = lvl; wit.poseOver = h => POSES.phone(h); wit.callEnd = simT + 4; say(wit.xkind === 'babcia' ? 'Babcia' : 'Świadek', wit.xkind === 'babcia' ? pick(['Halo, policja? Tu jakiś łysy bandyta!', 'Panie władzo, pod blokiem bijatyka!', 'Ja wszystko widziałam, dzwonię na 112!']) : 'Halo, 112? Tu ktoś się bije!'); showMsg('Ktoś dzwoni na policję!', 1.6, '#5599ff'); }
}

// ---- przechodnie: dodatkowe stany i zachowania (wolane na poczatku updatePed) ----
const PED_TALK = {
  joke: ['Wiesz, czemu Warszawiak nosi kurtkę w lipcu? Bo w Łomiankach korek i nie zdążył się przebrać.', 'Byłem wczoraj w Żabci. Teraz mam trzy hot-dogi i zero oszczędności.', 'Mój szwagier kupił Passata od Pana Zdzisia. Przebieg cofnął się sam, w nocy.'],
  insult: ['Czego się gapisz, łysolu?', 'Idź się lepiej uczesz. A, no tak...', 'Ty, nie stój mi na drodze, bo się spóźnię na tramwaj.', 'Zjeżdżaj, nie mam drobnych.'],
  fag: ['Masz fajkę? Nie? To po co zaczepiasz?', 'Ej, poratujesz papierosem? Oddam jutro. Może.', 'Masz ogień, szefie?'],
  nice: ['Dzień dobry! Ładna dziś pogoda, co?', 'O, to pan z TikToka! Mogę selfie?', 'Uważaj na Marszałkowskiej, straż miejska dziś łapie.', 'Polecam kebab przy Złotej, najlepszy w mieście.'],
};
function talkToPed(pd) {
  pd.state = 'talking'; pd.timer = 4; playAnim(pd, 'Idle');
  const k = pick(Object.keys(PED_TALK)); say('Przechodzień', pd.goal ? (pd.cat === 'sklep' ? pick([`Idę do ${pd.goal.label}, chleb się skończył.`, `Lecę do ${pd.goal.label}, promocja dziś.`]) : pick(['Wracam do domu, żona czeka z obiadem.', 'Idę do siebie na osiedle, zmęczony jestem.'])) + ' ' + pick(PED_TALK[k]) : pick(PED_TALK[k]));
  if (k === 'fag' && STATE.fajki > 0) setTimeout(() => { if (Math.random() < 0.5) { STATE.fajki--; say('Łysy', 'Masz, trzymaj.'); addMoney(5); say('Przechodzień', 'Dzięki, masz tu piątaka.'); } }, 1500);
}
let goalBudget = 0;
function pickGoal(ped) {
  if (goalBudget <= 0) return false; goalBudget--;
  const p = ped.root.position; ped.cat = ped.cat || (Math.random() < 0.5 ? 'sklep' : 'dom');
  let door = null, label = '';
  if (ped.cat === 'sklep') { const s = shopFrontNear(p.x, p.z, 20, 220); if (s) { door = [s.x, s.z]; label = s.sign[0]; } }
  if (!door) { const d = homeDoorNear(p.x, p.z); if (d) { door = d; label = 'dom'; ped.cat = 'dom'; } }
  if (!door) return false;
  const a = nearestNode(PED, p.x, p.z, 40), b = nearestNode(PED, door[0], door[1], 40); if (a < 0 || b < 0) return false;
  const path = astar(PED, a, b, false); if (!path || path.length < 2 || path.length > 160) return false;
  ped.goal = { door, path, i: 0, label, off: rand(-0.5, 0.5) }; return true;
}
function shopFrontNear(x, z, rmin, rmax) { if (!SHOPS) return null; const L = []; for (const p of SHOPS.p) { if (p.e === undefined || !hasShop(EDGEB[p.e])) continue; const d = Math.hypot(p[0] / 10 - x, p[1] / 10 - z); if (d > rmin && d < rmax) L.push(p); if (L.length > 30) break; } if (!L.length) return null; const p = pick(L), id = p.e;
  const ax = EDGES[id * 4], az = EDGES[id * 4 + 1], bx = EDGES[id * 4 + 2], bz = EDGES[id * 4 + 3], l = Math.hypot(bx - ax, bz - az) || 1; let nx = (bz - az) / l, nz = -(bx - ax) / l; const cx = p[0] / 10, cz = p[1] / 10; if (pipBuilding(EDGEB[id], cx + nx * 0.8, cz + nz * 0.8)) { nx = -nx; nz = -nz; } return { x: cx + nx * 0.7, z: cz + nz * 0.7, sign: SHOPS.signs[p[2]] }; }
function homeDoorNear(x, z) { for (let k = 0; k < 12; k++) { const a = rand(0, 6.28), r = rand(25, 160), qx = x + Math.cos(a) * r, qz = z + Math.sin(a) * r, id = nearestEdge(qx, qz, 25); if (id < 0) continue; const bi = EDGEB[id]; if (bi === undefined || !MAP.b[bi]) continue; const t = interiorType(bi); if (t !== 'flat' && t !== 'house') continue;
  const ax = EDGES[id * 4], az = EDGES[id * 4 + 1], bx = EDGES[id * 4 + 2], bz = EDGES[id * 4 + 3], l = Math.hypot(bx - ax, bz - az) || 1; let nx = (bz - az) / l, nz = -(bx - ax) / l; const mx = (ax + bx) / 2, mz = (az + bz) / 2; if (pipBuilding(bi, mx + nx * 0.8, mz + nz * 0.8)) { nx = -nx; nz = -nz; } return [mx + nx * 0.7, mz + nz * 0.7]; } return null; }
function goalStep(ped, dt) {
  const G = ped.goal, p = ped.root.position;
  if (ped.state === 'inbld') { ped.timer -= dt; if (ped.timer <= 0) { ped.root.visible = true; ped.state = 'walk'; ped.cat = ped.cat === 'sklep' ? 'dom' : 'sklep'; ped.goal = null; const n = nearestNode(PED, ped.root.position.x, ped.root.position.z, 60); if (n >= 0 && (PED.adj[n] || []).length) { const e = PED.adj[n][0]; ped.ag = { a: n, b: e.to, t: 0, len: Math.hypot(NX[e.to] - NX[n], NZ[e.to] - NZ[n]) || 0.1, laneOff: 0, cls: e.cls, width: e.w }; } else placePed(ped, 30, 140); } return true; }
  if (!G) { if (ped.needAg && ped.state === 'walk') { ped.needAg = false; const n = nearestNode(PED, p.x, p.z, 60); if (n >= 0 && (PED.adj[n] || []).length) { const e = PED.adj[n][0]; ped.ag = { a: n, b: e.to, t: 0, len: Math.hypot(NX[e.to] - NX[n], NZ[e.to] - NZ[n]) || 0.1, laneOff: 0, cls: e.cls, width: e.w }; } } if (ped.state === 'walk' && Math.random() < dt * 0.4 && pickGoal(ped)) return true; return false; }
  if (ped.state !== 'walk') { ped.goal = null; ped.needAg = true; return false; }
  let tx, tz;
  if (G.i < G.path.length) { const n = G.path[G.i]; tx = NX[n]; tz = NZ[n]; const nn = G.path[Math.min(G.i + 1, G.path.length - 1)]; const dx = NX[nn] - tx, dz = NZ[nn] - tz, l = Math.hypot(dx, dz) || 1; tx += -dz / l * G.off; tz += dx / l * G.off; if (Math.hypot(tx - p.x, tz - p.z) < 1.0) G.i++; }
  else { tx = G.door[0]; tz = G.door[1]; if (Math.hypot(tx - p.x, tz - p.z) < 0.6) { ped.state = 'inbld'; ped.timer = rand(15, 60); ped.root.visible = false; if (ped.dog) ped.dog.g.visible = false; return true; } }
  const dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz) || 1, sp = ped.drunk ? 1.0 : 1.4; p.x += dx / d * Math.min(d, sp * dt); p.z += dz / d * Math.min(d, sp * dt);
  if (G.i >= G.path.length) { } else { const r = pushOut(p.x, p.z, 0.3); p.x = r.x; p.z = r.z; }
  ped.heading += wrap(headingOf(dx, dz) - ped.heading) * Math.min(1, 6 * dt); ped.root.rotation.y = ped.heading;
  p.y += (surfaceY(p.x, p.z, p.y) - p.y) * Math.min(1, 12 * dt); playAnim(ped, 'Walk');
  if (dist2(p, playerPos()) < 90) ped.mixer.update(dt);
  return true;
}
function nightFactor() { const h = tod; return h < 5 ? 0.35 : h < 7 ? 0.55 : (h > 7 && h < 9.5) || (h > 16 && h < 19) ? 1 : h > 23 ? 0.5 : 0.8; }
function pedExt(ped, dt) {
  const p = ped.root.position, pp = playerPos();
  // pora dnia: w nocy mniej ludzi (czesc znika)
  const idx = peds.indexOf(ped), act = idx / peds.length < nightFactor() || ped.task || ped.isCop;
  if (!act) { if (ped.root.visible) ped.root.visible = false; return true; }
  if (!ped.root.visible && ped.state !== 'inbld') { ped.root.visible = true; placePed(ped, 60, 150); }
  ped.drunk = (tod > 22 || tod < 4) && idx % 3 === 0;
  if (ped.dog) updateDog(ped, dt);
  if (ped.state === 'down') { ped.poseOver = null; if (ped.timer - dt <= 0 && ped.fightBack) { standUp(ped); ped.state = 'fight'; ped.timer = 12; ped.fightBack = false; say('Przechodzień', pick(['No to masz!', 'Chodź tu, łysy!', 'Teraz to się doigrałeś!'])); return true; } return false; }
  if (ped.state === 'fight') { fightStep(ped, dt); return true; }
  if (ped.state === 'gawk') { ped.timer -= dt; faceTo(ped, ped.gx, ped.gz, dt); ped.poseOver = Math.random() < 0.002 ? (h => POSES.phone(h)) : ped.poseOver; ped.mixer.update(dt); if (ped.timer <= 0) { ped.state = 'walk'; ped.poseOver = null; playAnim(ped, 'Walk'); } return true; }
  if (ped.state === 'talking' || ped.state === 'wait') { ped.timer -= dt; faceTo(ped, pp.x, pp.z, dt); playAnim(ped, 'Idle'); ped.mixer.update(dt); if (ped.timer <= 0 && ped.state === 'talking') { ped.state = 'walk'; playAnim(ped, 'Walk'); } p.y += (surfaceY(p.x, p.z, p.y) - p.y) * Math.min(1, 12 * dt); return true; }
  if (ped.isCop && copStep(ped, dt)) return true;
  if (!ped.isCop && !ped.task && (ped.state === 'walk' || ped.state === 'inbld') && goalStep(ped, dt)) return true;
  if (ped.prof === 'courier' && ped.state === 'walk') { if (!ped.carryP) ped.carryP = (h, d2) => Object.assign(animPose(h, ped.cur, d2), POSES.carry); ped.poseOver = ped.carryP; };
  if (ped.drunk && ped.state === 'walk') ped.heading += Math.sin(simT * 1.3 + idx) * 0.9 * dt;
  return false;
}
function fightStep(n, dt) {
  const p = n.root.position, pp = player.obj.position;
  n.timer -= dt; n.atk = (n.atk || 0) - dt;
  if (n.timer <= 0 || player.car || inside || dist2(p, pp) > 40) { n.state = n.peds ? 'walk' : 'flee'; n.timer = 3; n.poseOver = null; if (n.xkind) n.state = 'idle'; return; }
  const d = dist2(p, pp);
  if (d > 1.05) { n.poseOver = null; moveTo(n, pp.x, pp.z, n.fast ? 5 : 4, dt); }
  else { faceTo(n, pp.x, pp.z, dt); playAnim(n, 'Idle'); if (n.atk <= 0) { n.atk = 1.1; const t0 = simT; n.poseOver = h => POSES.punch(h, clamp(Math.sin((simT - t0) / 0.3 * Math.PI), 0, 1)); setTimeout(() => { n.poseOver = null; }, 320); setTimeout(() => { if (n.state === 'fight' && dist2(n.root.position, player.obj.position) < 1.4) hurtPlayer(n.dmg || 7); }, 150); } }
  n.mixer.update(dt);
}

// ---- psy przy wlascicielach (17) ----
function makeDog(col = pick([0x6a4a2a, 0x1a1a1a, 0xc8a060, 0xe8e0d0])) {
  const g = new THREE.Group(), m = new THREE.MeshStandardMaterial({ color: col, roughness: 0.9 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.62), m); body.position.y = 0.42; g.add(body);
  const head = new THREE.Group(); head.position.set(0, 0.6, -0.36); g.add(head);
  const hd = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.22), m); head.add(hd);
  const sn = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 0.14), m); sn.position.set(0, -0.04, -0.15); head.add(sn);
  const nose = box3(0.05, 0.04, 0.03, 0x111111); nose.position.set(0, -0.01, -0.23); head.add(nose);
  for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.12, 0.06), m); e.position.set(s * 0.08, 0.12, 0.02); e.rotation.z = s * 0.3; head.add(e); }
  const legs = []; for (const [x, z] of [[-0.08, -0.24], [0.08, -0.24], [-0.08, 0.24], [0.08, 0.24]]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.32, 0.06), m); l.geometry.translate(0, -0.16, 0); l.position.set(x, 0.32, z); g.add(l); legs.push(l); }
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.25), m); tail.position.set(0, 0.52, 0.38); tail.rotation.x = 0.6; g.add(tail);
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  scene.add(g); return { g, legs, tail, head, ph: 0, barkT: 0 };
}
function updateDog(owner, dt) {
  const D = owner.dog, o = owner.root.position, h = owner.heading, pp = player.obj.position;
  D.g.visible = owner.root.visible && !INTRO;
  const r = new THREE.Vector3(Math.cos(h), 0, -Math.sin(h)), f = fwd(h);
  const tx = o.x + r.x * 0.75 + f.x * 0.5, tz = o.z + r.z * 0.75 + f.z * 0.5, p = D.g.position, dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz);
  const k = Math.min(1, dt * 5); p.x += dx * k; p.z += dz * k; p.y = surfaceY(p.x, p.z, o.y);
  const moving = d * 5 > 0.4; if (moving) D.g.rotation.y += wrap(headingOf(dx, dz) - D.g.rotation.y) * Math.min(1, 8 * dt);
  D.ph += dt * (moving ? 14 : 0); D.legs.forEach((l, i) => l.rotation.x = moving ? Math.sin(D.ph + (i % 3 ? Math.PI : 0)) * 0.6 : 0); D.tail.rotation.y = Math.sin(simT * 12) * 0.5;
  D.barkT -= dt; const dp = Math.hypot(pp.x - p.x, pp.z - p.z);
  if (!player.car && dp < 5 && D.barkT <= 0) { D.barkT = 3 + Math.random() * 3; SFX.bark(vAt(p.x, p.z, 30)); D.head.rotation.x = -0.3; setTimeout(() => D.head.rotation.x = 0, 250); if (Math.random() < 0.5) say('Właściciel psa', pick(['Przepraszam, on nie gryzie!', 'Burek, spokój! Przepraszam pana.', 'On tylko się chce przywitać!', 'Fafik, do nogi!']), 6); }
}

// ---- grupy i postacie poboczne (pule, przestawiane gdy gracz odejdzie) ----
const POOL = [];   // { kind, members:[], place(), update(dt), x, z, far }
function poolAdd(kind, make, place, upd, far = 200) { const P = { kind, members: make(), place, update: upd, far, on: false, x: 0, z: 0 }; P.members.forEach(m => addXN(m, kind, { pool: P })); POOL.push(P); P.members.forEach(m => m.root.visible = false); return P; }
function poolHide(P) { P.on = false; P.members.forEach(m => { m.root.visible = false; if (m.prop) m.prop.visible = false; if (m.state !== 'fight') m.state = 'idle'; }); }
function poolShow(P) { P.on = true; P.members.forEach(m => { m.root.visible = true; standUp(m); m.state = 'idle'; m.hits = 0; if (m.prop) m.prop.visible = true; }); }
function updatePools(dt) {
  goalBudget = 2;
  const pp = playerPos();
  for (const P of POOL) {
    if (INTRO) { if (P.on) poolHide(P); continue; }
    const far = !P.on || Math.hypot(P.x - pp.x, P.z - pp.z) > P.far;
    if (far) { if (P.on) poolHide(P); P.retry = (P.retry || 0) - dt; if (P.retry <= 0) { P.retry = 2 + Math.random() * 3; if (P.place(P) !== false) poolShow(P); } continue; }
    for (const m of P.members) { if (m.state === 'down') { m.timer -= dt; if (m.timer <= 0) { standUp(m); m.state = m.fightBack ? 'fight' : 'flee'; m.timer = m.fightBack ? 12 : 4; m.fightBack = false; } continue; }
      if (m.state === 'fight') { fightStep(m, dt); continue; }
      if (m.state === 'flee') { m.timer -= dt; const p = m.root.position; moveTo(m, p.x + (p.x - pp.x), p.z + (p.z - pp.z), 5, dt); m.mixer.update(dt); if (m.timer <= 0) { m.state = 'gone'; m.root.visible = false; } continue; }
      if (m.state === 'gone') continue;
    }
    P.update(P, dt);
    if (Math.hypot(P.x - pp.x, P.z - pp.z) < 90) for (const m of P.members) if (m.state === 'idle' || m.state === 'seat') m.mixer.update(dt);
  }
}
function groupAggro(P, chance = 1) { if (Math.random() > chance) return; P.members.forEach(m => { if (m.state !== 'gone' && m.state !== 'down') { m.state = 'fight'; m.timer = 15; m.tough = true; } }); }

// (9) siedzacy na lawkach + (12) babcie na lawce
function benchPool(kind, mk, n = 1) {
  return poolAdd(kind, () => { const ms = []; for (let i = 0; i < n; i++) ms.push(mk(i)); ms[0].prop = benchMesh(); scene.add(ms[0].prop); return ms; }, P => {
    const b = benchNear(35, 150); if (!b) return false; P.x = b.x; P.z = b.z; const y = surfaceY(b.x, b.z);
    const B = P.members[0].prop; B.position.set(b.x, y, b.z); B.rotation.y = b.h;
    const r = [Math.cos(b.h), -Math.sin(b.h)];
    P.members.forEach((m, i) => { const o = n === 1 ? rand(-0.4, 0.4) : (i ? 0.38 : -0.38), f = fwd(b.h); placeAt(m, b.x + r[0] * o + f.x * 0.06, b.z + r[1] * o + f.z * 0.06, b.h); m.root.position.y = y; m.state = 'seat'; m.poseOver = h => POSES.sit(h); });
  }, (P, dt) => {
    const pp = playerPos(), d = Math.hypot(P.x - pp.x, P.z - pp.z);
    if (kind === 'babcia' && d < 8 && !player.car) say('Babcia', pick(['O, znowu ten łysy! Za moich czasów to by go milicja...', 'Pani Krysiu, patrz pani, jaki wytatuowany. Pewnie z więzienia.', 'Młody człowieku, a czapkę by pan założył, bo zimno!', 'A ten to pewnie znowu na zasiłku.', 'Ceny w Biedrąnce znowu w górę, mówię pani, skandal!']), 14);
    if (kind === 'sitter' && d < 4 && !player.car) say('Na ławce', pick(['Siadaj, miejsca starczy.', 'Ale dzisiaj zimno, co?', 'Czekam na autobus od pół godziny.', 'Gołębie mi znowu kanapkę zjadły.']), 25);
  }, 210);
}
// kukiriniarze: nastolatki na mocnych hulajnogach elektrycznych (po 1-2 na jednej), pedza chodnikami i nagrywaja TikToki
function kukiMesh(col = pick([0xf07a10, 0x30c060, 0xd82a2a, 0x2a8ad8])) {
  const g = new THREE.Group(), blk = new THREE.MeshStandardMaterial({ color: 0x151517, roughness: 0.5, metalness: 0.4 }), acc = new THREE.MeshStandardMaterial({ color: col, roughness: 0.35, metalness: 0.3 }), tire = new THREE.MeshStandardMaterial({ color: 0x0c0c0c, roughness: 0.9 });
  const deck = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.1, 1.05), blk); deck.position.y = 0.3; g.add(deck);
  const strip = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.03, 1.0), acc); strip.position.y = 0.27; g.add(strip);
  const wheels = []; for (const z of [-0.58, 0.58]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.11, 18), tire); w.rotation.z = Math.PI / 2; w.position.set(0, 0.2, z); g.add(w); wheels.push(w); const fork = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.32, 0.06), acc); fork.position.set(0, 0.34, z * 0.93); fork.rotation.x = z < 0 ? 0.35 : -0.35; g.add(fork); }
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 1.0, 8), blk); stem.position.set(0, 0.85, -0.56); stem.rotation.x = -0.18; g.add(stem);
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.035, 0.035), blk); bar.position.set(0, 1.33, -0.64); g.add(bar);
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.06, 0.05), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4d0, emissiveIntensity: 2 })); lamp.position.set(0, 1.18, -0.7); g.add(lamp);
  const led = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.02, 1.02), new THREE.MeshBasicMaterial({ color: col })); led.position.y = 0.24; g.add(led);
  g.traverse(o => { if (o.isMesh) o.castShadow = true; }); return { g, wheels };
}
const KUKI_LINES = ['Gang KuKiRuna, z drogi!', 'Szo za piździk, nagrywaj!', 'Sześćdziesiąt na liczniku, byku!', 'Ej łysy, z drogi, bo cię rozjadę!', 'Patrz, jak driftuję!', 'Mama myśli, że jestem na korkach z matmy.', 'To nie hulajnoga, to styl życia.'];
function kukiPool() {
  return poolAdd('kukirin', () => { const n = Math.random() < 0.5 ? 2 : 3, ms = []; for (let i = 0; i < n; i++) { const m = mkH('man', null, { look: teenLook(pick([0x1a1a1e, 0xd83a2a, 0x2a6ad8, 0x30a040, 0xe8e8e8, 0x6a2a8a])) }); m.root.scale.setScalar(rand(0.86, 0.92)); m.name = 'Kukiriniarz'; if (Math.random() < 0.5) hat(m, pick([0xf2f2f2, 0x111111, 0xd82a2a])); m.dmg = 5; ms.push(m); } ms[0].prop = new THREE.Group(); scene.add(ms[0].prop); ms[0].kuki = []; for (let i = 0; i < n - 1; i++) { const k = kukiMesh(); ms[0].prop.add(k.g); ms[0].kuki.push(k); } return ms; }, P => {
    const pp = playerPos(), e = randomEdgeNear(PED.walkEdges, pp.x, pp.z, 60, 150); if (!e) return false;
    P.node = e[0]; P.next = e[1]; P.t = 0; P.v = rand(10, 14); P.lineT = 0; P.fall = 0;
    const m0 = P.members[0]; P.units = m0.kuki.map((k, i) => ({ k, riders: i === 0 && P.members.length === 3 ? [P.members[0], P.members[1]] : [P.members[P.members.length === 3 ? 2 : i]], lag: i * 4, x: 0, z: 0, h: 0, down: 0 }));
    if (P.members.length === 2) P.units[0].riders = [P.members[0], P.members[1]];
    P.trail = []; P.x = NX[e[0]]; P.z = NZ[e[0]];
    P.members.forEach((m, i) => { m.panicky = false; m.onHit = () => { const U = P.units.find(u => u.riders.includes(m)); if (U) U.down = 4; say('Kukiriniarz', pick(['Ała! Moja KuKiRuna!', 'Nagrałem cię, łysy, będziesz na TikToku!', 'Powiem starszemu!'])); }; });
  }, (P, dt) => {
    const pp = playerPos(), allDown = P.units.every(u => u.down > 0);
    if (!allDown) {
      // jazda po grafie chodnikow (losowo na skrzyzowaniach), szybko
      const ax = NX[P.node], az = NZ[P.node], bx = NX[P.next], bz = NZ[P.next], L = Math.hypot(bx - ax, bz - az) || 0.1;
      P.t += P.v * dt / L;
      if (P.t >= 1) { P.t = 0; const nb = (PED.adj[P.next] || []).filter(o => o.to !== P.node); const prev = P.node; P.node = P.next; P.next = nb.length ? pick(nb).to : prev; }
      const f = clamp(P.t, 0, 1), x = ax + (bx - ax) * f, z = az + (bz - az) * f; P.x = x; P.z = z;
      P.trail.unshift([x, z, headingOf(bx - ax, bz - az)]); if (P.trail.length > 120) P.trail.pop();
    }
    const y0 = surfaceY(P.x, P.z);
    P.units.forEach((U, ui) => {
      const k = Math.min(P.trail.length - 1, Math.round(U.lag / Math.max(1, P.v * dt))), q = P.trail[Math.max(0, k)] || [P.x, P.z, 0];
      if (U.down > 0) { U.down -= dt; U.k.g.rotation.z = 1.45; U.riders.forEach(r => { if (r.state !== 'down') knockDown(r, U.down); }); if (U.down <= 0) { U.k.g.rotation.z = 0; U.riders.forEach(r => standUp(r)); } return; }
      const wob = Math.sin(simT * 3 + ui * 2) * 0.35; const side = [Math.cos(q[2]), -Math.sin(q[2])];
      U.x = q[0] + side[0] * (0.6 + wob); U.z = q[1] + side[1] * (0.6 + wob); U.h = q[2]; const y = surfaceY(U.x, U.z);
      U.k.g.position.set(U.x, y, U.z); U.k.g.rotation.set(0, U.h, Math.sin(simT * 2.2 + ui) * 0.12); U.k.wheels.forEach(w => w.rotation.x -= P.v * dt / 0.2);
      const f = fwd(U.h); U.riders.forEach((r, ri) => { r.root.position.set(U.x - f.x * (ri ? 0.35 : -0.15), y + 0.35, U.z - f.z * (ri ? 0.35 : -0.15)); r.heading = U.h; r.root.rotation.y = U.h; r.root.rotation.z = Math.sin(simT * 2.2 + ui) * 0.12;
        r.poseOver = ri ? (h => Object.assign(idlePose(h.t, h.seed), { armR: [2.3, 0, 0.2], elR: [0.4, 0, 0], armL: [0.6, 0, 0.3], elL: [1.2, 0, 0] })) : (h => Object.assign(idlePose(h.t, h.seed), { armR: [1.15, 0, 0.18], armL: [1.15, 0, 0.18], elR: [0.4, 0, 0], elL: [0.4, 0, 0], spine: [0.15, 0, 0], knR: 0.25, knL: 0.25 })); r.mixer.update(dt); });
      // przechodnie uskakuja, gracz moze oberwac
      for (const pd of peds) if (pd.state === 'walk' && pd.root.visible && Math.hypot(pd.root.position.x - U.x, pd.root.position.z - U.z) < 3) { pd.state = 'flee'; pd.timer = 1.2; playAnim(pd, 'Run'); if (Math.random() < 0.3) say('Przechodzień', pick(['Wariaci! Przecież to chodnik!', 'Policja powinna coś z tym zrobić!', 'Gówniarze na hulajnogach!']), 4); }
      if (!player.car && !PLAYER_RIDE && Math.hypot(pp.x - U.x, pp.z - U.z) < 0.9 && !U.hitT) { U.hitT = 2; knockPlayer(); hurtPlayer(15); say('Kukiriniarz', 'Sorry, byku! Następnym razem uważaj!'); }
      if (U.hitT) U.hitT = Math.max(0, U.hitT - dt);
    });
    P.lineT -= dt; if (P.lineT <= 0 && Math.hypot(P.x - pp.x, P.z - pp.z) < 30) { P.lineT = rand(3, 6); say('Kukiriniarz', pick(KUKI_LINES), 3); if (Math.random() < 0.5) SFX.horn(0.5 * vAt(P.x, P.z)); }
    if (Math.random() < dt * 0.6) tone(rand(180, 240), 0.5, 'sawtooth', 0.015 * vAt(P.x, P.z, 40), rand(300, 420));
  }, 240);
}
// gracz moze wziac KuKiRuna od lezacego kukiriniarza
function kukiNear(p) { for (const P of POOL) if (P.kind === 'kukirin' && P.on) for (const U of P.units || []) if (U.down > 0 && Math.hypot(U.x - p.x, U.z - p.z) < 2.2) return [P, U]; return null; }
function takeKuki(P, U) { const m = kukiMesh(); scene.add(m.g); const r = { type: 'kuki', g: m.g, wheels: m.wheels, x: U.x, z: U.z, far: false }; RENT.push(r); U.k.g.visible = false; U.taken = true; startRide(r); say('Łysy', 'Teraz ja jestem kukiriniarzem.'); }
// osiedla: trzepak, piaskownica, hustawka, smietnik i ludzie przy blokach
let BLOKI = null;
function osiedleProps() {
  const g = new THREE.Group(), metal = new THREE.MeshStandardMaterial({ color: 0x3a6a8a, metalness: 0.5, roughness: 0.5 }), wood = new THREE.MeshStandardMaterial({ color: 0x8a6a40, roughness: 0.9 });
  const cyl = (r, h, m, x, y, z, rz = 0) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 8), m); o.position.set(x, y, z); o.rotation.z = rz; g.add(o); return o; };
  // trzepak
  cyl(0.04, 1.6, metal, -4, 0.8, 0); cyl(0.04, 1.6, metal, -1.6, 0.8, 0); cyl(0.035, 2.5, metal, -2.8, 1.6, 0, Math.PI / 2); cyl(0.03, 2.5, metal, -2.8, 1.1, 0, Math.PI / 2);
  // piaskownica
  const sb = new THREE.Mesh(new THREE.BoxGeometry(3, 0.25, 3), wood); sb.position.set(3, 0.12, 2); g.add(sb); const sand = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.22, 2.7), new THREE.MeshStandardMaterial({ color: 0xd8c08a, roughness: 1 })); sand.position.set(3, 0.14, 2); g.add(sand);
  // hustawka
  const red = new THREE.MeshStandardMaterial({ color: 0xc83020, roughness: 0.6 });
  for (const sx of [-1, 1]) { cyl(0.05, 2.4, red, 3 + sx * 1.2, 1.15, -3, sx * 0.18); }
  cyl(0.05, 2.6, red, 3, 2.3, -3, Math.PI / 2); const seat = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.05, 0.25), wood); seat.position.set(3, 0.55, -3); g.add(seat); g.userData.seat = seat;
  for (const sx of [-0.22, 0.22]) cyl(0.01, 1.7, metal, 3 + sx, 1.4, -3);
  // smietnik z kontenerami
  const wall = new THREE.Mesh(new THREE.BoxGeometry(4.5, 1.6, 0.15), new THREE.MeshStandardMaterial({ color: 0xa8a49c, roughness: 0.9 })); wall.position.set(-3, 0.8, -4.2); g.add(wall);
  [0x2a6a2a, 0x2a4a9a, 0xd8b020, 0x6a6a6a].forEach((c, i) => { const k = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.2, 0.9), new THREE.MeshStandardMaterial({ color: c, roughness: 0.6 })); k.position.set(-4.6 + i * 1.08, 0.6, -3.5); g.add(k); });
  const b = benchMesh(); b.position.set(0, 0, 4); b.rotation.y = Math.PI; g.add(b);
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); return g;
}
function osiedlePool() {
  return poolAdd('osiedle', () => { const kids = [0, 1].map(() => mkH(HUM.dziewczynka ? 'dziewczynka' : 'woman')); const mom = randomPairNPC(); const m0 = kids[0]; m0.prop = osiedleProps(); scene.add(m0.prop); return [...kids, mom]; }, P => {
    if (!BLOKI) { BLOKI = []; MAP.b.forEach((b, i) => { if (b[2] === 3 && b[0] / 10 > 9) BLOKI.push(i); }); }
    const pp = playerPos(); const near = BLOKI.filter(i => { const r = MAP.b[i][6]; const d = Math.hypot(r[0] / 10 - pp.x, r[1] / 10 - pp.z); return d > 50 && d < 220; }); if (!near.length) return false;
    for (let t = 0; t < 14; t++) { const bi = pick(near), r = XY(MAP.b[bi][6]), m = r.length / 2; let best = 0, bk = 0; for (let k = 0; k < m - 1; k++) { const L = Math.hypot(r[k * 2 + 2] - r[k * 2], r[k * 2 + 3] - r[k * 2 + 1]); if (L > best) { best = L; bk = k; } }
      const ax = r[bk * 2], az = r[bk * 2 + 1], bx = r[bk * 2 + 2], bz = r[bk * 2 + 3]; let nx = (bz - az) / best, nz = -(bx - ax) / best; const mx = (ax + bx) / 2, mz = (az + bz) / 2; if (inRing(r, mx + nx, mz + nz)) { nx = -nx; nz = -nz; }
      let x = 0, z = 0, ok = false; for (const dd of [12, 9, 16, 7]) { x = mx + nx * dd; z = mz + nz * dd; const cn = nearestNode(CAR, x, z, 5); if (cn < 0 && freeSpot(x, z) && !insideBuilding(x + 4, z) && !insideBuilding(x - 4, z) && !insideBuilding(x, z + 4) && !insideBuilding(x, z - 4) && !waterAt(x, z)) { ok = true; break; } } if (!ok) continue;
      P.x = x; P.z = z; const h = headingOf(nx, nz), y = terrainY(x, z), G = P.members[0].prop; G.position.set(x, y, z); G.rotation.y = h;
      const L2W = (lx, lz) => { const v = new THREE.Vector3(lx, 0, lz).applyAxisAngle(V3c(0, 1, 0), h); return [x + v.x, z + v.z]; };
      const [k1x, k1z] = L2W(3, 2), [k2x, k2z] = L2W(3, -2.75), [mx2, mz2] = L2W(0, 4.05);
      placeAt(P.members[0], k1x, k1z, h + 2); P.members[0].poseOver = hh => POSES.ground(hh);
      placeAt(P.members[1], k2x, k2z, h); P.members[1].poseOver = hh => Object.assign(POSES.sit(hh, 0.55), { legR: [1.1 + 0.5 * Math.sin(hh.t * 2.5), 0, 0.05], legL: [1.1 + 0.5 * Math.sin(hh.t * 2.5), 0, 0.05], knR: 1.2 - 0.6 * Math.sin(hh.t * 2.5), knL: 1.2 - 0.6 * Math.sin(hh.t * 2.5), armR: [2.6, 0, 0.1], armL: [2.6, 0, 0.1] });
      placeAt(P.members[2], mx2, mz2, h + Math.PI); P.members[2].poseOver = hh => POSES.sit(hh); P.members[2].state = 'seat';
      P.members.forEach(mm => mm.panicky = true); P.swing = h; return; }
    return false;
  }, (P, dt) => {
    const k = P.members[1], G = P.members[0].prop, sw = Math.sin(simT * 2.5) * 0.45; if (G.userData.seat) { G.userData.seat.position.set(3, 0.55 + (1 - Math.cos(sw)) * 1.7, -3 + Math.sin(sw) * 1.7); }
    const v = new THREE.Vector3(3, 0, -3 + Math.sin(sw) * 1.7).applyAxisAngle(V3c(0, 1, 0), P.swing); k.root.position.set(P.x + v.x, terrainY(P.x, P.z) + (1 - Math.cos(sw)) * 1.7, P.z + v.z);
    const pp = playerPos(); if (Math.hypot(P.x - pp.x, P.z - pp.z) < 8 && !player.car) say('Mama na ławce', pick(['Kasia, nie tak wysoko na huśtawce!', 'Proszę pana, tu się nie pali, tu się bawią dzieci.', 'Znowu ktoś zostawił śmieci obok kontenera, skandal.']), 18);
  }, 230);
}
// (2) pary gadajace przy sklepach + (20) klotnia par
const PAIR_LINES = [['Ty, widziałeś, ile teraz kosztuje masło?', 'No, za tyle to kiedyś miałem obiad w barze mlecznym.'], ['Idziesz w sobotę na Legię?', 'Nie wiem, stary, bilety drogie jak cholera.'], ['Mój stary znowu kupił Passata.', 'Którego? Trzeciego w tym roku?'], ['Ej, a ten nowy kebab przy Złotej jakiś?', 'Sos czosnkowy pierwsza klasa.'], ['Słyszałeś o tym łysym z TikToka?', 'No, podobno mieszka gdzieś na Pradze.'], ['Kolejka do lekarza na marzec, wyobrażasz sobie?', 'To i tak szybko, mnie dali na wrzesień.']];
const FIGHT_LINES = [['Znowu do drugiej w nocy z kolegami?!', 'Mówiłem ci, że to było spotkanie firmowe!'], ['Gdzie są klucze do auta?!', 'Ty je ostatnia miałaś!'], ['Twoja matka znowu przyjeżdża na święta?!', 'A co, mam jej zabronić?!'], ['Wydałeś całą kasę na kryptowaluty?!', 'To była inwestycja! VarsaCoin jeszcze odbije!']];
function pairPool(argue) {
  return poolAdd(argue ? 'couple' : 'pair', () => [argue ? mkH('man', pick([null, 0xd0d4dc])) : randomPairNPC(), argue ? mkH(HUM.larisa ? 'larisa' : 'woman') : randomPairNPC()], P => {
    const s = shopFront(null, 40, 160) || walkPoint(40, 150); if (!s) return false; const fx = s.ux !== undefined ? s.ux : Math.cos(s.h), fz = s.uz !== undefined ? s.uz : -Math.sin(s.h);
    const x = s.x + fx * rand(-2, 2), z = s.z + fz * rand(-2, 2); if (!freeSpot(x, z) || !freeSpot(x + fx * 1.1, z + fz * 1.1)) return false;
    P.x = x; P.z = z; placeAt(P.members[0], x, z, headingOf(fx, fz)); placeAt(P.members[1], x + fx * 1.1, z + fz * 1.1, headingOf(-fx, -fz)); P.line = 0; P.lt = 0; P.calm = false;
    P.members.forEach(m => { m.poseOver = argue ? (h => POSES.argue(h)) : null; m.panicky = true; });
  }, (P, dt) => {
    const pp = playerPos(), d = Math.hypot(P.x - pp.x, P.z - pp.z); P.lt -= dt;
    if (d < 7 && P.lt <= 0 && !player.car && !P.calm && P.members.every(m => m.state === 'idle')) { P.lt = 3.2; const L = P.L || (P.L = pick(argue ? FIGHT_LINES : PAIR_LINES)); say(argue ? (P.line % 2 ? 'On' : 'Ona') : 'Przechodzień', L[P.line % 2]); P.line++; if (P.line >= 4) { P.line = 0; P.L = null; P.lt = 9; } }
  }, 200);
}
function randomPairNPC() { const k = pick(['man', 'man', 'woman', 'larisa', 'sukienka'].filter(k => HUM[k])); return mkH(k, k === 'man' ? pick(MAN_TINTS) : null); }

// (7) dresiarze pod blokiem, (15) kibice, (19) turysci, (21) kolejka nocna
function dresPool() {
  return poolAdd('dres', () => [0, 1, 2].map(i => { const m = npcFromType('gangsterzy', { heading: 0, state: 'idle', timer: 0, hits: 0 }, ['dres_bialy', 'dres_czarny', 'szef_osiedla'][i]) || (() => { const q = mkH('man', [0x3a3a44, 0xd8d8de, 0x2a3a6a][i]); hat(q, [0x111111, 0xffffff, 0x1a1a1a][i]); return q; })(); m.name = m.name || 'Dresiarz'; m.tough = true; m.dmg = 9; return m; }), P => {
    const b = benchNear(60, 170); if (!b) return false; P.x = b.x; P.z = b.z; P.mood = 0;
    const B = P.members[0].prop || (P.members[0].prop = benchMesh(), scene.add(P.members[0].prop), P.members[0].prop); B.position.set(b.x, surfaceY(b.x, b.z), b.z); B.rotation.y = b.h;
    const r = [Math.cos(b.h), -Math.sin(b.h)], f = fwd(b.h);
    P.members.forEach((m, i) => { if (i < 2) { placeAt(m, b.x + r[0] * (i ? 0.4 : -0.4), b.z + r[1] * (i ? 0.4 : -0.4), b.h); m.poseOver = h => POSES.sit(h); m.state = 'seat'; } else { placeAt(m, b.x + f.x * 1.3, b.z + f.z * 1.3, b.h + Math.PI); m.poseOver = null; } m.panicky = false; m.onHit = () => { groupAggro(P); }; });
  }, (P, dt) => {
    const pp = playerPos(), d = Math.hypot(P.x - pp.x, P.z - pp.z);
    if (d < 9 && !player.car && P.members.every(m => m.state === 'idle' || m.state === 'seat')) { const sp = pick(P.members); say(sp.name || 'Dresiarz', pick(sp.lines && Math.random() < 0.5 ? sp.lines : ['Ej, łysy, masz dwa złote?', 'Ty, co się patrzysz? Masz jakiś problem?', 'Z jakiej dzielnicy jesteś, co?', 'Dawaj fajkę albo spadaj.', 'Ładne buty. Szkoda by było, jakby się pobrudziły.']), 10); P.mood += dt; if (P.mood > 9) { P.mood = 0; if (Math.random() < 0.35) { say('Dresiarz', 'Dobra, panowie, bierzemy go!'); groupAggro(P); } } }
  }, 220);
}
// mafia: boss z gorylami przy czarnej limuzynie pod sklepem
function mafiaPool() {
  return poolAdd('mafia', () => ['boss', 'goryl', 'goryl', 'ksiegowy'].map(id => { const m = npcFromType('mafia', { heading: 0, state: 'idle', timer: 0, hits: 0 }, id) || mkH('man', 0x111114); m.name = m.name || 'Mafia'; m.tough = true; m.dmg = 14; m.panicky = false; return m; }), P => {
    const pp = playerPos(), s = shopFrontNear(pp.x, pp.z, 70, 200); if (!s) return false;
    P.x = s.x; P.z = s.z; P.mood = 0; P.warned = false;
    const dx = s.x - pp.x, dz = s.z - pp.z, h = Math.atan2(dx, dz);
    if (!P.car) { const b = buildPolishCar(CAR_DEFS.passat, 0x0a0a0c); P.car = b.g; P.car.traverse(o => { if (o.isMesh) o.castShadow = true; }); scene.add(P.car); P.members[0].prop = P.car; }
    const f = fwd(h), r = [Math.cos(h), -Math.sin(h)];
    const cx = s.x - f.x * 3.2 + r[0] * 2.2, cz = s.z - f.z * 3.2 + r[1] * 2.2; P.car.position.set(cx, surfaceY(cx, cz), cz); P.car.rotation.y = h + Math.PI / 2; P.car.visible = true;
    P.members.forEach((m, i) => { const a = i / 4 * 6.28; placeAt(m, s.x - f.x * 1.2 + Math.cos(a) * 1.1, s.z - f.z * 1.2 + Math.sin(a) * 1.1, h + Math.PI + (i - 1.5) * 0.4); m.poseOver = i === 3 ? (hh => POSES.phone(hh)) : null; m.state = 'idle'; m.onHit = () => groupAggro(P); });
  }, (P, dt) => {
    const k = P.members[3]; if (k.state === 'idle' && !k.poseOver) k.poseOver = hh => POSES.phone(hh);
    const pp = playerPos(), d = Math.hypot(P.x - pp.x, P.z - pp.z), boss = P.members[0];
    if (d < 8 && !player.car && boss.state === 'idle') {
      if (!P.warned) { P.warned = true; say(boss.name, pick(boss.lines || ['Czego tu szukasz?'])); }
      P.mood += dt; if (P.mood > 6) { P.mood = 0; const g = P.members[1]; say(g.name, pick(g.lines || ['Spadaj.'])); if (Math.random() < 0.15) { say(boss.name, 'Panowie, wytłumaczcie koledze, gdzie jest jego miejsce.'); groupAggro(P); } }
    } else if (d > 20) P.warned = false;
  }, 240);
}
function kibicePool() {
  return poolAdd('kibice', () => [0, 1, 2, 3, 4].map(i => { const m = mkH('man', [0x2a5a2a, 0xe0e0e0, 0x202020, 0x8a1010, 0x2a5a2a][i]); scarf(m, 0x1a7a2a, 0xffffff); m.name = 'Kibic'; m.tough = true; m.dmg = 8; return m; }), P => {
    if (!(tod > 16 || tod < 1) || Math.random() < 0.6) return false;
    const s = walkPoint(70, 160); if (!s) return false; P.x = s.x; P.z = s.z; P.h = s.h; P.walk = 0; P.chT = 0;
    P.members.forEach((m, i) => { const [x, z] = spotNear(s.x, s.z, 3.5); placeAt(m, x, z, s.h); m.poseOver = h => POSES.chant(h); m.onHit = () => groupAggro(P); });
  }, (P, dt) => {
    const pp = playerPos(), d = Math.hypot(P.x - pp.x, P.z - pp.z); P.chT -= dt;
    if (d < 45 && P.chT <= 0) { P.chT = 4; say('Kibice', pick(['Lewia, Lewia, Warszawa!', 'Kto nie skacze, ten nie z nami! Hop, hop!', 'Mistrz Polski jest tylko jeden!', 'Ole, ole, ole, oleee!', 'Sędzia kalosz! Sędzia kalosz!'])); }
    if (d < 5 && !player.car && P.members.every(m => m.state === 'idle') && !P.checked) { P.checked = true; if (Math.random() < 0.4) { say('Kibic', 'Ej, a ty za kim jesteś?! Bierzemy go!'); groupAggro(P); } else say('Kibic', 'Dobra, łysy, spoko z ciebie gość. Idziesz z nami na piwo?'); }
    if (d > 8) P.checked = false;
    // gdy gracz autem w nich wjedzie -> zadyma
    if (player.car && Math.abs(player.car.speed) > 4) for (const m of P.members) if (m.state === 'idle' && dist2(m.root.position, player.car.obj.position) < 2.2) { knockDown(m, 2); groupAggro(P); }
  }, 220);
}
function turysciPool() {
  const PKX = lonlat(52.2318, 21.0060);
  return poolAdd('turysci', () => [0, 1, 2, 3].map(i => { const m = mkH(['man', 'woman', 'man', 'woman'][i] in HUM ? ['man', 'woman', 'man', 'woman'][i] : 'man', [0xe8d0a0, null, 0xc0d8f0, 0xf0c0c0][i]); if (i === 0) { m.cam = addProp(m, 'handR', box3(0.12, 0.08, 0.07, 0x111111, 0.3), 0, -0.08, -0.04); } if (i === 2) hat(m, 0xe8e0c0); m.name = 'Turysta'; m.panicky = true; return m; }), P => {
    const pp = playerPos(); if (Math.hypot(PKX[0] - pp.x, PKX[1] - pp.z) > 260) return false;
    const [x, z] = spotNear(PKX[0], PKX[1] + 75, 40); P.x = x; P.z = z; P.asked = false; P.photoT = 0;
    P.members.forEach((m, i) => { const [qx, qz] = i ? [x + Math.cos(i * 2) * 1.6, z + Math.sin(i * 2) * 1.6] : [x, z]; placeAt(m, qx, qz, headingOf(PKX[0] - qx, PKX[1] - qz)); m.poseOver = i === 0 ? (h => POSES.photo(h)) : null; });
  }, (P, dt) => {
    const pp = playerPos(), d = Math.hypot(P.x - pp.x, P.z - pp.z); P.photoT -= dt;
    if (P.photoT <= 0 && d < 60) { P.photoT = rand(4, 8); flashAt(P.members[0]); }
    if (d < 6 && !player.car) say('Turysta', pick(['Excuse me, can you take a photo of us?', 'Entschuldigung, ein Foto bitte?', 'Wow, Palace of Culture! So big!', 'Perdón, ¿una foto, por favor?']), 12);
  }, 260);
}
function flashAt(m) { const l = new THREE.PointLight(0xffffff, 40, 8); l.position.copy(m.root.position).add(V3c(0, 1.6, 0)); scene.add(l); setTimeout(() => scene.remove(l), 70); }
let ZABKA_NEAR = null;
function queuePool() {
  return poolAdd('kolejka', () => [0, 1, 2, 3, 4].map(() => randomPairNPC()), P => {
    if (!(tod >= 22 || tod < 5)) return false;
    const s = shopFront(sg => /Żabcia|MONOPOL|SPOŻYW|KIOSK/.test(sg[0]), 30, 180); if (!s) return false;
    P.x = s.x; P.z = s.z; P.s = s; P.cut = rand(8, 20); P.done = false;
    P.members.forEach((m, i) => { const x = s.x + s.ux * (0.9 * i) + s.nx * 0.4, z = s.z + s.uz * (0.9 * i) + s.nz * 0.4; placeAt(m, x, z, headingOf(-s.ux, -s.uz)); m.panicky = true; m.poseOver = null; });
  }, (P, dt) => {
    const pp = playerPos(), d = Math.hypot(P.x - pp.x, P.z - pp.z);
    if (d < 25) { P.cut -= dt; if (P.cut <= 0) { P.cut = rand(25, 50); const L = P.members[4], F = P.members[0], s = P.s; placeAt(L, s.x - s.ux * 0.8 + s.nx * 0.4, s.z - s.uz * 0.8 + s.nz * 0.4, headingOf(-s.ux, -s.uz)); P.members.unshift(P.members.pop()); say('Kolejka', pick(['Ej, ty! Kolejka jest!', 'Pan tu nie stał!', 'Proszę pana, ja tu od dziesięciu minut stoję!']), 3); F.poseOver = h => POSES.argue(h); setTimeout(() => F.poseOver = null, 3000); } }
    if (d < 12) say('Kolejka', pick(['Hot-dog z podwójnym serem i do tego Tymbark.', 'Pani, a jest jeszcze ta zapiekanka?', 'Dwa piwa i chipsy paprykowe poproszę.']), 16);
  }, 200);
}

// (13) uliczny muzyk na Nowym Swiecie (gra muzyke z radia, ludzie wrzucaja monety)
let BUSKER = null;
function buskerPool() {
  const NS = lonlat(52.2333, 21.0187);
  return poolAdd('muzyk', () => { const mu = mkH('man', 0xb0a080); mu.name = 'Grajek'; const gui = new THREE.Group(); const body = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 0.09, 16), new THREE.MeshStandardMaterial({ color: 0x8a4a1a, roughness: 0.4 })); body.rotation.x = Math.PI / 2; gui.add(body); const neck = box3(0.05, 0.03, 0.55, 0x3a2410); neck.position.set(0.0, 0.0, -0.0); neck.rotation.y = 0; neck.position.x = 0.32; neck.rotation.z = 0; neck.geometry = new THREE.BoxGeometry(0.55, 0.03, 0.05); gui.add(neck); gui.rotation.set(0, 0, 0.35); addProp(mu, 'chest', gui, -0.05, -0.18, -0.2); const crowd = [0, 1, 2, 3].map(() => randomPairNPC()); const caseM = box3(0.8, 0.1, 0.32, 0x1a1a1a); mu.prop = caseM; scene.add(caseM); return [mu, ...crowd]; }, P => {
    const pp = playerPos(); if (Math.hypot(NS[0] - pp.x, NS[1] - pp.z) > 250) return false;
    const n = nearestNode(PED, NS[0], NS[1], 120); if (n < 0) return false; const [x, z] = spotNear(NX[n], NZ[n], 3);
    P.x = x; P.z = z; const mu = P.members[0], h = rand(0, 6.28), f = fwd(h); placeAt(mu, x, z, h); mu.poseOver = hh => POSES.guitar(hh); mu.onHit = () => { stopBusker(); };
    mu.prop.position.set(x + f.x * 0.8, surfaceY(x, z) + 0.05, z + f.z * 0.8); mu.prop.rotation.y = h;
    P.members.slice(1).forEach((m, i) => { const a = h - 0.9 + i * 0.6, qx = x - Math.sin(a) * 3.2, qz = z - Math.cos(a) * 3.2; placeAt(m, qx, qz, headingOf(x - qx, z - qz)); m.panicky = true; });
    BUSKER = P;
  }, (P, dt) => {
    const pp = playerPos(), d = Math.hypot(P.x - pp.x, P.z - pp.z), mu = P.members[0];
    if (!P.audio) { P.audio = new Audio(); P.audio.loop = true; P.audio.src = 'radio/blokowisko-lofi-jam.mp3'; }
    const want = mu.state === 'idle' && !inside ? clamp(1 - d / 38, 0, 1) ** 2 * 0.7 : 0;
    P.audio.volume = want; if (want > 0.01 && P.audio.paused) P.audio.play().catch(() => { }); else if (want <= 0.01 && !P.audio.paused) P.audio.pause();
    if (d < 6 && !player.car) say('Grajek', pick(['Wrzuć coś do futerału, szefie, na struny!', 'Zagram coś specjalnie dla ciebie!', 'Kiedyś grałem w Opolu, wiesz?']), 15);
  }, 260);
}
function stopBusker() { if (BUSKER && BUSKER.audio) BUSKER.audio.pause(); }

// (11) zebrak pod Zabcia
let STASH = null;
function beggarPool() {
  return poolAdd('zebrak', () => { const m = mkH('man', 0x8a8070, { grey: true }); m.name = 'Pan Zbyszek'; const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.3), new THREE.MeshStandardMaterial({ map: textCanvas(128, 96, (g, w, h) => { g.fillStyle = '#b89060'; g.fillRect(0, 0, w, h); g.fillStyle = '#222'; g.font = 'bold 18px Arial'; g.textAlign = 'center'; g.fillText('NA BUŁKĘ', w / 2, 40); g.fillText('BÓG ZAPŁAĆ', w / 2, 70); }), side: THREE.DoubleSide })); m.prop = sign; scene.add(sign); return [m]; }, P => {
    const s = shopFront(sg => /Żabcia/.test(sg[0]), 25, 170) || shopFront(sg => sg[3] === 'food', 25, 170); if (!s) return false;
    const x = s.x + s.ux * 2.2, z = s.z + s.uz * 2.2; if (!freeSpot(x, z)) return false; P.x = x; P.z = z;
    const m = P.members[0]; placeAt(m, x, z, headingOf(s.nx, s.nz)); m.poseOver = h => POSES.ground(h); const f = fwd(m.heading);
    m.prop.position.set(x + f.x * 0.55, surfaceY(x, z) + 0.15, z + f.z * 0.55); m.prop.rotation.set(-0.5, m.heading, 0);
  }, (P, dt) => { const pp = playerPos(); if (Math.hypot(P.x - pp.x, P.z - pp.z) < 5 && !player.car) say('Pan Zbyszek', 'Szefie, poratujesz dwa złote? Na bułkę...', 20); }, 200);
}
function beggarGive() {
  if (money < 2) { say('Pan Zbyszek', 'Nie masz? No trudno, każdy ma ciężko.'); return closeTalk(); }
  addMoney(-2); SFX.coin(); closeTalk();
  const s = walkPoint(300, 800) || walkPoint(150, 600); if (!s) { say('Pan Zbyszek', 'Bóg zapłać!'); return; }
  const near = PLACES.map(pl => { const [x, z] = lonlat(pl[1], pl[2]); return [pl[0], Math.hypot(x - s.x, z - s.z)]; }).sort((a, b) => a[1] - b[1])[0];
  STASH = { x: s.x, z: s.z, v: randi(10, 30) * 100, mesh: STASH && STASH.mesh };
  if (!STASH.mesh) { STASH.mesh = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.4, 0.4), new THREE.MeshStandardMaterial({ color: 0x9a40d0, emissive: 0x5a10a0, emissiveIntensity: 1.5 })); scene.add(STASH.mesh); }
  STASH.mesh.visible = true; STASH.mesh.position.set(s.x, surfaceY(s.x, s.z) + 0.6, s.z);
  say('Pan Zbyszek', `Bóg zapłać! Słuchaj, powiem ci coś. Koło ${near[0]} jeden gość schował torbę z kasą. Fioletowy znak na mapie.`, 0);
}

// (16) rowerzysci na drogach rowerowych z mapy
let BIKE_LINES = null;
function bikeLines() {
  if (BIKE_LINES) return BIKE_LINES; BIKE_LINES = [];
  for (const [cls, , , , idx] of MAP.w) { if (cls !== 7 || idx.length < 2) continue; const pts = idx.map(i => [NX[i], NZ[i]]); let L = 0; const cum = [0]; for (let i = 1; i < pts.length; i++) { L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); cum.push(L); } if (L > 60) BIKE_LINES.push({ pts, cum, L }); }
  return BIKE_LINES;
}
function bikeMesh(col = 0x1a5ad8) {
  const g = new THREE.Group(), fm = new THREE.MeshStandardMaterial({ color: col, roughness: 0.4, metalness: 0.5 }), tm = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.9 });
  const wheels = [];
  for (const z of [-0.52, 0.52]) { const w = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.03, 6, 20), tm); w.rotation.y = Math.PI / 2; w.position.set(0, 0.34, z); g.add(w); wheels.push(w); const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.62, 4), fm); sp.rotation.x = Math.PI / 2; sp.position.copy(w.position); g.add(sp); }
  const bar = (x1, y1, z1, x2, y2, z2) => { const a = V3c(x1, y1, z1), b = V3c(x2, y2, z2), m = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, a.distanceTo(b), 6), fm); m.position.copy(a).add(b).multiplyScalar(0.5); m.lookAt(b); m.rotateX(Math.PI / 2); g.add(m); };
  bar(0, 0.34, 0.52, 0, 0.55, 0.05); bar(0, 0.55, 0.05, 0, 0.85, 0.1); bar(0, 0.55, 0.05, 0, 0.9, -0.42); bar(0, 0.85, 0.1, 0, 0.9, -0.42); bar(0, 0.9, -0.42, 0, 0.34, -0.52); bar(0, 0.34, 0.52, 0, 0.85, 0.1);
  const seat = box3(0.12, 0.05, 0.24, 0x111111); seat.position.set(0, 0.9, 0.12); g.add(seat);
  const hb = box3(0.55, 0.03, 0.03, 0x222222); hb.position.set(0, 1.0, -0.44); g.add(hb);
  g.traverse(o => { if (o.isMesh) o.castShadow = true; }); return { g, wheels };
}
function cyclistPool() {
  return poolAdd('rower', () => { const m = randomPairNPC(); const b = bikeMesh(pick([0x1a5ad8, 0xd82a2a, 0x2a2a2a, 0xe8e8e8, 0x2ab04a])); m.prop = b.g; m.bike = b; scene.add(b.g); return [m]; }, P => {
    const pp = playerPos(), L = bikeLines().filter(l => l.pts.some(q => { const d = Math.hypot(q[0] - pp.x, q[1] - pp.z); return d > 40 && d < 160; })); if (!L.length) return false;
    const l = pick(L), m = P.members[0]; P.l = l; P.s = rand(5, l.L - 5); P.dir = Math.random() < 0.5 ? 1 : -1; P.v = rand(4, 6.5); P.ph = 0; P.bellT = 0; m.poseOver = h => ride(h, P.ph); m.panicky = false;
    m.onHit = () => { m.prop.rotation.z = 1.4; P.v = 0; };
  }, (P, dt) => {
    const m = P.members[0], l = P.l; if (!l || m.state !== 'idle') return; const pp = playerPos();
    P.s += P.dir * P.v * dt; if (P.s > l.L - 2 || P.s < 2) P.dir = -P.dir;
    const at = s => { s = clamp(s, 0, l.L); let i = 1; while (i < l.cum.length - 1 && l.cum[i] < s) i++; const a = l.pts[i - 1], b = l.pts[i], f = (s - l.cum[i - 1]) / ((l.cum[i] - l.cum[i - 1]) || 1); return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; };
    const [x, z] = at(P.s), [x2, z2] = at(P.s + P.dir * 1.5), h = headingOf(x2 - x, z2 - z);
    // ktos stoi na drodze -> dzwonek i zwolnienie
    const ahead = !player.car && Math.hypot(pp.x - x2, pp.z - z2) < 4; P.bellT -= dt;
    if (ahead) { P.v = Math.max(0.6, P.v - 8 * dt); if (P.bellT <= 0) { P.bellT = 3; SFX.bell(vAt(x, z, 30)); say('Rowerzysta', pick(['Dzyń dzyń! Z drogi, to ścieżka rowerowa!', 'Panie, tu się jeździ, a nie stoi!', 'Uwaga, jadę!']), 4); } } else P.v = Math.min(6, P.v + 2 * dt);
    P.ph += P.v * dt * 2.2; P.x = x; P.z = z; const y = surfaceY(x, z);
    m.prop.position.set(x, y, z); m.prop.rotation.set(0, h, 0); m.bike.wheels.forEach(w => w.rotation.x -= P.v * dt / 0.33);
    const f = fwd(h); m.root.position.set(x - f.x * 0.12, y + 0.06, z - f.z * 0.12); m.heading = h; m.root.rotation.y = h; m.mixer.update(dt);
  }, 200);
}

// (18) ulotkarz z rabatami do prawdziwych sklepow
let DISCOUNT = null;
function flyerPool() {
  return poolAdd('ulotki', () => { const m = mkH('man', 0xff8a30); hat(m, 0xff6a00); m.name = 'Ulotkarz'; addProp(m, 'handR', box3(0.15, 0.02, 0.21, 0xffffff), 0, -0.1, -0.05); m.panicky = true; return [m]; }, P => {
    const s = shopFront(null, 30, 150); if (!s) return false; const x = s.x + s.nx * 1.2, z = s.z + s.nz * 1.2; if (!freeSpot(x, z)) return false; P.x = x; P.z = z; placeAt(P.members[0], x, z, headingOf(s.ux, s.uz));
    P.members[0].poseOver = h => Object.assign(idlePose(h.t, h.seed), { armR: [0.9 + 0.2 * Math.sin(h.t * 3), 0, 0.1], elR: [0.4, 0, 0] });
  }, (P, dt) => { const pp = playerPos(); if (Math.hypot(P.x - pp.x, P.z - pp.z) < 6 && !player.car) say('Ulotkarz', pick(['Promocja! Weź pan ulotkę!', 'Rabaty, rabaty! Tylko dziś!', 'Ulotka, proszę bardzo, nic nie kosztuje!']), 12); }, 190);
}
function takeFlyer() {
  closeTalk(); const food = SHOPS ? SHOPS.signs.filter(s => s[3] === 'food' && !/^[A-ZĄĆĘŁŃÓŚŹŻ ]+$/.test(s[0])) : []; const sg = food.length ? pick(food) : ['Biedrąnka', '#d8141e', '#ffd400', 'food'];
  const what = pick(['na piwo', 'na chipsy', 'na wszystko', 'na hot-dogi', 'na napoje', 'na kawę']), pct = pick([20, 30, 40, 50]);
  DISCOUNT = { name: sg[0], pct, until: simT + 600 };
  const el = $('flyer'); el.innerHTML = `<div style="background:${sg[1]};color:${sg[2]};font:bold 38px Anton,Impact,sans-serif;padding:10px">${sg[0]}</div><div style="font:bold 64px Anton,Impact,sans-serif;color:#d01818">-${pct}%</div><div style="font-size:22px;font-weight:bold">${what.toUpperCase()}</div><div style="font-size:13px;margin-top:8px">Ważne 10 minut. Pokaż przy kasie.<br>Promocja nie łączy się z rozumem.</div>`;
  el.style.display = 'block'; setTimeout(() => el.style.display = 'none', 4500);
  say('Łysy', `${sg[0]}, minus ${pct} procent. No, to się opłaca.`);
}

// (22) policja piesza + (5) zawody wsrod przechodniow
function copStep(cop, dt) {
  const p = cop.root.position, pp = player.obj.position, d = dist2(p, pp);
  if (stars >= 1 && !player.car && !inside && d < 18) {
    if (stars >= 2) { cop.state = 'fight'; cop.timer = 10; cop.dmg = 5; say('Policjant', pick(['Stój! Policja!', 'Na ziemię, natychmiast!', 'Ręce do góry!']), 4); return true; }
    if (d > 1.7) { cop.poseOver = null; moveTo(cop, pp.x, pp.z, 3.5, dt); cop.mixer.update(dt); }
    else if (!talk) { faceTo(cop, pp.x, pp.z, dt); cop.state = 'wait'; cop.timer = 15; copTalk(cop); }
    return true;
  }
  if (stars >= 2 && !player.car && d < 1.6) { cop.bust = (cop.bust || 0) + dt; if (cop.bust > 2) { cop.bust = 0; busted(); } } else cop.bust = 0;
  return false;
}
function copTalk(cop) {
  chat('Policjant', pick(['Dzień dobry, sierżant Kowalski. Dokumenty do kontroli poproszę.', 'Dobry wieczór. Proszę o dowód osobisty.', 'Kontrola. Co pan tu robi o tej porze?']), [
    ['Pokaż dokumenty', () => { if (Math.random() < 0.6) { stars = 0; addMoney(-Math.min(money, 200)); chat('Policjant', 'Mandat 200 zł za zakłócanie porządku. Proszę uważać następnym razem.', [bye('Dobra, dobra')], cop.root); } else chat('Policjant', 'Coś mi tu nie pasuje... Pan pojedzie z nami.', [['Uciekaj!', () => { closeTalk(); addStars(1); cop.state = 'fight'; cop.timer = 10; }], ['Dobra, jadę', () => { closeTalk(); busted(); }]], cop.root); }],
    ['Uciekaj', () => { closeTalk(); addStars(1); cop.state = 'walk'; say('Policjant', 'Stój! Stój, bo strzelam!'); }],
    ['Daj łapówkę (300 zł)', () => { if (money < 300) { chat('Policjant', 'A gdzie te pieniądze? Żarty pan sobie robi?', [bye('Sorki')], cop.root); return; } addMoney(-300); if (Math.random() < 0.7) { stars = 0; chat('Policjant', 'Nic nie widziałem. Miłego dnia.', [bye('Dzięki, szefie')], cop.root); } else { closeTalk(); addStars(2); say('Policjant', 'Próba przekupstwa funkcjonariusza?! Jest pan zatrzymany!'); } }],
  ], cop.root);
}
function dressPed(pd) {
  if (pd.fromType) { if (pd.typ === 'kurier') pd.prof = 'courier'; else if (pd.typ === 'budowlaniec') pd.prof = 'builder'; else if (pd.typ === 'ochroniarz') pd.prof = 'guard'; return; }
  const r = Math.random();
  if (r < 0.1) { pd.prof = 'courier'; addProp(pd, 'chest', box3(0.42, 0.3, 0.32, 0xc89a5a), 0, -0.1, -0.38); }
  else if (r < 0.18) { pd.prof = 'builder'; helmet(pd); }
  else if (r < 0.22) { pd.prof = 'guard'; hat(pd, 0x111111); }
}
function makeCop() {
  const pd = npcFromType('policja', { heading: 0, state: 'idle', timer: 0, hits: 0 }) || (() => { const p = mkH('man', 0x34406a); hat(p, 0x1a2244); p.name = 'Policjant'; return p; })(); pd.isCop = true; Object.assign(pd, { ag: {} }); scene.add(pd.root); placePed(pd, 40, 150); peds.push(pd); return pd;
}

// (3) zadania od przechodniow
let TASK = null, taskT = 50;
const TASK_SPR = labelSprite('!', '#f5c400', '#000'); TASK_SPR.scale.set(1.2, 1.2, 1); TASK_SPR.visible = false; scene.add(TASK_SPR);
function offerTask(pd) {
  const kind = pick(['ride', 'shop', 'phone']);
  const t = { kind, giver: pd };
  const txt = { ride: 'Przepraszam! Podwiezie mnie pan? Zapłacę, autobus mi uciekł.', shop: 'Synku, kupisz mi coś w spożywczym? Nogi mnie bolą, a do sklepu daleko. Dam ci za fatygę.', phone: 'Pomocy! Jakiś typ ukradł mi telefon! Pobiegł tam! Dam nagrodę!' }[kind];
  chat('Przechodzień', txt, [['Dobra, pomogę', () => { closeTalk(); startTask(t); }], ['Nie mam czasu', () => { closeTalk(); pd.task = false; pd.state = 'walk'; TASK_SPR.visible = false; }]], pd.root);
}
function startTask(t) {
  TASK = t; t.time = 150; const pd = t.giver; pd.task = true; TASK_SPR.visible = false;
  if (t.kind === 'ride') { const pl = pick(PLACES), [x, z] = lonlat(pl[1], pl[2]); t.dest = pl[0]; t.tx = x; t.tz = z; t.stage = 'pick'; showMsg('Podwieź do: ' + pl[0], 2.5, '#fff'); }
  if (t.kind === 'shop') { t.stage = 'buy'; t.bought = 0; showMsg('Kup coś w sklepie spożywczym', 2.5, '#fff'); }
  if (t.kind === 'phone') { const th = mkH('man', 0x2a2a2a); hat(th, 0x111111); addXN(th, 'thief'); const p = pd.root.position; const [x, z] = spotNear(p.x + 12, p.z + 12, 8); placeAt(th, x, z); th.state = 'run'; t.thief = th; th.onHit = () => { t.got = true; knockDown(th, 3); showMsg('Telefon odzyskany!', 2, '#7ee07e'); return false; }; t.stage = 'chase'; showMsg('Dogoń złodzieja!', 2, '#ff6b5a'); }
}
function endTask(ok, reward = 0) {
  const t = TASK; if (!t) return; TASK = null; if (t.thief) delXN(t.thief); const pd = t.giver; pd.task = false; if (pd.state === 'wait') pd.state = 'walk'; pd.root.visible = true;
  if (ok) { addMoney(reward); SFX.win(); showMsg(`Pomogłeś! +${reward} zł`, 2.5, '#7ee07e'); } else if (ok === false) { SFX.lose(); showMsg('Zadanie nieudane', 2, '#ff6b5a'); }
}
function updateTasks(dt) {
  if (INTRO) return;
  if (!TASK) {
    taskT -= dt; if (taskT > 0 || player.car || MIS) return; taskT = rand(70, 130);
    const pp = playerPos(), c = peds.filter(pd => pd.state === 'walk' && pd.root.visible && !pd.isCop && !pd.prof && dist2(pd.root.position, pp) > 10 && dist2(pd.root.position, pp) < 35);
    if (!c.length) return; const pd = pick(c); pd.state = 'wait'; pd.timer = 60; pd.task = 'offer'; TASK_SPR.visible = true; TASK_SPR.userData.pd = pd;
    say('Przechodzień', 'Przepraszam! Może mi pan pomóc?'); return;
  }
  const t = TASK, pd = t.giver, pp = playerPos(); t.time -= dt; if (t.time <= 0) return endTask(false);
  $('mission').textContent = { ride: t.stage === 'pick' ? 'Podjedź autem po przechodnia (!)' : 'Zawieź pasażera: ' + t.dest, shop: t.stage === 'buy' ? 'Kup coś w sklepie spożywczym' : 'Zanieś zakupy (!)', phone: t.stage === 'chase' ? 'Dogoń złodzieja telefonu (czerwony)' : 'Oddaj telefon (!)' }[t.kind] + `  ${fmtTime(t.time)}`;
  if (t.kind === 'ride') {
    if (t.stage === 'pick' && player.car && dist2(pd.root.position, pp) < 7 && Math.abs(player.car.speed) < 2) { t.stage = 'drive'; pd.root.visible = false; pd.state = 'wait'; say('Pasażer', `Dzięki! Na ${t.dest}, tylko ostrożnie!`); }
    if (t.stage === 'drive') { pd.root.position.copy(pp); if (player.car && Math.hypot(t.tx - pp.x, t.tz - pp.z) < 30 && Math.abs(player.car.speed) < 3) { say('Pasażer', pick(TAXI_OK)); endTask(true, randi(3, 6) * 100); } if (!player.car) { pd.root.visible = true; pd.root.position.copy(player.obj.position).add(V3c(1, 0, 1)); endTask(false); } }
  }
  if (t.kind === 'shop' && t.stage === 'buy' && t.bought) { t.stage = 'back'; showMsg('Wróć do starszej pani (!)', 2, '#fff'); }
  if (t.kind === 'shop' && t.stage === 'back' && !inside && dist2(pd.root.position, pp) < 2.5) { say('Przechodzień', 'Dziękuję, złote dziecko! Masz tu na lody.'); endTask(true, 150 + Math.ceil(t.bought * 2)); }
  if (t.kind === 'phone') {
    const th = t.thief;
    if (t.stage === 'chase') { if (th.state === 'down') { th.timer -= dt; if (th.timer <= 0) { standUp(th); th.state = 'gone'; th.root.visible = false; } } else if (!t.got) { const p = th.root.position, dx = p.x - pp.x, dz = p.z - pp.z, d = Math.hypot(dx, dz) || 1; moveTo(th, p.x + dx / d * 4, p.z + dz / d * 4, d < 12 ? 6.4 : 4, dt); th.mixer.update(dt); if (d < 1.2 && !player.car) { th.onHit(th); } if (d > 120) endTask(false); } if (t.got) t.stage = 'back'; }
    if (t.stage === 'back' && dist2(pd.root.position, pp) < 2.5 && !player.car) { say('Przechodzień', 'Mój telefon! Dziękuję, dziękuję! Masz, należy się.'); endTask(true, 400); }
  }
}

// (14) kieszonkowiec w tlumie
let PICK = null, pickT = 140;
function updatePickpocket(dt) {
  if (INTRO || inside) return; const pp = playerPos();
  if (!PICK) {
    pickT -= dt; if (pickT > 0 || player.car || money < 50) return; pickT = rand(150, 260);
    if (peds.filter(p => p.root.visible && dist2(p.root.position, pp) < 30).length < 2) return;
    const th = mkH('man', 0x404a40); hat(th, 0x2a2a2a); addXN(th, 'kieszonkowiec'); const b = fwd(player.heading).negate(); const [x, z] = spotNear(pp.x + b.x * 10, pp.z + b.z * 10, 3); placeAt(th, x, z);
    PICK = { th, stage: 'come', t: 45, stolen: 0 }; th.onHit = () => { caughtPick(); return false; }; return;
  }
  const P = PICK, th = P.th, p = th.root.position; P.t -= dt;
  if (P.stage === 'come') { const d = moveTo(th, pp.x, pp.z, 3.6, dt); th.mixer.update(dt); if (d < 0.9 && !player.car) { P.stolen = Math.min(money, randi(5, 30) * 10); addMoney(-P.stolen); SFX.punch(0.3); showMsg(`Okradli cię! -${P.stolen} zł`, 2.5, '#ff5544'); say('Łysy', 'Ej! Mój portfel! Stój, gnoju!'); P.stage = 'run'; P.t = 40; } if (P.t < 30) { delXN(th); PICK = null; } }
  else if (P.stage === 'run') { const dx = p.x - pp.x, dz = p.z - pp.z, d = Math.hypot(dx, dz) || 1; moveTo(th, p.x + dx / d * 4, p.z + dz / d * 4, 6.2, dt); th.mixer.update(dt); if (d < 1.1 && !player.car) caughtPick(); if (P.t <= 0 || d > 110) { showMsg('Kieszonkowiec uciekł', 2, '#ff6b5a'); delXN(th); PICK = null; } }
  else if (P.stage === 'down') { th.timer -= dt; if (th.timer <= 0) { delXN(th); PICK = null; } }
}
function caughtPick() { const P = PICK; if (!P || P.stage === 'down') return; knockDown(P.th, 4); if (P.stage === 'run') { addMoney(P.stolen + 50); showMsg(`Odzyskane! +${P.stolen + 50} zł`, 2, '#7ee07e'); say('Kieszonkowiec', 'Dobra, dobra, masz! Nie bij!'); } P.stage = 'down'; }

// (4) kierowcy: trabia w korku, klocą sie po stluczce
let hornT = 0, crashT = 0, ANGRY = null;
function updateDrivers(dt) {
  hornT -= dt; crashT -= dt; if (INTRO || inside) return;
  const pc = player.car;
  if (pc && Math.abs(pc.speed) < 0.8 && hornT <= 0) {
    for (const c of cars) { if (c.kind !== 'traffic' || c === pc) continue; const f = fwd(c.heading), dx = pc.obj.position.x - c.obj.position.x, dz = pc.obj.position.z - c.obj.position.z, a = dx * f.x + dz * f.z, s = Math.abs(dx * f.z - dz * f.x); if (a > 2 && a < 10 && s < 2.2 && Math.abs(c.speed) < 1) { c.waitT = (c.waitT || 0) + dt * 6; if (c.waitT > 4) { c.waitT = 0; hornT = 5; SFX.horn(vAt(c.obj.position.x, c.obj.position.z, 40)); say('Kierowca', pick(['Ruszaj się, baranie!', 'Zielone było! Jedziesz czy nie?!', 'Ej, kolego, nie śpij!', 'No ja nie mogę, niedzielny kierowca!']), 6); } } }
  }
  if (pc && Math.abs(pc.speed) > 6 && crashT <= 0) {
    for (const c of cars) { if (c.kind !== 'traffic' || !c.driver) continue; const hit = carCircles(c).some(([x, z]) => carCircles(pc).some(([x2, z2]) => Math.hypot(x - x2, z - z2) < 2.1)); if (hit) { crashT = 10; SFX.punch(1.2); c.stun = 8; angryDriver(c); break; } }
  }
  if (ANGRY) {
    const A = ANGRY, n = A.n; A.t -= dt; n.mixer.update(dt);
    if (n.state === 'fight') fightStep(n, dt); else if (n.state === 'down') { n.timer -= dt; if (n.timer <= 0) { standUp(n); n.state = 'idle'; A.t = Math.min(A.t, 3); } }
    else if (dist2(n.root.position, playerPos()) < 30) faceTo(n, playerPos().x, playerPos().z, dt);
    if (A.t <= 0 || dist2(n.root.position, playerPos()) > 120) { delXN(n); if (A.car && cars.includes(A.car)) A.car.driver = true; ANGRY = null; }
  }
}
function angryDriver(c) {
  if (ANGRY) return; const n = mkH('man', pick(MAN_TINTS)); n.name = 'Kierowca'; n.tough = Math.random() < 0.4; addXN(n, 'kierowca');
  const l = [-Math.cos(c.heading), Math.sin(c.heading)]; placeAt(n, c.obj.position.x + l[0] * 2, c.obj.position.z + l[1] * 2, c.heading); n.poseOver = h => POSES.argue(h);
  ANGRY = { n, car: c, t: 14 }; c.driver = false;
  say('Kierowca', pick(['Ty idioto! Zobacz, co zrobiłeś z moim autem!', 'Gdzie masz oczy?! Dawaj OC!', 'No pięknie! Auto dwa tygodnie z salonu!', 'Wysiadaj, łysy, pogadamy!']));
  n.onHit = () => { n.poseOver = null; };
}

// (10) wazne postacie z rozmowa z wyborem: Mirek, Bonita, dziadek spod Zabci
const VIP = {};
function makeVIPs() {
  const defs = [
    ['mirek', 'Mirek', () => { const m = mkH('man', 0x8a9ab0); hat(m, 0x1a1a1a); return m; }, () => { const n = nearestNode(PED, SPAWN.x + 14, SPAWN.z - 10, 80); return n >= 0 ? [NX[n] + 1, NZ[n]] : [SPAWN.x + 4, SPAWN.z]; }, 'M', '#2a8ad8'],
    ['bonita', 'Bonita', () => mkH(HUM.bonita ? 'bonita' : 'woman', null, { noLook: true }), () => { const [x, z] = lonlat(52.2389, 20.9968); return spotNear(x, z, 30); }, 'B', '#e8358a'],
    ['dziadek', 'Dziadek Henio', () => { const m = mkH('man', 0x9a8a70, { grey: true }); hat(m, 0x5a4a3a); return m; }, () => { const [x, z] = lonlat(52.2290, 21.0145); return spotNear(x, z, 30); }, 'D', '#a0a0a0'],
  ];
  for (const [id, name, mk, where, letter, col] of defs) {
    const n = mk(); n.name = name; addXN(n, 'vip'); const [x, z] = where(); placeAt(n, x, z, rand(0, 6.28)); n.home = [x, z]; n.letter = letter; n.col = col; n.panicky = false;
    if (id === 'dziadek') n.poseOver = h => Object.assign(idlePose(h.t, h.seed), { spine: [0.2, 0, 0], head: [0.15, 0, 0] });
    n.onHit = () => { say(name, { mirek: 'Ała! Łysy, odbiło ci?! To ja, Mirek!', bonita: 'Reggie!! Powiem mamie!', dziadek: 'Ty gówniarzu! Za moich czasów...' }[id]); return false; };
    const s = labelSprite(name.toUpperCase(), col, '#fff'); s.scale.set(3, 0.75, 1); s.position.y = 2.3; n.root.add(s); VIP[id] = n;
  }
}
function updateVIPs(dt) {
  const pp = playerPos();
  for (const n of Object.values(VIP)) { n.root.visible = !INTRO; const d = dist2(n.root.position, pp); if (d < 80) { if (d < 6 && !talk) faceTo(n, pp.x, pp.z, dt); n.mixer.update(dt); } }
}
function vipTalk(id) {
  const n = VIP[id], st = STATE.story;
  if (id === 'mirek') chat('Mirek', st === 0 ? 'Łysy! Żyjesz! Po tej akcji na przejeździe całe miasto o tobie gada. Mam robotę, jakbyś chciał.' : pick(['No co tam, Łysy? Kręcimy coś?', 'Siemano, stary. Policja dalej cię szuka, uważaj.', 'Słyszałem, że Pan Zdzisiu ma nowe fury na placu.']), [
    ['Gadaj, jaka robota (misja fabularna)', () => { closeTalk(); storyStart('mirek'); }],
    ['Załatw mi gnata (1500 zł)', () => { if (STATE.pistol) { chat('Mirek', 'Przecież już masz, łysa pało. Q, żeby wyciągnąć.', [bye('A, no tak')], n.root); return; } if (money < 1500) { chat('Mirek', 'Za darmo to w mordę można dostać. Wróć z kasą.', [bye()], n.root); return; } addMoney(-1500); STATE.pistol = true; saveState(); chat('Mirek', 'Masz. Tylko nie strzelaj do gołębi. Klawisz Q chowa i wyciąga, E strzela.', [bye('Dzięki, ziom')], n.root); }],
    ['Co słychać na mieście?', () => chat('Mirek', pick(['Na Starówce turyści, na Pradze dresy, a w centrum korki. Jak zawsze.', 'W nocy pod Żabcią kolejki po hot-dogi. Złota żyła, mówię ci.', 'Na Wisłostradzie nocą ścigają się chłopaki. Jest kasa do wygrania.']), [bye()], n.root)],
    bye(),
  ], n.root);
  if (id === 'bonita') chat('Bonita', 'Reggie! Mama się martwi. Znowu cię widzieli w telewizji. Obiecaj, że nie robisz nic głupiego.', [
    ['Obiecuję, siostra', () => chat('Bonita', 'Akurat ci wierzę. Wpadnij w niedzielę na obiad, tata zrobi schabowe.', [bye('Wpadnę')], n.root)],
    ['Daj jej 500 zł na zakupy', () => { if (money < 500) { chat('Bonita', 'Nie masz nawet na siebie, a chcesz mi dawać? Daj spokój.', [bye()], n.root); return; } addMoney(-500); chat('Bonita', 'Reggie... dzięki. Ale skąd ty masz tyle kasy?', [bye('Lepiej nie pytaj')], n.root); }],
    ['Masz dla mnie jakąś sprawę? (misja)', () => { closeTalk(); storyStart('bonita'); }],
    bye('Muszę lecieć'),
  ], n.root);
  if (id === 'dziadek') chat('Dziadek Henio', 'O, młody! Siadaj, posłuchaj starego. Ja tu pod tą Żabcią stoję od czasów, jak to był jeszcze Społem.', [
    ['Opowiedz coś o Warszawie', () => chat('Dziadek Henio', pick(['Jak budowali Pałac Kultury, to cała Warszawa chodziła patrzeć. Ruscy budowali, a my potem płaciliśmy.', 'Na Starówce wszystko odbudowali po wojnie z obrazów Canaletta. Cegła po cegle!', 'Kiedyś tu jeździły Syrenki i Warszawy, a teraz same te elektryki. Cichutkie jak myszy.']), [bye('Dzięki, dziadku')], n.root)],
    ['Kup mu piwo (6 zł)', () => { if (money < 6) return chat('Dziadek Henio', 'Nawet na piwo nie masz? Młodzież...', [bye()], n.root); addMoney(-6); chat('Dziadek Henio', 'Złoty z ciebie chłopak! Słuchaj: w nocy nie łaź po Pradze sam, a jak policja zatrzyma, nie dawaj łapówki. Czasem się nie opłaca.', [bye()], n.root); }],
    ['Masz jakąś robotę? (misja)', () => { closeTalk(); storyStart('dziadek'); }],
    bye('Do widzenia'),
  ], n.root);
}

// ================= SWIAT: Stare Miasto, PKiN, Wisla, metro, pogoda, pory roku, budowy =================
// (A1) Stare Miasto - obszar (srodek Rynku i Zamku) do kolorowania kamienic
const STARE = { rynek: [52.24965, 21.01223], zamek: [52.2481, 21.0152], barbakan: [52.2505, 21.0097], kolumna: [52.24728, 21.01363], nowe: [52.2525, 21.0085] };
let STXZ = null;
function stareXZ() { if (!STXZ) { STXZ = {}; for (const k in STARE) STXZ[k] = lonlat(...STARE[k]); } return STXZ; }
const STARE_COLS = [0xe8b04a, 0xd86a4a, 0xe8d27a, 0x9ac0a0, 0xd89aa0, 0xe8946a, 0xb8c8d8, 0xf0dca0, 0xc85a3a, 0xa8c890, 0xe8c0a0, 0xd0a060];
function stareKind(x, z) {
  const S = stareXZ(), d = (p) => Math.hypot(x - p[0], z - p[1]);
  if (d(S.zamek) < 55) return 2;
  if (d(S.barbakan) < 22) return 3;
  if (d(S.rynek) < 190 || d(S.nowe) < 120) return 1;
  return 0;
}
// kolumna Zygmunta, Syrenka, Barbakan, wieza zegarowa Zamku, bruk, latarnie, ogrodki
function bronzeMat() { return new THREE.MeshStandardMaterial({ color: 0x4a5a48, roughness: 0.45, metalness: 0.7 }); }
function statue(sc, x, y, z, h, s, kind = 'man', pose = null) {
  const n = mkH(kind, null, { noLook: true }); n.human.anim(0, 'Idle'); if (pose) n.human.setPose(pose(n.human));
  n.root.traverse(o => { if (o.isMesh) { o.material = bronzeMat(); o.castShadow = true; } });
  n.root.scale.setScalar(s); n.root.position.set(x, y, z); n.root.rotation.y = h; sc.add(n.root); return n;
}
function clockTex() { return textCanvas(256, 256, (g, w, h) => { g.fillStyle = '#1a2a3a'; g.fillRect(0, 0, w, h); g.fillStyle = '#f0e6c8'; g.beginPath(); g.arc(128, 128, 110, 0, 7); g.fill(); g.strokeStyle = '#c8a040'; g.lineWidth = 10; g.stroke(); g.fillStyle = '#222'; for (let i = 0; i < 12; i++) { const a = i / 12 * 6.283; g.fillRect(128 + Math.sin(a) * 90 - 4, 128 - Math.cos(a) * 90 - 8, 8, 16); } g.strokeStyle = '#111'; g.lineWidth = 8; g.beginPath(); g.moveTo(128, 128); g.lineTo(128, 50); g.moveTo(128, 128); g.lineTo(185, 128); g.stroke(); }); }
const CLOCKS = [];
function buildStare() {
  const S = stareXZ(), Y = (p) => terrainY(p[0], p[1]);
  // Kolumna Zygmunta (22 m)
  { const [x, z] = S.kolumna, y = Y(S.kolumna), granite = new THREE.MeshStandardMaterial({ color: 0x9a8a84, roughness: 0.6 }), pink = new THREE.MeshStandardMaterial({ color: 0xb89890, roughness: 0.35 });
    const g = new THREE.Group(); g.position.set(x, y, z);
    for (let i = 0; i < 4; i++) { const st = new THREE.Mesh(new THREE.BoxGeometry(9 - i * 1.4, 0.35, 9 - i * 1.4), granite); st.position.y = 0.17 + i * 0.35; g.add(st); }
    const ped = new THREE.Mesh(new THREE.BoxGeometry(3.4, 4.2, 3.4), granite); ped.position.y = 1.4 + 2.1; g.add(ped);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.05, 1.2, 20), pink); base.position.y = 6.1; g.add(base);
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.72, 13, 24), pink); col.position.y = 13.2; g.add(col);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.9, 1.8), bronzeMat()); cap.position.y = 20.1; g.add(cap);
    g.traverse(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; } }); scene.add(g);
    statue(scene, x, y + 20.55, z, Math.PI * 0.85, 1.55, 'man', h => ({ armR: [2.4, 0, 0.3], elR: [0.2, 0, 0], armL: [0.5, 0, 0.25], elL: [0.9, 0, 0] }));
    const cross = new THREE.Group(), bm = bronzeMat(); const c1 = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.6, 0.14), bm), c2 = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.14, 0.14), bm); c2.position.y = 0.3; cross.add(c1, c2); cross.position.set(x - 0.4, y + 24.6, z - 0.35); scene.add(cross);
    solidCircle(x, z, 4.8);
  }
  // Wieza zegarowa Zamku Krolewskiego (ceglasta, zielony helm)
  { const p = lonlat(52.24795, 21.01455), y = terrainY(p[0], p[1]), red = new THREE.MeshStandardMaterial({ color: 0xc8583a, roughness: 0.85 }), cop = new THREE.MeshStandardMaterial({ color: 0x5a9a7a, roughness: 0.5, metalness: 0.4 });
    const g = new THREE.Group(); g.position.set(p[0], y, p[1]);
    const t = new THREE.Mesh(new THREE.BoxGeometry(9, 40, 9), red); t.position.y = 20; g.add(t);
    { const bt = PH.brick_wall_02.d.clone(); bt.repeat.set(3, 12); bt.needsUpdate = true; red.map = bt; const bn = PH.brick_wall_02.n.clone(); bn.repeat.set(3, 12); bn.needsUpdate = true; red.normalMap = bn; }
    const cor = new THREE.Mesh(new THREE.BoxGeometry(9.8, 0.8, 9.8), new THREE.MeshStandardMaterial({ color: 0xe8dcc0 })); cor.position.y = 40; g.add(cor);
    const dome1 = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 4.6, 6, 8), cop); dome1.position.y = 43.4; g.add(dome1);
    const lan = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.6, 4, 8), cop); lan.position.y = 48.4; g.add(lan);
    const spire = new THREE.Mesh(new THREE.ConeGeometry(1.2, 9, 8), cop); spire.position.y = 54.9; g.add(spire);
    const cm = new THREE.MeshStandardMaterial({ map: clockTex(), emissive: 0xffffff, emissiveMap: null, emissiveIntensity: 0 });
    for (let i = 0; i < 4; i++) { const f = new THREE.Mesh(new THREE.CircleGeometry(2.2, 32), cm); const a = i * Math.PI / 2; f.position.set(Math.sin(a) * 4.56, 33, Math.cos(a) * 4.56); f.rotation.y = a; g.add(f); }
    lampMats.push(cm); cm.emissiveMap = cm.map;
    g.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; }); scene.add(g); solidBox(p[0], p[1], 4.6);
  }
  // Barbakan: polkole z cegly z basztami
  { const [x, z] = S.barbakan, y = Y(S.barbakan), br = new THREE.MeshStandardMaterial({ map: PH.brick_wall_02.d, normalMap: PH.brick_wall_02.n, color: 0xd07050, roughness: 0.9 });
    const g = new THREE.Group(); g.position.set(x, y, z);
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(11, 11, 9, 32, 1, true, -Math.PI / 2, Math.PI), new THREE.MeshStandardMaterial({ color: 0xd07050, roughness: 0.9, side: THREE.DoubleSide, map: PH.brick_wall_02.d })); ring.position.y = 4.5; g.add(ring);
    for (let i = 0; i < 5; i++) { const a = -Math.PI / 2 + i / 4 * Math.PI, tw = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 1.8, 12, 12), br); tw.position.set(Math.sin(a) * 11, 6, Math.cos(a) * 11); g.add(tw); const roof = new THREE.Mesh(new THREE.ConeGeometry(2.1, 3.5, 12), new THREE.MeshStandardMaterial({ color: 0x3a3a3e, roughness: 0.6 })); roof.position.set(Math.sin(a) * 11, 13.7, Math.cos(a) * 11); g.add(roof); }
    for (const s of [-1, 1]) { const w = new THREE.Mesh(new THREE.BoxGeometry(1.6, 7, 45), br); w.position.set(s * 31, 3.5, -4); w.rotation.y = s * 0.5; g.add(w); for (let k = 0; k < 9; k++) { const mer = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.9, 1.6), br); mer.position.set(s * 31 + Math.sin(s * 0.5) * (k * 5 - 20), 7.4, -4 + Math.cos(s * 0.5) * (k * 5 - 20)); g.add(mer); } }
    g.rotation.y = 0.4; g.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; }); scene.add(g);
  }
  // Syrenka na Rynku
  { const [x, z] = S.rynek, y = Y(S.rynek), stone = new THREE.MeshStandardMaterial({ color: 0x8a8a86, roughness: 0.7 });
    const basin = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.4, 0.7, 28), stone); basin.position.set(x, y + 0.35, z); scene.add(basin);
    const wat = new THREE.Mesh(new THREE.CircleGeometry(3.9, 28).rotateX(-Math.PI / 2), new THREE.MeshPhysicalMaterial({ color: 0x2a4a5a, roughness: 0.05, normalMap: waterNormal, envMapIntensity: 1 })); wat.position.set(x, y + 0.62, z); scene.add(wat);
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.2, 2.4, 16), stone); ped.position.set(x, y + 1.6, z); scene.add(ped);
    const sy = statue(scene, x, y + 2.75, z, -0.5, 1.15, HUM.larisa ? 'larisa' : 'woman', h => ({ armR: [2.5, 0, 0.35], elR: [0.3, 0, 0], armL: [0.8, 0, 0.3], elL: [0.6, 0, 0] }));
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.35, 1.3, 10), bronzeMat()); tail.position.set(x, y + 3.1, z); tail.rotation.x = Math.PI; scene.add(tail);
    const sw = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.3, 0.12), bronzeMat()); sw.position.set(x + 0.2, y + 5.6, z - 0.4); scene.add(sw);
    const sh = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.06, 16), bronzeMat()); sh.rotation.z = Math.PI / 2; sh.position.set(x - 0.45, y + 4.2, z); scene.add(sh);
    solidCircle(x, z, 4.4);
  }
  // bruk na Starowce (siatka dopasowana do terenu)
  { const R = 230, st = 6, C = S.rynek, mat = new THREE.MeshStandardMaterial({ map: PH.cobblestone_floor_05.d.clone(), normalMap: PH.cobblestone_floor_05.n, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 });
    mat.map.wrapS = mat.map.wrapT = THREE.RepeatWrapping; mat.map.needsUpdate = true;
    const pos = [], uv = [], idx = [], N = Math.ceil(2 * R / st) + 1, id = new Int32Array(N * N).fill(-1);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const x = C[0] - R + i * st, z = C[1] - R + j * st; if (Math.hypot(x - C[0], z - C[1]) > R || waterAt(x, z)) continue; id[j * N + i] = pos.length / 3; pos.push(x, terrainY(x, z) + 0.3, z); uv.push(x / 3, z / 3); }
    for (let j = 0; j < N - 1; j++) for (let i = 0; i < N - 1; i++) { const a = id[j * N + i], b = id[j * N + i + 1], c = id[(j + 1) * N + i], d = id[(j + 1) * N + i + 1]; if (a < 0 || b < 0 || c < 0 || d < 0) continue; idx.push(a, c, b, b, c, d); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx); geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat); m.receiveShadow = true; scene.add(m);
  }
  // latarnie w starym stylu + ogrodki kawiarniane
  { const pole = new THREE.MeshStandardMaterial({ color: 0x1a2a22, roughness: 0.5, metalness: 0.6 }), glow = new THREE.MeshStandardMaterial({ color: 0xffe0a0, emissive: 0xffc870, emissiveIntensity: 0.1 }); lampMats.push(glow);
    const C = S.rynek; let k = 0;
    for (let i = 0; i < 400 && k < 40; i++) { const n = nearestNode(PED, C[0] + rand(-200, 200), C[1] + rand(-200, 200), 30); if (n < 0) continue; const x = NX[n] + rand(-1.5, 1.5), z = NZ[n] + rand(-1.5, 1.5); if (!freeSpot(x, z) || Math.hypot(x - C[0], z - C[1]) > 210) continue; const y = terrainY(x, z);
      const g = new THREE.Group(); g.position.set(x, y, z); const p = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.12, 3.6, 8), pole); p.position.y = 1.8; g.add(p); const top = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.12, 0.5, 6), glow); top.position.y = 3.85; g.add(top); const hat2 = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.25, 6), pole); hat2.position.y = 4.2; g.add(hat2); scene.add(g); k++; }
    const umb = [0xc81e1e, 0xe8e0d0, 0x1e5a3a, 0xd87a10], table = new THREE.MeshStandardMaterial({ color: 0x3a2a1a, roughness: 0.6 }), chair = new THREE.MeshStandardMaterial({ color: 0x8a6a40, roughness: 0.7 });
    for (let i = 0; i < 14; i++) { const a = i / 14 * 6.283, x = C[0] + Math.cos(a) * rand(22, 34), z = C[1] + Math.sin(a) * rand(22, 34); if (!freeSpot(x, z)) continue; const y = terrainY(x, z), g = new THREE.Group(); g.position.set(x, y, z);
      for (let t = 0; t < 3; t++) { const tx = (t - 1) * 2.4, tb = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.05, 14), table); tb.position.set(tx, 0.75, 0); g.add(tb); const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.75, 6), table); leg.position.set(tx, 0.37, 0); g.add(leg); for (const s of [-1, 1]) { const ch = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.05, 0.42), chair); ch.position.set(tx, 0.45, s * 0.65); g.add(ch); const bk = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.45, 0.04), chair); bk.position.set(tx, 0.7, s * 0.86); g.add(bk); } const um = new THREE.Mesh(new THREE.ConeGeometry(1.4, 0.6, 8, 1, true), new THREE.MeshStandardMaterial({ color: pick(umb), side: THREE.DoubleSide, roughness: 0.8 })); um.position.set(tx, 2.5, 0); g.add(um); const st2 = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.3, 6), table); st2.position.set(tx, 1.4, 0); g.add(st2); }
      g.rotation.y = -a + Math.PI / 2; g.traverse(o => { if (o.isMesh) o.castShadow = true; }); scene.add(g); }
  }
}
const XSOLID = [];   // dodatkowe przeszkody (kolumna, fontanna...)
function solidCircle(x, z, r) { XSOLID.push([x, z, r]); }
function solidBox(x, z, r) { XSOLID.push([x, z, r * 1.2]); }
function pushX(p, r = 0.4) { for (const [x, z, R] of XSOLID) { const dx = p.x - x, dz = p.z - z, d = Math.hypot(dx, dz); if (d < R + r && d > 1e-4) { p.x = x + dx / d * (R + r); p.z = z + dz / d * (R + r); } } }

// (A2) Palac Kultury: iluminacja noca + taras widokowy na 30. pietrze
let PKIN = null;
function buildPKiN() {
  const [px, pz] = lonlat(52.2318, 21.0060); let best = -1, bh = 0;
  MAP.b.forEach((b, i) => { const r = XY(b[6]); if (Math.hypot(r[0] - px, r[1] - pz) < 220 && b[0] / 10 > bh) { bh = b[0] / 10; best = i; } });
  if (best < 0) return; const b = MAP.b[best], r = XY(b[6]); let cx = 0, cz = 0; const m = r.length / 2; for (let i = 0; i < m; i++) { cx += r[i * 2]; cz += r[i * 2 + 1]; } cx /= m; cz /= m;
  const y0 = terrainY(cx, cz), H = bh, g = new THREE.Group(); let TR = 8; for (let i = 0; i < m; i++) TR = Math.max(TR, Math.hypot(r[i * 2] - cx, r[i * 2 + 1] - cz)); TR = Math.min(TR, 40);
  const mats = [];
  // pasy swiatla na wszystkich budynkach kompleksu PKiN (kolory zmieniaja sie noca)
  MAP.b.forEach((bb, i) => { const rr = XY(bb[6]); if (Math.hypot(rr[0] - cx, rr[1] - cz) > 160 || bb[0] / 10 < 30) return; const hh = bb[0] / 10, gm = terrainY(rr[0], rr[1]);
    for (let k = 1; k <= Math.min(12, Math.floor(hh / 15)); k++) { const y = gm + k * hh / (Math.floor(hh / 15) + 1), pts = []; for (let j = 0; j <= rr.length / 2; j++) { const q = j % (rr.length / 2); pts.push(new THREE.Vector3(rr[q * 2], y, rr[q * 2 + 1])); } const mt = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, fog: false }); mats.push(mt); g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mt)); } });
  // zegary na wiezy (ok. 160 m)
  const cm = new THREE.MeshStandardMaterial({ map: clockTex(), emissive: 0xffffff, emissiveIntensity: 0.1 }); cm.emissiveMap = cm.map; lampMats.push(cm);
  
  // taras widokowy (30. pietro, 114 m)
  const deck = new THREE.Mesh(new THREE.BoxGeometry(2 * TR + 8, 0.3, 2 * TR + 8), new THREE.MeshStandardMaterial({ color: 0x8a8a80 })); deck.position.set(cx, y0 + 114, cz); g.add(deck);
  for (let i = 0; i < 4; i++) { const rail = new THREE.Mesh(new THREE.BoxGeometry(2 * TR + 8, 1.1, 0.08), new THREE.MeshStandardMaterial({ color: 0x222222, transparent: true, opacity: 0.6 })); const a = i * Math.PI / 2; rail.position.set(cx + Math.sin(a) * (TR + 4), y0 + 114.7, cz + Math.cos(a) * (TR + 4)); rail.rotation.y = a; g.add(rail); }
  scene.add(g); PKIN = { x: cx, z: cz, y: y0, H, mats, door: [cx, cz], R: TR };
}
function updatePKiN(dt) {
  if (!PKIN) return; const on = smooth(0.4, 0.8, night), t = simT;
  PKIN.mats.forEach((m, i) => { m.opacity = on * 0.9; m.color.setHSL((t * 0.03 + i * 0.013) % 1, 0.8, 0.6); });
}
let VIEW = null;
function startView() {
  if (money < 20) { showMsg('Bilet na taras: 20 zł', 2, '#ff6b5a'); return; } addMoney(-20, 'Taras PKiN');
  fadeEl().style.opacity = 1; setTimeout(() => { VIEW = { yaw: camYaw, t: 0 }; fadeEl().style.opacity = 0; showMsg('TARAS WIDOKOWY — 114 m', 2.5, '#fff'); say('Łysy', 'Ja pierdzielę, cała Warszawa jak na dłoni.'); }, 300);
}
function updateView(dt, ax) {
  VIEW.t += dt; VIEW.yaw -= ax.x * dt * 0.8; camYaw = VIEW.yaw;
  const p = V3c(PKIN.x + Math.sin(VIEW.yaw) * (PKIN.R + 2.5), PKIN.y + 115.7, PKIN.z + Math.cos(VIEW.yaw) * (PKIN.R + 2.5));
  camera.position.copy(p); camera.lookAt(p.x + Math.sin(VIEW.yaw) * 10, p.y - 2.5 + ax.y * 3, p.z + Math.cos(VIEW.yaw) * 10);
  $('mission').textContent = 'A / D — rozglądaj się,  F — zjedź na dół';
}

// (A3) Wisla: bulwary, statek wycieczkowy, motorowka do plywania
let RIVER = null, BOATS = [];
function riverLine() {
  // punkty srodka Wisly wzdluz mapy (z maski wody), z polnocy na poludnie
  const pts = [];
  for (let z = BZ0 + 40; z < BZ1 - 40; z += 40) { let xs = []; for (let x = -400; x < BX1; x += 8) if (waterAt(x, z)) xs.push(x); if (xs.length < 6) continue; let run = [xs[0]], best = []; for (let i = 1; i < xs.length; i++) { if (xs[i] - xs[i - 1] <= 16) run.push(xs[i]); else { if (run.length > best.length) best = run; run = [xs[i]]; } } if (run.length > best.length) best = run; if (best.length > 15) pts.push([(best[0] + best[best.length - 1]) / 2, z, best[best.length - 1] - best[0]]); }
  return pts.length > 5 ? pts : null;
}
function buildRiver() {
  RIVER = riverLine(); if (!RIVER) return;
  // bulwary: kamienna promenada, lawki i latarnie po zachodnim brzegu w centrum
  const stone = new THREE.MeshStandardMaterial({ map: PH.concrete_pavers_02.d, normalMap: PH.concrete_pavers_02.n, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 });
  const [, zA] = lonlat(52.2455, 21.02), [, zB] = lonlat(52.2335, 21.03), pole = new THREE.MeshStandardMaterial({ color: 0x202428, metalness: 0.6, roughness: 0.4 }), glow = new THREE.MeshStandardMaterial({ color: 0xfff0d0, emissive: 0xfff0c0, emissiveIntensity: 0.1 }); lampMats.push(glow);
  const pos = [], uv = [], idx = [];
  const seg = RIVER.filter(p => p[1] > Math.min(zA, zB) && p[1] < Math.max(zA, zB));
  seg.forEach(([cx, z, w], i) => { let x = cx - w / 2 - 2; while (waterAt(x, z) && x > cx - w) x -= 2; const y = terrainY(x - 6, z); const a = pos.length / 3; pos.push(x - 14, y + 0.15, z, x, y + 0.15, z); uv.push(0, z / 4, 3.5, z / 4); if (i) idx.push(a - 2, a - 1, a, a - 1, a + 1, a);
    if (i % 2 === 0) { const g = new THREE.Group(); g.position.set(x - 1.2, y, z); const p = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 4.5, 8), pole); p.position.y = 2.25; g.add(p); const l = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), glow); l.position.y = 4.6; g.add(l); scene.add(g); }
    if (i % 3 === 1) { const b = benchMesh(); b.position.set(x - 3, y, z); b.rotation.y = -Math.PI / 2; scene.add(b); if (POI) POI.bench.push([Math.round((x - 3) * 10), Math.round(z * 10)]); } });
  if (idx.length) { const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx); geo.computeVertexNormals(); const m = new THREE.Mesh(geo, stone); m.receiveShadow = true; scene.add(m); }
  // statek wycieczkowy plywajacy w gore i w dol rzeki
  const ship = new THREE.Group(), white = new THREE.MeshStandardMaterial({ color: 0xf0f0ec, roughness: 0.5 }), blue = new THREE.MeshStandardMaterial({ color: 0x1a3a7a, roughness: 0.5 });
  const hull = new THREE.Mesh(new THREE.BoxGeometry(6, 1.8, 26), blue); hull.position.y = 0.4; ship.add(hull);
  const bow = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 1.8, 3, 1, false, 0, Math.PI), blue); bow.rotation.y = Math.PI / 2; bow.scale.set(1, 1, 1.4); bow.position.set(0, 0.4, -13); ship.add(bow);
  const deck = new THREE.Mesh(new THREE.BoxGeometry(5.4, 2.2, 17), white); deck.position.set(0, 2.4, 1.5); ship.add(deck);
  const win = new THREE.Mesh(new THREE.BoxGeometry(5.5, 0.8, 16), new THREE.MeshStandardMaterial({ color: 0x223344, emissive: 0xffd9a0, emissiveIntensity: 0.1 })); win.position.set(0, 2.6, 1.5); ship.add(win); lampMats.push(win.material);
  const top = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.15, 18), white); top.position.set(0, 3.6, 1.5); ship.add(top);
  const nm = labelSprite('WARS', '#1a3a7a', '#fff'); nm.scale.set(4, 1, 1); nm.position.set(0, 5, 0); ship.add(nm);
  ship.traverse(o => { if (o.isMesh) o.castShadow = true; }); scene.add(ship);
  BOATS.push({ obj: ship, ship: true, s: RIVER.length * 0.4, dir: 1, v: 3.5 });
  // motorowka przy bulwarach (do wziecia, F)
  const mb = new THREE.Group(), red = new THREE.MeshPhysicalMaterial({ color: 0xc81e1e, roughness: 0.3, clearcoat: 1 });
  const h2 = new THREE.Mesh(new THREE.BoxGeometry(2, 0.9, 5.5), red); h2.position.y = 0.2; mb.add(h2);
  const b2 = new THREE.Mesh(new THREE.ConeGeometry(1, 1.6, 4), red); b2.rotation.set(-Math.PI / 2, 0, Math.PI / 4); b2.scale.set(1.4, 1, 0.6); b2.position.set(0, 0.2, -3.4); mb.add(b2);
  const ws = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.5, 0.08), GLASS); ws.position.set(0, 0.9, -0.8); ws.rotation.x = -0.4; mb.add(ws);
  const seatB = box3(1.6, 0.4, 1.2, 0xe8e0d0); seatB.position.set(0, 0.75, 0.6); mb.add(seatB);
  mb.traverse(o => { if (o.isMesh) o.castShadow = true; }); scene.add(mb);
  const mid = seg[Math.floor(seg.length / 2)] || RIVER[Math.floor(RIVER.length / 2)];
  let bx = mid[0] - mid[2] / 2 + 4; while (!waterAt(bx, mid[1]) && bx < mid[0]) bx += 1; bx += 3;
  BOATS.push({ obj: mb, motor: true, x: bx, z: mid[1], h: 0, speed: 0, home: [bx, mid[1]] });
  mb.position.set(bx, WATER_Y + 0.05, mid[1]);
}
let BOAT = null, boatSnd = null;
// slad (kilwater) za lodziami i plusk
const WAKES = []; let WAKE_TEX = null, wakeT = 0;
function wakeMesh() { if (!WAKE_TEX) WAKE_TEX = textCanvas(64, 64, (g, w, h) => { for (let i = 0; i < 70; i++) { const an = Math.random() * 6.283, r = Math.random() ** 0.7 * 24, x = 32 + Math.cos(an) * r, y = 32 + Math.sin(an) * r, rr = 2 + Math.random() * 5, gr = g.createRadialGradient(x, y, 0, x, y, rr); gr.addColorStop(0, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(x - rr, y - rr, rr * 2, rr * 2); } }); const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: WAKE_TEX, transparent: true, depthWrite: false, opacity: 0 })); m.visible = false; scene.add(m); return { m, life: 0 }; }
function addWake(x, z, size, grow, life = 3) { let W = WAKES.find(w => w.life <= 0); if (!W) { if (WAKES.length > 90) return; W = wakeMesh(); WAKES.push(W); } W.life = W.max = life; W.size = size; W.grow = grow; W.m.position.set(x, WATER_Y + 0.07, z); W.m.visible = true; }
function splash(x, z, n = 10) { for (let i = 0; i < n; i++) addWake(x + rand(-1.5, 1.5), z + rand(-1.5, 1.5), rand(0.5, 1.5), rand(2, 4), 1.6); noiseBurst(0.6, 0.3 * vAt(x, z, 60), 900, 0.6); }
function updateWakes(dt) {
  wakeT -= dt;
  if (wakeT <= 0) { wakeT = 0.12; for (const B of BOATS) { const sp = B.ship ? B.v : Math.abs(B.speed || 0); if (sp < 0.8) continue; const h = B.ship ? B.obj.rotation.y : B.h, f = fwd(h), o = B.obj.position, back = B.ship ? 13 : 3; addWake(o.x - f.x * back, o.z - f.z * back, B.ship ? 4 : 1.6, (B.ship ? 3 : 2.2) + sp * 0.12, B.ship ? 6 : 3.5); if (!B.ship && sp > 6) { const r = [Math.cos(h), -Math.sin(h)]; for (const s of [-1, 1]) addWake(o.x + f.x * 2 + r[0] * s * 1.2, o.z + f.z * 2 + r[1] * s * 1.2, 0.8, 1.2, 1.5); } } }
  for (const W of WAKES) { if (W.life <= 0) continue; W.life -= dt; const k = 1 - W.life / W.max; const sc = W.size + W.grow * k * W.max; W.m.scale.set(sc, 1, sc); W.m.material.opacity = 0.55 * (1 - k) * (k < 0.1 ? k * 10 : 1); if (W.life <= 0) W.m.visible = false; }
}
function riverAt(s) { const i = clamp(Math.floor(s), 0, RIVER.length - 2), f = s - i, a = RIVER[i], b = RIVER[i + 1]; return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[0] - b[0], a[1] - b[1]]; }
function updateBoats(dt, ax, brake) {
  for (const B of BOATS) {
    if (B.ship) { B.s += B.dir * B.v * dt / 40; if (B.s > RIVER.length - 2 || B.s < 1) B.dir = -B.dir; const [x, z, dx, dz] = riverAt(B.s); const off = 0.22 * (RIVER[Math.floor(B.s)] || [0, 0, 60])[2] * B.dir; B.obj.position.set(x + off, WATER_Y - 0.4 + Math.sin(simT) * 0.05, z); B.obj.rotation.y = headingOf(dx * -B.dir, dz * -B.dir); continue; }
    const o = B.obj;
    if (BOAT === B) {
      const thr = ax.y, st = ax.x; B.speed += (thr > 0 ? 9 : thr < 0 ? -6 : -Math.sign(B.speed) * 2) * Math.abs(thr || 0.4) * dt; B.speed = clamp(B.speed, -5, 19); if (brake) B.speed *= 1 - dt * 2;
      B.h -= st * 1.2 * dt * clamp(Math.abs(B.speed) / 4, 0.2, 1) * Math.sign(B.speed || 1);
      const f = fwd(B.h), nx = B.x + f.x * B.speed * dt, nz = B.z + f.z * B.speed * dt;
      if (waterAt(nx, nz) && waterAt(nx + f.x * 3, nz + f.z * 3)) { B.x = nx; B.z = nz; } else B.speed *= -0.3;
      player.obj.position.set(B.x, WATER_Y + 0.5, B.z);
      $('speed').textContent = Math.round(Math.abs(B.speed) * 3.6) + ' km/h';
      engineSound(Math.abs(B.speed) / 19, thr, true);
    }
    o.position.set(B.x, WATER_Y + 0.05 + Math.sin(simT * 2 + B.x) * 0.06, B.z); o.rotation.set(-clamp(B.speed / 60, -0.1, 0.25), B.h, Math.sin(simT * 1.7) * 0.03);
  }
}
function boardBoat(B) {
  if (BOAT) { // wysiadanie na brzeg
    let ok = null; for (let d = 2; d < 90 && !ok; d += 1.5) for (let k = 0; k < 24 && !ok; k++) { const an = k / 24 * 6.283, x = BOAT.x + Math.cos(an) * d, z = BOAT.z + Math.sin(an) * d; if (!waterAt(x, z) && !insideBuilding(x, z)) ok = [x, z]; }
    if (!ok) { showMsg('Podpłyń bliżej brzegu', 1.5, '#fff'); return; }
    player.obj.visible = true; player.obj.position.set(ok[0], surfaceY(ok[0], ok[1]), ok[1]); BOAT.speed = 0; BOAT = null; $('speed').textContent = ''; engineSound(0, 0); return;
  }
  BOAT = B; player.obj.visible = false; camYaw = B.h; say('Łysy', 'Ahoj, przygodo! Kapitan Łysy na pokładzie.');
}

// (A4) metro: wejscia z mapy, peron pod ziemia, przejazd miedzy stacjami
const METRO = [];
function buildMetro() {
  if (!POI) return;
  const signTex = textCanvas(128, 128, (g, w, h) => { g.fillStyle = '#c8102e'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.font = 'bold 104px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('M', w / 2, h / 2 + 6); });
  const sm = new THREE.MeshStandardMaterial({ map: signTex, emissive: 0xffffff, emissiveMap: signTex, emissiveIntensity: 0.4 }), pm = new THREE.MeshStandardMaterial({ color: 0x8a8a90, metalness: 0.6, roughness: 0.4 }), dark = new THREE.MeshStandardMaterial({ color: 0x0a0a0c }), glass = new THREE.MeshStandardMaterial({ color: 0x99aabb, transparent: true, opacity: 0.35, roughness: 0.1 });
  lampMats.push(sm);
  for (const [name, line, c, ents] of POI.metro) {
    const st = { name, line, x: c[0] / 10, z: c[1] / 10, ents: [] };
    for (const e of ents) { const x = e[0] / 10, z = e[1] / 10; if (!freeSpot(x, z)) continue; const y = terrainY(x, z), g = new THREE.Group(); g.position.set(x, y, z);
      const n = nearestNode(PED, x, z, 30), h = n >= 0 ? headingOf(NX[n] - x, NZ[n] - z) : 0; g.rotation.y = h;
      const hole = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.05, 4), dark); hole.position.set(0, 0.03, 1.2); g.add(hole);
      for (const s of [-1, 1]) { const w = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.1, 4), glass); w.position.set(s * 1.34, 0.55, 1.2); g.add(w); }
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 3.2, 8), pm); post.position.set(1.7, 1.6, -0.6); g.add(post);
      const cube = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.7, 0.7), sm); cube.position.set(1.7, 3.4, -0.6); g.add(cube);
      scene.add(g); st.ents.push({ x, z, h, y });
    }
    if (st.ents.length) METRO.push(st);
  }
}
function metroAt(p) { for (const st of METRO) for (const e of st.ents) if (Math.hypot(e.x - p.x, e.z - p.z) < 3.2) return [st, e]; return null; }
function buildMetroStation(st) {
  const sc = new THREE.Scene(), I = { scene: sc, walk: [[-30, 30, -4.5, 3]], solid: [], H: 4.5, npcs: [], lines: [], metro: st, products: null };
  sc.background = new THREE.Color(0x050505);
  const floorT = textCanvas(256, 256, (g, w, h) => { g.fillStyle = '#9a9a96'; g.fillRect(0, 0, w, h); g.strokeStyle = '#7a7a76'; for (let i = 0; i <= 8; i++) { g.beginPath(); g.moveTo(i * 32, 0); g.lineTo(i * 32, h); g.stroke(); g.beginPath(); g.moveTo(0, i * 32); g.lineTo(w, i * 32); g.stroke(); } });
  floorT.wrapS = floorT.wrapT = THREE.RepeatWrapping; floorT.repeat.set(15, 4);
  const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); sc.add(m); return m; };
  add(new THREE.PlaneGeometry(60, 7.5).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: floorT, roughness: 0.4 }), 0, 0, -0.75);
  add(new THREE.PlaneGeometry(60, 6).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x2a2622 }), 0, -1.1, 6);
  const lineCol = st.line === 1 ? 0x1a4aa8 : 0xc8102e;
  add(new THREE.PlaneGeometry(60, 5.6), new THREE.MeshStandardMaterial({ color: 0xe8e8e0, roughness: 0.6 }), 0, 2.8, -4.5);
  add(new THREE.PlaneGeometry(60, 0.6), new THREE.MeshStandardMaterial({ color: lineCol, emissive: lineCol, emissiveIntensity: 0.3 }), 0, 2.4, -4.49);
  add(new THREE.PlaneGeometry(60, 12).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x2a2a2e }), 0, 4.5, 1.5);
  add(new THREE.PlaneGeometry(60, 6), new THREE.MeshStandardMaterial({ color: 0x3a3a3a }), 0, 1.9, 9);
  add(new THREE.BoxGeometry(60, 0.08, 0.35), new THREE.MeshStandardMaterial({ color: 0xf5c400, emissive: 0x806000, emissiveIntensity: 0.4 }), 0, 0.02, 2.8);
  for (const rz of [5.2, 6.8]) add(new THREE.BoxGeometry(60, 0.15, 0.12), new THREE.MeshStandardMaterial({ color: 0x8a8a90, metalness: 0.8, roughness: 0.3 }), 0, -1.0, rz);
  for (let x = -24; x <= 24; x += 8) { add(new THREE.CylinderGeometry(0.35, 0.35, 4.5, 14), new THREE.MeshStandardMaterial({ color: 0xd8d8d0 }), x, 2.25, -1.5); I.solid.push([x - 0.4, x + 0.4, -1.9, -1.1]); const lm = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 1.5 }); add(new THREE.BoxGeometry(6, 0.08, 0.3), lm, x + 4, 4.45, 1); }
  const name = textCanvas(1024, 128, (g, w, h) => { g.fillStyle = '#1a1a1e'; g.fillRect(0, 0, w, h); g.fillStyle = st.line === 1 ? '#1a4aa8' : '#c8102e'; g.fillRect(0, 0, 128, h); g.fillStyle = '#fff'; g.font = 'bold 80px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('M' + st.line, 64, h / 2 + 4); g.textAlign = 'left'; g.font = 'bold 64px Arial'; g.fillText(st.name.toUpperCase(), 160, h / 2 + 4); });
  for (const x of [-14, 14]) add(new THREE.PlaneGeometry(6, 0.75), new THREE.MeshStandardMaterial({ map: name, emissive: 0xffffff, emissiveMap: name, emissiveIntensity: 0.6 }), x, 3.4, -4.45);
  sc.add(new THREE.AmbientLight(0xffffff, 0.6)); const l = new THREE.PointLight(0xfff4e0, 60, 40); l.position.set(0, 4, 0); sc.add(l); const l2 = l.clone(); l2.position.x = -18; sc.add(l2); const l3 = l.clone(); l3.position.x = 18; sc.add(l3);
  // schody (wyjscie) na koncu peronu
  const stairs = new THREE.MeshStandardMaterial({ color: 0x6a6a66 }); for (let i = 0; i < 8; i++) add(new THREE.BoxGeometry(3, 0.25, 0.5), stairs, -27.5, 0.12 + i * 0.25, -3.6 + i * 0.5);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.6, 0.85, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x40ff70, transparent: true, opacity: 0.6 })); ring.position.set(-27.5, 0.03, -2.5); sc.add(ring);
  I.door = { x: -27.5, z: -2.5, ring }; I.spawn = [-25, -2, -Math.PI / 2];
  // pociag metra
  const train = new THREE.Group(), body = new THREE.MeshStandardMaterial({ color: 0xc8ccd0, metalness: 0.6, roughness: 0.35 });
  for (let k = 0; k < 3; k++) { const car = new THREE.Mesh(new THREE.BoxGeometry(19, 3.2, 2.9), body); car.position.set(k * 19.6, 0.6, 0); train.add(car); const stripe = new THREE.Mesh(new THREE.BoxGeometry(19.05, 0.35, 2.95), new THREE.MeshStandardMaterial({ color: lineCol })); stripe.position.set(k * 19.6, -0.4, 0); train.add(stripe); const win = new THREE.Mesh(new THREE.BoxGeometry(17, 1, 2.95), new THREE.MeshStandardMaterial({ color: 0x223040, emissive: 0xfff0d0, emissiveIntensity: 0.4 })); win.position.set(k * 19.6, 1.2, 0); train.add(win); }
  train.position.set(-90, 0.5, 6); sc.add(train); I.train = train; I.trainS = -90; I.trainV = 0; I.trainState = 'come'; I.trainT = 0;
  I.ret = [st.ents[0].x - Math.sin(st.ents[0].h) * 2, st.ents[0].z - Math.cos(st.ents[0].h) * 2, st.ents[0].h + Math.PI];
  I.cash = null; return I;
}
function updateMetroInside(dt) {
  const I = inside, T = I.train; I.trainT += dt;
  if (I.trainState === 'come') { const tgt = -20; I.trainS += (tgt - I.trainS) * Math.min(1, dt * 0.9); if (Math.abs(tgt - I.trainS) < 0.3) { I.trainState = 'stop'; I.trainT = 0; SFX.beep(); } }
  else if (I.trainState === 'stop') { if (I.trainT > 14) { I.trainState = 'go'; SFX.beep(); } }
  else if (I.trainState === 'go') { I.trainV += dt * 4; I.trainS += I.trainV * dt; if (I.trainS > 80) { I.trainS = -110; I.trainV = 0; I.trainState = 'come'; } }
  T.position.x = I.trainS;
}
function metroRide() {
  const st = inside.metro; const dests = METRO.filter(s => s !== st).sort((a, b) => a.line - b.line);
  chat('Biletomat ZTM', `Stacja ${st.name} (M${st.line}). Dokąd jedziemy? Bilet 4,40 zł.`, dests.slice(0, 9).map(d => [`M${d.line} ${d.name}${d.line !== st.line ? ' (przesiadka Świętokrzyska)' : ''}`, () => {
    closeTalk(); if (money < 5) { showMsg('Brak kasy na bilet', 2, '#ff6b5a'); return; } addMoney(-4.4, 'Bilet ZTM'); SFX.beep();
    const e = d.ents[0]; inside.ret = [e.x - Math.sin(e.h) * 2.5, e.z - Math.cos(e.h) * 2.5, e.h + Math.PI];
    showMsg(`Jedziesz: ${d.name}`, 2, '#fff'); setTimeout(() => { fadeEl().style.opacity = 1; }, 600); setTimeout(() => { if (inside && inside.metro) exitBuilding(); showMsg('M' + d.line + ' ' + d.name.toUpperCase(), 2, '#fff'); }, 1400);
  }]).concat([bye('Jednak nie')]));
}

// (A5) pogoda: deszcz z kaluzami, snieg z bialymi dachami, mgla, burza
const WEATHERS = ['clear', 'clouds', 'rain', 'storm', 'fog', 'snow'];
const WNAME = { clear: 'Słonecznie', clouds: 'Pochmurno', rain: 'Deszcz', storm: 'Burza', fog: 'Mgła', snow: 'Śnieg' };
let WX = { cur: 'clear', k: 0, wet: 0, snow: 0, fog: 0, t: 120, lightT: 6 };
let RAIN = null, SNOW = null;
function makeParticles(n, col, size, tall) {
  const geo = new THREE.BufferGeometry(), pos = new Float32Array(n * (tall ? 6 : 3));
  for (let i = 0; i < n; i++) { const x = rand(-40, 40), y = rand(0, 30), z = rand(-40, 40); if (tall) pos.set([x, y, z, x + 0.05, y - 0.7, z], i * 6); else pos.set([x, y, z], i * 3); }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const o = tall ? new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.4, fog: false })) : new THREE.Points(geo, new THREE.PointsMaterial({ color: col, size, transparent: true, opacity: 0.9, fog: false, depthWrite: false }));
  o.frustumCulled = false; o.visible = false; scene.add(o); return o;
}
function seasonWeather() {
  const m = new Date().getMonth(); // 0=styczen
  const winter = m === 11 || m <= 1, autumn = m >= 8 && m <= 10, summer = m >= 5 && m <= 7;
  const w = winter ? [['clear', 2], ['clouds', 3], ['snow', 4], ['fog', 1]] : autumn ? [['clear', 2], ['clouds', 3], ['rain', 3], ['fog', 2], ['storm', 1]] : summer ? [['clear', 6], ['clouds', 2], ['rain', 1], ['storm', 1]] : [['clear', 4], ['clouds', 3], ['rain', 2], ['fog', 1]];
  let r = Math.random() * w.reduce((a, [, x]) => a + x, 0); for (const [k, x] of w) if ((r -= x) <= 0) return k; return 'clear';
}
function setWeather(w) { WX.cur = w; WX.t = rand(240, 480); radioShowName && $('radioname') && 0; showMsg(WNAME[w].toUpperCase(), 1.6, '#e8f0ff'); }
const BASE_COL = {};
function updateWeather(dt) {
  if (!RAIN) { RAIN = makeParticles(MOBILE ? 1200 : 3000, 0xaabbcc, 0, true); SNOW = makeParticles(MOBILE ? 1200 : 3000, 0xffffff, 0.18, false); BASE_COL.roof = M.roof.color.clone(); BASE_COL.tiles = M.tiles.color.clone(); BASE_COL.terr = terrMat.color.clone(); }
  WX.t -= dt; if (WX.t <= 0 && !INTRO) setWeather(seasonWeather());
  const w = WX.cur, wantWet = w === 'rain' || w === 'storm' ? 1 : 0, wantSnow = w === 'snow' ? 1 : 0, wantFog = w === 'fog' ? 1 : w === 'rain' || w === 'storm' ? 0.45 : w === 'snow' ? 0.5 : w === 'clouds' ? 0.15 : 0;
  WX.k = wantWet || wantSnow ? Math.min(1, WX.k + dt / 6) : Math.max(0, WX.k - dt / 6);
  WX.wet += ((wantWet ? 1 : WX.snow > 0.2 ? 0.3 : 0) - WX.wet) * Math.min(1, dt / (wantWet ? 20 : 60));
  WX.snow += (wantSnow - WX.snow) * Math.min(1, dt / (wantSnow ? 40 : 90));
  WX.fog += (wantFog - WX.fog) * Math.min(1, dt / 10);
  const cp = camera.position;
  for (const [P, on, fall, sway] of [[RAIN, (w === 'rain' || w === 'storm') && !inside, 22, 0], [SNOW, w === 'snow' && !inside, 1.8, 0.6]]) {
    P.visible = on && WX.k > 0.05; if (!P.visible) continue; P.position.set(cp.x, cp.y - 10, cp.z); P.material.opacity = (P === RAIN ? 0.35 : 0.85) * WX.k;
    const a = P.geometry.attributes.position, A = a.array, stride = P === RAIN ? 6 : 3, n = A.length / stride;
    for (let i = 0; i < n; i++) { const o = i * stride; A[o + 1] -= fall * dt; if (P === SNOW) { A[o] += Math.sin(simT + i) * sway * dt; } if (P === RAIN) A[o + 4] = A[o + 1] - 0.7; if (A[o + 1] < 0) { A[o + 1] += 30; if (P === RAIN) A[o + 4] = A[o + 1] - 0.7; } }
    a.needsUpdate = true;
  }
  // mokre jezdnie (kaluze = odbicia), biale dachy i trawniki przy sniegu
  for (const m of [M.road1, M.road2, M.asph]) { m.roughness = Math.min(m.roughness, 0.9 - 0.65 * WX.wet); m.envMapIntensity = Math.max(m.envMapIntensity, 0.45 + 1.4 * WX.wet); }
  if (M.walk) M.walk.roughness = 0.9 - 0.5 * WX.wet;
  const white = new THREE.Color(0xffffff);
  M.roof.color.copy(BASE_COL.roof).lerp(white, WX.snow * 0.9); M.tiles.color.copy(BASE_COL.tiles).lerp(white, WX.snow * 0.85); terrMat.color.copy(BASE_COL.terr).lerp(white, WX.snow * 0.7);
  // mgla i ciemniejsze niebo
  scene.fog.near = FOG_NEAR * (1 - 0.88 * WX.fog); scene.fog.far = FOG_FAR * (1 - 0.82 * WX.fog);
  const grey = w === 'clouds' || w === 'rain' || w === 'storm' || w === 'fog' || w === 'snow' ? 1 : 0; WX.grey = (WX.grey || 0) + (grey - (WX.grey || 0)) * Math.min(1, dt / 8);
  sun.intensity *= 1 - 0.75 * WX.grey; hemi.intensity *= 1 + 0.15 * WX.grey; scene.backgroundIntensity *= 1 - 0.45 * WX.grey;
  scene.fog.color.lerp(new THREE.Color(0x8a9098).multiplyScalar(0.3 + 0.7 * (1 - night)), WX.grey * 0.6);
  // blyskawice
  if (w === 'storm') { WX.lightT -= dt; if (WX.lightT <= 0) { WX.lightT = rand(6, 16); hemi.intensity += 4; const f = $('iflash'); setTimeout(() => { }, 0); setTimeout(() => noiseBurst(2.5, 0.5, 120, 0.5, 0, 'lowpass'), rand(400, 2000)); flashSky(); } }
}
let flashT2 = 0;
function flashSky() { flashT2 = 0.15; }

// (A6) pory roku: jesienne liscie, swiateczne iluminacje w grudniu i styczniu
const SEASON = (() => { const m = new Date().getMonth(); return m === 11 || m <= 1 ? 'winter' : m >= 8 ? 'autumn' : m >= 5 ? 'summer' : 'spring'; })();
const XMAS = (() => { const d = new Date(), m = d.getMonth(); return (m === 10 && d.getDate() >= 20) || m === 11 || (m === 0 && d.getDate() <= 15); })();
let LEAVES = null;
function buildSeason() {
  if (SEASON === 'autumn') { LEAVES = makeParticles(MOBILE ? 120 : 300, 0xffffff, 0.22, false); const lt = textCanvas(32, 32, (g, w, h) => { g.translate(16, 16); g.rotate(0.6); g.fillStyle = '#fff'; g.beginPath(); g.ellipse(0, 0, 13, 6, 0, 0, 7); g.fill(); }); const M2 = LEAVES.material; M2.map = lt; M2.alphaTest = 0.5; M2.transparent = false; M2.vertexColors = true; const n = LEAVES.geometry.attributes.position.count, c = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const k = Math.random(); c.set([0.85 + 0.15 * k, 0.35 + 0.35 * k, 0.08], i * 3); } LEAVES.geometry.setAttribute('color', new THREE.BufferAttribute(c, 3)); M2.needsUpdate = true; }
  if (!XMAS) return;
  // lancuchy swiatel nad Nowym Swiatem / Krakowskim Przedmiesciem i choinka na Placu Zamkowym
  const lights = new THREE.MeshStandardMaterial({ color: 0xfff0c0, emissive: 0xffd890, emissiveIntensity: 0.1 }); lampMats.push(lights);
  const geo = new THREE.SphereGeometry(0.09, 6, 4), pts = [];
  const route = [[52.2290, 21.0205], [52.2335, 21.0187], [52.2380, 21.0172], [52.2420, 21.0156], [52.2465, 21.0140]];
  for (let i = 0; i < route.length - 1; i++) { const [ax, az] = lonlat(...route[i]), [bx, bz] = lonlat(...route[i + 1]), L = Math.hypot(bx - ax, bz - az); for (let d = 0; d < L; d += 18) { const f = d / L, x = ax + (bx - ax) * f, z = az + (bz - az) * f, ux = (bx - ax) / L, uz = (bz - az) / L, y = terrainY(x, z); for (let k = -8; k <= 8; k++) { const sag = 1 - (k / 8) ** 2; pts.push([x - uz * k, y + 7 - sag * 0.8, z + ux * k]); } } }
  const im = new THREE.InstancedMesh(geo, lights, pts.length), mt = new THREE.Matrix4(); pts.forEach((p, i) => { mt.makeTranslation(p[0], p[1], p[2]); im.setMatrixAt(i, mt); }); scene.add(im);
  const [tx, tz] = lonlat(52.2475, 21.0142), ty = terrainY(tx, tz), tree = new THREE.Group(), green = new THREE.MeshStandardMaterial({ color: 0x1a4a2a, roughness: 0.8 });
  for (let i = 0; i < 6; i++) { const c = new THREE.Mesh(new THREE.ConeGeometry(7 - i * 1.05, 5, 16), green); c.position.y = 3 + i * 3.3; tree.add(c); }
  const star = new THREE.Mesh(new THREE.OctahedronGeometry(1.1), new THREE.MeshStandardMaterial({ color: 0xffd400, emissive: 0xffc000, emissiveIntensity: 1.5 })); star.position.y = 23.5; tree.add(star);
  const bl = []; for (let i = 0; i < 160; i++) { const hh = rand(1.5, 21), r = (7 - (hh - 1) / 3.3 * 1.05) * 0.95 * (1 - ((hh - 0.5) % 3.3) / 6); const a = rand(0, 6.28); bl.push([Math.cos(a) * r, hh, Math.sin(a) * r]); }
  const bim = new THREE.InstancedMesh(new THREE.SphereGeometry(0.22, 8, 6), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xff3030, emissiveIntensity: 1.2 }), bl.length); const cc = new THREE.Color();
  bl.forEach((p, i) => { mt.makeTranslation(...p); bim.setMatrixAt(i, mt); bim.setColorAt(i, cc.setHSL(pick([0, 0.12, 0.6, 0.33]), 1, 0.6)); }); tree.add(bim);
  tree.position.set(tx, ty, tz); tree.traverse(o => { if (o.isMesh) o.castShadow = true; }); scene.add(tree); solidCircle(tx, tz, 6.5);
}
function updateSeason(dt) {
  if (!LEAVES) return; const cp = camera.position; LEAVES.visible = !inside && !INTRO && WX.snow < 0.3; if (!LEAVES.visible) return; LEAVES.position.set(cp.x, cp.y - 8, cp.z);
  const A = LEAVES.geometry.attributes.position.array; for (let i = 0; i < A.length; i += 3) { A[i + 1] -= 1.2 * dt; A[i] += Math.sin(simT * 1.5 + i) * 1.4 * dt; A[i + 2] += Math.cos(simT + i) * 0.8 * dt; if (A[i + 1] < 0) A[i + 1] += 20; } LEAVES.geometry.attributes.position.needsUpdate = true;
}

// (A7) budowy z dzwigami, roboty drogowe, korki w godzinach szczytu
const SITES = [];
function craneMesh() {
  const g = new THREE.Group(), y = new THREE.MeshStandardMaterial({ color: 0xf2b705, roughness: 0.5, metalness: 0.3 }), w = new THREE.MeshStandardMaterial({ color: 0xe8e8e8 });
  const H = rand(32, 48); const mast = new THREE.Mesh(new THREE.BoxGeometry(1.6, H, 1.6), y); mast.position.y = H / 2; g.add(mast);
  for (let i = 0; i < H; i += 3) { const x1 = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.08, 0.08), w); x1.position.set(0, i, 0.82); x1.rotation.z = 0.8; g.add(x1); }
  const top = new THREE.Group(); top.position.y = H; g.add(top);
  const jib = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.1, 42), y); jib.position.set(0, 0.6, -15); top.add(jib);
  const cw = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2, 3), new THREE.MeshStandardMaterial({ color: 0x777777 })); cw.position.set(0, 0, 8.5); top.add(cw);
  const cab = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.8, 1.8), w); cab.position.set(1.4, -0.6, 0); top.add(cab);
  const peak = new THREE.Mesh(new THREE.ConeGeometry(0.8, 5, 4), y); peak.position.y = 3.1; top.add(peak);
  const trolleyZ = -rand(10, 30), cable = new THREE.Mesh(new THREE.BoxGeometry(0.05, H * 0.6, 0.05), new THREE.MeshStandardMaterial({ color: 0x222222 })); cable.position.set(0, -H * 0.3, trolleyZ); top.add(cable);
  const load = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 1), new THREE.MeshStandardMaterial({ color: 0x8a5a2a })); load.position.set(0, -H * 0.6, trolleyZ); top.add(load);
  const red = new THREE.Mesh(new THREE.SphereGeometry(0.25, 8, 6), new THREE.MeshStandardMaterial({ color: 0xff2020, emissive: 0xff0000, emissiveIntensity: 2 })); red.position.set(0, 1.3, -36); top.add(red);
  g.traverse(o => { if (o.isMesh) o.castShadow = true; }); g.userData.top = top; return g;
}
function fenceMesh(r) {
  const g = new THREE.Group(), t = textCanvas(256, 64, (gg, w, h) => { gg.fillStyle = '#1a4a8a'; gg.fillRect(0, 0, w, h); gg.fillStyle = '#fff'; gg.font = 'bold 26px Arial'; gg.textAlign = 'center'; gg.fillText('BUDOWA — WSTĘP WZBRONIONY', w / 2, 40); }), m = new THREE.MeshStandardMaterial({ map: t, side: THREE.DoubleSide });
  const n = Math.max(6, Math.round(r * 6.28 / 3.5)); for (let i = 0; i < n; i++) { const a = i / n * 6.283, p = new THREE.Mesh(new THREE.PlaneGeometry(r * 6.283 / n, 2.2), m); p.position.set(Math.cos(a) * r, 1.1, Math.sin(a) * r); p.rotation.y = -a + Math.PI / 2; g.add(p); } return g;
}
function updateSites(dt) {
  if (!POI) return; const pp = playerPos();
  if (!SITES.length) for (const [x, z] of POI.build) SITES.push({ x: x / 10, z: z / 10, obj: null, rot: rand(0, 6), sp: rand(0.04, 0.12) * (Math.random() < 0.5 ? 1 : -1) });
  for (const S of SITES) {
    const d = Math.hypot(S.x - pp.x, S.z - pp.z);
    if (d < 900 && !S.obj) { const g = new THREE.Group(), y = terrainY(S.x, S.z); g.position.set(S.x, y, S.z); const c = craneMesh(); g.add(c); S.top = c.userData.top; if (freeSpot(S.x, S.z)) { const f = fenceMesh(9); g.add(f); solidCircle(S.x, S.z, 9.2); } scene.add(g); S.obj = g; }
    if (S.obj && d < 900) { S.rot += S.sp * dt; S.top.rotation.y = S.rot + Math.sin(simT * 0.1 + S.x) * 0.4; }
  }
}
let ROADWORK = [];
function roadworks() {
  // kilka miejsc z pacholkami i barierka na jezdni (auta je omijaja jak przeszkode)
  const cone = new THREE.Group(), om = new THREE.MeshStandardMaterial({ color: 0xff6a00, roughness: 0.6 }), wm = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x666666 });
  const c1 = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.7, 10), om); c1.position.y = 0.35; cone.add(c1); const c2 = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.16, 0.1, 10), wm); c2.position.y = 0.4; cone.add(c2);
  for (let k = 0; k < 10; k++) { const e = pick(CAR.trafficEdges); if (e[2] > 3) continue; const ax = NX[e[0]], az = NZ[e[0]], bx = NX[e[1]], bz = NZ[e[1]], L = Math.hypot(bx - ax, bz - az); if (L < 30) continue; const ux = (bx - ax) / L, uz = (bz - az) / L, rx = -uz, rz = ux, w = (e[3] || 70) / 10 * 0.25;
    const g = new THREE.Group(); for (let i = 0; i < 6; i++) { const c = cone.clone(); const x = ax + ux * (5 + i * 2.5) + rx * w, z = az + uz * (5 + i * 2.5) + rz * w; c.position.set(x, terrainY(x, z), z); g.add(c); }
    const bar = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.9, 0.12), new THREE.MeshStandardMaterial({ map: textCanvas(128, 48, (gg, ww, hh) => { for (let i = 0; i < 8; i++) { gg.fillStyle = i % 2 ? '#fff' : '#e81010'; gg.beginPath(); gg.moveTo(i * 20 - 10, hh); gg.lineTo(i * 20 + 10, 0); gg.lineTo(i * 20 + 30, 0); gg.lineTo(i * 20 + 10, hh); gg.fill(); } }) }));
    const bx2 = ax + ux * 18 + rx * w, bz2 = az + uz * 18 + rz * w; bar.position.set(bx2, terrainY(bx2, bz2) + 0.7, bz2); bar.rotation.y = headingOf(rx, rz); g.add(bar); scene.add(g); ROADWORK.push(g);
  }
}

// ================= POJAZDY: autobusy, hulajnogi i rowery, taxi, policja, tuning, stacje paliw =================
// (A8) autobusy miejskie (czerwono-zolte jak w Warszawie) jezdzace miedzy przystankami
const BUSES = [];
function busMesh(line) {
  const g = new THREE.Group(), red = new THREE.MeshPhysicalMaterial({ color: 0xc8141e, roughness: 0.35, clearcoat: 0.6 }), yel = new THREE.MeshStandardMaterial({ color: 0xf2c200, roughness: 0.5 }), dark = new THREE.MeshStandardMaterial({ color: 0x182028, roughness: 0.15, metalness: 0.4, emissive: 0xfff0d0, emissiveIntensity: 0.05 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(2.55, 2.4, 12), red); body.position.y = 1.65; g.add(body);
  const skirt = new THREE.Mesh(new THREE.BoxGeometry(2.57, 0.55, 12.02), yel); skirt.position.y = 0.75; g.add(skirt);
  const win = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.1, 11.2), dark); win.position.set(0, 2.05, 0.2); g.add(win); lampMats.push(dark);
  const front = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.6, 0.05), dark); front.position.set(0, 1.9, -6.01); g.add(front);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.3, 9), new THREE.MeshStandardMaterial({ color: 0xd8d8d8 })); roof.position.y = 2.98; g.add(roof);
  const disp = textCanvas(256, 64, (gg, w, h) => { gg.fillStyle = '#111'; gg.fillRect(0, 0, w, h); gg.fillStyle = '#ffa020'; gg.font = 'bold 44px monospace'; gg.textAlign = 'center'; gg.textBaseline = 'middle'; gg.fillText(line, w / 2, h / 2 + 2); });
  const dm = new THREE.MeshStandardMaterial({ map: disp, emissive: 0xffffff, emissiveMap: disp, emissiveIntensity: 1 });
  const d1 = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.35), dm); d1.position.set(0, 2.75, -6.04); d1.rotation.y = Math.PI; g.add(d1);
  const wheels = []; for (const z of [-3.8, 3.2]) for (const s of [-1, 1]) { const w = new THREE.Mesh(WHEEL_GEO, TIRE); w.scale.set(1.35, 1.35, 1.2); w.position.set(s * 1.15, 0.5, z); g.add(w); wheels.push(w); }
  for (const sx of [-0.85, 0.85]) { const hl = new THREE.Mesh(LIGHT_GEO, HEAD_MAT); hl.position.set(sx, 0.85, -6.02); g.add(hl); const tl = new THREE.Mesh(LIGHT_GEO, TAIL_MAT); tl.position.set(sx, 0.9, 6.02); g.add(tl); }
  const doors = []; for (const z of [-4.9, -0.5, 3.8]) { const d = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.0, 1.3), new THREE.MeshStandardMaterial({ color: 0x2a3038, metalness: 0.5, roughness: 0.3 })); d.position.set(1.29, 1.4, z); g.add(d); doors.push(d); }
  g.traverse(o => { if (o.isMesh) o.castShadow = true; }); return { g, wheels, doors };
}
const BUS_LINES = ['175', '128', '160', '180', '111', '507', '116', '222', '520', 'N22'];
function makeBuses() { for (let i = 0; i < (MOBILE ? 2 : 4); i++) { const line = pick(BUS_LINES), b = busMesh(line); const car = { obj: b.g, heading: 0, speed: 0, kind: 'bus', driver: true, stun: 0, wheels: b.wheels, doors: b.doors, def: { name: 'Autobus ZTM ' + line, vmax: 19, acc: 4, steer: 1.0, L: 12, W: 2.55 }, half: 4.6, line, model: 'bus', color: 0xc8141e, roof: 3 }; scene.add(b.g); cars.push(car); BUSES.push(car); placeBus(car); } }
function placeBus(b) {
  if (!POI) return; const pp = playerPos(), near = POI.bus.filter(s => { const d = Math.hypot(s[0] / 10 - pp.x, s[1] / 10 - pp.z); return d > 120 && d < 420; }); if (!near.length) { b.obj.visible = false; b.path = null; return; }
  const s0 = pick(near), n0 = nearestNode(CAR, s0[0] / 10, s0[1] / 10, 60); let path = null;
  for (let k = 0; k < 6 && !path; k++) { const s1 = pick(POI.bus), d = Math.hypot(s1[0] - s0[0], s1[1] - s0[1]) / 10; if (d < 600 || d > 2500) continue; const n1 = nearestNode(CAR, s1[0] / 10, s1[1] / 10, 60); if (n0 < 0 || n1 < 0) continue; const pth = astar(CAR, n0, n1, true); if (pth && pth.length > 6) path = pth; }
  if (!path) { b.obj.visible = false; b.path = null; return; }
  b.path = path; b.pi = 1; b.obj.visible = true; b.stopT = 0; b.stuckT = 0;
  // przystanki na trasie
  b.stops = []; for (let i = 2; i < path.length - 1; i++) { const x = NX[path[i]], z = NZ[path[i]]; for (const s of POI.bus) if (Math.abs(s[0] / 10 - x) < 14 && Math.abs(s[1] / 10 - z) < 14) { if (!b.stops.length || b.stops[b.stops.length - 1].i < i - 3) b.stops.push({ i, name: s[2] }); break; } }
  setCarPos(b, NX[path[0]], NZ[path[0]], headingOf(NX[path[1]] - NX[path[0]], NZ[path[1]] - NZ[path[0]]));
}
function updateBus(b, dt) {
  if (b.kind !== 'bus') return; const pp = playerPos();
  if (INTRO) { b.obj.visible = false; return; }
  if (!b.path || dist2(b.obj.position, pp) > 650 || b.pi >= b.path.length - 1) { b.retry = (b.retry || 0) - dt; if (b.retry > 0) return; b.retry = 3; if (RIDE_BUS !== b) placeBus(b); else if (b.pi >= b.path.length - 1) { leaveBus(); placeBus(b); } return; }
  const p = b.obj.position;
  while (b.pi < b.path.length - 1 && Math.hypot(NX[b.path[b.pi]] - p.x, NZ[b.path[b.pi]] - p.z) < 7) b.pi++;
  const n = b.path[b.pi], diff = wrap(headingOf(NX[n] - p.x, NZ[n] - p.z) - b.heading);
  let thr = Math.abs(diff) > 0.6 ? 0.35 : 0.8, steer = clamp(-diff * 2, -1, 1), hand = false;
  const st = b.stops[0];
  if (st && b.pi >= st.i - 1) { if (b.stopT <= 0) { b.stopT = 7; b.curStop = st.name; } b.stops.shift(); }
  if (b.stopT > 0) { b.stopT -= dt; thr = 0; hand = true; b.doors.forEach(d => d.position.x = 1.29 + 0.15 * Math.min(1, (7 - b.stopT) * 2) * Math.min(1, b.stopT)); if (RIDE_BUS === b && b.stopT < 6.5 && b.stopT > 6.4) { SFX.beep(); showMsg('Przystanek: ' + (b.curStop || ''), 1.6, '#ffa020'); } }
  // nie najezdzaj na auta przed soba
  const f = fwd(b.heading); for (const o of cars) { if (o === b) continue; const dx = o.obj.position.x - p.x, dz = o.obj.position.z - p.z, a = dx * f.x + dz * f.z, s = Math.abs(dx * f.z - dz * f.x); if (a > 0 && a < 11 + b.speed && s < 2.6) { thr = 0; hand = true; } }
  if (!player.car && !RIDE_BUS) { const dx = pp.x - p.x, dz = pp.z - p.z, a = dx * f.x + dz * f.z, s = Math.abs(dx * f.z - dz * f.x); if (a > 0 && a < 9 && s < 2) { thr = 0; hand = true; if (Math.random() < 0.01) SFX.horn(vAt(p.x, p.z)); } }
  if (thr > 0 && Math.abs(b.speed) < 0.5 && b.stopT <= 0) { b.stuckT += dt; if (b.stuckT > 25) placeBus(b); } else b.stuckT = 0;
  driveCar(b, thr, steer, hand, dt, 11);
}
let RIDE_BUS = null;
function rideBus(b) { if (money < 4.4) { showMsg('Bilet: 4,40 zł', 2, '#ff6b5a'); return; } addMoney(-4.4, 'Bilet ZTM'); SFX.beep(); RIDE_BUS = b; player.obj.visible = false; showMsg('Linia ' + b.line + ' — F: wysiądź na przystanku', 2.5, '#ffa020'); }
function leaveBus() { const b = RIDE_BUS; if (!b) return; RIDE_BUS = null; const l = [Math.cos(b.heading), -Math.sin(b.heading)], r = pushOut(b.obj.position.x + l[0] * 2.6, b.obj.position.z + l[1] * 2.6, 0.5); player.obj.position.set(r.x, surfaceY(r.x, r.z), r.z); player.obj.visible = true; }

// (A9) hulajnogi elektryczne i rowery miejskie do wypozyczenia
const RENT = [];
function scooterMesh() {
  const g = new THREE.Group(), m = new THREE.MeshStandardMaterial({ color: pick([0x1aa85a, 0x111111, 0xe8e8e8, 0x2a6ad0]), roughness: 0.4, metalness: 0.4 }), t = new THREE.MeshStandardMaterial({ color: 0x111111 });
  const deck = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 0.75), m); deck.position.y = 0.12; g.add(deck);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.05, 6), m); stem.position.set(0, 0.62, -0.38); stem.rotation.x = -0.12; g.add(stem);
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.03, 0.03), t); bar.position.set(0, 1.12, -0.44); g.add(bar);
  const wheels = []; for (const z of [-0.38, 0.36]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.05, 12), t); w.rotation.z = Math.PI / 2; w.position.set(0, 0.1, z); g.add(w); wheels.push(w); }
  g.traverse(o => { if (o.isMesh) o.castShadow = true; }); return { g, wheels };
}
function updateRentals(dt) {
  if (!POI) return; const pp = playerPos();
  // hulajnogi porozrzucane po chodnikach blisko gracza (jak w prawdziwej Warszawie)
  while (RENT.filter(r => r.type === 'hul').length < (MOBILE ? 4 : 8)) { const s = scooterMesh(); scene.add(s.g); RENT.push({ type: 'hul', ...s, x: 0, z: 0, far: true }); }
  if (!RENT.some(r => r.type === 'rower')) for (let i = 0; i < 6; i++) { const b = bikeMesh(0xd8d8d8); const basket = box3(0.35, 0.2, 0.25, 0x222222); basket.position.set(0, 1.0, -0.62); b.g.add(basket); const plate = box3(0.02, 0.18, 0.5, 0xd8141e); plate.position.set(0.05, 0.62, -0.1); b.g.add(plate); scene.add(b.g); RENT.push({ type: 'rower', ...b, far: true }); }
  for (const r of RENT) {
    if (PLAYER_RIDE && PLAYER_RIDE.r === r) continue;
    if (r.type === 'kuki') { r.g.visible = !INTRO && dist2(r.g.position, pp) < 400; continue; }
    const d = Math.hypot(r.x - pp.x, r.z - pp.z);
    if ((r.far || d > 320) && (r.retry = (r.retry || 0) - dt) <= 0) { r.retry = 1.5 + Math.random();
      let pos = null;
      if (r.type === 'hul') { const w = walkPoint(30, 200); if (w) { const off = rand(1.5, 2.5); pos = [w.x + Math.cos(w.h) * off, w.z - Math.sin(w.h) * off, w.h + rand(-0.6, 0.6)]; } }
      else { const st = POI.bike.filter(s => { const dd = Math.hypot(s[0] / 10 - pp.x, s[1] / 10 - pp.z); return dd > 20 && dd < 300; }); if (st.length) { const s = pick(st), k = RENT.filter(o => o.type === 'rower').indexOf(r); pos = [s[0] / 10 + k * 0.7, s[1] / 10, 0]; } }
      if (pos && freeSpot(pos[0], pos[1])) { r.x = pos[0]; r.z = pos[1]; r.g.position.set(r.x, surfaceY(r.x, r.z), r.z); r.g.rotation.set(r.type === 'hul' && Math.random() < 0.3 ? 0 : 0, pos[2], r.type === 'hul' && Math.random() < 0.25 ? 1.45 : 0); r.g.visible = !INTRO; r.far = false; } else { r.g.visible = false; r.far = true; }
    }
    r.g.visible = !INTRO && !r.far;
  }
}
let PLAYER_RIDE = null;
function startRide(r) {
  const price = r.type === 'kuki' ? 0 : r.type === 'hul' ? 2 : 1; if (money < price) { showMsg('Brak kasy na wypożyczenie', 2, '#ff6b5a'); return; } addMoney(-price, r.type === 'hul' ? 'Hulajnoga' : 'Rower miejski');
  PLAYER_RIDE = { r, t: 0, ph: 0, speed: 0 }; r.g.rotation.z = 0; SFX.beep(); showMsg(r.type === 'hul' ? 'Hulajnoga: 0,50 zł/min' : 'Rower Vetrilo: 0,20 zł/min', 2, '#7ee07e');
  player.poseOver = h => r.type !== 'rower' ? Object.assign(idlePose(h.t, h.seed), { armR: [1.0, 0, 0.15], armL: [1.0, 0, 0.15], elR: [0.3, 0, 0], elL: [0.3, 0, 0], legR: [0.1, 0, 0.05], knR: 0.1, spine: [0.1, 0, 0] }) : ride(h, PLAYER_RIDE ? PLAYER_RIDE.ph : 0, 0.25);
}
function endRide() { const R = PLAYER_RIDE; if (!R) return; PLAYER_RIDE = null; player.poseOver = null; const r = R.r; r.x = player.obj.position.x + 0.8; r.z = player.obj.position.z; r.g.position.set(r.x, surfaceY(r.x, r.z), r.z); const fee = r.type === 'kuki' ? 0 : Math.ceil(R.t / 60 * (r.type === 'hul' ? 0.5 : 0.2) * 100) / 100; if (fee > 0) addMoney(-fee, 'Wypożyczenie'); showMsg(`Koniec jazdy: ${fee.toFixed(2).replace('.', ',')} zł`, 1.6, '#fff'); }
function updatePlayerRide(dt, ax, sprint) {
  const R = PLAYER_RIDE, r = R.r, p = player.obj.position; R.t += dt;
  const vmax = r.type === 'kuki' ? (sprint ? 17 : 13) : r.type === 'hul' ? 7 : (sprint ? 8.5 : 6.5);
  const f = fwd(camYaw), rr = new THREE.Vector3(Math.cos(camYaw), 0, -Math.sin(camYaw)), mv = f.multiplyScalar(ax.y).add(rr.multiplyScalar(ax.x)), l = Math.min(1, mv.length());
  R.speed += ((l > 0.05 ? vmax * l : 0) - R.speed) * Math.min(1, dt * (l > 0.05 ? 1.5 : 2.5));
  if (l > 0.05) player.heading += wrap(headingOf(mv.x, mv.z) - player.heading) * Math.min(1, 4 * dt);
  const ff = fwd(player.heading); p.x += ff.x * R.speed * dt; p.z += ff.z * R.speed * dt;
  const q = pushOut(p.x, p.z, 0.4); if (q.hit && R.speed > 4) { R.speed = 0; endRide(); showMsg('Gleba!', 1.4, '#ff6b5a'); hurtPlayer(10); return; } p.x = q.x; p.z = q.z;
  for (const c of cars) for (const [cx, cz] of carCircles(c)) if (Math.hypot(p.x - cx, p.z - cz) < 1.5) { if (Math.abs(c.speed) > 5) { endRide(); knockPlayer(); hurtPlayer(25); return; } }
  if (waterAt(p.x, p.z) && !onBridge(p.x, p.z, p.y)) { p.x -= ff.x * R.speed * dt * 2; p.z -= ff.z * R.speed * dt * 2; R.speed = 0; }
  p.y += (surfaceY(p.x, p.z, p.y) - p.y) * Math.min(1, 14 * dt); player.obj.rotation.y = player.heading;
  R.ph += R.speed * dt * 1.8;
  const y = p.y; r.g.position.set(p.x, y, p.z); r.g.rotation.set(0, player.heading, clamp(-wrap(headingOf(mv.x, mv.z) - player.heading) * 0.3, -0.3, 0.3) * (l > 0.05 ? 1 : 0)); r.wheels.forEach(w => w.rotation.x -= R.speed * dt / (r.type === 'hul' ? 0.1 : r.type === 'kuki' ? 0.2 : 0.33));
  if (r.type === 'hul') player.model.position.y = 0.17; else if (r.type === 'kuki') player.model.position.y = 0.35; else { player.model.position.y = 0.0; }
  player.mixer.update(dt);
  $('speed').textContent = Math.round(R.speed * 3.6) + ' km/h';
}
function knockPlayer() { player.model.rotation.x = -Math.PI / 2; player.model.position.y = 0.3; setTimeout(() => { player.model.rotation.x = 0; player.model.position.y = 0; }, 1500); }

// (A10) taksowki: znaczki TAXI na czesci aut + taxi na telefon (szybka podroz)
function taxiSign(car) { if (car.taxiSign || car.police || car.model === 'ferrari' || car.model === 'concept') return; const s = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.22, 0.25), new THREE.MeshStandardMaterial({ color: 0xf5c400, emissive: 0xf5c400, emissiveIntensity: 0.4 })); s.position.set(0, (car.roof || 1.4) + 0.12, 0.1); car.obj.add(s); car.taxiSign = s; car.isTaxi = true; }
function callTaxi() {
  const pp = playerPos();
  chat('Taxi Syrenka — tel. 19 19 19', 'Dzień dobry, taxi Syrenka. Dokąd jedziemy? Cena zależy od odległości.', PLACES.slice(0, 9).map(pl => { const [x, z] = lonlat(pl[1], pl[2]), km = Math.hypot(x - pp.x, z - pp.z) / 1000, price = Math.round(8 + km * 3.6); return [`${pl[0]} — ${price} zł`, () => { closeTalk(); if (money < price) { showMsg('Za mało kasy na taxi', 2, '#ff6b5a'); return; } if (player.car) { showMsg('Wysiądź z auta', 1.5, '#fff'); return; } addMoney(-price, 'Taxi'); fadeEl().style.opacity = 1; showMsg('Jedziesz taksówką...', 2, '#f5c400'); setTimeout(() => { const n = nearestNode(PED, x, z, 300); const tx = n >= 0 ? NX[n] : x, tz = n >= 0 ? NZ[n] : z; player.obj.position.set(tx, surfaceY(tx, tz), tz); tod = (tod + km * 0.05) % 24; fadeEl().style.opacity = 0; showMsg(pl[0].toUpperCase(), 2, '#fff'); }, 1200); }]; }).concat([bye('Jednak nie')]));
}

// (A11) policja: syreny, helikopter z reflektorem od 3 gwiazdek, blokady od 4
let HELI = null, sirenT = 0, blockT = 0;
function heliMesh() {
  const g = new THREE.Group(), b = new THREE.MeshStandardMaterial({ color: 0x1a2a6a, roughness: 0.4, metalness: 0.4 }), w = new THREE.MeshStandardMaterial({ color: 0xe8e8e8 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(1.6, 14, 10), b); body.scale.set(1, 0.9, 1.8); g.add(body);
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 6), b); tail.position.set(0, 0.3, 4.5); g.add(tail);
  const st = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.4, 0.8), w); st.position.set(0.25, 0.7, 7.3); g.add(st);
  const rotor = new THREE.Group(); for (let i = 0; i < 4; i++) { const bl = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.05, 6), new THREE.MeshStandardMaterial({ color: 0x111111 })); bl.rotation.y = i * Math.PI / 2; rotor.add(bl); } rotor.position.y = 1.7; g.add(rotor);
  for (const s of [-1, 1]) { const sk = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 3.4), w); sk.position.set(s * 1, -1.6, 0); g.add(sk); }
  const txt = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.5), policjaMat); txt.position.set(1.62, 0, 0); txt.rotation.y = Math.PI / 2; g.add(txt);
  const spot = new THREE.SpotLight(0xffffff, 0, 120, 0.25, 0.5, 1); spot.position.set(0, -1.5, -1); g.add(spot); g.add(spot.target);
  const cone = new THREE.Mesh(new THREE.ConeGeometry(6, 60, 20, 1, true), new THREE.MeshBasicMaterial({ color: 0xfffff0, transparent: true, opacity: 0.08, depthWrite: false, side: THREE.DoubleSide, fog: false })); cone.geometry.translate(0, -30, 0); g.add(cone);
  g.traverse(o => { if (o.isMesh) o.castShadow = true; }); scene.add(g); return { g, rotor, spot, cone, x: 0, z: 0, y: 60 };
}
function updatePoliceExtra(dt) {
  const pp = playerPos(), pol = cars.filter(c => c.kind === 'police');
  sirenT -= dt; if (pol.length && sirenT <= 0) { sirenT = 1.8; const c = pol.reduce((a, b) => dist2(a.obj.position, pp) < dist2(b.obj.position, pp) ? a : b); SFX.siren(vAt(c.obj.position.x, c.obj.position.z, 160) * 0.8); }
  if (stars >= 3 && !inside) {
    if (!HELI) { HELI = heliMesh(); HELI.x = pp.x + 150; HELI.z = pp.z; showMsg('Helikopter policyjny!', 1.6, '#5599ff'); }
    const H = HELI, tx = pp.x + Math.sin(simT * 0.3) * 18, tz = pp.z + Math.cos(simT * 0.3) * 18, k = Math.min(1, dt * 0.6);
    H.x += (tx - H.x) * k; H.z += (tz - H.z) * k; const ty = terrainY(pp.x, pp.z) + 55; H.y += (ty - H.y) * k;
    H.g.position.set(H.x, H.y, H.z); H.g.rotation.y = headingOf(pp.x - H.x, pp.z - H.z) + Math.PI; H.g.rotation.z = Math.sin(simT) * 0.05; H.rotor.rotation.y += dt * 30;
    H.spot.intensity = 3000 * smooth(0.3, 0.8, night); H.spot.target.position.set(0, -60, 0); H.cone.visible = night > 0.4;
    const dx = pp.x - H.x, dz = pp.z - H.z, dy = H.y - pp.y; H.cone.rotation.set(Math.atan2(Math.hypot(dx, dz), dy) * (1), 0, 0); H.cone.lookAt && 0;
    H.cone.quaternion.setFromUnitVectors(V3c(0, -1, 0), V3c(dx, -dy, dz).normalize()).premultiply(H.g.quaternion.clone().invert());
    seenT = 0; if (Math.random() < dt * 0.3) noiseBurst(1.2, 0.08 * vAt(H.x, H.z, 200), 90, 1.5);
  } else if (HELI) { HELI.y += dt * 25; HELI.g.position.y = HELI.y; HELI.rotor.rotation.y += dt * 30; if (HELI.y > 300 || stars === 0) { scene.remove(HELI.g); HELI = null; } }
  // blokady drogowe przed graczem od 4 gwiazdek
  blockT -= dt; if (stars >= 4 && player.car && blockT <= 0 && Math.abs(player.car.speed) > 8) {
    blockT = 25; const f = fwd(player.car.heading), n = nearestNode(CAR, pp.x + f.x * 140, pp.z + f.z * 140, 60);
    if (n >= 0) { const e = (CAR.adj[n] || [])[0]; if (e) { const h = headingOf(NX[e.to] - NX[n], NZ[e.to] - NZ[n]) + Math.PI / 2; for (const s of [-1.6, 1.6]) { const c = makeCar(0xc8ccd2, true, 'octavia'); c.kind = 'parked'; c.block = 40; const r = [Math.cos(h - Math.PI / 2), -Math.sin(h - Math.PI / 2)]; setCarPos(c, NX[n] + r[0] * s * 2.5, NZ[n] + r[1] * s * 2.5, h); c.lights.forEach(l => l.color.setHex(0xff2020)); } showMsg('Blokada policji!', 1.5, '#5599ff'); } }
  }
  for (const c of [...cars]) if (c.block) { c.block -= dt; c.lights[0].color.setHex(Math.sin(simT * 12) > 0 ? 0xff2020 : 0x220000); c.lights[1].color.setHex(Math.sin(simT * 12) > 0 ? 0x000822 : 0x2060ff); if (c.block <= 0 && dist2(c.obj.position, pp) > 80) removeCar(c); }
}

// (A12) tuning w warsztacie u Waldka: lakier, felgi, obnizenie, neony, nitro, tlumik
let GARAGE = null;
function buildTuning() {
  const [x, z] = lonlat(52.2352, 20.9935), n = nearestNode(CAR, x, z, 300); if (n < 0) return;
  const b = beam(0x20c0ff, 50, 4); b.position.set(NX[n], NY[n], NZ[n]); const s = labelSprite('TUNING', '#1a8ad8', '#fff'); s.position.set(NX[n], NY[n] + 9, NZ[n]); scene.add(s);
  GARAGE = { x: NX[n], z: NZ[n], beam: b };
}
const PAINTS = [['Czarny metalik', 0x0f0f12], ['Biała perła', 0xf2f2ee], ['Czerwony Ferrari', 0xc8101a], ['Niebieski Subaru', 0x1a3aa8], ['Zielony British', 0x1a4a2a], ['Pomarańcz Lambo', 0xf07010], ['Fiolet Barbie', 0xc040c0], ['Złoty Dubaj', 0xc9a227], ['Mat wojskowy', 0x4a5a3a]];
function recolor(car, col) {
  const old = car.color; car.obj.traverse(o => { if (!o.isMesh || !o.material || !o.material.color) return; const mats = Array.isArray(o.material) ? o.material : [o.material]; for (const m of mats) if (m.color && (m.color.getHex() === new THREE.Color(old).getHex() || m.userData.paint)) { m.color.setHex(col); m.userData.paint = true; } });
  car.color = col;
}
function applyTune(car, T) {
  if (!T) return; car.tune = Object.assign({}, T);
  if (T.paint !== undefined) recolor(car, T.paint);
  if (T.rims !== undefined) car.wheels.forEach(w => w.traverse(o => { if (o.isMesh && o.material !== TIRE) { o.material = new THREE.MeshStandardMaterial({ color: T.rims, metalness: 0.9, roughness: 0.2 }); } }));
  if (T.low) car.lowY = -0.07;
  if (T.neon !== undefined && !car.neon) { const l = new THREE.PointLight(T.neon, 8, 5); l.position.y = 0.15; car.obj.add(l); const pl = new THREE.Mesh(new THREE.PlaneGeometry((car.def && car.def.W) || 1.8, (car.def && car.def.L) || 4.2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: T.neon, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false })); pl.position.y = 0.03; car.obj.add(pl); car.neon = [l, pl]; }
}
function saveTune(car) { if (!car.owned) return; const gar = garage(); if (!gar.length) return; const last = gar[gar.length - 1]; if (last.m === car.model) { last.t = car.tune; try { localStorage.setItem('gta7_garage', JSON.stringify(gar)); } catch (e) { } } }
function tuningMenu() {
  const car = player.car; if (!car || car.kind === 'bus') return; car.speed = 0; const T = car.tune || (car.tune = {});
  const buy = (price, fn, msg) => () => { if (money < price) { chat('Waldek — Tuning', 'Za mało kasy, szefie. U mnie się płaci z góry.', [['Wróć', tuningMenu], bye()]); return; } addMoney(-price, 'Tuning'); fn(); applyTune(car, T); car.owned = car.owned || false; saveTune(car); SFX.cash(); chat('Waldek — Tuning', msg, [['Coś jeszcze', tuningMenu], bye('Dzięki, Waldek')]); };
  chat('Waldek — Tuning', 'Siema! U Waldka zrobisz z każdego gruchota rakietę. Co robimy?', [
    ['Lakier (2000 zł)', () => chat('Waldek — Tuning', 'Jaki kolor?', PAINTS.map(([nm, c]) => [nm, buy(2000, () => { T.paint = c; }, `${nm}. Wygląda jak z salonu!`)]).concat([['Wróć', tuningMenu]]))],
    ['Felgi (1500 zł)', () => chat('Waldek — Tuning', 'Jakie felgi?', [['Czarne matowe', buy(1500, () => { T.rims = 0x111111; }, 'Czarne felgi. Groźnie!')], ['Chrom', buy(1500, () => { T.rims = 0xe8e8f0; }, 'Chromy błyszczą jak psu jajca.')], ['Złote', buy(1500, () => { T.rims = 0xd4a020; }, 'Złote felgi. Jak u rapera!')], ['Wróć', tuningMenu]])],
    ['Obniżenie (1000 zł)', buy(1000, () => { T.low = true; }, 'Zawieszenie obniżone. Uważaj na progi zwalniające!')],
    ['Neony pod autem (2500 zł)', () => chat('Waldek — Tuning', 'Jaki kolor neonu?', [['Niebieski', buy(2500, () => { T.neon = 0x2080ff; }, 'Neon świeci jak w Szybkich i Wściekłych!')], ['Różowy', buy(2500, () => { T.neon = 0xff30c0; }, 'Różowy neon. Odważnie!')], ['Zielony', buy(2500, () => { T.neon = 0x30ff60; }, 'Zielony jak Żabcia!')], ['Wróć', tuningMenu]])],
    ['Nitro (3000 zł, klawisz N)', buy(3000, () => { T.nitro = 3; }, 'Trzy butle nitro. Wciskasz N i lecisz!')],
    ['Sportowy tłumik (1200 zł)', buy(1200, () => { T.loud = true; }, 'Teraz cała Wola usłyszy, że jedziesz.')],
    ['Silnik +15% (4000 zł)', buy(4000, () => { T.power = (T.power || 0) + 0.15; }, 'Chip zrobiony, koni przybyło!')],
    bye('Na razie nic'),
  ]);
}
let nitroT = 0;
function useNitro() { const c = player.car; if (!c || !c.tune || !c.tune.nitro || nitroT > 0) return; c.tune.nitro--; saveTune(c); nitroT = 2.5; noiseBurst(1, 0.4, 400, 0.5); showMsg('NITRO!', 0.8, '#40c0ff'); }

// (A13) stacje paliw: tankowanie, hot dog, myjnia
const FUEL = [];
const FUEL_BRAND = { Orlen: ['ORLĘN', '#e30613', '#fff'], BP: ['BePe', '#00843d', '#ffd400'], CPN: ['CPN', '#1a3a8a', '#fff'] };
function buildFuel() {
  if (!POI) return;
  for (const [x10, z10, br] of POI.fuel) {
    const x = x10 / 10, z = z10 / 10, B = FUEL_BRAND[br] || FUEL_BRAND.Orlen, y = terrainY(x, z), g = new THREE.Group(); g.position.set(x, y, z);
    const n = nearestNode(CAR, x, z, 80), h = n >= 0 ? headingOf(NX[n] - x, NZ[n] - z) : 0; g.rotation.y = h;
    const white = new THREE.MeshStandardMaterial({ color: 0xf2f2f0 }), col = new THREE.MeshStandardMaterial({ color: B[1], emissive: B[1], emissiveIntensity: 0.2 });
    const roof = new THREE.Mesh(new THREE.BoxGeometry(16, 0.8, 10), white); roof.position.y = 5.2; g.add(roof);
    const band = new THREE.Mesh(new THREE.BoxGeometry(16.1, 0.5, 10.1), col); band.position.y = 5.0; g.add(band); lampMats.push(col);
    const under = new THREE.Mesh(new THREE.PlaneGeometry(15.5, 9.5).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.1 })); under.position.y = 4.78; g.add(under); lampMats.push(under.material);
    for (const px of [-5, 5]) for (const pz of [-3, 3]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.5, 4.8, 0.5), white); p.position.set(px, 2.4, pz); g.add(p); }
    for (const px of [-3.5, 3.5]) { const d = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.7, 0.6), col); d.position.set(px, 0.85, 0); g.add(d); const sc = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.3, 0.62), new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0x30ff60, emissiveIntensity: 0.6 })); sc.position.set(px, 1.35, 0); g.add(sc); }
    const shop = new THREE.Mesh(new THREE.BoxGeometry(12, 3.6, 6), new THREE.MeshStandardMaterial({ color: 0xe8e8e4 })); shop.position.set(0, 1.8, 10); g.add(shop);
    const sw = new THREE.Mesh(new THREE.PlaneGeometry(10, 2.4), new THREE.MeshStandardMaterial({ color: 0x223344, emissive: 0xfff0d0, emissiveIntensity: 0.3 })); sw.position.set(0, 1.5, 6.99); sw.rotation.y = Math.PI; g.add(sw); lampMats.push(sw.material);
    const sign = textCanvas(256, 512, (gg, w, hh) => { gg.fillStyle = B[1]; gg.fillRect(0, 0, w, hh); gg.fillStyle = B[2]; gg.font = 'bold 58px Arial Black, Arial'; gg.textAlign = 'center'; gg.fillText(B[0], w / 2, 90); gg.fillStyle = '#111'; gg.fillRect(20, 150, w - 40, 330); gg.fillStyle = '#30ff60'; gg.font = 'bold 36px monospace'; gg.textAlign = 'left'; [['PB95', '6.49'], ['ON', '6.69'], ['LPG', '3.19']].forEach(([a, b], i) => { gg.fillStyle = '#fff'; gg.fillText(a, 36, 210 + i * 100); gg.fillStyle = '#30ff60'; gg.fillText(b, 140, 210 + i * 100); }); });
    const pyl = new THREE.Mesh(new THREE.BoxGeometry(2, 8, 0.5), new THREE.MeshStandardMaterial({ map: sign, emissive: 0xffffff, emissiveMap: sign, emissiveIntensity: 0.3 })); pyl.position.set(-9.5, 4, -6); g.add(pyl); lampMats.push(pyl.material);
    g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); scene.add(g);
    const L2W = (lx, lz) => { const v = new THREE.Vector3(lx, 0, lz).applyAxisAngle(V3c(0, 1, 0), h); return [x + v.x, z + v.z]; };
    const F = { x, z, name: B[0], shop: L2W(0, 10), shopD: L2W(0, 6.3) }; FUEL.push(F);
    for (const lx of [-4, 0, 4]) { const q = L2W(lx, 10); solidCircle(q[0], q[1], 2.9); }
  }
}
function fuelNear(p, r = 9) { for (const F of FUEL) if (Math.hypot(F.x - p.x, F.z - p.z) < r) return F; return null; }
function updateFuel(dt) {
  const c = player.car; const el = $('fuel'); if (!el) return;
  if (!c || c.kind === 'bus') { el.style.display = 'none'; return; }
  if (c.fuel === undefined) c.fuel = c.owned ? STATE.fuel : rand(0.35, 0.95);
  c.fuel = Math.max(0, c.fuel - Math.abs(c.speed) * dt / 9000); if (c.owned) STATE.fuel = c.fuel;
  c.dirt = Math.min(1, (c.dirt || 0) + Math.abs(c.speed) * dt / 60000 * (1 + WX.wet * 3));
  el.style.display = 'block'; el.firstChild.style.width = (c.fuel * 100) + '%'; el.firstChild.style.background = c.fuel < 0.15 ? '#ff3030' : '#f5c400';
  if (c.fuel <= 0 && Math.random() < dt) showMsg('Brak paliwa!', 1, '#ff6b5a');
}
function refuel() { const c = player.car, need = (1 - c.fuel) * 50, price = Math.ceil(need * 6.49); if (need < 1) { showMsg('Bak pełny', 1.5, '#fff'); return; } if (money < price) { showMsg(`Tankowanie: ${price} zł — za mało kasy`, 2, '#ff6b5a'); return; } addMoney(-price, 'Paliwo'); c.fuel = 1; if (c.owned) STATE.fuel = 1; SFX.cash(); showMsg(`Zatankowano ${need.toFixed(0)} l: ${price} zł`, 2, '#7ee07e'); say('Kasjer', pick(['Coś jeszcze? Hot-dog, kawa, zdrapka?', 'Punkty na kartę zbieramy?', 'Paragon czy faktura?']), 5); }
function carWash() { const c = player.car; if (money < 15) { showMsg('Myjnia: 15 zł', 1.5, '#ff6b5a'); return; } addMoney(-15, 'Myjnia'); c.dirt = 0; fadeEl().style.opacity = 0.7; noiseBurst(3, 0.3, 1500, 0.4); setTimeout(() => { fadeEl().style.opacity = 0; showMsg('Auto lśni!', 1.6, '#7ee07e'); }, 2500); }
function hotdog() { if (money < 7) { showMsg('Hot-dog: 7 zł', 1.5, '#ff6b5a'); return; } addMoney(-7, 'Hot-dog'); hp = Math.min(100, hp + 30); SFX.cash(); say('Łysy', pick(['Mmm, hot-dog z Orlęnu. Smak dzieciństwa.', 'Z podwójnym ketchupem, tak jak lubię.']), 5); showMsg('+30 zdrowia', 1.4, '#7ee07e'); }

// ================= ROZGRYWKA: fabula, telefon, zapis, prace, mieszkanie, kasyno, silownia, wyscigi nocne =================
// (A14) misje fabularne Reggiego (ciag dalszy po intrze)
const STORY = [
  { giver: 'mirek', name: 'Powrót na dzielnicę', intro: 'Wsiadaj, Łysy. Zawieź mnie na Bazar Różyckiego, mam tam spotkanie z gościem od starych dobrych czasów. Szybko, zanim nas ktoś rozpozna.' },
  { giver: 'mirek', name: 'Dług VarsaCoina', intro: 'Pamiętasz Kubę od kryptowalut? Wisi nam 3000 za te twoje VarsaCoiny. Kręci się koło Hali Mirowskiej. Odbierz kasę, zanim zwieje.' },
  { giver: 'bonita', name: 'Skuter Bonity', intro: 'Reggie, jacyś dresiarze zabrali mi skuter spod bloku! Stoją z nim przy Ogrodzie Saskim. Proszę, odzyskaj go, ale nikomu nic nie mów mamie.' },
  { giver: 'dziadek', name: 'Paczka dla Kazia', intro: 'Młody, mam przesyłkę dla starego kumpla, Kazia. Czeka pod Kolumną Zygmunta. Tylko ostrożnie, w środku są moje medale z dawnych lat.' },
  { giver: 'mirek', name: 'Ferrari dla Zdzisia', intro: 'Ostatnia sprawa i jesteśmy kwita. Pan Zdzisiu ma klienta na czerwone Ferrari. Stoi pod Rondem ONZ. Weź je, zgub psy i zawieź do komisu.' },
];
let SM = null;   // aktywna misja fabularna
function storyStart(who) {
  const S = STORY[STATE.story]; if (!S) { chat(VIP[who].name, 'Na razie nie mam nic więcej. Kończy się rozdział pierwszy, Łysy. Ciąg dalszy nastąpi!', [bye()]); return; }
  if (S.giver !== who) { const g = VIP[S.giver]; say(VIP[who].name, `Najpierw pogadaj z ${g.name}. Szuka cię.`); setWaypoint(g.root.position.x, g.root.position.z); return; }
  if (MIS || SM) { showMsg('Najpierw skończ obecne zadanie', 2, '#ff6b5a'); return; }
  chat(VIP[who].name, S.intro, [['Biorę to', () => { closeTalk(); beginStory(STATE.story); }], bye('Może później')], VIP[who].root);
}
function beginStory(i) {
  const S = STORY[i]; showMsg(`MISJA: ${S.name}`, 3, '#f5c400'); SFX.win();
  SM = { i, t: 0, stage: 0, objs: [], beam: beam(0xffd400, 70, 4) }; SM.beam.visible = false;
  MIS = { type: 'story', cleanup() { storyCleanup(false); } };
  const at = (lat, lon) => { const [x, z] = lonlat(lat, lon), n = nearestNode(CAR, x, z, 300); return n >= 0 ? [NX[n], NZ[n]] : [x, z]; };
  if (i === 0) { SM.dest = at(52.2510, 21.0390); SM.time = 240; SM.passenger = VIP.mirek; }
  if (i === 1) { const [x, z] = spotNear(...lonlat(52.2393, 20.9952), 30); const k = mkH('man', 0x6a8aca); hat(k, 0xe0e0e0); k.name = 'Kuba Krypto'; addXN(k, 'story'); placeAt(k, x, z); SM.target = k; SM.dest = [x, z]; k.onHit = () => { if (SM && SM.i === 1) { knockDown(k, 4); SM.stage = 2; say('Kuba Krypto', 'Dobra, dobra! Masz te 3000! Tylko nie bij!'); } return false; }; }
  if (i === 2) { const [x, z] = spotNear(...lonlat(52.2410, 21.0089), 25); SM.dest = [x, z]; SM.gang = [0, 1, 2].map(j => { const m = mkH('man', [0x3a3a44, 0xd8d8de, 0x222222][j]); hat(m, 0x111111); m.name = 'Dresiarz'; m.tough = true; m.dmg = 8; addXN(m, 'story'); placeAt(m, x + j * 1.3, z + 1.5); m.onHit = () => { SM.gang.forEach(g => { if (g.state !== 'down') { g.state = 'fight'; g.timer = 30; } }); }; return m; }); const s = scooterMesh(); s.g.position.set(x, surfaceY(x, z), z); scene.add(s.g); SM.scoot = s; SM.objs.push(s.g); }
  if (i === 3) { SM.dest = (() => { const [x, z] = stareXZ().kolumna; return spotNear(x + 7, z + 7, 6); })(); SM.time = 300; SM.hp0 = hp; const k = mkH('man', 0x8a7a60, { grey: true }); hat(k, 0x3a3a3a); k.name = 'Pan Kazio'; addXN(k, 'story'); placeAt(k, ...SM.dest); SM.kazio = k; }
  if (i === 4) { const [x, z] = at(52.2330, 20.9985); const c = makeCar(0xc8101a, false, 'ferrari'); setCarPos(c, x + 3, z + 3, 0); c.storyCar = true; SM.car = c; SM.dest = [x, z]; }
}
function storyCleanup(ok) {
  if (!SM) return; scene.remove(SM.beam); for (const o of SM.objs) scene.remove(o); if (SM.target) delXN(SM.target); if (SM.kazio) delXN(SM.kazio); if (SM.gang) SM.gang.forEach(delXN);
  if (SM.passenger && SM.passenger.root.parent !== scene) { scene.add(SM.passenger.root); }
  if (SM.passenger) { SM.passenger.root.visible = true; const [x, z] = SM.passenger.home; placeAt(SM.passenger, x, z); }
  $('timer').style.display = 'none'; SM = null; if (!ok) { SFX.lose(); showMsg('MISJA NIEUDANA', 3, '#ff6b5a'); }
}
function storyDone(reward, line) {
  const i = SM.i; storyCleanup(true); MIS = null; STATE.story = i + 1; saveState(); addMoney(reward, 'Misja: ' + STORY[i].name); SFX.win();
  showMsg(`MISJA ZALICZONA! +${reward} zł`, 3.5, '#7ee07e'); if (line) say(line[0], line[1]); sms(STORY[i + 1] ? `${VIP[STORY[i + 1].giver].name}: Łysy, mam dla ciebie sprawę. Wpadnij.` : 'Mirek: Rozdział pierwszy zamknięty. Odpocznij, Łysy.');
  ach('misja' + i, 'Misja: ' + STORY[i].name);
}
function updateStory(dt) {
  if (!SM) return; const pp = playerPos(); SM.t += dt; const B = SM.beam; let goal = null, txt = '';
  if (SM.time) { SM.time -= dt; $('timer').style.display = 'block'; $('timer').textContent = fmtTime(SM.time); if (SM.time <= 0) { endMission(); return; } }
  if (SM.i === 0) {
    const m = SM.passenger;
    if (SM.stage === 0) { goal = [m.root.position.x, m.root.position.z]; txt = 'Podjedź autem po Mirka'; if (player.car && dist2(m.root.position, pp) < 8 && Math.abs(player.car.speed) < 2) { SM.stage = 1; m.root.visible = false; say('Mirek', 'Dobra, jedziemy. Tylko nie po torach, bo wiesz, jak to się ostatnio skończyło.'); } }
    else { goal = SM.dest; txt = 'Zawieź Mirka na Bazar Różyckiego'; if (!player.car) { endMission(); return; } if (Math.random() < dt / 9) say('Mirek', pick(['Stary, ta Praga się zmieniła. Kiedyś tu był tylko bazar i dresy.', 'Pamiętasz, jak Zdzisiu sprzedał nam Poloneza bez silnika?', 'Szybciej, Łysy, gość nie lubi czekać!', 'Patrz na drogę, a nie na laski!'])); if (Math.hypot(SM.dest[0] - pp.x, SM.dest[1] - pp.z) < 15 && Math.abs(player.car.speed) < 3) return storyDone(1500, ['Mirek', 'Dzięki, Łysy. Jak za dawnych lat. Zadzwonię, jak będzie robota.']); }
  }
  if (SM.i === 1) {
    const k = SM.target; goal = [k.root.position.x, k.root.position.z];
    if (SM.stage === 0) { txt = 'Znajdź Kubę Krypto przy Hali Mirowskiej'; k.mixer.update(dt); if (dist2(k.root.position, pp) < 12 && !player.car) { SM.stage = 1; say('Kuba Krypto', 'O kurde, Łysy! Ja... ja nie mam kasy! Spadam!'); } }
    else if (SM.stage === 1) { txt = 'Dogoń Kubę i odbierz dług (E — cios)'; const p = k.root.position, dx = p.x - pp.x, dz = p.z - pp.z, d = Math.hypot(dx, dz) || 1; moveTo(k, p.x + dx / d * 4, p.z + dz / d * 4, d < 10 ? 6.6 : 4.5, dt); k.mixer.update(dt); if (d < 1.1) k.onHit(k); if (d > 150) { endMission(); return; } }
    else if (SM.stage === 2) { k.timer -= dt; if (k.timer <= 0) return storyDone(3000, ['Łysy', 'Kryptowaluty, mówiłem... Inwestycja życia.']); }
  }
  if (SM.i === 2) {
    const alive = SM.gang.filter(g => g.state !== 'down' && g.state !== 'gone' && g.hits < 2);
    SM.gang.forEach(g => { if (g.state === 'fight') fightStep(g, dt); else if (g.state === 'down') { g.timer -= dt; if (g.timer <= 0) { standUp(g); g.state = g.hits >= 2 ? 'gone' : 'fight'; g.timer = 30; if (g.state === 'gone') g.root.visible = false; } } else { faceTo(g, pp.x, pp.z, dt); g.mixer.update(dt); } });
    if (SM.stage === 0) { goal = SM.dest; txt = 'Odbij skuter Bonity od dresiarzy (Ogród Saski)'; if (Math.hypot(SM.dest[0] - pp.x, SM.dest[1] - pp.z) < 10 && !player.car) { SM.stage = 1; say('Dresiarz', 'A ty czego tu, łysy? Skuter nasz! Bierzemy go, chłopaki!'); SM.gang.forEach(g => { g.state = 'fight'; g.timer = 40; }); } }
    else if (SM.stage === 1) { txt = `Pokonaj dresiarzy (zostało: ${alive.length})`; goal = SM.dest; if (!alive.length) { SM.stage = 2; say('Łysy', 'I po balu. Skuter wraca do właścicielki.'); } }
    else if (SM.stage === 2) { goal = [SM.scoot.g.position.x, SM.scoot.g.position.z]; txt = 'Wsiądź na skuter (F) i oddaj go Bonicie'; if (PLAYER_RIDE && PLAYER_RIDE.r.story) SM.stage = 3; }
    else if (SM.stage === 3) { goal = [VIP.bonita.root.position.x, VIP.bonita.root.position.z]; txt = 'Zawieź skuter do Bonity'; if (!PLAYER_RIDE) { SM.stage = 2; } else if (dist2(VIP.bonita.root.position, pp) < 4) { endRide(); SM.scoot.g.visible = false; return storyDone(2000, ['Bonita', 'Reggie! Jesteś najlepszym bratem na świecie! Ale mamie ani słowa.']); } }
  }
  if (SM.i === 3) {
    goal = SM.dest; txt = 'Zawieź paczkę Panu Kaziowi pod Kolumnę Zygmunta (bez bójek!)'; SM.kazio.mixer.update(dt); faceTo(SM.kazio, pp.x, pp.z, dt);
    if (hp < SM.hp0 - 30) { say('Łysy', 'Cholera, paczka oberwała... medale!'); endMission(); return; }
    if (Math.hypot(SM.dest[0] - pp.x, SM.dest[1] - pp.z) < 3 && !player.car) return storyDone(1000, ['Pan Kazio', 'Henio, stary druh! Powiedz mu, że w sobotę gramy w szachy pod Kolumną jak zawsze.']);
  }
  if (SM.i === 4) {
    if (!cars.includes(SM.car)) { endMission(); return; }
    if (SM.stage === 0) { goal = [SM.car.obj.position.x, SM.car.obj.position.z]; txt = 'Ukradnij czerwone Ferrari spod Ronda ONZ'; if (player.car === SM.car) { SM.stage = 1; addStars(3 - stars > 0 ? 3 - stars : 0); say('Łysy', 'Ale bestia! No to jazda, psiarnia już jedzie.'); } }
    else if (SM.stage === 1) { txt = stars ? 'Zgub policję!' : 'Zawieź Ferrari do komisu Pana Zdzisia'; goal = stars ? null : [KOMIS.x, KOMIS.z]; if (player.car !== SM.car) txt = 'Wróć do Ferrari!'; if (!stars && player.car === SM.car && KOMIS && Math.hypot(KOMIS.x - pp.x, KOMIS.z - pp.z) < 25 && Math.abs(player.car.speed) < 3) { const c = SM.car; enterExit(); removeCar(c); return storyDone(8000, ['Pan Zdzisiu', 'Piękna sztuka! Niemiec płakał, jak... no, nieważne. Kasa się zgadza!']); } }
  }
  if (goal) { B.visible = true; B.position.set(goal[0], surfaceY(goal[0], goal[1]), goal[1]); } else B.visible = false;
  SM.goal = goal; if (txt) $('mission').textContent = txt;
}

// (A15) telefon: mapa, kontakty, SMS, bank, taxi, zapis, ustawienia, pogoda, osiagniecia
const SMS = [], BANK = [];
try { const b = JSON.parse(localStorage.getItem('gta7_bank') || '[]'); BANK.push(...b); const s = JSON.parse(localStorage.getItem('gta7_sms') || '[]'); SMS.push(...s); } catch (e) { }
function sms(text) { SMS.unshift([fmtClock(), text]); SMS.length = Math.min(SMS.length, 30); try { localStorage.setItem('gta7_sms', JSON.stringify(SMS)); } catch (e) { } const el = $('smspop'); if (el) { el.textContent = '✉ ' + text; el.style.opacity = 1; clearTimeout(sms.t); sms.t = setTimeout(() => el.style.opacity = 0, 5000); } tone(1400, 0.08, 'sine', 0.06); tone(1800, 0.12, 'sine', 0.06, null, 0.1); }
function fmtClock() { const h = Math.floor(tod), m = Math.floor((tod - h) * 60); return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0'); }
function bankLog(v, why) { if (!v) return; BANK.unshift([fmtClock(), Math.round(v * 100) / 100, why || (v > 0 ? 'Wpłata' : 'Wydatek')]); BANK.length = Math.min(BANK.length, 40); if (Math.random() < 0.2 || Math.abs(v) > 200) try { localStorage.setItem('gta7_bank', JSON.stringify(BANK)); } catch (e) { } }
let PHONE = false;
function phoneOpen(app = 'home') {
  if (INTRO) return; if (document.pointerLockElement) document.exitPointerLock(); PHONE = app; const el = $('phone'), sc = $('phonescr'); el.style.display = 'block'; sc.innerHTML = '';
  const H = (t) => { const h = document.createElement('div'); h.className = 'ph-h'; h.textContent = t; sc.append(h); };
  const B = (label, fn, cls = '') => { const b = document.createElement('button'); b.className = 'ph-b ' + cls; b.innerHTML = label; const go = e => { e.preventDefault(); e.stopPropagation(); fn(); }; b.addEventListener('click', go); b.addEventListener('touchstart', go, { passive: false }); sc.append(b); return b; };
  const T = (html) => { const d = document.createElement('div'); d.className = 'ph-t'; d.innerHTML = html; sc.append(d); };
  if (app === 'home') {
    H(`${fmtClock()} · ${WNAME[WX.cur]} · ${money.toLocaleString('pl-PL')} zł`);
    const g = document.createElement('div'); g.className = 'ph-grid'; sc.append(g);
    for (const [ic, nm, a] of [['🗺️', 'Mapa', 'map'], ['📇', 'Kontakty', 'contacts'], ['✉️', 'SMS', 'sms'], ['🏦', 'Bank', 'bank'], ['🚕', 'Taxi', 'taxi'], ['💾', 'Zapis', 'save'], ['⚙️', 'Ustawienia', 'settings'], ['🌦️', 'Pogoda', 'weather'], ['🏆', 'Osiągnięcia', 'ach'], ['💪', 'Statystyki', 'stats'], ['💼', 'Praca', 'jobs'], ['❓', 'Pomoc', 'help'], ['🎬', 'Intro', 'intro']]) { const b = document.createElement('button'); b.className = 'ph-app'; b.innerHTML = `<span>${ic}</span>${nm}`; const go = e => { e.preventDefault(); e.stopPropagation(); if (a === 'map') { phoneClose(); bigMap(true); } else if (a === 'intro') { phoneClose(); playIntroVideo(true); } else if (a === 'taxi') { phoneClose(); callTaxi(); } else phoneOpen(a); }; b.addEventListener('click', go); b.addEventListener('touchstart', go, { passive: false }); g.append(b); }
  }
  if (app === 'contacts') { H('Kontakty'); for (const id of ['mirek', 'bonita', 'dziadek']) { const n = VIP[id]; if (!n) continue; B(`📞 ${n.name}`, () => { phoneClose(); tone(440, 0.4, 'sine', 0.05); tone(440, 0.4, 'sine', 0.05, null, 0.8); setTimeout(() => { say(n.name, { mirek: 'No siema, Łysy. Wpadnij do mnie, jestem przy Rondzie Dmowskiego. Zaznaczyłem ci na mapie.', bonita: 'Reggie? Jestem pod blokiem przy Hali Mirowskiej. Wpadnij, jak możesz.', dziadek: 'Halo? Kto mówi? A, młody! Jestem jak zawsze pod Żabcią przy Placu Trzech Krzyży.' }[id]); setWaypoint(n.root.position.x, n.root.position.z); }, 1500); }); } B('📞 Pan Zdzisiu (komis)', () => { phoneClose(); say('Pan Zdzisiu', 'Komis Auto-Mirex, słucham! Nowe fury na placu, zapraszam, szefie!'); if (KOMIS) setWaypoint(KOMIS.x, KOMIS.z); }); B('📞 Waldek (tuning)', () => { phoneClose(); say('Waldek', 'Warsztat u Waldka! Przyjeżdżaj, zrobimy ci furę jak z filmu.'); if (GARAGE) setWaypoint(GARAGE.x, GARAGE.z); }); B('📞 Pizza Pepperonka', () => { phoneClose(); if (money < 35) { say('Pizzeria', 'Brak środków na karcie, proszę pana.'); return; } addMoney(-35, 'Pizza'); say('Pizzeria', 'Pizza będzie za 30 minut! A nie, już jest. Smacznego!'); hp = 100; showMsg('Zdrowie: 100', 1.4, '#7ee07e'); }); B('⬅ Wróć', () => phoneOpen()); }
  if (app === 'sms') { H('Wiadomości'); if (!SMS.length) T('Brak wiadomości.'); for (const [t, x] of SMS.slice(0, 15)) T(`<b>${t}</b> ${x}`); B('⬅ Wróć', () => phoneOpen()); }
  if (app === 'bank') { H('Bank Polskiej Kasy'); T(`<div style="font-size:28px;font-weight:bold;color:#2a8a2a">${money.toLocaleString('pl-PL')} zł</div>Konto osobiste: Reggie Vance`); for (const [t, v, w] of BANK.slice(0, 14)) T(`<span style="float:right;color:${v > 0 ? '#2a8a2a' : '#c81e1e'}">${v > 0 ? '+' : ''}${v.toLocaleString('pl-PL')} zł</span>${t} ${w}`); B('⬅ Wróć', () => phoneOpen()); }
  if (app === 'save') { H('Zapis gry'); T('Gra zapisuje się sama co minutę. Możesz też zapisać teraz.'); B('💾 Zapisz teraz', () => { saveGame(); T('Zapisano!'); }); B('🗑 Nowa gra (kasuje postęp)', () => { if (confirm2()) { localStorage.clear(); location.reload(); } }, 'red'); B('⬅ Wróć', () => phoneOpen()); }
  if (app === 'settings') { H('Ustawienia'); const g = GFX(); T('Jakość grafiki (wymaga ponownego uruchomienia):'); for (const [k, nm] of [['low', 'Niska (słaby telefon)'], ['med', 'Średnia'], ['high', 'Wysoka (mocny PC)']]) B((g === k ? '✅ ' : '') + nm, () => { try { localStorage.setItem('gta7_gfx', k); } catch (e) { } location.reload(); }); T(`Głośność efektów: ${Math.round(SFXV * 100)}%`); B('🔉 Ciszej', () => { SFXV = Math.max(0, SFXV - 0.2); saveGfx(); phoneOpen('settings'); }); B('🔊 Głośniej', () => { SFXV = Math.min(1.5, SFXV + 0.2); saveGfx(); phoneOpen('settings'); }); T(`Zasięg widzenia: ${RD} m`); for (const v of [300, 500, 800, 1200, 1800]) B((RD === v ? '✅ ' : '') + v + ' m', () => { RD = v; try { localStorage.setItem('gta7_rd', v); } catch (e) { } lodT = 0; phoneOpen('settings'); }); B((DH ? '✅ ' : '⬜ ') + 'Dalekie horyzonty (całe miasto na horyzoncie)', () => { DH = !DH; try { localStorage.setItem('gta7_dh', DH ? '1' : '0'); } catch (e) { } lodT = 0; phoneOpen('settings'); }); B((renderer.shadowMap.enabled ? '✅ ' : '') + 'Cienie', () => { renderer.shadowMap.enabled = !renderer.shadowMap.enabled; scene.traverse(o => { if (o.material) o.material.needsUpdate = true; }); phoneOpen('settings'); }); B('⬅ Wróć', () => phoneOpen()); }
  if (app === 'weather') { H('Pogoda w Warszawie'); T(`Teraz: <b>${WNAME[WX.cur]}</b>. Pora roku: ${{ winter: 'zima', autumn: 'jesień', summer: 'lato', spring: 'wiosna' }[SEASON]}.`); for (const w of WEATHERS) B(WNAME[w], () => { setWeather(w); phoneOpen('weather'); }); B('⬅ Wróć', () => phoneOpen()); }
  if (app === 'ach') { H('Osiągnięcia'); const A = Object.entries(STATE.ach); T(`Zdobyte: ${A.length} / ${ACH_ALL.length}`); for (const [id, nm] of ACH_ALL) T((STATE.ach[id] ? '🏆 ' : '🔒 ') + nm); B('⬅ Wróć', () => phoneOpen()); }
  if (app === 'stats') { H('Statystyki Łysego'); T(`Zdrowie: ${Math.round(hp)}/100<br>Siła: ${STATE.sila}/10<br>Kondycja: ${STATE.kondycja.toFixed(1)}/10<br>Misje fabularne: ${STATE.story}/${STORY.length}<br>Pistolet: ${STATE.pistol ? 'tak (Q)' : 'nie (Mirek sprzeda)'}<br>Mieszkanie: ${STATE.flat ? 'tak' : 'nie'}`); B('⬅ Wróć', () => phoneOpen()); }
  if (app === 'jobs') { H('Praca dorywcza'); T('Podejdź do znacznika na mapie i wciśnij F:<br>📦 Kurier — Hala Mirowska<br>🍕 Dostawa jedzenia — Nowy Świat<br>🗑 Śmieciarka MPO — Bazar Różyckiego'); for (const J of JOBS) B('📍 ' + J.label, () => { setWaypoint(J.x, J.z); phoneClose(); }); B('⬅ Wróć', () => phoneOpen()); }
  if (app === 'help') { H('Sterowanie'); T('WASD — ruch · Shift — sprint · F — akcja · E — cios/strzał · Q — broń · H — klakson · N — nitro · P — telefon · Tab — mapa · R/M — radio · T — godzina +1 · Spacja — hamulec'); B('⬅ Wróć', () => phoneOpen()); }
}
function confirm2() { return window.confirm('Na pewno skasować cały postęp?'); }
function phoneClose() { PHONE = false; $('phone').style.display = 'none'; }

// (A16) zapis gry
function saveGame() { try { STATE.pos = player.car ? null : [player.obj.position.x, player.obj.position.z]; if (inside) STATE.pos = inside.ret ? [inside.ret[0], inside.ret[1]] : null; STATE.tod = tod; STATE.hp = hp; STATE.wx = WX.cur; saveState(); saveMoney(); localStorage.setItem('gta7_bank', JSON.stringify(BANK)); } catch (e) { } }
function loadGame() { if (STATE.tod !== undefined) tod = STATE.tod; if (STATE.hp) hp = STATE.hp; if (STATE.wx) WX.cur = STATE.wx; if (STATE.pos && !STATE.newGame) { const [x, z] = STATE.pos; if (Number.isFinite(x) && !waterAt(x, z)) { player.obj.position.set(x, surfaceY(x, z), z); } } }
addEventListener('visibilitychange', () => { if (document.hidden && player.obj && !INTRO) saveGame(); });

// osiagniecia (z wczesniejszej listy pomyslow)
const ACH_ALL = [['most', 'Przejedź Most Poniatowskiego 200 km/h'], ['zabcie', 'Odwiedź 10 różnych Żabci'], ['misja0', 'Misja: Powrót na dzielnicę'], ['misja1', 'Misja: Dług VarsaCoina'], ['misja2', 'Misja: Skuter Bonity'], ['misja3', 'Misja: Paczka dla Kazia'], ['misja4', 'Misja: Ferrari dla Zdzisia'], ['taras', 'Wjedź na taras PKiN'], ['metro', 'Przejedź się metrem'], ['wisla', 'Popłyń motorówką po Wiśle'], ['bogacz', 'Zbierz 100 000 zł'], ['kasyno', 'Wygraj w kasynie'], ['sila', 'Siła 10/10'], ['mieszkanie', 'Kup mieszkanie'], ['5gwiazdek', 'Przetrwaj 5 gwiazdek'], ['kurier', 'Zrób 5 dostaw jako kurier']];
function ach(id, name) { if (STATE.ach[id]) return; STATE.ach[id] = name || id; saveState(); const el = $('achpop'); if (el) { el.innerHTML = '🏆 OSIĄGNIĘCIE<br><b>' + ((ACH_ALL.find(a => a[0] === id) || [0, name])[1]) + '</b>'; el.style.opacity = 1; setTimeout(() => el.style.opacity = 0, 4000); } SFX.win(); }
const zabcieSeen = new Set(STATE.zab || []);
function checkAch(dt) {
  if (money >= 100000) ach('bogacz'); if (STATE.sila >= 10) ach('sila'); if (stars >= 5) { checkAch.s5 = (checkAch.s5 || 0) + dt; if (checkAch.s5 > 30) ach('5gwiazdek'); } else checkAch.s5 = 0;
  const pp = playerPos(); if (player.car && Math.abs(player.car.speed) * 3.6 > 200) { const [mx, mz] = lonlat(52.2349, 21.0355); if (Math.hypot(pp.x - mx, pp.z - mz) < 250) ach('most'); }
  if (BOAT) ach('wisla'); if (VIEW) ach('taras');
}

// (A17) prace dorywcze: kurier, dostawa jedzenia, smieciarka
const JOBS = [];
function setupJobs() {
  for (const [type, label, lat, lon, col, letter] of [['kurier', 'Kurier', 52.2393, 20.9970, 0xa06a20, 'P'], ['jedzenie', 'Dostawa jedzenia', 52.2345, 21.0180, 0xe8358a, 'J'], ['smieci', 'Śmieciarka MPO', 52.2512, 21.0378, 0x40a040, 'Ś']]) {
    const [x0, z0] = lonlat(lat, lon), n = nearestNode(CAR, x0, z0, 200); if (n < 0) continue; const x = NX[n], z = NZ[n];
    const b = beam(col, 40, 3); b.position.set(x, NY[n], z); const s = labelSprite(label.toUpperCase(), '#' + col.toString(16).padStart(6, '0'), '#fff'); s.scale.set(7, 1.75, 1); s.position.set(x, NY[n] + 7, z); scene.add(s);
    JOBS.push({ type, label, x, z, letter, bg: '#' + col.toString(16).padStart(6, '0') });
  }
}
let JOB = null;
function startJob(J) {
  if (MIS || SM) { showMsg('Najpierw skończ obecne zadanie', 2, '#ff6b5a'); return; }
  const n = J.type === 'smieci' ? 6 : 5; JOB = { J, left: n, done: 0, earned: 0, time: J.type === 'jedzenie' ? 90 : 240, beam: beam(J.type === 'smieci' ? 0x40ff40 : 0xffd400, 50, 3), stage: J.type === 'jedzenie' ? 'pick' : 'go' };
  MIS = { type: 'job', cleanup() { endJob(); } };
  if (J.type === 'smieci') { const c = makeCar(0xf07a10, false, 'ducato'); c.mpo = true; const t = labelSprite('MPO', '#f07a10', '#fff'); t.scale.set(2, 0.5, 1); t.position.y = 3; c.obj.add(t); setCarPos(c, J.x + 3, J.z + 3, 0); JOB.truck = c; showMsg('Wsiądź do śmieciarki i zbierz 6 kontenerów', 3, '#fff'); }
  else if (J.type === 'kurier') { const s = scooterMesh(); scene.add(s.g); const r = { type: 'hul', ...s, x: J.x + 2, z: J.z + 2, story: false, job: true }; s.g.position.set(r.x, surfaceY(r.x, r.z), r.z); RENT.push(r); JOB.scoot = r; showMsg('Weź hulajnogę albo auto i rozwieź 5 paczek', 3, '#fff'); }
  else showMsg('Odbierz jedzenie z pizzerii i zawieź klientowi', 3, '#fff');
  jobNext();
}
function jobNext() {
  const pp = playerPos(), w = walkPoint(250, 700) || walkPoint(150, 500); if (!w) return; JOB.tx = w.x; JOB.tz = w.z; JOB.beam.position.set(w.x, surfaceY(w.x, w.z), w.z);
  if (JOB.J.type === 'jedzenie') { if (JOB.stage === 'pick') { const s = shopFront(sg => /PIZZ|KEBAB|KAWIAR|PIEKAR/.test(sg[0]), 40, 500) || shopFront(null, 40, 400); if (s) { JOB.tx = s.x; JOB.tz = s.z; JOB.beam.position.set(s.x, surfaceY(s.x, s.z), s.z); } } JOB.time = 90; }
}
function endJob() { if (!JOB) return; scene.remove(JOB.beam); if (JOB.truck && cars.includes(JOB.truck) && player.car !== JOB.truck) removeCar(JOB.truck); if (JOB.scoot) { if (PLAYER_RIDE && PLAYER_RIDE.r === JOB.scoot) endRide(); scene.remove(JOB.scoot.g); RENT.splice(RENT.indexOf(JOB.scoot), 1); } showMsg(`Koniec pracy: ${JOB.done} zleceń, ${JOB.earned} zł`, 3, '#7ee07e'); if (JOB.J.type === 'kurier' && JOB.done >= 5) ach('kurier'); $('timer').style.display = 'none'; JOB = null; }
function updateJob(dt) {
  if (!JOB) return; const pp = playerPos(), J = JOB.J, d = Math.hypot(JOB.tx - pp.x, JOB.tz - pp.z);
  JOB.time -= dt; $('timer').style.display = 'block'; $('timer').textContent = fmtTime(JOB.time);
  if (JOB.time <= 0) { if (J.type === 'jedzenie') { showMsg('Klient anulował zamówienie ★☆☆☆☆', 2, '#ff6b5a'); JOB.stage = 'pick'; jobNext(); JOB.left--; if (JOB.left <= 0) endMission(); return; } endMission(); return; }
  const txt = { kurier: `Kurier: dowieź paczkę (${JOB.left} zostało)`, jedzenie: JOB.stage === 'pick' ? 'Odbierz zamówienie z lokalu' : `Dowieź jedzenie klientowi (napiwek za czas!)`, smieci: JOB.truck && player.car !== JOB.truck ? 'Wsiądź do śmieciarki MPO' : `Zbierz kontenery (${JOB.left} zostało)` }[J.type];
  $('mission').textContent = txt + ' · F przy znaczniku startu = koniec';
  if (J.type === 'smieci' && player.car !== JOB.truck) { JOB.beam.position.set(JOB.truck.obj.position.x, JOB.truck.obj.position.y, JOB.truck.obj.position.z); return; } else if (J.type === 'smieci') JOB.beam.position.set(JOB.tx, surfaceY(JOB.tx, JOB.tz), JOB.tz);
  const slow = !player.car || Math.abs(player.car.speed) < 3;
  if (d < (player.car ? 9 : 3) && slow) {
    if (J.type === 'jedzenie' && JOB.stage === 'pick') { JOB.stage = 'go'; SFX.beep(); say('Kucharz', pick(['Pizza Pepperonka, gorąca! Leć!', 'Kebab na grubym, ostry, dla pana z Mokotowa.', 'Dwie zapiekanki i cola. Klient czeka!'])); jobNext(); JOB.time = 75; JOB.stage = 'go'; const w = walkPoint(250, 600); if (w) { JOB.tx = w.x; JOB.tz = w.z; JOB.beam.position.set(w.x, surfaceY(w.x, w.z), w.z); } return; }
    const pay = J.type === 'kurier' ? 120 : J.type === 'smieci' ? 90 : Math.round(60 + JOB.time * 1.2), stars5 = J.type === 'jedzenie' ? clamp(Math.ceil(JOB.time / 15), 1, 5) : 0;
    addMoney(pay, J.label); JOB.earned += pay; JOB.done++; JOB.left--; SFX.cash();
    showMsg(`+${pay} zł` + (stars5 ? ' ' + '★'.repeat(stars5) + '☆'.repeat(5 - stars5) : ''), 1.6, '#7ee07e');
    say(J.type === 'smieci' ? 'Łysy' : 'Klient', J.type === 'smieci' ? pick(['Fuj, ale to śmierdzi.', 'Kolejny pełny. Kto tyle wyrzuca?']) : pick(['Dziękuję! Szybko poszło.', 'Paczka? Ja nic nie zamawiałem... A, to od teściowej.', 'Wreszcie! Czekam od rana.', 'Ojej, zimne trochę. Ale napiwek się należy.']));
    if (JOB.left <= 0) { endMission(); return; }
    if (J.type === 'jedzenie') { JOB.stage = 'pick'; } jobNext();
  }
}

// (A18) mieszkanie do kupienia i urzadzenia (sklep IKEB)
const FLAT_PRICE = 25000;
const FURN = [['kanapa', 'Kanapa narożna KLIPPAN-ŁYSY', 1800], ['tv', 'Telewizor 65 cali', 3200], ['lozko', 'Łóżko MALMÖ-POLSKA', 1500], ['roslina', 'Fikus w doniczce', 120], ['lampa', 'Lampa stojąca', 260], ['konsola', 'Konsola do gier', 2200], ['plakat', 'Plakat „GTA VII”', 40], ['dywan', 'Dywan z PRL-u', 350], ['lodowka', 'Lodówka pełna Tymbarków', 1900], ['akwarium', 'Akwarium z rybkami', 900]];
function buyFlat(bi) {
  if (money < FLAT_PRICE) { chat('Agent nieruchomości', `Mieszkanie dwupokojowe w tym bloku: ${FLAT_PRICE.toLocaleString('pl-PL')} zł. Brakuje panu ${(FLAT_PRICE - money).toLocaleString('pl-PL')} zł. Kredytu bez zdolności nie damy.`, [bye('Wrócę z kasą')]); return; }
  chat('Agent nieruchomości', `Dwa pokoje, kuchnia, balkon z widokiem na drugi blok. ${FLAT_PRICE.toLocaleString('pl-PL')} zł. Bierze pan?`, [['Biorę!', () => { addMoney(-FLAT_PRICE, 'Mieszkanie'); STATE.flat = { bi, x: inside.ret[0], z: inside.ret[1] }; saveState(); closeTalk(); ach('mieszkanie'); showMsg('KUPIŁEŚ MIESZKANIE!', 3, '#7ee07e'); sms('Agent: Gratulacje zakupu! Klucze pod wycieraczką. Meble kupisz w IKEB przez komputer w mieszkaniu.'); setTimeout(() => { exitBuilding(); setTimeout(() => { const eid = EDGEB.indexOf(bi); if (eid >= 0) enterBuilding(bi, eid); }, 600); }, 800); }], bye('Jeszcze pomyślę')]);
}
function buildMyFlat() {
  const sc = new THREE.Scene(), I = { scene: sc, walk: [[-4, 4, -3, 3]], solid: [], H: 2.7, npcs: [], lines: [], myflat: true, products: null }; sc.background = new THREE.Color(0x101010);
  const S = o => new THREE.MeshStandardMaterial({ roughness: 0.7, ...o }), add = (geo, mat, x, y, z, ry = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.y = ry; m.castShadow = m.receiveShadow = true; sc.add(m); return m; };
  const X = intTextures(); const fl = X.parquet.clone(); fl.needsUpdate = true; fl.repeat.set(4, 3);
  add(new THREE.PlaneGeometry(8, 6).rotateX(-Math.PI / 2), S({ map: fl }), 0, 0, 0); add(new THREE.PlaneGeometry(8, 6).rotateX(Math.PI / 2), S({ color: 0xf4f2ec }), 0, 2.7, 0);
  const wall = S({ color: 0xe8e0d0 }); add(new THREE.PlaneGeometry(8, 2.7), wall, 0, 1.35, -3); add(new THREE.PlaneGeometry(8, 2.7), wall, 0, 1.35, 3, Math.PI); add(new THREE.PlaneGeometry(6, 2.7), wall, -4, 1.35, 0, Math.PI / 2); add(new THREE.PlaneGeometry(6, 2.7), wall, 4, 1.35, 0, -Math.PI / 2);
  const winM = S({ color: 0x9ac0e8, emissive: 0x506080, emissiveIntensity: 0.6 }); add(new THREE.PlaneGeometry(2, 1.3), winM, 0, 1.5, -2.99);
  sc.add(new THREE.AmbientLight(0xffffff, 0.5)); const l = new THREE.PointLight(0xfff0d8, 25, 14); l.position.set(0, 2.5, 0); sc.add(l);
  const F = new Set(STATE.furn); const W = (k, fn) => { if (F.has(k)) fn(); };
  W('kanapa', () => { add(new THREE.BoxGeometry(2.6, 0.45, 0.9), S({ color: 0x4a5a6a }), -1.6, 0.22, 2.4); add(new THREE.BoxGeometry(2.6, 0.5, 0.2), S({ color: 0x4a5a6a }), -1.6, 0.7, 2.8); I.solid.push([-2.9, -0.3, 1.9, 3]); I.sofa = [-1.6, 2.2]; });
  W('tv', () => { const tv = add(new THREE.BoxGeometry(1.6, 0.92, 0.06), S({ color: 0x111111, emissive: 0x3060a0, emissiveIntensity: 1.2 }), -1.6, 1.3, -2.95); I.tv = tv; add(new THREE.BoxGeometry(1.8, 0.45, 0.4), S({ color: 0x3a2a1a }), -1.6, 0.22, -2.75); I.solid.push([-2.5, -0.7, -3, -2.5]); });
  W('lozko', () => { add(new THREE.BoxGeometry(1.6, 0.45, 2.1), S({ color: 0xe8e8f0 }), 3, 0.22, 1.8); add(new THREE.BoxGeometry(1.6, 0.9, 0.1), S({ color: 0x6a4a2a }), 3, 0.45, 2.9); I.solid.push([2.2, 3.9, 0.75, 3]); I.bed = [2.6, 0.5]; });
  W('roslina', () => { add(new THREE.CylinderGeometry(0.2, 0.15, 0.4, 10), S({ color: 0xa05030 }), 3.6, 0.2, -2.6); add(new THREE.SphereGeometry(0.45, 10, 8), S({ color: 0x2a7a3a }), 3.6, 0.9, -2.6); });
  W('lampa', () => { add(new THREE.CylinderGeometry(0.03, 0.03, 1.6, 6), S({ color: 0x222222 }), -3.6, 0.8, 1.2); add(new THREE.ConeGeometry(0.3, 0.35, 12, 1, true), S({ color: 0xfff0c0, emissive: 0xffd080, emissiveIntensity: 1, side: THREE.DoubleSide }), -3.6, 1.7, 1.2); const pl = new THREE.PointLight(0xffc880, 6, 5); pl.position.set(-3.6, 1.6, 1.2); sc.add(pl); });
  W('konsola', () => { add(new THREE.BoxGeometry(0.4, 0.08, 0.3), S({ color: 0x111111, emissive: 0x2060ff, emissiveIntensity: 0.5 }), -1.2, 0.5, -2.7); });
  W('plakat', () => { const t = textCanvas(256, 360, (g, w, h) => { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#f7b267'); gr.addColorStop(1, '#7b2d5e'); g.fillStyle = gr; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 6; g.font = 'bold 80px Impact'; g.textAlign = 'center'; g.strokeText('GTA', w / 2, 140); g.fillText('GTA', w / 2, 140); g.strokeText('VII', w / 2, 230); g.fillText('VII', w / 2, 230); g.font = 'italic 30px serif'; g.fillStyle = '#ffd24a'; g.fillText('San Varsavia', w / 2, 290); }); add(new THREE.PlaneGeometry(0.7, 1), S({ map: t }), 3.98, 1.5, -1, -Math.PI / 2); });
  W('dywan', () => { const t = textCanvas(256, 256, (g, w, h) => { g.fillStyle = '#8a1a1a'; g.fillRect(0, 0, w, h); g.strokeStyle = '#e8c060'; g.lineWidth = 6; for (let i = 0; i < 5; i++) g.strokeRect(10 + i * 22, 10 + i * 22, w - 20 - i * 44, h - 20 - i * 44); }); add(new THREE.PlaneGeometry(2.4, 1.8).rotateX(-Math.PI / 2), S({ map: t }), -1.6, 0.01, 0); });
  W('lodowka', () => { add(new THREE.BoxGeometry(0.7, 1.8, 0.65), S({ color: 0xf0f0f0, metalness: 0.3 }), 3.6, 0.9, -1.3); I.solid.push([3.2, 4, -1.7, -0.9]); I.fridge = [3.0, -1.3]; });
  W('akwarium', () => { add(new THREE.BoxGeometry(1, 0.6, 0.4), S({ color: 0x60a0e0, transparent: true, opacity: 0.5, emissive: 0x2060a0, emissiveIntensity: 0.6 }), 1, 1.0, 2.75); add(new THREE.BoxGeometry(1.05, 0.7, 0.45), S({ color: 0x3a2a1a }), 1, 0.35, 2.75); });
  const desk = add(new THREE.BoxGeometry(1.2, 0.75, 0.6), S({ color: 0x5a3a22 }), 1.2, 0.37, -2.6); add(new THREE.BoxGeometry(0.6, 0.4, 0.04), S({ color: 0x111111, emissive: 0x80c0ff, emissiveIntensity: 0.8 }), 1.2, 1.0, -2.75); I.solid.push([0.6, 1.8, -3, -2.3]); I.pc = [1.2, -1.95];
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.75, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x40ff70, transparent: true, opacity: 0.6 })); ring.position.set(-3.3, 0.02, -2.3); sc.add(ring);
  I.door = { x: -3.3, z: -2.3, ring }; I.spawn = [-2.6, -1.6, Math.PI * 0.75]; I.radio = 'blokowisko'; I.cash = null;
  return I;
}
function ikeaMenu() {
  const have = new Set(STATE.furn); const opts = FURN.filter(([k]) => !have.has(k)).map(([k, nm, pr]) => [`${nm} — ${pr} zł`, () => { if (money < pr) { chat('IKEB.pl', 'Płatność odrzucona. Brak środków.', [['Wróć', ikeaMenu], bye()]); return; } addMoney(-pr, 'IKEB: ' + nm); STATE.furn.push(k); saveState(); SFX.cash(); closeTalk(); showMsg('Dostarczono: ' + nm, 2, '#7ee07e'); const r = inside.ret; exitBuilding(); setTimeout(() => { const eid = EDGEB.indexOf(STATE.flat.bi); if (eid >= 0) enterBuilding(STATE.flat.bi, eid); }, 500); }]);
  chat('IKEB.pl — meble z Polski', opts.length ? 'Wybierz mebel. Dostawa natychmiast, montaż: sam se zmontujesz.' : 'Masz już wszystko! Mieszkanie jak z katalogu.', opts.concat([bye('Zamknij')]));
}
function sleepBed() { fadeEl().style.opacity = 1; setTimeout(() => { tod = 8; hp = 100; saveGame(); fadeEl().style.opacity = 0; showMsg('Dzień dobry! 08:00 · gra zapisana', 2.5, '#fff'); say('Łysy', 'Nowy dzień, nowe problemy.'); }, 1200); }

// (A19) kasyno (automaty, ruletka) i zdrapki w kioskach
function buildCasino(c) {
  const sc = new THREE.Scene(), I = { scene: sc, walk: [[-8, 8, -6, 6]], solid: [], H: 3.5, npcs: [], lines: [], casino: true, products: null }; sc.background = new THREE.Color(0x050005);
  const S = o => new THREE.MeshStandardMaterial({ roughness: 0.6, ...o }), add = (geo, mat, x, y, z, ry = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.y = ry; sc.add(m); return m; };
  const carpet = textCanvas(256, 256, (g, w, h) => { g.fillStyle = '#6a0a1a'; g.fillRect(0, 0, w, h); g.fillStyle = '#c8a040'; for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) { g.beginPath(); g.arc(i * 32 + 16, j * 32 + 16, 5, 0, 7); g.fill(); } }); carpet.wrapS = carpet.wrapT = THREE.RepeatWrapping; carpet.repeat.set(4, 3);
  add(new THREE.PlaneGeometry(16, 12).rotateX(-Math.PI / 2), S({ map: carpet }), 0, 0, 0); add(new THREE.PlaneGeometry(16, 12).rotateX(Math.PI / 2), S({ color: 0x1a0a10 }), 0, 3.5, 0);
  for (const [w, x, z, r] of [[16, 0, -6, 0], [16, 0, 6, Math.PI], [12, -8, 0, Math.PI / 2], [12, 8, 0, -Math.PI / 2]]) add(new THREE.PlaneGeometry(w, 3.5), S({ color: 0x2a0a18 }), x, 1.75, z, r);
  sc.add(new THREE.AmbientLight(0xffd0e0, 1.1)); sc.add(new THREE.HemisphereLight(0xfff0f0, 0x401020, 0.8)); for (const [x, z, c] of [[-4, 0, 0xff40a0], [4, 0, 0x40a0ff], [0, -3, 0xffd040]]) { const l = new THREE.PointLight(c, 30, 12); l.position.set(x, 3, z); sc.add(l); }
  I.slots = []; for (let i = 0; i < 6; i++) { const x = -6 + i * 2.4, m = add(new THREE.BoxGeometry(0.9, 1.7, 0.7), S({ color: 0xc8a040, metalness: 0.7, roughness: 0.3 }), x, 0.85, -5.4); add(new THREE.PlaneGeometry(0.7, 0.45), S({ color: 0x111111, emissive: pick([0xff3060, 0x30ff90, 0x3090ff]), emissiveIntensity: 1.3 }), x, 1.25, -5.04); I.solid.push([x - 0.5, x + 0.5, -6, -5]); I.slots.push([x, -4.6]); }
  const tbl = add(new THREE.CylinderGeometry(1.6, 1.6, 0.85, 24), S({ color: 0x1a5a2a }), 0, 0.42, 1.5); const wheel = add(new THREE.CylinderGeometry(0.55, 0.55, 0.08, 37), S({ color: 0x8a1a1a, emissive: 0x200000 }), 0, 0.9, 1.5); I.wheel = wheel; I.solid.push([-1.7, 1.7, -0.2, 3.2]); I.roulette = [0, -0.6];
  const sign = textCanvas(512, 128, (g, w, h) => { g.fillStyle = '#000'; g.fillRect(0, 0, w, h); g.fillStyle = '#ffd040'; g.font = 'bold 84px Impact'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('KASYNO WARS', w / 2, h / 2); }); add(new THREE.PlaneGeometry(5, 1.25), S({ map: sign, emissive: 0xffffff, emissiveMap: sign, emissiveIntensity: 1 }), 0, 2.7, -5.95);
  const croup = mkH('man', 0x202020); croup.name = 'Krupier'; croup.lines = ['Proszę obstawiać!', 'Kasyno zawsze wygrywa, proszę pana.', 'Czerwone czy czarne?']; croup.root.position.set(0, 0, 3.6); croup.root.rotation.y = 0; sc.add(croup.root); I.npcs.push(croup);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.75, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x40ff70, transparent: true, opacity: 0.6 })); ring.position.set(-7, 0.02, 5); sc.add(ring);
  I.door = { x: -7, z: 5, ring }; I.spawn = [-6, 4, Math.PI * 0.8]; I.radio = 'disco'; I.cash = null; I.ret = [c.x, c.z, 0];
  return I;
}
function miniOpen(html) { if (document.pointerLockElement) document.exitPointerLock(); const el = $('mini'); el.innerHTML = html; el.style.display = 'block'; return el; }
function miniClose() { $('mini').style.display = 'none'; }
const SYM = ['🍒', '🍋', '🔔', '⭐', '7️⃣', '🥟'];
function slotMachine() {
  const el = miniOpen(`<h3>JEDNORĘKI BANDYTA</h3><div id="reels" style="font-size:54px;letter-spacing:12px">🍒🍋🔔</div><div id="slmsg">Stawka: 10 zł · trzy takie same = wygrana</div><button id="slspin">ZAKRĘĆ (10 zł)</button><button id="slx">Odejdź</button>`);
  const spin = () => { if (money < 10) { $('slmsg').textContent = 'Brak kasy!'; return; } addMoney(-10, 'Automat'); let k = 0; const r = [0, 0, 0]; const iv = setInterval(() => { for (let i = 0; i < 3; i++) if (k < 10 + i * 5) r[i] = randi(0, 5); $('reels').textContent = r.map(i => SYM[i]).join(''); tone(600 + k * 20, 0.04, 'square', 0.03); if (++k > 22) { clearInterval(iv); const w = r[0] === r[1] && r[1] === r[2] ? (r[0] === 4 ? 500 : r[0] === 5 ? 300 : 100) : (r[0] === r[1] || r[1] === r[2]) ? 15 : 0; if (w) { addMoney(w, 'Wygrana w kasynie'); SFX.win(); ach('kasyno'); $('slmsg').textContent = `WYGRANA ${w} zł!`; } else { $('slmsg').textContent = 'Nic. Jeszcze raz?'; } } }, 70); };
  el.querySelector('#slspin').onclick = spin; el.querySelector('#slx').onclick = miniClose;
}
function roulette() {
  const bet = (what, amt) => () => { closeTalk(); if (money < amt) { showMsg('Za mało kasy', 1.5, '#ff6b5a'); return; } addMoney(-amt, 'Ruletka'); const n = randi(0, 36), red = [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36].includes(n), col = n === 0 ? 'zielone' : red ? 'czerwone' : 'czarne';
    let t = 0; const iv = setInterval(() => { if (inside && inside.wheel) inside.wheel.rotation.y += 0.4 * (1 - t / 30); if (++t > 30) { clearInterval(iv); let win = 0; if (what === 'red' && red) win = amt * 2; if (what === 'black' && !red && n) win = amt * 2; if (what === 'zero' && n === 0) win = amt * 36; if (what === 'even' && n && n % 2 === 0) win = amt * 2;
      say('Krupier', `${n}, ${col}. ${win ? 'Gratulacje!' : 'Niestety.'}`); if (win) { addMoney(win, 'Ruletka'); SFX.win(); ach('kasyno'); showMsg(`+${win} zł`, 1.6, '#7ee07e'); } } }, 60); };
  chat('Krupier', 'Proszę obstawiać. Minimalna stawka 50 zł.', [['Czerwone (50 zł)', bet('red', 50)], ['Czarne (50 zł)', bet('black', 50)], ['Parzyste (100 zł)', bet('even', 100)], ['Zero (50 zł, x36)', bet('zero', 50)], ['Czerwone (500 zł)', bet('red', 500)], bye('Nie gram')]);
}
function scratchCard() {
  if (money < 10) { showMsg('Zdrapka: 10 zł', 1.5, '#ff6b5a'); return; } addMoney(-10, 'Zdrapka');
  const prizes = [0, 0, 0, 0, 0, 5, 10, 10, 20, 50, 100, 1000], P = Array.from({ length: 9 }, () => pick(prizes)); if (Math.random() < 0.25) { const w = pick([10, 20, 50, 100]); [0, 4, 8].forEach(i => P[i] = w); }
  const el = miniOpen(`<h3>ZDRAPKA „SZCZĘŚCIARZ”</h3><div style="font-size:13px;margin-bottom:6px">Trzy takie same kwoty = wygrywasz tę kwotę. Zdrapuj palcem lub myszą.</div><div style="position:relative;width:240px;height:240px;margin:0 auto"><div id="scgrid" style="display:grid;grid-template-columns:repeat(3,80px);font:bold 24px Arial;color:#c81e1e">${P.map(v => `<div style="height:80px;display:flex;align-items:center;justify-content:center;background:#fff8d0;border:1px solid #c8a040">${v ? v + ' zł' : '✗'}</div>`).join('')}</div><canvas id="sccan" width="240" height="240" style="position:absolute;left:0;top:0;touch-action:none"></canvas></div><div id="scmsg"></div><button id="scx">Gotowe</button>`);
  const cv = el.querySelector('#sccan'), g = cv.getContext('2d'); g.fillStyle = '#b8b8c0'; g.fillRect(0, 0, 240, 240); g.fillStyle = '#888'; g.font = 'bold 20px Arial'; g.textAlign = 'center'; g.fillText('ZDRAP MNIE', 120, 125);
  g.globalCompositeOperation = 'destination-out'; let down = false, done = false;
  const scr = e => { if (!down) return; const r = cv.getBoundingClientRect(), t = e.touches ? e.touches[0] : e; g.beginPath(); g.arc(t.clientX - r.left, t.clientY - r.top, 16, 0, 7); g.fill(); if (!done && Math.random() < 0.05) noiseBurst(0.05, 0.05, 3000, 2); e.preventDefault(); };
  cv.addEventListener('mousedown', () => down = true); cv.addEventListener('touchstart', e => { down = true; scr(e); }, { passive: false }); addEventListener('mouseup', () => down = false); cv.addEventListener('touchend', () => down = false); cv.addEventListener('mousemove', scr); cv.addEventListener('touchmove', scr, { passive: false });
  el.querySelector('#scx').onclick = () => { if (!done) { done = true; const c = {}; P.forEach(v => { if (v) c[v] = (c[v] || 0) + 1; }); const win = Math.max(0, ...Object.entries(c).filter(([, k]) => k >= 3).map(([v]) => +v)); if (win) { addMoney(win, 'Zdrapka'); SFX.win(); showMsg(`Zdrapka: +${win} zł!`, 2, '#7ee07e'); } else showMsg('Zdrapka: nic', 1.5, '#ff6b5a'); } miniClose(); };
}

// (A20) silownia i statystyki (sila, kondycja)
function buildGym(gp) {
  const sc = new THREE.Scene(), I = { scene: sc, walk: [[-7, 7, -5, 5]], solid: [], H: 3.2, npcs: [], lines: [], gym: true, products: null }; sc.background = new THREE.Color(0x0a0a0a);
  const S = o => new THREE.MeshStandardMaterial({ roughness: 0.7, ...o }), add = (geo, mat, x, y, z, ry = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.y = ry; m.castShadow = m.receiveShadow = true; sc.add(m); return m; };
  add(new THREE.PlaneGeometry(14, 10).rotateX(-Math.PI / 2), S({ color: 0x1a1a1c, roughness: 0.95 }), 0, 0, 0); add(new THREE.PlaneGeometry(14, 10).rotateX(Math.PI / 2), S({ color: 0x2a2a2a }), 0, 3.2, 0);
  for (const [w, x, z, r] of [[14, 0, -5, 0], [14, 0, 5, Math.PI], [10, -7, 0, Math.PI / 2], [10, 7, 0, -Math.PI / 2]]) add(new THREE.PlaneGeometry(w, 3.2), S({ color: r === 0 ? 0x8a9aa8 : 0x3a3a40, metalness: r === 0 ? 0.8 : 0, roughness: r === 0 ? 0.1 : 0.8 }), x, 1.6, z, r);
  sc.add(new THREE.AmbientLight(0xffffff, 1.2)); sc.add(new THREE.HemisphereLight(0xffffff, 0x404040, 0.8)); for (const lx of [-4, 0, 4]) { const l = new THREE.PointLight(0xffffff, 30, 14); l.position.set(lx, 3, 0); sc.add(l); }
  const iron = S({ color: 0x222222, metalness: 0.8, roughness: 0.3 });
  for (const x of [-4, 0]) { add(new THREE.BoxGeometry(0.4, 0.45, 1.4), S({ color: 0x111111 }), x, 0.22, -2.5); add(new THREE.CylinderGeometry(0.02, 0.02, 1.8, 8), iron, x, 1.1, -2.9).rotation.z = Math.PI / 2; for (const s of [-1, 1]) add(new THREE.CylinderGeometry(0.22, 0.22, 0.08, 16), iron, x + s * 0.8, 1.1, -2.9).rotation.z = Math.PI / 2; I.solid.push([x - 0.3, x + 0.3, -3.3, -1.8]); }
  for (const x of [3.5, 5.5]) { add(new THREE.BoxGeometry(0.8, 0.25, 1.9), S({ color: 0x222222 }), x, 0.12, 2.8); add(new THREE.BoxGeometry(0.8, 1.2, 0.15), S({ color: 0x333333 }), x, 0.8, 1.9); I.solid.push([x - 0.45, x + 0.45, 1.8, 3.8]); }
  I.bench = [-4, -1.5]; I.tread = [3.5, 1.4];
  const coach = mkH('man', 0x3a3a3a); coach.name = 'Trener Mariusz'; coach.lines = ['Dawaj, dawaj! Jeszcze dwa powtórzenia!', 'Białko, stary, białko! Bez białka nie ma masy.', 'Klata i biceps, reszta to fanaberia.']; coach.root.position.set(0, 0, 2); coach.root.rotation.y = Math.PI; sc.add(coach.root); I.npcs.push(coach);
  const lifter = mkH('man', 0x8a3030); lifter.name = 'Koksu'; lifter.lines = ['Co się patrzysz? Ćwicz!', 'Ja tu codziennie od szóstej.']; lifter.poseOver = h => POSES.lift(h); lifter.root.position.set(-1.5, 0, 0); sc.add(lifter.root); I.npcs.push(lifter);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.75, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x40ff70, transparent: true, opacity: 0.6 })); ring.position.set(-6, 0.02, 4); sc.add(ring);
  I.door = { x: -6, z: 4, ring }; I.spawn = [-5, 3, Math.PI * 0.8]; I.radio = 'rock'; I.cash = null; I.ret = [gp.x, gp.z, 0];
  return I;
}
function workout(kind) {
  const el = miniOpen(`<h3>${kind === 'sila' ? 'WYCISKANIE SZTANGI' : 'BIEŻNIA'}</h3><div>Klikaj / tapaj / wciskaj E jak najszybciej przez 8 sekund!</div><div style="height:26px;background:#333;border-radius:13px;margin:14px 0;overflow:hidden"><div id="wbar" style="height:100%;width:0;background:#f5c400"></div></div><div id="wmsg">Start!</div><button id="wbtn" style="font-size:28px">💪 DAWAJ!</button>`);
  let v = 0, t = 8; const tap = e => { if (e) e.preventDefault(); v += 4.5; tone(300 + v * 3, 0.04, 'square', 0.03); };
  el.querySelector('#wbtn').addEventListener('click', tap); el.querySelector('#wbtn').addEventListener('touchstart', tap, { passive: false }); workout.tap = tap;
  player.poseOver = kind === 'sila' ? (h => POSES.lift(h)) : null;
  const iv = setInterval(() => { t -= 0.1; v = Math.max(0, v - 1.3); $('wbar').style.width = Math.min(100, v) + '%'; $('wmsg').textContent = `${t.toFixed(1)} s`; if (t <= 0) { clearInterval(iv); workout.tap = null; player.poseOver = null; const ok = v > 55; const k = kind; if (ok) { if (k === 'sila') STATE.sila = Math.min(10, STATE.sila + 1); else STATE.kondycja = Math.min(10, STATE.kondycja + 1); saveState(); SFX.win(); } $('wmsg').textContent = ok ? `Brawo! ${k === 'sila' ? 'Siła' : 'Kondycja'}: ${k === 'sila' ? STATE.sila : STATE.kondycja.toFixed(0)}/10` : 'Za słabo! Jeszcze raz.'; say('Trener Mariusz', ok ? 'O, to rozumiem! Rośniesz w oczach!' : 'Słabo, kolego. Mięśnie same nie urosną!'); setTimeout(miniClose, 1800); } }, 100);
}

// (A21) nocne wyscigi uliczne na Wislostradzie (od 21 do 4)
let NIGHT_RACE = null;
function setupNightRace() {
  const [x, z] = lonlat(52.2455, 21.0205), n = nearestNode(CAR, x, z, 200); if (n < 0) return;
  const b = beam(0xff00c0, 60, 4); b.position.set(NX[n], NY[n], NZ[n]); const s = labelSprite('NOCNY WYŚCIG', '#c000a0', '#fff'); s.scale.set(9, 2.2, 1); s.position.set(NX[n], NY[n] + 9, NZ[n]); scene.add(s);
  NIGHT_RACE = { type: 'race', letter: 'N', x: NX[n], z: NZ[n], y: NY[n], node: n, beam: b, sprite: s, bg: '#c000a0', night: true }; MBLIP.push(NIGHT_RACE);
}
function updateNightRace() { if (!NIGHT_RACE) return; const on = tod >= 21 || tod < 4; NIGHT_RACE.beam.visible = NIGHT_RACE.sprite.visible = on; if (on && MBLIP.indexOf(NIGHT_RACE) < 0) MBLIP.push(NIGHT_RACE); if (!on && MBLIP.indexOf(NIGHT_RACE) >= 0) MBLIP.splice(MBLIP.indexOf(NIGHT_RACE), 1); }

// ================= DZWIEK I TECHNIKA: odglosy miasta, silnik, reklamy w radiu, billboardy, mapa, grafika, pad =================
// (A22) odglosy miasta: szum tlumu, golebie, tramwaje, syreny w oddali, ptaki, dzwony w poludnie, deszcz
let AMB = null, ambT = 2, bellsDone = -1;
function ambInit() {
  const a = ac(); if (!a || AMB) return; if (!NBUF) noiseBurst(0.01, 0.0001);
  const mk = (fc, q, type = 'lowpass') => { const s = a.createBufferSource(); s.buffer = NBUF; s.loop = true; const f = a.createBiquadFilter(); f.type = type; f.frequency.value = fc; f.Q.value = q; const g = a.createGain(); g.gain.value = 0; s.connect(f).connect(g).connect(a.destination); s.start(); return g; };
  AMB = { crowd: mk(500, 0.7, 'bandpass'), traffic: mk(180, 0.5), rain: mk(3500, 0.3, 'highpass'), wind: mk(300, 2, 'bandpass') };
}
function updateAmbient(dt) {
  if (!AC || AC.state !== 'running') return; ambInit(); if (!AMB) return;
  const pp = playerPos(), indoor = !!inside || INTRO;
  const crowd = indoor ? 0 : Math.min(1, peds.filter(p => p.root.visible && dist2(p.root.position, pp) < 25).length / 6);
  const traffic = indoor ? 0 : Math.min(1, cars.filter(c => c.kind === 'traffic' && dist2(c.obj.position, pp) < 60).length / 6);
  const set = (g, v) => g.gain.setTargetAtTime(v * SFXV, AC.currentTime, 0.5);
  set(AMB.crowd, crowd * 0.035); set(AMB.traffic, traffic * 0.05); set(AMB.rain, (inside ? 0.25 : 1) * WX.k * (WX.cur === 'rain' || WX.cur === 'storm' ? 0.09 : 0)); set(AMB.wind, indoor ? 0 : (0.008 + 0.03 * WX.grey + (VIEW ? 0.06 : 0)));
  if (indoor) return;
  ambT -= dt; if (ambT <= 0) {
    ambT = rand(3, 8); const r = Math.random(), day = night < 0.5;
    if (day && r < 0.3) SFX.pigeon(0.6);
    else if (day && r < 0.5 && WX.cur === 'clear') { for (let i = 0; i < 3; i++) tone(rand(2800, 4200), 0.08, 'sine', 0.025, rand(3000, 4800), i * 0.12); }
    else if (r < 0.62) SFX.siren(0.18);
    else if (r < 0.75) SFX.horn(0.25);
    else if (!day && r < 0.85) { tone(220, 0.5, 'sine', 0.02, 180); }
  }
  for (const tr of trams) if (tr.obj.visible && tr.v > 2 && dist2(tr.obj.position, pp) < 45 && Math.random() < dt * 0.15) SFX.tram(vAt(tr.obj.position.x, tr.obj.position.z, 60));
  // dzwony kosciolow w poludnie (glosniej na Starowce)
  const hh = Math.floor(tod); if (hh === 12 && bellsDone !== 12) { bellsDone = 12; const v = 0.3 + 0.7 * vAt(...stareXZ().rynek, 800); for (let i = 0; i < 12; i++) { tone(392, 2.2, 'sine', 0.05 * v, 388, i * 1.1); tone(784, 1.4, 'sine', 0.02 * v, null, i * 1.1); } } if (hh !== 12) bellsDone = -1;
}
// (A23) silnik zalezny od obrotow, klakson (H), pisk opon
let ENG = null;
function engineSound(load, thr, boat = false) {
  const a = AC; if (!a || a.state !== 'running') return;
  if (!ENG) { const o1 = a.createOscillator(), o2 = a.createOscillator(), f = a.createBiquadFilter(), g = a.createGain(); o1.type = 'sawtooth'; o2.type = 'square'; f.type = 'lowpass'; f.frequency.value = 900; g.gain.value = 0; o1.connect(f); o2.connect(f); f.connect(g).connect(a.destination); o1.start(); o2.start(); ENG = { o1, o2, f, g, gear: 1 }; }
  const car = player.car, loud = car && car.tune && car.tune.loud ? 1.8 : 1;
  if (load <= 0 && !thr) { ENG.g.gain.setTargetAtTime(0, a.currentTime, 0.2); return; }
  // biegi: obroty rosna, przy zmianie biegu spadaja
  const gears = boat ? [1] : [0, 0.18, 0.34, 0.52, 0.72, 1.01]; let gi = 1; while (gi < gears.length - 1 && load > gears[gi]) gi++;
  const lo = boat ? 0 : gears[gi - 1], hi = boat ? 1 : gears[gi], rpm = clamp((load - lo) / Math.max(0.05, hi - lo), 0, 1);
  if (gi !== ENG.gear) { ENG.gear = gi; if (gi > 1 && thr > 0) noiseBurst(0.08, 0.04 * loud, 500, 1); }
  const base = (boat ? 55 : 38) + rpm * (boat ? 90 : 120) + gi * 6;
  ENG.o1.frequency.setTargetAtTime(base, a.currentTime, 0.05); ENG.o2.frequency.setTargetAtTime(base * 0.5, a.currentTime, 0.05);
  ENG.f.frequency.setTargetAtTime(500 + rpm * 1400 + (thr > 0 ? 600 : 0), a.currentTime, 0.08);
  ENG.g.gain.setTargetAtTime((0.018 + 0.03 * rpm + (thr > 0 ? 0.02 : 0)) * loud * SFXV, a.currentTime, 0.1);
}
let squealT = 0;
function updateCarAudio(dt, ax, brake) {
  const c = player.car; if (!c || inside || INTRO) { if (!BOAT) engineSound(0, 0); return; }
  const vmax = c.def ? c.def.vmax : 42; engineSound(Math.abs(c.speed) / vmax, ax.y);
  squealT -= dt; if (squealT <= 0 && ((brake && Math.abs(c.speed) > 8) || (Math.abs(ax.x) > 0.8 && Math.abs(c.speed) > 18) || (ax.y > 0.9 && Math.abs(c.speed) < 3 && c.lastSp < 1))) { squealT = 0.45; SFX.squeal(0.8); }
  c.lastSp = Math.abs(c.speed);
}
// (A24) reklamy w radiu (parodie) czytane syntezatorem mowy
const ADS = [
  'Orlęn. Paliwo dla prawdziwych mistrzów kierownicy. Teraz z hot-dogiem gratis przy tankowaniu za trzysta złotych.',
  'Żabcia. Zawsze blisko. Czasem za blisko. Otwarte do dwudziestej trzeciej, a w twoich snach całą dobę.',
  'Biedrąnka. Codziennie niskie ceny. Codziennie długie kolejki. Codziennie jedna kasa otwarta.',
  'Komis Auto-Mirex Pana Zdzisia. Niemiec płakał, jak sprzedawał. Ty też zapłaczesz. Ze szczęścia, oczywiście.',
  'Kebab u Mustafy, ulica Złota. Otwarte dwadzieścia cztery godziny. Sos czosnkowy, ostry albo mieszany. Bez pytań.',
  'VarsaCoin. Kryptowaluta przyszłości. Zainwestuj jak Łysy. Uwaga, inwestycja może się skończyć ucieczką przed komornikiem.',
  'Taxi Syrenka, dziewiętnaście dziewiętnaście dziewiętnaście. Jedziemy wszędzie, tylko nie przez Wisłostradę w godzinach szczytu.',
  'Siłownia Masa i Koks. Pierwszy miesiąc za darmo, białko w cenie karnetu, trener Mariusz w gratisie.',
  'IKEB. Meble, które zmontujesz sam. Albo z sąsiadem. Albo wcale.',
  'Warsztat u Waldka. Neony, felgi, nitro. Policja i tak cię złapie, ale przynajmniej w stylu.',
];
let adT = 150, adOn = false;
function updateRadioAds(dt) {
  const audible = !!player.car || (inside && inside.radio);
  if (!audible || INTRO || adOn) return; adT -= dt; if (adT > 0) return; adT = rand(170, 300);
  const txt = pick(ADS); adOn = true; const A = RADIO.audio, v0 = A.volume;
  const nm = $('radioname'); if (nm) { nm.innerHTML = 'REKLAMA<small>' + txt.split('.')[0] + '</small>'; nm.style.opacity = 1; }
  const done = () => { adOn = false; A.volume = v0; if (nm) setTimeout(() => nm.style.opacity = 0, 1500); };
  A.volume = v0 * 0.15;
  if ('speechSynthesis' in window) { try { const u = new SpeechSynthesisUtterance(txt); u.lang = 'pl-PL'; const vs = speechSynthesis.getVoices().filter(v => /pl/i.test(v.lang)); if (vs.length) u.voice = pick(vs); u.rate = 1.08; u.pitch = rand(0.85, 1.15); u.volume = 0.9 * Math.min(1, SFXV); u.onend = done; u.onerror = done; speechSynthesis.speak(u); setTimeout(() => { if (adOn) done(); }, 16000); return; } catch (e) { } }
  setTimeout(done, 6000);
}
// (A25) billboardy i neony z parodiami polskich marek
const BB_ADS = [['ORLĘN', 'Paliwo dla mistrzów', '#e30613', '#fff'], ['Żabcia', 'Zawsze blisko. Nawet za blisko.', '#1e8a3a', '#fff'], ['Biedrąnka', 'Codziennie niskie ceny!', '#d8141e', '#ffd400'], ['Allegrro', 'Kupisz wszystko. Nawet to.', '#ff5a00', '#fff'], ['VarsaCoin', 'Inwestuj jak Łysy!', '#111', '#f5c400'], ['Tymbrak', 'Napój z kapslem mądrości', '#c8102e', '#fff'], ['Pley', 'Zasięg prawie wszędzie', '#5a2aa8', '#fff'], ['Lewia Warszawa', 'Mistrz jest tylko jeden', '#1a7a2a', '#fff'], ['Kebab u Mustafy', '24h · ul. Złota', '#d87a10', '#111'], ['Radio Blokowisko', 'Grają tylko bity', '#222', '#30ff90']];
let BB_TEX = null;
function bbTex(i) { BB_TEX = BB_TEX || []; return BB_TEX[i] || (BB_TEX[i] = textCanvas(512, 256, (g, w, h) => { const [a, b, bg, fg] = BB_ADS[i]; g.fillStyle = bg; g.fillRect(0, 0, w, h); g.fillStyle = 'rgba(255,255,255,0.08)'; for (let k = 0; k < 6; k++) { g.beginPath(); g.arc(rand(0, w), rand(0, h), rand(30, 120), 0, 7); g.fill(); } g.fillStyle = fg; g.textAlign = 'center'; g.font = 'bold 84px Impact, Arial Black'; g.fillText(a, w / 2, 125); g.font = 'bold 34px Arial'; g.fillText(b, w / 2, 195); g.strokeStyle = fg; g.lineWidth = 6; g.strokeRect(8, 8, w - 16, h - 16); })); }
function buildBillboards() {
  const frame = new THREE.MeshStandardMaterial({ color: 0x2a2a2e, metalness: 0.6, roughness: 0.5 }); let n = 0;
  MAP.b.forEach((b, i) => {
    const h = b[0] / 10; if (h < 14 || h > 45 || hashI(i * 13) > 0.07 || n > (MOBILE ? 50 : 140)) return; const r = XY(b[6]); if (r.length < 8) return;
    let best = 0, bi = 0; for (let k = 0; k < r.length / 2 - 1; k++) { const L = Math.hypot(r[k * 2 + 2] - r[k * 2], r[k * 2 + 3] - r[k * 2 + 1]); if (L > best) { best = L; bi = k; } } if (best < 10) return;
    const ax = r[bi * 2], az = r[bi * 2 + 1], bx = r[bi * 2 + 2], bz = r[bi * 2 + 3], mx = (ax + bx) / 2, mz = (az + bz) / 2; let nx = (bz - az) / best, nz = -(bx - ax) / best; if (inRing(r, mx + nx, mz + nz)) { nx = -nx; nz = -nz; }
    const gy = terrainY(mx, mz), W = Math.min(14, best * 0.7), Hh = W * 0.45, k = Math.floor(hashI(i * 31) * BB_ADS.length);
    job(mx, mz, () => {
      const mat = new THREE.MeshStandardMaterial({ map: bbTex(k), emissive: 0xffffff, emissiveMap: bbTex(k), emissiveIntensity: 0.05, roughness: 0.6 }); BB_MATS.push(mat);
      const g = new THREE.Group(); g.position.set(mx - nx * 1.5, gy + h, mz - nz * 1.5); g.rotation.y = headingOf(-nx, -nz) + Math.PI;
      const p = new THREE.Mesh(new THREE.PlaneGeometry(W, Hh), mat); p.position.y = 1.2 + Hh / 2; g.add(p);
      const back = new THREE.Mesh(new THREE.BoxGeometry(W + 0.3, Hh + 0.3, 0.2), frame); back.position.set(0, 1.2 + Hh / 2, -0.12); g.add(back);
      for (const s of [-1, 1]) { const leg = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.4 + Hh, 0.2), frame); leg.position.set(s * W * 0.35, (1.4 + Hh) / 2, -0.3); g.add(leg); }
      g.traverse(o => { if (o.isMesh) o.castShadow = true; }); scene.add(g);
    }); n++;
  });
}
const BB_MATS = [];
// neony 24h / KEBAB nad sklepami (pula przestawiana blisko gracza)
const NEONS = [];
function neonTex(t, c) { return textCanvas(256, 96, (g, w, h) => { g.fillStyle = '#000'; g.fillRect(0, 0, w, h); g.shadowColor = c; g.shadowBlur = 18; g.strokeStyle = c; g.lineWidth = 5; g.font = 'bold 60px Arial Black, Impact'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.strokeText(t, w / 2, h / 2); g.fillStyle = '#fff'; g.fillText(t, w / 2, h / 2); }); }
function updateNeons(dt) {
  if (!SHOPS) return; const pp = playerPos();
  if (!NEONS.length) for (let i = 0; i < (MOBILE ? 6 : 14); i++) { const m = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.9), new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false })); m.visible = false; scene.add(m); NEONS.push({ m, x: 1e9, z: 1e9 }); }
  for (const N of NEONS) {
    if (Math.hypot(N.x - pp.x, N.z - pp.z) > 220) { const s = shopFront(sg => /KEBAB|MONOPOL|24|PIZZ|Żabcia|KANTOR|LOMBARD|KASYN|KLUB|BAR/.test(sg[0]), 30, 200); if (!s) continue; const t = /KEBAB/.test(s.sign[0]) ? ['KEBAB', '#ff3070'] : /MONOPOL/.test(s.sign[0]) ? ['24h', '#30a0ff'] : /PIZZ/.test(s.sign[0]) ? ['PIZZA', '#ff8a20'] : /Żabcia/.test(s.sign[0]) ? ['OTWARTE', '#30ff70'] : ['OPEN', pick(['#ff30c0', '#30e0ff'])]; N.m.material.map = neonTex(...t); N.m.material.needsUpdate = true; N.x = s.x; N.z = s.z; N.m.position.set(s.x - s.nx * 1.4, terrainY(s.x, s.z) + 3.9, s.z - s.nz * 1.4); N.m.rotation.y = headingOf(s.nx, s.nz) + Math.PI; N.ph = Math.random() * 6; }
    N.m.visible = !inside && !INTRO && night > 0.35; N.m.material.opacity = (Math.sin(simT * 7 + N.ph) > -0.9 ? 1 : 0.2) * smooth(0.35, 0.7, night);
  }
  for (const m of BB_MATS) m.emissiveIntensity = 0.05 + 0.9 * smooth(0.35, 0.8, night);
}

// (A26) duza mapa (Tab), punkt docelowy i trasa GPS na minimapie
let WAYPOINT = null, GPS = null, gpsT = 0;
function setWaypoint(x, z) { WAYPOINT = [x, z]; gpsT = 0; GPS = null; showMsg('Cel zaznaczony na mapie', 1.2, '#c060ff'); }
function bigMap(on) {
  const el = $('bigmap'); if (!on) { el.style.display = 'none'; return; } if (INTRO) return;
  if (document.pointerLockElement) document.exitPointerLock(); el.style.display = 'block'; const cv = $('bigcv'), W = cv.width = Math.min(innerWidth, 1400), H = cv.height = Math.min(innerHeight, 1000), g = cv.getContext('2d');
  const pp = playerPos(), sc = Math.min(W / (BX1 - BX0), H / (BZ1 - BZ0)) * (bigMap.zoom || 2.2);
  let cx = bigMap.cx ?? pp.x, cz = bigMap.cz ?? pp.z;
  const draw = () => {
    g.fillStyle = '#2a332b'; g.fillRect(0, 0, W, H); g.setTransform(sc, 0, 0, sc, W / 2 - cx * sc, H / 2 - cz * sc); g.drawImage(mapImg, BX0, BZ0, BX1 - BX0, BZ1 - BZ0);
    const ic = (x, z, t, bg, r = 11) => { g.save(); g.setTransform(1, 0, 0, 1, 0, 0); const X = W / 2 + (x - cx) * sc, Y = H / 2 + (z - cz) * sc; g.fillStyle = bg; g.beginPath(); g.arc(X, Y, r, 0, 7); g.fill(); g.strokeStyle = '#000'; g.lineWidth = 2; g.stroke(); g.fillStyle = '#fff'; g.font = 'bold 12px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, X, Y + 1); g.restore(); };
    for (const st of METRO) ic(st.x, st.z, 'M', st.line === 1 ? '#1a4aa8' : '#c8102e', 9);
    for (const F of FUEL) ic(F.x, F.z, '⛽', '#e30613', 9);
    if (POI) { for (const gp of POI.gym) ic(gp[0] / 10, gp[1] / 10, '💪', '#555', 7); for (const c of POI.casino) ic(c[0] / 10, c[1] / 10, '$', '#c8a040', 8); }
    for (const J of JOBS) ic(J.x, J.z, J.letter, J.bg); for (const b of MBLIP) ic(b.x, b.z, b.letter, b.bg);
    for (const n of Object.values(VIP)) ic(n.root.position.x, n.root.position.z, n.letter, n.col);
    if (KOMIS) ic(KOMIS.x, KOMIS.z, 'K', '#1e5ad8'); if (GARAGE) ic(GARAGE.x, GARAGE.z, '🔧', '#1a8ad8'); if (STATE.flat) ic(STATE.flat.x, STATE.flat.z, '🏠', '#2a8a2a'); if (PKIN) ic(PKIN.x, PKIN.z, '🗼', '#7a40c0');
    if (STASH && STASH.mesh.visible) ic(STASH.x, STASH.z, '$', '#9a40d0');
    if (WAYPOINT) ic(WAYPOINT[0], WAYPOINT[1], '✚', '#c060ff', 13);
    ic(pp.x, pp.z, '▲', '#fff', 10);
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(0, 0, W, 34); g.fillStyle = '#fff'; g.font = 'bold 15px Arial'; g.fillText('MAPA SAN VARSAVII — kliknij, żeby ustawić cel · kółko/+/- zoom · przeciągnij · Tab/Esc zamknij', 12, 22);
  };
  draw(); bigMap.redraw = draw;
  let drag = null, moved = false;
  cv.onmousedown = e => { drag = [e.clientX, e.clientY, cx, cz]; moved = false; };
  cv.onmousemove = e => { if (!drag) return; cx = drag[2] - (e.clientX - drag[0]) / sc; cz = drag[3] - (e.clientY - drag[1]) / sc; moved = moved || Math.hypot(e.clientX - drag[0], e.clientY - drag[1]) > 5; bigMap.cx = cx; bigMap.cz = cz; draw(); };
  cv.onmouseup = e => { if (!moved) { const r = cv.getBoundingClientRect(); setWaypoint(cx + (e.clientX - r.left - W / 2) / sc, cz + (e.clientY - r.top - H / 2) / sc); draw(); } drag = null; };
  cv.ontouchstart = e => { const t = e.touches[0]; drag = [t.clientX, t.clientY, cx, cz]; moved = false; e.preventDefault(); };
  cv.ontouchmove = e => { const t = e.touches[0]; cx = drag[2] - (t.clientX - drag[0]) / sc; cz = drag[3] - (t.clientY - drag[1]) / sc; moved = moved || Math.hypot(t.clientX - drag[0], t.clientY - drag[1]) > 8; bigMap.cx = cx; bigMap.cz = cz; draw(); e.preventDefault(); };
  cv.ontouchend = e => { if (!moved && drag) { const r = cv.getBoundingClientRect(); setWaypoint(cx + (drag[0] - r.left - W / 2) / sc, cz + (drag[1] - r.top - H / 2) / sc); draw(); } drag = null; };
  cv.onwheel = e => { bigMap.zoom = clamp((bigMap.zoom || 2.2) * (e.deltaY < 0 ? 1.2 : 0.83), 1, 12); bigMap(true); e.preventDefault(); };
}
function updateGPS(dt) {
  const goal = WAYPOINT || (SM && SM.goal) || null; if (!goal) { GPS = null; return; }
  const pp = playerPos(); if (WAYPOINT && Math.hypot(WAYPOINT[0] - pp.x, WAYPOINT[1] - pp.z) < 15) { WAYPOINT = null; GPS = null; showMsg('Jesteś na miejscu', 1.2, '#c060ff'); return; }
  gpsT -= dt; if (gpsT > 0) return; gpsT = 2.5;
  const G = player.car ? CAR : PED, a = nearestNode(G, pp.x, pp.z, 120), b = nearestNode(G, goal[0], goal[1], 300); if (a < 0 || b < 0) { GPS = null; return; }
  const path = astar(G, a, b, !!player.car); GPS = path ? path.map(n => [NX[n], NZ[n]]) : null;
}
function drawGPS(dot) {
  if (GPS && GPS.length > 1) { mm.strokeStyle = '#c060ff'; mm.lineWidth = 7; mm.lineCap = 'round'; mm.lineJoin = 'round'; mm.globalAlpha = 0.85; mm.beginPath(); mm.moveTo(GPS[0][0], GPS[0][1]); for (const [x, z] of GPS) mm.lineTo(x, z); mm.stroke(); mm.globalAlpha = 1; }
  if (WAYPOINT) dot(WAYPOINT[0], WAYPOINT[1], 10, '#c060ff');
}

// (A27) ustawienia grafiki (niska / srednia / wysoka)
function GFX() { try { return localStorage.getItem('gta7_gfx') || (MOBILE ? 'med' : 'high'); } catch (e) { return 'high'; } }
function saveGfx() { try { localStorage.setItem('gta7_sfxv', SFXV); } catch (e) { } }
try { const v = parseFloat(localStorage.getItem('gta7_sfxv')); if (Number.isFinite(v)) SFXV = v; } catch (e) { }

// (A28) sterowanie padem (Xbox / PlayStation, Gamepad API)
const PAD = { x: 0, y: 0, rx: 0, gas: 0, brake: 0, sprint: false, hand: false, prev: [] };
function pollPad() {
  const gp = navigator.getGamepads ? [...navigator.getGamepads()].find(g => g && g.connected) : null; if (!gp) { PAD.on = false; return; }
  PAD.on = true; const dz = v => Math.abs(v) < 0.15 ? 0 : v, b = i => gp.buttons[i] && (gp.buttons[i].pressed || gp.buttons[i].value > 0.5), bv = i => gp.buttons[i] ? gp.buttons[i].value : 0;
  PAD.x = dz(gp.axes[0] || 0); PAD.y = -dz(gp.axes[1] || 0); PAD.rx = dz(gp.axes[2] || 0); PAD.gas = bv(7); PAD.brake = bv(6);
  PAD.sprint = b(1) && !player.car; PAD.hand = b(1) && !!player.car;
  const press = i => b(i) && !PAD.prev[i];
  if (press(0)) { if (talk && talk.opts && talk.opts.length) talk.opts[0][1](); else action(); }
  if (press(2)) playerAttack(); if (press(3)) toggleWeapon(); if (press(4)) radioNext(1); if (press(5)) honk();
  if (press(8)) bigMap($('bigmap').style.display !== 'block'); if (press(9)) PHONE ? phoneClose() : phoneOpen();
  if (press(12) && talk && talk.opts) talk.opts[0] && 0; if (press(13) && talk) closeTalk();
  PAD.prev = gp.buttons.map((_, i) => b(i));
  if (PAD.rx) { camYaw -= PAD.rx * 0.045; camDragT = 1.5; }
}
function honk() { if (player.car) { SFX.horn(1); for (const pd of peds) if (dist2(pd.root.position, player.car.obj.position) < 8 && pd.state === 'walk') { pd.state = 'flee'; pd.timer = 1.5; playAnim(pd, 'Run'); } } }
function toggleWeapon() {
  if (!STATE.pistol) { showMsg('Nie masz broni (Mirek sprzeda)', 1.5, '#fff'); return; } armed = !armed;
  if (!gunMesh) { gunMesh = new THREE.Group(); const b = box3(0.04, 0.12, 0.2, 0x111111, 0.3); b.position.set(0, -0.08, -0.06); gunMesh.add(b); const gr = box3(0.035, 0.1, 0.05, 0x1a1a1a); gr.position.set(0, -0.14, 0.02); gunMesh.add(gr); addProp(player, 'handR', gunMesh, 0, -0.02, 0); gunMesh.add(muzzle); muzzle.position.set(0, -0.08, -0.2); }
  if (!FP_GUN) FP_GUN = makeFpGun(); FP_GUN.visible = armed; gunMesh.visible = false; player.poseOver = armed ? ((h, d2) => Object.assign(animPose(h, player.cur, d2), { armR: [0.3, 0, 0.05], elR: [0.4, 0, 0] })) : null;
  showMsg(armed ? 'Pistolet' : 'Pięści', 0.9, '#fff');
}

// ================= polaczenie rozszerzen z gra =================
setTimeout(() => { const h = $('help'); if (h) h.classList.add('hide'); }, 12000);
addEventListener('keydown', e => { if (e.code === 'F1') { e.preventDefault(); $('help').classList.toggle('hide'); } });
function uiOpen() { return !!PHONE || $('bigmap').style.display === 'block' || $('mini').style.display === 'block'; }
function extInit() {
  buildStare(); buildPKiN(); buildRiver(); buildMetro(); buildFuel(); buildTuning(); buildSeason(); roadworks(); buildBillboards();
  makeVIPs(); setupJobs(); setupNightRace(); makeBuses();
  for (let i = 0; i < (MOBILE ? 2 : 4); i++) benchPool('sitter', () => randomPairNPC(), Math.random() < 0.4 ? 2 : 1);
  benchPool('babcia', () => mkH(HUM.woman ? 'woman' : 'man', pick([null, 0xd8c8e8, 0xc8d8e8]), { grey: true }), 2);
  for (let i = 0; i < (MOBILE ? 1 : 3); i++) pairPool(false);
  for (let i = 0; i < (MOBILE ? 2 : 4); i++) osiedlePool();
  for (let i = 0; i < (MOBILE ? 1 : 3); i++) kukiPool();
  pairPool(true); dresPool(); mafiaPool(); kibicePool(); turysciPool(); queuePool(); buskerPool(); beggarPool(); flyerPool();
  for (let i = 0; i < (MOBILE ? 2 : 4); i++) cyclistPool();
  for (let i = 0; i < 2; i++) makeCop();
  for (const c of cars) if (c.kind === 'traffic' && Math.random() < 0.12) taxiSign(c);
  scene.add(muzzle);
  WX.cur = STATE.wx || seasonWeather();
  loadGame();
  if (POI && !POI.casinoSet) POI.casinoSet = true;
}
// akcja F na zewnatrz (wazniejsze niz auta)
function extAction() {
  const pp = playerPos();
  if (VIEW) return { text: 'Zjedź na dół', fn: () => { fadeEl().style.opacity = 1; setTimeout(() => { VIEW = null; fadeEl().style.opacity = 0; }, 300); } };
  if (RIDE_BUS) return Math.abs(RIDE_BUS.speed) < 1 ? { text: 'Wysiądź z autobusu', fn: leaveBus } : { text: 'Jedziesz autobusem ' + RIDE_BUS.line, fn: () => { }, quiet: false };
  if (BOAT) return { text: 'Zejdź na brzeg', fn: () => boardBoat(null) };
  if (PLAYER_RIDE) return { text: 'Zsiądź', fn: endRide, quiet: true };
  if (player.car) {
    const c = player.car, slow = Math.abs(c.speed) < 3;
    if (GARAGE && slow && Math.hypot(GARAGE.x - pp.x, GARAGE.z - pp.z) < 10) return { text: 'Warsztat u Waldka — tuning', fn: tuningMenu };
    const F = fuelNear(pp, 10); if (F && slow) return { text: `${F.name}: tankowanie / myjnia`, fn: () => chat(F.name, `Stacja ${F.name}. Benzyna 6,49 zł/l. Bak: ${Math.round((c.fuel ?? 1) * 100)}%.`, [['Zatankuj do pełna', () => { closeTalk(); refuel(); }], ['Myjnia automatyczna (15 zł)', () => { closeTalk(); carWash(); }], bye('Jedziemy')]) };
    if (JOB && JOB.J && Math.hypot(JOB.J.x - pp.x, JOB.J.z - pp.z) < 9 && slow) return { text: 'Zakończ pracę', fn: () => endMission() };
    for (const J of JOBS) if (!JOB && !MIS && Math.hypot(J.x - pp.x, J.z - pp.z) < 9 && slow) return { text: 'Zacznij pracę: ' + J.label, fn: () => startJob(J) };
    return null;
  }
  const p = player.obj.position, near = (o, r) => o && o.root && o.root.visible && dist2(o.root.position, p) < r;
  if (TASK_SPR.visible && TASK_SPR.userData.pd && near(TASK_SPR.userData.pd, 2.6)) { const pd = TASK_SPR.userData.pd; return { text: 'Porozmawiaj z przechodniem (!)', fn: () => offerTask(pd) }; }
  for (const [id, n] of Object.entries(VIP)) if (near(n, 2.6)) return { text: 'Porozmawiaj: ' + n.name, fn: () => vipTalk(id) };
  if (ANGRY && near(ANGRY.n, 2.6) && ANGRY.n.state === 'idle') { const n = ANGRY.n; return { text: 'Pogadaj z kierowcą', fn: () => chat('Kierowca', 'No i co teraz? Kto mi za to zapłaci?!', [['Przepraszam, dam 300 zł', () => { closeTalk(); if (money >= 300) { addMoney(-300, 'Stłuczka'); say('Kierowca', 'No dobra... Ale następnym razem patrz na drogę!'); ANGRY.t = 2; } else { say('Kierowca', 'Nie masz kasy?! To dostaniesz w zęby!'); n.state = 'fight'; n.timer = 10; } }], ['Spadaj, dziadu', () => { closeTalk(); say('Kierowca', 'Co powiedziałeś?!'); n.state = 'fight'; n.timer = 12; }], bye('Uciekam')], n.root) }; }
  for (const P of POOL) { if (!P.on) continue; const m = P.members[0];
    if (P.kind === 'zebrak' && near(m, 2.4)) return { text: 'Daj Panu Zbyszkowi 2 zł', fn: beggarGive };
    if (P.kind === 'ulotki' && near(m, 2.4) && m.state === 'idle') return { text: 'Weź ulotkę', fn: takeFlyer };
    if (P.kind === 'muzyk' && near(m, 3) && m.state === 'idle') return { text: 'Wrzuć grajkowi 5 zł', fn: () => { if (money < 5) return; addMoney(-5, 'Grajek'); SFX.coin(); say('Grajek', pick(['Dzięki, szefie! Następny kawałek dla ciebie!', 'Bóg zapłać! Zagram coś na życzenie.', 'Masz gust, człowieku.'])); } };
    if (P.kind === 'turysci' && near(m, 3) && !P.asked) return { text: 'Zrób turystom zdjęcie', fn: () => { P.asked = true; SFX.shutter(); const f = $('iflash'); f.style.transition = 'none'; f.style.opacity = 0.8; setTimeout(() => { f.style.transition = 'opacity .4s'; f.style.opacity = 0; }, 60); addMoney(20, 'Napiwek od turystów'); say('Turysta', pick(['Thank you so much! Here, for you!', 'Danke schön! Sehr nett!', '¡Muchas gracias, amigo!'])); } };
    if (P.kind === 'couple' && P.members.some(x => near(x, 3)) && !P.calm && m.state === 'idle') return { text: 'Wtrąć się w kłótnię', fn: () => chat('Kłócąca się para', 'A ty czego? To nasza sprawa!', [['Uspokójcie się, ludzie', () => { closeTalk(); P.calm = true; P.members.forEach(x => x.poseOver = null); say('Ona', 'Dobra... masz rację. Chodź, kochanie, idziemy na lody.'); addMoney(0); }], ['Ej, koleś, nie krzycz na nią', () => { closeTalk(); say('On', 'Co?! Chcesz się bić?!'); const g = P.members[0]; g.state = 'fight'; g.timer = 12; g.tough = true; }], bye('Sorki, nie moja sprawa')], m.root) };
    if (P.kind === 'kolejka' && near(P.members[P.members.length - 1], 3)) return { text: 'Stań w kolejce po hot-doga', fn: () => chat('Kolejka do Żabci', 'Kolejka długa jak do lekarza. Ale hot-dogi tylko tu o tej porze.', [['Stań grzecznie w kolejce', () => { closeTalk(); fadeEl().style.opacity = 0.6; setTimeout(() => { fadeEl().style.opacity = 0; hotdog(); }, 1500); }], ['Wepchnij się na początek', () => { closeTalk(); say('Kolejka', 'Ej, łysy! Gdzie się pchasz?!'); if (Math.random() < 0.5) { const g = P.members[0]; g.state = 'fight'; g.timer = 10; } else hotdog(); }], bye('Nie chce mi się')], m.root) };
  }
  for (const J of JOBS) if (Math.hypot(J.x - p.x, J.z - p.z) < 6) return JOB && JOB.J === J ? { text: 'Zakończ pracę', fn: () => endMission() } : !JOB && !MIS ? { text: 'Zacznij pracę: ' + J.label, fn: () => startJob(J) } : null;
  const mt = metroAt(p); if (mt) return { text: `Zejdź do metra: M${mt[0].line} ${mt[0].name}`, fn: () => enterSpecial(buildMetroStation(mt[0]), 'METRO ' + mt[0].name.toUpperCase(), () => ach('metro')) };
  if (PKIN && Math.hypot(PKIN.x - p.x, PKIN.z - p.z) < 48 && nearestEdge(p.x, p.z, 3) >= 0) return { text: 'Wjedź windą na taras widokowy (20 zł)', fn: startView };
  if (POI) { for (const c of POI.casino) if (Math.hypot(c[0] / 10 - p.x, c[1] / 10 - p.z) < 6) return { text: 'Wejdź do kasyna', fn: () => enterSpecial(buildCasino({ x: p.x, z: p.z }), 'KASYNO') };
    for (const gp of POI.gym) if (Math.hypot(gp[0] / 10 - p.x, gp[1] / 10 - p.z) < 6) return { text: 'Wejdź na siłownię (karnet 20 zł)', fn: () => { if (money < 20) { showMsg('Karnet: 20 zł', 1.5, '#ff6b5a'); return; } addMoney(-20, 'Siłownia'); enterSpecial(buildGym({ x: p.x, z: p.z }), 'SIŁOWNIA'); } }; }
  for (const F of FUEL) if (Math.hypot(F.shopD[0] - p.x, F.shopD[1] - p.z) < 3.5) return { text: `${F.name}: hot-dog (7 zł) / zdrapka (10 zł)`, fn: () => chat('Kasjerka ' + F.name, 'Dzień dobry! Coś podać?', [['Hot-dog (7 zł)', () => { closeTalk(); hotdog(); }], ['Zdrapka (10 zł)', () => { closeTalk(); scratchCard(); }], ['Kawa (9 zł, +10 HP)', () => { closeTalk(); if (money >= 9) { addMoney(-9, 'Kawa'); hp = Math.min(100, hp + 10); } }], bye('Nic, dziękuję')]) };
  for (const B of BOATS) if (B.motor && Math.hypot(B.x - p.x, B.z - p.z) < 5) return { text: 'Wsiądź do motorówki', fn: () => boardBoat(B) };
  for (const b of BUSES) if (b.obj.visible && b.stopT > 0 && dist2(b.obj.position, p) < 7) return { text: `Wsiądź do autobusu ${b.line} (4,40 zł)`, fn: () => rideBus(b) };
  { const kk = kukiNear(p); if (kk && !kk[1].taken) return { text: 'Weź KuKiRuna (mocna hulajnoga)', fn: () => takeKuki(kk[0], kk[1]) }; }
  for (const r of RENT) if (r.g.visible && !r.far && Math.hypot(r.x - p.x, r.z - p.z) < 1.8) return { text: r.type === 'kuki' ? 'Wsiądź na KuKiRuna' : r.type === 'hul' ? 'Wypożycz hulajnogę (2 zł)' : 'Wypożycz rower miejski (1 zł)', fn: () => startRide(r) };
  if (SM && SM.i === 2 && SM.stage === 2 && Math.hypot(SM.scoot.g.position.x - p.x, SM.scoot.g.position.z - p.z) < 2) return { text: 'Wsiądź na skuter Bonity', fn: () => { const r = { type: 'hul', ...SM.scoot, x: p.x, z: p.z, story: true }; startRide(r); } };
  return null;
}
function extActionLow() {
  if (player.car) return null; const p = player.obj.position;
  for (const pd of peds) if (pd.state === 'walk' && pd.root.visible && dist2(pd.root.position, p) < 1.8 && !pd.isCop) return { text: 'Zagadaj', fn: () => talkToPed(pd) };
  return null;
}
function extInsideAction() {
  const I = inside, p = player.obj.position, d = a => a && Math.hypot(a[0] - p.x, a[1] - p.z);
  if (I.metro) { if (p.z > 1.2 && I.trainState === 'stop') return { text: 'Wsiądź do metra — wybierz stację', fn: metroRide }; if (p.z > 1.2) return { text: 'Czekaj na pociąg...', fn: () => { }, quiet: false }; return null; }
  if (I.casino) { for (const s of I.slots) if (d(s) < 1.2) return { text: 'Zagraj na automacie (10 zł)', fn: slotMachine }; if (d(I.roulette) < 1.6) return { text: 'Ruletka', fn: roulette }; return null; }
  if (I.gym) { if (d(I.bench) < 1.3) return { text: 'Wyciskanie sztangi (siła)', fn: () => workout('sila') }; if (d(I.tread) < 1.3) return { text: 'Bieżnia (kondycja)', fn: () => workout('kondycja') }; return null; }
  if (I.myflat) { if (d(I.pc) < 1.2) return { text: 'Komputer: sklep z meblami IKEB', fn: ikeaMenu }; if (I.bed && d(I.bed) < 1.4) return { text: 'Śpij do rana (zapis gry)', fn: sleepBed }; if (I.fridge && d(I.fridge) < 1.2) return { text: 'Weź Tymbarka z lodówki (+20 HP)', fn: () => { hp = Math.min(100, hp + 20); say('Łysy', 'Kapsel mówi: „Nie bój się marzyć”. No dobra.'); } }; return null; }
  if (I.klatka) {
    if (Math.hypot(1.1 - p.x, -1.4 - p.z) < 1.3) return { text: I.lift ? `Winda (jesteś: ${I.floor ? 'piętro ' + I.floor : 'parter'})` : `Schody (jesteś: ${I.floor ? 'piętro ' + I.floor : 'parter'})`, fn: () => klatkaMove(I) };
    for (let k = 0; k < I.doorsAt.length; k++) { const [x, z] = I.doorsAt[k]; if (Math.hypot(x - p.x, z - p.z) < 1.2) { const nr = I.floor * 3 + k + 1; return { text: `Zapukaj do mieszkania ${nr}`, fn: () => knockDoor(I, nr) }; } }
  }
  if (I.type === 'flat' && (!STATE.flat || STATE.flat.bi !== I.bi) && Math.hypot(I.spawn[0] - p.x, I.spawn[1] - p.z) < 2.5) return { text: `Mieszkanie na sprzedaż (${FLAT_PRICE.toLocaleString('pl-PL')} zł)`, fn: () => buyFlat(I.bi) };
  if (I.type === 'shop' && Math.hypot(I.spawn[0] - p.x, I.spawn[1] - p.z) < 2) return { text: 'Kup zdrapkę „Szczęściarz” (10 zł)', fn: scratchCard };
  return null;
}
// wejscie do wlasnego wnetrza (metro, kasyno, silownia)
function enterSpecial(I, label, after) {
  fadeEl().style.opacity = 1; SFX.door();
  setTimeout(() => { const p = player.obj.position; I.ret = I.ret && I.metro ? I.ret : [p.x, p.z, player.heading + Math.PI]; inside = I; player.obj.position.set(I.spawn[0], 0, I.spawn[1]); player.heading = I.spawn[2]; camYaw = I.spawn[2]; I.scene.add(player.obj); camPos.set(I.spawn[0], 1.9, I.spawn[1] + 3); camLook.copy(player.obj.position); fadeEl().style.opacity = 0; showMsg(label, 1.5, '#fff'); if (after) after(); }, 250);
}
function klatkaMove(I) {
  const opts = []; const fl = I.lift ? [...Array(I.floors).keys()] : [I.floor - 1, I.floor + 1].filter(f => f >= 0 && f < I.floors);
  for (const f of fl) if (f !== I.floor) opts.push([f ? 'Piętro ' + f : 'Parter', () => { closeTalk(); fadeEl().style.opacity = 1; if (I.lift) noiseBurst(1.2, 0.08, 200, 1); setTimeout(() => { I.setFloor(f); player.obj.position.set(0.2, 0, -0.6); fadeEl().style.opacity = 0; if (I.lift && Math.random() < 0.15) say('Łysy', 'Winda pachnie jak zawsze... nie pytaj.'); }, 450); }]);
  chat(I.lift ? 'Winda' : 'Klatka schodowa', I.lift ? 'Które piętro?' : 'W górę czy w dół?', opts.slice(0, 9).concat([bye('Zostaję')]));
}
const SASIEDZI = [
  ['Babcia Zosia', ['Kto tam? A, to pan! Pomoże mi pan wnieść ziemniaki z piwnicy? Dam na lody.', 'Synku, a nie wiesz, kiedy listonosz przyjdzie z emeryturą?'], 'help'],
  ['Student Kuba', ['Ej, sorry za hałas wczoraj, impreza się przeciągnęła. Chcesz pizzę? Została połowa.', 'Masz może ładowarkę do telefonu? Nie? No trudno.'], 'food'],
  ['Pan Mietek', ['Czego?! Ja tu śpię po nocce! Jeszcze raz zapukasz, to zobaczysz!', 'Znowu ci od kablówki? Nie kupuję!'], 'angry'],
  ['Pani Grażyna', ['O, pan z TikToka! Mąż nie uwierzy! Zrobimy selfie?', 'A pan do kogo? Bo ja tu wszystkich znam na klatce.'], 'fan'],
  ['Rodzina Nowaków', ['Dzień dobry! Pan nowy na osiedlu? Wpadnij na grilla w sobotę, przy trzepaku.', 'Dzieci, cicho! Ktoś puka!'], 'nice'],
  ['Emerytowany milicjant', ['Ja pana znam z gazety. Niech pan uważa, bo koledzy z komendy pana szukają.', 'Za moich czasów to było porządek na osiedlu!'], 'cop'],
];
function knockDoor(I, nr) {
  noiseBurst(0.08, 0.4, 400, 1); setTimeout(() => noiseBurst(0.08, 0.4, 400, 1), 200); setTimeout(() => noiseBurst(0.08, 0.4, 400, 1), 400);
  const key = I.floor + '-' + nr; if (I.knocked[key] === undefined) I.knocked[key] = Math.random() < 0.35 ? -1 : randi(0, SASIEDZI.length - 1);
  const k = I.knocked[key]; if (k < 0) { setTimeout(() => say('Łysy', pick(['Nikogo nie ma.', 'Cisza. Pewnie w pracy.', 'Tylko pies szczeka za drzwiami.'])), 700); return; }
  const [nm, lines, kind] = SASIEDZI[k];
  setTimeout(() => {
    const opts = [];
    if (kind === 'help') opts.push(['Pomogę (wniosę ziemniaki)', () => { closeTalk(); fadeEl().style.opacity = 0.7; setTimeout(() => { fadeEl().style.opacity = 0; addMoney(30, 'Pomoc sąsiadce'); say(nm, 'Złote dziecko! Masz trzydzieści złotych na lody.'); I.knocked[key] = -1; }, 1200); }]);
    if (kind === 'food') opts.push(['Biorę pizzę', () => { closeTalk(); hp = Math.min(100, hp + 25); say(nm, 'Smacznego, sąsiedzie!'); I.knocked[key] = -1; }]);
    if (kind === 'fan') opts.push(['Zrób selfie', () => { closeTalk(); SFX.shutter(); addMoney(10, 'Selfie'); say(nm, 'Dziękuję! Wrzucę na Facebooka, wszyscy zobaczą!'); }]);
    if (kind === 'cop' && stars > 0) opts.push(['Poproś, żeby nikomu nie mówił', () => { closeTalk(); stars = Math.max(0, stars - 1); say(nm, 'Nic nie widziałem. Ale to ostatni raz.'); }]);
    if (kind === 'angry') opts.push(['Przepraszam, pomyliłem drzwi', () => { closeTalk(); say(nm, 'No to won!'); }]);
    chat(nm + ` (mieszkanie ${nr})`, pick(lines), opts.concat([bye('Do widzenia')]));
  }, 800);
}
function discFor(I) { if (!DISCOUNT || simT > DISCOUNT.until || !I || I.type !== 'shop') return 1; const s = shopSignOf(I.bi); return s && s.name === DISCOUNT.name ? 1 - DISCOUNT.pct / 100 : 1; }
function onShopBuy(c) { if (TASK && TASK.kind === 'shop' && TASK.stage === 'buy') TASK.bought += c; }
function onEnterBuilding(I, type, bi) {
  I.type = type; I.bi = bi; const s = shopSignOf(bi);
  if (type === 'shop' && s && /Żabcia/.test(s.name)) { zabcieSeen.add(bi); STATE.zab = [...zabcieSeen]; if (zabcieSeen.size >= 10) ach('zabcie'); }
  if (DISCOUNT && s && s.name === DISCOUNT.name && simT < DISCOUNT.until) setTimeout(() => showMsg(`Rabat z ulotki: -${DISCOUNT.pct}%`, 2, '#7ee07e'), 600);
}
// aktualizacja co klatke (na zewnatrz)
let saveT = 60;
function extUpdate(dt, t, ax, brake) {
  updatePools(dt); updateVIPs(dt); updateTasks(dt); updatePickpocket(dt); updateDrivers(dt);
  for (const b of BUSES) updateBus(b, dt); updateRentals(dt); updatePoliceExtra(dt); updateFuel(dt);
  updateStory(dt); updateJob(dt); updateNightRace(); updatePKiN(dt); updateSites(dt); updateNeons(dt); updateSeason(dt);
  updateGPS(dt); updateAmbient(dt); updateRadioAds(dt); updateCarAudio(dt, ax, brake); checkAch(dt);
  for (const n of XN) if (n.callEnd && simT > n.callEnd) { n.callEnd = 0; n.poseOver = n.state === 'seat' ? (h => POSES.sit(h)) : null; }
  if (callT > 0) { callT -= dt; if (callT <= 0) { addStars(callLvl); } }
  if (TASK_SPR.visible) { const pd = TASK_SPR.userData.pd; if (!pd || pd.state !== 'wait' || !pd.root.visible) { TASK_SPR.visible = false; if (pd) pd.task = false; } else { TASK_SPR.position.copy(pd.root.position).add(V3c(0, 2.3 + Math.sin(t * 4) * 0.1, 0)); } }
  if (STASH && STASH.mesh.visible) { STASH.mesh.rotation.y += dt * 2; if (dist2(STASH.mesh.position, playerPos()) < (player.car ? 3 : 1.5)) { addMoney(STASH.v, 'Skrytka'); STASH.mesh.visible = false; SFX.win(); showMsg(`Skrytka! +${STASH.v} zł`, 2.5, '#c060ff'); } }
  if (flashT > 0) { flashT -= dt; muzzle.intensity = 30; } else muzzle.intensity = 0;
  punchT -= dt; shootT -= dt; nitroT -= dt;
  if (hurtT > 0) hurtT -= dt; else if (hp < 100) hp = Math.min(100, hp + 2 * dt);
  saveT -= dt; if (saveT <= 0 && !INTRO) { saveT = 60; saveGame(); }
  if (workout.tap && keys.KeyE) { keys.KeyE = false; workout.tap(); }
}
function extCamera(dt) {
  if (VIEW) return true;
  const follow = RIDE_BUS ? RIDE_BUS.obj : BOAT ? BOAT.obj : null; if (!follow) return false;
  const h = RIDE_BUS ? RIDE_BUS.heading : BOAT.h; if (camDragT <= 0) camYaw += wrap(h - camYaw) * Math.min(1, 3 * dt); camDragT -= dt;
  const eye = RIDE_BUS ? V3c(0.7, 2.1, -2.5) : V3c(0, 1.55, 0.6); follow.localToWorld(eye); camera.position.copy(eye);
  const cp = Math.cos(camPitch), dd = fwd(camYaw); camera.lookAt(eye.x + dd.x * cp, eye.y + Math.sin(camPitch), eye.z + dd.z * cp); sky.position.copy(camera.position); return true;
}
function extHud() {
  const hb = $('hpbar'); if (hb) { hb.firstChild.style.width = Math.max(0, hp) + '%'; hb.firstChild.style.background = hp < 30 ? '#ff3030' : '#3ad04a'; }
  const sb = $('stbar'); if (sb) { sb.style.opacity = stamina < 0.99 ? 1 : 0; sb.firstChild.style.width = stamina * 100 + '%'; }
  if (!MIS && !TASK && !JOB) { if (PLAYER_RIDE) $('mission').textContent = 'F — zsiądź · jazda jak pieszo'; else if (BOAT) $('mission').textContent = 'W/S — gaz, A/D — skręt · F przy brzegu — wysiądź'; else if (RIDE_BUS) $('mission').textContent = 'Jedziesz autobusem ' + RIDE_BUS.line + ' · F na przystanku — wysiądź'; }
  if (VIEW) $('mission').textContent = 'A / D — rozglądaj się · F — zjedź na dół';
  if (DISCOUNT && simT < DISCOUNT.until && !MIS) $('mission').textContent += `  · Ulotka: ${DISCOUNT.name} -${DISCOUNT.pct}%`;
}
function extMinimap(dot) {
  drawGPS(dot);
  const lbl = (x, z, t, bg, r = 9) => { dot(x, z, r, bg); mm.save(); mm.translate(x, z); mm.rotate(-camYaw); mm.fillStyle = '#fff'; mm.font = 'bold 13px Arial'; mm.textAlign = 'center'; mm.textBaseline = 'middle'; mm.fillText(t, 0, 1); mm.restore(); };
  for (const n of Object.values(VIP)) lbl(n.root.position.x, n.root.position.z, n.letter, n.col);
  for (const J of JOBS) lbl(J.x, J.z, J.letter, J.bg);
  for (const st of METRO) lbl(st.x, st.z, 'M', st.line === 1 ? '#1a4aa8' : '#c8102e', 8);
  for (const F of FUEL) dot(F.x, F.z, 7, '#e30613');
  if (GARAGE) lbl(GARAGE.x, GARAGE.z, 'W', '#1a8ad8');
  if (STATE.flat) lbl(STATE.flat.x, STATE.flat.z, 'H', '#2a8a2a');
  if (STASH && STASH.mesh.visible) dot(STASH.x, STASH.z, 8, '#9a40d0');
  if (PICK && PICK.stage === 'run') dot(PICK.th.root.position.x, PICK.th.root.position.z, 6, '#ff2020');
  if (TASK && TASK.thief && TASK.stage === 'chase') dot(TASK.thief.root.position.x, TASK.thief.root.position.z, 6, '#ff2020');
  if (TASK && TASK.kind === 'ride' && TASK.stage === 'drive') dot(TASK.tx, TASK.tz, 9, '#ffd400');
  if (TASK && TASK.stage !== 'chase' && TASK.stage !== 'drive') dot(TASK.giver.root.position.x, TASK.giver.root.position.z, 7, '#f5c400');
  if (TASK_SPR.visible && TASK_SPR.userData.pd) dot(TASK_SPR.userData.pd.root.position.x, TASK_SPR.userData.pd.root.position.z, 6, '#f5c400');
  if (JOB) dot(JOB.tx, JOB.tz, 9, '#ffd400');
  if (SM && SM.goal) dot(SM.goal[0], SM.goal[1], 10, '#ffd400');
  if (HELI) dot(HELI.x, HELI.z, 7, '#5599ff');
}
function extGoal() { if (SM && SM.goal) return SM.goal; if (JOB) return [JOB.tx, JOB.tz]; if (TASK && TASK.kind === 'ride' && TASK.stage === 'drive') return [TASK.tx, TASK.tz]; if (WAYPOINT) return WAYPOINT; return null; }
function extInside(dt) { if (inside.metro) updateMetroInside(dt); if (inside.wheel) inside.wheel.rotation.y += dt * 0.3; }
// klawisze
addEventListener('keydown', e => {
  if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName)) return; if (INTRO) return;
  if (e.code === 'Escape') { if (PHONE) phoneClose(); bigMap(false); miniClose(); }
  if (e.repeat) return;
  if (e.code === 'KeyE') playerAttack();
  if (e.code === 'KeyQ') toggleWeapon();
  if (e.code === 'KeyH') honk();
  if (e.code === 'KeyN') useNitro();
  if (e.code === 'KeyP') PHONE ? phoneClose() : phoneOpen();
  if (e.code === 'Tab') { e.preventDefault(); bigMap($('bigmap').style.display !== 'block'); }
});
{
  const tb = (id, fn) => { const b = $(id); if (!b) return; const go = e => { e.preventDefault(); e.stopPropagation(); fn(); }; b.addEventListener('touchstart', go, { passive: false }); b.addEventListener('click', go); };
  tb('bPunch', playerAttack); tb('bPhone', () => PHONE ? phoneClose() : phoneOpen()); tb('phoneclose', phoneClose); tb('bigclose', () => bigMap(false)); tb('phonebtn', () => PHONE ? phoneClose() : phoneOpen()); tb('mapbtn', () => bigMap($('bigmap').style.display !== 'block'));
  addEventListener('pointerdown', () => { ac(); }, { once: true });
}

// ================= start =================
function lonlat(lat, lon) { const [la0, lo0] = MAP.origin; return [(lon - lo0) * Math.cos(la0 * Math.PI / 180) * 111320, -(lat - la0) * 110540]; }
async function init() {
  const models = Promise.all([loadGLB('models/ferrari.glb').then(g => g.scene), loadHumans(), loadRigs(), loadNpcTypes(), (PROPS_LOAD = loadPropModels()), loadGLB('models/salon.glb').then(g => { salonTemplate = g.scene; }).catch(() => { }), loadGLB('models/tramwaj.glb').then(g => { tramTemplate = g.scene; tramTemplate.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); }).catch(() => { })]);
  if (!MOBILE) loadGLB('models/concept.glb').then(gl => {
    const sc = gl.scene; sc.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(sc), c = box.getCenter(new THREE.Vector3());
    const wrap = new THREE.Group(); sc.position.sub(V3c(c.x, box.min.y, c.z)); wrap.add(sc);
    const hood = sc.getObjectByName('BodyHood'); if (hood) { wrap.updateMatrixWorld(true); const hb = new THREE.Box3().setFromObject(hood).getCenter(new THREE.Vector3()); if (hb.z > 0) wrap.rotation.y = Math.PI; }
    conceptTemplate = wrap;
  }).catch(() => { });
  await loadData();
  // start: Rondo Dmowskiego, przy Palacu Kultury
  const [sx, sz] = lonlat(52.2302, 21.0117); START = [sx, sz];
  setLoad('Przygotowanie terenu...'); await frame();
  await PROPS_LOAD; prepareWorld(); outerTerrain(); buildMinimap(); buildLamps(); buildProps(); buildLOD();
  let t0 = performance.now(), total = jobs.length, n;
  while ((n = nextJob(sx, sz)) && n[1] < (MOBILE ? 600 : 900)) {
    runJob(n[0]);
    if (performance.now() - t0 > 60) { setLoad(`Budowanie okolicy ${Math.round((total - jobs.length) / total * 100)}%`); await frame(); t0 = performance.now(); }
  }
  if (n) jobs.push(n[0]);
  [carTemplate] = await models;
  setLoad('Startujemy...'); await frame();
  const sn = nearestNode(PED, sx, sz, 300), cn = nearestNode(CAR, sx, sz, 300);
  SPAWN = new THREE.Vector3(sn >= 0 ? NX[sn] : sx, 0, sn >= 0 ? NZ[sn] : sz);
  { const r = pushOut(SPAWN.x, SPAWN.z, 0.6); SPAWN.x = r.x; SPAWN.z = r.z; SPAWN.y = surfaceY(SPAWN.x, SPAWN.z); }
  npcHuman('reggie', null, player); player.obj = player.root;
  player.obj.position.copy(SPAWN); scene.add(player.obj);
  makeTrams();

  // auto na start obok
  const near = (CAR.adj[cn] || [])[0];
  if (near) {
    const ag = { a: cn, b: near.to, len: 1, t: 0, width: near.w, ow: near.ow };
    const [rx, rz] = rightOf(cn, near.to), off = ag.ow ? 0 : clamp(near.w / 4, 1.3, 3);
    const gar = garage(), last = gar[gar.length - 1];
    const c = last && CAR_DEFS[last.m] ? makeCar(last.c, false, last.m) : makeCar(0x9e1b1b); if (last) { c.owned = true; if (last.t) applyTune(c, last.t); } setCarPos(c, NX[cn] + rx * off, NZ[cn] + rz * off, headingOf(NX[near.to] - NX[cn], NZ[near.to] - NZ[cn]));
    camYaw = headingOf(NX[cn] - SPAWN.x, NZ[cn] - SPAWN.z);
  }
  for (let i = 0; i < Q.traffic; i++) placeTraffic(makeTrafficCar(), true);
  buildKomis(); setupMissionBlips();
  for (let i = 0; i < Q.peds; i++) makePed();
  makeStanders();
  setLoad('Stare Miasto, metro, stacje...'); await frame(); extInit();
  for (let i = 0; i < CASH; i++) { const c = new THREE.Mesh(cashGeo, cashMat); placeCash(c); scene.add(c); cashItems.push(c); }
  newMission();
  camPos.set(SPAWN.x, 3, SPAWN.z + 6); camLook.copy(SPAWN);
  // przycisk startu (przegladarka pozwala grac muzyke dopiero po kliknieciu)
  setLoad('Gotowe!');
  WORLD_READY = true;
  if (REC) {
    const btn = $('playbtn'); btn.style.display = 'block';
    await new Promise(res => { const go = e => { e.preventDefault(); res(); }; btn.addEventListener('click', go, { once: true }); btn.addEventListener('touchstart', go, { once: true, passive: false }); });
    $('loading').style.display = 'none'; startIntro(); renderer.setAnimationLoop(loop); return;
  }
  if (!VIDEO_STARTED) { const btn = $('playbtn'); btn.style.display = 'block'; }
  await VIDEO_DONE;
  $('loading').style.display = 'none';
  tod = 18.6; renderer.setAnimationLoop(loop); showMsg('Witaj w San Varsavia', 3); subQ.push(['Łysy', pick(D.POWITANIE)]);
}

const clock = new THREE.Clock();
let simT = 0;
const PERF = { t: 0, n: 0, pr: Q.pixel, low: 0 };
function perfTune(raw) {
  if (INTRO) return; PERF.t += raw; PERF.n++; if (PERF.t < 2) return;
  const fps = PERF.n / PERF.t; PERF.t = 0; PERF.n = 0; if (fps < 28) PERF.bad = (PERF.bad || 0) + 1; else PERF.bad = 0; if (PERF.bad < 3) return; PERF.bad = 0;
  if (fps < 28) { PERF.pr = Math.max(0.55, PERF.pr - 0.15); renderer.setPixelRatio(PERF.pr); if (composer) composer.setSize(innerWidth, innerHeight); PERF.low++;
    if (PERF.low === 2 && composer) composer = null;
    if (PERF.low === 3 && renderer.shadowMap.enabled) { renderer.shadowMap.enabled = false; scene.traverse(o => { if (o.material) o.material.needsUpdate = true; }); }
    if (PERF.low === 4) { RD = Math.max(300, Math.round(RD * 0.7)); if (GFXL !== 'low') { try { localStorage.setItem('gta7_gfx', GFXL === 'high' ? 'med' : 'low'); } catch (e) { } sms('Gra: obniżono grafikę, żeby nie lagowało. Zmienisz w Ustawieniach telefonu.'); } } }

}
function loop() { const raw = clock.getDelta(); perfTune(raw); step(Math.min(raw, 0.05)); }
function step(dt) {
  const t = (simT += dt);
  pollPad();
  const ax = (talk || INTRO || uiOpen()) ? { x: 0, y: 0 } : inputAxes(), sprintKey = keys.ShiftLeft || keys.ShiftRight || touchBtn.sprint || PAD.sprint, brake = keys.Space || touchBtn.brake || PAD.hand;
  const sprint = sprintKey && stamina > 0.04 && !armed;
  const act = currentAction(), pr = $('prompt');
  $('sub').style.visibility = talk ? 'hidden' : 'visible';
  if (act && !act.quiet && !talk) { pr.textContent = (MOBILE ? '' : '[F] ') + act.text; pr.style.display = 'block'; } else pr.style.display = 'none';
  if (inside) {
    updateInside(dt, ax, sprint); if (CAMMODE === 'fpp') fppCamera(dt); else { player.model.visible = true; } extInside(dt); extHud(); streamCity(MOBILE ? 3 : 5); updateSubs(dt); updateRadio(dt); updateDayNight(dt);
    $('money').textContent = money.toLocaleString('pl-PL') + ' zł';
    $('stars').textContent = '★'.repeat(stars) + '☆'.repeat(5 - stars);
    $('mission').textContent = 'Wyjdź przez drzwi (zielony krąg)'; $('speed').textContent = '';
    if (msgT > 0) { msgT -= dt; if (msgT <= 0) $('msg').style.display = 'none'; }
    renderer.render(inside.scene, camera); autoExposure(dt);
    return;
  }
  if (VIEW) { updateView(dt, ax); }
  else if (RIDE_BUS) { player.obj.position.copy(RIDE_BUS.obj.position); }
  else if (BOAT) { }
  else if (PLAYER_RIDE) { updatePlayerRide(dt, ax, sprint); }
  else if (player.car) {
    const pc = player.car, T = pc.tune || {}, vm = (pc.def ? pc.def.vmax : 42) * (1 + (T.power || 0)) * (nitroT > 0 ? 1.35 : 1);
    if (nitroT > 0) pc.speed = Math.min(vm, pc.speed + 22 * dt);
    driveCar(pc, pc.fuel <= 0 ? Math.min(0, ax.y) : ax.y, ax.x, brake, dt, vm); pushX(pc.obj.position, 1.2); player.obj.position.copy(player.car.obj.position);
    const cp = player.car.obj.position;
    if (waterAt(cp.x, cp.z) && cp.y < WATER_Y + 1) drown();
  }
  else {
    const f = fwd(camYaw), r = new THREE.Vector3(Math.cos(camYaw), 0, -Math.sin(camYaw));
    const mv = f.multiplyScalar(ax.y).add(r.multiplyScalar(ax.x)), l = Math.min(1, mv.length()), spd = l * (sprint ? 7 : 3.2), p = player.obj.position;
    const ox = p.x, oz = p.z;
    if (l > 0.05) { player.heading += wrap(headingOf(mv.x, mv.z) - player.heading) * Math.min(1, 12 * dt); p.x += mv.x / mv.length() * spd * dt; p.z += mv.z / mv.length() * spd * dt; }
    const rr = pushOut(p.x, p.z, 0.4); p.x = rr.x; p.z = rr.z; pushX(p);
    if (sprint && l > 0.05) { stamina = Math.max(0, stamina - dt * (0.16 - STATE.kondycja * 0.012)); STATE.kondycja = Math.min(10, STATE.kondycja + dt * 0.0015); } else stamina = Math.min(1, stamina + dt * 0.12);
    for (const c of cars) for (const [cx, cz] of carCircles(c)) { const dx = p.x - cx, dz = p.z - cz, d = Math.hypot(dx, dz); if (d < 1.5 && d > 1e-4) { p.x = cx + dx / d * 1.5; p.z = cz + dz / d * 1.5; } }
    if (waterAt(p.x, p.z) && !onBridge(p.x, p.z, p.y)) { p.x = ox; p.z = oz; }
    p.y += (surfaceY(p.x, p.z, p.y) - p.y) * Math.min(1, 14 * dt); player.obj.rotation.y = player.heading;
    playAnim(player, l < 0.05 ? 'Idle' : (sprint ? 'Run' : 'Walk'));
    player.mixer.update(dt * (sprint ? 1 : Math.max(0.6, l)));
  }
  for (const c of [...cars]) {
    if (c.kind === 'traffic') { if (dist2(c.obj.position, playerPos()) > 360) placeTraffic(c, false); else updateTraffic(c, dt); }
    else if (c.kind === 'police') updatePolice(c, dt, t);
    else if (c.kind === 'racer') updateRacer(c, dt);
    else if (c.kind === 'parked') { if (Math.abs(c.speed) > 0.01) driveCar(c, 0, 0, true, dt, 40); if (!c.owned && !c.storyCar && !c.mpo && dist2(c.obj.position, playerPos()) > 600) removeCar(c); }
  }
  for (const pd of peds) updatePed(pd, dt);
  for (const tr of trams) updateTram(tr, dt);
  updateStanders(dt);
  updateBoats(dt, ax, brake); extUpdate(dt, t, ax, brake);
  if (talk && !talk.generic && KOMIS && dist2(KOMIS.seller.root.position, playerPos()) > 5) closeTalk();
  if (talk && talk.anchor && talk.anchor.parent && dist2(talk.anchor.position, playerPos()) > 7) closeTalk();
  if (KOMIS && KOMIS.seller) { if (talk && !talk.generic) { const sp = KOMIS.seller.root.position, pp = player.obj.position; KOMIS.seller.root.rotation.y = headingOf(pp.x - sp.x, pp.z - sp.z); } KOMIS.seller.mixer.update(dt); if (!talk && dist2(KOMIS.seller.root.position, playerPos()) < 9) say('Pan Zdzisiu', pick(KOMIS_LINES), 9); }
  streamCity(MOBILE ? 4 : 7);

  const police = cars.filter(c => c.kind === 'police');
  spawnT -= dt;
  if (stars > 0 && police.length < Math.min(stars + 1, 5) && spawnT <= 0) { spawnPolice(); spawnT = 4; }
  if (stars > 0) {
    seenT = police.some(c => dist2(c.obj.position, playerPos()) < 90) ? 0 : seenT + dt;
    if (seenT > 15) { stars--; seenT = 0; if (stars === 0) showMsg('Zgubiłeś policję', 2, '#7ee07e'); }
    const close = police.some(c => dist2(c.obj.position, playerPos()) < (player.car ? 7 : 4));
    const slow = player.car ? Math.abs(player.car.speed) < 2 : true;
    bustT = close && slow ? bustT + dt : Math.max(0, bustT - dt);
    if (bustT > 2) busted();
  }
  for (const ci of cashItems) {
    ci.rotation.y += dt * 2; ci.position.y = ci.userData.y + Math.sin(t * 3 + ci.position.x) * 0.15;
    const d = dist2(ci.position, playerPos());
    if (d < (player.car ? 2.5 : 1.3)) { addMoney(250); placeCash(ci); showMsg('+250 zł', 0.8, '#7ee07e'); }
    else if (d > 400) placeCash(ci);
  }
  updateMissions(dt); marker.visible = !MIS;
  marker.children[0].material.opacity = 0.25 + Math.sin(t * 4) * 0.08;
  if (!MIS && player.car && dist2(marker.position, player.car.obj.position) < 8 && Math.abs(player.car.speed) < 10) {
    const reward = 1500 + randi(0, 25) * 100; addMoney(reward); showMsg(`Dostawa! +${reward} zł`, 2, '#7ee07e'); newMission();
  }
  WATER_U.uTime.value = t; WATER_U.uRain.value = (WX.cur === 'rain' || WX.cur === 'storm') ? WX.k : 0; updateWakes(dt);

  if (player.car && Math.abs(player.car.speed) < 2) { jamT += dt; if (jamT > 7) { say('Łysy', pick(D.KORKI), 40); jamT = 0; } } else jamT = 0;
  if (!player.car) for (const pd of peds) if (pd.state === 'walk' && dist2(pd.root.position, player.obj.position) < 4) { say(pd.lines ? pd.name : 'Przechodzień', pick(pd.lines && Math.random() < 0.7 ? pd.lines : D.PRZECHODNIE), 15); break; }
  updateSubs(dt); updateRadio(dt);

  $('money').textContent = money.toLocaleString('pl-PL') + ' zł';
  $('stars').textContent = '★'.repeat(stars) + '☆'.repeat(5 - stars);
  $('stars').style.opacity = stars ? (Math.sin(t * 8) > 0 || seenT > 0 ? 1 : 0.5) : 0.35;
  if (!MIS) $('mission').textContent = player.car ? 'Dowieź auto do żółtego znacznika (albo wjedź w T / W na mapie)' : 'Wsiądź do auta (F) albo zbieraj kasę';
  $('speed').textContent = player.car ? Math.round(Math.abs(player.car.speed) * 3.6) + ' km/h' : '';
  extHud();
  if (msgT > 0) { msgT -= dt; if (msgT <= 0) $('msg').style.display = 'none'; }

  updateDayNight(dt); updateLOD(dt); updateWeather(dt); if (flashT2 > 0) { flashT2 -= dt; hemi.intensity += 5; }
  if (INTRO) updateIntro(dt); else if (!extCamera(dt)) gameCamera(dt);
  if (window.__cam) { const c = window.__cam; camera.position.set(c[0], c[1], c[2]); camera.lookAt(c[3], c[4], c[5]); }   // kamera do testow/zrzutow
  drawMinimap();
  if (INTRO && introScene && introScene !== scene) { if (INTRO.salonOn) { introScene.environment = scene.environment; introScene.background = SKYTEX.night || null; } renderer.render(introScene, camera); }
  else if (window.__norender) { } else if (composer) composer.render(); else renderer.render(scene, camera);
  if (window.__norender) { } else if (INTRO && INTRO.exp) { exposure = INTRO.exp; renderer.toneMappingExposure = exposure; } else autoExposure(dt);
}

init().catch(e => { setLoad('Błąd ładowania: ' + e.message); console.error(e); });

// do debugowania w konsoli przegladarki
window.gta = { player, cars, peds, trams, keys, ll(lat, lon) { const [x, z] = lonlat(lat, lon); return [x, terrainY(x, z), z]; }, radioState() { const A = RADIO.audio; return { st: STATIONS[RADIO.st].id, src: (A.src || '').split('/').pop(), paused: A.paused, t: +A.currentTime.toFixed(1), vol: +A.volume.toFixed(2) }; }, hasShopDbg: hasShop, enterB(bi) { enterBuilding(bi, EDGEB.indexOf(bi)); }, shopVisit(name) { for (const bi of SHOPB.keys()) if (hasShop(bi) && shopSignOf(bi).name === name) { enterBuilding(bi, EDGEB.indexOf(bi)); return bi; } return -1; }, shopLook(name) { for (const p of SHOPS.p) if (p.e !== undefined && SHOPS.signs[p[2]][0] === name && hasShop(EDGEB[p.e])) { const id = p.e, ax = EDGES[id * 4], az = EDGES[id * 4 + 1], bx = EDGES[id * 4 + 2], bz = EDGES[id * 4 + 3], l = Math.hypot(bx - ax, bz - az); let nx = (bz - az) / l, nz = -(bx - ax) / l; const cx = p[0] / 10, cz = p[1] / 10; if (pipBuilding(EDGEB[id], cx + nx * 2, cz + nz * 2)) { nx = -nx; nz = -nz; } const y = terrainY(cx + nx * 8, cz + nz * 8); return [[cx + nx * 9 + (bx - ax) / l * 3, y + 2.2, cz + nz * 9 + (bz - az) / l * 3], [cx, y + 3, cz]]; } return null; }, sim(n, dt = 0.05) { window.__norender = true; try { for (let i = 0; i < n; i++) step(dt); } finally { window.__norender = false; } }, get money() { return money; }, get MIS() { return MIS; }, get MAP() { return MAP; }, get EDGES() { return EDGES; }, get EDGEB() { return EDGEB; }, enterExit, action, get komis() { return KOMIS; }, get inside() { return inside; }, get mis() { return MIS; }, get intro() { return INTRO; }, endIntro, introPrepare() { renderer.setAnimationLoop(null); { let n; while ((n = nextJob(SPAWN.x, SPAWN.z)) && n[1] < 1500) runJob(n[0]); if (n) jobs.push(n[0]); } { const [ox, oz] = stareXZ().kolumna; let n; while ((n = nextJob(ox, oz)) && n[1] < 500) runJob(n[0]); if (n) jobs.push(n[0]); } if (INTRO) endIntro(); document.body.classList.add('recording'); startIntro(true); }, introFrame, startLoop() { renderer.setAnimationLoop(loop); }, blips: MBLIP, get talk() { return talk; }, addMoney, forceInterior(type) { const bi = MAP.b.findIndex((b, i) => interiorType(i) === type && EDGEB.indexOf(i) >= 0); enterBuilding(bi, EDGEB.indexOf(bi)); }, exitBuilding, addStars, CAR, PED, camera, get stars() { return stars; }, setCam(y) { camYaw = y; }, setTime(h) { tod = h; }, get exposure() { return exposure; } };

// pamiec podreczna (szybsze kolejne uruchomienia)
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });

// pominiecie intra
{ const sk = document.getElementById('iskip'); const go = e => { e.preventDefault(); endIntro(); }; sk.addEventListener('click', go); sk.addEventListener('touchstart', go, { passive: false }); }

// debugowanie rozszerzen w konsoli
Object.defineProperties(window.gta, Object.getOwnPropertyDescriptors({
  XN, VIP, POOL, STATE, BUSES, METRO, FUEL, JOBS, BOATS, RENT, get SM() { return SM; }, get TASK() { return TASK; }, get WX() { return WX; }, get hp() { return hp; }, get inside() { return inside; }, get talk() { return talk; },
  tp(lat, lon) { const [x, z] = lonlat(lat, lon); const n = nearestNode(PED, x, z, 300); const p = player.obj.position; p.set(n >= 0 ? NX[n] : x, 0, n >= 0 ? NZ[n] : z); p.y = surfaceY(p.x, p.z); },
  setWeather, phoneOpen, phoneClose, bigMap, vipTalk, storyStart, beginStory, enterSpecial, buildMetroStation, buildCasino, buildGym, startView, playerAttack, toggleWeapon, startJob, scratchCard, slotMachine, callTaxi, startRide, boardBoat, rideBus, ach, sms,
  stareXZ, lonlat, chat, closeTalk, action, currentAction, endMission, scene, THREE,
}));
