/**
 * Refino 56 (frente C) — porta do Mercado da Ribeira + prompts.
 * Prova executável sobre código+dado reais:
 *  1. Painéis pretos ao entrar: NÃO era a folha da porta (marcador
 *     a 0,14 m fora da fachada, 0% da frustum — parede interna
 *     oclui). Eram os 3 quadros escuros (moldura 0x4a3a28) + o
 *     letreiro azul-marinho flutuando no meio da sala, entre a
 *     câmera de entrada e o avatar: o layout comprimido da planta
 *     pequena (âncora deslocada + sU=0,28) punha du=5,58 a ~2,1 m
 *     da câmera — 18,5% (paisagem) a 30,5% (retrato) da tela só de
 *     moldura, +3,8–10,9% de letreiro (raycast da frustum).
 *     Correção: quadros/letreiro rentes à parede do fundo real.
 *     Aqui: cobertura na frustum de entrada = 0, peças rentes à
 *     aresta (≤0,55 m) na Ribeira e nas 40 menores plantas
 *     genéricas, câmera dentro da planta sem intersectar painel.
 *  2. Prompt externo com distância, como o interno.
 *  3. Telhados no spawn Quatro Cantos: prédios a ≤80 m, telhado
 *     full e impostor sem área >0,55 m fora da planta (beiral
 *     ≤0,44 m é o único avanço), e streaming sem full+impostor
 *     coexistindo no mesmo tile (boot no spawn + ida/volta).
 * Uso: ./node_modules/.bin/esbuild tools/refino56_probe_c.ts
 *   --bundle --platform=node --format=esm --outfile=/tmp/r56c.mjs
 *   && node /tmp/r56c.mjs
 */
import { readFileSync } from "node:fs";
import * as THREE from "three";
import {
  CollisionWorld, buildEnterables, buildInterior, pointInPolygon,
  interiorCamera55,
} from "../src/gameplay";
import { buildBuildings, buildBuildingVolumes } from "../src/buildings";
import { BuildingStream } from "../src/building-stream";
import { interactLabel47 } from "../src/refino47";

// stub de canvas p/ createSign/texturas em Node
(globalThis as any).document = {
  createElement: () => ({
    width: 0, height: 0,
    getContext: () => new Proxy({
      measureText: (s: string) => ({ width: s.length * 18 }),
      createRadialGradient: () => ({ addColorStop() {} }),
      createLinearGradient: () => ({ addColorStop() {} }),
      getImageData: (_x: number, _y: number, w = 256, h = 256) =>
        ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
      createImageData: (w = 256, h = 256) =>
        ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
    }, { get: (o: any, k: string) => k in o ? o[k] : () => {},
      set: () => true }),
  }),
};
(globalThis as any).requestAnimationFrame =
  (cb: () => void) => setTimeout(cb, 0);

