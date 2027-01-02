/**
 * Refino 58 frente B — Carmo: canto triangular marrom/oliva no
 * canto inferior direito do screenshot do preview Refino 57
 * (qualidade mínima, manhã 10h, pouso por busca "Carmo").
 * Reproduz pouso/câmeras da sonda 57b (inicial yaw -4,2° e
 * pós-giro p/ carro -120,8°, pitch 0,32, dist 16 m, FOV 55),
 * projeta TODAS as superfícies de buildStreets (com cor de
 * vértice) e enumera o que cai no canto inferior direito
 * (NDC x>0,25, y<-0,25) em 16:9 e 9:16, com vão contra
 * heightAt, contra a malha triangular do terreno (célula 13 m,
 * diagonal b-d do PlaneGeometry) e contra a folha do parque
 * (heightAt+0,28, buildAreas). Depois mede a saia/talude
 * (apron) da via de acesso 315268831 trecho a trecho:
 * avanço, queda, inclinação, vão da borda e área visível
 * acima da folha do gramado. Uso:
 *   ./node_modules/.bin/esbuild tools/refino58_probe_b.ts --bundle
 *     --platform=node --format=esm --outfile=/tmp/r58b.mjs
 *   node /tmp/r58b.mjs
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

import { sunDirectionFor } from "../src/daylight";

// Malha visual do terreno: PlaneGeometry(gridX-1, gridY-1 seg),
// vértice (col,row) em (minX+col*cellX, heights[row*gx+col],
// minZ+row*cellZ); tris da célula (a,b,d),(b,c,d) com
// a=(x0,z0) b=(x0,z1) c=(x1,z1) d=(x1,z0) — diagonal b-d.
const cellX = (t.maxX - t.minX) / (gx - 1);
const cellZ = (t.maxZ - t.minZ) / (gy - 1);
const meshY = (x: number, z: number) => {
  const fx = Math.min(gx - 1.001, Math.max(0, (x - t.minX) / cellX));
  const fz = Math.min(gy - 1.001, Math.max(0, (z - t.minZ) / cellZ));
  const ix = Math.floor(fx), iz = Math.floor(fz);
  const dx = fx - ix, dz = fz - iz, i = iz * gx + ix, H = t.heights;
  const a = H[i], b = H[i + gx], c = H[i + gx + 1], d = H[i + 1];
  // tri (a,b,d): dx+dz<=1 ; tri (b,c,d): resto
  return dx + dz <= 1
    ? a + (d - a) * dx + (b - a) * dz
    : c + (b - c) * (1 - dx) + (d - c) * (1 - dz);
};
// Folha da área (buildAreas): célula 6 m, y=heightAt+lift,
// park lift=0,26+5*0,004=0,28. Aproximação: heightAt+0,28
// (interp. linear em 6 m difere do bilinear por cm).
const PARK_LIFT = 0.28;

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

// buildStreets em fatias como o boot (sonda 57b), região do pouso
const boot = world.landmarks.find((l: any) => l.name === "Quatro Cantos");
const distBoot = (x: number, z: number) => Math.hypot(x - boot.x, z - boot.z);
const roadsByDistance = [...world.roads].sort((a: any, b: any) =>
  Math.min(...a.points.map((p: any) => distBoot(p[0], p[2]))) -
  Math.min(...b.points.map((p: any) => distBoot(p[0], p[2]))));
type V = [number, number, number];
interface Tri { surf: string; p: [V, V, V]; col: [number, number, number][] }
const cx0 = 390, cz0 = 440;
const tris: Tri[] = [];
const BATCH = 90;
for (let i = 0; i < roadsByDistance.length; i += BATCH) {
  const slice = roadsByDistance.slice(i, i + BATCH);
  const touches = slice.some((r: any) => r.points.some((p: any) =>
    Math.hypot(p[0] - cx0, p[2] - cz0) < 240));
  if (!touches) continue;
  const group = buildStreets(slice, heightAt, world.buildings,
    { contextRoads: world.roads });
  group.traverse((o: any) => {
    if (!o.isMesh) return;
    const pos = o.geometry.attributes.position;
    const colA = o.geometry.attributes.color;
    const idx = o.geometry.index?.array;
    if (!idx) return;
    const v = (j: number): V => [pos.getX(j), pos.getY(j), pos.getZ(j)];
    const c = (j: number): [number, number, number] => colA
      ? [colA.getX(j), colA.getY(j), colA.getZ(j)] : [1, 1, 1];
    for (let k = 0; k < idx.length; k += 3) {
      const tri: [V, V, V] = [v(idx[k]), v(idx[k + 1]), v(idx[k + 2])];
      const mx = (tri[0][0] + tri[1][0] + tri[2][0]) / 3;
      const mz = (tri[0][2] + tri[1][2] + tri[2][2]) / 3;
      if (Math.hypot(mx - cx0, mz - cz0) > 220) continue;
      tris.push({ surf: o.name, p: tri,
        col: [c(idx[k]), c(idx[k + 1]), c(idx[k + 2])] });
    }
  });
}
console.log(`tris na região: ${tris.length} ` +
  [...new Set(tris.map((x) => x.surf))].map((s) =>
    `${s}=${tris.filter((x) => x.surf === s).length}`).join(" "));

// Pouso/câmeras da sonda 57b (busca "Carmo", fallback fora da
// fachada; giro p/ carro -120,8°). Qualidade mínima não muda
// geometria perto do pouso (só raios LOD/pixelRatio/sombra:
// ruas são camada "mid", raio 500 m no toque degrau 3).
const landX = 374.8642228352021, landZ = 411.1265533096932;
const camPitch = 0.32, camDist = 16;
const focusY = heightAt(landX, landZ) + 0.5 + 1.75;
const tanV = Math.tan(55 * Math.PI / 360);
const sun = sunDirectionFor(new Date(2026, 11, 31), 10, true);
console.log(`sol 10h: elev=${sun.elevationDeg.toFixed(1)}deg ` +
  `dir=(${sun.direction.x.toFixed(2)},${sun.direction.y.toFixed(2)},` +
  `${sun.direction.z.toFixed(2)}) pouso=(${landX.toFixed(1)},${landZ.toFixed(1)}) ` +
  `focusY=${focusY.toFixed(2)}`);

interface Cam { name: string; yawDeg: number }
const cams: Cam[] = [
  { name: "inicial", yawDeg: -4.2 },
  { name: "pos-giro-carro", yawDeg: -120.8 },
];
const project = (cam: Cam) => {
  const yaw = cam.yawDeg * Math.PI / 180;
  const dir = [Math.sin(yaw) * Math.cos(camPitch), Math.sin(camPitch),
    Math.cos(yaw) * Math.cos(camPitch)];
  const eye = [landX + dir[0] * camDist, focusY + dir[1] * camDist,
    landZ + dir[2] * camDist];
  const fwd = [-dir[0], -dir[1], -dir[2]];
  // right = normalize(cross(fwd, up0)) — sinal conferido:
  // fwd=(0,0,-1) -> right=(1,0,0).
  let right = [-fwd[2], 0, fwd[0]];
  const rl = Math.hypot(right[0], right[2]) || 1;
  right = [right[0] / rl, 0, right[2] / rl];
  const up = [right[1] * fwd[2] - right[2] * fwd[1],
    right[2] * fwd[0] - right[0] * fwd[2],
    right[0] * fwd[1] - right[1] * fwd[0]];
  const toNdc = (p: V, aspect: number): [number, number, number] => {
    const rel = [p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]];
    const zc = rel[0] * fwd[0] + rel[1] * fwd[1] + rel[2] * fwd[2];
    const xc = rel[0] * right[0] + rel[1] * right[1] + rel[2] * right[2];
    const yc = rel[0] * up[0] + rel[1] * up[1] + rel[2] * up[2];
    return [xc / (zc * tanV * aspect), yc / (zc * tanV), zc];
  };
  return { eye, fwd, right, toNdc };
};
// área de tela (fração) do tri recortado ao NDC [-1,1]^2
const screenFrac = (pts: [number, number][]): number => {
  let poly = pts;
  const clips: [(p: [number, number]) => boolean,
    (a: [number, number], b: [number, number]) => [number, number]][] = [
    [(p) => p[0] >= -1, (a, b) => { const s = (-1 - a[0]) / (b[0] - a[0] || 1);
      return [-1, a[1] + (b[1] - a[1]) * s]; }],
    [(p) => p[0] <= 1, (a, b) => { const s = (1 - a[0]) / (b[0] - a[0] || 1);
      return [1, a[1] + (b[1] - a[1]) * s]; }],
    [(p) => p[1] >= -1, (a, b) => { const s = (-1 - a[1]) / (b[1] - a[1] || 1);
      return [a[0] + (b[0] - a[0]) * s, -1]; }],
    [(p) => p[1] <= 1, (a, b) => { const s = (1 - a[1]) / (b[1] - a[1] || 1);
      return [a[0] + (b[0] - a[0]) * s, 1]; }],
  ];
  for (const [inside, cut] of clips) {
    const next: [number, number][] = [];
    for (let i = 0; i < poly.length; i++) {
      const cur = poly[i], prev = poly[(i + poly.length - 1) % poly.length];
      if (inside(cur)) {
        if (!inside(prev)) next.push(cut(prev, cur));
        next.push(cur);
      } else if (inside(prev)) next.push(cut(prev, cur));
    }
    poly = next;
    if (!poly.length) return 0;
  }
  let twice = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    twice += p[0] * q[1] - q[0] * p[1];
  }
  return Math.abs(twice) / 2 / 4;
};
const triNormal = (p: [V, V, V]): V => {
  const u = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]];
  const w = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
  const n: V = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2],
    u[0] * w[1] - u[1] * w[0]];
  const l = Math.hypot(...n) || 1;
  const s = n[1] < 0 ? -1 : 1; // DoubleSide: normal p/ cima
  return [n[0] / l * s, Math.abs(n[1]) / l, n[2] / l * s];
};

for (const cam of cams) {
  const { eye, toNdc } = project(cam);
  console.log(`\n== câmera ${cam.name} yaw=${cam.yawDeg} ` +
    `olho=(${eye.map((v) => v.toFixed(1)).join(",")}) ==`);
  for (const [label, aspect] of [["16:9", 16 / 9], ["9:16", 9 / 16]] as const) {
    const rows: any[] = [];
    for (const tri of tris) {
      const ndc = tri.p.map((p) => toNdc(p, aspect));
      if (ndc.some((q) => q[2] < 1.5)) continue;
      const frac = screenFrac(ndc.map((q) => [q[0], q[1]] as [number, number]));
      if (frac <= 0) continue;
      const c: V = [0, 1, 2].map((i) =>
        (tri.p[0][i] + tri.p[1][i] + tri.p[2][i]) / 3) as V;
      const cn = toNdc(c, aspect);
      // canto inferior direito: centroide ou vértice na região
      const inCorner = (q: [number, number, number]) =>
        q[0] > 0.25 && q[1] < -0.25 && q[0] < 1.3 && q[1] > -1.3;
      if (!inCorner(cn) && !ndc.some(inCorner)) continue;
      const n = triNormal(tri.p);
      const slopeDeg = Math.acos(Math.min(1, n[1])) * 180 / Math.PI;
      const sunDot = n[0] * sun.direction.x + n[1] * sun.direction.y +
        n[2] * sun.direction.z;
      const gaps = tri.p.map((p) => p[1] - heightAt(p[0], p[2]));
      const meshGaps = tri.p.map((p) => p[1] - meshY(p[0], p[2]));
      const green = greenAt(c[0], c[2]);
      rows.push({ tri, frac, c, cn, dist: cn[2], slopeDeg, sunDot, n,
        gaps, meshGaps, green: green ? `${green.kind}:${green.name}` : null,
        colAvg: [0, 1, 2].map((i) =>
          (tri.col[0][i] + tri.col[1][i] + tri.col[2][i]) / 3) });
    }
    rows.sort((a, b) => b.frac - a.frac);
    console.log(`-- ${label}: ${rows.length} tris tocando canto inf. direito; ` +
      `área de tela por superfície: ` +
      [...new Set(rows.map((r) => r.tri.surf))].map((s) =>
        `${s}=${(rows.filter((r) => r.tri.surf === s)
          .reduce((sum, r) => sum + r.frac, 0) * 100).toFixed(2)}%`).join(" "));
    for (const r of rows.slice(0, 18)) {
      console.log(`  ${r.tri.surf} tela=${(r.frac * 100).toFixed(2)}% ` +
        `ndcC=(${r.cn[0].toFixed(2)},${r.cn[1].toFixed(2)}) dist=${r.dist.toFixed(0)}m ` +
        `centro=(${r.c[0].toFixed(1)},${r.c[1].toFixed(2)},${r.c[2].toFixed(1)}) ` +
        `incl=${r.slopeDeg.toFixed(0)}deg n=(${r.n.map((v: number) => v.toFixed(2)).join(",")}) ` +
        `sol=${r.sunDot.toFixed(2)} corV=(${r.colAvg.map((v: number) => v.toFixed(2)).join(",")}) ` +
        `vaoH=[${r.gaps.map((v: number) => v.toFixed(2)).join(",")}] ` +
        `vaoMalha=[${r.meshGaps.map((v: number) => v.toFixed(2)).join(",")}] ` +
        `verde=${r.green} verts=${r.tri.p.map((p: V) =>
          `(${p[0].toFixed(1)},${p[1].toFixed(2)},${p[2].toFixed(1)})`).join(" ")}`);
    }
  }
}

// --- apron/cobble no quadro inteiro (16:9), por área de tela ---
for (const cam of cams) {
  const { toNdc } = project(cam);
  for (const surf of ["apron", "cobble", "walk", "curb"]) {
    const rows: any[] = [];
    for (const tri of tris) {
      if (tri.surf !== surf) continue;
      const ndc = tri.p.map((p) => toNdc(p, 16 / 9));
      if (ndc.some((q) => q[2] < 1.5)) continue;
      const frac = screenFrac(ndc.map((q) => [q[0], q[1]] as [number, number]));
      if (frac <= 0.0002) continue;
      const c: V = [0, 1, 2].map((i) =>
        (tri.p[0][i] + tri.p[1][i] + tri.p[2][i]) / 3) as V;
      const cn = toNdc(c, 16 / 9);
      const n = triNormal(tri.p);
      const slopeDeg = Math.acos(Math.min(1, n[1])) * 180 / Math.PI;
      const sunDot = n[0] * sun.direction.x + n[1] * sun.direction.y +
        n[2] * sun.direction.z;
      const gaps = tri.p.map((p) => p[1] - heightAt(p[0], p[2]));
      const green = greenAt(c[0], c[2]);
      rows.push({ tri, frac, c, cn, dist: cn[2], slopeDeg, sunDot, n, gaps,
        green: green ? `${green.kind}:${green.name}` : null,
        colAvg: [0, 1, 2].map((i) =>
          (tri.col[0][i] + tri.col[1][i] + tri.col[2][i]) / 3) });
    }
    rows.sort((a, b) => b.frac - a.frac);
    const tot = rows.reduce((s, r) => s + r.frac, 0);
    const steep = rows.filter((r) => r.slopeDeg > 35)
      .reduce((s, r) => s + r.frac, 0);
    console.log(`\n== ${cam.name} ${surf} 16:9: tela=${(tot * 100).toFixed(2)}% ` +
      `inclin>35deg=${(steep * 100).toFixed(2)}% tris=${rows.length} ==`);
    for (const r of rows.slice(0, surf === "apron" ? 16 : 6)) {
      console.log(`  tela=${(r.frac * 100).toFixed(2)}% ` +
        `ndcC=(${r.cn[0].toFixed(2)},${r.cn[1].toFixed(2)}) dist=${r.dist.toFixed(0)}m ` +
        `centro=(${r.c[0].toFixed(1)},${r.c[1].toFixed(2)},${r.c[2].toFixed(1)}) ` +
        `incl=${r.slopeDeg.toFixed(0)}deg n=(${r.n.map((v: number) => v.toFixed(2)).join(",")}) ` +
        `sol=${r.sunDot.toFixed(2)} corV=(${r.colAvg.map((v: number) => v.toFixed(2)).join(",")}) ` +
        `vaoH=[${r.gaps.map((v: number) => v.toFixed(2)).join(",")}] verde=${r.green} ` +
        `verts=${r.tri.p.map((p: V) =>
          `(${p[0].toFixed(1)},${p[1].toFixed(2)},${p[2].toFixed(1)})`).join(" ")}`);
    }
  }
}

// --- saia/talude da via de acesso 315268831, isolada ---
{
  const road = world.roads.find((r: any) => r.id === 315268831);
  const group = buildStreets([road], heightAt, world.buildings,
    { contextRoads: world.roads });
  const { toNdc } = project(cams[1]); // pós-giro
  const rows: any[] = [];
  group.traverse((o: any) => {
    if (!o.isMesh) return;
    const pos = o.geometry.attributes.position;
    const colA = o.geometry.attributes.color;
    const idx = o.geometry.index.array;
    const v = (j: number): V => [pos.getX(j), pos.getY(j), pos.getZ(j)];
    for (let k = 0; k < idx.length; k += 3) {
      const tri: [V, V, V] = [v(idx[k]), v(idx[k + 1]), v(idx[k + 2])];
      const c: V = [0, 1, 2].map((i) =>
        (tri[0][i] + tri[1][i] + tri[2][i]) / 3) as V;
      const n = triNormal(tri);
      const slopeDeg = Math.acos(Math.min(1, n[1])) * 180 / Math.PI;
      const gaps = tri.map((p) => p[1] - heightAt(p[0], p[2]));
      const ndc = tri.map((p) => toNdc(p, 16 / 9));
      const frac = ndc.some((q) => q[2] < 1.5) ? 0
        : screenFrac(ndc.map((q) => [q[0], q[1]] as [number, number]));
      const areaXZ = Math.abs(
        (tri[1][0] - tri[0][0]) * (tri[2][2] - tri[0][2]) -
        (tri[2][0] - tri[0][0]) * (tri[1][2] - tri[0][2])) / 2;
      rows.push({ surf: o.name, tri, c, slopeDeg, gaps, frac, areaXZ, n,
        sunDot: n[0] * sun.direction.x + n[1] * sun.direction.y +
          n[2] * sun.direction.z,
        colAvg: [0, 1, 2].map((i) =>
          ([colA.getX, colA.getY, colA.getZ][i].call(colA, idx[k]) +
           [colA.getX, colA.getY, colA.getZ][i].call(colA, idx[k + 1]) +
           [colA.getX, colA.getY, colA.getZ][i].call(colA, idx[k + 2])) / 3),
        green: !!greenAt(c[0], c[2]) });
    }
  });
  const apron = rows.filter((r) => r.surf === "apron");
  const cobble = rows.filter((r) => r.surf === "cobble");
  const west = apron.filter((r) => r.n[0] < -0.2);
  const stat = (list: any[]) => ({
    tris: list.length,
    areaXZ: list.reduce((s, r) => s + r.areaXZ, 0),
    screen: list.reduce((s, r) => s + r.frac, 0),
    steepScreen: list.filter((r) => r.slopeDeg > 35)
      .reduce((s, r) => s + r.frac, 0),
    maxSlope: Math.max(0, ...list.map((r) => r.slopeDeg)),
    maxGap: Math.max(-9, ...list.flatMap((r) => r.gaps)),
  });
  console.log(`\n== acesso 315268831 isolado ==`);
  for (const [label, list] of [["cobble", cobble], ["apron", apron],
      ["apron-oeste(n.x<-0.2)", west]] as const) {
    const s = stat(list as any[]);
    console.log(`${label}: tris=${s.tris} areaXZ=${s.areaXZ.toFixed(1)}m2 ` +
      `telaPosGiro=${(s.screen * 100).toFixed(2)}% ` +
      `telaIncl>35=${(s.steepScreen * 100).toFixed(2)}% ` +
      `inclMax=${s.maxSlope.toFixed(0)}deg vaoVertMax=${s.maxGap.toFixed(2)}`);
  }
  // avanço do talude oeste: distância horizontal borda->pé por tri
  // (vértice de maior vão = borda; menor vão = pé enterrado)
  console.log("-- apron oeste por tri (ordenado z) --");
  for (const r of [...west].sort((a, b) => a.c[2] - b.c[2])) {
    const hi = r.tri[r.gaps.indexOf(Math.max(...r.gaps))];
    const lo = r.tri[r.gaps.indexOf(Math.min(...r.gaps))];
    const ext = Math.hypot(hi[0] - lo[0], hi[2] - lo[2]);
    console.log(`  centro=(${r.c[0].toFixed(1)},${r.c[1].toFixed(2)},${r.c[2].toFixed(1)}) ` +
      `incl=${r.slopeDeg.toFixed(0)}deg sol=${r.sunDot.toFixed(2)} ` +
      `vaoBorda=${Math.max(...r.gaps).toFixed(2)} ` +
      `acimaGrama=${(Math.max(...r.gaps) - PARK_LIFT).toFixed(2)} ` +
      `ext~${ext.toFixed(2)}m tela=${(r.frac * 100).toFixed(2)}% ` +
      `corV=(${r.colAvg.map((v: number) => v.toFixed(2)).join(",")}) verde=${r.green}`);
  }
  // cor estimada (sRGB aprox): textura path #a08d6c × material
  // 0x9aa07e × cor de vértice média do apron oeste
  if (west.length) {
    const col = [0, 1, 2].map((i) =>
      west.reduce((s, r) => s + r.colAvg[i], 0) / west.length);
    const tex = [0xa0 / 255, 0x8d / 255, 0x6c / 255];
    const mat = [0x9a / 255, 0xa0 / 255, 0x7e / 255];
    const est = [0, 1, 2].map((i) => tex[i] * mat[i] * col[i]);
    console.log(`corV media apron-oeste=(${col.map((v) => v.toFixed(2)).join(",")}) ` +
      `cor estimada sRGB=(${est.map((v) => v.toFixed(2)).join(",")}) ` +
      `grama parque base=(0.36,0.52,0.31)`);
  }
}

// --- impacto global: todas as vias em fatias de 90 (boot) ---
{
  let totTris = 0, apronTris = 0, apronArea = 0, steepArea = 0;
  let apronAreaGreen = 0;
  const bySurf: Record<string, number> = {};
  for (let i = 0; i < roadsByDistance.length; i += BATCH) {
    const slice = roadsByDistance.slice(i, i + BATCH);
    const group = buildStreets(slice, heightAt, world.buildings,
      { contextRoads: world.roads });
    group.traverse((o: any) => {
      if (!o.isMesh) return;
      const pos = o.geometry.attributes.position;
      const idx = o.geometry.index.array;
      const v = (j: number): V => [pos.getX(j), pos.getY(j), pos.getZ(j)];
      bySurf[o.name] = (bySurf[o.name] ?? 0) + idx.length / 3;
      totTris += idx.length / 3;
      if (o.name !== "apron") return;
      for (let k = 0; k < idx.length; k += 3) {
        const tri: [V, V, V] = [v(idx[k]), v(idx[k + 1]), v(idx[k + 2])];
        apronTris++;
        const areaXZ = Math.abs(
          (tri[1][0] - tri[0][0]) * (tri[2][2] - tri[0][2]) -
          (tri[2][0] - tri[0][0]) * (tri[1][2] - tri[0][2])) / 2;
        apronArea += areaXZ;
        const n = triNormal(tri);
        const slopeDeg = Math.acos(Math.min(1, n[1])) * 180 / Math.PI;
        if (slopeDeg > 35) steepArea += areaXZ;
        const mx = (tri[0][0] + tri[1][0] + tri[2][0]) / 3;
        const mz = (tri[0][2] + tri[1][2] + tri[2][2]) / 3;
        if (greenAt(mx, mz)) apronAreaGreen += areaXZ;
      }
    });
  }
  console.log(`\n== global ruas: tris=${totTris} ` +
    Object.entries(bySurf).map(([k, v]) => `${k}=${v}`).join(" ") +
    `\napron: tris=${apronTris} areaXZ=${apronArea.toFixed(0)}m2 ` +
    `incl>35=${steepArea.toFixed(0)}m2 sobreVerde=${apronAreaGreen.toFixed(0)}m2`);
}

// ===== PROVA FINAL Refino 58 frente B =====
// Peça: talude (apron) oeste da via de acesso 315268831 sobre a
// Praça da Abolição, à direita no quadro pós-giro (NDC x
// 0,41–0,90, y -0,19–0,10 em 16:9; em retrato o acesso sai do
// quadro e o canto inferior direito é o cobble do primeiro
// plano da câmera inicial). Antes (e011eb6): avanço 0,65–1,5 m
// no primeiro plano, inclinação 26–38°, tela incl>35° 0,42%,
// cor estimada (0,32,0,29,0,17) marrom/oliva na sombra da
// manhã (sol 0,55–0,72). Correção em streets.ts: avanço
// 3,2×(vão+0,25) e tom gramado no talude (arrimo intacto).
{
  const road = world.roads.find((r: any) => r.id === 315268831);
  const group = buildStreets([road], heightAt, world.buildings,
    { contextRoads: world.roads });
  const { toNdc } = project(cams[1]);
  let steepScreen = 0, apronScreen = 0, maxSlope = 0;
  const colSum = [0, 0, 0]; let colN = 0;
  group.traverse((o: any) => {
    if (!o.isMesh || o.name !== "apron") return;
    const pos = o.geometry.attributes.position;
    const colA = o.geometry.attributes.color;
    const idx = o.geometry.index.array;
    const v = (j: number): V => [pos.getX(j), pos.getY(j), pos.getZ(j)];
    for (let k = 0; k < idx.length; k += 3) {
      const tri: [V, V, V] = [v(idx[k]), v(idx[k + 1]), v(idx[k + 2])];
      const n = triNormal(tri);
      const slopeDeg = Math.acos(Math.min(1, n[1])) * 180 / Math.PI;
      maxSlope = Math.max(maxSlope, slopeDeg);
      const ndc = tri.map((p) => toNdc(p, 16 / 9));
      const frac = ndc.some((q) => q[2] < 1.5) ? 0
        : screenFrac(ndc.map((q) => [q[0], q[1]] as [number, number]));
      apronScreen += frac;
      if (slopeDeg > 35) steepScreen += frac;
      if (n[0] < -0.2) {
        colN++;
        colSum[0] += (colA.getX(idx[k]) + colA.getX(idx[k + 1]) +
          colA.getX(idx[k + 2])) / 3;
        colSum[1] += (colA.getY(idx[k]) + colA.getY(idx[k + 1]) +
          colA.getY(idx[k + 2])) / 3;
        colSum[2] += (colA.getZ(idx[k]) + colA.getZ(idx[k + 1]) +
          colA.getZ(idx[k + 2])) / 3;
      }
    }
  });
  const col = colSum.map((v) => v / Math.max(1, colN));
  const est = [0xa0 / 255 * 0x9a / 255 * col[0],
    0x8d / 255 * 0xa0 / 255 * col[1], 0x6c / 255 * 0x7e / 255 * col[2]];
  console.log(`\nPROVA acesso Carmo apron: tela=${(apronScreen * 100).toFixed(2)}% ` +
    `telaIncl>35=${(steepScreen * 100).toFixed(2)}% inclMax=${maxSlope.toFixed(0)}deg ` +
    `corEstimada=(${est.map((v) => v.toFixed(2)).join(",")})`);
  const ok = steepScreen === 0 && est[1] > est[0] * 1.15;
  console.log(ok
    ? "OK talude deitado e gramado: sem tela íngreme, verde domina"
    : "FALHA: talude ainda íngreme ou marrom");
}
