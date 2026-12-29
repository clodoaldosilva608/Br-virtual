import * as THREE from "three";
import { derivePbr, PBR_PRESETS } from "./materials";
import type { StaticCollider } from "./physics";
import {
  planShore16, type AreaLike16, type BuildingLike, type ColorRole,
  type RoadLike, type ShorePiece,
} from "./urban-core";

/**
 * Refino 16 — adaptador THREE da orla/rio/mangue/estuário.
 * O plano (onde cada peça pode nascer) é do núcleo puro
 * (urban-core.planShore16): só área OSM comprovada de
 * água/praia/mangue, barco só em água larga, mobiliário só na
 * margem junto a via real. Aqui só funde geometria: 2 draws
 * (opaco PBR + espuma translúcida), colisor de cada peça sólida.
 * Sem geografia inventada fora do recorte, sem marca.
 */

const ROLE_COLORS: Partial<Record<ColorRole, number>> = {
  mud: 0x5d5138,
  wetSand: 0xb49a72,
  sand: 0xd8c49a,
  foam: 0xf2f5ee,
  wood: 0x6b4a33,
  concrete: 0x9a958a,
  greenDark: 0x2e4d30,
  green: 0x3d6038,
  metal: 0x3a3f42,
  water: 0x2e6b66,
};

class Fused {
  positions: number[] = [];
  colors: number[] = [];
  uvs: number[] = [];
  indices: number[] = [];
  private vertex = 0;
  get triangles(): number { return this.indices.length / 3; }
  quad(
    a: [number, number, number], b: [number, number, number],
    c: [number, number, number], d: [number, number, number],
    color: THREE.Color,
  ): void {
    for (const p of [a, b, c, a, c, d]) {
      this.positions.push(p[0], p[1], p[2]);
      this.colors.push(color.r, color.g, color.b);
      this.uvs.push(p[0] * 0.14, p[2] * 0.14);
    }
    for (let i = 0; i < 6; i++) this.indices.push(this.vertex++);
  }
  box(piece: ShorePiece, color: THREE.Color): void {
    const ux = Math.sin(piece.yaw), uz = Math.cos(piece.yaw);
    const vx = Math.cos(piece.yaw), vz = -Math.sin(piece.yaw);
    const corner = (su: number, sv: number, y: number):
      [number, number, number] => [
        piece.x + ux * su * piece.halfU + vx * sv * piece.halfV,
        y,
        piece.z + uz * su * piece.halfU + vz * sv * piece.halfV,
      ];
    const f = [corner(-1, 1, piece.y0), corner(1, 1, piece.y0),
      corner(1, 1, piece.y1), corner(-1, 1, piece.y1)];
    const bk = [corner(1, -1, piece.y0), corner(-1, -1, piece.y0),
      corner(-1, -1, piece.y1), corner(1, -1, piece.y1)];
    this.quad(f[0], f[1], f[2], f[3], color);
    this.quad(bk[0], bk[1], bk[2], bk[3], color);
    this.quad(bk[1], f[0], f[3], bk[2], color);
    this.quad(f[1], bk[0], bk[3], f[2], color);
    this.quad(f[3], f[2], bk[3], bk[2], color);
  }
  strip(piece: ShorePiece, color: THREE.Color): void {
    const ux = Math.sin(piece.yaw), uz = Math.cos(piece.yaw);
    const vx = Math.cos(piece.yaw), vz = -Math.sin(piece.yaw);
    const corner = (su: number, sv: number): [number, number, number] => [
      piece.x + ux * su * piece.halfU + vx * sv * piece.halfV,
      piece.y0,
      piece.z + uz * su * piece.halfU + vz * sv * piece.halfV,
    ];
    this.quad(corner(-1, -1), corner(1, -1), corner(1, 1),
      corner(-1, 1), color);
  }
  build(material: THREE.Material, name: string): THREE.Mesh | null {
    if (!this.indices.length) return null;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position",
      new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute("color",
      new THREE.Float32BufferAttribute(this.colors, 3));
    geometry.setAttribute("uv",
      new THREE.Float32BufferAttribute(this.uvs, 2));
    geometry.setIndex(this.indices);
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.receiveShadow = true;
    return mesh;
  }
}

