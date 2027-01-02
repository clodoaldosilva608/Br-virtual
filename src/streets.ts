import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Building, Road, Vec2 } from "./buildings";
import { derivePbr, PBR_PRESETS, type PbrOptions } from "./materials";
import { registerNightMaterial } from "./daylight";
import type { StaticCollider } from "./physics";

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
  }, PBR_PRESETS.paralelepipedo);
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
  }, PBR_PRESETS.asfalto);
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
  }, PBR_PRESETS.calcada);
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
    // Restos de pintura quase apagada (Refino 12: pintura legível
    // de meio-fio só onde é típica — esquina/ponto — desenhada
    // como geometria no buildStreets; a textura não pinta a rua
    // inteira de amarelo/branco).
    for (let i = 0; i < 2; i++) {
      ctx.fillStyle = i % 2 ? "rgba(232,228,216,0.22)" : "rgba(214,178,84,0.18)";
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
  }, PBR_PRESETS.folhagem);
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

/**
 * Refino 12 — peça instanciada multicolor sem draw extra: cada
 * parte (madeira gasta, concreto, metal, vidro fosco) entra com
 * cor por vértice e o material único usa vertexColors; a cor da
 * instância continua multiplicando como variação de desgaste.
 */
function painted(
  geo: THREE.BufferGeometry, hex: number,
): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new THREE.Color(hex);
  const colors = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < g.attributes.position.count; i++) {
    colors.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return g;
}

function mergePainted(
  parts: [THREE.BufferGeometry, number][],
): THREE.BufferGeometry {
  return mergeGeometries(parts.map(([g, hex]) => painted(g, hex)), false)!;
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
  // e desvio do terreno do eixo em [-0,30, +0,05] m (Refino 57:
  // o teto simetrico de 1,2 m deixava a fita suspensa ate ~0,9 m
  // sobre o verde — a placa de paralelepipedos do acesso ao Carmo
  // sobre o parque — e enterrada ate 0,6 m sob a folha da area,
  // cortando a continuidade da via; assentar o greide no terreno
  // fecha a placa na origem, p/ fita e surfaceY ao mesmo tempo).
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
    p.y = Math.min(terrain[i] + 0.05, Math.max(terrain[i] - 0.3, p.y));
  });
  // O clamp de desvio pode recriar serra: reaplica o teto de greide
  // e depois o teto de desvio de novo (sem ele o teto de greide
  // levantava a fita de volta sobre o verde onde o MDT cai).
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
    p.y = Math.min(terrain[i] + 0.05, Math.max(terrain[i] - 0.3, p.y));
  });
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

// Refino 11: grades espaciais cacheadas por identidade+ tamanho do
// array. Cada lote de ruas/vegetacao/postes/mobiliario reindexava
// TODOS os predios (e as vias) do zero — dezenas de reindexacoes
// identicas antes do primeiro frame, causa direta do boot lento.
// Array que cresce (derivados) muda o tamanho e invalida sozinho.
const buildingGridCache = new WeakMap<Building[], { n: number; grid: BuildingGrid }>();
const roadGridCache = new WeakMap<Road[], { n: number; grid: RoadGrid }>();
function buildingGridFor(buildings: Building[]): BuildingGrid {
  const hit = buildingGridCache.get(buildings);
  if (hit && hit.n === buildings.length) return hit.grid;
  const grid = new BuildingGrid(buildings);
  buildingGridCache.set(buildings, { n: buildings.length, grid });
  return grid;
}
function roadGridFor(roads: Road[]): RoadGrid {
  const hit = roadGridCache.get(roads);
  if (hit && hit.n === roads.length) return hit.grid;
  const grid = new RoadGrid(roads);
  roadGridCache.set(roads, { n: roads.length, grid });
  return grid;
}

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

  /** Refino 54: distância ponto→fachada (0 dentro da planta). */
  distanceToBuilding(x: number, z: number, maxDist = 8): number {
    if (this.contains(x, z)) return 0;
    let best = maxDist;
    for (const index of this.candidates(x, z, maxDist)) {
      const polygon = this.buildings[index].polygon;
      for (let i = 0; i < polygon.length; i++) {
        const a = polygon[i];
        const b = polygon[(i + 1) % polygon.length];
        const ex = b[0] - a[0], ez = b[1] - a[1];
        const len2 = ex * ex + ez * ez || 1;
        const t = Math.max(0, Math.min(1,
          ((x - a[0]) * ex + (z - a[1]) * ez) / len2));
        const d = Math.hypot(x - (a[0] + ex * t), z - (a[1] + ez * t));
        if (d < best) best = d;
      }
    }
    return best;
  }

  /**
   * Distância do eixo da rua até a primeira fachada no sentido
   * (dirX, dirZ), limitada a maxDist. Três raios paralelos (no ponto e
   * ±1,6 m ao longo da rua) para a esquina não invadir entre vértices.
   */
  clearance(
    x: number, z: number, dirX: number, dirZ: number, maxDist: number,
    spread = 1.6,
  ): number {
    if (this.contains(x, z)) return 0.5; // eixo dentro de planta (raro)
    const alongX = -dirZ;
    const alongZ = dirX;
    let best = maxDist;
    // Peça longa (abrigo de 4,4 m) pede raios até as pontas:
    // spread maior vira 5 raios cobrindo a pegada inteira.
    const offsets = spread > 1.6
      ? [-spread, -spread / 2, 0, spread / 2, spread]
      : [-spread, 0, spread];
    for (const offset of offsets) {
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

  private seenStamp = new Int32Array(0);
  private seenTick = 0;

  /**
   * true se o ponto está sobre a pista/calçada de alguma via
   * (distância ao eixo ≤ meia-pista + calçada + margem), ignorando
   * opcionalmente os segmentos da própria via do poste.
   * Margem > 1 m (rejeição de esquina/travessia do Refino 12)
   * varre as 9 células vizinhas: o índice só garante a célula do
   * ponto até margem 1, e esquina é justamente onde a via cruzada
   * mora na célula ao lado. Margem pequena segue 1 célula (saia/
   * talude chama isto milhares de vezes por lote).
   */
  onRoad(
    x: number, z: number, margin: number,
    ignoreRoadId?: number | ReadonlySet<number>,
  ): boolean {
    const c = RoadGrid.CELL;
    const cx = Math.floor(x / c), cz = Math.floor(z / c);
    const wide = margin > 1;
    if (wide && this.seenStamp.length < this.segments.length) {
      this.seenStamp = new Int32Array(this.segments.length);
    }
    const tick = wide ? ++this.seenTick : 0;
    for (let gx = wide ? cx - 1 : cx; gx <= (wide ? cx + 1 : cx); gx++) {
    for (let gz = wide ? cz - 1 : cz; gz <= (wide ? cz + 1 : cz); gz++) {
    const list = this.cells.get(`${gx},${gz}`) ?? [];
    for (const index of list) {
      if (wide) {
        if (this.seenStamp[index] === tick) continue;
        this.seenStamp[index] = tick;
      }
      const s = this.segments[index];
      if (ignoreRoadId !== undefined &&
          (typeof ignoreRoadId === "number"
            ? s.roadId === ignoreRoadId
            : ignoreRoadId.has(s.roadId))) continue;
      const dx = s.bx - s.ax;
      const dz = s.bz - s.az;
      const len2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / len2));
      const px = s.ax + dx * t;
      const pz = s.az + dz * t;
      const reach = s.half + s.walk + margin;
      if ((x - px) ** 2 + (z - pz) ** 2 <= reach * reach) return true;
    }
    }
    }
    return false;
  }

  /**
   * Refino 13 — true se o ponto cai sobre a PISTA (sem calçada)
   * de outra via: é o teste de cruzamento que apaga faixa de
   * eixo/divisora/borda e abre o canteiro central na esquina/
   * retorno, em vez de pintar através da via cruzada. Ignora a
   * própria via e, em avenida de pista dupla, a pista parceira
   * (cuja largura nominal cobriria o canteiro inteiro).
   */
  crossesAt(
    x: number, z: number, ignore: ReadonlySet<number>,
  ): boolean {
    const c = RoadGrid.CELL;
    const cx = Math.floor(x / c), cz = Math.floor(z / c);
    if (this.seenStamp.length < this.segments.length) {
      this.seenStamp = new Int32Array(this.segments.length);
    }
    const tick = ++this.seenTick;
    for (let gx = cx - 1; gx <= cx + 1; gx++) {
      for (let gz = cz - 1; gz <= cz + 1; gz++) {
        for (const index of this.cells.get(`${gx},${gz}`) ?? []) {
          if (this.seenStamp[index] === tick) continue;
          this.seenStamp[index] = tick;
          const s = this.segments[index];
          if (ignore.has(s.roadId)) continue;
          const dx = s.bx - s.ax;
          const dz = s.bz - s.az;
          const len2 = dx * dx + dz * dz || 1;
          const t = Math.max(0, Math.min(1,
            ((x - s.ax) * dx + (z - s.az) * dz) / len2));
          const px = s.ax + dx * t;
          const pz = s.az + dz * t;
          if ((x - px) ** 2 + (z - pz) ** 2 <= s.half * s.half) return true;
        }
      }
    }
    return false;
  }
}

/**
 * Refino 12 — rejeição geométrica da pegada inteira, não só do
 * centro: cantos e meios de borda de uma peça retangular
 * (comprimento ao longo da via × profundidade transversal) fora
 * de qualquer planta e fora da pista/calçada de outra via.
 * É o que impede banco/abrigo/árvore de vazar na esquina ou na
 * travessia mesmo com o centro válido. Custo: 8 testes de grade
 * por candidato, só na construção do lote.
 */
function footprintClear(
  grid: BuildingGrid, roadGrid: RoadGrid,
  x: number, z: number, ux: number, uz: number,
  halfAlong: number, halfAcross: number,
  ownRoadId: number | ReadonlySet<number>,
): boolean {
  const nx = -uz, nz = ux;
  for (const along of [-halfAlong, 0, halfAlong]) {
    for (const across of [-halfAcross, halfAcross]) {
      if (along === 0 && across === -halfAcross) continue; // centro já testado
      const px = x + ux * along + nx * across;
      const pz = z + uz * along + nz * across;
      if (grid.contains(px, pz)) return false;
      if (roadGrid.onRoad(px, pz, 0.05, ownRoadId)) return false;
    }
  }
  return true;
}

// ---------------------------------------------------------------------------
// Refino 13 — avenidas P2: seção viária por hierarquia e pista dupla
// provada pela geometria OSM local.
//
// O dado local NÃO traz largura medida, nº de faixas, oneway nem
// bus_stop: `width` é nominal por classe (primary 12, secondary 10,
// tertiary 8, trunk 14 — tools/build_world.py). O que o dado prova é
// a GEOMETRIA dos eixos: Norte, Beberibe, Presidente Kennedy, João
// de Barros e outras P2 são duas pistas de mesmo nome, paralelas,
// com eixos a ~8–13 m. Desenhar cada uma com a largura nominal de
// via única (12 m) sobrepunha as pistas e pavimentava calçada sobre
// o canteiro. Agora a pista parceira é detectada (mesmo nome,
// paralela, distância lateral compatível) e a seção vira:
//   [calçada 2,3][pista do sentido][canteiro derivado][pista][calçada]
// com a largura do canteiro DERIVADA da distância entre eixos menos
// a pista do sentido do modelo por hierarquia — só nasce canteiro
// onde sobra espaço sem invadir faixa (1,6–5,0 m). Avenida sem
// parceira provada NÃO ganha canteiro inventado: segue via única
// com eixo amarelo e divisoras pelo modelo de faixas declarado.
// Agamenon (eixos a ~38 m, canal no meio) e Professor José dos
// Anjos (~33 m) ficam fora do pareamento de propósito: sem dado de
// área/oneway no builder, canteiro ali seria invenção sobre o canal.
// ---------------------------------------------------------------------------

export interface AvenueLaneModel {
  lanesPerDir: number;
  laneWidth: number;
  /** Largura da pista de UM sentido (faixas + acostamento curto). */
  dirCarriageway: number;
}

export function avenueLaneModel(kind: string): AvenueLaneModel | null {
  switch (kind) {
    case "trunk": return { lanesPerDir: 3, laneWidth: 3.4, dirCarriageway: 11.2 };
    case "primary": return { lanesPerDir: 2, laneWidth: 3.3, dirCarriageway: 7.4 };
    case "secondary": return { lanesPerDir: 2, laneWidth: 3.15, dirCarriageway: 7.1 };
    case "tertiary": return { lanesPerDir: 2, laneWidth: 3.0, dirCarriageway: 6.6 };
    default: return null;
  }
}

/** Opções dos builders de rua (Refino 13): `contextRoads` é a lista
 * completa de vias para a detecção de pista dupla não depender do
 * fatiamento em lotes do main — sem ela, parceira em outro lote
 * some e o canteiro aparece/desaparece na fronteira do lote. */
export interface StreetBuildOptions {
  contextRoads?: Road[];
}

interface PairHit {
  partnerId: number;
  /** Distância lateral entre os eixos das duas pistas (m). */
  dist: number;
  /** Lado (+1/-1 na normal da via) onde mora a pista parceira. */
  side: number;
  /** Largura derivada do canteiro central (m). */
  median: number;
}

const pairIndexCache = new WeakMap<Road[], { n: number; index: PairIndex }>();
function pairIndexFor(roads: Road[]): PairIndex {
  const hit = pairIndexCache.get(roads);
  if (hit && hit.n === roads.length) return hit.index;
  const index = new PairIndex(roads);
  pairIndexCache.set(roads, { n: roads.length, index });
  return index;
}

/** Índice dos segmentos de avenida nomeada, para achar a pista
 * parceira de um ponto do eixo sem varrer o mapa inteiro. */
class PairIndex {
  private cells = new Map<string, number[]>();
  private segments: {
    roadId: number; name: string; kind: string;
    ax: number; az: number; bx: number; bz: number;
  }[] = [];
  private static CELL = 32;
  private seenStamp = new Int32Array(0);
  private seenTick = 0;

