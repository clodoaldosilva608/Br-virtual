/**
 * Refino 57 item 3 — Encruzilhada: árvore em primeiro plano com
 * copa em blocos verdes da altura dos prédios (preview 56,
 * qualidade mínima, manhã, pouso por busca "Encruzilhada").
 * Reproduz o pouso exato (safeSpawnPoint + flyTo de main.ts,
 * incl. carro trazido e rotação de enquadramento), enumera
 * TODAS as árvores/peças verdes visíveis no frustum inicial
 * por camada de origem e mede tamanho angular/cobertura.
 * Variantes: derivados PE3D carregados (caso real após o boot)
 * × sem derivados (sonda 56b).
 *
 * Achado: a árvore é de calçada da Av. Beberibe
 * (-4275,9,2456,6; copa 3,63 m, topo 5,5–5,9 m — dentro do
 * teto do 56). Com derivados carregados o pouso provado cai
 * a 76 m do marco, tronco a 3,4 m do avatar, câmera
 * encurtada p/ 9,85 m e yaw herdado da porta descartada:
 * copa a 8,9 m da câmera = 14,7% da tela em retrato
 * (~50% da altura), 22% em paisagem. Correção: penalidade
 * de copa no safeSpawnPoint via spots determinísticos
 * (streetTreeSpotsNear), yaw do pouso real no fallback e
 * giro de câmera quando não pousou na porta; plantio
 * rejeita por grade de vias do contexto completo.
 * Depois: pouso Rua Castro Alves, maior copa no quadro
 * 0,2% (retrato) / 1,5% (paisagem); regressão de 7 pousos
 * sem deslocamento. Uso:
 *   ./node_modules/.bin/esbuild tools/refino57_probe_c.ts --bundle
 *     --platform=node --format=esm --outfile=/tmp/r57c.mjs
 *   node /tmp/r57c.mjs
 */
import { readFileSync } from "node:fs";
import * as THREE from "three";
import {
  buildVegetation, buildStreetFurniture, avenueLaneModel,
  avenuePairAt, roadGradePoints, ROAD_CROSSFALL, WALK_CROSSFALL,
  streetTreeSpotsNear,
} from "../src/streets";
import {
  CollisionWorld, buildEnterables, pointInPolygon,
  findSafeCarSpawn,
} from "../src/gameplay";
import { drawnBuildingHeight, buildBuildings } from "../src/buildings";
import { landingVerdict38 } from "../src/refino38";
import { landingVerdict47, acceptCarPose47 } from "../src/refino47";
import { doorLanding48, carPose48 } from "../src/refino48";
import { shoreLanding50 } from "../src/refino50";
import { acceptCarPose37 } from "../src/refino37";
import { buildLandmarks46 } from "../src/refino46";
import { createLandmarkPlanner } from "../src/landmarks";
import { buildShore16 } from "../src/shore";
import { buildHistoric19 } from "../src/historic";

(globalThis as any).document = {
  createElement: () => ({
    width: 0, height: 0,
    getContext: () => new Proxy({
      measureText: (s: string) => ({ width: s.length * 18 }),
      createRadialGradient: () => ({ addColorStop() {} }),
      createLinearGradient: () => ({ addColorStop() {} }),
      getImageData: (_x: number, _y: number, w = 1, h = 1) =>
        ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
      createImageData: (w = 1, h = 1) =>
        ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
    }, { get: (o: any, k: string) => k in o ? o[k] : () => {},
      set: () => true }),
  }),
};

const load = (f: string) => JSON.parse(readFileSync(
  `${process.cwd()}/public/data/${f}`, "utf8"));
const world = load("olinda-sitio-historico.json");
const centroid2 = (poly: [number, number][]): [number, number] => [
  poly.reduce((s, p) => s + p[0], 0) / poly.length,
  poly.reduce((s, p) => s + p[1], 0) / poly.length,
];
const sameGeometry = (poly: [number, number][],
  existing: Map<number, [number, number][][]>, id: number) => {
  const list = existing.get(id);
  if (!list) return false;
  const [cx, cz] = centroid2(poly);
  return list.some((o) => {
    const [ox, oz] = centroid2(o);
    return Math.hypot(cx - ox, cz - oz) < 2;
  });
};
const derivedFiles: string[] = [];
for (const f of ["olinda-orla-salgadinho.json",
    "recife-eixo-encruzilhada-arruda.json"]) {
  const exp = load(f);
  const bg = new Map<number, [number, number][][]>();
  for (const b of world.buildings) {
    const l = bg.get(b.id) ?? []; l.push(b.polygon); bg.set(b.id, l);
  }
  world.buildings.push(...exp.buildings.filter(
    (b: any) => !sameGeometry(b.polygon, bg, b.id)));
  const rg = new Map<number, [number, number][][]>();
  for (const r of world.roads) {
    const l = rg.get(r.id) ?? [];
    l.push(r.points.map((p: any) => [p[0], p[2]])); rg.set(r.id, l);
  }
  world.roads.push(...exp.roads.filter((r: any) => !sameGeometry(
    r.points.map((p: any) => [p[0], p[2]]), rg, r.id)));
  const areaKeys = new Set(world.areas.map((a: any) => {
    const [cx, cz] = centroid2(a.polygon);
    return `${a.kind}|${a.name}|${Math.round(cx / 25)}|${Math.round(cz / 25)}`;
  }));
  world.areas.push(...exp.areas.filter((a: any) => {
    const [cx, cz] = centroid2(a.polygon);
    const key = `${a.kind}|${a.name}|${Math.round(cx / 25)}|${Math.round(cz / 25)}`;
    if (areaKeys.has(key)) return false;
    areaKeys.add(key); return true;
  }));
  const poiIds = new Set(world.pois.map((p: any) => p.id));
  world.pois.push(...exp.pois.filter((p: any) => !poiIds.has(p.id)));
  const lm = new Set(world.landmarks.map((l: any) => l.name));
  world.landmarks.push(...exp.landmarks.filter((l: any) => !lm.has(l.name)));
  derivedFiles.push(
    ...(exp.meta.stats.refino1?.derivedFiles ?? []),
    ...(exp.meta.stats.eixo?.derivedFiles ?? []));
}
world.terrain = load("terrain-eixo.json");
const t = world.terrain, gx = t.gridX ?? t.grid, gy = t.gridY ?? t.grid;
const heightAt = (x: number, z: number) => {
  const fx = Math.min(1, Math.max(0, (x - t.minX) / (t.maxX - t.minX))) * (gx - 1);
  const fy = Math.min(1, Math.max(0, (z - t.minZ) / (t.maxZ - t.minZ))) * (gy - 1);
  const x0 = Math.min(gx - 2, Math.floor(fx));
  const y0 = Math.min(gy - 2, Math.floor(fy));
  const dx = fx - x0, dy = fy - y0, i = y0 * gx + x0, H = t.heights;
  return H[i] * (1 - dx) * (1 - dy) + H[i + 1] * dx * (1 - dy) +
    H[i + gx] * (1 - dx) * dy + H[i + gx + 1] * dx * dy;
};
const reseatBases = (list: any[]) => {
  for (const building of list) {
    const heights = building.polygon
      .map((pt: any) => heightAt(pt[0], pt[1])).sort((a: number, b: number) => a - b);
    if (!heights.length) continue;
    const lo = heights[0], hi = heights[heights.length - 1];
    if (building.base > hi + 0.55 || building.base < lo - 0.55) {
      building.base = heights[Math.floor(heights.length * 0.4)];
    }
  }
};
reseatBases(world.buildings);
const bootBuildings = [...world.buildings];

