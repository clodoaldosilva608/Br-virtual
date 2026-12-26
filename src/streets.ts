import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Building, Road, Vec2 } from "./buildings";
import { derivePbr, type PbrOptions } from "./materials";
import { registerNightMaterial } from "./daylight";

/**
 * Fase 1 do refinamento (docs/PLANO-REFINAMENTO.md): a rua de verdade.
 *
 * Paralelepípedo no núcleo histórico, asfalto fora dele, calçadas com
 * meio-fio dos dois lados, faixas só nas vias maiores, árvores com
 * tronco e copa (palmeiras na orla) e postes de iluminação com fios.
 * Tudo com textura procedural (canvas), geometria fundida ou
 * instanciada, para o celular aguentar.
 */

export interface AreaLike {
  name: string | null;
  kind: string;
  polygon: Vec2[];
}

type HeightAt = (x: number, z: number) => number;

// Mesmo centro do núcleo histórico usado em buildings.ts (Quatro Cantos).
const HISTORIC_CENTER = { x: -33, z: 78 };
const HISTORIC_RADIUS = 720;

const PEDESTRIAN = new Set(["footway", "path", "steps", "pedestrian", "cycleway"]);
const MAJOR = new Set([
  "primary", "primary_link", "secondary", "secondary_link",
  "tertiary", "trunk", "trunk_link", "busway",
]);

function inHistoric(x: number, z: number): boolean {
  return Math.hypot(x - HISTORIC_CENTER.x, z - HISTORIC_CENTER.z) < HISTORIC_RADIUS;
}

function seeded(id: number, salt = 0): number {
  const x = Math.sin((id + salt * 7919) * 127.1) * 43758.5453;
  return x - Math.floor(x);
}

// ---------------------------------------------------------------------------
// Texturas procedurais
// ---------------------------------------------------------------------------

interface SurfaceTexture {
  map: THREE.CanvasTexture; bump: THREE.CanvasTexture;
  rough: THREE.CanvasTexture; normal?: THREE.CanvasTexture;
}

const coarsePointer = (): boolean =>
  typeof window !== "undefined" &&
  window.matchMedia("(pointer: coarse)").matches;

// Texturas procedurais em cache: o boot constrói ruas em lotes e
// redesenhar canvas 512 a cada lote custava mais que a geometria.
const textureCache = new Map<string, SurfaceTexture>();
function cachedTexture(key: string, make: () => SurfaceTexture): SurfaceTexture {
  let tex = textureCache.get(key);
  if (!tex) { tex = make(); textureCache.set(key, tex); }
  return tex;
}

function canvasTexture(
  size: number,
  draw: (ctx: CanvasRenderingContext2D, size: number) => void,
  pbr: PbrOptions = { roughDark: 0.82, roughLight: 0.98 },
): SurfaceTexture {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  draw(ctx, size);
  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = coarsePointer() ? 4 : 8;
  // O mesmo desenho serve de bump (luminância): junta escura = sulco,
  // pedra clara = relevo. Sem asset externo, sem custo de download.
  const bump = new THREE.CanvasTexture(canvas);
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.anisotropy = coarsePointer() ? 2 : 4;
  // Refino 5: roughness/normal derivados (meia resolucao), em vez
  // do bump colorido reutilizado como roughnessMap.
  const derived = derivePbr(canvas, pbr);
  return { map, bump, rough: derived.rough, normal: derived.normal };
}

