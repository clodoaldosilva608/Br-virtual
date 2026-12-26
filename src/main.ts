import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import "./style.css";
import type { Building, Road } from "./buildings";
import { BuildingStream } from "./building-stream";
import {
  buildStreets, buildVegetation, buildStreetLights, buildStreetFurniture,
  createSky,
  roadGradePoints, ROAD_CROSSFALL, WALK_CROSSFALL,
} from "./streets";
import {
  CollisionWorld, buildEnterables, buildDoorMarkers, buildInterior,
  buildPins, createAvatar, createCar, createSign, disposeGroup,
  pointInPolygon, GROUP_COLORS, GROUP_LABELS,
  findSafeCarSpawn, findCarExitPoint,
  type Avatar, type Enterable,
} from "./gameplay";
import { TileWorld } from "./tiles";
import { derivePbr } from "./materials";
import {
  applyDaylight, daylightState,
  type DaylightMode, type DaylightState,
} from "./daylight";

type Vec2 = [number, number];
type Vec3 = [number, number, number];

interface Area { name: string | null; kind: string; base: number; polygon: Vec2[] }
interface Place {
  id?: string; name: string; category?: string; group?: string;
  x: number; y: number; z: number; lat: number; lon: number;
  phone?: string; website?: string; openingHours?: string;
  address?: string; brand?: string; operator?: string; unnamed?: boolean;
}
interface World {
  meta: {
    title: string; bbox: number[];
    origin: { lat: number; lon: number };
    attribution: string[];
    stats: { buildings: number; roads: number; areas: number; pois: number; namedRoads: number;
      refino1?: { derivedFiles?: string[] };
      eixo?: { derivedFiles?: string[] } };
  };
  terrain: {
    grid: number; gridX?: number; gridY?: number;
    minX: number; maxX: number; minZ: number; maxZ: number;
    heights: number[];
  } | null;
  buildings: Building[]; roads: Road[]; areas: Area[];
  pois: Place[]; landmarks: Place[];
}

const canvas = document.querySelector<HTMLCanvasElement>("#scene")!;
const labelsEl = document.querySelector<HTMLDivElement>("#labels")!;
const loadingEl = document.querySelector<HTMLDivElement>("#loading")!;
const statsEl = document.querySelector<HTMLParagraphElement>("#stats")!;
const streetEl = document.querySelector<HTMLElement>("#street")!;
const coordsEl = document.querySelector<HTMLSpanElement>("#coords")!;
const attributionEl = document.querySelector<HTMLElement>("#attribution")!;

// Perfil do aparelho: celular (toque) ou pouca memória/núcleos entra
// no modo econômico desde o primeiro frame — pixelRatio menor, sem
// MSAA, sombra menor e raios de tile mais curtos. Era o A56 do dono
// que travava ("A aba travou", 24/12/2026): ver docs/PERF-FIX-A56.md.
const coarsePointer = window.matchMedia("(pointer: coarse)").matches;
const deviceMemory = (navigator as { deviceMemory?: number }).deviceMemory;
const lowEnd = coarsePointer ||
  (deviceMemory !== undefined && deviceMemory <= 4) ||
  navigator.hardwareConcurrency <= 4;
const shotMode = new URLSearchParams(window.location.search).has("shot");
const maxPixelRatio = coarsePointer ? 1.25 : lowEnd ? 1.25 : 1.75;
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true, // Refino 2: MSAA tambem no celular
  powerPreference: "high-performance",
});
renderer.setPixelRatio(
  shotMode ? 0.65 : Math.min(window.devicePixelRatio, maxPixelRatio),
);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = !shotMode;
renderer.shadowMap.type = coarsePointer
  ? THREE.PCFShadowMap
  : THREE.PCFSoftShadowMap;

/** Progresso real do boot (fases e lotes), cedendo a thread entre elas. */
const loadingTextEl = document.createElement("div");
const loadingBarEl = document.createElement("div");
loadingBarEl.id = "loading-bar";
const loadingFillEl = document.createElement("div");
loadingFillEl.id = "loading-fill";
loadingBarEl.appendChild(loadingFillEl);
loadingEl.textContent = "";
loadingEl.append(loadingTextEl, loadingBarEl);
const bootLog: { atMs: number; pct: number; text: string }[] = [];
function setLoading(pct: number, text: string): void {
  bootLog.push({ atMs: Math.round(performance.now()), pct, text });
  loadingTextEl.textContent = text;
  loadingFillEl.style.width = `${Math.round(Math.min(100, Math.max(0, pct)))}%`;
}
const yieldFrame = (): Promise<void> =>
  new Promise((resolve) => requestAnimationFrame(() => resolve()));

/**
 * Download JSON com progresso real de bytes (Refino 7). Sem
 * Content-Length, mostra MB baixados sem inventar porcentagem do
 * arquivo; a barra usa a faixa da fase e nunca anda para tras.
 */
