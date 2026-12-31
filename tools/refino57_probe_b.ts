/**
 * Refino 57 item 2 — Carmo: placa triangular/diamante de
 * paralelepípedos solta sobre gramado, à direita da praça
 * (screenshot preview Refino 56, pouso por busca "Carmo").
 * Enumera a geometria real de buildStreets (mundo mesclado como
 * o boot: base + orla + eixo, terreno do eixo, fatias por
 * distância ao Quatro Cantos) na região Carmo/Praça e mede, por
 * componente conexo de cada superfície: área, caixa, altura dos
 * vértices/centroides sobre o terreno e suspensão (área com vão
 * >0,35 m). Uso:
 *   ./node_modules/.bin/esbuild tools/refino57_probe_b.ts --bundle
 *     --platform=node --format=esm --outfile=/tmp/r57b.mjs
 *   node /tmp/r57b.mjs
 */
import { readFileSync } from "node:fs";
import { buildStreets } from "../src/streets";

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

const carmo = world.landmarks.find((l: any) => l.name === "Carmo");
const praca = world.pois.find((p: any) =>
  p.name === "Praça do Carmo" && p.category === "park");
console.log("marco Carmo", carmo, "\nPraça do Carmo", praca);

// Vias e áreas na região (centro entre marco e praça, r=160)
const cx0 = 410, cz0 = 340;
console.log("\n== vias a <=160 m de (410,340) ==");
for (const r of world.roads) {
  const d = Math.min(...r.points.map((p: any) =>
    Math.hypot(p[0] - cx0, p[2] - cz0)));
  if (d > 160) continue;
  console.log(`id=${r.id} kind=${r.kind} name=${JSON.stringify(r.name)} ` +
    `w=${r.width} npts=${r.points.length} dmin=${d.toFixed(1)} ` +
    `pts=${r.points.map((p: any) =>
      `(${p[0].toFixed(1)},${p[1].toFixed(1)},${p[2].toFixed(1)})`).join(" ")}`);
}
console.log("\n== áreas a <=160 m ==");
for (const a of world.areas) {
  const [ax, az] = centroid2(a.polygon);
  if (Math.hypot(ax - cx0, az - cz0) > 160) continue;
  let twice = 0;
  for (let i = 0; i < a.polygon.length; i++) {
    const p = a.polygon[i], q = a.polygon[(i + 1) % a.polygon.length];
    twice += p[0] * q[1] - q[0] * p[1];
  }
  console.log(`kind=${a.kind} name=${JSON.stringify(a.name)} ` +
    `centro=(${ax.toFixed(1)},${az.toFixed(1)}) area=${(Math.abs(twice) / 2).toFixed(0)}m2 ` +
    `npts=${a.polygon.length} base=${a.base}`);
}

// buildStreets em fatias como o boot (ordenadas do Quatro Cantos)
const boot = world.landmarks.find((l: any) => l.name === "Quatro Cantos");
const distBoot = (x: number, z: number) => Math.hypot(x - boot.x, z - boot.z);
const roadsByDistance = [...world.roads].sort((a: any, b: any) =>
  Math.min(...a.points.map((p: any) => distBoot(p[0], p[2]))) -
  Math.min(...b.points.map((p: any) => distBoot(p[0], p[2]))));

type V = [number, number, number];
interface Tri { surf: string; slice: number; p: [V, V, V] }
const tris: Tri[] = [];
const BATCH = 90;
for (let i = 0; i < roadsByDistance.length; i += BATCH) {
  const slice = roadsByDistance.slice(i, i + BATCH);
  // só fatias que tocam a região (contexto continua sendo tudo)
  const touches = slice.some((r: any) => r.points.some((p: any) =>
    Math.hypot(p[0] - cx0, p[2] - cz0) < 220));
  if (!touches) continue;
  const group = buildStreets(slice, heightAt, world.buildings,
    { contextRoads: world.roads });
  group.traverse((o: any) => {
    if (!o.isMesh) return;
    const pos = o.geometry.attributes.position;
    const idx = o.geometry.index?.array;
    if (!idx) return;
    const v = (j: number): V => [pos.getX(j), pos.getY(j), pos.getZ(j)];
    for (let k = 0; k < idx.length; k += 3) {
      const tri: [V, V, V] = [v(idx[k]), v(idx[k + 1]), v(idx[k + 2])];
      const mx = (tri[0][0] + tri[1][0] + tri[2][0]) / 3;
      const mz = (tri[0][2] + tri[1][2] + tri[2][2]) / 3;
      if (Math.hypot(mx - cx0, mz - cz0) > 200) continue;
      tris.push({ surf: o.name, slice: i / BATCH, p: tri });
    }
  });
}
console.log(`\ntris na região: ${tris.length} ` +
  [...new Set(tris.map((x) => x.surf))].map((s) =>
    `${s}=${tris.filter((x) => x.surf === s).length}`).join(" "));

const triAreaXZ = (p: [V, V, V]) => Math.abs(
  (p[1][0] - p[0][0]) * (p[2][2] - p[0][2]) -
  (p[2][0] - p[0][0]) * (p[1][2] - p[0][2])) / 2;
const gapAt = (p: V) => p[1] - heightAt(p[0], p[2]);

