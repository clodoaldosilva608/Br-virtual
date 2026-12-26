import * as THREE from "three";
import type { Road } from "./buildings";
import { intersectionKey, type SignalState } from "./signage";
import { registerNightMaterial } from "./daylight";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/**
 * Rua viva — Refino 6.
 *
 * Tráfego e pedestres dinâmicos perto do jogador, seguindo o
 * traçado real das vias OSM e parando nos semáforos inferidos de
 * signage.ts. Sem marca, sem placa legível e sem asset externo.
 * Carros estacionados do piloto Quatro Cantos são preservados.
 * Densidade é declarada por hora/classe de via — não é contagem
 * real de tráfego. Pools instanciados com teto rígido para o A56.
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

interface Route {
  road: Road;
  length: number;
  cumulative: number[];
  centerX: number;
  centerZ: number;
  radius: number;
}

interface AgentBase {
  route: Route;
  dir: 1 | -1;
  s: number;
  speed: number;
  active: boolean;
  x: number;
  z: number;
  renderX: number;
  renderZ: number;
  yaw: number;
  scale: number;
  seed: number;
}

interface CarAgent extends AgentBase {
  color: number;
  lengthScale: number;
  heightScale: number;
  widthScale: number;
  wheelSpin: number;
  steer: number;
  prevYaw: number;
}

interface PedAgent extends AgentBase {
  side: 1 | -1;
  phase: number;
  cruise: number;
}

export interface LifeObstacle {
  x: number;
  z: number;
  radius: number;
}

export interface Life {
  group: THREE.Group;
  update: (
    dt: number, focusX: number, focusZ: number,
    obstacles: LifeObstacle[], hour: number, elapsed: number,
  ) => void;
  collideCircle: (pos: { x: number; z: number }, radius: number) => boolean;
  counts: { npcs: number; parkedCars: number; movingCars: number };
  active: { pedestrians: number; movingCars: number };
}

function makeRoute(road: Road): Route | null {
  const cumulative = [0];
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < road.points.length; i++) {
    const [x, , z] = road.points[i];
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    if (i > 0) {
      const [px, , pz] = road.points[i - 1];
      cumulative.push(cumulative[i - 1] + Math.hypot(x - px, z - pz));
    }
  }
  const length = cumulative[cumulative.length - 1];
  if (length < 18) return null;
  return {
    road,
    length,
    cumulative,
    centerX: (minX + maxX) / 2,
    centerZ: (minZ + maxZ) / 2,
    radius: Math.hypot(maxX - minX, maxZ - minZ) / 2,
  };
}

function routePoint(
  route: Route, dir: 1 | -1, s: number, lateral: number,
): { x: number; z: number; yaw: number; headingX: number; headingZ: number } {
  const along = dir > 0 ? s : route.length - s;
  const clamped = THREE.MathUtils.clamp(along, 0, route.length);
  let i = 1;
  while (i < route.cumulative.length - 1 &&
         route.cumulative[i] < clamped) i++;
  const segStart = route.cumulative[i - 1];
  const segLength = Math.max(0.001, route.cumulative[i] - segStart);
  const t = THREE.MathUtils.clamp((clamped - segStart) / segLength, 0, 1);
  const a = route.road.points[i - 1];
  const b = route.road.points[i];
  const baseX = a[0] + (b[0] - a[0]) * t;
  const baseZ = a[2] + (b[2] - a[2]) * t;
  let headingX = (b[0] - a[0]) / segLength;
  let headingZ = (b[2] - a[2]) / segLength;
  if (dir < 0) {
    headingX = -headingX;
    headingZ = -headingZ;
  }
  // Direita de quem viaja (mão direita brasileira).
  const rightX = -headingZ;
  const rightZ = headingX;
  return {
    x: baseX + rightX * lateral,
    z: baseZ + rightZ * lateral,
    yaw: Math.atan2(headingX, headingZ),
    headingX,
    headingZ,
  };
}

function endKey(route: Route, dir: 1 | -1): string {
  const point = dir > 0
    ? route.road.points[route.road.points.length - 1]
    : route.road.points[0];
  return intersectionKey(point[0], point[2]);
}

const SKIN = [0x8a5638, 0x6f4229, 0xa9744f, 0xc08a5e, 0x5d3822, 0xb98a68];
const SHIRTS = [0xf2ede2, 0x2e6da4, 0xb84a42, 0x3f7d5b, 0xd9a441,
  0x5a5f6e, 0x2b2f36, 0xd98aa0, 0x3a8a84, 0xf0f0f0];
const PANTS = [0x33506e, 0x2b2f36, 0x6e6257, 0x8a8378, 0x4a3b2c, 0x26547c];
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

  let randomState = 987654321;
  const random = (): number => {
    randomState = (randomState * 1664525 + 1013904223) >>> 0;
    return randomState / 4294967296;
  };

  const chooseRoute = (
    routes: Route[], focusX: number, focusZ: number,
    minDist: number, maxDist: number, lateralFor: (route: Route) => number,
  ): { route: Route; dir: 1 | -1; s: number; x: number; z: number; yaw: number } | null => {
    const candidates = routes.filter((route) =>
      Math.hypot(route.centerX - focusX, route.centerZ - focusZ) <
        maxDist + route.radius);
    for (let attempt = 0; attempt < 90 && candidates.length; attempt++) {
      // Viés para vias maiores no tráfego; pedestre aceita beco/rua.
      const route = candidates[Math.floor(random() * candidates.length)];
      const rank = RANK[route.road.kind] ?? 1;
      if (routes === carRoutes && random() > 0.28 + rank * 0.1) continue;
      const dir = random() > 0.5 ? 1 : -1;
      const s = 8 + random() * Math.max(1, route.length - 16);
      const point = routePoint(route, dir, s, lateralFor(route));
      const dist = Math.hypot(point.x - focusX, point.z - focusZ);
      if (dist < minDist || dist > maxDist || blocked(point.x, point.z)) {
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
  for (let i = 0; i < LIFE_CAPS.movingCars; i++) {
    const spawn = chooseRoute(
      carRoutes, initialFocus.x, initialFocus.z, 28, 255, carLateral,
    ) ?? chooseRoute(carRoutes, CENTER.x, CENTER.z, 20, 320, carLateral);
    if (!spawn) break;
    // Tipo correlacionado (hatch/sedã/SUV): comprimento, altura e
    // largura variam juntos em faixa crível, em vez de escalas
    // independentes que geravam carro curto/alto de brinquedo.
    const typeRoll = seeded(i, 306);
    const type = typeRoll < 0.46
      ? { length: 0.98, height: 1.0, width: 0.99 }
      : typeRoll < 0.78
        ? { length: 1.07, height: 0.96, width: 1.0 }
        : { length: 1.0, height: 1.14, width: 1.04 };
    cars.push({
      ...spawn,
      speed: 0,
      active: true,
      renderX: spawn.x,
      renderZ: spawn.z,
      scale: 0.97 + seeded(i, 301) * 0.06,
      seed: i,
      color: pickCarColor(i, 302),
      lengthScale: type.length * (0.985 + seeded(i, 303) * 0.03),
      heightScale: type.height * (0.99 + seeded(i, 304) * 0.02),
      widthScale: type.width,
      wheelSpin: seeded(i, 305) * Math.PI * 2,
      steer: 0,
      prevYaw: spawn.yaw,
    });
  }

  const peds: PedAgent[] = [];
  for (let i = 0; i < LIFE_CAPS.pedestrians; i++) {
    const side = seeded(i, 311) > 0.5 ? 1 : -1;
    const spawn = chooseRoute(
      pedRoutes, initialFocus.x, initialFocus.z, 18, 240,
      (route) => pedLateral(route, side),
    ) ?? chooseRoute(
      pedRoutes, CENTER.x, CENTER.z, 12, 300,
      (route) => pedLateral(route, side),
    );
    if (!spawn) break;
    peds.push({
      ...spawn,
      side,
      speed: 0,
      active: true,
      renderX: spawn.x,
      renderZ: spawn.z,
      scale: 0.92 + seeded(i, 312) * 0.15,
      seed: i,
      phase: seeded(i, 313) * Math.PI * 2,
      cruise: 0.9 + seeded(i, 314) * 0.75,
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
  const torsos = makeInstanced("ped-torsos", torsoGeo, pedMaterial(), peds.length);
  const heads = makeInstanced("ped-heads", headGeo, pedMaterial(), peds.length);
  const hairs = makeInstanced("ped-hairs", hairGeo, pedMaterial(), peds.length);
  const legL = makeInstanced("ped-leg-l", legGeo, pedMaterial(), peds.length);
  const legR = makeInstanced("ped-leg-r", legGeo, pedMaterial(), peds.length);
  const armL = makeInstanced("ped-arm-l", armGeo, pedMaterial(), peds.length);
  const armR = makeInstanced("ped-arm-r", armGeo, pedMaterial(), peds.length);
  peds.forEach((_, i) => {
    torsos.setColorAt(i, color.setHex(SHIRTS[Math.floor(seeded(i, 81) * SHIRTS.length)]));
    heads.setColorAt(i, color.setHex(SKIN[Math.floor(seeded(i, 82) * SKIN.length)]));
    hairs.setColorAt(i, color.setHex(
      [0x241c16, 0x3a2a1c, 0x14100c, 0x5d4633][Math.floor(seeded(i, 83) * 4)],
    ));
    const pants = PANTS[Math.floor(seeded(i, 84) * PANTS.length)];
    legL.setColorAt(i, color.setHex(pants));
    legR.setColorAt(i, color.setHex(pants));
    const skin = SKIN[Math.floor(seeded(i, 82) * SKIN.length)];
    armL.setColorAt(i, color.setHex(skin));
    armR.setColorAt(i, color.setHex(skin));
  });

  // Carroceria crível (Refino 8): 4,18 x 1,78 m, cintura a
  // 0,87 m, capô/tampa inclinados, laterais com tumblehome e
  // base recolhida. Antes era caixa 4,05 x 1,72 com cabine-caixa
  // de vidro integral — lia como brinquedo low-poly.
  const bodyGeo = new THREE.BoxGeometry(1.78, 0.60, 4.18, 1, 1, 6);
  {
    const pos = bodyGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const z = pos.getZ(i), y = pos.getY(i);
      let x = pos.getX(i);
      const taper = 1 - Math.max(0, Math.abs(z) - 1.5) * 0.13;
      x *= taper;
      if (y > 0.1) x *= 0.94; // tumblehome da cintura
      if (y < -0.1) x *= 0.96; // base recolhida
      pos.setX(i, x);
      if (y > 0 && z > 1.05) pos.setY(i, y - (z - 1.05) * 0.17);
      if (y > 0 && z < -1.55) pos.setY(i, y - (-z - 1.55) * 0.12);
    }
    bodyGeo.computeVertexNormals();
    bodyGeo.translate(0, 0.57, 0);
  }
  // Cabine de vidro estreita com para-brisa/vigia inclinados;
  // teto, pilares e retrovisores vão no trim (cor da carroceria).
  const cabinGeo = new THREE.BoxGeometry(1.52, 0.54, 2.05, 1, 1, 4);
  {
    const pos = cabinGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const z = pos.getZ(i), y = pos.getY(i);
      if (y > 0) {
        pos.setX(i, pos.getX(i) * 0.84);
        if (z > 0.5) pos.setY(i, y - (z - 0.5) * 0.46);
        if (z < -0.62) pos.setY(i, y - (-z - 0.62) * 0.34);
      }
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
  const headlights = makeInstanced(
    "traffic-headlights", lightGeo, headlightMaterial, cars.length * 2,
  );
  const taillightMaterial = new THREE.MeshBasicMaterial({
    color: 0x7c1a16, toneMapped: false,
  });
  registerNightMaterial(taillightMaterial, {
    kind: "color", dayColor: 0x7c1a16, nightColor: 0xff2a1e,
  });
  const taillights = makeInstanced(
    "traffic-taillights", lightGeo, taillightMaterial, cars.length * 2,
  );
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
    const typeRoll = seeded(i, 96);
    const type = typeRoll < 0.46
      ? { length: 0.98, height: 1.0, width: 0.99 }
      : typeRoll < 0.78
        ? { length: 1.07, height: 0.96, width: 1.0 }
        : { length: 1.0, height: 1.14, width: 1.04 };
    parked.push({
      x: point.x, z: point.z, yaw: point.yaw,
      color: pickCarColor(i, 94),
      scale: 0.97 + seeded(i, 95) * 0.06,
      lengthScale: type.length, heightScale: type.height,
      widthScale: type.width,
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
      cabins.setMatrixAt(i, matrix);
      trims.setMatrixAt(i, matrix);
      bodies.setColorAt(i, color.setHex(car.color));
      trims.setColorAt(i, color.setHex(car.color));
      const sin = Math.sin(car.yaw), cos = Math.cos(car.yaw);
      for (const [lx, lz] of [[-0.78, 1.32], [0.78, 1.32],
                              [-0.78, -1.32], [0.78, -1.32]] as const) {
        pos.set(
          car.x + (lx * car.widthScale * cos +
            lz * car.lengthScale * sin) * car.scale,
          y + 0.33 * car.scale,
          car.z + (-lx * car.widthScale * sin +
            lz * car.lengthScale * cos) * car.scale,
        );
        scl.set(car.scale, car.scale, car.scale);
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

  const nextRoute = (
    agent: AgentBase, pedestrian: boolean,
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
    const headingX = Math.sin(agent.yaw);
    const headingZ = Math.cos(agent.yaw);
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

  const respawnCar = (car: CarAgent, focusX: number, focusZ: number): boolean => {
    const spawn = chooseRoute(carRoutes, focusX, focusZ, 75, 265, carLateral);
    if (!spawn) return false;
    Object.assign(car, spawn, {
      speed: (CAR_SPEED[spawn.route.road.kind] ?? 6) * 0.55,
      renderX: spawn.x,
      renderZ: spawn.z,
      prevYaw: spawn.yaw,
    });
    return true;
  };
  const respawnPed = (ped: PedAgent, focusX: number, focusZ: number): boolean => {
    const spawn = chooseRoute(
      pedRoutes, focusX, focusZ, 55, 250,
      (route) => pedLateral(route, ped.side),
    );
    if (!spawn) return false;
    Object.assign(ped, spawn, {
      speed: ped.cruise,
      renderX: spawn.x,
      renderZ: spawn.z,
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
      cars: Math.min(cars.length, historic ? (night ? 5 : 11)
        : night ? 10 : peak ? 34 : 25),
      peds: Math.min(peds.length, historic ? (night ? 10 : 42)
        : night ? 12 : peak ? 48 : 36),
    };
  };

  const active = { pedestrians: 0, movingCars: 0 };
  let densityTimer = 99;

  const updateCars = (
    dt: number, focusX: number, focusZ: number,
    obstacles: LifeObstacle[], elapsed: number, target: number,
  ): void => {
    cars.forEach((car, index) => {
      car.active = index < target;
      if (!car.active) return;
      if (Math.hypot(car.x - focusX, car.z - focusZ) > LIFE_CAPS.despawnRadius) {
        respawnCar(car, focusX, focusZ);
      }
      let desired = (CAR_SPEED[car.route.road.kind] ?? 6) *
        (0.82 + seeded(car.seed, 321) * 0.3);
      // Fila: mesmo traçado/sentido, mantém distância do da frente.
      for (const other of cars) {
        if (other === car || !other.active ||
            other.route.road.id !== car.route.road.id ||
            other.dir !== car.dir) continue;
        const gap = other.s - car.s;
        if (gap > 0 && gap < 16) {
          desired = Math.min(desired, Math.max(0, (gap - 7.5) * 0.8));
        }
      }
      const distToNode = car.route.length - car.s;
      if (distToNode < 34) {
        const state = signalState(endKey(car.route, car.dir), car.yaw, elapsed);
        if (state === "red" || (state === "yellow" && distToNode > 9)) {
          desired = Math.min(desired, Math.max(0, (distToNode - 9) * 0.5));
        }
      }
      const headingX = Math.sin(car.yaw);
      const headingZ = Math.cos(car.yaw);
      for (const obstacle of obstacles) {
        const relX = obstacle.x - car.x;
        const relZ = obstacle.z - car.z;
        const ahead = relX * headingX + relZ * headingZ;
        const lateral = Math.abs(relX * headingZ - relZ * headingX);
        if (ahead > 0 && ahead < 11 &&
            lateral < 1.35 + obstacle.radius) {
          desired = Math.min(desired, Math.max(0, (ahead - 5.2) * 0.65));
        }
      }
      const accel = desired > car.speed ? 2.1 : 4.6;
      car.speed += THREE.MathUtils.clamp(
        desired - car.speed, -accel * dt, accel * dt,
      );
      car.s += car.speed * dt;
      if (car.s >= car.route.length - 0.5) {
        const next = nextRoute(car, false);
        if (next) {
          car.route = next.route;
          car.dir = next.dir;
          car.s = 0.5;
        } else if (!respawnCar(car, focusX, focusZ)) {
          car.s = car.route.length - 1;
          car.speed = 0;
        }
      }
      const point = routePoint(car.route, car.dir, car.s, carLateral(car.route));
      car.x = point.x;
      car.z = point.z;
      let yawDiff = point.yaw - car.prevYaw;
      while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
      while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
      car.steer += (THREE.MathUtils.clamp(yawDiff * 2.4, -0.5, 0.5) -
        car.steer) * Math.min(1, dt * 5);
      car.prevYaw = point.yaw;
      car.yaw = point.yaw;
      car.wheelSpin += (car.speed / 0.33) * dt;
      const smooth = Math.min(1, dt * 7);
      car.renderX += (car.x - car.renderX) * smooth;
      car.renderZ += (car.z - car.renderZ) * smooth;
    });

    let wheelIndex = 0;
    let lightIndex = 0;
    cars.forEach((car, i) => {
      const y = surfaceAt(car.renderX, car.renderZ);
      const scale = car.active ? car.scale : 0.0001;
      euler.set(0, car.yaw, 0);
      quaternion.setFromEuler(euler);
      pos.set(car.renderX, y, car.renderZ);
      scl.set(
        scale * car.widthScale,
        scale * car.heightScale,
        scale * car.lengthScale,
      );
      matrix.compose(pos, quaternion, scl);
      carBodies.setMatrixAt(i, matrix);
      carCabins.setMatrixAt(i, matrix);
      carTrims.setMatrixAt(i, matrix);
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
      const sin = Math.sin(car.yaw), cos = Math.cos(car.yaw);
      for (const [lx, lz, front] of [[-0.78, 1.32, 1], [0.78, 1.32, 1],
                                     [-0.78, -1.32, 0], [0.78, -1.32, 0]] as const) {
        pos.set(
          car.renderX + (lx * car.widthScale * cos +
            lz * car.lengthScale * sin) * scale,
          y + 0.33 * scale,
          car.renderZ + (-lx * car.widthScale * sin +
            lz * car.lengthScale * cos) * scale,
        );
        euler.set(0, car.yaw + (front ? car.steer : 0), 0);
        quaternion.setFromEuler(euler);
        spinQuaternion.setFromAxisAngle(
          new THREE.Vector3(1, 0, 0), car.wheelSpin,
        );
        quaternion.multiply(spinQuaternion);
        scl.set(scale, scale, scale);
        matrix.compose(pos, quaternion, scl);
        carWheels.setMatrixAt(wheelIndex, matrix);
        carHubs.setMatrixAt(wheelIndex, matrix);
        wheelIndex++;
      }
      for (const lx of [-0.56, 0.56]) {
        for (const [mesh, lz, ly] of [
          [headlights, 2.07, 0.7], [taillights, -2.07, 0.76],
        ] as const) {
          pos.set(
            car.renderX + (lx * car.widthScale * cos +
              lz * car.lengthScale * sin) * scale,
            y + ly * scale * car.heightScale,
            car.renderZ + (-lx * car.widthScale * sin +
              lz * car.lengthScale * cos) * scale,
          );
          euler.set(0, car.yaw, 0);
          quaternion.setFromEuler(euler);
          scl.set(scale, scale, scale);
          matrix.compose(pos, quaternion, scl);
          mesh.setMatrixAt(lightIndex, matrix);
        }
        lightIndex++;
      }
    });
    for (const mesh of [carBodies, carCabins, carTrims, carWheels, carHubs,
                        headlights, taillights, headlightBeams, contactShadow]) {
      mesh.instanceMatrix.needsUpdate = true;
    }
    active.movingCars = Math.min(target, cars.length);
  };

  const limbMatrix = (
    mesh: THREE.InstancedMesh, i: number,
    base: THREE.Matrix4, offsetX: number, offsetY: number, swing: number,
  ): void => {
    const local = new THREE.Matrix4()
      .makeRotationX(swing)
      .setPosition(offsetX, offsetY, 0);
    mesh.setMatrixAt(i, new THREE.Matrix4().multiplyMatrices(base, local));
  };

  const updatePeds = (
    dt: number, focusX: number, focusZ: number,
    elapsed: number, target: number,
  ): void => {
    peds.forEach((ped, index) => {
      ped.active = index < target;
      if (!ped.active) return;
      if (Math.hypot(ped.x - focusX, ped.z - focusZ) > LIFE_CAPS.despawnRadius) {
        respawnPed(ped, focusX, focusZ);
      }
      let desired = ped.cruise;
      const distToNode = ped.route.length - ped.s;
      if (distToNode < 3.2) {
        const state = signalState(endKey(ped.route, ped.dir), ped.yaw, elapsed);
        // Pedestre atravessa com o fluxo paralelo: espera no vermelho.
        if (state === "red") desired = 0;
      }
      ped.speed += THREE.MathUtils.clamp(
        desired - ped.speed, -2.4 * dt, 1.8 * dt,
      );
      ped.s += ped.speed * dt;
      ped.phase += dt * Math.PI * ped.speed /
        (0.5 + ped.speed * 0.17);
      if (ped.s >= ped.route.length - 0.4) {
        const next = nextRoute(ped, true);
        if (next) {
          ped.route = next.route;
          ped.dir = next.dir;
          ped.s = 0.4;
          if (random() < 0.24) ped.side = ped.side > 0 ? -1 : 1;
        } else if (!respawnPed(ped, focusX, focusZ)) {
          ped.s = ped.route.length - 1;
          ped.speed = 0;
        }
      }
      const point = routePoint(
        ped.route, ped.dir, ped.s, pedLateral(ped.route, ped.side),
      );
      ped.x = point.x;
      ped.z = point.z;
      ped.yaw = point.yaw;
      const smooth = Math.min(1, dt * 8);
      ped.renderX += (ped.x - ped.renderX) * smooth;
      ped.renderZ += (ped.z - ped.renderZ) * smooth;
    });

    peds.forEach((ped, i) => {
      const near = Math.hypot(ped.renderX - focusX, ped.renderZ - focusZ) < 210;
      const bob = ped.active && near
        ? Math.abs(Math.sin(ped.phase)) * 0.035 : 0;
      const scale = ped.active ? ped.scale : 0.0001;
      euler.set(
        near ? 0.04 : 0,
        ped.yaw + (near ? Math.sin(ped.phase) * 0.07 : 0),
        near ? Math.cos(ped.phase) * 0.035 : 0,
      );
      quaternion.setFromEuler(euler);
      pos.set(
        ped.renderX,
        surfaceAt(ped.renderX, ped.renderZ) + bob,
        ped.renderZ,
      );
      scl.set(scale, scale, scale);
      matrix.compose(pos, quaternion, scl);
      torsos.setMatrixAt(i, matrix);
      heads.setMatrixAt(i, matrix);
      hairs.setMatrixAt(i, matrix);
      const swing = ped.active && near && ped.speed > 0.08
        ? Math.sin(ped.phase) * 0.48 : 0;
      limbMatrix(legL, i, matrix, -0.11, 0.86, swing);
      limbMatrix(legR, i, matrix, 0.11, 0.86, -swing);
      limbMatrix(armL, i, matrix, -0.27, 1.34, -swing * 0.7);
      limbMatrix(armR, i, matrix, 0.27, 1.34, swing * 0.7);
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
      mesh.count = peds.length;
    }
    active.pedestrians = Math.min(target, peds.length);
  };

  const collideCircle = (
    target: { x: number; z: number }, radius: number,
  ): boolean => {
    let hit = false;
    for (const car of cars) {
      if (!car.active) continue;
      const headingX = Math.sin(car.yaw);
      const headingZ = Math.cos(car.yaw);
      for (const localZ of [1.15, -1.15]) {
        const cx = car.renderX + headingX * localZ * car.lengthScale;
        const cz = car.renderZ + headingZ * localZ * car.lengthScale;
        let dx = target.x - cx;
        let dz = target.z - cz;
        const dist = Math.hypot(dx, dz);
        const minDist = 0.92 + radius;
        if (dist >= minDist) continue;
        if (dist < 0.001) { dx = headingZ; dz = -headingX; }
        else { dx /= dist; dz /= dist; }
        target.x = cx + dx * minDist;
        target.z = cz + dz * minDist;
        car.speed = Math.min(car.speed, 0.4);
        hit = true;
      }
    }
    for (const ped of peds) {
      if (!ped.active) continue;
      let dx = target.x - ped.renderX;
      let dz = target.z - ped.renderZ;
      const dist = Math.hypot(dx, dz);
      const minDist = 0.34 + radius;
      if (dist >= minDist) continue;
      if (dist < 0.001) { dx = 1; dz = 0; }
      else { dx /= dist; dz /= dist; }
      target.x = ped.renderX + dx * minDist;
      target.z = ped.renderZ + dz * minDist;
      hit = true;
    }
    return hit;
  };

  const update = (
    dt: number, focusX: number, focusZ: number,
    obstacles: LifeObstacle[], hour: number, elapsed: number,
  ): void => {
    densityTimer += dt;
    const targets = densityTargets(focusX, focusZ, hour);
    if (densityTimer > 1) densityTimer = 0;
    updateCars(dt, focusX, focusZ, obstacles, elapsed, targets.cars);
    updatePeds(dt, focusX, focusZ, elapsed, targets.peds);
  };

  update(
    0, initialFocus.x, initialFocus.z, [],
    new Date().getHours(), 0,
  );

  return {
    group,
    update,
    collideCircle,
    counts: {
      npcs: peds.length,
      parkedCars: parked.length,
      movingCars: cars.length,
    },
    active,
  };
}