const bootWarnings: string[] = [];
async function fetchJsonProgress<T>(
  url: string, fromPct: number, toPct: number, label: string,
): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`${url}: HTTP ${response.status}`);
  }
  const total = Number(response.headers.get("content-length")) || 0;
  if (!response.body) {
    setLoading(toPct, label);
    return (await response.json()) as T;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let received = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    text += decoder.decode(value, { stream: true });
    const mb = (received / 1048576).toFixed(1).replace(".", ",");
    if (total > 0) {
      const ratio = Math.min(1, received / total);
      setLoading(
        fromPct + (toPct - fromPct) * ratio,
        `${label} ${Math.round(ratio * 100)}% (${mb} MB)`,
      );
    } else {
      setLoading(fromPct, `${label} ${mb} MB baixados`);
    }
  }
  text += decoder.decode();
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`${url}: JSON invalido ou truncado`);
  }
}
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.04; // Refino 5: sol alto sem estourar branco

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xcfeaf2);
// Reflexo ambiente vindo do céu do próprio mundo (PMREM da cúpula
// de createSky + disco de chão quente): vidro, pintura do carro e
// cromados refletem azul de céu e terracota, não um quarto genérico.
// Refino 5: sol alto de Recife (~56 graus), sombra curta e legivel.
const SUN_DIRECTION = new THREE.Vector3(0.62, 1.02, -0.30).normalize();
{
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.add(createSky(SUN_DIRECTION));
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(4000, 24),
    new THREE.MeshBasicMaterial({ color: 0x9a7f5e }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -8;
  envScene.add(ground);
  scene.environment = pmrem.fromScene(envScene, 0.04).texture;
  scene.environmentIntensity = 0.36;
  pmrem.dispose();
}
// Haze litoral leve (dossiê): ar limpo no sítio, azulado só na
// distância (Recife/horizonte), casado com o horizonte do céu.
scene.fog = new THREE.Fog(0xd3e4ec, 520, 3400);

const camera = new THREE.PerspectiveCamera(
  55, window.innerWidth / window.innerHeight, 0.5, 8000,
);
camera.position.set(-260, 260, 420);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
// Vista aérea (Fase 4.0): arrastar com um dedo/mouse desliza pelo
// mapa (pan), pinça/roda aproxima até a rua e afasta até o mapa
// inteiro, dois dedos giram. Antes o modo voar orbitava o avatar e
// ficava escondido no painel — o dono não encontrava a vista aérea.
controls.mouseButtons = {
  LEFT: THREE.MOUSE.PAN,
  MIDDLE: THREE.MOUSE.DOLLY,
  RIGHT: THREE.MOUSE.ROTATE,
};
controls.touches = {
  ONE: THREE.TOUCH.PAN,
  TWO: THREE.TOUCH.DOLLY_ROTATE,
};
controls.screenSpacePanning = false;
controls.maxPolarAngle = Math.PI * 0.49;
controls.minPolarAngle = 0.08;
controls.minDistance = 24;
controls.maxDistance = 4600;
controls.enabled = false;
controls.target.set(0, 35, 80);

// Hemisfério contido: sombra azulada sem lavar o contraste do sol.
const hemisphere = new THREE.HemisphereLight(0xbfe3f2, 0x8a7a63, 0.42);
scene.add(hemisphere);
// Sol da manhã vindo do mar (leste), como em Olinda.
const skyMesh = createSky(SUN_DIRECTION);
scene.add(skyMesh);
const sun = new THREE.DirectionalLight(0xfff1d6, 3.35);
sun.castShadow = true;
// Sombra nítida só ao redor da câmera: a caixa de sombra acompanha o
// alvo (ver animate) em vez de cobrir o mapa inteiro borrada.
const shadowSize = coarsePointer ? 768 : 2048;
sun.shadow.mapSize.set(shadowSize, shadowSize);
// Caixa seguindo o jogador: no celular 110 m (texel de ~14 cm em
// vez dos ~21 cm dos 164 m antigos — a sombra do avatar/carro
// lia como mancha; o blob de contato em models.ts completa).
const shadowHalf = coarsePointer ? 55 : 82;
sun.shadow.camera.left = -shadowHalf; sun.shadow.camera.right = shadowHalf;
sun.shadow.camera.top = shadowHalf; sun.shadow.camera.bottom = -shadowHalf;
sun.shadow.camera.near = 50;
sun.shadow.camera.far = 1800;
sun.shadow.bias = -0.0002;
sun.shadow.normalBias = 0.06;
sun.shadow.radius = 2;
scene.add(sun);
scene.add(sun.target);

// Refino 7: nasce no horario real do aparelho (declarado no painel);
// o dono pode fixar amanhecer/dia/entardecer/noite sem recarregar.
let daylightMode: DaylightMode = "auto";
let daylight: DaylightState = daylightState(daylightMode);
const refreshDaylight = (): void => {
  daylight = daylightState(daylightMode);
  SUN_DIRECTION.copy(daylight.lightDirection);
  applyDaylight(daylight, {
    renderer, scene, sky: skyMesh, sun, hemisphere,
  });
};
refreshDaylight();

/**
 * Refino 8 — ruído de valor determinístico e espacialmente
 * correlacionado (hash inteiro da rede + interpolação suave).
 * Substitui o hash por célula/vértice, que lia como xadrez
 * quadriculado no mangue/estuário e nos planos verdes: aqui a
 * variação nasce da posição no mundo, em várias escalas, então
 * atravessa costuras de camada/polígono sem degrau de cor e sem
 * custo por frame (só no build das cores de vértice).
 */
const smoothstep = (edge0: number, edge1: number, x: number): number => {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};
const latticeHash = (ix: number, iz: number, seed: number): number => {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^
    Math.imul(seed + 1, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const valueNoise = (
  x: number, z: number, scale: number, seed = 0,
): number => {
  const gx = x / scale, gz = z / scale;
  const ix = Math.floor(gx), iz = Math.floor(gz);
  const fx = gx - ix, fz = gz - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  return latticeHash(ix, iz, seed) * (1 - ux) * (1 - uz) +
    latticeHash(ix + 1, iz, seed) * ux * (1 - uz) +
    latticeHash(ix, iz + 1, seed) * (1 - ux) * uz +
    latticeHash(ix + 1, iz + 1, seed) * ux * uz;
};
/** Três oitavas correlacionadas a partir da escala base (metros). */
const fbm2 = (x: number, z: number, baseScale: number, seed = 0): number =>
  valueNoise(x, z, baseScale, seed) * 0.52 +
  valueNoise(x, z, baseScale / 2.13, seed + 7) * 0.28 +
  valueNoise(x, z, baseScale / 4.7, seed + 13) * 0.20;

function buildTerrain(world: World): THREE.Group {
  const t = world.terrain!;
  const width = t.maxX - t.minX;
  const depth = t.maxZ - t.minZ;
  // Refino 3: malha cheia tambem no celular. A metade da
  // resolucao (celula visual de ~25 m) ficava ate 0,47 m ACIMA da
  // grade jogavel no Quatro Cantos (p99 da diferenca: 0,48 m):
  // o terreno visual cobria o paralelepipedo da rua e enterrava
  // as canelas do avatar — era o "chao todo cor de areia" do
  // screenshot mobile. Custo declarado: +182 mil triangulos na
  // camada base e ~5 MB de atributos; a qualidade adaptativa
  // protege o FPS baixando pixelRatio/sombra antes.
  const step = 1;
  const gridX = t.gridX ?? t.grid;
  const gridY = t.gridY ?? t.grid;
  const segmentsX = Math.floor((gridX - 1) / step);
  const segmentsY = Math.floor((gridY - 1) / step);
  const geometry = new THREE.PlaneGeometry(width, depth, segmentsX, segmentsY);
  geometry.rotateX(-Math.PI / 2);
  const position = geometry.attributes.position;
  const colors = new Float32Array(position.count * 3);
  // Refino 3: o terreno nao e mais areia/khaki chapado. Antes, tudo
  // abaixo de 1,2 m (46,8% das celulas) era cor de areia e o resto
  // era um bege urbano unico — da vista aerea a cidade lia como
  // praia/deserto e o mar sumia no chao. Agora: leito submerso
  // verde-azulado escuro (o mar translucido le profundidade), faixa
  // de areia so na cota da praia, chao urbano cinza-esverdeado com
  // manchas de quintal/vegetacao por ruido deterministico, morro
  // verde com rocha no declive forte e borda do bbox desbotando
  // para a neblina (a reta do retangulo some no horizonte).
  const seabed = new THREE.Color(0x39585a);
  const wetSand = new THREE.Color(0xcbb489);
  const sand = new THREE.Color(0xe0cda3);
  const grass = new THREE.Color(0x718f5b);
  // Refino 4: chao urbano quente/cinzento dos dois lados da costura
  // (antes o oeste lia verde-azulado e a faixa vertical da camada
  // antiga aparecia na vista aerea).
  const urban = new THREE.Color(0x96917f);
  const lot = new THREE.Color(0x828a68); // quintal/terreno baldio
  const block = new THREE.Color(0xa29a86); // quadra edificada gasta
  const mangrove = new THREE.Color(0x5d7d5c); // mangue/estuario
  // Refino 8: mangue com copa escura/clara, lama de maré e canal
  // molhado — antes era um verde único chapado/quadriculado.
  const mangroveDark = new THREE.Color(0x3e6046);
  const mangroveLight = new THREE.Color(0x7a945f);
  const mudflat = new THREE.Color(0x6f6248); // lama exposta
  const channel = new THREE.Color(0x2c4a42); // canal/água escura
  const dryGrass = new THREE.Color(0x9aa065);
  const hill = new THREE.Color(0x5f8552);
  const rock = new THREE.Color(0x8a7a68);
  const haze = new THREE.Color(0x8fa8a0);
  const edgeEstuary = new THREE.Color(0x49665e);
  const edgeUrban = new THREE.Color(0x77755f);
  const centerX = (t.minX + t.maxX) / 2;
  const centerZ = (t.minZ + t.maxZ) / 2;
  // Cores de trabalho reutilizadas: 213 mil vértices sem clone
  // por vértice (boot no A56).
  const color = new THREE.Color();
  const scratch = new THREE.Color();

  const rowVerts = segmentsX + 1;
  const cellX = (t.maxX - t.minX) / (gridX - 1);
  const cellZ = (t.maxZ - t.minZ) / (gridY - 1);
  for (let i = 0; i < position.count; i++) {
    const row = Math.floor(i / rowVerts);
    const col = i % rowVerts;
    const h = t.heights[(row * step) * gridX + col * step];
    const wx = position.getX(i) + centerX;
    const wz = position.getZ(i) + centerZ;
    // Leito visual: celula de estuario/mar do MDT oscila entre
    // -0,7 e +0,6 m em fileiras e furava o plano do mar em
    // listras marrons. Abaixo de 0,35 m a malha visual assenta
    // em 0,12 m (a altura jogavel, heightAt, nao muda; praia e
    // area OSM desenhada por cima).
    position.setXYZ(i, wx,
      h < 0.35 ? Math.min(h, 0.12) : h, wz);
    // Declive local (vizinhos da grade) para rocha/terra exposta.
    const gx = Math.min(gridX - 2, Math.max(1, col * step));
    const gz = Math.min(gridY - 2, Math.max(1, row * step));
    const slope = Math.hypot(
      (t.heights[gz * gridX + gx + 1] - t.heights[gz * gridX + gx - 1]) /
        (2 * cellX),
      (t.heights[(gz + 1) * gridX + gx] - t.heights[(gz - 1) * gridX + gx]) /
        (2 * cellZ),
    );
    // Refino 8: máscaras suaves e deformadas por ruído no lugar
    // dos cortes retos antigos (wx>150, wz<1700, wx<250, h<1,35):
    // eram essas retas que desenhavam a costura Salgadinho/eixo e
    // a faixa vertical na vista aérea. Toda transição agora é
    // smoothstep de cota/declive/posição com warp espacial, e a
    // microvariação é fbm correlacionado (190 m + 44 m), nunca
    // hash por célula.
    const patch = fbm2(wx, wz, 190, 3);
    const micro = fbm2(wx, wz, 44, 29);
    const warp = h < 4 ? (fbm2(wx, wz, 340, 47) - 0.5) * 380 : 0;
    // Orla (leste/norte): praia só perto da costa, com a fronteira
    // ondulando ±~130 m em vez da reta x=150/z=1700.
    const coastMask = smoothstep(-80, 460, wx + warp * 0.7) *
      (1 - smoothstep(1450, 2100, wz + warp * 0.4));
    // Base urbana/morro: quadra gasta <-> quintal <-> grama seca,
    // mais verde subindo; sem degrau em h=38.
    const flatUrban = (1 - smoothstep(10, 22, h)) *
      (1 - smoothstep(0.14, 0.34, slope));
    color.copy(urban)
      .lerp(block, (0.18 + flatUrban * 0.5) * (0.45 + patch * 0.55))
      .lerp(lot, patch * 0.5)
      .lerp(dryGrass, smoothstep(0.55, 0.85, micro) * 0.35)
      .lerp(grass, Math.min(0.42, Math.max(0, h) / 70) *
        (0.4 + patch * 0.6));
    scratch.copy(hill).lerp(grass, 0.25 + patch * 0.35)
      .lerp(mangroveDark, smoothstep(0.6, 0.9, micro) * 0.4);
    color.lerp(scratch,
      smoothstep(22, 44, h + (patch - 0.5) * 12) * 0.88);
    // Mangue/estuário: terra baixa plana fora da orla. Copa com
    // manchas claras/escuras, lama de maré em manchas e canais
    // escuros ao longo das curvas de nível do ruído anisotrópico
    // (bandas estreitas onde o fbm cruza 0,5) — margem irregular,
    // sem grade de 6/13 m.
    const lowMask = (1 - smoothstep(1.05, 2.3, h + (micro - 0.5) * 0.5)) *
      (1 - smoothstep(0.09, 0.30, slope)) *
      (1 - coastMask * 0.88);
    if (lowMask > 0.01) {
      scratch.copy(mangroveDark)
        .lerp(mangroveLight, micro * 0.85)
        .lerp(mangrove, patch * 0.35)
        .lerp(lot, smoothstep(0.62, 0.9, patch) * 0.3);
      const mudMask = smoothstep(0.56, 0.80, fbm2(wx, wz, 88, 61));
      scratch.lerp(mudflat, mudMask * 0.55);
      const channelField = fbm2(wx * 0.45, wz, 130, 67);
      const channelMask = smoothstep(0.90, 0.985,
        1 - Math.abs(channelField - 0.5) * 2);
      scratch.lerp(channel, channelMask * 0.82);
      color.lerp(scratch, lowMask * 0.94);
    }
    // Areia da orla: molhada na cota baixa, seca/vegetada acima,
    // entrando e saindo por máscara (sem faixa reta).
    const sandMask = coastMask *
      smoothstep(-0.45, 0.05, h + (micro - 0.5) * 0.2) *
      (1 - smoothstep(1.1, 2.7, h + (patch - 0.5) * 0.8));
    if (sandMask > 0.01) {
      scratch.copy(wetSand)
        .lerp(sand, smoothstep(-0.1, 0.9, h))
        .lerp(grass, smoothstep(0.58, 0.88, patch) *
          smoothstep(0.7, 1.8, h) * 0.8);
      color.lerp(scratch, sandMask);
    }
    // Leito submerso: no mar é verde-azulado; no estuário (fora da
    // orla) vira lama/canal marrom-esverdeado, sem a poca azul.
    const seaMask = 1 - smoothstep(-0.5, 0.08, h + (micro - 0.5) * 0.22);
    if (seaMask > 0.01) {
      scratch.copy(seabed)
        .lerp(wetSand,
          THREE.MathUtils.clamp((h + 1.0) / 0.85, 0, 1) * 0.5)
        .lerp(mudflat, (1 - coastMask) * 0.55)
        .lerp(channel, (1 - coastMask) *
          smoothstep(0.5, 0.85, micro) * 0.45);
      color.lerp(scratch, seaMask);
    }
    // Rocha/terra exposta no declive, também por máscara suave.
    color.lerp(rock,
      smoothstep(0.5, 0.95, slope) * smoothstep(1.2, 3.2, h) * 0.6);
    // Microvariação correlacionada (não ruído uniforme): brilho e
    // calor variam juntos em manchas de dezenas de metros.
    color.multiplyScalar(0.94 + micro * 0.11 + (patch - 0.5) * 0.05);
    // Refino 10 — borda do bbox sem placa branca: o fade antigo
    // (94% para névoa clara em 780 m) pintava a faixa sul/sudeste
    // — nodata oceânico/estuário preenchido — como slab
    // branco-cinza listrado no A56. Agora o destino do fade é o
    // contexto real da célula (leito/estuário escuro na cota
    // baixa e na orla, urbano/morro gasto na terra alta), com
    // força menor e faixa mais curta: a reta some sem virar
    // maquete cortada nem inventar geografia fora do recorte.
    const edgeDist = Math.min(
      wx - t.minX, t.maxX - wx, wz - t.minZ, t.maxZ - wz,
    );
    if (edgeDist < 900) {
      const warpedEdge = edgeDist + (fbm2(wx, wz, 270, 83) - 0.5) * 520;
      const edgeT = 1 - smoothstep(0, 620, warpedEdge);
      const lowEdge = Math.max(
        1 - smoothstep(0.4, 2.2, h), coastMask * 0.85);
      scratch.copy(edgeUrban).lerp(haze, smoothstep(18, 55, h) * 0.55)
        .lerp(edgeEstuary, lowEdge);
      color.lerp(scratch, edgeT * 0.62);
    }
    colors.set([color.r, color.g, color.b], i * 3);
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  // Clone com repeat em metros do mundo (tile de ~14 m nos dois
  // eixos): o repeat 240x240 antigo esticava o grão 30x20 m e
  // desenhava a grade da textura na vista aérea.
  const grainBase = groundGrainTexture();
  const grain = {
    map: grainBase.map.clone(), bump: grainBase.bump.clone(),
    rough: grainBase.rough.clone(), normal: grainBase.normal?.clone(),
  };
  for (const tex of [grain.map, grain.bump, grain.rough, grain.normal]) {
    if (!tex) continue;
    tex.repeat.set(width / 14, depth / 14);
    tex.needsUpdate = true;
  }
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 1,
    map: grain.map, bumpMap: grain.bump, bumpScale: 0.18,
    normalMap: grain.normal, normalScale: new THREE.Vector2(0.35, 0.35),
    roughnessMap: grain.rough,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "terrain";
  mesh.receiveShadow = true;

  // Refino 8 — saia externa do terreno: o bbox corta morro/quadra
  // a 5–60 m de altura (borda norte: mediana 5,4 m, máx. 59,5 m)
  // sobre o disco a −0,55 m, e esse degrau reto era o "slab" e os
  // espinhos do horizonte. A saia nasce soldada nos vértices da
  // borda (mesma altura/cor) e desce em anéis irregulares
  // (distância e altura deformadas por fbm) até −0,35 m, sob o
  // mar a leste/norte e sobre o disco a oeste/sul, desbotando
  // para a neblina. Só fora do bbox: altura jogável não muda.
  // Custo: perímetro (~1.884 pontos) x 5 faixas ≈ 18,8 mil
  // triângulos na camada base, fatiados por tile como o terreno.
  const perimeter: { x: number; z: number; y: number;
    ox: number; oz: number; r: number; g: number; b: number }[] = [];
  const pushEdge = (row: number, col: number, ox: number, oz: number) => {
    const idx = row * rowVerts + col;
    const len = Math.hypot(ox, oz) || 1;
    perimeter.push({
      x: position.getX(idx), z: position.getZ(idx),
      y: position.getY(idx), ox: ox / len, oz: oz / len,
      r: colors[idx * 3], g: colors[idx * 3 + 1], b: colors[idx * 3 + 2],
    });
  };
  for (let col = 0; col <= segmentsX; col++) {
    pushEdge(0, col, col === 0 ? -1 : col === segmentsX ? 1 : 0, -1);
  }
  for (let row = 1; row <= segmentsY; row++) {
    pushEdge(row, segmentsX, 1, row === segmentsY ? 1 : 0);
  }
  for (let col = segmentsX - 1; col >= 0; col--) {
    pushEdge(segmentsY, col, col === 0 ? -1 : 0, 1);
  }
  for (let row = segmentsY - 1; row >= 1; row--) {
    pushEdge(row, 0, -1, 0);
  }
  const ringDist = [0, 70, 190, 420, 780, 1250];
  const apronPos: number[] = [];
  const apronCol: number[] = [];
  const apronUv: number[] = [];
  const apronIdx: number[] = [];
  // Refino 10: destino da saia por lado/contexto, nunca névoa
  // clara uniforme — leste/norte vira mar/estuário escuro, sul
  // (Recife/porto fora do recorte) estuário urbano gasto e
  // oeste/norte terra vegetada/urbana. Manchas fbm de dezenas a
  // centenas de metros quebram as listras radiais dos vértices
  // da borda que desenhavam o slab branco ao sul.
  const apronSea = new THREE.Color(0x2f5b5e);
  const apronSouth = new THREE.Color(0x5d6a58);
  const apronLand = new THREE.Color(0x5f7057);
  const apronUrban = new THREE.Color(0x7a7663);
  const apronChannel = new THREE.Color(0x2c4a42);
  for (const dist of ringDist) {
    for (const p of perimeter) {
      const warpDist = dist === 0 ? 0 :
        dist * (1 + (fbm2(p.x, p.z, 430, 131) - 0.5) * 0.55);
      const x = p.x + p.ox * warpDist;
      const z = p.z + p.oz * warpDist;
      const t = smoothstep(0, 1250, dist);
      const relief = dist === 0 ? 0 :
        (fbm2(x, z, 310, 137) - 0.5) *
        Math.min(7, Math.max(0, p.y) * 0.3) * (1 - t);
      const y = THREE.MathUtils.lerp(p.y, -0.35, Math.pow(t, 1.3)) +
        relief;
      const seaSide = THREE.MathUtils.clamp(
        0.5 + (p.ox - p.oz) * 0.5, 0, 1);
      const southSide = THREE.MathUtils.clamp(p.oz, 0, 1);
      scratch.copy(apronLand).lerp(apronSouth, southSide)
        .lerp(apronSea, seaSide * seaSide);
      // Manchas correlacionadas (quadra/mangue/canal) sobre o
      // destino: sem elas cada vértice da borda vira uma listra
      // radial até o fim da saia.
      const patchApron = fbm2(x, z, 330, 141);
      scratch.lerp(apronUrban,
        smoothstep(0.55, 0.85, patchApron) * (1 - seaSide) * 0.55);
      const channelApron = smoothstep(0.90, 0.985,
        1 - Math.abs(fbm2(x * 0.45, z, 170, 149) - 0.5) * 2);
      scratch.lerp(apronChannel, channelApron * 0.65);
      color.setRGB(p.r, p.g, p.b).lerp(scratch, smoothstep(40, 900, dist));
      const microApron = 0.92 + fbm2(x, z, 120, 139) * 0.16;
      apronPos.push(x, y, z);
      apronCol.push(
        color.r * microApron, color.g * microApron, color.b * microApron);
      apronUv.push(x / width + 0.5, 0.5 - z / depth);
    }
  }
  const ringSize = perimeter.length;
  for (let ring = 0; ring < ringDist.length - 1; ring++) {
    for (let i = 0; i < ringSize; i++) {
      const next = (i + 1) % ringSize;
      const a = ring * ringSize + i;
      const b = ring * ringSize + next;
      const c = (ring + 1) * ringSize + i;
      const d = (ring + 1) * ringSize + next;
      apronIdx.push(a, b, c, b, d, c); // normal para cima (+y)
    }
  }
  const apronGeo = new THREE.BufferGeometry();
  apronGeo.setAttribute("position",
    new THREE.Float32BufferAttribute(apronPos, 3));
  apronGeo.setAttribute("color",
    new THREE.Float32BufferAttribute(apronCol, 3));
  apronGeo.setAttribute("uv", new THREE.Float32BufferAttribute(apronUv, 2));
  apronGeo.setIndex(apronIdx);
  apronGeo.computeVertexNormals();
  const apron = new THREE.Mesh(apronGeo, material);
  apron.name = "terrain-apron";
  apron.receiveShadow = false;

  const group = new THREE.Group();
  group.add(mesh, apron);
  return group;
}

/** Grão de terra/grama procedural sobre o terreno e as áreas. */
interface GrainTexture {
  map: THREE.CanvasTexture; bump: THREE.CanvasTexture;
  rough: THREE.CanvasTexture; normal?: THREE.CanvasTexture;
}
let grainCache: GrainTexture | null = null;
function groundGrainTexture(): GrainTexture {
  if (grainCache) return grainCache;
  const created = groundGrainTextureUncached();
  grainCache = created;
  return created;
}
function groundGrainTextureUncached(): GrainTexture {
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  // Refino 8: grão por fbm de valor PERIÓDICO (rede com wrap),
  // não speckle uniforme nem manchas soltas: a textura repete a
  // cada ~14 m sem emenda visível e a variação é correlacionada
  // em 5 escalas (mancha larga -> grão fino), em vez do ruído
  // branco que aliasava em xadrez na vista aérea.
  const noiseSize = 256;
  const noiseCanvas = document.createElement("canvas");
  noiseCanvas.width = noiseCanvas.height = noiseSize;
  const noiseCtx = noiseCanvas.getContext("2d")!;
  const image = noiseCtx.createImageData(noiseSize, noiseSize);
  const periodicNoise = (
    u: number, v: number, period: number, seed: number,
  ): number => {
    const gx = u * period, gz = v * period;
    const ix = Math.floor(gx), iz = Math.floor(gz);
    const fx = gx - ix, fz = gz - iz;
    const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
    const wrap = (n: number) => ((n % period) + period) % period;
    return latticeHash(wrap(ix), wrap(iz), seed) * (1 - ux) * (1 - uz) +
      latticeHash(wrap(ix + 1), wrap(iz), seed) * ux * (1 - uz) +
      latticeHash(wrap(ix), wrap(iz + 1), seed) * (1 - ux) * uz +
      latticeHash(wrap(ix + 1), wrap(iz + 1), seed) * ux * uz;
  };
  for (let y = 0; y < noiseSize; y++) {
    for (let x = 0; x < noiseSize; x++) {
      const u = x / noiseSize, v = y / noiseSize;
      const n = periodicNoise(u, v, 4, 211) * 0.34 +
        periodicNoise(u, v, 8, 223) * 0.26 +
        periodicNoise(u, v, 16, 227) * 0.20 +
        periodicNoise(u, v, 32, 229) * 0.12 +
        periodicNoise(u, v, 64, 233) * 0.08;
      const warm = periodicNoise(u, v, 8, 239);
      const shade = 226 + (n - 0.5) * 52;
      const i = (y * noiseSize + x) * 4;
      image.data[i] = shade + (warm - 0.5) * 14;
      image.data[i + 1] = shade - 2;
      image.data[i + 2] = shade - 12 - (warm - 0.5) * 10;
      image.data[i + 3] = 255;
    }
  }
  noiseCtx.putImageData(image, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(noiseCanvas, 0, 0, size, size);
  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = coarsePointer ? 4 : 8;
  const bump = new THREE.CanvasTexture(canvas);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  const derived = derivePbr(canvas, {
    roughDark: 0.78, roughLight: 0.99, normalStrength: 0.9,
  });
  derived.rough.repeat.set(240, 240);
  derived.normal?.repeat.set(240, 240);
  return { map, bump, rough: derived.rough, normal: derived.normal };
}

/**
 * Áreas (parques, mata, praia, quadras...) subdivididas em grade de
 * 6 m recortada pelo polígono real, seguindo o terreno a +0,28 m.
 * Antes era uma ShapeGeometry só com altura nos vértices do OSM:
 * numa ladeira a placa cortava o morro e afundava/flutuava metros.
 * Cada tipo tem um deslocamento de milímetros (0,26–0,30 m) para
 * áreas sobrepostas (quadra dentro do parque, piscina no jardim)
 * não brigarem em z-fighting; água é plano na base da área.
 */
function buildAreas(
  world: World,
  heightAt: (x: number, z: number) => number,
): THREE.Group {
  const group = new THREE.Group();
  // Refino 3: paleta menos saturada/chapada e TODOS os tipos que
  // os dados trazem. Antes residential (2,67 km2 de quadras),
  // military (0,81), coastline (0,16), industrial (0,14) e outros
  // nao eram desenhados: 3,80 km2 caiam no bege do terreno e a
  // cidade lia como areia com predios espetados.
  const palette: Record<string, THREE.Color> = {
    park: new THREE.Color(0x5c8550), garden: new THREE.Color(0x6a9459),
    wood: new THREE.Color(0x44683f), forest: new THREE.Color(0x40643c),
    grass: new THREE.Color(0x7a9c5e), beach: new THREE.Color(0xe4d2a6),
    water: new THREE.Color(0x2f6b74), pitch: new THREE.Color(0x5d9455),
    cemetery: new THREE.Color(0x7d9470), swimming_pool: new THREE.Color(0x4f9dbd),
    nature_reserve: new THREE.Color(0x47734a),
    tree_row: new THREE.Color(0x59854c),
    residential: new THREE.Color(0x9b9684), // quadra: chao urbano gasto
    industrial: new THREE.Color(0x96938c), // patio de concreto
    military: new THREE.Color(0x7e8a6d), // campo/quartel
    coastline: new THREE.Color(0xdcc69c), // faixa de areia/pedra
    construction: new THREE.Color(0xb09a7c), // terra de obra
    brownfield: new THREE.Color(0x9a8a72),
    cliff: new THREE.Color(0x8a7a68),
    fitness_station: new THREE.Color(0x8f9a86),
    // Refino 8: tipos que as camadas trazem e caíam no terreno
    // chapado (wetland/mangue inclusive).
    wetland: new THREE.Color(0x4d7050), mangrove: new THREE.Color(0x46684a),
    scrub: new THREE.Color(0x71855c), heath: new THREE.Color(0x7d8a5e),
    meadow: new THREE.Color(0x86a866), orchard: new THREE.Color(0x5f8452),
    common: new THREE.Color(0x74945e),
    recreation_ground: new THREE.Color(0x7c9a62),
    village_green: new THREE.Color(0x6f9a5c),
  };
  // Ordem de empilhamento: o mais específico fica por cima.
  const stackRank: Record<string, number> = {
    residential: 0, military: 0, industrial: 0, brownfield: 0,
    construction: 0, coastline: 1, cliff: 1, wood: 2, forest: 2,
    wetland: 2, mangrove: 2, scrub: 3, heath: 3, orchard: 3,
    nature_reserve: 3, grass: 4, meadow: 4, common: 4,
    recreation_ground: 4, village_green: 5, park: 5, cemetery: 6,
    beach: 7, garden: 8, tree_row: 9, pitch: 10, fitness_station: 10,
    swimming_pool: 11,
  };
  const greenKinds = new Set([
    "park", "garden", "wood", "forest", "grass", "pitch", "cemetery",
    "nature_reserve", "tree_row", "military", "wetland", "mangrove",
    "scrub", "heath", "meadow", "orchard", "common",
    "recreation_ground", "village_green", "fitness_station",
  ]);
  const wetKinds = new Set(["wetland", "mangrove"]);
  // Terra e água em buffers separados: a água ganha material com
  // brilho (roughness baixa) sem custo de geometria nova além da
  // subdivisão do próprio polígono.
  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const waterPositions: number[] = [];
  const waterColors: number[] = [];
  const waterUvs: number[] = [];
  const waterIndices: number[] = [];
  const scratch = new THREE.Color();
  const dryTint = new THREE.Color(0x9aa065);
  const darkCanopy = new THREE.Color(0x39543e);
  const mudTint = new THREE.Color(0x6f6248);
  const channelTint = new THREE.Color(0x27473f);
  const commonGround = new THREE.Color(0x8f9078);
  const deepWater = new THREE.Color(0x1d4e57);
  const shallowWater = new THREE.Color(0x4d8a84);

  for (const area of world.areas) {
    const color = palette[area.kind];
    if (!color || area.polygon.length < 3) continue;
    const lift = 0.26 + (stackRank[area.kind] ?? 3) * 0.004;
    const isWater = area.kind === "water" ||
      area.kind === "swimming_pool";
    const targetPos = isWater ? waterPositions : positions;
    const targetCol = isWater ? waterColors : colors;
    const targetUv = isWater ? waterUvs : uvs;
    const targetIdx = isWater ? waterIndices : indices;
    // Vértices compartilhados dentro da área (normais suaves).
    const cache = new Map<string, number>();
    const vertexAt = (x: number, z: number, y: number): number => {
      const key = `${x.toFixed(3)},${z.toFixed(3)}`;
      let index = cache.get(key);
      if (index === undefined) {
        index = targetPos.length / 3;
        cache.set(key, index);
        targetPos.push(x, y, z);
        // Refino 8: cor por fbm correlacionado da posição no
        // mundo (150 m + 38 m). O hash por célula de 6 m antigo
        // (±10% de um vértice ao vizinho) era o quadriculado dos
        // planos verdes/mangue; agora a mancha atravessa a
        // fronteira entre polígonos/camadas sem degrau, e um
        // fundo comum mistura os tipos vizinhos (costura some).
        const patch = fbm2(x, z, 150, 101);
        const micro = fbm2(x, z, 38, 103);
        scratch.copy(color);
        if (isWater) {
          // Estuário/rio: fundo raso esverdeado, canal escuro em
          // bandas do ruído anisotrópico e lama nas manchas —
          // não mais o plano azul chapado. Piscina fica limpa.
          if (area.kind === "water") {
            scratch.lerp(shallowWater, smoothstep(0.45, 0.8, patch) * 0.55)
              .lerp(deepWater, smoothstep(0.55, 0.9, micro) * 0.5)
              .lerp(mudTint, smoothstep(0.62, 0.88,
                fbm2(x, z, 72, 109)) * 0.38);
            const channelField = fbm2(x * 0.45, z, 120, 113);
            scratch.lerp(channelTint, smoothstep(0.90, 0.985,
              1 - Math.abs(channelField - 0.5) * 2) * 0.7);
          }
          scratch.multiplyScalar(0.96 + micro * 0.08);
        } else if (greenKinds.has(area.kind)) {
          scratch.lerp(darkCanopy, smoothstep(0.55, 0.9, micro) * 0.45)
            .lerp(dryTint, smoothstep(0.55, 0.88, patch) * 0.4);
          if (wetKinds.has(area.kind)) {
            scratch.lerp(mudTint, smoothstep(0.56, 0.82,
              fbm2(x, z, 80, 127)) * 0.5);
            const channelField = fbm2(x * 0.45, z, 125, 131);
            scratch.lerp(channelTint, smoothstep(0.90, 0.985,
              1 - Math.abs(channelField - 0.5) * 2) * 0.75);
          }
          scratch.lerp(commonGround, 0.10 + patch * 0.10)
            .multiplyScalar(0.93 + micro * 0.13);
        } else {
          // Quadra/pátio/terra: desgaste e quintal em manchas
          // largas, fundo comum com o terreno (sem placa cinza).
          scratch.lerp(dryTint, smoothstep(0.5, 0.85, patch) * 0.35)
            .lerp(commonGround, 0.16 + micro * 0.14)
            .multiplyScalar(0.94 + micro * 0.11);
        }
        targetCol.push(scratch.r, scratch.g, scratch.b);
        targetUv.push(x, z);
      }
      return index;
    };
    // Leque de triângulos com normal para cima (+y): no plano xz
    // isso pede área assinada negativa; inverte se vier ao contrário.
    const addFan = (points: Vec2[], yAt: (x: number, z: number) => number): void => {
      if (points.length < 3) return;
      let twiceArea = 0;
      for (let i = 0; i < points.length; i++) {
        const p = points[i];
        const q = points[(i + 1) % points.length];
        twiceArea += p[0] * q[1] - q[0] * p[1];
      }
      const ordered = twiceArea > 0 ? [...points].reverse() : points;
      const ids = ordered.map(([x, z]) => vertexAt(x, z, yAt(x, z)));
      for (let i = 1; i < ids.length - 1; i++) {
        targetIdx.push(ids[0], ids[i], ids[i + 1]);
      }
    };

    // Refino 8: água também é subdividida (grade de 12 m recortada
    // pelo polígono, plano na base) — antes só tinha vértice no
    // contorno e o interior do estuário era um plano de cor única.
    const cell = isWater ? 12 : 6;
    const xs = area.polygon.map((p) => p[0]);
    const zs = area.polygon.map((p) => p[1]);
    const minX = Math.floor(Math.min(...xs) / cell) * cell;
    const maxX = Math.max(...xs);
    const minZ = Math.floor(Math.min(...zs) / cell) * cell;
    const maxZ = Math.max(...zs);
    const edges: [Vec2, Vec2][] = area.polygon.map((p, i) => [
      p, area.polygon[(i + 1) % area.polygon.length],
    ]);
    const yAt = isWater
      ? (): number => area.base + 0.02
      : (x: number, z: number): number => heightAt(x, z) + lift;
    // Recorte de Sutherland–Hodgman do polígono contra a célula.
    const clipToCell = (x0: number, z0: number): Vec2[] => {
      let poly = area.polygon;
      const clips: [(p: Vec2) => boolean, (a: Vec2, b: Vec2) => Vec2][] = [
        [(p) => p[0] >= x0, (a, b) => {
          const t = (x0 - a[0]) / (b[0] - a[0] || 1);
          return [x0, a[1] + (b[1] - a[1]) * t];
        }],
        [(p) => p[0] <= x0 + cell, (a, b) => {
          const t = (x0 + cell - a[0]) / (b[0] - a[0] || 1);
          return [x0 + cell, a[1] + (b[1] - a[1]) * t];
        }],
        [(p) => p[1] >= z0, (a, b) => {
          const t = (z0 - a[1]) / (b[1] - a[1] || 1);
          return [a[0] + (b[0] - a[0]) * t, z0];
        }],
        [(p) => p[1] <= z0 + cell, (a, b) => {
          const t = (z0 + cell - a[1]) / (b[1] - a[1] || 1);
          return [a[0] + (b[0] - a[0]) * t, z0 + cell];
        }],
      ];
      for (const [inside, intersect] of clips) {
        const next: Vec2[] = [];
        for (let i = 0; i < poly.length; i++) {
          const current = poly[i];
          const previous = poly[(i + poly.length - 1) % poly.length];
          const currentIn = inside(current);
          const previousIn = inside(previous);
          if (currentIn && !previousIn) next.push(intersect(previous, current));
          if (currentIn) next.push(current);
          else if (previousIn) next.push(intersect(previous, current));
        }
        poly = next;
        if (!poly.length) break;
      }
      return poly;
    };

    for (let z0 = minZ; z0 < maxZ; z0 += cell) {
      // Arestas que podem cruzar esta faixa de células.
      const rowEdges = edges.filter(([a, b]) =>
        Math.min(a[1], b[1]) <= z0 + cell && Math.max(a[1], b[1]) >= z0);
      for (let x0 = minX; x0 < maxX; x0 += cell) {
        const boundary = rowEdges.some(([a, b]) =>
          Math.min(a[0], b[0]) <= x0 + cell && Math.max(a[0], b[0]) >= x0);
        if (boundary) {
          addFan(clipToCell(x0, z0), yAt);
        } else if (pointInPolygon(x0 + cell / 2, z0 + cell / 2, area.polygon)) {
          addFan(
            [[x0, z0], [x0 + cell, z0], [x0 + cell, z0 + cell], [x0, z0 + cell]],
            yAt,
          );
        }
      }
    }
  }

  // UV das áreas já é metro do mundo: repeat 1/14 = mesmo tile de
  // ~14 m do terreno (o 0,14 antigo repetia a cada 7 m e a grade
  // da textura aparecia nos planos verdes).
  const grainBase = groundGrainTexture();
  const grain = {
    map: grainBase.map.clone(),
    bump: grainBase.bump.clone(),
    rough: grainBase.rough.clone(),
    normal: grainBase.normal?.clone(),
  };
  for (const tex of [grain.map, grain.bump, grain.rough, grain.normal]) {
    if (!tex) continue;
    tex.repeat.set(1 / 14, 1 / 14);
    tex.needsUpdate = true;
  }
  const buildAreaMesh = (
    pos: number[], col: number[], uv: number[], idx: number[],
    material: THREE.Material, name: string,
  ): void => {
    if (!idx.length) return;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position",
      new THREE.Float32BufferAttribute(pos, 3));
    geometry.setAttribute("color",
      new THREE.Float32BufferAttribute(col, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(idx);
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  buildAreaMesh(positions, colors, uvs, indices,
    new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 1,
      map: grain.map, bumpMap: grain.bump, bumpScale: 0.15,
      normalMap: grain.normal, normalScale: new THREE.Vector2(0.3, 0.3),
      roughnessMap: grain.rough,
    }), "areas");
  // Água de área (rio/estuário/piscina): brilho de sol/céu sem
  // transparência (sem briga de ordenação com o mar). +1 draw.
  buildAreaMesh(waterPositions, waterColors, waterUvs, waterIndices,
    new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.32, metalness: 0.05,
      envMapIntensity: 0.75,
      normalMap: grain.normal, normalScale: new THREE.Vector2(0.18, 0.18),
    }), "areas-water");

  // Mar: shader leve recortado pela grade do MDT (Refino 3).
  // Antes era um plano quadrado de 7 km a y=0,25 cobrindo tudo a
  // leste de x=-1700: 35,5% das celulas do terreno estao abaixo
  // disso (mar, estuario E bairro baixo ao sul/oeste — 562 celulas
  // construidas sob o plano), a cor dependia so do x e a espuma
  // era uma faixa reta; da vista aerea, metade da tela era areia/
  // turquesa chapado com borda reta. Agora a altura do terreno
  // vai numa textura de dados (349x349, ~0,5 MB): alpha zero em
  // terra firme, profundidade real tinge o raso, espuma nasce na
  // cota zero da costa de verdade e a borda do plano desbota na
  // neblina. Um draw call, sem textura externa.
  const t = world.terrain!;
  // Altura codificada em byte na faixa [-3, 9] m (passo de 4,7 cm,
  // filtro linear em qualquer GPU; acima de 9 m e terra firme e o
  // valor exato nao importa para o mar).
  const gridX = t.gridX ?? t.grid;
  const gridY = t.gridY ?? t.grid;
  const heightData = new Uint8Array(gridX * gridY);
  for (let i = 0; i < t.heights.length; i++) {
    heightData[i] = Math.round(
      (THREE.MathUtils.clamp(t.heights[i], -3, 9) + 3) / 12 * 255,
    );
  }
  const heightTex = new THREE.DataTexture(
    heightData, gridX, gridY, THREE.RedFormat, THREE.UnsignedByteType,
  );
  heightTex.magFilter = THREE.LinearFilter;
  heightTex.minFilter = THREE.LinearFilter;
  heightTex.wrapS = heightTex.wrapT = THREE.ClampToEdgeWrapping;
  heightTex.needsUpdate = true;
  const ocean = new THREE.Mesh(
    new THREE.PlaneGeometry(9600, 9600),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTime: { value: 0 },
        uSun: { value: new THREE.Vector3(0.62, 1.02, -0.30).normalize() },
        uHeightTex: { value: heightTex },
        uBounds: {
          value: new THREE.Vector4(t.minX, t.minZ, t.maxX, t.maxZ),
        },
        uFogColor: { value: new THREE.Color(0xd3e4ec) },
        uNight: { value: 0 },
        uTwilight: { value: 0 },
        uSunColor: { value: new THREE.Color(0xfff1d6) },
        uSkyColor: { value: new THREE.Color(0x7fbde4) },
        uFogNear: { value: 520 },
        uFogFar: { value: 3400 },
      },
      vertexShader: `
        varying vec3 vWorld;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorld = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uSun;
        uniform sampler2D uHeightTex;
        uniform vec4 uBounds;
        uniform vec3 uFogColor;
        uniform float uNight;
        uniform float uTwilight;
        uniform vec3 uSunColor;
        uniform vec3 uSkyColor;
        uniform float uFogNear;
        uniform float uFogFar;
        varying vec3 vWorld;
        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }
        float noise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x),
                     mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
        }
        float fbm(vec2 p) {
          return noise(p) * 0.55 + noise(p * 2.13 + 7.3) * 0.28 +
            noise(p * 4.7 + 13.1) * 0.17;
        }
        void main() {
          vec2 uv = (vWorld.xz - uBounds.xy) / (uBounds.zw - uBounds.xy);
          float ground = texture2D(uHeightTex, clamp(uv, 0.0, 1.0)).r
            * 12.0 - 3.0;
          // Refino 8: fora do bbox o mar só existe a leste e nos
          // cantos nordeste/sudeste, com a costa deformada por
          // ruído. Antes depth fora era >=0,55 em toda direção:
          // o plano virava um slab de mar sobre a terra ao sul e
          // a oeste do mapa. A mistura dentro/fora é suave
          // (±300 m), sem a reta do bbox.
          float coastWarp = (fbm(vWorld.xz * 0.0016) - 0.5) * 700.0;
          float eastSea = smoothstep(uBounds.z - 100.0,
            uBounds.z + 700.0, vWorld.x + coastWarp * 0.4);
          float northSea = smoothstep(0.0, 700.0, uBounds.y - vWorld.z) *
            smoothstep(450.0, 1500.0, vWorld.x + coastWarp);
          float southSea = smoothstep(0.0, 700.0, vWorld.z - uBounds.w) *
            smoothstep(650.0, 1750.0, vWorld.x + coastWarp);
          float outsideSea = max(eastSea, max(northSea, southSea));
          float depthOutside = mix(-0.9, 6.0, outsideSea);
          vec2 distIn = min(vWorld.xz - uBounds.xy,
            uBounds.zw - vWorld.xz);
          float insideSoft = smoothstep(-300.0, 300.0,
            min(distIn.x, distIn.y));
          float seabed = ground;
          // So leito de verdade assenta: terra baixa do Recife
          // (0,35-0,6 m) continua terra, senao o mar cobria o
          // bairro e as ruas furavam o plano em listras.
          if (seabed < 0.18) seabed = min(seabed, 0.12);
          float depth = mix(depthOutside, 0.35 - seabed, insideSoft);
          // Terra firme: sem mar por cima do bairro.
          // Refino 4: terra baixa (0,2-0,35 m) nao vira poca azul;
          // so leito/estuario de verdade recebe agua.
          float alpha = smoothstep(0.10, 0.34, depth);
          if (alpha < 0.004) discard;
          float deepMix = clamp(depth / 4.5, 0.0, 1.0);
          vec3 shallow = vec3(0.008, 0.205, 0.245);
          vec3 mid = vec3(0.004, 0.105, 0.205);
          vec3 deep = vec3(0.002, 0.065, 0.200);
          vec3 col = mix(shallow, mid, smoothstep(0.0, 0.45, deepMix));
          col = mix(col, deep, smoothstep(0.4, 1.0, deepMix));
          float patchNoise = fbm(vWorld.xz * 0.004); // 'patch' e palavra reservada no GLSL
          col = mix(col, vec3(0.110, 0.350, 0.270),
            (1.0 - deepMix) * smoothstep(0.55, 0.85, patchNoise) * 0.45);
          // Raso de estuário: lama esverdeada em manchas largas
          // correlacionadas, não turquesa uniforme até a margem.
          col = mix(col, vec3(0.150, 0.205, 0.095),
            (1.0 - deepMix) * smoothstep(0.52, 0.86,
              fbm(vWorld.xz * 0.0019 + 31.7)) * 0.42);
          // Ondulacao em duas escalas (perto le, longe nao vira ruido).
          vec2 p = vWorld.xz * 0.055;
          float n1 = noise(p + vec2(uTime * 0.22, uTime * 0.13));
          float n2 = noise(p * 2.7 - vec2(uTime * 0.31, 0.0));
          float camDist0 = distance(cameraPosition, vWorld);
          float detailFade = 1.0 - smoothstep(450.0, 1500.0, camDist0);
          float waveFade = 0.35 + 0.65 * detailFade;
          vec3 normal = normalize(vec3(
            (n1 - 0.5) * 0.72 * waveFade, 1.0,
            (n2 - 0.5) * 0.72 * waveFade));
          vec3 viewDir = normalize(cameraPosition - vWorld);
          float fresnel = pow(1.0 - max(dot(viewDir, normal), 0.0), 3.0);
          col = mix(col, uSkyColor, fresnel * 0.20);
          // Noite: agua escura azulada; crepusculo tinge o raso.
          col = mix(col, vec3(0.004, 0.018, 0.045), uNight * 0.82);
          col = mix(col, vec3(0.30, 0.16, 0.10),
            uTwilight * (1.0 - deepMix) * 0.28);
          vec3 halfDir = normalize(viewDir + uSun);
          float spec = pow(max(dot(normal, halfDir), 0.0), 240.0);
          col += uSunColor * spec * (1.5 - uNight * 0.55) * detailFade;
          // Espuma na linha d'agua real (profundidade ~0), animada,
          // com a margem deformada por ruído (sem faixa reta).
          float depthWarp = depth +
            (fbm(vWorld.xz * 0.010) - 0.5) * 0.55;
          float foamBand = 1.0 - smoothstep(0.30, 0.95, depthWarp);
          float foamNoise = noise(vWorld.xz * 0.30 +
            vec2(uTime * 0.45, uTime * 0.2));
          // Duas linhas de arrebentacao andando para a costa +
          // espuma rendada do ruido; legivel tambem da vista aerea.
          float breaker = smoothstep(0.72, 0.96,
            sin(depthWarp * 16.0 - uTime * 1.35 +
              noise(vWorld.xz * 0.018) * 4.5) * 0.5 + 0.5);
          float foam = foamBand * clamp(
            smoothstep(0.55, 0.86, foamNoise) * 0.85 + breaker * 0.55,
            0.0, 1.0);
          float foamFade = 0.5 + 0.5 * detailFade;
          vec3 foamColor = mix(vec3(0.930, 0.965, 0.945),
            vec3(0.42, 0.50, 0.58), uNight);
          col = mix(col, foamColor, foam * 0.52 * foamFade);
          // Neblina manual casada com a da cena + fade irregular
          // da borda do plano: o contorno de alpha zero ondula
          // para dentro (warp só negativo, nunca corta na reta
          // do quadrado de 9,6 km).
          float camDist = distance(cameraPosition, vWorld);
          float fogMix = smoothstep(uFogNear * 0.7, uFogFar * 0.8, camDist);
          col = mix(col, uFogColor, fogMix * 0.78);
          float planeEdgeDist = 4800.0 -
            max(abs(vWorld.x - 700.0), abs(vWorld.z - 1300.0));
          float edgeFade = smoothstep(0.0, 950.0,
            planeEdgeDist - fbm(vWorld.xz * 0.0013 + 57.1) * 750.0);
          gl_FragColor = vec4(col, alpha * 0.96 * edgeFade);
          #include <colorspace_fragment>
        }
      `,
    }),
  );
  ocean.name = "ocean";
  ocean.rotation.x = -Math.PI / 2;
  ocean.position.set(700, 0.35, 1300);
  ocean.renderOrder = 1;
  group.add(ocean);
  return group;
}