// Componentes conexos por superfície (vértice arredondado 2 casas)
for (const surf of ["cobble", "asphalt", "path", "walk", "apron"]) {
  const list = tris.filter((x) => x.surf === surf);
  const byVert = new Map<string, number[]>();
  list.forEach((tri, i) => {
    for (const p of tri.p) {
      const k = p.map((c) => c.toFixed(2)).join(",");
      const arr = byVert.get(k) ?? []; arr.push(i); byVert.set(k, arr);
    }
  });
  const seen = new Array(list.length).fill(false);
  const comps: any[] = [];
  for (let i = 0; i < list.length; i++) {
    if (seen[i]) continue;
    const stack = [i]; seen[i] = true; const members: number[] = [];
    while (stack.length) {
      const j = stack.pop()!; members.push(j);
      for (const p of list[j].p) {
        const k = p.map((c) => c.toFixed(2)).join(",");
        for (const nb of byVert.get(k) ?? [])
          if (!seen[nb]) { seen[nb] = true; stack.push(nb); }
      }
    }
    let area = 0, suspArea = 0, maxGap = -Infinity, minGap = Infinity;
    let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
    let minY = 1e9, maxY = -1e9;
    for (const j of members) {
      const tri = list[j];
      const a = triAreaXZ(tri.p); area += a;
      const gaps = tri.p.map(gapAt);
      const cg: V = [
        (tri.p[0][0] + tri.p[1][0] + tri.p[2][0]) / 3,
        (tri.p[0][1] + tri.p[1][1] + tri.p[2][1]) / 3,
        (tri.p[0][2] + tri.p[1][2] + tri.p[2][2]) / 3];
      if (gapAt(cg) > 0.35) suspArea += a;
      maxGap = Math.max(maxGap, ...gaps);
      minGap = Math.min(minGap, ...gaps);
      for (const p of tri.p) {
        minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]);
        minZ = Math.min(minZ, p[2]); maxZ = Math.max(maxZ, p[2]);
        minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]);
      }
    }
    comps.push({ n: members.length, area, suspArea, maxGap, minGap,
      minX, maxX, minZ, maxZ, minY, maxY,
      slices: [...new Set(members.map((j) => list[j].slice))] });
  }
  comps.sort((a, b) => b.suspArea - a.suspArea);
  console.log(`\n== ${surf}: ${comps.length} componentes (top suspensão) ==`);
  for (const c of comps.slice(0, 14)) {
    console.log(`tris=${c.n} area=${c.area.toFixed(1)}m2 susp(>0.35)=${c.suspArea.toFixed(1)}m2 ` +
      `gap[${c.minGap.toFixed(2)},${c.maxGap.toFixed(2)}] ` +
      `x[${c.minX.toFixed(1)},${c.maxX.toFixed(1)}] z[${c.minZ.toFixed(1)},${c.maxZ.toFixed(1)}] ` +
      `y[${c.minY.toFixed(1)},${c.maxY.toFixed(1)}] fatias=${c.slices.join("/")}`);
  }
}

// --- atribuição por via + pouso (porta do enterable "Carmo") ---
import { CollisionWorld, buildEnterables } from "../src/gameplay";
const collision = new CollisionWorld(world.buildings, world.roads);
const enterables = buildEnterables(
  [...world.pois, ...world.landmarks.map((l: any) =>
    ({ ...l, landmark: true }))],
  collision, world.roads, heightAt);
for (const e of enterables) {
  if (!/carmo/i.test(e.place.name)) continue;
  console.log(`enterable ${JSON.stringify(e.place.name)} ` +
    `place=(${e.place.x},${e.place.z}) door=(${e.door.x.toFixed(1)},` +
    `${e.door.y.toFixed(1)},${e.door.z.toFixed(1)}) ` +
    `outward=${e.outward.map((v: number) => v.toFixed(2)).join(",")}`);
}

const greenAreas = world.areas.filter((a: any) =>
  ["park", "grass", "garden", "meadow", "village_green",
   "recreation_ground", "common"].includes(a.kind));
const inPoly = (x: number, z: number, poly: [number, number][]) => {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if ((zi > z) !== (zj > z) &&
        x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
};
const greenAt = (x: number, z: number) =>
  greenAreas.find((a: any) => inPoly(x, z, a.polygon));
const distSeg = (x: number, z: number,
    a: number[], b: number[]) => {
  const dx = b[0] - a[0], dz = b[2] - a[2];
  const len2 = dx * dx + dz * dz || 1;
  const tt = Math.max(0, Math.min(1,
    ((x - a[0]) * dx + (z - a[2]) * dz) / len2));
  return Math.hypot(x - (a[0] + dx * tt), z - (a[2] + dz * tt));
};

console.log("\n== cobble por via: tris sobre verde / longe do eixo ==");
for (const road of world.roads) {
  const dmin = Math.min(...road.points.map((p: any) =>
    Math.hypot(p[0] - cx0, p[2] - cz0)));
  if (dmin > 170) continue;
  const group = buildStreets([road], heightAt, world.buildings,
    { contextRoads: world.roads });
  const rows: any[] = [];
  group.traverse((o: any) => {
    if (!o.isMesh || o.name !== "cobble") return;
    const pos = o.geometry.attributes.position;
    const idx = o.geometry.index.array;
    const v = (j: number): V => [pos.getX(j), pos.getY(j), pos.getZ(j)];
    for (let k = 0; k < idx.length; k += 3) {
      const tri: [V, V, V] = [v(idx[k]), v(idx[k + 1]), v(idx[k + 2])];
      const mx = (tri[0][0] + tri[1][0] + tri[2][0]) / 3;
      const my = (tri[0][1] + tri[1][1] + tri[2][1]) / 3;
      const mz = (tri[0][2] + tri[1][2] + tri[2][2]) / 3;
      const green = greenAt(mx, mz);
      const dAxis = Math.min(...road.points.slice(0, -1).map(
        (p: any, i: number) => distSeg(mx, mz, p, road.points[i + 1])));
      rows.push({ tri, mx, my, mz, area: triAreaXZ(tri),
        gap: my - heightAt(mx, mz), green: green
          ? `${green.kind}:${green.name}` : null, dAxis,
        maxVertGap: Math.max(...tri.map(gapAt)) });
    }
  });
  if (!rows.length) continue;
  const onGreen = rows.filter((r) => r.green);
  const suspGreen = onGreen.filter((r) => r.gap > 0.5);
  console.log(`via id=${road.id} ${road.kind} ${JSON.stringify(road.name)} ` +
    `cobbleTris=${rows.length} sobreVerde=${onGreen.length} ` +
    `(${onGreen.reduce((s, r) => s + r.area, 0).toFixed(1)}m2) ` +
    `suspVerde>0.5=${suspGreen.length} ` +
    `(${suspGreen.reduce((s, r) => s + r.area, 0).toFixed(1)}m2) ` +
    `maxGapVerde=${onGreen.length
      ? Math.max(...onGreen.map((r) => r.maxVertGap)).toFixed(2) : "-"}`);
  for (const r of [...onGreen].sort((a, b) => b.gap - a.gap).slice(0, 6)) {
    console.log(`   centro=(${r.mx.toFixed(1)},${r.my.toFixed(2)},${r.mz.toFixed(1)}) ` +
      `area=${r.area.toFixed(1)} gapCentro=${r.gap.toFixed(2)} ` +
      `maxGapVert=${r.maxVertGap.toFixed(2)} dEixo=${r.dAxis.toFixed(1)} ` +
      `verde=${r.green} verts=${r.tri.map((p: V) =>
        `(${p[0].toFixed(1)},${p[1].toFixed(2)},${p[2].toFixed(1)})`).join(" ")}`);
  }
}

// --- pouso exato "Carmo" (réplica de safeSpawnPoint/flyTo) ---
import { roadGradePoints, avenueLaneModel, avenuePairAt } from "../src/streets";
import { landingVerdict38 } from "../src/refino38";
import { doorLanding48 } from "../src/refino48";
const PED = new Set(["footway", "path", "steps", "pedestrian", "cycleway"]);
const MAJOR = new Set(["primary", "primary_link", "secondary",
  "secondary_link", "tertiary", "trunk", "trunk_link", "busway"]);
interface Seg { ax: number; az: number; bx: number; bz: number;
  half: number; walk: number; name: string | null; pedestrian: boolean }
const segs: Seg[] = [];
for (const road of world.roads) {
  const laneModel = avenueLaneModel(road.kind);
  const half = road.width / 2;
  const walk = PED.has(road.kind) || road.kind === "service" ? 0
    : MAJOR.has(road.kind) ? 2.3 : 1.5;
  const profile = roadGradePoints(road, heightAt);
  for (let i = 0; i < profile.length - 1; i++) {
    const a = profile[i], b = profile[i + 1];
    let segHalf = half;
    if (laneModel) {
      const segLen = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      const pair = avenuePairAt(world.roads, road,
        (a.x + b.x) / 2, (a.z + b.z) / 2,
        (b.x - a.x) / segLen, (b.z - a.z) / segLen);
      if (pair) segHalf = laneModel.dirCarriageway / 2;
    }
    segs.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, half: segHalf,
      walk, name: road.name, pedestrian: PED.has(road.kind) });
  }
}
const AREA_KINDS = new Set(["park", "garden", "wood", "forest", "grass",
  "beach", "water", "pitch", "cemetery", "swimming_pool",
  "nature_reserve", "tree_row"]);
