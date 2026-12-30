/**
 * Refino 55 (itens 6/7) — prova executável sobre código+dado reais.
 * Roda os geradores de verdade (buildEnterables/buildInterior/
 * buildLandmarks46/interiorExit55/interiorCamera55) sobre
 * public/data/olinda-sitio-historico.json e afirma:
 *  6. Prefeitura (landmark genérico e POI público): zero mesh de
 *     planta de vaso; prompt de saída diz E + distância e a ação
 *     é sair (exceto balcão, que o prompt declara).
 *  7. Ribeira: overlay sem laje bege, contido na planta real,
 *     peças de chão assentadas no terreno (vão ≤0,3 m), viga sem
 *     enterrar; spawn ≥2 m do atendente; câmera de entrada dentro
 *     da planta (nunca atrás da porta).
 * Uso: ./node_modules/.bin/esbuild tools/refino55_probe.ts --bundle
 *   --platform=node --format=esm --outfile=/tmp/r55.mjs && node /tmp/r55.mjs
 */
import { readFileSync } from "node:fs";
import * as THREE from "three";
import {
  CollisionWorld, buildEnterables, buildInterior, pointInPolygon,
  interiorExit55, interiorCamera55,
} from "../src/gameplay";
import { buildLandmarks46 } from "../src/refino46";

// stub de canvas p/ createSign/createAvatar em Node
(globalThis as any).document = {
  createElement: () => ({
    width: 0, height: 0,
    getContext: () => new Proxy({
      measureText: (s: string) => ({ width: s.length * 18 }),
      createRadialGradient: () => ({ addColorStop() {} }),
      createLinearGradient: () => ({ addColorStop() {} }),
      getImageData: () => ({ data: new Uint8ClampedArray(4) }),
    }, { get: (o: any, k: string) => k in o ? o[k] : () => {},
      set: () => true }),
  }),
};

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

const collision = new CollisionWorld(world.buildings);
const enterables = buildEnterables(
  [...world.pois,
    ...world.landmarks.map((l: any) => ({ ...l, landmark: true }))],
  collision, world.roads, heightAt);
const byName = (n: string) =>
  enterables.filter((e) => e.place.name === n);

const PLANT_COLORS = new Set(["3f7040", "3e7d4f", "3d6038"]);
const plantMeshes = (grp: THREE.Group) => {
  let n = 0;
  grp.traverse((o: any) => {
    if (o.isMesh && PLANT_COLORS.has(
      o.material?.color?.getHexString?.())) n++;
  });
  return n;
};

// --- Item 6: planta removida + saída sinalizada -------------------
for (const name of ["Prefeitura de Olinda",
    "Prefeitura Municipal de Olinda"]) {
  const es = byName(name);
  check(es.length >= 1, `${name}: enterable existe (${es.length})`);
  for (const e of es) {
    const grp = buildInterior(e);
    check(plantMeshes(grp) === 0,
      `${name} (${e.kind}): 0 mesh de planta de vaso`);
    const sp = grp.userData.spawn;
    const d = Math.hypot(e.facade![0] - sp.x, e.facade![1] - sp.z);
    const exit = interiorExit55(d, false, name);
    console.log(`     spawn->porta ${d.toFixed(2)} m; prompt: ` +
      `"${exit.prompt}" botão "${exit.button}" ação ${exit.action}`);
    check(exit.prompt.includes("E") &&
      exit.prompt.includes(`${Math.round(d)} m`) &&
      exit.action === "sair",
      `${name}: prompt diz E + distância e E sai`);
  }
}
const counter = interiorExit55(9, true, "X");
check(counter.action === "balcao" &&
  counter.prompt.includes("E") && counter.prompt.includes("9 m"),
  `balcão: prompt declara E=balcão + distância da porta ` +
  `("${counter.prompt}")`);
const near = interiorExit55(1.3, false, "Mercado da Ribeira");
check(near.action === "sair" && near.prompt.includes("E"),
  `perto da porta: "${near.prompt}"`);