async function main(): Promise<void> {
  setLoading(4, "Baixando o mapa real de Olinda…");
  const world = await fetchJsonProgress<World>(
    "/data/olinda-sitio-historico.json", 4, 11,
    "Baixando o mapa real de Olinda…",
  );
  if (!world.terrain) {
    throw new Error(
      "olinda-sitio-historico.json veio sem terreno; mundo nao abre",
    );
  }
  setLoading(12, "Baixando a orla, Salgadinho e o relevo…");
  await yieldFrame();
  // Derivados do Refino 1 (18.621 edificações do nDSM PE3D) NÃO
  // bloqueiam mais a abertura: são baixados em segundo plano depois
  // do primeiro frame e entram pelo streaming por tile. Antes os
  // 6,5 MB de JSON + a construção de tudo travavam a aba no celular.
  let derivedFiles: string[] = [];
  const knownBuildingIds = new Set<number>();

  // Camadas de expansão em lista, da mais antiga para a mais nova:
  // Fase 4.1 (Salgadinho/orla) e eixo Encruzilhada/Campo Grande/
  // Arruda/Aflitos. Cada camada é opcional: se faltar ou falhar, o
  // mundo já carregado abre igual (fallback por camada). O terreno
  // válido é o da última camada que trouxer terreno (bbox maior).
  // Dedupe por id+geometria: objeto cortado na costura entre camadas
  // mantém os dois trechos (mesmo id OSM, geometria diferente), sem
  // duplicar o objeto idêntico já publicado.
  const centroid2 = (poly: [number, number][]): [number, number] => [
    poly.reduce((sum, p) => sum + p[0], 0) / poly.length,
    poly.reduce((sum, p) => sum + p[1], 0) / poly.length,
  ];
  const sameGeometry = (
    poly: [number, number][],
    existing: Map<number, [number, number][][]>,
    id: number,
  ): boolean => {
    const list = existing.get(id);
    if (!list) return false;
    const [cx, cz] = centroid2(poly);
    return list.some((other) => {
      const [ox, oz] = centroid2(other);
      return Math.hypot(cx - ox, cz - oz) < 2;
    });
  };
  const expansions = [
    { data: "/data/olinda-orla-salgadinho.json",
      terrain: "/data/terrain-4-1.json" },
    { data: "/data/recife-eixo-encruzilhada-arruda.json",
      terrain: "/data/terrain-eixo.json" },
  ];
  for (const [layerIndex, layer] of expansions.entries()) {
    try {
      const fromPct = 12 + layerIndex * 3;
      const [exp, terrain] = await Promise.all([
        fetchJsonProgress<World>(
          layer.data, fromPct, fromPct + 2,
          layerIndex === 0
            ? "Baixando a orla e Salgadinho…"
            : "Baixando Encruzilhada, Campo Grande, Arruda e Aflitos…",
        ),
        fetchJsonProgress<World["terrain"]>(
          layer.terrain, fromPct, fromPct + 2,
          "Baixando o relevo PE3D…",
        ).catch((error: unknown) => {
          bootWarnings.push(
            `Relevo ${layer.terrain} indisponivel: ${String(error)}`,
          );
          return null;
        }),
      ]);
      const buildingGeoms = new Map<number, [number, number][][]>();
      for (const b of world.buildings) {
        const list = buildingGeoms.get(b.id) ?? [];
        list.push(b.polygon);
        buildingGeoms.set(b.id, list);
      }
      world.buildings.push(...exp.buildings.filter(
        (b) => !sameGeometry(b.polygon, buildingGeoms, b.id)));
      const roadGeoms = new Map<number, [number, number][][]>();
      for (const r of world.roads) {
        const list = roadGeoms.get(r.id) ?? [];
        list.push(r.points.map((p) => [p[0], p[2]] as [number, number]));
        roadGeoms.set(r.id, list);
      }
      world.roads.push(...exp.roads.filter((r) => !sameGeometry(
        r.points.map((p) => [p[0], p[2]] as [number, number]),
        roadGeoms, r.id)));
      const areaKeys = new Set(world.areas.map((a) => {
        const [cx, cz] = centroid2(a.polygon);
        return `${a.kind}|${a.name}|${Math.round(cx / 25)}|${Math.round(cz / 25)}`;
      }));
      world.areas.push(...exp.areas.filter((a) => {
        const [cx, cz] = centroid2(a.polygon);
        const key = `${a.kind}|${a.name}|${Math.round(cx / 25)}|${Math.round(cz / 25)}`;
        if (areaKeys.has(key)) return false;
        areaKeys.add(key);
        return true;
      }));
      const poiIds = new Set(world.pois.map((p) => p.id));
      world.pois.push(...exp.pois.filter((p) => !poiIds.has(p.id)));
      const landmarkNames = new Set(world.landmarks.map((l) => l.name));
      world.landmarks.push(
        ...exp.landmarks.filter((l) => !landmarkNames.has(l.name)));
      // Derivados (Refino 1 e eixo) só registram os arquivos aqui;
      // download/parse depois do primeiro frame, em segundo plano.
      for (const file of [
        ...(exp.meta.stats.refino1?.derivedFiles ?? []),
        ...(exp.meta.stats.eixo?.derivedFiles ?? []),
      ]) {
        if (!derivedFiles.includes(file)) derivedFiles.push(file);
      }
      if (terrain) {
        world.terrain = terrain;
        world.meta.bbox = exp.meta.bbox;
      }
      const pe3dCredit =
        "PE3D — Pernambuco Tridimensional (MDT/MDE): Governo do " +
        "Estado de Pernambuco e Secretaria de Desenvolvimento Econômico";
      if (!world.meta.attribution.some(
        (a) => a.includes("Secretaria de Desenvolvimento"))) {
        world.meta.attribution.push(pe3dCredit);
      }
      await yieldFrame();
    } catch (error) {
      // Camada indisponivel nao derruba o mundo ja carregado, mas
      // tambem nao some em silencio: aviso vai para stats/streaming.
      bootWarnings.push(
        `Camada ${layer.data} indisponivel: ${String(error)}`,
      );
      console.warn("[Olinda] camada indisponivel", layer.data, error);
    }
  }
  for (const b of world.buildings) knownBuildingIds.add(b.id);
  world.meta.stats = {
    buildings: world.buildings.length,
    roads: world.roads.length,
    areas: world.areas.length,
    pois: world.pois.length,
    namedRoads: world.roads.filter((r) => r.name).length,
  };
  const t = world.terrain!;
  const terrainGridX = t.gridX ?? t.grid;
  const terrainGridY = t.gridY ?? t.grid;

  const heightAt = (x: number, z: number): number => {
    const fx = THREE.MathUtils.clamp((x - t.minX) / (t.maxX - t.minX), 0, 1) * (terrainGridX - 1);
    const fy = THREE.MathUtils.clamp((z - t.minZ) / (t.maxZ - t.minZ), 0, 1) * (terrainGridY - 1);
    const x0 = Math.min(terrainGridX - 2, Math.floor(fx));
    const y0 = Math.min(terrainGridY - 2, Math.floor(fy));
    const dx = fx - x0, dy = fy - y0;
    const i = y0 * terrainGridX + x0;
    return (
      t.heights[i] * (1 - dx) * (1 - dy) + t.heights[i + 1] * dx * (1 - dy) +
      t.heights[i + terrainGridX] * (1 - dx) * dy +
      t.heights[i + terrainGridX + 1] * dx * dy
    );
  };

  // Refino 2 — reassentar a soleira no terreno atual. A base de
  // parte dos predios do arquivo do Sitio Historico foi medida
  // contra a grade antiga; com o terreno expandido (4.1) 436
  // predios ficaram com base >1 m fora do terreno (p90 de
  // flutuacao 3,1 m em Salgadinho/Varadouro, max 7,9 m — auditoria
  // tools/refino2_audit.py): porta/interior nasciam no ar. Se a
  // base desvia >0,55 m do percentil 40 do terreno na planta, ela
  // desce/sobe para esse percentil (altura medida acima do solo
  // se preserva; o telhado acompanha).
  const reseatBases = (list: Building[]): number => {
    let moved = 0;
    for (const building of list) {
      const heights = building.polygon
        .map((pt) => heightAt(pt[0], pt[1]))
        .sort((a, b) => a - b);
      if (!heights.length) continue;
      // So mexe se a base esta fora da faixa do terreno da planta
      // inteira (flutuando acima do ponto mais alto ou afundada
      // abaixo do mais baixo, com folga de 0,55 m): em ladeira a
      // base legitima fica entre os extremos e nao se toca.
      const lo = heights[0];
      const hi = heights[heights.length - 1];
      if (building.base > hi + 0.55 || building.base < lo - 0.55) {
        building.base = heights[Math.floor(heights.length * 0.4)];
        moved++;
      }
    }
    return moved;
  };
  const reseatedCount = reseatBases(world.buildings);

  // Superfície pisável: o terreno cru fica 0,34 m abaixo da pista,
  // 0,48 m abaixo da calçada e 0,28 m abaixo das áreas — sem isso
  // pés e rodas afundam nessas alturas. A classificação aproxima a
  // fita real de streets.ts pela distância ao eixo da via (meia-pista
  // e calçada nominais por classe) e pelo polígono das áreas; vale a
  // superfície mais alta desenhada no ponto (calçada > pista > área).
  const PEDESTRIAN_KINDS = new Set(["footway", "path", "steps", "pedestrian", "cycleway"]);
  const MAJOR_KINDS = new Set([
    "primary", "primary_link", "secondary", "secondary_link",
    "tertiary", "trunk", "trunk_link", "busway",
  ]);
  interface SurfaceSegment {
    ax: number; az: number; bx: number; bz: number;
    ay: number; by: number; // cota do perfil suavizado (Refino 2)
    half: number; walk: number; name: string | null; pedestrian: boolean;
    lift: number; // prioridade de altura desenhada (ver surfaceY)
  }
  const surfaceSegments: SurfaceSegment[] = [];
  const surfaceGrid = new Map<string, number[]>();
  const SURFACE_CELL = 24;
  for (const road of world.roads) {
    const half = road.width / 2;
    const walk = PEDESTRIAN_KINDS.has(road.kind) || road.kind === "service"
      ? 0
      : MAJOR_KINDS.has(road.kind) ? 2.3 : 1.5;
    const profile = roadGradePoints(road, heightAt);
    // Refino 9: espelha a prioridade de altura que streets.ts
    // desenha (via maior +0,03, demais +0,015, pedestre 0, mais
    // (id%7)*0,002 contra z-fighting no cruzamento). Sem ela o
    // pé assentava até ~4 cm abaixo do pavimento desenhado.
    const lift = (MAJOR_KINDS.has(road.kind) ? 0.03
      : PEDESTRIAN_KINDS.has(road.kind) ? 0 : 0.015) +
      (Math.abs(road.id) % 7) * 0.002;
    for (let i = 0; i < profile.length - 1; i++) {
      const a = profile[i];
      const b = profile[i + 1];
      const index = surfaceSegments.length;
      surfaceSegments.push({
        ax: a.x, az: a.z, bx: b.x, bz: b.z, ay: a.y, by: b.y, half, walk,
        name: road.name, pedestrian: PEDESTRIAN_KINDS.has(road.kind),
        lift,
      });
      const pad = half + walk + 1.4;
      for (let cx = Math.floor((Math.min(a.x, b.x) - pad) / SURFACE_CELL);
           cx <= Math.floor((Math.max(a.x, b.x) + pad) / SURFACE_CELL); cx++) {
        for (let cz = Math.floor((Math.min(a.z, b.z) - pad) / SURFACE_CELL);
             cz <= Math.floor((Math.max(a.z, b.z) + pad) / SURFACE_CELL); cz++) {
          const key = `${cx},${cz}`;
          const list = surfaceGrid.get(key) ?? [];
          list.push(index);
          surfaceGrid.set(key, list);
        }
      }
    }
  }
  const AREA_KINDS = new Set([
    "park", "garden", "wood", "forest", "grass", "beach", "water",
    "pitch", "cemetery", "swimming_pool", "nature_reserve", "tree_row",
  ]);
  const surfaceAreas = world.areas
    .filter((area) => AREA_KINDS.has(area.kind))
    .map((area) => ({
      area,
      minX: Math.min(...area.polygon.map((p) => p[0])),
      maxX: Math.max(...area.polygon.map((p) => p[0])),
      minZ: Math.min(...area.polygon.map((p) => p[1])),
      maxZ: Math.max(...area.polygon.map((p) => p[1])),
    }));
  const segmentDistance2 = (
    x: number, z: number, s: SurfaceSegment,
  ): number => {
    const dx = s.bx - s.ax;
    const dz = s.bz - s.az;
    const len2 = dx * dx + dz * dz || 1;
    const tt = THREE.MathUtils.clamp(((x - s.ax) * dx + (z - s.az) * dz) / len2, 0, 1);
    return (x - (s.ax + dx * tt)) ** 2 + (z - (s.az + dz * tt)) ** 2;
  };
  // Refino 2: a superficie pisavel segue o perfil planar desenhado
  // (greide suavizado + abaulamento), nao o terreno cru + degrau.
  // Meio-fio vira rampa de 0,9 m (guia rebaixada) em vez de degrau
  // invisivel de 0,14 m, e a borda externa desce pela saia/talude
  // ate o terreno em 0,9 m. Vale a superficie mais alta no ponto.
  const surfaceY = (x: number, z: number): number => {
    const ground = heightAt(x, z);
    // Correcao 25/12 (screenshot do dono): vale a fita desenhada
    // mais perto do ponto, nao a mais alta entre todas as vias
    // cujo alcance nominal cobre o ponto. O maximo antigo somava
    // greide de rua vizinha/paralela (ou de fita estreitada pela
    // fachada em streets.ts) e levantava pes/rodas acima do piso
    // visivel. Candidatos a ate 0,5 m da mesma distancia (cruzamento)
    // desempatam pela superficie mais alta, que e a desenhada por cima.
    let best = ground;
    let bestScore = Infinity;
    let coverMax = -Infinity;
    const key = `${Math.floor(x / SURFACE_CELL)},${Math.floor(z / SURFACE_CELL)}`;
    for (const index of surfaceGrid.get(key) ?? []) {
      const s = surfaceSegments[index];
      const dx = s.bx - s.ax;
      const dz = s.bz - s.az;
      const len2 = dx * dx + dz * dz || 1;
      const tt = THREE.MathUtils.clamp(
        ((x - s.ax) * dx + (z - s.az) * dz) / len2, 0, 1);
      const dist = Math.hypot(x - (s.ax + dx * tt), z - (s.az + dz * tt));
      const reach = s.half + s.walk;
      if (dist > reach + 0.45) continue;
      const gradeY = s.ay + (s.by - s.ay) * tt;
      const roadY = gradeY + 0.34 + s.lift -
        ROAD_CROSSFALL * Math.min(dist, s.half);
      let surf: number;
      if (s.walk > 0) {
        // Refino 9: mesma conta da fita desenhada em streets.ts —
        // walkOff = 0,48+lift+ROAD_CROSSFALL*inner e o canto cai
        // WALK_CROSSFALL*dist a partir do eixo. A fórmula antiga
        // subtraía o abaulamento (0,48−0,02*half−…): em avenida
        // larga da Encruzilhada (half≈7 m) o pé ficava ~0,25 m
        // abaixo da calçada desenhada — pé truncado e blob de
        // contato (a +0,03 do grupo) enterrado junto, sem sombra.
        const walkY = gradeY + 0.48 + s.lift +
          ROAD_CROSSFALL * s.half - WALK_CROSSFALL * dist;
        if (dist <= s.half - 0.45) surf = roadY;
        else if (dist >= s.half + 0.45) surf = walkY;
        else {
          const k = (dist - (s.half - 0.45)) / 0.9;
          const smooth = k * k * (3 - 2 * k);
          surf = roadY + (walkY - roadY) * smooth;
        }
      } else {
        surf = roadY;
      }
      if (dist > reach) {
        const k = (dist - reach) / 0.45;
        surf = surf + (ground - surf) * (k * k * (3 - 2 * k));
      }
      const score = dist - reach; // <=0 dentro da fita; menor = mais central
      if (score < bestScore - 0.5 ||
          (score <= bestScore + 0.5 && surf > best)) {
        best = surf;
        bestScore = Math.min(bestScore, score);
      }
      // Refino 9: no cruzamento as fitas se sobrepõem e quem
      // aparece é a mais alta desenhada sobre o ponto — assentar
      // só pela via "mais central" enterrava o pé na fita vizinha
      // mais alta (Encruzilhada). Teto de +0,30 m sobre a escolhida
      // para fita estreitada pela fachada não levantar o pé no ar.
      if (dist <= reach && surf > coverMax) coverMax = surf;
    }
    if (bestScore < Infinity) {
      return Math.max(best, Math.min(coverMax, best + 0.30), ground);
    }
    let lift = 0;
    for (const { area, minX, maxX, minZ, maxZ } of surfaceAreas) {
      if (x < minX || x > maxX || z < minZ || z > maxZ) continue;
      if (!pointInPolygon(x, z, area.polygon)) continue;
      if (area.kind === "water") return area.base + 0.02;
      lift = Math.max(lift, 0.28);
    }
    return ground + lift;
  };

  // Ponto de rua real mais perto (projecao no eixo + calçada):
  // atalho de bairro/teleporte nao pousa mais em lote vazio.
  const snapToStreet = (
    x: number, z: number, maxDist = 320,
  ): { x: number; z: number; dist: number } | null => {
    let best: { x: number; z: number; dist: number } | null = null;
    for (const s of surfaceSegments) {
      if (s.pedestrian) continue;
      const dx = s.bx - s.ax;
      const dz = s.bz - s.az;
      const len2 = dx * dx + dz * dz;
      if (len2 < 16) continue;
      const tt = THREE.MathUtils.clamp(
        ((x - s.ax) * dx + (z - s.az) * dz) / len2, 0, 1);
      const px = s.ax + dx * tt;
      const pz = s.az + dz * tt;
      const dist = Math.hypot(x - px, z - pz);
      if (dist > maxDist || (best && dist >= best.dist)) continue;
      const len = Math.sqrt(len2);
      const nx = -dz / len;
      const nz = dx / len;
      const side = (x - px) * nx + (z - pz) * nz >= 0 ? 1 : -1;
      const off = Math.min(s.half + 0.8, s.half + Math.max(0.4, s.walk - 0.4));
      best = { x: px + nx * side * off, z: pz + nz * side * off, dist };
    }
    return best;
  };

  // Fase 4.0: mundo fatiado em tiles de 256 m com LOD por distância
  // (src/tiles.ts). Base = terreno/áreas/ruas/paredes/telhados
  // (skyline + vista aérea inteira); detail = fachada/vidro/
  // esquadria/faixas/vegetação/postes (some longe, sub-pixel).
  // No celular os raios encolhem (a vista aérea continua expandindo
  // a base até cobrir o mapa inteiro).
  const tileWorld = new TileWorld(coarsePointer
    ? { base: 1700, mid: 820, detail: 340 }
    : undefined);
  setLoading(20, "Montando o relevo e as áreas verdes…");
  await yieldFrame();
  tileWorld.add(buildTerrain(world), () => "base");
  const areasGroup = buildAreas(world, heightAt);
  // O mar nao entra no streaming por tile: o plano de 9,6 km
  // clonado por tile sumia nos tiles fora do raio (na vista aerea
  // inteira o sul mostrava o disco distante cinza-verde no lugar
  // do mar). Um draw call direto na cena.
  const oceanMesh0 = areasGroup.getObjectByName("ocean");
  if (oceanMesh0) {
    scene.add(oceanMesh0);
    (window as unknown as { __olindaOcean?: unknown }).__olindaOcean =
      oceanMesh0;
  }
  tileWorld.add(areasGroup, () => "mid");
  // Ruas em lotes com respiro entre eles: construir as 2.329 vias
  // numa chamada só era um bloco síncrono de segundos no celular.
  const roadBatch = coarsePointer ? 175 : 350;
  for (let i = 0; i < world.roads.length; i += roadBatch) {
    setLoading(
      26 + 18 * (i / world.roads.length),
      "Pavimentando as ruas reais…",
    );
    await yieldFrame();
    tileWorld.add(
      buildStreets(
        world.roads.slice(i, i + roadBatch), heightAt, world.buildings,
      ),
      (obj) => (obj.name === "markings" ? "detail" : "mid"),
    );
  }
  // Edificações por streaming (src/building-stream.ts): completo só
  // no entorno do spawn, impostor ao redor, resto em segundo plano.
  // Nenhuma construção some — longe ela é volume com planta, altura
  // e cores reais; ao aproximar, o tile sobe para o build completo.
  const spawn = world.landmarks.find((p) => p.name === "Quatro Cantos") ??
    world.landmarks[0];
  // Deep-link ?place= nasce lá: o entorno completo é o do destino,
  // não o dos Quatro Cantos.
  const wantedPlace = new URLSearchParams(window.location.search)
    .get("place")?.toLowerCase();
  const bootFocus = wantedPlace
    ? [...world.landmarks, ...world.pois].find(
        (p) => p.name.toLowerCase() === wantedPlace,
      ) ?? spawn
    : spawn;
  const buildingStream = new BuildingStream(
    tileWorld, world.roads, heightAt,
    {
      // Completo só onde o detalhe é visível (raio detail dos
      // tiles); além disso o impostor já forma a mesma silhueta.
      fullRadius: coarsePointer ? 340 : 460,
      downgradeRadius: coarsePointer ? 900 : 1100,
      batchSize: coarsePointer ? 35 : 70,
    },
  );
  buildingStream.addBuildings(world.buildings);
  setLoading(46, "Levantando as construções do entorno…");
  await buildingStream.buildNear(
    new THREE.Vector3(bootFocus.x, bootFocus.y, bootFocus.z),
    coarsePointer ? 1100 : 1900,
    (done, total) => setLoading(
      46 + 34 * (total ? done / total : 1),
      "Levantando as construções do entorno…",
    ),
  );
  setLoading(84, "Plantando árvores e postes…");
  const areaBatch = Math.ceil(world.areas.length / 4);
  for (let i = 0; i < world.areas.length; i += areaBatch) {
    await yieldFrame();
    tileWorld.add(
      buildVegetation(
        world.areas.slice(i, i + areaBatch),
        heightAt, world.buildings, world.roads,
        // Arvores de calcada uma vez so (antes os 4 lotes de areas
        // repetiam as mesmas ~1.000 instancias nos mesmos pontos).
        { streetTrees: i === 0 },
      ),
      () => "detail",
    );
  }
  for (let i = 0; i < world.roads.length; i += 600) {
    await yieldFrame();
    tileWorld.add(
      buildStreetLights(
        world.roads.slice(i, i + 600), heightAt, world.buildings,
      ),
      () => "detail",
    );
    // Refino 5: mobiliario urbano instanciado, so no raio detail.
    tileWorld.add(
      buildStreetFurniture(
        world.roads.slice(i, i + 600), heightAt, world.buildings,
      ),
      () => "detail",
    );
  }
  scene.add(tileWorld.group);
  // Refino 3: disco distante sob o mapa — fora do bbox nao e mais
  // vazio/ceu colado no chao nem a reta do retangulo do terreno:
  // terra/estuario em cor de neblina ate o horizonte (o mar, com
  // fade proprio, desenha por cima a leste). 1 draw call.
  // Refino 8: 128 lados (o polígono de 48 desenhava cordas retas
  // no horizonte), manchas fbm de terra/quadra e fade radial
  // irregular que zera antes da borda geométrica — sem arco,
  // sem slab e sem espinhos de borda.
  {
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(5000, 128),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        fog: false,
        uniforms: {
          uLand: { value: new THREE.Color(0x4e5f4c) },
          uHaze: { value: new THREE.Color(0xa9c0c4) },
          uCenter: {
            value: new THREE.Vector2(
              (t.minX + t.maxX) / 2, (t.minZ + t.maxZ) / 2,
            ),
          },
        },
        vertexShader: `
          varying vec3 vWorld;
          void main() {
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorld = wp.xyz;
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: `
          uniform vec2 uCenter;
          uniform vec3 uLand;
          uniform vec3 uHaze;
          varying vec3 vWorld;
          float hash(vec2 p) {
            return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
          }
          float noise(vec2 p) {
            vec2 i = floor(p), f = fract(p);
            vec2 u = f * f * (3.0 - 2.0 * f);
            return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x),
                       mix(hash(i + vec2(0, 1)),
                           hash(i + vec2(1, 1)), u.x), u.y);
          }
          float fbm(vec2 p) {
            return noise(p) * 0.55 + noise(p * 2.13 + 7.3) * 0.28 +
              noise(p * 4.7 + 13.1) * 0.17;
          }
          void main() {
            float d = distance(vWorld.xz, uCenter);
            // Contorno irregular: o raio efetivo ondula ±400 m.
            float warped = d + (fbm(vWorld.xz * 0.0011 + 19.3) - 0.5) * 800.0;
            // Terra distante com manchas de vegetação/quadra, não
            // um verde único chapado até o horizonte.
            // Refino 10: entorno com manchas de vegetação,
            // quadra gasta e canal/estuário em escalas largas;
            // névoa só no horizonte. Antes o fade começava a
            // 1,3 km do centro e quase todo o fundo da vista
            // aérea era um verde-cinza chapado de maquete.
            float patchA = fbm(vWorld.xz * 0.0022);
            float patchB = fbm(vWorld.xz * 0.0009 + 43.9);
            vec3 col = uLand * (0.78 + patchA * 0.42);
            col = mix(col, uLand * vec3(1.35, 1.26, 1.02),
              smoothstep(0.55, 0.85, patchB) * 0.55);
            float channelBand = smoothstep(0.90, 0.985,
              1.0 - abs(fbm(vec2(vWorld.x * 0.00045, vWorld.z * 0.0011)
                + 71.7) - 0.5) * 2.0);
            col = mix(col, uLand * vec3(0.45, 0.72, 0.68),
              channelBand * 0.6);
            col = mix(col, uHaze, smoothstep(2800.0, 5000.0, warped));
            float alpha = 1.0 - smoothstep(3600.0, 4900.0,
              d + fbm(vWorld.xz * 0.0011 + 19.3) * 800.0);
            gl_FragColor = vec4(col, alpha);
            #include <colorspace_fragment>
          }
        `,
      }),
    );
    disc.rotation.x = -Math.PI / 2;
    disc.position.set(
      (t.minX + t.maxX) / 2, -0.55, (t.minZ + t.maxZ) / 2,
    );
    disc.name = "distant-ground";
    disc.renderOrder = -1; // sempre sob o mar (renderOrder 1)
    scene.add(disc);
  }
  setLoading(90, "Preparando avatar, carro e pontos reais…");
  await yieldFrame();
  const oceanMesh = scene.getObjectByName("ocean") as THREE.Mesh | undefined;
  const oceanUniforms = oceanMesh
    ? (oceanMesh.material as THREE.ShaderMaterial).uniforms
    : null;

  // Fase 3: avatar, colisão com prédios reais, portas e veículo.
  const start = world.landmarks.find((p) => p.name === "Quatro Cantos") ?? world.landmarks[0];
  const collision = new CollisionWorld(world.buildings, world.roads);
  // Refino 6: sinalização dinâmica (nomes reais OSM, semáforos e
  // placas inferidos declarados) + tráfego/pedestres perto do foco.
  setLoading(92, "Ligando sinalizacao, trafego e som ambiente…");
  const [
    { buildSignage }, { buildLife }, { createAmbience },
  ] = await Promise.all([
    import("./signage"), import("./life"), import("./ambience"),
  ]);
  const signage = buildSignage(world.roads, heightAt,
    (x, z) => collision.buildingAt(x, z) !== null);
  scene.add(signage.group);
  const life = buildLife(
    world.roads, surfaceY,
    (x, z) => collision.buildingAt(x, z) !== null,
    signage.signalState,
    { x: start.x, z: start.z },
  );
  scene.add(life.group);
  const ambience = createAmbience();
  const enterables = buildEnterables(
    [...world.pois, ...world.landmarks.map((l) => ({ ...l, landmark: true }))], collision, world.roads, heightAt,
  );
  scene.add(buildDoorMarkers(enterables));

  // Fase 4: pinos de todos os pontos comerciais/públicos por grupo.
  const pins = buildPins(world.pois, { enterables });
  scene.add(pins.mesh);
  let showPins = true;
  let pinsVisible = 0;

  const avatar = createAvatar({ hero: true });
  const player = avatar.group;
  scene.add(player);

  const car = createCar();
  // Yaw primeiro, depois pitch/roll da ladeira: sem YXZ a inclinação
  // gira junto com a direção e o carro entorta nas curvas em morro.
  car.group.rotation.order = "YXZ";

  // Colisão do carro como OBB aproximada por dois círculos r=0,85 m
  // em z=±0,95 m locais. O círculo único r=1,65 de antes deixava a
  // frente penetrar 0,24 m na parede e criava parede invisível de
  // 0,84 m nas laterais.
  const carCircle = new THREE.Vector3();
  const resolveCarCollision = (): boolean => {
    const yaw = car.group.rotation.y;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    let hit = false;
    for (let pass = 0; pass < 3; pass++) {
      let moved = false;
      for (const localZ of [0.95, -0.95]) {
        carCircle.set(
          car.group.position.x + fx * localZ,
          car.group.position.y,
          car.group.position.z + fz * localZ,
        );
        const beforeX = carCircle.x;
        const beforeZ = carCircle.z;
        if (collision.resolve(carCircle, 0.85)) {
          car.group.position.x += carCircle.x - beforeX;
          car.group.position.z += carCircle.z - beforeZ;
          hit = moved = true;
        }
      }
      if (!moved) break;
    }
    return hit;
  };

  // Assenta o carro nas quatro rodas: altura, pitch e roll plenos a
  // partir da superfície nos contatos (eixos do modelo: frente
  // z=+1,10, traseira z=-1,35, bitola 1,31 m). Sem os fatores de
  // atenuação antigos (0,85/0,7), que deixavam roda flutuando.
  const settleCarOnWheels = (snap: boolean, dt = 0): void => {
    const yaw = car.group.rotation.y;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const rx = fz, rz = -fx; // eixo local +x (esquerda) no mundo
    const contact = (localX: number, localZ: number): number => surfaceY(
      car.group.position.x + rx * localX + fx * localZ,
      car.group.position.z + rz * localX + fz * localZ,
    );
    const frontLeft = contact(0.655, 1.10);
    const frontRight = contact(-0.655, 1.10);
    const rearLeft = contact(0.655, -1.35);
    const rearRight = contact(-0.655, -1.35);
    const front = (frontLeft + frontRight) / 2;
    const rear = (rearLeft + rearRight) / 2;
    const left = (frontLeft + rearLeft) / 2;
    const right = (frontRight + rearRight) / 2;
    const targetY = rear + (front - rear) * (1.35 / 2.45);
    const targetPitch = -Math.atan2(front - rear, 2.45);
    const targetRoll = Math.atan2(left - right, 1.31);
    if (snap) {
      car.group.position.y = targetY;
      car.group.rotation.x = targetPitch;
      car.group.rotation.z = targetRoll;
    } else {
      const k = Math.min(1, dt * 10);
      car.group.position.y += (targetY - car.group.position.y) * k;
      car.group.rotation.x += (targetPitch - car.group.rotation.x) * k;
      car.group.rotation.z += (targetRoll - car.group.rotation.z) * k;
    }
  };

  // Avatar andando também colide com o carro estacionado (mesmos
  // dois círculos + raio do avatar), em vez de atravessar a lataria.
  const resolvePlayerVsCar = (): void => {
    const yaw = car.group.rotation.y;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    for (const localZ of [0.95, -0.95]) {
      const cx = car.group.position.x + fx * localZ;
      const cz = car.group.position.z + fz * localZ;
      let dx = player.position.x - cx;
      let dz = player.position.z - cz;
      const dist = Math.hypot(dx, dz);
      const minDist = 0.85 + 0.45;
      if (dist >= minDist) continue;
      if (dist < 0.001) { dx = fz; dz = -fx; }
      else { dx /= dist; dz /= dist; }
      player.position.x = cx + dx * minDist;
      player.position.z = cz + dz * minDist;
    }
  };

  // Carro estacionado perto dos Quatro Cantos (Refino 9): pose só
  // aceita com footprint inteiro livre e saída segura; sem pose
  // segura, maior folga + resolve de círculos como último recurso.
  {
    const pose = findSafeCarSpawn(collision, surfaceSegments,
      start.x + 16, start.z + 12, start.x, start.z);
    if (pose) {
      car.group.position.set(pose.x, 0, pose.z);
      car.group.rotation.y = pose.yaw;
      if (!pose.safe) resolveCarCollision();
    } else {
      car.group.position.set(start.x + 14, 0, start.z + 10);
      resolveCarCollision();
    }
    settleCarOnWheels(true);
  }
  scene.add(car.group);

  player.position.set(start.x, surfaceY(start.x, start.z), start.z);
  collision.resolve(player.position, 0.45);
  resolvePlayerVsCar();
  player.position.y = surfaceY(player.position.x, player.position.z);
  // Modelos 3D reais (GLB CC0 customizados); procedural é o fallback.
  // Só depois do primeiro frame: os 4,7 MB em base64 não competem
  // com o boot nem com o streaming das construções.
  const startModels = (): void => {
    // Code-splitting: models.ts (GLB/cockpit) so baixa depois do
    // primeiro frame, fora do chunk inicial.
    void import("./models").then(({ loadHeroModel, loadCarModel }) => {
      loadHeroModel(avatar).catch((error: unknown) => {
        bootWarnings.push(`Modelo do avatar indisponivel: ${String(error)}`);
        console.warn("[Olinda] GLB do avatar falhou; mantendo o procedural.", error);
      });
      loadCarModel(car).catch((error: unknown) => {
        bootWarnings.push(`Modelo do carro indisponivel: ${String(error)}`);
        console.warn("[Olinda] GLB do carro falhou; mantendo o procedural.", error);
      });
    }).catch((error: unknown) => {
      bootWarnings.push(`Modulo de modelos indisponivel: ${String(error)}`);
    });
  };
  const carSign = createSign("🚗 Seu carro");
  carSign.scale.setScalar(0.72);
  // Placa sempre legível: não é ocluída por casarão/morro (o chip
  // do HUD cobre o caso fora do quadro). renderOrder alto p/
  // desenhar por cima de vidros/pinos transparentes.
  const carSignMat = carSign.material as THREE.MeshBasicMaterial;
  carSignMat.depthTest = false;
  carSignMat.depthWrite = false;
  carSign.renderOrder = 999;
  carSign.frustumCulled = false;
  scene.add(carSign);
  // Chip do HUD com distância/direção do carro (criado aqui p/
  // não mexer no index.html; estilo em style.css #car-chip).
  const carChip = document.createElement("div");
  carChip.id = "car-chip";
  carChip.setAttribute("role", "status");
  const carChipArrow = document.createElement("span");
  carChipArrow.id = "car-chip-arrow";
  carChipArrow.textContent = "↑";
  const carChipText = document.createElement("span");
  carChip.append(carChipArrow, carChipText);
  document.body.appendChild(carChip);
  let lastCarChipUpdate = 0;

  const updateStatsText = (): void => {
    const stats = world.meta.stats;
    statsEl.textContent =
      `${stats.buildings.toLocaleString("pt-BR")} construções · ` +
      `${stats.roads.toLocaleString("pt-BR")} trechos de via · ` +
      `${stats.namedRoads} ruas nomeadas · ${stats.pois} pontos reais`;
  };
  updateStatsText();
  // Atribuição completa no desktop; no mobile, versão curta legível
  // (texto completo continua no title).
  const fullAttribution = world.meta.attribution.join(" · ")
    + " · Modelos do avatar e do carro: Mint (CC0), customizados";
  attributionEl.title = fullAttribution;
  const attributionQuery = window.matchMedia("(max-width: 760px)");
  const applyAttribution = (): void => {
    attributionEl.textContent = attributionQuery.matches
      ? "© OpenStreetMap (ODbL) · PE3D (MDT/MDE): Governo de PE e Secretaria de Desenvolvimento Econômico"
      : fullAttribution;
  };
  applyAttribution();
  attributionQuery.addEventListener("change", applyAttribution);

  // Rótulos dos pontos de referência, logo acima do telhado
  // aproximado do prédio do ponto (antes era place.y+18 fixo: alto
  // demais nos mercados, dentro da torre nas igrejas).
  let showLabels = true;
  // Refino 8: prioridade explícita do rótulo. Ícones da cidade
  // ganham de ponto com categoria/grupo, que ganha de bairro;
  // dentro do mesmo nível, o mais perto da câmera ganha. Quem
  // perde a colisão (HUD ou outro rótulo) some inteiro — nunca
  // fica sob busca/Vista aérea/toolbar nem cortado com ellipsis.
  // Refino 9: ponto específico sem categoria/grupo mas com
  // numeral/ordinal no nome (7º/RO) também ganha de bairro
  // (Guadalupe): antes os dois empatavam em 1 e a colisão
  // deslocava os dois até se encavalarem na tela.
  // Refino 10 — densidade de rótulos por zoom (screenshots A56
  // 26/12 15:53: ~24 pílulas ao mesmo tempo, ponto laranja de
  // uma sobre o texto da outra). Três níveis: 0 = marcos que
  // orientam de longe (Sítio Histórico + eixo), 1 = bairro/
  // ponto conhecido, 2 = nome longo/local. Longe só nível 0;
  // nível 1 entra ao aproximar; nível 2 só perto. Teto de
  // pílulas por faixa de distância e largura de tela (abaixo).
  const LABEL_TIER0 = new Set([
    "Quatro Cantos", "Alto da Sé", "Encruzilhada", "Campo Grande",
    "Arruda", "Aflitos", "Salgadinho", "Peixinhos",
  ]);
  const LABEL_TIER1 = new Set([
    "Carmo", "Bonsucesso", "Varadouro", "Milagres",
    "Praia dos Milagres", "Praia del Chifre", "Espinheiro",
    "Hipódromo", "Rosarinho", "Torreão", "Jaqueira", "Tamarineira",
    "Campina do Barreto", "Jardim Brasil", "Vila Popular",
    "Sítio Novo", "Amparo", "Monte", "Santa Tereza",
    "Mercado da Ribeira", "Mercado Eufrásio Barbosa",
    "Casa dos Bonecos Gigantes", "Amaro Branco", "Ponto de Parada",
  ]);
  const labelTier = (place: Place): number => {
    if (LABEL_TIER0.has(place.name)) return 0;
    if (LABEL_TIER1.has(place.name)) return 1;
    if (place.name.length > 24) return 2;
    if (place.category || place.group) return 1;
    return 2;
  };
  const labelPriority = (place: Place): number => {
    if (place.name === "Quatro Cantos" || place.name === "Alto da Sé") {
      return 3;
    }
    if (place.category || place.group || /\d/.test(place.name)) return 2;
    return 1;
  };
  // Refino 9 — dedupe semântico de rótulos. As camadas deduplicam
  // landmark só por nome exato: variante de acento/caixa do mesmo
  // lugar e par bairro×ponto contido (Milagres × Praia dos
  // Milagres) nasciam como dois rótulos brigando pelo mesmo
  // pedaço de tela. Nome normalizado idêntico: fica um só (o de
  // maior prioridade; empate, o com categoria). Nome contido no
  // outro com âncoras a <700 m: mesmo cluster — por frame só um
  // aparece (o posicionador suprime o outro), sem apagar o ponto
  // do mapa/busca.
  const normalizeLabel = (name: string): string => name
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const labelTokens = (name: string): Set<string> => new Set(
    normalizeLabel(name).split(" ")
      .filter((tok) => tok.length > 2 &&
        !["dos", "das", "de", "do", "da"].includes(tok)),
  );
  const dedupedLandmarks: Place[] = [];
  {
    const byName = new Map<string, number>();
    for (const place of world.landmarks) {
      const key = normalizeLabel(place.name);
      const at = byName.get(key);
      if (at === undefined) {
        byName.set(key, dedupedLandmarks.length);
        dedupedLandmarks.push(place);
      } else if (labelPriority(place) >
          labelPriority(dedupedLandmarks[at])) {
        dedupedLandmarks[at] = place;
      }
    }
  }
  const labelCluster = new Map<Place, number>();
  {
    const tokenSets = dedupedLandmarks.map((p) => labelTokens(p.name));
    let nextCluster = 0;
    for (let i = 0; i < dedupedLandmarks.length; i++) {
      for (let j = i + 1; j < dedupedLandmarks.length; j++) {
        const a = dedupedLandmarks[i], b = dedupedLandmarks[j];
        if (Math.hypot(a.x - b.x, a.z - b.z) > 700) continue;
        const ta = tokenSets[i], tb = tokenSets[j];
        const contained = [...ta].every((tok) => tb.has(tok)) ||
          [...tb].every((tok) => ta.has(tok));
        if (!contained) continue;
        const cluster = labelCluster.get(a) ?? labelCluster.get(b) ??
          nextCluster++;
        labelCluster.set(a, cluster);
        labelCluster.set(b, cluster);
      }
    }
  }
  const labelItems = dedupedLandmarks.map((place) => {
    const el = document.createElement("div");
    el.className = "label";
    el.textContent = place.name;
    // Sem corte: o CSS limita a 78vw/280px; aqui a pílula sempre
    // cabe o nome inteiro e quem não couber na tela é ocultado
    // pelo posicionador, não truncado.
    el.style.maxWidth = "none";
    el.style.whiteSpace = "nowrap";
    el.style.overflow = "visible";
    el.style.textOverflow = "clip";
    el.style.left = "0px";
    el.style.top = "0px";
    el.style.willChange = "transform";
    labelsEl.appendChild(el);
    const building = collision.buildingAt(place.x, place.z) ??
      collision.nearestBuilding(place.x, place.z, 18);
    const roofY = building
      ? Math.max(place.y, building.base + building.height)
      : place.y + 9;
    return {
      place, el, labelY: roofY + 2.5,
      priority: labelPriority(place), tier: labelTier(place),
      w: 0, h: 0,
      cluster: labelCluster.get(place) ?? -1,
      // Dentro do cluster ganha o nome mais específico (Praia dos
      // Milagres > Milagres) no mesmo nível de prioridade.
      specificity: labelTokens(place.name).size,
    };
  });
  // Fonte que troca depois do boot muda a largura da pílula: a
  // medida em cache ficava menor que o desenho e rótulos
  // "sem colisão" se encavalavam. Remede na próxima passagem.
  document.fonts?.ready.then(() => {
    for (const item of labelItems) item.w = 0;
  }).catch(() => undefined);

  // Estado de jogo (Fase 3).
  type Mode = "andar" | "voar" | "carro";
  let mode: Mode = "andar";
  let camYaw = Math.PI * 0.75;
  let camPitch = 0.32;
  let camDist = 11;
  let velY = 0;
  let grounded = true;
  let carSpeed = 0;
  let carSteer = 0;
  // Velocidade vetorial do carro (frente + lateral): a componente
  // lateral é amortecida pela aderência; com freio de mão ela
  // sobrevive mais tempo e o carro desliza de forma controlada.
  const carVel = { x: 0, z: 0 };
  // Câmeras a pé (C ou botão Câmera cicla nesta ordem). Nasce em
  // "longe" porque o enquadramento do spawn usa distância ampla.
  type FootCam = "perto" | "ombro" | "primeira" | "longe";
  let footCam: FootCam = "longe";
  const FOOT_CAMS: FootCam[] = ["perto", "ombro", "primeira", "longe"];
  const FOOT_CAM_LABEL: Record<FootCam, string> = {
    perto: "3ª pessoa perto", ombro: "ombro",
    primeira: "1ª pessoa", longe: "3ª pessoa longe",
  };
  // Visão do carro: externa, interior (banco do motorista) ou capô.
  type CarCam = "externa" | "interior" | "capo";
  let carCam: CarCam = "externa";
  const CAR_CAMS: CarCam[] = ["externa", "interior", "capo"];
  const CAR_CAM_LABEL: Record<CarCam, string> = {
    externa: "externa", interior: "interior", capo: "capô",
  };
  // Movimento a pé com velocidade própria (acelera/freia suave).
  const playerVel = { x: 0, z: 0 };
  let jumpBufferUntil = 0;
  let coyoteUntil = 0;
  let jumpHeld = false;
  let landDip = 0;
  let lastCamDragAt = 0;
  let lookYaw = 0;
  let lookPitch = 0;
  let inside: Enterable | null = null;
  let interiorGroup: THREE.Group | null = null;
  let attendant: Avatar | null = null;
  let runToggle = false;

  const modeButton = document.querySelector<HTMLButtonElement>("#mode")!;
  const promptEl = document.querySelector<HTMLDivElement>("#prompt")!;
  // Card de instrucoes temporario: aparece ao trocar modo/camera
  // e some em 6 s (ou no primeiro toque na tela), em vez de cobrir
  // o meio da vista para sempre. Prompt de interacao e permanente.
  let promptKey = "";
  let promptShownAt = 0;
  let promptDismissed = false;
  renderer.domElement.addEventListener("pointerdown", () => {
    promptDismissed = true;
  });
  const speedEl = document.querySelector<HTMLDivElement>("#speed")!;
  const interactButton = document.querySelector<HTMLButtonElement>("#btn-interact")!;
  const cameraButton = document.querySelector<HTMLButtonElement>("#btn-camera")!;
  const cameraPanelButton = document.querySelector<HTMLButtonElement>("#camera-toggle")!;
  const cameraLabel = (): string => mode === "carro"
    ? CAR_CAM_LABEL[carCam]
    : FOOT_CAM_LABEL[footCam];
  const updateCameraButtons = (): void => {
    cameraPanelButton.textContent = `Câmera: ${cameraLabel()}`;
    cameraButton.textContent = mode === "carro"
      ? CAR_CAM_LABEL[carCam].replace(/^./, (c) => c.toUpperCase())
      : footCam === "primeira" ? "1ª pessoa"
      : footCam === "ombro" ? "Ombro" : "Câmera";
    cameraButton.classList.toggle(
      "active",
      mode === "carro" ? carCam !== "externa" : footCam === "primeira",
    );
    if (mode === "voar") {
      modeButton.textContent = "Modo: vista aérea";
    } else if (mode === "carro") {
      modeButton.textContent = `Modo: carro · ${CAR_CAM_LABEL[carCam]}`;
    } else if (mode === "andar") {
      modeButton.textContent = `Modo: andar · ${FOOT_CAM_LABEL[footCam]}`;
    }
  };
  // Braços do cockpit (no volante) só fazem sentido na câmera
  // interior: de fora viram braços flutuando num carro vazio. São
  // localizados por userData/nome quando o modelo os expõe; o cache
  // é refeito quando o GLB substitui o cockpit procedural.
  let cockpitArmCache: { root: THREE.Object3D; arms: THREE.Object3D[] } | null = null;
  const updateCockpitArms = (): void => {
    if (!cockpitArmCache || cockpitArmCache.root !== car.cockpit) {
      const arms: THREE.Object3D[] = [];
      const hands = (car as { cockpitHands?: THREE.Object3D }).cockpitHands;
      // Só aceita se ainda estiver na árvore do carro (o GLB troca o
      // cockpit e a referência antiga fica órfã).
      if (hands) {
        let node: THREE.Object3D | null = hands;
        while (node && node !== car.group) node = node.parent;
        if (node === car.group) arms.push(hands);
      }
      // Grupo das mãos é filho do volante em buildCockpit.
      for (const child of car.steeringWheel.children) {
        if (child instanceof THREE.Group && !arms.includes(child)) {
          arms.push(child);
        }
      }
      const declared = (car.cockpit.userData as { arms?: unknown }).arms;
      if (Array.isArray(declared)) {
        for (const item of declared) {
          if (item instanceof THREE.Object3D) arms.push(item);
        }
      }
      car.cockpit.traverse((obj) => {
        const data = obj.userData as Record<string, unknown>;
        if (
          (data.cockpitArm || data.arm || data.isArm || data.driverArm ||
            /(cockpit.*arm|driver.*arm|bra[cç]o|\barm\b|hand|m[aã]o)/i.test(obj.name)) &&
          !arms.includes(obj)
        ) {
          arms.push(obj);
        }
      });
      cockpitArmCache = { root: car.cockpit, arms };
    }
    const visible = mode === "carro" && carCam === "interior";
    // Cockpit inteiro só na câmera interior: de fora (andar ou
    // terceira pessoa) painel/bancos/braços não vazam pelo vidro.
    car.cockpit.visible = visible;
    for (const arm of cockpitArmCache.arms) arm.visible = visible;
    // Refino 8: a casca externa (GLB de malha única ou procedural)
    // some na câmera interior. Ela era o teto/pilar marrom que
    // bloqueava metade da vista nos screenshots do A56; o cockpit
    // procedural por partes já traz painel/volante/moldura fina.
    // Sombra de contato fica; capô/externa restauram tudo.
    for (const child of car.group.children) {
      if (child === car.cockpit || child.name === "contact-shadow") continue;
      child.visible = !visible;
    }
  };
  // Refino 8 — FOV interior contínuo por aspect (sem o salto
  // binário 64/60 ao girar o A56): retrato 0,46 -> 72° verticais
  // (~37° horizontais, para-brisa enche a largura e a travessa
  // vira só uma faixa no topo), quadrado -> 62°, paisagem ->
  // 58° (~98° horizontais no A56 deitado, pilares nas bordas).
  // Com o pitch base do olho (abaixo) a janela angular retrato
  // é +29°/-43°: horizonte a 40% do topo, cluster/mãos/volante
  // dentro do quadro, teto fora do centro. Near curto nas
  // câmeras coladas para painel/parede não sumirem no clipping.
  const interiorFov = (): number => THREE.MathUtils.clamp(
    62 - 9 * Math.log2(Math.max(camera.aspect, 0.2)), 58, 72,
  );
  const capoFov = (): number => THREE.MathUtils.clamp(
    interiorFov() - 6, 52, 66,
  );
  const applyCameraProjection = (): void => {
    const close = inside !== null ||
      (mode === "carro" && carCam !== "externa") ||
      (mode === "andar" && (footCam === "primeira" || footCam === "ombro"));
    camera.near = close ? 0.05 : 0.5;
    camera.fov = mode === "carro" && carCam === "interior"
      ? interiorFov()
      : mode === "carro" && carCam === "capo" ? capoFov()
      : footCam === "primeira" && mode === "andar" ? 68 : 55;
    camera.updateProjectionMatrix();
  };
  const applyCarCamProjection = applyCameraProjection;
  // Avatar some só na 1ª pessoa a pé (e dentro do carro).
  const syncPlayerVisibility = (): void => {
    player.visible = mode !== "carro" &&
      !(mode === "andar" && footCam === "primeira");
  };
  // C / botão Câmera: cicla a câmera do modo atual. A pé era o bug:
  // o botão existia mas a função retornava fora do carro.
  const cycleCamera = (): void => {
    if (mode === "carro") {
      carCam = CAR_CAMS[(CAR_CAMS.indexOf(carCam) + 1) % CAR_CAMS.length];
      lookYaw = 0;
      lookPitch = 0;
      if (carCam === "externa") camDist = Math.max(camDist, 11);
    } else if (mode === "andar") {
      footCam = FOOT_CAMS[(FOOT_CAMS.indexOf(footCam) + 1) % FOOT_CAMS.length];
      if (footCam === "perto") camDist = 6;
      if (footCam === "longe") camDist = 14;
      if (footCam === "primeira") camPitch = Math.min(camPitch, 0.35);
    } else {
      return;
    }
    applyCameraProjection();
    syncPlayerVisibility();
    updateCameraButtons();
    updateCockpitArms();
  };
  cameraButton.addEventListener("click", () => cycleCamera());
  cameraPanelButton.addEventListener("click", () => cycleCamera());
  // Som só nasce após gesto explícito; volume/mudo no painel.
  const soundButton = document.querySelector<HTMLButtonElement>("#sound-toggle")!;
  const soundVolume = document.querySelector<HTMLInputElement>("#sound-volume")!;
  soundButton.addEventListener("click", () => {
    void ambience.toggle().then((enabled) => {
      soundButton.textContent = `Som: ${enabled ? "ligado" : "desligado"}`;
      soundButton.setAttribute("aria-pressed", String(enabled));
    }).catch(() => {
      soundButton.textContent = "Som: indisponível";
      soundButton.setAttribute("aria-pressed", "false");
    });
  });
  soundVolume.addEventListener("input", () => {
    ambience.setVolume(Number(soundVolume.value) / 100);
  });

  // Refino 7: horario e qualidade no painel existente. Automatico
  // usa relogio real do aparelho; manual fixa hora de Recife.
  const timeModeSelect =
    document.querySelector<HTMLSelectElement>("#time-mode")!;
  // Refino 9: "Automático (relógio do aparelho)" truncava no
  // select do painel no A56 (fonte 16px em tela estreita). Texto
  // curto que cabe inteiro, completo no title/aria; caixa do
  // select contida no painel (min-width:0 + ellipsis de segurança
  // só se um aparelho ainda mais estreito aparecer). Idem
  // Qualidade, preventivo. Hook p/ style.css/index.html: encurtar
  // a opção na fonte e min-width:0 em .panel-select select.
  for (const option of timeModeSelect.options) {
    if (option.value === "auto") {
      option.title = option.textContent ?? "";
      option.textContent = "Automático (relógio)";
    }
  }
  timeModeSelect.title = "Horário do ciclo de luz";
  const containSelect = (select: HTMLSelectElement): void => {
    select.style.minWidth = "0";
    select.style.maxWidth = "100%";
    select.style.boxSizing = "border-box";
    select.style.textOverflow = "ellipsis";
  };
  containSelect(timeModeSelect);
  timeModeSelect.addEventListener("change", () => {
    daylightMode = timeModeSelect.value === "auto"
      ? "auto" : Number(timeModeSelect.value);
    refreshDaylight();
  });
  type QualityMode = "auto" | number;
  let qualityMode: QualityMode = "auto";
  // A56/toque nasce equilibrado; desktop nasce alto. Automatico
  // desce com FPS medido e so volta a subir com folga sustentada.
  let qualityStep = coarsePointer || lowEnd ? 1 : 0;
  let qualityTimer = 0;
  let qualityGoodTimer = 0;
  const qualityProfiles = coarsePointer || lowEnd
    ? [
        { ratio: Math.min(window.devicePixelRatio, maxPixelRatio),
          detail: 340, mid: 820, base: 1700, full: 340, shadow: true },
        { ratio: 1.1, detail: 300, mid: 740, base: 1550, full: 300, shadow: true },
        { ratio: 1, detail: 240, mid: 620, base: 1350, full: 240, shadow: true },
        { ratio: 0.85, detail: 180, mid: 500, base: 1150, full: 180, shadow: false },
      ]
    : [
        { ratio: Math.min(window.devicePixelRatio, maxPixelRatio),
          detail: 420, mid: 1050, base: 2600, full: 460, shadow: true },
        { ratio: 1.4, detail: 380, mid: 940, base: 2300, full: 400, shadow: true },
        { ratio: 1.15, detail: 320, mid: 800, base: 1950, full: 320, shadow: true },
        { ratio: 1, detail: 260, mid: 650, base: 1600, full: 260, shadow: false },
      ];
  const applyQuality = (step: number): void => {
    qualityStep = THREE.MathUtils.clamp(Math.round(step), 0, 3);
    const profile = qualityProfiles[qualityStep];
    renderer.setPixelRatio(shotMode ? 0.65 : profile.ratio);
    sun.castShadow = profile.shadow && !shotMode;
    tileWorld.setRadii({
      base: profile.base, mid: profile.mid, detail: profile.detail,
    });
    buildingStream.setFullRadius(profile.full);
  };
  applyQuality(qualityStep);
  const qualityModeSelect =
    document.querySelector<HTMLSelectElement>("#quality-mode")!;
  containSelect(qualityModeSelect);
  qualityModeSelect.addEventListener("change", () => {
    qualityMode = qualityModeSelect.value === "auto"
      ? "auto" : Number(qualityModeSelect.value);
    if (qualityMode !== "auto") applyQuality(qualityMode);
    qualityTimer = 0;
    qualityGoodTimer = 0;
  });

  // Farol util do carro do jogador: 1 SpotLight de cena (nao entra
  // no grupo que o GLB limpa) + cone aditivo contido.
  const playerHeadlight = new THREE.SpotLight(
    0xffe2a8, 0, 46, 0.46, 0.55, 1.35,
  );
  playerHeadlight.castShadow = false;
  scene.add(playerHeadlight, playerHeadlight.target);
  const playerBeamMaterial = new THREE.MeshBasicMaterial({
    color: 0xffe6a8, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false,
    side: THREE.DoubleSide, fog: false,
  });
  const playerBeamGeo = new THREE.ConeGeometry(2.6, 15, 14, 1, true);
  playerBeamGeo.rotateX(-Math.PI / 2);
  playerBeamGeo.translate(0, 0, 7.5);
  const playerBeam = new THREE.Mesh(playerBeamGeo, playerBeamMaterial);
  playerBeam.name = "player-headlight-beam";
  playerBeam.renderOrder = 3;
  playerBeam.visible = false;
  scene.add(playerBeam);

  // HUD mobile: painel de busca/opções recolhível (desktop sempre visível via CSS).
  const panelToggle = document.querySelector<HTMLButtonElement>("#panel-toggle")!;
  const helpDetails = document.querySelector<HTMLDetailsElement>("#help-details")!;
  const smallScreen = window.matchMedia("(max-width: 760px)");
  const setPanelOpen = (open: boolean): void => {
    document.body.classList.toggle("panel-open", open);
    panelToggle.setAttribute("aria-expanded", String(open));
  };
  panelToggle.addEventListener("click", () => {
    const open = !document.body.classList.contains("panel-open");
    setPanelOpen(open);
    if (open) document.querySelector<HTMLInputElement>("#search")!.focus();
  });
  document.querySelector<HTMLButtonElement>("#panel-close")!
    .addEventListener("click", () => setPanelOpen(false));
  // Refino 3: card do HUD recolhivel (no celular ele ocupava 1/3
  // da tela). Nasce recolhido em tela pequena — so o titulo — e o
  // botao expande as estatisticas; desktop nasce expandido.
  const hudToggle = document.querySelector<HTMLButtonElement>("#hud-toggle")!;
  const setHudCollapsed = (collapsed: boolean): void => {
    document.body.classList.toggle("hud-collapsed", collapsed);
    hudToggle.setAttribute("aria-expanded", String(!collapsed));
    hudToggle.textContent = collapsed ? "⌄" : "⌃";
  };
  setHudCollapsed(smallScreen.matches);
  hudToggle.addEventListener("click", () => {
    setHudCollapsed(!document.body.classList.contains("hud-collapsed"));
  });
  const applyHelpDefault = (): void => { helpDetails.open = !smallScreen.matches; };
  applyHelpDefault();
  smallScreen.addEventListener("change", () => {
    applyHelpDefault();
    if (!smallScreen.matches) setPanelOpen(false);
  });

  // Enterable correspondente a um ponto (por id, ou mesmo nome/
  // coordenada): o teleporte pousa na porta, não dentro do prédio.
  const enterableForPlace = (place: Place): Enterable | null => {
    const normalize = (name: string): string =>
      name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const candidate = (place.id
      ? enterables.find((e) => e.place.id === place.id)
      : undefined) ?? enterables.find((e) =>
      Math.hypot(e.place.x - place.x, e.place.z - place.z) < 1.5 &&
      (e.place.name === place.name || place.name.startsWith(e.place.name)),
    );
    if (!candidate) return null;
    // POI com categoria é um ponto atendido: pousa na porta.
    // Landmark sem categoria só pousa na porta se o prédio associado
    // for ele mesmo (Igreja do Carmo, mercados...); praça/mirante
    // (Quatro Cantos, Alto da Sé) pousa no próprio ponto.
    if (place.category) return candidate;
    const buildingName = candidate.building?.name;
    if (!buildingName) return null;
    const a = normalize(place.name);
    const b = normalize(buildingName);
    return a.includes(b) || b.includes(a) ? candidate : null;
  };

  // Distância segura da câmera de terceira pessoa: maior distância
  // (até `wanted`) em que o segmento foco→câmera não atravessa
  // prédio/telhado nem terreno. Amostragem fina (0,35 m) com margem
  // lateral de 0,45 m, para o frustum não raspar a parede — a
  // amostragem grossa anterior (1,5 m a partir de d=2) deixava a
  // câmera nascer dentro do telhado no spawn/teleporte.
  const safeCameraDist = (
    focus: THREE.Vector3, dir: THREE.Vector3, wanted: number,
    margin = 0.9,
  ): number => {
    const step = 0.35;
    const sideX = -dir.z, sideZ = dir.x;
    const sideLen = Math.hypot(sideX, sideZ) || 1;
    for (let d = step; d <= wanted; d += step) {
      const px = focus.x + dir.x * d;
      const py = focus.y + dir.y * d;
      const pz = focus.z + dir.z * d;
      if (py < surfaceY(px, pz) + 0.45) {
        return Math.max(1.1, d - step - 0.3);
      }
      // Margem lateral padrão 0,9 m (era 0,45): com 0,45 o eixo
      // passava livre mas a parede da esquina, colada ao frustum,
      // ocupava o terço esquerdo da tela no spawn.
      for (const lateral of [0, -margin / 2, margin / 2, -margin, margin]) {
        const hit = collision.buildingAt(
          px + (sideX / sideLen) * lateral,
          pz + (sideZ / sideLen) * lateral,
        );
        // Margem de 0,6 m acima do topo: telhado inclinado passa
        // da altura nominal do footprint.
        if (hit && py < hit.base + hit.height + 0.6) {
          return Math.max(1.1, d - step - 0.3);
        }
      }
    }
    return wanted;
  };

  const flyTo = (place: Place, distance = 16, _height = 0, yawDegrees?: number): void => {
    if (inside) exitInterior();
    if (mode === "carro") exitCar();
    mode = "andar";
    controls.enabled = false;
    document.body.classList.remove("aerial-mode");
    aerialButton.classList.remove("active");
    aerialButton.setAttribute("aria-pressed", "false");
    const enterable = enterableForPlace(place);
    if (enterable) {
      // Na calçada, de frente para a porta; câmera atrás, para fora.
      player.position.set(
        enterable.door.x + enterable.outward[0] * 2.2, 0,
        enterable.door.z + enterable.outward[1] * 2.2,
      );
      if (yawDegrees === undefined) {
        camYaw = Math.atan2(enterable.outward[0], enterable.outward[1]);
      }
      camDist = THREE.MathUtils.clamp(Math.min(distance, 20), 5, 60);
    } else {
      // Landmark de bairro/ponto no mapa: pousa na calçada da rua
      // real mais perto se o centroide estiver longe de via
      // (Encruzilhada/Campo Grande/Arruda caiam em lote verde).
      const snapped = snapToStreet(place.x, place.z);
      const target = snapped && snapped.dist > 6 ? snapped : place;
      player.position.set(target.x, 0, target.z);
      camDist = THREE.MathUtils.clamp(distance, 5, 60);
    }
    // Ponto de landmark/POI pode cair dentro de edificação derivada
    // do LiDAR (Refino 1: centroide de bairro sobre casa real).
    // Procura em espiral o ponto livre mais perto antes de pousar.
    if (collision.buildingAt(player.position.x, player.position.z)) {
      const ox = player.position.x, oz = player.position.z;
      outer: for (let r = 2; r <= 42; r += 2) {
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * Math.PI * 2;
          const nx = ox + Math.cos(a) * r, nz = oz + Math.sin(a) * r;
          // livre com folga de 3 m (não pousar no beco entre casas)
          const clear = !collision.buildingAt(nx, nz) &&
            [0, 1, 2, 3, 4, 5, 6, 7].every((k) => {
              const aa = (k / 8) * Math.PI * 2;
              return !collision.buildingAt(
                nx + Math.cos(aa) * 3, nz + Math.sin(aa) * 3);
            });
          if (clear) {
            player.position.x = nx; player.position.z = nz;
            break outer;
          }
        }
      }
    }
    collision.resolve(player.position, 0.45);
    resolvePlayerVsCar();
    player.position.y = surfaceY(player.position.x, player.position.z);
    velY = 0;
    grounded = true;
    playerVel.x = 0; playerVel.z = 0;
    syncPlayerVisibility();
    applyCameraProjection();
    updateCameraButtons();
    if (yawDegrees !== undefined) camYaw = THREE.MathUtils.degToRad(yawDegrees);
    player.rotation.y = Math.atan2(-Math.sin(camYaw), -Math.cos(camYaw));
    // Teleporte: câmera já nasce atrás do avatar (sem voo de
    // convergência) e fora de prédio/telhado: encurta a distância
    // até o segmento foco→câmera ficar livre.
    const focus = player.position.clone();
    focus.y += 1.75;
    const dir = new THREE.Vector3(
      Math.sin(camYaw) * Math.cos(camPitch),
      Math.sin(camPitch),
      Math.cos(camYaw) * Math.cos(camPitch),
    );
    camera.position.copy(focus)
      .addScaledVector(dir, safeCameraDist(focus, dir, camDist));
    const cameraFloor = surfaceY(camera.position.x, camera.position.z) + 0.7;
    if (camera.position.y < cameraFloor) camera.position.y = cameraFloor;
    camera.lookAt(player.position.x, player.position.y + 1.75, player.position.z);
    streetEl.textContent = place.name;
  };

  const nav = document.querySelector<HTMLElement>("#landmarks")!;
  for (const place of world.landmarks) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = place.name;
    button.addEventListener("click", () => flyTo(place));
    nav.appendChild(button);
  }

  // Busca por pontos reais e ruas nomeadas.
  const searchable = new Map<string, Place>();
  for (const poi of world.pois) {
    // Sem nome no OSM se repete ("Restaurante (sem nome…)"): a busca
    // desambigua pelo endereço/coordenada em vez de sobrescrever.
    let label = poi.name;
    if (searchable.has(label.toLowerCase())) {
      label = `${poi.name} — ${poi.address ?? `${poi.lat.toFixed(4)}, ${poi.lon.toFixed(4)}`}`;
    }
    searchable.set(label.toLowerCase(), { ...poi, name: label });
  }
  for (const road of world.roads) {
    if (!road.name || searchable.has(road.name.toLowerCase())) continue;
    const mid = road.points[Math.floor(road.points.length / 2)];
    searchable.set(road.name.toLowerCase(), {
      name: road.name, x: mid[0], y: mid[1], z: mid[2], lat: 0, lon: 0,
    });
  }
  const datalist = document.querySelector<HTMLDataListElement>("#places")!;
  [...searchable.values()]
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"))
    .forEach((place) => {
      const option = document.createElement("option");
      option.value = place.name;
      datalist.appendChild(option);
    });
  const search = document.querySelector<HTMLInputElement>("#search")!;
  search.addEventListener("change", () => {
    const place = searchable.get(search.value.trim().toLowerCase());
    if (place) {
      flyTo(place, 110, 70);
      if (smallScreen.matches) setPanelOpen(false);
    }
  });

  modeButton.addEventListener("click", () => toggleFly());
  document.querySelector<HTMLButtonElement>("#top")!
    .addEventListener("click", () => enterAerial(true));
  const labelsButton = document.querySelector<HTMLButtonElement>("#labels-toggle")!;
  labelsButton.addEventListener("click", () => {
    showLabels = !showLabels;
    labelsButton.textContent = `Rótulos: ${showLabels ? "sim" : "não"}`;
    labelsEl.style.display = showLabels ? "block" : "none";
  });


  const legendEl = document.querySelector<HTMLDivElement>("#pins-legend")!;
  for (const [group, label] of Object.entries(GROUP_LABELS)) {
    const count = world.pois.filter((poi) => poi.group === group).length;
    if (!count) continue;
    const item = document.createElement("span");
    const dot = document.createElement("i");
    dot.style.background = `#${(GROUP_COLORS[group] ?? 0x5b6a80).toString(16).padStart(6, "0")}`;
    item.append(dot, document.createTextNode(`${label} ${count}`));
    legendEl.appendChild(item);
  }
  const pinsButton = document.querySelector<HTMLButtonElement>("#pins-toggle")!;
  pinsButton.addEventListener("click", () => {
    showPins = !showPins;
    pinsButton.textContent = `Pontos: ${showPins ? "sim" : "não"}`;
    legendEl.style.display = showPins ? "flex" : "none";
  });

  // Painel do ponto: status de ativação e contato público do OSM.
  const pointPanel = document.querySelector<HTMLElement>("#point-panel")!;
  const pointNote = document.querySelector<HTMLParagraphElement>("#point-note")!;
  document.querySelector<HTMLButtonElement>("#point-close")!
    .addEventListener("click", () => { pointPanel.hidden = true; });
  document.querySelector<HTMLButtonElement>("#point-activate")!
    .addEventListener("click", () => {
      // Placeholder documentado (docs/PARCEIROS.md): nada é enviado.
      pointNote.hidden = false;
      pointNote.textContent =
        "O cadastro de parceiros abre em breve. Quando abrir, o " +
        "responsável pelo ponto ativa aqui, cadastra catálogo/serviços " +
        "e escolhe o atendente: agente de IA ou humano em home office. " +
        "Nenhum dado foi enviado agora.";
    });
  const showPointPanel = (place: Place): void => {
    document.querySelector<HTMLElement>("#point-group")!.textContent =
      GROUP_LABELS[place.group ?? ""] ?? "Ponto";
    document.querySelector<HTMLElement>("#point-name")!.textContent = place.name;
    document.querySelector<HTMLElement>("#point-status")!.textContent =
      "● Ainda não ativado";
    const details = document.querySelector<HTMLUListElement>("#point-details")!;
    details.replaceChildren();
    const rows: [string, string | undefined][] = [
      ["Endereço", place.address],
      ["Telefone (público no mapa)", place.phone],
      ["Site", place.website],
      ["Horário", place.openingHours],
      ["Operador", place.operator],
    ];
    for (const [label, value] of rows) {
      if (!value) continue;
      const li = document.createElement("li");
      li.textContent = `${label}: ${value}`;
      details.appendChild(li);
    }
    if (place.unnamed) {
      const li = document.createElement("li");
      li.textContent = "Sem nome no mapa aberto — identificar em campo.";
      details.appendChild(li);
    }
    document.querySelector<HTMLElement>("#point-attendant")!.textContent =
      "O atendente virtual já está no balcão. Ao ativar o ponto, ele " +
      "passa a atender de verdade: agente de IA ou humano em home office.";
    pointNote.hidden = true;
    pointPanel.hidden = false;
  };

  // --- Interações: entrar/sair de prédios e do carro ---
  // Linha de vista até a porta/carro: sem ela o prompt de entrar
  // aparecia através da parede, do outro lado do prédio. Usa método
  // do CollisionWorld se ele existir; senão amostra buildingAt ao
  // longo do segmento (ignorando as pontas junto ao avatar/porta).
  const hasLineOfSight = (
    x1: number, z1: number, x2: number, z2: number,
  ): boolean => {
    const api = collision as unknown as Record<string, unknown>;
    for (const name of ["hasLineOfSight", "lineOfSight", "isVisible", "canSee"]) {
      const fn = api[name];
      if (typeof fn !== "function") continue;
      try {
        const result = (fn as (...args: number[]) => unknown)
          .call(collision, x1, z1, x2, z2);
        if (typeof result === "boolean") return result;
      } catch { /* cai para a amostragem */ }
    }
    for (const name of ["segmentBlocked", "isBlocked", "raycastBlocked"]) {
      const fn = api[name];
      if (typeof fn !== "function") continue;
      try {
        const result = (fn as (...args: number[]) => unknown)
          .call(collision, x1, z1, x2, z2);
        if (typeof result === "boolean") return !result;
      } catch { /* cai para a amostragem */ }
    }
    const dist = Math.hypot(x2 - x1, z2 - z1);
    const steps = Math.max(1, Math.ceil(dist / 0.6));
    for (let i = 1; i < steps; i++) {
      const tt = i / steps;
      if (dist * tt < 0.5 || dist * (1 - tt) < 0.8) continue;
      if (collision.buildingAt(x1 + (x2 - x1) * tt, z1 + (z2 - z1) * tt)) {
        return false;
      }
    }
    return true;
  };
  const nearestEnterable = (): Enterable | null => {
    let best: Enterable | null = null;
    let bestD = 4.2;
    for (const e of enterables) {
      const d = Math.hypot(e.door.x - player.position.x, e.door.z - player.position.z);
      if (d >= bestD) continue;
      if (!hasLineOfSight(player.position.x, player.position.z, e.door.x, e.door.z)) {
        continue;
      }
      bestD = d;
      best = e;
    }
    return best;
  };
  const nearCar = (): boolean =>
    Math.hypot(car.group.position.x - player.position.x,
      car.group.position.z - player.position.z) < 4.5 &&
    hasLineOfSight(
      player.position.x, player.position.z,
      car.group.position.x, car.group.position.z,
    );

  // Colisão com os móveis do interior, se o grupo expuser os
  // obstáculos (userData.obstacleRects orientados, ou AABBs em
  // userData.aabbs/obstacles/furnitureAABBs). Círculo do avatar
  // r=0,45 m empurrado para fora de cada retângulo.
  const resolveInteriorFurniture = (): void => {
    if (!interiorGroup) return;
    const data = interiorGroup.userData as Record<string, unknown>;
    const radius = 0.45;
    const rects = data.obstacleRects;
    if (Array.isArray(rects) && rects.length) {
      for (const item of rects) {
        const r = item as {
          centerX: number; centerZ: number; halfU: number; halfV: number;
          ux: number; uz: number; vx: number; vz: number;
          minY?: number; maxY?: number;
        };
        if (r.maxY !== undefined && player.position.y > r.maxY - 0.05) continue;
        if (r.minY !== undefined && r.minY > player.position.y + 1.7) continue;
        const relX = player.position.x - r.centerX;
        const relZ = player.position.z - r.centerZ;
        const du = relX * r.ux + relZ * r.uz;
        const dv = relX * r.vx + relZ * r.vz;
        const cu = THREE.MathUtils.clamp(du, -r.halfU, r.halfU);
        const cv = THREE.MathUtils.clamp(dv, -r.halfV, r.halfV);
        if (cu === du && cv === dv) {
          // Centro dentro do móvel: sai pelo lado mais próximo.
          const penU = r.halfU - Math.abs(du);
          const penV = r.halfV - Math.abs(dv);
          if (penU < penV) {
            const push = (penU + radius) * (du >= 0 ? 1 : -1);
            player.position.x += r.ux * push;
            player.position.z += r.uz * push;
          } else {
            const push = (penV + radius) * (dv >= 0 ? 1 : -1);
            player.position.x += r.vx * push;
            player.position.z += r.vz * push;
          }
          continue;
        }
        const closestX = r.centerX + r.ux * cu + r.vx * cv;
        const closestZ = r.centerZ + r.uz * cu + r.vz * cv;
        let dx = player.position.x - closestX;
        let dz = player.position.z - closestZ;
        const dist = Math.hypot(dx, dz);
        if (dist >= radius || dist < 0.0001) continue;
        dx /= dist; dz /= dist;
        player.position.x = closestX + dx * radius;
        player.position.z = closestZ + dz * radius;
      }
      return;
    }
    const aabbs = data.aabbs ?? data.obstacles ?? data.furnitureAABBs;
    if (!Array.isArray(aabbs)) return;
    for (const item of aabbs) {
      let minX = NaN, maxX = NaN, minZ = NaN, maxZ = NaN;
      let minY: number | undefined;
      let maxY: number | undefined;
      if (Array.isArray(item) && item.length >= 4) {
        [minX, minZ, maxX, maxZ] = item as number[];
      } else if (item && typeof item === "object") {
        const box = item as {
          min?: { x: number; y?: number; z: number };
          max?: { x: number; y?: number; z: number };
          minX?: number; maxX?: number; minZ?: number; maxZ?: number;
          minY?: number; maxY?: number;
        };
        if (box.min && box.max) {
          minX = box.min.x; maxX = box.max.x;
          minZ = box.min.z; maxZ = box.max.z;
          minY = box.min.y; maxY = box.max.y;
        } else {
          minX = box.minX ?? NaN; maxX = box.maxX ?? NaN;
          minZ = box.minZ ?? NaN; maxZ = box.maxZ ?? NaN;
          minY = box.minY; maxY = box.maxY;
        }
      }
      if (![minX, maxX, minZ, maxZ].every(Number.isFinite)) continue;
      if (maxY !== undefined && player.position.y > maxY - 0.05) continue;
      if (minY !== undefined && minY > player.position.y + 1.7) continue;
      const closestX = THREE.MathUtils.clamp(player.position.x, minX, maxX);
      const closestZ = THREE.MathUtils.clamp(player.position.z, minZ, maxZ);
      let dx = player.position.x - closestX;
      let dz = player.position.z - closestZ;
      const dist = Math.hypot(dx, dz);
      if (dist >= radius) continue;
      if (dist < 0.0001) {
        // Dentro da caixa: sai pelo lado de menor penetração.
        const pens: [number, number, number][] = [
          [player.position.x - minX, -1, 0],
          [maxX - player.position.x, 1, 0],
          [player.position.z - minZ, 0, -1],
          [maxZ - player.position.z, 0, 1],
        ];
        pens.sort((a, b) => a[0] - b[0]);
        player.position.x += pens[0][1] * (pens[0][0] + radius);
        player.position.z += pens[0][2] * (pens[0][0] + radius);
        continue;
      }
      dx /= dist; dz /= dist;
      player.position.x = closestX + dx * radius;
      player.position.z = closestZ + dz * radius;
    }
  };

  function enterInterior(e: Enterable): void {
    inside = e;
    interiorGroup = buildInterior(e);
    attendant = (interiorGroup.userData.attendant as Avatar | undefined) ?? null;
    scene.add(interiorGroup);
    showPointPanel(e.place as Place);
    const [ox, oz] = e.outward;
    player.position.set(
      e.door.x - ox * 6.5, e.base + 0.16, e.door.z - oz * 6.5,
    );
    collision.resolveInside(player.position, e.polygon, 0.9);
    player.rotation.y = Math.atan2(-ox, -oz);
    camYaw = Math.atan2(ox, oz);
    camDist = 6; camPitch = 0.22;
    // Interior: parede/móvel a menos de 0,5 m da câmera não pode sumir.
    camera.near = 0.08;
    camera.updateProjectionMatrix();
    velY = 0;
    playerVel.x = 0; playerVel.z = 0;
    applyCameraProjection();
    streetEl.textContent = e.place.name;
  }
  function exitInterior(): void {
    if (!inside) return;
    const e = inside;
    inside = null;
    attendant = null;
    pointPanel.hidden = true;
    if (interiorGroup) { scene.remove(interiorGroup); disposeGroup(interiorGroup); interiorGroup = null; }
    player.position.set(
      e.door.x + e.outward[0] * 1.6, 0, e.door.z + e.outward[1] * 1.6,
    );
    collision.resolve(player.position, 0.45, e.building?.id);
    resolvePlayerVsCar();
    player.position.y = surfaceY(player.position.x, player.position.z);
    // Câmera para fora do prédio (offset no sentido da porta), em
    // vez de nascer dentro da parede atrás do avatar.
    camYaw = Math.atan2(e.outward[0], e.outward[1]);
    camDist = Math.max(camDist, 7);
    player.rotation.y = Math.atan2(e.outward[0], e.outward[1]);
    playerVel.x = 0; playerVel.z = 0;
    applyCameraProjection();
    syncPlayerVisibility();
    updateCameraButtons();
  }
  function enterCar(): void {
    mode = "carro";
    carSpeed = 0;
    carVel.x = 0; carVel.z = 0;
    playerVel.x = 0; playerVel.z = 0;
    jumpHeld = false;
    document.body.classList.add("car-mode");
    camDist = Math.max(camDist, 13);
    speedEl.style.display = "block";
    syncPlayerVisibility();
    applyCameraProjection();
    updateCameraButtons();
    updateCockpitArms();
  }
  function exitCar(): void {
    mode = "andar";
    // Refino 9: ponto livre seguro ao redor do carro (folga de
    // parede), nunca espremido entre parede e lataria.
    const exit = findCarExitPoint(collision,
      car.group.position.x, car.group.position.z, car.group.rotation.y);
    player.position.set(exit.x, 0, exit.z);
    if (!exit.safe) {
      collision.resolve(player.position, 0.45);
      resolvePlayerVsCar();
    }
    player.position.y = surfaceY(player.position.x, player.position.z);
    carSpeed = 0;
    carVel.x = 0; carVel.z = 0;
    playerVel.x = 0; playerVel.z = 0;
    carCam = "externa";
    document.body.classList.remove("car-mode");
    speedEl.style.display = "none";
    syncPlayerVisibility();
    applyCameraProjection();
    updateCameraButtons();
    updateCockpitArms();
  }
  // ---- Vista aérea (Fase 4.0) ------------------------------------
  // Botão sempre visível no HUD + F. Entrar enquadra o MAPA INTEIRO
  // (bbox do terreno), não o avatar; arrastar desliza, pinça/roda
  // aproxima até a rua, "Descer aqui" pousa o avatar no centro.
  const aerialButton = document.querySelector<HTMLButtonElement>("#btn-aerial")!;
  const frameWholeMap = (): void => {
    const cx = (t.minX + t.maxX) / 2;
    const cz = (t.minZ + t.maxZ) / 2;
    const width = t.maxX - t.minX;
    const depth = t.maxZ - t.minZ;
    // Distância para caber o bbox inteiro no FOV (vertical e
    // horizontal), com margem; vista inclinada legível (não topo
    // chapado): câmera ao sul, olhando para o norte/mar à direita.
    const fovV = THREE.MathUtils.degToRad(camera.fov);
    const fovH = 2 * Math.atan(Math.tan(fovV / 2) * camera.aspect);
    const distForDepth = (depth / 2) / Math.tan(fovV / 2);
    const distForWidth = (width / 2) / Math.tan(fovH / 2);
    const dist = Math.max(distForDepth, distForWidth) * 1.08;
    const tilt = 0.92; // rad a partir da vertical (~53°)
    controls.target.set(cx, heightAt(cx, cz), cz);
    camera.position.set(
      cx,
      controls.target.y + Math.cos(tilt) * dist,
      cz + Math.sin(tilt) * dist,
    );
    controls.update();
  };
  function enterAerial(frameAll = true): void {
    if (mode === "carro") exitCar();
    if (inside) exitInterior();
    mode = "voar";
    document.body.classList.remove("car-mode");
    document.body.classList.add("aerial-mode");
    aerialButton.classList.add("active");
    aerialButton.setAttribute("aria-pressed", "true");
    if (smallScreen.matches) setPanelOpen(false);
    syncPlayerVisibility();
    camera.fov = 55;
    camera.near = 2;
    camera.updateProjectionMatrix();
    controls.enabled = true;
    if (frameAll) frameWholeMap();
    updateCameraButtons();
    drawMinimap(world, player, car.group, showPins, controls.target);
  }
  function exitAerial(): void {
    if (mode !== "voar") return;
    mode = "andar";
    controls.enabled = false;
    document.body.classList.remove("aerial-mode");
    aerialButton.classList.remove("active");
    aerialButton.setAttribute("aria-pressed", "false");
    // Volta para trás do avatar (câmera de 3ª pessoa reassume).
    camDist = Math.max(camDist, 11);
    syncPlayerVisibility();
    applyCameraProjection();
    updateCameraButtons();
    drawMinimap(world, player, car.group, showPins);
  }
  function toggleFly(): void {
    if (mode === "voar") exitAerial();
    else enterAerial(true);
  }
  /** Desce e coloca o avatar no ponto (centro da vista ou clique). */
  const dropAvatarAt = (x: number, z: number): void => {
    const px = THREE.MathUtils.clamp(x, t.minX + 6, t.maxX - 6);
    const pz = THREE.MathUtils.clamp(z, t.minZ + 6, t.maxZ - 6);
    flyTo(
      { name: "Ponto no mapa", x: px, y: heightAt(px, pz), z: pz, lat: 0, lon: 0 },
      14,
    );
  };
  aerialButton.addEventListener("click", () => toggleFly());
  document.querySelector<HTMLButtonElement>("#aerial-all")!
    .addEventListener("click", () => frameWholeMap());
  document.querySelector<HTMLButtonElement>("#aerial-drop")!
    .addEventListener("click", () => {
      dropAvatarAt(controls.target.x, controls.target.z);
    });
  document.querySelector<HTMLButtonElement>("#aerial-north")!
    .addEventListener("click", () => {
      // Mantém distância/inclinação, gira para norte no topo.
      const offset = camera.position.clone().sub(controls.target);
      const dist = offset.length();
      const polar = Math.acos(THREE.MathUtils.clamp(offset.y / dist, -1, 1));
      camera.position.set(
        controls.target.x,
        controls.target.y + Math.cos(polar) * dist,
        controls.target.z + Math.sin(polar) * dist,
      );
      controls.update();
    });
  document.querySelector<HTMLButtonElement>("#aerial-exit")!
    .addEventListener("click", () => exitAerial());
  // Clique duplo / toque duplo na vista aérea: desce naquele ponto.
  renderer.domElement.addEventListener("dblclick", (event) => {
    if (mode !== "voar") return;
    const ndc = new THREE.Vector2(
      (event.clientX / window.innerWidth) * 2 - 1,
      -(event.clientY / window.innerHeight) * 2 + 1,
    );
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, camera);
    // Intersecta o plano do alvo e refina pela altura do terreno.
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -controls.target.y);
    const hit = new THREE.Vector3();
    if (ray.ray.intersectPlane(plane, hit)) dropAvatarAt(hit.x, hit.z);
  });
  function interact(): void {
    if (mode === "carro") { exitCar(); return; }
    if (mode !== "andar") return;
    if (inside) {
      const d = Math.hypot(inside.door.x - player.position.x,
        inside.door.z - player.position.z);
      if (d < 4.5) exitInterior();
      return;
    }
    const e = nearestEnterable();
    if (e && (!nearCar() ||
        Math.hypot(e.door.x - player.position.x, e.door.z - player.position.z) <
        Math.hypot(car.group.position.x - player.position.x,
          car.group.position.z - player.position.z))) {
      enterInterior(e);
    } else if (nearCar()) {
      enterCar();
    }
  }

  // Câmera de terceira pessoa: arrastar gira, roda/pinça aproxima.
  const camPointers = new Map<number, { x: number; y: number }>();
  let pinchDist = 0;
  renderer.domElement.addEventListener("pointerdown", (event) => {
    if (mode === "voar") return;
    camPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  });
  renderer.domElement.addEventListener("pointermove", (event) => {
    const prev = camPointers.get(event.pointerId);
    if (!prev || mode === "voar") return;
    camPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    lastCamDragAt = performance.now();
    if (camPointers.size === 2) {
      const [a, b] = [...camPointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const zoomable = mode === "carro"
        ? carCam === "externa"
        : footCam === "perto" || footCam === "longe";
      if (pinchDist > 0 && zoomable) {
        camDist = THREE.MathUtils.clamp(camDist * (pinchDist / d), 3.5, 60);
      }
      pinchDist = d;
      return;
    }
    if (mode === "carro" && carCam !== "externa") {
      // Limites menores: olhar nao entra mais dentro do painel/
      // console nem vira de costas para a pista (screenshots do
      // dono: geometria preta bloqueando a vista interior).
      lookYaw = THREE.MathUtils.clamp(
        lookYaw - (event.clientX - prev.x) * 0.004, -0.95, 0.95,
      );
      lookPitch = THREE.MathUtils.clamp(
        lookPitch - (event.clientY - prev.y) * 0.003, -0.26, 0.30,
      );
      return;
    }
    camYaw -= (event.clientX - prev.x) * 0.0052;
    // Na 1ª pessoa o pitch é o olhar (arrastar p/ baixo olha p/
    // baixo); nas demais é a altura da câmera atrás do avatar.
    const pitchRange: [number, number] =
      mode === "andar" && footCam === "primeira" ? [-1.15, 1.15] : [-0.08, 1.25];
    camPitch = THREE.MathUtils.clamp(
      camPitch + (event.clientY - prev.y) * 0.004,
      pitchRange[0], pitchRange[1],
    );
  });
  const endCamPointer = (event: PointerEvent): void => {
    camPointers.delete(event.pointerId);
    if (camPointers.size < 2) pinchDist = 0;
  };
  renderer.domElement.addEventListener("pointerup", endCamPointer);
  renderer.domElement.addEventListener("pointercancel", endCamPointer);
  renderer.domElement.addEventListener("wheel", (event) => {
    if (mode === "voar") return;
    const zoomable = mode === "carro"
      ? carCam === "externa"
      : footCam === "perto" || footCam === "longe";
    if (!zoomable) return;
    event.preventDefault();
    camDist = THREE.MathUtils.clamp(camDist * (1 + Math.sign(event.deltaY) * 0.1), 3.5, 60);
  }, { passive: false });

  // Botões de toque.
  const jumpButton = document.querySelector<HTMLButtonElement>("#btn-jump")!;
  const runButton = document.querySelector<HTMLButtonElement>("#btn-run")!;
  const queueJump = (): void => {
    jumpBufferUntil = performance.now() / 1000 + 0.15;
  };
  jumpButton.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    jumpHeld = true;
    jumpButton.classList.add("active");
    queueJump();
  });
  const releaseJumpButton = (): void => {
    jumpHeld = false;
    jumpButton.classList.remove("active");
  };
  jumpButton.addEventListener("pointerup", releaseJumpButton);
  jumpButton.addEventListener("pointercancel", releaseJumpButton);
  jumpButton.addEventListener("pointerleave", releaseJumpButton);
  runButton.addEventListener("click", () => {
    runToggle = !runToggle;
    runButton.classList.toggle("active", runToggle);
    runButton.textContent = runToggle ? "Correndo" : "Correr";
    runButton.setAttribute("aria-pressed", String(runToggle));
  });
  // Pedais/botões do carro (só aparecem no modo carro, via CSS).
  const touchCar = { gas: false, brake: false, left: false, right: false, handbrake: false };
  document.querySelectorAll<HTMLButtonElement>("[data-car]").forEach((btn) => {
    const action = btn.dataset.car as keyof typeof touchCar;
    const set = (on: boolean) => (event: PointerEvent): void => {
      event.preventDefault();
      touchCar[action] = on;
      btn.classList.toggle("active", on);
    };
    btn.addEventListener("pointerdown", set(true));
    btn.addEventListener("pointerup", set(false));
    btn.addEventListener("pointercancel", set(false));
    btn.addEventListener("pointerleave", set(false));
    btn.addEventListener("contextmenu", (event) => event.preventDefault());
  });
  interactButton.addEventListener("click", () => interact());

  drawMinimap(world, player, car.group, showPins);
  const minimap = document.querySelector<HTMLCanvasElement>("#minimap")!;
  minimap.addEventListener("click", (event) => {
    // Inverso exato do desenho (escala uniforme + letterbox),
    // convertendo o clique CSS para pixels do canvas.
    const rect = minimap.getBoundingClientRect();
    const px = (event.clientX - rect.left) * (minimap.width / rect.width);
    const py = (event.clientY - rect.top) * (minimap.height / rect.height);
    const { scale, offsetX, offsetY } = minimapTransform(world, minimap);
    const x = THREE.MathUtils.clamp(
      t.minX + (px - offsetX) / scale, t.minX + 6, t.maxX - 6,
    );
    const z = THREE.MathUtils.clamp(
      t.minZ + (py - offsetY) / scale, t.minZ + 6, t.maxZ - 6,
    );
    if (mode === "voar") {
      // Vista aérea: minimapa navega a câmera até o ponto,
      // mantendo distância/inclinação atuais.
      const offset = camera.position.clone().sub(controls.target);
      controls.target.set(x, heightAt(x, z), z);
      camera.position.copy(controls.target).add(offset);
      controls.update();
      drawMinimap(world, player, car.group, showPins, controls.target);
    } else {
      flyTo({ name: "Ponto no mapa", x, y: heightAt(x, z), z, lat: 0, lon: 0 }, 220, 150);
    }
  });

  const keys = new Set<string>();
  window.addEventListener("keydown", (event) => {
    if ((event.target as HTMLElement).tagName === "INPUT") return;
    const key = event.key.toLowerCase();
    if (key === " ") {
      event.preventDefault();
      // Espaço: pula a pé; no carro é o freio de mão.
      if (mode === "andar" && !event.repeat) {
        jumpHeld = true;
        queueJump();
      }
    }
    if (key === "e" && mode !== "voar" && !event.repeat) interact();
    if (key === "f" && !event.repeat) toggleFly();
    if (key === "escape" && mode === "voar") exitAerial();
    if (mode === "voar" && (key === "+" || key === "=" || key === "-")) {
      const offset = camera.position.clone().sub(controls.target);
      const factor = key === "-" ? 1.25 : 0.8;
      const dist = THREE.MathUtils.clamp(
        offset.length() * factor, controls.minDistance, controls.maxDistance,
      );
      camera.position.copy(controls.target)
        .addScaledVector(offset.normalize(), dist);
      controls.update();
    }
    if (key === "c" && !event.repeat) cycleCamera();
    keys.add(key);
  });
  window.addEventListener("keyup", (event) => {
    const key = event.key.toLowerCase();
    if (key === " ") jumpHeld = false;
    keys.delete(key);
  });
  window.addEventListener("blur", () => {
    keys.clear();
    jumpHeld = false;
    touchCar.gas = touchCar.brake = touchCar.left =
      touchCar.right = touchCar.handbrake = false;
  });

  // Joystick de toque para andar no celular.
  const joystick = { x: 0, y: 0 };
  const joystickEl = document.querySelector<HTMLElement>("#joystick")!;
  const knobEl = document.querySelector<HTMLElement>("#joystick-knob")!;
  let joystickPointer: number | null = null;
  const setKnob = (dx: number, dy: number): void => {
    knobEl.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
  };
  joystickEl.addEventListener("pointerdown", (event) => {
    joystickPointer = event.pointerId;
    joystickEl.setPointerCapture(event.pointerId);
  });
  joystickEl.addEventListener("pointermove", (event) => {
    if (event.pointerId !== joystickPointer) return;
    const rect = joystickEl.getBoundingClientRect();
    let dx = event.clientX - (rect.left + rect.width / 2);
    let dy = event.clientY - (rect.top + rect.height / 2);
    const max = rect.width / 2 - 8;
    const len = Math.hypot(dx, dy);
    if (len > max) { dx = (dx / len) * max; dy = (dy / len) * max; }
    joystick.x = dx / max;
    joystick.y = dy / max;
    setKnob(dx, dy);
  });
  const endJoystick = (event: PointerEvent): void => {
    if (event.pointerId !== joystickPointer) return;
    joystickPointer = null;
    joystick.x = 0;
    joystick.y = 0;
    setKnob(0, 0);
  };
  joystickEl.addEventListener("pointerup", endJoystick);
  joystickEl.addEventListener("pointercancel", endJoystick);

  // Rua nomeada mais próxima do avatar, por distância ao segmento
  // (não ao vértice: no meio de um trecho longo o vértice mais
  // próximo pode ser de outra rua). Limiar de 35 m: além disso o
  // rótulo volta ao nome do sítio em vez de inventar uma rua.
  const namedSegments = surfaceSegments.filter((s) => s.name);
  let lastStreetCheck = 0;
  const updateStreet = (now: number): void => {
    if (now - lastStreetCheck < 350) return;
    lastStreetCheck = now;
    let best = "";
    let bestDistance2 = Infinity;
    for (const segment of namedSegments) {
      const d2 = segmentDistance2(player.position.x, player.position.z, segment);
      if (d2 < bestDistance2) { bestDistance2 = d2; best = segment.name!; }
    }
    if (!inside) {
      streetEl.textContent = best && bestDistance2 <= 35 ** 2
        ? best
        : "Sítio Histórico";
    }
    const lat = world.meta.origin.lat - player.position.z / 110574;
    const lon = world.meta.origin.lon +
      player.position.x / (111320 * Math.cos(world.meta.origin.lat * Math.PI / 180));
    coordsEl.textContent =
      `${lat.toFixed(5)}, ${lon.toFixed(5)} · altitude ${player.position.y.toFixed(0)} m`;
    drawMinimap(
      world, player, car.group, showPins,
      mode === "voar" ? controls.target : undefined,
    );
  };

  // Deep-links de conferência visual:
  // ?place=Igreja do Carmo&dist=16&yaw=135 · &mode=car · &mode=inside · &mode=fly
  const params = new URLSearchParams(window.location.search);
  const wanted = params.get("place")?.toLowerCase();
  const initial = wanted
    ? [...world.landmarks, ...world.pois].find(
        (p) => p.name.toLowerCase() === wanted,
      ) ?? start
    : start;
  // Spawn sem deep-link: câmera já nasce olhando para o carro
  // (antes camYaw fixo de 135° deixava o carro ~63° fora do
  // quadro). Frente da câmera = (-sin yaw, -cos yaw); +0,10 rad
  // tira o carro de trás do avatar sem sair do quadro mobile.
  if (!params.has("yaw") && !params.has("place")) {
    const dx = car.group.position.x - player.position.x;
    const dz = car.group.position.z - player.position.z;
    if (Math.hypot(dx, dz) > 1) camYaw = Math.atan2(-dx, -dz) + 0.10;
  }
  flyTo(
    initial,
    Number(params.get("dist")) || 13,
    0,
    params.get("yaw") ? Number(params.get("yaw")) : undefined,
  );
  // Enquadramento do spawn: o yaw alinhado ao carro punha a
  // câmera colada à esquina de um prédio e a parede ocupava o
  // terço esquerdo. Busca yaw/pitch/distância próximos que
  // mantenham avatar+carro no quadro (limite menor no retrato,
  // FOV horizontal estreito) maximizando a folga da câmera e do
  // segmento até prédios; o resultado vira camYaw/camPitch/
  // camDist para a câmera de terceira pessoa continuar dali.
  if (!params.has("place") && !params.has("yaw") && !params.has("mode")) {
    const focus = player.position.clone();
    focus.y += 1.75;
    const maxCarAngle = camera.aspect < 1 ? 0.20 : 0.55;
    const clearanceAt = (pos: THREE.Vector3): number => {
      for (let r = 0.5; r <= 3.01; r += 0.5) {
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2;
          const hit = collision.buildingAt(
            pos.x + Math.cos(a) * r, pos.z + Math.sin(a) * r,
          );
          if (hit && pos.y < hit.base + hit.height + 0.6) return r - 0.5;
        }
      }
      return 3;
    };
    let best: { yaw: number; pitch: number; dist: number; score: number } | null = null;
    for (const yawOff of [0, -0.12, 0.12, -0.24, 0.24, -0.36, 0.36, -0.5, 0.5]) {
      for (const pitch of [0.34, 0.44, 0.54]) {
        for (const wanted of [13, 16, 19]) {
          const yaw = camYaw + yawOff;
          const dir = new THREE.Vector3(
            Math.sin(yaw) * Math.cos(pitch),
            Math.sin(pitch),
            Math.cos(yaw) * Math.cos(pitch),
          );
          const dist = safeCameraDist(focus, dir, wanted, 1.3);
          if (dist < 7) continue;
          const pos = focus.clone().addScaledVector(dir, dist);
          const toAvatar = player.position.clone().sub(pos);
          const toCar = car.group.position.clone().sub(pos);
          toAvatar.y = 0; toCar.y = 0;
          if (toAvatar.angleTo(toCar) > maxCarAngle) continue;
          const score = clearanceAt(pos) * 2
            + Math.min(dist, 16) * 0.25
            - Math.abs(yawOff) * 3 - pitch * 1.5
            - (dist < wanted ? 1.5 : 0);
          if (!best || score > best.score) {
            best = { yaw, pitch, dist, score };
          }
        }
      }
    }
    if (best) {
      camYaw = best.yaw;
      camPitch = best.pitch;
      camDist = best.dist;
      const dir = new THREE.Vector3(
        Math.sin(camYaw) * Math.cos(camPitch),
        Math.sin(camPitch),
        Math.cos(camYaw) * Math.cos(camPitch),
      );
      camera.position.copy(focus).addScaledVector(dir, camDist);
      const floor = surfaceY(camera.position.x, camera.position.z) + 0.7;
      if (camera.position.y < floor) camera.position.y = floor;
      camera.lookAt(focus);
      player.rotation.y = Math.atan2(-Math.sin(camYaw), -Math.cos(camYaw));
    }
  }
  const wantedMode = params.get("mode");
  if (wantedMode === "aerea" || wantedMode === "aerial" || wantedMode === "fly") {
    // ?mode=aerea enquadra o mapa inteiro; com &x=&z=&dist= abre
    // já aproximado naquele ponto (conferência/captura). ?mode=fly
    // antigo continua valendo, com dist/height/yaw se vierem.
    enterAerial(wantedMode !== "fly" || !params.has("dist"));
    if (params.has("x") && params.has("z")) {
      const ax = Number(params.get("x"));
      const az = Number(params.get("z"));
      const dist = Number(params.get("dist")) || 320;
      controls.target.set(ax, heightAt(ax, az), az);
      camera.position.set(
        ax, controls.target.y + dist * 0.72, az + dist * 0.69,
      );
      controls.update();
    } else if (wantedMode === "fly" && params.has("dist")) {
      const dist = Number(params.get("dist")) || 230;
      const height = Number(params.get("height")) || 150;
      const yaw = THREE.MathUtils.degToRad(Number(params.get("yaw")) || 135);
      controls.target.set(initial.x, initial.y + 4, initial.z);
      camera.position.set(
        initial.x + Math.cos(yaw) * dist, initial.y + height,
        initial.z + Math.sin(yaw) * dist,
      );
      controls.update();
    }
  } else if (wantedMode === "car") {
    player.position.copy(car.group.position);
    enterCar();
    const wantedCam = params.get("cam");
    if (wantedCam === "interior" || wantedCam === "capo") {
      carCam = wantedCam;
      applyCameraProjection();
      updateCameraButtons();
      updateCockpitArms();
    }
    carSpeed = Number(params.get("speed")) || 0;
    carVel.x = Math.sin(car.group.rotation.y) * carSpeed;
    carVel.z = Math.cos(car.group.rotation.y) * carSpeed;
  }
  const wantedFootCam = params.get("cam");
  if (mode === "andar" &&
      (wantedFootCam === "perto" || wantedFootCam === "ombro" ||
       wantedFootCam === "primeira" || wantedFootCam === "longe")) {
    footCam = wantedFootCam;
    if (footCam === "perto") camDist = 6;
    if (footCam === "longe") camDist = Math.max(camDist, 14);
    syncPlayerVisibility();
    applyCameraProjection();
    updateCameraButtons();
  } else if (wantedMode === "inside") {
    const target = enterables.find(
      (e) => e.place.name.toLowerCase() === initial.name.toLowerCase(),
    ) ?? [...enterables].sort((a, b) =>
      Math.hypot(a.place.x - initial.x, a.place.z - initial.z) -
      Math.hypot(b.place.x - initial.x, b.place.z - initial.z))[0];
    if (target) enterInterior(target);
  }
  refreshDaylight(); // mar/disco ja existem: reaplica o ciclo neles
  setLoading(100, "Olinda pronta — bom passeio!");
  loadingEl.classList.add("done");
  // Indicador discreto enquanto o resto do mapa entra em segundo
  // plano (derivados PE3D + tiles longe do spawn).
  const streamingEl = document.createElement("div");
  streamingEl.id = "streaming";
  streamingEl.setAttribute("role", "status");
  streamingEl.hidden = true;
  document.body.appendChild(streamingEl);
  // Refino 9: o indicador caía sobre os créditos (desktop/narrow:
  // pill centrada a 18px do fundo sobre a atribuição de 1–2
  // linhas; texto longo ainda cortava em nowrap). Runtime mede
  // os dois retângulos: sem sobreposição, vale o CSS (mobile já
  // põe no topo); com sobreposição, a pill sobe para logo acima
  // da atribuição. Largura contida e quebra de linha sempre.
  // Hook p/ style.css: bottom acima da atribuição na fonte.
  const placeStreaming = (): void => {
    if (streamingEl.hidden) return;
    streamingEl.style.maxWidth = "min(94vw, 640px)";
    streamingEl.style.whiteSpace = "normal";
    streamingEl.style.textAlign = "center";
    streamingEl.style.boxSizing = "border-box";
    streamingEl.style.top = "";
    streamingEl.style.bottom = "";
    const credit = attributionEl.getBoundingClientRect();
    const pill = streamingEl.getBoundingClientRect();
    const overlapsCredit = pill.bottom > credit.top - 8 &&
      pill.top < credit.bottom &&
      pill.right > credit.left && pill.left < credit.right;
    if (overlapsCredit) {
      streamingEl.style.top = "auto";
      streamingEl.style.bottom =
        `${Math.round(window.innerHeight - credit.top + 8)}px`;
    }
  };
  const setStreaming = (text: string | null): void => {
    if (text === null) {
      streamingEl.hidden = true;
      return;
    }
    streamingEl.hidden = false;
    if (streamingEl.textContent !== text) {
      streamingEl.textContent = text;
    }
    placeStreaming();
  };
  window.addEventListener("resize", placeStreaming);
  if (bootWarnings.length) {
    setStreaming(
      `${bootWarnings.length} camada(s) nao carregaram; ` +
      "o restante do mundo abriu. Detalhe no console/stats.",
    );
    setTimeout(() => { streamingEl.hidden = true; }, 9000);
  }
  let derivedLoaded = derivedFiles.length === 0;
  const loadDerivedBuildings = async (): Promise<void> => {
    if (!derivedFiles.length) return;
    // Chunk a chunk, cedendo a thread entre eles: os derivados do
    // eixo são 9 arquivos; juntar tudo e indexar de uma vez no fim
    // criava um bloco síncrono grande no celular.
    let derivedDone = 0;
    let derivedFailed = 0;
    for (const file of derivedFiles) {
      try {
        const part = await fetchJsonProgress<{ buildings: Building[] }>(
          `/data/${file}`, 100, 100,
          `Baixando edificacoes PE3D ${derivedDone + 1}/${derivedFiles.length}…`,
        );
        const fresh: Building[] = [];
        for (const b of part.buildings) {
          if (!knownBuildingIds.has(b.id)) {
            knownBuildingIds.add(b.id);
            fresh.push(b);
          }
        }
        if (fresh.length) {
          reseatBases(fresh);
          world.buildings.push(...fresh);
          collision.addBuildings(fresh);
          buildingStream.addBuildings(fresh);
          world.meta.stats.buildings = world.buildings.length;
          updateStatsText();
        }
      } catch (error) {
        derivedFailed++;
        bootWarnings.push(
          `Derivados ${file} indisponiveis: ${String(error)}`,
        );
        console.warn("[Olinda] derivados indisponiveis", file, error);
      }
      derivedDone++;
      await yieldFrame();
    }
    if (derivedFailed) {
      setStreaming(
        `${derivedFailed} arquivo(s) de edificacoes PE3D nao carregaram; ` +
        "o restante do mundo segue aberto.",
      );
      setTimeout(() => { streamingEl.hidden = true; }, 9000);
    }
    derivedLoaded = true;
  };
  // Primeiro frame primeiro; modelos e derivados logo depois.
  setTimeout(() => {
    startModels();
    void loadDerivedBuildings();
  }, 350);

  let fpsEma = 60;
  let daylightTimer = 0;
  let lastStreamingUiAt = 0;
  const tilesDebugEl = params.has("tiles")
    ? document.querySelector<HTMLDivElement>("#tiles-debug")
    : null;
  if (tilesDebugEl) tilesDebugEl.hidden = false;
  const clock = new THREE.Clock();
  let elapsed = 0;
  let shadowFixFrame = 0;
  // Refino 8: retângulos reais do HUD para os rótulos nunca
  // ficarem sob topo/busca/Vista aérea/toolbar direita/barra
  // inferior. Lidos no máximo 8x/s (e ao mudar o viewport) para
  // não forçar reflow por frame no A56; elemento oculto tem
  // retângulo zerado e sai da lista sozinho.
  interface ScreenRect { left: number; top: number; right: number; bottom: number }
  let hudRects: ScreenRect[] = [];
  let hudRectsAt = -Infinity;
  let hudRectsViewport = "";
  const refreshHudRects = (now: number): ScreenRect[] => {
    const viewport = `${window.innerWidth}x${window.innerHeight}`;
    if (now - hudRectsAt < 120 && viewport === hudRectsViewport) {
      return hudRects;
    }
    hudRectsAt = now;
    hudRectsViewport = viewport;
    const selectors = [
      "#hud-card", "#place", "#btn-aerial", "#panel-toggle",
      "#panel", "#point-panel", "#prompt", "#car-chip", "#speed",
      "#streaming", "#touch-actions", "#joystick", "#landmarks",
      "#aerial-bar", "#attribution", "#tiles-debug",
      "#car-controls button",
    ];
    const rects: ScreenRect[] = [];
    for (const selector of selectors) {
      for (const el of document.querySelectorAll(selector)) {
        const r = el.getBoundingClientRect();
        if (r.width < 4 || r.height < 4) continue;
        // Margem de respiro: rótulo encostado no HUD também lê mal.
        rects.push({
          left: r.left - 6, top: r.top - 6,
          right: r.right + 6, bottom: r.bottom + 6,
        });
      }
    }
    hudRects = rects;
    return hudRects;
  };
  const labelVector = new THREE.Vector3();
  const labelWorld = new THREE.Vector3();
  // Retângulo de tela da placa 3D "Seu carro" (Refino 9): entra
  // como bloqueador dos rótulos DOM e decide pill×placa.
  let carSignRect: ScreenRect | null = null;
  const forward = new THREE.Vector3();
  const right = new THREE.Vector3();
  const movement = new THREE.Vector3();

  const animate = (): void => {
    requestAnimationFrame(animate);
    const dt = Math.min(clock.getDelta(), 0.05);
    elapsed += dt;

    // Entrada: teclado + joystick (analógico, com zona morta),
    // relativo à câmera. Pedais do carro entram separados abaixo.
    let inputX = 0, inputY = 0;
    if (keys.has("w") || keys.has("arrowup")) inputY += 1;
    if (keys.has("s") || keys.has("arrowdown")) inputY -= 1;
    if (keys.has("a") || keys.has("arrowleft")) inputX -= 1;
    if (keys.has("d") || keys.has("arrowright")) inputX += 1;
    const joyLen = Math.hypot(joystick.x, joystick.y);
    if (joyLen > 0.12) {
      const scaled = Math.min(1, (joyLen - 0.12) / 0.88) / joyLen;
      inputX += joystick.x * scaled;
      inputY += -joystick.y * scaled;
    }
    const inputLen = Math.hypot(inputX, inputY);
    if (inputLen > 1) { inputX /= inputLen; inputY /= inputLen; }
    const inputMag = Math.min(1, Math.hypot(inputX, inputY));
    const running = keys.has("shift") || runToggle;

    if (mode === "voar") {
      // Vista aérea: WASD/setas deslizam o enquadramento (pan),
      // velocidade proporcional ao zoom — perto anda devagar,
      // mapa inteiro atravessa rápido. Q/E sobe/desce o alvo.
      const aerialDist = camera.position.distanceTo(controls.target);
      const speed = Math.max(28, aerialDist * 0.55) * (running ? 2.2 : 1) * dt;
      camera.getWorldDirection(forward);
      forward.y = 0;
      if (forward.lengthSq() < 0.001) forward.set(0, 0, -1);
      forward.normalize();
      right.crossVectors(forward, new THREE.Vector3(0, 1, 0)).negate();
      movement.set(0, 0, 0)
        .addScaledVector(forward, inputY)
        .addScaledVector(right, inputX);
      if (movement.lengthSq() > 0) {
        movement.normalize().multiplyScalar(speed);
        camera.position.add(movement);
        controls.target.add(movement);
      }
      if (keys.has("q") || keys.has("e")) {
        const dy = (keys.has("e") ? speed : -speed);
        camera.position.y += dy;
        controls.target.y += dy;
      }
      // Limites suaves: alvo dentro do mundo (com margem), câmera
      // nunca abaixo do terreno.
      const clampedX = THREE.MathUtils.clamp(
        controls.target.x, t.minX - 120, t.maxX + 120,
      );
      const clampedZ = THREE.MathUtils.clamp(
        controls.target.z, t.minZ - 120, t.maxZ + 120,
      );
      camera.position.x += clampedX - controls.target.x;
      camera.position.z += clampedZ - controls.target.z;
      controls.target.x = clampedX;
      controls.target.z = clampedZ;
      controls.target.y = THREE.MathUtils.clamp(
        controls.target.y, heightAt(clampedX, clampedZ), 900,
      );
      const camFloor = heightAt(camera.position.x, camera.position.z) + 6;
      if (camera.position.y < camFloor) camera.position.y = camFloor;
      controls.update();
    } else if (mode === "carro") {
      // Dirigir: modelo bicicleta (entre-eixos 2,45 m) + velocidade
      // vetorial com aderência lateral. Sem "turbo" de Shift: teto
      // ~21 m/s (76 km/h) pela curva de aceleração + arrasto, ré
      // limitada a -7 m/s. Freio forte é separado da ré: S/pedal
      // freia até parar e só então engata a ré.
      const gas = Math.max(
        keys.has("w") || keys.has("arrowup") ? 1 : 0,
        touchCar.gas ? 1 : 0,
        Math.max(0, -joystick.y),
      );
      const brakeInput = Math.max(
        keys.has("s") || keys.has("arrowdown") ? 1 : 0,
        touchCar.brake ? 1 : 0,
        Math.max(0, joystick.y),
      );
      const handbrake = keys.has(" ") || touchCar.handbrake;
      const steerInput = THREE.MathUtils.clamp(
        (keys.has("d") || keys.has("arrowright") || touchCar.right ? 1 : 0) -
        (keys.has("a") || keys.has("arrowleft") || touchCar.left ? 1 : 0) +
        joystick.x,
        -1, 1,
      );
      const heading0 = car.group.rotation.y;
      const fwdX = Math.sin(heading0), fwdZ = Math.cos(heading0);
      let fwdSpeed = carVel.x * fwdX + carVel.z * fwdZ;
      if (handbrake) {
        // Freio de mão: trava as rodas traseiras, para rápido.
        const decel = 13 * dt;
        fwdSpeed = Math.abs(fwdSpeed) <= decel
          ? 0 : fwdSpeed - Math.sign(fwdSpeed) * decel;
      } else if (gas > 0) {
        const accel = 7 * Math.max(0.12, 1 - Math.max(0, fwdSpeed) / 23);
        fwdSpeed += accel * gas * dt;
      } else if (brakeInput > 0) {
        if (fwdSpeed > 0.4) {
          fwdSpeed = Math.max(0, fwdSpeed - 11 * brakeInput * dt);
        } else {
          fwdSpeed = Math.max(-7, fwdSpeed - 4.5 * brakeInput * dt);
        }
      } else {
        // Freio-motor + arrasto ao soltar tudo.
        const decel = (1.1 + 0.012 * fwdSpeed * fwdSpeed) * dt;
        fwdSpeed = Math.abs(fwdSpeed) <= decel
          ? 0 : fwdSpeed - Math.sign(fwdSpeed) * decel;
      }
      fwdSpeed = THREE.MathUtils.clamp(fwdSpeed, -7, 21.5);
      // Esterço máximo cai com a velocidade; retorno ao centro é
      // mais rápido que a entrada (volante se autocentra).
      const steerMax = 0.55 / (1 + (Math.abs(fwdSpeed) / 9) ** 2);
      const steerTarget = -steerInput * steerMax;
      const steerRate = Math.abs(steerInput) > 0.05 ? 7 : 11;
      carSteer += (steerTarget - carSteer) * (1 - Math.exp(-dt * steerRate));
      if (Math.abs(fwdSpeed) > 0.05) {
        const yawRate = (fwdSpeed / 2.45) * Math.tan(carSteer) *
          (handbrake ? 1.45 : 1);
        car.group.rotation.y += yawRate * dt;
      }
      const heading = car.group.rotation.y;
      const nFwdX = Math.sin(heading), nFwdZ = Math.cos(heading);
      // Lateral (perpendicular à frente) amortecida pela aderência;
      // com freio de mão a traseira solta e o carro desliza.
      const latX = nFwdZ, latZ = -nFwdX;
      let latSpeed = carVel.x * latX + carVel.z * latZ;
      latSpeed *= Math.exp(-dt * (handbrake ? 2.0 : 8.5));
      carVel.x = nFwdX * fwdSpeed + latX * latSpeed;
      carVel.z = nFwdZ * fwdSpeed + latZ * latSpeed;
      car.group.position.x += carVel.x * dt;
      car.group.position.z += carVel.z * dt;
      car.group.position.x = THREE.MathUtils.clamp(car.group.position.x, t.minX + 6, t.maxX - 6);
      car.group.position.z = THREE.MathUtils.clamp(car.group.position.z, t.minZ + 6, t.maxZ - 6);
      if (resolveCarCollision() ||
          life.collideCircle(car.group.position, 1.05)) {
        carVel.x *= 0.3;
        carVel.z *= 0.3;
        fwdSpeed *= 0.3;
      }
      carSpeed = fwdSpeed;
      settleCarOnWheels(false, dt);
      for (const wheel of car.wheels) wheel.rotation.x += (carSpeed / 0.333) * dt;
      // Ackermann: a roda interna esterça mais que a externa.
      const track = car.frontPivots.length >= 2
        ? Math.abs(car.frontPivots[0].position.x - car.frontPivots[1].position.x) || 1.31
        : 1.31;
      for (const pivot of car.frontPivots) {
        if (Math.abs(carSteer) < 0.001) {
          pivot.rotation.y = carSteer;
          continue;
        }
        const turnRadius = 2.45 / Math.tan(Math.abs(carSteer));
        const inner = Math.sign(pivot.position.x) === Math.sign(carSteer);
        const radius = Math.max(0.6, turnRadius + (inner ? -track / 2 : track / 2));
        pivot.rotation.y = Math.sign(carSteer) * Math.atan2(2.45, radius);
      }
      car.steeringWheel.rotation.z = -carSteer * 2.8;
      player.position.copy(car.group.position);
      speedEl.innerHTML =
        `<b>${Math.abs(Math.round(carSpeed * 3.6))}</b>` +
        `<span>km/h${carSpeed < -0.5 ? " · ré" : handbrake ? " · freio de mão" : ""}</span>`;
      // Câmera externa retoma o alinhamento atrás do carro só
      // depois que o arrasto manual termina (não briga com o dedo).
      if (carCam === "externa" && camPointers.size === 0 &&
          performance.now() - lastCamDragAt > 1200 &&
          Math.abs(carSpeed) > 2) {
        const desiredYaw = heading + Math.PI;
        let yawDiff = desiredYaw - camYaw;
        while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
        while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
        camYaw += yawDiff * Math.min(1, dt * 1.6);
      }
    } else {
      // Andar/correr: velocidades realistas (2,2 / 5,5 m/s),
      // aceleração e frenagem suaves, joystick analógico
      // proporcional. A animação recebe a velocidade real.
      const maxSpeed = running ? 5.5 : 2.2;
      const sin = Math.sin(camYaw), cos = Math.cos(camYaw);
      // Frente da câmera no plano: de trás do avatar para onde ele olha.
      const fx = -sin, fz = -cos;
      const rx = -fz, rz = fx;
      const desiredX = (fx * inputY + rx * inputX) * maxSpeed;
      const desiredZ = (fz * inputY + rz * inputX) * maxSpeed;
      const accelRate = grounded ? (inputMag > 0.05 ? 11 : 14) : 3.2;
      const dvx = desiredX - playerVel.x;
      const dvz = desiredZ - playerVel.z;
      const dvLen = Math.hypot(dvx, dvz);
      const dvMax = accelRate * dt;
      if (dvLen > dvMax && dvLen > 0) {
        playerVel.x += (dvx / dvLen) * dvMax;
        playerVel.z += (dvz / dvLen) * dvMax;
      } else {
        playerVel.x = desiredX;
        playerVel.z = desiredZ;
      }
      const speedNow = Math.hypot(playerVel.x, playerVel.z);
      player.position.x += playerVel.x * dt;
      player.position.z += playerVel.z * dt;
      if (footCam === "primeira") {
        // Corpo acompanha o olhar (sombra/ao sair da 1ª pessoa).
        player.rotation.y = Math.atan2(fx, fz);
      } else if (speedNow > 0.3) {
        const targetYaw = Math.atan2(playerVel.x, playerVel.z);
        let diff = targetYaw - player.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        player.rotation.y += diff * Math.min(1, dt * 10);
      }
      player.position.x = THREE.MathUtils.clamp(player.position.x, t.minX + 4, t.maxX - 4);
      player.position.z = THREE.MathUtils.clamp(player.position.z, t.minZ + 4, t.maxZ - 4);
      if (inside) {
        collision.resolveInside(player.position, inside.polygon, 0.85);
        resolveInteriorFurniture();
        collision.resolveInside(player.position, inside.polygon, 0.85);
      } else {
        collision.resolve(player.position, 0.45);
        resolvePlayerVsCar();
        life.collideCircle(player.position, 0.45);
        collision.resolve(player.position, 0.45);
      }
      const floorY = inside
        ? inside.base + 0.16
        : surfaceY(player.position.x, player.position.z);
      const nowS = performance.now() / 1000;
      if (grounded) coyoteUntil = nowS + 0.12;
      // Pulo com buffer (apertou um pouco antes de pousar) e
      // coyote time (apertou logo depois de sair da borda).
      if (nowS <= jumpBufferUntil && (grounded || nowS <= coyoteUntil)) {
        velY = 5.1;
        grounded = false;
        jumpBufferUntil = 0;
        coyoteUntil = 0;
      }
      if (!grounded) {
        grounded = false;
        // Gravidade: subida segurada mais leve, soltar corta o
        // pulo (altura variável), queda mais pesada.
        const gravity = velY > 0 ? (jumpHeld ? 13.5 : 27) : 20;
        velY = Math.max(-14, velY - gravity * dt);
        player.position.y += velY * dt;
        if (player.position.y <= floorY) {
          const impact = Math.max(0, -velY);
          player.position.y = floorY;
          velY = 0;
          grounded = true;
          // Aterrissagem: mergulho curto da câmera/corpo.
          landDip = Math.min(0.16, impact * 0.014);
        }
      } else {
        // Pes no piso desenhado, sem lag de lerp: o seguimento
        // suavizado deixava o avatar flutuando descendo a ladeira
        // e afundado subindo (screenshot do dono, Quatro Cantos).
        // Pulo continua fisico (grounded=false); pouso assenta exato.
        player.position.y = floorY;
        velY = 0;
        grounded = true;
      }
      landDip *= Math.exp(-dt * 7);
      player.scale.y = 1 - landDip * 0.55;
      avatar.update(dt, speedNow, grounded);
    }

    // Câmera interior: primeira pessoa no banco do motorista, com
    // painel/volante/capô no quadro e olhar arrastando.
    // GLB pode ter substituído o cockpit: re-localiza os braços.
    if (!cockpitArmCache || cockpitArmCache.root !== car.cockpit) {
      updateCockpitArms();
    }

    if (mode === "andar" && footCam === "primeira") {
      // 1ª pessoa a pé: olho a 1,62 m, avatar escondido, arrasto
      // olha ao redor; mergulho de aterrissagem entra no olho.
      const eye = player.position.clone();
      eye.y += 1.62 - landDip;
      const look = new THREE.Vector3(
        -Math.sin(camYaw) * Math.cos(camPitch),
        -Math.sin(camPitch),
        -Math.cos(camYaw) * Math.cos(camPitch),
      );
      camera.position.copy(eye);
      const target = eye.clone().addScaledVector(look, 10);
      camera.lookAt(target);
      controls.target.copy(target);
    } else if (mode === "carro" && carCam === "capo") {
      // Câmera do capô: sobre a frente do carro, olhando a rua;
      // arrasto gira o olhar como no interior.
      const wantedFov = capoFov();
      if (Math.abs(camera.fov - wantedFov) > 0.05) {
        camera.fov = wantedFov;
        camera.updateProjectionMatrix();
      }
      car.group.updateMatrixWorld();
      const eye = car.group.localToWorld(new THREE.Vector3(0, 1.28, 1.30));
      const target = car.group.localToWorld(new THREE.Vector3(
        Math.sin(lookYaw) * 12,
        1.28 + Math.tan(lookPitch) * 12 - 0.9,
        1.30 + Math.cos(lookYaw) * 12,
      ));
      camera.position.copy(eye);
      camera.lookAt(target);
      controls.target.copy(target);
    } else if (mode === "carro" && carCam === "interior") {
      // Girar o aparelho muda o FOV de forma contínua (interiorFov).
      const wantedFov = interiorFov();
      if (Math.abs(camera.fov - wantedFov) > 0.05) {
        camera.fov = wantedFov;
        camera.updateProjectionMatrix();
      }
      car.group.updateMatrixWorld();
      // Refino 8 — olho (0,38; 1,31; -0,06) com pitch base de
      // -7° (retrato) a -9° (paisagem): a causa do "teto
      // bloqueando" era o olho alto (1,33) e recuado (-0,12)
      // olhando só -4,6° para baixo com FOV 64/60 — a travessa/
      // forro entrava a +14° e ocupava o quinto superior, e no
      // retrato o campo horizontal era um túnel de ~32°. Agora a
      // travessa fina do cockpit novo (y=1,60, z=0,46) fica a
      // +29° do olho, na borda superior do quadro retrato
      // (+29°/-43°) e fora do paisagem (+20°/-38°); cluster
      // (1,12/0,62) a -16°, mãos (1,09/0,29) a -32° e o arco do
      // volante dentro do quadro nos dois formatos, sem clipping
      // (near 0,05; peça mais perto é o antebraço, a ~0,35 m).
      const eyeLocal = new THREE.Vector3(0.38, 1.31, -0.06);
      const eye = car.group.localToWorld(eyeLocal.clone());
      const basePitch = -0.122 -
        0.035 * smoothstep(0.8, 1.6, camera.aspect);
      // Sinal do lookYaw: arrastar para a direita olha para a
      // direita (-x local; motorista fica em +x). Com -sin o olhar
      // ia para o lado contrário do arrasto.
      const target = car.group.localToWorld(new THREE.Vector3(
        eyeLocal.x + Math.sin(lookYaw) * 9,
        eyeLocal.y + Math.tan(lookPitch + basePitch) * 9,
        eyeLocal.z + Math.cos(lookYaw) * 9,
      ));
      camera.position.copy(eye);
      camera.lookAt(target);
      controls.target.copy(target);
    } else if (mode !== "voar") {
      // Câmera de terceira pessoa (andar/carro), sem ficar presa na parede.
      const shoulder = mode === "andar" && footCam === "ombro";
      const focus = (mode === "carro" ? car.group.position : player.position).clone();
      focus.y += mode === "carro" ? 1.7 : shoulder ? 1.58 : 1.75;
      if (shoulder) {
        // Ombro direito: foco deslocado p/ avatar ficar à esquerda
        // do quadro e a rua abrir à frente.
        focus.x += Math.cos(camYaw) * 0.85;
        focus.z += -Math.sin(camYaw) * 0.85;
      }
      let dist = shoulder ? 3.4 : camDist;
      const dir = new THREE.Vector3(
        Math.sin(camYaw) * Math.cos(camPitch),
        Math.sin(camPitch),
        Math.cos(camYaw) * Math.cos(camPitch),
      );
      if (!inside) {
        // Encurta a câmera se houver prédio/telhado/terreno entre
        // ela e o avatar (mesma checagem fina do teleporte).
        dist = safeCameraDist(focus, dir, dist, shoulder ? 0.4 : 0.9);
      } else {
        dist = Math.min(dist, 6);
        // Câmera sempre dentro do footprint: encurta até caber.
        while (dist > 1.8 &&
            !pointInPolygon(focus.x + dir.x * dist, focus.z + dir.z * dist, inside.polygon)) {
          dist *= 0.72;
        }
      }
      const desired = focus.clone().addScaledVector(dir, dist);
      if (inside) {
        // Câmera do interior nunca atravessa o teto: teto a
        // wallH-0,3 m do piso (altura exposta pelo grupo do
        // interior, ou a mesma fórmula de buildInterior).
        const data = interiorGroup?.userData as
          { wallHeight?: number; wallH?: number; floorY?: number } | undefined;
        const wallH = data?.wallHeight ?? data?.wallH ?? (inside.kind === "igreja"
          ? Math.min(Math.max(inside.height - 1, 5), 11)
          : Math.min(Math.max(inside.height - 0.6, 3), 4.6));
        const floorY = data?.floorY ?? inside.base + 0.16;
        desired.y = THREE.MathUtils.clamp(
          desired.y, floorY + 0.5, floorY + wallH - 0.3,
        );
        camera.position.lerp(desired, Math.min(1, dt * 9));
        camera.position.y = THREE.MathUtils.clamp(
          camera.position.y, floorY + 0.4, floorY + wallH - 0.3,
        );
      } else {
        const minY = surfaceY(desired.x, desired.z) + 0.7;
        if (desired.y < minY) desired.y = minY;
        // Se a câmera já está dentro de prédio/telhado (spawn,
        // teleporte, giro brusco), salta direto para o ponto
        // seguro em vez de atravessar a parede no lerp.
        const currentHit = collision.buildingAt(
          camera.position.x, camera.position.z,
        );
        if (currentHit &&
            camera.position.y < currentHit.base + currentHit.height + 0.6) {
          camera.position.copy(desired);
        } else {
          camera.position.lerp(desired, Math.min(1, dt * 9));
        }
      }
      if (shoulder) {
        const ahead = focus.clone();
        ahead.x += -Math.sin(camYaw) * 7;
        ahead.z += -Math.cos(camYaw) * 7;
        ahead.y -= 0.25;
        camera.lookAt(ahead);
        controls.target.copy(ahead);
      } else {
        camera.lookAt(focus);
        controls.target.copy(focus);
      }
    }

    // Prompt de interação + placa do carro.
    let prompt = "";
    if (mode === "voar") {
      prompt = "Vista aérea · arraste navega · pinça aproxima · " +
        "Descer aqui pousa o avatar";
      interactButton.textContent = "Entrar";
    } else if (mode === "carro") {
      prompt = `Câmera ${CAR_CAM_LABEL[carCam]} · C/botão troca · ` +
        "W acelera · S freia/ré · Espaço freio de mão · E sair";
      interactButton.textContent = "Sair";
    } else if (mode === "andar") {
      if (inside) {
        const d = Math.hypot(inside.door.x - player.position.x,
          inside.door.z - player.position.z);
        if (d < 4.5) prompt = `E ou botão: sair de ${inside.place.name}`;
        interactButton.textContent = "Sair";
      } else {
        const e = nearestEnterable();
        if (e) prompt = `E ou botão: entrar em ${e.place.name}`;
        else if (nearCar()) prompt = "E ou botão: entrar no carro 🚗";
        interactButton.textContent = "Entrar";
      }
    }
    const instructional = mode === "voar" || mode === "carro";
    const key = `${mode}:${carCam}`;
    if (key !== promptKey) {
      promptKey = key;
      promptShownAt = performance.now();
      promptDismissed = false;
    }
    const promptVisible = prompt !== "" && (!instructional ||
      (!promptDismissed && performance.now() - promptShownAt < 6000));
    promptEl.textContent = prompt;
    promptEl.style.display = promptVisible ? "block" : "none";
    carSign.position.copy(car.group.position).y += 3.1;
    const carDist = Math.hypot(
      car.group.position.x - player.position.x,
      car.group.position.z - player.position.z,
    );
    // Refino 9: pill do HUD e placa 3D diziam "Seu carro" ao
    // mesmo tempo. Agora é um ou outro: placa inteira dentro da
    // tela (com margem) dispensa a pill; placa fora do quadro,
    // atrás da câmera, cortada na margem ou longe demais
    // (>=200 m) some e a pill com distância/seta assume. O
    // retângulo projetado da placa também bloqueia os rótulos
    // DOM abaixo (nenhum nome por cima dela).
    const pulse = 1 + Math.sin(performance.now() * 0.0032) * 0.07;
    const distScale = THREE.MathUtils.clamp(carDist / 45, 1, 2.2);
    const signScale = 0.72 * distScale * pulse;
    carSign.scale.setScalar(signScale);
    carSignRect = null;
    let signOnScreen = false;
    if (mode !== "carro" && carDist < 200) {
      labelWorld.copy(carSign.position);
      camera.getWorldDirection(forward);
      const inFront = labelVector.copy(labelWorld)
        .sub(camera.position).dot(forward) > 0;
      if (inFront) {
        labelVector.copy(labelWorld).project(camera);
        const vwNow = window.innerWidth, vhNow = window.innerHeight;
        const sx = (labelVector.x * 0.5 + 0.5) * vwNow;
        const sy = (-labelVector.y * 0.5 + 0.5) * vhNow;
        const camDistSign = Math.max(
          1, camera.position.distanceTo(labelWorld));
        const pxPerMeter = (vhNow / 2) /
          (Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) *
            camDistSign);
        const signW = 3.4 * signScale * pxPerMeter;
        const signH = 0.64 * signScale * pxPerMeter;
        const rect: ScreenRect = {
          left: sx - signW / 2 - 8, top: sy - signH / 2 - 8,
          right: sx + signW / 2 + 8, bottom: sy + signH / 2 + 8,
        };
        signOnScreen = rect.left >= 6 && rect.top >= 6 &&
          rect.right <= vwNow - 6 && rect.bottom <= vhNow - 6;
        if (signOnScreen) carSignRect = rect;
      }
    }
    carSign.visible = signOnScreen;
    if (carSign.visible) {
      carSign.lookAt(camera.position.x, carSign.position.y, camera.position.z);
    }
    // Chip do carro: some dentro do carro, colado nele (<6 m a
    // placa/prompt já resolvem) e quando a placa 3D está legível
    // na tela. Mostrar/esconder é por frame (sem janela de
    // duplicidade); texto/seta seguem em throttle ~8x/s.
    const showChip = mode !== "carro" && carDist >= 6 && !signOnScreen;
    const chipDisplay = showChip ? "flex" : "none";
    if (carChip.style.display !== chipDisplay) {
      carChip.style.display = chipDisplay;
    }
    const chipNow = performance.now();
    if (chipNow - lastCarChipUpdate > 120) {
      lastCarChipUpdate = chipNow;
      if (showChip) {
        carChipText.textContent = `🚗 Seu carro · ${Math.round(carDist)} m`;
        // Direção relativa à câmera: 0 = à frente, + = à direita.
        let fx: number, fz: number;
        if (mode === "voar") {
          camera.getWorldDirection(forward);
          const len = Math.hypot(forward.x, forward.z) || 1;
          fx = forward.x / len; fz = forward.z / len;
        } else {
          fx = -Math.sin(camYaw); fz = -Math.cos(camYaw);
        }
        const tx = (car.group.position.x - player.position.x) / (carDist || 1);
        const tz = (car.group.position.z - player.position.z) / (carDist || 1);
        const rel = Math.atan2(tx * -fz + tz * fx, tx * fx + tz * fz);
        carChipArrow.style.transform = `rotate(${rel}rad)`;
      }
    }

    // Caixa de sombra acompanha quem projeta (avatar/carro no
    // chão; centro do enquadramento na vista aérea), encaixada
    // numa grade de 16 m para a sombra não tremer enquanto anda.
    // Antes era sempre controls.target: no ombro/1ª pessoa e em
    // voo o avatar podia sair da caixa de ±55 m do celular e
    // ficar sem sombra (Encruzilhada). O blob de contato volta a
    // aparecer com o assentamento corrigido em surfaceY.
    const shadowFocus = mode === "voar" ? controls.target
      : mode === "carro" ? car.group.position : player.position;
    const snap = (v: number) => Math.round(v / 16) * 16;
    sun.target.position.set(
      snap(shadowFocus.x), shadowFocus.y, snap(shadowFocus.z),
    );
    sun.position.copy(sun.target.position)
      .addScaledVector(SUN_DIRECTION, 900);
    // GLB que substitui o procedural depois do boot pode nascer
    // sem castShadow em parte das malhas: reaplica a cada ~90
    // frames (barato, só avatar+carro) sem tocar em transparente
    // nem no blob de contato — esse ganha renderOrder p/ não
    // sumir sob faixa de pedestre desenhada acima da pista.
    if (++shadowFixFrame >= 90) {
      shadowFixFrame = 0;
      for (const root of [player, car.group]) {
        root.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          if (obj.name === "contact-shadow") {
            obj.castShadow = false;
            obj.renderOrder = Math.max(obj.renderOrder, 4);
            return;
          }
          const material = obj.material as THREE.Material;
          if (!material.transparent) obj.castShadow = true;
        });
      }
    }

    if (showLabels) {
      // Refino 8: rótulo nunca sob o HUD nem cortado. Antes só
      // havia dois retângulos fixos chutados no topo — Peixinhos,
      // Quatro Cantos e Torreão caíam sob busca/Vista aérea/
      // toolbar no A56. Agora: prioridade (ícone > categoria >
      // bairro; perto ganha no nível), colisão contra os
      // retângulos reais do HUD e entre rótulos, tentativa de
      // deslocar a pílula para fora do retângulo (abaixo/acima/
      // lados, até ~150 px da âncora) e, sem espaço, o de menor
      // prioridade some inteiro. Sem ellipsis: pílula que não
      // cabe na largura da tela não é desenhada.
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      // Placa 3D "Seu carro" também bloqueia (sem mutar o cache
      // de retângulos do HUD).
      const hudBlockers = refreshHudRects(performance.now());
      const blockers = carSignRect
        ? [...hudBlockers, carSignRect] : hudBlockers;
      const placed: ScreenRect[] = [];
      const shownClusters = new Set<number>();
      camera.getWorldDirection(forward);
      // Refino 10: faixa de zoom da vista aérea decide nível
      // máximo e teto de pílulas. No celular o teto é menor —
      // a tela dos screenshots não comporta 24 nomes legíveis.
      const aerialDist = mode === "voar"
        ? camera.position.distanceTo(controls.target) : 0;
      const narrow = vw < 560;
      const labelCap = mode !== "voar" ? 999
        : aerialDist > 3800 ? (narrow ? 7 : 9)
        : aerialDist > 2400 ? (narrow ? 10 : 14)
        : aerialDist > 1400 ? (narrow ? 15 : 20)
        : aerialDist > 800 ? (narrow ? 22 : 28)
        : (narrow ? 30 : 40);
      const labelMaxTier = mode !== "voar" ? 2
        : aerialDist > 3000 ? 0
        : aerialDist > 1500 ? 1 : 2;
      const candidates = labelItems.map((item) => {
        labelWorld.set(item.place.x, item.labelY, item.place.z);
        const dist = camera.position.distanceTo(labelWorld);
        const fadeFar = 950;
        const fadeNear = 260;
        // Na vista aerea a distancia camera-rotulo apagava bairro
        // legitimo; a colisao ja faz a declutter. No chao, fade.
        const opacity = mode === "voar" ? 0.96 : THREE.MathUtils.clamp(
          (fadeFar - dist) / (fadeFar - fadeNear), 0, 1,
        );
        labelVector.copy(labelWorld).project(camera);
        // Atrás da câmera a projeção espelha: descarta pelo
        // produto escalar com a direção do olhar.
        const inFront = labelWorld.sub(camera.position)
          .dot(forward) > 0;
        return {
          item, dist, opacity, inFront,
          // Perto do centro do enquadramento ganha do rótulo da
          // borda no mesmo nível (vista aérea); no chão, câmera.
          centerDist: mode === "voar"
            ? Math.hypot(item.place.x - controls.target.x,
                item.place.z - controls.target.z)
            : dist,
          sx: (labelVector.x * 0.5 + 0.5) * vw,
          sy: (-labelVector.y * 0.5 + 0.5) * vh,
          behind: labelVector.z >= 1,
        };
      }).sort((a, b) =>
        a.item.tier - b.item.tier ||
        b.item.priority - a.item.priority ||
        b.item.specificity - a.item.specificity ||
        a.centerDist - b.centerDist);
      const overlaps = (a: ScreenRect, b: ScreenRect): boolean =>
        a.left < b.right && a.right > b.left &&
        a.top < b.bottom && a.bottom > b.top;
      for (const cand of candidates) {
        const { el } = cand.item;
        let visible = cand.opacity > 0.02 && cand.inFront &&
          !cand.behind && cand.item.tier <= labelMaxTier &&
          placed.length < labelCap &&
          cand.sx > -40 && cand.sx < vw + 40 &&
          cand.sy > -40 && cand.sy < vh + 40 &&
          // Cluster semântico (Milagres×Praia dos Milagres): só o
          // primeiro que de fato coube aparece neste frame.
          !(cand.item.cluster >= 0 &&
            shownClusters.has(cand.item.cluster));
        if (visible) {
          if (!cand.item.w ||
              el.dataset.vw !== `${vw}x${vh}`) {
            el.style.visibility = "hidden";
            el.style.display = "block";
            cand.item.w = el.offsetWidth || 90;
            cand.item.h = el.offsetHeight || 22;
            el.dataset.vw = `${vw}x${vh}`;
            el.style.visibility = "";
          }
          const w = cand.item.w;
          // Altura efetiva inclui o ponto laranja sob a pílula
          // (a pé): ele entra na colisão e nunca pousa sobre o
          // texto de outro rótulo. Na vista aérea o ponto some
          // (CSS) — pílula deslocada não aponta lugar nenhum.
          const hgt = cand.item.h + (mode === "voar" ? 0 : 13);
          if (w > vw - 12) {
            visible = false; // não cabe inteiro: some, sem corte
          } else {
            // Pílula: centro x na âncora, topo 1,3*h acima dela
            // (transform translate(-50%,-130%) do CSS).
            const baseLeft = cand.sx - w / 2;
            const baseTop = cand.sy - hgt * 1.3;
            // Só retângulos ao alcance do deslocamento máximo
            // importam: corta o custo por frame no A56.
            const reach: ScreenRect = {
              left: baseLeft - 170, top: baseTop - 170,
              right: baseLeft + w + 170, bottom: baseTop + hgt + 170,
            };
            const nearBlockers = blockers.filter((b) => overlaps(reach, b));
            const nearPlaced = placed.filter((p) => overlaps(reach, p));
            const tries: [number, number][] = [[0, 0]];
            // Deslocamentos derivados de HUD E de rótulo já posto
            // (Prefeitura×Mercado, Guadalupe×7º/RO): encostar
            // logo abaixo/acima/ao lado de quem ocupa, não só
            // degraus fixos a partir da própria âncora.
            for (const rect of [...nearBlockers, ...nearPlaced]) {
              tries.push(
                [0, rect.bottom + 6 - baseTop],
                [0, rect.top - hgt - 6 - baseTop],
                [rect.right + 6 - baseLeft, 0],
                [rect.left - w - 6 - baseLeft, 0],
                [rect.right + 6 - baseLeft, rect.bottom + 6 - baseTop],
                [rect.left - w - 6 - baseLeft, rect.bottom + 6 - baseTop],
              );
            }
            for (const dy of [hgt + 10, -(hgt + 10),
              2 * (hgt + 10), -2 * (hgt + 10),
              3 * (hgt + 10), -3 * (hgt + 10)]) {
              tries.push([0, dy], [w * 0.55, dy], [-w * 0.55, dy],
                [w * 1.1, dy], [-w * 1.1, dy]);
            }
            tries.sort((a, b) =>
              Math.hypot(a[0], a[1]) - Math.hypot(b[0], b[1]));
            let chosen: ScreenRect | null = null;
            for (const [dx, dy] of tries) {
              if (Math.hypot(dx, dy) > 160) continue;
              // Margem de respiro de 10 px (Varadouro encostado/
              // cortado na borda) e teto de deslocamento medido
              // DEPOIS do clamp: antes o clamp de margem podia
              // arrastar a pílula para longe da âncora por cima
              // de outro rótulo sem contar no limite.
              const rect: ScreenRect = {
                left: THREE.MathUtils.clamp(baseLeft + dx, 10, vw - w - 10),
                top: THREE.MathUtils.clamp(baseTop + dy, 10, vh - hgt - 10),
                right: 0, bottom: 0,
              };
              if (Math.hypot(rect.left - baseLeft,
                  rect.top - baseTop) > 160) {
                continue;
              }
              rect.right = rect.left + w;
              rect.bottom = rect.top + hgt;
              // Respiro de 4 px entre pílulas: encostadas leem
              // como uma só mesmo sem sobreposição geométrica.
              const padded: ScreenRect = {
                left: rect.left - 4, top: rect.top - 4,
                right: rect.right + 4, bottom: rect.bottom + 4,
              };
              if (nearBlockers.some((b) => overlaps(rect, b)) ||
                  nearPlaced.some((p) => overlaps(padded, p))) {
                continue;
              }
              chosen = rect;
              break;
            }
            if (chosen) {
              placed.push(chosen);
              if (cand.item.cluster >= 0) {
                shownClusters.add(cand.item.cluster);
              }
              el.style.opacity = cand.opacity.toFixed(2);
              // Âncora do transform: centro x, y = topo + 1,3*h.
              el.style.transform =
                `translate(${chosen.left + w / 2}px, ` +
                `${chosen.top + cand.item.h * 1.3}px) ` +
                "translate(-50%, -130%)";
            } else {
              visible = false;
            }
          }
        }
        el.style.display = visible ? "block" : "none";
      }
    }

    if (attendant) attendant.updateIdle(dt);
    // Refino 8: na vista aérea inteira os pinos (escala até 9x,
    // raio de 2,4 km) viravam espinhos coloridos no horizonte;
    // somem afastado e voltam ao aproximar do bairro.
    pins.mesh.visible = showPins && !inside &&
      (mode !== "voar" ||
        camera.position.distanceTo(controls.target) < 900);
    if (pins.mesh.visible) {
      pinsVisible = pins.update(
        mode === "carro" ? car.group.position : player.position, camera,
      );
    } else {
      pinsVisible = 0;
    }

    updateStreet(performance.now());
    // Névoa acompanha a altitude: no chão é o haze litoral; na
    // vista aérea ela recua para o mapa inteiro não sumir.
    const fog = scene.fog as THREE.Fog;
    if (mode === "voar") {
      const aerialDist = camera.position.distanceTo(controls.target);
      fog.near = Math.max(520, aerialDist * 1.1);
      fog.far = Math.max(3400, aerialDist * 3.2);
    } else {
      fog.near = 520;
      fog.far = 3400;
    }
    // Tiles/LOD: foco é o avatar/carro no chão e o centro do
    // enquadramento na vista aérea.
    const tileFocus = mode === "voar"
      ? controls.target
      : mode === "carro" ? car.group.position : player.position;
    const aerialDistNow = mode === "voar"
      ? camera.position.distanceTo(controls.target)
      : 0;
    tileWorld.update(tileFocus, aerialDistNow);
    // Streaming de edificações: poucos ms por frame, priorizado
    // pelo foco — o resto do mapa entra sem travar o jogo.
    buildingStream.update(tileFocus, aerialDistNow, coarsePointer ? 5 : 8);
    if (performance.now() - lastStreamingUiAt > 600) {
      lastStreamingUiAt = performance.now();
      const streamStats = buildingStream.stats();
      // 18.621 = total dos derivados Refino 1 nos arquivos atuais;
      // só alimenta o % do indicador enquanto eles baixam.
      const totalBuildings = derivedLoaded
        ? streamStats.buildings
        : streamStats.buildings + 18621;
      const pct = totalBuildings
        ? Math.floor(100 * streamStats.buildingsBuilt / totalBuildings)
        : 100;
      if (!derivedLoaded || streamStats.pendingTiles > 0 ||
          streamStats.queued > 0) {
        setStreaming(
          `Carregando construções… ${pct}% ` +
          `(${streamStats.buildingsBuilt.toLocaleString("pt-BR")} de ` +
          `${totalBuildings.toLocaleString("pt-BR")})`,
        );
      } else {
        setStreaming(null);
      }
    }
    // Refino 6: sinalização/tráfego/pedestres seguem o foco em
    // qualquer bairro; na vista aérea inteira somem (sub-pixel).
    const groundFocus = mode === "carro" ? car.group.position : player.position;
    const lifeVisible = mode !== "voar" ||
      camera.position.distanceTo(controls.target) < 950;
    life.group.visible = lifeVisible;
    signage.group.visible = lifeVisible;
    if (lifeVisible) {
      const focus = mode === "voar" ? controls.target : groundFocus;
      signage.update(dt, focus.x, focus.z, elapsed);
      const obstacles = mode === "carro"
        ? [{ x: car.group.position.x, z: car.group.position.z, radius: 1.05 }]
        : [
            { x: player.position.x, z: player.position.z, radius: 0.45 },
            { x: car.group.position.x, z: car.group.position.z, radius: 1.05 },
          ];
      life.update(
        dt, focus.x, focus.z, obstacles, daylight.hour, elapsed,
      );
    }
    ambience.update(dt, {
      mode,
      playerSpeed: Math.hypot(playerVel.x, playerVel.z),
      grounded,
      carSpeed,
      // Orla fica a leste da origem; eixo oeste não ouve mar.
      seaProximity: THREE.MathUtils.clamp(
        (groundFocus.x + 250) / 850, 0, 1,
      ),
      streetActivity: THREE.MathUtils.clamp(
        life.active.movingCars / 34, 0, 1,
      ),
      hour: daylight.hour,
    });
    // Ceu acompanha a camera: esfera fixa na origem virava uma
    // bola/domo visivel na vista aerea inteira (camera fora dela).
    skyMesh.position.copy(camera.position);
    if (oceanUniforms) {
      oceanUniforms.uTime.value += dt;
      // Neblina do mar acompanha a da cena (aerea recua, chao fecha).
      if (oceanUniforms.uFogNear) oceanUniforms.uFogNear.value = fog.near;
      if (oceanUniforms.uFogFar) oceanUniforms.uFogFar.value = fog.far;
    }
    // Ciclo de luz: automatico acompanha o relogio real a cada
    // 20 s; manual fica fixo ate o dono trocar no painel.
    daylightTimer += dt;
    if (daylightMode === "auto" && daylightTimer > 20) {
      daylightTimer = 0;
      refreshDaylight();
    }
    // Farol do jogador segue o carro; aceso de verdade so no modo
    // carro e conforme o crepusculo/noite, sem estourar a cena.
    {
      const yaw = car.group.rotation.y;
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      const on = mode === "carro" ? daylight.artificial : 0;
      playerHeadlight.intensity = on * 260;
      playerHeadlight.position.set(
        car.group.position.x + fx * 1.9,
        car.group.position.y + 0.72,
        car.group.position.z + fz * 1.9,
      );
      playerHeadlight.target.position.set(
        car.group.position.x + fx * 24,
        car.group.position.y + 0.15,
        car.group.position.z + fz * 24,
      );
      playerBeam.visible = on > 0.03;
      playerBeamMaterial.opacity = on * 0.10;
      playerBeam.position.copy(playerHeadlight.position);
      playerBeam.rotation.set(0, yaw, 0);
      playerBeam.scale.set(1, 0.42, 1);
    }
    // Qualidade adaptativa por FPS medido em runtime (EMA): desce
    // rapido se cair, sobe devagar so com folga sustentada e nunca
    // acima do teto do aparelho. Manual nao e sobrescrito.
    fpsEma = fpsEma * 0.95 + (1 / Math.max(dt, 0.001)) * 0.05;
    if (qualityMode === "auto" && !shotMode) {
      qualityTimer += dt;
      if (fpsEma < 27 && qualityStep < 3 && qualityTimer > 2.5) {
        applyQuality(qualityStep + (fpsEma < 15 ? 2 : 1));
        qualityTimer = 0;
        qualityGoodTimer = 0;
      } else if (fpsEma > 52 && qualityStep > (coarsePointer || lowEnd ? 1 : 0)) {
        qualityGoodTimer += dt;
        if (qualityGoodTimer > 12) {
          applyQuality(qualityStep - 1);
          qualityGoodTimer = 0;
          qualityTimer = 0;
        }
      } else {
        qualityGoodTimer = 0;
      }
    }
    renderer.render(scene, camera);
    if (tilesDebugEl) {
      tilesDebugEl.textContent =
        `tiles ${tileWorld.visibleTiles}/${buildingStream.stats().tiles}` +
        ` · objetos ${tileWorld.visibleObjects}/${tileWorld.totalObjects}` +
        `\ndraws ${renderer.info.render.calls}` +
        ` · tri ${(renderer.info.render.triangles / 1000).toFixed(0)}k` +
        ` · fps~${fpsEma.toFixed(0)} · qualidade ${qualityStep}` +
        `\nmodo ${mode}` +
        (mode === "voar"
          ? ` · dist ${camera.position.distanceTo(controls.target).toFixed(0)}m`
          : "");
    }
    (window as unknown as { __olindaStats?: object }).__olindaStats = {
      triangles: renderer.info.render.triangles,
      calls: renderer.info.render.calls,
      mode,
      enterables: enterables.length,
      pois: world.pois.length,
      pinsVisible,
      inside: inside?.place.name ?? null,
      player: [player.position.x, player.position.y, player.position.z],
      car: [car.group.position.x, car.group.position.y, car.group.position.z],
      carSpeedKmh: Math.round(Math.abs(carSpeed * 3.6)),
      carCam,
      footCam,
      grounded,
      playerSpeed: Math.round(Math.hypot(playerVel.x, playerVel.z) * 100) / 100,
      tiles: {
        total: buildingStream.stats().tiles,
        visible: tileWorld.visibleTiles,
        objects: tileWorld.totalObjects,
        visibleObjects: tileWorld.visibleObjects,
      },
      aerial: mode === "voar"
        ? {
            target: [controls.target.x, controls.target.y, controls.target.z],
            dist: Math.round(camera.position.distanceTo(controls.target)),
          }
        : null,
      qualityStep,
      qualityMode,
      daylight: {
        mode: daylightMode, hour: Math.round(daylight.hour * 100) / 100,
        label: daylight.label,
        sunElevationDeg: Math.round(daylight.sunElevationDeg * 10) / 10,
        night: Math.round(daylight.night * 100) / 100,
        artificial: Math.round(daylight.artificial * 100) / 100,
      },
      bootWarnings: [...bootWarnings],
      signage: { ...signage.counts, active: { ...signage.active } },
      life: { ...life.counts, active: { ...life.active } },
      ambience: { enabled: ambience.enabled, nodes: ambience.nodeCount },
      reseatedBases: reseatedCount,
      pixelRatio: renderer.getPixelRatio(),
      heapMB: (() => {
        const memory = (performance as {
          memory?: { usedJSHeapSize: number };
        }).memory;
        return memory
          ? Math.round(memory.usedJSHeapSize / 1048576)
          : null;
      })(),
      stream: { ...buildingStream.stats(), derivedLoaded },
      bootLog,
    };
  };
  animate();
}