const surfaceAreas = world.areas.filter((a: any) => AREA_KINDS.has(a.kind));
const inLotOrGreen = (cx: number, cz: number) => surfaceAreas.some(
  (a: any) => a.kind !== "beach" && a.kind !== "water" &&
    inPoly(cx, cz, a.polygon));
const inWater = (cx: number, cz: number) => surfaceAreas.some(
  (a: any) => a.kind === "water" && inPoly(cx, cz, a.polygon));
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
  for (const r of [10, 18, 28])
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + r;
      if (collision.buildingAt(px + Math.cos(a) * r,
          pz + Math.sin(a) * r)) n++;
    }
  return n;
};
// enterableForPlace("Carmo"): stem casa Igreja do Carmo (58 m)
const door = enterables.find((e: any) =>
  e.place.name === "Igreja do Carmo")!;
const tx = door.door.x, tz = door.door.z;
let best: any = null;
for (const seg of segs) {
  const dx = seg.bx - seg.ax, dz = seg.bz - seg.az;
  const len2 = dx * dx + dz * dz;
  if (len2 < 9) continue;
  const tt0 = Math.max(0, Math.min(1,
    ((tx - seg.ax) * dx + (tz - seg.az) * dz) / len2));
  const len = Math.sqrt(len2);
  const ux = dx / len, uz = dz / len, nx = -uz, nz = ux;
  if (Math.hypot(tx - (seg.ax + dx * tt0),
      tz - (seg.az + dz * tt0)) > 300) continue;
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
        clearanceM: clear,
        distToPlaceM: Math.hypot(cx - tx, cz - tz),
        buildingsNear: buildingsNear(cx, cz),
      });
      const d = Math.hypot(tx - cx, tz - cz) || 1;
      let camClear = 16;
      for (let s = 2; s <= 16; s += 1.4) {
        if (collision.buildingAt(cx - ((tx - cx) / d) * s,
            cz - ((tz - cz) / d) * s)) { camClear = s; break; }
      }
      const door48 = doorLanding48({
        doorDistM: Math.hypot(cx - tx, cz - tz),
        inBuilding: !!collision.buildingAt(cx, cz),
        inLotOrGreen: inLotOrGreen(cx, cz),
        inWater: inWater(cx, cz), clearanceM: clear,
        cameraInBuilding: !!collision.buildingAt(
          cx - ((tx - cx) / d) * 16, cz - ((tz - cz) / d) * 16),
        cameraClearM: camClear, paved: verdict.paved,
      });
      if (!door48.accept) continue;
      const score = door48.score -
        Math.max(0, Math.hypot(cx - tx, cz - tz) - 3.8) * 60 +
        verdict.score * 0.1;
      if (!best || score > best.score)
        best = { x: cx, z: cz, score, road: seg.name,
          surface: verdict.surface };
    }
  }
}
console.log("\n== pouso Carmo ==");
console.log("porta", tx.toFixed(1), tz.toFixed(1), "best", best);
let landX = best?.x, landZ = best?.z;
if (!best || Math.hypot(tx - landX, tz - landZ) > 6.5) {
  const [ox, oz] = door.outward;
  for (const dd of [3.2, 4.2, 5.2, 6.2]) {
    const cx = tx + ox * dd, cz = tz + oz * dd;
    if (!collision.buildingAt(cx, cz)) { landX = cx; landZ = cz; break; }
  }
  console.log("fallback fora da fachada ->", landX, landZ);
}
const camYaw = Math.atan2(-(tx - landX), -(tz - landZ));
const camPitch = 0.32, camDist = 16;
const focusY = heightAt(landX, landZ) + 0.5 + 1.75;
const dir = [Math.sin(camYaw) * Math.cos(camPitch), Math.sin(camPitch),
  Math.cos(camYaw) * Math.cos(camPitch)];
