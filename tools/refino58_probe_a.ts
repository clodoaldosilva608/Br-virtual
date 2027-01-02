/**
 * Refino 58 frente A — Alto da Sé: plataforma flutuando sobre o
 * gramado com bancos (screenshot preview 56, qualidade mínima,
 * manhã, pouso por busca "Alto da Sé").
 *
 * Reproduz o pouso exato do main.ts sobre o mundo FUNDIDO
 * (sítio+orla+eixo, terreno-eixo — a sonda do 56 media só o
 * arquivo do sítio e só as fitas de rua), enumera a geometria
 * das fatias/camadas que o jogo desenha perto do pouso e mede
 * o vão de cada peça contra o chão VISUAL (malha triangular do
 * terreno + malha de áreas de 6 m do buildAreas), não contra o
 * heightAt bilinear.
 *
 * Uso: ./node_modules/.bin/esbuild tools/refino57_probe_a.ts
 *   --bundle --platform=node --format=esm
 *   --outfile=/tmp/r57a.mjs && node /tmp/r57a.mjs
 * CHECK=1 transforma as medições em checks (exit != 0 se falhar).
 */
import { readFileSync } from "node:fs";
import * as THREE from "three";
import {
  buildStreets, buildStreetFurniture, roadGradePoints,
  avenueLaneModel, avenuePairAt,
} from "../src/streets";
import { CollisionWorld, buildEnterables, pointInPolygon }
  from "../src/gameplay";
import { landingVerdict38 } from "../src/refino38";
import { landingVerdict47 } from "../src/refino47";
import { doorLanding48 } from "../src/refino48";
import { buildHistoric19 } from "../src/historic";
import { buildLandmarks46 } from "../src/refino46";
import { createLandmarkPlanner } from "../src/landmarks";
import { daylightState } from "../src/daylight";
import {
  classifyHistoricPlace, findHistoricNodes, historicSpawnYaw,
} from "../src/historic-core";

// stub de canvas p/ texturas procedurais em Node (mesmo do r56)
(globalThis as any).document = {
  createElement: () => ({
    width: 0, height: 0,
    getContext: () => new Proxy({
      measureText: (s: string) => ({ width: s.length * 18 }),
      createRadialGradient: () => ({ addColorStop() {} }),
      createLinearGradient: () => ({ addColorStop() {} }),
      getImageData: (_x: number, _y: number, w: number, h: number) =>
        ({ data: new Uint8ClampedArray(Math.max(4, w * h * 4)) }),
      createImageData: (w: number, h: number) =>
        ({ data: new Uint8ClampedArray(Math.max(4, w * h * 4)) }),
    }, { get: (o: any, k: string) => k in o ? o[k] : () => {},
      set: () => true }),
  }),
};
(globalThis as any).window = undefined;

const load = (f: string) =>
  JSON.parse(readFileSync(`${process.cwd()}/public/data/${f}`, "utf8"));

// --- fusão de camadas idêntica ao main.ts ---
const world: any = load("olinda-sitio-historico.json");
const centroid2 = (p: any[]) => [
  p.reduce((s, q) => s + q[0], 0) / p.length,
  p.reduce((s, q) => s + q[1], 0) / p.length];
const sameGeometry = (poly: any, existing: Map<number, any[][]>,
  id: number) => {
  const list = existing.get(id);
  if (!list) return false;
  const [cx, cz] = centroid2(poly);
  return list.some((o: any) => {
    const [ox, oz] = centroid2(o);
    return Math.hypot(cx - ox, cz - oz) < 2;
  });
};
for (const [data, terr] of [
  ["olinda-orla-salgadinho.json", "terrain-4-1.json"],
  ["recife-eixo-encruzilhada-arruda.json", "terrain-eixo.json"],
]) {
  const exp = load(data), terrain = load(terr);
  const bg = new Map();
  for (const b of world.buildings) {
    const l = bg.get(b.id) ?? []; l.push(b.polygon); bg.set(b.id, l);
  }
  world.buildings.push(...exp.buildings.filter(
    (b: any) => !sameGeometry(b.polygon, bg, b.id)));
  const rg = new Map();
  for (const r of world.roads) {
    const l = rg.get(r.id) ?? [];
    l.push(r.points.map((p: any) => [p[0], p[2]])); rg.set(r.id, l);
  }
  world.roads.push(...exp.roads.filter((r: any) => !sameGeometry(
    r.points.map((p: any) => [p[0], p[2]]), rg, r.id)));
  const ak = new Set(world.areas.map((a: any) => {
    const [cx, cz] = centroid2(a.polygon);
    return `${a.kind}|${a.name}|${Math.round(cx / 25)}|${Math.round(cz / 25)}`;
  }));
  world.areas.push(...exp.areas.filter((a: any) => {
    const [cx, cz] = centroid2(a.polygon);
    const k = `${a.kind}|${a.name}|${Math.round(cx / 25)}|${Math.round(cz / 25)}`;
    if (ak.has(k)) return false;
    ak.add(k); return true;
  }));
  const poiIds = new Set(world.pois.map((p: any) => p.id));
  world.pois.push(...exp.pois.filter((p: any) => !poiIds.has(p.id)));
  const lm = new Set(world.landmarks.map((l: any) => l.name));
  world.landmarks.push(...exp.landmarks.filter((l: any) => !lm.has(l.name)));
  if (terrain) world.terrain = terrain;
}
console.log(`mundo fundido: ${world.buildings.length} prédios, ` +
  `${world.roads.length} vias, ${world.areas.length} áreas, ` +
  `${world.pois.length} POIs, ${world.landmarks.length} marcos`);

const t = world.terrain, GX = t.gridX ?? t.grid, GY = t.gridY ?? t.grid;
const heightAt = (x: number, z: number) => {
  const fx = Math.min(1, Math.max(0,
    (x - t.minX) / (t.maxX - t.minX))) * (GX - 1);
  const fy = Math.min(1, Math.max(0,
    (z - t.minZ) / (t.maxZ - t.minZ))) * (GY - 1);
  const x0 = Math.min(GX - 2, Math.floor(fx));
  const y0 = Math.min(GY - 2, Math.floor(fy));
  const dx = fx - x0, dy = fy - y0, i = y0 * GX + x0, H = t.heights;
  return H[i] * (1 - dx) * (1 - dy) + H[i + 1] * dx * (1 - dy) +
    H[i + GX] * (1 - dx) * dy + H[i + GX + 1] * dx * dy;
};
/** Terreno VISUAL: malha triangular da grade (diagonal b-d do
 * PlaneGeometry), não o bilinear do heightAt. */
const visualTerrain = (x: number, z: number) => {
  const fx = Math.min(1, Math.max(0,
    (x - t.minX) / (t.maxX - t.minX))) * (GX - 1);
  const fy = Math.min(1, Math.max(0,
    (z - t.minZ) / (t.maxZ - t.minZ))) * (GY - 1);
  const x0 = Math.min(GX - 2, Math.floor(fx));
  const y0 = Math.min(GY - 2, Math.floor(fy));
  const dx = fx - x0, dy = fy - y0, i = y0 * GX + x0, H = t.heights;
  const h00 = H[i], h10 = H[i + 1], h01 = H[i + GX], h11 = H[i + GX + 1];
  return dx + dy <= 1
    ? h00 + (h10 - h00) * dx + (h01 - h00) * dy
    : h11 + (h01 - h11) * (1 - dx) + (h10 - h11) * (1 - dy);
};
// reseatBases do main.ts
for (const b of world.buildings) {
  const hs = b.polygon.map((pt: any) => heightAt(pt[0], pt[1]))
    .sort((a: number, c: number) => a - c);
  if (!hs.length) continue;
  if (b.base > hs[hs.length - 1] + 0.55 || b.base < hs[0] - 0.55)
    b.base = hs[Math.floor(hs.length * 0.4)];
}

const collision = new CollisionWorld(world.buildings, world.roads);
const place = world.landmarks.find((p: any) => p.name === "Alto da Sé");
// Enterable do lugar: buildEnterables só com os lugares de mesmo
// nome (landmark+POI) — o candidato do enterableForPlace exige
// radical do nome igual/contido a ≤120 m, então nenhum outro
// enterable pode vencer; a porta é a mesma do mundo inteiro
// (conferido: Academia Sta. Gertrudes, porta 80,4/-134,7).
const enterables = buildEnterables(
  [...world.pois.filter((p: any) => p.name === "Alto da Sé"),
   { ...place, landmark: true }],
  collision, world.roads, heightAt);
const normalize = (n: string) => n.normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "").toLowerCase();
const stem48 = (n: string) => normalize(n)
  .replace(/\b(municipal|marco|ponto|igreja|capela|convento|mosteiro|de|da|do|das|dos)\b/g, " ")
  .replace(/\s+/g, " ").trim();
const candidate = [...enterables]
  .map((e: any) => ({ e, d: Math.hypot(e.place.x - place.x, e.place.z - place.z) }))
  .filter(({ e, d }: any) => d <= 120 && stem48(e.place.name) &&
    (stem48(e.place.name) === stem48(place.name) ||
     stem48(e.place.name).includes(stem48(place.name)) ||
     stem48(place.name).includes(stem48(e.place.name))))
  .sort((a: any, b: any) => a.d - b.d)[0]?.e;
const enterable = candidate &&
  (stem48(candidate.place.name) === stem48(place.name))
  ? candidate : null;
console.log(`enterable: ${enterable?.place.name} prédio=` +
  `${enterable?.building?.name} porta=(${enterable?.door.x.toFixed(1)},` +
  `${enterable?.door.z.toFixed(1)})`);

// --- surfaceSegments + safeSpawnPoint (réplica do main.ts) ---
const PEDESTRIAN_KINDS = new Set(
  ["footway", "path", "steps", "pedestrian", "cycleway"]);
