/**
 * Refino 57 frente A — Alto da Sé: plataforma flutuando sobre o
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
  p: [number, number, number][] };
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
      out.push({ src, surf: o.name || "(sem nome)", p });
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
for (const batch of [48, 96]) {
  const tris: Tri[] = [];
  for (let i = 0; i < roadsByDistance.length; i += batch) {
    const slice = roadsByDistance.slice(i, i + batch);
    if (!sliceNear(slice)) continue;
    collect(buildStreets(slice, heightAt, world.buildings,
      { contextRoads: world.roads }), `streets-${batch}`, tris);
  }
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

// gradil do parque: fundo da mureta (ground-0,25 nos extremos)
// vs gramado no meio do trecho
{
  const grades = lmColliders.filter((c) => c.kind === "grade" &&
    Math.hypot((c.x + c.bx) / 2 - PX, (c.z + c.bz) / 2 - PZ) < 70);
  let worst = -Infinity, worstAt: any = null;
  for (const c of grades) {
    for (const tt of [0.25, 0.5, 0.75]) {
      const x = c.x + (c.bx - c.x) * tt;
      const z = c.z + (c.bz - c.z) * tt;
      const bottom = (heightAt(c.x, c.z) + 0.3 - 0.25) * (1 - tt) +
        (heightAt(c.bx, c.bz) + 0.3 - 0.25) * tt;
      const gap = bottom - groundMesh(x, z);
      if (gap > worst) { worst = gap; worstAt = [x, z]; }
    }
  }
  console.log(`gradil trechos<=70m=${grades.length} ` +
    `fundo vãoMáxVsGramado=${worst.toFixed(2)}m em ` +
    `(${worstAt?.[0].toFixed(1)},${worstAt?.[1].toFixed(1)})`);
}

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
  console.log(`\n${checks - fails}/${checks} checks`);
  process.exit(fails ? 1 : 0);
}