// --- superfície (cópia fiel de main.ts) ---------------------------
const PEDESTRIAN_KINDS = new Set(["footway", "path", "steps", "pedestrian", "cycleway"]);
const MAJOR_KINDS = new Set([
  "primary", "primary_link", "secondary", "secondary_link",
  "tertiary", "trunk", "trunk_link", "busway",
]);
interface SurfaceSegment {
  ax: number; az: number; bx: number; bz: number;
  ay: number; by: number;
  half: number; walk: number; name: string | null; pedestrian: boolean;
  kind: string; lift: number; pairSide: number; median: number;
}
const surfaceSegments: SurfaceSegment[] = [];
const surfaceGrid = new Map<string, number[]>();
const SURFACE_CELL = 24;
for (const road of world.roads) {
  const laneModel = avenueLaneModel(road.kind);
  const half = road.width / 2;
  const walk = PEDESTRIAN_KINDS.has(road.kind) || road.kind === "service"
    ? 0 : MAJOR_KINDS.has(road.kind) ? 2.3 : 1.5;
  const profile = roadGradePoints(road, heightAt);
  const lift = (MAJOR_KINDS.has(road.kind) ? 0.03
    : PEDESTRIAN_KINDS.has(road.kind) ? 0 : 0.015) +
    (Math.abs(road.id) % 7) * 0.002;
  for (let i = 0; i < profile.length - 1; i++) {
    const a = profile[i], b = profile[i + 1];
    const index = surfaceSegments.length;
    let segHalf = half, pairSide = 0, median = 0;
    if (laneModel) {
      const segLen = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      const pair = avenuePairAt(world.roads, road,
        (a.x + b.x) / 2, (a.z + b.z) / 2,
        (b.x - a.x) / segLen, (b.z - a.z) / segLen);
      if (pair) {
        segHalf = laneModel.dirCarriageway / 2;
        pairSide = pair.side; median = pair.median;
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
        list.push(index); surfaceGrid.set(key, list);
      }
    }
  }
}
const AREA_KINDS = new Set([
  "park", "garden", "wood", "forest", "grass", "beach", "water",
  "pitch", "cemetery", "swimming_pool", "nature_reserve", "tree_row",
]);
const surfaceAreas = world.areas
  .filter((area: any) => AREA_KINDS.has(area.kind))
  .map((area: any) => ({
    area,
    minX: Math.min(...area.polygon.map((p: any) => p[0])),
    maxX: Math.max(...area.polygon.map((p: any) => p[0])),
    minZ: Math.min(...area.polygon.map((p: any) => p[1])),
    maxZ: Math.max(...area.polygon.map((p: any) => p[1])),
  }));