const MAJOR_KINDS = new Set(["primary", "primary_link", "secondary",
  "secondary_link", "tertiary", "trunk", "trunk_link", "busway"]);
const segs: any[] = [];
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
    segs.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, ay: a.y, by: b.y,
      half: segHalf, walk, name: road.name,
      pedestrian: PEDESTRIAN_KINDS.has(road.kind), kind: road.kind,
      lift, pairSide, median, roadId: road.id });
  }
}
const AREA_KINDS = new Set(["park", "garden", "wood", "forest", "grass",
  "beach", "water", "pitch", "cemetery", "swimming_pool",
  "nature_reserve", "tree_row"]);
const surfaceAreas = world.areas
  .filter((a: any) => AREA_KINDS.has(a.kind))
  .map((area: any) => ({ area,
    minX: Math.min(...area.polygon.map((p: any) => p[0])),
    maxX: Math.max(...area.polygon.map((p: any) => p[0])),
    minZ: Math.min(...area.polygon.map((p: any) => p[1])),
    maxZ: Math.max(...area.polygon.map((p: any) => p[1])) }));
const segDist2 = (x: number, z: number, s: any) => {
  const dx = s.bx - s.ax, dz = s.bz - s.az;
  const l2 = dx * dx + dz * dz || 1;
  const tt = Math.max(0, Math.min(1,
    ((x - s.ax) * dx + (z - s.az) * dz) / l2));
  return (x - (s.ax + dx * tt)) ** 2 + (z - (s.az + dz * tt)) ** 2;
};

function safeSpawnPoint(x: number, z: number, doorMode48 = false) {
  const clearance = (px: number, pz: number) => {
    if (collision.buildingAt(px, pz)) return 0;
    for (const r of [1.2, 2.2, 3.2])
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        if (collision.buildingAt(px + Math.cos(a) * r,
            pz + Math.sin(a) * r)) return r - 0.6;
      }
    return 3.2;
  };
  const buildingsNear = (px: number, pz: number) => {
    let n = 0;
    for (const r of [10, 18, 28])
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + r;
        if (collision.buildingAt(px + Math.cos(a) * r,
            pz + Math.sin(a) * r)) n++;
      }
    return n;
  };
  const inWater47 = (cx: number, cz: number) =>
    surfaceAreas.some(({ area, minX, maxX, minZ, maxZ }: any) =>
      area.kind === "water" && cx >= minX && cx <= maxX &&
      cz >= minZ && cz <= maxZ && pointInPolygon(cx, cz, area.polygon));
  const viewBlocked47 = (cx: number, cz: number) => {
    const d = Math.hypot(x - cx, z - cz);
    if (d < 10 || d > 160) return false;
    const steps = Math.min(24, Math.floor(d / 4));
    for (let i = 2; i < steps; i++) {
      const tt = i / steps;
      if (collision.buildingAt(cx + (x - cx) * tt,
          cz + (z - cz) * tt)) return true;
    }
    return false;
  };
  const cameraCheck47 = (cx: number, cz: number) => {
    const d = Math.hypot(x - cx, z - cz) || 1;
    const bx = cx - ((x - cx) / d) * 16, bz = cz - ((z - cz) / d) * 16;
    let clearM = 16;
    for (let tt = 2; tt <= 16; tt += 1.4) {
      const px = cx - ((x - cx) / d) * tt;
      const pz = cz - ((z - cz) / d) * tt;
      if (collision.buildingAt(px, pz)) { clearM = tt; break; }
    }
    return { inBuilding: !!collision.buildingAt(bx, bz), clearM };
  };
  const inLotOrGreen46 = (cx: number, cz: number) =>
    surfaceAreas.some(({ area, minX, maxX, minZ, maxZ }: any) =>
      area.kind !== "beach" && area.kind !== "water" &&
      cx >= minX && cx <= maxX && cz >= minZ && cz <= maxZ &&
      pointInPolygon(cx, cz, area.polygon));
  const nearSegs = segs.filter((s) =>
    Math.hypot((s.ax + s.bx) / 2 - x, (s.az + s.bz) / 2 - z) < 420);
  const roadCenter46 = (cx: number, cz: number) => {
    let dist = Infinity, half = 0;
    for (const seg of nearSegs) {
      if (seg.pedestrian) continue;
      const d = Math.sqrt(segDist2(cx, cz, seg));
      if (d < dist) { dist = d; half = seg.half; }
    }
    return { dist, half };
  };
  let best: any = null;
  for (const seg of nearSegs) {
    const dx = seg.bx - seg.ax, dz = seg.bz - seg.az;
    const len2 = dx * dx + dz * dz;
    if (len2 < 9) continue;
    const tt0 = Math.max(0, Math.min(1,
      ((x - seg.ax) * dx + (z - seg.az) * dz) / len2));
    const len = Math.sqrt(len2), ux = dx / len, uz = dz / len;
    const nx = -uz, nz = ux;
    if (Math.hypot(x - (seg.ax + dx * tt0),
        z - (seg.az + dz * tt0)) > 300) continue;
    const offsets = seg.pedestrian ? [0]
      : [1, -1].flatMap((side) => [0.65, 1.05].map((extra) =>
          side * (seg.half + Math.min(extra,
            Math.max(0.55, seg.walk - 0.2)))));
    for (const along of [0, -9, 9, -18, 18, -30, 30, -45, 45, -60, 60]) {
      const tt = Math.max(0, Math.min(1, tt0 + along / len));
      const px = seg.ax + dx * tt, pz = seg.az + dz * tt;
      for (const off of offsets) {
        const cx = px + nx * off, cz = pz + nz * off;
        const clear = clearance(cx, cz);
        const verdict = landingVerdict38({
          lateralM: off, halfM: seg.half, walkM: seg.walk,
          pedestrian: seg.pedestrian, namedRoad: !!seg.name,
          clearanceM: clear, distToPlaceM: Math.hypot(cx - x, cz - z),
          buildingsNear: buildingsNear(cx, cz) });
        const center = roadCenter46(cx, cz);
        const cam47 = cameraCheck47(cx, cz);
        const verdict47 = landingVerdict47({
          paved: verdict.paved,
          inBuilding: !!collision.buildingAt(cx, cz),
          inLotOrGreen: inLotOrGreen46(cx, cz),
          inWater: inWater47(cx, cz), terrainY: heightAt(cx, cz),
          roadCenterDistM: center.dist, roadHalfM: center.half,
          clearanceM: clear, cameraInBuilding: cam47.inBuilding,
          cameraClearM: cam47.clearM, viewBlocked: viewBlocked47(cx, cz),
          distToPlaceM: Math.hypot(cx - x, cz - z),
          namedRoad: !!seg.name, walkM: seg.walk });
        const door48 = doorMode48 ? doorLanding48({
          doorDistM: Math.hypot(cx - x, cz - z),
          inBuilding: !!collision.buildingAt(cx, cz),
          inLotOrGreen: inLotOrGreen46(cx, cz),
          inWater: inWater47(cx, cz), clearanceM: clear,
          cameraInBuilding: cam47.inBuilding,
          cameraClearM: cam47.clearM, paved: verdict.paved }) : null;
        if (doorMode48 ? !door48!.accept : !verdict47.accept) continue;
        const totalScore = doorMode48
          ? door48!.score -
            Math.max(0, Math.hypot(cx - x, cz - z) - 3.8) * 60 +
            verdict.score * 0.1
          : verdict.score + verdict47.score;
        if (!best || totalScore > best.score) {
          best = { x: cx, z: cz, score: totalScore, road: seg.name,
            surface: verdict.surface,
            faceYaw: Math.atan2(-(x - cx), -(z - cz)) };
        }
      }
    }
  }
  if (best) return best;
  // snapToStreet(x, z, 900) do main
  let snap: any = null;
  for (const seg of segs) {
    if (seg.pedestrian) continue;
    const dx = seg.bx - seg.ax, dz = seg.bz - seg.az;
    const len2 = dx * dx + dz * dz;
    if (len2 < 16) continue;
    const tt = Math.max(0, Math.min(1,
      ((x - seg.ax) * dx + (z - seg.az) * dz) / len2));
    const px = seg.ax + dx * tt, pz = seg.az + dz * tt;
    const dist = Math.hypot(x - px, z - pz);
    if (dist > 900 || (snap && dist >= snap.dist)) continue;
    const len = Math.sqrt(len2), nx = -dz / len, nz = dx / len;
    const side = (x - px) * nx + (z - pz) * nz >= 0 ? 1 : -1;
    const off = Math.min(seg.half + 0.8,
      seg.half + Math.max(0.4, seg.walk - 0.4));
    snap = { x: px + nx * side * off, z: pz + nz * side * off,
      dist, faceYaw: 0, via: "snap46", road: seg.name };
  }
  return snap;
}

const tx = enterable ? enterable.door.x : place.x;
const tz = enterable ? enterable.door.z : place.z;
const target = safeSpawnPoint(tx, tz, !!enterable);
const PX = target.x, PZ = target.z;
console.log(`pouso: (${PX.toFixed(1)}, ${PZ.toFixed(1)}) via ` +
  `${target.via ?? "calçada-provada"} rua=${target.road} ` +
  `distPorta=${enterable
    ? Math.hypot(enterable.door.x - PX, enterable.door.z - PZ).toFixed(1)
    : "-"}m heightAt=${heightAt(PX, PZ).toFixed(2)}`);
// rumo histórico (último ajuste do flyTo)
const historicNodes19 = findHistoricNodes(
  [...world.landmarks.map((l: any) => ({ ...l, landmark: true })),
   ...world.pois], world.roads);
