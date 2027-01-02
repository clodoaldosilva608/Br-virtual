/**
 * Refino 56 frente B — árvores desproporcionais (Encruzilhada +
 * palmeira sem teto). Sonda executável: monta o mundo como o boot
 * (base + orla + eixo, dedupe, terreno do eixo, fatias ordenadas
 * pela distância ao foco Quatro Cantos) e mede as instâncias
 * reais de buildVegetation: posição, distância à via e ao pouso,
 * copa e topo. Uso:
 *   ./node_modules/.bin/esbuild tools/refino56_probe_b.ts --bundle
 *     --platform=node --format=esm --outfile=/tmp/r56b.mjs
 *   node /tmp/r56b.mjs
 */
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { buildVegetation } from "../src/streets";

// stub de canvas p/ texturas procedurais em Node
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

const boot = world.landmarks.find((l: any) => l.name === "Quatro Cantos");
const distBoot = (x: number, z: number) => Math.hypot(x - boot.x, z - boot.z);
const roadsByDistance = [...world.roads].sort((a: any, b: any) =>
  Math.min(...a.points.map((p: any) => distBoot(p[0], p[2]))) -
  Math.min(...b.points.map((p: any) => distBoot(p[0], p[2]))));
const areasByDistance = [...world.areas].sort((a: any, b: any) => {
  const ca = centroid2(a.polygon), cb = centroid2(b.polygon);
  return distBoot(ca[0], ca[1]) - distBoot(cb[0], cb[1]);
});

interface TreeRow {
  kind: string; x: number; y: number; z: number;
  sx: number; sy: number; sz: number;
  copaX: number; copaZ: number; topo: number; baseCopa: number;
}
const rows: TreeRow[] = [];
const sigs = new Map<string, number>();
const collect = (grp: THREE.Group) => {
  grp.traverse((o: any) => {
    if (!o.isInstancedMesh) return;
    o.geometry.computeBoundingBox();
    const bb = o.geometry.boundingBox as THREE.Box3;
    const w = bb.max.x - bb.min.x, h = bb.max.y - bb.min.y,
      d = bb.max.z - bb.min.z;
    const sig = `${w.toFixed(2)}x${h.toFixed(2)}x${d.toFixed(2)}` +
      ` y[${bb.min.y.toFixed(2)},${bb.max.y.toFixed(2)}] ${o.name || "-"}`;
    sigs.set(sig, (sigs.get(sig) ?? 0) + o.count);
    // copa larga: caixa ~6x4,5x6 com base ~2,4; palmeira: caixa
    // ~8,4 larga com base alta (~5,9); mangue: ~7,5x3,6 base ~2,8
    let kind = "";
    if (w > 5.5 && w < 6.6 && bb.min.y > 2 && bb.min.y < 2.8) kind = "copa";
    else if (w > 7.2 && bb.min.y > 5) kind = "palmeira";
    else if (w > 6.6 && w <= 7.2 && bb.min.y > 2.4) kind = "mangue";
    if (!kind) return;
    const m = new THREE.Matrix4(), p = new THREE.Vector3(),
      q = new THREE.Quaternion(), s = new THREE.Vector3();
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, m);
      m.decompose(p, q, s);
      rows.push({
        kind, x: p.x, y: p.y, z: p.z, sx: s.x, sy: s.y, sz: s.z,
        copaX: w * s.x, copaZ: d * s.z,
        // topo/base relativos ao terreno (inclui spot.y e o
        // levantamento da copa do Refino 56)
        topo: p.y - heightAt(p.x, p.z) + bb.max.y * s.y,
        baseCopa: p.y - heightAt(p.x, p.z) + bb.min.y * s.y,
      });
    }
  });
};

const areaBatch = Math.max(16, Math.ceil(world.areas.length / 28));
for (let i = 0; i < areasByDistance.length; i += areaBatch) {
  collect(buildVegetation(areasByDistance.slice(i, i + areaBatch),
    heightAt, world.buildings, world.roads, { streetTrees: false }));
}
for (let i = 0; i < roadsByDistance.length; i += 90) {
  collect(buildVegetation([], heightAt, world.buildings,
    roadsByDistance.slice(i, i + 90),
    { streetTrees: true, contextRoads: world.roads }));
}

console.log("assinaturas instanciadas:");
for (const [sig, n] of [...sigs].sort((a, b) => b[1] - a[1])) {
  console.log(`  ${sig}  n=${n}`);
}
console.log(`árvores medidas: ${rows.length} ` +
  `(copa ${rows.filter((r) => r.kind === "copa").length}, ` +
  `palmeira ${rows.filter((r) => r.kind === "palmeira").length}, ` +
  `mangue ${rows.filter((r) => r.kind === "mangue").length})`);

