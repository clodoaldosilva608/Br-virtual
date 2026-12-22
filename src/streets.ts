import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Road, Vec2 } from "./buildings";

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

function canvasTexture(
  size: number,
  draw: (ctx: CanvasRenderingContext2D, size: number) => void,
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  draw(ctx, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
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

/** Paralelepípedo de pedra das ladeiras do Sítio Histórico. */
function cobblestoneTexture(): THREE.CanvasTexture {
  return canvasTexture(256, (ctx, size) => {
    ctx.fillStyle = "#4c463e"; // rejunte escuro entre as pedras
    ctx.fillRect(0, 0, size, size);
    const cols = 6;
    const rows = 8;
    const w = size / cols;
    const h = size / rows;
    const tones = ["#7a7163", "#6e6558", "#857b6b", "#655c50", "#7d7264", "#71685c"];
    for (let row = 0; row < rows; row++) {
      const offset = row % 2 === 0 ? 0 : w / 2;
      for (let col = -1; col < cols + 1; col++) {
        const x = col * w + offset;
        const y = row * h;
        const tone = tones[Math.floor(seeded(row * 31 + col * 7, 5) * tones.length)];
        ctx.fillStyle = tone;
        ctx.beginPath();
        ctx.roundRect(x + 2, y + 2, w - 4, h - 4, 7);
        ctx.fill();
        // Brilho no topo da pedra: dá volume sem geometria.
        ctx.fillStyle = "rgba(255,250,235,0.16)";
        ctx.beginPath();
        ctx.roundRect(x + 5, y + 4, w - 10, h * 0.38, 6);
        ctx.fill();
      }
    }
    speckle(ctx, size, 500, ["#3f3a33", "#978c7a", "#5a5348"], 1.6, 100);
  });
}

/** Asfalto das vias fora do núcleo. */
function asphaltTexture(): THREE.CanvasTexture {
  return canvasTexture(256, (ctx, size) => {
    ctx.fillStyle = "#3b4046";
    ctx.fillRect(0, 0, size, size);
    // Manchas de remendo e desgaste.
    for (let i = 0; i < 14; i++) {
      ctx.fillStyle = i % 2 ? "rgba(20,22,26,0.20)" : "rgba(120,128,138,0.13)";
      ctx.beginPath();
      ctx.ellipse(
        seeded(i, 6) * size, seeded(i, 7) * size,
        22 + seeded(i, 8) * 55, 14 + seeded(i, 9) * 34,
        seeded(i, 10) * Math.PI, 0, Math.PI * 2,
      );
      ctx.fill();
    }
    speckle(ctx, size, 2600, ["#2c3036", "#565d66", "#6b727c", "#22262c"], 1.3, 500);
  });
}

/** Calçada de pedra/concreto com juntas. */
function sidewalkTexture(): THREE.CanvasTexture {
  return canvasTexture(256, (ctx, size) => {
    ctx.fillStyle = "#b3aa99";
    ctx.fillRect(0, 0, size, size);
    const slab = size / 2;
    for (let i = 0; i < 2; i++) {
      for (let j = 0; j < 2; j++) {
        const tone = ["#bab19f", "#aea48f", "#b8ae9a", "#a89e89"][(i * 2 + j) % 4];
        ctx.fillStyle = tone;
        ctx.fillRect(i * slab + 2, j * slab + 2, slab - 4, slab - 4);
      }
    }
    ctx.strokeStyle = "rgba(90,82,68,0.75)";
    ctx.lineWidth = 3;
    for (let i = 0; i <= 2; i++) {
      ctx.beginPath(); ctx.moveTo(i * slab, 0); ctx.lineTo(i * slab, size); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i * slab); ctx.lineTo(size, i * slab); ctx.stroke();
    }
    speckle(ctx, size, 900, ["#8f8672", "#c9c0ab", "#7c7462"], 1.5, 900);
  });
}

/** Piso claro dos caminhos de pedestres e escadarias. */
function pathTexture(): THREE.CanvasTexture {
  return canvasTexture(256, (ctx, size) => {
    ctx.fillStyle = "#c2b294";
    ctx.fillRect(0, 0, size, size);
    speckle(ctx, size, 1500, ["#a79574", "#d3c4a4", "#97865f"], 2.0, 1300);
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

const ROAD_Y = 0.32; // piso da rua sobre o terreno
const WALK_Y = 0.46; // calçada ~14 cm acima da rua (meio-fio)

export function buildStreets(roads: Road[], heightAt: HeightAt): THREE.Group {
  const group = new THREE.Group();
  const cobble = newRibbon();
  const asphalt = newRibbon();
  const path = newRibbon();
  const walk = newRibbon();
  const curb = newRibbon();
  const markings = newRibbon();

  for (const road of roads) {
    const pedestrian = PEDESTRIAN.has(road.kind);
    const half = road.width / 2;
    // Calçada: estreita no núcleo (como é de verdade), larga nas vias maiores.
    const walkWidth = pedestrian || road.kind === "service"
      ? 0
      : MAJOR.has(road.kind) ? 2.3 : 1.5;
    let travelled = 0;

    for (let i = 0; i < road.points.length - 1; i++) {
      const a = road.points[i];
      const b = road.points[i + 1];
      const dx = b[0] - a[0];
      const dz = b[2] - a[2];
      const length = Math.hypot(dx, dz);
      if (length < 0.05) continue;
      const ux = dx / length;
      const uz = dz / length;
      const nx = -uz; // normal horizontal (um dos lados)
      const nz = ux;
      const midX = (a[0] + b[0]) / 2;
      const midZ = (a[2] + b[2]) / 2;
      const historic = inHistoric(midX, midZ);

      const corner = (
        px: number, pz: number, side: number, dist: number, yOff: number,
      ): [number, number, number] => {
        const x = px + nx * side * dist;
        const z = pz + nz * side * dist;
        return [x, heightAt(x, z) + yOff, z];
      };

      // Piso da rua. A textura representa ~3,4 m; UV por distância real
      // para a pedra não esticar na ladeira.
      const tile = 3.4;
      const target = pedestrian ? path : historic && !MAJOR.has(road.kind) ? cobble : asphalt;
      quad(target, [
        corner(a[0], a[2], 1, half, ROAD_Y),
        corner(a[0], a[2], -1, half, ROAD_Y),
        corner(b[0], b[2], 1, half, ROAD_Y),
        corner(b[0], b[2], -1, half, ROAD_Y),
      ], [
        [road.width / tile, travelled / tile],
        [0, travelled / tile],
        [road.width / tile, (travelled + length) / tile],
        [0, (travelled + length) / tile],
      ]);

      // Calçada + meio-fio dos dois lados.
      if (walkWidth > 0) {
        for (const side of [1, -1]) {
          const inner = half;
          const outer = half + walkWidth;
          quad(walk, [
            corner(a[0], a[2], side, inner, WALK_Y),
            corner(a[0], a[2], side, outer, WALK_Y),
            corner(b[0], b[2], side, inner, WALK_Y),
            corner(b[0], b[2], side, outer, WALK_Y),
          ], [
            [0, travelled / 2.6],
            [walkWidth / 2.6, travelled / 2.6],
            [0, (travelled + length) / 2.6],
            [walkWidth / 2.6, (travelled + length) / 2.6],
          ]);
          // Meio-fio: faixa vertical entre o piso da rua e a calçada.
          quad(curb, [
            corner(a[0], a[2], side, inner, ROAD_Y),
            corner(a[0], a[2], side, inner, WALK_Y),
            corner(b[0], b[2], side, inner, ROAD_Y),
            corner(b[0], b[2], side, inner, WALK_Y),
          ], [[0, travelled / 2.6], [0.2, travelled / 2.6],
              [0, (travelled + length) / 2.6], [0.2, (travelled + length) / 2.6]]);
        }
      }

      // Faixa central tracejada só nas vias maiores fora do núcleo.
      if (MAJOR.has(road.kind) && !historic && road.width >= 8) {
        const dash = 3;
        const gap = 4.5;
        let d = Math.ceil(travelled / (dash + gap)) * (dash + gap) - travelled;
        for (; d + dash <= length; d += dash + gap) {
          const sx = a[0] + ux * d;
          const sz = a[2] + uz * d;
          const ex = a[0] + ux * (d + dash);
          const ez = a[2] + uz * (d + dash);
          quad(markings, [
            corner(sx, sz, 1, 0.14, ROAD_Y + 0.045),
            corner(sx, sz, -1, 0.14, ROAD_Y + 0.045),
            corner(ex, ez, 1, 0.14, ROAD_Y + 0.045),
            corner(ex, ez, -1, 0.14, ROAD_Y + 0.045),
          ], [[0, 0], [1, 0], [0, 1], [1, 1]]);
        }
      }
      travelled += length;
    }
  }

  buildCrosswalks(roads, heightAt, markings);

  const surfaces: [RibbonBuilder, THREE.Material][] = [
    [cobble, new THREE.MeshStandardMaterial({
      map: cobblestoneTexture(), roughness: 0.96, side: THREE.DoubleSide,
    })],
    [asphalt, new THREE.MeshStandardMaterial({
      map: asphaltTexture(), roughness: 0.98, side: THREE.DoubleSide,
    })],
    [path, new THREE.MeshStandardMaterial({
      map: pathTexture(), roughness: 1, side: THREE.DoubleSide,
    })],
    [walk, new THREE.MeshStandardMaterial({
      map: sidewalkTexture(), roughness: 0.95, side: THREE.DoubleSide,
    })],
    [curb, new THREE.MeshStandardMaterial({
      color: 0x9a917e, roughness: 0.95, side: THREE.DoubleSide,
    })],
    [markings, new THREE.MeshStandardMaterial({
      color: 0xf5f2e8, roughness: 0.85, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -1,
    })],
  ];
  for (const [builder, material] of surfaces) {
    const mesh = ribbonMesh(builder, material);
    if (mesh) group.add(mesh);
  }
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
      const dx = (neighbour[0] - x) * sign;
      const dz = (neighbour[2] - z) * sign;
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
        const p = (along: number, across: number): [number, number, number] => {
          const x = cx + arm.dirX * along + nx * across;
          const z = cz + arm.dirZ * along + nz * across;
          return [x, heightAt(x, z) + ROAD_Y + 0.045, z];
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

function treeSpots(areas: AreaLike[], heightAt: HeightAt): TreeSpot[] {
  const spots: TreeSpot[] = [];
  let seed = 42;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (const area of areas) {
    const green = ["park", "garden", "wood", "forest", "grass"].includes(area.kind);
    const beach = area.kind === "beach";
    if (!green && !beach) continue;
    const xs = area.polygon.map((p) => p[0]);
    const zs = area.polygon.map((p) => p[1]);
    const minX = Math.min(...xs), maxX = Math.max(...xs);
    const minZ = Math.min(...zs), maxZ = Math.max(...zs);
    const wanted = Math.min(90, Math.max(4, Math.floor((maxX - minX) * (maxZ - minZ) / 900)));
    let found = 0;
    for (let tries = 0; tries < wanted * 10 && spots.length < 1300; tries++) {
      const x = minX + random() * (maxX - minX);
      const z = minZ + random() * (maxZ - minZ);
      if (!pointInPolygon(x, z, area.polygon)) continue;
      const y = heightAt(x, z);
      // Palmeira na orla: praia ou terreno baixo perto do mar (leste).
      const palm = beach || (y < 3 && x > 180);
      spots.push({ x, y, z, palm });
      if (++found >= wanted) break;
    }
  }
  return spots;
}

export function buildVegetation(
  areas: AreaLike[], heightAt: HeightAt,
): THREE.Group {
  const group = new THREE.Group();
  const spots = treeSpots(areas, heightAt);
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
      new THREE.MeshStandardMaterial({ color: 0x6b4a33, roughness: 1 }),
      broadleaf.length,
    );
    const canopyParts: THREE.BufferGeometry[] = [];
    const blobs: [number, number, number, number][] = [
      [0, 4.6, 0, 2.5], [1.5, 3.9, 0.6, 1.8], [-1.4, 4.0, -0.7, 1.7],
    ];
    for (const [x, y, z, r] of blobs) {
      const blob = new THREE.IcosahedronGeometry(r, 0);
      blob.translate(x, y, z);
      canopyParts.push(blob);
    }
    const canopies = new THREE.InstancedMesh(
      mergeGeometries(canopyParts.map((g) => (g.index ? g.toNonIndexed() : g)), false)!,
      new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }),
      broadleaf.length,
    );
    const greens = [0x3e7d38, 0x4c8a3f, 0x35703a, 0x5a9a45, 0x2f6b35];
    broadleaf.forEach((spot, i) => {
      const s = 0.8 + seeded(i, 11) * 0.85;
      euler.set(0, seeded(i, 12) * Math.PI * 2, 0);
      quaternion.setFromEuler(euler);
      position.set(spot.x, spot.y - 0.1, spot.z);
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
  }

  // --- Palmeiras da orla: tronco alto inclinado + leque de folhas ---
  if (palms.length) {
    const trunkGeo = new THREE.CylinderGeometry(0.14, 0.24, 7.5, 6);
    trunkGeo.translate(0, 3.75, 0);
    const trunks = new THREE.InstancedMesh(
      trunkGeo,
      new THREE.MeshStandardMaterial({ color: 0x8a7355, roughness: 1 }),
      palms.length,
    );
    const frondParts: THREE.BufferGeometry[] = [];
    for (let f = 0; f < 8; f++) {
      const angle = (f / 8) * Math.PI * 2;
      const frond = new THREE.ConeGeometry(0.55, 3.6, 4);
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
    const fronds = new THREE.InstancedMesh(
      mergeGeometries(frondParts.map((g) => (g.index ? g.toNonIndexed() : g)), false)!,
      new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }),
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
      position.set(spot.x, spot.y - 0.1, spot.z);
      scale.set(s, s, s);
      matrix.compose(position, quaternion, scale);
      trunks.setMatrixAt(i, matrix);
      fronds.setMatrixAt(i, matrix);
      color.setHex(0x4a8f3e).offsetHSL(0, 0, (seeded(i, 25) - 0.5) * 0.06);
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
}

export function buildStreetLights(
  roads: Road[], heightAt: HeightAt,
): THREE.Group {
  const group = new THREE.Group();
  const spots: LampSpot[] = [];

  for (const road of roads) {
    if (PEDESTRIAN.has(road.kind) || road.kind === "service") continue;
    const spacing = 50;
    let travelled = seeded(road.id, 31) * spacing;
    let side = seeded(road.id, 32) > 0.5 ? 1 : -1;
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
        const offset = road.width / 2 + 1.0;
        const x = a[0] + ux * d + nx * side * offset;
        const z = a[2] + uz * d + nz * side * offset;
        spots.push({
          x, y: heightAt(x, z), z,
          // Braço local +Z girado para apontar da calçada para a rua.
          facing: Math.atan2(-nx * side, -nz * side),
          historic: inHistoric(x, z),
          roadId: road.id,
          side,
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
    position.set(spot.x, spot.y + WALK_Y - 0.05, spot.z);
    scale.set(s, s, s);
    matrix.compose(position, quaternion, scale);
    poles.setMatrixAt(i, matrix);
    heads.setMatrixAt(i, matrix);
  });
  poles.castShadow = true;
  group.add(poles, heads);

  // Fios entre postes do mesmo lado da mesma rua, com barriga no meio.
  const wirePositions: number[] = [];
  const byRoadSide = new Map<string, LampSpot[]>();
  for (const spot of spots) {
    const k = `${spot.roadId}:${spot.side}`;
    if (!byRoadSide.has(k)) byRoadSide.set(k, []);
    byRoadSide.get(k)!.push(spot);
  }
  for (const list of byRoadSide.values()) {
    for (let i = 0; i < list.length - 1; i++) {
      const a = list[i];
      const b = list[i + 1];
      const dist = Math.hypot(b.x - a.x, b.z - a.z);
      if (dist > 130) continue;
      const topA = a.y + (a.historic ? 4.9 : 6.25);
      const topB = b.y + (b.historic ? 4.9 : 6.25);
      const sag = Math.min(1.6, dist * 0.035);
      let prev: [number, number, number] = [a.x, topA, a.z];
      for (let step = 1; step <= 4; step++) {
        const t = step / 4;
        const point: [number, number, number] = [
          a.x + (b.x - a.x) * t,
          topA + (topB - topA) * t - Math.sin(t * Math.PI) * sag,
          a.z + (b.z - a.z) * t,
        ];
        wirePositions.push(...prev, ...point);
        prev = point;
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
      topColor: { value: new THREE.Color(0x4ea8dd) },
      horizonColor: { value: new THREE.Color(0xdff2f5) },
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
      uniform vec3 horizonColor;
      uniform vec3 sunDirection;
      uniform vec3 sunColor;
      varying vec3 vWorldDirection;
      void main() {
        float h = clamp(vWorldDirection.y, 0.0, 1.0);
        vec3 sky = mix(horizonColor, topColor, pow(h, 0.62));
        float sunAmount = max(dot(vWorldDirection, sunDirection), 0.0);
        sky += sunColor * (pow(sunAmount, 220.0) * 0.85 + pow(sunAmount, 8.0) * 0.16);
        gl_FragColor = vec4(sky, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(5200, 24, 14), material);
  sky.renderOrder = -1;
  return sky;
}
