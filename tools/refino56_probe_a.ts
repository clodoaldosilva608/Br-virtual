/**
 * Refino 56 frente A — calçadas flutuantes (Alto da Sé / Carmo).
 * Executa o gerador real (buildStreets) sobre
 * public/data/olinda-sitio-historico.json e mede, por área:
 *  - área de saia/talude (apron) íngreme >50° (métrica do Refino 55);
 *  - borda exposta suspensa: aresta de fronteira das fitas
 *    (pista/calçada/caminho/meio-fio/saia fundidas por coordenada)
 *    com vão >0,5 m sobre o terreno — a "ponta suspensa" visível,
 *    sem aterro encostando nela.
 * Uso: ./node_modules/.bin/esbuild tools/refino56_probe_a.ts --bundle
 *   --platform=node --format=esm --outfile=/tmp/r56a.mjs && node /tmp/r56a.mjs
 * DETAIL=1 lista os piores trechos (coordenadas/vão/comprimento).
 */
import { readFileSync } from "node:fs";
import { buildStreets } from "../src/streets";

// stub de canvas p/ texturas procedurais em Node (mesmo do r55)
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

const world = JSON.parse(readFileSync(
  `${process.cwd()}/public/data/olinda-sitio-historico.json`, "utf8"));
const t = world.terrain, g = t.grid;
const heightAt = (x: number, z: number) => {
  const fx = Math.min(1, Math.max(0,
    (x - t.minX) / (t.maxX - t.minX))) * (g - 1);
  const fy = Math.min(1, Math.max(0,
    (z - t.minZ) / (t.maxZ - t.minZ))) * (g - 1);
  const x0 = Math.min(g - 2, Math.floor(fx));
  const y0 = Math.min(g - 2, Math.floor(fy));
  const dx = fx - x0, dy = fy - y0, i = y0 * g + x0, H = t.heights;
  return H[i] * (1 - dx) * (1 - dy) + H[i + 1] * dx * (1 - dy) +
    H[i + g] * (1 - dx) * dy + H[i + g + 1] * dx * dy;
};

const group = buildStreets(world.roads, heightAt, world.buildings,
  { contextRoads: world.roads });

type V = [number, number, number];
interface Tri { surf: string; p: [V, V, V] }
const tris: Tri[] = [];
group.traverse((o: any) => {
  if (!o.isMesh) return;
  if (!["cobble", "asphalt", "path", "walk", "curb", "apron"]
    .includes(o.name)) return;
  const pos = o.geometry.attributes.position;
  const idx = o.geometry.index.array;
  const v = (i: number): V =>
    [pos.getX(i), pos.getY(i), pos.getZ(i)];
  for (let i = 0; i < idx.length; i += 3)
    tris.push({ surf: o.name, p: [v(idx[i]), v(idx[i + 1]), v(idx[i + 2])] });
});

// arestas de fronteira: usadas por 1 tri só (coordenada arredondada)
const key = (p: V) => p.map((c) => c.toFixed(2)).join(",");
const edgeCount = new Map<string, number>();
const edgeEnds = new Map<string, [V, V, string]>();
for (const tri of tris) {
  for (let e = 0; e < 3; e++) {
    const a = tri.p[e], b = tri.p[(e + 1) % 3];
    const ka = key(a), kb = key(b);
    const k = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
    edgeCount.set(k, (edgeCount.get(k) ?? 0) + 1);
    if (!edgeEnds.has(k)) edgeEnds.set(k, [a, b, tri.surf]);
  }
}