  constructor(roads: Road[]) {
    for (const road of roads) {
      if (!road.name || !avenueLaneModel(road.kind)) continue;
      for (let i = 0; i < road.points.length - 1; i++) {
        const a = road.points[i];
        const b = road.points[i + 1];
        if (Math.hypot(b[0] - a[0], b[2] - a[2]) < 4) continue;
        const index = this.segments.length;
        this.segments.push({
          roadId: road.id, name: road.name, kind: road.kind,
          ax: a[0], az: a[2], bx: b[0], bz: b[2],
        });
        const c = PairIndex.CELL;
        // Sem padding: a consulta varre 3x3 células de 32 m, o que
        // já cobre a distância lateral máxima de 22 m.
        for (let cx = Math.floor(Math.min(a[0], b[0]) / c);
             cx <= Math.floor(Math.max(a[0], b[0]) / c); cx++) {
          for (let cz = Math.floor(Math.min(a[2], b[2]) / c);
               cz <= Math.floor(Math.max(a[2], b[2]) / c); cz++) {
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
   * Pista parceira provada neste ponto do eixo, ou null. Exige:
   * mesmo nome OSM, eixo paralelo (|dot| >= 0,93), distância
   * lateral 6,2–22 m e canteiro derivado entre 0,7 e 5,0 m — fora
   * disso é rua paralela/canal/quadra, não canteiro comprovado.
   */
  query(
    road: Road, x: number, z: number, ux: number, uz: number,
  ): PairHit | null {
    const model = avenueLaneModel(road.kind);
    if (!model || !road.name) return null;
    const nx = -uz, nz = ux;
    const c = PairIndex.CELL;
    let best: PairHit | null = null;
    let bestScore = Infinity;
    if (this.seenStamp.length < this.segments.length) {
      this.seenStamp = new Int32Array(this.segments.length);
    }
    const tick = ++this.seenTick;
    for (let gx = Math.floor(x / c) - 1; gx <= Math.floor(x / c) + 1; gx++) {
      for (let gz = Math.floor(z / c) - 1; gz <= Math.floor(z / c) + 1; gz++) {
        for (const index of this.cells.get(`${gx},${gz}`) ?? []) {
          if (this.seenStamp[index] === tick) continue;
          this.seenStamp[index] = tick;
          const s = this.segments[index];
          // Mesma hierarquia: pista local secundária ao lado de
          // tronco (Agamenon) não é a outra metade da avenida.
          if (s.roadId === road.id || s.name !== road.name ||
              s.kind !== road.kind) continue;
          const dx = s.bx - s.ax;
          const dz = s.bz - s.az;
          const len = Math.hypot(dx, dz) || 1;
          if (Math.abs((dx / len) * ux + (dz / len) * uz) < 0.93) continue;
          const t = Math.max(0, Math.min(1,
            ((x - s.ax) * dx + (z - s.az) * dz) / (len * len)));
          const px = s.ax + dx * t;
          const pz = s.az + dz * t;
          const lateral = (px - x) * nx + (pz - z) * nz;
          const dist = Math.abs(lateral);
          if (dist < 6.2 || dist > 22) continue;
          // O deslocamento tem de ser lateral, não longitudinal
          // (continuação da mesma avenida após uma esquina).
          const along = Math.abs((px - x) * ux + (pz - z) * uz);
          if (along > dist * 0.45) continue;
          const partnerModel = avenueLaneModel(s.kind) ?? model;
          const median = dist -
            (model.dirCarriageway + partnerModel.dirCarriageway) / 2;
          if (median < 0.7 || median > 5.0) continue;
          const score = Math.abs(median - 2.6);
          if (score < bestScore) {
            bestScore = score;
            best = {
              partnerId: s.roadId, dist,
              side: lateral >= 0 ? 1 : -1, median,
            };
          }
        }
      }
    }
    return best;
  }
}

/**
 * Pista parceira provada num ponto do eixo (Refino 13), para o
 * main alinhar surfaceY/tráfego à seção desenhada sem duplicar a
 * detecção: `side` é o lado do canteiro na normal (-uz, ux),
 * `median` a largura derivada dele. Null = via única.
 */
export function avenuePairAt(
  contextRoads: Road[], road: Road,
  x: number, z: number, ux: number, uz: number,
): { partnerId: number; dist: number; side: number; median: number } | null {
  return pairIndexFor(contextRoads).query(road, x, z, ux, uz);
}

interface SectionFit {
  halfSide: number;
  walkSide: number;
  clear: number;
  /** Lado do canteiro central (sem calçada, pista do sentido). */
  medianSide: boolean;
  medianWidth: number;
  partnerId: number | null;
}

/**
 * Seção transversal de um lado da via num ponto do eixo — a MESMA
 * conta para pista/calçada, árvore, poste e mobiliário, para
 * nenhum builder plantar peça onde outro desenhou pista/canteiro.
 * Lado do canteiro: meia-pista do sentido e calçada zero. Lado
 * externo de pista dupla: meia-pista do sentido + calçada ajustada
 * à fachada. Via única: largura nominal ajustada à fachada
 * (comportamento anterior ao Refino 13).
 */
function sectionFit(
  grid: BuildingGrid, pairIndex: PairIndex, road: Road,
  axisX: number, axisZ: number, nx: number, nz: number,
  side: number, spread = 1.6,
): SectionFit | null {
  const model = avenueLaneModel(road.kind);
  const pair = model
    ? pairIndex.query(road, axisX, axisZ, nz, -nx)
    : null;
  if (pair && model && side === pair.side) {
    const halfSide = model.dirCarriageway / 2;
    return {
      halfSide, walkSide: 0, clear: halfSide + pair.median / 2,
      medianSide: true, medianWidth: pair.median,
      partnerId: pair.partnerId,
    };
  }
  const walk = walkDesiredFor(road.kind);
  const halfNominal = pair && model
    ? model.dirCarriageway / 2
    : road.width / 2;
  const clear = grid.clearance(
    axisX, axisZ, nx * side, nz * side, halfNominal + walk + 0.4, spread,
  );
  if (clear < 0.35) return null;
  const halfSide = Math.min(halfNominal, Math.max(0.25, clear - 0.08));
  let walkSide = Math.min(walk, clear - halfSide - 0.08);
  if (walkSide < 0.45) walkSide = 0;
  return {
    halfSide, walkSide, clear, medianSide: false,
    medianWidth: pair?.median ?? 0, partnerId: pair?.partnerId ?? null,
  };
}

interface RoadVertex {
  x: number; z: number; y: number; // cota do perfil suavizado (Refino 2)
  nx: number; nz: number; // normal (lado +1)
  travelled: number;
  halfPlus: number; halfMinus: number; // meia-pista por lado
  walkPlus: number; walkMinus: number; // calçada por lado (0 = sem)
  clearPlus: number; clearMinus: number;
  // Refino 13: teto da meia-pista por lado (pista do sentido em
  // avenida dupla) e canteiro provado neste vértice.
  capPlus: number; capMinus: number;
  pairSide: number; // 0 = via única; ±1 = lado da pista parceira
  medianHalf: number; // meia largura do canteiro derivado
  partnerId: number; // id da pista parceira (-1 = nenhuma)
  insidePlant: boolean; // eixo dentro de uma planta (OSM cruzando casa)
}

export function buildStreets(
  roads: Road[], heightAt: HeightAt, buildings: Building[] = [],
  options: StreetBuildOptions = {},
): THREE.Group {
  const group = new THREE.Group();
  const cobble = newRibbon();
  const asphalt = newRibbon();
  const path = newRibbon();
  const walk = newRibbon();
  const curb = newRibbon();
  const apron = newRibbon();
  const markings = newRibbon();
  // Refino 12 — desgaste fundido numa fita só (1 draw/lote, mesmo
  // balde LOD "detail" das faixas): remendo de asfalto, mancha de
  // óleo/água contida na pista, reparo de placa da calçada,
  // pintura gasta de meio-fio só em esquina comprovada e rampa
  // genérica de esquina. Ritmo típico declarado, tetos explícitos
  // por lote; nada aqui afirma inventário real do trecho.
  const wear = newRibbon();
  const wearCaps = {
    patches: 650, stains: 240, repairs: 450, curbPaint: 320, ramps: 240,
  };
  const wearCounts = { patches: 0, stains: 0, repairs: 0, curbPaint: 0, ramps: 0 };
  const grid = buildingGridFor(buildings);
  // Grade de vias para a saia/talude não invadir a via cruzada
  // nem a calçada do outro lado da esquina (Refino 9).
  const roadGrid = roadGridFor(roads);
  // Refino 13: pista dupla provada pela geometria (ver PairIndex).
  const pairIndex = pairIndexFor(options.contextRoads ?? roads);
  const avenueStats = {
    pairedSegments: 0, pairedLengthM: 0,
    medianSegments: 0, medianLengthM: 0, medianOpenings: 0,
    laneDashes: 0, solidLineSegments: 0, centerLineSegments: 0,
    crosswalks: 0, crosswalkRefuges: 0, frontageSegments: 0,
  };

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
      // Refino 13: pista dupla provada neste vértice apara a seção
      // para a pista do sentido; lado do canteiro sem calçada.
      const model = avenueLaneModel(road.kind);
      const pair = model ? pairIndex.query(road, v.x, v.z, ux, uz) : null;
      const capFor = (side: number): number =>
        pair && model ? model.dirCarriageway / 2 : half;
      const fit = (clear: number, side: number): [number, number] => {
        // Fachada a menos de 0,35 m do eixo: esse lado da fita some
        // (antes o piso de 0,9 m punha pista dentro da planta).
        // Fora isso, a meia-pista é o vão livre menos a folga, com
        // piso de 0,25 m para a fita não colapsar num fio.
        if (clear < 0.35) return [0, 0];
        const halfSide = Math.min(capFor(side), Math.max(0.25, clear - 0.08));
        if (pair && side === pair.side) return [halfSide, 0];
        let walkSide = Math.min(walkDesired, clear - halfSide - 0.08);
        if (walkSide < 0.45) walkSide = 0; // calçada inviável: some
        return [halfSide, walkSide];
      };
      const [halfPlus, walkPlus] = fit(clearPlus, 1);
      const [halfMinus, walkMinus] = fit(clearMinus, -1);
      return {
        x: v.x, z: v.z, y: v.y, nx, nz, travelled: v.travelled,
        halfPlus, halfMinus, walkPlus, walkMinus, clearPlus, clearMinus,
        capPlus: capFor(1), capMinus: capFor(-1),
        pairSide: pair?.side ?? 0,
        medianHalf: pair ? pair.median / 2 : 0,
        partnerId: pair?.partnerId ?? -1,
        insidePlant: grid.contains(v.x, v.z),
      };
    });

    // Continuidade do pareamento: vértice isolado (ruído de esquina
    // ou de via paralela curta) não vira canteiro de 6 m; trecho
    // pareado de verdade tem corrida longa. Corrida < 3 vértices
    // volta a via única, e o canteiro suaviza ao longo da corrida.
    {
      let runStart = 0;
      for (let i = 1; i <= vertices.length; i++) {
        if (i < vertices.length &&
            vertices[i].pairSide === vertices[runStart].pairSide) continue;
        if (vertices[runStart].pairSide !== 0 && i - runStart < 3) {
          for (let j = runStart; j < i; j++) {
            vertices[j].pairSide = 0;
            vertices[j].medianHalf = 0;
            vertices[j].partnerId = -1;
            vertices[j].capPlus = half;
            vertices[j].capMinus = half;
          }
        }
        runStart = i;
      }
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 1; i < vertices.length - 1; i++) {
          const a = vertices[i - 1], b = vertices[i], c = vertices[i + 1];
          if (b.pairSide !== 0 && a.pairSide === b.pairSide &&
              c.pairSide === b.pairSide) {
            b.medianHalf = a.medianHalf * 0.25 + b.medianHalf * 0.5 +
              c.medianHalf * 0.25;
          }
        }
      }
    }

    // Suaviza largura/calçada ao longo da rua (sem re-invadir fachada).
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 1; i < vertices.length - 1; i++) {
        const a = vertices[i - 1], b = vertices[i], c = vertices[i + 1];
        const smooth = (get: (v: RoadVertex) => number, cap: number) =>
          Math.min(Math.max(0, cap), get(a) * 0.25 + get(b) * 0.5 + get(c) * 0.25);
        // Teto da suavização é o próprio vão livre (clear - 0,08):
        // o piso antigo de 0,9 m re-invadia a fachada que o fit
        // acabara de respeitar.
        b.halfPlus = smooth((v) => v.halfPlus,
          Math.min(b.clearPlus - 0.08, b.capPlus));
        b.halfMinus = smooth((v) => v.halfMinus,
          Math.min(b.clearMinus - 0.08, b.capMinus));
        b.walkPlus = b.pairSide === 1 ? 0
          : smooth((v) => v.walkPlus, b.clearPlus - b.halfPlus - 0.08);
        b.walkMinus = b.pairSide === -1 ? 0
          : smooth((v) => v.walkMinus, b.clearMinus - b.halfMinus - 0.08);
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
      depth = 0, skirtOnly = false,
      edgeOverride?: [[number, number, number],
        [number, number, number]],
    ): void => {
      const clearA = side > 0 ? a.clearPlus : a.clearMinus;
      const clearB = side > 0 ? b.clearPlus : b.clearMinus;
      // Pista parceira não é invasão: a largura nominal dela cobre
      // o canteiro, mas a saia do lado interno fecha nele mesmo.
      const ignore = new Set([road.id, a.partnerId, b.partnerId]);
      // Borda superior exata da fita: na subdivisão ela é a
      // interpolação da aresta reta original, não corner(mid)
      // (normal média desviava a saia da borda em curva e abria
      // fresta em cunha entre calçada e talude).
      const edgeA = edgeOverride?.[0] ??
        corner(a, side, distA, yOff, crossfall);
      const edgeB = edgeOverride?.[1] ??
        corner(b, side, distB, yOff, crossfall);
      // Refino 55: o teto de 1,9 m do Refino 54 nunca entrava —
      // clear é medido só até maxClear=half+walk+0,4, então
      // clear-dist-0,04 ≤ 0,36 m sempre e a saia descia até
      // 2,4 m em 0,36 m de avanço (parede de 82°, a "calçada
      // flutuante em cunha" do Alto da Sé/Carmo). Agora o avanço
      // é dimensionado pelo vão borda×terreno (talude ~35°) e,
      // quando o vão pede mais que os 0,36 m conhecidos, a
      // fachada é remedida com raio maior só neste trecho.
      const gapA = edgeA[1] - heightAt(edgeA[0], edgeA[2]);
      const gapB = edgeB[1] - heightAt(edgeB[0], edgeB[2]);
      if (Math.abs(gapA) < 0.12 && Math.abs(gapB) < 0.12) return;
      // Teto 3,2→4,6 m: onde há verde aberto, o talude de terra
      // deita de verdade em vez de parar em parede de ~50°.
      // Refino 57: avanço 1,6×→3,2×vão (talude ~17° onde cabe):
      // com 1,6× a saia do acesso ao Carmo lia como parede marrom
      // sob placa solta sobre o gramado; deitada, lê como aterro
      // da via. Onde não cabe, o veto/arrimo de antes manda.
      // Refino 58: 3,2×vão ignorava o enterro de 0,25 m do pé —
      // a queda real é vão+0,25, então vão de 0,2–0,48 m (borda
      // oeste do acesso ao Carmo sobre a Praça da Abolição) caía
      // em avanço de 0,65–1,5 m e inclinação de 26–38°: o canto
      // triangular marrom/oliva do screenshot do preview 57.
      // Avanço = 3,2×(vão+0,25): primeiro plano do acesso cai
      // p/ 14–31° (o terreno segue caindo p/ fora e o greide
      // longitudinal soma inclinação ao triângulo).
      const desired = Math.min(4.6,
        Math.max(0.36, Math.max(gapA, gapB, 0) * 3.2 + 0.8));
      let ext = Math.min(desired,
        clearA - distA - 0.04, clearB - distB - 0.04);
      if (desired > ext + 0.05) {
        const farA = grid.clearance(a.x, a.z,
          a.nx * side, a.nz * side, distA + desired + 0.04);
        const farB = grid.clearance(b.x, b.z,
          b.nx * side, b.nz * side, distB + desired + 0.04);
        ext = Math.min(desired,
          farA - distA - 0.04, farB - distB - 0.04);
      }
      const outAt = (v: RoadVertex, dist: number): [number, number, number] => [
        v.x + v.nx * side * (dist + ext), 0, v.z + v.nz * side * (dist + ext),
      ];
      if (skirtOnly) ext = 0; // canteiro: só arrimo, sem talude
      let outA = outAt(a, distA);
      let outB = outAt(b, distB);
      // Recolhe ate sair de planta/via cruzada; se nem 0,15 m
      // couber, o trecho fica sem saia em vez de invadir.
      while (ext >= 0.15) {
        // Refino 55: avanço maior amostra a borda externa em 5
        // pontos (canto de planta/via entre os extremos vetava
        // só no meio e a saia longa invadia a esquina).
        let invades = false;
        for (const tt of [0, 0.25, 0.5, 0.75, 1]) {
          const px = outA[0] + (outB[0] - outA[0]) * tt;
          const pz = outA[2] + (outB[2] - outA[2]) * tt;
          if (grid.contains(px, pz) ||
              roadGrid.onRoad(px, pz, 0.02, ignore)) {
            invades = true;
            break;
          }
        }
        if (!invades) break;
        ext -= 0.18;
        outA = outAt(a, distA);
        outB = outAt(b, distB);
      }
      // Refino 56: o residual do 55 era o veto de UM canto (via
      // cruzada com greide 0,6–2,5 m abaixo, ex.
      // Saldanha×Misericórdia no Alto da Sé, Praça do
      // Carmo×Sigismundo) matando/encurtando a saia do segmento
      // inteiro de ~6 m: a borda ficava exposta e suspensa.
      // Só onde o veto morde (avanço < 75% do pedido e vão
      // >0,5 m) subdivide ao longo da via — em metades, só a
      // metade vetada recolhe/arrima. Sem veto, 1 quad como
      // antes (tris sob controle no celular).
      const segLen = Math.hypot(b.x - a.x, b.z - a.z);
      if (!skirtOnly && depth < 1 && segLen > 2.5 &&
          Math.max(gapA, gapB) > 0.5 && ext < desired * 0.75) {
        const mx = a.nx + b.nx, mz = a.nz + b.nz;
        const mLen = Math.hypot(mx, mz) || 1;
        const mid: RoadVertex = {
          ...a,
          x: (a.x + b.x) / 2, z: (a.z + b.z) / 2,
          y: (a.y + b.y) / 2, nx: mx / mLen, nz: mz / mLen,
          travelled: (a.travelled + b.travelled) / 2,
          clearPlus: (a.clearPlus + b.clearPlus) / 2,
          clearMinus: (a.clearMinus + b.clearMinus) / 2,
        };
        const distM = (distA + distB) / 2;
        const edgeM: [number, number, number] = [
          (edgeA[0] + edgeB[0]) / 2, (edgeA[1] + edgeB[1]) / 2,
          (edgeA[2] + edgeB[2]) / 2];
        apronSide(a, mid, side, distA, distM, yOff, crossfall,
          depth + 1, skirtOnly, [edgeA, edgeM]);
        apronSide(mid, b, side, distM, distB, yOff, crossfall,
          depth + 1, skirtOnly, [edgeM, edgeB]);
        return;
      }
      // Refino 56: veto total com vão >0,5 m não deixa mais a
      // ponta suspensa — fecha com saia de arrimo de terra
      // (0,14 m de avanço, tom escuro de muro/terra contida)
      // descendo ao terreno. Não invade lote: se a saia cairia
      // dentro de planta, a borda está encostada na fachada e
      // dispensa fechamento. Sobre via inferior é o muro de
      // arrimo da esquina em desnível, não cunha flutuante.
      let skirt = false;
      if (ext < 0.15) {
        if (Math.max(gapA, gapB) <= 0.5) return;
        // Encostada na fachada, a saia vira plano vertical na
        // própria borda (0,03 m) em vez de sumir.
        let fits = false;
        for (const cand of [0.14, 0.03, 0]) {
          ext = cand;
          outA = outAt(a, distA);
          outB = outAt(b, distB);
          fits = cand === 0 || [0, 0.5, 1].every((tt) => !grid.contains(
            outA[0] + (outB[0] - outA[0]) * tt,
            outA[2] + (outB[2] - outA[2]) * tt));
          if (fits) break;
        }
        if (!fits) return;
        skirt = true;
      }
      outA[1] = heightAt(outA[0], outA[2]) - 0.25;
      outB[1] = heightAt(outB[0], outB[2]) - 0.25;
      // Refino 58: talude deitado lê grama/terra com mato, não
      // placa marrom — a textura de areia (#a08d6c) × material
      // oliva × tom neutro dava (0,32,0,29,0,17) contra a grama
      // do parque (0,36,0,52,0,31), e a face oeste do acesso ao
      // Carmo ainda fica na sombra da manhã (sol 0,55–0,72 contra
      // 0,93 do paralelepípedo). Tom gramado no talude; arrimo
      // (skirt) segue terra escura contida, como muro.
      const tintMul: Tint = skirt ? [0.68, 0.68, 0.68] : [0.74, 1, 0.62];
      const mulTint = (t: Tint): Tint => [
        t[0] * tintMul[0], t[1] * tintMul[1], t[2] * tintMul[2]];
      const apronTintA = mulTint(
        patchTint(a.x, a.z, a.travelled, road.id, 1.3));
      const apronTintB = mulTint(
        patchTint(b.x, b.z, b.travelled, road.id, 1.3));
      if (depth === 0 && Math.max(gapA, gapB) > 0.6) {
        // Vão grande: ponto médio assentado no terreno (o quad
        // único serrava sobre a grade de ~13 m e o terreno
        // furava a saia no meio do trecho).
        const edgeM: [number, number, number] = [
          (edgeA[0] + edgeB[0]) / 2, (edgeA[1] + edgeB[1]) / 2,
          (edgeA[2] + edgeB[2]) / 2];
        const outM: [number, number, number] = [
          (outA[0] + outB[0]) / 2, 0, (outA[2] + outB[2]) / 2];
        outM[1] = heightAt(outM[0], outM[2]) - 0.25;
        const tintM = mulTint(patchTint((a.x + b.x) / 2,
          (a.z + b.z) / 2, (a.travelled + b.travelled) / 2,
          road.id, 1.3));
        const travM = (a.travelled + b.travelled) / 2 / 2.6;
        quad(apron, [edgeA, outA, edgeM, outM],
          [[0, a.travelled / 2.6], [0.3, a.travelled / 2.6],
           [0, travM], [0.3, travM]],
          [apronTintA, scaleTint(apronTintA, 0.82),
           tintM, scaleTint(tintM, 0.82)]);
        quad(apron, [edgeM, outM, edgeB, outB],
          [[0, travM], [0.3, travM],
           [0, b.travelled / 2.6], [0.3, b.travelled / 2.6]],
          [tintM, scaleTint(tintM, 0.82),
           apronTintB, scaleTint(apronTintB, 0.82)]);
        return;
      }
      quad(apron, [edgeA, outA, edgeB, outB],
        [[0, a.travelled / 2.6], [0.3, a.travelled / 2.6],
         [0, b.travelled / 2.6], [0.3, b.travelled / 2.6]],
        [apronTintA, scaleTint(apronTintA, 0.82),
         apronTintB, scaleTint(apronTintB, 0.82)]);
    };