let fails = 0, checks = 0;
const check = (c: boolean, msg: string) => {
  checks++;
  console.log(c ? "OK  " : "FAIL", msg);
  if (!c) fails++;
};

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
const distToEdge = (x: number, z: number, poly: [number, number][]) => {
  let d = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const tt = Math.max(0, Math.min(1,
      ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
    d = Math.min(d, Math.hypot(x - (a[0] + dx * tt), z - (a[1] + dz * tt)));
  }
  return d;
};

const collision = new CollisionWorld(world.buildings);
const enterables = buildEnterables(
  [...world.pois,
    ...world.landmarks.map((l: any) => ({ ...l, landmark: true }))],
  collision, world.roads, heightAt);
const rib = enterables.find((e) => e.place.name === "Mercado da Ribeira")!;
const grp = buildInterior(rib);
grp.updateMatrixWorld(true);
const spawn = grp.userData.spawn, focal = grp.userData.focalPoint;
const cam55 = interiorCamera55({
  polygon: rib.polygon, player: spawn, focal, outward: rib.outward,
  obstacleRects: grp.userData.obstacleRects ?? [],
})!;
const playerY = rib.physics.thresholdY;
console.log(`     Ribeira spawn (${spawn.x.toFixed(2)},${spawn.z.toFixed(2)}) ` +
  `câmera (${cam55.x.toFixed(2)},${cam55.z.toFixed(2)}) dist ${cam55.dist} m`);
check(pointInPolygon(cam55.x, cam55.z, rib.polygon),
  "Ribeira: câmera de entrada dentro da planta");

const meshes: any[] = [];
grp.traverse((o: any) => { if (o.isMesh) meshes.push(o); });
const isFrame = (m: any) =>
  m.material?.color?.getHexString?.() === "4a3a28";
// Letreiro: plano 3,4 m com textura (avatar também tem plano
// texturizado, bem menor — não confundir).
const isSign = (m: any) => !!m.material?.map &&
  m.geometry.type === "PlaneGeometry" &&
  (m.geometry.parameters?.width ?? 0) >= 3;
const frames = meshes.filter(isFrame);
const signs = meshes.filter(isSign);
check(frames.length === 3 && signs.length >= 1,
  `Ribeira: 3 quadros + letreiro existem (${frames.length}/${signs.length})`);
for (const m of [...frames, ...signs]) {
  const c = new THREE.Box3().setFromObject(m)
    .getCenter(new THREE.Vector3());
  const dEdge = distToEdge(c.x, c.z, rib.polygon);
  const dCam = Math.hypot(c.x - cam55.x, c.z - cam55.z);
  console.log(`     peça ${isFrame(m) ? "quadro" : "letreiro"} centro ` +
    `(${c.x.toFixed(2)},${c.z.toFixed(2)}) aresta=${dEdge.toFixed(2)} m ` +
    `câmera=${dCam.toFixed(2)} m`);
  check(dEdge <= 0.55,
    `Ribeira: ${isFrame(m) ? "quadro" : "letreiro"} rente à parede ` +
    `(${dEdge.toFixed(2)} m da aresta; era ~3,5 m, meio da sala)`);
  const behind = (c.x - cam55.x) * (spawn.x - cam55.x) +
    (c.z - cam55.z) * (spawn.z - cam55.z) < 0;
  check(behind,
    "Ribeira: peça atrás da câmera de entrada, não entre ela e o avatar");
}

// Cobertura da frustum de entrada (raycast em grade, como render).
function coverage(camPos: THREE.Vector3, look: THREE.Vector3,
  aspect: number): Map<string, number> {
  const camera = new THREE.PerspectiveCamera(55, aspect, 0.05, 8000);
  camera.position.copy(camPos); camera.lookAt(look);
  camera.updateMatrixWorld(true); camera.updateProjectionMatrix();
  const ray = new THREE.Raycaster();
  const counts = new Map<string, number>();
  const NX = 96, NY = 54;
  for (let iy = 0; iy < NY; iy++) for (let ix = 0; ix < NX; ix++) {
    ray.setFromCamera(new THREE.Vector2(
      (ix + 0.5) / NX * 2 - 1, 1 - (iy + 0.5) / NY * 2), camera);
    const hits = ray.intersectObjects(meshes, false);
    if (!hits.length) continue;
    const h = hits[0] as any;
    const key = isFrame(h.object) ? "quadro"
      : isSign(h.object) ? "letreiro"
      : h.object.material?.color?.getHexString?.() ?? "?";
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  for (const [k, n] of counts) counts.set(k, n / (NX * NY) * 100);
  return counts;
}
const entryCam = new THREE.Vector3(cam55.x, playerY + 2.6, cam55.z);
const look = new THREE.Vector3(
  spawn.x + (focal.x - spawn.x) * 0.45, playerY + 1.25,
  spawn.z + (focal.z - spawn.z) * 0.45);
for (const [label, aspect] of [["retrato 9:16", 9 / 16],
    ["paisagem 16:9", 16 / 9]] as const) {
  const cov = coverage(entryCam, look, aspect);
  const panelPct = (cov.get("quadro") ?? 0) + (cov.get("letreiro") ?? 0);
  const top = [...cov.entries()].sort((a, b) => b[1] - a[1])
    .slice(0, 4).map(([k, v]) => `${k} ${v.toFixed(1)}%`).join(", ");
  console.log(`     frustum ${label}: ${top}`);
  check(panelPct < 1,
    `Ribeira ${label}: quadros+letreiro ${panelPct.toFixed(1)}% da tela ` +
    `(era 41,4% retrato / 22,1% paisagem)`);
}
// Marcador da porta some dentro do interior (main).
const mainSrc = readFileSync(`${process.cwd()}/src/main.ts`, "utf8");
check(mainSrc.includes("doorMarkers.visible = !inside"),
  "main: marcador da porta oculto dentro do interior");

// Generalidade: 40 menores plantas genéricas, quadro/letreiro
// sempre rentes à aresta (nunca flutuando no meio da sala).
const area = (poly: [number, number][]) => Math.abs(poly.reduce(
  (s, p, i) => s + p[0] * poly[(i + 1) % poly.length][1] -
    poly[(i + 1) % poly.length][0] * p[1], 0)) / 2;
const smallGeneric = enterables
  .filter((e) => !e.commerceInterior?.eligible &&
    !e.publicInterior?.eligible)
  .sort((a, b) => area(a.polygon) - area(b.polygon)).slice(0, 40);
let worstFlush = 0, decorCount = 0;
for (const e of smallGeneric) {
  const gi = buildInterior(e);
  gi.updateMatrixWorld(true);
  gi.traverse((o: any) => {
    if (!o.isMesh || !(isFrame(o) || isSign(o))) return;
    decorCount++;
    const c = new THREE.Box3().setFromObject(o)
      .getCenter(new THREE.Vector3());
    worstFlush = Math.max(worstFlush, distToEdge(c.x, c.z, e.polygon));
  });
}
check(decorCount > 0 && worstFlush <= 0.55,
  `40 menores plantas genéricas: ${decorCount} quadros/letreiros, ` +
  `pior distância à aresta ${worstFlush.toFixed(2)} m ≤0,55`);

// --- Prompt externo com distância ---------------------------------
const p3 = interactLabel47({ doorName: "Mercado da Ribeira",
  doorDistM: 3.2, carDistM: 9, nearCar: false });
const p6 = interactLabel47({ doorName: "Mercado da Ribeira",
  doorDistM: 4.2, carDistM: 3, nearCar: true });
const pFar = interactLabel47({ doorName: "Mercado da Ribeira",
  doorDistM: 18, carDistM: 99, nearCar: false });
console.log(`     prompt 3 m: "${p3.prompt}"; 4 m: "${p6.prompt}"; ` +
  `18 m: "${pFar.prompt}"`);
check(p3.prompt.includes("porta a 3 m") && p3.target === "porta",
  "prompt externo ≤7 m mostra distância (porta a 3 m)");
check(p6.prompt.includes("porta a 4 m") && p6.target === "porta",
  "prompt externo com carro perto mantém porta + distância");
check(pFar.prompt.includes("18 m"),
  "prompt externo longe mantém distância (18 m)");

// --- Telhados no spawn Quatro Cantos ------------------------------
const qc = world.landmarks.find((p: any) => p.name === "Quatro Cantos");
const cent = (b: any): [number, number] => [
  b.polygon.reduce((s: number, p: any) => s + p[0], 0) / b.polygon.length,
  b.polygon.reduce((s: number, p: any) => s + p[1], 0) / b.polygon.length];
const near = world.buildings.filter((b: any) => {
  const [cx, cz] = cent(b);
  return Math.hypot(cx - qc.x, cz - qc.z) <= 80;
});
function outsideArea(mesh: THREE.Mesh, poly: [number, number][]) {
  const geo = mesh.geometry as THREE.BufferGeometry;
  const pos = geo.attributes.position, idx = geo.index;
  const triCount = idx ? idx.count / 3 : pos.count / 3;
  let area55 = 0, maxVert = 0;
  const v = (i: number) => [pos.getX(i), pos.getY(i), pos.getZ(i)];
  for (let ti = 0; ti < triCount; ti++) {
    const ids = idx
      ? [idx.getX(ti * 3), idx.getX(ti * 3 + 1), idx.getX(ti * 3 + 2)]
      : [ti * 3, ti * 3 + 1, ti * 3 + 2];
    const [a, b, c] = ids.map(v);
    for (const p of [a, b, c]) {
      if (!pointInPolygon(p[0], p[2], poly))
        maxVert = Math.max(maxVert, distToEdge(p[0], p[2], poly));
    }
    const area3d = 0.5 * Math.hypot(
      (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]),
      (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]),
      (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
    const N = 8; let out = 0, tot = 0;
    for (let i = 0; i < N; i++) for (let j = 0; j < N - i; j++) {
      const w0 = (i + 0.5) / N, w1 = (j + 0.5) / N;
      if (w0 + w1 >= 1) continue;
      const w2 = 1 - w0 - w1;
      const x = a[0] * w0 + b[0] * w1 + c[0] * w2;
      const z = a[2] * w0 + b[2] * w1 + c[2] * w2;
      tot++;
      if (!pointInPolygon(x, z, poly) && distToEdge(x, z, poly) > 0.55) out++;
    }
    if (tot) area55 += area3d * out / tot;
  }
  return { area55, maxVert };
}
let fullArea55 = 0, impArea55 = 0, fullMaxVert = 0, impMaxVert = 0;
for (const b of near) {
  const gb = buildBuildings([b], world.roads, heightAt);
  gb.traverse((o: any) => {
    if (o.isMesh && o.name === "roofs") {
      const r = outsideArea(o, b.polygon);
      fullArea55 += r.area55;
      fullMaxVert = Math.max(fullMaxVert, r.maxVert);
    }
  });
  const r = outsideArea(buildBuildingVolumes([b], heightAt), b.polygon);
  impArea55 += r.area55;
  impMaxVert = Math.max(impMaxVert, r.maxVert);
}
console.log(`     Quatro Cantos ≤80 m: ${near.length} prédios; full ` +
  `área>0,55m fora=${fullArea55.toFixed(2)} m² vértice máx ` +
  `${fullMaxVert.toFixed(2)} m; impostor área=${impArea55.toFixed(2)} m² ` +
  `vértice máx ${impMaxVert.toFixed(2)} m`);
check(fullArea55 === 0 && fullMaxVert <= 0.45,
  "spawn: telhado full contido (só beiral ≤0,44 m fora da planta)");
check(impArea55 === 0 && impMaxVert <= 0.05,
  "spawn: impostor contido na planta (sem telhado vazando)");

// Streaming: full e impostor nunca coexistem no mesmo tile.
const visibleByTile = new Map<string, Set<any>>();
const fakeTileWorld: any = {
  removeObjects(objs: any[]) {
    for (const set of visibleByTile.values())
      for (const o of objs) set.delete(o);
  },
  addDirect(tx: number, tz: number, items: { object: any }[]) {
    const key = `${tx},${tz}`;
    if (!visibleByTile.has(key)) visibleByTile.set(key, new Set());
    for (const it of items) visibleByTile.get(key)!.add(it.object);
  },
};
const stream = new BuildingStream(fakeTileWorld, world.roads, heightAt, {
  fullRadius: 340, downgradeRadius: 660, batchSize: 90,
});
stream.addBuildings(near);
const duplicateTiles = () => [...visibleByTile.entries()]
  .filter(([, set]) => {
    const names = [...set].map((o) => o.name as string);
    return names.some((n) => n.startsWith("volumes")) &&
      names.some((n) => n === "walls" || n === "roofs");
  }).map(([k]) => k);
await stream.buildNear(new THREE.Vector3(qc.x, qc.y, qc.z), 900, () => {});
console.log(`     stream boot: ${JSON.stringify(stream.stats())} ` +
  `tiles visíveis=${[...visibleByTile.entries()]
    .map(([k, s]) => `${k}:[${[...s].map((o) => o.name).join(",")}]`)
    .join(" ")}`);
check(duplicateTiles().length === 0,
  "spawn: nenhum tile com full+impostor ao mesmo tempo (boot)");
// Ida (downgrade p/ impostor) e volta (upgrade p/ full).
for (const focus of [new THREE.Vector3(qc.x + 2500, 0, qc.z + 2500),
    new THREE.Vector3(qc.x, qc.y, qc.z)]) {
  for (let i = 0; i < 40; i++) stream.update(focus, 0, 500);
  check(duplicateTiles().length === 0,
    `stream foco (${focus.x.toFixed(0)},${focus.z.toFixed(0)}): ` +
    `sem full+impostor coexistindo`);
}
console.log(`     stream final: ${JSON.stringify(stream.stats())}`);

console.log(`\n${checks - fails}/${checks} checks`);
process.exit(fails ? 1 : 0);
