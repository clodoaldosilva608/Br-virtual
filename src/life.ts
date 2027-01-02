import * as THREE from "three";
import type { Road } from "./buildings";
import { intersectionKey, type SignalState } from "./signage";
import { registerNightMaterial } from "./daylight";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { REFINO17_CAPS } from "./refino17";
import { REFINO20_CAPS } from "./scene-budget";
import {
  CHAT_RADIUS52, chatDuration52, faceYaw52, presenceBand52,
  respawnBand52,
} from "./refino52";

/**
 * Rua viva — Refino 6, comportamento Refino 13.
 *
 * Tráfego e pedestres dinâmicos perto do jogador, seguindo o
 * traçado real das vias OSM e parando nos semáforos inferidos de
 * signage.ts. Sem marca, sem placa legível e sem asset externo.
 * Carros estacionados do piloto Quatro Cantos são preservados.
 * Densidade é declarada por hora/classe de via — não é contagem
 * real de tráfego. Pools instanciados com teto rígido para o A56.
 *
 * Refino 20: orçamento por cena limita agentes ativos, agente
 * longe (>150 m carro, >120 m pedestre) decide a 15/12 Hz com
 * dt acumulado (perto continua a cada quadro — segurança e
 * leitura não mudam onde o olho está), pisca-alerta genérico
 * em retenção longa reusando as setas, travessia espera também
 * o carro/avatar do jogador em aproximação e o snapshot de
 * áudio ganha pan/distância do pedestre mais próximo.
 *
 * Refino 13: fila com distância de segurança/aceleração/freio
 * suaves (jerk limitado), conversão planejada com desaceleração,
 * trajetória curva e seta genérica, preferência em cruzamento
 * sem semáforo, PARE/dê-a-preferência inferidos pela mesma
 * hierarquia de signage.ts (o recorte OSM não traz
 * traffic_signals/oneway/maxspeed — inferência declarada, nunca
 * inventário), travessia de pedestre com espera na guia e
 * aceitação de brecha, luz de freio por instância e snapshot de
 * áudio por proximidade/velocidade para ambience.ts. Nenhum draw
 * novo: setas reusam o mesh instanciado dos faróis e a bolsa do
 * pedestre reusa o do tronco.
 */

type SurfaceAt = (x: number, z: number) => number;
type Blocked = (x: number, z: number) => boolean;
type SignalStateAt = (
  nodeKey: string, headingAngle: number, elapsed: number,
) => SignalState | null;

export const LIFE_CAPS = {
  movingCars: 36,
  pedestrians: 56,
  parkedCars: 34,
  spawnRadius: 270,
  despawnRadius: 340,
} as const;

const CENTER = { x: -33, z: 78 };
const PILOT_RADIUS = 260;
const PEDESTRIAN = new Set(["footway", "path", "steps", "pedestrian", "cycleway"]);
const RANK: Record<string, number> = {
  trunk: 7, trunk_link: 6, primary: 6, primary_link: 5,
  secondary: 5, secondary_link: 4, tertiary: 4, tertiary_link: 3,
  unclassified: 3, residential: 2, living_street: 1, service: 0,
};
const CAR_SPEED: Record<string, number> = {
  trunk: 12.5, trunk_link: 9, primary: 11, primary_link: 8,
  secondary: 9, secondary_link: 7, tertiary: 7.5, tertiary_link: 6,
  unclassified: 6, residential: 5.5, living_street: 3.5,
};

function seeded(id: number, salt = 0): number {
  const x = Math.sin((id + salt * 7919) * 127.1) * 43758.5453;
  return x - Math.floor(x);
}

const clamp = THREE.MathUtils.clamp;

function angleDiff(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** Velocidade que ainda para em `dist` com desaceleração confortável. */
function brakingSpeed(dist: number, decel: number, target = 0): number {
  return Math.sqrt(target * target + 2 * decel * Math.max(0, dist));
}

interface Route {
  road: Road;
  length: number;
  cumulative: number[];
  /** Direção unitária de cada segmento (sentido da polilinha). */
  segX: number[];
  segZ: number[];
  centerX: number;
  centerZ: number;
  radius: number;
}

interface AgentBase {
  /** Refino 14: empurrão físico (impacto) que decai de volta à rota. */
  pushX: number;
  pushZ: number;
  route: Route;
  dir: 1 | -1;
  s: number;
  speed: number;
  active: boolean;
  /** Sem spawn livre: invisível até o próximo respawn (sem pop). */
  hidden: boolean;
  retryTimer: number;
  x: number;
  z: number;
  renderX: number;
  renderZ: number;
  yaw: number;
  scale: number;
  seed: number;
  /** Refino 20: dt acumulado do tick distante (decimação). */
  tickAccum: number;
  /** Refino 20: ficou fora do orçamento; reativar perto = respawn. */
  dormant: boolean;
}

interface PlannedTurn {
  route: Route;
  dir: 1 | -1;
  /** Ângulo assinado da conversão (rad); + = direita. */
  angle: number;
  nodeKey: string;
  stopRequired: boolean;
  yieldRequired: boolean;
}

interface TurnState {
  p0x: number; p0z: number;
  cx: number; cz: number;
  p1x: number; p1z: number;
  total: number;
  traveled: number;
  exitS: number;
  nodeKey: string;
  speedCap: number;
}

interface CarAgent extends AgentBase {
  color: number;
  /** 0 hatch, 1 sedã, 2 SUV, 3 perua, 4 utilitário. */
  kind: number;
  lengthScale: number;
  heightScale: number;
  widthScale: number;
  cabinScaleY: number;
  cabinScaleZ: number;
  cabinOffsetZ: number;
  wheelScale: number;
  wheelSpin: number;
  steer: number;
  yawRate: number;
  /** Perfil do motorista (declarado, não medido). */
  cruiseFactor: number;
  accelMax: number;
  brakeComfort: number;
  headway: number;
  minGap: number;
  laneOffset: number;
  laneShift: number;
  accelState: number;
  brakeLight: number;
  indicator: -1 | 0 | 1;
  planned: PlannedTurn | null;
  planNodeKey: string;
  turn: TurnState | null;
  hasStopped: boolean;
  waitTime: number;
  holding: boolean;
  /** Refino 20: pisca-alerta em retenção longa (setas juntas). */
  hazard: boolean;
}

interface CrossingState {
  phase: "wait" | "cross";
  fromX: number; fromZ: number;
  toX: number; toZ: number;
  nodeKey: string;
  total: number;
  traveled: number;
  waitTime: number;
  patience: number;
  nextRoute: Route;
  nextDir: 1 | -1;
  nextSide: 1 | -1;
}

interface PedAgent extends AgentBase {
  side: 1 | -1;
  phase: number;
  cruise: number;
  build: number;
  torsoScaleY: number;
  hairStyle: number;
  bagSlot: number;
  bagSide: number;
  crossing: CrossingState | null;
  pauseTimer: number;
  pauseCooldown: number;
  /** Refino 52: yaw do interlocutor durante conversa (null fora). */
  chatYaw: number | null;
  lateralOffset: number;
  lookOffset: number;
}

export interface LifeObstacle {
  x: number;
  z: number;
  radius: number;
  /** Velocidade (m/s) quando conhecida: travessia espera quem vem. */
  vx?: number;
  vz?: number;
}

/** Voz de tráfego para ambience.ts (Refino 13, sem alocação). */
export interface TrafficVoice {
  distance: number;
  speed: number;
  /** + aproximando do ouvinte, - afastando (Doppler contido). */
  radialSpeed: number;
  /** -1 esquerda, +1 direita do ouvinte. */
  pan: number;
}

export interface Life {
  group: THREE.Group;
  update: (
    dt: number, focusX: number, focusZ: number,
    obstacles: LifeObstacle[], hour: number, elapsed: number,
    budget?: { maxCars: number; maxPeds: number },
  ) => void;
  collideCircle: (pos: { x: number; z: number }, radius: number) => boolean;
  /**
   * Refino 14: colisão sólida com NPC/estacionado devolvendo
   * normal/profundidade e empurrando o NPC (pedestre tropeça
   * para o lado, carro cede velocidade e desloca) — sem gore,
   * sem atravessar. `impactSpeed` = velocidade de quem bate.
   */
  collideCircleDetailed: (
    pos: { x: number; z: number }, radius: number,
    impactSpeed: number, byCar: boolean,
  ) => { hit: boolean; nx: number; nz: number; depth: number;
         kind: "npc-carro" | "npc-pedestre" | "estacionado" | null };
  counts: { npcs: number; parkedCars: number; movingCars: number };
  active: { pedestrians: number; movingCars: number };
  /**
   * Até 3 carros mais audíveis perto do ouvinte + nível de
   * pedestres próximos (0..1). Arrays/objeto reusados a cada
   * chamada; o chamador copia o que precisar reter.
   */
  audioSnapshot: (
    listenerX: number, listenerZ: number, listenerYaw: number,
  ) => {
    voices: TrafficVoice[]; pedestrianLevel: number;
    /** Pan (-1..1) do aglomerado de pedestres próximos. */
    pedestrianPan: number;
    /** Distância do pedestre ativo mais próximo (999 = nenhum). */
    nearestPedestrian: number;
  };
  /**
   * Refino 17: chegada de atalho/busca/teleporte. Reposiciona
   * parte dos agentes longe/ocultos nas faixas de chegada
   * (carro 24–95 m, pedestre 15–72 m) p/ a rua pousada ter
   * tráfego/pedestre perceptível já no primeiro quadro, sem
   * nascer em cima do avatar. Devolve quantos moveram.
   */
  reseed: (focusX: number, focusZ: number) =>
    { cars: number; peds: number };
}

function makeRoute(road: Road): Route | null {
  const cumulative = [0];
  const segX: number[] = [];
  const segZ: number[] = [];
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < road.points.length; i++) {
    const [x, , z] = road.points[i];
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    if (i > 0) {
      const [px, , pz] = road.points[i - 1];
      const segLength = Math.hypot(x - px, z - pz);
      cumulative.push(cumulative[i - 1] + segLength);
      segX.push(segLength > 0.001 ? (x - px) / segLength : 0);
      segZ.push(segLength > 0.001 ? (z - pz) / segLength : 1);
    }
  }
  const length = cumulative[cumulative.length - 1];
  if (length < 18) return null;
  return {
    road,
    length,
    cumulative,
    segX,
    segZ,
    centerX: (minX + maxX) / 2,
    centerZ: (minZ + maxZ) / 2,
    radius: Math.hypot(maxX - minX, maxZ - minZ) / 2,
  };
}

interface RoutePoint {
  x: number; z: number; yaw: number; headingX: number; headingZ: number;
}

function routePointInto(
  route: Route, dir: 1 | -1, s: number, lateral: number, out: RoutePoint,
): RoutePoint {
  const along = dir > 0 ? s : route.length - s;
  const clamped = clamp(along, 0, route.length);
  // Busca binária: via longa do eixo tem centenas de segmentos e
  // routePoint roda várias vezes por agente/frame (lookahead).
  let lo = 1;
  let hi = route.cumulative.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (route.cumulative[mid] < clamped) lo = mid + 1;
    else hi = mid;
  }
  const i = lo;
  const segStart = route.cumulative[i - 1];
  const segLength = Math.max(0.001, route.cumulative[i] - segStart);
  const t = clamp((clamped - segStart) / segLength, 0, 1);
  const a = route.road.points[i - 1];
  const b = route.road.points[i];
  const baseX = a[0] + (b[0] - a[0]) * t;
  const baseZ = a[2] + (b[2] - a[2]) * t;
  let headingX = route.segX[i - 1];
  let headingZ = route.segZ[i - 1];
  if (dir < 0) {
    headingX = -headingX;
    headingZ = -headingZ;
  }
  // Direita de quem viaja (mão direita brasileira).
  const rightX = -headingZ;
  const rightZ = headingX;
  out.x = baseX + rightX * lateral;
  out.z = baseZ + rightZ * lateral;
  out.yaw = Math.atan2(headingX, headingZ);
  out.headingX = headingX;
  out.headingZ = headingZ;
  return out;
}

function routePoint(
  route: Route, dir: 1 | -1, s: number, lateral: number,
): RoutePoint {
  return routePointInto(route, dir, s, lateral, {
    x: 0, z: 0, yaw: 0, headingX: 0, headingZ: 1,
  });
}

function endKey(route: Route, dir: 1 | -1): string {
  const point = dir > 0
    ? route.road.points[route.road.points.length - 1]
    : route.road.points[0];
  return intersectionKey(point[0], point[2]);
}

const SKIN = [0x8a5638, 0x6f4229, 0xa9744f, 0xc08a5e, 0x5d3822, 0xb98a68,
  0x7c4b2e, 0xd2a37c];
const SHIRTS = [0xf2ede2, 0x2e6da4, 0xb84a42, 0x3f7d5b, 0xd9a441,
  0x5a5f6e, 0x2b2f36, 0xd98aa0, 0x3a8a84, 0xf0f0f0,
  0x7a4a63, 0x44607a, 0xc7b299, 0x8a5a3b, 0x4f6e4f, 0x9e3d34];
const PANTS = [0x33506e, 0x2b2f36, 0x6e6257, 0x8a8378, 0x4a3b2c, 0x26547c,
  0x3c4652, 0x77685a];
const BAGS = [0x2b2f36, 0x5d4633, 0x33506e, 0x6e3b34, 0x3f5a4a, 0x8a8378];
/**
 * Paleta automotiva contida e ponderada (Refino 8): branco/prata/
 * cinza/preto dominam como na rua real; cor é minoria dessaturada.
 * Nada de roxo/amarelo saturado de brinquedo (screenshot do A56).
 */
