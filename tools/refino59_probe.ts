/**
 * Refino 59 — sonda do bloco de frevo sobre o dado real.
 * Uso:
 *   ./node_modules/.bin/esbuild tools/refino59_probe.ts --bundle
 *     --platform=node --format=esm --outfile=/tmp/r59.mjs
 *   node /tmp/r59.mjs
 * Prova: percurso sobre via real perto dos Quatro Cantos,
 * tetos de agentes/draw calls, janela 16h–19h (fora dela a
 * cidade é normal), acionamento manual e nível de som por
 * distância. Som em si só nasce com gesto (ambience.toggle),
 * aqui só o nível que alimenta a síntese.
 */
import { readFileSync } from "node:fs";
import { buildFrevo } from "../src/frevo";
import {
  FREVO_CAPS59, frevoLevel59, frevoWindow59,
} from "../src/refino59";

const world = JSON.parse(readFileSync(
  `${process.cwd()}/public/data/olinda-sitio-historico.json`, "utf8"));
const anchor = world.landmarks.find(
  (l: { name: string }) => l.name === "Quatro Cantos") ??
  world.landmarks[0];
console.log("âncora:", anchor.name, anchor.x, anchor.z);

let fails = 0;
const check = (ok: boolean, msg: string): void => {
  console.log(ok ? "OK  " : "FAIL", msg);
  if (!ok) fails++;
};

const frevo = buildFrevo(world.roads, () => 0,
  { x: anchor.x, z: anchor.z });
console.log("counts:", frevo.counts);
check(frevo.counts.routeLength >= 70,
  `percurso sobre via real: ${frevo.counts.routeLength} m`);
check(frevo.counts.folioes <= FREVO_CAPS59.folioes &&
  frevo.counts.bonecos <= FREVO_CAPS59.bonecos,
  "agentes dentro dos tetos declarados");
check(frevo.group.children.length <= FREVO_CAPS59.drawCalls,
  `draw calls do bloco: ${frevo.group.children.length}`);

// Janela declarada: fora dela, sem acionamento, não há bloco.
check(!frevoWindow59(10) && frevoWindow59(16.5) &&
  frevoWindow59(18.9) && !frevoWindow59(19.5),
  "janela 16h–19h declarada");
let state = frevo.update(0.05, 10, 100, anchor.x, anchor.z);
check(!state.active && !frevo.group.visible,
  "10h sem acionamento: cidade normal, bloco invisível");
state = frevo.update(0.05, 17, 100, anchor.x, anchor.z);
check(state.active && frevo.group.visible,
  "17h: bloco na rua e visível no foco");
check(state.distance < 160,
  `centro do bloco a ${state.distance.toFixed(0)} m da âncora`);

// O bloco anda pela via (centro se move com o tempo).
const first = { x: state.centerX, z: state.centerZ };
for (let i = 0; i < 600; i++) {
  state = frevo.update(0.05, 17, 100 + i * 0.05, anchor.x, anchor.z);
}
const moved = Math.hypot(
  state.centerX - first.x, state.centerZ - first.z);
check(moved > 5, `bloco desfilou ${moved.toFixed(1)} m em 30 s`);

// Acionamento manual vence a janela nos dois sentidos.
frevo.setForced(true);
check(frevo.update(0.05, 10, 200, anchor.x, anchor.z).active,
  "acionado no painel: bloco fora da janela");
frevo.setForced(false);
check(!frevo.update(0.05, 17, 200, anchor.x, anchor.z).active,
  "dispensado no painel: sem bloco nem na janela");
frevo.setForced(null);

// Nível de som: cresce ao aproximar, some longe.
check(frevoLevel59(0) === 1 && frevoLevel59(60) > frevoLevel59(120) &&
  frevoLevel59(180) === 0 && frevoLevel59(400) === 0,
  "nível de som monotônico com a distância, zero a 180 m+");

// Longe do foco o bloco nem desenha (performance).
state = frevo.update(0.05, 17, 300, anchor.x + 3000, anchor.z + 3000);
check(state.active && !frevo.group.visible && state.level === 0,
  "foco longe: ativo na janela, mas sem desenhar nem soar");

console.log(fails === 0 ? "\nsonda 59: tudo verde" : `\n${fails} falhas`);
process.exit(fails === 0 ? 0 : 1);