const historicKind = classifyHistoricPlace(place) ??
  historicNodes19.find((n: any) =>
    Math.hypot(n.x - place.x, n.z - place.z) < 60)?.kind ?? null;
let camYaw = enterable
  ? Math.atan2(-(enterable.door.x - PX), -(enterable.door.z - PZ))
  : target.faceYaw;
if (historicKind) {
  let roadDir: any = null, uphillDir: any = null, bestD = Infinity;
  for (const seg of segs) {
    if (seg.pedestrian) continue;
    const d = Math.sqrt(segDist2(PX, PZ, seg));
    if (d >= bestD) continue;
    bestD = d;
    const dx = seg.bx - seg.ax, dz = seg.bz - seg.az;
    const len = Math.hypot(dx, dz) || 1;
    roadDir = [dx / len, dz / len];
    const rise = heightAt(seg.bx, seg.bz) - heightAt(seg.ax, seg.az);
    uphillDir = rise >= 0 ? roadDir : [-roadDir[0], -roadDir[1]];
  }
  const yaw19 = historicSpawnYaw({ kind: historicKind,
    fromX: PX, fromZ: PZ, nodeX: place.x, nodeZ: place.z,
    roadDir, uphillDir });
  camYaw = Math.atan2(-Math.sin(yaw19), -Math.cos(yaw19));
}
console.log(`câmera: camYaw=${(camYaw * 180 / Math.PI).toFixed(1)}° ` +
  `pitch=0,32 dist=16 olhar xz=(${(-Math.sin(camYaw)).toFixed(2)},` +
  `${(-Math.cos(camYaw)).toFixed(2)}) historicKind=${historicKind}`);

// --- gramado visual real (buildAreas replicado, áreas perto) ---
const stackRank: Record<string, number> = {
  residential: 0, military: 0, industrial: 0, brownfield: 0,
  construction: 0, coastline: 1, cliff: 1, wood: 2, forest: 2,
  wetland: 2, mangrove: 2, scrub: 3, heath: 3, orchard: 3,
  nature_reserve: 3, grass: 4, meadow: 4, common: 4,
  recreation_ground: 4, village_green: 5, park: 5, cemetery: 6,
  beach: 7, garden: 8, tree_row: 9, pitch: 10, fitness_station: 10,
  swimming_pool: 11 };
const areaPalette = new Set(Object.keys(stackRank));
type Tri = { src: string; surf: string;
  p: [number, number, number][]; col?: number[] };
const areaTris: { kind: string; p: [number, number, number][] }[] = [];
for (const area of world.areas) {
  if (!areaPalette.has(area.kind) || area.polygon.length < 3) continue;
  const [acx, acz] = centroid2(area.polygon);
  if (Math.hypot(acx - PX, acz - PZ) > 300) continue;
  const lift = 0.26 + (stackRank[area.kind] ?? 3) * 0.004;
  const isWater = area.kind === "water" || area.kind === "swimming_pool";
  const cell = isWater ? 12 : 6;
  const xs = area.polygon.map((p: any) => p[0]);
  const zs = area.polygon.map((p: any) => p[1]);
  const minX = Math.floor(Math.min(...xs) / cell) * cell;
  const maxX = Math.max(...xs);
  const minZ = Math.floor(Math.min(...zs) / cell) * cell;
  const maxZ = Math.max(...zs);
  const yAt = isWater ? () => area.base + 0.02
    : (x: number, z: number) => heightAt(x, z) + lift;
  const clipToCell = (x0: number, z0: number) => {
    let poly = area.polygon;
    const clips: [(p: any) => boolean, (a: any, b: any) => any][] = [
      [(p) => p[0] >= x0, (a, b) => {
        const tt = (x0 - a[0]) / (b[0] - a[0] || 1);
        return [x0, a[1] + (b[1] - a[1]) * tt]; }],
      [(p) => p[0] <= x0 + cell, (a, b) => {
        const tt = (x0 + cell - a[0]) / (b[0] - a[0] || 1);
        return [x0 + cell, a[1] + (b[1] - a[1]) * tt]; }],
      [(p) => p[1] >= z0, (a, b) => {
        const tt = (z0 - a[1]) / (b[1] - a[1] || 1);
        return [a[0] + (b[0] - a[0]) * tt, z0]; }],
      [(p) => p[1] <= z0 + cell, (a, b) => {
        const tt = (z0 + cell - a[1]) / (b[1] - a[1] || 1);
        return [a[0] + (b[0] - a[0]) * tt, z0 + cell]; }],
    ];
    for (const [inside, intersect] of clips) {
      const next: any[] = [];
      for (let i = 0; i < poly.length; i++) {
        const cur = poly[i];
        const prev = poly[(i + poly.length - 1) % poly.length];
        const curIn = inside(cur), prevIn = inside(prev);
        if (curIn && !prevIn) next.push(intersect(prev, cur));
        if (curIn) next.push(cur);
        else if (prevIn) next.push(intersect(prev, cur));
      }
      poly = next;
      if (!poly.length) break;
    }
    return poly;
  };
  const addFan = (points: any[]) => {
    if (points.length < 3) return;
    let twice = 0;
    for (let i = 0; i < points.length; i++) {
      const p = points[i], q = points[(i + 1) % points.length];
      twice += p[0] * q[1] - q[0] * p[1];
    }
    const ordered = twice > 0 ? [...points].reverse() : points;
    const contour = ordered.map(([x, z]: any) => new THREE.Vector2(x, z));
    for (const tri of THREE.ShapeUtils.triangulateShape(contour, [])) {
      const p = tri.map((idx: number) => {
        const [x, z] = ordered[idx];
        return [x, yAt(x, z), z] as [number, number, number];
      });
      const cx = (p[0][0] + p[1][0] + p[2][0]) / 3;
      const cz = (p[0][2] + p[1][2] + p[2][2]) / 3;
      if (Math.hypot(cx - PX, cz - PZ) <= 95)
        areaTris.push({ kind: area.kind, p: p as any });
    }
  };
  const edges = area.polygon.map((p: any, i: number) =>
    [p, area.polygon[(i + 1) % area.polygon.length]]);
  for (let z0 = minZ; z0 < maxZ; z0 += cell) {
    const rowEdges = edges.filter(([a, b]: any) =>
      Math.min(a[1], b[1]) <= z0 + cell &&
      Math.max(a[1], b[1]) >= z0);
    for (let x0 = minX; x0 < maxX; x0 += cell) {
      const boundary = rowEdges.some(([a, b]: any) =>
        Math.min(a[0], b[0]) <= x0 + cell &&
        Math.max(a[0], b[0]) >= x0);
      if (boundary) addFan(clipToCell(x0, z0));
      else if (pointInPolygon(x0 + cell / 2, z0 + cell / 2, area.polygon))
        addFan([[x0, z0], [x0 + cell, z0],
          [x0 + cell, z0 + cell], [x0, z0 + cell]]);
    }
  }
}
const areaYAt = (x: number, z: number) => {
  let best = -Infinity;
  for (const tr of areaTris) {
    const [a, b, c] = tr.p;
    if (x < Math.min(a[0], b[0], c[0]) - 0.01 ||
        x > Math.max(a[0], b[0], c[0]) + 0.01 ||
        z < Math.min(a[2], b[2], c[2]) - 0.01 ||
        z > Math.max(a[2], b[2], c[2]) + 0.01) continue;
    const d = (b[2] - c[2]) * (a[0] - c[0]) +
      (c[0] - b[0]) * (a[2] - c[2]);
    if (Math.abs(d) < 1e-9) continue;
    const u = ((b[2] - c[2]) * (x - c[0]) +
      (c[0] - b[0]) * (z - c[2])) / d;
    const v = ((c[2] - a[2]) * (x - c[0]) +
      (a[0] - c[0]) * (z - c[2])) / d;
    const w = 1 - u - v;
    if (u < -0.001 || v < -0.001 || w < -0.001) continue;
    best = Math.max(best, a[1] * w + b[1] * u + c[1] * v);
  }
  return best;
};
const groundMesh = (x: number, z: number) =>
  Math.max(visualTerrain(x, z), areaYAt(x, z));

// --- coleta de tris por origem ---
const collect = (group: any, src: string, out: Tri[],
  radius = 95) => {
  group.updateMatrixWorld(true);
  group.traverse((o: any) => {
    if (!o.isMesh) return;
    if (o.isInstancedMesh) {
      const im = o.instanceMatrix.array;
      for (let inst = 0; inst < o.count; inst++) {
        const cx = im[inst * 16 + 12], cy = im[inst * 16 + 13];
        const cz = im[inst * 16 + 14];
        if (Math.hypot(cx - PX, cz - PZ) > radius) continue;
        out.push({ src, surf: `inst:${o.name}`,
          p: [[cx, cy, cz], [cx, cy, cz], [cx, cy, cz]] });
      }
      return;
    }
    const pos = o.geometry.attributes.position;
    if (!pos) return;
    const colAttr = o.geometry.attributes.color;
    const idx = o.geometry.index?.array;
    const e = o.matrixWorld.elements;
    const v = (i: number): [number, number, number] => {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      return [e[0] * x + e[4] * y + e[8] * z + e[12],
        e[1] * x + e[5] * y + e[9] * z + e[13],
        e[2] * x + e[6] * y + e[10] * z + e[14]];
    };
    const n = idx ? idx.length : pos.count;
    for (let i = 0; i < n; i += 3) {
      const p = [v(idx ? idx[i] : i), v(idx ? idx[i + 1] : i + 1),
        v(idx ? idx[i + 2] : i + 2)] as [number, number, number][];
      const cx = (p[0][0] + p[1][0] + p[2][0]) / 3;
      const cz = (p[0][2] + p[1][2] + p[2][2]) / 3;
      if (Math.hypot(cx - PX, cz - PZ) > radius) continue;
      const ci = idx ? idx[i] : i;
      out.push({ src, surf: o.name || "(sem nome)", p,
        col: colAttr ? [colAttr.getX(ci), colAttr.getY(ci),
          colAttr.getZ(ci)] : undefined });
    }
  });
};