const segmentDistance2 = (x: number, z: number, s: SurfaceSegment): number => {
  const dx = s.bx - s.ax, dz = s.bz - s.az;
  const len2 = dx * dx + dz * dz || 1;
  const tt = THREE.MathUtils.clamp(
    ((x - s.ax) * dx + (z - s.az) * dz) / len2, 0, 1);
  return (x - (s.ax + dx * tt)) ** 2 + (z - (s.az + dz * tt)) ** 2;
};
const surfaceY = (x: number, z: number): number => {
  const ground = heightAt(x, z);
  let best = ground, bestScore = Infinity, coverMax = -Infinity;
  const key = `${Math.floor(x / SURFACE_CELL)},${Math.floor(z / SURFACE_CELL)}`;
  for (const index of surfaceGrid.get(key) ?? []) {
    const s = surfaceSegments[index];
    const dx = s.bx - s.ax, dz = s.bz - s.az;
    const len2 = dx * dx + dz * dz || 1;
    const tt = THREE.MathUtils.clamp(
      ((x - s.ax) * dx + (z - s.az) * dz) / len2, 0, 1);
    const px = s.ax + dx * tt, pz = s.az + dz * tt;
    const dist = Math.hypot(x - px, z - pz);
    const segLen = Math.sqrt(len2);
    const lateral = ((x - px) * (-dz / segLen) + (z - pz) * (dx / segLen));
    const onMedianSide = s.pairSide !== 0 && Math.sign(lateral) === s.pairSide;
    const reach = s.half + (onMedianSide ? s.median / 2 : s.walk);
    if (dist > reach + 0.45) continue;
    const gradeY = s.ay + (s.by - s.ay) * tt;
    const roadY = gradeY + 0.34 + s.lift - ROAD_CROSSFALL * Math.min(dist, s.half);
    let surf: number;
    if (onMedianSide && dist > s.half - 0.45) {
      const medianY = gradeY + 0.48 + s.lift +
        ROAD_CROSSFALL * s.half - WALK_CROSSFALL * dist;
      if (dist >= s.half + 0.45) surf = medianY;
      else {
        const k = (dist - (s.half - 0.45)) / 0.9;
        const smooth = k * k * (3 - 2 * k);
        surf = roadY + (medianY - roadY) * smooth;
      }
    } else if (s.walk > 0) {
      const walkY = gradeY + 0.48 + s.lift +
        ROAD_CROSSFALL * s.half - WALK_CROSSFALL * dist;
      if (dist <= s.half - 0.45) surf = roadY;
      else if (dist >= s.half + 0.45) surf = walkY;
      else {
        const k = (dist - (s.half - 0.45)) / 0.9;
        const smooth = k * k * (3 - 2 * k);
        surf = roadY + (walkY - roadY) * smooth;
      }
    } else surf = roadY;
    if (dist > reach) {
      const k = (dist - reach) / 0.45;
      surf = surf + (ground - surf) * (k * k * (3 - 2 * k));
    }
    const score = dist - reach;
    if (score < bestScore - 0.5 || (score <= bestScore + 0.5 && surf > best)) {
      best = surf; bestScore = Math.min(bestScore, score);
    }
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
const snapToStreet = (x: number, z: number, maxDist = 320) => {
  let best: { x: number; z: number; dist: number } | null = null;
  for (const s of surfaceSegments) {
    if (s.pedestrian) continue;
    const dx = s.bx - s.ax, dz = s.bz - s.az;
    const len2 = dx * dx + dz * dz;
    if (len2 < 16) continue;
    const tt = THREE.MathUtils.clamp(
      ((x - s.ax) * dx + (z - s.az) * dz) / len2, 0, 1);
    const px = s.ax + dx * tt, pz = s.az + dz * tt;
    const dist = Math.hypot(x - px, z - pz);
    if (dist > maxDist || (best && dist >= best.dist)) continue;
    const len = Math.sqrt(len2);
    const nx = -dz / len, nz = dx / len;
    const side = (x - px) * nx + (z - pz) * nz >= 0 ? 1 : -1;
    const off = Math.min(s.half + 0.8, s.half + Math.max(0.4, s.walk - 0.4));
    best = { x: px + nx * side * off, z: pz + nz * side * off, dist };
  }
  return best;
};

// --- colisão + enterables (boot, sem derivados) --------------------
const collision = new CollisionWorld(world.buildings, world.roads);
const enterables = buildEnterables(
  [...world.pois, ...world.landmarks.map((l: any) => ({ ...l, landmark: true }))],
  collision, world.roads, heightAt,
);
// carro inicial (Quatro Cantos), antes dos derivados
const start = world.landmarks.find((p: any) => p.name === "Quatro Cantos");
const carPose0 = findSafeCarSpawn(collision, surfaceSegments as any,
  start.x + 16, start.z + 12, start.x, start.z, surfaceY);
const car = { x: carPose0?.x ?? start.x + 14, z: carPose0?.z ?? start.z + 10,
  yaw: carPose0?.yaw ?? 0 };
console.log(`carro inicial (${car.x.toFixed(1)},${car.z.toFixed(1)}) yaw=${car.yaw.toFixed(2)}`);

// derivados PE3D (carregam 1,6 s após o 1º frame; busca é depois)
const knownIds = new Set(world.buildings.map((b: any) => b.id));
const derived: any[] = [];
for (const file of derivedFiles) {
  const part = load(file);
  for (const b of part.buildings) {
    if (!knownIds.has(b.id)) { knownIds.add(b.id); derived.push(b); }
  }
}
reseatBases(derived);
console.log(`prédios boot=${bootBuildings.length} derivados=${derived.length}`);

// --- pouso (cópia fiel de main.ts) ---------------------------------
let camYaw = Math.PI * 0.75, camPitch = 0.32, camDist = 11;
let treePenalty57: { x: number; z: number }[] = [];
let fix57 = false;
let penalty57 = true;
let candidateLog57: any[] = [];
const player = new THREE.Vector3();
let lastLanding38: any = null;

const enterableForPlace = (place: any): any => {
  if (/praia|praça|parque|mirante|largo/i.test(place.name)) return null;
  const normalize = (name: string): string =>
    name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const stem48 = (name: string): string => normalize(name)
    .replace(/\b(municipal|marco|ponto|igreja|capela|convento|mosteiro|de|da|do|das|dos)\b/g, " ")
    .replace(/\s+/g, " ").trim();
  const candidate = (place.id
    ? enterables.find((e: any) => e.place.id === place.id)
    : undefined) ?? [...enterables]
    .map((e: any) => ({ e, d: Math.hypot(e.place.x - place.x, e.place.z - place.z) }))
    .filter(({ e, d }: any) => d <= 120 && stem48(e.place.name) &&
      (stem48(e.place.name) === stem48(place.name) ||
       stem48(e.place.name).includes(stem48(place.name)) ||
       stem48(place.name).includes(stem48(e.place.name))))
    .sort((a: any, b: any) => a.d - b.d)[0]?.e;
  if (!candidate) return null;
  if (place.category) return candidate;
  if (stem48(candidate.place.name) === stem48(place.name) ||
      stem48(candidate.place.name).includes(stem48(place.name)) ||
      stem48(place.name).includes(stem48(candidate.place.name)))
    return candidate;
  const buildingName = candidate.building?.name;
  if (!buildingName) return null;
  const a = normalize(place.name), b = normalize(buildingName);
  return a.includes(b) || b.includes(a) ? candidate : null;
};

const safeCameraDist = (focus: THREE.Vector3, dir: THREE.Vector3,
  wanted: number, margin = 0.9): number => {
  const step = 0.35;
  const sideX = -dir.z, sideZ = dir.x;
  const sideLen = Math.hypot(sideX, sideZ) || 1;
  for (let d = step; d <= wanted; d += step) {
    const px = focus.x + dir.x * d;
    const py = focus.y + dir.y * d;
    const pz = focus.z + dir.z * d;
    if (py < surfaceY(px, pz) + 0.45) return Math.max(1.1, d - step - 0.3);
    for (const lateral of [0, -margin / 2, margin / 2, -margin, margin]) {
      const hit = collision.buildingAt(
        px + (sideX / sideLen) * lateral, pz + (sideZ / sideLen) * lateral);
      if (hit && py < hit.base + drawnBuildingHeight(hit as any) + 0.6) {
        return Math.max(1.1, d - step - 0.3);
      }
    }
  }
  return wanted;
};

const safeSpawnPoint = (x: number, z: number, doorMode48 = false) => {
  const clearance = (px: number, pz: number): number => {
    if (collision.buildingAt(px, pz)) return 0;
    for (const r of [1.2, 2.2, 3.2]) {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        if (collision.buildingAt(px + Math.cos(a) * r, pz + Math.sin(a) * r))
          return r - 0.6;
      }
    }
    return 3.2;
  };
  const buildingsNear = (px: number, pz: number): number => {
    let n = 0;
    for (const r of [10, 18, 28]) {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + r;
        if (collision.buildingAt(px + Math.cos(a) * r, pz + Math.sin(a) * r)) n++;
      }
    }
    return n;
  };
  let best: any = null;
  const inWater47 = (cx: number, cz: number): boolean =>
    surfaceAreas.some(({ area, minX, maxX, minZ, maxZ }: any) =>
      area.kind === "water" && cx >= minX && cx <= maxX &&
      cz >= minZ && cz <= maxZ && pointInPolygon(cx, cz, area.polygon));
  const viewBlocked47 = (cx: number, cz: number): boolean => {
    const d = Math.hypot(x - cx, z - cz);
    if (d < 10 || d > 160) return false;
    const steps = Math.min(24, Math.floor(d / 4));
    for (let i = 2; i < steps; i++) {
      const tt = i / steps;
      if (collision.buildingAt(cx + (x - cx) * tt, cz + (z - cz) * tt))
        return true;
    }
    return false;
  };
  const cameraCheck47 = (cx: number, cz: number) => {
    const d = Math.hypot(x - cx, z - cz) || 1;
    const bx = cx - ((x - cx) / d) * 16;
    const bz = cz - ((z - cz) / d) * 16;
    let clearM = 16;
    for (let tt = 2; tt <= 16; tt += 1.4) {
      const px = cx - ((x - cx) / d) * tt;
      const pz = cz - ((z - cz) / d) * tt;
      if (collision.buildingAt(px, pz)) { clearM = tt; break; }
    }
    return { inBuilding: !!collision.buildingAt(bx, bz), clearM };
  };
  const beach46 = surfaceAreas.find(({ area, minX, maxX, minZ, maxZ }: any) =>
    area.kind === "beach" && x >= minX - 60 && x <= maxX + 60 &&
    z >= minZ - 60 && z <= maxZ + 60);
  if (beach46) {
    let bb: any = null;
    for (let gx2 = -320; gx2 <= 320; gx2 += 2) {
      for (let gz2 = -320; gz2 <= 320; gz2 += 2) {
        const cx = x + gx2, cz = z + gz2;
        if (!pointInPolygon(cx, cz, beach46.area.polygon)) continue;
        if (collision.buildingAt(cx, cz)) continue;
        let camWest50 = 12;
        for (let tt = 2; tt <= 12; tt += 1.4) {
          if (collision.buildingAt(cx - tt, cz)) { camWest50 = tt; break; }
        }
        const sea49 = [10, 18, 28, 40].some((d) =>
          !collision.buildingAt(cx + d, cz) &&
          (heightAt(cx + d, cz) < 1.6 ||
           heightAt(cx + d, cz) < heightAt(cx, cz) - 1.5 ||
           inWater47(cx + d, cz)));
        const shore49 = shoreLanding50({
          distM: Math.hypot(gx2, gz2),
          dry: heightAt(cx, cz) > -0.2 && !inWater47(cx, cz),
          seaVisible: sea49,
          clearM: Math.max(clearance(cx, cz), 1.25),
          cameraClearM: camWest50 });
        if (shore49.accept && (!bb || shore49.score > bb.score))
          bb = { x: cx, z: cz, score: shore49.score };
      }
    }
    if (bb) {
      lastLanding38 = { road: null, surface: "praia-seca-provada47",
        paved: true, distToPlaceM: Math.round(Math.hypot(bb.x - x, bb.z - z)) };
      return { x: bb.x, z: bb.z, faceYaw: Math.atan2(-1, 0) };
    }
  }
  const inLotOrGreen46 = (cx: number, cz: number): boolean =>
    surfaceAreas.some(({ area, minX, maxX, minZ, maxZ }: any) =>
      area.kind !== "beach" && area.kind !== "water" &&
      cx >= minX && cx <= maxX && cz >= minZ && cz <= maxZ &&
      pointInPolygon(cx, cz, area.polygon));
  const roadCenter46 = (cx: number, cz: number) => {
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
  treePenalty57 = fix57 && penalty57
    ? streetTreeSpotsNear(world.roads, world.buildings, heightAt, x, z, 340)
    : [];
  for (const seg of surfaceSegments) {
    const dx = seg.bx - seg.ax, dz = seg.bz - seg.az;
    const len2 = dx * dx + dz * dz;
    if (len2 < 9) continue;
    const tt0 = THREE.MathUtils.clamp(
      ((x - seg.ax) * dx + (z - seg.az) * dz) / len2, 0, 1);
    const len = Math.sqrt(len2);
    const ux = dx / len, uz = dz / len;
    const nx = -uz, nz = ux;
    if (Math.hypot(x - (seg.ax + dx * tt0), z - (seg.az + dz * tt0)) > 300)
      continue;
    const offsets = seg.pedestrian ? [0]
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
          ? door48!.score - Math.max(0, Math.hypot(cx - x, cz - z) - 3.8) * 60 +
            verdict.score * 0.1
          : verdict.score + verdict47.score;
        // Refino 57 (simulação): copa de calçada colada no pouso
        // ou no eixo câmera→avatar→lugar tampa a rua no quadro.
        if (treePenalty57.length) {
          const dPlace = Math.hypot(x - cx, z - cz) || 1;
          const camX57 = cx - ((x - cx) / dPlace) * 16;
          const camZ57 = cz - ((z - cz) / dPlace) * 16;
          for (const tp of treePenalty57) {
            const dTree = Math.hypot(cx - tp.x, cz - tp.z);
            if (dTree < 9) totalScore -= (9 - dTree) * 14;
            const dCamTree = Math.hypot(camX57 - tp.x, camZ57 - tp.z);
            if (dCamTree < 10) totalScore -= (10 - dCamTree) * 10;
          }
        }
        candidateLog57.push({ x: cx, z: cz, score: totalScore,
          road: seg.name, dist: Math.hypot(cx - x, cz - z) });
        if (!best || totalScore > best.score) {
          best = {
            x: cx, z: cz, score: totalScore,
            road: seg.name, surface: verdict.surface,
            faceYaw: Math.atan2(-(x - cx), -(z - cz)),
          };
        }
      }
    }
  }
  if (best) {
    lastLanding38 = {
      road: best.road, surface: best.surface, score: best.score,
      distToPlaceM: Math.round(Math.hypot(best.x - x, best.z - z)),
      paved: true,
    };
    return best;
  }
  const snapped = snapToStreet(x, z, 900);
  lastLanding38 = {
    road: null, surface: snapped ? "calcada-snap46" : "sem-via46",
    paved: !!snapped,
  };
  return snapped
    ? { x: snapped.x, z: snapped.z, faceYaw: camYaw }
    : { x: player.x, z: player.z, faceYaw: camYaw };
};