// distância à borda da via mais próxima (eixo − meia largura)
const roadEdgeDist = (x: number, z: number) => {
  let best = Infinity, name = "";
  for (const r of world.roads) {
    for (let i = 0; i < r.points.length - 1; i++) {
      const a = r.points[i], b = r.points[i + 1];
      if (Math.abs(a[0] - x) > 60 && Math.abs(b[0] - x) > 60) continue;
      if (Math.abs(a[2] - z) > 60 && Math.abs(b[2] - z) > 60) continue;
      const dx = b[0] - a[0], dz = b[2] - a[2];
      const len2 = dx * dx + dz * dz || 1;
      const tt = Math.min(1, Math.max(0,
        ((x - a[0]) * dx + (z - a[2]) * dz) / len2));
      const dist = Math.hypot(x - (a[0] + dx * tt), z - (a[2] + dz * tt))
        - r.width / 2;
      if (dist < best) { best = dist; name = r.name ?? r.kind; }
    }
  }
  return { dist: best, name };
};

const enc = world.landmarks.find((l: any) => l.name === "Encruzilhada");
const largo = world.pois.find((p: any) => p.name === "Largo da Encruzilhada");
console.log(`\nEncruzilhada pouso (${enc.x},${enc.z}) ` +
  `Largo (${largo.x},${largo.z})`);
const near = rows
  .map((r) => ({ ...r, dPouso: Math.hypot(r.x - enc.x, r.z - enc.z) }))
  .filter((r) => r.dPouso <= 120)
  .sort((a, b) => b.copaX * b.copaZ - a.copaX * a.copaZ);
console.log(`árvores a ≤120 m do pouso: ${near.length}`);
for (const r of near.slice(0, 25)) {
  const edge = roadEdgeDist(r.x, r.z);
  console.log(
    `  ${r.kind} (${r.x.toFixed(1)},${r.z.toFixed(1)}) ` +
    `dPouso=${r.dPouso.toFixed(1)}m bordaVia=${edge.dist.toFixed(2)}m` +
    `(${edge.name}) escala=(${r.sx.toFixed(2)},${r.sy.toFixed(2)},${r.sz.toFixed(2)}) ` +
    `copa=${r.copaX.toFixed(2)}x${r.copaZ.toFixed(2)}m topo=${r.topo.toFixed(2)}m ` +
    `baseCopa=${r.baseCopa.toFixed(2)}m`);
}
const maxOf = (list: TreeRow[], f: (r: TreeRow) => number) =>
  list.length ? Math.max(...list.map(f)) : 0;
console.log(`\nEncruzilhada ≤120 m: copa máx ` +
  `${maxOf(near, (r) => Math.max(r.copaX, r.copaZ)).toFixed(2)} m, ` +
  `topo máx ${maxOf(near, (r) => r.topo).toFixed(2)} m`);
for (const radius of [40, 60, 80]) {
  const l = near.filter((r) => r.dPouso <= radius);
  console.log(`  ≤${radius} m: n=${l.length} copa máx ` +
    `${maxOf(l, (r) => Math.max(r.copaX, r.copaZ)).toFixed(2)} m ` +
    `topo máx ${maxOf(l, (r) => r.topo).toFixed(2)} m`);
}

// Praia dos Milagres: área beach com esse nome
const beach = world.areas.find((a: any) =>
  a.kind === "beach" && a.name === "Praia dos Milagres");
const [bcx, bcz] = centroid2(beach.polygon);
console.log(`\nPraia dos Milagres centroide (${bcx.toFixed(1)},${bcz.toFixed(1)})`);
const palms = rows.filter((r) => r.kind === "palmeira");
const palmsMil = palms
  .map((r) => ({ ...r, d: Math.hypot(r.x - bcx, r.z - bcz) }))
  .filter((r) => r.d <= 250)
  .sort((a, b) => Math.max(b.copaX, b.copaZ) - Math.max(a.copaX, a.copaZ));
console.log(`palmeiras a ≤250 m de Milagres: ${palmsMil.length}`);
for (const r of palmsMil.slice(0, 10)) {
  console.log(
    `  palmeira (${r.x.toFixed(1)},${r.z.toFixed(1)}) d=${r.d.toFixed(1)}m ` +
    `escala=(${r.sx.toFixed(2)},${r.sy.toFixed(2)},${r.sz.toFixed(2)}) ` +
    `copa=${r.copaX.toFixed(2)}x${r.copaZ.toFixed(2)}m topo=${r.topo.toFixed(2)}m`);
}
const palmGlobal = [...palms].sort((a, b) =>
  Math.max(b.copaX, b.copaZ) - Math.max(a.copaX, a.copaZ));
