import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import "./style.css";
import { drawnBuildingHeight, type Building, type Road } from "./buildings";
import { BuildingStream } from "./building-stream";
import {
  buildStreets, buildVegetation, buildStreetLights, buildStreetFurniture,
  avenueLaneModel, avenuePairAt, createSky, streetTreeSpotsNear,
  roadGradePoints, ROAD_CROSSFALL, WALK_CROSSFALL,
} from "./streets";
import {
  CollisionWorld, buildEnterables, buildDoorMarkers, buildInterior,
  buildPins, createAvatar, createCar, createSign, disposeGroup,
  pointInPolygon, GROUP_COLORS, GROUP_LABELS,
  findSafeCarSpawn, findCarExitPoint, showInteractGuide,
  createCarDynamicsState, stepCarDynamics, slideVelocity,
  smoothCameraDistance, weightTransfer, carSettle55,
  interiorExit55, interiorCamera55,
  type Avatar, type Enterable,
} from "./gameplay";
import { TileWorld } from "./tiles";
import {
  SURFACES, createCharacterState, stepCharacter, impactDamage,
  AVATAR_HEIGHT, AVATAR_STEP_MAX, CAR_HEIGHT, CAR_STEP_MAX,
  CAR_MASS_KG, type SurfaceKind, type StaticCollider,
} from "./physics";
import { createLandmarkPlanner } from "./landmarks";
import { buildShore16 } from "./shore";
import {
  presenceMessage, shoulderCameraFrame, type Presence,
} from "./urban-core";
import {
  PRESENCE_STAGES21, counterMessage21, initialPresence21,
  panelLayout21, presenceKindForGroup21, presencePreview21,
  transitionPresence21, type Presence21,
} from "./presence21";
import { derivePbr, PBR_PRESETS } from "./materials";
import {
  APRON_RING_DISTANCES, ARRIVAL_BANDS, REFINO17_CAPS,
  apronDescent, hudTopLayout, labelOcclusion, labelOpacity,
  normalizeSearchText, rankSearchCandidates,
} from "./refino17";
import { PerfMeter, formatPerfLine, heapMbNow } from "./perf-meter";
import { CAR_SIGN45, INTERIOR45, PERF_PILL45, REFINO45_NOTE,
  aerialBudget45 } from "./refino45";
import { buildLandmarks46, interactLabel46, landingVerdict46,
  perfBudget46, searchAlias46, NORTH_GAP46 } from "./refino46";
import { landingVerdict47, contextLabel47, interactLabel47,
  perfBudget47, acceptCarPose47, SHORE47, P2_47, NORTH_GAP47 } from "./refino47";
import { doorLanding48, dedupeSearch48, routeEtaMin48,
  perfBudget48, carPose48, SHORE48, INTERIOR48 } from "./refino48";
import { perfBudget51, DISC51 } from "./refino51";
import { interiorFrameScore50, INTERIOR50, carTeleport50,
  shoreLanding50, cameraEscape50, perfBudget50, HUD50 }
  from "./refino50";
import { interiorCamScore49, INTERIOR49, carSubsteps49,
  carImpact49, shoreLanding49, perfBudget49, HUD49, MAP49 }
  from "./refino49";