const bringCarNearPlayer = (): boolean => {
  const px = player.x, pz = player.z;
  const distNow = Math.hypot(car.x - px, car.z - pz);
  if (distNow <= 45 && !collision.buildingAt(car.x, car.z)) return true;
  for (const ring of [14, 22, 32, 44, 60, 78, 104, 138, 180]) {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const pose = findSafeCarSpawn(collision, surfaceSegments as any,
        px + Math.cos(a) * ring, pz + Math.sin(a) * ring, px, pz, surfaceY);
      if (!pose) continue;
      const verdict = acceptCarPose37({
        safe: pose.safe,
        footprintClearance: pose.footprintClearance,
        driveClearance: pose.driveClearance,
        forwardClearance: pose.forwardClearance,
        exitSafe: pose.exit.safe,
        distM: Math.hypot(pose.x - px, pose.z - pz),
      });
      const slope48 = Math.abs(
        heightAt(pose.x + Math.sin(pose.yaw) * 2, pose.z + Math.cos(pose.yaw) * 2) -
        heightAt(pose.x - Math.sin(pose.yaw) * 2, pose.z - Math.cos(pose.yaw) * 2));
      if (!carPose48({ safe: pose.safe, slopeM: slope48,
        nearCrossing: false, onSidewalk: false,
        distM: Math.hypot(pose.x - px, pose.z - pz) }).accept &&
        !verdict.accept) continue;
      if (!verdict.accept && !acceptCarPose47({
        safe: pose.safe, distM: Math.hypot(pose.x - px, pose.z - pz),
      })) continue;
      car.x = pose.x; car.z = pose.z; car.yaw = pose.yaw;
      return true;
    }
  }
  const nearSegs = surfaceSegments
    .filter((seg) => !seg.pedestrian)
    .map((seg) => ({ seg, d: Math.sqrt(segmentDistance2(px, pz, seg)) }))
    .filter(({ d }) => d <= 650)
    .sort((a, b) => a.d - b.d).slice(0, 60);
  for (const { seg } of nearSegs) {
    for (const tt of [0.5, 0.25, 0.75, 0.1, 0.9]) {
      const pose = findSafeCarSpawn(collision, surfaceSegments as any,
        seg.ax + (seg.bx - seg.ax) * tt,
        seg.az + (seg.bz - seg.az) * tt, px, pz, surfaceY);
      if (!pose || !acceptCarPose47({ safe: pose.safe,
        distM: Math.hypot(pose.x - px, pose.z - pz) })) continue;
      car.x = pose.x; car.z = pose.z; car.yaw = pose.yaw;
      return true;
    }
  }
  return false;
};

const resolvePlayerVsCar = () => {
  const fx = Math.sin(car.yaw), fz = Math.cos(car.yaw);
  for (const localZ of [0.95, -0.95]) {
    const cx = car.x + fx * localZ, cz = car.z + fz * localZ;
    let dx = player.x - cx, dz = player.z - cz;
    const dist = Math.hypot(dx, dz);
    const minDist = 0.85 + 0.45;
    if (dist >= minDist) continue;
    if (dist < 0.001) { dx = fz; dz = -fx; } else { dx /= dist; dz /= dist; }
    player.x = cx + dx * minDist;
    player.z = cz + dz * minDist;
  }
};

interface Landing {
  player: THREE.Vector3; camPos: THREE.Vector3;
  camYaw: number; camPitch: number; camDist: number; safeDist: number;
  car: { x: number; z: number; yaw: number };
  enterable: string | null; landing: any; carRotated: boolean;
}
const flyToEncruzilhada = (placeName = "Encruzilhada"): Landing => {
  const place = [...world.landmarks, ...world.pois]
    .find((l: any) => l.name === placeName);
  camYaw = Math.PI * 0.75; camPitch = 0.32; camDist = 11;
  const enterable = enterableForPlace(place);
  const tx = enterable ? enterable.door.x : place.x;
  const tz = enterable ? enterable.door.z : place.z;
  let target = safeSpawnPoint(tx, tz, !!enterable);
  if (enterable && Math.hypot(enterable.door.x - target.x,
      enterable.door.z - target.z) > 6.5) {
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
  player.set(target.x, 0, target.z);
  camYaw = enterable
    ? Math.atan2(-(enterable.door.x - target.x), -(enterable.door.z - target.z))
    : target.faceYaw;
  camPitch = Math.min(camPitch, 0.34);
  camDist = THREE.MathUtils.clamp(Math.min(16, 20), 6, 60);
  if (collision.buildingAt(player.x, player.z)) {
    const again = safeSpawnPoint(place.x, place.z);
    player.set(again.x, 0, again.z);
    if (fix57) camYaw = again.faceYaw;
  }
  collision.resolve(player, 0.45);
  resolvePlayerVsCar();
  player.y = surfaceY(player.x, player.z);
  const focus = player.clone(); focus.y += 1.75;
  const dir = new THREE.Vector3(
    Math.sin(camYaw) * Math.cos(camPitch), Math.sin(camPitch),
    Math.cos(camYaw) * Math.cos(camPitch));
  const camPos = focus.clone()
    .addScaledVector(dir, safeCameraDist(focus, dir, camDist));
  if (!enterable || (fix57 && Math.hypot(player.x - enterable.door.x,
      player.z - enterable.door.z) > 6.5)) {
    let bestYaw = camYaw;
    let bestDist = safeCameraDist(focus, dir, camDist);
    for (const off of [-0.5, 0.5, -1.0, 1.0, -1.6, 1.6, Math.PI]) {
      const yaw = camYaw + off;
      const d2 = new THREE.Vector3(
        Math.sin(yaw) * Math.cos(camPitch), Math.sin(camPitch),
        Math.cos(yaw) * Math.cos(camPitch));
      const safe = safeCameraDist(focus, d2, camDist);
      if (safe > bestDist + 1.5) { bestDist = safe; bestYaw = yaw; }
    }
    if (bestYaw !== camYaw) {
      camYaw = bestYaw;
      dir.set(Math.sin(camYaw) * Math.cos(camPitch), Math.sin(camPitch),
        Math.cos(camYaw) * Math.cos(camPitch));
      camPos.copy(focus).addScaledVector(dir, safeCameraDist(focus, dir, camDist));
    }
  }
  const cameraFloor = surfaceY(camPos.x, camPos.z) + 0.7;
  if (camPos.y < cameraFloor) camPos.y = cameraFloor;
  bringCarNearPlayer();
  resolvePlayerVsCar();
  player.y = surfaceY(player.x, player.z);
  // rotação p/ incluir o carro (Refino 44)
  let carRotated = false;
  {
    const cdx = car.x - player.x, cdz = car.z - player.z;
    const cDist = Math.hypot(cdx, cdz);
    const beachLanding50 = lastLanding38?.surface === "praia-seca-provada47";
    if (!beachLanding50 && cDist > 6 && cDist <= 42) {
      const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw);
      const dot = (cdx * fx + cdz * fz) / (cDist || 1);
      if (dot < 0.25) {
        const carYaw = Math.atan2(-cdx, -cdz);
        let diff = carYaw - camYaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        camYaw += diff * 0.72;
        camDist = Math.max(camDist, 15);
        const focus44 = player.clone(); focus44.y += 1.75;
        const dir44 = new THREE.Vector3(
          Math.sin(camYaw) * Math.cos(camPitch), Math.sin(camPitch),
          Math.cos(camYaw) * Math.cos(camPitch));
        camPos.copy(focus44).addScaledVector(
          dir44, safeCameraDist(focus44, dir44, camDist));
        carRotated = true;
      }
    }
  }
  const focusF = player.clone(); focusF.y += 1.75;
  const dirF = new THREE.Vector3(
    Math.sin(camYaw) * Math.cos(camPitch), Math.sin(camPitch),
    Math.cos(camYaw) * Math.cos(camPitch));
  return {
    player: player.clone(), camPos, camYaw, camPitch, camDist,
    safeDist: safeCameraDist(focusF, dirF, camDist),
    car: { ...car }, enterable: enterable?.place?.name ?? null,
    landing: lastLanding38, carRotated,
  };
};