const cam = [landX + dir[0] * camDist, focusY + dir[1] * camDist,
  landZ + dir[2] * camDist];
console.log(`pouso=(${landX.toFixed(1)},${landZ.toFixed(1)}) ` +
  `camYaw=${(camYaw * 180 / Math.PI).toFixed(1)}deg ` +
  `frente=(${(-Math.sin(camYaw)).toFixed(2)},${(-Math.cos(camYaw)).toFixed(2)}) ` +
  `camera=(${cam.map((v) => v.toFixed(1)).join(",")})`);

// Projeção dos tris cobble na frustum inicial (FOV 55, aspecto 16:9
// e retrato 9:16): NDC do centroide, distância, vão, verde embaixo.
const fwd = [-dir[0], -dir[1], -dir[2]];
const right = [fwd[2], 0, -fwd[0]];
const rl = Math.hypot(right[0], right[2]) || 1;
right[0] /= rl; right[2] /= rl;
const up = [right[1] * fwd[2] - right[2] * fwd[1],
  right[2] * fwd[0] - right[0] * fwd[2],
  right[0] * fwd[1] - right[1] * fwd[0]];
const tanV = Math.tan(55 * Math.PI / 360);
console.log("\n== cobble na frustum inicial (centroide) ==");
const rowsF: any[] = [];
for (const tri of tris) {
  if (tri.surf !== "cobble") continue;
  const c = [0, 1, 2].map((i) =>
    (tri.p[0][i] + tri.p[1][i] + tri.p[2][i]) / 3);
  const rel = [c[0] - cam[0], c[1] - cam[1], c[2] - cam[2]];
  const zc = rel[0] * fwd[0] + rel[1] * fwd[1] + rel[2] * fwd[2];
  if (zc < 1 || zc > 260) continue;
  const xc = rel[0] * right[0] + rel[1] * right[1] + rel[2] * right[2];
  const yc = rel[0] * up[0] + rel[1] * up[1] + rel[2] * up[2];
  const ndcY = yc / (zc * tanV);
  const ndcX169 = xc / (zc * tanV * 16 / 9);
  const ndcX916 = xc / (zc * tanV * 9 / 16);
  if (Math.abs(ndcY) > 1 || Math.abs(ndcX169) > 1) continue;
  const green = greenAt(c[0], c[2]);
  rowsF.push({ c, zc, ndcX169, ndcX916, ndcY,
    area: triAreaXZ(tri.p), gap: c[1] - heightAt(c[0], c[2]),
    maxVertGap: Math.max(...tri.p.map(gapAt)),
    green: green ? `${green.kind}:${green.name}` : null,
    verts: tri.p });
}
rowsF.sort((a, b) => a.zc - b.zc);
console.log(`tris cobble na frustum 16:9: ${rowsF.length}, ` +
  `sobre verde: ${rowsF.filter((r) => r.green).length}`);
for (const r of rowsF.filter((r) => r.green || r.gap > 0.55)) {
  console.log(`dist=${r.zc.toFixed(0)}m ndc=(${r.ndcX169.toFixed(2)},` +
    `${r.ndcY.toFixed(2)}) retratoX=${r.ndcX916.toFixed(2)} ` +
    `centro=(${r.c[0].toFixed(1)},${r.c[1].toFixed(2)},${r.c[2].toFixed(1)}) ` +
    `area=${r.area.toFixed(1)} gap=${r.gap.toFixed(2)} ` +
    `maxVertGap=${r.maxVertGap.toFixed(2)} verde=${r.green}`);
}

// --- mapa top-down p/ inspeção visual (JSON p/ render externo) ---
import { writeFileSync } from "node:fs";
writeFileSync("/tmp/r57b_map.json", JSON.stringify({
  tris: tris.map((x) => ({ surf: x.surf,
    p: x.p.map((v) => [v[0], v[1], v[2]]) })),
  areas: world.areas.filter((a: any) =>
    Math.hypot(centroid2(a.polygon)[0] - cx0,
      centroid2(a.polygon)[1] - cz0) < 260)
    .map((a: any) => ({ kind: a.kind, name: a.name, polygon: a.polygon })),
  buildings: world.buildings.filter((b: any) =>
    Math.hypot(centroid2(b.polygon)[0] - cx0,
      centroid2(b.polygon)[1] - cz0) < 260)
    .map((b: any) => ({ name: b.name, polygon: b.polygon, base: b.base, height: b.height })),
  land: [landX, landZ], cam, door: [tx, tz],
  carmo: [carmo.x, carmo.z], praca: [praca.x, praca.z],
}));
console.log("mapa -> /tmp/r57b_map.json");