console.log(`palmeiras global: n=${palms.length} copa máx ` +
  `${maxOf(palms, (r) => Math.max(r.copaX, r.copaZ)).toFixed(2)} m ` +
  `topo máx ${maxOf(palms, (r) => r.topo).toFixed(2)} m`);
for (const r of palmGlobal.slice(0, 5)) {
  console.log(
    `  global (${r.x.toFixed(1)},${r.z.toFixed(1)}) ` +
    `copa=${r.copaX.toFixed(2)}x${r.copaZ.toFixed(2)}m topo=${r.topo.toFixed(2)}m`);
}
const copaGlobal = rows.filter((r) => r.kind === "copa");
console.log(`copa larga global: n=${copaGlobal.length} copa máx ` +
  `${maxOf(copaGlobal, (r) => Math.max(r.copaX, r.copaZ)).toFixed(2)} m ` +
  `topo máx ${maxOf(copaGlobal, (r) => r.topo).toFixed(2)} m`);
const mangGlobal = rows.filter((r) => r.kind === "mangue");
console.log(`mangue global: n=${mangGlobal.length} copa máx ` +
  `${maxOf(mangGlobal, (r) => Math.max(r.copaX, r.copaZ)).toFixed(2)} m ` +
  `topo máx ${maxOf(mangGlobal, (r) => r.topo).toFixed(2)} m`);

// --- Checks do Refino 56 frente B ---------------------------------
// Antes (Refino 55, mesma sonda; topo rel. ao terreno):
// Encruzilhada ≤120 m copa máx 6,05 m/topo 7,92 m, ≤60 m
// 5,56/6,54, calçada toda no teto 4,83/5,95; Milagres
// palmeira 11,43×11,86 m/topo 13,77 m; global palmeira copa
// 11,86/topo 13,93, copa larga 6,77/7,92.
let fails = 0, checks = 0;
const check = (c: boolean, msg: string) => {
  checks++;
  console.log(c ? "OK  " : "FAIL", msg);
  if (!c) fails++;
};
const near60 = near.filter((r) => r.dPouso <= 60);
check(near.length >= 25,
  `Encruzilhada ≤120 m segue arborizada (n=${near.length}, era 29)`);
check(maxOf(near, (r) => Math.max(r.copaX, r.copaZ)) <= 5.35 &&
  maxOf(near, (r) => r.topo) <= 7.10,
  `Encruzilhada ≤120 m: copa máx ` +
  `${maxOf(near, (r) => Math.max(r.copaX, r.copaZ)).toFixed(2)} m ≤5,35, ` +
  `topo máx ${maxOf(near, (r) => r.topo).toFixed(2)} m ≤7,10 (era 6,05/7,92)`);
check(maxOf(near60, (r) => Math.max(r.copaX, r.copaZ)) <= 4.30 &&
  maxOf(near60, (r) => r.topo) <= 6.40,
  `Encruzilhada ≤60 m: copa máx ` +
  `${maxOf(near60, (r) => Math.max(r.copaX, r.copaZ)).toFixed(2)} m ≤4,30, ` +
  `topo máx ${maxOf(near60, (r) => r.topo).toFixed(2)} m ≤6,40 (era 5,56/6,54)`);
check(maxOf(copaGlobal, (r) => Math.max(r.copaX, r.copaZ)) <= 5.35 &&
  maxOf(copaGlobal, (r) => r.topo) <= 7.25,
  `copa larga global: copa ≤5,35 m e topo ≤7,25 m (era 6,77/7,92)`);
check(palmsMil.length >= 2,
  `Milagres segue com palmeiras (n=${palmsMil.length} a ≤250 m, era 3)`);
check(maxOf(palmsMil, (r) => Math.max(r.copaX, r.copaZ)) <= 7.95 &&
  maxOf(palmsMil, (r) => r.topo) <= 10.20,
  `Milagres: palmeira copa máx ` +
  `${maxOf(palmsMil, (r) => Math.max(r.copaX, r.copaZ)).toFixed(2)} m ≤7,95, ` +
  `topo máx ${maxOf(palmsMil, (r) => r.topo).toFixed(2)} m ≤10,20 ` +
  `(era 11,86/13,77)`);
check(maxOf(palms, (r) => Math.max(r.copaX, r.copaZ)) <= 7.95 &&
  maxOf(palms, (r) => r.topo) <= 10.20,
  `palmeira global: copa ≤7,95 m e topo ≤10,20 m (era 11,86/13,93)`);
check(maxOf(mangGlobal, (r) => Math.max(r.copaX, r.copaZ)) <= 6.90 &&
  maxOf(mangGlobal, (r) => r.topo) <= 6.30,
  `mangue global: copa ≤6,90 m e topo ≤6,30 m`);
console.log(`\n${checks - fails}/${checks} checks`);
process.exit(fails ? 1 : 0);