const enc = world.landmarks.find((l: any) => l.name === "Encruzilhada");
console.log(`\nEncruzilhada marco (${enc.x},${enc.z}) y=${enc.y}`);
const landSem = flyToEncruzilhada();
console.log("SEM derivados:", JSON.stringify({
  player: landSem.player.toArray().map((v) => +v.toFixed(2)),
  cam: landSem.camPos.toArray().map((v) => +v.toFixed(2)),
  camYaw: +landSem.camYaw.toFixed(3), camPitch: landSem.camPitch,
  camDist: landSem.camDist, safeDist: +landSem.safeDist.toFixed(2),
  car: landSem.car, enterable: landSem.enterable,
  landing: landSem.landing, carRotated: landSem.carRotated,
}));
// caso real: derivados na colisão + world.buildings
world.buildings.push(...derived);
collision.addBuildings(derived as any);
const landCom = flyToEncruzilhada();
console.log("COM derivados:", JSON.stringify({
  player: landCom.player.toArray().map((v) => +v.toFixed(2)),
  cam: landCom.camPos.toArray().map((v) => +v.toFixed(2)),
  camYaw: +landCom.camYaw.toFixed(3), camPitch: landCom.camPitch,
  camDist: landCom.camDist, safeDist: +landCom.safeDist.toFixed(2),
  car: landCom.car, enterable: landCom.enterable,
  landing: landCom.landing, carRotated: landCom.carRotated,
}));

// --- enumeração no frustum -----------------------------------------
const L = landCom;
const focus = L.player.clone(); focus.y += 1.75;
console.log(`\nenterable porta: ${JSON.stringify(
  enterables.find((e: any) => e.place.name === "Encruzilhada")?.door)} ` +
  `outward=${JSON.stringify(
  enterables.find((e: any) => e.place.name === "Encruzilhada")?.outward)}`);
const fwd = focus.clone().sub(L.camPos).normalize();
console.log(`câmera (${L.camPos.x.toFixed(1)},${L.camPos.y.toFixed(2)},` +
  `${L.camPos.z.toFixed(1)}) foco (${focus.x.toFixed(1)},${focus.y.toFixed(2)},` +
  `${focus.z.toFixed(1)}) fwd=(${fwd.x.toFixed(3)},${fwd.y.toFixed(3)},${fwd.z.toFixed(3)})`);

interface Piece {
  layer: string; kind: string;
  min: THREE.Vector3; max: THREE.Vector3; center: THREE.Vector3;
}
const pieces: Piece[] = [];
const addPiece = (layer: string, kind: string,
  min: THREE.Vector3, max: THREE.Vector3) => {
  pieces.push({ layer, kind, min, max,
    center: min.clone().add(max).multiplyScalar(0.5) });
};

// vegetação streets: fatias como o boot (foco Quatro Cantos),
// variantes sem/com derivados no grid de rejeição
const boot = world.landmarks.find((l: any) => l.name === "Quatro Cantos");
const distBoot = (x: number, z: number) => Math.hypot(x - boot.x, z - boot.z);
const roadsByDistance = [...world.roads].sort((a: any, b: any) =>
  Math.min(...a.points.map((p: any) => distBoot(p[0], p[2]))) -
  Math.min(...b.points.map((p: any) => distBoot(p[0], p[2]))));
const areasByDistance = [...world.areas].sort((a: any, b: any) => {
  const ca = centroid2(a.polygon), cb = centroid2(b.polygon);
  return distBoot(ca[0], ca[1]) - distBoot(cb[0], cb[1]);
});
const collectInstanced = (grp: THREE.Group, layer: string) => {
  grp.traverse((o: any) => {
    if (!o.isInstancedMesh) return;
    o.geometry.computeBoundingBox();
    const bb = o.geometry.boundingBox as THREE.Box3;
    const w = bb.max.x - bb.min.x, h = bb.max.y - bb.min.y,
      d = bb.max.z - bb.min.z;
    let kind = o.name || "";
    if (!kind) {
      if (w > 5.5 && w < 6.6 && bb.min.y > 2 && bb.min.y < 2.8) kind = "copa-larga";
      else if (w > 7.2 && bb.min.y > 5) kind = "palmeira-copa";
      else if (w > 6.6 && w <= 7.2 && bb.min.y > 2.4) kind = "mangue-copa";
      else if (h > 4 && w < 3) kind = "tronco";
      else if (w > 1.5 && w < 2.2 && h < 1.2) kind = "cacho-flor";
      else kind = `inst-${w.toFixed(1)}x${h.toFixed(1)}x${d.toFixed(1)}`;
    }
    if (["vegetation-contact-shadows", "street-tree-pits",
        "street-tree-golas", "ground-micro-patches", "grass-tufts",
        "young-tree-guards"].includes(kind)) return;
    const m = new THREE.Matrix4();
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, m);
      const box = bb.clone().applyMatrix4(m);
      if (Math.hypot(box.getCenter(new THREE.Vector3()).x - L.camPos.x,
          box.getCenter(new THREE.Vector3()).z - L.camPos.z) > 400) continue;
      addPiece(layer, kind, box.min, box.max);
    }
  });
};
const buildVegVariant = (buildings: any[], label: string) => {
  const before = pieces.length;
  const areaBatch = Math.max(16, Math.ceil(world.areas.length / 28));
  for (let i = 0; i < areasByDistance.length; i += areaBatch) {
    const slice = areasByDistance.slice(i, i + areaBatch);
    const c = centroid2(slice[0].polygon);
    if (Math.hypot(c[0] - L.camPos.x, c[1] - L.camPos.z) > 2500 &&
        slice.every((a: any) => {
          const cc = centroid2(a.polygon);
          return Math.hypot(cc[0] - L.camPos.x, cc[1] - L.camPos.z) > 1200;
        })) continue;
    collectInstanced(buildVegetation(slice, heightAt, buildings,
      world.roads, { streetTrees: false }), `${label}-area`);
  }
  for (let i = 0; i < roadsByDistance.length; i += 90) {
    const slice = roadsByDistance.slice(i, i + 90);
    const near = slice.some((r: any) => r.points.some((p: any) =>
      Math.hypot(p[0] - L.camPos.x, p[2] - L.camPos.z) < 700));
    if (!near) continue;
    collectInstanced(buildVegetation([], heightAt, buildings, slice,
      { streetTrees: true, contextRoads: world.roads }), `${label}-calcada`);
    collectInstanced(buildStreetFurniture(slice, heightAt, buildings,
      { contextRoads: world.roads }), `${label}-mobiliario`);
  }
  console.log(`${label}: peças ≤400 m da câmera = ${pieces.length - before}`);
};
buildVegVariant(bootBuildings, "streets-sem-derivados");
buildVegVariant(world.buildings, "streets-com-derivados");