// --- outras camadas na região (overlay de marco etc.) ---
import { createLandmarkPlanner } from "../src/landmarks";
import { buildHistoric19 } from "../src/historic";
import { buildLandmarks46 } from "../src/refino46";
import { buildShore16 } from "../src/shore";
import { buildVegetation, buildStreetFurniture } from "../src/streets";
const dumpLayer = (label: string, root: any) => {
  const rows: string[] = [];
  root.traverse((o: any) => {
    if (!o.isMesh && !o.isInstancedMesh) return;
    o.geometry.computeBoundingBox();
    const bb = o.geometry.boundingBox.clone();
    if (o.isInstancedMesh) return;
    // aplica matriz mundial se houver
    o.updateWorldMatrix(true, false);
    bb.applyMatrix4(o.matrixWorld);
    if (bb.max.x < 320 || bb.min.x > 540 ||
        bb.max.z < 240 || bb.min.z > 460) return;
    const trisN = (o.geometry.index?.count ??
      o.geometry.attributes.position.count) / 3;
    const mat = Array.isArray(o.material) ? o.material[0] : o.material;
    rows.push(`${label} mesh=${JSON.stringify(o.name)} tris=${trisN} ` +
      `x[${bb.min.x.toFixed(1)},${bb.max.x.toFixed(1)}] ` +
      `y[${bb.min.y.toFixed(1)},${bb.max.y.toFixed(1)}] ` +
      `z[${bb.min.z.toFixed(1)},${bb.max.z.toFixed(1)}] ` +
      `mat=${mat?.type} map=${!!mat?.map} color=${mat?.color?.getHexString?.()}`);
  });
  console.log(rows.length ? rows.join("\n") : `${label}: nada na região`);
};
console.log("\n== camadas overlay ==");
try {
  const planner = createLandmarkPlanner(world, heightAt, [boot.x, boot.z]);
  for (const job of planner.plan()) {
    if (job.distance > 900) continue;
    dumpLayer(`landmarks(d=${job.distance.toFixed(0)})`, job.build());
  }
} catch (e) { console.log("landmarks erro", e); }
try { dumpLayer("historic19", buildHistoric19(world, heightAt)); }
catch (e) { console.log("historic erro", e); }
try { dumpLayer("refino46", buildLandmarks46(world, heightAt)); }
catch (e) { console.log("refino46 erro", e); }
try {
  dumpLayer("shore16", buildShore16(
    world.areas, world.roads, world.buildings, heightAt));
} catch (e) { console.log("shore erro", e); }
try {
  const nearAreas = world.areas.filter((a: any) =>
    Math.hypot(centroid2(a.polygon)[0] - cx0,
      centroid2(a.polygon)[1] - cz0) < 220);
  dumpLayer("vegetation", buildVegetation(
    nearAreas, heightAt, world.buildings, world.roads,
    { streetTrees: false }));
  const nearRoads = world.roads.filter((r: any) =>
    Math.min(...r.points.map((p: any) =>
      Math.hypot(p[0] - cx0, p[2] - cz0))) < 220);
  dumpLayer("furniture", buildStreetFurniture(
    nearRoads, heightAt, world.buildings, { contextRoads: world.roads }));
} catch (e) { console.log("veg/furniture erro", e); }

// Tris planos (placa) dos overlays na região, por componente
const flatTris = (label: string, root: any) => {
  const list: any[] = [];
  root.traverse((o: any) => {
    if (!o.isMesh || o.isInstancedMesh) return;
    o.updateWorldMatrix(true, false);
    const pos = o.geometry.attributes.position;
    const col = o.geometry.attributes.color;
    const idx = o.geometry.index?.array;
    const v = (j: number): V => {
      const p: V = [pos.getX(j), pos.getY(j), pos.getZ(j)];
      const e = o.matrixWorld.elements;
      return [e[0] * p[0] + e[4] * p[1] + e[8] * p[2] + e[12],
        e[1] * p[0] + e[5] * p[1] + e[9] * p[2] + e[13],
        e[2] * p[0] + e[6] * p[1] + e[10] * p[2] + e[14]];
    };
    const n = idx ? idx.length : pos.count;
    for (let k = 0; k < n; k += 3) {
      const ids = idx ? [idx[k], idx[k + 1], idx[k + 2]]
        : [k, k + 1, k + 2];
      const tri = ids.map(v) as [V, V, V];
      const mx = (tri[0][0] + tri[1][0] + tri[2][0]) / 3;
      const mz = (tri[0][2] + tri[1][2] + tri[2][2]) / 3;
      if (mx < 320 || mx > 540 || mz < 240 || mz > 460) continue;
      const ys = tri.map((p) => p[1]);
      if (Math.max(...ys) - Math.min(...ys) > 0.35) continue;
      const area = triAreaXZ(tri);
      if (area < 1.5) continue;
      const c = col ? [col.getX(ids[0]), col.getY(ids[0]),
        col.getZ(ids[0])].map((v2) => v2.toFixed(2)).join(",") : "-";
      list.push({ mesh: o.name, tri, mx, mz, area,
        y: (ys[0] + ys[1] + ys[2]) / 3, color: c,
        gap: (ys[0] + ys[1] + ys[2]) / 3 - heightAt(mx, mz) });
    }
  });
  list.sort((a, b) => b.area - a.area);
  console.log(`\n== ${label}: tris planos >=1.5m2 na região: ${list.length} ==`);
  for (const r of list.slice(0, 25)) {
    console.log(`${r.mesh} centro=(${r.mx.toFixed(1)},${r.y.toFixed(2)},` +
      `${r.mz.toFixed(1)}) area=${r.area.toFixed(1)} gap=${r.gap.toFixed(2)} ` +
      `cor=${r.color} verts=${r.tri.map((p: V) =>
        `(${p[0].toFixed(1)},${p[1].toFixed(2)},${p[2].toFixed(1)})`).join(" ")}`);
  }
};
try {
  const planner2 = createLandmarkPlanner(world, heightAt, [boot.x, boot.z]);
  for (const job of planner2.plan()) {
    if (job.distance < 400 || job.distance > 700) continue;
    flatTris(`landmarks d=${job.distance.toFixed(0)}`, job.build());
  }
} catch (e) { console.log("landmarks flat erro", e); }
try { flatTris("historic19", buildHistoric19(world, heightAt)); }
catch (e) { console.log("historic flat erro", e); }
try {
  const nearAreas2 = world.areas.filter((a: any) =>
    Math.hypot(centroid2(a.polygon)[0] - cx0,
      centroid2(a.polygon)[1] - cz0) < 220);
  flatTris("vegetation", buildVegetation(
    nearAreas2, heightAt, world.buildings, world.roads,
    { streetTrees: false }));
  const nearRoads2 = world.roads.filter((r: any) =>
    Math.min(...r.points.map((p: any) =>
      Math.hypot(p[0] - cx0, p[2] - cz0))) < 220);
  flatTris("furniture", buildStreetFurniture(
    nearRoads2, heightAt, world.buildings, { contextRoads: world.roads }));
} catch (e) { console.log("veg flat erro", e); }