/**
 * Transformação mundo→minimapa com escala uniforme (mesmos px/m em
 * x e z) e letterbox: o terreno é retangular e o canvas quadrado,
 * então esticar cada eixo distorcia a cidade. Desenho e clique usam
 * esta mesma transformação (clique é o inverso exato).
 */
function minimapTransform(
  world: World, canvasEl: HTMLCanvasElement,
): { scale: number; offsetX: number; offsetY: number } {
  const t = world.terrain!;
  const scale = Math.min(
    canvasEl.width / (t.maxX - t.minX),
    canvasEl.height / (t.maxZ - t.minZ),
  );
  return {
    scale,
    offsetX: (canvasEl.width - (t.maxX - t.minX) * scale) / 2,
    offsetY: (canvasEl.height - (t.maxZ - t.minZ) * scale) / 2,
  };
}

function drawMinimap(
  world: World, player: THREE.Group, carGroup?: THREE.Group,
  showPins = true, aerialTarget?: THREE.Vector3,
): void {
  const canvasEl = document.querySelector<HTMLCanvasElement>("#minimap");
  if (!canvasEl) return;
  const ctx = canvasEl.getContext("2d")!;
  const t = world.terrain!;
  const { scale, offsetX, offsetY } = minimapTransform(world, canvasEl);
  const sx = (x: number) => offsetX + (x - t.minX) * scale;
  const sz = (z: number) => offsetY + (z - t.minZ) * scale;
  // Fundo do letterbox + retângulo do terreno.
  ctx.fillStyle = "#c8d8c2";
  ctx.fillRect(0, 0, canvasEl.width, canvasEl.height);
  ctx.fillStyle = "#dcead7";
  ctx.fillRect(
    offsetX, offsetY, (t.maxX - t.minX) * scale, (t.maxZ - t.minZ) * scale,
  );
  // Mar desenhado da própria grade de elevação (altitude <= 0,5 m).
  // Cada ponto da grade cai em minX+col*dx (dx = largura/(grid-1)):
  // usar canvas/grid deslocava o mar para oeste conforme a coluna.
  ctx.fillStyle = "#9fd0e8";
  const gridX = t.gridX ?? t.grid;
  const gridY = t.gridY ?? t.grid;
  const dxWorld = (t.maxX - t.minX) / (gridX - 1);
  const dzWorld = (t.maxZ - t.minZ) / (gridY - 1);
  const cellW = dxWorld * scale;
  const cellH = dzWorld * scale;
  ctx.save();
  ctx.beginPath();
  ctx.rect(
    offsetX, offsetY, (t.maxX - t.minX) * scale, (t.maxZ - t.minZ) * scale,
  );
  ctx.clip();
  for (let row = 0; row < gridY; row++) {
    for (let col = 0; col < gridX; col++) {
      if (t.heights[row * gridX + col] <= 0.5) {
        ctx.fillRect(
          sx(t.minX + col * dxWorld) - cellW / 2,
          sz(t.minZ + row * dzWorld) - cellH / 2,
          cellW + 1, cellH + 1,
        );
      }
    }
  }
  ctx.restore();
  ctx.strokeStyle = "rgba(90,90,90,.55)";
  ctx.lineWidth = 1;
  for (const road of world.roads) {
    ctx.beginPath();
    road.points.forEach((p, i) => {
      if (i === 0) ctx.moveTo(sx(p[0]), sz(p[2]));
      else ctx.lineTo(sx(p[0]), sz(p[2]));
    });
    ctx.stroke();
  }
  if (showPins) {
    for (const poi of world.pois) {
      ctx.fillStyle = `#${(GROUP_COLORS[poi.group ?? "servicos"] ?? 0x5b6a80).toString(16).padStart(6, "0")}`;
      ctx.beginPath();
      ctx.arc(sx(poi.x), sz(poi.z), 2.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (carGroup) {
    // Carro bem visível: quadrado vermelho grande com borda
    // branca grossa + halo (antes era um quadradinho azul que
    // sumia entre os pinos, sobretudo no mobile).
    const cx = sx(carGroup.position.x), cz = sz(carGroup.position.z);
    ctx.beginPath();
    ctx.arc(cx, cz, 10, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(217,43,32,.28)";
    ctx.fill();
    ctx.fillStyle = "#d92b20";
    ctx.beginPath();
    ctx.roundRect(cx - 7, cz - 7, 14, 14, 3.5);
    ctx.fill();
    ctx.strokeStyle = "white";
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.fillStyle = "white";
    ctx.beginPath();
    ctx.arc(cx, cz, 2.4, 0, Math.PI * 2);
    ctx.fill();
  }
  if (aerialTarget) {
    // Alvo da vista aérea: retículo azul no minimapa.
    const ax = sx(aerialTarget.x), az = sz(aerialTarget.z);
    ctx.strokeStyle = "#1c6dd9";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(ax, az, 8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(ax - 12, az); ctx.lineTo(ax + 12, az);
    ctx.moveTo(ax, az - 12); ctx.lineTo(ax, az + 12);
    ctx.stroke();
  }
  ctx.fillStyle = "#e4572e";
  ctx.beginPath();
  ctx.arc(sx(player.position.x), sz(player.position.z), 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "white";
  ctx.lineWidth = 2;
  ctx.stroke();
  // Legenda mínima do minimapa (carro x você).
  const legendY = canvasEl.height - 21;
  ctx.fillStyle = "rgba(255,255,255,.88)";
  ctx.beginPath();
  ctx.roundRect(6, legendY - 4, carGroup ? 118 : 62, 19, 9);
  ctx.fill();
  ctx.font = "700 10px system-ui, sans-serif";
  ctx.textBaseline = "middle";
  let legendX = 13;
  if (carGroup) {
    ctx.fillStyle = "#d92b20";
    ctx.beginPath();
    ctx.roundRect(legendX, legendY, 11, 11, 2.5);
    ctx.fill();
    ctx.strokeStyle = "white";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = "#33465f";
    ctx.fillText("carro", legendX + 15, legendY + 6);
    legendX += 58;
  }
  ctx.fillStyle = "#e4572e";
  ctx.beginPath();
  ctx.arc(legendX + 5, legendY + 5.5, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "white";
  ctx.stroke();
  ctx.fillStyle = "#33465f";
  ctx.fillText("você", legendX + 14, legendY + 6);
}

window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

main().catch((error) => {
  console.error(error);
  loadingEl.classList.remove("done");
  loadingEl.textContent = "";
  const message = document.createElement("div");
  message.textContent =
    "Não consegui carregar os dados do mundo. " +
    `Detalhe: ${error instanceof Error ? error.message : String(error)}`;
  const retry = document.createElement("button");
  retry.type = "button";
  retry.textContent = "Tentar de novo";
  retry.addEventListener("click", () => window.location.reload());
  loadingEl.append(message, retry);
});