// peças verdes fundidas (buildings/landmarks/shore/historic):
// triângulos com cor verde dominante, agrupados em grade de 1,5 m
const collectGreen = (grp: THREE.Group, layer: string) => {
  const cells = new Map<string, { min: THREE.Vector3; max: THREE.Vector3; n: number }>();
  grp.updateMatrixWorld(true);
  grp.traverse((o: any) => {
    if (!o.isMesh || o.isInstancedMesh) return;
    const pos = o.geometry.attributes.position;
    const col = o.geometry.attributes.color;
    if (!pos) return;
    const matColor = !col && o.material?.color
      ? o.material.color as THREE.Color : null;
    const idx = o.geometry.index;
    const triCount = idx ? idx.count / 3 : pos.count / 3;
    const v = new THREE.Vector3();
    for (let tri = 0; tri < triCount; tri++) {
      const ids = [0, 1, 2].map((k) => idx ? idx.getX(tri * 3 + k) : tri * 3 + k);
      let green = false;
      if (col) {
        const c0 = ids[0];
        const r = col.getX(c0), g = col.getY(c0), b = col.getZ(c0);
        green = g > r + 0.04 && g > b + 0.04 && g > 0.08;
      } else if (matColor) {
        green = matColor.g > matColor.r + 0.04 &&
          matColor.g > matColor.b + 0.04;
      }
      if (!green) continue;
      for (const id of ids) {
        v.fromBufferAttribute(pos, id).applyMatrix4(o.matrixWorld);
        if (Math.hypot(v.x - L.camPos.x, v.z - L.camPos.z) > 400) continue;
        const key = `${Math.floor(v.x / 1.5)},${Math.floor(v.z / 1.5)}`;
        const cell = cells.get(key) ?? {
          min: v.clone(), max: v.clone(), n: 0 };
        cell.min.min(v); cell.max.max(v); cell.n++;
        cells.set(key, cell);
      }
    }
  });
  // funde células vizinhas (BFS 8 vizinhos, mesma faixa de altura)
  const seen = new Set<string>();
  let made = 0;
  for (const [key, cell] of cells) {
    if (seen.has(key)) continue;
    const stack = [key]; seen.add(key);
    const min = cell.min.clone(), max = cell.max.clone();
    while (stack.length) {
      const k = stack.pop()!;
      const c = cells.get(k)!;
      min.min(c.min); max.max(c.max);
      const [cx, cz] = k.split(",").map(Number);
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
        const nk = `${cx + dx},${cz + dz}`;
        const nc = cells.get(nk);
        if (!nc || seen.has(nk)) continue;
        if (Math.abs(nc.min.y - min.y) > 4 && Math.abs(nc.max.y - max.y) > 4)
          continue;
        seen.add(nk); stack.push(nk);
      }
    }
    addPiece(layer, "verde-fundido", min, max);
    made++;
  }
  if (made) console.log(`${layer}: aglomerados verdes ≤400 m = ${made}`);
};

// prédios completos (full) a ≤350 m: arvore-lote/sebe/muro verde
{
  const near = world.buildings.filter((b: any) => {
    const c = centroid2(b.polygon);
    return Math.hypot(c[0] - L.camPos.x, c[1] - L.camPos.z) <= 350;
  });
  console.log(`prédios ≤350 m da câmera: ${near.length} ` +
    `(derivados ${near.filter((b: any) => b.src === "pe3d-ndsm").length})`);
  collectGreen(buildBuildings(near, world.roads, heightAt), "buildings-full");
}
collectGreen(buildLandmarks46(world, heightAt), "landmarks46");
{
  const planner = createLandmarkPlanner(world, heightAt, [boot.x, boot.z]);
  let jobs = 0;
  for (const job of planner.plan()) {
    if (job.distance > 6000) continue;
    const g = job.build();
    // só interessa perto da câmera: collectGreen filtra 400 m
    collectGreen(g, "landmarks-park");
    jobs++;
  }
  console.log(`landmarks jobs construídos: ${jobs}`);
}
collectGreen(buildShore16(world.areas, world.roads, world.buildings, heightAt),
  "shore16");
collectGreen(buildHistoric19(world, heightAt), "historic19");

// --- projeção no frustum -------------------------------------------
const project = (aspect: number) => {
  const camera = new THREE.PerspectiveCamera(55, aspect, 0.5, 8000);
  camera.position.copy(L.camPos);
  camera.lookAt(focus);
  camera.updateMatrixWorld(true);
  camera.updateProjectionMatrix();
  const rows = pieces.map((p) => {
    const corners: THREE.Vector3[] = [];
    for (const x of [p.min.x, p.max.x])
      for (const y of [p.min.y, p.max.y])
        for (const z of [p.min.z, p.max.z])
          corners.push(new THREE.Vector3(x, y, z));
    const frontCorners = corners.filter((c) =>
      c.clone().sub(L.camPos).dot(fwd) > 0.5);
    const inFront = frontCorners.length >= 4;
    const ndc = frontCorners.map((c) => c.clone().project(camera));
    const xs = ndc.map((n) => n.x), ys = ndc.map((n) => n.y);
    const x0 = Math.max(-1, Math.min(...xs)), x1 = Math.min(1, Math.max(...xs));
    const y0 = Math.max(-1, Math.min(...ys)), y1 = Math.min(1, Math.max(...ys));
    const cover = inFront && x1 > x0 && y1 > y0
      ? (x1 - x0) * (y1 - y0) / 4 : 0;
    const dCam = Math.hypot(p.center.x - L.camPos.x,
      p.center.z - L.camPos.z);
    const ground = heightAt(p.center.x, p.center.z);
    return { ...p, cover, dCam,
      w: p.max.x - p.min.x, d: p.max.z - p.min.z,
      topo: p.max.y - ground, base: p.min.y - ground,
      ndcX: (x0 + x1) / 2, ndcY: (y0 + y1) / 2,
      ndcW: Math.max(0, x1 - x0) / 2, ndcH: Math.max(0, y1 - y0) / 2 };
  }).filter((r) => r.cover > 0.0005)
    .sort((a, b) => b.cover - a.cover);
  console.log(`\n=== frustum aspecto ${aspect.toFixed(3)}: ` +
    `${rows.length} peças verdes visíveis (cobertura bbox) ===`);
  for (const r of rows.slice(0, 40)) {
    console.log(
      `  ${(r.cover * 100).toFixed(1).padStart(5)}% tela ` +
      `larg=${(r.ndcW * 100).toFixed(0)}% alt=${(r.ndcH * 100).toFixed(0)}% ` +
      `ndc=(${r.ndcX.toFixed(2)},${r.ndcY.toFixed(2)}) ` +
      `${r.layer}/${r.kind} centro=(${r.center.x.toFixed(1)},${r.center.z.toFixed(1)}) ` +
      `dCam=${r.dCam.toFixed(1)}m caixa=${r.w.toFixed(2)}x${r.d.toFixed(2)}m ` +
      `base=${r.base.toFixed(2)} topo=${r.topo.toFixed(2)}m`);
  }
  return rows;
};
const rowsPortrait = project(1080 / 2340);
const rowsLand = project(16 / 9);
void rowsPortrait; void rowsLand;