// Componentes cobble pequenos por via (quad isolado por vetos)
console.log("\n== componentes cobble pequenos (<=10 tris) por via ==");
for (const road of world.roads) {
  const dmin = Math.min(...road.points.map((p: any) =>
    Math.hypot(p[0] - cx0, p[2] - cz0)));
  if (dmin > 200) continue;
  const group = buildStreets([road], heightAt, world.buildings,
    { contextRoads: world.roads });
  const list: [V, V, V][] = [];
  group.traverse((o: any) => {
    if (!o.isMesh || o.name !== "cobble") return;
    const pos = o.geometry.attributes.position;
    const idx = o.geometry.index.array;
    const v = (j: number): V => [pos.getX(j), pos.getY(j), pos.getZ(j)];
    for (let k = 0; k < idx.length; k += 3)
      list.push([v(idx[k]), v(idx[k + 1]), v(idx[k + 2])]);
  });
  const byVert = new Map<string, number[]>();
  list.forEach((tri, i) => {
    for (const p of tri) {
      const k = p.map((c) => c.toFixed(2)).join(",");
      const arr = byVert.get(k) ?? []; arr.push(i); byVert.set(k, arr);
    }
  });
  const seen = new Array(list.length).fill(false);
  for (let i = 0; i < list.length; i++) {
    if (seen[i]) continue;
    const stack = [i]; seen[i] = true; const members: number[] = [];
    while (stack.length) {
      const j = stack.pop()!; members.push(j);
      for (const p of list[j]) {
        const k = p.map((c) => c.toFixed(2)).join(",");
        for (const nb of byVert.get(k) ?? [])
          if (!seen[nb]) { seen[nb] = true; stack.push(nb); }
      }
    }
    if (members.length > 10) continue;
    let area = 0, minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
    let maxGap = -1e9;
    for (const j of members) {
      area += triAreaXZ(list[j]);
      for (const p of list[j]) {
        minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]);
        minZ = Math.min(minZ, p[2]); maxZ = Math.max(maxZ, p[2]);
        maxGap = Math.max(maxGap, gapAt(p));
      }
    }
    const mx = (minX + maxX) / 2, mz = (minZ + maxZ) / 2;
    if (Math.hypot(mx - cx0, mz - cz0) > 200) continue;
    const green = greenAt(mx, mz);
    console.log(`via ${road.id} ${road.kind} ${JSON.stringify(road.name)} ` +
      `tris=${members.length} area=${area.toFixed(1)} ` +
      `x[${minX.toFixed(1)},${maxX.toFixed(1)}] z[${minZ.toFixed(1)},${maxZ.toFixed(1)}] ` +
      `maxGap=${maxGap.toFixed(2)} verde=${green ? green.kind + ":" + green.name : "-"}`);
  }
}

// Vértices cobble longe do eixo da própria via (spike de junção)
console.log("\n== vértices cobble longe do eixo ==");
for (const road of world.roads) {
  const dmin = Math.min(...road.points.map((p: any) =>
    Math.hypot(p[0] - cx0, p[2] - cz0)));
  if (dmin > 200) continue;
  const group = buildStreets([road], heightAt, world.buildings,
    { contextRoads: world.roads });
  let worst: any = null;
  group.traverse((o: any) => {
    if (!o.isMesh || o.name !== "cobble") return;
    const pos = o.geometry.attributes.position;
    for (let j = 0; j < pos.count; j++) {
      const x = pos.getX(j), y = pos.getY(j), z = pos.getZ(j);
      if (Math.hypot(x - cx0, z - cz0) > 200) continue;
      const dAxis = Math.min(...road.points.slice(0, -1).map(
        (p: any, i: number) => distSeg(x, z, p, road.points[i + 1])));
      if (!worst || dAxis > worst.dAxis)
        worst = { x, y, z, dAxis, gap: y - heightAt(x, z) };
    }
  });
  if (worst && worst.dAxis > road.width / 2 + 1.2) {
    console.log(`via ${road.id} ${road.kind} ${JSON.stringify(road.name)} ` +
      `w=${road.width} vertice=(${worst.x.toFixed(1)},${worst.y.toFixed(2)},` +
      `${worst.z.toFixed(1)}) dEixo=${worst.dAxis.toFixed(1)} ` +
      `gap=${worst.gap.toFixed(2)}`);
  }
}

// --- carro trazido no teleporte + giro de câmera (Refino 44) ---
import { findSafeCarSpawn } from "../src/gameplay";
import { acceptCarPose37 } from "../src/refino37";
import { acceptCarPose47 } from "../src/refino47";
import { carPose48 } from "../src/refino48";
{
  const px = landX, pz = landZ;
  let carPose: any = null;
  outer: for (const ring of [14, 22, 32, 44, 60, 78, 104, 138, 180]) {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const pose = findSafeCarSpawn(collision, segs,
        px + Math.cos(a) * ring, pz + Math.sin(a) * ring, px, pz,
        (x, z) => heightAt(x, z) + 0.34);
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
      carPose = { ...pose, ring };
      break outer;
    }
  }
  console.log("\n== carro no pouso Carmo ==", carPose);
  if (carPose) {
    const cdx = carPose.x - px, cdz = carPose.z - pz;
    const cDist = Math.hypot(cdx, cdz);
    const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw);
    const dot = (cdx * fx + cdz * fz) / (cDist || 1);
    console.log(`carro dist=${cDist.toFixed(1)} dotFrente=${dot.toFixed(2)}`);
    if (cDist > 6 && cDist <= 42 && dot < 0.25) {
      const carYaw = Math.atan2(-cdx, -cdz);
      let diff = carYaw - camYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      const newYaw = camYaw + diff * 0.72;
      console.log(`camera gira: camYaw ${(camYaw * 180 / Math.PI).toFixed(1)}` +
        ` -> ${(newYaw * 180 / Math.PI).toFixed(1)}deg, frente=` +
        `(${(-Math.sin(newYaw)).toFixed(2)},${(-Math.cos(newYaw)).toFixed(2)})`);
    }
  }
}