// cobertura: outra fita encostando no meio da aresta (saia com
// ponto médio divide a aresta; saia vertical projeta numa linha,
// por isso a prova é aresta-sobre-aresta, não ponto-no-triângulo)
const cell = 4, edgeGrid = new Map<string, number[]>();
const allEdges: { a: V; b: V; tri: number }[] = [];
tris.forEach((tri, i) => {
  for (let e = 0; e < 3; e++) {
    const a = tri.p[e], b = tri.p[(e + 1) % 3];
    const idx = allEdges.length;
    allEdges.push({ a, b, tri: i });
    const mx = (a[0] + b[0]) / 2, mz = (a[2] + b[2]) / 2;
    const k = `${Math.floor(mx / cell)},${Math.floor(mz / cell)}`;
    (edgeGrid.get(k) ?? edgeGrid.set(k, []).get(k)!).push(idx);
  }
});
const covered = (x: number, y: number, z: number): boolean => {
  const trisHit = new Set<number>();
  for (let gx = Math.floor(x / cell) - 1; gx <= Math.floor(x / cell) + 1; gx++)
  for (let gz = Math.floor(z / cell) - 1; gz <= Math.floor(z / cell) + 1; gz++)
  for (const idx of edgeGrid.get(`${gx},${gz}`) ?? []) {
    const { a, b, tri } = allEdges[idx];
    const vx = b[0] - a[0], vz = b[2] - a[2];
    const len2 = vx * vx + vz * vz;
    if (len2 < 1e-6) continue;
    const tt = ((x - a[0]) * vx + (z - a[2]) * vz) / len2;
    if (tt < -0.02 || tt > 1.02) continue;
    const px = a[0] + vx * tt, pz = a[2] + vz * tt;
    if (Math.hypot(x - px, z - pz) > 0.05) continue;
    if (Math.abs(a[1] + (b[1] - a[1]) * tt - y) > 0.4) continue;
    trisHit.add(tri);
    if (trisHit.size >= 2) return true;
  }
  return false;
};

const AREAS = [
  { name: "Alto da Sé", x: 57.4, z: -112.1, r: 100 },
  { name: "Carmo", x: 361.3, z: 375.3, r: 100 },
  { name: "Quatro Cantos", x: -32.6, z: 78.0, r: 100 },
];
const detail = process.env.DETAIL === "1";
console.log("streetStats", JSON.stringify(group.userData.streetStats));
// distância a planta/via: borda encostada em fachada não é ponta
// sobre verde; ponta suspensa de verdade tem céu/grama ao lado.
const segDist = (px: number, pz: number, a: number[], b: number[]) => {
  const vx = b[0] - a[0], vz = b[1] - a[1];
  const tt = Math.max(0, Math.min(1,
    ((px - a[0]) * vx + (pz - a[1]) * vz) / (vx * vx + vz * vz || 1)));
  return Math.hypot(px - a[0] - vx * tt, pz - a[1] - vz * tt);
};
const obstacleDist = (x: number, z: number) => {
  let m = 1e9;
  for (const b of world.buildings) {
    const poly = b.polygon;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      if (Math.abs(a[0] - x) > 30 || Math.abs(a[1] - z) > 30) continue;
      m = Math.min(m, segDist(x, z, a, poly[(i + 1) % poly.length]));
    }
  }
  return m;
};
const nearestRoad = (x: number, z: number) => {
  let best = "", bd = 1e9;
  for (const r of world.roads) {
    for (let i = 0; i < r.points.length - 1; i++) {
      const a = [r.points[i][0], r.points[i][2]];
      const b = [r.points[i + 1][0], r.points[i + 1][2]];
      if (Math.abs(a[0] - x) > 40 || Math.abs(a[1] - z) > 40) continue;
      const d = segDist(x, z, a, b);
      if (d < bd) { bd = d; best = `${r.name ?? "?"}(${r.kind}#${r.id})`; }
    }
  }
  return `${best}@${bd.toFixed(1)}m`;
};
let fails = 0, checks = 0;
const check = (c: boolean, msg: string) => {
  checks++;
  console.log(c ? "OK  " : "FAIL", msg);
  if (!c) fails++;
};