function speckle(
  ctx: CanvasRenderingContext2D, size: number, count: number,
  colors: string[], maxRadius: number, seedStart: number,
): void {
  for (let i = 0; i < count; i++) {
    const x = seeded(seedStart + i, 1) * size;
    const y = seeded(seedStart + i, 2) * size;
    const r = 0.6 + seeded(seedStart + i, 3) * maxRadius;
    ctx.fillStyle = colors[i % colors.length];
    ctx.globalAlpha = 0.25 + seeded(seedStart + i, 4) * 0.5;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/** Manchas grandes e suaves (umidade, desgaste, poeira). */
function blotches(
  ctx: CanvasRenderingContext2D, size: number, count: number,
  colors: string[], seedStart: number, maxR = 90,
): void {
  for (let i = 0; i < count; i++) {
    const x = seeded(seedStart + i, 21) * size;
    const y = seeded(seedStart + i, 22) * size;
    const r = 24 + seeded(seedStart + i, 23) * maxR;
    const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, colors[i % colors.length]);
    grad.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Paralelepípedo irregular das ladeiras (tile ≈ 2,7 m: pedra de
 * ~19 cm de altura de fiada, escala real — Refino 3; no tile de
 * 3,4 m a pedra lia com ~24 cm e a rua parecia de brinquedo). */
function cobblestoneTexture(): SurfaceTexture {
  return cachedTexture("cobblestoneTexture", () => cobblestoneTextureUncached());
}
function cobblestoneTextureUncached(): SurfaceTexture {
  return canvasTexture(1024, (ctx, size) => {
    ctx.fillStyle = "#3a3733"; // rejunte de terra/areia escura, bem marcado
    ctx.fillRect(0, 0, size, size);
    // Pedra cinza-azulada do dossiê; marrom é exceção (antes o
    // conjunto lia marrom/areia sob o sol e confundia com o chão).
    const tones = ["#4b4f55", "#565b61", "#666b71", "#52575e", "#5d6268", "#454a50", "#6a6e72"];
    const rows = 14;
    const rowH = size / rows;
    for (let row = 0; row < rows; row++) {
      let x = -20 - seeded(row, 41) * 40;
      while (x < size + 20) {
        const w = 34 + seeded(row * 57 + x, 42) * 30;
        const jx = (seeded(row * 57 + x, 43) - 0.5) * 5;
        const jy = (seeded(row * 57 + x, 44) - 0.5) * 5;
        const tone = tones[Math.floor(seeded(row * 57 + x, 45) * tones.length)];
        ctx.fillStyle = tone;
        ctx.beginPath();
        ctx.roundRect(x + 2.5 + jx, row * rowH + 2.5 + jy, w - 5, rowH - 5, 7);
        ctx.fill();
        // Topo arredondado gasto (brilho irregular) e base em sombra.
        const grad = ctx.createLinearGradient(0, row * rowH, 0, (row + 1) * rowH);
        grad.addColorStop(0, "rgba(255,248,230,0.20)");
        grad.addColorStop(0.55, "rgba(255,248,230,0)");
        grad.addColorStop(1, "rgba(20,16,10,0.28)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.roundRect(x + 2.5 + jx, row * rowH + 2.5 + jy, w - 5, rowH - 5, 7);
        ctx.fill();
        x += w;
      }
    }
    blotches(ctx, size, 16, ["rgba(28,30,34,0.22)", "rgba(150,152,150,0.12)"], 300);
    speckle(ctx, size, 5200, ["#33363b", "#8b8f94", "#45484e", "#2c2e30"], 1.8, 100);
  }, { roughDark: 0.58, roughLight: 0.92, normalStrength: 2.6 });
}

/** Asfalto gasto, com remendos e trincas. */
function asphaltTexture(): SurfaceTexture {
  return cachedTexture("asphaltTexture", () => asphaltTextureUncached());
}
function asphaltTextureUncached(): SurfaceTexture {
  return canvasTexture(1024, (ctx, size) => {
    ctx.fillStyle = "#33363b";
    ctx.fillRect(0, 0, size, size);
    blotches(ctx, size, 26, [
      "rgba(16,18,22,0.28)", "rgba(112,118,126,0.16)", "rgba(70,72,70,0.20)",
    ], 700, 130);
    // Remendos retangulares mais escuros.
    for (let i = 0; i < 5; i++) {
      ctx.fillStyle = "rgba(22,24,28,0.35)";
      ctx.fillRect(
        seeded(i, 51) * size, seeded(i, 52) * size,
        70 + seeded(i, 53) * 150, 46 + seeded(i, 54) * 90,
      );
    }
    // Trincas: passeios aleatórios finos e escuros.
    ctx.strokeStyle = "rgba(14,15,18,0.55)";
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 9; i++) {
      let x = seeded(i, 61) * size;
      let y = seeded(i, 62) * size;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let step = 0; step < 14; step++) {
        x += (seeded(i * 31 + step, 63) - 0.35) * 34;
        y += (seeded(i * 31 + step, 64) - 0.5) * 26;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    speckle(ctx, size, 16000, ["#26292e", "#4b5058", "#5d636c", "#1e2126", "#6a6f66"], 1.5, 500);
  }, { roughDark: 0.74, roughLight: 0.97, normalStrength: 1.1 });
}

/** Calçada de concreto com juntas, manchas e desgaste (tile ≈ 2,6 m).
 * Refino 3: cinza de cimento (antes bege-areia, indistinguível do
 * terreno e da praça no screenshot do dono) e placa de tijoleira
 * como exceção, não 1 em cada 4. */
function sidewalkTexture(): SurfaceTexture {
  return cachedTexture("sidewalkTexture", () => sidewalkTextureUncached());
}
function sidewalkTextureUncached(): SurfaceTexture {
  return canvasTexture(1024, (ctx, size) => {
    ctx.fillStyle = "#5f5c55"; // junta escura entre placas
    ctx.fillRect(0, 0, size, size);
    const slab = size / 2;
    for (let i = 0; i < 2; i++) {
      for (let j = 0; j < 2; j++) {
        const tone = ["#a8a49b", "#9d9990", "#aaa69d", "#a29d94"][(i * 2 + j) % 4];
        ctx.fillStyle = tone;
        ctx.fillRect(i * slab + 3, j * slab + 3, slab - 6, slab - 6);
      }
    }
    blotches(ctx, size, 22, [
      "rgba(88,80,64,0.20)", "rgba(60,58,48,0.18)", "rgba(176,168,148,0.16)",
    ], 1100, 110);
    ctx.strokeStyle = "rgba(58,52,42,0.85)";
    ctx.lineWidth = 5;
    for (let i = 0; i <= 2; i++) {
      ctx.beginPath(); ctx.moveTo(i * slab, 0); ctx.lineTo(i * slab, size); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i * slab); ctx.lineTo(size, i * slab); ctx.stroke();
    }
    ctx.strokeStyle = "rgba(70,64,52,0.4)";
    ctx.lineWidth = 1.2;
    for (let i = 0; i < 6; i++) {
      let x = seeded(i, 71) * size;
      let y = seeded(i, 72) * size;
      ctx.beginPath(); ctx.moveTo(x, y);
      for (let step = 0; step < 8; step++) {
        x += (seeded(i * 17 + step, 73) - 0.5) * 44;
        y += (seeded(i * 17 + step, 74) - 0.5) * 44;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    speckle(ctx, size, 10000, ["#7e7768", "#b5ad9c", "#6d6656", "#8a8271"], 1.7, 900);
    // Mato/umidade nas juntas.
    for (let i = 0; i < 700; i++) {
      const onVertical = seeded(i, 81) > 0.5;
      const along = seeded(i, 82) * size;
      const joint = (Math.floor(seeded(i, 83) * 3) * slab) + (seeded(i, 84) - 0.5) * 7;
      ctx.fillStyle = i % 3 ? "rgba(84,102,58,0.5)" : "rgba(58,66,44,0.55)";
      ctx.fillRect(onVertical ? joint : along, onVertical ? along : joint, 2.4, 2.4);
    }
  }, { roughDark: 0.70, roughLight: 0.96, normalStrength: 1.7 });
}

/** Meio-fio de pedra/concreto: faixa escura embaixo, pintura
 * branca/amarela gasta ocasional, juntas a cada ~1,5 m (v). */
function curbTexture(): SurfaceTexture {
  return cachedTexture("curbTexture", () => curbTextureUncached());
}
function curbTextureUncached(): SurfaceTexture {
  return canvasTexture(256, (ctx, size) => {
    ctx.fillStyle = "#8e887c";
    ctx.fillRect(0, 0, size, size);
    // u = altura do meio-fio (0 embaixo, 1 em cima no UV da fita)
    const grad = ctx.createLinearGradient(0, 0, size, 0);
    grad.addColorStop(0, "rgba(38,34,28,0.55)");
    grad.addColorStop(0.35, "rgba(38,34,28,0.12)");
    grad.addColorStop(1, "rgba(255,250,238,0.20)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    blotches(ctx, size, 14, ["rgba(70,64,52,0.22)", "rgba(176,168,148,0.16)"], 2100, 60);
    // Restos de pintura gasta (só trechos).
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = i % 2 ? "rgba(232,228,216,0.5)" : "rgba(214,178,84,0.42)";
      ctx.fillRect(size * 0.55, seeded(i, 95) * size, size * 0.45, 26 + seeded(i, 96) * 60);
    }
    ctx.fillStyle = "rgba(52,48,40,0.8)";
    ctx.fillRect(0, 0, size, 4); // junta entre peças
    speckle(ctx, size, 5200, ["#6d6656", "#a79e8e", "#57503f"], 1.5, 2000);
  });
}

/** Terra/cascalho dos caminhos de pedestres. */
function pathTexture(): SurfaceTexture {
  return cachedTexture("pathTexture", () => pathTextureUncached());
}
function pathTextureUncached(): SurfaceTexture {
  return canvasTexture(512, (ctx, size) => {
    ctx.fillStyle = "#a08d6c";
    ctx.fillRect(0, 0, size, size);
    blotches(ctx, size, 24, [
      "rgba(120,100,70,0.26)", "rgba(190,170,132,0.20)", "rgba(96,92,64,0.20)",
    ], 1500, 120);
    speckle(ctx, size, 8000, ["#8a7554", "#bda87f", "#77643f", "#c9b992", "#6d6248"], 2.4, 1300);
  });
}

/** Folhagem: milhares de folhinhas elípticas com luz/sombra próprias.
 * Sobre a copa instanciada quebra a silhueta de esfera chapada. */
function leafTexture(): SurfaceTexture {
  return cachedTexture("leafTexture", () => leafTextureUncached());
}
function leafTextureUncached(): SurfaceTexture {
  return canvasTexture(512, (ctx, size) => {
    ctx.fillStyle = "#77806e"; // base neutra: a cor vem da instância
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 5200; i++) {
      const x = seeded(i, 301) * size;
      const y = seeded(i, 302) * size;
      const r = 4 + seeded(i, 303) * 9;
      const tone = 70 + Math.floor(seeded(i, 304) * 130);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(seeded(i, 305) * Math.PI);
      ctx.fillStyle = `rgb(${Math.floor(tone * 0.82)},${tone},${Math.floor(tone * 0.72)})`;
      ctx.beginPath();
      ctx.ellipse(0, 0, r, r * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(255,252,230,0.28)";
      ctx.beginPath();
      ctx.ellipse(-r * 0.25, -r * 0.14, r * 0.5, r * 0.18, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    blotches(ctx, size, 18, ["rgba(30,42,26,0.30)", "rgba(210,220,170,0.14)"], 3300, 80);
  });
}

// ---------------------------------------------------------------------------
// Ruas, calçadas, meio-fio e faixas
// ---------------------------------------------------------------------------

interface RibbonBuilder {
  positions: number[];
  uvs: number[];
  colors: number[]; // Uint8 normalizado: mancha por trecho/quarteirão
  indices: number[];
  vertex: number;
}

function newRibbon(): RibbonBuilder {
  return { positions: [], uvs: [], colors: [], indices: [], vertex: 0 };
}

type Tint = [number, number, number]; // multiplicador RGB 0..1

/**
 * Um quad de fita: 4 cantos (x,y,z), UVs por distância e cor por
 * vértice (Refino 8). A textura procedural repete a cada ~2,7 m;
 * sem a mancha de baixa frequência por trecho/quarteirão a rua
 * larga lia como tapete contínuo. Custo: +3 B/vértice, 0 draw novo.
 */
function quad(
  b: RibbonBuilder,
  corners: [number, number, number][],
  uvs: [number, number][],
  tints?: Tint[],
): void {
  for (const c of corners) b.positions.push(c[0], c[1], c[2]);
  for (const uv of uvs) b.uvs.push(uv[0], uv[1]);
  for (let i = 0; i < 4; i++) {
    const t = tints?.[i] ?? [1, 1, 1];
    b.colors.push(
      Math.round(Math.min(1, t[0]) * 255),
      Math.round(Math.min(1, t[1]) * 255),
      Math.round(Math.min(1, t[2]) * 255),
    );
  }
  const v = b.vertex;
  b.indices.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
  b.vertex += 4;
}

/** Hash de célula espacial (mesma célula ~112 m dos prédios). */
function cellHashS(ix: number, iz: number, salt: number): number {
  let h = (ix * 374761393 + iz * 668265263 + salt * 974634211) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Mancha de baixa frequência do pavimento: tom do quarteirão
 * (~112 m, correlacionado com prédios/vegetação) modulado por
 * ruído suave ao longo da via (período ~30 m, remendo/desgaste/
 * umidade). Determinístico por posição/via, sem textura nova.
 */
function patchTint(
  x: number, z: number, travelled: number, roadId: number,
  strength = 1,
): Tint {
  const ix = Math.floor((x + 56) / 112);
  const iz = Math.floor((z + 56) / 112);
  const block = cellHashS(ix, iz, 41); // 0 gasto .. 1 conservado
  const phase = travelled / 30 + seeded(roadId, 401) * 10;
  const cell = Math.floor(phase);
  const frac = phase - cell;
  const smoothFrac = frac * frac * (3 - 2 * frac);
  const along = seeded(roadId * 131 + cell, 402) * (1 - smoothFrac) +
    seeded(roadId * 131 + cell + 1, 402) * smoothFrac;
  const wear = (block * 0.55 + along * 0.45 - 0.5) * strength;
  const base = 0.94 + wear * 0.16;
  // Trecho gasto puxa para marrom/terra; conservado, para cinza frio.
  return [
    base * (1 + Math.max(0, -wear) * 0.05),
    base,
    base * (1 + Math.max(0, wear) * 0.04 - Math.max(0, -wear) * 0.05),
  ];
}

function scaleTint(t: Tint, f: number): Tint {
  return [t[0] * f, t[1] * f, t[2] * f];
}

function ribbonMesh(
  b: RibbonBuilder, material: THREE.Material,
): THREE.Mesh | null {
  if (b.vertex === 0) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(b.positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(b.uvs, 2));
  geometry.setAttribute(
    "color", new THREE.Uint8BufferAttribute(new Uint8Array(b.colors), 3, true),
  );
  geometry.setIndex(b.indices);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  return mesh;
}

const ROAD_Y = 0.34; // piso da rua sobre o terreno
const WALK_LIFT = 0.14; // calçada ~14 cm acima da rua (meio-fio)

/**
 * Refino 2 — perfil longitudinal da via (greide suavizado).
 *
 * Antes cada canto da fita amostava o terreno cru (grade MDT de
 * ~13 m): a pista inclinava de lado seguindo o morro (desnivel
 * transversal p90 ~1,0 m no Sitio Historico, auditoria
 * tools/refino2_audit.py) e o greide serrava a cada celula.
 * Agora a via tem um perfil proprio: cota do eixo subdividida a
 * <=6 m, suavizada com janela de ~24 m, greide limitado a 35% e
 * desvio do terreno limitado a 1,2 m; a secao transversal e plana
 * com abaulamento de 2% (calcada 1%). A diferenca para o terreno
 * ao lado fecha com saia/talude na borda externa. O mesmo perfil
 * alimenta a superficie pisavel do main (surfaceY), entao pe/roda
 * e desenho concordam.
 */
export interface RoadGradePoint {
  x: number; z: number; y: number; travelled: number;
}

export function roadGradePoints(
  road: Road, heightAt: HeightAt,
): RoadGradePoint[] {
  const raw: RoadGradePoint[] = [];
  let travelled = 0;
  for (let i = 0; i < road.points.length - 1; i++) {
    const a = road.points[i];
    const b = road.points[i + 1];
    const dx = b[0] - a[0];
    const dz = b[2] - a[2];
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
  // Suavizacao do greide (janela [1,2,3,2,1], 3 passadas ~ 24-36 m):
  // tira a serra da grade de 13 m sem achatar a ladeira real.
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
  // Greide maximo 35% (ladeira forte real passa; serra de grade nao)
  // e desvio maximo de 1,2 m do terreno do eixo.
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
  raw.forEach((p, i) => {
    p.y = Math.min(terrain[i] + 1.2, Math.max(terrain[i] - 1.2, p.y));
  });
  // O clamp de desvio pode recriar serra: reaplica o teto de greide
  // por ultimo (o desvio final pode passar de 1,2 m por centimetros
  // onde a grade do MDT salta, a saia/talude fecha a diferenca).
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
  return raw;
}

/** Abaulamento da pista / caimento da calcada (Refino 2). */
export const ROAD_CROSSFALL = 0.02;
export const WALK_CROSSFALL = 0.01;

// ---------------------------------------------------------------------------
// Alinhamento com as fachadas reais
//
// A largura de via do OSM é genérica por classe (residential = 6,5 m) e
// a calçada era somada por cima: nas ruas estreitas do Sítio Histórico
// isso punha calçada (e até pista) dentro da planta dos casarões.
// Medido em 22/12/2026 amostrando a cada 3 m: 5,3% dos pontos de
// calçada e 3,5% das bordas de pista caíam dentro de um footprint.
// Agora cada vértice da fita (subdividida a cada ≤4 m, para seguir a
// ladeira) mede a distância real até a fachada de cada lado com raios
// contra as plantas do OSM, e pista/calçada são limitadas a esse vão.
// ---------------------------------------------------------------------------

class BuildingGrid {
  private cells = new Map<string, number[]>();
  private static CELL = 24;

  constructor(private buildings: Building[]) {
    buildings.forEach((building, index) => {
      const xs = building.polygon.map((p) => p[0]);
      const zs = building.polygon.map((p) => p[1]);
      const c = BuildingGrid.CELL;
      for (let cx = Math.floor(Math.min(...xs) / c); cx <= Math.floor(Math.max(...xs) / c); cx++) {
        for (let cz = Math.floor(Math.min(...zs) / c); cz <= Math.floor(Math.max(...zs) / c); cz++) {
          const key = `${cx},${cz}`;
          const list = this.cells.get(key) ?? [];
          list.push(index);
          this.cells.set(key, list);
        }
      }
    });
  }

  private candidates(x: number, z: number, radius: number): Set<number> {
    const c = BuildingGrid.CELL;
    const found = new Set<number>();
    for (let cx = Math.floor((x - radius) / c); cx <= Math.floor((x + radius) / c); cx++) {
      for (let cz = Math.floor((z - radius) / c); cz <= Math.floor((z + radius) / c); cz++) {
        for (const index of this.cells.get(`${cx},${cz}`) ?? []) found.add(index);
      }
    }
    return found;
  }

  contains(x: number, z: number): boolean {
    for (const index of this.candidates(x, z, 0)) {
      if (pointInPolygon(x, z, this.buildings[index].polygon)) return true;
    }
    return false;
  }

  /**
   * Distância do eixo da rua até a primeira fachada no sentido
   * (dirX, dirZ), limitada a maxDist. Três raios paralelos (no ponto e
   * ±1,6 m ao longo da rua) para a esquina não invadir entre vértices.
   */
  clearance(
    x: number, z: number, dirX: number, dirZ: number, maxDist: number,
  ): number {
    if (this.contains(x, z)) return 0.5; // eixo dentro de planta (raro)
    const alongX = -dirZ;
    const alongZ = dirX;
    let best = maxDist;
    for (const offset of [-1.6, 0, 1.6]) {
      const ox = x + alongX * offset;
      const oz = z + alongZ * offset;
      const midX = ox + dirX * (maxDist / 2);
      const midZ = oz + dirZ * (maxDist / 2);
      for (const index of this.candidates(midX, midZ, maxDist / 2 + 4)) {
        const polygon = this.buildings[index].polygon;
        for (let i = 0; i < polygon.length; i++) {
          const a = polygon[i];
          const b = polygon[(i + 1) % polygon.length];
          const ex = b[0] - a[0];
          const ez = b[1] - a[1];
          const denom = dirX * ez - dirZ * ex;
          if (Math.abs(denom) < 1e-9) continue;
          const t = ((a[0] - ox) * ez - (a[1] - oz) * ex) / denom;
          const u = ((a[0] - ox) * dirZ - (a[1] - oz) * dirX) / denom;
          if (t <= 0.05 || t >= best || u < 0 || u > 1) continue;
          // Só conta se o raio realmente entra na planta nesse ponto.
          if (pointInPolygon(ox + dirX * (t + 0.08), oz + dirZ * (t + 0.08), polygon)) {
            best = t;
          }
        }
      }
    }
    return best;
  }
}

/** Largura de calçada desejada por classe de via (0 = sem calçada). */
function walkDesiredFor(kind: string): number {
  if (PEDESTRIAN.has(kind) || kind === "service") return 0;
  return MAJOR.has(kind) ? 2.3 : 1.5;
}

/**
 * Grade espacial dos segmentos de via: distância de um ponto ao eixo
 * mais próximo. Serve para não plantar árvore nem poste sobre pista
 * ou calçada de outra via.
 */
class RoadGrid {
  private cells = new Map<string, number[]>();
  private segments: {
    ax: number; az: number; bx: number; bz: number;
    half: number; walk: number; roadId: number;
  }[] = [];
  private static CELL = 24;

  constructor(roads: Road[]) {
    for (const road of roads) {
      const half = road.width / 2;
      const walk = walkDesiredFor(road.kind);
      for (let i = 0; i < road.points.length - 1; i++) {
        const a = road.points[i];
        const b = road.points[i + 1];
        const index = this.segments.length;
        this.segments.push({
          ax: a[0], az: a[2], bx: b[0], bz: b[2],
          half, walk, roadId: road.id,
        });
        const pad = half + walk + 1;
        const c = RoadGrid.CELL;
        const minX = Math.min(a[0], b[0]) - pad;
        const maxX = Math.max(a[0], b[0]) + pad;
        const minZ = Math.min(a[2], b[2]) - pad;
        const maxZ = Math.max(a[2], b[2]) + pad;
        for (let cx = Math.floor(minX / c); cx <= Math.floor(maxX / c); cx++) {
          for (let cz = Math.floor(minZ / c); cz <= Math.floor(maxZ / c); cz++) {
            const key = `${cx},${cz}`;
            const list = this.cells.get(key) ?? [];
            list.push(index);
            this.cells.set(key, list);
          }
        }
      }
    }
  }

  /**
   * true se o ponto está sobre a pista/calçada de alguma via
   * (distância ao eixo ≤ meia-pista + calçada + margem), ignorando
   * opcionalmente os segmentos da própria via do poste.
   */
  onRoad(x: number, z: number, margin: number, ignoreRoadId?: number): boolean {
    const c = RoadGrid.CELL;
    const list = this.cells.get(`${Math.floor(x / c)},${Math.floor(z / c)}`) ?? [];
    for (const index of list) {
      const s = this.segments[index];
      if (ignoreRoadId !== undefined && s.roadId === ignoreRoadId) continue;
      const dx = s.bx - s.ax;
      const dz = s.bz - s.az;
      const len2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / len2));
      const px = s.ax + dx * t;
      const pz = s.az + dz * t;
      const reach = s.half + s.walk + margin;
      if ((x - px) ** 2 + (z - pz) ** 2 <= reach * reach) return true;
    }
    return false;
  }
}

interface RoadVertex {
  x: number; z: number; y: number; // cota do perfil suavizado (Refino 2)
  nx: number; nz: number; // normal (lado +1)
  travelled: number;
  halfPlus: number; halfMinus: number; // meia-pista por lado
  walkPlus: number; walkMinus: number; // calçada por lado (0 = sem)
  clearPlus: number; clearMinus: number;
  insidePlant: boolean; // eixo dentro de uma planta (OSM cruzando casa)
}

export function buildStreets(
  roads: Road[], heightAt: HeightAt, buildings: Building[] = [],
): THREE.Group {
  const group = new THREE.Group();
  const cobble = newRibbon();
  const asphalt = newRibbon();
  const path = newRibbon();
  const walk = newRibbon();
  const curb = newRibbon();
  const apron = newRibbon();
  const markings = newRibbon();
  const grid = new BuildingGrid(buildings);
  // Grade de vias para a saia/talude não invadir a via cruzada
  // nem a calçada do outro lado da esquina (Refino 9).
  const roadGrid = new RoadGrid(roads);

  for (const road of roads) {
    const pedestrian = PEDESTRIAN.has(road.kind);
    const half = road.width / 2;
    const walkDesired = walkDesiredFor(road.kind);
    // Prioridade de altura entre vias que se cruzam: diferença de
    // centímetros, invisível, mas acaba o z-fighting no cruzamento.
    const roadY = ROAD_Y +
      (MAJOR.has(road.kind) ? 0.03 : pedestrian ? 0 : 0.015) +
      (Math.abs(road.id) % 7) * 0.002;
    const walkY = roadY + WALK_LIFT;

    // Perfil longitudinal suavizado (Refino 2): subdivisao <=6 m com
    // cota de greide propria; a direcao de cada vertice vem dos
    // vizinhos do perfil.
    const profile = roadGradePoints(road, heightAt);
    if (profile.length < 2) continue;
    interface RawVertex {
      x: number; z: number; y: number;
      ux: number; uz: number; travelled: number;
    }
    const raw: RawVertex[] = profile.map((pt, i) => {
      const prev = profile[Math.max(0, i - 1)];
      const next = profile[Math.min(profile.length - 1, i + 1)];
      const dx = next.x - prev.x;
      const dz = next.z - prev.z;
      const len = Math.hypot(dx, dz) || 1;
      return {
        x: pt.x, z: pt.z, y: pt.y,
        ux: dx / len, uz: dz / len, travelled: pt.travelled,
      };
    });

    const maxClear = half + walkDesired + 0.4;
    const vertices: RoadVertex[] = raw.map((v, i) => {
      // Direção média nos vértices de junção (esquina sem buraco).
      const prev = raw[Math.max(0, i - 1)];
      const next = raw[Math.min(raw.length - 1, i + 1)];
      let ux = prev.ux + next.ux;
      let uz = prev.uz + next.uz;
      const len = Math.hypot(ux, uz) || 1;
      ux /= len; uz /= len;
      const nx = -uz;
      const nz = ux;
      const clearPlus = grid.clearance(v.x, v.z, nx, nz, maxClear);
      const clearMinus = grid.clearance(v.x, v.z, -nx, -nz, maxClear);
      const fit = (clear: number): [number, number] => {
        // Fachada a menos de 0,35 m do eixo: esse lado da fita some
        // (antes o piso de 0,9 m punha pista dentro da planta).
        // Fora isso, a meia-pista é o vão livre menos a folga, com
        // piso de 0,25 m para a fita não colapsar num fio.
        if (clear < 0.35) return [0, 0];
        const halfSide = Math.min(half, Math.max(0.25, clear - 0.08));
        let walkSide = Math.min(walkDesired, clear - halfSide - 0.08);
        if (walkSide < 0.45) walkSide = 0; // calçada inviável: some
        return [halfSide, walkSide];
      };
      const [halfPlus, walkPlus] = fit(clearPlus);
      const [halfMinus, walkMinus] = fit(clearMinus);
      return {
        x: v.x, z: v.z, y: v.y, nx, nz, travelled: v.travelled,
        halfPlus, halfMinus, walkPlus, walkMinus, clearPlus, clearMinus,
        insidePlant: grid.contains(v.x, v.z),
      };
    });

    // Suaviza largura/calçada ao longo da rua (sem re-invadir fachada).
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 1; i < vertices.length - 1; i++) {
        const a = vertices[i - 1], b = vertices[i], c = vertices[i + 1];
        const smooth = (get: (v: RoadVertex) => number, cap: number) =>
          Math.min(Math.max(0, cap), get(a) * 0.25 + get(b) * 0.5 + get(c) * 0.25);
        // Teto da suavização é o próprio vão livre (clear - 0,08):
        // o piso antigo de 0,9 m re-invadia a fachada que o fit
        // acabara de respeitar.
        b.halfPlus = smooth((v) => v.halfPlus, b.clearPlus - 0.08);
        b.halfMinus = smooth((v) => v.halfMinus, b.clearMinus - 0.08);
        b.walkPlus = smooth((v) => v.walkPlus, b.clearPlus - b.halfPlus - 0.08);
        b.walkMinus = smooth((v) => v.walkMinus, b.clearMinus - b.halfMinus - 0.08);
        if (b.walkPlus < 0.45) b.walkPlus = 0;
        if (b.walkMinus < 0.45) b.walkMinus = 0;
      }
    }

    // Secao transversal plana sobre o perfil (Refino 2): antes cada
    // canto amostava o terreno e a pista inclinava de lado com o
    // morro. Agora y = cota do eixo + offset - abaulamento*dist.
    const corner = (
      v: RoadVertex, side: number, dist: number, yOff: number,
      crossfall: number = ROAD_CROSSFALL,
    ): [number, number, number] => {
      const x = v.x + v.nx * side * dist;
      const z = v.z + v.nz * side * dist;
      return [x, v.y + yOff - crossfall * dist, z];
    };
    // Saia/talude: fecha a diferenca entre a borda externa (calcada
    // ou pista) e o terreno ao lado, ate 0,7 m para fora e 0,25 m
    // abaixo da cota do terreno — sem fresta flutuante nem parede
    // de terra cortando a rua. So onde a diferenca passa de 0,12 m.
    // Refino 9: o avanco e recortado pelo vao livre real ate a
    // fachada (clear) e proibido sobre planta ou outra via: antes
    // os 0,7 m fixos passavam da fachada ajustada e desenhavam a
    // cunha triangular verde sobre rua/calcada nas esquinas e no
    // Alto da Se, onde a calcada afunila entre dois trechos.
    const apronSide = (
      a: RoadVertex, b: RoadVertex, side: number,
      distA: number, distB: number, yOff: number, crossfall: number,
    ): void => {
      const clearA = side > 0 ? a.clearPlus : a.clearMinus;
      const clearB = side > 0 ? b.clearPlus : b.clearMinus;
      // Sem vao alem da borda (fachada rente) nao ha saia.
      let ext = Math.min(0.7, clearA - distA - 0.04, clearB - distB - 0.04);
      const edgeA = corner(a, side, distA, yOff, crossfall);
      const edgeB = corner(b, side, distB, yOff, crossfall);
      const outAt = (v: RoadVertex, dist: number): [number, number, number] => [
        v.x + v.nx * side * (dist + ext), 0, v.z + v.nz * side * (dist + ext),
      ];
      let outA = outAt(a, distA);
      let outB = outAt(b, distB);
      // Recolhe ate sair de planta/via cruzada; se nem 0,15 m
      // couber, o trecho fica sem saia em vez de invadir.
      while (ext >= 0.15) {
        const midX = (outA[0] + outB[0]) / 2, midZ = (outA[2] + outB[2]) / 2;
        const invades = grid.contains(outA[0], outA[2]) ||
          grid.contains(outB[0], outB[2]) || grid.contains(midX, midZ) ||
          roadGrid.onRoad(outA[0], outA[2], 0.02, road.id) ||
          roadGrid.onRoad(outB[0], outB[2], 0.02, road.id) ||
          roadGrid.onRoad(midX, midZ, 0.02, road.id);
        if (!invades) break;
        ext -= 0.18;
        outA = outAt(a, distA);
        outB = outAt(b, distB);
      }
      if (ext < 0.15) return;
      outA[1] = heightAt(outA[0], outA[2]) - 0.25;
      outB[1] = heightAt(outB[0], outB[2]) - 0.25;
      if (Math.abs(edgeA[1] - (outA[1] + 0.25)) < 0.12 &&
          Math.abs(edgeB[1] - (outB[1] + 0.25)) < 0.12) return;
      const apronTintA = patchTint(a.x, a.z, a.travelled, road.id, 1.3);
      const apronTintB = patchTint(b.x, b.z, b.travelled, road.id, 1.3);
      quad(apron, [edgeA, outA, edgeB, outB],
        [[0, a.travelled / 2.6], [0.3, a.travelled / 2.6],
         [0, b.travelled / 2.6], [0.3, b.travelled / 2.6]],
        [apronTintA, scaleTint(apronTintA, 0.82),
         apronTintB, scaleTint(apronTintB, 0.82)]);
    };

    for (let i = 0; i < vertices.length - 1; i++) {
      const a = vertices[i];
      const b = vertices[i + 1];
      const length = b.travelled - a.travelled;
      if (length < 0.05) continue;
      // Eixo dentro de uma planta (via do OSM cruzando uma casa):
      // sem fita de pista/calçada atravessando o prédio.
      if (a.insidePlant || b.insidePlant) continue;
      const historic = inHistoric((a.x + b.x) / 2, (a.z + b.z) / 2);
      // Fase/escala da textura por via: rua vizinha não repete o
      // mesmo desenho na mesma posição (Refino 8).
      const tile = 2.52 + seeded(road.id, 411) * 0.36;
      const uOff = seeded(road.id, 412) * 4;
      const vOff = seeded(road.id, 413) * 4;
      const target = road.kind === "track" ? path
        : road.kind === "steps" ? walk
        : pedestrian
          ? (historic ? cobble : road.kind === "cycleway" ? asphalt : path)
          : historic && !MAJOR.has(road.kind) ? cobble : asphalt;
      const widthA = a.halfPlus + a.halfMinus;
      const widthB = b.halfPlus + b.halfMinus;
      const tintA = patchTint(a.x, a.z, a.travelled, road.id);
      const tintB = patchTint(b.x, b.z, b.travelled, road.id);
      // Pista larga/via maior subdivide em faixas transversais com
      // cor própria: sarjeta escura junto ao meio-fio, faixas de
      // rodagem polidas/escuras e eixo mais claro. É o que quebra
      // o "tapete vazio" da avenida sem textura nem draw novos;
      // rua estreita segue com 1 quad (2 tris) por trecho.
      const wide = !pedestrian && (widthA >= 7.4 || MAJOR.has(road.kind));
      // 3 tiras com gradiente de cor entre bordas (sarjeta ->
      // faixa de rodagem -> eixo -> faixa -> sarjeta): mesmo
      // leitura transversal com 3/5 dos triângulos de 5 tiras.
      const strips = wide ? [0, 0.25, 0.75, 1] : [0, 1];
      const stripShade: [number, number][] = wide
        ? [[0.76, 0.9], [0.9, 0.9], [0.9, 0.76]]
        : [[1, 1]];
      const signedCorner = (
        v: RoadVertex, t: number, width: number, halfMinus: number,
      ): [number, number, number] => {
        const dist = -halfMinus + t * width;
        return corner(v, dist >= 0 ? 1 : -1, Math.abs(dist), roadY);
      };
      for (let strip = 0; strip < strips.length - 1; strip++) {
        const t0 = strips[strip], t1 = strips[strip + 1];
        const [shade0, shade1] = stripShade[strip];
        quad(target, [
          signedCorner(a, t1, widthA, a.halfMinus),
          signedCorner(a, t0, widthA, a.halfMinus),
          signedCorner(b, t1, widthB, b.halfMinus),
          signedCorner(b, t0, widthB, b.halfMinus),
        ], [
          [uOff + (t1 * widthA) / tile, vOff + a.travelled / tile],
          [uOff + (t0 * widthA) / tile, vOff + a.travelled / tile],
          [uOff + (t1 * widthB) / tile, vOff + b.travelled / tile],
          [uOff + (t0 * widthB) / tile, vOff + b.travelled / tile],
        ], [
          scaleTint(tintA, shade1), scaleTint(tintA, shade0),
          scaleTint(tintB, shade1), scaleTint(tintB, shade0),
        ]);
      }

      for (const side of [1, -1] as const) {
        const walkA = side > 0 ? a.walkPlus : a.walkMinus;
        const walkB = side > 0 ? b.walkPlus : b.walkMinus;
        if (walkA <= 0 && walkB <= 0) continue;
        const innerA = side > 0 ? a.halfPlus : a.halfMinus;
        const innerB = side > 0 ? b.halfPlus : b.halfMinus;
        const walkOff = walkY + ROAD_CROSSFALL * ((innerA + innerB) / 2);
        const walkTintA = patchTint(a.x, a.z, a.travelled, road.id + side, 0.8);
        const walkTintB = patchTint(b.x, b.z, b.travelled, road.id + side, 0.8);
        // Calçada larga em 2 tiras com gradiente: meio-fio (úmida/
        // suja), passeio livre (claro) e junto à fachada (sombra/
        // terra). Trecho ocasional vira entrada de garagem típica
        // (placa mais escura atravessando a calçada) — declarado,
        // sem inventar endereço: é ritmo de lote, não cadastro.
        const driveway = seeded(
          road.id * 17 + side * 7 + Math.floor(a.travelled / 26), 421,
        ) < 0.15;
        const walkStrips = Math.max(walkA, walkB) >= 1.55
          ? [0, 0.32, 1] : [0, 1];
        const walkShade: [number, number][] = walkStrips.length > 2
          ? [[0.78, 0.94], [1.0, 0.88]] : [[0.96, 0.96]];
        const walkUOff = seeded(road.id + side, 422) * 3;
        for (let strip = 0; strip < walkStrips.length - 1; strip++) {
          const t0 = walkStrips[strip], t1 = walkStrips[strip + 1];
          const driveShade = driveway ? 0.84 : 1;
          const shade0 = walkShade[strip][0] * driveShade;
          const shade1 = walkShade[strip][1] * driveShade;
          quad(walk, [
            corner(a, side, innerA + walkA * t0, walkOff, WALK_CROSSFALL),
            corner(a, side, innerA + walkA * t1, walkOff, WALK_CROSSFALL),
            corner(b, side, innerB + walkB * t0, walkOff, WALK_CROSSFALL),
            corner(b, side, innerB + walkB * t1, walkOff, WALK_CROSSFALL),
          ], [
            [walkUOff + (walkA * t0) / 2.6, a.travelled / 2.6],
            [walkUOff + (walkA * t1) / 2.6, a.travelled / 2.6],
            [walkUOff + (walkB * t0) / 2.6, b.travelled / 2.6],
            [walkUOff + (walkB * t1) / 2.6, b.travelled / 2.6],
          ], [
            scaleTint(walkTintA, shade0), scaleTint(walkTintA, shade1),
            scaleTint(walkTintB, shade0), scaleTint(walkTintB, shade1),
          ]);
        }
        quad(curb, [
          corner(a, side, innerA, roadY),
          corner(a, side, innerA, walkOff, WALK_CROSSFALL),
          corner(b, side, innerB, roadY),
          corner(b, side, innerB, walkOff, WALK_CROSSFALL),
        ], [[0, a.travelled / 1.5], [1, a.travelled / 1.5],
            [0, b.travelled / 1.5], [1, b.travelled / 1.5]],
        [scaleTint(walkTintA, 0.9), walkTintA,
         scaleTint(walkTintB, 0.9), walkTintB]);
        apronSide(a, b, side, innerA + walkA, innerB + walkB,
          walkOff, WALK_CROSSFALL);
      }
      // Lado sem calcada: a saia sai direto da borda da pista.
      for (const side of [1, -1] as const) {
        const walkA = side > 0 ? a.walkPlus : a.walkMinus;
        const walkB = side > 0 ? b.walkPlus : b.walkMinus;
        if (walkA > 0 || walkB > 0) continue;
        const halfA = side > 0 ? a.halfPlus : a.halfMinus;
        const halfB = side > 0 ? b.halfPlus : b.halfMinus;
        if (halfA <= 0 && halfB <= 0) continue;
        apronSide(a, b, side, halfA, halfB, roadY, ROAD_CROSSFALL);
      }
    }

    // Faixa central tracejada só nas vias maiores fora do núcleo.
    if (MAJOR.has(road.kind) && road.width >= 8) {
      const dash = 3;
      const gap = 4.5;
      for (let i = 0; i < vertices.length - 1; i++) {
        const a = vertices[i];
        const b = vertices[i + 1];
        if (inHistoric(a.x, a.z)) continue;
        // Sem faixa de eixo dentro de planta ou com vão < 0,35 m.
        if (a.insidePlant || b.insidePlant) continue;
        if (Math.min(a.clearPlus, a.clearMinus, b.clearPlus, b.clearMinus) < 0.35) continue;
        const phase = a.travelled % (dash + gap);
        if (phase > dash) continue;
        const ux = b.x - a.x;
        const uz = b.z - a.z;
        const len = Math.hypot(ux, uz) || 1;
        const start: RoadVertex = { ...a };
        const end: RoadVertex = {
          ...a,
          x: a.x + (ux / len) * Math.min(dash - phase, len),
          z: a.z + (uz / len) * Math.min(dash - phase, len),
        };
        quad(markings, [
          corner(start, 1, 0.14, roadY + 0.045),
          corner(start, -1, 0.14, roadY + 0.045),
          corner(end, 1, 0.14, roadY + 0.045),
          corner(end, -1, 0.14, roadY + 0.045),
        ], [[0, 0], [1, 0], [0, 1], [1, 1]],
        // Pintura gasta por trecho, não branco de desenho.
        Array(4).fill(scaleTint(
          patchTint(a.x, a.z, a.travelled, road.id, 0.7), 0.88)));
      }
      // Faixas de borda continuas (Refino 3): sem elas a pista
      // maior fundia com a calcada/terra da vista aerea.
      for (let i = 0; i < vertices.length - 1; i++) {
        const a = vertices[i];
        const b = vertices[i + 1];
        if (inHistoric(a.x, a.z) || a.insidePlant || b.insidePlant) continue;
        for (const side of [1, -1] as const) {
          const halfA = side > 0 ? a.halfPlus : a.halfMinus;
          const halfB = side > 0 ? b.halfPlus : b.halfMinus;
          if (halfA < 1.2 || halfB < 1.2) continue;
          quad(markings, [
            corner(a, side, halfA - 0.42, roadY + 0.04),
            corner(a, side, halfA - 0.28, roadY + 0.04),
            corner(b, side, halfB - 0.42, roadY + 0.04),
            corner(b, side, halfB - 0.28, roadY + 0.04),
          ], [[0, 0], [1, 0], [0, 1], [1, 1]],
          Array(4).fill(scaleTint(
            patchTint(a.x, a.z, a.travelled, road.id, 0.7), 0.82)));
        }
      }
    }
  }

  buildCrosswalks(roads, heightAt, markings);

  const cobbleTex = cobblestoneTexture();
  const asphaltTex = asphaltTexture();
  const pathTex = pathTexture();
  const walkTex = sidewalkTexture();
  const curbTex = curbTexture();
  const surfaces: [RibbonBuilder, THREE.Material][] = [
    [cobble, new THREE.MeshStandardMaterial({
      map: cobbleTex.map, bumpMap: cobbleTex.bump, bumpScale: 0.55,
      normalMap: cobbleTex.normal, normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: cobbleTex.rough, roughness: 1, vertexColors: true,
      envMapIntensity: 0.30, side: THREE.DoubleSide,
    })],
    [asphalt, new THREE.MeshStandardMaterial({
      map: asphaltTex.map, bumpMap: asphaltTex.bump, bumpScale: 0.22,
      normalMap: asphaltTex.normal, normalScale: new THREE.Vector2(0.4, 0.4),
      roughnessMap: asphaltTex.rough, roughness: 1, vertexColors: true,
      envMapIntensity: 0.18, side: THREE.DoubleSide,
    })],
    [path, new THREE.MeshStandardMaterial({
      map: pathTex.map, bumpMap: pathTex.bump, bumpScale: 0.3,
      roughnessMap: pathTex.rough, roughness: 1, vertexColors: true,
      side: THREE.DoubleSide,
    })],
    [walk, new THREE.MeshStandardMaterial({
      map: walkTex.map, bumpMap: walkTex.bump, bumpScale: 0.3,
      normalMap: walkTex.normal, normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: walkTex.rough, roughness: 1, vertexColors: true,
      envMapIntensity: 0.22, side: THREE.DoubleSide,
    })],
    [curb, new THREE.MeshStandardMaterial({
      map: curbTex.map, bumpMap: curbTex.bump, bumpScale: 0.25,
      roughnessMap: curbTex.rough, roughness: 1, vertexColors: true,
      side: THREE.DoubleSide,
    })],
    // Saia/talude e terra com mato, nao placa de calcada (antes
    // usava a textura da calcada e a borda da rua lia como
    // calcada larga de areia).
    [apron, new THREE.MeshStandardMaterial({
      map: pathTex.map, bumpMap: pathTex.bump, bumpScale: 0.4,
      roughnessMap: pathTex.rough,
      color: 0x9aa07e, roughness: 1, vertexColors: true,
      side: THREE.DoubleSide,
    })],
    [markings, new THREE.MeshStandardMaterial({
      color: 0xe9e4d4, roughness: 0.86, envMapIntensity: 0.18,
      vertexColors: true,
      side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -2,
    })],
  ];
  const surfaceNames = ["cobble", "asphalt", "path", "walk", "curb", "apron", "markings"];
  surfaces.forEach(([builder, material], i) => {
    const mesh = ribbonMesh(builder, material);
    if (mesh) {
      mesh.name = surfaceNames[i];
      group.add(mesh);
    }
  });
  return group;
}

/**
 * Faixas de pedestres e linha de retenção (Refino 6): nós onde 3+
 * trechos se encontram. Zebra em braço com largura que sustenta a
 * travessia quando o cruzamento tem via maior/terciária; no núcleo
 * histórico, só braço de via maior. Linha de retenção fica antes da
 * zebra, na metade de aproximação (mão direita), sem inventar
 * sentido único que o OSM local não traz.
 */
function buildCrosswalks(
  roads: Road[], heightAt: HeightAt, markings: RibbonBuilder,
): void {
  interface Arm { road: Road; dirX: number; dirZ: number }
  const nodes = new Map<string, { x: number; z: number; arms: Arm[] }>();
  const key = (x: number, z: number) => `${Math.round(x / 3)},${Math.round(z / 3)}`;

  for (const road of roads) {
    if (PEDESTRIAN.has(road.kind) || road.points.length < 2) continue;
    const ends: [number, number, number][] = [
      [road.points[0][0], road.points[0][2], 1],
      [road.points[road.points.length - 1][0],
       road.points[road.points.length - 1][2], -1],
    ];
    for (const [x, z, sign] of ends) {
      const neighbour = sign > 0 ? road.points[1] : road.points[road.points.length - 2];
      // Direção do nó para dentro do braço: vizinho menos ponta, nos
      // dois extremos. Multiplicar pelo sinal invertia o braço do
      // fim da via e jogava a zebra para fora do cruzamento.
      const dx = neighbour[0] - x;
      const dz = neighbour[2] - z;
      const len = Math.hypot(dx, dz) || 1;
      const k = key(x, z);
      if (!nodes.has(k)) nodes.set(k, { x, z, arms: [] });
      nodes.get(k)!.arms.push({ road, dirX: dx / len, dirZ: dz / len });
    }
  }

  let placed = 0;
  for (const node of nodes.values()) {
    if (node.arms.length < 3) continue;
    const hasMajor = node.arms.some((arm) => MAJOR.has(arm.road.kind));
    if (!hasMajor) continue;
    const historic = inHistoric(node.x, node.z);
    for (const arm of node.arms) {
      if (arm.road.kind === "service" || arm.road.width < 6.5 ||
          placed >= 420) continue;
      if (historic && !MAJOR.has(arm.road.kind)) continue;
      // Zebra a ~7 m do centro do cruzamento, atravessando a via.
      const cx = node.x + arm.dirX * 7;
      const cz = node.z + arm.dirZ * 7;
      const nx = -arm.dirZ;
      const nz = arm.dirX;
      const half = arm.road.width / 2 - 0.4;
      const stripe = 0.55;
      const gap = 0.55;
      for (let s = -half; s + stripe <= half; s += stripe + gap) {
        const profile = roadGradePoints(arm.road, heightAt);
        let gradeY = heightAt(cx, cz);
        let bestD2 = Infinity;
        for (const pt of profile) {
          const d2 = (pt.x - cx) ** 2 + (pt.z - cz) ** 2;
          if (d2 < bestD2) { bestD2 = d2; gradeY = pt.y; }
        }
        const p = (along: number, across: number): [number, number, number] => {
          const x = cx + arm.dirX * along + nx * across;
          const z = cz + arm.dirZ * along + nz * across;
          return [x, gradeY + ROAD_Y + 0.075 - ROAD_CROSSFALL * Math.abs(across), z];
        };
        quad(markings, [
          p(-1.4, s), p(-1.4, s + stripe), p(1.4, s), p(1.4, s + stripe),
        ], [[0, 0], [1, 0], [0, 1], [1, 1]]);
      }
      // Linha de retenção: 0,45 m antes da zebra, só na metade de
      // aproximação. Normal n=(-dirZ,dirX); a direita de quem chega
      // (sentido -dir) é -n, logo across negativo.
      const stopP = (along: number, across: number): [number, number, number] => {
        const x = node.x + arm.dirX * along + nx * across;
        const z = node.z + arm.dirZ * along + nz * across;
        return [x, heightAt(x, z) + ROAD_Y + 0.085 -
          ROAD_CROSSFALL * Math.abs(across), z];
      };
      quad(markings, [
        stopP(9.15, -half), stopP(9.15, -0.25),
        stopP(8.85, -half), stopP(8.85, -0.25),
      ], [[0, 0], [1, 0], [0, 1], [1, 1]]);
      placed++;
    }
  }
}

// ---------------------------------------------------------------------------
// Árvores e palmeiras
// ---------------------------------------------------------------------------

function pointInPolygon(x: number, z: number, polygon: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, zi] = polygon[i];
    const [xj, zj] = polygon[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

type TreeKind = "broadleaf" | "palm" | "mangrove";
interface TreeSpot { x: number; y: number; z: number; kind: TreeKind; pit?: boolean }

function treeSpots(
  areas: AreaLike[], heightAt: HeightAt,
  reject: (x: number, z: number) => boolean,
): TreeSpot[] {
  let seed = 42;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  // Candidatos por área primeiro; o teto global é distribuído em
  // round-robin para as primeiras áreas da lista não consumirem
  // todas as árvores e deixarem o resto da cidade pelado.
  const perArea: TreeSpot[][] = [];
  for (const area of areas) {
    const green = [
      "park", "garden", "wood", "forest", "grass",
      "nature_reserve", "tree_row", "wetland", "mangrove",
      "scrub", "heath", "cemetery", "orchard", "meadow",
    ].includes(area.kind);
    const beach = area.kind === "beach";
    if (!green && !beach) continue;
    const xs = area.polygon.map((p) => p[0]);
    const zs = area.polygon.map((p) => p[1]);
    const minX = Math.min(...xs), maxX = Math.max(...xs);
    const minZ = Math.min(...zs), maxZ = Math.max(...zs);
    // Densidade pela área real do polígono (a caixa envolvente
    // superestimava áreas diagonais/estreitas), ~1 árvore/850 m².
    let twiceArea = 0;
    let perimeter = 0;
    for (let i = 0; i < area.polygon.length; i++) {
      const p = area.polygon[i];
      const q = area.polygon[(i + 1) % area.polygon.length];
      twiceArea += p[0] * q[1] - q[0] * p[1];
      perimeter += Math.hypot(q[0] - p[0], q[1] - p[1]);
    }
    const polygonArea = Math.abs(twiceArea) / 2;
    // Densidade por tipo real da area: mata/mangue fecham copa,
    // grama/praca respiram, praia vira fileira de coqueiro.
    const perTree = area.kind === "wood" || area.kind === "forest" ||
        area.kind === "wetland" || area.kind === "mangrove" ? 420
      : area.kind === "grass" || area.kind === "meadow" ? 1500
      : beach ? 650 : 850;
    let wanted = Math.min(110, Math.max(3, Math.round(polygonArea / perTree)));
    if (area.kind === "tree_row") {
      // Fileira de árvores: manda o comprimento, não a área.
      wanted = Math.max(wanted, Math.min(24, Math.round(perimeter / 18)));
    }
    const found: TreeSpot[] = [];
    for (let tries = 0; tries < wanted * 16 && found.length < wanted; tries++) {
      const x = minX + random() * (maxX - minX);
      const z = minZ + random() * (maxZ - minZ);
      if (!pointInPolygon(x, z, area.polygon)) continue;
      // Nada de tronco sobre pista/calçada nem dentro de planta.
      if (reject(x, z)) continue;
      const groundY = heightAt(x, z);
      // Mangue onde a area declara wetland/mangrove ou onde o
      // terreno baixo de estuario encontra a agua; coqueiro na
      // praia/orla leste; resto copa larga.
      const kind: TreeKind =
        area.kind === "wetland" || area.kind === "mangrove" ||
        (groundY < 0.9 && x < 180 && area.kind !== "park")
          ? "mangrove"
          : beach || (groundY < 3 && x > 180) ? "palm" : "broadleaf";
      // Base a +0,18 m do terreno: fica plantada na área (+0,28 m)
      // sem flutuar nem afundar o tronco inteiro.
      found.push({ x, y: groundY + 0.18, z, kind });
    }
    if (found.length) perArea.push(found);
  }
  const spots: TreeSpot[] = [];
  // Refino 3: 1.300 arvores para 1,28 km2 de area verde era copa
  // rala sobre verde chapado. Instanciado: o custo e triangulo da
  // copa (~140) so nos tiles de detalhe visiveis.
  const cap = 2400;
  for (let round = 0; spots.length < cap; round++) {
    let added = false;
    for (const list of perArea) {
      if (round >= list.length) continue;
      spots.push(list[round]);
      added = true;
      if (spots.length >= cap) break;
    }
    if (!added) break;
  }
  return spots;
}

export function buildVegetation(
  areas: AreaLike[], heightAt: HeightAt, buildings: Building[] = [],
  roads: Road[] = [],
  options: { streetTrees?: boolean } = {},
): THREE.Group {
  const group = new THREE.Group();
  const grid = new BuildingGrid(buildings);
  const roadGrid = new RoadGrid(roads);
  const spots = treeSpots(areas, heightAt, (x, z) =>
    grid.contains(x, z) || roadGrid.onRoad(x, z, 0.35));
  // Refino 3 — arvores de calcada fora do nucleo historico (la a
  // rua estreita nao comporta; a arvore mora na praca). A cada
  // ~30 m alternando o lado, na borda externa da calcada nominal,
  // rejeitando planta de predio e pista/calcada de outra via.
  // Sem fonte de posicao real: e arborizacao tipica declarada,
  // nao inventario (ver docs/REFINO-3.md).
  if (options.streetTrees !== false) {
    let streetTrees = 0;
    for (const road of roads) {
      if (streetTrees >= 1000) break;
      if (PEDESTRIAN.has(road.kind) || road.kind === "service") continue;
      const walk = walkDesiredFor(road.kind);
      if (walk <= 0) continue;
      const half = road.width / 2;
      // Arborização irregular por quarteirão (Refino 8): trecho
      // denso a cada ~23 m, trecho pelado a cada ~38 m com falhas,
      // em vez da fileira de relógio a cada 30 m alternando lado.
      const mid = road.points[Math.floor(road.points.length / 2)];
      const blockIx = Math.floor((mid[0] + 56) / 112);
      const blockIz = Math.floor((mid[2] + 56) / 112);
      const spacing = 23 + cellHashS(blockIx, blockIz, 51) * 15;
      const density = 0.42 + cellHashS(blockIx, blockIz, 52) * 0.58;
      let travelled = seeded(road.id, 71) * spacing;
      let side = seeded(road.id, 72) > 0.5 ? 1 : -1;
      let seq = 0;
      for (let i = 0; i < road.points.length - 1 && streetTrees < 1000; i++) {
        const a = road.points[i];
        const b = road.points[i + 1];
        const dx = b[0] - a[0], dz = b[2] - a[2];
        const length = Math.hypot(dx, dz);
        if (length < 0.05) continue;
        const ux = dx / length, uz = dz / length;
        const nx = -uz, nz = ux;
        let d = spacing - (travelled % spacing);
        for (; d <= length && streetTrees < 1000; d += spacing) {
          seq++;
          if (seeded(road.id * 131 + seq, 73) > density) continue;
          if (seeded(road.id * 131 + seq, 74) > 0.28) side = -side;
          const axisX = a[0] + ux * d;
          const axisZ = a[2] + uz * d;
          if (inHistoric(axisX, axisZ)) continue;
          const jitter = (seeded(road.id * 131 + seq, 75) - 0.5) * 0.55;
          const offset = Math.min(
            half + walk - 0.28,
            Math.max(half + 0.58, half + walk - 0.52 + jitter),
          );
          const x = axisX + nx * side * offset;
          const z = axisZ + nz * side * offset;
          if (grid.contains(x, z)) continue;
          if (roadGrid.onRoad(x, z, -0.15, road.id)) continue;
          const groundY = heightAt(x, z);
          spots.push({
            x, y: groundY + 0.42, z, pit: true,
            kind: groundY < 3 && x > 180 ? "palm" : "broadleaf",
          });
          streetTrees++;
        }
        travelled += length;
      }
    }
  }
  const broadleaf = spots.filter((s) => s.kind === "broadleaf");
  const palms = spots.filter((s) => s.kind === "palm");
  const mangroves = spots.filter((s) => s.kind === "mangrove");

  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const position = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const color = new THREE.Color();

  // --- Árvores de copa larga: tronco + 3 esferas de copa ---
  if (broadleaf.length) {
    // Tronco com galhos primarios: a copa nao nasce de um poste.
    const trunkParts: THREE.BufferGeometry[] = [];
    const trunkMain = new THREE.CylinderGeometry(0.16, 0.3, 3.4, 6);
    trunkMain.translate(0, 1.7, 0);
    trunkParts.push(trunkMain);
    for (let b = 0; b < 4; b++) {
      const branch = new THREE.CylinderGeometry(0.045, 0.10, 2.1, 5);
      branch.translate(0, 1.05, 0);
      branch.rotateZ(0.62 + (b % 2) * 0.18);
      branch.rotateY((b / 4) * Math.PI * 2 + 0.4);
      branch.translate(0, 2.75, 0);
      trunkParts.push(branch);
    }
    const trunkGeo = mergeGeometries(
      trunkParts.map((g) => (g.index ? g.toNonIndexed() : g)), false,
    )!;
    const trunks = new THREE.InstancedMesh(
      trunkGeo,
      new THREE.MeshStandardMaterial({ color: 0x5d4633, roughness: 1 }),
      broadleaf.length,
    );
    const canopyParts: THREE.BufferGeometry[] = [];
    // Copa irregular: 6 massas deslocadas com vértices perturbados,
    // em vez de 3 esferas lisas (silhueta de desenho).
    const blobs: [number, number, number, number][] = [
      [0, 4.9, 0, 2.3], [1.6, 4.1, 0.7, 1.6], [-1.5, 4.2, -0.6, 1.55],
      [0.7, 5.6, -1.0, 1.45], [-0.9, 5.5, 1.1, 1.35], [0.2, 3.7, -1.6, 1.3],
      [1.9, 5.0, -0.9, 1.15],
    ];
    blobs.forEach(([x, y, z, r], blobIndex) => {
      const blob = new THREE.IcosahedronGeometry(r, 0);
      const pos = blob.attributes.position;
      const seen = new Map<string, number>();
      for (let i = 0; i < pos.count; i++) {
        const key = [pos.getX(i), pos.getY(i), pos.getZ(i)]
          .map((v) => v.toFixed(3)).join(",");
        if (!seen.has(key)) {
          seen.set(key, 0.78 + seeded(blobIndex * 131 + seen.size, 91) * 0.45);
        }
        const f = seen.get(key)!;
        pos.setXYZ(i, pos.getX(i) * f, pos.getY(i) * f * 0.88, pos.getZ(i) * f);
      }
      blob.computeVertexNormals();
      blob.translate(x, y, z);
      canopyParts.push(blob);
    });
    const canopyGeo = mergeGeometries(
      canopyParts.map((g) => (g.index ? g.toNonIndexed() : g)), false,
    )!;
    // Variação por vértice: base da copa escura/fria, topo claro
    // e quente (multiplica a cor da instância, instancing intacto).
    {
      const pos = canopyGeo.attributes.position;
      const colors = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        const t = THREE.MathUtils.clamp((pos.getY(i) - 2.2) / 5.2, 0, 1);
        const jitter = 0.88 + seeded(i, 41) * 0.24;
        colors.set([
          (0.42 + 0.72 * t) * jitter,
          (0.55 + 0.55 * t) * jitter,
          (0.40 + 0.50 * t) * jitter,
        ], i * 3);
      }
      canopyGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    }
    const leafTex = leafTexture();
    leafTex.map.repeat.set(3, 3);
    leafTex.bump.repeat.set(3, 3);
    leafTex.rough.repeat.set(3, 3);
    const canopies = new THREE.InstancedMesh(
      canopyGeo,
      new THREE.MeshStandardMaterial({
        roughness: 1, vertexColors: true,
        map: leafTex.map, bumpMap: leafTex.bump, bumpScale: 0.65,
        roughnessMap: leafTex.rough,
      }),
      broadleaf.length,
    );
    const greens = [0x2e5d33, 0x3a6b3a, 0x4a7a3a, 0x35663c, 0x2a5530, 0x527f42];
    const trunkTones = [0x5d4633, 0x6b5138, 0x4e3b2c, 0x75604a];
    broadleaf.forEach((spot, i) => {
      const s = 0.8 + seeded(i, 11) * 0.85;
      // Refino 4: inclinacao leve + escala nao uniforme por eixo
      // (mesma geometria instanciada, silhueta deixa de ser carimbo).
      euler.set(
        (seeded(i, 16) - 0.5) * 0.09,
        seeded(i, 12) * Math.PI * 2,
        (seeded(i, 17) - 0.5) * 0.09,
      );
      quaternion.setFromEuler(euler);
      position.set(spot.x, spot.y, spot.z); // spot.y já é terreno+0,18
      scale.set(
        s * (0.82 + seeded(i, 18) * 0.45),
        s * (0.88 + seeded(i, 13) * 0.42),
        s * (0.82 + seeded(i, 19) * 0.45),
      );
      matrix.compose(position, quaternion, scale);
      trunks.setMatrixAt(i, matrix);
      canopies.setMatrixAt(i, matrix);
      color.setHex(trunkTones[Math.floor(seeded(i, 20) * trunkTones.length)]);
      trunks.setColorAt(i, color);
      color.setHex(greens[Math.floor(seeded(i, 14) * greens.length)]);
      color.offsetHSL(
        (seeded(i, 26) - 0.5) * 0.05,
        (seeded(i, 27) - 0.5) * 0.14,
        (seeded(i, 15) - 0.5) * 0.09,
      );
      canopies.setColorAt(i, color);
    });
    if (trunks.instanceColor) trunks.instanceColor.needsUpdate = true;
    trunks.castShadow = true;
    canopies.castShadow = true;
    group.add(trunks, canopies);
    // Bougainvillea barata: cachos magenta/rosa instanciados na
    // borda da copa de ~18% das árvores (1 draw call extra).
    const flowering = broadleaf.filter((_, i) => seeded(i, 51) < 0.18);
    if (flowering.length) {
      const clusterGeo = new THREE.IcosahedronGeometry(0.85, 0);
      clusterGeo.scale(1.25, 0.62, 1.25);
      const clusters = new THREE.InstancedMesh(
        clusterGeo,
        new THREE.MeshStandardMaterial({
          roughness: 1, map: leafTex.map, bumpMap: leafTex.bump, bumpScale: 0.55,
          roughnessMap: leafTex.rough,
        }),
        flowering.length * 3,
      );
      let ci = 0;
      flowering.forEach((spot, i) => {
        for (let k = 0; k < 3; k++) {
          const angle = seeded(i * 3 + k, 52) * Math.PI * 2;
          const radius = 1.5 + seeded(i * 3 + k, 53) * 1.1;
          position.set(
            spot.x + Math.cos(angle) * radius,
            spot.y + 3.6 + seeded(i * 3 + k, 54) * 1.8,
            spot.z + Math.sin(angle) * radius,
          );
          euler.set(0, angle, 0);
          quaternion.setFromEuler(euler);
          const cs = 0.8 + seeded(i * 3 + k, 55) * 0.9;
          scale.set(cs, cs, cs);
          matrix.compose(position, quaternion, scale);
          clusters.setMatrixAt(ci, matrix);
          color.setHex(k % 2 ? 0xd96a96 : 0xc94f7c)
            .offsetHSL(0, 0, (seeded(i * 3 + k, 56) - 0.5) * 0.07);
          clusters.setColorAt(ci, color);
          ci++;
        }
      });
      clusters.castShadow = true;
      group.add(clusters);
    }
  }

  // --- Coqueiros da orla: tronco curvo em segmentos, folhas em
  // fita caída com nervura, cocos e folha seca pendurada. Antes era
  // cilindro reto + cones: silhueta de guarda-chuva de desenho.
  if (palms.length) {
    const trunkParts: THREE.BufferGeometry[] = [];
    let leanX = 0;
    for (let seg = 0; seg < 5; seg++) {
      const part = new THREE.CylinderGeometry(
        0.13 + (4 - seg) * 0.018, 0.15 + (4 - seg) * 0.02, 1.62, 7,
      );
      part.translate(0, 0.81, 0);
      part.rotateZ(-0.055 - seg * 0.018);
      part.translate(leanX, seg * 1.48, 0);
      leanX += 0.10 + seg * 0.035;
      trunkParts.push(part);
    }
    const trunkGeo = mergeGeometries(
      trunkParts.map((g) => (g.index ? g.toNonIndexed() : g)), false,
    )!;
    const trunks = new THREE.InstancedMesh(
      trunkGeo,
      new THREE.MeshStandardMaterial({ color: 0x9a938a, roughness: 1 }),
      palms.length,
    );
    // Folha em fita: 6 segmentos que sobem e caem, largura
    // afunilando; duas fileiras por folha (nervura central alta).
    const frondParts: THREE.BufferGeometry[] = [];
    const makeFrond = (angle: number, lift: number, length: number) => {
      const positions: number[] = [];
      const uvs: number[] = [];
      const indices: number[] = [];
      const segments = 6;
      for (let i = 0; i <= segments; i++) {
        const t = i / segments;
        const along = t * length;
        const y = Math.sin(t * Math.PI * 0.72) * lift -
          t * t * 1.55;
        const width = 0.34 * Math.sin(Math.PI * Math.min(1, t * 1.15)) + 0.015;
        positions.push(along, y, -width, along, y + 0.07, 0, along, y, width);
        uvs.push(t * 3, 0, t * 3, 0.5, t * 3, 1);
        if (i < segments) {
          const v = i * 3;
          indices.push(v, v + 3, v + 1, v + 1, v + 3, v + 4,
            v + 1, v + 4, v + 2, v + 2, v + 4, v + 5);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      geo.rotateY(angle);
      geo.translate(leanX, 7.55, 0);
      return geo;
    };
    for (let f = 0; f < 13; f++) {
      const angle = (f / 13) * Math.PI * 2 + (f % 3) * 0.16;
      frondParts.push(makeFrond(
        angle, 0.85 + (f % 4) * 0.16, 3.5 + (f % 3) * 0.35,
      ));
    }
    // Folhas secas penduradas sob a copa.
    for (let f = 0; f < 4; f++) {
      frondParts.push(makeFrond(f * 1.7 + 0.5, -0.55, 2.1));
    }
    const crown = new THREE.IcosahedronGeometry(0.42, 0);
    crown.translate(leanX, 7.5, 0);
    frondParts.push(crown);
    for (let c = 0; c < 5; c++) {
      const nut = new THREE.IcosahedronGeometry(0.14, 0);
      nut.translate(
        leanX + Math.cos(c * 1.26) * 0.28, 7.28,
        Math.sin(c * 1.26) * 0.28,
      );
      frondParts.push(nut);
    }
    const frondGeo = mergeGeometries(
      frondParts.map((g) => (g.index ? g.toNonIndexed() : g)), false,
    )!;
    {
      const pos = frondGeo.attributes.position;
      const colors = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        const t = THREE.MathUtils.clamp((pos.getY(i) - 5.4) / 2.8, 0, 1);
        const jitter = 0.88 + seeded(i, 61) * 0.24;
        colors.set([
          (0.46 + 0.62 * t) * jitter,
          (0.60 + 0.50 * t) * jitter,
          (0.42 + 0.46 * t) * jitter,
        ], i * 3);
      }
      frondGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    }
    const palmLeafBase = leafTexture();
    const palmLeaf = {
      map: palmLeafBase.map.clone(),
      bump: palmLeafBase.bump.clone(),
      rough: palmLeafBase.rough.clone(),
    };
    palmLeaf.map.repeat.set(2, 5);
    palmLeaf.bump.repeat.set(2, 5);
    palmLeaf.rough.repeat.set(2, 5);
    palmLeaf.map.needsUpdate = true;
    palmLeaf.bump.needsUpdate = true;
    palmLeaf.rough.needsUpdate = true;
    const fronds = new THREE.InstancedMesh(
      frondGeo,
      new THREE.MeshStandardMaterial({
        roughness: 1, vertexColors: true, side: THREE.DoubleSide,
        map: palmLeaf.map, bumpMap: palmLeaf.bump, bumpScale: 0.45,
        roughnessMap: palmLeaf.rough,
      }),
      palms.length,
    );
    palms.forEach((spot, i) => {
      const s = 0.85 + seeded(i, 21) * 0.6;
      euler.set(
        (seeded(i, 22) - 0.5) * 0.13,
        seeded(i, 23) * Math.PI * 2,
        (seeded(i, 24) - 0.5) * 0.13,
      );
      quaternion.setFromEuler(euler);
      position.set(spot.x, spot.y, spot.z);
      scale.set(
        s * (0.9 + seeded(i, 28) * 0.25),
        s * (0.9 + seeded(i, 29) * 0.3),
        s * (0.9 + seeded(i, 30) * 0.25),
      );
      matrix.compose(position, quaternion, scale);
      trunks.setMatrixAt(i, matrix);
      fronds.setMatrixAt(i, matrix);
      color.setHex(0x8f887c).offsetHSL(0, 0, (seeded(i, 31) - 0.5) * 0.08);
      trunks.setColorAt(i, color);
      color.setHex(0x3f7040).offsetHSL(
        (seeded(i, 32) - 0.5) * 0.04,
        (seeded(i, 33) - 0.5) * 0.12,
        (seeded(i, 25) - 0.5) * 0.09,
      );
      fronds.setColorAt(i, color);
    });
    if (trunks.instanceColor) trunks.instanceColor.needsUpdate = true;
    trunks.castShadow = true;
    fronds.castShadow = true;
    group.add(trunks, fronds);
  }

  // --- Mangue: raizes-escora sobre a lama/agua + copa baixa e
  // larga. Sem isto o estuario era arvore de praca dentro do rio.
  if (mangroves.length) {
    const rootParts: THREE.BufferGeometry[] = [];
    const stem = new THREE.CylinderGeometry(0.13, 0.22, 3.1, 6);
    stem.translate(0, 1.55, 0);
    rootParts.push(stem);
    for (let r = 0; r < 7; r++) {
      const root = new THREE.CylinderGeometry(0.035, 0.07, 1.9, 5);
      root.translate(0, 0.95, 0);
      root.rotateZ(0.72);
      root.rotateY((r / 7) * Math.PI * 2);
      root.translate(0, 0.55, 0);
      rootParts.push(root);
    }
    const rootGeo = mergeGeometries(
      rootParts.map((g) => (g.index ? g.toNonIndexed() : g)), false,
    )!;
    const roots = new THREE.InstancedMesh(
      rootGeo,
      new THREE.MeshStandardMaterial({ color: 0x4d3d31, roughness: 1 }),
      mangroves.length,
    );
    const canopyParts: THREE.BufferGeometry[] = [];
    for (const [x, y, z, r] of [
      [0, 4.2, 0, 2.5], [1.8, 3.7, 0.6, 1.7], [-1.7, 3.8, -0.5, 1.6],
      [0.6, 4.9, -1.1, 1.5], [-0.8, 4.8, 1.1, 1.4],
    ] as const) {
      const blob = new THREE.IcosahedronGeometry(r, 0);
      blob.scale(1.15, 0.72, 1.15);
      blob.translate(x, y, z);
      canopyParts.push(blob);
    }
    const canopyGeo = mergeGeometries(
      canopyParts.map((g) => (g.index ? g.toNonIndexed() : g)), false,
    )!;
    const leafTex = leafTexture();
    const canopies = new THREE.InstancedMesh(
      canopyGeo,
      new THREE.MeshStandardMaterial({
        roughness: 1, map: leafTex.map, bumpMap: leafTex.bump,
        bumpScale: 0.6, roughnessMap: leafTex.rough,
      }),
      mangroves.length,
    );
    mangroves.forEach((spot, i) => {
      const s = 0.8 + seeded(i, 81) * 0.75;
      euler.set(0, seeded(i, 82) * Math.PI * 2, 0);
      quaternion.setFromEuler(euler);
      position.set(spot.x, spot.y - 0.25, spot.z);
      scale.set(s * (0.9 + seeded(i, 83) * 0.35), s, s * (0.9 + seeded(i, 84) * 0.35));
      matrix.compose(position, quaternion, scale);
      roots.setMatrixAt(i, matrix);
      canopies.setMatrixAt(i, matrix);
      color.setHex(0x2f5c38).offsetHSL(
        (seeded(i, 85) - 0.5) * 0.04, 0, (seeded(i, 86) - 0.5) * 0.08,
      );
      canopies.setColorAt(i, color);
    });
    roots.castShadow = true;
    canopies.castShadow = true;
    group.add(roots, canopies);
  }

  // Sombra de contato barata sob copa/coqueiro/mangue: disco
  // instanciado que ancora a arvore mesmo quando a sombra dinamica
  // cai no degrau economico de qualidade.
  if (spots.length) {
    const shadowGeo = new THREE.CircleGeometry(1, 18);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadows = new THREE.InstancedMesh(
      shadowGeo,
      new THREE.MeshBasicMaterial({
        color: 0x14200f, transparent: true, opacity: 0.20,
        depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1,
      }),
      spots.length,
    );
    shadows.name = "vegetation-contact-shadows";
    spots.forEach((spot, i) => {
      const radius = spot.pit ? 1.45
        : spot.kind === "palm" ? 1.7
        : spot.kind === "mangrove" ? 3.1 : 2.7;
      euler.set(0, seeded(i, 91) * Math.PI, 0);
      quaternion.setFromEuler(euler);
      position.set(spot.x, spot.y + 0.05, spot.z);
      scale.set(radius, 1, radius * (0.78 + seeded(i, 92) * 0.3));
      matrix.compose(position, quaternion, scale);
      shadows.setMatrixAt(i, matrix);
    });
    shadows.renderOrder = 1;
    group.add(shadows);
    // Canteiro de terra da árvore de calçada: disco escuro com
    // borda de terra solta sobre a placa da calçada (1 draw).
    const pitSpots = spots.filter((spot) => spot.pit);
    if (pitSpots.length) {
      const pitGeo = new THREE.CircleGeometry(0.88, 14);
      pitGeo.rotateX(-Math.PI / 2);
      const pits = new THREE.InstancedMesh(
        pitGeo,
        new THREE.MeshStandardMaterial({
          roughness: 1, polygonOffset: true, polygonOffsetFactor: -2,
        }),
        pitSpots.length,
      );
      pits.name = "street-tree-pits";
      pitSpots.forEach((spot, i) => {
        euler.set(0, seeded(i, 431) * Math.PI, 0);
        quaternion.setFromEuler(euler);
        position.set(spot.x, spot.y + 0.045, spot.z);
        const ps = 0.85 + seeded(i, 432) * 0.4;
        scale.set(ps, 1, ps * (0.82 + seeded(i, 433) * 0.3));
        matrix.compose(position, quaternion, scale);
        pits.setMatrixAt(i, matrix);
        color.setHex(seeded(i, 434) < 0.3 ? 0x6b5a44 : 0x4e4034)
          .offsetHSL(0, 0, (seeded(i, 435) - 0.5) * 0.05);
        pits.setColorAt(i, color);
      });
      pits.receiveShadow = true;
      pits.renderOrder = 2;
      group.add(pits);
    }
  }

  // Tufos de grama/mato e grama seca de praia perto do chao:
  // cruz de laminas afuniladas instanciada, teto por lote, so em
  // area verde/praia real do OSM e fora de pista/planta.
  {
    const tuftSpots: { x: number; y: number; z: number; dry: boolean }[] = [];
    let seed = 1234567;
    const random = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const tuftAreas = areas.filter((area) => [
      "grass", "park", "garden", "meadow", "beach", "scrub", "heath",
    ].includes(area.kind));
    for (const area of tuftAreas) {
      if (tuftSpots.length >= 1500) break;
      const xs = area.polygon.map((pt) => pt[0]);
      const zs = area.polygon.map((pt) => pt[1]);
      const minX = Math.min(...xs), maxX = Math.max(...xs);
      const minZ = Math.min(...zs), maxZ = Math.max(...zs);
      const wanted = Math.min(180, Math.max(12,
        Math.round((maxX - minX) * (maxZ - minZ) / 900)));
      for (let tries = 0; tries < wanted * 10 &&
           tuftSpots.length < 1500; tries++) {
        const x = minX + random() * (maxX - minX);
        const z = minZ + random() * (maxZ - minZ);
        if (!pointInPolygon(x, z, area.polygon)) continue;
        // Folga pelo raio do tufo: centro fora da via nao basta.
        if (grid.contains(x, z) || roadGrid.onRoad(x, z, 0.55)) continue;
        tuftSpots.push({
          x, y: heightAt(x, z) + 0.30, z, dry: area.kind === "beach",
        });
        if (tuftSpots.length >= wanted && random() > 0.5) break;
      }
    }
    if (tuftSpots.length) {
      const bladeParts: THREE.BufferGeometry[] = [];
      for (let b = 0; b < 3; b++) {
        const blade = new THREE.ConeGeometry(0.30, 0.62, 4);
        blade.scale(1, 1, 0.22);
        blade.translate(0, 0.31, 0);
        blade.rotateY((b / 3) * Math.PI);
        bladeParts.push(blade);
      }
      const tuftGeo = mergeGeometries(
        bladeParts.map((g) => (g.index ? g.toNonIndexed() : g)), false,
      )!;
      const tufts = new THREE.InstancedMesh(
        tuftGeo,
        new THREE.MeshStandardMaterial({ roughness: 1, side: THREE.DoubleSide }),
        tuftSpots.length,
      );
      tufts.name = "grass-tufts";
      tuftSpots.forEach((spot, i) => {
        euler.set(
          (seeded(i, 93) - 0.5) * 0.22,
          seeded(i, 94) * Math.PI * 2,
          (seeded(i, 95) - 0.5) * 0.22,
        );
        quaternion.setFromEuler(euler);
        position.set(spot.x, spot.y, spot.z);
        const s = 0.75 + seeded(i, 96) * 0.9;
        scale.set(s, s * (0.8 + seeded(i, 97) * 0.7), s);
        matrix.compose(position, quaternion, scale);
        tufts.setMatrixAt(i, matrix);
        const blockDry = cellHashS(
          Math.floor((spot.x + 56) / 112), Math.floor((spot.z + 56) / 112), 61,
        );
        color.setHex(spot.dry ? 0xa99a5e : 0x55783f)
          .lerp(new THREE.Color(0x9a9455), spot.dry ? 0.2 : blockDry * 0.45)
          .offsetHSL(
            (seeded(i, 98) - 0.5) * 0.05, 0, (seeded(i, 99) - 0.5) * 0.10,
          );
        tufts.setColorAt(i, color);
      });
      tufts.castShadow = false;
      tufts.receiveShadow = true;
      group.add(tufts);
    }
    group.userData.vegetationCounts = {
      broadleaf: broadleaf.length, palms: palms.length,
      mangroves: mangroves.length, tufts: tuftSpots.length,
      contactShadows: spots.length,
    };
  }

  // Microvariação do chão verde/mangue (Refino 8): manchas
  // instanciadas de umidade, lama, areia seca e serapilheira sobre
  // a área OSM real + arbustos baixos. Sem isto praça/mata/mangue
  // eram um tapete verde chapado com árvores espetadas. Tetos por
  // lote: 800 manchas (9 tris) + 420 arbustos (20 tris), 2 draws.
  {
    interface PatchSpot {
      x: number; y: number; z: number; kind: string; groundY: number;
      radius: number;
    }
    const patchSpots: PatchSpot[] = [];
    const shrubSpots: PatchSpot[] = [];
    let seed = 7654321;
    const random = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const patchAreas = areas.filter((area) => [
      "grass", "park", "garden", "meadow", "beach", "scrub", "heath",
      "wood", "forest", "wetland", "mangrove", "cemetery", "orchard",
    ].includes(area.kind));
    for (const area of patchAreas) {
      if (patchSpots.length >= 800 && shrubSpots.length >= 420) break;
      const xs = area.polygon.map((pt) => pt[0]);
      const zs = area.polygon.map((pt) => pt[1]);
      const minX = Math.min(...xs), maxX = Math.max(...xs);
      const minZ = Math.min(...zs), maxZ = Math.max(...zs);
      const wanted = Math.min(90, Math.max(10,
        Math.round((maxX - minX) * (maxZ - minZ) / 2600)));
      let placedHere = 0;
      for (let tries = 0; tries < wanted * 12 && placedHere < wanted; tries++) {
        const x = minX + random() * (maxX - minX);
        const z = minZ + random() * (maxZ - minZ);
        if (!pointInPolygon(x, z, area.polygon)) continue;
        // Refino 9: mancha menor (1,3–3,4 m) e folga pelo raio —
        // o disco de até 6,5 m com centro válido invadia rua,
        // calçada e planta e lia como cunha verde sobre o passeio.
        const radius = 1.3 + random() * 2.1;
        if (grid.contains(x, z) ||
            roadGrid.onRoad(x, z, radius * 0.82)) continue;
        if (grid.contains(x + radius * 0.8, z) ||
            grid.contains(x - radius * 0.8, z) ||
            grid.contains(x, z + radius * 0.8) ||
            grid.contains(x, z - radius * 0.8)) continue;
        const groundY = heightAt(x, z);
        if (patchSpots.length < 800) {
          patchSpots.push({
            x, y: groundY + 0.34, z, kind: area.kind, groundY, radius,
          });
        }
        // Arbusto só onde a área sustenta mato (não em gramado/praia).
        if (shrubSpots.length < 420 && random() < 0.42 &&
            ["scrub", "heath", "wood", "forest", "park", "wetland",
             "mangrove", "cemetery"].includes(area.kind)) {
          shrubSpots.push({
            x, y: groundY + 0.52, z, kind: area.kind, groundY, radius: 1,
          });
        }
        placedHere++;
      }
    }
    if (patchSpots.length) {
      const patchGeo = new THREE.CircleGeometry(1, 9);
      patchGeo.rotateX(-Math.PI / 2);
      const patches = new THREE.InstancedMesh(
        patchGeo,
        new THREE.MeshStandardMaterial({
          roughness: 1, transparent: true, opacity: 0.52,
          depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1,
        }),
        patchSpots.length,
      );
      patches.name = "ground-micro-patches";
      patchSpots.forEach((spot, i) => {
        euler.set(0, seeded(i, 441) * Math.PI * 2, 0);
        quaternion.setFromEuler(euler);
        position.set(spot.x, spot.y, spot.z);
        const radius = spot.radius;
        scale.set(radius, 1, radius * (0.55 + seeded(i, 443) * 0.4));
        matrix.compose(position, quaternion, scale);
        patches.setMatrixAt(i, matrix);
        const wet = spot.kind === "wetland" || spot.kind === "mangrove" ||
          spot.groundY < 1.1;
        const hex = spot.kind === "beach" ? 0xcbb98d
          : wet ? (seeded(i, 444) < 0.55 ? 0x5d4f3a : 0x44583a)
          : spot.kind === "wood" || spot.kind === "forest" ? 0x6b5a3e
          : seeded(i, 444) < 0.42 ? 0x8a9455 : 0x4e6b3e;
        color.setHex(hex).offsetHSL(
          (seeded(i, 445) - 0.5) * 0.03, 0, (seeded(i, 446) - 0.5) * 0.06,
        );
        patches.setColorAt(i, color);
      });
      patches.receiveShadow = true;
      patches.renderOrder = 1;
      group.add(patches);
    }
    if (shrubSpots.length) {
      const shrubGeo = new THREE.IcosahedronGeometry(0.78, 0);
      shrubGeo.scale(1.25, 0.58, 1.1);
      const shrubs = new THREE.InstancedMesh(
        shrubGeo,
        new THREE.MeshStandardMaterial({ roughness: 1 }),
        shrubSpots.length,
      );
      shrubs.name = "shrubs";
      shrubSpots.forEach((spot, i) => {
        euler.set(0, seeded(i, 451) * Math.PI * 2, 0);
        quaternion.setFromEuler(euler);
        position.set(spot.x, spot.y, spot.z);
        const ss = 0.7 + seeded(i, 452) * 1.15;
        scale.set(ss, ss * (0.75 + seeded(i, 453) * 0.5), ss);
        matrix.compose(position, quaternion, scale);
        shrubs.setMatrixAt(i, matrix);
        const wet = spot.kind === "wetland" || spot.kind === "mangrove";
        color.setHex(wet ? 0x33543c
          : [0x3a6b3a, 0x4a7a3a, 0x55783f, 0x6b7a42][
              Math.floor(seeded(i, 454) * 4)])
          .offsetHSL(0, 0, (seeded(i, 455) - 0.5) * 0.07);
        shrubs.setColorAt(i, color);
      });
      shrubs.castShadow = false;
      shrubs.receiveShadow = true;
      group.add(shrubs);
    }
    const counts = group.userData.vegetationCounts as Record<string, number>;
    if (counts) {
      counts.groundPatches = patchSpots.length;
      counts.shrubs = shrubSpots.length;
    }
  }

  return group;
}

// ---------------------------------------------------------------------------
// Postes de iluminação e fios
// ---------------------------------------------------------------------------

interface LampSpot {
  x: number; y: number; z: number;
  facing: number; // rotação Y: braço apontando para a rua
  historic: boolean;
  roadId: number;
  side: number;
  seq: number; // ordem ao longo da via (fio só entre consecutivos)
  baseLift: number; // base sobre o terreno (calçada ou beira da pista)
}

export function buildStreetLights(
  roads: Road[], heightAt: HeightAt, buildings: Building[] = [],
): THREE.Group {
  const group = new THREE.Group();
  const spots: LampSpot[] = [];
  const grid = new BuildingGrid(buildings);
  const roadGrid = new RoadGrid(roads);

  for (const road of roads) {
    if (PEDESTRIAN.has(road.kind) || road.kind === "service") continue;
    const spacing = 50;
    const half = road.width / 2;
    const walkDesired = walkDesiredFor(road.kind);
    let travelled = seeded(road.id, 31) * spacing;
    let side = seeded(road.id, 32) > 0.5 ? 1 : -1;
    let seq = 0;
    for (let i = 0; i < road.points.length - 1; i++) {
      const a = road.points[i];
      const b = road.points[i + 1];
      const dx = b[0] - a[0];
      const dz = b[2] - a[2];
      const length = Math.hypot(dx, dz);
      if (length < 0.05) continue;
      const ux = dx / length;
      const uz = dz / length;
      const nx = -uz;
      const nz = ux;
      let d = spacing - (travelled % spacing);
      for (; d <= length && spots.length < 2000; d += spacing) {
        side = -side;
        const axisX = a[0] + ux * d;
        const axisZ = a[2] + uz * d;
        // Offset pela calçada ajustada à fachada real (mesmo fit de
        // buildStreets, recalculado aqui com o BuildingGrid): poste
        // perto da borda externa da calçada, não a meia-pista+1 m
        // fixo que caía dentro de casarão em rua estreita.
        const clear = grid.clearance(
          axisX, axisZ, nx * side, nz * side, half + walkDesired + 0.4,
        );
        const halfSide = clear < 0.35
          ? 0
          : Math.min(half, Math.max(0.25, clear - 0.08));
        let walkSide = Math.min(walkDesired, clear - halfSide - 0.08);
        if (walkSide < 0.45) walkSide = 0;
        const offset = walkSide > 0
          ? halfSide + walkSide - 0.35
          : Math.min(half + 0.55, clear - 0.35);
        // Sem vão para o poste fora da pista: não planta.
        if (offset < halfSide + 0.2) continue;
        const x = axisX + nx * side * offset;
        const z = axisZ + nz * side * offset;
        if (grid.contains(x, z)) continue; // poste não nasce dentro de casa
        // Nem sobre a pista/calçada de outra via (esquina/cruzamento).
        if (roadGrid.onRoad(x, z, 0.25, road.id)) continue;
        spots.push({
          x, y: heightAt(x, z), z,
          // Braço local +Z girado para apontar da calçada para a rua.
          facing: Math.atan2(-nx * side, -nz * side),
          historic: inHistoric(x, z),
          roadId: road.id,
          side,
          seq: seq++,
          baseLift: walkSide > 0 ? ROAD_Y + WALK_LIFT - 0.05 : ROAD_Y - 0.06,
        });
      }
      travelled += length;
    }
  }
  if (!spots.length) return group;

  // Poste: mastro + braço curvo simples; luminária separada (acesa à noite
  // numa fase futura — por ora, vidro claro).
  const poleParts: THREE.BufferGeometry[] = [];
  const mast = new THREE.CylinderGeometry(0.07, 0.11, 6.2, 6);
  mast.translate(0, 3.1, 0);
  poleParts.push(mast);
  const arm = new THREE.CylinderGeometry(0.05, 0.05, 1.7, 5);
  arm.rotateX(Math.PI / 2.4);
  arm.translate(0, 6.35, 0.72);
  poleParts.push(arm);
  const poles = new THREE.InstancedMesh(
    mergeGeometries(poleParts.map((g) => (g.index ? g.toNonIndexed() : g)), false)!,
    new THREE.MeshStandardMaterial({ color: 0x3d4a44, roughness: 0.6, metalness: 0.55 }),
    spots.length,
  );
  const headGeo = new THREE.BoxGeometry(0.34, 0.16, 0.85);
  headGeo.translate(0, 6.62, 1.45);
  const headMaterial = new THREE.MeshStandardMaterial({
    color: 0xf7ecd2, roughness: 0.35,
    emissive: 0xffdf9e, emissiveIntensity: 0.08,
  });
  // Refino 7: luminaria acende no crepusculo/noite (registro fraco:
  // material de tile descartado nao fica preso no controlador).
  registerNightMaterial(headMaterial, { day: 0.08, night: 2.6 });
  const heads = new THREE.InstancedMesh(headGeo, headMaterial, spots.length);
  // Halo + poco de luz no chao, instanciados: iluminacao publica
  // legivel sem PointLight por poste (inviavel no A56).
  const haloMaterial = new THREE.MeshBasicMaterial({
    color: 0xffd98a, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
  });
  registerNightMaterial(haloMaterial, {
    kind: "opacity", day: 0, night: 0.34,
  });
  const halos = new THREE.InstancedMesh(
    new THREE.SphereGeometry(1.15, 10, 7), haloMaterial, spots.length,
  );
  halos.name = "streetlight-halos";
  halos.castShadow = false;
  halos.receiveShadow = false;
  halos.renderOrder = 4;
  const poolMaterial = new THREE.MeshBasicMaterial({
    color: 0xffc978, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2,
  });
  registerNightMaterial(poolMaterial, {
    kind: "opacity", day: 0, night: 0.20,
  });
  const poolGeo = new THREE.CircleGeometry(5.6, 20);
  poolGeo.rotateX(-Math.PI / 2);
  const pools = new THREE.InstancedMesh(poolGeo, poolMaterial, spots.length);
  pools.name = "streetlight-pools";
  pools.castShadow = false;
  pools.receiveShadow = false;
  pools.renderOrder = 2;

  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const position = new THREE.Vector3();
  const scale = new THREE.Vector3();
  spots.forEach((spot, i) => {
    // Poste do núcleo histórico é mais baixo, como os de Olinda antiga.
    const s = spot.historic ? 0.78 : 1;
    euler.set(0, spot.facing, 0);
    quaternion.setFromEuler(euler);
    position.set(spot.x, spot.y + spot.baseLift, spot.z);
    scale.set(s, s, s);
    matrix.compose(position, quaternion, scale);
    poles.setMatrixAt(i, matrix);
    heads.setMatrixAt(i, matrix);
    // Halo centrado na luminaria; poco deslocado para a pista
    // (braco local +Z ja aponta da calcada para a rua).
    const headLocal = new THREE.Vector3(0, 6.62, 1.45)
      .multiplyScalar(s).applyQuaternion(quaternion);
    position.set(
      spot.x + headLocal.x,
      spot.y + spot.baseLift + headLocal.y,
      spot.z + headLocal.z,
    );
    scale.set(s, s * 0.72, s);
    matrix.compose(position, quaternion, scale);
    halos.setMatrixAt(i, matrix);
    const poolLocal = new THREE.Vector3(0, 0, 2.6)
      .multiplyScalar(s).applyQuaternion(quaternion);
    position.set(
      spot.x + poolLocal.x,
      spot.y + spot.baseLift + 0.06,
      spot.z + poolLocal.z,
    );
    scale.set(s, 1, s * 1.35);
    matrix.compose(position, quaternion, scale);
    pools.setMatrixAt(i, matrix);
  });
  poles.castShadow = true;
  group.add(poles, heads, halos, pools);
  group.userData.streetlightCount = spots.length;

  // Fios só entre postes consecutivos da mesma via, com teto de
  // 60 m e barriga no meio. Antes ligava o mesmo lado a ~100 m
  // (postes alternados a cada 50 m) e até 130 m quando um poste
  // era rejeitado — vão irreal para fio de rua.
  const wirePositions: number[] = [];
  const byRoad = new Map<number, LampSpot[]>();
  for (const spot of spots) {
    if (!byRoad.has(spot.roadId)) byRoad.set(spot.roadId, []);
    byRoad.get(spot.roadId)!.push(spot);
  }
  for (const list of byRoad.values()) {
    list.sort((p, q) => p.seq - q.seq);
    for (let i = 0; i < list.length - 1; i++) {
      const a = list[i];
      const b = list[i + 1];
      if (b.seq !== a.seq + 1) continue;
      const dist = Math.hypot(b.x - a.x, b.z - a.z);
      if (dist > 60) continue;
      const topA = a.y + a.baseLift + (a.historic ? 4.9 : 6.25);
      const topB = b.y + b.baseLift + (b.historic ? 4.9 : 6.25);
      const sag = Math.min(1.6, dist * 0.035);
      // Refino 3: feixe de 3 fios (energia + telefonia) em vez de
      // um fio solitario — e o que a rua brasileira mostra.
      for (const drop of [0, 0.38, 0.72]) {
        let prev: [number, number, number] = [a.x, topA - drop, a.z];
        for (let step = 1; step <= 4; step++) {
          const t = step / 4;
          const point: [number, number, number] = [
            a.x + (b.x - a.x) * t,
            topA + (topB - topA) * t - Math.sin(t * Math.PI) * sag - drop,
            a.z + (b.z - a.z) * t,
          ];
          wirePositions.push(...prev, ...point);
          prev = point;
        }
      }
    }
  }
  if (wirePositions.length) {
    const wireGeo = new THREE.BufferGeometry();
    wireGeo.setAttribute(
      "position", new THREE.Float32BufferAttribute(wirePositions, 3),
    );
    group.add(new THREE.LineSegments(
      wireGeo,
      new THREE.LineBasicMaterial({ color: 0x2b2f33, transparent: true, opacity: 0.5 }),
    ));
  }
  return group;
}


// ---------------------------------------------------------------------------
// Mobiliario urbano instanciado (Refino 5)
// ---------------------------------------------------------------------------

/**
 * Rua viva perto do avatar, sem inventar comercio/marca: placas
 * genericas sem texto, lixeiras, balizadores, tampas de bueiro,
 * bocas de lobo e entulho discreto junto ao meio-fio. Tudo
 * instanciado (10 draw calls por lote), tetos por lote e LOD
 * "detail" no main (some alem de 340 m no celular). Posicoes ao
 * longo do tracado real OSM, rejeitadas dentro de planta e sobre
 * pista/calcada de outra via.
 */
export function buildStreetFurniture(
  roads: Road[], heightAt: HeightAt, buildings: Building[] = [],
): THREE.Group {
  const group = new THREE.Group();
  group.name = "street-furniture";
  const grid = new BuildingGrid(buildings);
  const roadGrid = new RoadGrid(roads);
  interface Spot { x: number; y: number; z: number; yaw: number; seed: number }
  const signs: Spot[] = [], bins: Spot[] = [], bollards: Spot[] = [];
  const manholes: Spot[] = [], drains: Spot[] = [], debris: Spot[] = [];
  const benches: Spot[] = [], planters: Spot[] = [];
  const caps = {
    signs: 220, bins: 160, bollards: 260, manholes: 300,
    drains: 220, debris: 90, benches: 120, planters: 140,
  };

  for (const road of roads) {
    if (PEDESTRIAN.has(road.kind) || road.kind === "service") continue;
    const half = road.width / 2;
    const walk = walkDesiredFor(road.kind);
    // Densidade de mobiliário por quarteirão (Refino 8): trecho
    // comercial/praça concentra banco/floreira/lixeira a cada
    // ~30 m; trecho residencial espaça até ~48 m.
    const mid = road.points[Math.floor(road.points.length / 2)];
    const spacing = 30 + cellHashS(
      Math.floor((mid[0] + 56) / 112), Math.floor((mid[2] + 56) / 112), 71,
    ) * 18;
    let travelled = seeded(road.id, 201) * spacing;
    for (let i = 0; i < road.points.length - 1; i++) {
      const a = road.points[i], b = road.points[i + 1];
      const dx = b[0] - a[0], dz = b[2] - a[2];
      const length = Math.hypot(dx, dz);
      if (length < 0.05) continue;
      const ux = dx / length, uz = dz / length;
      const nx = -uz, nz = ux;
      let d = spacing - (travelled % spacing);
      for (; d <= length; d += spacing) {
        const axisX = a[0] + ux * d, axisZ = a[2] + uz * d;
        const seq = Math.floor((travelled + d) / spacing);
        const side = seeded(road.id * 131 + seq, 202) > 0.5 ? 1 : -1;
        const pick = seeded(road.id * 131 + seq, 203);
        // Tampa na pista (deslocada do eixo, fora da faixa central).
        if (manholes.length < caps.manholes && pick < 0.72) {
          const off = (half * 0.45) * (seeded(road.id + seq, 204) > 0.5 ? 1 : -1);
          const x = axisX + nx * off, z = axisZ + nz * off;
          if (!grid.contains(x, z)) {
            manholes.push({ x, y: heightAt(x, z) + ROAD_Y + 0.045, z,
              yaw: seeded(road.id + seq, 205) * Math.PI, seed: road.id + seq });
          }
        }
        if (walk <= 0) continue;
        const clear = grid.clearance(axisX, axisZ, nx * side, nz * side, half + walk + 0.4);
        const offset = Math.min(half + walk - 0.38, clear - 0.38);
        if (offset < half + 0.25) continue;
        const x = axisX + nx * side * offset;
        const z = axisZ + nz * side * offset;
        if (grid.contains(x, z) || roadGrid.onRoad(x, z, 0.15, road.id)) continue;
        const spot: Spot = {
          x, y: heightAt(x, z) + ROAD_Y + WALK_LIFT - 0.03, z,
          yaw: Math.atan2(-nx * side, -nz * side), seed: road.id * 131 + seq,
        };
        // Banco/floreira só onde a calçada real é larga (vão livre
        // >= 1,85 m): é justamente a calçada larga vazia do
        // screenshot que ganha uso, sem bloquear passeio estreito.
        const wideWalk = clear - half >= 1.85;
        if (pick < 0.22 && signs.length < caps.signs) signs.push(spot);
        else if (pick < 0.36 && bins.length < caps.bins) bins.push(spot);
        else if (pick < 0.54 && bollards.length < caps.bollards) bollards.push(spot);
        else if (pick < 0.67 && wideWalk && benches.length < caps.benches) {
          benches.push(spot);
        } else if (pick < 0.78 && wideWalk && planters.length < caps.planters) {
          planters.push(spot);
        } else if (pick < 0.88 && drains.length < caps.drains) {
          drains.push({ ...spot,
            x: axisX + nx * side * (half - 0.28),
            z: axisZ + nz * side * (half - 0.28),
            y: heightAt(axisX, axisZ) + ROAD_Y + 0.05 });
        } else if (debris.length < caps.debris) debris.push(spot);
      }
      travelled += length;
    }
  }

  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const color = new THREE.Color();
  const addInstanced = (
    name: string, geo: THREE.BufferGeometry, mat: THREE.Material,
    spots: Spot[], colors?: number[], flat = false,
  ): void => {
    if (!spots.length) return;
    const mesh = new THREE.InstancedMesh(geo, mat, spots.length);
    mesh.name = name;
    spots.forEach((spot, i) => {
      euler.set(flat ? -Math.PI / 2 : 0, flat ? 0 : spot.yaw, flat ? spot.yaw : 0);
      quaternion.setFromEuler(euler);
      pos.set(spot.x, spot.y, spot.z);
      const s = 0.92 + seeded(spot.seed, 206) * 0.16;
      scl.set(s, s, s);
      matrix.compose(pos, quaternion, scl);
      mesh.setMatrixAt(i, matrix);
      if (colors) {
        color.setHex(colors[Math.floor(seeded(spot.seed, 207) * colors.length)]);
        mesh.setColorAt(i, color);
      }
    });
    mesh.castShadow = !flat;
    mesh.receiveShadow = true;
    group.add(mesh);
  };

  const metal = new THREE.MeshStandardMaterial({
    color: 0x596066, roughness: 0.48, metalness: 0.72, envMapIntensity: 0.7,
  });
  // Placa: poste + chapa generica colorida (sem texto/marca).
  const signPole = new THREE.CylinderGeometry(0.035, 0.045, 2.5, 6);
  signPole.translate(0, 1.25, 0);
  addInstanced("sign-poles", signPole, metal, signs);
  const signPlate = new THREE.BoxGeometry(0.62, 0.46, 0.03);
  signPlate.translate(0, 2.28, 0.03);
  addInstanced("sign-plates", signPlate, new THREE.MeshStandardMaterial({
    roughness: 0.42, metalness: 0.25, envMapIntensity: 0.65,
  }), signs, [0x2456a6, 0x1f6b4a, 0xd8a722, 0xe8e4da]);
  const binGeo = new THREE.CylinderGeometry(0.24, 0.20, 0.72, 10);
  binGeo.translate(0, 0.36, 0);
  addInstanced("bins", binGeo, new THREE.MeshStandardMaterial({
    roughness: 0.62, metalness: 0.35, envMapIntensity: 0.45,
  }), bins, [0x2e5d4f, 0x3d4a52, 0x6e6257]);
  const bollardGeo = new THREE.CylinderGeometry(0.09, 0.11, 0.78, 8);
  bollardGeo.translate(0, 0.39, 0);
  addInstanced("bollards", bollardGeo, new THREE.MeshStandardMaterial({
    roughness: 0.58, metalness: 0.45, envMapIntensity: 0.55,
  }), bollards, [0xd8d3c4, 0x8a8f94, 0xc7a23a]);
  const manholeGeo = new THREE.CircleGeometry(0.42, 18);
  addInstanced("manholes", manholeGeo, new THREE.MeshStandardMaterial({
    color: 0x2c2f33, roughness: 0.52, metalness: 0.78, envMapIntensity: 0.8,
    polygonOffset: true, polygonOffsetFactor: -1,
  }), manholes, undefined, true);
  const drainGeo = new THREE.BoxGeometry(0.72, 0.035, 0.42);
  addInstanced("drains", drainGeo, new THREE.MeshStandardMaterial({
    color: 0x33373c, roughness: 0.55, metalness: 0.7, envMapIntensity: 0.7,
  }), drains);
  // Banco: assento/encosto/pés fundidos (48 tris), de frente para
  // a rua; floreira: caixa de concreto + arbusto (12 + 20 tris).
  const benchParts: THREE.BufferGeometry[] = [];
  const seat = new THREE.BoxGeometry(1.7, 0.07, 0.46);
  seat.translate(0, 0.45, 0);
  benchParts.push(seat);
  const back = new THREE.BoxGeometry(1.7, 0.44, 0.06);
  back.translate(0, 0.76, -0.24);
  benchParts.push(back);
  for (const lx of [-0.72, 0.72]) {
    const leg = new THREE.BoxGeometry(0.08, 0.45, 0.42);
    leg.translate(lx, 0.22, 0);
    benchParts.push(leg);
  }
  addInstanced("benches",
    mergeGeometries(benchParts.map((g) => g.toNonIndexed()), false)!,
    new THREE.MeshStandardMaterial({ roughness: 0.8 }),
    benches, [0x7a5a44, 0x5d6b5a, 0x8a8378, 0x4e5a66]);
  const planterGeo = new THREE.BoxGeometry(1.15, 0.5, 0.58);
  planterGeo.translate(0, 0.25, 0);
  addInstanced("planters", planterGeo, new THREE.MeshStandardMaterial({
    roughness: 0.92,
  }), planters, [0x9a938a, 0x8a7f6e, 0xa39a8c]);
  const planterShrubGeo = new THREE.IcosahedronGeometry(0.5, 0);
  planterShrubGeo.scale(1.25, 0.62, 0.72);
  planterShrubGeo.translate(0, 0.68, 0);
  addInstanced("planter-shrubs", planterShrubGeo,
    new THREE.MeshStandardMaterial({ roughness: 1 }),
    planters, [0x3a6b3a, 0x4a7a3a, 0x55783f, 0x6b7a42]);
  const debrisGeo = new THREE.IcosahedronGeometry(0.22, 0);
  debrisGeo.scale(1.35, 0.42, 1);
  debrisGeo.translate(0, 0.07, 0);
  addInstanced("debris", debrisGeo, new THREE.MeshStandardMaterial({
    roughness: 0.98,
  }), debris, [0x8a7f6e, 0x6e6257, 0x9a938a, 0x7d6a52]);
  group.userData.counts = {
    signs: signs.length, bins: bins.length, bollards: bollards.length,
    manholes: manholes.length, drains: drains.length, debris: debris.length,
    benches: benches.length, planters: planters.length,
  };
  return group;
}

// ---------------------------------------------------------------------------
// Céu
// ---------------------------------------------------------------------------

/** Domo de céu em gradiente com brilho ao redor do sol. */
export function createSky(sunDirection: THREE.Vector3): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      topColor: { value: new THREE.Color(0x2f7fc4) },
      midColor: { value: new THREE.Color(0x7fbde4) },
      horizonColor: { value: new THREE.Color(0xe6eef0) },
      sunDirection: { value: sunDirection.clone().normalize() },
      sunColor: { value: new THREE.Color(0xfff3d6) },
      // Refino 7: lua/estrelas/crepusculo no mesmo domo (0 draw novo).
      moonDirection: { value: new THREE.Vector3(-0.4, 0.7, 0.3).normalize() },
      nightFactor: { value: 0 },
      twilightFactor: { value: 0 },
    },
    vertexShader: `
      varying vec3 vWorldDirection;
      void main() {
        vWorldDirection = normalize((modelMatrix * vec4(position, 1.0)).xyz);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 horizonColor;
      uniform vec3 sunDirection;
      uniform vec3 sunColor;
      uniform vec3 moonDirection;
      uniform float nightFactor;
      uniform float twilightFactor;
      varying vec3 vWorldDirection;
      void main() {
        float h = clamp(vWorldDirection.y, -0.08, 1.0);
        vec3 sky = mix(horizonColor, midColor, smoothstep(-0.02, 0.30, h));
        sky = mix(sky, topColor, smoothstep(0.20, 0.80, h));
        // Haze quente colado no horizonte (litoral, sol da manhã);
        // no crepusculo ele vira faixa laranja do lado do sol.
        float sunSide = max(dot(normalize(vec3(vWorldDirection.x, 0.0,
          vWorldDirection.z)), normalize(vec3(sunDirection.x, 0.0,
          sunDirection.z))), 0.0);
        vec3 haze = mix(vec3(0.94, 0.90, 0.82),
          vec3(0.98, 0.48, 0.24), twilightFactor * pow(sunSide, 2.0));
        sky = mix(haze, sky, smoothstep(0.0, 0.14, h));
        float sunAmount = max(dot(vWorldDirection, sunDirection), 0.0);
        // Disco solar + auréola em camadas (foto, não degradê).
        sky += sunColor * (pow(sunAmount, 1400.0) * 3.2
          + pow(sunAmount, 220.0) * 0.9
          + pow(sunAmount, 18.0) * 0.28
          + pow(sunAmount, 4.0) * 0.10);
        // Cúmulos esparsos e achatados: ruído de valor 3 oitavas
        // projetado no plano do céu, só acima do horizonte.
        vec2 cuv = vWorldDirection.xz / (abs(vWorldDirection.y) + 0.22);
        float cloud = 0.0;
        float amp = 0.55;
        vec2 p = cuv * 1.35 + vec2(3.7, 1.3);
        for (int i = 0; i < 3; i++) {
          vec2 cell = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          float a = fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5453);
          float b = fract(sin(dot(cell + vec2(1.0, 0.0), vec2(127.1, 311.7))) * 43758.5453);
          float c = fract(sin(dot(cell + vec2(0.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
          float d = fract(sin(dot(cell + vec2(1.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
          cloud += amp * mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
          p = p * 2.13 + vec2(11.3, 7.9);
          amp *= 0.5;
        }
        float cover = smoothstep(0.62, 0.86, cloud)
          * smoothstep(0.03, 0.20, h) * (1.0 - smoothstep(0.55, 0.95, h) * 0.55)
          * (1.0 - nightFactor * 0.72);
        // Base da nuvem sombreada azul-cinza, topo branco quente:
        // volume de cúmulo em vez de mancha chapada.
        float cloudShade = clamp(cloud * 1.25 - 0.35, 0.0, 1.0);
        vec3 cloudColor = mix(vec3(0.66, 0.72, 0.80), vec3(1.02, 1.0, 0.97),
          cloudShade);
        cloudColor += sunColor * pow(sunAmount, 6.0) * 0.18;
        cloudColor = mix(cloudColor, vec3(0.10, 0.13, 0.20), nightFactor);
        sky = mix(sky, cloudColor, cover * 0.88);
        // Estrelas por celula da direcao (sem textura) + lua com
        // halo, so quando o sol ja desceu; nuvem cobre os dois.
        vec3 starCell = floor(vWorldDirection * 180.0);
        float starHash = fract(sin(dot(starCell,
          vec3(127.1, 311.7, 74.7))) * 43758.5453);
        float star = smoothstep(0.9975, 1.0, starHash)
          * smoothstep(0.04, 0.30, h) * nightFactor * (1.0 - cover);
        sky += vec3(0.85, 0.90, 1.0) * star * 0.85;
        float moonAmount = max(dot(vWorldDirection, moonDirection), 0.0);
        sky += vec3(0.82, 0.88, 0.98) * nightFactor * (1.0 - cover)
          * (pow(moonAmount, 1800.0) * 2.4 + pow(moonAmount, 90.0) * 0.16);
        // Dither fino contra banding do gradiente.
        float dither = fract(sin(dot(gl_FragCoord.xy,
          vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
        sky += dither * 0.006;
        gl_FragColor = vec4(sky, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(5200, 24, 14), material);
  sky.renderOrder = -1;
  return sky;
}