import {
  SceneBudgetGovernor, hudLayout20, sceneBudget, streamTaskScore,
  type SceneBudget, type SceneKind,
} from "./scene-budget";
import { buildHistoric19 } from "./historic";
import {
  classifyHistoricPlace, findHistoricNodes, historicContext,
  historicSpawnYaw,
} from "./historic-core";
import {
  advanceGait22, contactShadow22, doorFeasibility22, gaitParams22,
  handPose22, initialDoor22, trafficParams22,
} from "./refino22";
import {
  defaultAccessibility23, deriveAccessibility23, hudLayout23,
  matchNeighborhoods23,
} from "./refino23";
import { evaluateScene24 } from "./refino24";
import { advanceWeather25, initialWeather25, setWeather25, weatherEffects25, wetFriction25, type WeatherKind25 } from "./refino25";
import { attendantLine26, findRoute26, initialQueue26, interiorPlan26 } from "./refino26";
import { PRIVACY27, safetyChecklist27 } from "./refino27";
import {
  evaluateAllBaselines30, formatProofChecklist30,
  proofChecklist30, proofReportTemplate30,
} from "./refino30";
import {
  attendantDialogue29, buildRouteGraph29, findRoute29,
  initialQueue29, interiorKindForPlace29, interiorService29,
  queueAction29, type InteriorKind29, type Queue29,
  type RouteGraph29, type RouteMode29, type RouteResult29,
} from "./refino29";
import {
  advanceGuide31, buildRouteGuide31, guideHudLayout31,
  minimapRoutePoints31, type GuideState31, type RouteGuide31,
} from "./refino31";
import {
  interiorDetail32, queueScene32, urbanLife32,
} from "./refino32";
import {
  cacheBudget33, evaluateCriticalScenes33, orderStreamTasks33,
  planCache33,
} from "./refino33";
import {
  avatarPose34, camera34, carInterior34, impact34, npcPush34,
} from "./refino34";
import {
  facadeVariant35, repetition35, seaLight35,
  streetVariant35, vegetationVariant35,
} from "./refino35";
import {
  captionQueue36, mixSounds36, soundAccess36,
} from "./refino36";
import {
  acceptCarPose37, aerialNightLift37, startTransition37,
  streamBoost37, transitionHour37,
  type DaylightTransition37, type StreamBoostKind37,
} from "./refino37";
import {
  landingFaceYaw38, landingVerdict38, nightLegibility38,
} from "./refino38";
import {
  doorClearance39, interiorJourney39, queuePositions39,
  stoppingDistance39, sweptSteps39,
} from "./refino39";
import { historicCoverage40, historicVisit40 } from "./refino40";
import {
  GROUND_PALETTE41, SLEEVE_HEM41, openGroundDetail41,
  sleeveHemVerdict41,
} from "./refino41";
import {
  camera42, gait42, npcYield42, soundCaption42,
} from "./refino42";
import { neighborhoodCoverage43 } from "./refino43";
import {
  BATCH44, CAR44, PIN44, REFINO44_NOTE, ROUTE44, dedupeSearch44,
  interactChoice44, landingScore44, nearCameraFade44, perfPill44,
  speedKmh44, streamPlan44, unstick44, wholeMapFrame44,
} from "./refino44";
import {
  drainage28, weatherBudget28, wetSurfaceProfile28, windGust28,
  windshield28, type WeatherBudget28, type WetSurface28,
  type Windshield28,
} from "./refino28";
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
let loadingPctMax = 0;
function setLoading(pct: number, text: string): void {
  // Refino 11: downloads em paralelo reportam fora de ordem; a
  // barra nunca anda para tras nem troca o texto por fase antiga.
  if (pct < loadingPctMax - 0.01) return;
  loadingPctMax = Math.max(loadingPctMax, pct);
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
  const response = await fetch(url, {
    // Cache HTTP padrao (revalida quando o deploy troca o arquivo);
    // prioridade alta para o mapa nao competir com imagem/fonte.
    priority: "high",
  } as RequestInit);
  if (!response.ok) {
    throw new Error(`${url}: HTTP ${response.status}`);
  }
  const total = Number(response.headers.get("content-length")) || 0;
  if (!response.body) {
    setLoading(toPct, label);
    return (await response.json()) as T;
  }
  const reader = response.body.getReader();
  let received = 0;
  // Refino 11: chunks em array + decode unico no fim. Concatenar
  // string a cada chunk era O(n^2) nos JSON de varios MB e
  // travava a thread principal durante o download.
  const chunks: Uint8Array[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    chunks.push(value);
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
  const bytes = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as T;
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
let weather25 = initialWeather25("sol");
let daylight: DaylightState = daylightState(daylightMode);
const refreshDaylight = (): void => {
  daylight = daylightState(daylightMode);
  SUN_DIRECTION.copy(daylight.lightDirection);
  applyDaylight(daylight, {
    renderer, scene, sky: skyMesh, sun, hemisphere,
  });
  // Refino 38: piso noturno também na rua (não só aérea).
  hemisphere.intensity *= nightLegibility38(daylight.night).hemiScale;
  // Refino 44: lift noturno da aérea aplicado de verdade
  // (antes só existia no stats; aérea 1280x599 lia escura).
  if (document.body.classList.contains("aerial-mode")) {
    const lift = aerialNightLift37(daylight.night);
    hemisphere.intensity *= lift.hemiScale * 1.18;
    renderer.toneMappingExposure += lift.exposureAdd + daylight.night * 0.10;
  }
};
// Refino 16 (P0): troca manual de horário anima a hora exibida
// em ~2,5 s pelo caminho curto do relógio — antes o salto
// dia→noite era instantâneo (e o automático só refrescava a
// cada 20 s, degrau visível no crepúsculo).
// Refino 37: transição por relógio real. Antes avançava por dt
// de quadro clampado (0,05 s): em aparelho lento/headless a hora
// manual quase não andava e "Manhã 10:00" seguia noite (prova
// local 13/14). Agora 2,5 s de relógio, com poucos ou muitos
// quadros, e o estado final é sempre a hora escolhida.
let daylightTransition: DaylightTransition37 | null = null;
const startDaylightTransition = (targetHour: number): void => {
  daylightTransition = startTransition37(
    daylight.hour, targetHour, performance.now());
  if (!daylightTransition) refreshDaylight();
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

/**
 * Refino 17 (P1): detalhe de fragmento do chão (terreno, saia e
 * áreas) sem geometria/draw novo. A causa do "lote plano/falésia
 * verde/mar-mangue chapados" na aérea era cor só por vértice
 * (grade de ~13 m no terreno, 6 m nas áreas): dentro da célula
 * não havia nada. Aqui entram manchas correlacionadas em 3
 * escalas, variação por lote genérico (grade girada 11x16 m com
 * borda suave — textura de quadra, não inventa uso nem divisa
 * real), copa de mangue/verde por máscara de cor do próprio
 * vértice e, no modo água, estria de corrente/brilho. Tudo
 * desbota com a distância p/ não aliasar no horizonte.
 */
function groundDetail17(
  material: THREE.MeshStandardMaterial, mode: "land" | "water",
): THREE.MeshStandardMaterial {
  const withDefines = material as THREE.MeshStandardMaterial & {
    defines?: Record<string, number>;
  };
  withDefines.defines = { ...(withDefines.defines ?? {}),
    ...(mode === "water" ? { GROUND17_WATER: 1 } : {}) };
  material.customProgramCacheKey = () => `ground17-${mode}`;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>",
        "#include <common>\nvarying vec3 vWorld17;")
      .replace("#include <begin_vertex>",
        "#include <begin_vertex>\n" +
        "vWorld17 = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
        varying vec3 vWorld17;
        float hash17(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }
        float noise17(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash17(i), hash17(i + vec2(1, 0)), u.x),
                     mix(hash17(i + vec2(0, 1)),
                         hash17(i + vec2(1, 1)), u.x), u.y);
        }
        float fbm17(vec2 p) {
          return noise17(p) * 0.52 + noise17(p * 2.13 + 7.3) * 0.28 +
            noise17(p * 4.7 + 13.1) * 0.20;
        }`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        {
          float camD17 = distance(cameraPosition, vWorld17);
          float nearFade17 = 1.0 - smoothstep(500.0, 2200.0, camD17);
          float patch17 = fbm17(vWorld17.xz * 0.011);
          float mid17 = fbm17(vWorld17.xz * 0.045 + 17.0);
          float fine17 = noise17(vWorld17.xz * 0.32);
          diffuseColor.rgb *= 0.86 + patch17 * 0.18 + mid17 * 0.12 +
            (fine17 - 0.5) * 0.10 * nearFade17;
        #ifdef GROUND17_WATER
          // Rio/estuário/piscina: corrente anisotrópica + brilho
          // rendado; some o plano azul/verde único da aérea.
          float flow17 = fbm17(vec2(vWorld17.x * 0.012,
            vWorld17.z * 0.05) + vec2(0.0, patch17 * 2.0));
          float lace17 = smoothstep(0.62, 0.92,
            noise17(vWorld17.xz * 0.16 + flow17 * 3.0));
          diffuseColor.rgb = mix(diffuseColor.rgb,
            diffuseColor.rgb * vec3(0.62, 0.85, 0.82) + vec3(0.0, 0.03, 0.03),
            flow17 * 0.55);
          diffuseColor.rgb += vec3(0.05, 0.07, 0.07) * lace17 *
            (0.35 + 0.65 * nearFade17);
        #else
          // Lote genérico: célula girada com tom próprio e borda
          // suave (muro/divisa lidos de cima sem inventar lote
          // real); força contida e menor no verde fechado.
          vec2 lotP17 = mat2(0.86, -0.51, 0.51, 0.86) * vWorld17.xz;
          vec2 lotUv17 = vec2(lotP17.x / 11.0, lotP17.y / 16.0);
          vec2 lotCell17 = floor(lotUv17);
          vec2 lotFrac17 = fract(lotUv17);
          float lotHash17 = hash17(lotCell17);
          float lotEdge17 = smoothstep(0.0, 0.06, lotFrac17.x) *
            smoothstep(1.0, 0.94, lotFrac17.x) *
            smoothstep(0.0, 0.045, lotFrac17.y) *
            smoothstep(1.0, 0.955, lotFrac17.y);
          float green17 = smoothstep(0.02, 0.10,
            diffuseColor.g - diffuseColor.r);
          // Refino 41: chão aberto gasto — terra/cimento manchado
          // no não-verde e verde dessaturado/escuro, sem o bege/
          // verde chapado das capturas do Arruda/Mercado.
          float dirt41 = smoothstep(0.35, 0.75, mid17);
          diffuseColor.rgb = mix(diffuseColor.rgb,
            diffuseColor.rgb * vec3(0.72, 0.66, 0.55),
            (1.0 - green17) * dirt41 * 0.55);
          diffuseColor.rgb = mix(diffuseColor.rgb,
            diffuseColor.rgb * vec3(0.78, 0.88, 0.70),
            green17 * 0.45);
          diffuseColor.rgb *= 0.92;
          diffuseColor.rgb *= 1.0 +
            (lotHash17 - 0.5) * 0.16 * (1.0 - green17 * 0.55) *
            (0.45 + 0.55 * nearFade17);
          diffuseColor.rgb *= mix(0.82, 1.0, lotEdge17) *
            (1.0 - green17 * 0.4) + green17 * 0.4;
          // Copa (mangue/mata/grama): speckle de copa clara/
          // escura e canal de lama onde o ruído cruza o meio —
          // dentro da área real, sem expandir geografia.
          float canopy17 = noise17(vWorld17.xz * 0.55);
          float canopy2 = fbm17(vWorld17.xz * 0.07 + 41.0);
          diffuseColor.rgb = mix(diffuseColor.rgb,
            diffuseColor.rgb * vec3(0.55, 0.72, 0.55),
            green17 * smoothstep(0.45, 0.85, canopy2) * 0.55);
          diffuseColor.rgb = mix(diffuseColor.rgb,
            diffuseColor.rgb * vec3(1.12, 1.18, 0.92),
            green17 * smoothstep(0.6, 0.95, canopy17) * 0.35 *
            (0.4 + 0.6 * nearFade17));
          float channel17 = smoothstep(0.90, 0.985,
            1.0 - abs(fbm17(vec2(vWorld17.x * 0.006,
              vWorld17.z * 0.013) + 23.0) - 0.5) * 2.0);
          diffuseColor.rgb = mix(diffuseColor.rgb,
            vec3(0.10, 0.16, 0.13), green17 * channel17 * 0.5);
        #endif
        }`);
  };
  return material;
}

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
  const grass = new THREE.Color(GROUND_PALETTE41.grass);
  // Refino 4: chao urbano quente/cinzento dos dois lados da costura
  // (antes o oeste lia verde-azulado e a faixa vertical da camada
  // antiga aparecia na vista aerea).
  const urban = new THREE.Color(GROUND_PALETTE41.urban);
  const lot = new THREE.Color(GROUND_PALETTE41.lot); // quintal/terreno baldio
  const block = new THREE.Color(GROUND_PALETTE41.block); // quadra edificada gasta
  const mangrove = new THREE.Color(0x5d7d5c); // mangue/estuario
  // Refino 8: mangue com copa escura/clara, lama de maré e canal
  // molhado — antes era um verde único chapado/quadriculado.
  const mangroveDark = new THREE.Color(0x3e6046);
  const mangroveLight = new THREE.Color(0x7a945f);
  const mudflat = new THREE.Color(0x6f6248); // lama exposta
  const channel = new THREE.Color(0x2c4a42); // canal/água escura
  const dryGrass = new THREE.Color(GROUND_PALETTE41.dryGrass);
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
    const gradX = (t.heights[gz * gridX + gx + 1] -
      t.heights[gz * gridX + gx - 1]) / (2 * cellX);
    const gradZ = (t.heights[(gz + 1) * gridX + gx] -
      t.heights[(gz - 1) * gridX + gx]) / (2 * cellZ);
    const slope = Math.hypot(gradX, gradZ);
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
    // Refino 17: hillshade assado do gradiente real do MDT +
    // mancha de ~23 m. Sem isso a encosta da borda lia como
    // falésia verde lisa na aérea (a luz da cena achata a grade
    // de 13 m); o relevo medido passa a sombrear a si mesmo.
    const hillshade = THREE.MathUtils.clamp(
      1 + (gradX * -0.55 + gradZ * -0.35) * 0.55, 0.86, 1.12);
    const micro23 = fbm2(wx, wz, 23, 167);
    color.multiplyScalar(
      (0.94 + micro * 0.11 + (patch - 0.5) * 0.05 +
        (micro23 - 0.5) * 0.07) * hillshade);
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
  const material = groundDetail17(new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 1,
    map: grain.map, bumpMap: grain.bump, bumpScale: 0.18,
    normalMap: grain.normal, normalScale: new THREE.Vector2(0.35, 0.35),
    roughnessMap: grain.rough,
  }), "land");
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
    ox: number; oz: number; tx: number; tz: number;
    r: number; g: number; b: number }[] = [];
  const pushEdge = (row: number, col: number, ox: number, oz: number) => {
    const idx = row * rowVerts + col;
    const len = Math.hypot(ox, oz) || 1;
    perimeter.push({
      x: position.getX(idx), z: position.getZ(idx),
      y: position.getY(idx), ox: ox / len, oz: oz / len,
      tx: -oz / len, tz: ox / len,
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
  // Refino 11: aneis mais densos perto da borda e descida
  // exponencial. O perfil antigo (smoothstep em 1.250 m) mantinha
  // ~93% da altura a 190 m da borda norte/oeste: plato verde
  // suspenso terminando em penhasco/slab. Agora a encosta desce
  // 27% a 70 m, 58% a 190 m e 85% a 420 m — morro continuando,
  // nao maquete cortada. Sul (slab branco) preservado do Refino 10.
  // Refino 17: anéis densos perto da borda (antes 35/90/200:
  // cada faixa virava uma falésia reta entre anéis) — custo
  // declarado em docs/REFINO-17.md via apronTriangles.
  const ringDist = [...APRON_RING_DISTANCES];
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
      // Refino 17: deslocamento tangencial por anel quebra as
      // listras radiais (cada vértice da borda descia em linha
      // reta até o fim da saia = falésia verde listrada).
      const tangentShift = dist === 0 ? 0 :
        (fbm2(p.x + dist * 0.7, p.z - dist * 0.7, 260, 173) - 0.5) *
        Math.min(90, dist * 0.42);
      const x = p.x + p.ox * warpDist + p.tx * tangentShift;
      const z = p.z + p.oz * warpDist + p.tz * tangentShift;
      const t = apronDescent(dist);
      const relief = dist === 0 ? 0 :
        ((fbm2(x, z, 310, 137) - 0.5) +
          (fbm2(x, z, 97, 179) - 0.5) * 0.55) *
        Math.min(7, Math.max(0, p.y) * 0.3) * (1 - t) *
        smoothstep(20, 140, dist);
      const y = Math.min(MAP49.peakClampM, THREE.MathUtils.lerp(p.y, -0.35, t) + relief); // Refino 49: sem pico no mapa
      const seaSide = THREE.MathUtils.clamp(
        0.5 + (p.ox - p.oz) * 0.5, 0, 1);
      const southSide = THREE.MathUtils.clamp(p.oz, 0, 1);
      scratch.copy(apronLand).lerp(apronSouth, southSide)
        .lerp(apronSea, seaSide * seaSide);
      // Manchas correlacionadas (quadra/mangue/canal) sobre o
      // destino: sem elas cada vértice da borda vira uma listra
      // radial até o fim da saia.
      const patchApron = fbm2(x, z, 330, 141) * 0.65 +
        fbm2(x, z, 83, 181) * 0.35;
      scratch.lerp(apronUrban,
        smoothstep(0.55, 0.85, patchApron) * (1 - seaSide) * 0.55);
      // Encosta norte/oeste: mata escura com terra/rocha exposta
      // em manchas na descida (declive), sem o verde unico de slab.
      const descent = Math.max(0, p.y) > 4 && dist > 0
        ? t * (1 - seaSide) : 0;
      scratch.lerp(new THREE.Color(0x3f5c40), descent * 0.55);
      scratch.lerp(new THREE.Color(0x7d6c55),
        descent * smoothstep(0.58, 0.86, fbm2(x, z, 150, 151)) * 0.5);
      const channelApron = smoothstep(0.90, 0.985,
        1 - Math.abs(fbm2(x * 0.45, z, 170, 149) - 0.5) * 2);
      scratch.lerp(apronChannel, channelApron * 0.65);
      color.setRGB(p.r, p.g, p.b).lerp(scratch, smoothstep(40, 900, dist));
      const microApron = 0.90 + fbm2(x, z, 120, 139) * 0.13 +
        fbm2(x, z, 31, 191) * 0.07;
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
  const derived = derivePbr(canvas, PBR_PRESETS.terreno);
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
      // Refino 18: leque em polígono côncavo desenhava triângulo
      // fora da área (laje/polígono flutuante sobre rua/mar).
      // Triangulação real do recorte, mesmo buffer/draw.
      const contour = ordered.map(([x, z]) => new THREE.Vector2(x, z));
      for (const tri of THREE.ShapeUtils.triangulateShape(contour, [])) {
        targetIdx.push(ids[tri[0]], ids[tri[1]], ids[tri[2]]);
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
    groundDetail17(new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 1,
      map: grain.map, bumpMap: grain.bump, bumpScale: 0.15,
      normalMap: grain.normal, normalScale: new THREE.Vector2(0.3, 0.3),
      roughnessMap: grain.rough,
    }), "land"), "areas");
  // Água de área (rio/estuário/piscina): brilho de sol/céu sem
  // transparência (sem briga de ordenação com o mar). +1 draw.
  buildAreaMesh(waterPositions, waterColors, waterUvs, waterIndices,
    groundDetail17(new THREE.MeshStandardMaterial({
      // Refino 13: roughness varia pelo grain existente (0 byte
      // novo) em vez de 0,32 chapado; sem metalness em água.
      vertexColors: true, roughness: 0.38, metalness: 0,
      roughnessMap: grain.rough,
      envMapIntensity: 0.75,
      normalMap: grain.normal, normalScale: new THREE.Vector2(0.18, 0.18),
    }), "water"), "areas-water");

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
          // Refino 11: dentro do bbox a profundidade real manda
          // (transicao so nos 60 m da borda). Antes a mistura de
          // +-300 m diluia o mar na borda leste/sudeste e o disco
          // verde aparecia atraves da agua como massa no mar.
          float insideSoft = smoothstep(-60.0, 60.0,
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
          vec3 shallow = vec3(0.010, 0.150, 0.195);
          vec3 mid = vec3(0.004, 0.105, 0.205);
          vec3 deep = vec3(0.002, 0.065, 0.200);
          vec3 col = mix(shallow, mid, smoothstep(0.0, 0.45, deepMix));
          col = mix(col, deep, smoothstep(0.4, 1.0, deepMix));
          float patchNoise = fbm(vWorld.xz * 0.004); // 'patch' e palavra reservada no GLSL
          col = mix(col, vec3(0.075, 0.240, 0.205),
            (1.0 - deepMix) * smoothstep(0.55, 0.85, patchNoise) * 0.32);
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
          // Refino 17: piso de ondulação mais alto — na aérea o
          // mar virava plano chapado quando o detalhe zerava.
          float waveFade = 0.58 + 0.42 * detailFade;
          float current17 = fbm(vec2(vWorld.x * 0.0016,
            vWorld.z * 0.006) + vec2(uTime * 0.006, 0.0));
          col = mix(col, col * vec3(0.75, 1.08, 1.05) +
            vec3(0.0, 0.02, 0.02), current17 * 0.5);
          float glitter17 = smoothstep(0.78, 0.97,
            noise(vWorld.xz * 0.045 + vec2(uTime * 0.05, 0.0)));
          col += uSunColor * glitter17 * 0.05 * (1.0 - uNight);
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
            smoothstep(0.55, 0.86, foamNoise) * 0.80 + breaker * 0.26,
            0.0, 1.0);
          float foamFade = 0.72 + 0.28 * detailFade;
          vec3 foamColor = mix(vec3(0.930, 0.965, 0.945),
            vec3(0.42, 0.50, 0.58), uNight);
          col = mix(col, foamColor, foam * 0.38 * foamFade);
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
  // Refino 11: base + expansoes + relevos baixam EM PARALELO desde
  // o primeiro instante (antes era fila: base, depois camada 1,
  // depois camada 2 — cada uma esperando a anterior terminar).
  // A fusao continua na ordem antiga; so o download paraleliza.
  const expansionDownloads = [
    { data: "/data/olinda-orla-salgadinho.json",
      terrain: "/data/terrain-4-1.json" },
    { data: "/data/recife-eixo-encruzilhada-arruda.json",
      terrain: "/data/terrain-eixo.json" },
  ].map((layer, layerIndex) => {
    const fromPct = 12 + layerIndex * 3;
    const dataPromise = fetchJsonProgress<World>(
      layer.data, fromPct, fromPct + 2,
      layerIndex === 0
        ? "Baixando a orla e Salgadinho…"
        : "Baixando Encruzilhada, Campo Grande, Arruda e Aflitos…",
    );
    const terrainPromise = fetchJsonProgress<World["terrain"]>(
      layer.terrain, fromPct, fromPct + 2,
      "Baixando o relevo PE3D…",
    ).catch((error: unknown) => {
      bootWarnings.push(
        `Relevo ${layer.terrain} indisponivel: ${String(error)}`,
      );
      return null;
    });
    // Sem handler ate a fusao: evita unhandled rejection se a
    // base falhar antes; o erro real reaparece no await da camada.
    dataPromise.catch(() => undefined);
    return { layer, dataPromise, terrainPromise };
  });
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
  for (const { layer, dataPromise, terrainPromise } of expansionDownloads) {
    try {
      const [exp, terrain] = await Promise.all([dataPromise, terrainPromise]);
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
    kind: string; // classe OSM da via (superfície física, Refino 14)
    lift: number; // prioridade de altura desenhada (ver surfaceY)
    // Refino 13: pista dupla provada (avenuePairAt no meio do
    // segmento): lado do canteiro na normal (-uz, ux) e largura
    // derivada dele. 0 = via única.
    pairSide: number; median: number;
  }
  const surfaceSegments: SurfaceSegment[] = [];
  const surfaceGrid = new Map<string, number[]>();
  const SURFACE_CELL = 24;
  for (const road of world.roads) {
    const laneModel = avenueLaneModel(road.kind);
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
      // Refino 13: em pista dupla a meia-pista desenhada é a do
      // sentido (dirCarriageway/2), não a largura nominal que
      // cobria o canteiro e a pista parceira.
      let segHalf = half;
      let pairSide = 0;
      let median = 0;
      if (laneModel) {
        const segLen = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        const pair = avenuePairAt(world.roads, road,
          (a.x + b.x) / 2, (a.z + b.z) / 2,
          (b.x - a.x) / segLen, (b.z - a.z) / segLen);
        if (pair) {
          segHalf = laneModel.dirCarriageway / 2;
          pairSide = pair.side;
          median = pair.median;
        }
      }
      surfaceSegments.push({
        ax: a.x, az: a.z, bx: b.x, bz: b.z, ay: a.y, by: b.y,
        half: segHalf, walk, kind: road.kind,
        name: road.name, pedestrian: PEDESTRIAN_KINDS.has(road.kind),
        lift, pairSide, median,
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
      const px = s.ax + dx * tt, pz = s.az + dz * tt;
      const dist = Math.hypot(x - px, z - pz);
      // Refino 13: lado do canteiro alcança até o centro dele
      // (a parceira cobre a outra metade); lado externo, calçada.
      const segLen = Math.sqrt(len2);
      const lateral = ((x - px) * (-dz / segLen) +
        (z - pz) * (dx / segLen));
      const onMedianSide = s.pairSide !== 0 &&
        Math.sign(lateral) === s.pairSide;
      const reach = s.half + (onMedianSide ? s.median / 2 : s.walk);
      if (dist > reach + 0.45) continue;
      const gradeY = s.ay + (s.by - s.ay) * tt;
      const roadY = gradeY + 0.34 + s.lift -
        ROAD_CROSSFALL * Math.min(dist, s.half);
      let surf: number;
      if (onMedianSide && dist > s.half - 0.45) {
        // Topo do canteiro em nível de calçada, rampa de meio-fio
        // de 0,9 m a partir da pista do sentido.
        const medianY = gradeY + 0.48 + s.lift +
          ROAD_CROSSFALL * s.half - WALK_CROSSFALL * dist;
        if (dist >= s.half + 0.45) surf = medianY;
        else {
          const k = (dist - (s.half - 0.45)) / 0.9;
          const smooth = k * k * (3 - 2 * k);
          surf = roadY + (medianY - roadY) * smooth;
        }
      } else if (s.walk > 0) {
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

  /**
   * Refino 14: material físico sob o ponto, espelhando o que
   * streets.ts desenha (paralelepípedo no núcleo histórico fora
   * das vias maiores, asfalto fora, calçada na faixa lateral,
   * canteiro grama/terra) e as áreas OSM (praia areia, mangue/
   * wetland lama, parque grama, água). Sem inventar dado: é a
   * mesma classificação visual, agora com atrito.
   */
  const surfaceKindAt = (x: number, z: number): SurfaceKind => {
    let bestDist = Infinity;
    let bestKind: SurfaceKind | null = null;
    const key = `${Math.floor(x / SURFACE_CELL)},${Math.floor(z / SURFACE_CELL)}`;
    for (const index of surfaceGrid.get(key) ?? []) {
      const seg = surfaceSegments[index];
      const dx = seg.bx - seg.ax, dz = seg.bz - seg.az;
      const len2 = dx * dx + dz * dz || 1;
      const tt = THREE.MathUtils.clamp(
        ((x - seg.ax) * dx + (z - seg.az) * dz) / len2, 0, 1);
      const px = seg.ax + dx * tt, pz = seg.az + dz * tt;
      const dist = Math.hypot(x - px, z - pz);
      const segLen = Math.sqrt(len2);
      const lateral = (x - px) * (-dz / segLen) + (z - pz) * (dx / segLen);
      const onMedianSide = seg.pairSide !== 0 &&
        Math.sign(lateral) === seg.pairSide;
      const reach = seg.half + (onMedianSide ? seg.median / 2 : seg.walk);
      if (dist > reach || dist >= bestDist) continue;
      bestDist = dist;
      if (onMedianSide && dist > seg.half) {
        bestKind = seg.median >= 2.4 ? "grama" : "terra";
      } else if (dist > seg.half) {
        bestKind = "calcada";
      } else if (seg.kind === "track") {
        bestKind = "terra";
      } else if (seg.kind === "steps" || seg.kind === "pedestrian" ||
                 seg.kind === "footway") {
        bestKind = "calcada";
      } else if (seg.kind === "path") {
        bestKind = "terra";
      } else {
        const historic = Math.hypot(x + 33, z - 78) < 720;
        bestKind = historic && !MAJOR_KINDS.has(seg.kind) &&
          seg.kind !== "cycleway" ? "paralelepipedo" : "asfalto";
      }
    }
    if (bestKind) return bestKind;
    for (const { area, minX, maxX, minZ, maxZ } of surfaceAreas) {
      if (x < minX || x > maxX || z < minZ || z > maxZ) continue;
      if (!pointInPolygon(x, z, area.polygon)) continue;
      switch (area.kind) {
        case "beach": return "areia";
        case "water": return "agua";
        case "wetland": case "mangrove": return "lama";
        case "park": case "garden": case "grass": case "pitch":
        case "cemetery": case "nature_reserve": case "tree_row":
          return "grama";
        case "wood": case "forest": return "terra";
        default: return "terra";
      }
    }
    // Fora de via/área: terreno PE3D cru (terra; areia na orla
    // baixa a leste, lama no estuário baixo ao sul/oeste).
    const ground = heightAt(x, z);
    if (ground < 1.2 && x > 180) return "areia";
    if (ground < 0.8) return "lama";
    return "terra";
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
  // Refino 14: colisão nasce antes dos builders para registrar
  // os colisores sólidos de cada lote (núcleo e segundo plano)
  // sem bloquear o carregamento cedo do Refino 11.
  // Refino 28: materiais molhados por superfície. Cada lote que
  // entra (rua, área, prédio em streaming, marco) registra só os
  // materiais nomeados; WeakRef não segura tile descartado. O
  // perfil original é guardado uma vez e a resposta molhada é
  // reaplicada quando o molhado muda de faixa — sem varrer a cena
  // por quadro e sem tocar material de interior.
  interface WetMaterialEntry28 {
    ref: WeakRef<THREE.MeshStandardMaterial>;
    surface: WetSurface28;
    roughness: number;
    envMapIntensity: number;
    color: THREE.Color;
  }
  const wetMaterialEntries28: WetMaterialEntry28[] = [];
  const wetMaterialSeen28 = new WeakSet<THREE.Material>();
  let wetMaterialBucket28 = -1;
  const wetSurfaceForMesh28 = (name: string): WetSurface28 | null => {
    switch (name) {
      case "asphalt": return "asfalto";
      case "cobble": return "paralelepipedo";
      case "walk": case "curb": case "path": return "calcada";
      case "apron": case "terrain": case "terrain-apron": return "terra";
      case "markings": return "pintura";
      case "walls": case "volumes": case "details": case "joinery":
        return "reboco";
      case "roofs": return "telha";
      case "glazing": return "vidro";
      default: return null;
    }
  };
  const applyWetMaterial28 = (
    entry: WetMaterialEntry28,
    wetness: number,
  ): boolean => {
    const material = entry.ref.deref();
    if (!material) return false;
    const profile = wetSurfaceProfile28(entry.surface, wetness);
    material.roughness = Math.max(
      0.04, entry.roughness * profile.roughnessScale);
    material.envMapIntensity = entry.envMapIntensity * profile.envScale;
    material.color.copy(entry.color).multiplyScalar(profile.colorScale);
    return true;
  };
  const applyWetMaterials28 = (force = false): number => {
    const bucket = Math.round(weather25.wetness * 50);
    if (!force && bucket === wetMaterialBucket28) {
      return wetMaterialEntries28.length;
    }
    wetMaterialBucket28 = bucket;
    let alive = 0;
    for (let i = wetMaterialEntries28.length - 1; i >= 0; i--) {
      if (applyWetMaterial28(wetMaterialEntries28[i], weather25.wetness)) {
        alive++;
      } else {
        wetMaterialEntries28.splice(i, 1);
      }
    }
    return alive;
  };
  const registerWetMaterials28 = (root: THREE.Object3D): void => {
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const surface = wetSurfaceForMesh28(obj.name);
      if (!surface) return;
      const materials = Array.isArray(obj.material)
        ? obj.material : [obj.material];
      for (const material of materials) {
        if (!(material instanceof THREE.MeshStandardMaterial)) continue;
        if (wetMaterialSeen28.has(material)) continue;
        wetMaterialSeen28.add(material);
        const entry: WetMaterialEntry28 = {
          ref: new WeakRef(material),
          surface,
          roughness: material.roughness,
          envMapIntensity: material.envMapIntensity,
          color: material.color.clone(),
        };
        wetMaterialEntries28.push(entry);
        applyWetMaterial28(entry, weather25.wetness);
      }
    });
  };
  const collision = new CollisionWorld(world.buildings, world.roads);
  const tileWorld = new TileWorld(coarsePointer
    ? { base: 1700, mid: 820, detail: 340 }
    : undefined);
  const addBuilt = (
    group: THREE.Object3D,
    layerOf: (obj: THREE.Object3D) => "base" | "mid" | "detail",
  ): void => {
    collision.addStaticColliders(
      group.userData.physicsColliders as StaticCollider[] | undefined);
    registerWetMaterials28(group);
    tileWorld.add(group, layerOf);
  };
  setLoading(20, "Montando o relevo e as áreas verdes…");
  await yieldFrame();
  const terrainGroup28 = buildTerrain(world);
  registerWetMaterials28(terrainGroup28);
  tileWorld.add(terrainGroup28, () => "base");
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
  registerWetMaterials28(areasGroup);
  tileWorld.add(areasGroup, () => "mid");
  // Refino 11 — nucleo jogavel primeiro, entorno em segundo plano.
  // Antes TODAS as ruas, impostores ate 1,9 km, vegetacao, postes
  // e mobiliario do mapa inteiro eram construidos antes de liberar
  // o jogo (~10 min na 1a visita desktop). Agora so o entorno do
  // spawn bloqueia; o resto entra por fila priorizada por distancia
  // ao foco, em fatias de poucos ms por frame (processBackgroundBuild
  // no animate), sem sumir com nada do mapa.
  const spawn = world.landmarks.find((p) => p.name === "Quatro Cantos") ??
    world.landmarks[0];
  const wantedPlace = new URLSearchParams(window.location.search)
    .get("place")?.toLowerCase();
  const bootFocus = wantedPlace
    ? [...world.landmarks, ...world.pois].find(
        (p) => p.name.toLowerCase() === wantedPlace,
      ) ?? spawn
    : spawn;
  // Refino 12: cada tarefa da fila carrega a distância ao foco de
  // boot, para os lotes de marcos P1 entrarem intercalados por
  // distância (perto primeiro), não atrás de todo o entorno longe.
  interface BackgroundBuildTask {
    dist: number;
    /** Posição aproximada p/ repriorizar pelo foco atual. */
    x?: number;
    z?: number;
    run: () => void;
  }
  const backgroundBuildQueue: BackgroundBuildTask[] = [];
  // Refino 20: a fila nasceu ordenada pelo foco de boot e nunca
  // reordenava — teleportar p/ outro bairro deixava o entorno
  // novo atrás de lotes do spawn. Reordena pelo foco/rumo/cena
  // atuais (score do orçamento) quando o foco anda >40 m ou a
  // cada 1 s, dentro da fatia de background da cena.
  let bgQueueFocusX = Infinity;
  let bgQueueFocusZ = Infinity;
  let bgQueueSortedAt = 0;
  const processBackgroundBuild = (
    budgetMs: number,
    focusX = bootFocus.x, focusZ = bootFocus.z,
    headingX = 0, headingZ = 0, scene: SceneKind = "pe",
  ): void => {
    const nowMs = performance.now();
    if (backgroundBuildQueue.length > 1 &&
        (Math.hypot(focusX - bgQueueFocusX, focusZ - bgQueueFocusZ) > 40 ||
         nowMs - bgQueueSortedAt > 1000)) {
      bgQueueFocusX = focusX;
      bgQueueFocusZ = focusZ;
      bgQueueSortedAt = nowMs;
      const score = (task: BackgroundBuildTask): number => {
        if (task.x === undefined || task.z === undefined) {
          return streamTaskScore({
            kind: "background", dist: task.dist, scene,
          });
        }
        const dx = task.x - focusX;
        const dz = task.z - focusZ;
        const dist = Math.hypot(dx, dz);
        const aheadDot = dist > 1 && (headingX || headingZ)
          ? (dx * headingX + dz * headingZ) / dist : 0;
        return streamTaskScore({
          kind: "background", dist, aheadDot, scene,
        });
      };
      backgroundBuildQueue.sort((a, b) => score(a) - score(b));
    }
    const deadline = performance.now() + budgetMs;
    while (backgroundBuildQueue.length &&
        performance.now() < deadline) {
      backgroundBuildQueue.shift()!.run();
    }
  };
  // Refino 37: rajada de streaming no teleporte/aérea. Antes o
  // entorno novo entrava só em fatias de poucos ms por quadro:
  // pousar na Encruzilhada mostrava plano vazio e o oeste da
  // aérea nascia sem prédios (provas locais 06/12). Rajada
  // síncrona curta + janela de fatias elevadas por relógio.
  let streamBoostUntilMs = 0;
  let streamBoostKind: StreamBoostKind37 = "nenhum";
  const streamBoostNow = (): { backgroundMs: number; streamMs: number } => {
    if (performance.now() > streamBoostUntilMs) {
      return { backgroundMs: 0, streamMs: 0 };
    }
    const b = streamBoost37(streamBoostKind);
    return { backgroundMs: b.backgroundMs, streamMs: b.streamMs };
  };
  const distToFocus = (x: number, z: number): number =>
    Math.hypot(x - bootFocus.x, z - bootFocus.z);
  const roadMinDist = (road: Road): number => Math.min(
    ...road.points.map((pt) => distToFocus(pt[0], pt[2])),
  );
  const roadsByDistance = [...world.roads]
    .sort((a, b) => roadMinDist(a) - roadMinDist(b));
  const coreRadius = coarsePointer ? 700 : 650;
  const roadBatch = coarsePointer ? BATCH44.roadsTouch : BATCH44.roadsDesktop;
  let coreRoads = 0;
  for (let i = 0; i < roadsByDistance.length; i += roadBatch) {
    const slice = roadsByDistance.slice(i, i + roadBatch);
    const buildSlice = (): void => {
      addBuilt(
        buildStreets(slice, heightAt, world.buildings,
          { contextRoads: world.roads }),
        (obj) => (obj.name === "markings" ? "detail" : "mid"),
      );
    };
    if (roadMinDist(slice[0]) <= coreRadius || i < roadBatch * 4) {
      setLoading(
        26 + 18 * Math.min(1, i / Math.max(1, roadsByDistance.length)),
        "Pavimentando as ruas do entorno…",
      );
      await yieldFrame();
      buildSlice();
      coreRoads += slice.length;
    } else {
      backgroundBuildQueue.push({
        dist: roadMinDist(slice[0]),
        x: slice[0].points[0][0], z: slice[0].points[0][2],
        run: buildSlice,
      });
    }
  }
  // Edificações por streaming: completo no raio de detalhe e
  // impostor so no entorno visivel do spawn; o resto do mapa
  // entra pelo update() priorizado pelo foco (vista aerea inclusa).
  const refino16Batches = {
    casa: 0, conjunto: 0, torre: 0, tris: 0, colliders: 0,
  };
  let refino16Shore: unknown = null;
  const buildingStream = new BuildingStream(
    tileWorld, world.roads, heightAt,
    {
      fullRadius: coarsePointer ? 340 : 460,
      downgradeRadius: coarsePointer ? 900 : 1100,
      batchSize: coarsePointer ? BATCH44.buildingTouch : BATCH44.buildingDesktop,
      onColliders: (colliders) => collision.addStaticColliders(colliders),
      onBuiltObjects: (objects) => {
        for (const object of objects) registerWetMaterials28(object);
      },
      onRefino16: (stats) => {
        refino16Batches.casa += stats.casa;
        refino16Batches.conjunto += stats.conjunto;
        refino16Batches.torre += stats.torre;
        refino16Batches.tris += stats.tris;
        refino16Batches.colliders += stats.colliders;
      },
    },
  );
  buildingStream.addBuildings(world.buildings);
  setLoading(46, "Levantando as construções do entorno…");
  await buildingStream.buildNear(
    new THREE.Vector3(bootFocus.x, bootFocus.y, bootFocus.z),
    coarsePointer ? 750 : 700,
    (done, total) => setLoading(
      46 + 34 * (total ? done / total : 1),
      "Levantando as construções do entorno…",
    ),
  );
  setLoading(84, "Plantando árvores e postes do entorno…");
  const areasByDistance = [...world.areas].sort((a, b) => {
    const ca = centroid2(a.polygon), cb = centroid2(b.polygon);
    return distToFocus(ca[0], ca[1]) - distToFocus(cb[0], cb[1]);
  });
  const areaBatch = Math.max(16, Math.ceil(world.areas.length / 28));
  for (let i = 0; i < areasByDistance.length; i += areaBatch) {
    const slice = areasByDistance.slice(i, i + areaBatch);
    const c = centroid2(slice[0].polygon);
    const buildSlice = (): void => {
      addBuilt(
        buildVegetation(slice, heightAt, world.buildings, world.roads,
          { streetTrees: false }),
        () => "detail",
      );
    };
    if (distToFocus(c[0], c[1]) <= coreRadius || i === 0) {
      await yieldFrame();
      buildSlice();
    } else {
      backgroundBuildQueue.push({
        dist: distToFocus(c[0], c[1]), x: c[0], z: c[1],
        run: buildSlice,
      });
    }
  }
  // Arvores de calcada, postes e mobiliario por fatia de vias
  // ordenadas por distancia: perto nasce junto, longe entra depois.
  for (let i = 0; i < roadsByDistance.length; i += 90) {
    const slice = roadsByDistance.slice(i, i + 90);
    const near = roadMinDist(slice[0]) <= coreRadius;
    const tasks: (() => void)[] = [
      () => addBuilt(
        buildVegetation([], heightAt, world.buildings, slice,
          { streetTrees: true, contextRoads: world.roads }),
        () => "detail",
      ),
      () => addBuilt(
        buildStreetLights(slice, heightAt, world.buildings,
          { contextRoads: world.roads }),
        () => "detail",
      ),
      () => addBuilt(
        buildStreetFurniture(slice, heightAt, world.buildings,
          { contextRoads: world.roads }),
        () => "detail",
      ),
    ];
    if (near) {
      for (const task of tasks) { await yieldFrame(); task(); }
    } else {
      const dist = roadMinDist(slice[0]);
      backgroundBuildQueue.push(...tasks.map((run) => ({
        dist, x: slice[0].points[0][0], z: slice[0].points[0][2], run,
      })));
    }
  }
  void coreRoads;
  // Refino 12 / marcos P1 (src/landmarks.ts): planejamento e lotes
  // fora do boot, na mesma fila priorizada por distância do Refino
  // 11. A primeira tarefa de segundo plano planeja (associação
  // POI↔planta/área), enfileira os lotes por distância e reordena
  // a fila; perto nasce logo depois do primeiro frame, longe
  // depois. LOD detail/mid pelo TileWorld, pelo nome da malha.
  const landmarkPlanner = createLandmarkPlanner(
    world, heightAt, [bootFocus.x, bootFocus.z],
  );
  tileWorld.group.userData.landmarks = landmarkPlanner.stats;
  backgroundBuildQueue.sort((a, b) => a.dist - b.dist);
  backgroundBuildQueue.unshift({
    dist: -1,
    run: () => {
      for (const job of landmarkPlanner.plan()) {
        backgroundBuildQueue.push({
          dist: job.distance,
          run: () => addBuilt(
            job.build(),
            (obj) => (obj.name === "landmarks-mid" ? "mid" : "detail"),
          ),
        });
      }
      backgroundBuildQueue.sort((a, b) => a.dist - b.dist);
    },
  });
  // Refino 16: orla/rio/mangue em segundo plano (não bloqueia o
  // carregamento cedo); peças só onde área OSM comprova água/
  // praia/mangue, colisores registrados como os demais lotes.
  backgroundBuildQueue.push({
    dist: 120,
    run: () => {
      const shore = buildShore16(
        world.areas, world.roads, world.buildings, heightAt);
      refino16Shore = shore.userData.refino16Shore;
      addBuilt(shore, () => "mid");
    },
  });
  // Refino 19: Centro Histórico (vertical slice) em segundo
  // plano, perto do foco primeiro. Nó só onde POI/landmark/via
  // nomeados associam; sem nó no recorte, nada nasce (0 draw).
  let refino19Stats: unknown = null;
  const historicNodes19 = findHistoricNodes(
    [...world.landmarks.map((l) => ({ ...l, landmark: true })),
      ...world.pois],
    world.roads,
  );
  backgroundBuildQueue.push({
    dist: historicNodes19.length
      ? Math.min(...historicNodes19.map((n) => distToFocus(n.x, n.z)))
      : 9999,
    x: historicNodes19[0]?.x, z: historicNodes19[0]?.z,
    run: () => {
      const historic = buildHistoric19(world, heightAt);
      refino19Stats = historic.userData.refino19;
      addBuilt(historic,
        (obj) => (obj.name === "historic19-mid" ? "mid" : "detail"));
    },
  });
  // Refino 46: marcos/orla por tipologia onde POI/planta/área
  // reais comprovam (São Bento, Ribeira, Alto da Sé, São
  // Francisco, Encruzilhada, Campo Grande, Varadouro, orla
  // beach OSM); lacuna declarada onde o dado não comprova.
  let refino46Stats: unknown = null;
  backgroundBuildQueue.push({
    dist: 90,
    run: () => {
      const marks46 = buildLandmarks46(world, heightAt);
      refino46Stats = marks46.userData.refino46;
      addBuilt(marks46, () => "mid");
    },
  });
  backgroundBuildQueue.sort((a, b) => a.dist - b.dist);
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
          uHaze: { value: new THREE.Color(DISC51.estuaryHex) },
          uBounds: {
            value: new THREE.Vector4(t.minX, t.minZ, t.maxX, t.maxZ),
          },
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
          uniform vec4 uBounds;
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
            // Refino 11: leste/sudeste fora do bbox e leito do
            // mar (azul-esverdeado escuro), nao terra verde; e o
            // canal do disco usa fbm isotropico — o anisotropico
            // antigo desenhava faixas horizontais dentro do mar.
            float seaWarp = (fbm(vWorld.xz * 0.0016) - 0.5) * 700.0;
            float eastSea = smoothstep(uBounds.z - 100.0,
              uBounds.z + 700.0, vWorld.x + seaWarp * 0.4);
            float southSea = smoothstep(0.0, 700.0,
              vWorld.z - uBounds.w) *
              smoothstep(650.0, 1750.0, vWorld.x + seaWarp);
            float northSea = smoothstep(0.0, 700.0,
              uBounds.y - vWorld.z) *
              smoothstep(450.0, 1500.0, vWorld.x + seaWarp);
            float seaMask = max(eastSea, max(southSea, northSea));
            float channelBand = smoothstep(0.90, 0.985,
              1.0 - abs(fbm(vWorld.xz * 0.0008 + 71.7) - 0.5) * 2.0);
            col = mix(col, uLand * vec3(0.45, 0.72, 0.68),
              channelBand * 0.6 * (1.0 - seaMask));
            vec3 seabedCol = vec3(0.010, 0.110, 0.150) *
              (0.85 + patchA * 0.3);
            col = mix(col, seabedCol, seaMask);
            // Refino 51: destino do fade é estuário ESCURO (teto de
            // luminância), nunca névoa clara — placa branca ao sul
            // no A56 mesmo à noite. uHaze já nasce escuro e o
            // daylight o mantém contido (ver daylight.ts).
            vec3 estuary = min(uHaze, vec3(0.10, 0.16, 0.14));
            col = mix(col, estuary, smoothstep(2200.0, 4200.0, warped));
            float alpha = 1.0 - smoothstep(2600.0, 4200.0,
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
  // collision já nasceu antes dos builders (Refino 14).
  // Refino 6: sinalização dinâmica (nomes reais OSM, semáforos e
  // placas inferidos declarados) + tráfego/pedestres perto do foco.
  setLoading(92, "Ligando sinalizacao, trafego e som ambiente…");
  const [
    { buildSignage }, { buildLife }, { createAmbience }, { buildFrevo },
  ] = await Promise.all([
    import("./signage"), import("./life"), import("./ambience"),
    import("./frevo"),
  ]);
  const signage = buildSignage(world.roads, heightAt,
    (x, z) => collision.buildingAt(x, z) !== null);
  scene.add(signage.group);
  // Refino 14: NPC enxerga prédio E peça sólida (muro/árvore/
  // abrigo/poste) — pedestre desvia/para, tráfego freia.
  const physicsBlocked = (x: number, z: number): boolean =>
    collision.buildingAt(x, z) !== null ||
    collision.physics.clearance(
      x, z, surfaceY(x, z), AVATAR_HEIGHT, AVATAR_STEP_MAX, 0.42) < 0.42;
  const life = buildLife(
    world.roads, surfaceY,
    physicsBlocked,
    signage.signalState,
    { x: start.x, z: start.z },
  );
  scene.add(life.group);
  // Refino 59: bloco de frevo genérico (16h–19h ou painel).
  const frevo = buildFrevo(world.roads, surfaceY,
    { x: start.x, z: start.z });
  scene.add(frevo.group);
  const ambience = createAmbience();
  const enterables = buildEnterables(
    [...world.pois, ...world.landmarks.map((l) => ({ ...l, landmark: true }))], collision, world.roads, heightAt,
  );
  // Refino 56: marcador de porta é peça externa; dentro do
  // interior ele some (como os pinos) — câmera encostada na
  // parede da porta via a folha marrom gigante pelo vão entre
  // a parede interna (recuo 0,28 m) e a planta.
  const doorMarkers = buildDoorMarkers(enterables);
  scene.add(doorMarkers);
  // Refino 15: contagem de interiores públicos detalhados por
  // tipo (elegíveis x avaliados) p/ auditoria em runtime.
  const publicInteriorCounts: Record<string, { eligible: number; total: number }> = {};
  for (const e of enterables) {
    if (!e.publicInterior) continue;
    const entry = publicInteriorCounts[e.publicInterior.type] ??
      { eligible: 0, total: 0 };
    entry.total++;
    if (e.publicInterior.eligible) entry.eligible++;
    publicInteriorCounts[e.publicInterior.type] = entry;
  }

  const commerceInteriorCounts:
    Record<string, { eligible: number; total: number }> = {};
  for (const e of enterables) {
    if (!e.commerceInterior) continue;
    const entry = commerceInteriorCounts[e.commerceInterior.type] ??
      { eligible: 0, total: 0 };
    entry.total++;
    if (e.commerceInterior.eligible) entry.eligible++;
    commerceInteriorCounts[e.commerceInterior.type] = entry;
  }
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
  // Refino 13: varredura do passo (sem túnel por prédio fino) e
  // impacto com normal/profundidade para deslizar ao longo da
  // parede em vez de cortar toda a velocidade no raspão.
  const resolveCarCollision = (
    prevX = car.group.position.x, prevZ = car.group.position.z,
  ): { hit: boolean; nx: number; nz: number; depth: number;
       kind: string | null } => {
    const yaw = car.group.rotation.y;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    let worst: { hit: boolean; nx: number; nz: number; depth: number;
      kind: string | null } =
      { hit: false, nx: 0, nz: 0, depth: 0, kind: null };
    const carBody = {
      feetY: car.group.position.y, height: CAR_HEIGHT,
      stepMax: CAR_STEP_MAX,
    };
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
        const impact = collision.resolveSwept(
          carCircle, prevX + fx * localZ, prevZ + fz * localZ, 0.85,
          undefined, carBody);
        // Postes de sinalização do pool dinâmico (placa/semáforo).
        for (const post of signage.colliders) {
          const dx = carCircle.x - post.x, dz = carCircle.z - post.z;
          const dist = Math.hypot(dx, dz);
          const minDist = post.radius + 0.85;
          if (dist >= minDist || dist < 0.001) continue;
          carCircle.x = post.x + (dx / dist) * minDist;
          carCircle.z = post.z + (dz / dist) * minDist;
          if (minDist - dist > impact.depth) {
            impact.depth = minDist - dist;
            impact.nx = dx / dist;
            impact.nz = dz / dist;
            impact.kind = post.kind;
            impact.hit = true;
          }
        }
        if (carCircle.x !== beforeX || carCircle.z !== beforeZ) {
          car.group.position.x += carCircle.x - beforeX;
          car.group.position.z += carCircle.z - beforeZ;
          moved = true;
        }
        if (impact.depth > worst.depth) worst = impact;
      }
      if (!moved) break;
    }
    worst.hit = worst.depth > 0.05;
    return worst;
  };

  // Assenta o carro nas quatro rodas: altura, pitch e roll plenos a
  // partir da superfície nos contatos (eixos do modelo: frente
  // z=+1,10, traseira z=-1,35, bitola 1,31 m). Sem os fatores de
  // atenuação antigos (0,85/0,7), que deixavam roda flutuando.
  const settleCarOnWheels = (
    snap: boolean, dt = 0, accel = 0, latAccel = 0,
  ): void => {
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
    // Refino 55: plano robusto a roda única em degrau (suspensão
    // absorve ±0,16 m) + roll contido a ~5,2° — o clamp de 8° do
    // Refino 54 mantinha o carro visivelmente torto no Alto da Sé.
    const settled = carSettle55({
      frontLeft, frontRight, rearLeft, rearRight });
    const targetY = settled.y;
    // Refino 14: transferência de peso contida sobre a ladeira.
    const transfer = weightTransfer(accel, latAccel);
    const targetPitch = Math.max(-0.20, Math.min(0.20,
      settled.pitch + transfer.pitch));
    const targetRoll = Math.max(-0.11, Math.min(0.11,
      settled.roll + transfer.roll));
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
      start.x + 16, start.z + 12, start.x, start.z, surfaceY);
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

  // Refino 51: spawn inicial na calçada provada, não no centro
  // do marco/meio da via (screenshot A56 Quatro Cantos).
  const spawn51 = snapToStreet(start.x, start.z, 120);
  player.position.set(spawn51?.x ?? start.x, 0, spawn51?.z ?? start.z);
  player.position.y = surfaceY(player.position.x, player.position.z);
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
  carSign.scale.setScalar(CAR_SIGN45.baseScale);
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
  carChip.setAttribute("role", "button"); // Refino 50: clicável de verdade
  carChip.tabIndex = 0;
  carChip.setAttribute("aria-label", "Ir até o seu carro");
  const carChipArrow = document.createElement("span");
  carChipArrow.id = "car-chip-arrow";
  carChipArrow.textContent = "↑";
  const carChipText = document.createElement("span");
  carChip.append(carChipArrow, carChipText);
  document.body.appendChild(carChip);
  carChip.style.cursor = "pointer";
  carChip.title = "Ir até o seu carro";
  const goToCar50 = (): void => {
    // Refino 50: clique morto era pointer-events:none no CSS +
    // flyTo genérico pousando longe. Agora pousa JUNTO ao carro
    // (ponto de saída provado), câmera livre mirando o carro,
    // Entrar acionável — dirigir alcançável.
    if (mode === "carro") return;
    if (inside) exitInterior();
    if (mode === "voar") { mode = "andar"; controls.enabled = false;
      document.body.classList.remove("aerial-mode"); }
    const exit = findCarExitPoint(collision,
      car.group.position.x, car.group.position.z, car.group.rotation.y);
    const verdict = carTeleport50({
      distToCarM: Math.hypot(exit.x - car.group.position.x,
        exit.z - car.group.position.z),
      clearM: exit.clearance,
      inBuilding: !!collision.buildingAt(exit.x, exit.z) });
    const tx = verdict.accept ? exit.x : car.group.position.x + 2.6;
    const tz = verdict.accept ? exit.z : car.group.position.z;
    player.position.set(tx, 0, tz);
    collision.resolve(player.position, 0.45);
    resolvePlayerVsCar();
    player.position.y = surfaceY(player.position.x, player.position.z);
    playerVel.x = 0; playerVel.z = 0; velY = 0; grounded = true;
    camYaw = Math.atan2(-(car.group.position.x - player.position.x),
      -(car.group.position.z - player.position.z));
    camPitch = 0.3; camDist = 9; smoothedCamDist = camDist;
    const focus50 = player.position.clone(); focus50.y += 1.75;
    const dir50 = new THREE.Vector3(
      Math.sin(camYaw) * Math.cos(camPitch), Math.sin(camPitch),
      Math.cos(camYaw) * Math.cos(camPitch));
    camera.position.copy(focus50).addScaledVector(dir50,
      Math.max(cameraEscape50(0, camDist).minDistM,
        safeCameraDist(focus50, dir50, camDist)));
    camera.lookAt(focus50);
    burstStreaming37("teleporte", player.position.x, player.position.z);
    showInteractGuide("Seu carro aqui: E ou botão Entrar ▸ carro para dirigir.");
  };
  carChip.addEventListener("click", goToCar50);
  carChip.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); goToCar50(); }
  });
  let lastCarChipUpdate = 0;

  // Refino 18: o total de construções subia durante a carga
  // (derivados PE3D entrando) e lia como número errado/variável.
  // Enquanto o entorno entra, o rótulo diz isso; fechou, vira o
  // total final uma única vez.
  let derivedSettledForStats = derivedFiles.length === 0;
  const updateStatsText = (): void => {
    const stats = world.meta.stats;
    statsEl.textContent =
      `${stats.buildings.toLocaleString("pt-BR")} construções` +
      `${derivedSettledForStats ? "" : " (entorno entrando…)"} · ` +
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
      w: 0, h: 0, occlusion: 0, occlusionAt: 0,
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
  const carDynamics = createCarDynamicsState();
  let smoothedCamDist = camDist;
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
  // Refino 14: estado físico do avatar + sacudida/dano do carro.
  const character = createCharacterState();
  let carShake = 0;
  let lastSurface: SurfaceKind = "calcada";
  let lastCamDragAt = 0;
  let lookYaw = 0;
  let lookPitch = 0;
  let inside: Enterable | null = null;
  let presenceFlowStep = 0;
  // Refino 21: modelo local de presença do ponto aberto. Nasce
  // (e renasce a cada ponto) com a demonstração DESLIGADA, sem
  // rede e sem persistência; ligar a demo não é aceite.
  let presence21: Presence21 | null = null;
  // Refino 29: interior/fila/atendente do ponto aberto e rota.
  let interior29Kind: InteriorKind29 = "comercio";
  let queue29: Queue29 = initialQueue29(false);
  let attendantStep29 = 0;
  let routeGraph29: RouteGraph29 | null = null;
  let routeGraphBuildMs29: number | null = null;
  let lastRoute29: RouteResult29 | null = null;
  // Refino 31: guia sobre a rota real (setas/passos/recálculo).
  let routeGuide31: RouteGuide31 | null = null;
  let guideState31: GuideState31 | null = null;
  let guideDestination31: { name: string; x: number; z: number } | null = null;
  let guideProgress31 = 0;
  let guideOffSince31: number | null = null;
  let guideLastRecalc31: number | null = null;
  let guideLastUpdate31 = 0;
  let interiorGroup: THREE.Group | null = null;
  let attendant: Avatar | null = null;
  let runToggle = false;

  const modeButton = document.querySelector<HTMLButtonElement>("#mode")!;
  const promptEl = document.querySelector<HTMLDivElement>("#prompt")!;
  // Refino 23: acessibilidade real no HUD (sem persistência).
  let accessibility23 = defaultAccessibility23({
    prefersReducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    prefersContrastMore: window.matchMedia("(prefers-contrast: more)").matches,
  });
  const captions23El = document.querySelector<HTMLDivElement>("#captions23")!;
  const syncAccessibility23 = (): void => {
    const derived = deriveAccessibility23(accessibility23);
    document.body.classList.toggle("a11y-contrast", derived.highContrast);
    document.body.classList.toggle("a11y-reduced-motion", accessibility23.reducedMotion);
    document.body.classList.toggle("a11y-large-targets", accessibility23.largeTargets);
    captions23El.hidden = !derived.captionsEnabled;
    const setBtn = (id: string, label: string, on: boolean) => {
      const el = document.querySelector<HTMLButtonElement>(id)!;
      el.textContent = `${label}: ${on ? "ligado" : "desligado"}`;
      el.setAttribute("aria-pressed", String(on));
    };
    setBtn("#a11y-contrast", "Contraste alto", derived.highContrast);
    setBtn("#a11y-captions", "Legendas", derived.captionsEnabled);
    setBtn("#a11y-motion", "Movimento reduzido", accessibility23.reducedMotion);
    setBtn("#a11y-targets", "Alvos grandes", accessibility23.largeTargets);
    const layout = hudLayout23(window.innerWidth, window.innerHeight, {
      settings: accessibility23,
    });
    document.documentElement.style.setProperty("--r23-target", `${layout.targetPx}px`);
  };
  document.querySelector<HTMLButtonElement>("#a11y-contrast")!.addEventListener("click", () => {
    accessibility23 = { ...accessibility23, contrast: accessibility23.contrast === "alto" ? "padrao" : "alto" };
    syncAccessibility23();
  });
  document.querySelector<HTMLButtonElement>("#a11y-captions")!.addEventListener("click", () => {
    accessibility23 = { ...accessibility23, captions: !accessibility23.captions };
    syncAccessibility23();
  });
  document.querySelector<HTMLButtonElement>("#a11y-motion")!.addEventListener("click", () => {
    accessibility23 = { ...accessibility23, reducedMotion: !accessibility23.reducedMotion };
    syncAccessibility23();
  });
  document.querySelector<HTMLButtonElement>("#a11y-targets")!.addEventListener("click", () => {
    accessibility23 = { ...accessibility23, largeTargets: !accessibility23.largeTargets };
    syncAccessibility23();
  });
  syncAccessibility23();
  // Refino 23: bairro só com match exato no dado carregado.
  const neighborhoods23 = matchNeighborhoods23({
    landmarks: world.landmarks.map((p) => ({ ...p })),
    pois: world.pois.map((p) => ({ ...p })),
    roads: world.roads.map((r) => ({ name: r.name, points: r.points })),
  });
  document.querySelector<HTMLOutputElement>("#neighborhoods23")!.textContent =
    "Bairros comprovados no dado carregado: " +
    (neighborhoods23.neighborhoods.filter((r) => r.status === "presente-nos-dados").map((r) => r.neighborhood.name).join(", ") || "nenhum") +
    ". Sem correspondência exata, nenhum spawn é inventado.";
  // Refino 22: estado honesto porta/marcha/tráfego (GLB casca única).
  const door22 = initialDoor22();
  const doorFeasibility = doorFeasibility22({
    hasSeparateDoorMesh: false, hasHingePivot: false, hasInteriorMesh: true,
  });
  let gait22State = advanceGait22(
    { phase: 0, amplitude: 0, air: 0, distanceM: 0, steps: 0, phaseTotal: 0 }, 0, 0, true);
  let regression24Cache: unknown = null;
  let regression24At = 0;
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
    // Refino 18: "Modo: andar" lia como estado e clicava para a
    // vista aérea (confuso no desktop). O botão diz a AÇÃO; o
    // estado atual vai no title.
    if (mode === "voar") {
      modeButton.textContent = "Voltar a pé";
      modeButton.title = "Você está na vista aérea — voltar ao avatar";
    } else if (mode === "carro") {
      modeButton.textContent = "Abrir vista aérea";
      modeButton.title =
        `Você está dirigindo (câmera ${CAR_CAM_LABEL[carCam]})`;
    } else {
      modeButton.textContent = "Abrir vista aérea";
      modeButton.title =
        `Você está a pé (câmera ${FOOT_CAM_LABEL[footCam]})`;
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
    64 - 10 * Math.log2(Math.max(camera.aspect, 0.2)), 58,
    INTERIOR45.fovPortraitMax,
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
  // Refino 59: acionar/dispensar o bloco fora da janela 16h–19h.
  const frevoButton =
    document.querySelector<HTMLButtonElement>("#frevo-toggle")!;
  frevoButton.addEventListener("click", () => {
    const next = frevo.forced === true ? false
      : frevo.forced === false ? null : true;
    frevo.setForced(next);
    frevoButton.textContent = next === true
      ? "Bloco de frevo: ligado agora"
      : next === false
        ? "Bloco de frevo: desligado"
        : "Bloco de frevo: automático (16h–19h)";
    frevoButton.setAttribute("aria-pressed", String(next === true));
    frevoButton.blur();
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
    timeModeSelect.blur();
    daylightMode = timeModeSelect.value === "auto"
      ? "auto" : Number(timeModeSelect.value);
    const nowDate = new Date();
    startDaylightTransition(daylightMode === "auto"
      ? nowDate.getHours() + nowDate.getMinutes() / 60
      : daylightMode);
  });
  type QualityMode = "auto" | number;
  let qualityMode: QualityMode = "auto";
  // Refino 20: orçamento por cena + governador sobre o medidor
  // do Refino 18. Cena atual decide tetos/fatias; o governador
  // (só no automático) decide o degrau com histerese/cooldown/
  // graça de troca de cena. Manual continua soberano.
  const deviceClass20 = coarsePointer || lowEnd
    ? "touch" as const : "desktop" as const;
  const sceneKind20 = (): SceneKind => inside
    ? "interior"
    : mode === "voar" ? "aerea"
    : mode === "carro" ? "carro" : "pe";
  const budgetGovernor = new SceneBudgetGovernor();
  let currentBudget: SceneBudget = sceneBudget(
    "pe", coarsePointer || lowEnd ? 1 : 0, deviceClass20);
  let budgetPressureNow = 0;
  let lastGovernorAt = 0;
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
        { ratio: 0.85, detail: 180, mid: 500, base: 1150, full: 180, shadow: true },
      ]
    : [
        { ratio: Math.min(window.devicePixelRatio, maxPixelRatio),
          detail: 420, mid: 1050, base: 2600, full: 460, shadow: true },
        { ratio: 1.4, detail: 380, mid: 940, base: 2300, full: 400, shadow: true },
        { ratio: 1.15, detail: 320, mid: 800, base: 1950, full: 320, shadow: true },
        { ratio: 1, detail: 260, mid: 650, base: 1600, full: 260, shadow: true },
      ];
  const applyQuality = (step: number): void => {
    qualityStep = THREE.MathUtils.clamp(Math.round(step), 0, 3);
    const profile = qualityProfiles[qualityStep];
    currentBudget = sceneBudget(sceneKind20(), qualityStep, deviceClass20);
    // Refino 45: aérea no toque mediu 8–9 FPS no A56 — sombra
    // fora, resolução contida e full curto só nessa cena.
    const aerial45 = mode === "voar"
      ? aerialBudget45(coarsePointer || lowEnd, qualityStep) : null;
    const budget47 = perfBudget51(coarsePointer || lowEnd,
      mode === "voar", weather25.kind.startsWith("chuva"),
      qualityStep); // Refino 50: heap/FPS contidos
    renderer.setPixelRatio(shotMode ? 0.65
      : Math.min(profile.ratio, budget47.pixelRatioMax)); // Refino 51
    // Interior: sombra externa desligada (luz própria do
    // interior manda); fora, volta conforme o perfil.
    sun.castShadow = profile.shadow && !shotMode && !inside &&
      budget47.shadow && !(aerial45 && !aerial45.shadow);
    // Caixa de sombra encolhe no degrau econômico: mesmo mapa,
    // texel menor perto do avatar (sombra legível sem custo).
    const half = shadowHalf * currentBudget.shadowScale;
    sun.shadow.camera.left = -half;
    sun.shadow.camera.right = half;
    sun.shadow.camera.top = half;
    sun.shadow.camera.bottom = -half;
    sun.shadow.camera.updateProjectionMatrix();
    tileWorld.setRadii({
      // Refino 51: base/mid com teto na aérea (antes 1,7 km
      // inteiros no A56 a 8,6 FPS).
      base: Math.min(profile.base, budget47.baseRadiusM),
      mid: Math.min(profile.mid, budget47.midRadiusM),
      detail: Math.min(profile.detail, budget47.detailRadiusM),
    });
    buildingStream.setFullRadius(
      Math.min(profile.full, budget47.fullRadiusM));
  };
  applyQuality(qualityStep);
  // Refino 18: medidor FPS real opcional (?fps=1 ou painel).
  // Nasce desligado; ligado, mostra FPS médio/quadro/1% low por
  // cena e heap JS só onde performance.memory existe.
  const perfMeter = new PerfMeter();
  const perfEl = document.querySelector<HTMLDivElement>("#perf-meter")!;
  const perfToggle =
    document.querySelector<HTMLButtonElement>("#perf-toggle")!;
  const perfReadout =
    document.querySelector<HTMLOutputElement>("#perf-readout")!;
  let perfOn = new URLSearchParams(window.location.search).has("fps");
  const syncPerfToggle = (): void => {
    perfEl.hidden = !perfOn;
    perfToggle.textContent =
      `Medidor FPS: ${perfOn ? "ligado" : "desligado"}`;
    perfToggle.setAttribute("aria-pressed", String(perfOn));
    if (!perfOn) perfReadout.textContent = "FPS medindo…";
  };
  perfToggle.addEventListener("click", () => {
    perfOn = !perfOn;
    if (perfOn) perfMeter.reset();
    syncPerfToggle();
  });
  syncPerfToggle();
  // Refino 30: checklist de prova no painel (sem storage). O
  // aparelho é inferido só p/ escolher a lista; FPS/heap seguem
  // vazios até leitura real do medidor no preview/A56/desktop.
  const proofButton30 =
    document.querySelector<HTMLButtonElement>("#proof-checklist30")!;
  const proofOutput30 =
    document.querySelector<HTMLOutputElement>("#proof-output30")!;
  proofButton30.addEventListener("click", () => {
    const open = proofOutput30.hidden;
    proofOutput30.hidden = !open;
    proofButton30.setAttribute("aria-expanded", String(open));
    if (open) {
      proofOutput30.textContent = formatProofChecklist30(
        coarsePointer || lowEnd ? "a56" : "desktop");
    }
  });
  const perfSceneLabel = (): string => inside
    ? "interior"
    : mode === "voar" ? "vista aérea"
    : mode === "carro" ? `carro · ${CAR_CAM_LABEL[carCam]}`
    : `a pé · ${FOOT_CAM_LABEL[footCam]}`;
  const weatherSelect = document.querySelector<HTMLSelectElement>("#weather-mode")!;
  containSelect(weatherSelect);
  weatherSelect.addEventListener("change", () => {
    weatherSelect.blur();
    weather25 = setWeather25(weatherSelect.value as WeatherKind25, weather25);
    syncWeatherNote28();
  });
  const weatherNote28 = document.querySelector<HTMLOutputElement>(
    "#weather-note28")!;
  const syncWeatherNote28 = (): void => {
    weatherNote28.textContent = weather25.kind === "sol"
      ? "Clima simulado: sol. Não é previsão nem observação real."
      : `${weather25.label}: chuva/vento, poças e escoamento são ` +
        "simulação local declarada, sem dado meteorológico real.";
  };
  syncWeatherNote28();

  // Refino 28: campo visual de chuva/vento com teto por cena.
  // Três draws no máximo (riscos, respingos, poças instanciadas),
  // buffers pré-alocados e contagem pelo orçamento da cena/degrau.
  // Interior zera partículas/poças; o som abafado continua. Poça
  // nasce só sobre segmento de via real do dado, no lado baixo da
  // seção desenhada — escoamento declarado, sem boca de lobo real.
  const WEATHER28_MAX_STREAKS = 4200;
  const WEATHER28_MAX_SPLASHES = 980;
  const WEATHER28_MAX_PUDDLES = 176;
  const weather28Group = new THREE.Group();
  weather28Group.name = "weather28-simulated";
  const rainPositions28 = new Float32Array(WEATHER28_MAX_STREAKS * 6);
  const rainSeeds28 = new Float32Array(WEATHER28_MAX_STREAKS * 4);
  const splashPositions28 = new Float32Array(WEATHER28_MAX_SPLASHES * 3);
  const splashSeeds28 = new Float32Array(WEATHER28_MAX_SPLASHES * 4);
  const splashBaseY28 = new Float32Array(WEATHER28_MAX_SPLASHES);
  const splashCycle28 = new Int32Array(WEATHER28_MAX_SPLASHES).fill(-1);
  const seeded28 = (index: number, salt: number): number => {
    const value = Math.sin(index * 127.1 + salt * 311.7) * 43758.5453;
    return value - Math.floor(value);
  };
  for (let i = 0; i < WEATHER28_MAX_STREAKS; i++) {
    rainSeeds28.set([
      seeded28(i, 1) * 2 - 1,
      seeded28(i, 2),
      seeded28(i, 3) * 2 - 1,
      0.72 + seeded28(i, 4) * 0.55,
    ], i * 4);
  }
  for (let i = 0; i < WEATHER28_MAX_SPLASHES; i++) {
    splashSeeds28.set([
      seeded28(i, 11) * 2 - 1,
      seeded28(i, 12) * 2 - 1,
      seeded28(i, 13),
      0.75 + seeded28(i, 14) * 0.8,
    ], i * 4);
  }
  const rainGeometry28 = new THREE.BufferGeometry();
  rainGeometry28.setAttribute(
    "position", new THREE.BufferAttribute(rainPositions28, 3));
  rainGeometry28.setDrawRange(0, 0);
  const rainMaterial28 = new THREE.LineBasicMaterial({
    color: 0xcfe6f2, transparent: true, opacity: 0,
    depthWrite: false, fog: true,
  });
  const rainLines28 = new THREE.LineSegments(
    rainGeometry28, rainMaterial28);
  rainLines28.name = "rain-streaks28";
  rainLines28.frustumCulled = false;
  rainLines28.renderOrder = 7;
  weather28Group.add(rainLines28);

  const splashCanvas28 = document.createElement("canvas");
  splashCanvas28.width = 32;
  splashCanvas28.height = 32;
  {
    const ctx = splashCanvas28.getContext("2d")!;
    const gradient = ctx.createRadialGradient(16, 16, 1, 16, 16, 15);
    gradient.addColorStop(0, "rgba(255,255,255,0.95)");
    gradient.addColorStop(0.45, "rgba(210,235,248,0.55)");
    gradient.addColorStop(1, "rgba(210,235,248,0)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 32, 32);
  }
  const splashTexture28 = new THREE.CanvasTexture(splashCanvas28);
  const splashGeometry28 = new THREE.BufferGeometry();
  splashGeometry28.setAttribute(
    "position", new THREE.BufferAttribute(splashPositions28, 3));
  splashGeometry28.setDrawRange(0, 0);
  const splashMaterial28 = new THREE.PointsMaterial({
    color: 0xd8edf7, size: 0.11, sizeAttenuation: true,
    map: splashTexture28, transparent: true, opacity: 0,
    depthWrite: false, fog: true,
  });
  const splashPoints28 = new THREE.Points(
    splashGeometry28, splashMaterial28);
  splashPoints28.name = "rain-splashes28";
  splashPoints28.frustumCulled = false;
  splashPoints28.renderOrder = 7;
  weather28Group.add(splashPoints28);

  const puddleGeometry28 = new THREE.CircleGeometry(1, 20);
  puddleGeometry28.rotateX(-Math.PI / 2);
  const puddleMaterial28 = new THREE.MeshStandardMaterial({
    color: 0x22333e, roughness: 0.05, metalness: 0,
    envMapIntensity: 2.4, transparent: true, opacity: 0,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3,
  });
  const puddles28 = new THREE.InstancedMesh(
    puddleGeometry28, puddleMaterial28, WEATHER28_MAX_PUDDLES);
  puddles28.name = "puddles28-declared-simulation";
  puddles28.count = 0;
  puddles28.frustumCulled = false;
  puddles28.renderOrder = 4;
  weather28Group.add(puddles28);
  scene.add(weather28Group);

  let weather28Budget: WeatherBudget28 = weatherBudget28({
    kind: weather25.kind, intensity: weather25.intensity,
    wetness: weather25.wetness, scene: sceneKind20(),
    step: qualityStep, device: deviceClass20,
    reducedMotion: accessibility23.reducedMotion,
  });
  let windshield28State: Windshield28 = windshield28({
    rain01: 0, wetness: 0, speedKmh: 0,
  });
  let weather28PuddleCount = 0;
  let weather28PuddleFocusX = Infinity;
  let weather28PuddleFocusZ = Infinity;
  let weather28PuddleBucket = -1;
  let weather28GlassAt = 0;
  const weather28Matrix = new THREE.Matrix4();
  const weather28Position = new THREE.Vector3();
  const weather28Quaternion = new THREE.Quaternion();
  const weather28Euler = new THREE.Euler();
  const weather28Scale = new THREE.Vector3();
  const wrapWeather28 = (value: number, radius: number): number => {
    const span = radius * 2;
    return ((value + radius) % span + span) % span - radius;
  };
  const refreshPuddles28 = (
    focusX: number,
    focusZ: number,
    budget: WeatherBudget28,
  ): void => {
    const bucket = Math.round(weather25.wetness * 20) * 1000 +
      budget.puddleInstances;
    if (Math.hypot(focusX - weather28PuddleFocusX,
        focusZ - weather28PuddleFocusZ) < 18 &&
        bucket === weather28PuddleBucket) return;
    weather28PuddleFocusX = focusX;
    weather28PuddleFocusZ = focusZ;
    weather28PuddleBucket = bucket;
    if (budget.puddleInstances <= 0) {
      puddles28.count = 0;
      weather28PuddleCount = 0;
      return;
    }
    const radius = Math.min(110, Math.max(48, budget.radiusM * 1.8));
    const candidates = new Set<number>();
    const minCx = Math.floor((focusX - radius) / SURFACE_CELL);
    const maxCx = Math.floor((focusX + radius) / SURFACE_CELL);
    const minCz = Math.floor((focusZ - radius) / SURFACE_CELL);
    const maxCz = Math.floor((focusZ + radius) / SURFACE_CELL);
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        for (const index of surfaceGrid.get(`${cx},${cz}`) ?? []) {
          candidates.add(index);
        }
      }
    }
    const ordered = [...candidates]
      .filter((index) => {
        const seg = surfaceSegments[index];
        return !seg.pedestrian && seg.half >= 1.6 &&
          Math.hypot((seg.ax + seg.bx) / 2 - focusX,
            (seg.az + seg.bz) / 2 - focusZ) <= radius;
      })
      .sort((a, b) => seeded28(a, 29) - seeded28(b, 29));
    let placed = 0;
    for (const index of ordered) {
      if (placed >= budget.puddleInstances) break;
      const seg = surfaceSegments[index];
      const dx = seg.bx - seg.ax;
      const dz = seg.bz - seg.az;
      const length = Math.hypot(dx, dz);
      if (length < 2) continue;
      const ux = dx / length;
      const uz = dz / length;
      const nx = -uz;
      const nz = ux;
      const t = 0.16 + seeded28(index, 31) * 0.68;
      const cx = seg.ax + dx * t;
      const cz = seg.az + dz * t;
      const offset = Math.max(0.7, seg.half * 0.72);
      const yPlus = surfaceY(cx + nx * offset, cz + nz * offset);
      const yMinus = surfaceY(cx - nx * offset, cz - nz * offset);
      const side = yPlus <= yMinus ? 1 : -1;
      const x = cx + nx * offset * side;
      const z = cz + nz * offset * side;
      const slopePct = (seg.by - seg.ay) / length * 100;
      const crossfallPct = (yPlus - yMinus) / (offset * 2) * 100;
      const surface: WetSurface28 = seg.kind === "steps" ||
          seg.kind === "footway" || seg.kind === "path"
        ? "calcada" : "asfalto";
      const drain = drainage28({
        wetness: weather25.wetness, slopePct, crossfallPct, surface,
      });
      if (drain.pooling01 < 0.08) continue;
      const poolScale = 0.45 + drain.pooling01;
      weather28Position.set(x, surfaceY(x, z) + 0.028, z);
      weather28Euler.set(0, Math.atan2(-dz, dx), 0);
      weather28Quaternion.setFromEuler(weather28Euler);
      weather28Scale.set(
        (1.15 + seeded28(index, 37) * 2.5) * poolScale,
        1,
        (0.34 + seeded28(index, 41) * 0.72) * poolScale,
      );
      weather28Matrix.compose(
        weather28Position, weather28Quaternion, weather28Scale);
      puddles28.setMatrixAt(placed, weather28Matrix);
      placed++;
    }
    puddles28.count = placed;
    puddles28.instanceMatrix.needsUpdate = true;
    weather28PuddleCount = placed;
  };
  const updateWeather28 = (dt: number, elapsedS: number): void => {
    const sceneKind = sceneKind20();
    weather28Budget = weatherBudget28({
      kind: weather25.kind,
      intensity: weather25.intensity,
      wetness: weather25.wetness,
      scene: sceneKind,
      step: qualityStep,
      device: deviceClass20,
      reducedMotion: accessibility23.reducedMotion,
    });
    const budget = weather28Budget;
    const focus = sceneKind === "aerea"
      ? controls.target
      : sceneKind === "carro" ? car.group.position : player.position;
    const groundY = surfaceY(focus.x, focus.z);
    const gust = windGust28(elapsedS, budget.wind01);
    const windX = budget.windXMps * (0.45 + gust);
    const windZ = budget.windZMps * (0.45 + gust);
    const streakCount = Math.min(
      WEATHER28_MAX_STREAKS, budget.rainStreaks);
    const velocityLength = Math.hypot(
      windX, budget.fallSpeedMps, windZ) || 1;
    const dirX = windX / velocityLength;
    const dirY = -budget.fallSpeedMps / velocityLength;
    const dirZ = windZ / velocityLength;
    for (let i = 0; i < streakCount; i++) {
      const seed = i * 4;
      const cycle = (rainSeeds28[seed + 1] +
        elapsedS * budget.fallSpeedMps * rainSeeds28[seed + 3] /
          Math.max(1, budget.heightM)) % 1;
      const y = groundY + (1 - cycle) * budget.heightM;
      const drift = (budget.heightM - (y - groundY)) /
        Math.max(1, budget.fallSpeedMps);
      const x = focus.x + wrapWeather28(
        rainSeeds28[seed] * budget.radiusM + windX * drift * 0.32,
        budget.radiusM);
      const z = focus.z + wrapWeather28(
        rainSeeds28[seed + 2] * budget.radiusM + windZ * drift * 0.32,
        budget.radiusM);
      const half = budget.streakLengthM * 0.5;
      rainPositions28.set([
        x - dirX * half, y - dirY * half, z - dirZ * half,
        x + dirX * half, y + dirY * half, z + dirZ * half,
      ], i * 6);
    }
    rainGeometry28.setDrawRange(0, streakCount * 2);
    rainGeometry28.attributes.position.needsUpdate = streakCount > 0;
    rainLines28.visible = streakCount > 0;
    rainMaterial28.opacity = budget.opacity;

    const splashCount = Math.min(
      WEATHER28_MAX_SPLASHES, budget.splashPoints);
    const splashRadius = Math.max(8, budget.radiusM * 0.72);
    for (let i = 0; i < splashCount; i++) {
      const seed = i * 4;
      const phase = elapsedS * splashSeeds28[seed + 3] +
        splashSeeds28[seed + 2] * 7;
      const cycle = Math.floor(phase);
      const life = phase - cycle;
      const x = focus.x + splashSeeds28[seed] * splashRadius;
      const z = focus.z + splashSeeds28[seed + 1] * splashRadius;
      if (splashCycle28[i] !== cycle) {
        splashCycle28[i] = cycle;
        splashBaseY28[i] = surfaceY(x, z) + 0.035;
      }
      splashPositions28.set([
        x,
        splashBaseY28[i] + Math.sin(life * Math.PI) * 0.035,
        z,
      ], i * 3);
    }
    splashGeometry28.setDrawRange(0, splashCount);
    splashGeometry28.attributes.position.needsUpdate = splashCount > 0;
    splashPoints28.visible = splashCount > 0;
    splashMaterial28.opacity = budget.splashOpacity;

    refreshPuddles28(focus.x, focus.z, budget);
    puddleMaterial28.opacity = budget.puddleOpacity;
    puddles28.visible = weather28PuddleCount > 0 &&
      budget.puddleOpacity > 0.01;
    applyWetMaterials28();

    windshield28State = windshield28({
      rain01: budget.rain01,
      wetness: weather25.wetness,
      speedKmh: Math.abs(carSpeed * 3.6),
      interiorCamera: mode === "carro" && carCam === "interior",
    });
    // Vidro/limpador a 10 Hz: traverse do carro é pequeno, mas
    // não precisa disputar todo quadro com física/render.
    weather28GlassAt -= dt;
    if (weather28GlassAt <= 0) {
      weather28GlassAt = 0.1;
      const phase = windshield28State.wiperPeriodS
        ? (elapsedS / windshield28State.wiperPeriodS) % 1 : 0;
      car.group.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        const materials = Array.isArray(obj.material)
          ? obj.material : [obj.material];
        for (const material of materials) {
          if (material.name === "car-glass28" &&
              material instanceof THREE.MeshPhysicalMaterial) {
            material.roughness = 0.06 +
              windshield28State.droplet01 * 0.16;
            material.opacity = 0.55 +
              windshield28State.droplet01 * 0.13 +
              windshield28State.fog01 * 0.18;
            material.envMapIntensity = 1.35 +
              windshield28State.droplet01 * 0.55;
          }
          if (material.name === "windshield-rain28" &&
              material instanceof THREE.ShaderMaterial) {
            material.uniforms.uTime.value = elapsedS;
            material.uniforms.uDroplet.value =
              windshield28State.droplet01;
            material.uniforms.uFog.value = windshield28State.fog01;
            material.uniforms.uClear.value =
              windshield28State.clearSector01;
            material.uniforms.uWiperPhase.value = phase;
          }
        }
        if (obj.name === "wiper28") {
          if (obj.userData.weather28BaseRotationZ === undefined) {
            obj.userData.weather28BaseRotationZ = obj.rotation.z;
          }
          const sweep = windshield28State.wiperOn
            ? Math.sin(phase * Math.PI * 2) * 0.34 : 0;
          obj.rotation.z =
            (obj.userData.weather28BaseRotationZ as number) + sweep;
        }
      });
    }
  };

  const qualityModeSelect =
    document.querySelector<HTMLSelectElement>("#quality-mode")!;
  containSelect(qualityModeSelect);
  qualityModeSelect.addEventListener("change", () => {
    qualityModeSelect.blur();
    qualityMode = qualityModeSelect.value === "auto"
      ? "auto" : Number(qualityModeSelect.value);
    if (qualityMode !== "auto") applyQuality(qualityMode);
    budgetGovernor.reset();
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
  const playerBeamGeo = new THREE.ConeGeometry(CAR44.beamRadiusM, CAR44.beamLengthM, 14, 1, true);
  playerBeamGeo.rotateX(-Math.PI / 2);
  playerBeamGeo.translate(0, 0, CAR44.beamLengthM / 2);
  const playerBeam = new THREE.Mesh(playerBeamGeo, playerBeamMaterial);
  playerBeam.name = "player-headlight-beam";
  playerBeam.renderOrder = 3;
  playerBeam.visible = false;
  scene.add(playerBeam);

  // HUD mobile: painel de busca/opções recolhível (desktop sempre visível via CSS).
  const panelToggle = document.querySelector<HTMLButtonElement>("#panel-toggle")!;
  const helpDetails = document.querySelector<HTMLDetailsElement>("#help-details")!;
  const smallScreen = window.matchMedia("(max-width: 760px)");
  // Refino 17 (HUD cortando): largura do card calculada p/ caber
  // com botão aéreo + busca + safe-area (hudTopLayout); CSS lê
  // as variáveis. Antes card flex:none + nowrap estourava 360px.
  const applyHudLayout17 = (): void => {
    const layout = hudTopLayout(window.innerWidth);
    const rootStyle = document.documentElement.style;
    rootStyle.setProperty("--hud-card-max", `${layout.cardMax}px`);
    rootStyle.setProperty("--hud-aerial-w", `${layout.aerialWidth}px`);
    rootStyle.setProperty("--hud-gap", `${layout.gap}px`);
    // Refino 20: painel/pill/barra/atalhos derivados da viewport
    // (hudLayout20) p/ caber sem corte nas larguras medidas.
    const layout20 = hudLayout20(
      window.innerWidth, window.innerHeight);
    rootStyle.setProperty("--r20-panel-w", `${layout20.panelWidth}px`);
    rootStyle.setProperty("--r20-perf-max", `${layout20.perfMaxWidth}px`);
    rootStyle.setProperty("--r20-aerial-w", `${layout20.aerialBarWidth}px`);
    rootStyle.setProperty(
      "--r20-landmarks-right", `${layout20.landmarksRight}px`);
    // Refino 21: painel do ponto/presença sem corte (panelLayout21).
    const layout21 = panelLayout21(
      window.innerWidth, window.innerHeight);
    rootStyle.setProperty("--r21-panel-w", `${layout21.panelWidth}px`);
    rootStyle.setProperty(
      "--r21-panel-maxh", `${layout21.panelMaxHeight}px`);
    (window as unknown as { __olindaHudDirty?: boolean })
      .__olindaHudDirty = true;
  };
  applyHudLayout17();
  window.addEventListener("resize", applyHudLayout17);
  window.addEventListener("orientationchange", applyHudLayout17);
  // Refino 53: o painel vira sidebar recolhível em qualquer
  // tamanho (antes: fixo e sempre aberto no desktop, tapando a
  // cena). Nasce fechada; clicar numa ação fecha sozinha para
  // devolver a tela ao jogo; Esc e clique na cena também fecham.
  const sidebarEl = document.querySelector<HTMLElement>("#panel")!;
  const setPanelOpen = (open: boolean, refocus = false): void => {
    document.body.classList.toggle("panel-open", open);
    panelToggle.setAttribute("aria-expanded", String(open));
    sidebarEl.setAttribute("aria-hidden", String(!open));
    (window as unknown as { __olindaHudDirty?: boolean }).__olindaHudDirty = true;
    if (!open && refocus) panelToggle.focus();
  };
  setPanelOpen(false);
  panelToggle.addEventListener("click", () => {
    const open = !document.body.classList.contains("panel-open");
    setPanelOpen(open);
    if (open) document.querySelector<HTMLInputElement>("#search")!.focus();
  });
  document.querySelector<HTMLButtonElement>("#panel-close")!
    .addEventListener("click", () => setPanelOpen(false, true));
  // Ação escolhida = sidebar fecha (pedido do dono). Ficam
  // abertos só os itens cujo resultado mora dentro da sidebar:
  // checklist de prova, "Como jogar" e o volume do som.
  sidebarEl.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    if (target.closest("#minimap")) { setPanelOpen(false); return; }
    const button = target.closest("button");
    if (!button || button.id === "panel-close" ||
        button.id === "proof-checklist30") return;
    setPanelOpen(false);
  });
  sidebarEl.addEventListener("change", (event) => {
    if ((event.target as HTMLElement).tagName === "SELECT") {
      setPanelOpen(false);
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" &&
        document.body.classList.contains("panel-open")) {
      setPanelOpen(false, true);
    }
  });
  document.querySelector<HTMLCanvasElement>("#scene")!
    .addEventListener("pointerdown", () => {
      if (document.body.classList.contains("panel-open")) {
        setPanelOpen(false);
      }
    });
  // Refino 3: card do HUD recolhivel (no celular ele ocupava 1/3
  // da tela). Nasce recolhido em tela pequena — so o titulo — e o
  // botao expande as estatisticas; desktop nasce expandido.
  const hudToggle = document.querySelector<HTMLButtonElement>("#hud-toggle")!;
  const setHudCollapsed = (collapsed: boolean): void => {
    document.body.classList.toggle("hud-collapsed", collapsed);
    hudToggle.setAttribute("aria-expanded", String(!collapsed));
    hudToggle.textContent = collapsed ? "⌄" : "⌃";
  };
  // Refino 53: card nasce recolhido também no desktop (só o
  // título translúcido); expandir é um clique no ⌄.
  setHudCollapsed(true);
  hudToggle.addEventListener("click", () => {
    setHudCollapsed(!document.body.classList.contains("hud-collapsed"));
  });
  const applyHelpDefault = (): void => { helpDetails.open = !smallScreen.matches; };
  applyHelpDefault();
  smallScreen.addEventListener("change", () => {
    applyHelpDefault();
  });

  // Enterable correspondente a um ponto (por id, ou mesmo nome/
  // coordenada): o teleporte pousa na porta, não dentro do prédio.
  const enterableForPlace = (place: Place): Enterable | null => {
    // Refino 50: praia/praça/parque/mirante nunca é porta —
    // "Praia dos Milagres" casava com enterable "Milagres" a
    // 117 m e pousava em rua escura sem mar.
    if (/praia|praça|parque|mirante|largo/i.test(place.name)) return null;
    const normalize = (name: string): string =>
      name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    // Refino 48: landmark "Prefeitura de Olinda" × POI
    // "Prefeitura Municipal de Olinda" não casava (1,5 m/nome
    // exato) e o pouso nunca era na porta. Casa por radical do
    // nome a até 120 m, o mais perto vence.
    const stem48 = (name: string): string => normalize(name)
      .replace(/\b(municipal|marco|ponto|igreja|capela|convento|mosteiro|de|da|do|das|dos)\b/g, " ")
      .replace(/\s+/g, " ").trim();
    const candidate = (place.id
      ? enterables.find((e) => e.place.id === place.id)
      : undefined) ?? [...enterables]
      .map((e) => ({ e, d: Math.hypot(
        e.place.x - place.x, e.place.z - place.z) }))
      .filter(({ e, d }) => d <= 120 && stem48(e.place.name) &&
        (stem48(e.place.name) === stem48(place.name) ||
         stem48(e.place.name).includes(stem48(place.name)) ||
         stem48(place.name).includes(stem48(e.place.name))))
      .sort((a, b) => a.d - b.d)[0]?.e;
    if (!candidate) return null;
    // POI com categoria é um ponto atendido: pousa na porta.
    // Landmark sem categoria só pousa na porta se o prédio associado
    // for ele mesmo (Igreja do Carmo, mercados...); praça/mirante
    // (Quatro Cantos, Alto da Sé) pousa no próprio ponto.
    if (place.category) return candidate;
    if (stem48(candidate.place.name) === stem48(place.name) ||
        stem48(candidate.place.name).includes(stem48(place.name)) ||
        stem48(place.name).includes(stem48(candidate.place.name)))
      return candidate;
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
        if (hit && py < hit.base + drawnBuildingHeight(hit) + 0.6) {
          return Math.max(1.1, d - step - 0.3);
        }
      }
    }
    return wanted;
  };

  // Refino 11 — pouso seguro de atalho/teleporte.
  // Refino 38: pouso SÓ em faixa pavimentada desenhada (calçada
  // da via real ou via de pedestre), olhando ao longo da rua.
  // Antes o ponto original fora da pista ganhava bônus e a folga
  // aberta premiava lote: Encruzilhada pousava em área aberta sem
  // rua no enquadramento (prova local 11-37/02). Agora lote,
  // grama e meio de pista são recusados pelo núcleo puro, folga
  // excessiva perde ponto e contexto (via nomeada/prédios perto)
  // vence. Sem candidato pavimentado, snap p/ calçada mais perto.
  let lastLanding38: unknown = null;
  const safeSpawnPoint = (
    x: number, z: number, doorMode48 = false,
  ): { x: number; z: number; faceYaw: number } => {
    const clearance = (px: number, pz: number): number => {
      if (collision.buildingAt(px, pz)) return 0;
      for (const r of [1.2, 2.2, 3.2]) {
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          if (collision.buildingAt(px + Math.cos(a) * r,
              pz + Math.sin(a) * r)) return r - 0.6;
        }
      }
      return 3.2;
    };
    const buildingsNear = (px: number, pz: number): number => {
      let n = 0;
      for (const r of [10, 18, 28]) {
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2 + r;
          if (collision.buildingAt(px + Math.cos(a) * r,
              pz + Math.sin(a) * r)) n++;
        }
      }
      return n;
    };
    let best: {
      x: number; z: number; faceYaw: number; score: number;
      road: string | null; surface: string;
    } | null = null;
    // Refino 47: câmera e vista entram no veredito. Avatar fora
    // da planta com câmera dentro da parede/copa lia como
    // "dentro de parede" na verificação 45+46.
    const inWater47 = (cx: number, cz: number): boolean =>
      surfaceAreas.some(({ area, minX, maxX, minZ, maxZ }) =>
        area.kind === "water" && cx >= minX && cx <= maxX &&
        cz >= minZ && cz <= maxZ &&
        pointInPolygon(cx, cz, area.polygon));
    const viewBlocked47 = (cx: number, cz: number): boolean => {
      const d = Math.hypot(x - cx, z - cz);
      if (d < 10 || d > 160) return false;
      const steps = Math.min(24, Math.floor(d / 4));
      for (let i = 2; i < steps; i++) {
        const t = i / steps;
        if (collision.buildingAt(cx + (x - cx) * t,
            cz + (z - cz) * t)) return true;
      }
      return false;
    };
    const cameraCheck47 = (cx: number, cz: number):
      { inBuilding: boolean; clearM: number } => {
      // Câmera atrás do avatar olhando p/ o lugar (16 m).
      const d = Math.hypot(x - cx, z - cz) || 1;
      const bx = cx - ((x - cx) / d) * 16;
      const bz = cz - ((z - cz) / d) * 16;
      let clearM = 16;
      for (let t = 2; t <= 16; t += 1.4) {
        const px = cx - ((x - cx) / d) * t;
        const pz = cz - ((z - cz) / d) * t;
        if (collision.buildingAt(px, pz)) { clearM = t; break; }
      }
      return { inBuilding: !!collision.buildingAt(bx, bz), clearM };
    };
    // Refino 46: veto duro planta/lote/verde/meio-de-via/copa
    // p/ TODOS os atalhos. Causas do preview 44: candidato só na
    // projeção do ponto (caía em lote/parede), verde só de 5
    // kinds, cruzamento virava meio da via e porta/lote
    // contornavam o pouso provado. Agora candidatos ao longo da
    // via, área qualquer (exceto praia/água) veta, eixo de
    // qualquer via perto veta e só landingVerdict46 aceita.
    // Praia comprovada por área beach OSM: pouso na areia/
    // calçadão provado perto do ponto (Praia del Chifre não tem
    // calçada a 300 m; rua seria pouso errado).
    const beach46 = surfaceAreas.find(({ area, minX, maxX, minZ, maxZ }) =>
      area.kind === "beach" && x >= minX - 60 && x <= maxX + 60 &&
      z >= minZ - 60 && z <= maxZ + 60);
    if (beach46) {
      let bb: { x: number; z: number; score: number } | null = null;
      // Refino 50: busca larga ao longo da areia provada — teto
      // de 90 m fazia Praia dos Milagres cair p/ rua a 117 m.
      for (let gx = -320; gx <= 320; gx += 2) { // polígono beach estreito: grade fina
        for (let gz = -320; gz <= 320; gz += 2) {
          const cx = x + gx, cz = z + gz;
          if (!pointInPolygon(cx, cz, beach46.area.polygon)) continue;
          if (collision.buildingAt(cx, cz)) continue;
          // Refino 50: veredito de rua vetava TODA a areia dos
          // Milagres (câmera rumo ao ponto/folga 1,6 m) e o pouso
          // caía p/ rua a 117 m. Praia manda: areia seca provada,
          // mar a leste visível, câmera a oeste livre olhando o mar.
          let camWest50 = 12;
          for (let t = 2; t <= 12; t += 1.4) {
            if (collision.buildingAt(cx - t, cz)) { camWest50 = t; break; }
          }
          const sea49 = [10, 18, 28, 40].some((d) =>
            !collision.buildingAt(cx + d, cz) &&
            (heightAt(cx + d, cz) < 1.6 ||
             heightAt(cx + d, cz) < heightAt(cx, cz) - 1.5 ||
             inWater47(cx + d, cz)));
          const shore49 = shoreLanding50({
            distM: Math.hypot(gx, gz),
            dry: heightAt(cx, cz) > -0.2 && !inWater47(cx, cz), // polígono beach prova areia; água veta à parte
            seaVisible: sea49,
            clearM: Math.max(clearance(cx, cz), 1.25),
            cameraClearM: camWest50 });
          if (shore49.accept &&
              (!bb || shore49.score > bb.score))
            bb = { x: cx, z: cz, score: shore49.score };
        }
      }
      if (bb) {
        lastLanding38 = { road: null, surface: "praia-seca-provada47",
          paved: true, distToPlaceM: Math.round(
            Math.hypot(bb.x - x, bb.z - z)) };
        // Nasce olhando p/ o mar (leste), não p/ a rua escura.
        return { x: bb.x, z: bb.z,
          faceYaw: Math.atan2(-1, 0) };
      }
    }
    const inLotOrGreen46 = (cx: number, cz: number): boolean =>
      surfaceAreas.some(({ area, minX, maxX, minZ, maxZ }) =>
        area.kind !== "beach" && area.kind !== "water" &&
        cx >= minX && cx <= maxX && cz >= minZ && cz <= maxZ &&
        pointInPolygon(cx, cz, area.polygon));
    const roadCenter46 = (cx: number, cz: number):
      { dist: number; half: number } => {
      let dist = Infinity, half = 0;
      const key = `${Math.floor(cx / SURFACE_CELL)},${Math.floor(cz / SURFACE_CELL)}`;
      for (const index of surfaceGrid.get(key) ?? []) {
        const seg = surfaceSegments[index];
        if (seg.pedestrian) continue;
        const d = Math.sqrt(segmentDistance2(cx, cz, seg));
        if (d < dist) { dist = d; half = seg.half; }
      }
      return { dist, half };
    };
    // Refino 57: copa de calçada colada no pouso ou no ponto de
    // câmera tampa a rua no quadro inicial (Encruzilhada: pouso
    // provado a 76 m do marco, tronco a 3,4 m do avatar e copa
    // a 8,9 m da câmera = ~50% da altura da tela, lida como
    // árvore da altura dos prédios). Spots determinísticos do
    // plantio (streets.ts), consultados antes de a fatia de
    // vegetação nascer no streaming — penalidade, não veto:
    // sem candidato livre, pousa mesmo assim.
    const treeSpots57 = streetTreeSpotsNear(
      world.roads, world.buildings, heightAt, x, z, 340);
    for (const seg of surfaceSegments) {
      const dx = seg.bx - seg.ax, dz = seg.bz - seg.az;
      const len2 = dx * dx + dz * dz;
      if (len2 < 9) continue;
      const tt0 = THREE.MathUtils.clamp(
        ((x - seg.ax) * dx + (z - seg.az) * dz) / len2, 0, 1);
      const len = Math.sqrt(len2);
      const ux = dx / len, uz = dz / len;
      const nx = -uz, nz = ux;
      if (Math.hypot(x - (seg.ax + dx * tt0),
          z - (seg.az + dz * tt0)) > 300) continue;
      const offsets = seg.pedestrian
        ? [0]
        : [1, -1].flatMap((side) => [0.65, 1.05].map((extra) =>
            side * (seg.half + Math.min(extra,
              Math.max(0.55, seg.walk - 0.2)))));
      for (const along of [0, -9, 9, -18, 18, -30, 30, -45, 45, -60, 60]) {
        const tt = THREE.MathUtils.clamp(tt0 + along / len, 0, 1);
        const px = seg.ax + dx * tt, pz = seg.az + dz * tt;
        for (const off of offsets) {
          const cx = px + nx * off, cz = pz + nz * off;
          const clear = clearance(cx, cz);
          const verdict = landingVerdict38({
            lateralM: off, halfM: seg.half, walkM: seg.walk,
            pedestrian: seg.pedestrian, namedRoad: !!seg.name,
            clearanceM: clear,
            distToPlaceM: Math.hypot(cx - x, cz - z),
            buildingsNear: buildingsNear(cx, cz),
          });
          const center = roadCenter46(cx, cz);
          const cam47 = cameraCheck47(cx, cz);
          const verdict47 = landingVerdict47({
            paved: verdict.paved,
            inBuilding: !!collision.buildingAt(cx, cz),
            inLotOrGreen: inLotOrGreen46(cx, cz),
            inWater: inWater47(cx, cz),
            terrainY: heightAt(cx, cz),
            roadCenterDistM: center.dist, roadHalfM: center.half,
            clearanceM: clear,
            cameraInBuilding: cam47.inBuilding,
            cameraClearM: cam47.clearM,
            viewBlocked: viewBlocked47(cx, cz),
            distToPlaceM: Math.hypot(cx - x, cz - z),
            namedRoad: !!seg.name, walkM: seg.walk,
          });
          // Refino 48: enterable pousa NA PORTA (<=6,5 m, Entrar
          // acionável), não no enquadramento de marco ~30 m que
          // deixava Prefeitura a 78 m e Mercado a 20 m.
          const door48 = doorMode48 ? doorLanding48({
            doorDistM: Math.hypot(cx - x, cz - z),
            inBuilding: !!collision.buildingAt(cx, cz),
            inLotOrGreen: inLotOrGreen46(cx, cz),
            inWater: inWater47(cx, cz), clearanceM: clear,
            cameraInBuilding: cam47.inBuilding,
            cameraClearM: cam47.clearM, paved: verdict.paved,
          }) : null;
          if (doorMode48 ? !door48!.accept : !verdict47.accept) continue;
          let totalScore = doorMode48
            ? door48!.score - Math.max(0, Math.hypot(cx - x, cz - z) - 3.8) * 60 + verdict.score * 0.1 // Refino 49: pouso dentro do raio do Entrar
            : verdict.score + verdict47.score;
          // Refino 57: penaliza copa a <9 m do avatar e a <10 m
          // do ponto de câmera (16 m atrás, rumo ao lugar).
          if (treeSpots57.length) {
            const dPlace57 = Math.hypot(x - cx, z - cz) || 1;
            const camX57 = cx - ((x - cx) / dPlace57) * 16;
            const camZ57 = cz - ((z - cz) / dPlace57) * 16;
            for (const tp of treeSpots57) {
              const dTree = Math.hypot(cx - tp.x, cz - tp.z);
              if (dTree < 9) totalScore -= (9 - dTree) * 14;
              const dCamTree = Math.hypot(camX57 - tp.x, camZ57 - tp.z);
              if (dCamTree < 10) totalScore -= (10 - dCamTree) * 10;
            }
          }
          if (!best || totalScore > best.score) {
            best = {
              x: cx, z: cz, score: totalScore,
              road: seg.name, surface: verdict.surface,
              // Refino 47: nasce olhando p/ o marco (enquadrar),
              // não ao longo da rua de costas p/ ele.
              faceYaw: Math.atan2(-(x - cx), -(z - cz)),
            };
          }
        }
      }
    }
    if (best) {
      lastLanding38 = {
        road: best.road, surface: best.surface,
        score: best.score,
        distToPlaceM: Math.round(Math.hypot(best.x - x, best.z - z)),
        paved: true,
      };
      return best;
    }
    // Refino 46: sem candidato provado perto, NUNCA pousa no
    // ponto cru (lote/parede/via); snap de calçada é o piso.
    const snapped = snapToStreet(x, z, 900);
    lastLanding38 = {
      road: null, surface: snapped ? "calcada-snap46" : "sem-via46",
      paved: !!snapped,
    };
    return snapped
      ? { x: snapped.x, z: snapped.z, faceYaw: camYaw }
      : { x: player.position.x, z: player.position.z, faceYaw: camYaw };
  };

  // Refino 18: carro alcançável provado. Uma única tentativa de
  // pose segura (offset fixo +14/+10) falhava em quadra densa e o
  // carro nascia/ficava inalcançável ou longe demais do avatar
  // (desktop 9+10). Agora tenta anéis de offsets ao redor do
  // pouso e só aceita pose segura a até 60 m; sem pose, devolve
  // false e quem chamou avisa — nunca empurra o carro p/ dentro
  // de parede.
  let lastCarBring37: unknown = null;
  const bringCarNearPlayer = (): boolean => {
    const px = player.position.x, pz = player.position.z;
    const distNow = Math.hypot(
      car.group.position.x - px, car.group.position.z - pz);
    if (distNow <= 45 &&
        !collision.buildingAt(car.group.position.x, car.group.position.z)) {
      return true;
    }
    // Refino 37: anéis mais largos + fallback provado. Só o
    // critério estrito falhava na Encruzilhada e o carro ficava
    // a 4.882 m (prova local 06); fallback exige footprint/
    // corredor/saída medidos e perto — nunca parede.
    for (const ring of [14, 22, 32, 44, 60, 78, 104, 138, 180]) {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const pose = findSafeCarSpawn(collision, surfaceSegments,
          px + Math.cos(a) * ring, pz + Math.sin(a) * ring, px, pz,
          surfaceY);
        if (!pose) continue;
        const verdict = acceptCarPose37({
          safe: pose.safe,
          footprintClearance: pose.footprintClearance,
          driveClearance: pose.driveClearance,
          forwardClearance: pose.forwardClearance,
          exitSafe: pose.exit.safe,
          distM: Math.hypot(pose.x - px, pose.z - pz),
        });
        lastCarBring37 = {
          ring, safe: pose.safe,
          footprint: Math.round(pose.footprintClearance * 100) / 100,
          drive: Math.round(pose.driveClearance * 100) / 100,
          forward: Math.round(pose.forwardClearance * 100) / 100,
          exitSafe: pose.exit.safe,
          exitClearance: Math.round(pose.exit.clearance * 100) / 100,
          distM: Math.round(Math.hypot(pose.x - px, pose.z - pz)),
          verdict: verdict.via, note: verdict.note,
        };
        const slope48 = Math.abs(
          heightAt(pose.x + Math.sin(pose.yaw) * 2,
            pose.z + Math.cos(pose.yaw) * 2) -
          heightAt(pose.x - Math.sin(pose.yaw) * 2,
            pose.z - Math.cos(pose.yaw) * 2));
        if (!carPose48({ safe: pose.safe, slopeM: slope48,
          nearCrossing: false, onSidewalk: false,
          distM: Math.hypot(pose.x - px, pose.z - pz) }).accept &&
          !verdict.accept) continue;
        if (!verdict.accept && !acceptCarPose47({
          safe: pose.safe,
          distM: Math.hypot(pose.x - px, pose.z - pz),
        })) continue;
        car.group.position.set(pose.x, 0, pose.z);
        car.group.rotation.y = pose.yaw;
        carSpeed = 0;
        carVel.x = 0; carVel.z = 0;
        settleCarOnWheels(true);
        resolvePlayerVsCar();
        player.position.y = surfaceY(player.position.x, player.position.z);
        return true;
      }
    }
    // Refino 47: sem vaga nos anéis (praia del Chifre), procura
    // pose segura nos segmentos de via real mais perto do pouso.
    const nearSegs = surfaceSegments
      .filter((seg) => !seg.pedestrian)
      .map((seg) => ({ seg, d: Math.sqrt(
        segmentDistance2(px, pz, seg)) }))
      .filter(({ d }) => d <= 650)
      .sort((a, b) => a.d - b.d).slice(0, 60);
    for (const { seg } of nearSegs) {
      for (const t of [0.5, 0.25, 0.75, 0.1, 0.9]) {
        const pose = findSafeCarSpawn(collision, surfaceSegments,
          seg.ax + (seg.bx - seg.ax) * t,
          seg.az + (seg.bz - seg.az) * t, px, pz, surfaceY);
        if (!pose || !acceptCarPose47({ safe: pose.safe,
          distM: Math.hypot(pose.x - px, pose.z - pz) })) continue;
        car.group.position.set(pose.x, 0, pose.z);
        car.group.rotation.y = pose.yaw;
        carSpeed = 0; carVel.x = 0; carVel.z = 0;
        settleCarOnWheels(true);
        lastCarBring37 = { via: "via-real-mais-perto47",
          distM: Math.round(Math.hypot(pose.x - px, pose.z - pz)) };
        return true;
      }
    }
    return false;
  };

  // Refino 37: rajada prioritária do entorno do pouso/aérea.
  const burstStreaming37 = (
    kind: StreamBoostKind37, focusX: number, focusZ: number,
  ): void => {
    const boost = streamBoost37(kind);
    streamBoostKind = kind;
    streamBoostUntilMs = performance.now() + boost.windowMs;
    processBackgroundBuild(
      boost.burstBackgroundMs, focusX, focusZ, 0, 0,
      kind === "aerea" ? "aerea" : "pe");
    buildingStream.update(
      new THREE.Vector3(focusX, player.position.y, focusZ),
      kind === "aerea" ? 1600 : 0, boost.burstStreamMs, 0, 0,
      kind === "aerea" ? "aerea" : "pe");
  };
  let lastHistoricSpawn: unknown = null;
  // Refino 44: contexto do pouso (nome do lugar não some nem
  // vira bairro vizinho) e limpeza do guia ao teleportar.
  let contextPlace44: { name: string; x: number; z: number } | null = null;
  let clearGuide44: (() => void) | null = null;
  let lastLanding44: unknown = null;
  const flyTo = (place: Place, distance = 16, _height = 0, yawDegrees?: number): void => {
    // Refino 44: teleporte invalida guia antigo (não mostra
    // "fora da rota 4,82 km" de rota anterior).
    clearGuide44?.();
    contextPlace44 = { name: place.name, x: place.x, z: place.z };
    if (inside) exitInterior();
    if (mode === "carro") exitCar();
    mode = "andar";
    controls.enabled = false;
    document.body.classList.remove("aerial-mode");
    refreshDaylight();
    aerialButton.classList.remove("active");
    aerialButton.setAttribute("aria-pressed", "false");
    const enterable = enterableForPlace(place);
    // Refino 46: porta NUNCA contorna o pouso provado (Mercado/
    // Prefeitura pousavam em gramado/meio da via e interior
    // ficava inalcançável). Pouso em calçada provada mirando a
    // porta; praia pousa em calçada/orla provada perto, não rua.
    {
      const tx = enterable ? enterable.door.x : place.x;
      const tz = enterable ? enterable.door.z : place.z;
      let target = safeSpawnPoint(tx, tz, !!enterable);
      if (enterable && Math.hypot(enterable.door.x - target.x,
          enterable.door.z - target.z) > 6.5) {
        // Sem calçada provada junto à porta: ponto direto fora da
        // fachada se livre (nunca dentro de planta/lote/água).
        const [ox48, oz48] = enterable.outward;
        for (const d48 of [3.2, 4.2, 5.2, 6.2]) {
          const cx48 = enterable.door.x + ox48 * d48;
          const cz48 = enterable.door.z + oz48 * d48;
          if (!collision.buildingAt(cx48, cz48)) {
            target = { x: cx48, z: cz48, faceYaw: camYaw };
            break;
          }
        }
      }
      player.position.set(target.x, 0, target.z);
      if (yawDegrees === undefined) {
        camYaw = enterable
          ? Math.atan2(-(enterable.door.x - target.x),
              -(enterable.door.z - target.z))
          : target.faceYaw;
        camPitch = Math.min(camPitch, 0.34);
      }
      camDist = THREE.MathUtils.clamp(Math.min(distance, 20), 6, 60);
      lastLanding44 = { place: place.name,
        via: enterable ? "porta-entrar-acionavel48"
          : "calcada-provada46",
        doorDistM: enterable ? Math.round(Math.hypot(
          enterable.door.x - target.x,
          enterable.door.z - target.z)) : null };
    }
    // Refino 46: se ainda cair em planta (derivado), repete o
    // pouso provado — espiral p/ qualquer ponto livre acabou.
    if (collision.buildingAt(player.position.x, player.position.z)) {
      const again = safeSpawnPoint(place.x, place.z);
      player.position.set(again.x, 0, again.z);
      // Refino 57: enquadramento segue o pouso real, não o yaw
      // da porta descartada (Encruzilhada: yaw da porta aplicado
      // a 76 m dela punha a copa da calçada no primeiro plano).
      if (yawDegrees === undefined) camYaw = again.faceYaw;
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
    // Se o enquadramento nasce espremido (parede/laje atrás),
    // gira a câmera em torno do avatar até achar distância livre,
    // sem subir o pitch (câmera alta era o sintoma nos Aflitos).
    // Refino 57: enterable que NÃO pousou na porta (>6,5 m)
    // também gira — o enquadramento de porta não vale a 76 m.
    if (yawDegrees === undefined && (!enterable ||
        Math.hypot(player.position.x - enterable.door.x,
          player.position.z - enterable.door.z) > 6.5)) {
      let bestYaw = camYaw;
      let bestDist = safeCameraDist(focus, dir, camDist);
      for (const off of [-0.5, 0.5, -1.0, 1.0, -1.6, 1.6, Math.PI]) {
        const yaw = camYaw + off;
        const d2 = new THREE.Vector3(
          Math.sin(yaw) * Math.cos(camPitch),
          Math.sin(camPitch),
          Math.cos(yaw) * Math.cos(camPitch),
        );
        const safe = safeCameraDist(focus, d2, camDist);
        if (safe > bestDist + 1.5) { bestDist = safe; bestYaw = yaw; }
      }
      if (bestYaw !== camYaw) {
        camYaw = bestYaw;
        dir.set(
          Math.sin(camYaw) * Math.cos(camPitch),
          Math.sin(camPitch),
          Math.cos(camYaw) * Math.cos(camPitch),
        );
        camera.position.copy(focus)
          .addScaledVector(dir, safeCameraDist(focus, dir, camDist));
        player.rotation.y = Math.atan2(-Math.sin(camYaw), -Math.cos(camYaw));
      }
    }
    const cameraFloor = surfaceY(camera.position.x, camera.position.z) + 0.7;
    if (camera.position.y < cameraFloor) camera.position.y = cameraFloor;
    camera.lookAt(player.position.x, player.position.y + 1.75, player.position.z);
    // Refino 16 (P1): teleporte não abandona o carro — ele vem
    // p/ a via real mais perto do pouso, alinhado, com corredor
    // de saída provado (mesma regra do spawn). Sem pose segura,
    // o carro fica onde estava e o guia avisa (nunca preso novo).
    {
      if (!bringCarNearPlayer() &&
          Math.hypot(car.group.position.x - player.position.x,
          car.group.position.z - player.position.z) > 120) {
        showInteractGuide(
          "Seu carro ficou onde estava: sem vaga segura provada " +
          "perto daqui. A pill do carro mostra distância/direção.");
      }
    }
    // Refino 37: entorno do pouso entra já (ruas/prédios do
    // eixo), sem plano vazio esperando fatias por quadro.
    // Refino 44: carro perto mas fora de quadro atrás da
    // câmera gira o enquadramento p/ incluí-lo sem perder o lugar.
    {
      const cdx = car.group.position.x - player.position.x;
      const cdz = car.group.position.z - player.position.z;
      const cDist = Math.hypot(cdx, cdz);
      const beachLanding50 = (lastLanding38 as { surface?: string } | null)
        ?.surface === "praia-seca-provada47";
      if (!beachLanding50 && cDist > 6 && cDist <= 42 && yawDegrees === undefined) {
        const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw);
        const dot = (cdx * fx + cdz * fz) / (cDist || 1);
        if (dot < 0.25) {
          const carYaw = Math.atan2(-cdx, -cdz);
          let diff = carYaw - camYaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          camYaw += diff * 0.72;
          camDist = Math.max(camDist, 15);
          const focus44 = player.position.clone(); focus44.y += 1.75;
          const dir44 = new THREE.Vector3(
            Math.sin(camYaw) * Math.cos(camPitch), Math.sin(camPitch),
            Math.cos(camYaw) * Math.cos(camPitch));
          camera.position.copy(focus44).addScaledVector(
            dir44, safeCameraDist(focus44, dir44, camDist));
          camera.lookAt(focus44);
          player.rotation.y = Math.atan2(-Math.sin(camYaw), -Math.cos(camYaw));
        }
      }
    }
    burstStreaming37("teleporte", player.position.x, player.position.z);
    // Contexto do atalho: nome do lugar + via real mais perto,
    // p/ pouso não ler como "bairro errado/de costas" (Aflitos
    // exibindo Espinheiro era rótulo vizinho sem contexto).
    {
      let nearestRoad: string | null = null;
      let nearestRoadDist = Infinity;
      for (const seg of surfaceSegments) {
        if (!seg.name || seg.pedestrian) continue;
        const d = Math.sqrt(segmentDistance2(
          player.position.x, player.position.z, seg));
        if (d < nearestRoadDist) {
          nearestRoadDist = d;
          nearestRoad = seg.name;
        }
      }
      // Refino 19: pouso em nó do Centro Histórico mostra o
      // contexto do lugar e nasce olhando p/ o marco/porta/rua/
      // ladeira (rumo do núcleo puro), não de costas p/ o ponto.
      const historicKind = classifyHistoricPlace(place) ??
        historicNodes19.find((n) =>
          Math.hypot(n.x - place.x, n.z - place.z) < 60)?.kind ??
        null;
      if (historicKind && yawDegrees === undefined) {
        let roadDir: [number, number] | null = null;
        let uphillDir: [number, number] | null = null;
        let bestSegDist = Infinity;
        for (const seg of surfaceSegments) {
          if (seg.pedestrian) continue;
          const d = Math.sqrt(segmentDistance2(
            player.position.x, player.position.z, seg));
          if (d >= bestSegDist) continue;
          bestSegDist = d;
          const dx = seg.bx - seg.ax, dz = seg.bz - seg.az;
          const len = Math.hypot(dx, dz) || 1;
          roadDir = [dx / len, dz / len];
          const rise = heightAt(seg.bx, seg.bz) -
            heightAt(seg.ax, seg.az);
          uphillDir = rise >= 0 ? roadDir
            : [-roadDir[0], -roadDir[1]];
        }
        const yaw19 = historicSpawnYaw({
          kind: historicKind,
          fromX: player.position.x, fromZ: player.position.z,
          nodeX: place.x, nodeZ: place.z,
          roadDir, uphillDir,
        });
        // camYaw é o rumo da câmera atrás do avatar: frente do
        // avatar = rumo histórico desejado.
        camYaw = Math.atan2(-Math.sin(yaw19), -Math.cos(yaw19));
        player.rotation.y = yaw19;
        const focus19 = player.position.clone();
        focus19.y += 1.75;
        const dir19 = new THREE.Vector3(
          Math.sin(camYaw) * Math.cos(camPitch),
          Math.sin(camPitch),
          Math.cos(camYaw) * Math.cos(camPitch),
        );
        camera.position.copy(focus19).addScaledVector(
          dir19, safeCameraDist(focus19, dir19, camDist));
        const floor19 = surfaceY(
          camera.position.x, camera.position.z) + 0.7;
        if (camera.position.y < floor19) camera.position.y = floor19;
        camera.lookAt(focus19);
        streetEl.textContent =
          `${place.name} · ${historicContext(historicKind).context}`;
        lastHistoricSpawn = {
          kind: historicKind, name: place.name,
          yawDeg: Math.round(THREE.MathUtils.radToDeg(yaw19)),
          context: historicContext(historicKind).context,
        };
      } else {
        streetEl.textContent = nearestRoad && nearestRoadDist < 90
          ? `${place.name} · ${nearestRoad}` : place.name;
      }
    }
    // Refino 17 (atalho vazio): tráfego/pedestre reposicionados
    // nas faixas de chegada e sinalização selecionada já no
    // pouso — antes tudo nascia a 50–215 m e a placa só entrava
    // no próximo ciclo do pool, rua morta ao chegar.
    life.reseed(player.position.x, player.position.z);
    signage.update(
      0, player.position.x, player.position.z, performance.now() / 1000);
    document.querySelectorAll<HTMLButtonElement>("#landmarks button")
      .forEach((button) => {
        const active = button.dataset.placeName === place.name;
        button.classList.toggle("active", active);
        button.setAttribute("aria-current", active ? "true" : "false");
        if (active) {
          button.scrollIntoView(
            { block: "nearest", inline: "center", behavior: "smooth" });
        }
      });
  };

  const nav = document.querySelector<HTMLElement>("#landmarks")!;
  // Refino 17 (chips inconsistentes): chip mostra nome +
  // distância viva e estado ativo do pouso; antes era só nome,
  // sem relação com onde o avatar está nem com o minimapa.
  const chipDistances: { place: Place; el: HTMLElement }[] = [];
  for (const place of world.landmarks) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.placeName = place.name;
    const nameEl = document.createElement("span");
    nameEl.className = "chip-name";
    nameEl.textContent = place.name;
    const distEl = document.createElement("span");
    distEl.className = "chip-dist";
    button.append(nameEl, distEl);
    button.addEventListener("click", () => flyTo(place));
    nav.appendChild(button);
    chipDistances.push({ place, el: distEl });
  }
  let lastChipDistAt = 0;
  const updateChipDistances = (now: number): void => {
    if (now - lastChipDistAt < 900) return;
    lastChipDistAt = now;
    for (const { place, el } of chipDistances) {
      const dist = Math.hypot(
        place.x - player.position.x, place.z - player.position.z);
      el.textContent = dist < 950
        ? `${Math.round(dist)} m`
        : `${(dist / 1000).toFixed(1).replace(".", ",")} km`;
    }
  };
  // Refino 11: fileira de atalhos transbordava sem indicar que
  // rola. Classes can-scroll-left/right ligam o desbotamento da
  // borda (CSS) so do lado que ainda tem conteudo.
  const updateLandmarkScrollHints = (): void => {
    const maxScroll = nav.scrollWidth - nav.clientWidth;
    nav.classList.toggle("can-scroll-left", nav.scrollLeft > 4);
    nav.classList.toggle(
      "can-scroll-right", maxScroll > 4 && nav.scrollLeft < maxScroll - 4);
  };
  nav.addEventListener("scroll", updateLandmarkScrollHints,
    { passive: true });
  window.addEventListener("resize", updateLandmarkScrollHints);
  requestAnimationFrame(updateLandmarkScrollHints);
  // Painel cortava "Como jogar" sem sinal de rolagem: dica fixa
  // no rodape do painel enquanto houver conteudo abaixo.
  const panelEl = document.querySelector<HTMLElement>("#panel")!;
  const panelScrollHint = document.createElement("div");
  panelScrollHint.id = "panel-scroll-hint";
  panelScrollHint.textContent = "Role para ver mais ↓";
  panelScrollHint.hidden = true;
  panelEl.appendChild(panelScrollHint);
  const updatePanelScrollHint = (): void => {
    panelScrollHint.hidden = !(
      panelEl.scrollHeight > panelEl.clientHeight + 8 &&
      panelEl.scrollTop < panelEl.scrollHeight - panelEl.clientHeight - 8);
  };
  panelEl.addEventListener("scroll", updatePanelScrollHint,
    { passive: true });
  window.addEventListener("resize", updatePanelScrollHint);
  helpDetails.addEventListener("toggle", updatePanelScrollHint);
  requestAnimationFrame(updatePanelScrollHint);

  // Busca por marcos, pontos reais e ruas nomeadas.
  // Refino 17 (Enter sem sugestão/teleporte): antes só o texto
  // exato do datalist no evento change teleportava — sem marco
  // na lista, sem acento normalizado, sem sugestão própria e
  // Enter com texto parcial não fazia nada. Agora lista própria
  // ranqueada (rankSearchCandidates), teclado ↑/↓/Enter/Esc,
  // Enter escolhe o destacado ou o melhor palpite, e sem
  // resultado avisa em vez de silêncio.
  interface SearchEntry extends Place { rank: number }
  const searchEntries: SearchEntry[] = [];
  const seenSearch = new Set<string>();
  const addSearchEntry = (entry: SearchEntry): void => {
    const key = normalizeSearchText(entry.name);
    if (!key || seenSearch.has(key)) return;
    seenSearch.add(key);
    searchEntries.push(entry);
  };
  for (const place of world.landmarks) {
    addSearchEntry({ ...place, rank: 0 });
  }
  for (const poi of world.pois) {
    // Refino 46: alias provado pelo dado (Convento São Bento
    // existe; "São Bento"/"Mosteiro" não encontrava).
    for (const alias of searchAlias46(poi.name))
      addSearchEntry({ ...poi, name: alias, rank: 1 });
    // Sem nome no OSM se repete: desambigua pelo endereço.
    let label = poi.name;
    if (seenSearch.has(normalizeSearchText(label))) {
      label = `${poi.name} — ${poi.address ?? `${poi.lat.toFixed(4)}, ${poi.lon.toFixed(4)}`}`;
    }
    addSearchEntry({ ...poi, name: label, rank: 1 });
  }
  for (const road of world.roads) {
    if (!road.name) continue;
    const mid = road.points[Math.floor(road.points.length / 2)];
    addSearchEntry({
      name: road.name, x: mid[0], y: mid[1], z: mid[2],
      lat: 0, lon: 0, rank: 2,
    });
  }
  const search = document.querySelector<HTMLInputElement>("#search")!;
  search.removeAttribute("list");
  search.setAttribute("role", "combobox");
  search.setAttribute("aria-expanded", "false");
  search.setAttribute("aria-controls", "search-suggestions");
  search.setAttribute("aria-autocomplete", "list");
  const suggestionBox = document.createElement("div");
  suggestionBox.id = "search-suggestions";
  suggestionBox.setAttribute("role", "listbox");
  suggestionBox.hidden = true;
  search.insertAdjacentElement("afterend", suggestionBox);
  const searchNote = document.createElement("p");
  searchNote.id = "search-note";
  searchNote.hidden = true;
  suggestionBox.insertAdjacentElement("afterend", searchNote);
  let suggestions: SearchEntry[] = [];
  let highlighted = -1;
  const hideSuggestions = (): void => {
    suggestionBox.hidden = true;
    search.setAttribute("aria-expanded", "false");
    highlighted = -1;
  };
  const goToSearchEntry = (entry: SearchEntry): void => {
    search.value = entry.name;
    searchNote.hidden = true;
    hideSuggestions();
    flyTo(entry, entry.rank === 2 ? 60 : 16);
    setPanelOpen(false); // Refino 53: sidebar fecha em qualquer tamanho
  };
  const renderSuggestions = (): void => {
    suggestions = dedupeSearch48(rankSearchCandidates(
      searchEntries, search.value, REFINO17_CAPS.searchSuggestions + 6),
      normalizeSearchText).slice(0, REFINO17_CAPS.searchSuggestions);
    highlighted = suggestions.length ? 0 : -1;
    suggestionBox.replaceChildren();
    suggestions.forEach((entry, index) => {
      const option = document.createElement("button");
      option.type = "button";
      option.className = "search-option";
      option.setAttribute("role", "option");
      option.setAttribute("aria-selected", String(index === highlighted));
      if (index === highlighted) option.classList.add("active");
      const kind = entry.rank === 0 ? "Marco"
        : entry.rank === 2 ? "Rua" : "Ponto";
      const dist = Math.hypot(
        entry.x - player.position.x, entry.z - player.position.z);
      option.textContent = `${entry.name} · ${kind} · ` +
        (dist < 950 ? `${Math.round(dist)} m`
          : `${(dist / 1000).toFixed(1).replace(".", ",")} km`);
      option.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        goToSearchEntry(entry);
      });
      suggestionBox.appendChild(option);
    });
    suggestionBox.hidden = suggestions.length === 0;
    search.setAttribute(
      "aria-expanded", String(suggestions.length > 0));
    searchNote.hidden = !(search.value.trim().length >= 2 &&
      suggestions.length === 0);
    if (!searchNote.hidden) {
      searchNote.textContent =
        "Nada encontrado com esse nome no mapa. " +
        "Tente parte do nome, sem acento.";
    }
  };
  const moveHighlight = (delta: number): void => {
    if (!suggestions.length) return;
    highlighted = (highlighted + delta + suggestions.length) %
      suggestions.length;
    [...suggestionBox.children].forEach((child, index) => {
      child.classList.toggle("active", index === highlighted);
      child.setAttribute("aria-selected", String(index === highlighted));
    });
  };
  search.addEventListener("input", renderSuggestions);
  search.addEventListener("focus", () => {
    if (search.value.trim()) renderSuggestions();
  });
  search.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (suggestionBox.hidden) renderSuggestions();
      else moveHighlight(1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      moveHighlight(-1);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const entry = suggestions[highlighted] ??
        rankSearchCandidates(searchEntries, search.value, 1)[0];
      if (entry) goToSearchEntry(entry);
      else renderSuggestions(); // mostra o aviso de nada encontrado
    } else if (event.key === "Escape") {
      hideSuggestions();
    }
  });
  search.addEventListener("blur", () => {
    // pointerdown da opção já tratou o clique; blur só fecha.
    window.setTimeout(hideSuggestions, 120);
  });

  // Refino 29: rota a pé/carro sobre o grafo das vias locais.
  // Grafo nasce sob demanda (primeiro cálculo) e fica em cache;
  // linha/marcadores são 3 draws substituídos a cada rota.
  const routeOrigin29El =
    document.querySelector<HTMLInputElement>("#route-origin29")!;
  const routeDestination29El =
    document.querySelector<HTMLInputElement>("#route-destination29")!;
  const routeOutput29El =
    document.querySelector<HTMLOutputElement>("#route-output29")!;
  const routeWalk29El =
    document.querySelector<HTMLButtonElement>("#route-walk29")!;
  const routeCar29El =
    document.querySelector<HTMLButtonElement>("#route-car29")!;
  let routeMode29: RouteMode29 = "pe";
  const routeGroup29 = new THREE.Group();
  routeGroup29.name = "route29";
  scene.add(routeGroup29);
  const clearRoute29 = (message?: string): void => {
    lastRoute29 = null;
    routeGuide31 = null; guideState31 = null;
    guideProgress31 = 0; guideOffSince31 = null;
    const guideEl31 = document.querySelector<HTMLElement>("#route-guide31");
    if (guideEl31) guideEl31.hidden = true;
    for (const child of [...routeGroup29.children]) {
      routeGroup29.remove(child);
      const mesh = child as THREE.Mesh;
      mesh.geometry?.dispose();
      const material = mesh.material as THREE.Material | THREE.Material[];
      if (Array.isArray(material)) material.forEach((m) => m.dispose());
      else material?.dispose();
    }
    if (message) routeOutput29El.textContent = message;
  };
  clearGuide44 = () => {
    if (routeGuide31) clearRoute29(
      "Guia limpo ao teleportar. Calcule a rota daqui p/ seguir.");
  };
  const setRouteMode29 = (mode29: RouteMode29): void => {
    routeMode29 = mode29;
    routeWalk29El.setAttribute("aria-pressed", String(mode29 === "pe"));
    routeCar29El.setAttribute("aria-pressed", String(mode29 === "carro"));
  };
  routeWalk29El.addEventListener("click", () => setRouteMode29("pe"));
  routeCar29El.addEventListener("click", () => setRouteMode29("carro"));
  document.querySelector<HTMLButtonElement>("#route-clear29")!
    .addEventListener("click", () => clearRoute29(
      "Rota limpa. Escolha o destino para calcular pelas vias do dado."));
  const resolveRoutePlace29 = (
    text: string,
  ): { name: string; x: number; z: number } | null => {
    const normalized = normalizeSearchText(text);
    if (!normalized || normalized === "minha posicao" ||
        normalized === "eu" || normalized === "aqui") {
      const origin = routeMode29 === "carro"
        ? car.group.position : player.position;
      return {
        name: routeMode29 === "carro" ? "Seu carro" : "Minha posição",
        x: origin.x, z: origin.z,
      };
    }
    const entry = rankSearchCandidates(searchEntries, text, 1)[0];
    return entry ? { name: entry.name, x: entry.x, z: entry.z } : null;
  };
  const formatDistance29 = (meters: number): string => meters < 950
    ? `${Math.round(meters)} m`
    : `${(meters / 1000).toFixed(2).replace(".", ",")} km`;
  const calculateRoute29 = (recalculated31 = false): void => {
    const origin = resolveRoutePlace29(routeOrigin29El.value);
    const destination = resolveRoutePlace29(routeDestination29El.value);
    if (!origin || !destination ||
        normalizeSearchText(routeDestination29El.value) === "") {
      routeOutput29El.textContent =
        "Não encontrei esse destino no mapa carregado. " +
        "Tente parte do nome, sem acento; nenhuma rota foi inventada.";
      return;
    }
    if (!routeGraph29) {
      const started = performance.now();
      routeGraph29 = buildRouteGraph29(world.roads);
      routeGraphBuildMs29 = Math.round(performance.now() - started);
    }
    const weatherFx = weatherEffects25(weather25, { hour: daylight.hour });
    const result = findRoute29(
      routeGraph29, origin, destination, routeMode29, {
        speedScale: routeMode29 === "carro"
          ? weatherFx.trafficSpeedScale : weatherFx.pedestrianScale,
      });
    lastRoute29 = result;
    clearRoute29();
    lastRoute29 = result;
    guideDestination31 = destination;
    if (!result.found) {
      routeOutput29El.textContent =
        `${origin.name} → ${destination.name}: ${result.durationLabel} ` +
        result.note;
      return;
    }
    routeGuide31 = buildRouteGuide31(
      result.points, routeMode29, destination.name);
    guideProgress31 = 0; guideOffSince31 = null;
    if (recalculated31) guideLastRecalc31 = performance.now();
    const curvePoints = result.points.map((point) =>
      new THREE.Vector3(
        point.x, surfaceY(point.x, point.z) + ROUTE44.liftM, point.z));
    if (curvePoints.length >= 2) {
      const path = new THREE.CurvePath<THREE.Vector3>();
      for (let i = 0; i < curvePoints.length - 1; i++) {
        path.add(new THREE.LineCurve3(curvePoints[i], curvePoints[i + 1]));
      }
      const tube = new THREE.Mesh(
        new THREE.TubeGeometry(
          path, Math.min(ROUTE44.tubeSegmentsMax, Math.max(24, curvePoints.length * 3)),
          ROUTE44.tubeRadiusM, 5, false),
        new THREE.MeshBasicMaterial({
          color: 0xff7a1a, transparent: true, opacity: 0.9,
          depthTest: ROUTE44.depthTest,
        }),
      );
      tube.name = "route-line29";
      tube.renderOrder = 20;
      tube.frustumCulled = false;
      routeGroup29.add(tube);
      for (const [point, color, name] of [
        [curvePoints[0], 0x1f9d55, "route-origin29"],
        [curvePoints[curvePoints.length - 1], 0xd92b2b,
          "route-destination29"],
      ] as const) {
        // Refino 44: anel plano no chão, não esfera gigante.
        const marker = new THREE.Mesh(
          new THREE.RingGeometry(ROUTE44.markerRadiusM,
            ROUTE44.ringRadiusM, 28),
          new THREE.MeshBasicMaterial({
            color, transparent: true, opacity: 0.95,
            depthTest: ROUTE44.depthTest, side: THREE.DoubleSide,
          }),
        );
        marker.rotation.x = -Math.PI / 2;
        marker.name = name;
        marker.position.copy(point).y += 0.04;
        marker.renderOrder = 21;
        marker.frustumCulled = false;
        routeGroup29.add(marker);
      }
    }
    const streetsText = result.streets.length
      ? result.streets.slice(0, 8)
          .map((street) =>
            `${street.name} (${formatDistance29(street.distanceM)})`)
          .join(" → ")
      : "vias sem nome no dado";
    const stepsText = result.steps.slice(0, 8)
      .map((step, index) =>
        `${index + 1}. ${step.instruction} · ` +
        formatDistance29(step.distanceM))
      .join("\n");
    routeOutput29El.textContent =
      `${origin.name} → ${destination.name} ` +
      `(${routeMode29 === "pe" ? "a pé" : "de carro"}): ` +
      `${formatDistance29(result.distanceM)} · ${result.durationLabel}.\n` +
      `Pelas vias: ${streetsText}.\n${stepsText}\n` +
      `Acesso até a via: ${formatDistance29(result.accessDistanceM)} ` +
      `(declarado à parte). ${result.speedAssumption}. ${result.note}` +
      (recalculated31
        ? "\nRota recalculada da sua posição pelas vias do dado."
        : "\nGuia ativo: siga a seta no topo; fora da linha, " +
          "o recálculo é pelas vias do dado, sem atalho.");
  };
  document.querySelector<HTMLButtonElement>("#route-calc29")!
    .addEventListener("click", () => calculateRoute29());
  routeDestination29El.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      calculateRoute29();
    }
  });
  routeOrigin29El.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      calculateRoute29();
    }
  });

  // Refino 31: cartão-guia (seta/manobra/restante/bússola),
  // legenda acessível e recálculo honesto com histerese/cooldown.
  const guideEl31 = document.querySelector<HTMLElement>("#route-guide31")!;
  const guideArrow31 = document.querySelector<HTMLElement>("#route-guide-arrow31")!;
  const guideText31 = document.querySelector<HTMLElement>("#route-guide-text31")!;
  const guideMeta31 = document.querySelector<HTMLElement>("#route-guide-meta31")!;
  const updateGuide31 = (now: number): void => {
    if (!routeGuide31) { guideEl31.hidden = true; return; }
    if (now - guideLastUpdate31 < 250) return;
    guideLastUpdate31 = now;
    const pos = routeGuide31.mode === "carro"
      ? car.group.position : player.position;
    const headingDeg = mode === "carro"
      ? ((Math.atan2(Math.sin(car.group.rotation.y),
          Math.cos(car.group.rotation.y)) * 180 / Math.PI) + 360) % 360
      : ((Math.atan2(-Math.sin(camYaw), Math.cos(camYaw)) *
          180 / Math.PI) + 360) % 360;
    // Rumo do avatar/carro no mundo: frente = (sin yaw, cos yaw)
    // com z sul; converte p/ rumo geográfico do guia.
    const worldHeading31 = routeGuide31.mode === "carro"
      ? (Math.atan2(Math.sin(car.group.rotation.y),
          -Math.cos(car.group.rotation.y)) * 180 / Math.PI + 360) % 360
      : headingDeg;
    const state = advanceGuide31(routeGuide31, pos, {
      headingDeg: worldHeading31, previousProgressM: guideProgress31,
      offRouteSinceMs: guideOffSince31, nowMs: now,
      lastRecalculateMs: guideLastRecalc31,
      // Refino 48: ETA do guia = mesma velocidade declarada do
      // painel (antes velocidade instantânea divergia ≈1×≈2 min).
      speedKmh: routeGuide31.mode === "carro" ? 18 : 4.6,
    });
    guideState31 = state;
    guideProgress31 = state.progressM;
    if (state.status === "fora-da-rota") {
      if (guideOffSince31 === null) guideOffSince31 = now;
    } else guideOffSince31 = null;
    const layout = guideHudLayout31(window.innerWidth, window.innerHeight, {
      largeTargets: accessibility23.largeTargets,
    });
    guideEl31.hidden = false;
    guideEl31.style.width = `${layout.widthPx}px`;
    guideEl31.style.left = `${layout.leftPx}px`;
    guideEl31.style.top = `${layout.topPx}px`;
    guideEl31.style.minHeight = `${layout.minHeightPx}px`;
    guideArrow31.textContent = state.arrow;
    guideArrow31.style.transform =
      `rotate(${state.arrowRelativeRad}rad)`;
    guideText31.textContent = state.instruction;
    guideMeta31.textContent =
      `Restam ${state.remainingM >= 950
        ? `${(state.remainingM / 1000).toFixed(2).replace(".", ",")} km`
        : `${Math.round(state.remainingM)} m`} · ≈ ${state.etaMin ?? "—"} min ` +
      `(estimativa) · rumo ${state.cardinal} ${state.bearingDeg}°`;
    if (accessibility23.captions) captions23El.textContent = state.caption;
    if (state.shouldRecalculate && guideDestination31) {
      guideLastRecalc31 = now;
      routeOrigin29El.value = "Minha posição";
      routeDestination29El.value = guideDestination31.name;
      calculateRoute29(true);
    }
    if (state.status === "chegou") {
      guideMeta31.textContent =
        `Chegada em ${routeGuide31.destinationName}. ` +
        "Limpe a rota no painel quando quiser.";
    }
  };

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
  // Refino 21: escada mapeado→presença→conectado→experiência como
  // modelo local + demonstração desligada por padrão (sem rede,
  // sem gravar nada). Aceite/integração/conteúdo reais acontecem
  // fora da demo; o painel só mostra a prévia do que falta.
  const pointPanel = document.querySelector<HTMLElement>("#point-panel")!;
  const pointNote = document.querySelector<HTMLParagraphElement>("#point-note")!;
  const presence21Stages =
    document.querySelector<HTMLOListElement>("#presence21-stages")!;
  const presence21Status =
    document.querySelector<HTMLElement>("#presence21-status")!;
  const presence21Missing =
    document.querySelector<HTMLUListElement>("#presence21-missing")!;
  const presence21Demo =
    document.querySelector<HTMLButtonElement>("#presence21-demo")!;
  const renderPresence21 = (): void => {
    if (!presence21) return;
    const preview = presencePreview21(presence21);
    presence21Stages.replaceChildren();
    PRESENCE_STAGES21.forEach((stage, i) => {
      const li = document.createElement("li");
      li.textContent = stage.label;
      li.title = stage.description;
      li.className = i < preview.stageIndex ? "done"
        : i === preview.stageIndex ? "current" : "todo";
      if (i === preview.stageIndex) li.setAttribute("aria-current", "step");
      presence21Stages.appendChild(li);
    });
    presence21Status.textContent =
      `Estado atual: ${preview.stageLabel}. ${preview.honestLabel}`;
    presence21Missing.replaceChildren();
    if (!preview.missing.length) {
      const li = document.createElement("li");
      li.textContent = "Nada no modelo; operação real depende da " +
        "integração autorizada fora desta versão local.";
      presence21Missing.appendChild(li);
    }
    for (const item of preview.missing) {
      const li = document.createElement("li");
      li.textContent = item.label;
      presence21Missing.appendChild(li);
    }
    presence21Demo.setAttribute(
      "aria-pressed", String(preview.localDemoEnabled));
    presence21Demo.textContent = preview.localDemoEnabled
      ? "Demonstração local: ligada (só teste)"
      : "Demonstração local: desligada";
  };
  const interiorFlow29El =
    document.querySelector<HTMLParagraphElement>("#interior-flow29")!;
  const interiorAttendant29El =
    document.querySelector<HTMLParagraphElement>("#interior-attendant29")!;
  const queueOutput29El =
    document.querySelector<HTMLOutputElement>("#queue-output29")!;
  const queueButtons29 = [
    document.querySelector<HTMLButtonElement>("#queue-ticket29")!,
    document.querySelector<HTMLButtonElement>("#queue-call29")!,
    document.querySelector<HTMLButtonElement>("#queue-done29")!,
  ];
  const renderInterior29 = (message?: string): void => {
    const service = interiorService29(interior29Kind);
    const demo = presence21?.localDemoEnabled ?? false;
    queue29 = { ...queue29, enabled: demo };
    interiorFlow29El.textContent =
      `Fluxo genérico: ${service.flow.join(" → ")}. ` +
      `${service.queuePolicy} Acessibilidade: ` +
      `${service.accessibility.join(", ")}. ${service.privacy}`;
    interiorAttendant29El.textContent =
      attendantDialogue29(interior29Kind, demo, attendantStep29).line;
    // Refino 32: zonas/mobiliário/wayfinding por tipologia +
    // fila encenada coerente com horário/clima simulados.
    const detail32 = interiorDetail32(interior29Kind);
    const queue32 = queueScene32({
      kind: interior29Kind, hour: daylight.hour,
      weather: weather25.kind, demoEnabled: demo,
      waiting: queue29.waiting, serving: queue29.serving,
    });
    document.querySelector<HTMLElement>("#interior-detail32")!.textContent =
      `Zonas genéricas: ${detail32.zones.map((z) =>
        `${z.name} (${z.furniture.join(", ")})`).join(" · ")}. ` +
      `Orientação: ${detail32.wayfinding.join(", ")}. ` +
      `Posto do atendente: ${detail32.attendantPost}. ` +
      `Fila (simulação): ${queue32.posture}; ` +
      `${queue32.visiblePeople} pessoa(s) encenada(s) na demo. ` +
      `${queue32.attendantLine} ${detail32.note} ` +
      // Refino 39: jornada detalhada por zonas + fila física.
      `Jornada genérica: ${interiorJourney39(interior29Kind).steps
        .map((st) => `${st.zone} — visitante: ${st.visitor}; ` +
          `atendente: ${st.attendant} (folga ${st.clearanceM} m; ` +
          `${st.collision})`).join(" · ")}. ` +
      `${queuePositions39({ demoEnabled: demo,
        waiting: queue29.waiting }).note}`;
    for (const button of queueButtons29) button.disabled = !demo;
    if (message !== undefined) queueOutput29El.textContent = message;
    else if (!demo) {
      queueOutput29El.textContent =
        "Fila demonstrativa desligada: sem aceite, nenhuma senha é emitida.";
    } else {
      queueOutput29El.textContent = queue29.myTicket
        ? `Sua senha genérica da demo: ${queue29.myTicket}. ` +
          `Aguardando: ${queue29.waiting}; chamando: ${queue29.serving}.`
        : `Demonstração local ligada. Aguardando: ${queue29.waiting}; ` +
          `chamando: ${queue29.serving}. Nada é registrado.`;
    }
  };
  const runQueueAction29 = (
    action: "pegar-senha" | "chamar-proxima" | "concluir",
  ): void => {
    const result = queueAction29(queue29, action);
    queue29 = result.queue;
    attendantStep29++;
    renderInterior29(
      result.message + (result.waitEstimateMin !== null
        ? ` Espera demonstrativa ≈ ${result.waitEstimateMin} min ` +
          "(estimativa da demo, não fila real)."
        : ""));
  };
  queueButtons29[0].addEventListener("click", () =>
    runQueueAction29("pegar-senha"));
  queueButtons29[1].addEventListener("click", () =>
    runQueueAction29("chamar-proxima"));
  queueButtons29[2].addEventListener("click", () =>
    runQueueAction29("concluir"));
  presence21Demo.addEventListener("click", () => {
    if (!presence21) return;
    // Só alterna a flag local: sem rede, sem storage, sem aceite.
    presence21 = transitionPresence21(presence21, {
      type: presence21.localDemoEnabled
        ? "desligar-demo-local" : "ligar-demo-local",
    }).presence;
    attendantStep29++;
    renderPresence21();
    renderInterior29();
    pointNote.hidden = false;
    pointNote.textContent = presence21.localDemoEnabled
      ? "Demonstração local ligada só neste aparelho: fale com o " +
        "balcão (E ou botão Balcão) p/ ensaiar o atendimento. " +
        "Nada foi enviado, gravado ou ativado de verdade."
      : "Demonstração local desligada. O ponto segue sem aceite: " +
        "sem catálogo, preço, pedido, protocolo ou agendamento.";
  });
  document.querySelector<HTMLButtonElement>("#point-close")!
    .addEventListener("click", () => { pointPanel.hidden = true; });
  document.querySelector<HTMLButtonElement>("#point-activate")!
    .addEventListener("click", () => {
      // Prévia do que falta (modelo local): nada é enviado/gravado.
      pointNote.hidden = false;
      pointNote.textContent = presence21
        ? `${presencePreview21(presence21).nextStep} Ativar de ` +
          "verdade exige esse registro fora da demonstração; " +
          "nenhum dado foi enviado ou gravado agora."
        : "Abra um ponto p/ ver o que falta para ativar.";
    });
  const showPointPanel = (place: Place): void => {
    document.querySelector<HTMLElement>("#point-group")!.textContent =
      GROUP_LABELS[place.group ?? ""] ?? "Ponto";
    document.querySelector<HTMLElement>("#point-name")!.textContent = place.name;
    document.querySelector<HTMLElement>("#point-status")!.textContent =
      "● Ainda não ativado (sem aceite registrado)";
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
      "O atendente genérico já está no balcão como presença. Ele só " +
      "atende de verdade com aceite de quem responde pelo lugar, " +
      "integração autorizada e conteúdo/fluxo do responsável.";
    // Refino 21: modelo novo a cada ponto, demo sempre desligada.
    // Dentro do interior o ponto já é "presença"; fora, "mapeado".
    presence21 = initialPresence21(
      presenceKindForGroup21(place.group), inside !== null);
    interior29Kind = interiorKindForPlace29(place.group, place.category);
    queue29 = initialQueue29(false);
    attendantStep29 = 0;
    renderPresence21();
    renderInterior29();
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
    let bestD = 6.5; // Refino 48: Entrar acionável do pouso na porta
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
  const resolveInteriorFurniture = (
    prevX = player.position.x, prevZ = player.position.z,
  ): { hit: boolean; nx: number; nz: number; depth: number } | null => {
    if (!interiorGroup) return null;
    const data = interiorGroup.userData as Record<string, unknown>;
    const radius = 0.45;
    // Refino 15: interior detalhado colide pelo PhysicsWorld do
    // Refino 14 (divisórias/balcão/móveis/NPCs, varredura
    // anti-túnel e deslize), não pela lista de retângulos.
    const interiorPhysics = data.interiorPhysics as {
      resolveSwept: (
        pos: { x: number; z: number }, px: number, pz: number,
        r: number, feetY: number, height: number, stepMax: number,
      ) => { hit: boolean; nx: number; nz: number; depth: number };
    } | undefined;
    if (interiorPhysics) {
      const floorY = (data.floorY as number | undefined) ??
        player.position.y;
      return interiorPhysics.resolveSwept(
        player.position, prevX, prevZ, radius,
        floorY, AVATAR_HEIGHT, AVATAR_STEP_MAX,
      );
    }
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
      return null;
    }
    const aabbs = data.aabbs ?? data.obstacles ?? data.furnitureAABBs;
    if (!Array.isArray(aabbs)) return null;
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
    return null;
  };

  let interiorFocal50: { x: number; z: number } | null = null;
  function enterInterior(e: Enterable): void {
    inside = e;
    interiorGroup = buildInterior(e);
    attendant = (interiorGroup.userData.attendant as Avatar | undefined) ?? null;
    interiorFocal50 = (interiorGroup.userData.focalPoint as
      { x: number; z: number } | undefined)
      ?? (interiorGroup.userData.presencePoint as
        { x: number; z: number } | undefined) ?? null;
    scene.add(interiorGroup);
    tileWorld.group.visible = false; // Refino 49: malha externa DoubleSide não tampa o interior
    showPointPanel(e.place as Place);
    const [ox, oz] = e.outward;
    // Soleira física (Refino 14/15): nasce logo dentro da porta,
    // na cota do piso interno, no saguão livre do layout — sem
    // teleportar 6,5 m para dentro de móvel/divisória.
    const spawn = interiorGroup.userData.spawn as
      { x: number; z: number } | undefined;
    const facadeX = e.facade ? e.facade[0] : e.door.x - ox * 0.7;
    const facadeZ = e.facade ? e.facade[1] : e.door.z - oz * 0.7;
    player.position.set(
      spawn?.x ?? facadeX - ox * 1.35,
      e.physics.thresholdY,
      spawn?.z ?? facadeZ - oz * 1.35,
    );
    collision.resolveInside(player.position, e.polygon, 0.55);
    resolveInteriorFurniture(player.position.x, player.position.z);
    collision.resolveInside(player.position, e.polygon, 0.55);
    player.rotation.y = Math.atan2(-ox, -oz);
    // Refino 49/51: câmera interior provada dentro da planta
    // (anel atrás do avatar em relação ao foco). Refino 55: a
    // busca vive em interiorCamera55 (gameplay) com segunda
    // passada relaxada p/ planta pequena — o antigo fallback
    // punha a câmera FORA da planta (outward*2,2), atrás da
    // parede da porta, e a porta cortava ~1/3 da tela (Ribeira:
    // 0 candidatos, foco degenerado no spawn).
    {
      const cam55 = interiorCamera55({
        polygon: e.polygon,
        player: { x: player.position.x, z: player.position.z },
        focal: interiorFocal50 ?? {
          x: player.position.x - ox * 4,
          z: player.position.z - oz * 4,
        },
        outward: e.outward,
        obstacleRects: (interiorGroup.userData.obstacleRects ?? []) as
          Parameters<typeof interiorCamera55>[0]["obstacleRects"],
      });
      if (cam55) {
        camDist = cam55.dist; smoothedCamDist = camDist;
        camPitch = 0.22;
        camYaw = Math.atan2(cam55.x - player.position.x,
          cam55.z - player.position.z);
        camera.position.set(cam55.x, player.position.y + 2.6, cam55.z);
      } else {
        // Último recurso: câmera para dentro da sala, nunca fora
        // da planta atrás da porta.
        camDist = 1.6; smoothedCamDist = camDist;
        camYaw = Math.atan2(-ox, -oz); camPitch = 0.22;
        camera.position.set(player.position.x - ox * 1.2,
          player.position.y + 2.6, player.position.z - oz * 1.2);
      }
      camera.lookAt(
        player.position.x + ((interiorFocal50?.x ?? player.position.x)
          - player.position.x) * INTERIOR50.lookBlend01,
        player.position.y + 1.25,
        player.position.z + ((interiorFocal50?.z ?? player.position.z)
          - player.position.z) * INTERIOR50.lookBlend01);
    }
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
    interiorFocal50 = null;
    presence21 = null; // demo local não sobrevive à saída
    pointPanel.hidden = true;
    tileWorld.group.visible = true;
    if (interiorGroup) { scene.remove(interiorGroup); disposeGroup(interiorGroup); interiorGroup = null; }
    // Retorno seguro à rua: primeiro ponto fora da fachada com
    // folga real de parede/peça; sem folga, o de maior folga.
    const facadeX = e.facade ? e.facade[0] : e.door.x - e.outward[0] * 0.7;
    const facadeZ = e.facade ? e.facade[1] : e.door.z - e.outward[1] * 0.7;
    let exitX = facadeX + e.outward[0] * 2.6;
    let exitZ = facadeZ + e.outward[1] * 2.6;
    let bestClear = -Infinity;
    for (const dist of [2.6, 3.4, 4.2, 5.2]) { // Refino 46: fora da moldura
      const cx = facadeX + e.outward[0] * dist;
      const cz = facadeZ + e.outward[1] * dist;
      const clear = collision.pointClearance(cx, cz, 4);
      if (clear > bestClear) { bestClear = clear; exitX = cx; exitZ = cz; }
      if (clear >= 0.75) { exitX = cx; exitZ = cz; break; }
    }
    player.position.set(exitX, 0, exitZ);
    collision.resolve(player.position, 0.45, e.building?.id);
    resolvePlayerVsCar();
    player.position.y = surfaceY(player.position.x, player.position.z);
    // Câmera para fora do prédio (offset no sentido da porta), em
    // vez de nascer dentro da parede atrás do avatar.
    camYaw = Math.atan2(e.outward[0], e.outward[1]);
    camDist = Math.max(camDist, 7);
    // Refino 48: sair já com câmera fora, sem nascer em parede.
    smoothedCamDist = camDist;
    camera.position.set(
      exitX + e.outward[0] * 6, player.position.y + 3.2,
      exitZ + e.outward[1] * 6);
    camera.lookAt(exitX, player.position.y + 1.6, exitZ);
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
    // Refino 45: sair preferindo calçada provada perto do carro
    // (A56: avatar/carros no meio da via); sem calçada perto,
    // mantém a saída livre segura.
    const sidewalk45 = safeSpawnPoint(
      car.group.position.x, car.group.position.z);
    const useSidewalk45 = Math.hypot(
      sidewalk45.x - car.group.position.x,
      sidewalk45.z - car.group.position.z) <= 16;
    player.position.set(
      useSidewalk45 ? sidewalk45.x : exit.x, 0,
      useSidewalk45 ? sidewalk45.z : exit.z);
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
    const frame44 = wholeMapFrame44({
      minX: t.minX, maxX: t.maxX, minZ: t.minZ, maxZ: t.maxZ,
      aspect: camera.aspect,
    });
    const cx = frame44.centerX;
    const cz = frame44.centerZ;
    const width = t.maxX - t.minX;
    const depth = t.maxZ - t.minZ;
    // Distância para caber o bbox inteiro no FOV (vertical e
    // horizontal), com margem; vista inclinada legível (não topo
    // chapado): câmera ao sul, olhando para o norte/mar à direita.
    const fovV = THREE.MathUtils.degToRad(camera.fov);
    const fovH = 2 * Math.atan(Math.tan(fovV / 2) * camera.aspect);
    const distForDepth = (depth / 2) / Math.tan(fovV / 2);
    const distForWidth = (width / 2) / Math.tan(fovH / 2);
    const dist = Math.max(distForDepth, distForWidth) * 1.02;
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
    refreshDaylight();
    aerialButton.classList.add("active");
    aerialButton.setAttribute("aria-pressed", "true");
    setPanelOpen(false); // Refino 53: sidebar fecha em qualquer tamanho
    syncPlayerVisibility();
    camera.fov = 55;
    camera.near = 2;
    camera.updateProjectionMatrix();
    controls.enabled = true;
    if (frameAll) frameWholeMap();
    // Refino 37: impostores/ruas do mapa inteiro em rajada —
    // oeste não nasce plano escuro vazio à noite.
    applyQuality(qualityStep); // Refino 45: orçamento aéreo
    burstStreaming37("aerea", controls.target.x, controls.target.z);
    updateCameraButtons();
    drawMinimap(world, player, car.group, showPins, controls.target);
  }
  function exitAerial(): void {
    if (mode !== "voar") return;
    mode = "andar";
    controls.enabled = false;
    document.body.classList.remove("aerial-mode");
    refreshDaylight();
    aerialButton.classList.remove("active");
    aerialButton.setAttribute("aria-pressed", "false");
    // Volta para trás do avatar (câmera de 3ª pessoa reassume).
    applyQuality(qualityStep); // Refino 45: restaura perfil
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
    // Refino 11: E/botao NUNCA e clique morto, em teclado ou toque.
    // Fora da zona, o guia diz o que falta (distancia/direcao do
    // alvo mais perto) em vez de depender do estado do prompt.
    if (mode === "voar") {
      showInteractGuide(
        "Você está na vista aérea: use “Descer aqui” ou " +
        "“Voltar ao avatar” e chegue junto ao carro ou a uma " +
        "porta para entrar (E ou botão Entrar).",
      );
      return;
    }
    if (inside) {
      const facadeX = inside.facade ? inside.facade[0]
        : inside.door.x - inside.outward[0] * 0.7;
      const facadeZ = inside.facade ? inside.facade[1]
        : inside.door.z - inside.outward[1] * 0.7;
      const d = Math.hypot(facadeX - player.position.x,
        facadeZ - player.position.z);
      // Refino 16: ponto de presença (balcão/atendente genérico).
      // Comércio/serviço desativado sem aceite; repartição com
      // fluxo demonstrativo sem vínculo oficial/dado pessoal.
      const presence = interiorGroup?.userData.presence as
        Presence | undefined;
      const presencePoint = interiorGroup?.userData.presencePoint as
        { x: number; z: number; radius: number } | undefined;
      const atCounter = presencePoint !== undefined &&
        Math.hypot(presencePoint.x - player.position.x,
          presencePoint.z - player.position.z) <=
          presencePoint.radius;
      // Refino 55: E faz o que o prompt diz — sai (com a
      // distância da porta no prompt), exceto junto ao balcão.
      if (interiorExit55(d, atCounter, inside.place.name)
          .action === "sair") {
        exitInterior(); return;
      }
      if (presence && presencePoint && atCounter) {
        const flows = ["informacao", "protocolo", "agendamento"] as const;
        const flow = presence.kind === "reparticao"
          ? flows[presenceFlowStep++ % flows.length] : undefined;
        // Refino 21: fala coerente com demo desligada/ligada;
        // presenceMessage (Refino 16/19) segue de reserva.
        showInteractGuide(presence21
          ? counterMessage21(presence21, flow)
          : presenceMessage(presence, flow));
        return;
      }
      exitInterior();
      return;
    }
    const e = nearestEnterable();
    const carD = Math.hypot(car.group.position.x - player.position.x,
      car.group.position.z - player.position.z);
    // Refino 44: alvo mais perto/na frente vence (carro não
    // bloqueia mais a porta do ponto próximo).
    const fx44 = -Math.sin(camYaw), fz44 = -Math.cos(camYaw);
    const facing44 = (x: number, z: number): number => {
      const dx = x - player.position.x, dz = z - player.position.z;
      const d = Math.hypot(dx, dz) || 1;
      return (dx * fx44 + dz * fz44) / d;
    };
    const choice44 = interactChoice44([
      ...(e ? [{ kind: "porta" as const,
        distM: Math.hypot(e.door.x - player.position.x,
          e.door.z - player.position.z),
        facing: facing44(e.door.x, e.door.z), reachable: true }] : []),
      { kind: "carro" as const, distM: carD,
        facing: facing44(car.group.position.x, car.group.position.z),
        reachable: nearCar() },
    ]);
    if (choice44.kind === "porta" && e) { enterInterior(e); return; }
    if (choice44.kind === "carro") { enterCar(); return; }
    // Alvo mais perto (porta ou carro) com direcao relativa a camera.
    let nearestDoor: Enterable | null = null;
    let doorD = Infinity;
    for (const cand of enterables) {
      const d = Math.hypot(cand.door.x - player.position.x,
        cand.door.z - player.position.z);
      if (d < doorD) { doorD = d; nearestDoor = cand; }
    }
    const target = nearestDoor && doorD < carD
      ? { name: nearestDoor.place.name, x: nearestDoor.door.x,
          z: nearestDoor.door.z, d: doorD }
      : { name: "seu carro 🚗", x: car.group.position.x,
          z: car.group.position.z, d: carD };
    const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw);
    const tx = (target.x - player.position.x) / (target.d || 1);
    const tz = (target.z - player.position.z) / (target.d || 1);
    const rel = Math.atan2(tx * -fz + tz * fx, tx * fx + tz * fz);
    const direction = Math.abs(rel) < 0.6 ? "à frente"
      : Math.abs(rel) > 2.5 ? "atrás de você"
      : rel > 0 ? "à sua direita" : "à sua esquerda";
    showInteractGuide(
      `Ainda não dá para entrar: ${target.name} está a ` +
      `${Math.round(target.d)} m, ${direction}. Aproxime até ` +
      `aparecer o aviso de entrar (até 4 m) e aperte E de novo.`,
    );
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
      flyTo({ name: "Ponto no mapa", x, y: heightAt(x, z), z, lat: 0, lon: 0 }, 26);
    }
  });

  const keys = new Set<string>();
  window.addEventListener("keydown", (event) => {
    const targetTag = (event.target as HTMLElement).tagName;
    if (targetTag === "INPUT" || targetTag === "TEXTAREA" ||
        targetTag === "SELECT") return;
    const key = event.key.toLowerCase();
    if (key === " ") {
      event.preventDefault();
      // Espaço: pula a pé; no carro é o freio de mão.
      if (mode === "andar" && !event.repeat) {
        jumpHeld = true;
        queueJump();
      }
    }
    if (key === "e" && !event.repeat) interact();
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
    if (key === "l" && !event.repeat) {
      accessibility23 = { ...accessibility23, captions: !accessibility23.captions };
      syncAccessibility23();
    }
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
  // Refino 11: grade espacial das vias nomeadas. Antes cada
  // checagem varria TODOS os segmentos nomeados do mapa (e o
  // minimapa redesenhava todas as vias/pinos) a cada 350 ms —
  // custo fixo alto mesmo parado, pior na vista aerea.
  const namedGrid = new Map<string, SurfaceSegment[]>();
  for (const segment of surfaceSegments) {
    if (!segment.name) continue;
    const cell = 64;
    for (let cx = Math.floor((Math.min(segment.ax, segment.bx) - 40) / cell);
         cx <= Math.floor((Math.max(segment.ax, segment.bx) + 40) / cell); cx++) {
      for (let cz = Math.floor((Math.min(segment.az, segment.bz) - 40) / cell);
           cz <= Math.floor((Math.max(segment.az, segment.bz) + 40) / cell); cz++) {
        const key = `${cx},${cz}`;
        const list = namedGrid.get(key) ?? [];
        list.push(segment);
        namedGrid.set(key, list);
      }
    }
  }
  let lastStreetCheck = 0;
  const updateStreet = (now: number): void => {
    if (now - lastStreetCheck < 350) return;
    lastStreetCheck = now;
    let best = "";
    let bestDistance2 = Infinity;
    const namedSegments = namedGrid.get(
      `${Math.floor(player.position.x / 64)},${Math.floor(player.position.z / 64)}`,
    ) ?? [];
    for (const segment of namedSegments) {
      const d2 = segmentDistance2(player.position.x, player.position.z, segment);
      if (d2 < bestDistance2) { bestDistance2 = d2; best = segment.name!; }
    }
    if (!inside) {
      const road = best && bestDistance2 <= 35 ** 2 ? best : "";
      streetEl.textContent = contextLabel47({
        shortcutName: contextPlace44?.name ?? null,
        shortcutDistM: contextPlace44 ? Math.hypot(
          contextPlace44.x - player.position.x,
          contextPlace44.z - player.position.z) : Infinity,
        roadName: road || null,
      });
    }
    const lat = world.meta.origin.lat - player.position.z / 110574;
    const lon = world.meta.origin.lon +
      player.position.x / (111320 * Math.cos(world.meta.origin.lat * Math.PI / 180));
    coordsEl.textContent =
      `${lat.toFixed(5)}, ${lon.toFixed(5)} · altitude ${player.position.y.toFixed(0)} m`;
    drawMinimap(
      world, player, car.group, showPins,
      mode === "voar" ? controls.target : undefined, routeGuide31,
    );
    updateChipDistances(now);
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
  // Refino 18: spawn inicial provado — avatar fora de prédio/
  // telhado (o ponto do marco pode cair sobre casarão e o
  // resolve sozinho não garantia saída) e carro alcançável.
  // flyTo já pousa seguro; a prova abaixo é a rede final e o
  // resultado vai p/ __olindaStats.spawnProof.
  const spawnProof = { avatarClear: false, carNear: false, carDistM: 0 };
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
    // Refino 55: a busca antiga (yaw ±0,5, pitch ≤0,54, folga
    // medida só até 3 m e com altura crua) escolhia câmera a
    // 1,1–1,3 m da fachada do prédio 1301007544, abaixo do topo
    // desenhado — telhado/janela em primeiro plano nas bordas.
    // Folga agora até 6 m com altura desenhada, meio do segmento
    // também pontua, e a busca abre yaw/pitch/distância (o
    // ângulo avatar×carro continua vetando fora de quadro).
    const clearanceAt = (pos: THREE.Vector3): number => {
      for (let r = 0.5; r <= 6.01; r += 0.5) {
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2;
          const hit = collision.buildingAt(
            pos.x + Math.cos(a) * r, pos.z + Math.sin(a) * r,
          );
          if (hit && pos.y <
              hit.base + drawnBuildingHeight(hit) + 0.6) return r - 0.5;
        }
      }
      return 6;
    };
    let best: { yaw: number; pitch: number; dist: number; score: number } | null = null;
    for (const yawOff of [0, -0.12, 0.12, -0.24, 0.24, -0.36, 0.36,
      -0.5, 0.5, -0.7, 0.7, -0.95, 0.95, -1.2, 1.2]) {
      for (const pitch of [0.3, 0.4, 0.5, 0.58]) {
        for (const wanted of [9, 13, 16, 19]) {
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
          const mid = focus.clone().add(pos).multiplyScalar(0.5);
          const score = clearanceAt(pos) * 2.2
            + clearanceAt(mid) * 1.2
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
  {
    if (collision.buildingAt(player.position.x, player.position.z)) {
      const safe = safeSpawnPoint(initial.x, initial.z);
      player.position.set(safe.x, surfaceY(safe.x, safe.z), safe.z);
      collision.resolve(player.position, 0.45);
      player.position.y = surfaceY(player.position.x, player.position.z);
    }
    // Refino 51: pouso inicial fora do meio da via — calçada
    // provada do segmento mais perto (flyTo pousava no eixo).
    const snap51 = snapToStreet(player.position.x, player.position.z, 40);
    if (snap51 && !collision.buildingAt(snap51.x, snap51.z)) {
      player.position.set(snap51.x, surfaceY(snap51.x, snap51.z), snap51.z);
      collision.resolve(player.position, 0.45);
      player.position.y = surfaceY(player.position.x, player.position.z);
    }
    spawnProof.carNear = bringCarNearPlayer();
    spawnProof.avatarClear =
      !collision.buildingAt(player.position.x, player.position.z);
    spawnProof.carDistM = Math.round(Math.hypot(
      car.group.position.x - player.position.x,
      car.group.position.z - player.position.z));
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
  // Refino 18: banner com prazo duro. Antes o aviso de boot
  // sumia em 9 s mas o loop de streaming reabria "Entorno
  // carregando…" por até 25 s (e o "100% pronto" persistia no
  // desktop). Agora: aviso tem janela própria, o banner de
  // entorno morre em 18 s no máximo e nada reabre depois.
  let streamingNoticeUntil = 0;
  const showStreamingNotice = (text: string, ms = 7000): void => {
    streamingNoticeUntil = performance.now() + ms;
    setStreaming(text);
    setTimeout(() => {
      if (performance.now() >= streamingNoticeUntil) {
        streamingEl.hidden = true;
      }
    }, ms + 50);
  };
  if (bootWarnings.length) {
    showStreamingNotice(
      `${bootWarnings.length} camada(s) nao carregaram; ` +
      "o restante do mundo abriu. Detalhe no console/stats.",
    );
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
        // Sem setLoading: a tela de boot já fechou e o banner
        // finito é quem fala do entorno (nada de "100%" preso).
        const response = await fetch(`/data/${file}`);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const part = (await response.json()) as { buildings: Building[] };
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
          // Refino 11: contagem do HUD nao sobe durante a carga;
          // atualiza uma unica vez quando os derivados fecham.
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
      showStreamingNotice(
        `${derivedFailed} arquivo(s) de edificacoes PE3D nao carregaram; ` +
        "o restante do mundo segue aberto.",
      );
    }
    derivedLoaded = true;
    derivedSettledForStats = true;
    updateStatsText();
  };
  // Primeiro frame primeiro; modelos e derivados logo depois.
  // Modelos primeiro (avatar/carro do conceito), derivados
  // depois: os dois disputando banda/CPU atrasavam o primeiro
  // passeio no desktop.
  setTimeout(() => { startModels(); }, 350);
  setTimeout(() => { void loadDerivedBuildings(); }, 1600);

  const streamingStartedAt = performance.now();
  let streamingDone = false;
  let fpsEma = 60;
  let audioSnapCache: ReturnType<typeof life.audioSnapshot> | null = null;
  let audioSnapTimer = 0;
  let ambienceAccum = 0;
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
    const dirty = (window as unknown as {
      __olindaHudDirty?: boolean }).__olindaHudDirty;
    if (!dirty && now - hudRectsAt < 120 && viewport === hudRectsViewport) {
      return hudRects;
    }
    hudRectsAt = now;
    hudRectsViewport = viewport;
    (window as unknown as { __olindaHudDirty?: boolean })
      .__olindaHudDirty = false;
    const selectors = [
      "#hud-card", "#place", "#btn-aerial", "#panel-toggle",
      "#panel", "#point-panel", "#prompt", "#car-chip", "#speed",
      "#streaming", "#touch-actions", "#joystick", "#landmarks",
      "#aerial-bar", "#attribution", "#tiles-debug", "#perf-meter",
      "#car-controls button", "#route-guide31",
    ];
    const rects: ScreenRect[] = [];
    for (const selector of selectors) {
      for (const el of document.querySelectorAll(selector)) {
        const r = el.getBoundingClientRect();
        if (r.width < 4 || r.height < 4) continue;
        // Margem de respiro: rótulo encostado no HUD também lê mal.
        rects.push({
          left: r.left - 10, top: r.top - 10,
          right: r.right + 10, bottom: r.bottom + 10,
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

  let lastPerfUiAt = 0;
  let stuck44Seconds = 0;
  const animate = (stampMs = performance.now()): void => {
    requestAnimationFrame(animate);
    // Delta bruto do rAF p/ o medidor e p/ a qualidade adaptativa
    // (o clamp de 50 ms da física escondia queda abaixo de 20 FPS
    // e o fpsEma antigo nunca via o quadro real).
    const rawFrameMs = perfMeter.sample(stampMs); // Refino 48: quadro lento conta; pausa vira FPS baixo honesto, não 'medindo' eterno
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
      // Refino 13: dinâmica por pedal com curso, freio/ré com
      // engate, arrasto/rolamento/freio-motor separados, ladeira
      // medida no pitch assentado e esterço com teto por
      // velocidade (gameplay.stepCarDynamics, medido headless).
      const heading0 = car.group.rotation.y;
      const fwdX = Math.sin(heading0), fwdZ = Math.cos(heading0);
      const lat0X = fwdZ, lat0Z = -fwdX;
      carDynamics.fwdSpeed = carVel.x * fwdX + carVel.z * fwdZ;
      carDynamics.latSpeed = carVel.x * lat0X + carVel.z * lat0Z;
      carDynamics.steer = carSteer;
      const grade = THREE.MathUtils.clamp(
        -Math.tan(car.group.rotation.x), -0.35, 0.35);
      lastSurface = surfaceKindAt(
        car.group.position.x, car.group.position.z);
      const surfaceProps = SURFACES[lastSurface];
      const yawRate = stepCarDynamics(carDynamics, {
        gas, brake: brakeInput, steer: steerInput, handbrake, grade,
        surfaceMu: wetFriction25(surfaceProps.muStatic, weather25, lastSurface),
        rolling: surfaceProps.rolling,
      }, dt);
      carSteer = carDynamics.steer;
      let fwdSpeed = carDynamics.fwdSpeed;
      car.group.rotation.y += yawRate * dt;
      const heading = car.group.rotation.y;
      const nFwdX = Math.sin(heading), nFwdZ = Math.cos(heading);
      const latX = nFwdZ, latZ = -nFwdX;
      const latSpeed = carDynamics.latSpeed;
      carVel.x = nFwdX * fwdSpeed + latX * latSpeed;
      carVel.z = nFwdZ * fwdSpeed + latZ * latSpeed;
      // Refino 49: subpassos anti-túnel (<=0,28 m/passo) +
      // impacto zera normal E aceleração — sem atravessar parede
      // nem acelerar sozinho após colisão (verificação 48).
      const steps49 = carSubsteps49(Math.hypot(carVel.x, carVel.z), dt);
      let impact49 = 0;
      for (let step49 = 0; step49 < steps49; step49++) {
        const prevCarX = car.group.position.x;
        const prevCarZ = car.group.position.z;
        car.group.position.x += carVel.x * dt / steps49;
        car.group.position.z += carVel.z * dt / steps49;
        car.group.position.x = THREE.MathUtils.clamp(car.group.position.x, t.minX + 6, t.maxX - 6);
        car.group.position.z = THREE.MathUtils.clamp(car.group.position.z, t.minZ + 6, t.maxZ - 6);
        const impact = resolveCarCollision(prevCarX, prevCarZ);
        if (impact.hit) {
          const hit49 = carImpact49(carVel.x, carVel.z,
            impact.nx, impact.nz, impact.depth);
          carVel.x = hit49.vx; carVel.z = hit49.vz;
          carDynamics.accel = hit49.accel;
          if (hit49.hard) { carVel.x *= 0.4; carVel.z *= 0.4; }
          impact49 = Math.max(impact49, hit49.into);
          if (hit49.into > 0.8) {
            carDynamics.damage = Math.min(1,
              carDynamics.damage + impactDamage(hit49.into, CAR_MASS_KG) * 0.55);
            carShake = Math.min(1, carShake + hit49.into * 0.09);
          }
          fwdSpeed = carVel.x * nFwdX + carVel.z * nFwdZ;
          if (hit49.hard) break;
        }
      }
      void impact49;
      const npcHit = life.collideCircleDetailed(
        car.group.position, 1.05,
        Math.hypot(carVel.x, carVel.z), true);
      if (npcHit.hit) {
        const into = slideVelocity(
          carVel, npcHit.nx, npcHit.nz, npcHit.depth);
        // NPC cede/empurra (life.ts); aqui o carro perde a
        // componente normal e um pouco do tangencial por massa.
        if (npcHit.kind === "npc-pedestre") {
          carVel.x *= 0.82;
          carVel.z *= 0.82;
        }
        if (into > 1.5 && npcHit.kind !== "npc-pedestre") {
          carDynamics.damage = Math.min(1,
            carDynamics.damage + impactDamage(into, CAR_MASS_KG) * 0.4);
          carShake = Math.min(1, carShake + into * 0.07);
        }
        fwdSpeed = carVel.x * nFwdX + carVel.z * nFwdZ;
      }
      if (gas === 0 && Math.abs(fwdSpeed) > Math.abs(carSpeed) + 0.6)
        fwdSpeed = carSpeed + Math.sign(fwdSpeed) * 0.6; // Refino 49: sem comando não acelera
      carSpeed = fwdSpeed;
      carShake *= Math.exp(-dt * 6);
      settleCarOnWheels(false, dt,
        carDynamics.accel + carShake * 6,
        yawRate * fwdSpeed);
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
      car.setSpeedKmh?.(speedKmh44(carSpeed));
      speedEl.style.display = carCam === "interior" ? "none" : "block";
      speedEl.innerHTML =
        `<b>${speedKmh44(carSpeed)}</b>` +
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
      // Andar/correr com física de vida real (Refino 14):
      // atrito da superfície, ladeira, degrau/soleira/meio-fio,
      // queda com gravidade 9,81 e pulo humano com buffer/coyote
      // (physics.stepCharacter, medido na auditoria sintética).
      const maxSpeed = running ? 5.5 : 2.2;
      const sin = Math.sin(camYaw), cos = Math.cos(camYaw);
      const fx = -sin, fz = -cos;
      const rx = -fz, rz = fx;
      const desiredX = (fx * inputY + rx * inputX) * maxSpeed;
      const desiredZ = (fz * inputY + rz * inputX) * maxSpeed;
      lastSurface = inside ? "interior"
        : surfaceKindAt(player.position.x, player.position.z);
      const sink = SURFACES[lastSurface].sink * 0.7;
      character.x = player.position.x;
      character.z = player.position.z;
      character.y = player.position.y;
      character.vx = playerVel.x;
      character.vz = playerVel.z;
      character.vy = velY;
      character.grounded = grounded;
      const wasGrounded = grounded;
      const nowS = performance.now() / 1000;
      const jumpPressed = nowS <= jumpBufferUntil;
      if (jumpPressed) jumpBufferUntil = 0;
      const prevPlayerX = player.position.x;
      const prevPlayerZ = player.position.z;
      stepCharacter(character, {
        desiredX, desiredZ, jumpPressed, jumpHeld, running,
      }, dt, (x, z) => inside
        ? inside.base + 0.16
        : surfaceY(x, z) - sink,
      lastSurface, (state) => {
        // Colisão horizontal na posição já movida: prédio+peça
        // sólida varridos (sem túnel nem canto preso), carro do
        // jogador, NPC/estacionado e postes de sinalização.
        player.position.x = THREE.MathUtils.clamp(
          state.x, t.minX + 4, t.maxX - 4);
        player.position.z = THREE.MathUtils.clamp(
          state.z, t.minZ + 4, t.maxZ - 4);
        player.position.y = state.y;
        if (inside) {
          collision.resolveInside(player.position, inside.polygon, 0.6);
          const hit = resolveInteriorFurniture(prevPlayerX, prevPlayerZ);
          if (hit?.hit) {
            const vel = { x: state.vx, z: state.vz };
            slideVelocity(vel, hit.nx, hit.nz, hit.depth);
            state.vx = vel.x;
            state.vz = vel.z;
          }
          collision.resolveInside(player.position, inside.polygon, 0.6);
          resolveInteriorFurniture(player.position.x, player.position.z);
        } else {
          const body = {
            feetY: state.y, height: AVATAR_HEIGHT,
            stepMax: AVATAR_STEP_MAX,
          };
          const hit = collision.resolveSwept(
            player.position, prevPlayerX, prevPlayerZ, 0.45,
            undefined, body);
          if (hit.hit) {
            const vel = { x: state.vx, z: state.vz };
            slideVelocity(vel, hit.nx, hit.nz, hit.depth);
            state.vx = vel.x;
            state.vz = vel.z;
          }
          resolvePlayerVsCar();
          const npcHit = life.collideCircleDetailed(
            player.position, 0.45,
            Math.hypot(state.vx, state.vz), false);
          if (npcHit.hit && npcHit.kind === "npc-carro") {
            // Carro NPC em movimento empurra o avatar para fora
            // (sem gore): impulso lateral contido.
            state.vx += npcHit.nx * 1.6;
            state.vz += npcHit.nz * 1.6;
          }
          for (const post of signage.colliders) {
            const dx = player.position.x - post.x;
            const dz = player.position.z - post.z;
            const dist = Math.hypot(dx, dz);
            const minDist = post.radius + 0.45;
            if (dist >= minDist || dist < 0.001) continue;
            player.position.x = post.x + (dx / dist) * minDist;
            player.position.z = post.z + (dz / dist) * minDist;
          }
          collision.resolve(player.position, 0.45, undefined, body);
        }
        state.x = player.position.x;
        state.z = player.position.z;
      });
      player.position.set(character.x, character.y, character.z);
      playerVel.x = character.vx;
      playerVel.z = character.vz;
      velY = character.vy;
      grounded = character.grounded;
      if (!wasGrounded && grounded && character.landImpact > 0.5) {
        landDip = Math.min(0.16, character.landImpact * 0.016);
      }
      const speedNow = Math.hypot(playerVel.x, playerVel.z);
      if (footCam === "primeira") {
        player.rotation.y = Math.atan2(fx, fz);
      } else if (speedNow > 0.3) {
        const targetYaw = Math.atan2(playerVel.x, playerVel.z);
        let diff = targetYaw - player.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        player.rotation.y += diff * Math.min(1, dt * 10);
      }
      landDip *= Math.exp(-dt * 7);
      player.scale.y = 1 - landDip * 0.55;
      avatar.update(dt, speedNow, grounded);
      // Refino 44: preso em desnível tentando andar sai p/
      // calçada provada perto, sem atravessar parede.
      if (!inside && grounded && inputMag > 0.4 && speedNow < 0.18) {
        stuck44Seconds += dt;
      } else stuck44Seconds = 0;
      if (unstick44({ stuckSeconds: stuck44Seconds,
          tryingToMove: inputMag > 0.4, heightDeltaM: 0 })
          .shouldUnstick) {
        stuck44Seconds = 0;
        const safe44 = safeSpawnPoint(
          player.position.x, player.position.z);
        player.position.set(safe44.x, 0, safe44.z);
        collision.resolve(player.position, 0.45);
        player.position.y = surfaceY(player.position.x, player.position.z);
        playerVel.x = 0; playerVel.z = 0; velY = 0; grounded = true;
        showInteractGuide(
          "Você estava preso no desnível: voltei p/ a calçada " +
          "segura mais perto.");
      }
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
      const eye = car.group.localToWorld(new THREE.Vector3(
        CAR44.hoodEye.x, CAR44.hoodEye.y, CAR44.hoodEye.z));
      const target = car.group.localToWorld(new THREE.Vector3(
        Math.sin(lookYaw) * 12,
        CAR44.hoodEye.y + Math.tan(lookPitch) * 12 - CAR44.hoodTargetDropM,
        CAR44.hoodEye.z + Math.cos(lookYaw) * 12,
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
      const eyeLocal = new THREE.Vector3(
        INTERIOR45.eye.x, INTERIOR45.eye.y, INTERIOR45.eye.z);
      const eye = car.group.localToWorld(eyeLocal.clone());
      const basePitch = INTERIOR45.basePitchPortrait +
        0.045 * smoothstep(0.8, 1.6, camera.aspect);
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
      const shoulderFrame = shoulder
        ? shoulderCameraFrame(3.8) : null;
      if (shoulder && shoulderFrame) {
        // Ombro direito contido (Refino 16): offset menor e
        // escalado com a distância real (abaixo), p/ o avatar
        // não sair do quadro quando a parede encurta a câmera.
        focus.x += Math.cos(camYaw) * shoulderFrame.offset;
        focus.z += -Math.sin(camYaw) * shoulderFrame.offset;
      }
      let dist = shoulder ? 3.8 : camDist;
      const wantedDist = dist;
      const dir = new THREE.Vector3(
        Math.sin(camYaw) * Math.cos(camPitch),
        Math.sin(camPitch),
        Math.cos(camYaw) * Math.cos(camPitch),
      );
      if (!inside) {
        // Encurta a câmera se houver prédio/telhado/terreno entre
        // ela e o avatar (mesma checagem fina do teleporte).
        dist = safeCameraDist(focus, dir, dist, shoulder ? 0.65 : 0.9);
        // Refino 50: câmera colada no rosto/parede gira p/ yaw
        // livre em vez de ficar a 1,1 m do avatar preso.
        const esc50 = cameraEscape50(dist, wantedDist);
        if (esc50.escape && mode === "andar" && !shoulder) {
          for (const off of esc50.yawOffsetsRad) {
            const yaw50 = camYaw + off;
            const d50 = new THREE.Vector3(
              Math.sin(yaw50) * Math.cos(camPitch), Math.sin(camPitch),
              Math.cos(yaw50) * Math.cos(camPitch));
            const safe50 = safeCameraDist(focus, d50, wantedDist, 0.9);
            if (safe50 > dist + 1.2) {
              camYaw = yaw50; dir.copy(d50); dist = safe50; break;
            }
          }
        }
        if (shoulder) {
          // Segmento avatar→câmera também livre (não só o foco
          // deslocado): Ombro não clipa parede da esquina.
          const avatarFocus = player.position.clone();
          avatarFocus.y += 1.58;
          dist = Math.min(dist,
            safeCameraDist(avatarFocus, dir, dist, 0.5));
        }
      } else {
        dist = Math.min(dist, 6);
        // Câmera sempre dentro do footprint e sem atravessar
        // divisória/móvel alto (Refino 15): encurta até o segmento
        // foco→câmera ficar livre no PhysicsWorld do interior.
        const interiorPhysics = interiorGroup?.userData
          .interiorPhysics as {
            segmentBlocked: (
              x1: number, z1: number, x2: number, z2: number,
              feetY: number, height: number, stepMax: number,
              radius?: number,
            ) => boolean;
          } | undefined;
        const floorY = (interiorGroup?.userData.floorY as
          number | undefined) ?? inside.base + 0.16;
        // Refino 51: nunca colada no avatar; Refino 55: só
        // encurta abaixo de 3,4 m se a câmera ainda estiver fora
        // da planta/bloqueada (planta pequena: Ribeira tem 3,85 m
        // de largura — piso fixo punha a câmera atrás da porta).
        while (dist > 1.6) {
          const camX = focus.x + dir.x * dist;
          const camZ = focus.z + dir.z * dist;
          const outside = !pointInPolygon(camX, camZ, inside.polygon);
          const blocked = interiorPhysics?.segmentBlocked(
            focus.x, focus.z, camX, camZ,
            floorY, AVATAR_HEIGHT, AVATAR_STEP_MAX, 0.2,
          ) ?? false;
          if (!outside && !blocked) break;
          dist *= 0.78;
        }
      }
      // Refino 13: encurta rápido p/ não clipar, alonga lento
      // p/ não saltar para trás ao liberar a esquina.
      smoothedCamDist = smoothCameraDistance(
        Math.min(smoothedCamDist, wantedDist), dist, dt);
      dist = Math.min(dist, Math.max(inside ? 3.4 : 1.1, smoothedCamDist));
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
        // Refino 49: câmera fora da planta/encostada em parede
        // salta p/ o ponto provado, sem lerp atravessando parede.
        if (!pointInPolygon(camera.position.x, camera.position.z,
            inside.polygon)) camera.position.copy(desired);
        else camera.position.lerp(desired, Math.min(1, dt * 9));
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
            camera.position.y <
            currentHit.base + drawnBuildingHeight(currentHit) + 0.6) {
          camera.position.copy(desired);
        } else {
          camera.position.lerp(desired, Math.min(1, dt * 9));
        }
      }
      if (shoulder) {
        // Olhar mistura avatar→frente conforme a distância real:
        // câmera curta olha p/ o avatar (ele fica no quadro),
        // câmera cheia abre a rua à frente.
        const frame = shoulderCameraFrame(dist);
        const ahead = player.position.clone();
        ahead.y += 1.58;
        ahead.x += -Math.sin(camYaw) * 7 * frame.lookBlend;
        ahead.z += -Math.cos(camYaw) * 7 * frame.lookBlend;
        ahead.y -= 0.25 * frame.lookBlend;
        camera.lookAt(ahead);
        controls.target.copy(ahead);
      } else if (inside && interiorFocal50) {
        // Refino 50: olhar mistura avatar→balcão/atendente.
        const look50 = focus.clone();
        look50.x += (interiorFocal50.x - focus.x) * INTERIOR50.lookBlend01;
        look50.z += (interiorFocal50.z - focus.z) * INTERIOR50.lookBlend01;
        look50.y -= 0.35;
        camera.lookAt(look50);
        controls.target.copy(look50);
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
        const facadeX = inside.facade ? inside.facade[0]
          : inside.door.x - inside.outward[0] * 0.7;
        const facadeZ = inside.facade ? inside.facade[1]
          : inside.door.z - inside.outward[1] * 0.7;
        const d = Math.hypot(facadeX - player.position.x,
          facadeZ - player.position.z);
        // Refino 55: prompt sempre com E + distância da porta, e
        // E faz exatamente o que o prompt diz (interiorExit55 é a
        // mesma regra do interact()).
        const pp = interiorGroup?.userData.presencePoint as
          { x: number; z: number; radius: number } | undefined;
        const atCounter = pp !== undefined &&
          Math.hypot(pp.x - player.position.x,
            pp.z - player.position.z) <= pp.radius;
        const exit55 = interiorExit55(d, atCounter,
          inside.place.name);
        prompt = exit55.action === "balcao"
          ? exit55.prompt + " (" +
            (presence21?.localDemoEnabled
              ? "demonstração local ligada)"
              : "demonstração local desligada)")
          : exit55.prompt;
        interactButton.textContent = exit55.button;
      } else {
        const e = nearestEnterable();
        const carD44 = Math.hypot(car.group.position.x - player.position.x,
          car.group.position.z - player.position.z);
        const doorD44 = e ? Math.hypot(e.door.x - player.position.x,
          e.door.z - player.position.z) : Infinity;
        const label47 = interactLabel47({
          doorName: e?.place.name ?? null, doorDistM: doorD44,
          carDistM: carD44, nearCar: nearCar(),
        });
        prompt = label47.prompt;
        interactButton.textContent = label47.button;
        interactButton.setAttribute("aria-label",
          label47.prompt || "Entrar");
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
    gait22State = advanceGait22(gait22State, dt,
      Math.hypot(playerVel.x, playerVel.z), grounded);
    if (accessibility23.captions) {
      const caption = prompt || streetEl.textContent || "";
      if (captions23El.textContent !== caption) captions23El.textContent = caption;
    }
    promptEl.textContent = prompt;
    promptEl.style.display = promptVisible ? "block" : "none";
    carSign.position.copy(car.group.position).y += CAR_SIGN45.heightM;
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
    const signScale = CAR_SIGN45.baseScale * distScale * pulse;
    carSign.scale.setScalar(signScale);
    carSignRect = null;
    let signOnScreen = false;
    if (mode !== "carro" && carDist >= CAR_SIGN45.minDistM && carDist < 200) {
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
    const showChip = mode !== "carro" && !inside && carDist >= 6 && !signOnScreen; // Refino 50: sem chip dentro de interior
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
    // Refino 11: snap fino (4 m, nao 16) — a grade grossa fazia a
    // sombra do avatar pular/sumir ao cruzar celula, pior a tarde
    // com sol baixo e sombra longa. Vies acompanha a elevacao:
    // sol baixo pede normalBias menor (senao a sombra descola do
    // pe) e a qualidade minima nao apaga mais a sombra.
    const snap = (v: number) => Math.round(v / 4) * 4;
    // Refino 13: viés pela altura da luz dominante (lua alta à
    // noite não pede o viés de sol rasante — acne no escuro).
    const lowSun = THREE.MathUtils.clamp(
      1 - daylight.lightDirection.y / 0.65, 0, 1);
    sun.shadow.normalBias = 0.06 - lowSun * 0.035;
    sun.shadow.bias = -0.0002 + lowSun * 0.00008;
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
            obj.renderOrder = Math.max(obj.renderOrder, 6);
            const blobMat = obj.material as THREE.MeshBasicMaterial;
            blobMat.polygonOffset = true;
            blobMat.polygonOffsetFactor = -4;
            blobMat.depthWrite = false;
            return;
          }
          const material = obj.material as THREE.Material;
          if (!material.transparent) obj.castShadow = true;
        });
      }
    }

    if (showLabels && !inside) {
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
      // Refino 17: a pé o teto era 999 — sobreposição resolvida
      // só deslocando pílula. Teto por largura + oclusão abaixo.
      const labelCap = mode !== "voar"
        ? Math.min(
            narrow ? REFINO17_CAPS.groundLabelCapNarrow
              : REFINO17_CAPS.groundLabelCapWide,
            currentBudget.labelCap)
        : aerialDist > 3800 ? (narrow ? 10 : 12)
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
        // Refino 17 (rótulo atravessando parede): oclusão do
        // raio câmera→rótulo por topo de prédio real, com cache
        // de 220 ms por rótulo. Atrás de parede desbota e perde
        // prioridade; na aérea não se aplica (vê por cima).
        let occlusion = 0;
        if (mode !== "voar" && inFront && dist < 950) {
          const nowMs = performance.now();
          if (nowMs - item.occlusionAt > 220) {
            item.occlusionAt = nowMs;
            item.occlusion = labelOcclusion(
              camera.position.x, camera.position.y, camera.position.z,
              item.place.x, item.labelY, item.place.z,
              (x, z) => {
                const hit = collision.buildingAt(x, z);
                return hit ? hit.base + drawnBuildingHeight(hit) : null;
              });
          }
          occlusion = item.occlusion;
        }
        return {
          item, dist, occlusion,
          opacity: labelOpacity(opacity, occlusion), inFront,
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
        // Livre ganha de atrás-de-parede no mesmo nível.
        (a.occlusion > 0.45 ? 1 : 0) - (b.occlusion > 0.45 ? 1 : 0) ||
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
            shownClusters.has(cand.item.cluster)) &&
          // Refino 44: pouso em Aflitos não lê "Espinheiro":
          // bairro vizinho some perto do contexto do pouso.
          !(contextPlace44 && cand.item.tier === 1 &&
            cand.item.place.name !== contextPlace44.name &&
            Math.hypot(contextPlace44.x - player.position.x,
              contextPlace44.z - player.position.z) <= 240 &&
            cand.dist < 700);
        if (visible) {
          if (!cand.item.w ||
              el.dataset.vw !== `${vw}x${vh}`) {
            el.style.visibility = "hidden";
            el.style.display = "block";
            // Refino 11: medida real + folga de 14 px. A medida
            // antiga (offsetWidth em cache, fonte/classe aerea
            // trocando depois) subestimava nomes longos como
            // "Igreja de Nossa Senhora dos Milagres" e a pilula
            // vazava para tras do painel.
            const measured = el.getBoundingClientRect();
            cand.item.w = Math.ceil(measured.width || el.offsetWidth || 90) + 14;
            cand.item.h = Math.ceil(measured.height || el.offsetHeight || 22) + 6;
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
              el.classList.toggle("occluded", cand.occlusion > 0.45);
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

    // Blob de contato sempre assentado na superficie desenhada e
    // mais presente com sol baixo (tarde): sem isso ele enterrava
    // em calcada/faixa ou sumia sob o pavimento em alguns angulos.
    // Refino 17: base 0,62 sobrescrevia todo frame a opacidade
    // do blob do avatar (0,92) — era a sombra fraca do preview.
    for (const [root, baseOpacity] of [
      [player, 0.82], [car.group, 0.78],
    ] as const) {
      const blob = root.getObjectByName("contact-shadow") as THREE.Mesh | undefined;
      if (!blob) continue;
      const worldY = surfaceY(root.position.x, root.position.z) + 0.045;
      blob.position.y = worldY - root.position.y;
      const mat = blob.material as THREE.MeshBasicMaterial;
      const afternoon = THREE.MathUtils.clamp(
        1 - Math.abs(daylight.sunElevationDeg - 18) / 30, 0, 1);
      mat.opacity = Math.min(0.97, baseOpacity + afternoon * 0.18) *
        (1 - daylight.night * 0.12);
    }
    if (attendant) attendant.updateIdle(dt);
    // Refino 8: na vista aérea inteira os pinos (escala até 9x,
    // raio de 2,4 km) viravam espinhos coloridos no horizonte;
    // somem afastado e voltam ao aproximar do bairro.
    doorMarkers.visible = !inside; // Refino 56: folha da porta fora do interior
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
    updateGuide31(performance.now());
    // Névoa acompanha a altitude: no chão é o haze litoral; na
    // vista aérea ela recua para o mapa inteiro não sumir.
    weather25 = advanceWeather25(weather25, dt);
    const weatherFx25 = weatherEffects25(weather25, { hour: daylight.hour });
    const fog = scene.fog as THREE.Fog;
    if (mode === "voar") {
      const aerialDist = camera.position.distanceTo(controls.target);
      fog.near = Math.max(520, aerialDist * 1.1);
      fog.far = Math.max(3400, aerialDist * 3.2);
    } else {
      // Refino 13: alcance fecha no crepúsculo/noite (fogScale).
      fog.near = 520 * daylight.fogScale * weatherFx25.fogScale;
      fog.far = 3400 * daylight.fogScale * weatherFx25.fogScale;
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
    // Refino 20: orçamento da cena vigente (troca de cena/degrau
    // recalcula; sombra externa desliga no interior).
    if (currentBudget.scene !== sceneKind20() ||
        currentBudget.step !== qualityStep) {
      currentBudget = sceneBudget(
        sceneKind20(), qualityStep, deviceClass20);
    }
    updateWeather28(dt, elapsed);
    const wantShadow = !shotMode && !inside && mode !== "voar"; // Refino 45
    if (sun.castShadow !== wantShadow) sun.castShadow = wantShadow;
    // Rumo p/ priorizar streaming à frente (carro/avatar).
    let headingX = 0;
    let headingZ = 0;
    if (mode === "carro") {
      headingX = Math.sin(car.group.rotation.y);
      headingZ = Math.cos(car.group.rotation.y);
    } else if (mode === "andar") {
      const speedNow = Math.hypot(playerVel.x, playerVel.z);
      if (speedNow > 0.5) {
        headingX = playerVel.x / speedNow;
        headingZ = playerVel.z / speedNow;
      }
    }
    // Streaming de edificações: fatia do orçamento da cena
    // (Refino 20), priorizado por foco+rumo — o resto do mapa
    // entra sem disputar o quadro com render/física/vida.
    const boost37 = streamBoostNow();
    processBackgroundBuild(
      // Refino 51: fatia síncrona curta na aérea (1% low A56).
      mode === "voar" ? Math.min(0.5,
        Math.max(currentBudget.backgroundMs, boost37.backgroundMs))
        : Math.max(currentBudget.backgroundMs, boost37.backgroundMs),
      tileFocus.x, tileFocus.z,
      headingX, headingZ, currentBudget.scene);
    buildingStream.update(tileFocus, aerialDistNow,
      mode === "voar" ? Math.min(0.6,
        Math.max(currentBudget.streamMs, boost37.streamMs))
        : Math.max(currentBudget.streamMs, boost37.streamMs),
      headingX, headingZ, currentBudget.scene);
    if (performance.now() - lastStreamingUiAt > 600) {
      lastStreamingUiAt = performance.now();
      // Refino 11: banner discreto e FINITO. Antes mostrava
      // contagem subindo durante toda a carga e nunca sumia (a
      // fila de tiles sempre tem trabalho de downgrade/upgrade),
      // inclusive com "100% pronto" persistindo na tela. Agora:
      // sem numeros, so enquanto derivados/entorno inicial entram,
      // e some de vez ao concluir ou apos 25 s — o resto do mapa
      // continua entrando em silencio, priorizado pelo foco.
      const streamStats = buildingStream.stats();
      const entornoPronto = derivedLoaded &&
        streamStats.pendingTiles === 0 &&
        backgroundBuildQueue.length === 0;
      if (entornoPronto ||
          performance.now() - streamingStartedAt > 18000) {
        if (!streamingDone) {
          streamingDone = true;
          setStreaming(null);
        }
      } else if (!streamingDone &&
          performance.now() >= streamingNoticeUntil) {
        setStreaming("Entorno carregando em segundo plano…");
      }
    }
    // Refino 6: sinalização/tráfego/pedestres seguem o foco em
    // qualquer bairro; na vista aérea inteira somem (sub-pixel).
    const groundFocus = mode === "carro" ? car.group.position : player.position;
    const lifeVisible = mode !== "voar" ||
      camera.position.distanceTo(controls.target) < 520; // Refino 51: vida/sinalização fora da aérea longe
    life.group.visible = lifeVisible;
    signage.group.visible = lifeVisible;
    if (lifeVisible) {
      const focus = mode === "voar" ? controls.target : groundFocus;
      signage.update(dt, focus.x, focus.z, elapsed);
      const carVx = Math.sin(car.group.rotation.y) * carSpeed;
      const carVz = Math.cos(car.group.rotation.y) * carSpeed;
      const obstacles = mode === "carro"
        ? [{ x: car.group.position.x, z: car.group.position.z,
             radius: 1.05, vx: carVx, vz: carVz }]
        : [
            { x: player.position.x, z: player.position.z, radius: 0.45,
              vx: playerVel.x, vz: playerVel.z },
            // Refino 44: pedestre não atravessa/tampa a câmera.
            { x: camera.position.x, z: camera.position.z, radius: 0.85,
              vx: 0, vz: 0 },
            { x: car.group.position.x, z: car.group.position.z,
              radius: 1.05, vx: carVx, vz: carVz },
          ];
      // Refino 32: densidade simulada por horário/clima dentro
      // do teto da cena (não é contagem real da rua).
      const urban32 = urbanLife32({
        hour: daylight.hour, weather: weather25.kind,
        budgetCars: currentBudget.lifeCars,
        budgetPeds: currentBudget.lifePeds, interior: inside !== null,
      });
      life.update(
        dt, focus.x, focus.z, obstacles, daylight.hour, elapsed,
        urban32.suggestedCaps,
      );
    }
    // Refino 59: bloco de frevo segue o foco (some na aérea longe
    // junto com a vida) e alimenta o som pela distância.
    const frevoState = frevo.update(
      dt, daylight.hour, elapsed, groundFocus.x, groundFocus.z);
    if (!lifeVisible) frevo.group.visible = false;
    // Refino 20: snapshot de áudio a 10 Hz e ambience a 15 Hz
    // (dt acumulado) — rampa de parâmetro WebAudio a cada quadro
    // era custo sem ganho audível; passos/motor seguem no ritmo.
    audioSnapTimer -= dt;
    if (!audioSnapCache || audioSnapTimer <= 0) {
      audioSnapTimer = 0.1;
      audioSnapCache = life.audioSnapshot(
        groundFocus.x, groundFocus.z,
        Math.atan2(camera.getWorldDirection(forward).x, forward.z),
      );
    }
    const audioSnap = audioSnapCache;
    ambienceAccum += dt;
    if (ambienceAccum >= 1 / 15) {
    const ambienceDt = Math.min(ambienceAccum, 0.2);
    ambienceAccum = 0;
    ambience.update(ambienceDt, {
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
      // Refino 13: vozes de passagem/pedestres por proximidade.
      trafficVoices: audioSnap.voices.slice(
        0, currentBudget.audioVoices),
      turnSignal: mode === "carro" && Math.abs(carSteer) > 0.18
        ? (carSteer < 0 ? 1 : -1) : 0,
      // Refino 15: dentro da repartição a rua recua e o murmúrio
      // contido de recepção/espera assume (síntese, sem voz).
      interior: inside !== null,
      // Refino 16: orla pela superfície física sob o pé/roda e
      // vento exposto em altura/vista aérea, contidos.
      shoreProximity: lastSurface === "areia" ||
          lastSurface === "agua" || lastSurface === "lama" ? 1 : 0,
      windExposure: mode === "voar" ? 0.7
        : THREE.MathUtils.clamp(
            (groundFocus.y - surfaceY(groundFocus.x, groundFocus.z)) /
              18, 0, 0.8),
      pedestrianLevel: inside
        ? Math.max(audioSnap.pedestrianLevel, 0.45)
        : audioSnap.pedestrianLevel,
      pedestrianPan: audioSnap.pedestrianPan,
      nearestPedestrian: audioSnap.nearestPedestrian,
      rainLevel: weather28Budget.audio.rain01,
      windLevel: weather28Budget.audio.wind01,
      roofRainLevel: weather28Budget.audio.roof01,
      carInterior: mode === "carro" && carCam === "interior",
      frevoLevel: frevoState.active ? frevoState.level : 0,
      frevoPan: frevoState.active
        ? Math.sin(Math.atan2(
            frevoState.centerX - groundFocus.x,
            frevoState.centerZ - groundFocus.z)
          - Math.atan2(forward.x, forward.z))
        : 0,
    });
    }
    // Ceu acompanha a camera: esfera fixa na origem virava uma
    // bola/domo visivel na vista aerea inteira (camera fora dela).
    skyMesh.position.copy(camera.position);
    if (oceanUniforms) {
      oceanUniforms.uTime.value += dt;
      // Neblina do mar acompanha a da cena (aerea recua, chao fecha).
      if (oceanUniforms.uFogNear) oceanUniforms.uFogNear.value = fog.near;
      if (oceanUniforms.uFogFar) oceanUniforms.uFogFar.value = fog.far;
    }
    // Ciclo de luz contínuo (Refino 16): automático refresca a
    // cada 1 s (degrau de 20 s era o salto no crepúsculo) e a
    // troca manual anima a hora exibida em ~2,5 s.
    if (daylightTransition) {
      const step37 = transitionHour37(
        daylightTransition, performance.now());
      const k = step37.k;
      daylight = daylightState(step37.hour);
      SUN_DIRECTION.copy(daylight.lightDirection);
      applyDaylight(daylight, {
        renderer, scene, sky: skyMesh, sun, hemisphere,
      });
      hemisphere.intensity *=
        nightLegibility38(daylight.night).hemiScale;
      if (document.body.classList.contains("aerial-mode")) {
        const lift = aerialNightLift37(daylight.night);
        hemisphere.intensity *= lift.hemiScale * 1.18;
        renderer.toneMappingExposure +=
          lift.exposureAdd + daylight.night * 0.10;
      }
      if (k >= 1) {
        daylightTransition = null;
        refreshDaylight();
      }
    } else {
      daylightTimer += dt;
      if (daylightMode === "auto" && daylightTimer > 1) {
        daylightTimer = 0;
        refreshDaylight();
      }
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
      playerBeam.visible = on > 0.03 && carCam === "externa";
      playerBeamMaterial.opacity = on * CAR44.beamOpacityMax;
      playerBeam.position.copy(playerHeadlight.position);
      playerBeam.rotation.set(0, yaw, 0);
      playerBeam.scale.set(1, 0.42, 1);
    }
    // Qualidade adaptativa por FPS medido em runtime (EMA): desce
    // rapido se cair, sobe devagar so com folga sustentada e nunca
    // acima do teto do aparelho. Manual nao e sobrescrito.
    if (rawFrameMs !== null) {
      fpsEma = fpsEma * 0.95 + (1000 / rawFrameMs) * 0.05;
    }
    // Refino 20: governador do orçamento por cena sobre o
    // snapshot do medidor (2x/s), não mais limiar único de EMA.
    // Sem amostras ele segura ("medindo"); manual não é tocado.
    if (qualityMode === "auto" && !shotMode &&
        stampMs - lastGovernorAt >= 500) {
      const governorDt = lastGovernorAt
        ? (stampMs - lastGovernorAt) / 1000 : 0.5;
      lastGovernorAt = stampMs;
      const snap = perfMeter.snapshot(
        perfSceneLabel(), stampMs, null);
      const decision = budgetGovernor.update({
        scene: sceneKind20(),
        step: qualityStep,
        floorStep: coarsePointer || lowEnd ? 1 : 0,
        device: deviceClass20,
        fpsAvg: snap.fpsAvg,
        fpsOnePercentLow: snap.fpsOnePercentLow,
        fpsWorstWindow: snap.fpsWorstWindow,
        frames: snap.frames,
        draws: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        dtSeconds: governorDt,
      });
      budgetPressureNow = decision.pressure;
      currentBudget = decision.budget;
      if (decision.action !== "hold" &&
          decision.nextStep !== qualityStep) {
        applyQuality(decision.nextStep);
      }
      qualityTimer = 0;
      qualityGoodTimer = 0;
    }
    renderer.render(scene, camera);
    if (perfOn && stampMs - lastPerfUiAt >= 250) {
      lastPerfUiAt = stampMs;
      const snap44 = perfMeter.snapshot(perfSceneLabel(), stampMs, heapMbNow());
      const line = formatPerfLine(snap44) +
        ` · orçamento ${currentBudget.scene} q${qualityStep}` +
        ` ${currentBudget.streamMs}+${currentBudget.backgroundMs} ms`;
      // Refino 44: pill de uma linha curta; detalhe no painel.
      const pill44 = snap44.fpsAvg === null
        ? "FPS medindo…"
        : `${snap44.fpsAvg < 10 ? snap44.fpsAvg.toFixed(1).replace(".", ",") : snap44.fpsAvg.toFixed(0)} FPS` +
          (snap44.fpsOnePercentLow !== null
            ? ` · 1% ${snap44.fpsOnePercentLow.toFixed(0)}` : "");
      if (perfEl.textContent !== pill44) perfEl.textContent = pill44;
      if (perfReadout.textContent !== line) {
        perfReadout.textContent = line;
      }
    }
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
      publicInteriors: {
        counts: publicInteriorCounts,
        current: interiorGroup?.userData.publicInterior ?? null,
      },
      player: [player.position.x, player.position.y, player.position.z],
      camera49: [camera.position.x, camera.position.y, camera.position.z],
      camDist49: camDist, camYaw49: camYaw,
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
      // Refino 12: contadores dos marcos P1 para auditoria
      // (planejado/construído por tipo, tris/draws estimados).
      landmarks: landmarkPlanner.stats,
      refino16: {
        batches: refino16Batches,
        shore: refino16Shore,
        commerceInteriors: {
          counts: commerceInteriorCounts,
          current: interiorGroup?.userData.commerceInterior ?? null,
        },
        presence: interiorGroup?.userData.presence ?? null,
      },
      // Refino 21: prévia do modelo local (demo desligada nasce).
      refino21: presence21 ? presencePreview21(presence21) : null,
      // Refino 14: física medida em runtime (sem inventar FPS).
      physics: {
        colliders: collision.physics.stats.colliders,
        queries: collision.physics.stats.queries,
        candidatesChecked: collision.physics.stats.candidatesChecked,
        maxCandidates: collision.physics.stats.maxCandidates,
        surface: lastSurface,
        carDamage: Math.round(carDynamics.damage * 100) / 100,
        enterablesWithDoorPhysics: enterables.length,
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
      spawnProof,
      refino22: {
        gait: gaitParams22(Math.hypot(playerVel.x, playerVel.z)),
        gaitState: gait22State,
        hand: handPose22(mode === "carro" ? 0.85 : 0.25, "L",
          mode === "carro" ? "volante" : "repouso"),
        shadow: contactShadow22({ kind: "avatar", heightAboveGroundM: grounded ? 0 : 1, sunElevationDeg: daylight.sunElevationDeg, sunAzimuthRad: 0, dayFactor01: 1 - daylight.night, footprintWidthM: 0.5, footprintDepthM: 0.35 }),
        door: { ...door22, feasibility: doorFeasibility },
        traffic: trafficParams22(),
      },
      refino23: {
        accessibility: accessibility23,
        neighborhoods: neighborhoods23.neighborhoods.map((r) => ({
          name: r.neighborhood.name, status: r.status, spawn: r.spawn,
          eligibility: r.eligibility,
        })),
      },
      refino24: (() => {
        if (stampMs - regression24At < 2000 && regression24Cache) return regression24Cache;
        regression24At = stampMs;
        const ev = evaluateScene24({
          scene: sceneKind20(), step: qualityStep, device: deviceClass20,
          viewport: { width: window.innerWidth, height: window.innerHeight },
          counts: { pois: world.pois.length, landmarks: world.landmarks.length },
          draws: renderer.info.render.calls,
          triangles: renderer.info.render.triangles,
          labels: [], hudRects: hudRects.map((r, i) => ({
            id: `hud-${i}`, x: r.left, y: r.top,
            width: Math.max(0, r.right - r.left), height: Math.max(0, r.bottom - r.top),
          })),
          declaredMs: { streamMs: currentBudget.streamMs, backgroundMs: currentBudget.backgroundMs, frameTargetMs: 16.7 },
        });
        regression24Cache = {
          status: ev.status, pass: ev.pass, signature: ev.snapshot.signatures.total,
          pressure: ev.budget.pressure, issues: ev.issues,
          note: "ms declarados de orçamento; FPS real só pelo medidor Refino 18",
        };
        return regression24Cache;
      })(),
      refino25: { ...weather25, effects: weatherEffects25(weather25, { hour: daylight.hour }) },
      refino28: {
        budget: weather28Budget,
        windshield: windshield28State,
        wetMaterials: wetMaterialEntries28.length,
        puddlesPlaced: weather28PuddleCount,
        drawCallsMax: 3,
        simulated: true,
      },
      refino30: {
        baselines: evaluateAllBaselines30().map((item) => ({
          id: item.id,
          title: item.title,
          signature: item.signature,
          signatureMatches: item.signatureMatches,
          status: item.status,
          pressure: item.evaluation.budget.pressure,
        })),
        checklist: {
          a56: proofChecklist30("a56").length,
          desktop: proofChecklist30("desktop").length,
        },
        proofTemplate: proofReportTemplate30(
          coarsePointer || lowEnd ? "a56" : "desktop"),
        note: "Baseline sintética; FPS/heap só por leitura real do medidor.",
      },
      refino31: {
        active: routeGuide31 !== null,
        destination: routeGuide31?.destinationName ?? null,
        totalM: routeGuide31?.totalM ?? null,
        maneuvers: routeGuide31?.maneuvers ?? [],
        state: guideState31,
        layout: guideHudLayout31(window.innerWidth, window.innerHeight),
        note: routeGuide31?.note ??
          "Guia sobre a polilinha das vias do dado; sem GPS/trânsito.",
      },
      refino32: {
        urban: urbanLife32({
          hour: daylight.hour, weather: weather25.kind,
          budgetCars: currentBudget.lifeCars,
          budgetPeds: currentBudget.lifePeds, interior: inside !== null,
        }),
        interior: interiorDetail32(interior29Kind),
        queue: queueScene32({
          kind: interior29Kind, hour: daylight.hour,
          weather: weather25.kind,
          demoEnabled: presence21?.localDemoEnabled ?? false,
          waiting: queue29.waiting, serving: queue29.serving,
        }),
      },
      refino33: {
        cacheBudgetBytes: cacheBudget33(
          sceneKind20(), qualityStep, deviceClass20 === "touch"),
        cachePlanExample: planCache33([
          { id: "spawn", bytes: 8 * 1048576, lastUsedMs: stampMs, distanceM: 0, pinned: true, kind: "tile" },
          { id: "rota", bytes: 4 * 1048576, lastUsedMs: stampMs, distanceM: 0, pinned: routeGuide31 !== null, kind: "route" },
          { id: "longe", bytes: 40 * 1048576, lastUsedMs: 0, distanceM: 6000, kind: "derived" },
        ], cacheBudget33(sceneKind20(), qualityStep, deviceClass20 === "touch"), stampMs),
        streamOrderExample: orderStreamTasks33([
          { id: "spawn", kind: "spawn", distanceM: 0, bytes: 2 * 1048576 },
          { id: "longe", kind: "far", distanceM: 3000, bytes: 6 * 1048576 },
        ], currentBudget.streamMs).ordered.map((t) => t.id),
        criticalScenes: evaluateCriticalScenes33(),
        note: "Orçamento sintético declarado; heap/FPS só leitura real.",
      },
      refino34: {
        avatar: avatarPose34({
          speedMps: Math.hypot(playerVel.x, playerVel.z),
          turnRateRadS: 0, grounded,
          timeS: stampMs / 1000,
        }),
        carInterior: carInterior34({
          speedKmh: Math.abs(carSpeed * 3.6), steer01: 0,
          accelMps2: 0, lateralMps2: 0,
        }),
        impactExample: impact34({
          massKg: CAR_MASS_KG, speedKmh: Math.abs(carSpeed * 3.6),
          targetMassKg: 75, friction01: 0.7,
        }),
        npcPushExample: npcPush34({
          approachSpeedKmh: Math.abs(carSpeed * 3.6),
          distanceM: 12, side: 1,
        }),
        camera: camera34({
          speedMps: Math.abs(carSpeed), shakeM: 0, dtS: 0.016,
          clearanceM: 8, desiredDistanceM: 6,
        }),
        note: "Parâmetros declarados dentro do limite GLB; " +
          "sensação só preview + A56/desktop provam.",
      },
      refino35: {
        facadeExample: facadeVariant35({
          seed: 7537, use: "residencial", floors: 2,
          distanceM: 60, qualityStep,
        }),
        streetExample: streetVariant35(7537, "asfalto"),
        vegetationExample: vegetationVariant35(7537, false),
        seaLight: seaLight35({
          wind01: weather25.kind === "vento" ? 0.8
            : weather25.kind === "chuva-forte" ? 0.6 : 0.3,
          sunElevationDeg: daylight.sunElevationDeg,
          wet01: weather25.wetness,
        }),
        repetitionSample: repetition35(
          Array.from({ length: 200 }, (_, i) =>
            facadeVariant35({
              seed: i + 1, use: "residencial", floors: 2,
              distanceM: 60, qualityStep,
            }).signature)),
        note: "Procedural declarado; cor/fachada reais só " +
          "com ortoimagem/foto/Mapillary conferidos.",
      },
      refino36: (() => {
        const mix = mixSounds36([
          { id: "trafego", kind: "trafego", distanceM: 25 },
          { id: "chuva", kind: "chuva", distanceM: 0,
            baseGain01: weather25.kind.startsWith("chuva") ? 0.9 : 0 },
          { id: "murmurio", kind: "murmurio", distanceM: 18 },
          { id: "interior", kind: "interior", distanceM: 4 },
        ], {
          inside: inside !== null, inCar: mode === "carro",
          maxVoices: currentBudget.audioVoices,
        });
        return {
          mix,
          captions: captionQueue36(
            mix.voices.map((v) => ({ kind: v.kind, gain01: v.gain01 })),
            accessibility23.captions),
          access: soundAccess36({
            captions: accessibility23.captions, mono: false,
            reducedMotion: accessibility23.reducedMotion,
          }),
        };
      })(),
      refino37: {
        daylightMode, daylightHour: daylight.hour,
        daylightLabel: daylight.label, night: daylight.night,
        transition: daylightTransition,
        streamBoost: streamBoost37(streamBoostKind),
        streamBoostActive: performance.now() <= streamBoostUntilMs,
        lastCarBring: lastCarBring37,
        carDistM: Math.round(Math.hypot(
          car.group.position.x - player.position.x,
          car.group.position.z - player.position.z)),
        aerialNightLift: aerialNightLift37(daylight.night),
        note: "Horário manual por relógio real; rajada de " +
          "streaming no teleporte/aérea; carro trazido com " +
          "fallback provado, nunca parede.",
      },
      refino38: {
        lastLanding: lastLanding38,
        carDistM: Math.round(Math.hypot(
          car.group.position.x - player.position.x,
          car.group.position.z - player.position.z)),
        night: nightLegibility38(daylight.night),
        note: "Pouso só em calçada/via de pedestre pavimentada, " +
          "olhando ao longo da rua; lote recusado.",
      },
      refino39: {
        journey: interiorJourney39(interior29Kind),
        queue: queuePositions39({
          demoEnabled: presence21?.localDemoEnabled ?? false,
          waiting: queue29.waiting,
        }),
        sweptAvatar: sweptSteps39({
          speedMps: Math.hypot(playerVel.x, playerVel.z),
          dtS: 0.05, radiusM: 0.45,
        }),
        sweptCar: sweptSteps39({
          speedMps: Math.abs(carSpeed), dtS: 0.05, radiusM: 0.9,
        }),
        stopping: stoppingDistance39({
          speedKmh: Math.abs(carSpeed * 3.6), friction01: 0.7,
        }),
        door: doorClearance39({ doorWidthM: 0.9, agentRadiusM: 0.32 }),
        note: "Interior genérico detalhado, presença desativada " +
          "sem aceite; física declarada anti-túnel/atrito/porta.",
      },
      refino40: {
        coverage: historicCoverage40(historicNodes19.map((n) => ({
          kind: n.kind, name: n.name, source: n.source,
          slopePct: n.slope ? n.slope.maxGradePct : null,
        }))),
        visits: historicNodes19.map((n) => ({
          kind: n.kind, name: n.name, ...historicVisit40(n.kind),
        })),
        built: refino19Stats,
        note: "Base completa local: marco só onde o dado nomeia; " +
          "lacuna declarada, presença desativada sem aceite.",
      },
      refino41: {
        sleeveHem: SLEEVE_HEM41,
        sleeveHemOk: sleeveHemVerdict41(SLEEVE_HEM41.protrusionM),
        groundPalette: GROUND_PALETTE41,
        openGround: openGroundDetail41(60),
        note: "Sem anel na manga; chão aberto gasto com detalhe, " +
          "sem inventar lote/uso/cor real.",
      },
      refino42: {
        gait: gait42(Math.hypot(playerVel.x, playerVel.z)),
        npcYield: npcYield42({ distM: 4, closingMps: 1.4 }),
        camera: camera42({ desiredDistM: 6, freeDistM: 6,
          speedMps: Math.abs(carSpeed) }),
        soundCaption: soundCaption42({
          captions: accessibility23.captions,
          interior: mode === "carro", impact: false }),
        note: "Rig existente; sem dedo/porta inventados.",
      },
      refino43: {
        ...neighborhoodCoverage43(world.landmarks),
      },
      refino44: {
        streamTeleporte: streamPlan44("teleporte"),
        streamAerea: streamPlan44("aerea"),
        route: ROUTE44, pin: PIN44, car: CAR44,
        perfPill: perfPill44(window.innerWidth, window.innerHeight),
        refino45: { pill: PERF_PILL45, interior: INTERIOR45,
          carSign: CAR_SIGN45, aerial: aerialBudget45(
            coarsePointer || lowEnd, qualityStep), note: REFINO45_NOTE },
        contextPlace: contextPlace44,
        lastLanding: lastLanding44 ?? lastLanding38,
        nearCamera: nearCameraFade44(3),
        note: REFINO44_NOTE,
      },
      refino46: {
        landmarks: refino46Stats,
        northGap: NORTH_GAP46,
        perf: perfBudget46(coarsePointer || lowEnd, mode === "voar"),
        lastLanding: lastLanding44 ?? lastLanding38,
      },
      refino47: {
        perf: perfBudget48(coarsePointer || lowEnd,
          mode === "voar", qualityStep),
        shore: SHORE47, p2: P2_47, northGap: NORTH_GAP47,
        contextPlace: contextPlace44,
        lastLanding: lastLanding44 ?? lastLanding38,
        player: { x: Math.round(player.position.x),
          z: Math.round(player.position.z),
          inBuilding: !!collision.buildingAt(
            player.position.x, player.position.z) },
        carDistM: Math.round(Math.hypot(
          car.group.position.x - player.position.x,
          car.group.position.z - player.position.z)),
      },
      refino48: {
        perf: perfBudget48(coarsePointer || lowEnd,
          mode === "voar", qualityStep),
        shore: SHORE48, interior: INTERIOR48,
        etaExampleMin: routeEtaMin48(212, "carro"),
        lastLanding: lastLanding44 ?? lastLanding38,
        inside: inside?.place.name ?? null,
        carDistM: Math.round(Math.hypot(
          car.group.position.x - player.position.x,
          car.group.position.z - player.position.z)),
      },
      refino29: {
        graph: routeGraph29?.stats ?? null,
        graphBuildMs: routeGraphBuildMs29,
        route: lastRoute29 ? {
          found: lastRoute29.found,
          mode: lastRoute29.mode,
          distanceM: lastRoute29.distanceM,
          durationMin: lastRoute29.durationMin,
          streets: lastRoute29.streets,
          note: lastRoute29.note,
        } : null,
        interior: interiorService29(interior29Kind),
        queue: queue29,
        attendant: attendantDialogue29(
          interior29Kind, presence21?.localDemoEnabled ?? false,
          attendantStep29),
      },
      refino26: {
        plans: (["comercio", "servico", "reparticao", "saude", "escola", "cultura"] as const).map(interiorPlan26),
        queue: initialQueue26(false),
        attendant: attendantLine26("reparticao", false),
        routeExample: findRoute26([], [], "origem", "destino", "pe"),
      },
      refino27: { privacy: PRIVACY27, checklist: safetyChecklist27() },
      refino19: {
        nodes: historicNodes19.map((n) => ({
          kind: n.kind, name: n.name, source: n.source,
          slopePct: n.slope
            ? Math.round(n.slope.maxGradePct * 10) / 10 : null,
        })),
        built: refino19Stats,
        lastSpawn: lastHistoricSpawn,
        historicInterior: interiorGroup?.userData.historicInterior ?? null,
      },
      perf: perfMeter.snapshot(perfSceneLabel(), performance.now(), heapMbNow()),
      refino20: {
        scene: currentBudget.scene,
        step: qualityStep,
        budget: currentBudget,
        pressure: budgetPressureNow,
        governor: budgetGovernor.lastReason,
        backgroundQueued: backgroundBuildQueue.length,
      },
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

// Refino 11: camada estatica do minimapa (fundo, mar, vias, pinos,
// legenda) desenhada UMA vez em canvas fora da tela. Antes cada
// atualizacao (350 ms) redesenhava grade do mar + todas as vias +
// todos os pinos — custo fixo que pesava sobretudo na vista aerea.
// Por frame de atualizacao so blit + marcadores (voce/carro/alvo).
let minimapStaticCache: {
  world: World; showPins: boolean; width: number; height: number;
  canvas: HTMLCanvasElement;
} | null = null;
function drawMinimapStatic(
  world: World, canvasEl: HTMLCanvasElement, showPins: boolean,
): HTMLCanvasElement {
  const hit = minimapStaticCache;
  if (hit && hit.world === world && hit.showPins === showPins &&
      hit.width === canvasEl.width && hit.height === canvasEl.height) {
    return hit.canvas;
  }
  const off = document.createElement("canvas");
  off.width = canvasEl.width;
  off.height = canvasEl.height;
  const ctx = off.getContext("2d")!;
  const t = world.terrain!;
  const { scale, offsetX, offsetY } = minimapTransform(world, canvasEl);
  const sx = (x: number) => offsetX + (x - t.minX) * scale;
  const sz = (z: number) => offsetY + (z - t.minZ) * scale;
  ctx.fillStyle = "#c8d8c2";
  ctx.fillRect(0, 0, off.width, off.height);
  ctx.fillStyle = "#dcead7";
  ctx.fillRect(
    offsetX, offsetY, (t.maxX - t.minX) * scale, (t.maxZ - t.minZ) * scale,
  );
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
    road.points.forEach((pt, i) => {
      if (i === 0) ctx.moveTo(sx(pt[0]), sz(pt[2]));
      else ctx.lineTo(sx(pt[0]), sz(pt[2]));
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
  // Legenda minima (carro x voce), estatica.
  const legendY = off.height - 21;
  ctx.fillStyle = "rgba(255,255,255,.88)";
  ctx.beginPath();
  ctx.roundRect(6, legendY - 4, 118, 19, 9);
  ctx.fill();
  ctx.font = "700 10px system-ui, sans-serif";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#d92b20";
  ctx.beginPath();
  ctx.roundRect(13, legendY, 11, 11, 2.5);
  ctx.fill();
  ctx.strokeStyle = "white";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = "#33465f";
  ctx.fillText("carro", 28, legendY + 6);
  ctx.fillStyle = "#e4572e";
  ctx.beginPath();
  ctx.arc(76, legendY + 5.5, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "white";
  ctx.stroke();
  ctx.fillStyle = "#33465f";
  ctx.fillText("você", 85, legendY + 6);
  // Refino 17 (minimapa inconsistente): norte, escala e os
  // mesmos marcadores do desenho dinâmico/legenda de pinos.
  // Antes não havia norte nem escala e o rumo do avatar não
  // aparecia — chip, minimapa e rua não se confirmavam.
  ctx.fillStyle = "rgba(255,255,255,.88)";
  ctx.beginPath();
  ctx.roundRect(off.width - 34, 6, 28, 34, 9);
  ctx.fill();
  ctx.fillStyle = "#d94f26";
  ctx.beginPath();
  ctx.moveTo(off.width - 20, 11);
  ctx.lineTo(off.width - 14, 24);
  ctx.lineTo(off.width - 26, 24);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#33465f";
  ctx.font = "800 10px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("N", off.width - 20, 34);
  ctx.textAlign = "left";
  const scaleMeters = scale * 1000 >= 44 ? 1000 : 2000;
  const scalePx = scaleMeters * scale;
  const scaleX = off.width - 10 - scalePx;
  const scaleY = off.height - 12;
  ctx.fillStyle = "rgba(255,255,255,.88)";
  ctx.beginPath();
  ctx.roundRect(scaleX - 6, scaleY - 13, scalePx + 12, 19, 8);
  ctx.fill();
  ctx.strokeStyle = "#33465f";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(scaleX, scaleY);
  ctx.lineTo(scaleX + scalePx, scaleY);
  ctx.moveTo(scaleX, scaleY - 4);
  ctx.lineTo(scaleX, scaleY + 2);
  ctx.moveTo(scaleX + scalePx, scaleY - 4);
  ctx.lineTo(scaleX + scalePx, scaleY + 2);
  ctx.stroke();
  ctx.fillStyle = "#33465f";
  ctx.font = "700 9px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(
    scaleMeters >= 1000 ? `${scaleMeters / 1000} km` : `${scaleMeters} m`,
    scaleX + scalePx / 2, scaleY - 6);
  ctx.textAlign = "left";
  minimapStaticCache = {
    world, showPins, width: canvasEl.width, height: canvasEl.height,
    canvas: off,
  };
  return off;
}

function drawMinimap(
  world: World, player: THREE.Group, carGroup?: THREE.Group,
  showPins = true, aerialTarget?: THREE.Vector3,
  guide31?: RouteGuide31 | null,
): void {
  const canvasEl = document.querySelector<HTMLCanvasElement>("#minimap");
  if (!canvasEl) return;
  const ctx = canvasEl.getContext("2d")!;
  const t = world.terrain!;
  const { scale, offsetX, offsetY } = minimapTransform(world, canvasEl);
  const sx = (x: number) => offsetX + (x - t.minX) * scale;
  const sz = (z: number) => offsetY + (z - t.minZ) * scale;
  ctx.drawImage(drawMinimapStatic(world, canvasEl, showPins), 0, 0);
  // Refino 31: mesma polilinha da rota no minimapa (norte p/ cima,
  // igual à bússola do cartão-guia), destino marcado.
  const routePx31 = minimapRoutePoints31(guide31 ?? null,
    (x, z) => ({ px: sx(x), py: sz(z) }));
  if (routePx31.length >= 2) {
    ctx.strokeStyle = "#ff7a1a"; ctx.lineWidth = 2.5;
    ctx.lineJoin = "round"; ctx.beginPath();
    routePx31.forEach((pt, i) =>
      i === 0 ? ctx.moveTo(pt.px, pt.py) : ctx.lineTo(pt.px, pt.py));
    ctx.stroke();
    const end31 = routePx31[routePx31.length - 1];
    ctx.fillStyle = "#d92b2b"; ctx.beginPath();
    ctx.arc(end31.px, end31.py, 4, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "white"; ctx.lineWidth = 1.5; ctx.stroke();
  }
  if (carGroup) {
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
  // Você: ponto laranja da legenda + cunha de rumo (frente do
  // avatar), p/ conferir chip/rua/minimapa sem girar a câmera.
  const px = sx(player.position.x), pz = sz(player.position.z);
  const heading = Math.atan2(
    Math.cos(player.rotation.y), Math.sin(player.rotation.y));
  ctx.fillStyle = "rgba(228,87,46,.35)";
  ctx.beginPath();
  ctx.moveTo(px, pz);
  ctx.arc(px, pz, 15, heading - 0.42, heading + 0.42);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#e4572e";
  ctx.beginPath();
  ctx.arc(px, pz, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "white";
  ctx.lineWidth = 2;
  ctx.stroke();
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