// --- Item 7: overlay contido/assentado + spawn/câmera -------------
const poi = world.pois.find((p: any) => p.name === "Mercado da Ribeira");
const marks = buildLandmarks46(world, heightAt);
marks.updateMatrixWorld(true);
const rows: any[] = [];
marks.traverse((o: any) => {
  if (!o.isMesh) return;
  const bb = new THREE.Box3().setFromObject(o);
  const c = bb.getCenter(new THREE.Vector3());
  if (Math.hypot(c.x - poi.x, c.z - poi.z) > 20) return;
  const corners = [[bb.min.x, bb.min.z], [bb.max.x, bb.min.z],
    [bb.min.x, bb.max.z], [bb.max.x, bb.max.z]];
  const terrMin = Math.min(...corners.map(([x, z]) => heightAt(x, z)));
  rows.push({ color: o.material?.color?.getHexString?.(), bb,
    gap: bb.min.y - terrMin });
});
for (const r of rows) {
  console.log(`     overlay ${r.color} x[${r.bb.min.x.toFixed(1)},` +
    `${r.bb.max.x.toFixed(1)}] z[${r.bb.min.z.toFixed(1)},` +
    `${r.bb.max.z.toFixed(1)}] y[${r.bb.min.y.toFixed(2)},` +
    `${r.bb.max.y.toFixed(2)}] vãoSobBase=${r.gap.toFixed(2)}`);
}
check(!rows.some((r) => r.color === "b8a888"),
  "Ribeira: sem laje bege de pátio (0xb8a888)");
const ground = rows.filter((r) =>
  ["b06a4e", "8a6a4a"].includes(r.color));
check(ground.length >= 3 && ground.every((r) => r.gap <= 0.3),
  `Ribeira: parede/bancas assentadas (vão máx ` +
  `${Math.max(...ground.map((r) => r.gap)).toFixed(2)} m ≤0,3)`);
const beam = rows.filter((r) => r.color === "f4efe2" &&
  r.bb.max.x - r.bb.min.x > 5);
check(beam.length === 1 &&
  beam[0].bb.max.y - beam[0].bb.min.y <= 0.6,
  `Ribeira: viga crema sem enterrar (altura ` +
  `${beam.length ? (beam[0].bb.max.y - beam[0].bb.min.y).toFixed(2) : "?"} m, era 2,10)`);
const extentX = Math.max(...rows.map((r) => r.bb.max.x)) -
  Math.min(...rows.map((r) => r.bb.min.x));
check(extentX <= 10,
  `Ribeira: overlay contido na planta (extensão X ` +
  `${extentX.toFixed(1)} m, era 26 m; planta x[-17,7,-10,0])`);

const rib = byName("Mercado da Ribeira")[0];
const grp = buildInterior(rib);
const sp = grp.userData.spawn, focal = grp.userData.focalPoint;
const spawnFocal = Math.hypot(sp.x - focal.x, sp.z - focal.z);
console.log(`     Ribeira spawn (${sp.x.toFixed(2)},${sp.z.toFixed(2)}) ` +
  `foco (${focal.x.toFixed(2)},${focal.z.toFixed(2)}) ` +
  `dist ${spawnFocal.toFixed(2)} m`);
check(spawnFocal >= 2,
  "Ribeira: spawn ≥2 m do atendente (era 0,21 m)");
const cam = interiorCamera55({
  polygon: rib.polygon, player: sp, focal, outward: rib.outward,
  obstacleRects: grp.userData.obstacleRects ?? [],
});
console.log(`     câmera entrada: ${JSON.stringify(cam)}`);
check(cam !== null && pointInPolygon(cam.x, cam.z, rib.polygon),
  "Ribeira: câmera de entrada dentro da planta (não atrás da porta)");
// Mesmo com foco degenerado antigo (atendente no spawn):
const camDeg = interiorCamera55({
  polygon: rib.polygon, player: sp, focal: sp, outward: rib.outward,
  obstacleRects: grp.userData.obstacleRects ?? [],
});
check(camDeg !== null && pointInPolygon(camDeg.x, camDeg.z, rib.polygon),
  "Ribeira: mesmo com foco degenerado, câmera fica dentro da planta");

console.log(`\n${checks - fails}/${checks} checks`);
process.exit(fails ? 1 : 0);