for (const area of AREAS) {
  const near = (x: number, z: number) =>
    Math.hypot(x - area.x, z - area.z) <= area.r;
  // saia íngreme >50°
  let steep = 0, steepMax = 0, apronArea = 0;
  let steepTalude = 0, steepArrimo = 0, steepCut = 0;
  const steepTris: { cx: number; cz: number; slope: number;
    area: number; topGap: number }[] = [];
  for (const tri of tris) {
    if (tri.surf !== "apron") continue;
    const cx = (tri.p[0][0] + tri.p[1][0] + tri.p[2][0]) / 3;
    const cz = (tri.p[0][2] + tri.p[1][2] + tri.p[2][2]) / 3;
    if (!near(cx, cz)) continue;
    const [a, b, c] = tri.p;
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx;
    const area3d = Math.hypot(nx, ny, nz) / 2;
    if (area3d < 1e-6) continue;
    apronArea += area3d;
    const slope = Math.acos(Math.min(1, Math.abs(ny) /
      Math.hypot(nx, ny, nz))) * 180 / Math.PI;
    if (slope > 50) { steep += area3d; steepMax = Math.max(steepMax, slope);
      // arrimo = parede quase vertical de propósito (saia de
      // contenção); corte = topo enterrado (terreno sobe);
      // talude íngreme = o residual que lê como cunha flutuante.
      const hi = tri.p.reduce((m, p) => p[1] > m[1] ? p : m);
      const topGap = hi[1] - heightAt(hi[0], hi[2]);
      // largura horizontal do tri (área projetada/comprimento):
      // parede de arrimo projeta ~0; talude projeta a faixa toda
      const proj = Math.abs(ny) / 2;
      const longest = Math.max(...[0, 1, 2].map((e) => {
        const p = tri.p[e], q = tri.p[(e + 1) % 3];
        return Math.hypot(p[0] - q[0], p[2] - q[2]);
      }));
      const width = longest > 0 ? 2 * proj / longest : 0;
      if (topGap <= 0.5) steepCut += area3d;
      else if (width < 0.35) steepArrimo += area3d;
      else steepTalude += area3d;
      steepTris.push({ cx, cz, slope, area: area3d,
        topGap: Math.max(...tri.p.map((p) => p[1] - heightAt(p[0], p[2]))) }); }
  }
  // borda exposta suspensa
  const exposed: { a: V; b: V; surf: string; gap: number; len: number }[] = [];
  for (const [k, n] of edgeCount) {
    if (n !== 1) continue;
    const [a, b, surf] = edgeEnds.get(k)!;
    const mx = (a[0] + b[0]) / 2, mz = (a[2] + b[2]) / 2;
    if (!near(mx, mz)) continue;
    const gapA = a[1] - heightAt(a[0], a[2]);
    const gapB = b[1] - heightAt(b[0], b[2]);
    const gap = Math.min(gapA, gapB);
    const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
    if (gap > 0.5 && len > 0.3 &&
        !covered(mx, (a[1] + b[1]) / 2, mz))
      exposed.push({ a, b, surf, gap: Math.max(gapA, gapB), len });
  }
  const expLen = exposed.reduce((s, e) => s + e.len, 0);
  const expMax = exposed.reduce((s, e) => Math.max(s, e.gap), 0);
  console.log(`\n${area.name} (r=${area.r} m): saia ${apronArea.toFixed(0)} m², ` +
    `íngreme>50° ${steep.toFixed(0)} m² (máx ${steepMax.toFixed(0)}°; ` +
    `talude ${steepTalude.toFixed(0)}, arrimo ${steepArrimo.toFixed(0)}, ` +
    `corte/enterrado ${steepCut.toFixed(0)}); ` +
    `borda exposta >0,5 m: ${exposed.length} arestas, ` +
    `${expLen.toFixed(1)} m, vão máx ${expMax.toFixed(2)} m`);
  if (detail) {
    steepTris.sort((p, q) => q.area - p.area);
    for (const s2 of steepTris.slice(0, 20))
      console.log(`  STEEP apron (${s2.cx.toFixed(1)},${s2.cz.toFixed(1)}) ` +
        `${s2.slope.toFixed(0)}° área=${s2.area.toFixed(1)} vãoTopo=${s2.topGap.toFixed(2)}`);
    exposed.sort((p, q) => q.gap * q.len - p.gap * p.len);
    for (const e of exposed.slice(0, 25)) {
      const mx = (e.a[0] + e.b[0]) / 2, mz = (e.a[2] + e.b[2]) / 2;
      console.log(`  ${e.surf} (${e.a[0].toFixed(1)},${e.a[2].toFixed(1)})->` +
        `(${e.b[0].toFixed(1)},${e.b[2].toFixed(1)}) len=${e.len.toFixed(1)} ` +
        `vão=${e.gap.toFixed(2)} y=${e.a[1].toFixed(1)}/${e.b[1].toFixed(1)} ` +
        `planta@${obstacleDist(mx, mz).toFixed(1)}m ${nearestRoad(mx, mz)}`);
    }
  }
  check(exposed.length === 0,
      `${area.name}: zero borda/ponta suspensa >0,5 m sem aterro`);
}

console.log(`\n${checks - fails}/${checks} checks`);
process.exit(fails ? 1 : 0);