    // Refino 56: tampa de arrimo na ponta transversal da fita
    // (fim de calçada/via onde o trecho seguinte some): sem ela
    // a ponta clara ficava suspensa sobre o verde mesmo com a
    // saia longitudinal fechada. Só com vão >0,5 m e fora de
    // planta; material de terra escura, como a saia de arrimo.
    const endCap = (
      topA: [number, number, number], topB: [number, number, number],
      v: RoadVertex,
    ): void => {
      const gap = Math.max(
        topA[1] - heightAt(topA[0], topA[2]),
        topB[1] - heightAt(topB[0], topB[2]));
      if (gap <= 0.5) return;
      if (grid.contains((topA[0] + topB[0]) / 2,
          (topA[2] + topB[2]) / 2)) return;
      const botA: [number, number, number] = [
        topA[0], heightAt(topA[0], topA[2]) - 0.25, topA[2]];
      const botB: [number, number, number] = [
        topB[0], heightAt(topB[0], topB[2]) - 0.25, topB[2]];
      const tint = scaleTint(
        patchTint(v.x, v.z, v.travelled, road.id, 1.3), 0.68);
      quad(apron, [topA, botA, topB, botB],
        [[0, 0], [0.3, 0], [0, 1], [0.3, 1]],
        [tint, scaleTint(tint, 0.82), tint, scaleTint(tint, 0.82)]);
    };

    for (let i = 0; i < vertices.length - 1; i++) {
      const a = vertices[i];
      const b = vertices[i + 1];
      const length = b.travelled - a.travelled;
      if (length < 0.05) continue;
      // Eixo dentro de uma planta (via do OSM cruzando uma casa):
      // sem fita de pista/calçada atravessando o prédio.
      if (a.insidePlant || b.insidePlant) continue;
      // Refino 54: meio do segmento em planta também veta a fita
      // (retalho de paralelepípedo cruzando côncavo/verde).
      if (grid.contains((a.x + b.x) / 2, (a.z + b.z) / 2)) continue;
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
      // Refino 13: avenida ganha 5 tiras (sarjeta -> trilha de roda
      // polida -> centro da faixa -> trilha -> sarjeta); via larga
      // comum segue com 3. É o desgaste transversal por hierarquia
      // sem textura nem draw novos (+4 tris/trecho de avenida).
      const avenue = wide && road.width >= 10 &&
        avenueLaneModel(road.kind) !== null;
      const strips = avenue ? [0, 0.16, 0.42, 0.58, 0.84, 1]
        : wide ? [0, 0.25, 0.75, 1] : [0, 1];
      const stripShade: [number, number][] = avenue
        ? [[0.74, 0.86], [0.86, 0.94], [0.94, 0.94], [0.94, 0.86], [0.86, 0.74]]
        : wide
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

      // Tampa transversal da pista nas pontas da via (Refino 56).
      if (i === 0 || vertices[i - 1].insidePlant)
        endCap(signedCorner(a, 0, widthA, a.halfMinus),
          signedCorner(a, 1, widthA, a.halfMinus), a);
      if (i === vertices.length - 2 || vertices[i + 2]?.insidePlant)
        endCap(signedCorner(b, 0, widthB, b.halfMinus),
          signedCorner(b, 1, widthB, b.halfMinus), b);

      // --- Canteiro central provado (Refino 13) ---
      // Só a metade do canteiro deste lado do eixo dele: a pista
      // parceira desenha a outra metade e o meio-fio dela, sem
      // geometria duplicada em z-fighting. Topo no balde apron
      // (terra/grama) e meio-fio no balde curb: 0 draw novo.
      // Abertura onde outra via/ciclovia cruza o centro do
      // canteiro (esquina, retorno, travessia) ou onde há planta.
      let medianDrawn = false;
      if (a.pairSide !== 0 && a.pairSide === b.pairSide) {
        avenueStats.pairedSegments++;
        avenueStats.pairedLengthM += length;
        const side = a.pairSide;
        const medianHalf = Math.min(a.medianHalf, b.medianHalf);
        const innerA = side > 0 ? a.halfPlus : a.halfMinus;
        const innerB = side > 0 ? b.halfPlus : b.halfMinus;
        // Canteiro estreito (0,7–1,6 m) também ganha topo/meio-fio:
        // sem ele a saia de terra invadia a pista parceira.
        if (medianHalf >= 0.35 && innerA >= 2.6 && innerB >= 2.6) {
          const centerDist = (innerA + innerB) / 2 + medianHalf;
          const midX = (a.x + b.x) / 2 +
            ((a.nx + b.nx) / 2) * side * centerDist;
          const midZ = (a.z + b.z) / 2 +
            ((a.nz + b.nz) / 2) * side * centerDist;
          const ignore = new Set([road.id, a.partnerId, b.partnerId]);
          if (grid.contains(midX, midZ) ||
              roadGrid.crossesAt(midX, midZ, ignore)) {
            avenueStats.medianOpenings++;
          } else {
            medianDrawn = true;
            avenueStats.medianSegments++;
            avenueStats.medianLengthM += length;
            const topOff = walkY + ROAD_CROSSFALL * ((innerA + innerB) / 2);
            // Canteiro largo lê grama; estreito, terra/concreto
            // gasto. Mancha por quarteirão como o resto da rua.
            const grassy = medianHalf >= 1.2;
            const medTintA = patchTint(a.x, a.z, a.travelled, road.id + 91, 1.1);
            const medTintB = patchTint(b.x, b.z, b.travelled, road.id + 91, 1.1);
            const medShade: Tint = grassy ? [0.52, 0.78, 0.44] : [0.86, 0.80, 0.68];
            const tintOf = (t: Tint): Tint => [
              t[0] * medShade[0], t[1] * medShade[1], t[2] * medShade[2],
            ];
            quad(apron, [
              corner(a, side, innerA, topOff, WALK_CROSSFALL),
              corner(a, side, innerA + a.medianHalf, topOff, WALK_CROSSFALL),
              corner(b, side, innerB, topOff, WALK_CROSSFALL),
              corner(b, side, innerB + b.medianHalf, topOff, WALK_CROSSFALL),
            ], [
              [0, a.travelled / 2.6], [a.medianHalf / 2.6, a.travelled / 2.6],
              [0, b.travelled / 2.6], [b.medianHalf / 2.6, b.travelled / 2.6],
            ], [tintOf(medTintA), scaleTint(tintOf(medTintA), 0.92),
                tintOf(medTintB), scaleTint(tintOf(medTintB), 0.92)]);
            quad(curb, [
              corner(a, side, innerA, roadY),
              corner(a, side, innerA, topOff, WALK_CROSSFALL),
              corner(b, side, innerB, roadY),
              corner(b, side, innerB, topOff, WALK_CROSSFALL),
            ], [[0, a.travelled / 1.5], [1, a.travelled / 1.5],
                [0, b.travelled / 1.5], [1, b.travelled / 1.5]],
            [scaleTint(medTintA, 0.9), medTintA,
             scaleTint(medTintB, 0.9), medTintB]);
            // Nariz do canteiro: ponta da corrida ganha fechamento
            // vertical claro (concreto gasto) em vez de corte seco.
            const prev = vertices[i - 1];
            if (!prev || prev.pairSide !== side || prev.medianHalf < 0.35) {
              const nose: Tint = [0.92, 0.88, 0.78];
              quad(curb, [
                corner(a, side, innerA, roadY),
                corner(a, side, innerA, topOff, WALK_CROSSFALL),
                corner(a, side, innerA + a.medianHalf, roadY),
                corner(a, side, innerA + a.medianHalf, topOff, WALK_CROSSFALL),
              ], [[0, 0], [1, 0], [0, 1], [1, 1]], Array(4).fill(nose));
            }
            const next = vertices[i + 2];
            if (!next || next.pairSide !== side || next.medianHalf < 0.35) {
              const nose: Tint = [0.92, 0.88, 0.78];
              quad(curb, [
                corner(b, side, innerB, roadY),
                corner(b, side, innerB, topOff, WALK_CROSSFALL),
                corner(b, side, innerB + b.medianHalf, roadY),
                corner(b, side, innerB + b.medianHalf, topOff, WALK_CROSSFALL),
              ], [[0, 0], [1, 0], [0, 1], [1, 1]], Array(4).fill(nose));
            }
            // Refino 56: borda externa do canteiro (centro da
            // avenida) sem fechamento flutuava onde o terreno
            // cai (Sigismundo/Carmo: vão 0,75 m). Só arrimo:
            // talude ali invadiria a metade parceira do canteiro.
            apronSide(a, b, side, innerA + a.medianHalf,
              innerB + b.medianHalf, topOff, WALK_CROSSFALL, 0, true);
          }
        }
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
        // Refino 13 — frente comercial sem placa/marca, só pela
        // geometria da rua: calçada larga de avenida com planta
        // rente à borda externa (clear provado) ganha faixa de
        // soleira junto à fachada, passeio livre claro no meio e
        // faixa de serviço junto ao meio-fio. Sem planta rente,
        // nada de soleira inventada.
        const clearSide = Math.min(
          side > 0 ? a.clearPlus : a.clearMinus,
          side > 0 ? b.clearPlus : b.clearMinus,
        );
        // clear no teto do raio (maxClear) é ausência de planta,
        // não fachada rente: exige raio que realmente bateu.
        const frontage = avenueLaneModel(road.kind) !== null &&
          Math.min(walkA, walkB) >= 1.9 &&
          clearSide < maxClear - 0.05 &&
          clearSide <= Math.max(innerA, innerB) +
            Math.max(walkA, walkB) + 0.45;
        if (frontage) avenueStats.frontageSegments++;
        const walkStrips = frontage ? [0, 0.28, 0.76, 1]
          : Math.max(walkA, walkB) >= 1.55 ? [0, 0.32, 1] : [0, 1];
        const walkShade: [number, number][] = frontage
          ? [[0.76, 0.92], [1.02, 1.02], [0.84, 0.80]]
          : walkStrips.length > 2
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
        // Tampa da ponta da calçada onde ela nasce/morre (56).
        const walkAt = (v: RoadVertex | undefined) => !v ? 0
          : side > 0 ? v.walkPlus : v.walkMinus;
        if (walkA > 0.45 && (i === 0 || walkAt(vertices[i - 1]) <= 0 ||
            vertices[i - 1].insidePlant))
          endCap(corner(a, side, innerA, walkOff, WALK_CROSSFALL),
            corner(a, side, innerA + walkA, walkOff, WALK_CROSSFALL), a);
        if (walkB > 0.45 && (i === vertices.length - 2 ||
            walkAt(vertices[i + 2]) <= 0 || vertices[i + 2]?.insidePlant))
          endCap(corner(b, side, innerB, walkOff, WALK_CROSSFALL),
            corner(b, side, innerB + walkB, walkOff, WALK_CROSSFALL), b);
      }
      // Lado sem calcada: a saia sai direto da borda da pista.
      // No lado do canteiro desenhado, quem fecha é o meio-fio dele.
      for (const side of [1, -1] as const) {
        if (medianDrawn && side === a.pairSide) continue;
        const walkA = side > 0 ? a.walkPlus : a.walkMinus;
        const walkB = side > 0 ? b.walkPlus : b.walkMinus;
        if (walkA > 0 || walkB > 0) continue;
        const halfA = side > 0 ? a.halfPlus : a.halfMinus;
        const halfB = side > 0 ? b.halfPlus : b.halfMinus;
        if (halfA <= 0 && halfB <= 0) continue;
        apronSide(a, b, side, halfA, halfB, roadY, ROAD_CROSSFALL);
      }

      // --- Desgaste contido (Refino 12) ---
      // Gatilho por célula de distância percorrida: cada célula
      // decide uma vez, no segmento que cruza a fronteira dela.
      // Toda peça é recortada pela seção transversal AJUSTADA
      // (halfPlus/halfMinus/walk dos dois vértices), nunca pela
      // largura nominal: remendo/mancha não vazam para calçada,
      // reparo não vaza para pista nem fachada.
      if (!pedestrian && road.kind !== "service") {
        const segUx = (b.x - a.x) / length, segUz = (b.z - a.z) / length;
        const segNx = -segUz, segNz = segUx;
        const atTravelled = (t: number) => {
          const f = Math.min(1, Math.max(0, (t - a.travelled) / length));
          return {
            x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f,
            y: a.y + (b.y - a.y) * f,
            halfPlus: a.halfPlus + (b.halfPlus - a.halfPlus) * f,
            halfMinus: a.halfMinus + (b.halfMinus - a.halfMinus) * f,
            walkPlus: a.walkPlus + (b.walkPlus - a.walkPlus) * f,
            walkMinus: a.walkMinus + (b.walkMinus - a.walkMinus) * f,
          };
        };
        const roadPoint = (
          c: ReturnType<typeof atTravelled>, along: number,
          across: number, lift: number,
        ): [number, number, number] => [
          c.x + segUx * along + segNx * across,
          c.y + roadY + lift - ROAD_CROSSFALL * Math.abs(across),
          c.z + segUz * along + segNz * across,
        ];
        // Remendo retangular de asfalto/paralelepípedo refeito.
        // Refino 13: avenida remenda mais (tráfego pesado), rua
        // local menos — mesmos tetos por lote, só redistribui.
        const patchStep = road.kind === "trunk" || road.kind === "primary"
          ? 15 : road.kind === "secondary" ? 17 : 19;
        const patchProb = avenueLaneModel(road.kind) ? 0.42 : 0.30;
        const patchCell = Math.floor(b.travelled / patchStep);
        if (patchCell > Math.floor(a.travelled / patchStep) &&
            wearCounts.patches < wearCaps.patches &&
            seeded(road.id * 131 + patchCell, 501) < patchProb) {
          const c = atTravelled(patchCell * patchStep);
          const lo = -(Math.min(a.halfMinus, b.halfMinus) - 0.42);
          const hi = Math.min(a.halfPlus, b.halfPlus) - 0.42;
          const w = 1.2 + seeded(road.id + patchCell, 502) * 1.5;
          if (hi - lo >= w + 0.3) {
            const s0 = lo + seeded(road.id + patchCell, 503) * (hi - lo - w);
            const len = 2.2 + seeded(road.id + patchCell, 504) * 1.4;
            const tone = 0.16 + seeded(road.id + patchCell, 505) * 0.13;
            const tint: Tint = historic
              ? [tone * 1.7, tone * 1.62, tone * 1.5]
              : [tone, tone * 1.04, tone * 1.14];
            quad(wear, [
              roadPoint(c, -len / 2, s0, 0.028),
              roadPoint(c, -len / 2, s0 + w, 0.028),
              roadPoint(c, len / 2, s0, 0.028),
              roadPoint(c, len / 2, s0 + w, 0.028),
            ], [[0, 0], [1, 0], [0, 1], [1, 1]], Array(4).fill(tint));
            wearCounts.patches++;
          }
        }
        // Mancha de óleo/água: octógono achatado, contido, com
        // brilho de molhado do material (roughness menor).
        const stainCell = Math.floor(b.travelled / 27);
        if (stainCell > Math.floor(a.travelled / 27) &&
            wearCounts.stains < wearCaps.stains &&
            seeded(road.id * 131 + stainCell, 511) <
              (avenueLaneModel(road.kind) ? 0.32 : 0.20)) {
          const c = atTravelled(stainCell * 27);
          const rAcross = 0.55 + seeded(road.id + stainCell, 512) * 0.5;
          const rAlong = rAcross * (1.4 + seeded(road.id + stainCell, 513) * 0.6);
          const lo = -(Math.min(a.halfMinus, b.halfMinus) - 0.35) + rAcross;
          const hi = Math.min(a.halfPlus, b.halfPlus) - 0.35 - rAcross;
          if (hi >= lo) {
            const s = lo + seeded(road.id + stainCell, 514) * (hi - lo);
            const oil = seeded(road.id + stainCell, 515) < 0.55;
            const tint: Tint = oil ? [0.05, 0.055, 0.075] : [0.13, 0.11, 0.09];
            const center = roadPoint(c, 0, s, 0.036);
            let prev: [number, number, number] | null = null;
            for (let k = 0; k <= 8; k++) {
              const ang = (k / 8) * Math.PI * 2;
              const pt = roadPoint(
                c, Math.cos(ang) * rAlong, s + Math.sin(ang) * rAcross, 0.036,
              );
              if (prev) {
                quad(wear, [center, prev, pt, pt],
                  [[0, 0], [1, 0], [0, 1], [1, 1]], Array(4).fill(tint));
              }
              prev = pt;
            }
            wearCounts.stains++;
          }
        }
        // Reparo de placa da calçada: retângulo de concreto de
        // tom diferente, dentro da calçada ajustada dos dois lados.
        for (const side of [1, -1] as const) {
          const cell = Math.floor(b.travelled / 23);
          if (cell <= Math.floor(a.travelled / 23) ||
              wearCounts.repairs >= wearCaps.repairs ||
              seeded(road.id * 131 + cell * 3 + side, 521) >= 0.27) continue;
          const c = atTravelled(cell * 23);
          const walkHere = Math.min(
            side > 0 ? a.walkPlus : a.walkMinus,
            side > 0 ? b.walkPlus : b.walkMinus,
          );
          const inner = side > 0
            ? Math.min(a.halfPlus, b.halfPlus)
            : Math.min(a.halfMinus, b.halfMinus);
          if (walkHere < 0.95) continue;
          const len = 1.3 + seeded(road.id + cell, 522) * 0.9;
          const walkOff = walkY + ROAD_CROSSFALL * inner;
          const wp = (along: number, dist: number): [number, number, number] => [
            c.x + segUx * along + segNx * side * dist,
            c.y + walkOff + 0.03 - WALK_CROSSFALL * dist,
            c.z + segUz * along + segNz * side * dist,
          ];
          const tone = 0.52 + seeded(road.id + cell, 523) * 0.3;
          const tint: Tint = [tone, tone * 0.98, tone * 0.92];
          quad(wear, [
            wp(-len / 2, inner + 0.14), wp(-len / 2, inner + walkHere - 0.14),
            wp(len / 2, inner + 0.14), wp(len / 2, inner + walkHere - 0.14),
          ], [[0, 0], [1, 0], [0, 1], [1, 1]], Array(4).fill(tint));
          wearCounts.repairs++;
        }
      }
    }