const CAR_PALETTE: [number, number][] = [
  [0xf0f0ee, 22], [0xc8ccd2, 16], [0x8b9096, 12], [0x2b2f36, 12],
  [0x565d66, 7], [0xb8b0a2, 5], [0x9e1b22, 6], [0x26547c, 6],
  [0x33523f, 4], [0x6e6257, 4], [0x7a2e35, 3], [0x1f4d4a, 3],
];
function pickCarColor(id: number, salt: number): number {
  const total = CAR_PALETTE.reduce((sum, [, w]) => sum + w, 0);
  let pick = seeded(id, salt) * total;
  for (const [hex, weight] of CAR_PALETTE) {
    pick -= weight;
    if (pick <= 0) return hex;
  }
  return CAR_PALETTE[0][0];
}

/**
 * Arquétipos genéricos sem marca (Refino 13): mesma geometria
 * instanciada, proporções correlacionadas de carroceria/cabine/
 * roda. Distribuição declarada (hatch domina, utilitário é
 * minoria) — não é contagem de frota. Ônibus/moto exigiriam
 * geometria própria e ficam fora deste pool.
 */
interface CarArchetype {
  kind: number;
  length: number; height: number; width: number;
  cabinY: number; cabinZ: number; cabinOffset: number;
  wheel: number;
}
function carArchetype(roll: number): CarArchetype {
  if (roll < 0.42) {
    return { kind: 0, length: 0.98, height: 1.0, width: 0.99,
      cabinY: 1.0, cabinZ: 1.0, cabinOffset: 0, wheel: 0.97 };
  }
  if (roll < 0.72) {
    return { kind: 1, length: 1.08, height: 0.96, width: 1.0,
      cabinY: 0.96, cabinZ: 0.94, cabinOffset: 0.08, wheel: 1.0 };
  }
  if (roll < 0.88) {
    return { kind: 2, length: 1.02, height: 1.15, width: 1.05,
      cabinY: 1.08, cabinZ: 1.08, cabinOffset: -0.06, wheel: 1.09 };
  }
  if (roll < 0.95) {
    return { kind: 3, length: 1.1, height: 1.0, width: 1.0,
      cabinY: 1.0, cabinZ: 1.28, cabinOffset: -0.3, wheel: 1.0 };
  }
  return { kind: 4, length: 1.06, height: 1.24, width: 1.04,
    cabinY: 1.2, cabinZ: 1.34, cabinOffset: 0.12, wheel: 1.03 };
}