const bootFocus = world.landmarks.find(
  (p: any) => p.name === "Quatro Cantos") ?? world.landmarks[0];
const roadMinDist = (road: any) => Math.min(...road.points.map(
  (pt: any) => Math.hypot(pt[0] - bootFocus.x, pt[2] - bootFocus.z)));
const roadsByDistance = [...world.roads]
  .sort((a: any, b: any) => roadMinDist(a) - roadMinDist(b));
const sliceNear = (slice: any[]) => slice.some((r: any) =>
  r.points.some((pt: any) => Math.hypot(pt[0] - PX, pt[2] - PZ) < 115));

// Ruas nas fatias do jogo (48 toque / 96 desktop): borda de topo
// exposta vs chão visual (a prova do 56, agora no mundo fundido).
let streetExposedTop = 0;
let streetTris96: Tri[] = [];
for (const batch of [48, 96]) {
  const tris: Tri[] = [];
  for (let i = 0; i < roadsByDistance.length; i += batch) {
    const slice = roadsByDistance.slice(i, i + batch);
    if (!sliceNear(slice)) continue;
    collect(buildStreets(slice, heightAt, world.buildings,
      { contextRoads: world.roads }), `streets-${batch}`, tris);
  }
  if (batch === 96) streetTris96 = tris;
  const ribbon = tris.filter((tr) =>
    ["cobble", "asphalt", "path", "walk", "curb", "apron"]
      .includes(tr.surf));
  const key = (p: number[]) => p.map((c) => c.toFixed(2)).join(",");
  const edgeCount = new Map<string, number>();
  const edgeEnds = new Map<string, any>();
  for (const tr of ribbon)
    for (let e2 = 0; e2 < 3; e2++) {
      const a = tr.p[e2], b = tr.p[(e2 + 1) % 3];
      const ka = key(a), kb = key(b);
      const k = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
      edgeCount.set(k, (edgeCount.get(k) ?? 0) + 1);
      if (!edgeEnds.has(k)) edgeEnds.set(k, [a, b, tr.surf]);
    }
  const cell = 4, edgeGrid = new Map<string, number[]>();
  const allEdges: any[] = [];
  ribbon.forEach((tr, i) => {
    for (let e2 = 0; e2 < 3; e2++) {
      const a = tr.p[e2], b = tr.p[(e2 + 1) % 3];
      const idx = allEdges.length;
      allEdges.push({ a, b, tri: i });
      const mx = (a[0] + b[0]) / 2, mz = (a[2] + b[2]) / 2;
      const k = `${Math.floor(mx / cell)},${Math.floor(mz / cell)}`;
      (edgeGrid.get(k) ?? edgeGrid.set(k, []).get(k)!).push(idx);
    }
  });
  const covered = (x: number, y: number, z: number) => {
    const hit = new Set<number>();
    for (let gx = Math.floor(x / cell) - 1;
         gx <= Math.floor(x / cell) + 1; gx++)
      for (let gz = Math.floor(z / cell) - 1;
           gz <= Math.floor(z / cell) + 1; gz++)
        for (const idx of edgeGrid.get(`${gx},${gz}`) ?? []) {
          const { a, b, tri } = allEdges[idx];
          const vx = b[0] - a[0], vz = b[2] - a[2];
          const len2 = vx * vx + vz * vz;
          if (len2 < 1e-6) continue;
          const tt = ((x - a[0]) * vx + (z - a[2]) * vz) / len2;
          if (tt < -0.02 || tt > 1.02) continue;
          if (Math.hypot(x - (a[0] + vx * tt),
              z - (a[2] + vz * tt)) > 0.05) continue;
          if (Math.abs(a[1] + (b[1] - a[1]) * tt - y) > 0.4) continue;
          hit.add(tri);
          if (hit.size >= 2) return true;
        }
    return false;
  };
  const exposed: any[] = [];
  for (const [k, n] of edgeCount) {
    if (n !== 1) continue;
    const [a, b, surf] = edgeEnds.get(k);
    if (surf === "apron") continue; // topo da fita, não o pé da saia
    const mx = (a[0] + b[0]) / 2, mz = (a[2] + b[2]) / 2;
    if (Math.hypot(mx - PX, mz - PZ) > 70) continue;
    const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
    if (len < 0.3) continue;
    let gap = -Infinity;
    for (const tt of [0, 0.25, 0.5, 0.75, 1]) {
      const x = a[0] + (b[0] - a[0]) * tt;
      const y = a[1] + (b[1] - a[1]) * tt;
      const z = a[2] + (b[2] - a[2]) * tt;
      gap = Math.max(gap, y - groundMesh(x, z));
    }
    if (gap > 0.5 && !covered(mx, (a[1] + b[1]) / 2, mz))
      exposed.push({ surf, a, b, len, gap });
  }
  streetExposedTop += exposed.length;
  console.log(`ruas fatia=${batch}: tris<=95m=${tris.length} ` +
    `borda de topo exposta vão>0,5 vs chão visual: ` +
    `${exposed.length} (${exposed.reduce((s, e2) => s + e2.len, 0)
      .toFixed(1)}m)`);
  for (const e2 of exposed.slice(0, 8))
    console.log(`  ${e2.surf} (${e2.a[0].toFixed(1)},${e2.a[2].toFixed(1)})` +
      `->(${e2.b[0].toFixed(1)},${e2.b[2].toFixed(1)}) vão=${e2.gap.toFixed(2)}`);
}

// Mobiliário de rua (bancos): nenhum perto do pouso.
{
  const tris: Tri[] = [];
  for (let i = 0; i < roadsByDistance.length; i += 90) {
    const slice = roadsByDistance.slice(i, i + 90);
    if (!sliceNear(slice)) continue;
    collect(buildStreetFurniture(slice, heightAt, world.buildings,
      { contextRoads: world.roads }), "furniture", tris);
  }
  const benches = tris.filter((tr) => tr.surf === "inst:benches");
  console.log(`mobiliário de rua: bancos<=95m=${benches.length} ` +
    `instâncias=${tris.length}`);
}

// Histórico 19 + overlay 46 perto do pouso.
{
  const hist = buildHistoric19(world, heightAt);
  const pieces = (hist.userData.refino19?.pieces ?? [])
    .filter((p: any) => Math.hypot(p.x - PX, p.z - PZ) < 60);
  console.log(`historic19 peças<=60m: ` +
    pieces.map((p: any) =>
      `${p.kind}@(${p.x.toFixed(0)},${p.z.toFixed(0)})`).join(" "));
  const tris: Tri[] = [];
  collect(buildLandmarks46(world, heightAt), "refino46", tris);
  console.log(`refino46 tris<=95m=${tris.length} ` +
    `(igreja overlay no ponto 57,4/-112,1)`);
}

// Marcos de parque (landmarks.ts): praça/caminhos/bancos.
const planner = createLandmarkPlanner(
  world, heightAt, [bootFocus.x, bootFocus.z]);
const jobs = planner.plan();
const lmTris: Tri[] = [];
const lmColliders: any[] = [];
let lmTotalTris = 0;
for (const job of jobs) {
  const g = job.build();
  lmTotalTris += g.userData.landmarkStats?.estimatedTriangles ?? 0;
  collect(g, "landmarks", lmTris);
  lmColliders.push(...(g.userData.physicsColliders ?? []));
}
console.log(`landmarks: jobs=${jobs.length} ` +
  `built=${JSON.stringify(planner.stats.built)} ` +
  `skipped=${JSON.stringify(planner.stats.skipped)} ` +
  `trisTotal=${lmTotalTris}`);
const mid = lmTris.filter((tr) => tr.surf === "landmarks-mid");
const benchCols = lmColliders.filter((c) => c.kind === "banco" &&
  Math.hypot(c.x - PX, c.z - PZ) < 60);
console.log(`praça/caminhos (landmarks-mid) tris<=95m=${mid.length} ` +
  `bancos<=60m=${benchCols.length}: ` +
  benchCols.map((c) => `(${c.x.toFixed(1)},${c.z.toFixed(1)})`).join(" "));

// Vão da praça/caminhos contra o gramado visual.
let plazaGapMax = -Infinity, plazaGapPt: any = null;
let plazaArea = 0, plazaAreaGap05 = 0;
const triRows: any[] = [];
for (const tr of mid) {
  const [a, b, c] = tr.p;
  const area2 = Math.abs((b[0] - a[0]) * (c[2] - a[2]) -
    (c[0] - a[0]) * (b[2] - a[2])) / 2;
  // só triângulos quase horizontais (topo); saia/arrimo é vertical
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const ny = Math.abs(uz * vx - ux * vz);
  const nLen = Math.hypot(uy * vz - uz * vy, ny, ux * vy - uy * vx);
  if (nLen < 1e-9 || ny / nLen < 0.55) continue;
  plazaArea += area2;
  let mg = -Infinity, wp: any = null;
  const N = 20;
  for (let i = 0; i <= N; i++)
    for (let j = 0; j <= N - i; j++) {
      const u = i / N, v = j / N, w = 1 - u - v;
      const x = a[0] * w + b[0] * u + c[0] * v;
      const y = a[1] * w + b[1] * u + c[1] * v;
      const z = a[2] * w + b[2] * u + c[2] * v;
      const gap = y - groundMesh(x, z);
      if (gap > mg) { mg = gap; wp = [x, y, z]; }
    }
  if (mg > 0.5) plazaAreaGap05 += area2;
  if (mg > plazaGapMax) { plazaGapMax = mg; plazaGapPt = wp; }
  triRows.push({ area2, mg, wp,
    cx: (a[0] + b[0] + c[0]) / 3, cz: (a[2] + b[2] + c[2]) / 3 });
}
triRows.sort((p, q) => q.mg - p.mg);
console.log(`praça/caminhos topo: área=${plazaArea.toFixed(0)}m² ` +
  `vãoMáxVsGramado=${plazaGapMax.toFixed(2)}m em ` +
  `(${plazaGapPt?.[0].toFixed(1)},y${plazaGapPt?.[1].toFixed(2)},` +
  `${plazaGapPt?.[2].toFixed(1)}) áreaTrisVão>0,5=` +
  `${plazaAreaGap05.toFixed(0)}m²`);