// Frustum após giro p/ carro (camYaw -120,8°)
{
  const yaw2 = -120.8 * Math.PI / 180;
  const dir2 = [Math.sin(yaw2) * Math.cos(camPitch), Math.sin(camPitch),
    Math.cos(yaw2) * Math.cos(camPitch)];
  const cam2 = [landX + dir2[0] * 16, focusY + dir2[1] * 16,
    landZ + dir2[2] * 16];
  const fwd2 = [-dir2[0], -dir2[1], -dir2[2]];
  // right = normalize(cross(fwd, up0))
  let right2 = [fwd2[2] * 0 - 0 * 1, 0, 0];
  right2 = [fwd2[1] * 0 - fwd2[2] * 1, fwd2[2] * 0 - fwd2[0] * 0,
    fwd2[0] * 1 - fwd2[1] * 0];
  const rl2 = Math.hypot(right2[0], right2[2]) || 1;
  right2 = [right2[0] / rl2, 0, right2[2] / rl2];
  const up2 = [right2[1] * fwd2[2] - right2[2] * fwd2[1],
    right2[2] * fwd2[0] - right2[0] * fwd2[2],
    right2[0] * fwd2[1] - right2[1] * fwd2[0]];
  console.log(`\n== frustum pos-giro camera=(${cam2.map((v) =>
    v.toFixed(1)).join(",")}) frente=(${fwd2[0].toFixed(2)},${fwd2[2].toFixed(2)}) ` +
    `direita=(${right2[0].toFixed(2)},${right2[2].toFixed(2)}) ==`);
  const rows2: any[] = [];
  for (const tri of tris) {
    const c = [0, 1, 2].map((i) =>
      (tri.p[0][i] + tri.p[1][i] + tri.p[2][i]) / 3);
    const rel = [c[0] - cam2[0], c[1] - cam2[1], c[2] - cam2[2]];
    const zc = rel[0] * fwd2[0] + rel[1] * fwd2[1] + rel[2] * fwd2[2];
    if (zc < 1 || zc > 300) continue;
    const xc = rel[0] * right2[0] + rel[2] * right2[2];
    const yc = rel[0] * up2[0] + rel[1] * up2[1] + rel[2] * up2[2];
    const ndcY = yc / (zc * tanV);
    const ndcX = xc / (zc * tanV * 16 / 9);
    const ndcXp = xc / (zc * tanV * 9 / 16);
    if (Math.abs(ndcY) > 1 || Math.abs(ndcX) > 1) continue;
    const green = greenAt(c[0], c[2]);
    rows2.push({ surf: tri.surf, c, zc, ndcX, ndcXp, ndcY,
      area: triAreaXZ(tri.p), gap: c[1] - heightAt(c[0], c[2]),
      maxVertGap: Math.max(...tri.p.map(gapAt)),
      green: green ? `${green.kind}:${green.name}` : null });
  }
  const cob = rows2.filter((r) => r.surf === "cobble");
  console.log(`cobble na frustum: ${cob.length}, sobre verde: ` +
    `${cob.filter((r) => r.green).length}`);
  for (const r of cob.filter((r) => r.green || r.gap > 0.5)
      .sort((a, b) => a.zc - b.zc)) {
    console.log(`dist=${r.zc.toFixed(0)}m ndc=(${r.ndcX.toFixed(2)},` +
      `${r.ndcY.toFixed(2)}) retratoX=${r.ndcXp.toFixed(2)} ` +
      `centro=(${r.c[0].toFixed(1)},${r.c[1].toFixed(2)},${r.c[2].toFixed(1)}) ` +
      `area=${r.area.toFixed(1)} gap=${r.gap.toFixed(2)} ` +
      `maxVertGap=${r.maxVertGap.toFixed(2)} verde=${r.green}`);
  }
  // resumo por superfície sobre verde na frustum
  for (const surf of ["cobble", "walk", "asphalt", "apron", "path"]) {
    const list = rows2.filter((r) => r.surf === surf && r.green);
    if (list.length) console.log(`${surf} sobre verde na frustum: ` +
      `${list.length} tris ${list.reduce((s, r) => s + r.area, 0).toFixed(0)}m2 ` +
      `gapMax=${Math.max(...list.map((r) => r.maxVertGap)).toFixed(2)}`);
  }
}

// Peça identificada: via de acesso 315268831, perfil e saia
{
  const road = world.roads.find((r: any) => r.id === 315268831);
  console.log("\n== acesso Carmo perfil ==");
  for (const p of roadGradePoints(road, heightAt)) {
    console.log(`(${p.x.toFixed(1)},${p.z.toFixed(1)}) greide=${p.y.toFixed(2)} ` +
      `terreno=${heightAt(p.x, p.z).toFixed(2)} desvio=${(p.y - heightAt(p.x, p.z)).toFixed(2)}`);
  }
  // desvio global do greide (todas as vias)
  let above = 0, aboveArea = 0, maxAbove = 0, n = 0;
  for (const r of world.roads) {
    for (const p of roadGradePoints(r, heightAt)) {
      n++;
      const dev = p.y - heightAt(p.x, p.z);
      if (dev > 0.35) above++;
      if (dev > maxAbove) maxAbove = dev;
    }
  }
  console.log(`pontos de greide=${n} desvio>0.35: ${above} ` +
    `(${100 * above / n}%) maxDesvio=${maxAbove.toFixed(2)}`);
}
{
  const rows: any[] = [];
  for (const r of world.roads) {
    for (const p of roadGradePoints(r, heightAt)) {
      const dev = p.y - heightAt(p.x, p.z);
      if (dev > 0.8) rows.push({ id: r.id, kind: r.kind, name: r.name,
        x: p.x, z: p.z, dev });
    }
  }
  rows.sort((a, b) => b.dev - a.dev);
  console.log(`\n== desvio greide >0.8: ${rows.length} pontos ==`);
  for (const r of rows.slice(0, 15))
    console.log(`${r.id} ${r.kind} ${JSON.stringify(r.name)} ` +
      `(${r.x.toFixed(0)},${r.z.toFixed(0)}) desvio=${r.dev.toFixed(2)}`);
}