let grainCache: { map: THREE.CanvasTexture;
  rough: THREE.CanvasTexture; normal?: THREE.CanvasTexture } | null = null;

/** Grão procedural lama/areia com PBR multi-escala (Refino 13/16). */
function shoreGrain() {
  if (grainCache) return grainCache;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#8a7a5e";
  ctx.fillRect(0, 0, 256, 256);
  let seed = 1234567;
  const rand = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 5200; i++) {
    const v = 96 + Math.floor(rand() * 110);
    ctx.fillStyle = `rgb(${v},${Math.floor(v * 0.88)},` +
      `${Math.floor(v * 0.66)})`;
    ctx.fillRect(rand() * 256, rand() * 256,
      1 + rand() * 3, 1 + rand() * 2);
  }
  for (let i = 0; i < 90; i++) {
    ctx.fillStyle = rand() < 0.5
      ? "rgba(70,84,52,0.35)" : "rgba(52,46,34,0.35)";
    ctx.beginPath();
    ctx.ellipse(rand() * 256, rand() * 256,
      6 + rand() * 22, 3 + rand() * 9, rand() * 3, 0, 7);
    ctx.fill();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  const pbr = derivePbr(canvas, PBR_PRESETS.lama);
  grainCache = { map, rough: pbr.rough, normal: pbr.normal };
  return grainCache;
}

export function buildShore16(
  areas: AreaLike16[],
  roads: RoadLike[],
  buildings: BuildingLike[],
  heightAt: (x: number, z: number) => number,
): THREE.Group {
  const plan = planShore16(areas, roads, buildings, heightAt);
  const group = new THREE.Group();
  const opaque = new Fused();
  const foam = new Fused();
  const colliders: StaticCollider[] = [];
  for (const piece of plan.pieces) {
    const color = new THREE.Color(ROLE_COLORS[piece.color] ?? 0x8a8378);
    const target = piece.color === "foam" ? foam : opaque;
    if (piece.shape === "box") target.box(piece, color);
    else target.strip(piece, color);
    if (piece.collider === "solid" || piece.collider === "above" ||
        piece.collider === "soft") {
      const ux = Math.sin(piece.yaw), uz = Math.cos(piece.yaw);
      colliders.push({
        id: `r16-orla:${piece.kind}:` +
          `${piece.x.toFixed(1)}:${piece.z.toFixed(1)}`,
        shape: "segment",
        kind: piece.kind.includes("mangue") ? "arvore" : "generico",
        x: piece.x - ux * piece.halfU, z: piece.z - uz * piece.halfU,
        bx: piece.x + ux * piece.halfU, bz: piece.z + uz * piece.halfU,
        radius: Math.max(0.06, Math.min(piece.halfV, 0.8)),
        minY: piece.y0, maxY: piece.y1,
        soft: piece.collider === "soft" || undefined,
      });
    }
  }
  const grain = shoreGrain();
  const opaqueMesh = opaque.build(new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.92,
    map: grain.map, roughnessMap: grain.rough,
    normalMap: grain.normal,
    normalScale: new THREE.Vector2(0.45, 0.45),
    side: THREE.DoubleSide,
  }), "shore16");
  if (opaqueMesh) group.add(opaqueMesh);
  const foamMesh = foam.build(new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.35, transparent: true,
    opacity: 0.82, depthWrite: false, side: THREE.DoubleSide,
  }), "shore16-foam");
  if (foamMesh) {
    foamMesh.renderOrder = 2;
    group.add(foamMesh);
  }
  group.userData.physicsColliders = colliders;
  group.userData.refino16Shore = {
    tris: opaque.triangles + foam.triangles,
    draws: group.children.length,
    colliders: colliders.length,
    counts: plan.counts,
    areasSeen: plan.areasSeen,
  };
  return group;
}