for (const r of triRows.slice(0, 8))
  console.log(`  tri(${r.cx.toFixed(1)},${r.cz.toFixed(1)}) ` +
    `área=${r.area2.toFixed(1)} vão=${r.mg.toFixed(2)}`);
// declive do disco da praça (vértice comum do leque + anel)
const vcount = new Map<string, number>();
for (const tr of mid)
  for (const p of tr.p) {
    const k = p.map((c) => c.toFixed(1)).join(",");
    vcount.set(k, (vcount.get(k) ?? 0) + 1);
  }
const fanCenter = [...vcount.entries()].sort((a, b) => b[1] - a[1])[0];
console.log(`vértice comum do leque: ${fanCenter?.[0]} ` +
  `(${fanCenter?.[1]} tris)`);
// pé dos bancos de parque vs gramado: fundo real do pé lido da
// geometria detail (menor y dos tris junto ao pé)
let benchLegGapMax = -Infinity;
const detailTris = lmTris.filter((tr) => tr.surf === "landmarks-detail");
for (const c of benchCols) {
  const facing: [number, number] = [Math.sin(c.yaw), Math.cos(c.yaw)];
  const tangent: [number, number] = [-facing[1], facing[0]];
  for (const side of [-0.78, 0.78]) {
    const lx = c.x + tangent[0] * side;
    const lz = c.z + tangent[1] * side;
    let legBottom = Infinity;
    for (const tr of detailTris) {
      const cx = (tr.p[0][0] + tr.p[1][0] + tr.p[2][0]) / 3;
      const cz = (tr.p[0][2] + tr.p[1][2] + tr.p[2][2]) / 3;
      if (Math.hypot(cx - lx, cz - lz) > 0.4) continue;
      legBottom = Math.min(legBottom, ...tr.p.map((p) => p[1]));
    }
    if (legBottom < Infinity)
      benchLegGapMax = Math.max(benchLegGapMax,
        legBottom - groundMesh(lx, lz));
  }
}
// Borda exposta da praça/caminhos (topo+saia): aresta de
// fronteira sem cobertura e com vão >0,5 sobre o gramado é a
// ponta suspensa de verdade; interior acima do gramado com
// saia fechando o perímetro é terraço contido (arrimo), não
// flutuação — mesma prova de borda do Refino 56.
let plazaEdgeGapMax = -Infinity, plazaEdgeExposed = 0;
{
  const key = (p: number[]) => p.map((c) => c.toFixed(2)).join(",");
  const edgeCount = new Map<string, number>();
  const edgeEnds = new Map<string, any>();
  for (const tr of mid)
    for (let e2 = 0; e2 < 3; e2++) {
      const a = tr.p[e2], b = tr.p[(e2 + 1) % 3];
      const ka = key(a), kb = key(b);
      const k = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
      edgeCount.set(k, (edgeCount.get(k) ?? 0) + 1);
      if (!edgeEnds.has(k)) edgeEnds.set(k, [a, b]);
    }
  const cell = 4, edgeGrid = new Map<string, number[]>();
  const allEdges: any[] = [];
  mid.forEach((tr, i) => {
    for (let e2 = 0; e2 < 3; e2++) {
      const a = tr.p[e2], b = tr.p[(e2 + 1) % 3];
      const idx = allEdges.length;
      allEdges.push({ a, b, tri: i });
      const mx = (a[0] + b[0]) / 2, mz = (a[2] + b[2]) / 2;
      const k = `${Math.floor(mx / cell)},${Math.floor(mz / cell)}`;
      (edgeGrid.get(k) ?? edgeGrid.set(k, []).get(k)!).push(idx);
    }
  });
  const covered = (x: number, y: number, z: number) => {
    const hit = new Set<number>();
    for (let gx = Math.floor(x / cell) - 1;
         gx <= Math.floor(x / cell) + 1; gx++)
      for (let gz = Math.floor(z / cell) - 1;
           gz <= Math.floor(z / cell) + 1; gz++)
        for (const idx of edgeGrid.get(`${gx},${gz}`) ?? []) {
          const { a, b, tri } = allEdges[idx];
          const vx = b[0] - a[0], vz = b[2] - a[2];
          const len2 = vx * vx + vz * vz;
          if (len2 < 1e-6) continue;
          const tt = ((x - a[0]) * vx + (z - a[2]) * vz) / len2;
          if (tt < -0.02 || tt > 1.02) continue;
          if (Math.hypot(x - (a[0] + vx * tt),
              z - (a[2] + vz * tt)) > 0.05) continue;
          if (Math.abs(a[1] + (b[1] - a[1]) * tt - y) > 0.4) continue;
          hit.add(tri);
          if (hit.size >= 2) return true;
        }
    return false;
  };
  for (const [k, n] of edgeCount) {
    if (n !== 1) continue;
    const [a, b] = edgeEnds.get(k);
    const mx = (a[0] + b[0]) / 2, mz = (a[2] + b[2]) / 2;
    if (Math.hypot(mx - PX, mz - PZ) > 70) continue;
    const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
    if (len < 0.3) continue;
    let gap = -Infinity;
    for (const tt of [0, 0.25, 0.5, 0.75, 1]) {
      const x = a[0] + (b[0] - a[0]) * tt;
      const y = a[1] + (b[1] - a[1]) * tt;
      const z = a[2] + (b[2] - a[2]) * tt;
      gap = Math.max(gap, y - groundMesh(x, z));
    }
    if (gap > 0.5 && !covered(mx, (a[1] + b[1]) / 2, mz)) {
      plazaEdgeExposed++;
      plazaEdgeGapMax = Math.max(plazaEdgeGapMax, gap);
      console.log(`  borda exposta (${a[0].toFixed(1)},${a[2].toFixed(1)})` +
        `->(${b[0].toFixed(1)},${b[2].toFixed(1)}) vão=${gap.toFixed(2)}`);
    }
  }
  console.log(`praça/caminhos borda exposta vão>0,5: ` +
    `${plazaEdgeExposed} (vão máx ${plazaEdgeGapMax.toFixed(2)})`);
}
console.log(`pé dos bancos (landmarks) vãoMáxVsGramado=` +
  `${benchLegGapMax.toFixed(2)}m`);

// gradil do parque: fundo da mureta (ground-0,58 nos extremos, 58)
// vs gramado no meio do trecho
{
  const grades = lmColliders.filter((c) => c.kind === "grade" &&
    Math.hypot((c.x + c.bx) / 2 - PX, (c.z + c.bz) / 2 - PZ) < 70);
  let worst = -Infinity, worstAt: any = null;
  for (const c of grades) {
    for (const tt of [0.25, 0.5, 0.75]) {
      const x = c.x + (c.bx - c.x) * tt;
      const z = c.z + (c.bz - c.z) * tt;
      const bottom = (heightAt(c.x, c.z) + 0.3 - 0.58) * (1 - tt) +
        (heightAt(c.bx, c.bz) + 0.3 - 0.58) * tt;
      const gap = bottom - groundMesh(x, z);
      if (gap > worst) { worst = gap; worstAt = [x, z]; }
    }
  }
  console.log(`gradil trechos<=70m=${grades.length} ` +
    `fundo vãoMáxVsGramado=${worst.toFixed(2)}m em ` +
    `(${worstAt?.[0].toFixed(1)},${worstAt?.[1].toFixed(1)})`);
}


// ================= Refino 58 frente A =================
// A prova do 57 (borda exposta 0) nao mede o que a tela le:
// saia vertical escura (parede em sombra propria) + sombra
// projetada no gramado leem como vao sob laje suspensa, e a
// ponta do caminho nao tem fechamento de topo (end cap).
// Aqui: camera exata do pouso (foco+dir*16, pitch 0,32,
// FOV 55), sol manual 10h de 31/12, cor por vertice p/
// identificar a peca (paved/path/pavedEdge/wallLow/cobble).
const dl58 = daylightState(10, new Date(2026, 11, 31, 10, 0, 0));
const sun58 = dl58.lightDirection;
console.log(`\n--- Refino 58: sol 10h elev=${dl58.sunElevationDeg.toFixed(1)} ` +
  `dir=(${sun58.x.toFixed(2)},${sun58.y.toFixed(2)},${sun58.z.toFixed(2)}) ` +
  `(x=leste,z=sul)`);
const playerY58 = heightAt(PX, PZ) + 0.34;
const focus58 = new THREE.Vector3(PX, playerY58 + 1.75, PZ);
const dir58 = new THREE.Vector3(
  Math.sin(camYaw) * Math.cos(0.32), Math.sin(0.32),
  Math.cos(camYaw) * Math.cos(0.32));
const cam58 = focus58.clone().addScaledVector(dir58, 16);
console.log(`camera58 pos=(${cam58.x.toFixed(1)},${cam58.y.toFixed(1)},` +
  `${cam58.z.toFixed(1)}) foco=(${PX.toFixed(1)},${focus58.y.toFixed(1)},` +
  `${PZ.toFixed(1)}) (dist 16 assumida; safeCameraDist nao replicado)`);