    // Esquina comprovada (ponta da via sobre outra via): pintura
    // gasta de meio-fio e rampa genérica de rebaixamento. Ponta
    // que é só quebra de way no meio do quarteirão não ganha
    // pintura nem rampa — sem inventar esquina onde não há.
    // A rampa é forma típica declarada, não afirmação de
    // acessibilidade real do local.
    if (!pedestrian && road.kind !== "service" && vertices.length >= 2) {
      const ends: [RoadVertex, RoadVertex][] = [
        [vertices[0], vertices[1]],
        [vertices[vertices.length - 1], vertices[vertices.length - 2]],
      ];
      for (const [v, inward] of ends) {
        if (v.insidePlant) continue;
        if (!roadGrid.onRoad(v.x, v.z, 0.6, road.id)) continue;
        const dx = inward.x - v.x, dz = inward.z - v.z;
        const segLen = Math.hypot(dx, dz) || 1;
        const ux = dx / segLen, uz = dz / segLen;
        for (const side of [1, -1] as const) {
          const inner = side > 0 ? v.halfPlus : v.halfMinus;
          const walkHere = side > 0 ? v.walkPlus : v.walkMinus;
          if (inner < 0.8 || walkHere < 0.7) continue;
          const walkOff = walkY + ROAD_CROSSFALL * inner;
          const pt = (
            along: number, dist: number, yOff: number, crossfall: number,
          ): [number, number, number] => [
            v.x + ux * along + v.nx * side * dist,
            v.y + (inward.y - v.y) * (along / segLen) + yOff - crossfall * dist,
            v.z + uz * along + v.nz * side * dist,
          ];
          // Pintura em 3 trechos com falhas (gasta), 5 m da esquina.
          if (wearCounts.curbPaint < wearCaps.curbPaint && segLen >= 1.2) {
            const yellow = seeded(road.id * 7 + side, 531) < 0.6;
            const paintLen = Math.min(5, segLen);
            for (let k = 0; k < 3; k++) {
              if (seeded(road.id * 31 + k * 3 + side, 532) < 0.25) continue;
              const s0 = 0.3 + k * (paintLen - 0.3) / 3;
              const s1 = s0 + (paintLen - 0.3) / 3 * 0.82;
              const fade = 0.45 + seeded(road.id + k, 533) * 0.45;
              const tint: Tint = yellow
                ? [0.85 * fade, 0.62 * fade, 0.16 * fade]
                : [0.88 * fade, 0.86 * fade, 0.80 * fade];
              quad(wear, [
                pt(s0, inner - 0.015, roadY + 0.035, ROAD_CROSSFALL),
                pt(s0, inner - 0.015, walkOff - 0.015, WALK_CROSSFALL),
                pt(s1, inner - 0.015, roadY + 0.035, ROAD_CROSSFALL),
                pt(s1, inner - 0.015, walkOff - 0.015, WALK_CROSSFALL),
              ], [[0, 0], [1, 0], [0, 1], [1, 1]], Array(4).fill(tint));
            }
            wearCounts.curbPaint++;
          }
          // Rampa: plano inclinado da calçada à sarjeta, largura
          // 1,3 m, só com calçada que sustenta o rebaixo.
          if (walkHere >= 1.05 && segLen >= 1.75 &&
              wearCounts.ramps < wearCaps.ramps &&
              seeded(road.id * 13 + side, 541) < 0.72) {
            const tint: Tint = [0.74, 0.72, 0.66];
            quad(wear, [
              pt(0.35, inner + 0.62, walkOff + 0.012, WALK_CROSSFALL),
              pt(0.35, inner - 0.04, roadY + 0.03, ROAD_CROSSFALL),
              pt(1.65, inner + 0.62, walkOff + 0.012, WALK_CROSSFALL),
              pt(1.65, inner - 0.04, roadY + 0.03, ROAD_CROSSFALL),
            ], [[0, 0], [1, 0], [0, 1], [1, 1]], Array(4).fill(tint));
            wearCounts.ramps++;
          }
        }
      }
    }

    // --- Sinalização horizontal por hierarquia (Refino 13) ---
    // Antes: um tracejado branco no eixo de toda via maior, como
    // se toda avenida fosse mão única de uma faixa. Agora, pelo
    // modelo de faixas declarado (sem oneway/lanes no dado local):
    // - pista dupla provada: divisora(s) branca(s) tracejada(s)
    //   entre faixas do mesmo sentido + bordas contínuas;
    // - via única primary/trunk: eixo amarelo duplo contínuo +
    //   divisora branca por sentido;
    // - secondary única: eixo amarelo duplo + linha de
    //   estacionamento (1 faixa/sentido + baia corrida típica);
    // - tertiary: eixo amarelo tracejado.
    // Nada pinta através de cruzamento, dentro de planta ou fora
    // da seção ajustada à fachada/canteiro.
    if (MAJOR.has(road.kind) && road.width >= 8) {
      const model = avenueLaneModel(road.kind);
      const lerpVertex = (
        a: RoadVertex, b: RoadVertex, f: number,
      ): RoadVertex => ({
        ...a,
        x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f,
        y: a.y + (b.y - a.y) * f,
        nx: a.nx + (b.nx - a.nx) * f, nz: a.nz + (b.nz - a.nz) * f,
        travelled: a.travelled + (b.travelled - a.travelled) * f,
        halfPlus: a.halfPlus + (b.halfPlus - a.halfPlus) * f,
        halfMinus: a.halfMinus + (b.halfMinus - a.halfMinus) * f,
      });
      const offsetCorner = (
        v: RoadVertex, offset: number,
      ): [number, number, number] =>
        corner(v, offset >= 0 ? 1 : -1, Math.abs(offset), roadY + 0.045);
      interface LineSpec {
        offset: number; width: number; dash: number; gap: number;
        tint: Tint; center: boolean;
      }
      for (let i = 0; i < vertices.length - 1; i++) {
        const a = vertices[i];
        const b = vertices[i + 1];
        if (inHistoric(a.x, a.z) || a.insidePlant || b.insidePlant) continue;
        if (Math.min(a.clearPlus, a.clearMinus,
            b.clearPlus, b.clearMinus) < 0.35) continue;
        const segLen = b.travelled - a.travelled;
        if (segLen < 0.05) continue;
        const ignore = new Set([road.id, a.partnerId, b.partnerId]);
        if (roadGrid.crossesAt((a.x + b.x) / 2, (a.z + b.z) / 2, ignore)) {
          continue;
        }
        const paired = a.pairSide !== 0 && a.pairSide === b.pairSide;
        const lo = -Math.min(a.halfMinus, b.halfMinus);
        const hi = Math.min(a.halfPlus, b.halfPlus);
        if (hi - lo < 3.4) continue;
        const worn = patchTint(a.x, a.z, a.travelled, road.id, 0.7);
        const white: Tint = scaleTint(worn, 0.74); // Refino 47: gasta
        const yellow: Tint = [
          0.86 * (0.72 + worn[0] * 0.3), 0.63 * (0.72 + worn[1] * 0.3),
          0.17 * (0.72 + worn[2] * 0.3),
        ];
        const lines: LineSpec[] = [];
        const addLine = (
          offset: number, width: number, dash: number, gap: number,
          tint: Tint, center = false,
        ): void => {
          if (offset - width / 2 > lo + 0.55 &&
              offset + width / 2 < hi - 0.55) {
            lines.push({ offset, width, dash, gap, tint, center });
          }
        };
        if (paired && model) {
          // Divisoras entre faixas do sentido, centradas na pista.
          const carriage = hi - lo;
          const centerOff = (hi + lo) / 2;
          for (let lane = 1; lane < model.lanesPerDir; lane++) {
            addLine(centerOff - carriage / 2 +
              (carriage / model.lanesPerDir) * lane,
              0.14, 3, 5, white);
          }
        } else if (road.kind === "tertiary") {
          addLine(0, 0.14, 3, 4.5, yellow, true);
        } else {
          addLine(-0.17, 0.13, 0, 0, yellow, true);
          addLine(0.17, 0.13, 0, 0, yellow, true);
          if (road.kind === "secondary") {
            addLine(lo + 2.1, 0.12, 0, 0, scaleTint(white, 0.92));
            addLine(hi - 2.1, 0.12, 0, 0, scaleTint(white, 0.92));
          } else {
            addLine(lo / 2, 0.14, 3, 5, white);
            addLine(hi / 2, 0.14, 3, 5, white);
          }
        }
        // Bordas contínuas junto ao meio-fio/canteiro (Refino 3,
        // agora recortadas pela seção ajustada e sem cruzar esquina).
        lines.push(
          { offset: lo + 0.35, width: 0.14, dash: 0, gap: 0,
            tint: scaleTint(white, 0.94), center: false },
          { offset: hi - 0.35, width: 0.14, dash: 0, gap: 0,
            tint: scaleTint(white, 0.94), center: false },
        );
        for (const line of lines) {
          const emit = (f0: number, f1: number): void => {
            const va = lerpVertex(a, b, f0);
            const vb = lerpVertex(a, b, f1);
            quad(markings, [
              offsetCorner(va, line.offset + line.width / 2),
              offsetCorner(va, line.offset - line.width / 2),
              offsetCorner(vb, line.offset + line.width / 2),
              offsetCorner(vb, line.offset - line.width / 2),
            ], [[0, 0], [1, 0], [0, 1], [1, 1]], Array(4).fill(line.tint));
          };
          if (line.dash <= 0) {
            emit(0, 1);
            avenueStats.solidLineSegments++;
            if (line.center) avenueStats.centerLineSegments++;
          } else {
            const period = line.dash + line.gap;
            let t = a.travelled;
            while (t < b.travelled) {
              const phase = t % period;
              const dashEnd = phase < line.dash
                ? Math.min(b.travelled, t + (line.dash - phase))
                : t;
              if (dashEnd > t) {
                emit((t - a.travelled) / segLen,
                  (dashEnd - a.travelled) / segLen);
                avenueStats.laneDashes++;
                if (line.center) avenueStats.centerLineSegments++;
                t = dashEnd;
              } else {
                t = Math.min(b.travelled, t + (period - phase));
              }
            }
          }
        }
      }
    }
  }

  const cross = buildCrosswalks(
    roads, heightAt, markings, grid, roadGrid, pairIndex,
  );
  avenueStats.crosswalks = cross.crosswalks;
  avenueStats.crosswalkRefuges = cross.refuges;
  group.userData.avenueStats = avenueStats;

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
    // Desgaste (Refino 12): cor vem do vértice; roughness média
    // dá o brilho de óleo/água sem virar espelho no remendo.
    // Nome "markings" de propósito: é o balde LOD detail que o
    // main classifica por nome — desgaste some longe como a faixa.
    [wear, new THREE.MeshStandardMaterial({
      color: 0xffffff, roughness: 0.62, envMapIntensity: 0.35,
      vertexColors: true,
      side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -1,
    })],
  ];
  const surfaceNames = ["cobble", "asphalt", "path", "walk", "curb", "apron", "markings", "markings"];
  group.userData.wearCounts = wearCounts;
  // Custo medido do lote (Refino 13): tris por balde e draws,
  // para o overlay/auditoria não precisar estimar.
  const trisBySurface: Record<string, number> = {};
  let draws = 0;
  surfaces.forEach(([builder, material], i) => {
    const mesh = ribbonMesh(builder, material);
    if (mesh) {
      mesh.name = surfaceNames[i];
      group.add(mesh);
      draws++;
      trisBySurface[surfaceNames[i]] =
        (trisBySurface[surfaceNames[i]] ?? 0) + builder.indices.length / 3;
    }
  });
  group.userData.streetStats = {
    draws,
    tris: Object.values(trisBySurface).reduce((s, v) => s + v, 0),
    trisBySurface,
  };
  return group;
}

/**
 * Faixas de pedestres e linha de retenção (Refino 6; seção
 * ajustada e refúgio no Refino 13): nós onde 3+ trechos se
 * encontram. Zebra em braço com largura que sustenta a travessia
 * quando o cruzamento tem via maior/terciária; no núcleo
 * histórico, só braço de via maior. A zebra é recortada pela
 * seção real do braço (fachada/canteiro), recua conforme a
 * largura da via cruzada e, em avenida de pista dupla provada,
 * atravessa só a pista do sentido e pousa num refúgio de
 * concreto no canteiro. Linha de retenção antes da zebra: metade
 * de aproximação na via única (mão direita, sem inventar sentido
 * único que o OSM local não traz), pista inteira na dupla.
 */