// --- diagnóstico: perto da câmera, qualquer direção ----------------
console.log("\n=== peças verdes a ≤70 m da câmera (todas as direções) ===");
{
  const near = pieces.map((p) => {
    const dx = p.center.x - L.camPos.x, dz = p.center.z - L.camPos.z;
    const dCam = Math.hypot(dx, dz);
    const ground = heightAt(p.center.x, p.center.z);
    // ângulo horizontal em relação ao fwd (graus, + = esquerda?)
    const ang = Math.atan2(dx * fwd.z - dz * fwd.x, dx * fwd.x + dz * fwd.z)
      * 180 / Math.PI;
    return { ...p, dCam, ang, topo: p.max.y - ground, base: p.min.y - ground,
      w: p.max.x - p.min.x, d: p.max.z - p.min.z };
  }).filter((r) => r.dCam <= 70 && r.topo > 1.5)
    .sort((a, b) => a.dCam - b.dCam);
  const seenKey = new Set<string>();
  for (const r of near) {
    const key = `${r.kind}|${r.center.x.toFixed(0)},${r.center.z.toFixed(0)}`;
    if (seenKey.has(key)) continue;
    seenKey.add(key);
    console.log(
      `  dCam=${r.dCam.toFixed(1)}m ang=${r.ang.toFixed(0)}° ` +
      `${r.layer}/${r.kind} centro=(${r.center.x.toFixed(1)},${r.center.z.toFixed(1)}) ` +
      `caixa=${r.w.toFixed(2)}x${r.d.toFixed(2)}m base=${r.base.toFixed(2)} topo=${r.topo.toFixed(2)}m`);
  }
}
// prédios donos do aglomerado (-4236.5,2508.1) e vizinhos
console.log("\n=== prédios a ≤45 m do avatar ===");
for (const b of world.buildings) {
  const c = centroid2(b.polygon);
  const d = Math.hypot(c[0] - L.player.x, c[1] - L.player.z);
  if (d > 45) continue;
  console.log(`  id=${b.id} src=${b.src ?? "osm"} nome=${b.name ?? "-"} ` +
    `centroide=(${c[0].toFixed(1)},${c[1].toFixed(1)}) dAvatar=${d.toFixed(1)}m ` +
    `base=${b.base.toFixed(2)} altura=${b.height.toFixed(2)} ` +
    `terreno=${heightAt(c[0], c[1]).toFixed(2)} verts=${b.polygon.length}`);
}
console.log("\n=== vias a ≤60 m do avatar ===");
{
  const rows: any[] = [];
  for (const seg of surfaceSegments) {
    const d = Math.sqrt(segmentDistance2(L.player.x, L.player.z, seg));
    if (d <= 60) rows.push({ name: seg.name, kind: seg.kind, d,
      half: seg.half, walk: seg.walk });
  }
  const best = new Map<string, any>();
  for (const r of rows) {
    const k = `${r.name}|${r.kind}`;
    if (!best.has(k) || r.d < best.get(k).d) best.set(k, r);
  }
  for (const r of [...best.values()].sort((a, b) => a.d - b.d)) {
    console.log(`  ${r.name ?? "-"} (${r.kind}) distEixo=${r.d.toFixed(1)}m ` +
      `half=${r.half.toFixed(1)} walk=${r.walk}`);
  }
}

// --- decomposição do verde perto da câmera, por prédio -------------
console.log("\n=== verde de prédio a ≤35 m da câmera, por prédio ===");
{
  const nearB = world.buildings.filter((b: any) => {
    const c = centroid2(b.polygon);
    return Math.hypot(c[0] - L.camPos.x, c[1] - L.camPos.z) <= 70;
  });
  for (const b of nearB) {
    const g = buildBuildings([b], world.roads, heightAt);
    const colliders = (g.userData.physicsColliders ?? [])
      .filter((c: any) => /arvore|sebe/.test(c.id));
    // bbox dos triângulos verdes
    let min: THREE.Vector3 | null = null, max: THREE.Vector3 | null = null;
    g.traverse((o: any) => {
      if (!o.isMesh) return;
      const pos = o.geometry.attributes.position;
      const col = o.geometry.attributes.color;
      if (!pos || !col) return;
      const idx = o.geometry.index;
      const triCount = idx ? idx.count / 3 : pos.count / 3;
      const v = new THREE.Vector3();
      for (let tri = 0; tri < triCount; tri++) {
        const id0 = idx ? idx.getX(tri * 3) : tri * 3;
        const r = col.getX(id0), gg = col.getY(id0), bb = col.getZ(id0);
        if (!(gg > r + 0.04 && gg > bb + 0.04 && gg > 0.08)) continue;
        for (let k = 0; k < 3; k++) {
          const id = idx ? idx.getX(tri * 3 + k) : tri * 3 + k;
          v.fromBufferAttribute(pos, id);
          if (!min) { min = v.clone(); max = v.clone(); }
          else { min.min(v); max!.max(v); }
        }
      }
    });
    if (!min) continue;
    const c = min!.clone().add(max!).multiplyScalar(0.5);
    const dCam = Math.hypot(c.x - L.camPos.x, c.z - L.camPos.z);
    if (dCam > 35 && !colliders.length) continue;
    const ground = heightAt(c.x, c.z);
    console.log(
      `  prédio id=${b.id} src=${b.src ?? "osm"} h=${b.height.toFixed(1)} ` +
      `verde centro=(${c.x.toFixed(1)},${c.z.toFixed(1)}) dCam=${dCam.toFixed(1)}m ` +
      `caixa=${(max!.x - min!.x).toFixed(2)}x${(max!.z - min!.z).toFixed(2)}m ` +
      `base=${(min!.y - ground).toFixed(2)} topo=${(max!.y - ground).toFixed(2)}m ` +
      `colisores=[${colliders.map((x: any) =>
        `${x.id.split(":")[2]}@(${x.x.toFixed(1)},${x.z.toFixed(1)})` +
        `y${x.minY.toFixed(1)}-${x.maxY.toFixed(1)}`).join(" ")}]`);
  }
}

// --- giro de câmera no pouso: distância livre × copa no quadro -----
console.log("\n=== yaw offsets no pouso (enterable a 76 m da porta) ===");
{
  const treeC = new THREE.Vector3(-4275.85, 0, 2456.65);
  for (const off of [0, -0.5, 0.5, -1.0, 1.0, -1.6, 1.6, Math.PI]) {
    const yaw = L.camYaw + off;
    const dir = new THREE.Vector3(
      Math.sin(yaw) * Math.cos(L.camPitch), Math.sin(L.camPitch),
      Math.cos(yaw) * Math.cos(L.camPitch));
    const safe = safeCameraDist(focus, dir, L.camDist);
    const cam = focus.clone().addScaledVector(dir, safe);
    const f = focus.clone().sub(cam).normalize();
    const toTree = treeC.clone().setY(focus.y).sub(cam);
    const ang = Math.acos(Math.min(1, Math.max(-1,
      toTree.clone().normalize().dot(f)))) * 180 / Math.PI;
    console.log(`  off=${off.toFixed(2)} safeDist=${safe.toFixed(2)}m ` +
      `cam=(${cam.x.toFixed(1)},${cam.z.toFixed(1)}) ` +
      `dCamArvore=${Math.hypot(treeC.x - cam.x, treeC.z - cam.z).toFixed(1)}m ` +
      `anguloArvoreEixo=${ang.toFixed(0)}°`);
  }
}


// --- DEPOIS (Refino 57) ---------------------------------------------
console.log("\n=== DEPOIS: pouso Encruzilhada com correção 57 ===");
const resetCar = () => {
  car.x = carPose0?.x ?? start.x + 14;
  car.z = carPose0?.z ?? start.z + 10;
  car.yaw = carPose0?.yaw ?? 0;
};
resetCar();
fix57 = true;
const t0 = performance.now();
const landAfter = flyToEncruzilhada();
const flyMs = performance.now() - t0;
console.log(JSON.stringify({
  player: landAfter.player.toArray().map((v) => +v.toFixed(2)),
  cam: landAfter.camPos.toArray().map((v) => +v.toFixed(2)),
  camYaw: +landAfter.camYaw.toFixed(3),
  safeDist: +landAfter.safeDist.toFixed(2),
  car: landAfter.car, landing: landAfter.landing,
  carRotated: landAfter.carRotated, flyMs: Math.round(flyMs),
}));
const culprit = { x: -4275.85, z: 2456.65 };
const spotsNearEnc = streetTreeSpotsNear(
  world.roads, world.buildings, heightAt, enc.x, enc.z, 340);