const PAL58: Record<string, number> = {
  paved: 0xc9bda6, path: 0xd8cbae, pavedEdge: 0xa99a80,
  wallLow: 0xb0a48f, trim: 0xe7dfcf, stone: 0xcbb99a,
  concrete: 0xb7ae9e, wood: 0x7a5a44, metal: 0x3d4744,
  field: 0x5d7d4e, grassBank: 0x5c8550 };
const palVec58 = Object.entries(PAL58).map(([name, hex]) => {
  const c = new THREE.Color(hex);
  return { name, v: [c.r, c.g, c.b] };
});
const colorName58 = (col?: number[]) => {
  if (!col) return "(sem cor)";
  let best = "?", bd = 1e9;
  for (const e of palVec58) {
    const d = (e.v[0]-col[0])**2 + (e.v[1]-col[1])**2 +
      (e.v[2]-col[2])**2;
    if (d < bd) { bd = d; best = e.name; }
  }
  return bd < 0.01 ? best : `?${col.map((c)=>c.toFixed(2)).join("/")}`;
};
const triNormal58 = (tr: Tri) => {
  const [a, b, c] = tr.p;
  const ux=b[0]-a[0], uy=b[1]-a[1], uz=b[2]-a[2];
  const vx=c[0]-a[0], vy=c[1]-a[1], vz=c[2]-a[2];
  const n = new THREE.Vector3(uy*vz-uz*vy, uz*vx-ux*vz, ux*vy-uy*vx);
  const len = n.length() || 1;
  return { n: n.divideScalar(len), area: len / 2 };
};
// projecao: fracao de tela do tri (NDC shoelace/4), centroide NDC
const project58 = (tr: Tri, aspect: number) => {
  const cam = new THREE.PerspectiveCamera(55, aspect, 0.5, 8000);
  cam.position.copy(cam58);
  cam.lookAt(focus58);
  cam.updateMatrixWorld(true);
  const view = tr.p.map(([x,y,z]) =>
    new THREE.Vector3(x,y,z).applyMatrix4(cam.matrixWorldInverse));
  if (view.some((q) => q.z > -0.6))
    return { cx: 99, cy: 99, cz: 99, frac: 0, inFrame: false };
  const pts = tr.p.map(([x,y,z]) =>
    new THREE.Vector3(x,y,z).project(cam));
  const cx = (pts[0].x+pts[1].x+pts[2].x)/3;
  const cy = (pts[0].y+pts[1].y+pts[2].y)/3;
  const cz = (pts[0].z+pts[1].z+pts[2].z)/3;
  // area de tela com recorte ao quadro NDC [-1,1]^2
  let poly = pts.map((q) => [q.x, q.y]);
  const clip58 = (inside: (q: number[]) => boolean,
    inter: (a: number[], b: number[]) => number[]) => {
    const out: number[][] = [];
    for (let i = 0; i < poly.length; i++) {
      const cur = poly[i], prev = poly[(i + poly.length - 1) % poly.length];
      if (inside(cur)) {
        if (!inside(prev)) out.push(inter(prev, cur));
        out.push(cur);
      } else if (inside(prev)) out.push(inter(prev, cur));
    }
    poly = out;
  };
  const lerpAt = (a: number[], b: number[], axis: number, v: number) => {
    const t = (v - a[axis]) / ((b[axis] - a[axis]) || 1e-9);
    return [a[0] + (b[0]-a[0])*t, a[1] + (b[1]-a[1])*t];
  };
  clip58((q)=>q[0]>=-1,(a,b)=>lerpAt(a,b,0,-1));
  clip58((q)=>q[0]<=1,(a,b)=>lerpAt(a,b,0,1));
  clip58((q)=>q[1]>=-1,(a,b)=>lerpAt(a,b,1,-1));
  clip58((q)=>q[1]<=1,(a,b)=>lerpAt(a,b,1,1));
  let shoe = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i+1)%poly.length];
    shoe += a[0]*b[1] - b[0]*a[1];
  }
  const frac = Math.abs(shoe) / 2 / 4;
  return { cx, cy, cz, frac,
    inFrame: cz < 1 && frac > 0 };
};
const gapTop58 = (tr: Tri) => {
  let mg = -Infinity, wp: any = null;
  const [a,b,c] = tr.p; const N = 12;
  for (let i=0;i<=N;i++) for (let j=0;j<=N-i;j++) {
    const u=i/N, v=j/N, w=1-u-v;
    const x=a[0]*w+b[0]*u+c[0]*v, y=a[1]*w+b[1]*u+c[1]*v,
      z=a[2]*w+b[2]*u+c[2]*v;
    const g = y - groundMesh(x,z);
    if (g > mg) { mg = g; wp = [x,y,z]; }
  }
  return { mg, wp };
};
// --- landmarks-mid no quadro, por cor/orientacao ---
type Row58 = { tr: Tri; color: string; ny: number; area: number;
  sunDot: number; gap: number; wp: any;
  port: ReturnType<typeof project58>;
  land: ReturnType<typeof project58>;
  cx: number; cy: number; cz: number };
const rows58: Row58[] = [];
for (const tr of mid) {
  const { n, area } = triNormal58(tr);
  const cx=(tr.p[0][0]+tr.p[1][0]+tr.p[2][0])/3;
  const cy=(tr.p[0][1]+tr.p[1][1]+tr.p[2][1])/3;
  const cz=(tr.p[0][2]+tr.p[1][2]+tr.p[2][2])/3;
  // DoubleSide: normal de iluminacao vira p/ camera
  const toCam = cam58.clone().sub(new THREE.Vector3(cx,cy,cz));
  const nf = n.dot(toCam) < 0 ? n.clone().negate() : n;
  const { mg, wp } = gapTop58(tr);
  rows58.push({ tr, color: colorName58(tr.col), ny: Math.abs(n.y),
    area, sunDot: Math.max(0, nf.dot(sun58)), gap: mg, wp,
    port: project58(tr, 9/16), land: project58(tr, 16/9),
    cx, cy, cz });
}
const inF58 = rows58.filter((r) => r.port.inFrame || r.land.inFrame);
console.log(`landmarks-mid no quadro: ${inF58.length}/${rows58.length} tris`);
for (const color of ["paved","path","pavedEdge","wallLow"]) {
  const rs = inF58.filter((r) => r.color === color);
  if (!rs.length) continue;
  const vert = rs.filter((r) => r.ny < 0.35);
  const top = rs.filter((r) => r.ny >= 0.55);
  const scr = (list: Row58[], k: "port"|"land") =>
    list.reduce((s,r)=>s+r[k].frac,0)*100;
  console.log(`  ${color}: tris=${rs.length} area=${rs.reduce((s,r)=>s+r.area,0).toFixed(1)}m2 ` +
    `tela retrato=${scr(rs,"port").toFixed(2)}% paisagem=${scr(rs,"land").toFixed(2)}% | ` +
    `verticais=${vert.length} (${vert.reduce((s,r)=>s+r.area,0).toFixed(1)}m2, ` +
    `tela ${scr(vert,"port").toFixed(2)}%/${scr(vert,"land").toFixed(2)}%, ` +
    `sunDot med=${vert.length?(vert.reduce((s,r)=>s+r.sunDot,0)/vert.length).toFixed(2):"-"}) | ` +
    `topo vao>0,5: ${top.filter((r)=>r.gap>0.5).length} tris ` +
    `${top.filter((r)=>r.gap>0.5).reduce((s,r)=>s+r.area,0).toFixed(1)}m2 ` +
    `vaoMax=${top.length?Math.max(...top.map((r)=>r.gap)).toFixed(2):"-"}`);
}
// saia vertical visivel detalhada (a "borda inferior escura")
const skirt58 = inF58.filter((r) => r.color === "wallLow" && r.ny < 0.35)
  .sort((a,b)=>b.port.frac-a.port.frac);
console.log(`saia wallLow vertical no quadro: ${skirt58.length} tris, ` +
  `area=${skirt58.reduce((s,r)=>s+r.area,0).toFixed(1)}m2, ` +
  `tela retrato=${(skirt58.reduce((s,r)=>s+r.port.frac,0)*100).toFixed(2)}% ` +
  `paisagem=${(skirt58.reduce((s,r)=>s+r.land.frac,0)*100).toFixed(2)}%`);
for (const r of skirt58.slice(0, 14)) {
  const topY = Math.max(...r.tr.p.map((p)=>p[1]));
  const botY = Math.min(...r.tr.p.map((p)=>p[1]));
  console.log(`  saia c=(${r.cx.toFixed(1)},${r.cz.toFixed(1)}) y[${botY.toFixed(2)},${topY.toFixed(2)}] ` +
    `h=${(topY-botY).toFixed(2)} topoVsGramado=${(topY-groundMesh(r.cx,r.cz)).toFixed(2)} ` +
    `sunDot=${r.sunDot.toFixed(2)} ndc=(${r.port.cx.toFixed(2)},${r.port.cy.toFixed(2)}) ` +
    `tela=${(r.port.frac*100).toFixed(3)}%`);
}
// topo alto no quadro (caminho leste etc.)
const highTop58 = inF58.filter((r) => r.ny >= 0.55 && r.gap > 0.4)
  .sort((a,b)=>b.gap-a.gap);
console.log(`topo no quadro vao>0,4: ${highTop58.length} tris ` +
  `${highTop58.reduce((s,r)=>s+r.area,0).toFixed(1)}m2`);