function buildCrosswalks(
  roads: Road[], heightAt: HeightAt, markings: RibbonBuilder,
  grid: BuildingGrid, roadGrid: RoadGrid, pairIndex: PairIndex,
): { crosswalks: number; refuges: number } {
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
  let refuges = 0;
  for (const node of nodes.values()) {
    if (node.arms.length < 3) continue;
    const hasMajor = node.arms.some((arm) => MAJOR.has(arm.road.kind));
    if (!hasMajor) continue;
    const historic = inHistoric(node.x, node.z);
    // Recuo da zebra: fora da caixa do cruzamento conforme a
    // meia-pista da via cruzada mais larga do nó.
    const crossHalf = Math.max(...node.arms.map((arm) => arm.road.width / 2));
    const zebraAlong = Math.min(11, Math.max(6.5, crossHalf + 2.4));
    for (const arm of node.arms) {
      if (arm.road.kind === "service" || arm.road.width < 6.5 ||
          placed >= 420) continue;
      if (historic && !MAJOR.has(arm.road.kind)) continue;
      const cx = node.x + arm.dirX * zebraAlong;
      const cz = node.z + arm.dirZ * zebraAlong;
      const nx = -arm.dirZ;
      const nz = arm.dirX;
      // Seção ajustada do braço no ponto da zebra (Refino 13).
      const fitPlus = sectionFit(grid, pairIndex, arm.road, cx, cz, nx, nz, 1);
      const fitMinus = sectionFit(grid, pairIndex, arm.road, cx, cz, nx, nz, -1);
      if (!fitPlus || !fitMinus) continue;
      const hi = fitPlus.halfSide - 0.3;
      const lo = -(fitMinus.halfSide - 0.3);
      if (hi - lo < 3) continue;
      const pair = avenueLaneModel(arm.road.kind)
        ? pairIndex.query(arm.road, cx, cz, arm.dirX, arm.dirZ)
        : null;
      // Perfil do greide uma vez por braço (antes: uma vez por
      // faixa da zebra — custo de boot sem nenhum ganho visual).
      const profile = roadGradePoints(arm.road, heightAt);
      let gradeY = heightAt(cx, cz);
      let bestD2 = Infinity;
      for (const pt of profile) {
        const d2 = (pt.x - cx) ** 2 + (pt.z - cz) ** 2;
        if (d2 < bestD2) { bestD2 = d2; gradeY = pt.y; }
      }
      const p = (along: number, across: number, lift = 0.075):
        [number, number, number] => {
        const x = cx + arm.dirX * along + nx * across;
        const z = cz + arm.dirZ * along + nz * across;
        return [x, gradeY + ROAD_Y + lift -
          ROAD_CROSSFALL * Math.abs(across), z];
      };
      const worn = scaleTint(patchTint(cx, cz, zebraAlong, arm.road.id, 0.7), 0.76); // 47
      const stripe = 0.55;
      const gap = 0.55;
      for (let s = lo; s + stripe <= hi; s += stripe + gap) {
        quad(markings, [
          p(-1.4, s), p(-1.4, s + stripe), p(1.4, s), p(1.4, s + stripe),
        ], [[0, 0], [1, 0], [0, 1], [1, 1]], Array(4).fill(worn));
      }
      // Refúgio no canteiro provado: laje de concreto gasto na
      // altura da calçada, alinhada à zebra, só onde o canteiro
      // sustenta (>= 1,6 m) e sem planta/via cruzada no centro.
      if (pair && pair.median >= 1.6) {
        const side = pair.side;
        const innerEdge = side > 0 ? fitPlus.halfSide : fitMinus.halfSide;
        const centerAcross = side * (innerEdge + pair.median / 2);
        const rcx = cx + nx * centerAcross;
        const rcz = cz + nz * centerAcross;
        const ignore = new Set([arm.road.id, pair.partnerId]);
        if (!grid.contains(rcx, rcz) &&
            !roadGrid.crossesAt(rcx, rcz, ignore)) {
          const concrete: Tint = [0.78, 0.76, 0.70];
          const a0 = side * innerEdge;
          const a1 = side * (innerEdge + pair.median);
          // Compensa o abaulamento que p() subtrai: a laje pousa
          // sobre o topo do canteiro, não enterrada nele.
          const lift = WALK_LIFT + 0.03 +
            ROAD_CROSSFALL * Math.abs(centerAcross);
          quad(markings, [
            p(-1.5, a0, lift), p(-1.5, a1, lift),
            p(1.5, a0, lift), p(1.5, a1, lift),
          ], [[0, 0], [1, 0], [0, 1], [1, 1]], Array(4).fill(concrete));
          refuges++;
        }
      }
      // Linha de retenção 0,45 m antes da zebra (lado do nó).
      // Via única: metade de aproximação (across negativo, mão
      // direita de quem chega). Pista dupla: pista do sentido
      // inteira, entre as bordas ajustadas.
      const stopAlong = -(1.4 + 0.45);
      const [sLo, sHi] = pair ? [lo + 0.2, hi - 0.2] : [lo, -0.25];
      if (sHi - sLo >= 1.2) {
        quad(markings, [
          p(stopAlong - 0.15, sLo, 0.085), p(stopAlong - 0.15, sHi, 0.085),
          p(stopAlong + 0.15, sLo, 0.085), p(stopAlong + 0.15, sHi, 0.085),
        ], [[0, 0], [1, 0], [0, 1], [1, 1]], Array(4).fill(worn));
      }
      placed++;
    }
  }
  return { crosswalks: placed, refuges };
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
interface TreeSpot {
  x: number; y: number; z: number; kind: TreeKind; pit?: boolean;
  yaw?: number; // alinhamento da gola com a via (Refino 12)
  young?: boolean; // muda com grade de proteção (só calçada larga)
  median?: boolean; // canteiro central provado (Refino 13)
  scaleMul?: number; // copa contida no canteiro (não invade faixa)
}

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

// Refino 57: plantio de calçada extraído p/ o pouso de
// teleporte consultar os MESMOS spots determinísticos antes de
// a fatia de vegetação nascer (streaming): copa colada no
// candidato ou no ponto de câmera tampa a rua no quadro inicial
// (Encruzilhada: avatar a 3,4 m do tronco, copa a 8,9 m da
// câmera ocupando ~50% da altura da tela). Sem fonte nova: é a
// mesma conta do builder, com os grids cacheados.
function collectStreetTreeSpots(
  roads: Road[], grid: BuildingGrid, roadGrid: RoadGrid,
  pairIndex: PairIndex, heightAt: HeightAt, spots: TreeSpot[],
  cap: number,
): { streetTrees: number; medianTrees: number } {
  let medianTrees = 0;
  let streetTrees = 0;
  for (const road of roads) {
    if (streetTrees >= cap) break;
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
    for (let i = 0; i < road.points.length - 1 && streetTrees < cap; i++) {
      const a = road.points[i];
      const b = road.points[i + 1];
      const dx = b[0] - a[0], dz = b[2] - a[2];
      const length = Math.hypot(dx, dz);
      if (length < 0.05) continue;
      const ux = dx / length, uz = dz / length;
      const nx = -uz, nz = ux;
      let d = spacing - (travelled % spacing);
      for (; d <= length && streetTrees < cap; d += spacing) {
        seq++;
        if (seeded(road.id * 131 + seq, 73) > density) continue;
        if (seeded(road.id * 131 + seq, 74) > 0.28) side = -side;
        const axisX = a[0] + ux * d;
        const axisZ = a[2] + uz * d;
        if (inHistoric(axisX, axisZ)) continue;
        // Refino 12/13: posição pela seção AJUSTADA (sectionFit,
        // a mesma de buildStreets/postes/mobiliário), não pela
        // nominal. Calçada ajustada >= 1,40 m, gola de 0,92 m
        // contida entre meio-fio e fachada, pegada inteira fora
        // de planta e de outra via, fora da esquina/travessia.
        // Lado interno de pista dupla provada: árvore só no
        // centro do canteiro largo (>= 2,3 m, gola contida com
        // folga das duas pistas), copa contida; canteiro
        // estreito não recebe tronco invadindo faixa.
        const fit = sectionFit(grid, pairIndex, road, axisX, axisZ, nx, nz, side);
        if (!fit) continue;
        const groundKind = (x: number, z: number): TreeKind =>
          heightAt(x, z) < 3 && x > 180 ? "palm" : "broadleaf";
        if (fit.medianSide) {
          if (fit.medianWidth < 2.3) continue;
          const offset = fit.halfSide + fit.medianWidth / 2;
          const x = axisX + nx * side * offset;
          const z = axisZ + nz * side * offset;
          const ignore = new Set([road.id, fit.partnerId ?? -1]);
          if (grid.contains(x, z)) continue;
          if (roadGrid.crossesAt(x, z, ignore)) continue;
          if (!footprintClear(grid, roadGrid, x, z, ux, uz, 0.46, 0.46, ignore)) {
            continue;
          }
          // Parceira desenha o mesmo canteiro: sem dedupe por
          // proximidade nasceria árvore dupla no mesmo ponto.
          if (spots.some((s) => s.median &&
              Math.hypot(s.x - x, s.z - z) < 14)) continue;
          spots.push({
            x, y: heightAt(x, z) + ROAD_Y + WALK_LIFT, z,
            pit: true, kind: groundKind(x, z), median: true,
            yaw: Math.atan2(ux, uz), scaleMul: 0.82,
          });
          medianTrees++;
          streetTrees++;
          continue;
        }
        const { halfSide, walkSide } = fit;
        if (walkSide < 1.4) continue;
        // Gola encostada na borda externa: frente dela a
        // walkSide-0,92 m do meio-fio (>= 0,48 m livres) e
        // fundo a 0,08 m da fachada provada pelo fit.
        const offset = halfSide + walkSide - 0.46;
        const x = axisX + nx * side * offset;
        const z = axisZ + nz * side * offset;
        if (grid.contains(x, z)) continue;
        if (roadGrid.onRoad(x, z, 2.2, road.id)) continue;
        if (!footprintClear(grid, roadGrid, x, z, ux, uz, 0.46, 0.46, road.id)) {
          continue;
        }
        const groundY = heightAt(x, z);
        const kind = groundKind(x, z);
        spots.push({
          x, y: groundY + 0.42, z, pit: true, kind,
          yaw: Math.atan2(ux, uz),
          // Grade de muda só onde sobra caminho livre de
          // verdade (calçada larga de avenida/coletora).
          young: kind === "broadleaf" && walkSide >= 1.85 &&
            seeded(road.id * 131 + seq, 76) < 0.24,
        });
        streetTrees++;
      }
      travelled += length;
    }
  }
  return { streetTrees, medianTrees };
}

/** Spots de árvore de calçada/canteiro perto de um ponto, pela
 * mesma conta determinística do plantio (seq/lado/fit por via).
 * `roads` é o contexto completo; só vias com vértice a
 * radius+80 m entram no plantio consultado. */
export function streetTreeSpotsNear(
  roads: Road[], buildings: Building[], heightAt: HeightAt,
  cx: number, cz: number, radius: number,
): { x: number; z: number; kind: TreeKind; median: boolean }[] {
  const nearRoads = roads.filter((road) => road.points.some((pt) =>
    Math.hypot(pt[0] - cx, pt[2] - cz) <= radius + 80));
  const spots: TreeSpot[] = [];
  collectStreetTreeSpots(
    nearRoads, buildingGridFor(buildings), roadGridFor(roads),
    pairIndexFor(roads), heightAt, spots, Number.POSITIVE_INFINITY);
  return spots
    .filter((s) => Math.hypot(s.x - cx, s.z - cz) <= radius)
    .map((s) => ({ x: s.x, z: s.z, kind: s.kind, median: !!s.median }));
}

export function buildVegetation(
  areas: AreaLike[], heightAt: HeightAt, buildings: Building[] = [],
  roads: Road[] = [],
  options: { streetTrees?: boolean; contextRoads?: Road[] } = {},
): THREE.Group {
  const group = new THREE.Group();
  const grid = buildingGridFor(buildings);
  // Refino 57: rejeição por outra via usa o contexto completo,
  // não só a fatia de 90 vias — árvore plantada sobre via de
  // outra fatia (Castro Alves) escapava da consulta
  // determinística de spots do pouso e da própria regra.
  const roadGrid = roadGridFor(options.contextRoads ?? roads);
  const pairIndex = pairIndexFor(options.contextRoads ?? roads);
  let medianTrees = 0;
  // Refino 54: copa não invade fachada/interior — tronco precisa
  // de folga da planta, não só estar fora dela.
  const spots = treeSpots(areas, heightAt, (x, z) =>
    grid.distanceToBuilding(x, z, 3.2) < 3.2 ||
    roadGrid.onRoad(x, z, 0.35));
  // Refino 3 — arvores de calcada fora do nucleo historico (la a
  // rua estreita nao comporta; a arvore mora na praca). A cada
  // ~30 m alternando o lado, na borda externa da calcada nominal,
  // rejeitando planta de predio e pista/calcada de outra via.
  // Sem fonte de posicao real: e arborizacao tipica declarada,
  // nao inventario (ver docs/REFINO-3.md).
  if (options.streetTrees !== false) {
    medianTrees = collectStreetTreeSpots(
      roads, grid, roadGrid, pairIndex, heightAt, spots, 1000,
    ).medianTrees;
  }
  // Refino 14: tronco sólido com o raio desenhado (copa não
  // colide: passa por baixo); grade de muda vira OBB baixo.
  group.userData.physicsColliders = spots.flatMap((spot): StaticCollider[] => {
    const radius = spot.kind === "palm" ? 0.22
      : spot.kind === "mangrove" ? 0.38 : 0.30;
    const list: StaticCollider[] = [{
      id: `arvore:${spot.x.toFixed(1)},${spot.z.toFixed(1)}`,
      shape: "circle", kind: "arvore", x: spot.x, z: spot.z,
      radius, minY: spot.y - 0.3, maxY: spot.y + 4.2,
    }];
    if (spot.young) {
      list.push({
        id: `grade-muda:${spot.x.toFixed(1)},${spot.z.toFixed(1)}`,
        shape: "obb", kind: "grade", x: spot.x, z: spot.z,
        radius: 0, halfU: 0.46, halfV: 0.46, yaw: spot.yaw ?? 0,
        minY: spot.y - 0.1, maxY: spot.y + 0.95, restitution: 0.05,
      });
    }
    return list;
  });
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
    leafTex.normal?.repeat.set(3, 3);
    const canopies = new THREE.InstancedMesh(
      canopyGeo,
      new THREE.MeshStandardMaterial({
        roughness: 1, vertexColors: true,
        map: leafTex.map, bumpMap: leafTex.bump, bumpScale: 0.65,
        roughnessMap: leafTex.rough, normalMap: leafTex.normal,
        normalScale: new THREE.Vector2(0.55, 0.55),
        envMapIntensity: 0.25,
      }),
      broadleaf.length,
    );
    const greens = [0x2e5d33, 0x3a6b3a, 0x4a7a3a, 0x35663c, 0x2a5530, 0x527f42];
    const trunkTones = [0x5d4633, 0x6b5138, 0x4e3b2c, 0x75604a];
    broadleaf.forEach((spot, i) => {
      // Refino 56 (frente B): o s do 54/55 (0,8–1,65, teto
      // 1,0/1,28) saturava o teto de eixo em praticamente toda
      // árvore — na Encruzilhada toda copa de calçada media o
      // máximo (4,83 m, topo 5,53 m) e as de área perto da via
      // idem (5,56 m/6,36 m), contra casas de mediana 6,55 m e
      // p25 5,4 m no entorno de 150 m do pouso. Faixa de s mais
      // baixa e larga: a altura típica nasce abaixo do teto e a
      // copa típica encosta num teto bem menor (variedade de
      // altura sem rua pelada).
      const s = (spot.pit
        ? 0.46 + seeded(i, 11) * 0.30
        : 0.62 + seeded(i, 11) * 0.48) * (spot.scaleMul ?? 1);
      // Refino 4: inclinacao leve + escala nao uniforme por eixo
      // (mesma geometria instanciada, silhueta deixa de ser carimbo).
      euler.set(
        (seeded(i, 16) - 0.5) * 0.09,
        seeded(i, 12) * Math.PI * 2,
        (seeded(i, 17) - 0.5) * 0.09,
      );
      quaternion.setFromEuler(euler);
      position.set(spot.x, spot.y, spot.z); // spot.y já é terreno+0,18
      // Refino 55: teto ABSOLUTO por eixo (o multiplicador por
      // eixo desfazia o teto do 54). Refino 56: teto mais baixo
      // e separado xz/y — a geometria na escala 1 já é atarracada
      // (copa 6,04×5,40 m, topo 6,91 m, base da copa 2,51 m,
      // tronco Ø0,60 m), então o mesmo teto nos 3 eixos dava copa
      // larga e sólida na altura do olho, a 1,0–1,8 m da borda do
      // asfalto. Critério (casas do entorno da Encruzilhada:
      // mediana 6,55 m, p25 5,4 m): calçada copa ≤3,6 m e topo
      // ≤5,1 m (abaixo do p25 das casas, tronco ≤0,36 m); área
      // perto de via copa ≤4,2 m/topo ≤5,9 m; área longe (praça)
      // copa ≤5,3 m/topo ≤7,0 m. Afastar o tronco não entra: ele
      // já mora na borda externa da calçada provada pelo fit —
      // para dentro invade o passeio, para fora a fachada.
      const nearRoad56 = !spot.pit &&
        roadGrid.onRoad(spot.x, spot.z, 6);
      const capXZ56 = spot.pit ? 0.60 : nearRoad56 ? 0.70 : 0.88;
      const capY56 = spot.pit ? 0.74 : nearRoad56 ? 0.86 : 1.02;
      scale.set(
        Math.min(capXZ56, s * (0.82 + seeded(i, 18) * 0.45)),
        Math.min(capY56, s * (0.88 + seeded(i, 13) * 0.42)),
        Math.min(capXZ56, s * (0.82 + seeded(i, 19) * 0.45)),
      );
      matrix.compose(position, quaternion, scale);
      trunks.setMatrixAt(i, matrix);
      // Refino 56: copa de calçada/perto de via levantada — com o
      // teto y menor a base da copa caía a ~1,8 m (altura do
      // olho, massa verde no primeiro plano). +0,35/+0,20 m põe a
      // base a ~2,2 m sobre o passeio sem soltar dos galhos
      // (topo do tronco 4,48×sy continua dentro da copa).
      position.y += spot.pit ? 0.35 : nearRoad56 ? 0.20 : 0;
      matrix.compose(position, quaternion, scale);
      canopies.setMatrixAt(i, matrix);
      position.y = spot.y;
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
    const flowering = broadleaf.filter((_, i) => seeded(i, 51) < 0.07);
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
          // Refino 56: cacho acompanha a copa menor (senão flutua
          // fora dela, sobretudo na calçada).
          const shrink56 = spot.pit ? 0.68 : 0.85;
          const radius = (1.5 + seeded(i * 3 + k, 53) * 1.1) * shrink56;
          position.set(
            spot.x + Math.cos(angle) * radius,
            spot.y + (3.6 + seeded(i * 3 + k, 54) * 1.8) * shrink56,
            spot.z + Math.sin(angle) * radius,
          );
          euler.set(0, angle, 0);
          quaternion.setFromEuler(euler);
          const cs = 0.45 + seeded(i * 3 + k, 55) * 0.45;
          scale.set(cs, cs, cs);
          matrix.compose(position, quaternion, scale);
          clusters.setMatrixAt(ci, matrix);
          color.setHex(k % 2 ? 0xb98a94 : 0xa87a84)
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
      normal: palmLeafBase.normal?.clone(),
    };
    palmLeaf.map.repeat.set(2, 5);
    palmLeaf.bump.repeat.set(2, 5);
    palmLeaf.rough.repeat.set(2, 5);
    palmLeaf.normal?.repeat.set(2, 5);
    palmLeaf.map.needsUpdate = true;
    palmLeaf.bump.needsUpdate = true;
    palmLeaf.rough.needsUpdate = true;
    if (palmLeaf.normal) palmLeaf.normal.needsUpdate = true;
    const fronds = new THREE.InstancedMesh(
      frondGeo,
      new THREE.MeshStandardMaterial({
        roughness: 1, vertexColors: true, side: THREE.DoubleSide,
        map: palmLeaf.map, bumpMap: palmLeaf.bump, bumpScale: 0.45,
        roughnessMap: palmLeaf.rough, normalMap: palmLeaf.normal,
        normalScale: new THREE.Vector2(0.5, 0.5),
        envMapIntensity: 0.25,
      }),
      palms.length,
    );
    palms.forEach((spot, i) => {
      // Refino 56 (frente B): palmeira era a única sem teto —
      // s até 1,45 × multiplicador de eixo até 1,20 dava escala
      // 1,55/1,61/1,53 na Praia dos Milagres (copa 11,43×11,86 m,
      // topo 13,59 m; geometria na escala 1: copa 7,37×7,74 m,
      // topo 8,44 m). Teto absoluto por eixo como a copa larga:
      // xz 1,02 (copa ≤7,9 m, leque de coqueiro adulto) e y 1,18
      // (topo ≤10,0 m, base do leque ≤6,6 m); faixa de s mais
      // baixa p/ a típica não encostar no teto.
      const s = (0.78 + seeded(i, 21) * 0.38) * (spot.scaleMul ?? 1);
      euler.set(
        (seeded(i, 22) - 0.5) * 0.13,
        seeded(i, 23) * Math.PI * 2,
        (seeded(i, 24) - 0.5) * 0.13,
      );
      quaternion.setFromEuler(euler);
      position.set(spot.x, spot.y, spot.z);
      scale.set(
        Math.min(1.02, s * (0.9 + seeded(i, 28) * 0.25)),
        Math.min(1.18, s * (0.9 + seeded(i, 29) * 0.3)),
        Math.min(1.02, s * (0.9 + seeded(i, 30) * 0.25)),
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
        normalMap: leafTex.normal,
        normalScale: new THREE.Vector2(0.55, 0.55),
        envMapIntensity: 0.25,
      }),
      mangroves.length,
    );
    mangroves.forEach((spot, i) => {
      // Refino 56: mangue também sem teto (s até 1,55 × eixo até
      // 1,25; geometria copa 6,73 m/topo 5,82 m). Mesmo teto
      // absoluto: xz 1,02 (copa ≤6,9 m), y 1,05 (topo ≤6,1 m).
      const s = 0.72 + seeded(i, 81) * 0.45;
      euler.set(0, seeded(i, 82) * Math.PI * 2, 0);
      quaternion.setFromEuler(euler);
      position.set(spot.x, spot.y - 0.25, spot.z);
      scale.set(
        Math.min(1.02, s * (0.9 + seeded(i, 83) * 0.35)),
        Math.min(1.05, s),
        Math.min(1.02, s * (0.9 + seeded(i, 84) * 0.35)),
      );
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
      // Refino 56: disco acompanha a copa com teto (era maior
      // que a copa nova de calçada/área).
      const radius = spot.pit ? 1.15
        : spot.kind === "palm" ? 1.55
        : spot.kind === "mangrove" ? 2.6 : 2.15;
      euler.set(0, seeded(i, 91) * Math.PI, 0);
      quaternion.setFromEuler(euler);
      position.set(spot.x, spot.y + 0.05, spot.z);
      scale.set(radius, 1, radius * (0.78 + seeded(i, 92) * 0.3));
      matrix.compose(position, quaternion, scale);
      shadows.setMatrixAt(i, matrix);
    });
    shadows.renderOrder = 1;
    group.add(shadows);
    // Cova/gola da árvore de calçada (Refino 12): terra contida
    // num quadro de concreto gasto alinhado à via, no lugar do
    // disco solto de até 1,1 m que vazava da calçada. Terra
    // 0,8 m + moldura = pegada de 0,92 m, a mesma provada na
    // rejeição. 2 draws instanciados (terra + moldura).
    const pitSpots = spots.filter((spot) => spot.pit);
    if (pitSpots.length) {
      const pitGeo = new THREE.CircleGeometry(0.40, 12);
      pitGeo.rotateX(-Math.PI / 2);
      const pits = new THREE.InstancedMesh(
        pitGeo,
        new THREE.MeshStandardMaterial({
          roughness: 1, polygonOffset: true, polygonOffsetFactor: -2,
        }),
        pitSpots.length,
      );
      pits.name = "street-tree-pits";
      const barLong = new THREE.BoxGeometry(0.92, 0.07, 0.10);
      const barSide = new THREE.BoxGeometry(0.10, 0.07, 0.72);
      const golaGeo = mergePainted([
        [barLong.clone().translate(0, 0.035, 0.41), 0x9a938a],
        [barLong.clone().translate(0, 0.035, -0.41), 0x8f887c],
        [barSide.clone().translate(0.41, 0.035, 0), 0x948d80],
        [barSide.clone().translate(-0.41, 0.035, 0), 0x867f71],
      ]);
      const golas = new THREE.InstancedMesh(
        golaGeo,
        new THREE.MeshStandardMaterial({ roughness: 0.94, vertexColors: true }),
        pitSpots.length,
      );
      golas.name = "street-tree-golas";
      pitSpots.forEach((spot, i) => {
        euler.set(0, spot.yaw ?? 0, 0);
        quaternion.setFromEuler(euler);
        position.set(spot.x, spot.y + 0.045, spot.z);
        scale.set(1, 1, 1);
        matrix.compose(position, quaternion, scale);
        pits.setMatrixAt(i, matrix);
        color.setHex(seeded(i, 434) < 0.3 ? 0x6b5a44 : 0x4e4034)
          .offsetHSL(0, 0, (seeded(i, 435) - 0.5) * 0.05);
        pits.setColorAt(i, color);
        position.set(spot.x, spot.y + 0.03, spot.z);
        matrix.compose(position, quaternion, scale);
        golas.setMatrixAt(i, matrix);
        color.setHex(0xffffff)
          .offsetHSL(0, 0, (seeded(i, 436) - 0.5) * 0.14);
        golas.setColorAt(i, color);
      });
      pits.receiveShadow = true;
      pits.renderOrder = 2;
      golas.receiveShadow = true;
      golas.castShadow = false;
      group.add(pits, golas);
      // Grade de proteção da muda: 4 montantes + quadro superior
      // de madeira/metal gasto, teto de 180 por lote (1 draw).
      const youngSpots = pitSpots.filter((spot) => spot.young).slice(0, 180);
      if (youngSpots.length) {
        const guardParts: [THREE.BufferGeometry, number][] = [];
        for (const gx of [-0.34, 0.34]) {
          for (const gz of [-0.34, 0.34]) {
            const post = new THREE.CylinderGeometry(0.025, 0.03, 1.05, 5);
            post.translate(gx, 0.52, gz);
            guardParts.push([post, 0x4e5a52]);
          }
        }
        for (const gz of [-0.34, 0.34]) {
          const rail = new THREE.BoxGeometry(0.74, 0.05, 0.04);
          rail.translate(0, 0.98, gz);
          guardParts.push([rail, 0x7a5a44]);
          const railLow = new THREE.BoxGeometry(0.74, 0.04, 0.035);
          railLow.translate(0, 0.45, gz);
          guardParts.push([railLow, 0x6e5138]);
        }
        for (const gx of [-0.34, 0.34]) {
          const rail = new THREE.BoxGeometry(0.04, 0.05, 0.74);
          rail.translate(gx, 0.98, 0);
          guardParts.push([rail, 0x7a5a44]);
        }
        const guards = new THREE.InstancedMesh(
          mergePainted(guardParts),
          new THREE.MeshStandardMaterial({
            roughness: 0.72, metalness: 0.3, vertexColors: true,
          }),
          youngSpots.length,
        );
        guards.name = "young-tree-guards";
        youngSpots.forEach((spot, i) => {
          euler.set(0, spot.yaw ?? 0, 0);
          quaternion.setFromEuler(euler);
          position.set(spot.x, spot.y + 0.04, spot.z);
          scale.set(1, 1, 1);
          matrix.compose(position, quaternion, scale);
          guards.setMatrixAt(i, matrix);
        });
        guards.castShadow = true;
        group.add(guards);
      }
      group.userData.golas = pitSpots.length;
      group.userData.youngGuards = youngSpots.length;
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
      golas: (group.userData.golas as number) ?? 0,
      youngGuards: (group.userData.youngGuards as number) ?? 0,
      medianTrees,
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
        // Refino 55: mancha NÃO nasce em beach. Na Praia dos
        // Milagres eram 10 discos planos de 9 lados, 3,0–6,1 m,
        // a 5–24 m do pouso, flutuando até 0,45 m na borda do
        // declive — as manchas claras poligonais sobre a areia
        // (a areia já tem área + grão próprios). O sorteio segue
        // consumido igual: nenhum spot vizinho se move.
        if (patchSpots.length < 800 && area.kind !== "beach") {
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
    // Refino 14: arbusto é macio mas sólido (empurra com
    // resistência); tufo/grama não colide.
    const shrubColliders: StaticCollider[] = shrubSpots.map((spot) => ({
      id: `arbusto:${spot.x.toFixed(1)},${spot.z.toFixed(1)}`,
      shape: "circle", kind: "sebe", x: spot.x, z: spot.z,
      radius: 0.55, minY: spot.y - 0.2, maxY: spot.y + 0.75, soft: true,
    }));
    group.userData.physicsColliders = [
      ...((group.userData.physicsColliders as StaticCollider[]) ?? []),
      ...shrubColliders,
    ];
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
  median?: boolean; // canteiro central provado (Refino 13)
}

export function buildStreetLights(
  roads: Road[], heightAt: HeightAt, buildings: Building[] = [],
  options: StreetBuildOptions = {},
): THREE.Group {
  const group = new THREE.Group();
  const spots: LampSpot[] = [];
  const grid = buildingGridFor(buildings);
  const roadGrid = roadGridFor(roads);
  const pairIndex = pairIndexFor(options.contextRoads ?? roads);

  for (const road of roads) {
    if (PEDESTRIAN.has(road.kind) || road.kind === "service") continue;
    const spacing = 50;
    const half = road.width / 2;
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
        // Seção ajustada compartilhada (Refino 13): poste na borda
        // externa da calçada real, não a meia-pista nominal+1 m
        // que caía dentro de casarão ou sobre o canteiro.
        let fit = sectionFit(grid, pairIndex, road, axisX, axisZ, nx, nz, side);
        if (!fit) continue;
        let median = false;
        if (fit.medianSide) {
          if (fit.medianWidth >= 2.0) {
            median = true;
          } else {
            // Canteiro estreito não sustenta poste: o candidato
            // vai para a calçada externa da mesma pista.
            side = -side;
            fit = sectionFit(grid, pairIndex, road, axisX, axisZ, nx, nz, side);
            if (!fit || fit.medianSide) continue;
          }
        }
        const { halfSide, walkSide, clear } = fit;
        const offset = median
          ? halfSide + fit.medianWidth / 2
          : walkSide > 0
            ? halfSide + walkSide - 0.35
            : Math.min(half + 0.55, clear - 0.35);
        // Sem vão para o poste fora da pista: não planta.
        if (!median && offset < halfSide + 0.2) continue;
        const x = axisX + nx * side * offset;
        const z = axisZ + nz * side * offset;
        if (grid.contains(x, z)) continue; // poste não nasce dentro de casa
        const ignore = new Set([road.id, fit.partnerId ?? -1]);
        if (median) {
          if (roadGrid.crossesAt(x, z, ignore)) continue;
          // A pista parceira gera o mesmo canteiro: dedupe por
          // proximidade para não dobrar poste no mesmo ponto.
          if (spots.some((s) => s.median &&
              Math.hypot(s.x - x, s.z - z) < 20)) continue;
        } else if (roadGrid.onRoad(x, z, 0.7, road.id)) {
          continue; // nem sobre outra via nem colado na esquina
        }
        if (!footprintClear(grid, roadGrid, x, z, ux, uz, 0.2, 0.2, ignore)) {
          continue;
        }
        spots.push({
          x, y: heightAt(x, z), z,
          // Braço local +Z apontando para a pista deste sentido
          // (da calçada externa ou do canteiro para a rua).
          facing: Math.atan2(-nx * side, -nz * side),
          historic: inHistoric(x, z),
          roadId: road.id,
          side,
          seq: seq++,
          median,
          baseLift: median || walkSide > 0
            ? ROAD_Y + WALK_LIFT - 0.05 : ROAD_Y - 0.06,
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
  // Refino 12: base flangeada, colar, caixa de passagem no
  // mastro (lado da calçada, -Z local) e tirante do braço —
  // o poste deixa de ser um cano espetado. ~+44 tris/poste,
  // mesmo draw instanciado, LOD detail.
  const flange = new THREE.CylinderGeometry(0.17, 0.20, 0.16, 6);
  flange.translate(0, 0.08, 0);
  poleParts.push(flange);
  const collar = new THREE.CylinderGeometry(0.13, 0.15, 0.34, 6);
  collar.translate(0, 0.32, 0);
  poleParts.push(collar);
  const junction = new THREE.BoxGeometry(0.20, 0.30, 0.13);
  junction.translate(0, 1.05, -0.14);
  poleParts.push(junction);
  const brace = new THREE.CylinderGeometry(0.022, 0.022, 1.25, 4);
  brace.rotateX(Math.PI / 3.1);
  brace.translate(0, 6.02, 0.52);
  poleParts.push(brace);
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
    kind: "opacity", day: 0, night: 0.20,
  });
  const halos = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.85, 10, 7), haloMaterial, spots.length,
  );
  halos.name = "streetlight-halos";
  halos.castShadow = false;
  halos.receiveShadow = false;
  halos.renderOrder = 4;
  // Refino 18: poça de luz com queda radial (alphaMap), não
  // disco de borda dura sobre a rua.
  const poolCanvas = document.createElement("canvas");
  poolCanvas.width = poolCanvas.height = 64;
  const poolCtx = poolCanvas.getContext("2d")!;
  const poolGrad = poolCtx.createRadialGradient(32, 32, 2, 32, 32, 32);
  poolGrad.addColorStop(0, "rgba(255,255,255,1)");
  poolGrad.addColorStop(0.55, "rgba(255,255,255,.45)");
  poolGrad.addColorStop(1, "rgba(255,255,255,0)");
  poolCtx.fillStyle = poolGrad;
  poolCtx.fillRect(0, 0, 64, 64);
  const poolAlpha = new THREE.CanvasTexture(poolCanvas);
  const poolMaterial = new THREE.MeshBasicMaterial({
    color: 0xffc978, transparent: true, opacity: 0, alphaMap: poolAlpha,
    blending: THREE.AdditiveBlending, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2,
  });
  registerNightMaterial(poolMaterial, {
    kind: "opacity", day: 0, night: 0.13,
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
  // Refino 14: mastro sólido (flange/collar inclusos no raio);
  // braço/luminária ficam acima da cabeça e do teto do carro.
  group.userData.physicsColliders = spots.map((spot): StaticCollider => ({
    id: `poste:${spot.x.toFixed(1)},${spot.z.toFixed(1)}`,
    shape: "circle", kind: "poste", x: spot.x, z: spot.z,
    radius: spot.historic ? 0.16 : 0.19,
    minY: spot.y + spot.baseLift - 0.2,
    maxY: spot.y + spot.baseLift + (spot.historic ? 4.9 : 6.3),
    restitution: 0.06,
  }));
  group.userData.streetlightCount = spots.length;
  group.userData.medianLamps = spots.filter((s) => s.median).length;

  // Fios só entre postes consecutivos da mesma via, com teto de
  // 60 m e barriga no meio. Antes ligava o mesmo lado a ~100 m
  // (postes alternados a cada 50 m) e até 130 m quando um poste
  // era rejeitado — vão irreal para fio de rua.
  const wirePositions: number[] = [];
  // Descida do feixe até a caixa de passagem de cada poste
  // (Refino 12): sem ela o fio passava e nada ligava no mastro.
  for (const spot of spots) {
    const top = spot.y + spot.baseLift + (spot.historic ? 4.9 : 6.25);
    const s = spot.historic ? 0.78 : 1;
    const backX = Math.sin(spot.facing) * -0.16 * s;
    const backZ = Math.cos(spot.facing) * -0.16 * s;
    wirePositions.push(
      spot.x, top - 0.72, spot.z,
      spot.x + backX, spot.y + spot.baseLift + 1.2 * s, spot.z + backZ,
    );
  }
  // Refino 13: fio corre ao longo do mesmo lado (ou do canteiro),
  // não em zigue-zague atravessando a avenida entre postes
  // alternados. Mesmo lado a cada ~100 m fica sem fio de vão
  // irreal; canteiro e rua com poste de um lado só mantêm o feixe.
  const byRoad = new Map<string, LampSpot[]>();
  for (const spot of spots) {
    const wireKey = `${spot.roadId}:${spot.median ? "m" : spot.side}`;
    if (!byRoad.has(wireKey)) byRoad.set(wireKey, []);
    byRoad.get(wireKey)!.push(spot);
  }
  for (const list of byRoad.values()) {
    list.sort((p, q) => p.seq - q.seq);
    for (let i = 0; i < list.length - 1; i++) {
      const a = list[i];
      const b = list[i + 1];
      if (b.seq - a.seq > 2) continue;
      const dist = Math.hypot(b.x - a.x, b.z - a.z);
      if (dist > 65) continue;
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
 * Rua viva perto do avatar, sem inventar comercio/marca: abrigo
 * de onibus generico (sem texto), banco de ripas, floreira, sebe,
 * lixeira, balizador, placa generica, tampa de bueiro, boca de
 * lobo, caixa de passagem e entulho discreto junto ao meio-fio.
 * Tudo instanciado (12 draw calls por lote), tetos por lote e LOD
 * "detail" no main (some alem de 340 m no celular).
 *
 * Refino 12 — coerencia geometrica provada, nao ritmo cego:
 * - posicao pela secao transversal AJUSTADA a fachada (mesmo fit
 *   de buildStreets), nunca pela largura nominal;
 * - cada tipo tem profundidade e caminho livre minimo proprios
 *   (balizador/placa junto ao meio-fio, banco/floreira/sebe/
 *   abrigo junto a fachada so com calcada larga comprovada);
 * - pegada inteira (cantos + meios de borda) fora de planta e
 *   de outra via, e margem de esquina/travessia por tipo;
 * - abrigo so em avenida/coletora (primary/secondary/tertiary/
 *   trunk/busway) com calcada ajustada >= 2,1 m, raios de
 *   fachada cobrindo os 4,4 m, espacamento minimo de 55 m no
 *   lote e teto de 26/lote. E ritmo tipico declarado, nao
 *   inventario de ponto real (sem bus_stop no dado local).
 */
export function buildStreetFurniture(
  roads: Road[], heightAt: HeightAt, buildings: Building[] = [],
  options: StreetBuildOptions = {},
): THREE.Group {
  const group = new THREE.Group();
  group.name = "street-furniture";
  const grid = buildingGridFor(buildings);
  const roadGrid = roadGridFor(roads);
  const pairIndex = pairIndexFor(options.contextRoads ?? roads);
  interface Spot {
    x: number; y: number; z: number; yaw: number; seed: number;
    scl?: [number, number, number];
  }
  const signs: Spot[] = [], bins: Spot[] = [], bollards: Spot[] = [];
  const manholes: Spot[] = [], drains: Spot[] = [], debris: Spot[] = [];
  const benches: Spot[] = [], planters: Spot[] = [];
  const shelters: Spot[] = [], hedges: Spot[] = [], covers: Spot[] = [];
  const busBays: Spot[] = []; // baia provada junto ao abrigo (Refino 13)
  const caps = {
    signs: 220, bins: 160, bollards: 260, manholes: 300,
    drains: 220, debris: 90, benches: 120, planters: 140,
    shelters: 26, hedges: 90, covers: 140,
  };
  const SHELTER_KINDS = new Set([
    "primary", "secondary", "tertiary", "trunk", "busway",
  ]);

  // Seção transversal compartilhada (Refino 13): mesma conta de
  // buildStreets — lado do canteiro tem calçada zero e mobiliário
  // não nasce nele; lado externo usa a pista do sentido aparada.
  const fitSide = (
    road: Road, axisX: number, axisZ: number, nx: number, nz: number,
    side: number, spread = 1.6,
  ): SectionFit | null =>
    sectionFit(grid, pairIndex, road, axisX, axisZ, nx, nz, side, spread);

  // --- Abrigos: passe proprio, raro e provado ---
  shelterLoop:
  for (const road of roads) {
    if (!SHELTER_KINDS.has(road.kind) || road.width < 8) continue;
    const spacing = 150;
    let travelled = seeded(road.id, 601) * spacing;
    for (let i = 0; i < road.points.length - 1; i++) {
      const a = road.points[i], b = road.points[i + 1];
      const dx = b[0] - a[0], dz = b[2] - a[2];
      const length = Math.hypot(dx, dz);
      if (length < 0.05) continue;
      const ux = dx / length, uz = dz / length;
      const nx = -uz, nz = ux;
      let d = spacing - (travelled % spacing);
      for (; d <= length; d += spacing) {
        if (shelters.length >= caps.shelters) break shelterLoop;
        const axisX = a[0] + ux * d, axisZ = a[2] + uz * d;
        const seq = Math.floor((travelled + d) / spacing);
        const firstSide = seeded(road.id * 131 + seq, 602) > 0.5 ? 1 : -1;
        for (const side of [firstSide, -firstSide]) {
          const fit = fitSide(road, axisX, axisZ, nx, nz, side, 2.3);
          // Calcada larga comprovada: abrigo de 1,16 m de fundo
          // junto a fachada e ainda >= 0,75 m de caminho livre.
          if (!fit || fit.walkSide < 2.1 || fit.halfSide < 3.2) continue;
          const offset = fit.halfSide + fit.walkSide - 0.70;
          const x = axisX + nx * side * offset;
          const z = axisZ + nz * side * offset;
          if (grid.contains(x, z)) continue;
          // Esquina/travessia: 3,2 m de margem sobre a via cruzada
          // (a pista parceira não conta: a largura nominal dela
          // cobriria a calçada externa inteira).
          const ignore = new Set([road.id, fit.partnerId ?? -1]);
          if (roadGrid.onRoad(x, z, 3.2, ignore)) continue;
          if (!footprintClear(grid, roadGrid, x, z, ux, uz, 2.32, 0.68, ignore)) {
            continue;
          }
          if (shelters.some((s) => Math.hypot(s.x - x, s.z - z) < 55)) continue;
          const shelterY = heightAt(x, z) + ROAD_Y + WALK_LIFT - 0.03;
          shelters.push({
            x, y: shelterY, z,
            yaw: Math.atan2(-nx * side, -nz * side),
            seed: road.id * 131 + seq, scl: [1, 1, 1],
          });
          // Baia de ônibus (Refino 13) só onde o espaço é provado:
          // via única larga (meia-pista >= 5,6 m) sustenta baia de
          // 2,7 m e ainda deixa faixa de >= 2,9 m até o eixo. Em
          // pista dupla aparada não há baia sem invadir faixa —
          // o ônibus para na faixa, como na avenida real estreita.
          if (fit.partnerId === null && fit.halfSide >= 5.6) {
            busBays.push({
              x, y: shelterY - WALK_LIFT - 0.055, z,
              yaw: Math.atan2(-nx * side, -nz * side),
              seed: road.id * 131 + seq,
              scl: [1, 1, (fit.walkSide - 0.70 + 2.7) / 4.3],
            });
          }
          break;
        }
      }
      travelled += length;
    }
  }

  // --- Mobiliario do passeio, por tipo com regra propria ---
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
        // Pista parceira não é invasão (largura nominal dela
        // cobriria calçada/canteiro desta pista).
        const pairHit = avenueLaneModel(road.kind)
          ? pairIndex.query(road, axisX, axisZ, ux, uz) : null;
        const ignore = new Set([road.id, pairHit?.partnerId ?? -1]);
        // Tampa na pista (deslocada do eixo, fora da faixa
        // central e da travessia da esquina).
        if (manholes.length < caps.manholes && pick < 0.72) {
          const off = (half * 0.45) * (seeded(road.id + seq, 204) > 0.5 ? 1 : -1);
          const x = axisX + nx * off, z = axisZ + nz * off;
          if (!grid.contains(x, z) &&
              !roadGrid.onRoad(x, z, 1.2, ignore) &&
              footprintClear(grid, roadGrid, x, z, ux, uz, 0.46, 0.46, ignore)) {
            manholes.push({ x, y: heightAt(x, z) + ROAD_Y + 0.045, z,
              yaw: seeded(road.id + seq, 205) * Math.PI, seed: road.id + seq });
          }
        }
        if (walk <= 0) continue;
        const fit = fitSide(road, axisX, axisZ, nx, nz, side);
        if (!fit || fit.walkSide <= 0) continue;
        const { halfSide, walkSide } = fit;
        const outer = halfSide + walkSide;
        // Regra por tipo: [lista, teto, calcada minima, offset,
        // meia-pegada ao longo, meia-pegada transversal,
        // margem de esquina sobre a via cruzada]
        type Rule = [Spot[], number, number, number, number, number, number];
        let rule: Rule | null = null;
        if (pick < 0.20) {
          rule = [signs, caps.signs, 1.15, halfSide + 0.32, 0.34, 0.12, 0.9];
        } else if (pick < 0.34) {
          rule = [bins, caps.bins, 1.4, halfSide + 0.42, 0.26, 0.26, 0.9];
        } else if (pick < 0.52) {
          rule = [bollards, caps.bollards, 1.05, halfSide + 0.30, 0.13, 0.13, 0.9];
        } else if (pick < 0.64) {
          rule = [benches, caps.benches, 1.85, outer - 0.38, 0.88, 0.36, 1.7];
        } else if (pick < 0.74) {
          rule = [planters, caps.planters, 1.85, outer - 0.36, 0.64, 0.34, 1.7];
        } else if (pick < 0.81) {
          // Sebe so fora do caminho livre: calcada >= 1,9 m e
          // frente da sebe a >= 1,28 m do meio-fio.
          rule = [hedges, caps.hedges, 1.9, outer - 0.34, 1.15, 0.33, 1.9];
        } else if (pick < 0.89) {
          rule = [covers, caps.covers, 1.2, outer - 0.45, 0.38, 0.38, 0.9];
        } else if (pick < 0.96) {
          // Boca de lobo na sarjeta da pista ajustada.
          if (drains.length < caps.drains && halfSide >= 1.6) {
            const x = axisX + nx * side * (halfSide - 0.28);
            const z = axisZ + nz * side * (halfSide - 0.28);
            if (!grid.contains(x, z) &&
                !roadGrid.onRoad(x, z, 0.8, ignore) &&
                footprintClear(grid, roadGrid, x, z, ux, uz, 0.38, 0.24, ignore)) {
              drains.push({
                x, y: heightAt(x, z) + ROAD_Y + 0.05, z,
                yaw: Math.atan2(-nx * side, -nz * side),
                seed: road.id * 131 + seq,
              });
            }
          }
          continue;
        } else {
          rule = [debris, caps.debris, 1.15, halfSide + 0.35, 0.30, 0.22, 0.9];
        }
        const [list, cap, minWalk, offset, halfAlong, halfAcross, corner] = rule;
        if (list.length >= cap || walkSide < minWalk) continue;
        const x = axisX + nx * side * offset;
        const z = axisZ + nz * side * offset;
        if (grid.contains(x, z)) continue;
        if (roadGrid.onRoad(x, z, corner, ignore)) continue;
        if (!footprintClear(
          grid, roadGrid, x, z, ux, uz, halfAlong, halfAcross, ignore,
        )) continue;
        // Nada dentro do abrigo ja provado neste lote.
        if (shelters.some((s) => Math.hypot(s.x - x, s.z - z) < 3.0)) continue;
        list.push({
          x, y: heightAt(x, z) + ROAD_Y + WALK_LIFT - 0.03, z,
          yaw: Math.atan2(-nx * side, -nz * side),
          seed: road.id * 131 + seq,
          scl: list === covers ? [0.85, 1, 1.35]
            : list === benches || list === planters ||
              list === hedges || list === bins ? [1, 1, 1] : undefined,
        });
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
    spots: Spot[], tints?: number[], castShadow = true,
  ): void => {
    if (!spots.length) return;
    const mesh = new THREE.InstancedMesh(geo, mat, spots.length);
    mesh.name = name;
    spots.forEach((spot, i) => {
      euler.set(0, spot.yaw, 0);
      quaternion.setFromEuler(euler);
      pos.set(spot.x, spot.y, spot.z);
      // Peca com pegada provada nao escala: scl e exato.
      const s = spot.scl ? 1 : 0.92 + seeded(spot.seed, 206) * 0.16;
      const base = spot.scl ?? [1, 1, 1];
      scl.set(s * base[0], s * base[1], s * base[2]);
      matrix.compose(pos, quaternion, scl);
      mesh.setMatrixAt(i, matrix);
      if (tints) {
        color.setHex(tints[Math.floor(seeded(spot.seed, 207) * tints.length)]);
        mesh.setColorAt(i, color);
      }
    });
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  // Variacao de desgaste por instancia (multiplica a cor por
  // vertice da peca): branco gasto, nao paleta nova.
  const wearTints = [0xffffff, 0xf2e9da, 0xdfe4dc, 0xe8ddcb, 0xd8d8d2];
  const paintedMat = (
    roughness: number, metalness = 0, envMapIntensity = 0.35,
  ): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({
    roughness, metalness, envMapIntensity, vertexColors: true,
  });

  // Placa generica sem texto/marca: poste + chapa + reforco.
  const signPole = new THREE.CylinderGeometry(0.035, 0.045, 2.5, 6);
  signPole.translate(0, 1.25, 0);
  const signPlate = new THREE.BoxGeometry(0.62, 0.46, 0.03);
  signPlate.translate(0, 2.28, 0.03);
  const signBrace = new THREE.BoxGeometry(0.5, 0.05, 0.04);
  signBrace.translate(0, 2.28, -0.02);
  addInstanced("signs", mergePainted([
    [signPole, 0x596066], [signPlate, 0x2a5a9e], [signBrace, 0x4a5158],
  ]), paintedMat(0.45, 0.5, 0.6), signs, wearTints);
  // Lixeira com aro, boca escura e base.
  const binBody = new THREE.CylinderGeometry(0.24, 0.20, 0.66, 10);
  binBody.translate(0, 0.36, 0);
  const binRim = new THREE.CylinderGeometry(0.26, 0.26, 0.07, 10);
  binRim.translate(0, 0.70, 0);
  const binMouth = new THREE.CylinderGeometry(0.20, 0.20, 0.03, 10);
  binMouth.translate(0, 0.735, 0);
  const binBase = new THREE.CylinderGeometry(0.22, 0.24, 0.08, 10);
  binBase.translate(0, 0.04, 0);
  addInstanced("bins", mergePainted([
    [binBody, 0x2e5d4f], [binRim, 0x243f36],
    [binMouth, 0x14181a], [binBase, 0x3d4a52],
  ]), paintedMat(0.58, 0.35, 0.45), bins, wearTints);
  // Balizador de concreto com faixa refletiva gasta.
  const bollardBody = new THREE.CylinderGeometry(0.09, 0.11, 0.72, 8);
  bollardBody.translate(0, 0.36, 0);
  const bollardBand = new THREE.CylinderGeometry(0.098, 0.102, 0.11, 8);
  bollardBand.translate(0, 0.58, 0);
  const bollardCap = new THREE.CylinderGeometry(0.07, 0.09, 0.08, 8);
  bollardCap.translate(0, 0.76, 0);
  addInstanced("bollards", mergePainted([
    [bollardBody, 0xb8b2a4], [bollardBand, 0xd8b84a], [bollardCap, 0x8a8578],
  ]), paintedMat(0.7, 0.1, 0.35), bollards, wearTints);
  // Tampa de bueiro com aro (na pista, rente ao asfalto).
  const manholeRim = new THREE.CylinderGeometry(0.44, 0.44, 0.03, 16);
  manholeRim.translate(0, 0.015, 0);
  const manholeLid = new THREE.CylinderGeometry(0.37, 0.37, 0.04, 16);
  manholeLid.translate(0, 0.02, 0);
  addInstanced("manholes", mergePainted([
    [manholeRim, 0x22262a], [manholeLid, 0x363b40],
  ]), paintedMat(0.5, 0.7, 0.7), manholes, wearTints, false);
  // Boca de lobo e caixa de passagem compartilham a grelha
  // fundida (quadro + barras); a caixa e a mesma peca achatada
  // na calcada, escala propria por instancia. 1 draw p/ as duas.
  const grateParts: [THREE.BufferGeometry, number][] = [];
  const grateFrame = new THREE.BoxGeometry(0.74, 0.04, 0.44);
  grateFrame.translate(0, 0.02, 0);
  grateParts.push([grateFrame, 0x2c3034]);
  for (let k = 0; k < 4; k++) {
    const bar = new THREE.BoxGeometry(0.09, 0.05, 0.36);
    bar.translate(-0.27 + k * 0.18, 0.025, 0);
    grateParts.push([bar, 0x454b51]);
  }
  addInstanced("drains-covers", mergePainted(grateParts),
    paintedMat(0.55, 0.65, 0.6), [...drains, ...covers], wearTints, false);
  // Banco de ripas de madeira gasta + pes de concreto.
  const benchParts: [THREE.BufferGeometry, number][] = [];
  for (let k = 0; k < 3; k++) {
    const slat = new THREE.BoxGeometry(1.7, 0.045, 0.13);
    slat.translate(0, 0.45, -0.16 + k * 0.16);
    benchParts.push([slat, k % 2 ? 0x7a5a44 : 0x86644c]);
    const backSlat = new THREE.BoxGeometry(1.7, 0.12, 0.04);
    backSlat.rotateX(-0.16);
    backSlat.translate(0, 0.66 + k * 0.17, -0.27 - k * 0.027);
    benchParts.push([backSlat, k % 2 ? 0x86644c : 0x74553f]);
  }
  for (const lx of [-0.72, 0.72]) {
    const leg = new THREE.BoxGeometry(0.09, 0.45, 0.44);
    leg.translate(lx, 0.22, 0);
    benchParts.push([leg, 0x9a938a]);
  }
  addInstanced("benches", mergePainted(benchParts),
    paintedMat(0.82, 0, 0.25), benches, wearTints);
  // Floreira de concreto gasto + terra + arbusto (1 draw).
  const planterBox = new THREE.BoxGeometry(1.15, 0.46, 0.58);
  planterBox.translate(0, 0.23, 0);
  const planterRim = new THREE.BoxGeometry(1.23, 0.07, 0.66);
  planterRim.translate(0, 0.49, 0);
  const planterSoil = new THREE.BoxGeometry(1.05, 0.05, 0.48);
  planterSoil.translate(0, 0.52, 0);
  const shrubA = new THREE.IcosahedronGeometry(0.42, 0);
  shrubA.scale(1.2, 0.66, 0.8);
  shrubA.translate(-0.28, 0.72, 0);
  const shrubB = new THREE.IcosahedronGeometry(0.36, 0);
  shrubB.scale(1.15, 0.6, 0.75);
  shrubB.translate(0.32, 0.68, 0.05);
  addInstanced("planters", mergePainted([
    [planterBox, 0x9a938a], [planterRim, 0x8a8378],
    [planterSoil, 0x4e4034], [shrubA, 0x3a6b3a], [shrubB, 0x4a7a3a],
  ]), paintedMat(0.92, 0, 0.2), planters, wearTints);
  // Sebe baixa aparada sobre canteiro de terra (1 draw).
  const hedgeSoil = new THREE.BoxGeometry(2.3, 0.10, 0.56);
  hedgeSoil.translate(0, 0.05, 0);
  const hedgeParts: [THREE.BufferGeometry, number][] = [
    [hedgeSoil, 0x55463a],
  ];
  for (let k = 0; k < 3; k++) {
    const blob = new THREE.IcosahedronGeometry(0.52, 0);
    blob.scale(1.35, 0.72, 0.62);
    blob.translate(-0.72 + k * 0.72, 0.44, 0);
    hedgeParts.push([blob, [0x35663c, 0x3f7040, 0x2e5d33][k]]);
  }
  addInstanced("hedges", mergePainted(hedgeParts),
    paintedMat(0.95, 0, 0.2), hedges, wearTints);
  // Abrigo generico: estrutura + cobertura + banco interno +
  // painel em branco (sem texto/marca) num draw opaco; vidro
  // fosco de fundo/lateral noutro. ~190 tris por abrigo.
  if (shelters.length) {
    const shelterParts: [THREE.BufferGeometry, number][] = [];
    const slab = new THREE.BoxGeometry(4.5, 0.09, 1.3);
    slab.translate(0, 0.045, 0);
    shelterParts.push([slab, 0xa39a8c]);
    for (const px of [-2.05, 2.05]) {
      for (const pz of [-0.5, 0.5]) {
        const post = new THREE.CylinderGeometry(0.045, 0.055, 2.45, 6);
        post.translate(px, 1.22, pz);
        shelterParts.push([post, 0x3d5a52]);
      }
    }
    const roof = new THREE.BoxGeometry(4.6, 0.07, 1.45);
    roof.rotateX(0.07);
    roof.translate(0, 2.52, 0.02);
    shelterParts.push([roof, 0x5d6b66]);
    const fascia = new THREE.BoxGeometry(4.6, 0.18, 0.05);
    fascia.translate(0, 2.42, 0.72);
    shelterParts.push([fascia, 0x2e5d4f]);
    for (let k = 0; k < 3; k++) {
      const slat = new THREE.BoxGeometry(3.4, 0.045, 0.13);
      slat.translate(-0.3, 0.48, -0.42 + k * 0.16);
      shelterParts.push([slat, k % 2 ? 0x7a5a44 : 0x86644c]);
    }
    for (const lx of [-1.8, 0.2]) {
      const leg = new THREE.BoxGeometry(0.08, 0.46, 0.4);
      leg.translate(lx, 0.23, -0.26);
      shelterParts.push([leg, 0x596066]);
    }
    const panel = new THREE.BoxGeometry(0.72, 1.5, 0.05);
    panel.translate(1.72, 1.35, -0.52);
    shelterParts.push([panel, 0xe3ded0]);
    const backRail = new THREE.BoxGeometry(4.2, 0.06, 0.05);
    backRail.translate(0, 0.95, -0.52);
    shelterParts.push([backRail, 0x3d5a52]);
    // Calha traseira + condutor (Refino 13): cobertura sem
    // drenagem lia como laje flutuando sobre o banco.
    const gutter = new THREE.BoxGeometry(4.6, 0.09, 0.12);
    gutter.translate(0, 2.44, -0.68);
    shelterParts.push([gutter, 0x46524c]);
    const downpipe = new THREE.CylinderGeometry(0.035, 0.035, 2.4, 5);
    downpipe.translate(-2.18, 1.2, -0.62);
    shelterParts.push([downpipe, 0x59665e]);
    addInstanced("bus-shelters", mergePainted(shelterParts),
      paintedMat(0.6, 0.35, 0.45), shelters, wearTints);
    const glassBack = new THREE.BoxGeometry(3.3, 1.35, 0.02);
    glassBack.translate(-0.42, 1.62, -0.52);
    const glassSide = new THREE.BoxGeometry(0.02, 1.35, 0.95);
    glassSide.translate(-2.05, 1.62, 0);
    addInstanced("bus-shelter-glass",
      mergeGeometries([glassBack.toNonIndexed(), glassSide.toNonIndexed()], false)!,
      new THREE.MeshStandardMaterial({
        color: 0xbcd4d8, roughness: 0.18, metalness: 0.1,
        transparent: true, opacity: 0.30, depthWrite: false,
        envMapIntensity: 0.9, side: THREE.DoubleSide,
      }), shelters, undefined, false);
  }
  // Baia de ônibus provada (Refino 13): recuo pavimentado escuro
  // com bordas brancas gastas e taper de entrada/saída, sem texto
  // nem marca. Local: +Z para a pista; meio-fio a ~1,6 m do centro
  // do abrigo (escala Z ajusta pela calçada real do ponto).
  if (busBays.length) {
    const bayParts: [THREE.BufferGeometry, number][] = [];
    const baySlab = new THREE.BoxGeometry(11, 0.025, 2.7);
    baySlab.translate(0, 0.012, 2.95);
    bayParts.push([baySlab, 0x2c2f34]);
    for (const taperX of [-6.6, 6.6]) {
      const taper = new THREE.BoxGeometry(2.6, 0.025, 1.5);
      taper.rotateY(taperX < 0 ? 0.62 : -0.62);
      taper.translate(taperX, 0.012, 3.55);
      bayParts.push([taper, 0x2c2f34]);
    }
    const bayEdge = new THREE.BoxGeometry(11, 0.035, 0.14);
    bayEdge.translate(0, 0.02, 4.24);
    bayParts.push([bayEdge, 0xd8d2c2]);
    for (const taperX of [-6.35, 6.35]) {
      const edge = new THREE.BoxGeometry(2.9, 0.035, 0.13);
      edge.rotateY(taperX < 0 ? 0.62 : -0.62);
      edge.translate(taperX, 0.02, 3.62);
      bayParts.push([edge, 0xd8d2c2]);
    }
    addInstanced("bus-bays", mergePainted(bayParts),
      new THREE.MeshStandardMaterial({
        roughness: 0.9, vertexColors: true,
        polygonOffset: true, polygonOffsetFactor: -2,
      }), busBays, wearTints, false);
  }
  const debrisGeo = new THREE.IcosahedronGeometry(0.22, 0);
  debrisGeo.scale(1.35, 0.42, 1);
  debrisGeo.translate(0, 0.07, 0);
  addInstanced("debris", painted(debrisGeo, 0x8a7f6e),
    paintedMat(0.98, 0, 0.15), debris, wearTints);
  // Sombra de contato barata sob as pecas do passeio: ancora a
  // peca mesmo no degrau economico de sombra dinamica (1 draw).
  const shadowSpots: { spot: Spot; rx: number; rz: number }[] = [
    ...shelters.map((spot) => ({ spot, rx: 2.45, rz: 0.9 })),
    ...benches.map((spot) => ({ spot, rx: 1.0, rz: 0.42 })),
    ...planters.map((spot) => ({ spot, rx: 0.72, rz: 0.45 })),
    ...hedges.map((spot) => ({ spot, rx: 1.3, rz: 0.45 })),
    ...bins.map((spot) => ({ spot, rx: 0.38, rz: 0.38 })),
    ...signs.map((spot) => ({ spot, rx: 0.3, rz: 0.3 })),
  ];
  if (shadowSpots.length) {
    const shadowGeo = new THREE.CircleGeometry(1, 14);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadows = new THREE.InstancedMesh(
      shadowGeo,
      new THREE.MeshBasicMaterial({
        color: 0x1a1c16, transparent: true, opacity: 0.20,
        depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1,
      }),
      shadowSpots.length,
    );
    shadows.name = "furniture-contact-shadows";
    shadowSpots.forEach(({ spot, rx, rz }, i) => {
      euler.set(0, spot.yaw, 0);
      quaternion.setFromEuler(euler);
      pos.set(spot.x, spot.y + 0.035, spot.z);
      scl.set(rx, 1, rz);
      matrix.compose(pos, quaternion, scl);
      shadows.setMatrixAt(i, matrix);
    });
    shadows.renderOrder = 1;
    shadows.castShadow = false;
    shadows.receiveShadow = false;
    group.add(shadows);
  }
  // Refino 14: cada peça desenhada do passeio é sólida com a
  // pegada/altura reais dela. Tampa/boca de lobo/debris rente
  // ao chão são transponíveis (sem colisor); abrigo colide nos
  // 4 postes + vidro de fundo/lateral + banco interno, com a
  // frente aberta (dá para entrar e esperar dentro).
  {
    const colliders: StaticCollider[] = [];
    const obb = (
      list: Spot[], kind: StaticCollider["kind"],
      halfU: number, halfV: number, height: number, soft = false,
    ): void => {
      for (const spot of list) {
        colliders.push({
          id: `${kind}:${spot.x.toFixed(1)},${spot.z.toFixed(1)}`,
          shape: "obb", kind, x: spot.x, z: spot.z, radius: 0,
          // Spot.yaw aponta p/ a pista (+Z local); OBB u = frente.
          halfU, halfV, yaw: spot.yaw,
          minY: spot.y - 0.15, maxY: spot.y + height, soft,
        });
      }
    };
    const circle = (
      list: Spot[], kind: StaticCollider["kind"],
      radius: number, height: number,
    ): void => {
      for (const spot of list) {
        colliders.push({
          id: `${kind}:${spot.x.toFixed(1)},${spot.z.toFixed(1)}`,
          shape: "circle", kind, x: spot.x, z: spot.z, radius,
          minY: spot.y - 0.15, maxY: spot.y + height,
          restitution: 0.05,
        });
      }
    };
    circle(signs, "placa", 0.07, 2.5);
    circle(bins, "lixeira", 0.27, 0.74);
    circle(bollards, "balizador", 0.12, 0.8);
    // Banco/floreira/sebe: pegada ao longo da via = eixo v do
    // OBB (yaw aponta p/ pista, comprimento é transversal).
    obb(benches, "banco", 0.34, 0.88, 1.0);
    obb(planters, "floreira", 0.36, 0.64, 0.95);
    obb(hedges, "sebe", 0.34, 1.18, 0.85, true);
    for (const spot of shelters) {
      const fx = Math.sin(spot.yaw), fz = Math.cos(spot.yaw);
      const rx = fz, rz = -fx;
      const at = (lu: number, lv: number): [number, number] => [
        spot.x + fx * lu + rx * lv, spot.z + fz * lu + rz * lv,
      ];
      for (const [lu, lv] of [[-0.5, -2.05], [-0.5, 2.05],
                              [0.5, -2.05], [0.5, 2.05]] as const) {
        const [px, pz] = at(lu, lv);
        colliders.push({
          id: `abrigo-poste:${px.toFixed(1)},${pz.toFixed(1)}`,
          shape: "circle", kind: "abrigo", x: px, z: pz, radius: 0.07,
          minY: spot.y - 0.1, maxY: spot.y + 2.45, restitution: 0.05,
        });
      }
      const [bx1, bz1] = at(-0.52, -2.05);
      const [bx2, bz2] = at(-0.52, 2.05);
      colliders.push({
        id: `abrigo-fundo:${spot.x.toFixed(1)},${spot.z.toFixed(1)}`,
        shape: "segment", kind: "abrigo", x: bx1, z: bz1,
        bx: bx2, bz: bz2, radius: 0.04,
        minY: spot.y + 0.55, maxY: spot.y + 2.3,
      });
      const [sx1, sz1] = at(-0.5, -2.05);
      const [sx2, sz2] = at(0.5, -2.05);
      colliders.push({
        id: `abrigo-lateral:${spot.x.toFixed(1)},${spot.z.toFixed(1)}`,
        shape: "segment", kind: "abrigo", x: sx1, z: sz1,
        bx: sx2, bz: sz2, radius: 0.04,
        minY: spot.y + 0.55, maxY: spot.y + 2.3,
      });
      const [benchX, benchZ] = at(-0.26, -0.3);
      colliders.push({
        id: `abrigo-banco:${spot.x.toFixed(1)},${spot.z.toFixed(1)}`,
        shape: "obb", kind: "banco", x: benchX, z: benchZ, radius: 0,
        halfU: 0.28, halfV: 1.7, yaw: spot.yaw,
        minY: spot.y - 0.1, maxY: spot.y + 0.55,
      });
    }
    group.userData.physicsColliders = colliders;
  }
  group.userData.counts = {
    signs: signs.length, bins: bins.length, bollards: bollards.length,
    manholes: manholes.length, drains: drains.length, debris: debris.length,
    benches: benches.length, planters: planters.length,
    shelters: shelters.length, hedges: hedges.length, covers: covers.length,
    busBays: busBays.length,
    contactShadows: shadowSpots.length,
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