export function buildLife(
  roads: Road[], surfaceAt: SurfaceAt, blocked: Blocked,
  signalState: SignalStateAt = () => null,
  initialFocus = CENTER,
): Life {
  const group = new THREE.Group();
  group.name = "life-refino6";

  const carRoutes = roads
    .filter((road) => !PEDESTRIAN.has(road.kind) &&
      road.kind !== "service" && road.width >= 5.5)
    .map(makeRoute)
    .filter((route): route is Route => route !== null);
  const pedRoutes = roads
    .filter((road) => road.kind !== "service" && road.kind !== "steps")
    .map(makeRoute)
    .filter((route): route is Route => route !== null);

  const adjacency = new Map<string, { route: Route; dir: 1 | -1 }[]>();
  const addAdjacency = (routes: Route[]): void => {
    for (const route of routes) {
      const first = route.road.points[0];
      const last = route.road.points[route.road.points.length - 1];
      const firstKey = intersectionKey(first[0], first[2]);
      const lastKey = intersectionKey(last[0], last[2]);
      if (!adjacency.has(firstKey)) adjacency.set(firstKey, []);
      if (!adjacency.has(lastKey)) adjacency.set(lastKey, []);
      adjacency.get(firstKey)!.push({ route, dir: 1 });
      adjacency.get(lastKey)!.push({ route, dir: -1 });
    }
  };
  addAdjacency(carRoutes);
  const carRouteIds = new Set(carRoutes.map((route) => route.road.id));
  addAdjacency(pedRoutes.filter((route) => !carRouteIds.has(route.road.id)));

  /**
   * Hierarquia do nó derivada das vias OSM que nele terminam.
   * É a mesma base da inferência de signage.ts (semáforo/PARE/
   * preferência onde o OSM não tem tag): serve para decidir quem
   * para e quem tem preferência, sem afirmar inventário real.
   */
  interface NodeInfo { x: number; z: number; maxRank: number; arms: number }
  const nodeInfo = new Map<string, NodeInfo>();
  for (const route of carRoutes) {
    const rank = RANK[route.road.kind] ?? 1;
    for (const point of [route.road.points[0],
                         route.road.points[route.road.points.length - 1]]) {
      const key = intersectionKey(point[0], point[2]);
      const info = nodeInfo.get(key);
      if (!info) {
        nodeInfo.set(key, { x: point[0], z: point[2], maxRank: rank, arms: 1 });
      } else {
        info.x += (point[0] - info.x) / (info.arms + 1);
        info.z += (point[2] - info.z) / (info.arms + 1);
        info.maxRank = Math.max(info.maxRank, rank);
        info.arms++;
      }
    }
  }

  let randomState = 987654321;
  const random = (): number => {
    randomState = (randomState * 1664525 + 1013904223) >>> 0;
    return randomState / 4294967296;
  };

  // Cache de candidatos por célula do foco: o spawn inicial roda
  // no carregamento (92%) e o respawn é frequente; filtrar todas
  // as rotas a cada tentativa pesava no A56 sem mudar o resultado.
  const candidateCache = new Map<string, Route[]>();
  const chooseRoute = (
    routes: Route[], focusX: number, focusZ: number,
    minDist: number, maxDist: number, lateralFor: (route: Route) => number,
    clear?: (x: number, z: number) => boolean,
  ): { route: Route; dir: 1 | -1; s: number; x: number; z: number; yaw: number } | null => {
    const cellKey = `${routes === carRoutes ? "c" : "p"}:` +
      `${Math.round(focusX / 80)},${Math.round(focusZ / 80)},${maxDist}`;
    let candidates = candidateCache.get(cellKey);
    if (!candidates) {
      if (candidateCache.size > 24) candidateCache.clear();
      candidates = routes.filter((route) =>
        Math.hypot(route.centerX - focusX, route.centerZ - focusZ) <
          maxDist + 60 + route.radius);
      candidateCache.set(cellKey, candidates);
    }
    for (let attempt = 0; attempt < 90 && candidates.length; attempt++) {
      // Viés para vias maiores no tráfego; pedestre aceita beco/rua.
      const route = candidates[Math.floor(random() * candidates.length)];
      const rank = RANK[route.road.kind] ?? 1;
      if (routes === carRoutes && random() > 0.28 + rank * 0.1) continue;
      const dir = random() > 0.5 ? 1 : -1;
      const s = 8 + random() * Math.max(1, route.length - 16);
      const point = routePoint(route, dir, s, lateralFor(route));
      const dist = Math.hypot(point.x - focusX, point.z - focusZ);
      if (dist < minDist || dist > maxDist || blocked(point.x, point.z) ||
          (clear && !clear(point.x, point.z))) {
        continue;
      }
      return { route, dir, s, x: point.x, z: point.z, yaw: point.yaw };
    }
    return null;
  };

  const carLateral = (route: Route): number =>
    Math.min(route.road.width / 4, 1.85);
  const pedLateral = (route: Route, side: number): number =>
    PEDESTRIAN.has(route.road.kind)
      ? side * Math.min(0.7, route.road.width / 4)
      : side * (route.road.width / 2 + 0.82);

  const cars: CarAgent[] = [];
  const peds: PedAgent[] = [];
  // Spawn nunca nasce sobre outro agente (pop com sobreposição).
  const carClear = (x: number, z: number): boolean =>
    cars.every((car) => !car.active || car.hidden ||
      Math.hypot(car.x - x, car.z - z) > 10) &&
    peds.every((ped) => !ped.active || ped.hidden ||
      Math.hypot(ped.x - x, ped.z - z) > 4);
  const pedClear = (x: number, z: number): boolean =>
    peds.every((ped) => !ped.active || ped.hidden ||
      Math.hypot(ped.x - x, ped.z - z) > 1.4) &&
    cars.every((car) => !car.active || car.hidden ||
      Math.hypot(car.x - x, car.z - z) > 4);

  for (let i = 0; i < LIFE_CAPS.movingCars; i++) {
    const band52 = presenceBand52("car", i);
    const spawn = chooseRoute(
      carRoutes, initialFocus.x, initialFocus.z,
      band52.min, band52.max, carLateral, carClear,
    ) ?? chooseRoute(
      carRoutes, initialFocus.x, initialFocus.z, 28, 255, carLateral, carClear,
    ) ?? chooseRoute(carRoutes, CENTER.x, CENTER.z, 20, 320, carLateral, carClear);
    if (!spawn) break;
    const type = carArchetype(seeded(i, 344));
    const cruiseFactor = 0.82 + seeded(i, 321) * 0.3;
    cars.push({
      ...spawn,
      // Nasce já rolando (longe do foco): rua não parte do zero.
      speed: (CAR_SPEED[spawn.route.road.kind] ?? 6) * cruiseFactor * 0.55,
      active: true,
      hidden: false,
      retryTimer: 0,
      renderX: spawn.x,
      renderZ: spawn.z,
      scale: 0.97 + seeded(i, 301) * 0.06,
      seed: i,
      color: pickCarColor(i, 302),
      kind: type.kind,
      lengthScale: type.length * (0.985 + seeded(i, 303) * 0.03),
      heightScale: type.height * (0.99 + seeded(i, 304) * 0.02),
      widthScale: type.width,
      cabinScaleY: type.cabinY,
      cabinScaleZ: type.cabinZ,
      cabinOffsetZ: type.cabinOffset,
      wheelScale: type.wheel,
      wheelSpin: seeded(i, 305) * Math.PI * 2,
      steer: 0,
      yawRate: 0,
      cruiseFactor,
      accelMax: 1.5 + seeded(i, 322) * 1.0,
      brakeComfort: 2.2 + seeded(i, 323) * 1.1,
      headway: 0.85 + seeded(i, 324) * 0.65,
      minGap: 1.7 + seeded(i, 325) * 1.1,
      laneOffset: (seeded(i, 326) - 0.5) * 0.34,
      laneShift: 0,
      accelState: 0,
      brakeLight: 0,
      indicator: 0,
      planned: null,
      planNodeKey: "",
      turn: null,
      hasStopped: false,
      waitTime: 0,
      holding: false,
      hazard: false,
      tickAccum: 0,
      dormant: false,
      pushX: 0, pushZ: 0,
    });
  }

  let bagCount = 0;
  for (let i = 0; i < LIFE_CAPS.pedestrians; i++) {
    const side = seeded(i, 311) > 0.5 ? 1 : -1;
    const band52 = presenceBand52("ped", i);
    const spawn = chooseRoute(
      pedRoutes, initialFocus.x, initialFocus.z, band52.min, band52.max,
      (route) => pedLateral(route, side), pedClear,
    ) ?? chooseRoute(
      pedRoutes, initialFocus.x, initialFocus.z, 18, 240,
      (route) => pedLateral(route, side), pedClear,
    ) ?? chooseRoute(
      pedRoutes, CENTER.x, CENTER.z, 12, 300,
      (route) => pedLateral(route, side), pedClear,
    );
    if (!spawn) break;
    const cruise = 0.9 + seeded(i, 314) * 0.75;
    const hasBag = seeded(i, 342) < 0.34;
    peds.push({
      ...spawn,
      side,
      speed: cruise,
      active: true,
      hidden: false,
      retryTimer: 0,
      renderX: spawn.x,
      renderZ: spawn.z,
      scale: 0.9 + seeded(i, 312) * 0.17,
      seed: i,
      phase: seeded(i, 313) * Math.PI * 2,
      cruise,
      build: 0.88 + seeded(i, 327) * 0.3,
      torsoScaleY: 0.94 + seeded(i, 328) * 0.16,
      hairStyle: Math.floor(seeded(i, 329) * 4),
      bagSlot: hasBag ? bagCount++ : -1,
      bagSide: seeded(i, 331) > 0.5 ? 1 : -1,
      crossing: null,
      pauseTimer: 0,
      pauseCooldown: 14 + seeded(i, 332) * 55,
      chatYaw: null,
      lateralOffset: 0,
      lookOffset: 0,
      tickAccum: 0,
      dormant: false,
      pushX: 0, pushZ: 0,
    });
  }

  // ---- Geometrias instanciadas ------------------------------------
  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const spinQuaternion = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const color = new THREE.Color();
  const makeInstanced = (
    name: string, geo: THREE.BufferGeometry, mat: THREE.Material,
    capacity: number, dynamic = true,
  ): THREE.InstancedMesh => {
    const mesh = new THREE.InstancedMesh(geo, mat, Math.max(capacity, 1));
    mesh.name = name;
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    if (dynamic) mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(mesh);
    return mesh;
  };

  const torsoGeo = new THREE.CapsuleGeometry(0.21, 0.52, 2, 8);
  torsoGeo.translate(0, 1.08, 0); torsoGeo.scale(1, 1, 0.72);
  const headGeo = new THREE.SphereGeometry(0.145, 10, 8);
  headGeo.translate(0, 1.63, 0); headGeo.scale(0.92, 1.08, 0.98);
  const hairGeo = new THREE.SphereGeometry(
    0.152, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.55,
  );
  hairGeo.translate(0, 1.66, -0.012); hairGeo.scale(0.94, 1.05, 1);
  const legGeo = new THREE.CapsuleGeometry(0.085, 0.62, 2, 6);
  legGeo.translate(0, -0.42, 0);
  const armGeo = new THREE.CapsuleGeometry(0.062, 0.5, 2, 6);
  armGeo.translate(0, -0.34, 0);
  const pedMaterial = (): THREE.MeshStandardMaterial =>
    new THREE.MeshStandardMaterial({ roughness: 0.9 });
  // Bolsa/mochila reusa instâncias extras do mesh do tronco:
  // variedade sem draw novo, só para quem carrega (~1/3).
  const torsos = makeInstanced(
    "ped-torsos", torsoGeo, pedMaterial(), peds.length + bagCount,
  );
  const heads = makeInstanced("ped-heads", headGeo, pedMaterial(), peds.length);
  const hairs = makeInstanced("ped-hairs", hairGeo, pedMaterial(), peds.length);
  const legL = makeInstanced("ped-leg-l", legGeo, pedMaterial(), peds.length);
  const legR = makeInstanced("ped-leg-r", legGeo, pedMaterial(), peds.length);
  const armL = makeInstanced("ped-arm-l", armGeo, pedMaterial(), peds.length);
  const armR = makeInstanced("ped-arm-r", armGeo, pedMaterial(), peds.length);
  peds.forEach((ped, i) => {
    const shirt = SHIRTS[Math.floor(seeded(i, 81) * SHIRTS.length)];
    const skin = SKIN[Math.floor(seeded(i, 82) * SKIN.length)];
    torsos.setColorAt(i, color.setHex(shirt));
    if (ped.bagSlot >= 0) {
      torsos.setColorAt(
        peds.length + ped.bagSlot,
        color.setHex(BAGS[Math.floor(seeded(i, 85) * BAGS.length)]),
      );
    }
    heads.setColorAt(i, color.setHex(skin));
    // Estilo 2 é boné genérico sem marca: cor contida, não cabelo.
    hairs.setColorAt(i, color.setHex(ped.hairStyle === 2
      ? [0x2b3a4a, 0x6e3b34, 0x3f5a4a, 0x8a8378][Math.floor(seeded(i, 86) * 4)]
      : [0x241c16, 0x3a2a1c, 0x14100c, 0x5d4633, 0x77726c][
          Math.floor(seeded(i, 83) * 5)]));
    // Bermuda/vestido: perna na cor da pele, tronco mais longo.
    const bareLegs = seeded(i, 87) < 0.3;
    const pants = bareLegs
      ? skin : PANTS[Math.floor(seeded(i, 84) * PANTS.length)];
    legL.setColorAt(i, color.setHex(pants));
    legR.setColorAt(i, color.setHex(pants));
    armL.setColorAt(i, color.setHex(skin));
    armR.setColorAt(i, color.setHex(skin));
  });

  // Carroceria crível (Refino 8 + 17): 4,18 x 1,78 m, cintura a
  // 0,87 m, capô/tampa inclinados, tumblehome e base recolhida.
  // Refino 17 (boxy): a caixa 1x1x6 tinha lateral plana e quina
  // viva de brinquedo. Agora 4x2x10 segmentos deformados —
  // seção transversal arredondada (ombro curvo, topo coroado),
  // planta com nariz/traseira arredondados em curva suave e
  // sombreamento assado por vértice (ombro claro, saia escura)
  // multiplicando a cor da instância. Sem marca/emblema.
  // Custo medido: corpo 272 tris, cabine 224 (geometria
  // instanciada única; teto de agentes inalterado).
  const bodyGeo = new THREE.BoxGeometry(1.78, 0.60, 4.18, 4, 2, 10);
  {
    const pos = bodyGeo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const z = pos.getZ(i), y = pos.getY(i);
      let x = pos.getX(i);
      const nx = Math.abs(x) / 0.89; // 0 centro, 1 lateral
      const ny = y / 0.30; // -1 base, 1 cintura
      // Planta arredondada: taper suave (smoothstep) nas pontas.
      const endT = Math.min(1, Math.max(0, (Math.abs(z) - 1.35) / 0.74));
      const taper = 1 - endT * endT * (3 - 2 * endT) * 0.20;
      x *= taper;
      // Seção: ombro curvo recolhe o topo, base recolhida.
      if (ny > 0) x *= 1 - ny * ny * 0.10;
      if (ny < 0) x *= 1 + ny * 0.05;
      pos.setX(i, x);
      let yy = y;
      // Topo coroado (capô/tampa convexos, não laje plana).
      if (ny > 0.5) yy += (1 - nx * nx) * 0.035;
      if (y > 0 && z > 1.05) yy -= (z - 1.05) * 0.17;
      if (y > 0 && z < -1.55) yy -= (-z - 1.55) * 0.12;
      // Nariz/traseira descem arredondando p/ o para-choque.
      if (endT > 0) yy -= endT * endT * (ny > 0 ? 0.10 : -0.04);
      pos.setY(i, yy);
      // Sombreamento assado: ombro (ny~0,4 lateral) claro,
      // saia/base escura — lê volume mesmo com luz chapada.
      const shade = 0.78 + 0.22 * Math.max(0, ny * 0.5 + 0.5) +
        (nx > 0.8 && ny > 0 && ny < 0.8 ? 0.06 : 0);
      colors.set([shade, shade, shade], i * 3);
    }
    bodyGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    bodyGeo.computeVertexNormals();
    bodyGeo.translate(0, 0.57, 0);
  }
  // Cabine de vidro estreita com para-brisa/vigia inclinados;
  // teto, pilares e retrovisores vão no trim (cor da carroceria).
  const cabinGeo = new THREE.BoxGeometry(1.52, 0.54, 2.05, 4, 2, 8);
  {
    const pos = cabinGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const z = pos.getZ(i), y = pos.getY(i);
      let x = pos.getX(i);
      const nx = Math.abs(x) / 0.76;
      const ny = y / 0.27;
      // Vidro com tumblehome curvo e teto coroado (Refino 17):
      // antes era caixa de vidro com quina viva.
      if (ny > 0) x *= 1 - ny * ny * 0.17;
      pos.setX(i, x);
      let yy = y;
      if (ny > 0.5) yy += (1 - nx * nx) * 0.045;
      if (y > 0 && z > 0.5) yy -= (z - 0.5) * 0.46;
      if (y > 0 && z < -0.62) yy -= (-z - 0.62) * 0.34;
      pos.setY(i, yy);
    }
    cabinGeo.computeVertexNormals();
    cabinGeo.translate(0, 1.13, -0.16);
  }
  const wheelGeo = new THREE.CylinderGeometry(0.33, 0.33, 0.22, 16);
  wheelGeo.rotateZ(Math.PI / 2);
  // Roda de liga: aro vazado + 5 raios + cubo, em vez do disco
  // prateado sólido que lia como tampa de brinquedo.
  const hubGeo = ((): THREE.BufferGeometry => {
    const parts: THREE.BufferGeometry[] = [];
    const rim = new THREE.CylinderGeometry(0.195, 0.195, 0.17, 14, 1, true);
    rim.rotateZ(Math.PI / 2);
    parts.push(rim);
    const hub = new THREE.CylinderGeometry(0.062, 0.062, 0.19, 8);
    hub.rotateZ(Math.PI / 2);
    parts.push(hub);
    for (let i = 0; i < 5; i++) {
      // Raio em plano dupla-face (2 tris): de lado lê igual à
      // caixa; aro+cubo dão a profundidade.
      const spoke = new THREE.PlaneGeometry(0.06, 0.2);
      spoke.rotateY(Math.PI / 2);
      spoke.translate(0, 0.115, 0);
      spoke.rotateX((i / 5) * Math.PI * 2);
      parts.push(spoke);
    }
    return mergeGeometries(parts.map((g) => g.toNonIndexed()), false)!;
  })();
  const lightGeo = new THREE.BoxGeometry(0.38, 0.11, 0.06);

  /**
   * Trim fundido do NPC (1 draw instanciado): teto e retrovisores
   * na cor do carro (vértice branco × cor da instância), para-
   * choques/grade/saias/pilares/maçanetas escuros e disco de
   * caixa de roda. Sem marca/emblema. ~320 tris/carro.
   */
  const trimGeo = ((): THREE.BufferGeometry => {
    const parts: THREE.BufferGeometry[] = [];
    const add = (
      geo: THREE.BufferGeometry, x: number, y: number, z: number,
      shade: number, rotX = 0, rotY = 0,
    ): void => {
      if (rotX) geo.rotateX(rotX);
      if (rotY) geo.rotateY(rotY);
      geo.translate(x, y, z);
      const count = geo.attributes.position.count;
      const colors = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        colors.set([shade, shade, shade * 1.04], i * 3);
      }
      geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      parts.push(geo.toNonIndexed());
    };
    const box = (w: number, h: number, d: number) =>
      new THREE.BoxGeometry(w, h, d);
    add(box(1.3, 0.07, 1.5), 0, 1.425, -0.2, 1); // teto
    add(box(1.62, 0.22, 0.14), 0, 0.34, 2.03, 0.08); // para-choque diant.
    add(box(1.62, 0.24, 0.14), 0, 0.36, -2.03, 0.08); // traseiro
    add(box(0.74, 0.15, 0.06), 0, 0.67, 2.07, 0.05); // grade sem emblema
    // Refino 17: painel de placa liso claro (sem texto; a cor
    // da instância tinge, então é tom claro da carroceria, não
    // placa branca inventada), antena genérica e escapamento.
    add(box(0.44, 0.13, 0.02), 0, 0.42, 2.11, 1.45);
    add(box(0.44, 0.13, 0.02), 0, 0.48, -2.11, 1.45);
    add(box(0.03, 0.09, 0.22), 0, 1.50, -0.78, 0.12);
    add(box(0.09, 0.06, 0.10), 0.55, 0.22, -2.08, 0.3);
    for (const side of [-1, 1]) {
      add(box(0.05, 0.17, 2.25), side * 0.865, 0.31, 0, 0.09); // saia
      add(box(0.05, 0.64, 0.07), side * 0.7, 1.13, 0.6, 0.06, -0.55); // pilar A
      add(box(0.05, 0.56, 0.09), side * 0.72, 1.14, -0.18, 0.06); // pilar B
      add(box(0.05, 0.62, 0.09), side * 0.7, 1.13, -0.94, 0.06, 0.5); // pilar C
      add(box(0.17, 0.04, 0.05), side * 0.81, 1.02, 0.58, 0.08); // haste
      add(box(0.07, 0.13, 0.19), side * 0.92, 1.06, 0.56, 1); // retrovisor
      for (const hz of [-0.05, -0.85]) {
        add(box(0.03, 0.035, 0.17), side * 0.885, 0.8, hz, 0.1); // maçaneta
      }
      for (const wz of [1.32, -1.32]) {
        // Caixa de roda escura atrás do pneu.
        add(new THREE.CircleGeometry(0.405, 11), side * 0.882, 0.33, wz,
          0.035, 0, side * Math.PI / 2);
      }
      // Refino 17: vinco de ombro + costuras de porta (linhas
      // escuras finas) quebram a lateral plana do NPC.
      add(box(0.02, 0.025, 2.9), side * 0.885, 0.72, -0.1, 0.35);
      for (const dz of [0.62, -0.28, -1.05]) {
        add(box(0.02, 0.52, 0.022), side * 0.888, 0.58, dz, 0.22);
      }
    }
    return mergeGeometries(parts, false)!;
  })();
  const trimMaterial = (): THREE.MeshPhysicalMaterial =>
    new THREE.MeshPhysicalMaterial({
      vertexColors: true, roughness: 0.38, metalness: 0.08,
      clearcoat: 0.65, clearcoatRoughness: 0.2, envMapIntensity: 0.8,
    });
  const paintMaterial = (): THREE.MeshPhysicalMaterial =>
    new THREE.MeshPhysicalMaterial({
      vertexColors: true, // sombreamento assado do Refino 17
      roughness: 0.3, metalness: 0.05, clearcoat: 1,
      clearcoatRoughness: 0.14, envMapIntensity: 0.9,
    });
  const glassMaterial = (): THREE.MeshPhysicalMaterial =>
    new THREE.MeshPhysicalMaterial({
      color: 0x1a2a36, roughness: 0.06, metalness: 0, clearcoat: 1,
      clearcoatRoughness: 0.08, envMapIntensity: 1.25,
    });

  const carBodies = makeInstanced(
    "traffic-bodies", bodyGeo, paintMaterial(), cars.length,
  );
  const carCabins = makeInstanced(
    "traffic-cabins", cabinGeo, glassMaterial(), cars.length,
  );
  const carTrims = makeInstanced(
    "traffic-trims", trimGeo, trimMaterial(), cars.length,
  );
  const carWheels = makeInstanced(
    "traffic-wheels", wheelGeo,
    new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: 0.92 }),
    cars.length * 4,
  );
  const carHubs = makeInstanced(
    "traffic-hubs", hubGeo,
    new THREE.MeshStandardMaterial({
      color: 0xb7bec6, roughness: 0.35, metalness: 0.85,
      side: THREE.DoubleSide,
    }), cars.length * 4,
  );
  const headlightMaterial = new THREE.MeshBasicMaterial({
    color: 0xd8d2bd, toneMapped: false,
  });
  registerNightMaterial(headlightMaterial, {
    kind: "color", dayColor: 0xd8d2bd, nightColor: 0xfff0b8,
  });
  // 2 faróis + 4 setas genéricas por carro no mesmo draw: a cor
  // da instância tinge a seta de âmbar sobre o material do farol
  // e a escala zero apaga fora do piscar (Refino 13).
  const headlights = makeInstanced(
    "traffic-headlights", lightGeo, headlightMaterial, cars.length * 6,
  );
  for (let i = 0; i < cars.length; i++) {
    headlights.setColorAt(i * 6, color.setRGB(1, 1, 1));
    headlights.setColorAt(i * 6 + 1, color.setRGB(1, 1, 1));
    for (let k = 2; k < 6; k++) {
      headlights.setColorAt(i * 6 + k, color.setRGB(1.6, 0.72, 0.08));
    }
  }
  const taillightMaterial = new THREE.MeshBasicMaterial({
    color: 0x7c1a16, toneMapped: false,
  });
  registerNightMaterial(taillightMaterial, {
    kind: "color", dayColor: 0x7c1a16, nightColor: 0xff2a1e,
  });
  const taillights = makeInstanced(
    "traffic-taillights", lightGeo, taillightMaterial, cars.length * 2,
  );
  // Cor da instância = intensidade da luz de freio (0,55 apagada,
  // >1 freando) sobre a cor dia/noite do material.
  for (let i = 0; i < cars.length * 2; i++) {
    taillights.setColorAt(i, color.setRGB(0.55, 0.55, 0.55));
  }
  headlights.castShadow = false;
  taillights.castShadow = false;
  // Cone de farol instanciado (1 draw): feixe visivel no asfalto/
  // neblina a noite, sem SpotLight por NPC.
  const beamGeo = new THREE.ConeGeometry(2.35, 13, 14, 1, true);
  beamGeo.rotateX(-Math.PI / 2);
  beamGeo.translate(0, 0, 6.5);
  const beamMaterial = new THREE.MeshBasicMaterial({
    color: 0xffe6a8, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false,
    side: THREE.DoubleSide, fog: false,
  });
  registerNightMaterial(beamMaterial, {
    kind: "opacity", day: 0, night: 0.11,
  });
  const headlightBeams = makeInstanced(
    "traffic-headlight-beams", beamGeo, beamMaterial, cars.length,
  );
  headlightBeams.castShadow = false;
  headlightBeams.receiveShadow = false;
  headlightBeams.renderOrder = 3;
  cars.forEach((car, i) => {
    carBodies.setColorAt(i, color.setHex(car.color));
    carTrims.setColorAt(i, color.setHex(car.color));
  });

  // ---- Estacionados do piloto (preservados) -----------------------
  interface Parked {
    x: number; z: number; yaw: number; color: number; scale: number;
    lengthScale: number; heightScale: number; widthScale: number;
    cabinScaleY: number; cabinScaleZ: number; cabinOffsetZ: number;
    wheelScale: number;
  }
  const parked: Parked[] = [];
  const pilotRoutes = carRoutes.filter((route) =>
    Math.hypot(route.centerX - CENTER.x, route.centerZ - CENTER.z) <
      PILOT_RADIUS + route.radius);
  for (let i = 0; i < 700 && parked.length < LIFE_CAPS.parkedCars &&
       pilotRoutes.length; i++) {
    const route = pilotRoutes[Math.floor(seeded(i, 91) * pilotRoutes.length)];
    const dir = seeded(i, 92) > 0.5 ? 1 : -1;
    const s = route.length * (0.1 + seeded(i, 93) * 0.8);
    const point = routePoint(
      route, dir, s, Math.min(route.road.width / 2 - 0.9, 2.45),
    );
    if (Math.hypot(point.x - CENTER.x, point.z - CENTER.z) > PILOT_RADIUS ||
        blocked(point.x, point.z) ||
        parked.some((car) => Math.hypot(car.x - point.x, car.z - point.z) < 7)) {
      continue;
    }
    const type = carArchetype(seeded(i, 96));
    parked.push({
      x: point.x, z: point.z, yaw: point.yaw,
      color: pickCarColor(i, 94),
      scale: 0.97 + seeded(i, 95) * 0.06,
      lengthScale: type.length, heightScale: type.height,
      widthScale: type.width,
      cabinScaleY: type.cabinY, cabinScaleZ: type.cabinZ,
      cabinOffsetZ: type.cabinOffset, wheelScale: type.wheel,
    });
  }
  if (parked.length) {
    const bodies = makeInstanced(
      "parked-bodies", bodyGeo, paintMaterial(), parked.length, false,
    );
    const cabins = makeInstanced(
      "parked-cabins", cabinGeo, glassMaterial(), parked.length, false,
    );
    const trims = makeInstanced(
      "parked-trims", trimGeo, trimMaterial(), parked.length, false,
    );
    const wheels = makeInstanced(
      "parked-wheels", wheelGeo,
      new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: 0.92 }),
      parked.length * 4, false,
    );
    const hubs = makeInstanced(
      "parked-hubs", hubGeo,
      new THREE.MeshStandardMaterial({
        color: 0xb7bec6, roughness: 0.35, metalness: 0.85,
        side: THREE.DoubleSide,
      }),
      parked.length * 4, false,
    );
    let wi = 0;
    parked.forEach((car, i) => {
      const y = surfaceAt(car.x, car.z);
      euler.set(0, car.yaw, 0);
      quaternion.setFromEuler(euler);
      pos.set(car.x, y, car.z);
      scl.set(
        car.scale * car.widthScale,
        car.scale * car.heightScale,
        car.scale * car.lengthScale,
      );
      matrix.compose(pos, quaternion, scl);
      bodies.setMatrixAt(i, matrix);
      trims.setMatrixAt(i, matrix);
      // Cabine com matriz própria: perua/utilitário alongam o
      // vidro sem esticar a carroceria inteira.
      const sin0 = Math.sin(car.yaw), cos0 = Math.cos(car.yaw);
      pos.set(
        car.x + sin0 * car.cabinOffsetZ * car.scale, y,
        car.z + cos0 * car.cabinOffsetZ * car.scale,
      );
      scl.set(
        car.scale * car.widthScale,
        car.scale * car.heightScale * car.cabinScaleY,
        car.scale * car.lengthScale * car.cabinScaleZ,
      );
      matrix.compose(pos, quaternion, scl);
      cabins.setMatrixAt(i, matrix);
      bodies.setColorAt(i, color.setHex(car.color));
      trims.setColorAt(i, color.setHex(car.color));
      const sin = Math.sin(car.yaw), cos = Math.cos(car.yaw);
      for (const [lx, lz] of [[-0.78, 1.32], [0.78, 1.32],
                              [-0.78, -1.32], [0.78, -1.32]] as const) {
        pos.set(
          car.x + (lx * car.widthScale * cos +
            lz * car.lengthScale * sin) * car.scale,
          y + 0.33 * car.scale * car.wheelScale,
          car.z + (-lx * car.widthScale * sin +
            lz * car.lengthScale * cos) * car.scale,
        );
        const ws = car.scale * car.wheelScale;
        scl.set(ws, ws, ws);
        matrix.compose(pos, quaternion, scl);
        wheels.setMatrixAt(wi, matrix);
        hubs.setMatrixAt(wi, matrix);
        wi++;
      }
    });
  }

  // Sombra de contato instanciada única (Refino 8): carros em
  // movimento, estacionados e pedestres num draw só (2 tris cada).
  // Ancora o NPC quando o mapa de sombra dinâmico está fraco/
  // econômico no A56, sem mancha: núcleo sob a carroceria e borda
  // radial suave desenhados no canvas.
  const contactShadow = ((): THREE.InstancedMesh => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext("2d")!;
    const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 62);
    grad.addColorStop(0, "rgba(8,10,12,0.62)");
    grad.addColorStop(0.62, "rgba(8,10,12,0.34)");
    grad.addColorStop(1, "rgba(8,10,12,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    const texture = new THREE.CanvasTexture(canvas);
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    const mesh = makeInstanced(
      "life-contact-shadows", geo,
      new THREE.MeshBasicMaterial({
        map: texture, transparent: true, opacity: 0.72,
        depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
      }),
      cars.length + parked.length + peds.length,
    );
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.renderOrder = 2;
    parked.forEach((car, i) => {
      euler.set(0, car.yaw, 0);
      quaternion.setFromEuler(euler);
      pos.set(car.x, surfaceAt(car.x, car.z) + 0.045, car.z);
      scl.set(
        2.02 * car.scale * car.widthScale, 1,
        4.32 * car.scale * car.lengthScale,
      );
      matrix.compose(pos, quaternion, scl);
      mesh.setMatrixAt(cars.length + i, matrix);
    });
    return mesh;
  })();

  const ptA: RoutePoint = { x: 0, z: 0, yaw: 0, headingX: 0, headingZ: 1 };
  const ptB: RoutePoint = { x: 0, z: 0, yaw: 0, headingX: 0, headingZ: 1 };
  const xAxis = new THREE.Vector3(1, 0, 0);
  const localMatrix = new THREE.Matrix4();
  const pivotMatrix = new THREE.Matrix4();
  const localQuat = new THREE.Quaternion();
  const localEuler = new THREE.Euler();
  const localPos = new THREE.Vector3();
  const localScl = new THREE.Vector3();

  const nextRoute = (
    agent: AgentBase, pedestrian: boolean, headingYaw = agent.yaw,
  ): { route: Route; dir: 1 | -1 } | null => {
    const options = (adjacency.get(endKey(agent.route, agent.dir)) ?? [])
      .filter((option) => pedestrian
        ? option.route.road.kind !== "service"
        : !PEDESTRIAN.has(option.route.road.kind) &&
          option.route.road.kind !== "service" &&
          option.route.road.width >= 5.5)
      .filter((option) =>
        !(option.route.road.id === agent.route.road.id &&
          option.dir === -agent.dir));
    if (!options.length) return null;
    const headingX = Math.sin(headingYaw);
    const headingZ = Math.cos(headingYaw);
    const scored = options.map((option) => {
      const point = routePoint(option.route, option.dir, 2, 0);
      const straight = Math.sin(point.yaw) * headingX +
        Math.cos(point.yaw) * headingZ;
      return {
        option,
        score: straight * 2.2 + (RANK[option.route.road.kind] ?? 1) * 0.22 +
          random() * 1.15,
      };
    }).sort((a, b) => b.score - a.score);
    return scored[0].option;
  };

  const respawnCar = (
    car: CarAgent, focusX: number, focusZ: number,
    band: { min: number; max: number } = respawnBand52("car", random()),
  ): boolean => {
    const spawn = chooseRoute(
      carRoutes, focusX, focusZ, band.min, band.max, carLateral, carClear,
    );
    if (!spawn) return false;
    Object.assign(car, spawn, {
      speed: (CAR_SPEED[spawn.route.road.kind] ?? 6) * car.cruiseFactor * 0.55,
      renderX: spawn.x,
      renderZ: spawn.z,
      hidden: false,
      planned: null,
      planNodeKey: "",
      turn: null,
      hasStopped: false,
      waitTime: 0,
      indicator: 0,
      accelState: 0,
      laneShift: 0,
      hazard: false,
      tickAccum: 0,
      dormant: false,
      pushX: 0, pushZ: 0,
    });
    return true;
  };
  const respawnPed = (
    ped: PedAgent, focusX: number, focusZ: number,
    band: { min: number; max: number } = respawnBand52("ped", random()),
  ): boolean => {
    const spawn = chooseRoute(
      pedRoutes, focusX, focusZ, band.min, band.max,
      (route) => pedLateral(route, ped.side), pedClear,
    );
    if (!spawn) return false;
    Object.assign(ped, spawn, {
      speed: ped.cruise,
      renderX: spawn.x,
      renderZ: spawn.z,
      hidden: false,
      crossing: null,
      pauseTimer: 0,
      chatYaw: null,
      lateralOffset: 0,
      tickAccum: 0,
      dormant: false,
      pushX: 0, pushZ: 0,
    });
    return true;
  };

  const densityTargets = (
    focusX: number, focusZ: number, hour: number,
  ): { cars: number; peds: number } => {
    const historic = Math.hypot(focusX - CENTER.x, focusZ - CENTER.z) < 650;
    const peak = (hour >= 6.5 && hour < 9.5) || (hour >= 16.5 && hour < 19.5);
    const night = hour < 5.5 || hour >= 22.5;
    return {
      // Refino 54: teto histórico sufocava a cidade viva (11
      // carros p/ raio de 250 m = rua vazia no enquadramento).
      cars: Math.min(cars.length, historic
        ? (night ? 8 : peak ? 20 : 18)
        : night ? 10 : peak ? 34 : 25),
      peds: Math.min(peds.length, historic ? (night ? 16 : 42)
        : night ? 14 : peak ? 48 : 36),
    };
  };

  const active = { pedestrians: 0, movingCars: 0 };

  /**
   * Planeja a próxima conversão ~36 m antes do nó: é o que permite
   * desacelerar, ligar a seta e ceder preferência antes de chegar,
   * em vez de trocar de rota com salto no fim da via.
   */
  const planTurn = (car: CarAgent, elapsed: number): void => {
    const nodeKey = endKey(car.route, car.dir);
    if (car.planNodeKey === nodeKey) return;
    car.planNodeKey = nodeKey;
    car.hasStopped = false;
    car.waitTime = 0;
    routePointInto(car.route, car.dir, car.route.length, 0, ptA);
    const next = nextRoute(car, false, ptA.yaw);
    if (!next) {
      car.planned = null;
      return;
    }
    routePointInto(next.route, next.dir, 3, 0, ptB);
    const forward = ptB.headingX * ptA.headingX + ptB.headingZ * ptA.headingZ;
    const right = ptB.headingX * -ptA.headingZ + ptB.headingZ * ptA.headingX;
    const info = nodeInfo.get(nodeKey);
    const rank = RANK[car.route.road.kind] ?? 1;
    const maxRank = info?.maxRank ?? rank;
    const signalled = signalState(nodeKey, ptA.yaw, elapsed) !== null;
    car.planned = {
      route: next.route,
      dir: next.dir,
      angle: Math.atan2(right, forward),
      nodeKey,
      // Mesma inferência declarada das placas de signage.ts:
      // PARE em via menor contra via maior, preferência em
      // coletora contra arterial, só sem semáforo inferido.
      stopRequired: !signalled && rank <= 2 && maxRank >= 4,
      yieldRequired: !signalled && rank === 4 && maxRank >= 6,
    };
  };

  /**
   * Quem deve ceder neste nó. Sem semáforo: via maior primeiro,
   * depois quem chega antes, conversão à esquerda cede ao fluxo
   * contrário; carro já dentro da caixa sempre tem preferência.
   * Com semáforo verde, só a esquerda cede. Empate parado é
   * desfeito por espera + semente, sem os dois avançarem juntos.
   */
  const mustYield = (car: CarAgent, elapsed: number): boolean => {
    const planned = car.planned;
    if (!planned) return false;
    const info = nodeInfo.get(planned.nodeKey);
    if (!info || info.arms < 3) return false;
    const myRank = RANK[car.route.road.kind] ?? 1;
    const myState = signalState(planned.nodeKey, car.yaw, elapsed);
    if (myState === "red") return false; // o semáforo já segura
    const leftTurn = planned.angle < -0.38;
    const headingX = Math.sin(car.yaw);
    const headingZ = Math.cos(car.yaw);
    const myArrival = (car.route.length - car.s) / Math.max(car.speed, 1.2);
    for (const other of cars) {
      if (other === car || !other.active || other.hidden) continue;
      if (other.turn?.nodeKey === planned.nodeKey) return true;
      if (other.route.road.id === car.route.road.id &&
          other.dir === car.dir) continue;
      const otherHeadingX = Math.sin(other.yaw);
      const otherHeadingZ = Math.cos(other.yaw);
      const dot = headingX * otherHeadingX + headingZ * otherHeadingZ;
      const distToBox = Math.hypot(other.x - info.x, other.z - info.z);
      // Linha de retenção fica a 8,6 m do centro: quem espera nela
      // NÃO está na caixa, senão todos cedem a todos e trava.
      if (distToBox < 7.0 && (other.speed > 0.35 || other.turn)) {
        if (dot > 0.85) continue; // mesmo sentido: fila resolve
        return true;
      }
      if (endKey(other.route, other.dir) !== planned.nodeKey) continue;
      const otherDist = other.route.length - other.s;
      if (otherDist > 30) continue;
      const otherState = signalState(planned.nodeKey, other.yaw, elapsed);
      if (myState === "green" && otherState === "red") continue;
      // Braço oposto em linha reta não cede (só a esquerda cede);
      // mesmo sentido é fila, não preferência.
      if (dot > 0.72) continue;
      if (dot < -0.72 && !leftTurn) continue;
      if (leftTurn && dot < -0.72 && otherDist < 30) {
        if (!(other.speed < 0.3 && car.waitTime > 6)) return true;
        continue;
      }
      if (myState === "green" && otherState === "green") continue;
      if (planned.stopRequired && !car.hasStopped) continue;
      if (Math.abs(dot) < 0.72 && other.speed > 1.5 &&
          otherDist / other.speed < 1.25 && otherDist < 20) return true;
      const otherRank = RANK[other.route.road.kind] ?? 1;
      const otherArrival = otherDist / Math.max(other.speed, 1.2);
      const otherFirst = otherRank > myRank ||
        (otherRank === myRank && otherArrival < myArrival - 1.2) ||
        (otherRank === myRank &&
          Math.abs(otherArrival - myArrival) <= 1.2 &&
          other.seed < car.seed);
      if (!otherFirst) continue;
      if (other.speed < 0.3 && car.waitTime > 4.5 &&
          car.seed < other.seed) continue;
      if (other.speed < 0.3 && car.waitTime > 9) continue;
      if (other.speed < 0.3 && otherDist > 16 && car.waitTime > 7) continue;
      return true;
    }
    return false;
  };

  /** Teto de velocidade pela curvatura à frente na polilinha. */
  const curveCap = (car: CarAgent, cruise: number): number => {
    let cap = cruise;
    for (const look of [7, 14, 22]) {
      if (car.s + look >= car.route.length) break;
      routePointInto(car.route, car.dir, car.s + look, 0, ptA);
      const bend = Math.abs(angleDiff(ptA.yaw, car.yaw));
      if (bend < 0.12) continue;
      const radius = look / bend;
      cap = Math.min(cap, clamp(Math.sqrt(1.85 * radius), 2.6, cruise));
    }
    return cap;
  };

  const startTurn = (car: CarAgent): void => {
    const planned = car.planned!;
    const lateral = clamp(
      carLateral(car.route) + car.laneOffset,
      0.6, Math.max(0.6, car.route.road.width / 2 - 0.95),
    );
    routePointInto(car.route, car.dir, car.route.length, lateral, ptA);
    const exitS = clamp(5.5 + Math.abs(planned.angle) * 3.2, 6, 11);
    routePointInto(
      planned.route, planned.dir, exitS,
      carLateral(planned.route) + car.laneOffset, ptB,
    );
    const cx = ptA.x + ptA.headingX * exitS * 0.75;
    const cz = ptA.z + ptA.headingZ * exitS * 0.75;
    let total = 0;
    let prevX = ptA.x;
    let prevZ = ptA.z;
    for (let i = 1; i <= 8; i++) {
      const u = i / 8;
      const v = 1 - u;
      const bx = v * v * ptA.x + 2 * v * u * cx + u * u * ptB.x;
      const bz = v * v * ptA.z + 2 * v * u * cz + u * u * ptB.z;
      total += Math.hypot(bx - prevX, bz - prevZ);
      prevX = bx;
      prevZ = bz;
    }
    car.turn = {
      p0x: ptA.x, p0z: ptA.z, cx, cz, p1x: ptB.x, p1z: ptB.z,
      total: Math.max(total, 1),
      traveled: 0,
      exitS,
      nodeKey: planned.nodeKey,
      speedCap: clamp(
        Math.sqrt(2.0 * total / Math.max(Math.abs(planned.angle), 0.35)),
        2.3, 6.8,
      ),
    };
    car.route = planned.route;
    car.dir = planned.dir;
    car.s = 0.5;
    car.planned = null;
    car.planNodeKey = "";
    car.hasStopped = false;
    car.waitTime = 0;
  };

  const updateCars = (
    dt: number, focusX: number, focusZ: number,
    obstacles: LifeObstacle[], elapsed: number, target: number,
  ): void => {
    let visible = 0;
    cars.forEach((car, index) => {
      car.active = index < target;
      if (!car.active) {
        car.indicator = 0;
        car.hazard = false;
        car.dormant = true;
        return;
      }
      if (car.dormant) {
        car.dormant = false;
        // Voltou ao orçamento (saiu do interior/degrau subiu):
        // se congelou perto do foco, renasce na faixa normal em
        // vez de pipocar na frente do avatar.
        if (Math.hypot(car.x - focusX, car.z - focusZ) < 70) {
          respawnCar(car, focusX, focusZ);
        }
      }
      if (car.hidden) {
        car.retryTimer -= dt;
        if (car.retryTimer <= 0 && !respawnCar(car, focusX, focusZ)) {
          car.retryTimer = 1.4;
        }
        if (car.hidden) return;
      }
      const focusDist = Math.hypot(car.x - focusX, car.z - focusZ);
      // Refino 20: longe do foco o comportamento decide a
      // 15 Hz com dt acumulado (matriz continua todo quadro);
      // perto é todo quadro, como antes.
      let stepDt = dt;
      if (focusDist > REFINO20_CAPS.farCarMeters && !car.turn) {
        car.tickAccum += dt;
        if (car.tickAccum < 1 / REFINO20_CAPS.farCarTickHz) {
          visible++;
          return;
        }
        stepDt = Math.min(car.tickAccum, 0.12);
        car.tickAccum = 0;
      } else {
        car.tickAccum = 0;
      }
      if (focusDist > LIFE_CAPS.despawnRadius &&
          !respawnCar(car, focusX, focusZ)) {
        car.hidden = true;
        car.retryTimer = 1.4;
        car.speed = 0;
        return;
      }
      // Recicla quem derivou para longe: sem isto o tráfego vira
      // um anel a 250-340 m e nada passa perto do jogador parado.
      if (focusDist > 252) respawnCar(car, focusX, focusZ);
      visible++;

      const cruise = (CAR_SPEED[car.route.road.kind] ?? 6) *
        car.cruiseFactor *
        (car.route.road.width < 6.5 ? 0.74 : 1);
      let desired = cruise;
      car.holding = false;
      const distToNode = car.route.length - car.s;
      if (!car.turn && distToNode < 38) planTurn(car, elapsed);
      if (car.turn) {
        desired = Math.min(desired, car.turn.speedCap);
      } else {
        desired = Math.min(desired, curveCap(car, cruise));
      }

      // Aproximação do cruzamento: semáforo, PARE/preferência
      // inferidos e desaceleração da conversão, todos pela curva
      // de frenagem confortável até a linha de retenção.
      if (car.planned && !car.turn && distToNode < 42) {
        const planned = car.planned;
        const stopLine = distToNode - 8.6;
        const committed = stopLine < -3.2;
        const state = committed
          ? null : signalState(planned.nodeKey, car.yaw, elapsed);
        if (state === "red") {
          desired = Math.min(desired,
            brakingSpeed(stopLine, car.brakeComfort * 0.85));
          car.holding = desired < 1;
        } else if (state === "yellow") {
          // Só para se der para parar confortável antes da linha;
          // perto demais, atravessa sem freada brusca no meio.
          const stopDist = car.speed * car.speed /
            (2 * car.brakeComfort * 1.15) + 1.5;
          if (stopLine > stopDist) {
            desired = Math.min(desired,
              brakingSpeed(stopLine, car.brakeComfort * 0.9));
            car.holding = desired < 1;
          }
        } else if (!committed && planned.stopRequired && !car.hasStopped) {
          desired = Math.min(desired,
            brakingSpeed(stopLine, car.brakeComfort * 0.8));
          car.holding = desired < 1;
          if (car.speed < 0.3 && stopLine < 3) car.hasStopped = true;
        }
        if (!committed && distToNode < 34 && mustYield(car, elapsed)) {
          desired = Math.min(desired,
            brakingSpeed(stopLine, car.brakeComfort * 0.85));
          car.holding = desired < 1.2;
        }
        if (Math.abs(planned.angle) > 0.38) {
          const turnSpeed = clamp(4.8 - Math.abs(planned.angle) * 1.35, 2.4, 4.6);
          desired = Math.min(desired, brakingSpeed(
            Math.max(0, distToNode - 2), car.brakeComfort * 0.7, turnSpeed,
          ));
        }
        if (car.holding && stopLine > -3.2 && stopLine < 3.2) {
          desired = Math.min(desired, Math.max(0, stopLine) * 0.6 + 0.12);
        }
        car.indicator = distToNode < 30 && Math.abs(planned.angle) > 0.35
          ? (planned.angle > 0 ? 1 : -1) : 0;
      } else if (!car.turn) {
        car.indicator = 0;
      }

      const headingX = Math.sin(car.yaw);
      const headingZ = Math.cos(car.yaw);
      let laneShiftTarget = 0;
      // Fila (mesma via/sentido) com distância de segurança por
      // velocidade + proximidade geral (merge/conversão) e
      // estreitamento com fluxo contrário em via estreita.
      for (const other of cars) {
        if (other === car || !other.active || other.hidden) continue;
        const relX = other.x - car.x;
        const relZ = other.z - car.z;
        const ahead = relX * headingX + relZ * headingZ;
        const lateral = Math.abs(relX * headingZ - relZ * headingX);
        // Vale também convertendo: a rota já é a de saída e o
        // s avança pela curva, então a fila da saída é respeitada.
        if (other.route.road.id === car.route.road.id &&
            other.dir === car.dir && other.s > car.s) {
          const gap = other.s - car.s;
          if (gap < 22) {
            const bumper = gap -
              2.09 * (car.lengthScale + other.lengthScale);
            const closing = Math.max(0, car.speed - other.speed);
            const wanted = car.minGap + car.speed * car.headway +
              car.speed * closing /
                (2 * Math.sqrt(car.accelMax * car.brakeComfort));
            if (bumper < wanted + 10) {
              desired = Math.min(desired, other.speed * 0.92 +
                brakingSpeed(bumper - car.minGap, car.brakeComfort) * 0.72);
              if (bumper < car.minGap) {
                desired = Math.min(desired, other.speed * 0.8);
              }
              if (bumper < 0.8) {
                desired = Math.min(desired, other.speed * 0.45);
              }
              car.holding = car.holding || desired < 1;
            }
          }
          continue;
        }
        if (ahead <= 0 || ahead > 16 || lateral > 2.0) continue;
        const dot = headingX * Math.sin(other.yaw) +
          headingZ * Math.cos(other.yaw);
        if (dot > -0.35) {
          desired = Math.min(desired,
            brakingSpeed(ahead - 4.6, car.brakeComfort * 0.95,
              other.speed * 0.8));
          if (ahead < 5.2) desired = Math.min(desired, other.speed * 0.7);
          if (ahead < 4.2) desired = Math.min(desired, other.speed * 0.45);
          car.holding = car.holding || desired < 1;
        } else if (dot < -0.72 && lateral < 1.3) {
          desired = Math.min(desired, 3.4);
          laneShiftTarget = 0.38;
        }
      }
      // Pedestre na pista/travessia e obstáculo do jogador.
      for (const ped of peds) {
        if (!ped.active || ped.hidden) continue;
        const relX = ped.x - car.x;
        const relZ = ped.z - car.z;
        const ahead = relX * headingX + relZ * headingZ;
        const lateral = Math.abs(relX * headingZ - relZ * headingX);
        // Refino 20: alcance de frenagem cresce com a velocidade
        // (a 12 m/s enxerga o pedestre a ~24 m, não só a 16 m).
        if (ahead > 0 && ahead < 16 + car.speed * 0.7 &&
            lateral < 1.65 + Math.min(0.35, car.speed * 0.02)) {
          desired = Math.min(desired,
            brakingSpeed(ahead - 4.8, car.brakeComfort));
          car.holding = car.holding || desired < 1;
        }
      }
      for (const obstacle of obstacles) {
        const relX = obstacle.x - car.x;
        const relZ = obstacle.z - car.z;
        const ahead = relX * headingX + relZ * headingZ;
        const lateral = Math.abs(relX * headingZ - relZ * headingX);
        if (ahead > 0 && ahead < 14 + car.speed * 0.5 &&
            lateral < 1.3 + obstacle.radius) {
          desired = Math.min(desired, brakingSpeed(
            ahead - (3.8 + obstacle.radius), car.brakeComfort,
          ));
          car.holding = car.holding || desired < 1;
        }
      }
      // Refino 14: obstáculo sólido à frente (muro/árvore de
      // canteiro/peça que invadiu a pista) freia o tráfego —
      // carro NPC não entra em calçada/prédio nem atravessa peça.
      {
        const aheadDist = 3.2 + car.speed * 0.55;
        if (blocked(car.x + headingX * aheadDist,
                    car.z + headingZ * aheadDist)) {
          desired = Math.min(desired,
            brakingSpeed(aheadDist - 3.0, car.brakeComfort));
          car.holding = car.holding || desired < 1;
        }
      }
      car.laneShift += (laneShiftTarget - car.laneShift) *
        Math.min(1, stepDt * 1.6);

      const prevCarX = car.x, prevCarZ = car.z;
      // Aceleração/freio com jerk limitado: sem tranco ao sair da
      // fila nem mergulho instantâneo ao frear.
      const accelCap = car.accelMax *
        clamp(1 - car.speed / (cruise * 1.7), 0.35, 1);
      const wantedAccel = clamp(
        (desired - car.speed) * 0.95, -car.brakeComfort * 1.7, accelCap,
      );
      const jerk = wantedAccel < car.accelState ? 7.5 : 3.0;
      car.accelState += clamp(
        wantedAccel - car.accelState, -jerk * stepDt, jerk * stepDt,
      );
      car.speed = Math.max(0, car.speed + car.accelState * stepDt);
      if (desired < 0.05 && car.speed < 0.09) {
        car.speed = 0;
        car.accelState = 0;
      }
      if (car.speed < 0.3 && (car.holding || desired < 0.4)) {
        car.waitTime += stepDt;
      } else {
        car.waitTime = Math.max(0, car.waitTime - stepDt * 2);
      }
      // Pisca-alerta genérico só em retenção longa parado
      // (fila/semáforo travado): vida sem draw novo.
      car.hazard = car.holding && car.speed < 0.3 && car.waitTime > 14;
      const brakeTarget = car.accelState < -0.55 ||
        (car.speed < 0.12 && car.holding) ? 1 : 0;
      car.brakeLight += (brakeTarget - car.brakeLight) *
        Math.min(1, stepDt * 9);

      // Avanço: curva de conversão (Bézier) ou traçado da via,
      // com yaw limitado por taxa (sem salto de direção).
      let targetYaw = car.yaw;
      if (car.turn) {
        const turn = car.turn;
        turn.traveled += car.speed * stepDt;
        const u = clamp(turn.traveled / turn.total, 0, 1);
        const v = 1 - u;
        car.x = v * v * turn.p0x + 2 * v * u * turn.cx + u * u * turn.p1x;
        car.z = v * v * turn.p0z + 2 * v * u * turn.cz + u * u * turn.p1z;
        const dx = 2 * v * (turn.cx - turn.p0x) + 2 * u * (turn.p1x - turn.cx);
        const dz = 2 * v * (turn.cz - turn.p0z) + 2 * u * (turn.p1z - turn.cz);
        if (Math.hypot(dx, dz) > 0.001) targetYaw = Math.atan2(dx, dz);
        car.s = 0.5 + (turn.exitS - 0.5) * u;
        if (u >= 1) {
          car.turn = null;
          car.indicator = 0;
          car.s = turn.exitS;
        }
      } else {
        car.s += car.speed * stepDt;
        if (car.s >= car.route.length - 0.5) {
          if (car.planned) {
            startTurn(car);
          } else if (!respawnCar(car, focusX, focusZ)) {
            car.hidden = true;
            car.retryTimer = 1.4;
            car.speed = 0;
            return;
          }
        }
        if (!car.turn) {
          routePointInto(
            car.route, car.dir, car.s,
            clamp(
              carLateral(car.route) + car.laneOffset + car.laneShift,
              0.6, Math.max(0.6, car.route.road.width / 2 - 0.95),
            ), ptA,
          );
          car.x = ptA.x;
          car.z = ptA.z;
          targetYaw = ptA.yaw;
        }
      }
      // Conversão não entra em prédio/peça: se o passo pousou
      // dentro de obstáculo sólido, volta e freia (sem atravessar).
      if (blocked(car.x, car.z) && !blocked(prevCarX, prevCarZ)) {
        car.x = prevCarX;
        car.z = prevCarZ;
        car.speed = Math.min(car.speed, 0.8);
      }
      // Empurrão de impacto decai e volta à rota sem salto.
      car.x += car.pushX;
      car.z += car.pushZ;
      const pushDecay = Math.exp(-stepDt * 2.6);
      car.pushX *= pushDecay;
      car.pushZ *= pushDecay;
      const yawDiff = angleDiff(targetYaw, car.yaw);
      const maxYawStep = (0.28 + car.speed * 0.17) * stepDt;
      const yawStep = clamp(yawDiff, -maxYawStep, maxYawStep);
      car.yaw += yawStep;
      car.yawRate = stepDt > 0 ? yawStep / stepDt : 0;
      const steerTarget = clamp(
        Math.atan(2.64 * car.yawRate / Math.max(car.speed, 1.2)),
        -0.55, 0.55,
      );
      car.steer += (steerTarget - car.steer) * Math.min(1, stepDt * 6);
      car.wheelSpin += (car.speed / (0.33 * car.wheelScale)) * stepDt;
      const smooth = Math.min(1, stepDt * (car.turn ? 14 : 7));
      car.renderX += (car.x - car.renderX) * smooth;
      car.renderZ += (car.z - car.renderZ) * smooth;
    });

    cars.forEach((car, i) => {
      const y = surfaceAt(car.renderX, car.renderZ);
      const scale = car.active && !car.hidden ? car.scale : 0.0001;
      const pitch = clamp(-car.accelState * 0.0075, -0.028, 0.024);
      const roll = clamp(car.yawRate * car.speed * 0.005, -0.035, 0.035);
      euler.set(pitch, car.yaw, roll);
      quaternion.setFromEuler(euler);
      pos.set(car.renderX, y, car.renderZ);
      scl.set(
        scale * car.widthScale,
        scale * car.heightScale,
        scale * car.lengthScale,
      );
      matrix.compose(pos, quaternion, scl);
      carBodies.setMatrixAt(i, matrix);
      carTrims.setMatrixAt(i, matrix);
      const sin = Math.sin(car.yaw), cos = Math.cos(car.yaw);
      pos.set(
        car.renderX + sin * car.cabinOffsetZ * scale, y,
        car.renderZ + cos * car.cabinOffsetZ * scale,
      );
      scl.set(
        scale * car.widthScale,
        scale * car.heightScale * car.cabinScaleY,
        scale * car.lengthScale * car.cabinScaleZ,
      );
      matrix.compose(pos, quaternion, scl);
      carCabins.setMatrixAt(i, matrix);
      euler.set(0, car.yaw, 0);
      quaternion.setFromEuler(euler);
      pos.set(car.renderX, y + 0.045, car.renderZ);
      scl.set(
        2.02 * scale * car.widthScale, 1,
        4.32 * scale * car.lengthScale,
      );
      matrix.compose(pos, quaternion, scl);
      contactShadow.setMatrixAt(i, matrix);
      pos.set(car.renderX, y + 0.70 * scale, car.renderZ);
      scl.set(scale, scale * 0.42, scale * car.lengthScale);
      matrix.compose(pos, quaternion, scl);
      headlightBeams.setMatrixAt(i, matrix);
      let wheelIndex = i * 4;
      for (const [lx, lz, front] of [[-0.78, 1.32, 1], [0.78, 1.32, 1],
                                     [-0.78, -1.32, 0], [0.78, -1.32, 0]] as const) {
        pos.set(
          car.renderX + (lx * car.widthScale * cos +
            lz * car.lengthScale * sin) * scale,
          y + 0.33 * scale * car.wheelScale,
          car.renderZ + (-lx * car.widthScale * sin +
            lz * car.lengthScale * cos) * scale,
        );
        euler.set(0, car.yaw + (front ? car.steer : 0), 0);
        quaternion.setFromEuler(euler);
        spinQuaternion.setFromAxisAngle(xAxis, car.wheelSpin);
        quaternion.multiply(spinQuaternion);
        const ws = scale * car.wheelScale;
        scl.set(ws, ws, ws);
        matrix.compose(pos, quaternion, scl);
        carWheels.setMatrixAt(wheelIndex, matrix);
        carHubs.setMatrixAt(wheelIndex, matrix);
        wheelIndex++;
      }
      // Faróis, lanternas com luz de freio e setas (mesmos draws).
      const lightAt = (
        mesh: THREE.InstancedMesh, slot: number,
        lx: number, ly: number, lz: number, sx: number, sy: number,
      ): void => {
        pos.set(
          car.renderX + (lx * car.widthScale * cos +
            lz * car.lengthScale * sin) * scale,
          y + ly * scale * car.heightScale,
          car.renderZ + (-lx * car.widthScale * sin +
            lz * car.lengthScale * cos) * scale,
        );
        euler.set(0, car.yaw, 0);
        quaternion.setFromEuler(euler);
        scl.set(scale * sx, scale * sy, scale);
        matrix.compose(pos, quaternion, scl);
        mesh.setMatrixAt(slot, matrix);
      };
      lightAt(headlights, i * 6, -0.56, 0.7, 2.07, 1, 1);
      lightAt(headlights, i * 6 + 1, 0.56, 0.7, 2.07, 1, 1);
      const brake = car.brakeLight;
      taillights.setColorAt(i * 2,
        color.setRGB(0.55 + brake * 1.55, 0.55 + brake * 0.28,
          0.55 + brake * 0.22));
      taillights.setColorAt(i * 2 + 1,
        color.setRGB(0.55 + brake * 1.55, 0.55 + brake * 0.28,
          0.55 + brake * 0.22));
      const tailScale = 1 + brake * 0.14;
      lightAt(taillights, i * 2, -0.56, 0.76, -2.07, tailScale, tailScale);
      lightAt(taillights, i * 2 + 1, 0.56, 0.76, -2.07, tailScale, tailScale);
      // Local +x é a esquerda do carro (frente = +z): seta da
      // direita fica em lx negativo. Piscar ~1,6 Hz dessincronizado.
      const blinkOn = (car.indicator !== 0 || car.hazard) &&
        ((elapsed * 1.6 + car.seed * 0.137) % 1) < 0.55;
      const indScale = blinkOn ? 1 : 0.0001;
      const rightOn = blinkOn && (car.indicator > 0 || car.hazard)
        ? indScale : 0.0001;
      const leftOn = blinkOn && (car.indicator < 0 || car.hazard)
        ? indScale : 0.0001;
      lightAt(headlights, i * 6 + 2, -0.83, 0.72, 2.02, 0.4 * rightOn, 0.8 * rightOn);
      lightAt(headlights, i * 6 + 3, 0.83, 0.72, 2.02, 0.4 * leftOn, 0.8 * leftOn);
      lightAt(headlights, i * 6 + 4, -0.83, 0.78, -2.02, 0.4 * rightOn, 0.8 * rightOn);
      lightAt(headlights, i * 6 + 5, 0.83, 0.78, -2.02, 0.4 * leftOn, 0.8 * leftOn);
    });
    for (const mesh of [carBodies, carCabins, carTrims, carWheels, carHubs,
                        headlights, taillights, headlightBeams, contactShadow]) {
      mesh.instanceMatrix.needsUpdate = true;
    }
    if (taillights.instanceColor) taillights.instanceColor.needsUpdate = true;
    active.movingCars = visible;
  };

  /** Matriz de parte do pedestre com pivô (sem alocação/frame). */
  const partMatrix = (
    mesh: THREE.InstancedMesh, i: number, base: THREE.Matrix4,
    offsetX: number, offsetY: number, offsetZ: number,
    scaleX: number, scaleY: number, scaleZ: number,
    pivotY = 0, swing = 0,
  ): void => {
    localEuler.set(swing, 0, 0);
    localQuat.setFromEuler(localEuler);
    localPos.set(offsetX, offsetY, offsetZ);
    localScl.set(scaleX, scaleY, scaleZ);
    localMatrix.compose(localPos, localQuat, localScl);
    if (pivotY !== 0) {
      pivotMatrix.makeTranslation(0, pivotY, 0);
      localMatrix.premultiply(pivotMatrix);
      pivotMatrix.makeTranslation(0, -pivotY, 0);
      localMatrix.multiply(pivotMatrix);
    }
    mesh.setMatrixAt(i, pivotMatrix.multiplyMatrices(base, localMatrix));
  };

  /**
   * Brecha para atravessar: semáforo do fluxo conflitante
   * (perpendicular à travessia) + tempo de chegada dos carros
   * que apontam para a faixa. Carro parado cedendo libera;
   * paciência esgotada só atravessa com brecha grande.
   */
  const crossingClear = (
    ped: PedAgent, elapsed: number, obstacles: LifeObstacle[] = [],
  ): boolean => {
    const crossing = ped.crossing!;
    const midX = (crossing.fromX + crossing.toX) / 2;
    const midZ = (crossing.fromZ + crossing.toZ) / 2;
    const crossYaw = Math.atan2(
      crossing.toX - crossing.fromX, crossing.toZ - crossing.fromZ,
    );
    const state = signalState(crossing.nodeKey, crossYaw + Math.PI / 2, elapsed);
    const crossTime = crossing.total / Math.max(ped.cruise, 0.8);
    let approaching = false;
    for (const car of cars) {
      if (!car.active || car.hidden) continue;
      if (car.turn?.nodeKey === crossing.nodeKey) return false;
      const relX = midX - car.x;
      const relZ = midZ - car.z;
      const ahead = relX * Math.sin(car.yaw) + relZ * Math.cos(car.yaw);
      const lateral = Math.abs(
        relX * Math.cos(car.yaw) - relZ * Math.sin(car.yaw),
      );
      if (ahead < -2 || ahead > 44 || lateral > 2.7) continue;
      if (car.speed < 0.7) continue; // parado cedendo/fila
      approaching = true;
      if (ahead / car.speed < crossTime + 1.7) return false;
    }
    if ((state === "green" || state === "yellow") && approaching &&
        crossing.waitTime < crossing.patience) {
      return false;
    }
    // Refino 20: o carro/avatar do jogador também é tráfego —
    // se vem em direção à faixa e chega antes da travessia
    // fechar com folga, o pedestre espera na guia.
    for (const obstacle of obstacles) {
      const vx = obstacle.vx ?? 0;
      const vz = obstacle.vz ?? 0;
      const speed = Math.hypot(vx, vz);
      if (speed < 0.8) continue;
      const relX = midX - obstacle.x;
      const relZ = midZ - obstacle.z;
      const ahead = (relX * vx + relZ * vz) / speed;
      const lateral = Math.abs((relX * vz - relZ * vx) / speed);
      if (ahead > 0 && ahead < 46 && lateral < 2.4 + obstacle.radius &&
          ahead / speed < crossTime + 1.4) {
        return false;
      }
    }
    return true;
  };

  const updatePeds = (
    dt: number, focusX: number, focusZ: number,
    obstacles: LifeObstacle[], elapsed: number, target: number,
  ): void => {
    let visible = 0;
    peds.forEach((ped, index) => {
      ped.active = index < target;
      if (!ped.active) {
        ped.dormant = true;
        return;
      }
      if (ped.dormant) {
        ped.dormant = false;
        if (!ped.crossing &&
            Math.hypot(ped.x - focusX, ped.z - focusZ) < 55) {
          respawnPed(ped, focusX, focusZ);
        }
      }
      if (ped.hidden) {
        ped.retryTimer -= dt;
        if (ped.retryTimer <= 0 && !respawnPed(ped, focusX, focusZ)) {
          ped.retryTimer = 1.6;
        }
        if (ped.hidden) return;
      }
      const pedFocusDist = Math.hypot(ped.x - focusX, ped.z - focusZ);
      // Refino 20: pedestre longe decide a 12 Hz (dt acumulado);
      // atravessando nunca decima — segurança da faixa primeiro.
      let stepDt = dt;
      if (!ped.crossing &&
          pedFocusDist > REFINO20_CAPS.farPedMeters) {
        ped.tickAccum += dt;
        if (ped.tickAccum < 1 / REFINO20_CAPS.farPedTickHz) {
          visible++;
          return;
        }
        stepDt = Math.min(ped.tickAccum, 0.14);
        ped.tickAccum = 0;
      } else {
        ped.tickAccum = 0;
      }
      if (!ped.crossing && pedFocusDist > LIFE_CAPS.despawnRadius &&
          !respawnPed(ped, focusX, focusZ)) {
        ped.hidden = true;
        ped.retryTimer = 1.6;
        ped.speed = 0;
        return;
      }
      if (!ped.crossing && pedFocusDist > 228) {
        respawnPed(ped, focusX, focusZ);
      }
      visible++;
      let desired = ped.cruise;
      let targetYaw = ped.yaw;
      ped.lookOffset *= Math.max(0, 1 - stepDt * 3);

      if (ped.crossing?.phase === "wait") {
        const crossing = ped.crossing;
        crossing.waitTime += stepDt;
        desired = 0;
        targetYaw = Math.atan2(
          crossing.toX - crossing.fromX, crossing.toZ - crossing.fromZ,
        );
        // Olha para os dois lados enquanto espera na guia.
        ped.lookOffset = Math.sin(elapsed * 0.9 + ped.seed) * 0.55;
        if (crossingClear(ped, elapsed, obstacles)) {
          crossing.phase = "cross";
        }
      } else if (ped.crossing?.phase === "cross") {
        const crossing = ped.crossing;
        // Apressa se um carro se aproxima da faixa no meio dela.
        let hurry = 1.06;
        for (const car of cars) {
          if (!car.active || car.hidden || car.speed < 1) continue;
          const dist = Math.hypot(car.x - ped.x, car.z - ped.z);
          if (dist < 17) { hurry = 1.28; break; }
        }
        desired = ped.cruise * hurry;
        targetYaw = Math.atan2(
          crossing.toX - crossing.fromX, crossing.toZ - crossing.fromZ,
        );
      } else {
        // Pausa ocasional na calçada (vitrine/conversa), nunca
        // no meio da pista: só fora de travessia.
        ped.pauseCooldown -= stepDt;
        if (ped.pauseTimer > 0) {
          ped.pauseTimer -= stepDt;
          desired = 0;
          ped.lookOffset = Math.sin(elapsed * 0.5 + ped.seed * 2) * 0.4;
        } else if (ped.pauseCooldown <= 0) {
          ped.pauseCooldown = 26 + random() * 52;
          if (random() < 0.42) {
            ped.pauseTimer = 2 + random() * 3.6;
            // Refino 52: pausa com vizinho perto vira conversa —
            // os dois param e se encaram; sem vizinho, pausa solo.
            let partner: PedAgent | null = null;
            let partnerDist = CHAT_RADIUS52;
            for (const other of peds) {
              if (other === ped || !other.active || other.hidden ||
                  other.crossing || other.chatYaw !== null) continue;
              const d = Math.hypot(other.x - ped.x, other.z - ped.z);
              if (d < partnerDist) { partner = other; partnerDist = d; }
            }
            if (partner) {
              const duration = chatDuration52(random());
              ped.pauseTimer = duration;
              ped.chatYaw = faceYaw52(ped.x, ped.z, partner.x, partner.z);
              partner.pauseTimer = Math.max(partner.pauseTimer, duration);
              partner.chatYaw = faceYaw52(
                partner.x, partner.z, ped.x, ped.z);
              partner.pauseCooldown = Math.max(partner.pauseCooldown, 20);
            }
          }
        }
        if (ped.pauseTimer <= 0 && ped.chatYaw !== null) {
          ped.chatYaw = null;
        }
        // Fila de calçada + desvio de quem vem de frente/jogador.
        let offsetTarget = 0;
        for (const other of peds) {
          if (other === ped || !other.active || other.hidden) continue;
          const relX = other.x - ped.x;
          const relZ = other.z - ped.z;
          const dist = Math.hypot(relX, relZ);
          if (dist > 2.4) continue;
          const ahead = relX * Math.sin(ped.yaw) + relZ * Math.cos(ped.yaw);
          if (ahead > 0.2 && dist < 1.7) {
            desired = Math.min(desired, other.speed + Math.max(0, dist - 0.85));
          } else if (ahead > 0 && dist < 2.4) {
            offsetTarget = ped.side * 0.3;
          }
        }
        for (const obstacle of obstacles) {
          const dist = Math.hypot(obstacle.x - ped.x, obstacle.z - ped.z);
          if (dist < 1.6 + obstacle.radius) {
            offsetTarget = ped.side * 0.42;
            desired = Math.min(desired, ped.cruise * 0.72);
          }
        }
        // Refino 14: parede/peça sólida à frente — desvia para
        // o lado livre ou para, nunca atravessa prédio/muro.
        {
          const hx = Math.sin(ped.yaw), hz = Math.cos(ped.yaw);
          if (blocked(ped.x + hx * 0.85, ped.z + hz * 0.85)) {
            const sideFree = !blocked(
              ped.x + hz * ped.side * 0.8, ped.z - hx * ped.side * 0.8);
            if (sideFree) {
              offsetTarget = ped.side * 0.55;
              desired = Math.min(desired, ped.cruise * 0.6);
            } else {
              desired = 0;
            }
          }
        }
        ped.lateralOffset += (offsetTarget - ped.lateralOffset) *
          Math.min(1, stepDt * 3.2);
      }

      ped.speed += clamp(desired - ped.speed, -2.6 * stepDt, 1.9 * stepDt);
      if (desired === 0 && ped.speed < 0.05) ped.speed = 0;
      ped.phase += stepDt * Math.PI * ped.speed /
        (0.58 * ped.scale * (0.92 + ped.speed * 0.1));

      if (ped.crossing?.phase === "cross") {
        const crossing = ped.crossing;
        crossing.traveled += ped.speed * stepDt;
        const u = clamp(crossing.traveled / crossing.total, 0, 1);
        ped.x = crossing.fromX + (crossing.toX - crossing.fromX) * u;
        ped.z = crossing.fromZ + (crossing.toZ - crossing.fromZ) * u;
        if (u >= 1) {
          ped.route = crossing.nextRoute;
          ped.dir = crossing.nextDir;
          ped.side = crossing.nextSide;
          ped.s = 0.7;
          ped.crossing = null;
          ped.pauseCooldown = Math.max(ped.pauseCooldown, 9);
        }
      } else if (!ped.crossing) {
        ped.s += ped.speed * stepDt;
        if (ped.s >= ped.route.length - 0.4) {
          const next = nextRoute(ped, true);
          if (!next) {
            if (!respawnPed(ped, focusX, focusZ)) {
              ped.hidden = true;
              ped.retryTimer = 1.6;
              ped.speed = 0;
              return;
            }
          } else {
            const flip = random() < 0.3;
            const nextSide = (flip ? -ped.side : ped.side) as 1 | -1;
            routePointInto(
              next.route, next.dir, 0.7,
              pedLateral(next.route, nextSide), ptA,
            );
            const span = Math.hypot(ptA.x - ped.x, ptA.z - ped.z);
            if (PEDESTRIAN.has(next.route.road.kind) || span < 2.4) {
              ped.route = next.route;
              ped.dir = next.dir;
              ped.side = nextSide;
              ped.s = 0.7;
            } else if (span > 17) {
              if (!respawnPed(ped, focusX, focusZ)) {
                ped.hidden = true;
                ped.retryTimer = 1.6;
                ped.speed = 0;
                return;
              }
            } else {
              // Travessia de verdade: espera na guia e cruza em
              // linha reta até a calçada do outro lado.
              ped.crossing = {
                phase: "wait",
                fromX: ped.x, fromZ: ped.z,
                toX: ptA.x, toZ: ptA.z,
                nodeKey: endKey(ped.route, ped.dir),
                total: span,
                traveled: 0,
                waitTime: 0,
                patience: 5 + seeded(ped.seed, 340) * 7,
                nextRoute: next.route,
                nextDir: next.dir,
                nextSide,
              };
            }
          }
        }
        if (!ped.crossing && !ped.hidden) {
          routePointInto(
            ped.route, ped.dir, ped.s,
            pedLateral(ped.route, ped.side) + ped.lateralOffset, ptA,
          );
          ped.x = ptA.x;
          ped.z = ptA.z;
          if (ped.pauseTimer <= 0) targetYaw = ptA.yaw;
          else if (ped.chatYaw !== null) targetYaw = ped.chatYaw;
        }
      }
      ped.x += ped.pushX;
      ped.z += ped.pushZ;
      const pedPushDecay = Math.exp(-stepDt * 3.2);
      ped.pushX *= pedPushDecay;
      ped.pushZ *= pedPushDecay;
      // Separação dura pedestre x carro NPC: se a carroceria
      // alcançou o pedestre, ele é empurrado para fora do
      // círculo (tropeço lateral), nunca fica dentro do carro.
      for (const car of cars) {
        if (!car.active || car.hidden) continue;
        const dx = ped.x - car.renderX, dz = ped.z - car.renderZ;
        const dist = Math.hypot(dx, dz);
        if (dist > 1.55 || dist < 0.001) continue;
        const hx = Math.sin(car.yaw), hz = Math.cos(car.yaw);
        const along = Math.abs(dx * hx + dz * hz);
        const lateral = Math.abs(dx * hz - dz * hx);
        if (along < 2.15 && lateral < 1.05) {
          const side = (dx * hz - dz * hx) >= 0 ? 1 : -1;
          ped.pushX += hz * side * (1.05 - lateral + 0.12);
          ped.pushZ += -hx * side * (1.05 - lateral + 0.12);
          ped.speed = Math.min(ped.speed, ped.cruise * 0.5);
          car.speed = Math.min(car.speed, 1.2);
        }
      }
      const yawStep = clamp(
        angleDiff(targetYaw, ped.yaw), -2.9 * stepDt, 2.9 * stepDt,
      );
      ped.yaw += yawStep;
      const smooth = Math.min(1, stepDt * 8);
      ped.renderX += (ped.x - ped.renderX) * smooth;
      ped.renderZ += (ped.z - ped.renderZ) * smooth;
    });

    peds.forEach((ped, i) => {
      const near = Math.hypot(ped.renderX - focusX, ped.renderZ - focusZ) < 210;
      const walking = ped.active && !ped.hidden && ped.speed > 0.08;
      const bob = walking && near
        ? Math.abs(Math.sin(ped.phase)) * 0.035 : 0;
      const scale = ped.active && !ped.hidden ? ped.scale : 0.0001;
      const lean = near ? 0.03 + ped.speed * 0.018 : 0;
      euler.set(
        lean,
        ped.yaw + (near ? Math.sin(ped.phase) * 0.06 + ped.lookOffset : 0),
        near && walking ? Math.cos(ped.phase) * 0.032 : 0,
      );
      quaternion.setFromEuler(euler);
      pos.set(
        ped.renderX,
        surfaceAt(ped.renderX, ped.renderZ) + bob,
        ped.renderZ,
      );
      scl.set(scale, scale, scale);
      matrix.compose(pos, quaternion, scl);
      partMatrix(torsos, i, matrix, 0, 0, 0,
        ped.build, ped.torsoScaleY, ped.build, 0.86);
      partMatrix(heads, i, matrix, 0, 0, 0, 0.97, 1, 0.97, 1.63);
      // Cabelo curto/longo ou boné genérico pela mesma malha.
      if (ped.hairStyle === 1) {
        partMatrix(hairs, i, matrix, 0, 0.045, 0, 0.98, 0.55, 0.98, 1.63);
      } else if (ped.hairStyle === 2) {
        partMatrix(hairs, i, matrix, 0, 0.055, 0.015, 1.2, 0.48, 1.24, 1.63);
      } else if (ped.hairStyle === 3) {
        partMatrix(hairs, i, matrix, 0, -0.05, -0.03, 1.02, 1.38, 1.08, 1.63);
      } else {
        partMatrix(hairs, i, matrix, 0, 0, 0, 1, 1, 1, 1.63);
      }
      const swing = walking && near ? Math.sin(ped.phase) * 0.48 : 0;
      const legScale = 1.07 - ped.torsoScaleY * 0.08;
      partMatrix(legL, i, matrix, -0.11, 0.86, 0, 1, legScale, 1, 0, swing);
      partMatrix(legR, i, matrix, 0.11, 0.86, 0, 1, legScale, 1, 0, -swing);
      // Braço do lado da bolsa balança menos (segurando a alça).
      const armSwingL = ped.bagSlot >= 0 && ped.bagSide < 0 ? 0.32 : 0.7;
      const armSwingR = ped.bagSlot >= 0 && ped.bagSide > 0 ? 0.32 : 0.7;
      partMatrix(armL, i, matrix, -0.27 * ped.build, 1.34, 0,
        1, 1, 1, 0, -swing * armSwingL);
      partMatrix(armR, i, matrix, 0.27 * ped.build, 1.34, 0,
        1, 1, 1, 0, swing * armSwingR);
      if (ped.bagSlot >= 0) {
        const backpack = seeded(ped.seed, 333) < 0.55;
        if (backpack) {
          partMatrix(torsos, peds.length + ped.bagSlot, matrix,
            0, 0.04, -0.27, 0.8, 0.68, 0.52, 1.08);
        } else {
          partMatrix(torsos, peds.length + ped.bagSlot, matrix,
            ped.bagSide * 0.36, -0.14, 0.02, 0.56, 0.62, 0.74, 1.08);
        }
      }
      euler.set(0, ped.yaw, 0);
      quaternion.setFromEuler(euler);
      pos.set(
        ped.renderX,
        surfaceAt(ped.renderX, ped.renderZ) + 0.04,
        ped.renderZ,
      );
      scl.set(0.62 * scale, 1, 0.72 * scale);
      matrix.compose(pos, quaternion, scl);
      contactShadow.setMatrixAt(cars.length + parked.length + i, matrix);
    });
    contactShadow.instanceMatrix.needsUpdate = true;
    for (const mesh of [torsos, heads, hairs, legL, legR, armL, armR]) {
      mesh.instanceMatrix.needsUpdate = true;
    }
    torsos.count = peds.length + bagCount;
    active.pedestrians = visible;
  };

  const collideCircleDetailed = (
    target: { x: number; z: number }, radius: number,
    impactSpeed: number, byCar: boolean,
  ): { hit: boolean; nx: number; nz: number; depth: number;
       kind: "npc-carro" | "npc-pedestre" | "estacionado" | null } => {
    let depth = 0;
    let nx = 0, nz = 0;
    let kind: "npc-carro" | "npc-pedestre" | "estacionado" | null = null;
    const pushCircle = (
      cx: number, cz: number, minDist: number,
      headingX: number, headingZ: number,
    ): { dx: number; dz: number; pen: number } | null => {
      let dx = target.x - cx;
      let dz = target.z - cz;
      const dist = Math.hypot(dx, dz);
      if (dist >= minDist) return null;
      if (dist < 0.001) { dx = headingZ; dz = -headingX; }
      else { dx /= dist; dz /= dist; }
      target.x = cx + dx * minDist;
      target.z = cz + dz * minDist;
      return { dx, dz, pen: minDist - dist };
    };
    for (const car of cars) {
      if (!car.active || car.hidden) continue;
      const headingX = Math.sin(car.yaw);
      const headingZ = Math.cos(car.yaw);
      for (const localZ of [1.15, -1.15]) {
        const cx = car.renderX + headingX * localZ * car.lengthScale;
        const cz = car.renderZ + headingZ * localZ * car.lengthScale;
        const hit = pushCircle(cx, cz, 0.92 + radius, headingX, headingZ);
        if (!hit) continue;
        if (hit.pen > depth) {
          depth = hit.pen; nx = hit.dx; nz = hit.dz; kind = "npc-carro";
        }
        // Resposta do NPC: freia e desloca conforme o impacto
        // (carro do jogador empurra; avatar a pé só faz parar).
        car.speed = Math.min(car.speed, byCar ? 0.4 : 0.9);
        if (byCar && impactSpeed > 1.2) {
          const push = Math.min(0.85, impactSpeed * 0.055);
          car.pushX -= hit.dx * push;
          car.pushZ -= hit.dz * push;
        }
      }
    }
    // Estacionado é sólido igual (antes atravessava).
    for (const car of parked) {
      const headingX = Math.sin(car.yaw);
      const headingZ = Math.cos(car.yaw);
      for (const localZ of [1.15, -1.15]) {
        const cx = car.x + headingX * localZ * car.lengthScale;
        const cz = car.z + headingZ * localZ * car.lengthScale;
        const hit = pushCircle(cx, cz, 0.92 + radius, headingX, headingZ);
        if (hit && hit.pen > depth) {
          depth = hit.pen; nx = hit.dx; nz = hit.dz; kind = "estacionado";
        }
      }
    }
    for (const ped of peds) {
      if (!ped.active || ped.hidden) continue;
      const hit = pushCircle(
        ped.renderX, ped.renderZ, 0.34 + radius, 0, 1);
      if (!hit) continue;
      if (hit.pen > depth) {
        depth = hit.pen; nx = hit.dx; nz = hit.dz; kind = "npc-pedestre";
      }
      // Pedestre tropeça para fora do caminho (sem gore): o
      // empurrão cresce com a velocidade de quem bate, com teto.
      const push = byCar
        ? Math.min(1.15, 0.35 + impactSpeed * 0.09)
        : 0.32;
      ped.pushX -= hit.dx * push;
      ped.pushZ -= hit.dz * push;
      ped.speed = Math.min(ped.speed, ped.cruise * 0.45);
      ped.pauseTimer = Math.max(ped.pauseTimer, byCar ? 0.9 : 0.35);
    }
    return { hit: depth > 0.02, nx, nz, depth, kind };
  };

  const collideCircle = (
    target: { x: number; z: number }, radius: number,
  ): boolean => collideCircleDetailed(target, radius, 0, false).hit;

  // Snapshot de áudio reusado: 3 carros mais audíveis + pedestres.
  const audioVoices: TrafficVoice[] = [0, 1, 2].map(() => ({
    distance: 999, speed: 0, radialSpeed: 0, pan: 0,
  }));
  const audioScores = new Float64Array(3);
  const audioResult = {
    voices: audioVoices, pedestrianLevel: 0,
    pedestrianPan: 0, nearestPedestrian: 999,
  };
  const audioSnapshot = (
    listenerX: number, listenerZ: number, listenerYaw: number,
  ): typeof audioResult => {
    audioScores.fill(-1);
    for (const voice of audioVoices) {
      voice.distance = 999;
      voice.speed = 0;
      voice.radialSpeed = 0;
      voice.pan = 0;
    }
    const rightX = -Math.cos(listenerYaw);
    const rightZ = Math.sin(listenerYaw);
    for (const car of cars) {
      if (!car.active || car.hidden) continue;
      const relX = car.renderX - listenerX;
      const relZ = car.renderZ - listenerZ;
      const distance = Math.hypot(relX, relZ);
      if (distance > 85) continue;
      const score = (0.3 + clamp(car.speed / 12, 0, 1)) /
        (1 + distance / 11);
      let slot = -1;
      for (let i = 0; i < 3; i++) {
        if (score > audioScores[i]) { slot = i; break; }
      }
      if (slot < 0) continue;
      for (let i = 2; i > slot; i--) {
        audioScores[i] = audioScores[i - 1];
        Object.assign(audioVoices[i], audioVoices[i - 1]);
      }
      audioScores[slot] = score;
      const voice = audioVoices[slot];
      voice.distance = distance;
      voice.speed = car.speed;
      voice.pan = distance > 0.5
        ? clamp((relX * rightX + relZ * rightZ) / distance, -1, 1) : 0;
      voice.radialSpeed = distance > 0.5
        ? -(Math.sin(car.yaw) * relX + Math.cos(car.yaw) * relZ) /
          distance * car.speed
        : 0;
    }
    let pedSum = 0;
    let panSum = 0;
    let nearest = 999;
    for (const ped of peds) {
      if (!ped.active || ped.hidden) continue;
      const relX = ped.renderX - listenerX;
      const relZ = ped.renderZ - listenerZ;
      const distance = Math.hypot(relX, relZ);
      if (distance < nearest) nearest = distance;
      if (distance < 26) {
        const weight = 1 - distance / 26;
        pedSum += weight;
        // Pan do aglomerado: quem está perto pesa mais.
        panSum += weight * (distance > 0.5
          ? clamp((relX * rightX + relZ * rightZ) / distance, -1, 1)
          : 0);
      }
    }
    audioResult.pedestrianLevel = clamp(pedSum / 6, 0, 1);
    audioResult.pedestrianPan = pedSum > 0
      ? clamp(panSum / pedSum, -1, 1) : 0;
    audioResult.nearestPedestrian = nearest;
    return audioResult;
  };

  let keeperAccum = 0; // Refino 54
  const update = (
    dt: number, focusX: number, focusZ: number,
    obstacles: LifeObstacle[], hour: number, elapsed: number,
    budget?: { maxCars: number; maxPeds: number },
  ): void => {
    const targets = densityTargets(focusX, focusZ, hour);
    // Refino 20: orçamento da cena é teto sobre a densidade por
    // hora/lugar (interior/aérea/economia pedem menos rua).
    const carsTarget = budget
      ? Math.min(targets.cars, Math.max(0, budget.maxCars))
      : targets.cars;
    const pedsTarget = budget
      ? Math.min(targets.peds, Math.max(0, budget.maxPeds))
      : targets.peds;
    updateCars(dt, focusX, focusZ, obstacles, elapsed, carsTarget);
    updatePeds(dt, focusX, focusZ, obstacles, elapsed, pedsTarget);
    // Refino 54 — presence keeper: a cada ~4 s, se o entorno
    // visível esvaziou, recicla até 2 agentes ativos distantes
    // para a banda próxima (mesmos pools, zero draw novo).
    keeperAccum += dt;
    if (keeperAccum >= 4 && dt > 0) {
      keeperAccum = 0;
      const nearPeds = peds.filter((p) => p.active && !p.hidden &&
        Math.hypot(p.x - focusX, p.z - focusZ) < 55).length;
      const nearCars = cars.filter((c) => c.active && !c.hidden &&
        Math.hypot(c.x - focusX, c.z - focusZ) < 80).length;
      let budget54 = 2;
      if (nearPeds < Math.min(10, Math.ceil(pedsTarget * 0.35))) {
        const far = [...peds].filter((p) => p.active &&
          Math.hypot(p.x - focusX, p.z - focusZ) > 110)
          .sort((a, b) => Math.hypot(b.x - focusX, b.z - focusZ) -
            Math.hypot(a.x - focusX, a.z - focusZ));
        for (const ped of far) {
          if (budget54-- <= 0) break;
          respawnPed(ped, focusX, focusZ, { min: 25, max: 70 });
        }
      }
      if (nearCars < Math.min(5, Math.ceil(carsTarget * 0.45))) {
        const far = [...cars].filter((c) => c.active &&
          Math.hypot(c.x - focusX, c.z - focusZ) > 140)
          .sort((a, b) => Math.hypot(b.x - focusX, b.z - focusZ) -
            Math.hypot(a.x - focusX, a.z - focusZ));
        for (const car of far) {
          if (budget54-- <= 0) break;
          respawnCar(car, focusX, focusZ, { min: 35, max: 90 });
        }
      }
    }
  };

  const reseed = (
    focusX: number, focusZ: number,
  ): { cars: number; peds: number } => {
    // Só quem está longe/oculto muda de lugar: quem já está
    // perto do pouso fica (sem pop na frente do avatar).
    let movedCars = 0;
    const carOrder = [...cars].sort((a, b) =>
      Math.hypot(b.x - focusX, b.z - focusZ) -
      Math.hypot(a.x - focusX, a.z - focusZ));
    for (const car of carOrder) {
      if (movedCars >= REFINO17_CAPS.arrivalCars) break;
      if (!car.active) continue; // Refino 54: inativo continua invisível
      const dist = Math.hypot(car.x - focusX, car.z - focusZ);
      if (!car.hidden && dist < 140) continue;
      if (respawnCar(car, focusX, focusZ, { min: 22, max: 70 })) { // Refino 54
        car.active = true;
        movedCars++;
      }
    }
    let movedPeds = 0;
    const pedOrder = [...peds].sort((a, b) =>
      Math.hypot(b.x - focusX, b.z - focusZ) -
      Math.hypot(a.x - focusX, a.z - focusZ));
    for (const ped of pedOrder) {
      if (movedPeds >= REFINO17_CAPS.arrivalPeds) break;
      if (!ped.active) continue; // Refino 54
      const dist = Math.hypot(ped.x - focusX, ped.z - focusZ);
      if (!ped.hidden && dist < 110) continue;
      if (respawnPed(ped, focusX, focusZ, { min: 14, max: 48 })) { // Refino 54
        ped.active = true;
        movedPeds++;
      }
    }
    return { cars: movedCars, peds: movedPeds };
  };

  update(
    0, initialFocus.x, initialFocus.z, [],
    new Date().getHours(), 0,
  );

  return {
    group,
    update,
    collideCircle,
    collideCircleDetailed,
    counts: {
      npcs: peds.length,
      parkedCars: parked.length,
      movingCars: cars.length,
    },
    active,
    audioSnapshot,
    reseed,
  };
}