// Simulação: teto assimétrico de desvio do greide (+0,28 / -1,2)
{
  const variant = (road: any, capAbove: number, capBelow = -1.2) => {
    const raw: any[] = [];
    let travelled = 0;
    for (let i = 0; i < road.points.length - 1; i++) {
      const a = road.points[i], b = road.points[i + 1];
      const dx = b[0] - a[0], dz = b[2] - a[2];
      const length = Math.hypot(dx, dz);
      if (length < 0.05) continue;
      const steps = Math.max(1, Math.ceil(length / 6));
      for (let step = i === 0 ? 0 : 1; step <= steps; step++) {
        const d = (step / steps) * length;
        const x = a[0] + (dx / length) * d;
        const z = a[2] + (dz / length) * d;
        raw.push({ x, z, y: heightAt(x, z), travelled: travelled + d });
      }
      travelled += length;
    }
    if (raw.length < 2) return raw;
    const terrain = raw.map((p) => p.y);
    for (let pass = 0; pass < 3; pass++) {
      const prev = raw.map((p) => p.y);
      for (let i = 0; i < raw.length; i++) {
        let sum = 0, weight = 0;
        const kernel = [1, 2, 3, 2, 1];
        for (let k = -2; k <= 2; k++) {
          const j = Math.min(raw.length - 1, Math.max(0, i + k));
          sum += prev[j] * kernel[k + 2];
          weight += kernel[k + 2];
        }
        raw[i].y = sum / weight;
      }
    }
    const slopePass = () => {
      for (let i = 1; i < raw.length; i++) {
        const stepLen = Math.max(0.3, raw[i].travelled - raw[i - 1].travelled);
        const maxDy = 0.35 * stepLen;
        raw[i].y = Math.min(raw[i - 1].y + maxDy,
          Math.max(raw[i - 1].y - maxDy, raw[i].y));
      }
      for (let i = raw.length - 2; i >= 0; i--) {
        const stepLen = Math.max(0.3, raw[i + 1].travelled - raw[i].travelled);
        const maxDy = 0.35 * stepLen;
        raw[i].y = Math.min(raw[i + 1].y + maxDy,
          Math.max(raw[i + 1].y - maxDy, raw[i].y));
      }
    };
    slopePass();
    raw.forEach((p, i) => {
      p.y = Math.min(terrain[i] + capAbove,
        Math.max(terrain[i] + capBelow, p.y));
    });
    slopePass();
    // reaplica tetos (placa suspensa/enterrada não volta)
    raw.forEach((p, i) => {
      p.y = Math.min(terrain[i] + capAbove,
        Math.max(terrain[i] + capBelow, p.y));
    });
    return raw;
  };
  for (const [cap, capB] of [[0.15, -0.3], [0.12, -0.3], [0.1, -0.2]] as const) {
    let changed = 0, n = 0, maxDev = -9, maxSlope = 0, slopeOver = 0;
    for (const r of world.roads) {
      const before = roadGradePoints(r, heightAt);
      const after = variant(r, cap, capB);
      after.forEach((p, i) => {
        n++;
        if (Math.abs(p.y - before[i].y) > 0.01) changed++;
        maxDev = Math.max(maxDev, p.y - heightAt(p.x, p.z));
        if (i > 0) {
          const sl = Math.abs(p.y - after[i - 1].y) /
            Math.max(0.3, p.travelled - after[i - 1].travelled);
          maxSlope = Math.max(maxSlope, sl);
          if (sl > 0.35) slopeOver++;
        }
      });
    }
    const access = variant(
      world.roads.find((r: any) => r.id === 315268831), cap, capB);
    console.log(`cap=[${capB},+${cap}]: pontos alterados=${changed}/${n} ` +
      `maxDesvio=${maxDev.toFixed(2)} slopeMax=${maxSlope.toFixed(2)} ` +
      `trechosSlope>35%=${slopeOver} acessoDesvios=` +
      access.map((p) => (p.y - heightAt(p.x, p.z)).toFixed(2)).join(","));
  }
}

// ===== PROVA FINAL Refino 57 item 2 =====
// Peça: fita cobble da via de acesso 315268831 sobre o parque
// (trecho baixo x[376,403] z[445,478]), à direita no quadro do
// pouso "Carmo" após o giro p/ o carro. Antes (develop a26c70f):
// suspensa>0,5 m sobre verde = 7 tris / 85,5 m², vão máx vértice
// 0,94 m; frustum cobble sobre verde vão máx 0,94 m.
{
  const road = world.roads.find((r: any) => r.id === 315268831);
  const group = buildStreets([road], heightAt, world.buildings,
    { contextRoads: world.roads });
  let trisN = 0, suspArea = 0, greenArea = 0, maxVertGap = -9;
  let maxCentroidGap = -9;
  group.traverse((o: any) => {
    if (!o.isMesh || o.name !== "cobble") return;
    const pos = o.geometry.attributes.position;
    const idx = o.geometry.index.array;
    const v = (j: number): V => [pos.getX(j), pos.getY(j), pos.getZ(j)];
    for (let k = 0; k < idx.length; k += 3) {
      const tri: [V, V, V] = [v(idx[k]), v(idx[k + 1]), v(idx[k + 2])];
      const mx = (tri[0][0] + tri[1][0] + tri[2][0]) / 3;
      const my = (tri[0][1] + tri[1][1] + tri[2][1]) / 3;
      const mz = (tri[0][2] + tri[1][2] + tri[2][2]) / 3;
      if (!greenAt(mx, mz)) continue;
      trisN++;
      const area = triAreaXZ(tri);
      greenArea += area;
      const gap = my - heightAt(mx, mz);
      maxCentroidGap = Math.max(maxCentroidGap, gap);
      if (gap > 0.5) suspArea += area;
      maxVertGap = Math.max(maxVertGap, ...tri.map(gapAt));
    }
  });
  console.log(`\nPROVA acesso Carmo cobble sobre verde: tris=${trisN} ` +
    `area=${greenArea.toFixed(1)}m2 suspensa>0.5=${suspArea.toFixed(1)}m2 ` +
    `vaoMaxCentro=${maxCentroidGap.toFixed(2)} vaoMaxVertice=${maxVertGap.toFixed(2)}`);
  console.log(suspArea === 0
    ? "OK placa assentada: area suspensa >0,5 m = 0"
    : "FALHA: ainda ha area suspensa");
}