for (const r of highTop58.slice(0, 12))
  console.log(`  topo ${r.color} c=(${r.cx.toFixed(1)},${r.cz.toFixed(1)}) ` +
    `vao=${r.gap.toFixed(2)} em (${r.wp[0].toFixed(1)},${r.wp[2].toFixed(1)}) ` +
    `ndc=(${r.port.cx.toFixed(2)},${r.port.cy.toFixed(2)}) tela=${(r.port.frac*100).toFixed(3)}%`);
// pontas: arestas de fronteira do mid (sem vizinho) no quadro
{
  const key = (p: number[]) => p.map((c)=>c.toFixed(2)).join(",");
  const ec = new Map<string, number>();
  const ee = new Map<string, any>();
  for (const tr of mid) for (let e=0;e<3;e++) {
    const a=tr.p[e], b=tr.p[(e+1)%3];
    const ka=key(a), kb=key(b);
    const k = ka<kb?`${ka}|${kb}`:`${kb}|${ka}`;
    ec.set(k,(ec.get(k)??0)+1);
    if (!ee.has(k)) ee.set(k,[a,b,colorName58(tr.col)]);
  }
  const tips: any[] = [];
  for (const [k,n] of ec) {
    if (n!==1) continue;
    const [a,b,color] = ee.get(k);
    const mx=(a[0]+b[0])/2, mz=(a[2]+b[2])/2;
    if (Math.hypot(mx-PX,mz-PZ)>70) continue;
    const len=Math.hypot(b[0]-a[0],b[2]-a[2]);
    if (len<0.3) continue;
    let gap=-Infinity;
    for (const tt of [0,0.5,1]) {
      const x=a[0]+(b[0]-a[0])*tt, y=a[1]+(b[1]-a[1])*tt,
        z=a[2]+(b[2]-a[2])*tt;
      gap=Math.max(gap,y-groundMesh(x,z));
    }
    const fake: Tri = { src:"edge", surf:"edge",
      p:[a,b,[(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2]] };
    const pr = project58(fake, 9/16);
    tips.push({a,b,color,len,gap,mx,mz,ndc:[pr.cx,pr.cy],
      inFrame:pr.inFrame});
  }
  tips.sort((x,y)=>y.gap-x.gap);
  (globalThis as any).__tip58 = tips.length ? tips[0].gap : 0;
  console.log(`arestas de fronteira mid <=70m: ${tips.length}; ` +
    `no quadro: ${tips.filter((t)=>t.inFrame).length}; ` +
    `vao>0,25 no quadro: ${tips.filter((t)=>t.inFrame&&t.gap>0.25).length}`);
  for (const t of tips.slice(0,16))
    console.log(`  fronteira-geral ${t.color} (${t.a[0].toFixed(1)},${t.a[2].toFixed(1)})->` +
      `(${t.b[0].toFixed(1)},${t.b[2].toFixed(1)}) len=${t.len.toFixed(1)} ` +
      `vao=${t.gap.toFixed(2)} ndcP=(${t.ndc[0].toFixed(2)},${t.ndc[1].toFixed(2)})`);
  for (const t of tips.filter((t)=>t.inFrame).slice(0,16))
    console.log(`  fronteira ${t.color} (${t.a[0].toFixed(1)},${t.a[2].toFixed(1)})->` +
      `(${t.b[0].toFixed(1)},${t.b[2].toFixed(1)}) len=${t.len.toFixed(1)} ` +
      `vao=${t.gap.toFixed(2)} ndc=(${t.ndc[0].toFixed(2)},${t.ndc[1].toFixed(2)})`);
}
// ruas cobble/walk no quadro: e a "plataforma de paralelepipedos"?
{
  const rs = streetTris96.filter((tr) =>
    ["cobble","walk","curb","path","apron"].includes(tr.surf));
  let tot=0, scrP=0, high=0, highScr=0; const worst: any[]=[];
  for (const tr of rs) {
    const ccx=(tr.p[0][0]+tr.p[1][0]+tr.p[2][0])/3;
    const ccz=(tr.p[0][2]+tr.p[1][2]+tr.p[2][2])/3;
    if (Math.hypot(ccx-PX,ccz-PZ)>65) continue;
    const pr = project58(tr, 9/16);
    if (!pr.inFrame) continue;
    tot++; scrP += pr.frac;
    const { n } = triNormal58(tr);
    if (Math.abs(n.y) < 0.55) continue;
    const { mg, wp } = gapTop58(tr);
    if (mg > 0.4) { high++; highScr += pr.frac;
      worst.push({surf:tr.surf,mg,wp,ndc:[pr.cx,pr.cy]}); }
  }
  worst.sort((a,b)=>b.mg-a.mg);
  console.log(`ruas(cobble/walk/curb/path/apron) no quadro: ${tot} tris ` +
    `tela retrato=${(scrP*100).toFixed(2)}%; topo vao>0,4: ${high} tris ` +
    `tela=${(highScr*100).toFixed(3)}%`);
  for (const w of worst.slice(0,8))
    console.log(`  rua ${w.surf} vao=${w.mg.toFixed(2)} em ` +
      `(${w.wp[0].toFixed(1)},${w.wp[2].toFixed(1)}) ndc=(${w.ndc[0].toFixed(2)},${w.ndc[1].toFixed(2)})`);
}
// sombra projetada da borda frontal: p/ onde cai a sombra do topo
// da saia (queda ate o gramado) em relacao a camera
{
  const front = skirt58.filter((r)=>r.port.cy<0.2).slice(0,40);
  let toward=0, away=0, offs: number[]=[];
  for (const r of front) {
    const topY=Math.max(...r.tr.p.map((p)=>p[1]));
    const drop=topY-groundMesh(r.cx,r.cz);
    if (drop<=0) continue;
    const sx=r.cx - sun58.x/sun58.y*drop;
    const sz=r.cz - sun58.z/sun58.y*drop;
    const dCam0=Math.hypot(r.cx-cam58.x,r.cz-cam58.z);
    const dCam1=Math.hypot(sx-cam58.x,sz-cam58.z);
    offs.push(Math.hypot(sx-r.cx,sz-r.cz));
    if (dCam1<dCam0) toward++; else away++;
  }
  console.log(`sombra da saia frontal: cai p/ camera em ${toward}/${toward+away} ` +
    `tris, deslocamento med=${offs.length?(offs.reduce((s,o)=>s+o,0)/offs.length).toFixed(2):"-"}m`);
}


// altura VISIVEL da saia: topo ate o gramado logo fora da peca
// (offset 0,25 m na normal horizontal p/ camera); pe da saia
// acima do gramado = vao real sob a parede.
{
  let visMax=0, visAreaW=0, areaW=0, footGapMax=-Infinity;
  const rows: any[]=[];
  for (const r of skirt58) {
    const { n } = triNormal58(r.tr);
    let nx=n.x, nz=n.z;
    const toCamX=cam58.x-r.cx, toCamZ=cam58.z-r.cz;
    if (nx*toCamX+nz*toCamZ<0){nx=-nx;nz=-nz;}
    const nl=Math.hypot(nx,nz)||1; nx/=nl; nz/=nl;
    const topPts=r.tr.p.filter((q)=>q[1]>=Math.max(...r.tr.p.map((w)=>w[1]))-0.01);
    let vis=0;
    for (const q of topPts) {
      const g=groundMesh(q[0]+nx*0.25,q[2]+nz*0.25);
      vis=Math.max(vis,q[1]-g);
    }
    const botY=Math.min(...r.tr.p.map((q)=>q[1]));
    const foot=botY-groundMesh(r.cx+nx*0.25,r.cz+nz*0.25);
    footGapMax=Math.max(footGapMax,foot);
    visMax=Math.max(visMax,vis);
    visAreaW+=vis*r.land.frac; areaW+=r.land.frac;
    rows.push({r,vis,foot});
  }
  rows.sort((a,b)=>b.vis-a.vis);
  console.log(`saia visivel (paisagem): alturaMax=${visMax.toFixed(2)}m ` +
    `mediaPonderadaTela=${areaW?(visAreaW/areaW).toFixed(2):"-"}m ` +
    `peAcimaGramadoMax=${footGapMax.toFixed(2)}m`);
  for (const {r,vis,foot} of rows.slice(0,12))
    console.log(`  saiaVis c=(${r.cx.toFixed(1)},${r.cz.toFixed(1)}) ` +
      `vis=${vis.toFixed(2)} pe=${foot.toFixed(2)} sunDot=${r.sunDot.toFixed(2)} ` +
      `ndcL=(${r.land.cx.toFixed(2)},${r.land.cy.toFixed(2)}) telaL=${(r.land.frac*100).toFixed(3)}%`);
  (globalThis as any).__vis58={visMax,footGapMax,
    visMean: areaW?visAreaW/areaW:0};
}


// --- raycast de tela (oclusao real): o que o pixel le ---
{
  const W=320,H=180, aspect=16/9;
  const cam=new THREE.PerspectiveCamera(55,aspect,0.5,8000);
  cam.position.copy(cam58); cam.lookAt(focus58);
  cam.updateMatrixWorld(true);
  type RT={p:[number,number,number][];label:string;color:string};
  const rts:RT[]=[];
  const push=(tr:Tri,label:string)=>{
    const cx=(tr.p[0][0]+tr.p[1][0]+tr.p[2][0])/3;
    const cz=(tr.p[0][2]+tr.p[1][2]+tr.p[2][2])/3;
    if (Math.hypot(cx-80.8,cz+112.7)>75) return;
    rts.push({p:tr.p,label,color:colorName58(tr.col)});
  };
  for (const tr of mid) push(tr,"mid");
  for (const tr of detailTris) push(tr,"detail");
  for (const tr of streetTris96) push(tr,`rua:${tr.surf}`);
  for (const at of areaTris) {
    const cx=(at.p[0][0]+at.p[1][0]+at.p[2][0])/3;
    const cz=(at.p[0][2]+at.p[1][2]+at.p[2][2])/3;
    if (Math.hypot(cx-80.8,cz+112.7)>75) continue;
    rts.push({p:at.p,label:`area:${at.kind}`,color:at.kind});
  }
  const hitTri=(o:THREE.Vector3,d:THREE.Vector3,tr:RT)=>{
    const [a,b,c]=tr.p;
    const e1x=b[0]-a[0],e1y=b[1]-a[1],e1z=b[2]-a[2];
    const e2x=c[0]-a[0],e2y=c[1]-a[1],e2z=c[2]-a[2];
    const px=d.y*e2z-d.z*e2y, py=d.z*e2x-d.x*e2z, pz=d.x*e2y-d.y*e2x;
    const det=e1x*px+e1y*py+e1z*pz;
    if (Math.abs(det)<1e-9) return -1;
    const inv=1/det;
    const tx=o.x-a[0],ty=o.y-a[1],tz=o.z-a[2];
    const u=(tx*px+ty*py+tz*pz)*inv;
    if (u<-0.001||u>1.001) return -1;
    const qx=ty*e1z-tz*e1y, qy=tz*e1x-tx*e1z, qz=tx*e1y-ty*e1x;
    const v=(d.x*qx+d.y*qy+d.z*qz)*inv;
    if (v<-0.001||u+v>1.001) return -1;
    const t=(e2x*qx+e2y*qy+e2z*qz)*inv;
    return t>0.5?t:-1;
  };
  const counts=new Map<string,number>();
  let darkVert=0, skirtPx=0, apronPx=0, topPx=0, grassShadow=0,
    grassPx=0, total=0;
  const midRT=rts.filter((r)=>r.label==="mid");
  for (let iy=0;iy<H;iy++) for (let ix=0;ix<W;ix++) {
    const ndc=new THREE.Vector3((ix+0.5)/W*2-1,1-(iy+0.5)/H*2,0.5)
      .unproject(cam);
    const d=ndc.sub(cam58).normalize();
    let bestT=Infinity,best:RT|null=null;
    for (const tr of rts) {
      const t=hitTri(cam58,d,tr);
      if (t>0&&t<bestT){bestT=t;best=tr;}
    }
    total++;
    if (!best) continue;
    const {n}=triNormal58({src:"",surf:"",p:best.p});
    const vert=Math.abs(n.y)<0.35;
    const hx=cam58.x+d.x*bestT, hy=cam58.y+d.y*bestT,
      hz=cam58.z+d.z*bestT;
    const nf=n.dot(d)>0?n.clone().negate():n;
    const sunDot=Math.max(0,nf.dot(sun58));
    const key=`${best.label}/${best.color}${vert?"/vert":""}`;
    counts.set(key,(counts.get(key)??0)+1);
    if (best.label==="mid"&&vert&&best.color==="wallLow") skirtPx++;
    if (best.label==="mid"&&best.color==="grassBank") apronPx++;
    if (best.label==="mid"&&vert&&sunDot<0.2) { darkVert++;
      const dk=`dark:${best.color}@${Math.round(hx)},${Math.round(hz)}`;
      counts.set(dk,(counts.get(dk)??0)+1); }
    if (best.label==="mid"&&!vert) topPx++;
    if (best.label.startsWith("area:")&&
        Math.hypot(hx-80.8,hz+112.7)<48) {
      grassPx++;
      // sombra projetada: raio ao sol bate em mid?
      const o=new THREE.Vector3(hx,hy+0.03,hz);
      for (const tr of midRT) {
        if (hitTri(o,sun58,tr)>0){grassShadow++;break;}
      }
    }
  }
  const pct=(n:number)=>(n/total*100).toFixed(3)+"%";
  console.log(`raycast ${W}x${H} paisagem tris=${rts.length}: ` +
    `saiaWallLowVert=${pct(skirtPx)} midVertEscuro=${pct(darkVert)} ` +
    `apronGrassBank=${pct(apronPx)} midTopo=${pct(topPx)} ` +
    `gramadoPerto=${pct(grassPx)} gramadoEmSombraMid=${pct(grassShadow)}`);
  for (const [k,v] of [...counts.entries()].filter(([k])=>k.startsWith("dark:"))
      .sort((a,b)=>b[1]-a[1]).slice(0,10))
    console.log(`  px ${k}: ${pct(v)}`);
  for (const [k,v] of [...counts.entries()].sort((a,b)=>b[1]-a[1]).slice(0,14))
    console.log(`  px ${k}: ${pct(v)}`);
  (globalThis as any).__ray58={skirt:skirtPx/total*100,
    dark:darkVert/total*100,apron:apronPx/total*100,
    top:topPx/total*100,shadow:grassShadow/total*100};
}



// extensao da peca: bbox por cor + perfil dos caminhos
for (const color of ["paved","path","pavedEdge","wallLow"]) {
  const rs = rows58.filter((r)=>r.color===color);
  if (!rs.length) continue;
  console.log(`bbox ${color}: x[${Math.min(...rs.map(r=>r.cx)).toFixed(1)},` +
    `${Math.max(...rs.map(r=>r.cx)).toFixed(1)}] z[${Math.min(...rs.map(r=>r.cz)).toFixed(1)},` +
    `${Math.max(...rs.map(r=>r.cz)).toFixed(1)}] y[${Math.min(...rs.map(r=>r.cy)).toFixed(1)},` +
    `${Math.max(...rs.map(r=>r.cy)).toFixed(1)}] tris=${rs.length}`);
}
{
  // perfil leste-oeste em z=-112,7 e norte-sul em x=80,8:
  // topo bilinear (heightAt+0,34) vs gramado visual
  const prof = (label: string, pts: [number,number][]) => {
    console.log(label + " " + pts.map(([x,z]) =>
      `${x.toFixed(0)}/${z.toFixed(0)}:topo${(heightAt(x,z)+0.34).toFixed(1)}` +
      ` grama${groundMesh(x,z).toFixed(1)} d=${(heightAt(x,z)+0.34-groundMesh(x,z)).toFixed(2)}`
    ).join(" | "));
  };
  prof("perfil E-W z=-112.7", [64,72,80,88,96,104,110,114,118]
    .map((x)=>[x,-112.7] as [number,number]));
  prof("perfil N-S x=80.8", [-128,-120,-112,-104,-96,-88]
    .map((z)=>[80.8,z] as [number,number]));
  prof("frente praca (NE) raio", [[86,-118],[88,-116],[84,-120],[90,-112],[82,-121]]
    .map(([x,z])=>[x,z] as [number,number]));
}

// metricas-resumo p/ antes/depois (CHECK)
const skirtScreenPort58 = skirt58.reduce((s,r)=>s+r.port.frac,0)*100;
const skirtScreenLand58 = skirt58.reduce((s,r)=>s+r.land.frac,0)*100;
const skirtDark58 = skirt58.filter((r)=>r.sunDot<0.2);
const skirtDarkScreen58 = skirtDark58.reduce((s,r)=>s+r.land.frac,0)*100;
const highTopArea58 = highTop58.reduce((s,r)=>s+r.area,0);
const highTopGapMax58 = highTop58.length?
  Math.max(...highTop58.map((r)=>r.gap)):0;
console.log(`RESUMO58 saiaTela=${skirtScreenPort58.toFixed(3)}%/${skirtScreenLand58.toFixed(3)}% ` +
  `saiaEscuraTela=${skirtDarkScreen58.toFixed(3)}% ` +
  `topoAltoArea=${highTopArea58.toFixed(1)}m2 vaoMaxQuadro=${highTopGapMax58.toFixed(2)}m ` +
  `trisLandmarks=${lmTotalTris} parques=${planner.stats.built.park}`);

if (process.env.CHECK === "1") {
  let fails = 0, checks = 0;
  const check = (cond: boolean, msg: string) => {
    checks++;
    console.log(cond ? "OK  " : "FAIL", msg);
    if (!cond) fails++;
  };
  check(Math.abs(PX - 79.2) < 0.6 && Math.abs(PZ + 136.8) < 0.6,
    `pouso reproduzido (${PX.toFixed(1)},${PZ.toFixed(1)})`);
  check(streetExposedTop === 0,
    "ruas: zero borda de topo exposta >0,5m (fatias 48/96)");
  check(plazaEdgeExposed === 0,
    "praça/caminhos: zero borda exposta vão>0,5m (saia fecha o perímetro)");
  check(benchLegGapMax <= 0.15,
    `bancos: pé vão máx ${benchLegGapMax.toFixed(2)} <= 0,15m`);
  check((planner.stats.built.park ?? 0) >= 170,
    `parques construídos ${planner.stats.built.park} >= 170 (sem rollback novo)`);
  check(((globalThis as any).__ray58?.dark ?? 9) <= 0.05,
    `58: pixel mid vertical escuro ${((globalThis as any).__ray58?.dark ?? 9).toFixed(3)}% <= 0,05% (raycast paisagem)`);
  check(((globalThis as any).__vis58?.visMean ?? 9) <= 0.25,
    `58: altura visivel media da saia ${((globalThis as any).__vis58?.visMean ?? 9).toFixed(2)} <= 0,25m`);
  check(((globalThis as any).__tip58 ?? 9) <= 0.36,
    `58: aresta de fronteira vao max ${((globalThis as any).__tip58 ?? 9).toFixed(2)} <= 0,36m (ponta fechada)`);
  check(highTopGapMax58 <= 0.45,
    `58: topo no quadro vao max ${highTopGapMax58.toFixed(2)} <= 0,45m`);
  console.log(`\n${checks - fails}/${checks} checks`);
  process.exit(fails ? 1 : 0);
}