const culpritSpot = spotsNearEnc
  .map((s) => ({ ...s, d: Math.hypot(s.x - culprit.x, s.z - culprit.z) }))
  .sort((a, b) => a.d - b.d)[0];
console.log(`spots determinísticos ≤340 m do marco: ${spotsNearEnc.length}; ` +
  `mais perto da árvore do screenshot: (${culpritSpot.x.toFixed(2)},` +
  `${culpritSpot.z.toFixed(2)}) d=${culpritSpot.d.toFixed(2)}m`);
const projectAt = (land: Landing, aspect: number, label: string) => {
  const f2 = land.player.clone(); f2.y += 1.75;
  const camera = new THREE.PerspectiveCamera(55, aspect, 0.5, 8000);
  camera.position.copy(land.camPos);
  camera.lookAt(f2);
  camera.updateMatrixWorld(true); camera.updateProjectionMatrix();
  const fwd2 = f2.clone().sub(land.camPos).normalize();
  const rows = pieces
    .filter((p) => !p.layer.startsWith("streets-sem-derivados"))
    .map((p) => {
      const corners: THREE.Vector3[] = [];
      for (const x of [p.min.x, p.max.x])
        for (const y of [p.min.y, p.max.y])
          for (const z of [p.min.z, p.max.z])
            corners.push(new THREE.Vector3(x, y, z));
      const front = corners.filter((c) =>
        c.clone().sub(land.camPos).dot(fwd2) > 0.5);
      if (front.length < 4) return { ...p, cover: 0, dCam: 0 };
      const ndc = front.map((c) => c.clone().project(camera));
      const xs = ndc.map((n) => n.x), ys = ndc.map((n) => n.y);
      const x0 = Math.max(-1, Math.min(...xs)), x1 = Math.min(1, Math.max(...xs));
      const y0 = Math.max(-1, Math.min(...ys)), y1 = Math.min(1, Math.max(...ys));
      const cover = x1 > x0 && y1 > y0 ? (x1 - x0) * (y1 - y0) / 4 : 0;
      return { ...p, cover,
        dCam: Math.hypot(p.center.x - land.camPos.x,
          p.center.z - land.camPos.z) };
    })
    .filter((r) => r.cover > 0.001)
    .sort((a, b) => b.cover - a.cover);
  console.log(`-- ${label} aspecto ${aspect.toFixed(3)}: ` +
    `${rows.length} peças verdes visíveis`);
  for (const r of rows.slice(0, 8)) {
    console.log(`   ${(r.cover * 100).toFixed(1)}% ${r.layer}/${r.kind} ` +
      `centro=(${r.center.x.toFixed(1)},${r.center.z.toFixed(1)}) ` +
      `dCam=${r.dCam.toFixed(1)}m`);
  }
  return rows;
};
const afterPortrait = projectAt(landAfter, 1080 / 2340, "depois");
const afterLand = projectAt(landAfter, 16 / 9, "depois");
const beforePortrait = projectAt(landCom, 1080 / 2340, "antes");
void afterLand;

// regressão: outros pousos com/sem correção
console.log("\n=== regressão de pousos (antes → depois) ===");
interface RegRow { name: string; before: Landing; after: Landing }
const regRows: RegRow[] = [];
for (const name of ["Quatro Cantos", "Alto da Sé", "Campo Grande",
    "Aflitos", "Arruda", "Mercado da Encruzilhada",
    "Praia dos Milagres", "Encruzilhada"]) {
  resetCar(); fix57 = false;
  const before = flyToEncruzilhada(name);
  resetCar(); fix57 = true;
  const after = flyToEncruzilhada(name);
  regRows.push({ name, before, after });
  const shift = Math.hypot(after.player.x - before.player.x,
    after.player.z - before.player.z);
  console.log(`  ${name}: antes (${before.player.x.toFixed(1)},` +
    `${before.player.z.toFixed(1)}) ${before.landing?.road ?? before.landing?.surface} ` +
    `→ depois (${after.player.x.toFixed(1)},${after.player.z.toFixed(1)}) ` +
    `${after.landing?.road ?? after.landing?.surface} ` +
    `desloc=${shift.toFixed(1)}m enterable=${after.enterable ?? "-"}`);
}
// variante B: só correções de yaw, sem penalidade de copa
resetCar(); fix57 = true; penalty57 = false;
const landYawOnly = flyToEncruzilhada();
penalty57 = true; fix57 = false;
console.log("\n=== variante B (só yaw, pouso Beberibe) ===");
console.log(JSON.stringify({
  player: landYawOnly.player.toArray().map((v) => +v.toFixed(2)),
  cam: landYawOnly.camPos.toArray().map((v) => +v.toFixed(2)),
  camYaw: +landYawOnly.camYaw.toFixed(3),
  safeDist: +landYawOnly.safeDist.toFixed(2),
  landing: landYawOnly.landing, carRotated: landYawOnly.carRotated,
}));
projectAt(landYawOnly, 1080 / 2340, "variante B");
projectAt(landYawOnly, 16 / 9, "variante B");
// custo da consulta de spots
{
  const ts = performance.now();
  const sp = streetTreeSpotsNear(world.roads, world.buildings,
    heightAt, enc.x, enc.z, 340);
  console.log(`streetTreeSpotsNear Encruzilhada: ${sp.length} spots ` +
    `em ${Math.round(performance.now() - ts)} ms (Node)`);
}

// --- checks ----------------------------------------------------------
let fails = 0, checks = 0;
const check = (c: boolean, msg: string) => {
  checks++;
  console.log(c ? "OK  " : "FAIL", msg);
  if (!c) fails++;
};
const culpritBefore = beforePortrait.find((r) =>
  Math.hypot(r.center.x - culprit.x, r.center.z - culprit.z) < 2);
const culpritAfter = afterPortrait.find((r) =>
  Math.hypot(r.center.x - culprit.x, r.center.z - culprit.z) < 2);
check(!!culpritBefore && culpritBefore.cover > 0.10,
  `antes: copa da Beberibe cobre ` +
  `${((culpritBefore?.cover ?? 0) * 100).toFixed(1)}% da tela (retrato)`);
check(!culpritAfter || culpritAfter.cover < 0.03,
  `depois: mesma copa cobre ` +
  `${((culpritAfter?.cover ?? 0) * 100).toFixed(1)}% da tela (retrato)`);
const maxCopaAfter = Math.max(0, ...afterPortrait
  .filter((r) => r.kind === "copa-larga").map((r) => r.cover));
check(maxCopaAfter < 0.05,
  `depois: maior copa de calçada/área no quadro = ` +
  `${(maxCopaAfter * 100).toFixed(1)}% da tela (retrato)`);
const spotsAtAfter = streetTreeSpotsNear(world.roads, world.buildings,
  heightAt, landAfter.player.x, landAfter.player.z, 30);
const nearestSpotAfter = Math.min(...spotsAtAfter.map((s) =>
  Math.hypot(s.x - landAfter.player.x, s.z - landAfter.player.z)));
const nearestSpotCamAfter = Math.min(...spotsAtAfter.map((s) =>
  Math.hypot(s.x - landAfter.camPos.x, s.z - landAfter.camPos.z)));
check(nearestSpotAfter >= 6,
  `depois: tronco de calçada mais perto do avatar = ` +
  `${nearestSpotAfter.toFixed(1)} m ≥6 (antes 3,4 m)`);
check(nearestSpotCamAfter >= 10,
  `depois: tronco mais perto da câmera = ` +
  `${nearestSpotCamAfter.toFixed(1)} m ≥10 (antes 8,9 m)`);
check(culpritSpot.d < 1.0,
  `spot determinístico casa com a árvore plantada (d=${culpritSpot.d.toFixed(2)} m)`);
check(landAfter.landing?.paved === true,
  `depois: pouso segue pavimentado provado (${landAfter.landing?.road})`);
for (const r of regRows) {
  check(r.after.landing?.paved === true,
    `regressão ${r.name}: pouso pavimentado (${r.after.landing?.road ?? r.after.landing?.surface})`);
}
console.log(`\n${checks - fails}/${checks} checks`);
process.exit(fails ? 1 : 0);
