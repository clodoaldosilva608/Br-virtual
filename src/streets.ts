import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Building, Road, Vec2 } from "./buildings";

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

interface SurfaceTexture { map: THREE.CanvasTexture; bump: THREE.CanvasTexture }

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
  return { map, bump };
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
  });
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
  });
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
  });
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
  indices: number[];
  vertex: number;
}

function newRibbon(): RibbonBuilder {
  return { positions: [], uvs: [], indices: [], vertex: 0 };
}

/** Um quad de fita: 4 cantos (x,y,z) e UVs já calculados por distância. */
function quad(
  b: RibbonBuilder,
  corners: [number, number, number][],
  uvs: [number, number][],
): void {
  for (const c of corners) b.positions.push(c[0], c[1], c[2]);
  for (const uv of uvs) b.uvs.push(uv[0], uv[1]);
  const v = b.vertex;
  b.indices.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
  b.vertex += 4;
}

function ribbonMesh(
  b: RibbonBuilder, material: THREE.Material,
): THREE.Mesh | null {
  if (b.vertex === 0) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(b.positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(b.uvs, 2));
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
    // ou pista) e o terreno ao lado, 0,7 m para fora e 0,25 m abaixo
    // da cota do terreno — sem fresta flutuante nem parede de terra
    // cortando a rua. So onde a diferenca passa de 0,12 m.
    const apronSide = (
      a: RoadVertex, b: RoadVertex, side: number,
      distA: number, distB: number, yOff: number, crossfall: number,
    ): void => {
      const edgeA = corner(a, side, distA, yOff, crossfall);
      const edgeB = corner(b, side, distB, yOff, crossfall);
      const outA: [number, number, number] = [
        a.x + a.nx * side * (distA + 0.7), 0, a.z + a.nz * side * (distA + 0.7),
      ];
      const outB: [number, number, number] = [
        b.x + b.nx * side * (distB + 0.7), 0, b.z + b.nz * side * (distB + 0.7),
      ];
      outA[1] = heightAt(outA[0], outA[2]) - 0.25;
      outB[1] = heightAt(outB[0], outB[2]) - 0.25;
      if (Math.abs(edgeA[1] - (outA[1] + 0.25)) < 0.12 &&
          Math.abs(edgeB[1] - (outB[1] + 0.25)) < 0.12) return;
      quad(apron, [edgeA, outA, edgeB, outB],
        [[0, a.travelled / 2.6], [0.3, a.travelled / 2.6],
         [0, b.travelled / 2.6], [0.3, b.travelled / 2.6]]);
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
      const tile = 2.7;
      // Refino 3 — material fiel por tipo de via/area:
      // pedestre no Sitio Historico e pedra (3,78 km de beco/
      // calcadao liam como trilha de terra areia); escada e
      // concreto; trilha (track) e terra; ciclofaixa e asfalto
      // com tintura no material; resto como antes.
      const target = road.kind === "track" ? path
        : road.kind === "steps" ? walk
        : pedestrian
          ? (historic ? cobble : road.kind === "cycleway" ? asphalt : path)
          : historic && !MAJOR.has(road.kind) ? cobble : asphalt;
      const widthA = a.halfPlus + a.halfMinus;
      const widthB = b.halfPlus + b.halfMinus;
      quad(target, [
        corner(a, 1, a.halfPlus, roadY),
        corner(a, -1, a.halfMinus, roadY),
        corner(b, 1, b.halfPlus, roadY),
        corner(b, -1, b.halfMinus, roadY),
      ], [
        [widthA / tile, a.travelled / tile],
        [0, a.travelled / tile],
        [widthB / tile, b.travelled / tile],
        [0, b.travelled / tile],
      ]);

      for (const side of [1, -1] as const) {
        const walkA = side > 0 ? a.walkPlus : a.walkMinus;
        const walkB = side > 0 ? b.walkPlus : b.walkMinus;
        if (walkA <= 0 && walkB <= 0) continue;
        const innerA = side > 0 ? a.halfPlus : a.halfMinus;
        const innerB = side > 0 ? b.halfPlus : b.halfMinus;
        const walkOff = walkY + ROAD_CROSSFALL * ((innerA + innerB) / 2);
        quad(walk, [
          corner(a, side, innerA, walkOff, WALK_CROSSFALL),
          corner(a, side, innerA + walkA, walkOff, WALK_CROSSFALL),
          corner(b, side, innerB, walkOff, WALK_CROSSFALL),
          corner(b, side, innerB + walkB, walkOff, WALK_CROSSFALL),
        ], [
          [0, a.travelled / 2.6],
          [walkA / 2.6, a.travelled / 2.6],
          [0, b.travelled / 2.6],
          [walkB / 2.6, b.travelled / 2.6],
        ]);
        quad(curb, [
          corner(a, side, innerA, roadY),
          corner(a, side, innerA, walkOff, WALK_CROSSFALL),
          corner(b, side, innerB, roadY),
          corner(b, side, innerB, walkOff, WALK_CROSSFALL),
        ], [[0, a.travelled / 1.5], [1, a.travelled / 1.5],
            [0, b.travelled / 1.5], [1, b.travelled / 1.5]]);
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
        ], [[0, 0], [1, 0], [0, 1], [1, 1]]);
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
          ], [[0, 0], [1, 0], [0, 1], [1, 1]]);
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
      map: cobbleTex.map, bumpMap: cobbleTex.bump, bumpScale: 1.1,
      roughnessMap: cobbleTex.bump, roughness: 0.82,
      envMapIntensity: 0.35, side: THREE.DoubleSide,
    })],
    [asphalt, new THREE.MeshStandardMaterial({
      map: asphaltTex.map, bumpMap: asphaltTex.bump, bumpScale: 0.35,
      roughnessMap: asphaltTex.bump, roughness: 0.94,
      envMapIntensity: 0.22, side: THREE.DoubleSide,
    })],
    [path, new THREE.MeshStandardMaterial({
      map: pathTex.map, bumpMap: pathTex.bump, bumpScale: 0.4,
      roughness: 1, side: THREE.DoubleSide,
    })],
    [walk, new THREE.MeshStandardMaterial({
      map: walkTex.map, bumpMap: walkTex.bump, bumpScale: 0.5,
      roughnessMap: walkTex.bump, roughness: 0.93,
      envMapIntensity: 0.25, side: THREE.DoubleSide,
    })],
    [curb, new THREE.MeshStandardMaterial({
      map: curbTex.map, bumpMap: curbTex.bump, bumpScale: 0.3,
      roughness: 0.95, side: THREE.DoubleSide,
    })],
    // Saia/talude e terra com mato, nao placa de calcada (antes
    // usava a textura da calcada e a borda da rua lia como
    // calcada larga de areia).
    [apron, new THREE.MeshStandardMaterial({
      map: pathTex.map, bumpMap: pathTex.bump, bumpScale: 0.5,
      color: 0x9aa07e, roughness: 1, side: THREE.DoubleSide,
    })],
    [markings, new THREE.MeshStandardMaterial({
      color: 0xe9e4d4, roughness: 0.9, side: THREE.DoubleSide,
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
 * Faixas de pedestres nos cruzamentos das vias maiores fora do núcleo:
 * nós onde 3+ trechos se encontram, zebra em cada braço de via maior.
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
    if (node.arms.length < 3 || inHistoric(node.x, node.z)) continue;
    for (const arm of node.arms) {
      if (!MAJOR.has(arm.road.kind) || arm.road.width < 8 || placed >= 260) continue;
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

interface TreeSpot { x: number; y: number; z: number; palm: boolean }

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
      "nature_reserve", "tree_row",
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
    let wanted = Math.min(90, Math.max(3, Math.round(polygonArea / 850)));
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
      // Palmeira na orla: praia ou terreno baixo perto do mar (leste).
      const palm = beach || (groundY < 3 && x > 180);
      // Base a +0,18 m do terreno: fica plantada na área (+0,28 m)
      // sem flutuar nem afundar o tronco inteiro.
      found.push({ x, y: groundY + 0.18, z, palm });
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
  {
    let streetTrees = 0;
    for (const road of roads) {
      if (streetTrees >= 1000) break;
      if (PEDESTRIAN.has(road.kind) || road.kind === "service") continue;
      const walk = walkDesiredFor(road.kind);
      if (walk <= 0) continue;
      const half = road.width / 2;
      let travelled = seeded(road.id, 71) * 30;
      let side = seeded(road.id, 72) > 0.5 ? 1 : -1;
      for (let i = 0; i < road.points.length - 1 && streetTrees < 1000; i++) {
        const a = road.points[i];
        const b = road.points[i + 1];
        const dx = b[0] - a[0], dz = b[2] - a[2];
        const length = Math.hypot(dx, dz);
        if (length < 0.05) continue;
        const ux = dx / length, uz = dz / length;
        const nx = -uz, nz = ux;
        let d = 30 - (travelled % 30);
        for (; d <= length && streetTrees < 1000; d += 30) {
          side = -side;
          const axisX = a[0] + ux * d;
          const axisZ = a[2] + uz * d;
          if (inHistoric(axisX, axisZ)) continue;
          const offset = half + walk - 0.5;
          const x = axisX + nx * side * offset;
          const z = axisZ + nz * side * offset;
          if (grid.contains(x, z)) continue;
          if (roadGrid.onRoad(x, z, -0.15, road.id)) continue;
          const groundY = heightAt(x, z);
          spots.push({
            x, y: groundY + 0.42, z,
            palm: groundY < 3 && x > 180,
          });
          streetTrees++;
        }
        travelled += length;
      }
    }
  }
  const broadleaf = spots.filter((s) => !s.palm);
  const palms = spots.filter((s) => s.palm);

  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const position = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const color = new THREE.Color();

  // --- Árvores de copa larga: tronco + 3 esferas de copa ---
  if (broadleaf.length) {
    const trunkGeo = new THREE.CylinderGeometry(0.16, 0.3, 3.4, 6);
    trunkGeo.translate(0, 1.7, 0);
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
    const canopies = new THREE.InstancedMesh(
      canopyGeo,
      new THREE.MeshStandardMaterial({
        roughness: 0.96, vertexColors: true,
        map: leafTex.map, bumpMap: leafTex.bump, bumpScale: 0.9,
      }),
      broadleaf.length,
    );
    const greens = [0x2e5d33, 0x3a6b3a, 0x4a7a3a, 0x35663c, 0x2a5530, 0x527f42];
    broadleaf.forEach((spot, i) => {
      const s = 0.8 + seeded(i, 11) * 0.85;
      euler.set(0, seeded(i, 12) * Math.PI * 2, 0);
      quaternion.setFromEuler(euler);
      position.set(spot.x, spot.y, spot.z); // spot.y já é terreno+0,18
      scale.set(s, s * (0.9 + seeded(i, 13) * 0.35), s);
      matrix.compose(position, quaternion, scale);
      trunks.setMatrixAt(i, matrix);
      canopies.setMatrixAt(i, matrix);
      color.setHex(greens[Math.floor(seeded(i, 14) * greens.length)]);
      color.offsetHSL(0, 0, (seeded(i, 15) - 0.5) * 0.05);
      canopies.setColorAt(i, color);
    });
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
          roughness: 0.95, map: leafTex.map, bumpMap: leafTex.bump, bumpScale: 0.7,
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

  // --- Palmeiras da orla: tronco alto inclinado + leque de folhas ---
  if (palms.length) {
    const trunkGeo = new THREE.CylinderGeometry(0.14, 0.24, 7.5, 6);
    trunkGeo.translate(0, 3.75, 0);
    const trunks = new THREE.InstancedMesh(
      trunkGeo,
      new THREE.MeshStandardMaterial({ color: 0x9a938a, roughness: 1 }),
      palms.length,
    );
    const frondParts: THREE.BufferGeometry[] = [];
    for (let f = 0; f < 11; f++) {
      const angle = (f / 11) * Math.PI * 2 + (f % 3) * 0.17;
      const frond = new THREE.ConeGeometry(0.4, 3.9, 4);
      frond.scale(1, 1, 0.28);
      frond.translate(0, 1.8, 0);
      frond.rotateX(1.95); // folha caindo para fora
      frond.rotateY(angle);
      frond.translate(0, 7.6, 0);
      frondParts.push(frond);
    }
    const crown = new THREE.IcosahedronGeometry(0.55, 0);
    crown.translate(0, 7.5, 0);
    frondParts.push(crown);
    const frondGeo = mergeGeometries(
      frondParts.map((g) => (g.index ? g.toNonIndexed() : g)), false,
    )!;
    {
      const pos = frondGeo.attributes.position;
      const colors = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        const t = THREE.MathUtils.clamp((pos.getY(i) - 5.6) / 2.6, 0, 1);
        const jitter = 0.9 + seeded(i, 61) * 0.2;
        colors.set([
          (0.5 + 0.6 * t) * jitter,
          (0.62 + 0.48 * t) * jitter,
          (0.45 + 0.45 * t) * jitter,
        ], i * 3);
      }
      frondGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    }
    // Clone: repeat diferente do da copa larga (textura em cache).
    const palmLeafBase = leafTexture();
    const palmLeaf = {
      map: palmLeafBase.map.clone(),
      bump: palmLeafBase.bump.clone(),
    };
    palmLeaf.map.repeat.set(2, 5);
    palmLeaf.bump.repeat.set(2, 5);
    palmLeaf.map.needsUpdate = true;
    palmLeaf.bump.needsUpdate = true;
    const fronds = new THREE.InstancedMesh(
      frondGeo,
      new THREE.MeshStandardMaterial({
        roughness: 0.95, vertexColors: true, side: THREE.DoubleSide,
        map: palmLeaf.map, bumpMap: palmLeaf.bump, bumpScale: 0.6,
      }),
      palms.length,
    );
    palms.forEach((spot, i) => {
      const s = 0.85 + seeded(i, 21) * 0.6;
      euler.set(
        (seeded(i, 22) - 0.5) * 0.16,
        seeded(i, 23) * Math.PI * 2,
        (seeded(i, 24) - 0.5) * 0.16,
      );
      quaternion.setFromEuler(euler);
      position.set(spot.x, spot.y, spot.z); // spot.y já é terreno+0,18
      scale.set(s, s, s);
      matrix.compose(position, quaternion, scale);
      trunks.setMatrixAt(i, matrix);
      fronds.setMatrixAt(i, matrix);
      color.setHex(0x3f7040).offsetHSL(0, 0, (seeded(i, 25) - 0.5) * 0.06);
      fronds.setColorAt(i, color);
    });
    trunks.castShadow = true;
    fronds.castShadow = true;
    group.add(trunks, fronds);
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
  const heads = new THREE.InstancedMesh(
    headGeo,
    new THREE.MeshStandardMaterial({
      color: 0xf7ecd2, roughness: 0.35,
      emissive: 0xffdf9e, emissiveIntensity: 0.18,
    }),
    spots.length,
  );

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
  });
  poles.castShadow = true;
  group.add(poles, heads);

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
      varying vec3 vWorldDirection;
      void main() {
        float h = clamp(vWorldDirection.y, -0.08, 1.0);
        vec3 sky = mix(horizonColor, midColor, smoothstep(-0.02, 0.30, h));
        sky = mix(sky, topColor, smoothstep(0.20, 0.80, h));
        // Haze quente colado no horizonte (litoral, sol da manhã).
        sky = mix(vec3(0.94, 0.90, 0.82), sky, smoothstep(0.0, 0.14, h));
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
          * smoothstep(0.03, 0.20, h) * (1.0 - smoothstep(0.55, 0.95, h) * 0.55);
        // Base da nuvem sombreada azul-cinza, topo branco quente:
        // volume de cúmulo em vez de mancha chapada.
        float cloudShade = clamp(cloud * 1.25 - 0.35, 0.0, 1.0);
        vec3 cloudColor = mix(vec3(0.66, 0.72, 0.80), vec3(1.02, 1.0, 0.97),
          cloudShade);
        cloudColor += sunColor * pow(sunAmount, 6.0) * 0.18;
        sky = mix(sky, cloudColor, cover * 0.88);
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
