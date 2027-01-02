import * as THREE from "three";
import type { Building, Road, Vec2 } from "./buildings";
import type { StaticCollider } from "./physics";

/**
 * Refino 12 / frente A — marcos P1 genéricos por tipo real.
 *
 * Fonte: só o dado local já carregado (POI/categoria OSM, planta e
 * altura do prédio, polígono de área, vias). Nada aqui afirma cor,
 * fachada, forma de cobertura ou foto do lugar real: é silhueta e
 * mobiliário genéricos contidos na planta/polígono, sem logotipo,
 * escudo, nome comercial pintado ou texto. Painel institucional é
 * liso e sem letra; estádio/clube não ganha cor de clube; cruz só
 * aparece quando o nome do POI indica igreja/paróquia/capela.
 *
 * Custo: lotes por tile de 256 m (alinhado ao TileWorld), geometria
 * fundida com cor por vértice em 2 malhas por lote — "landmarks-mid"
 * (silhueta: anel do estádio, frontão/campanário, marquise/painel,
 * praça pavimentada/caminhos) e "landmarks-detail" (grade/muro,
 * bancos, luminárias, bicicletário, janelas altas). O main.ts
 * registra mid/detail no TileWorld, então o LOD é o mesmo do resto
 * do mundo. Tetos explícitos em LANDMARK_CAPS; contadores de
 * auditoria em stats (planejado/construído/pulado, tris/draws
 * estimados) e em userData de cada grupo de lote.
 *
 * Colisão visual: elemento fora da planta só nasce com recuo
 * comprovado pela distância à borda da via (pista+calçada); sem
 * recuo, portal/painel ficam rentes à fachada e marquise/pilar/
 * rampa/muro não nascem. Praça: tudo dentro do polígono da área,
 * com folga de via e de prédio conferida ponto a ponto.
 */

export interface LandmarkPlace {
  id?: string;
  name: string;
  category?: string;
  x: number;
  y: number;
  z: number;
}

export interface LandmarkArea {
  name: string | null;
  kind: string;
  base: number;
  polygon: Vec2[];
}

export interface LandmarkWorld {
  buildings: Building[];
  roads: Road[];
  areas: LandmarkArea[];
  pois: LandmarkPlace[];
}

export type LandmarkKind =
  | "stadium" | "club" | "worship" | "school" | "hospital" | "park";

export const LANDMARK_CAPS = {
  /** Tris por marco, por tipo (mid+detail somados). */
  perLandmarkTris: {
    stadium: 4200, club: 1100, worship: 1400,
    school: 1100, hospital: 1100, park: 1800,
  } as Record<LandmarkKind, number>,
  /** Tris por lote de tile (2 draws de origem por lote). */
  perBatchTris: 12000,
  /** Teto global de tris de marcos no mapa inteiro. */
  globalTris: 220000,
  /** Marcos planejados por tipo (o dado local fica abaixo). */
  perKind: {
    stadium: 6, club: 12, worship: 40,
    school: 140, hospital: 60, park: 180,
  } as Record<LandmarkKind, number>,
  drawsPerBatch: 2,
} as const;

export interface LandmarkStats {
  planned: Record<LandmarkKind, number>;
  built: Record<LandmarkKind, number>;
  /** Motivos de descarte contados no planejamento/construção. */
  skipped: Record<string, number>;
  dedupedPois: number;
  dedupedBuildings: number;
  batchesPlanned: number;
  batchesBuilt: number;
  estimatedTriangles: number;
  midTriangles: number;
  detailTriangles: number;
  /** Draws de origem (2 por lote construído, antes do fatiamento
   *  por tile do TileWorld, que pode repartir por tile vizinho). */
  estimatedDraws: number;
  caps: typeof LANDMARK_CAPS;
}

export interface LandmarkJob {
  /** Distância do foco de boot ao marco mais perto do lote. */
  distance: number;
  anchor: Vec2;
  counts: Record<LandmarkKind, number>;
  build: () => THREE.Group;
}

export interface LandmarkPlanner {
  stats: LandmarkStats;
  /** Planeja (grades + associação POI↔planta/área) e devolve os
   *  lotes ordenados por distância. Chamar uma vez, fora do boot. */
  plan: () => LandmarkJob[];
}

type HeightAt = (x: number, z: number) => number;

const TILE = 256;
const clamp = THREE.MathUtils.clamp;

function emptyCounts(): Record<LandmarkKind, number> {
  return { stadium: 0, club: 0, worship: 0, school: 0, hospital: 0, park: 0 };
}

function normalizeName(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function seeded(id: number, salt = 0): number {
  const x = Math.sin((id + salt * 7919) * 127.1) * 43758.5453;
  return x - Math.floor(x);
}

// ---------------------------------------------------------------------------
// Geometria fundida com cor por vértice (mesmo espírito do MeshBuilder
// de buildings.ts, sem importar o módulo inteiro de fachadas).
// ---------------------------------------------------------------------------

class GeoBuilder {
  private positions: number[] = [];
  private colors: number[] = [];
  private indices: number[] = [];
  private vertex = 0;

  get triangles(): number {
    return this.indices.length / 3;
  }

  snapshot(): [number, number, number, number] {
    return [
      this.positions.length, this.colors.length,
      this.indices.length, this.vertex,
    ];
  }

  rollback(snap: [number, number, number, number]): void {
    this.positions.length = snap[0];
    this.colors.length = snap[1];
    this.indices.length = snap[2];
    this.vertex = snap[3];
  }

  tri(
    a: [number, number, number], b: [number, number, number],
    c: [number, number, number], color: THREE.Color,
  ): void {
    this.positions.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) this.colors.push(color.r, color.g, color.b);
    this.indices.push(this.vertex, this.vertex + 1, this.vertex + 2);
    this.vertex += 3;
  }

  quad(
    a: [number, number, number], b: [number, number, number],
    c: [number, number, number], d: [number, number, number],
    color: THREE.Color,
  ): void {
    this.tri(a, b, c, color);
    this.tri(a, c, d, color);
  }

  /** Caixa orientada por tangente/normal locais (sem fundo: 10 tris). */
  box(
    center: Vec2, tangent: Vec2, normal: Vec2,
    width: number, depth: number, y0: number, y1: number,
    color: THREE.Color,
  ): void {
    const corner = (tw: number, nd: number, y: number): [number, number, number] => [
      center[0] + tangent[0] * tw + normal[0] * nd,
      y,
      center[1] + tangent[1] * tw + normal[1] * nd,
    ];
    const hw = width / 2;
    const hd = depth / 2;
    const f = [
      corner(-hw, hd, y0), corner(hw, hd, y0),
      corner(hw, hd, y1), corner(-hw, hd, y1),
    ];
    const bk = [
      corner(hw, -hd, y0), corner(-hw, -hd, y0),
      corner(-hw, -hd, y1), corner(hw, -hd, y1),
    ];
    this.quad(f[0], f[1], f[2], f[3], color);
    this.quad(bk[0], bk[1], bk[2], bk[3], color);
    this.quad(bk[1], f[0], f[3], bk[2], color);
    this.quad(f[1], bk[0], bk[3], f[2], color);
    this.quad(f[3], f[2], bk[3], bk[2], color);
  }

  /** Cilindro baixo (poste/mastro), sem tampas: 2 tris por lado. */
  cylinder(
    x: number, z: number, radius: number,
    y0: number, y1: number, sides: number, color: THREE.Color,
  ): void {
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2;
      const a1 = ((i + 1) / sides) * Math.PI * 2;
      this.quad(
        [x + Math.cos(a0) * radius, y0, z + Math.sin(a0) * radius],
        [x + Math.cos(a1) * radius, y0, z + Math.sin(a1) * radius],
        [x + Math.cos(a1) * radius, y1, z + Math.sin(a1) * radius],
        [x + Math.cos(a0) * radius, y1, z + Math.sin(a0) * radius],
        color,
      );
    }
  }

  build(material: THREE.Material, name: string): THREE.Mesh | null {
    if (!this.indices.length) return null;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position", new THREE.Float32BufferAttribute(this.positions, 3),
    );
    geometry.setIndex(this.indices);
    geometry.computeVertexNormals();
    // Atributos compactos (cor Uint8, normal Int8), como buildings.ts.
    const count = geometry.attributes.position.count;
    const colorBytes = new Uint8Array(count * 3);
    for (let i = 0; i < count * 3; i++) {
      colorBytes[i] = Math.round(clamp(this.colors[i], 0, 1) * 255);
    }
    geometry.setAttribute(
      "color", new THREE.Uint8BufferAttribute(colorBytes, 3, true),
    );
    const normalAttr = geometry.attributes.normal;
    const normalBytes = new Int8Array(count * 3);
    for (let i = 0; i < count; i++) {
      normalBytes[i * 3] = Math.round(normalAttr.getX(i) * 127);
      normalBytes[i * 3 + 1] = Math.round(normalAttr.getY(i) * 127);
      normalBytes[i * 3 + 2] = Math.round(normalAttr.getZ(i) * 127);
    }
    geometry.setAttribute(
      "normal", new THREE.Int8BufferAttribute(normalBytes, 3, true),
    );
    this.positions = [];
    this.colors = [];
    this.indices = [];
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.receiveShadow = true;
    return mesh;
  }
}

// Paleta genérica dessaturada — declarada, não é cor medida do lugar.
const C = {
  concrete: new THREE.Color(0xb7ae9e),
  trim: new THREE.Color(0xe7dfcf),
  stone: new THREE.Color(0xcbb99a),
  dark: new THREE.Color(0x2c3436),
  metal: new THREE.Color(0x3d4744),
  glass: new THREE.Color(0x2e414c),
  glassLight: new THREE.Color(0x5d7d90),
  roof: new THREE.Color(0x8a6a52),
  canopy: new THREE.Color(0x9aa39b),
  bowl: new THREE.Color(0xa9a294),
  field: new THREE.Color(0x5d7d4e),
  paved: new THREE.Color(0xc9bda6),
  pavedEdge: new THREE.Color(0xa99a80),
  path: new THREE.Color(0xd8cbae),
  wallLow: new THREE.Color(0xb0a48f),
  // Talude gramado do aterro da praça/caminho: mesmo verde do
  // gramado de parque do buildAreas (0x5c8550), p/ a borda ler
  // como barranco de grama e não como parede/vão (Refino 58).
  grassBank: new THREE.Color(0x5c8550),
  wood: new THREE.Color(0x7a5a44),
  lampHead: new THREE.Color(0xf2e3b8),
};
const PANEL_TONES = [0x7d8b84, 0x8b7d6b, 0x6f7f8c, 0x96876f]
  .map((hex) => new THREE.Color(hex));

// ---------------------------------------------------------------------------
// Polígono / grades espaciais
// ---------------------------------------------------------------------------

interface Edge {
  a: Vec2; b: Vec2; length: number;
  tangent: Vec2; normal: Vec2; mid: Vec2;
}

interface PolyInfo {
  centroid: Vec2;
  area: number;
  bbox: [number, number, number, number];
  edges: Edge[];
}

function polygonInfo(polygon: Vec2[]): PolyInfo {
  let twice = 0;
  let cx = 0;
  let cz = 0;
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < polygon.length; i++) {
    const [x1, z1] = polygon[i];
    const [x2, z2] = polygon[(i + 1) % polygon.length];
    const f = x1 * z2 - x2 * z1;
    twice += f;
    cx += (x1 + x2) * f;
    cz += (z1 + z2) * f;
    minX = Math.min(minX, x1); maxX = Math.max(maxX, x1);
    minZ = Math.min(minZ, z1); maxZ = Math.max(maxZ, z1);
  }
  const centroid: Vec2 = Math.abs(twice) > 1e-6
    ? [cx / (3 * twice), cz / (3 * twice)]
    : [polygon[0][0], polygon[0][1]];
  const edges: Edge[] = [];
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const length = Math.hypot(dx, dz);
    if (length < 0.4) continue;
    const tangent: Vec2 = [dx / length, dz / length];
    // Normal externa pela orientação do polígono (robusto em planta
    // côncava, onde o centroide pode cair fora).
    const normal: Vec2 = twice > 0
      ? [tangent[1], -tangent[0]]
      : [-tangent[1], tangent[0]];
    edges.push({
      a, b, length, tangent, normal,
      mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
    });
  }
  return {
    centroid,
    area: Math.abs(twice) / 2,
    bbox: [minX, minZ, maxX, maxZ],
    edges,
  };
}

function pointInPolygon(x: number, z: number, polygon: Vec2[]): boolean {
  let inside = false;
  for (let i = 0; i < polygon.length; i++) {
    const [x1, z1] = polygon[i];
    const [x2, z2] = polygon[(i + 1) % polygon.length];
    if ((z1 > z) !== (z2 > z) &&
        x < ((x2 - x1) * (z - z1)) / (z2 - z1) + x1) {
      inside = !inside;
    }
  }
  return inside;
}

function segmentDistance(
  x: number, z: number, a: Vec2, b: Vec2,
): { dist: number; t: number; px: number; pz: number } {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const len2 = dx * dx + dz * dz || 1;
  const t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / len2, 0, 1);
  const px = a[0] + dx * t;
  const pz = a[1] + dz * t;
  return { dist: Math.hypot(x - px, z - pz), t, px, pz };
}

/** Distância ao quadrado sem alocar objeto (consulta quente). */
function segmentDist2(x: number, z: number, a: Vec2, b: Vec2): number {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const len2 = dx * dx + dz * dz || 1;
  const t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / len2, 0, 1);
  const px = x - (a[0] + dx * t);
  const pz = z - (a[1] + dz * t);
  return px * px + pz * pz;
}

function polygonDistance(x: number, z: number, polygon: Vec2[]): number {
  if (pointInPolygon(x, z, polygon)) return 0;
  let best = Infinity;
  for (let i = 0; i < polygon.length; i++) {
    const d = segmentDist2(
      x, z, polygon[i], polygon[(i + 1) % polygon.length],
    );
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

interface RoadSegment {
  a: Vec2; b: Vec2;
  /** Meia-pista + calçada nominal: borda externa da superfície da via. */
  reach: number;
}

const PEDESTRIAN_KINDS = new Set([
  "footway", "path", "steps", "pedestrian", "cycleway",
]);
const MAJOR_KINDS = new Set([
  "primary", "primary_link", "secondary", "secondary_link",
  "tertiary", "trunk", "trunk_link", "busway",
]);

class Context {
  readonly heightAt: HeightAt;
  /** Refino 14: colisores sólidos do lote em construção. */
  colliders: StaticCollider[] = [];
  private readonly buildingGrid = new Map<number, Building[]>();
  private readonly areaGrid = new Map<number, LandmarkArea[]>();
  private readonly roadGrid = new Map<number, RoadSegment[]>();
  private readonly infoCache = new Map<object, PolyInfo>();
  private readonly bboxCache = new Map<object, [number, number, number, number]>();

  constructor(world: LandmarkWorld, heightAt: HeightAt) {
    this.heightAt = heightAt;
    const insert = <T,>(
      grid: Map<number, T[]>, cell: number,
      bbox: [number, number, number, number], item: T,
    ): void => {
      for (let cx = Math.floor(bbox[0] / cell);
           cx <= Math.floor(bbox[2] / cell); cx++) {
        for (let cz = Math.floor(bbox[1] / cell);
             cz <= Math.floor(bbox[3] / cell); cz++) {
          const key = (cx + 1024) * 4096 + (cz + 1024);
          const list = grid.get(key) ?? [];
          list.push(item);
          grid.set(key, list);
        }
      }
    };
    // Bbox barato para as grades: PolyInfo completo (arestas/
    // centroide) só nasce sob demanda para marco associado —
    // montar aresta de 10 mil prédios no planejamento travava a
    // primeira tarefa de segundo plano.
    const bboxOf = (polygon: Vec2[]): [number, number, number, number] => {
      let minX = Infinity, minZ = Infinity;
      let maxX = -Infinity, maxZ = -Infinity;
      for (const [x, z] of polygon) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
      }
      return [minX, minZ, maxX, maxZ];
    };
    for (const building of world.buildings) {
      if (building.polygon.length < 3) continue;
      const bbox = bboxOf(building.polygon);
      this.bboxCache.set(building, bbox);
      insert(this.buildingGrid, 64, bbox, building);
    }
    for (const area of world.areas) {
      if (area.polygon.length < 3) continue;
      const bbox = bboxOf(area.polygon);
      this.bboxCache.set(area, bbox);
      insert(this.areaGrid, 128, bbox, area);
    }
    for (const road of world.roads) {
      const walk = PEDESTRIAN_KINDS.has(road.kind) || road.kind === "service"
        ? 0
        : MAJOR_KINDS.has(road.kind) ? 2.3 : 1.5;
      const reach = road.width / 2 + walk;
      for (let i = 0; i < road.points.length - 1; i++) {
        const a: Vec2 = [road.points[i][0], road.points[i][2]];
        const b: Vec2 = [road.points[i + 1][0], road.points[i + 1][2]];
        const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const steps = Math.max(1, Math.ceil(length / 32));
        for (let s = 0; s < steps; s++) {
          const seg: RoadSegment = {
            a: [a[0] + ((b[0] - a[0]) * s) / steps,
                a[1] + ((b[1] - a[1]) * s) / steps],
            b: [a[0] + ((b[0] - a[0]) * (s + 1)) / steps,
                a[1] + ((b[1] - a[1]) * (s + 1)) / steps],
            reach,
          };
          // Expandido 12 m: a célula do ponto contém toda via a
          // até 12 m, horizonte suficiente da conta de recuo
          // (limiares reais são <= 3,1 m; fachada longe é só
          // "longe"). Expandir 30 m enchia cada célula de
          // segmentos e a consulta virava o custo do lote.
          insert(this.roadGrid, 24, [
            Math.min(seg.a[0], seg.b[0]) - 12,
            Math.min(seg.a[1], seg.b[1]) - 12,
            Math.max(seg.a[0], seg.b[0]) + 12,
            Math.max(seg.a[1], seg.b[1]) + 12,
          ], seg);
        }
      }
    }
  }

  info(polygon: Vec2[]): PolyInfo {
    let info = this.infoCache.get(polygon);
    if (!info) {
      info = polygonInfo(polygon);
      this.infoCache.set(polygon, info);
    }
    return info;
  }

  /** Folga até a borda da via (pista+calçada); negativa = sobre ela.
   *  Sem via a 12 m, devolve 12 (recuo comprovado de sobra). */
  roadClearance(x: number, z: number): number {
    const key = (Math.floor(x / 24) + 1024) * 4096 +
      (Math.floor(z / 24) + 1024);
    let best = 12;
    for (const seg of this.roadGrid.get(key) ?? []) {
      const clearance = Math.sqrt(segmentDist2(x, z, seg.a, seg.b)) - seg.reach;
      if (clearance < best) best = clearance;
    }
    return best;
  }

  /** Folga à via abaixo do limiar? (saída antecipada p/ praça). */
  roadClearanceBelow(x: number, z: number, threshold: number): boolean {
    const key = (Math.floor(x / 24) + 1024) * 4096 +
      (Math.floor(z / 24) + 1024);
    for (const seg of this.roadGrid.get(key) ?? []) {
      const limit = seg.reach + threshold;
      if (segmentDist2(x, z, seg.a, seg.b) < limit * limit) {
        return true;
      }
    }
    return false;
  }

  /** Prédio a menos do limiar (ou ponto dentro de planta)? */
  buildingClearanceBelow(x: number, z: number, threshold: number): boolean {
    const cell = 64;
    const cx = Math.floor(x / cell);
    const cz = Math.floor(z / cell);
    const seen = new Set<Building>();
    for (let i = cx - 1; i <= cx + 1; i++) {
      for (let j = cz - 1; j <= cz + 1; j++) {
        for (const building of this.buildingGrid.get((i + 1024) * 4096 + (j + 1024)) ?? []) {
          if (seen.has(building)) continue;
          seen.add(building);
          const bbox = this.bboxCache.get(building)!;
          if (x < bbox[0] - threshold || x > bbox[2] + threshold ||
              z < bbox[1] - threshold || z > bbox[3] + threshold) continue;
          if (polygonDistance(x, z, building.polygon) < threshold) return true;
        }
      }
    }
    return false;
  }

  nearestBuilding(
    x: number, z: number, maxDist: number,
  ): { building: Building; dist: number } | null {
    const cell = 64;
    const ring = Math.ceil(maxDist / cell);
    const cx = Math.floor(x / cell);
    const cz = Math.floor(z / cell);
    const seen = new Set<Building>();
    let best: { building: Building; dist: number } | null = null;
    for (let i = cx - ring; i <= cx + ring; i++) {
      for (let j = cz - ring; j <= cz + ring; j++) {
        for (const building of this.buildingGrid.get((i + 1024) * 4096 + (j + 1024)) ?? []) {
          if (seen.has(building)) continue;
          seen.add(building);
          const bbox = this.bboxCache.get(building)!;
          if (x < bbox[0] - maxDist || x > bbox[2] + maxDist ||
              z < bbox[1] - maxDist || z > bbox[3] + maxDist) continue;
          const dist = polygonDistance(x, z, building.polygon);
          if (dist <= maxDist && (!best || dist < best.dist)) {
            best = { building, dist };
          }
        }
      }
    }
    return best;
  }

  nearestParkArea(
    x: number, z: number, maxDist: number,
  ): { area: LandmarkArea; dist: number } | null {
    const cell = 128;
    const ring = Math.ceil(maxDist / cell);
    const cx = Math.floor(x / cell);
    const cz = Math.floor(z / cell);
    const seen = new Set<LandmarkArea>();
    let best: { area: LandmarkArea; dist: number } | null = null;
    for (let i = cx - ring; i <= cx + ring; i++) {
      for (let j = cz - ring; j <= cz + ring; j++) {
        for (const area of this.areaGrid.get((i + 1024) * 4096 + (j + 1024)) ?? []) {
          if (seen.has(area) || (area.kind !== "park" && area.kind !== "garden")) {
            continue;
          }
          seen.add(area);
          const dist = polygonDistance(x, z, area.polygon);
          if (dist <= maxDist && (!best || dist < best.dist)) {
            best = { area, dist };
          }
        }
      }
    }
    return best;
  }

  /** Distância ao prédio mais perto (0 = dentro de planta). */
  buildingClearance(x: number, z: number): number {
    return this.nearestBuilding(x, z, 24)?.dist ?? 24;
  }
}

// ---------------------------------------------------------------------------
// Peças comuns de fachada
// ---------------------------------------------------------------------------

function facadePoint(edge: Edge, along: number, offset: number): Vec2 {
  return [
    edge.a[0] + edge.tangent[0] * along + edge.normal[0] * offset,
    edge.a[1] + edge.tangent[1] * along + edge.normal[1] * offset,
  ];
}

function facadeQuad(
  builder: GeoBuilder, edge: Edge, along: number,
  y0: number, y1: number, width: number, offset: number,
  color: THREE.Color,
): void {
  const [cx, cz] = facadePoint(edge, along, offset);
  const hw = width / 2;
  builder.quad(
    [cx - edge.tangent[0] * hw, y0, cz - edge.tangent[1] * hw],
    [cx + edge.tangent[0] * hw, y0, cz + edge.tangent[1] * hw],
    [cx + edge.tangent[0] * hw, y1, cz + edge.tangent[1] * hw],
    [cx - edge.tangent[0] * hw, y1, cz - edge.tangent[1] * hw],
    color,
  );
}

function facadeArch(
  builder: GeoBuilder, edge: Edge, along: number,
  yBase: number, radius: number, offset: number, color: THREE.Color,
): void {
  const [cx, cz] = facadePoint(edge, along, offset);
  const steps = 6;
  for (let i = 0; i < steps; i++) {
    const a0 = (i / steps) * Math.PI;
    const a1 = ((i + 1) / steps) * Math.PI;
    builder.tri(
      [cx, yBase, cz],
      [cx + edge.tangent[0] * Math.cos(a0) * radius,
       yBase + Math.sin(a0) * radius,
       cz + edge.tangent[1] * Math.cos(a0) * radius],
      [cx + edge.tangent[0] * Math.cos(a1) * radius,
       yBase + Math.sin(a1) * radius,
       cz + edge.tangent[1] * Math.cos(a1) * radius],
      color,
    );
  }
}

function facadeArchBand(
  builder: GeoBuilder, edge: Edge, along: number,
  yBase: number, rInner: number, rOuter: number, offset: number,
  color: THREE.Color,
): void {
  const [cx, cz] = facadePoint(edge, along, offset);
  const steps = 7;
  const pt = (angle: number, r: number): [number, number, number] => [
    cx + edge.tangent[0] * Math.cos(angle) * r,
    yBase + Math.sin(angle) * r,
    cz + edge.tangent[1] * Math.cos(angle) * r,
  ];
  for (let i = 0; i < steps; i++) {
    const a0 = (i / steps) * Math.PI;
    const a1 = ((i + 1) / steps) * Math.PI;
    builder.quad(
      pt(a0, rInner), pt(a1, rInner), pt(a1, rOuter), pt(a0, rOuter), color,
    );
  }
}

/** Fachada principal: parede voltada à rua (folga pequena, mas não
 *  negativa), com comprimento útil; desempate pela maior. */
function frontEdge(ctx: Context, building: Building): Edge | null {
  const info = ctx.info(building.polygon);
  const candidates = info.edges.filter((edge) => edge.length >= 4);
  if (!candidates.length) return info.edges[0] ?? null;
  let best: Edge | null = null;
  let bestScore = Infinity;
  for (const edge of candidates) {
    const clearance = ctx.roadClearance(edge.mid[0], edge.mid[1]);
    const score =
      clamp(clearance, -2, 34) +
      (edge.length < 8 ? (8 - edge.length) * 1.6 : 0) -
      Math.min(edge.length, 36) * 0.14;
    if (score < bestScore) {
      bestScore = score;
      best = edge;
    }
  }
  return best;
}

/** Posição da entrada ao longo da fachada: projeção do POI quando
 *  ele existe, senão o meio; sempre com margem das quinas. */
function entranceAlong(
  edge: Edge, poi: LandmarkPlace | null, halfWidth: number,
): number {
  const margin = Math.min(halfWidth + 0.6, edge.length / 2);
  if (!poi) return edge.length / 2;
  const proj = segmentDistance(poi.x, poi.z, edge.a, edge.b);
  return clamp(proj.t * edge.length, margin, edge.length - margin);
}

/** Folga mínima da fachada à via numa faixa da aresta. */
function edgeClearance(
  ctx: Context, edge: Edge, from: number, to: number,
): number {
  let best = Infinity;
  const steps = Math.max(1, Math.ceil((to - from) / 4));
  for (let i = 0; i <= steps; i++) {
    const [x, z] = facadePoint(edge, from + ((to - from) * i) / steps, 0);
    best = Math.min(best, ctx.roadClearance(x, z));
  }
  return best;
}

/**
 * Muro baixo + grade ao longo da fachada, só com recuo comprovado
 * (folga >= 2,4 m), com abertura na entrada. Sem recuo não nasce:
 * grade sobre calçada é exatamente o defeito a evitar.
 */
function fenceAlongFront(
  detail: GeoBuilder, ctx: Context, edge: Edge,
  entrance: number, openingHalf: number, base: number,
): void {
  const from = 0.4;
  const to = edge.length - 0.4;
  if (to - from < 5) return;
  const clearance = edgeClearance(ctx, edge, from, to);
  if (clearance < 2.4) return;
  const offset = Math.min(1.7, clearance - 0.85);
  let barBudget = 30;
  const segments: [number, number][] = [
    [from, Math.max(from, entrance - openingHalf)],
    [Math.min(to, entrance + openingHalf), to],
  ];
  for (const [segFrom, segTo] of segments) {
    if (segTo - segFrom < 1.2) continue;
    // Pedaços de até 6 m conferidos no meio e nos extremos, na
    // linha da grade: via transversal cruzando a frente abre
    // vão na grade em vez de grade sobre a pista.
    const pieces = Math.ceil((segTo - segFrom) / 6);
    for (let piece = 0; piece < pieces; piece++) {
      const pieceFrom = segFrom + ((segTo - segFrom) * piece) / pieces;
      const pieceTo = segFrom + ((segTo - segFrom) * (piece + 1)) / pieces;
      const checks = [pieceFrom, (pieceFrom + pieceTo) / 2, pieceTo]
        .map((along) => facadePoint(edge, along, offset));
      if (checks.some(([x, z]) => ctx.roadClearanceBelow(x, z, 0.45))) {
        continue;
      }
      const center = facadePoint(edge, (pieceFrom + pieceTo) / 2, offset);
      const ground = ctx.heightAt(center[0], center[1]) + 0.22;
      const y0 = Math.min(base, ground) - 0.35;
      detail.box(center, edge.tangent, edge.normal,
        pieceTo - pieceFrom, 0.16, y0, ground + 0.48, C.wallLow);
      {
        const a = facadePoint(edge, pieceFrom, offset);
        const b = facadePoint(edge, pieceTo, offset);
        ctx.colliders.push({
          id: `marco-grade:${a[0].toFixed(1)},${a[1].toFixed(1)}-${b[0].toFixed(1)},${b[1].toFixed(1)}`,
          shape: "segment", kind: "grade", x: a[0], z: a[1],
          bx: b[0], bz: b[1], radius: 0.09,
          minY: y0, maxY: ground + 1.4, restitution: 0.04,
        });
      }
      detail.box(center, edge.tangent, edge.normal,
        pieceTo - pieceFrom, 0.07, ground + 1.32, ground + 1.4, C.metal);
      const bars = Math.min(
        barBudget, Math.floor((pieceTo - pieceFrom) / 1.6),
      );
      barBudget -= bars;
      for (let i = 0; i <= bars; i++) {
        const along = pieceFrom +
          ((pieceTo - pieceFrom) * i) / Math.max(1, bars);
        const point = facadePoint(edge, along, offset);
        detail.box(point, edge.tangent, edge.normal,
          0.055, 0.055, ground + 0.48, ground + 1.36, C.metal);
      }
    }
  }
  // Pilares da abertura.
  for (const along of [entrance - openingHalf, entrance + openingHalf]) {
    if (along < 0.2 || along > edge.length - 0.2) continue;
    const point = facadePoint(edge, along, offset);
    const ground = ctx.heightAt(point[0], point[1]) + 0.22;
    detail.box(point, edge.tangent, edge.normal,
      0.34, 0.34, ground - 0.3, ground + 1.62, C.concrete);
  }
}

/** Banco genérico (assento, encosto, pés): ~50 tris. */
function bench(
  detail: GeoBuilder, ctx: Context, x: number, z: number,
  groundY: number, facing: Vec2,
): void {
  ctx.colliders.push({
    id: `marco-banco:${x.toFixed(1)},${z.toFixed(1)}`,
    shape: "obb", kind: "banco", x, z, radius: 0,
    halfU: 0.32, halfV: 0.95, yaw: Math.atan2(facing[0], facing[1]),
    minY: groundY - 0.1, maxY: groundY + 1.02,
  });
  const tangent: Vec2 = [-facing[1], facing[0]];
  detail.box([x, z], tangent, facing, 1.9, 0.52,
    groundY + 0.42, groundY + 0.5, C.wood);
  const back: Vec2 = [x - facing[0] * 0.26, z - facing[1] * 0.26];
  detail.box(back, tangent, facing, 1.9, 0.07,
    groundY + 0.62, groundY + 1.02, C.wood);
  for (const side of [-0.78, 0.78]) {
    const leg: Vec2 = [x + tangent[0] * side, z + tangent[1] * side];
    // Refino 57: pé desce até o terreno dele (encosta do adro:
    // pé de baixo ficava 0,35 m acima do gramado com a cota
    // única do centro do banco).
    detail.box(leg, tangent, facing, 0.09, 0.46,
      Math.min(groundY, ctx.heightAt(leg[0], leg[1]) + 0.02),
      groundY + 0.44, C.metal);
  }
}

/** Luminária genérica de praça: poste + braço + cabeça clara. */
function lamp(
  detail: GeoBuilder, ctx: Context, x: number, z: number,
  groundY: number, toward: Vec2,
): void {
  ctx.colliders.push({
    id: `marco-luminaria:${x.toFixed(1)},${z.toFixed(1)}`,
    shape: "circle", kind: "poste", x, z, radius: 0.09,
    minY: groundY - 0.1, maxY: groundY + 4.4, restitution: 0.05,
  });
  detail.cylinder(x, z, 0.07, groundY, groundY + 4.4, 6, C.metal);
  const head: Vec2 = [x + toward[0] * 0.55, z + toward[1] * 0.55];
  const tangent: Vec2 = [-toward[1], toward[0]];
  detail.box(
    [x + toward[0] * 0.28, z + toward[1] * 0.28], tangent, toward,
    0.07, 0.62, groundY + 4.32, groundY + 4.4, C.metal,
  );
  detail.box(head, tangent, toward, 0.34, 0.5,
    groundY + 4.22, groundY + 4.36, C.lampHead);
}

// ---------------------------------------------------------------------------
// Marcos por tipo
// ---------------------------------------------------------------------------

interface Landmark {
  kind: LandmarkKind;
  anchor: Vec2;
  building: Building | null;
  area: LandmarkArea | null;
  poi: LandmarkPlace | null;
  named: boolean;
}

function buildStadium(
  mid: GeoBuilder, detail: GeoBuilder, ctx: Context, mark: Landmark,
): void {
  const building = mark.building!;
  const info = ctx.info(building.polygon);
  const base = building.base;
  const top = base + Math.max(building.height, 5);
  const centroid = info.centroid;

  // Anel/cornija sobre a planta real: faixa rente ao perímetro na
  // parte alta da parede (abaixo do topo medido, sem flutuar sobre
  // a água do telhado que buildings.ts desenha).
  const bandY0 = base + Math.max(3.4, building.height - 3.1);
  const bandY1 = bandY0 + 0.62;
  for (const edge of info.edges) {
    const a = facadePoint(edge, 0, 0.17);
    const b = facadePoint(edge, edge.length, 0.17);
    mid.quad(
      [a[0], bandY0, a[1]], [b[0], bandY0, b[1]],
      [b[0], bandY1, b[1]], [a[0], bandY1, a[1]], C.trim,
    );
    // Ritmo de pilastras da arquibancada vista de fora, esparso.
    const pilasters = Math.min(10, Math.floor(edge.length / 9));
    for (let i = 1; i < pilasters; i++) {
      const along = (edge.length * i) / pilasters;
      facadeQuad(mid, edge, along, base + 0.4, bandY0,
        0.55, 0.1, C.concrete);
    }
  }

  // Arquibancada/cobertura genéricas CONTIDAS na planta: degraus
  // concêntricos recuados para o centroide e campo interno, no
  // máximo ~1,5 m acima da altura medida. Não afirma a forma real
  // da cobertura — só lê "estádio" de longe e da vista aérea.
  const inset = (meters: number): Vec2[] =>
    building.polygon.map((point) => {
      const dx = centroid[0] - point[0];
      const dz = centroid[1] - point[1];
      const dist = Math.hypot(dx, dz) || 1;
      const move = Math.min(meters, dist * 0.72);
      return [point[0] + (dx / dist) * move, point[1] + (dz / dist) * move];
    });
  const ringAt = (points: Vec2[], y: number, color: THREE.Color): void => {
    for (let i = 1; i < points.length - 1; i++) {
      mid.tri(
        [points[0][0], y, points[0][1]],
        [points[i][0], y, points[i][1]],
        [points[i + 1][0], y, points[i + 1][1]],
        color,
      );
    }
  };
  const stepBand = (
    outer: Vec2[], inner: Vec2[], yOuter: number, yInner: number,
    color: THREE.Color,
  ): void => {
    const count = Math.min(outer.length, inner.length);
    for (let i = 0; i < count; i++) {
      const j = (i + 1) % count;
      mid.quad(
        [outer[i][0], yOuter, outer[i][1]],
        [outer[j][0], yOuter, outer[j][1]],
        [inner[j][0], yInner, inner[j][1]],
        [inner[i][0], yInner, inner[i][1]],
        color,
      );
    }
  };
  const lift = clamp(building.height * 0.09, 0.7, 1.5);
  const outer = inset(5);
  const middle = inset(13);
  const field = inset(23);
  stepBand(outer, middle, top + lift * 0.35, top + lift, C.bowl);
  stepBand(middle, field, top + lift, top + lift * 0.3, C.bowl);
  ringAt(field, top + lift * 0.3, C.field);

  // Cobertura genérica sobre o lado mais longo, recuada da borda.
  const longest = [...info.edges].sort((a, b) => b.length - a.length)[0];
  if (longest && longest.length > 42) {
    const inward: Vec2 = [-longest.normal[0], -longest.normal[1]];
    const canopyY = top + lift + 1.15;
    const strip = (from: number, to: number, depth: number, y: number): Vec2 =>
      [
        longest.a[0] + longest.tangent[0] * from + inward[0] * depth,
        longest.a[1] + longest.tangent[1] * from + inward[1] * depth,
      ];
    const a = strip(longest.length * 0.16, 0, 6.5, canopyY);
    const b = strip(longest.length * 0.84, 0, 6.5, canopyY);
    const c = strip(longest.length * 0.84, 0, 14.5, canopyY - 0.85);
    const d = strip(longest.length * 0.16, 0, 14.5, canopyY - 0.85);
    mid.quad(
      [a[0], canopyY, a[1]], [b[0], canopyY, b[1]],
      [c[0], canopyY - 0.85, c[1]], [d[0], canopyY - 0.85, d[1]],
      C.canopy,
    );
    const supports = 5;
    for (let i = 0; i < supports; i++) {
      const along = longest.length * (0.2 + (0.6 * i) / (supports - 1));
      const point: Vec2 = [
        longest.a[0] + longest.tangent[0] * along + inward[0] * 7.2,
        longest.a[1] + longest.tangent[1] * along + inward[1] * 7.2,
      ];
      if (!pointInPolygon(point[0], point[1], building.polygon)) continue;
      mid.cylinder(point[0], point[1], 0.14, top, canopyY, 5, C.metal);
    }
  }

  // Torres de iluminação genéricas nos quadrantes da planta,
  // recuadas para dentro (nunca sobre rua/calçada).
  const towerHeight = clamp(building.height * 0.55, 6, 10);
  const quadrants: Vec2[] = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
  for (const [sx, sz] of quadrants) {
    let bestPoint: Vec2 | null = null;
    let bestScore = -Infinity;
    for (const point of building.polygon) {
      const score =
        (point[0] - centroid[0]) * sx + (point[1] - centroid[1]) * sz;
      if (score > bestScore) {
        bestScore = score;
        bestPoint = point;
      }
    }
    if (!bestPoint) continue;
    const dx = centroid[0] - bestPoint[0];
    const dz = centroid[1] - bestPoint[1];
    const dist = Math.hypot(dx, dz) || 1;
    const move = Math.min(11, dist * 0.3);
    const x = bestPoint[0] + (dx / dist) * move;
    const z = bestPoint[1] + (dz / dist) * move;
    if (!pointInPolygon(x, z, building.polygon)) continue;
    if (ctx.roadClearance(x, z) < 1.5) continue;
    const mastTop = top + towerHeight;
    mid.cylinder(x, z, 0.22, base, mastTop, 6, C.metal);
    const toward: Vec2 = [dx / dist, dz / dist];
    const tangent: Vec2 = [-toward[1], toward[0]];
    mid.box([x, z], tangent, toward, 3.4, 0.35,
      mastTop - 1.5, mastTop, C.dark);
    for (let row = 0; row < 2; row++) {
      for (let col = -1; col <= 1; col++) {
        const head: Vec2 = [
          x + tangent[0] * col * 1.05 + toward[0] * 0.24,
          z + tangent[1] * col * 1.05 + toward[1] * 0.24,
        ];
        mid.box(head, tangent, toward, 0.62, 0.12,
          mastTop - 1.32 + row * 0.72, mastTop - 0.82 + row * 0.72,
          C.lampHead);
      }
    }
  }

  // Entrada voltada à rua: portais rentes + marquise só com recuo.
  const front = frontEdge(ctx, building);
  if (front) {
    const center = entranceAlong(front, mark.poi, 5);
    const clearance = edgeClearance(
      ctx, front, Math.max(0, center - 7), Math.min(front.length, center + 7),
    );
    const portalOffsets = front.length > 34 ? [-9, 0, 9] : [0];
    for (const offset of portalOffsets) {
      const along = clamp(center + offset, 3.4, front.length - 3.4);
      facadeQuad(mid, front, along, base, base + 4.6, 5.6, 0.12, C.concrete);
      facadeQuad(mid, front, along, base + 0.05, base + 3.9, 4.4, 0.2, C.dark);
      facadeQuad(mid, front, along, base + 3.9, base + 4.35, 4.4, 0.22, C.glass);
    }
    if (clearance >= 1.15) {
      const depth = Math.min(2.7, clearance - 0.5);
      const canopyCenter = facadePoint(front, center, depth / 2);
      mid.box(canopyCenter, front.tangent, front.normal,
        13, depth, base + 4.72, base + 4.94, C.canopy);
      if (depth >= 1.7) {
        for (const side of [-5.8, 5.8]) {
          const pillar = facadePoint(front, center + side, depth - 0.3);
          detail.cylinder(pillar[0], pillar[1], 0.14,
            base, base + 4.72, 6, C.metal);
        }
      }
    }
    fenceAlongFront(detail, ctx, front, center, 7.5, base);
  }
}

function buildWorship(
  mid: GeoBuilder, detail: GeoBuilder, ctx: Context, mark: Landmark,
): void {
  const building = mark.building!;
  const info = ctx.info(building.polygon);
  const base = building.base;
  const height = Math.max(building.height, 4);
  const front = frontEdge(ctx, building);
  if (!front) return;
  const center = entranceAlong(front, mark.poi, 2.4);
  const christian = /\b(igreja|paroquia|capela)\b/.test(
    normalizeName(mark.poi?.name ?? building.name ?? ""),
  );

  // Portal arqueado rente à fachada (sem invadir calçada).
  const portalH = clamp(height * 0.52, 3.4, 5.2);
  const portalW = clamp(front.length * 0.24, 2.6, 4.4);
  facadeQuad(mid, front, center, base, base + portalH, portalW + 0.9, 0.1, C.stone);
  facadeArch(mid, front, center, base + portalH, (portalW + 0.9) / 2, 0.1, C.stone);
  facadeQuad(mid, front, center, base + 0.04, base + portalH - 0.25,
    portalW, 0.18, C.dark);
  facadeArch(mid, front, center, base + portalH - 0.25, portalW / 2, 0.18, C.dark);
  facadeArchBand(mid, front, center, base + portalH - 0.25,
    portalW / 2, portalW / 2 + 0.42, 0.24, C.trim);
  // Folhas da porta em madeira escura genérica, sem símbolo.
  facadeQuad(mid, front, center, base + 0.06, base + portalH - 0.55,
    portalW - 0.5, 0.26, new THREE.Color(0x4a3826));

  // Degrau/rampa só com recuo comprovado.
  const clearance = edgeClearance(
    ctx, front, Math.max(0, center - 4), Math.min(front.length, center + 4),
  );
  if (clearance >= 1.5) {
    const depth = Math.min(1.7, clearance - 0.55);
    const stepCenter = facadePoint(front, center, depth / 2);
    detail.box(stepCenter, front.tangent, front.normal,
      portalW + 1.4, depth, base - 0.28, base + 0.14, C.concrete);
  }

  // Janelas altas arqueadas na fachada e nas laterais de rua.
  let windows = 0;
  const windowAt = (edge: Edge, along: number): void => {
    if (windows >= 10) return;
    const y0 = base + clamp(height * 0.34, 2.2, 4.2);
    const y1 = base + clamp(height * 0.78, y0 - base + 1.6, height - 0.8);
    if (y1 - y0 < 1.2) return;
    facadeQuad(detail, edge, along, y0 - 0.14, y1, 1.34, 0.08, C.trim);
    facadeArch(detail, edge, along, y1, 0.67, 0.08, C.trim);
    facadeQuad(detail, edge, along, y0, y1, 1.02, 0.14, C.glass);
    facadeArch(detail, edge, along, y1, 0.51, 0.14, C.glassLight);
    windows++;
  };
  const spacing = Math.max(4.2, front.length / 6);
  for (let along = spacing * 0.7; along < front.length - 1.2; along += spacing) {
    if (Math.abs(along - center) < portalW * 0.95) continue;
    windowAt(front, along);
  }
  for (const edge of info.edges) {
    if (edge === front || edge.length < 9) continue;
    if (ctx.roadClearance(edge.mid[0], edge.mid[1]) > 13) continue;
    const count = Math.min(3, Math.floor(edge.length / 9));
    for (let i = 0; i < count; i++) {
      windowAt(edge, (edge.length * (i + 1)) / (count + 1));
    }
  }

  // Frontão contido sobre o portal, rente à fachada.
  const pedimentW = clamp(front.length * 0.52, 5, 15);
  const pedimentBase = base + clamp(height * 0.74, 4.2, height - 0.7);
  const pedimentTop = Math.min(
    base + height + 0.75,
    pedimentBase + clamp(height * 0.2, 1.1, 2.3),
  );
  if (pedimentTop > pedimentBase + 0.5) {
    const left = facadePoint(front, center - pedimentW / 2, 0.16);
    const right = facadePoint(front, center + pedimentW / 2, 0.16);
    const apex = facadePoint(front, center, 0.16);
    mid.tri(
      [left[0], pedimentBase, left[1]],
      [right[0], pedimentBase, right[1]],
      [apex[0], pedimentTop, apex[1]],
      C.trim,
    );
    facadeQuad(mid, front, center, pedimentBase - 0.34, pedimentBase,
      pedimentW + 0.5, 0.14, C.stone);
    // Óculo genérico no frontão.
    const ocY = pedimentBase + (pedimentTop - pedimentBase) * 0.36;
    const [ocX, ocZ] = facadePoint(front, center, 0.22);
    for (let i = 0; i < 10; i++) {
      const a0 = (i / 10) * Math.PI * 2;
      const a1 = ((i + 1) / 10) * Math.PI * 2;
      mid.tri(
        [ocX, ocY, ocZ],
        [ocX + front.tangent[0] * Math.cos(a0) * 0.55,
         ocY + Math.sin(a0) * 0.55,
         ocZ + front.tangent[1] * Math.cos(a0) * 0.55],
        [ocX + front.tangent[0] * Math.cos(a1) * 0.55,
         ocY + Math.sin(a1) * 0.55,
         ocZ + front.tangent[1] * Math.cos(a1) * 0.55],
        C.glass,
      );
    }
  }

  // Campanário genérico contido: só com planta/altura que o
  // sustentem, recuado para dentro da planta numa quina da frente.
  if (height >= 7 && info.area >= 330 && front.length >= 10) {
    const along = center < front.length / 2
      ? front.length - 2.5
      : 2.5;
    const towerCenter = facadePoint(front, along, -1.75);
    if (pointInPolygon(towerCenter[0], towerCenter[1], building.polygon)) {
      const towerTop = base + height + clamp(height * 0.3, 2.4, 4.2);
      mid.box(towerCenter, front.tangent, front.normal,
        3.3, 3.3, base - 0.4, towerTop, C.trim);
      for (const y of [base + height * 0.45, towerTop - 0.5]) {
        mid.box(towerCenter, front.tangent, front.normal,
          3.52, 3.52, y, y + 0.36, C.stone);
      }
      // Abertura do sino arqueada na face da rua.
      const bellEdge: Edge = {
        a: facadePoint(front, along - 1.65, -1.75),
        b: facadePoint(front, along + 1.65, -1.75),
        length: 3.3, tangent: front.tangent, normal: front.normal,
        mid: towerCenter,
      };
      facadeQuad(mid, bellEdge, 1.65, towerTop - 2.7, towerTop - 1.05,
        1.35, 1.72, C.stone);
      facadeArch(mid, bellEdge, 1.65, towerTop - 1.05, 0.675, 1.72, C.stone);
      facadeQuad(mid, bellEdge, 1.65, towerTop - 2.55, towerTop - 1.15,
        1.0, 1.78, C.dark);
      facadeArch(mid, bellEdge, 1.65, towerTop - 1.15, 0.5, 1.78, C.dark);
      // Cobertura piramidal contida.
      const hw = 2.05;
      const corners: Vec2[] = [
        [towerCenter[0] - front.tangent[0] * hw + front.normal[0] * hw,
         towerCenter[1] - front.tangent[1] * hw + front.normal[1] * hw],
        [towerCenter[0] + front.tangent[0] * hw + front.normal[0] * hw,
         towerCenter[1] + front.tangent[1] * hw + front.normal[1] * hw],
        [towerCenter[0] + front.tangent[0] * hw - front.normal[0] * hw,
         towerCenter[1] + front.tangent[1] * hw - front.normal[1] * hw],
        [towerCenter[0] - front.tangent[0] * hw - front.normal[0] * hw,
         towerCenter[1] - front.tangent[1] * hw - front.normal[1] * hw],
      ];
      const apexY = towerTop + 1.7;
      for (let i = 0; i < 4; i++) {
        const a = corners[i];
        const b = corners[(i + 1) % 4];
        mid.tri(
          [a[0], towerTop, a[1]], [b[0], towerTop, b[1]],
          [towerCenter[0], apexY, towerCenter[1]],
          C.roof,
        );
      }
      if (christian) {
        addCross(mid, towerCenter, front, apexY, 1.25);
      }
    }
  } else if (christian && pedimentTop > pedimentBase + 0.5) {
    const apex = facadePoint(front, center, 0.16);
    addCross(mid, apex, front, pedimentTop, 1.05);
  }

  fenceAlongFront(detail, ctx, front, center, portalW * 0.85, base);
}

function addCross(
  builder: GeoBuilder, at: Vec2, front: Edge, yBase: number, size: number,
): void {
  builder.box(at, front.tangent, front.normal,
    0.14, 0.14, yBase, yBase + size, C.trim);
  builder.box(at, front.tangent, front.normal,
    size * 0.6, 0.14, yBase + size * 0.56, yBase + size * 0.56 + 0.14, C.trim);
}

/** Escola/colégio/hospital/clube pequeno: entrada institucional. */
function buildInstitutional(
  mid: GeoBuilder, detail: GeoBuilder, ctx: Context, mark: Landmark,
): void {
  const building = mark.building!;
  const base = building.base;
  const height = Math.max(building.height, 3.6);
  const front = frontEdge(ctx, building);
  if (!front) return;
  const entryW = clamp(front.length * 0.3, 2.6, 3.8); // Refino 54: sem vidro gigante
  const center = entranceAlong(front, mark.poi, entryW / 2);
  const tone = PANEL_TONES[
    Math.floor(seeded(building.id, 31) * PANEL_TONES.length)
  ];

  // Pórtico/painel liso sem texto nem logotipo, rente à fachada.
  const portalH = clamp(height * 0.62, 3.5, 5.6);
  facadeQuad(mid, front, center, base, base + portalH,
    entryW + 1.1, 0.1, C.concrete);
  facadeQuad(mid, front, center, base + portalH - 1.05, base + portalH - 0.12,
    entryW + 0.55, 0.18, tone);
  // Portas de vidro genéricas com montantes.
  facadeQuad(mid, front, center, base + 0.04, base + portalH - 1.2,
    entryW - 0.7, 0.17, C.glass);
  const mullions = Math.min(6, Math.max(2, Math.floor(entryW / 1.7)));
  for (let i = 0; i <= mullions; i++) {
    const along = center - (entryW - 0.7) / 2 +
      ((entryW - 0.7) * i) / mullions;
    facadeQuad(mid, front, along, base + 0.04, base + portalH - 1.2,
      0.09, 0.22, C.metal);
  }
  // Pilastras institucionais ao longo da frente (ritmo, não cópia).
  const pilasters = Math.min(9, Math.floor(front.length / 6.5));
  for (let i = 0; i <= pilasters; i++) {
    const along = 0.7 + ((front.length - 1.4) * i) / Math.max(1, pilasters);
    if (Math.abs(along - center) < entryW * 0.62) continue;
    facadeQuad(detail, front, along, base + 0.35,
      base + Math.min(height - 0.5, portalH + 1.6), 0.42, 0.08, C.trim);
  }

  // Marquise/pilares/rampa só com recuo comprovado.
  const clearance = edgeClearance(
    ctx, front,
    Math.max(0, center - entryW / 2),
    Math.min(front.length, center + entryW / 2),
  );
  if (clearance >= 1.15) {
    const depth = Math.min(2.9, clearance - 0.5);
    const canopyCenter = facadePoint(front, center, depth / 2);
    mid.box(canopyCenter, front.tangent, front.normal,
      entryW + 1.8, depth, base + portalH + 0.08, base + portalH + 0.3,
      C.canopy);
    if (depth >= 1.7) {
      for (const side of [-entryW / 2 - 0.55, entryW / 2 + 0.55]) {
        const pillar = facadePoint(front, center + side, depth - 0.32);
        detail.cylinder(pillar[0], pillar[1], 0.13,
          base, base + portalH + 0.08, 6, C.metal);
      }
    }
    if (clearance >= 1.9) {
      // Rampa/plataforma de acesso contida no recuo.
      const rampDepth = Math.min(2.1, clearance - 0.6);
      const rampCenter = facadePoint(front, center, rampDepth / 2);
      detail.box(rampCenter, front.tangent, front.normal,
        entryW * 0.72, rampDepth, base - 0.34, base + 0.1, C.concrete);
    }
  }

  fenceAlongFront(detail, ctx, front, center, entryW * 0.62, base);

  // Bicicletário e banco genéricos, só dentro do recuo da frente.
  if (clearance >= 3.1 && front.length >= 13) {
    const offset = Math.min(2.2, clearance - 1.0);
    const rackAlong = clamp(
      center + entryW * 0.95, 3.2, front.length - 3.2,
    );
    for (let i = 0; i < 3; i++) {
      const point = facadePoint(front, rackAlong + (i - 1) * 0.85, offset);
      if (ctx.roadClearanceBelow(point[0], point[1], 0.9)) continue;
      detail.box(point, front.tangent, front.normal,
        0.07, 0.07, base, base + 0.78, C.metal);
      detail.box(point, front.normal, front.tangent,
        0.72, 0.07, base + 0.72, base + 0.79, C.metal);
    }
    const benchAlong = clamp(
      center - entryW * 0.95, 2.4, front.length - 2.4,
    );
    const benchPoint = facadePoint(front, benchAlong, offset);
    if (!ctx.roadClearanceBelow(benchPoint[0], benchPoint[1], 1.25)) {
      bench(detail, ctx, benchPoint[0], benchPoint[1],
        ctx.heightAt(benchPoint[0], benchPoint[1]) + 0.24, front.normal);
    }
  }
}

// ---------------------------------------------------------------------------
// Praça/parque
// ---------------------------------------------------------------------------

function interiorCandidates(
  ctx: Context, area: LandmarkArea, info: PolyInfo,
): { point: Vec2; edgeDist: number }[] {
  const [minX, minZ, maxX, maxZ] = info.bbox;
  const span = Math.max(maxX - minX, maxZ - minZ);
  const step = Math.max(3, span / 14);
  const candidates: { point: Vec2; edgeDist: number; score: number }[] = [];
  let fallback: Vec2 | null = null;
  let fallbackEdge = -1;
  for (let x = minX + step / 2; x < maxX; x += step) {
    for (let z = minZ + step / 2; z < maxZ; z += step) {
      if (!pointInPolygon(x, z, area.polygon)) continue;
      let edgeDist2 = Infinity;
      for (const edge of info.edges) {
        edgeDist2 = Math.min(
          edgeDist2, segmentDist2(x, z, edge.a, edge.b),
        );
      }
      const edgeDist = Math.sqrt(edgeDist2);
      if (edgeDist > fallbackEdge) {
        fallbackEdge = edgeDist;
        fallback = [x, z];
      }
      if (ctx.roadClearanceBelow(x, z, 0.6) ||
          ctx.buildingClearanceBelow(x, z, 1.0)) continue;
      const score = Math.min(edgeDist, 26) -
        Math.hypot(x - info.centroid[0], z - info.centroid[1]) * 0.12;
      candidates.push({ point: [x, z], edgeDist, score });
    }
  }
  if (!candidates.length) {
    // Sem ponto limpo de via/prédio: o ponto mais interior do
    // polígono ainda ancora caminho/mobiliário recortados; praça
    // pavimentada continua exigindo anel limpo e não nasce aqui.
    if (fallback) return [{ point: fallback, edgeDist: fallbackEdge }];
    if (pointInPolygon(info.centroid[0], info.centroid[1], area.polygon)) {
      return [{ point: info.centroid, edgeDist: 0 }];
    }
    return [{ point: area.polygon[0], edgeDist: 0 }];
  }
  // Melhores centros primeiro, afastados entre si: a praça
  // pavimentada tenta alguns centros antes de desistir (polígono
  // recortado por via pode reprovar o anel num centro e aprovar
  // em outro).
  candidates.sort((a, b) => b.score - a.score);
  const picked: { point: Vec2; edgeDist: number }[] = [];
  for (const candidate of candidates) {
    if (picked.some((other) =>
      Math.hypot(other.point[0] - candidate.point[0],
        other.point[1] - candidate.point[1]) < step * 1.6)) {
      continue;
    }
    picked.push({ point: candidate.point, edgeDist: candidate.edgeDist });
    if (picked.length >= 5) break;
  }
  return picked;
}

function buildPark(
  mid: GeoBuilder, detail: GeoBuilder, ctx: Context, mark: Landmark,
): void {
  const area = mark.area!;
  const info = ctx.info(area.polygon);
  const candidates = interiorCandidates(ctx, area, info);
  let center = candidates[0].point;
  let edgeDist = candidates[0].edgeDist;
  const groundAt = (x: number, z: number): number => ctx.heightAt(x, z) + 0.34;
  // Refino 58: a saia vertical do Refino 57 fechava o vão, mas
  // na tela lia como vão: parede de 0,61 m em sombra própria
  // (sol das 10h a 65,7°, normal horizontal virada p/ longe do
  // sol na frente do adro do Alto da Sé; raycast do pouso:
  // 0,276% dos pixels, 5,9× o topo visível, sombra projetada
  // no gramado 0,000%). O fechamento agora é talude gramado
  // inclinado p/ fora (normal inclinada pega sol/hemisfério e
  // a cor casa com o gramado), pé enterrado a heightAt−0,28
  // como a saia. Sem espaço p/ o talude (polígono/via/prédio),
  // encolhe o avanço e, no limite, volta à parede — caiada
  // (trim), p/ ler como arrimo intencional e não como sombra.
  const bankEdge = (
    a: [number, number, number], b: [number, number, number],
    outA: Vec2, outB: Vec2, widths: number[],
  ): void => {
    for (const width of widths) {
      const fa: Vec2 = [a[0] + outA[0] * width, a[2] + outA[1] * width];
      const fb: Vec2 = [b[0] + outB[0] * width, b[2] + outB[1] * width];
      // Pé pode passar até 0,6 m da borda do polígono (talude
      // gramado sobre gramado vizinho, mesmo recuo tolerado no
      // gradil); via/prédio seguem veto duro.
      const footOk = ([x, z]: Vec2): boolean =>
        polygonDistance(x, z, area.polygon) <= 0.6 &&
        !ctx.roadClearanceBelow(x, z, 0.15) &&
        !ctx.buildingClearanceBelow(x, z, 0.4);
      if (!footOk(fa) || !footOk(fb)) continue;
      mid.quad(
        a, b,
        [fb[0], ctx.heightAt(fb[0], fb[1]) - 0.28, fb[1]],
        [fa[0], ctx.heightAt(fa[0], fa[1]) - 0.28, fa[1]],
        C.grassBank,
      );
      return;
    }
    mid.quad(
      a, b,
      [b[0], ctx.heightAt(b[0], b[2]) - 0.28, b[2]],
      [a[0], ctx.heightAt(a[0], a[2]) - 0.28, a[2]],
      C.trim,
    );
  };
  const large = info.area > 12000;
  const wantPlaza = mark.named || !large;

  // Praça pavimentada central só se couber inteira no polígono,
  // fora de via e de prédio (amostragem do anel).
  let plaza = 0;
  for (const candidate of wantPlaza ? candidates : []) {
    const plazaRadius = clamp(
      Math.min(candidate.edgeDist * 0.6,
        Math.sqrt(info.area / Math.PI) * 0.44),
      0, 16,
    );
    if (plazaRadius < 2.6) continue;
    center = candidate.point;
    edgeDist = candidate.edgeDist;
    const [minX, minZ, maxX, maxZ] = info.bbox;
    const ratio = clamp((maxX - minX) / Math.max(1, maxZ - minZ), 0.6, 1.65);
    const segments = 28;
    // Encolhe até caber: praça estreita/recortada por via ganha
    // núcleo pavimentado menor em vez de nenhum.
    let ring: Vec2[] = [];
    for (const shrink of [1, 0.8, 0.62, 0.48]) {
      const radius = plazaRadius * shrink;
      if (radius < 2.2) break;
      const rx = radius * Math.sqrt(ratio);
      const rz = radius / Math.sqrt(ratio);
      ring = [];
      let fits = true;
      for (let i = 0; i < segments; i++) {
        const angle = (i / segments) * Math.PI * 2;
        const x = center[0] + Math.cos(angle) * rx;
        const z = center[1] + Math.sin(angle) * rz;
        ring.push([x, z]);
        if (!pointInPolygon(x, z, area.polygon) ||
            ctx.roadClearanceBelow(x, z, 0.35) ||
            ctx.buildingClearanceBelow(x, z, 0.8)) {
          fits = false;
          break;
        }
      }
      if (fits) {
        plaza = radius;
        break;
      }
    }
    if (plaza > 0) {
      // Refino 57: o leque centro→anel (triângulo de até ~8 m
      // sobre encosta, ex. adro do Alto da Sé: disco de 3,5 m de
      // desnível) lia como laje inclinada flutuando sobre o
      // gramado — o plano do triângulo ficava até 0,43 m acima
      // da malha do gramado e a borda sul não tinha fechamento,
      // só sombra (vão escuro sob a borda). Agora o disco é
      // anéis concêntricos assentados no terreno (passo ≤2,6 m
      // onde há desnível; praça plana segue leque simples) e a
      // borda ganha saia de arrimo até abaixo do gramado, como
      // o meio-fio/mureta de um terraço contido.
      const ringHeights = ring.map(([x, z]) => ctx.heightAt(x, z));
      const relief = Math.max(...ringHeights) -
        Math.min(...ringHeights);
      const rings = relief > 0.8
        ? clamp(Math.ceil(plaza / 2.6), 2, 4) : 1;
      const ringPoint = (i: number, f: number):
        [number, number, number] => {
        const a = ring[i % segments];
        const x = center[0] + (a[0] - center[0]) * f;
        const z = center[1] + (a[1] - center[1]) * f;
        return [x, groundAt(x, z), z];
      };
      for (let i = 0; i < segments; i++) {
        const color = i % 2 ? C.paved : C.path;
        mid.tri(
          [center[0], groundAt(center[0], center[1]), center[1]],
          ringPoint(i, 1 / rings), ringPoint(i + 1, 1 / rings),
          color,
        );
        for (let r = 1; r < rings; r++) {
          mid.quad(
            ringPoint(i, r / rings), ringPoint(i, (r + 1) / rings),
            ringPoint(i + 1, (r + 1) / rings),
            ringPoint(i + 1, r / rings), color,
          );
        }
        const a = ring[i];
        const b = ring[(i + 1) % segments];
        // Meio-fio da praça.
        const shrink = 0.94;
        const ai: Vec2 = [
          center[0] + (a[0] - center[0]) * shrink,
          center[1] + (a[1] - center[1]) * shrink,
        ];
        const bi: Vec2 = [
          center[0] + (b[0] - center[0]) * shrink,
          center[1] + (b[1] - center[1]) * shrink,
        ];
        mid.quad(
          [ai[0], groundAt(ai[0], ai[1]) + 0.015, ai[1]],
          [bi[0], groundAt(bi[0], bi[1]) + 0.015, bi[1]],
          [b[0], groundAt(b[0], b[1]) + 0.015, b[1]],
          [a[0], groundAt(a[0], a[1]) + 0.015, a[1]],
          C.pavedEdge,
        );
        // Fechamento da borda (57: saia vertical; 58: talude
        // gramado p/ fora, ver bankEdge): do meio-fio até o pé
        // enterrado 0,28 m abaixo do terreno, sem vão sob a laje
        // e sem banda escura lendo como vão.
        const outA: Vec2 = [a[0] - center[0], a[1] - center[1]];
        const outB: Vec2 = [b[0] - center[0], b[1] - center[1]];
        const lenA = Math.hypot(outA[0], outA[1]) || 1;
        const lenB = Math.hypot(outB[0], outB[1]) || 1;
        bankEdge(
          [a[0], groundAt(a[0], a[1]) + 0.015, a[1]],
          [b[0], groundAt(b[0], b[1]) + 0.015, b[1]],
          [outA[0] / lenA, outA[1] / lenA],
          [outB[0] / lenB, outB[1] / lenB],
          [1.4, 0.95, 0.55],
        );
      }
      break;
    }
  }
  if (plaza === 0) {
    center = candidates[0].point;
    edgeDist = candidates[0].edgeDist;
  }

  // Caminhos do centro até perto da borda, recortados trecho a
  // trecho pelo polígono/via/prédio — caminho nunca invade rua.
  const pathDirs: Vec2[] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const openings: Vec2[] = [];
  const pathWidth = clamp(Math.sqrt(info.area) * 0.045, 1.7, 3.0);
  for (const dir of pathDirs) {
    if (info.area < 900 && (dir[0] !== 0) !== (info.bbox[2] - info.bbox[0] >
        info.bbox[3] - info.bbox[1])) {
      continue; // praça pequena: só o eixo maior
    }
    const tangent: Vec2 = [-dir[1], dir[0]];
    let travelled = plaza > 0 ? plaza * 0.82 : 0;
    let lastPoint: Vec2 | null = null;
    // Aresta de topo do fim do último trecho (p/ o fechamento
    // da ponta casar vértice a vértice, sem T-junction).
    let endEdge: [number, number, number][] | null = null;
    for (let stepCount = 0; stepCount < 26; stepCount++) {
      const from = travelled;
      const to = travelled + 4;
      const mx = center[0] + dir[0] * ((from + to) / 2);
      const mz = center[1] + dir[1] * ((from + to) / 2);
      if (!pointInPolygon(mx, mz, area.polygon) ||
          ctx.roadClearanceBelow(mx, mz, 0.25) ||
          ctx.buildingClearanceBelow(mx, mz, 0.7)) {
        break;
      }
      const corners: Vec2[] = [
        [center[0] + dir[0] * from - tangent[0] * pathWidth / 2,
         center[1] + dir[1] * from - tangent[1] * pathWidth / 2],
        [center[0] + dir[0] * from + tangent[0] * pathWidth / 2,
         center[1] + dir[1] * from + tangent[1] * pathWidth / 2],
        [center[0] + dir[0] * to + tangent[0] * pathWidth / 2,
         center[1] + dir[1] * to + tangent[1] * pathWidth / 2],
        [center[0] + dir[0] * to - tangent[0] * pathWidth / 2,
         center[1] + dir[1] * to - tangent[1] * pathWidth / 2],
      ];
      if (corners.some(([x, z]) =>
        !pointInPolygon(x, z, area.polygon) ||
        ctx.roadClearanceBelow(x, z, 0.1))) {
        break;
      }
      // Refino 57: quad único de 4 m sobre encosta/curvatura
      // (caminho leste do adro do Alto da Sé) ficava até 0,86 m
      // acima da malha do gramado, sem fechamento lateral — a
      // cunha flutuante do screenshot. Trecho com desnível ou
      // curvatura subdivide em células de ~2 m assentadas no
      // terreno. Refino 58: o fechamento lateral é talude
      // gramado (bankEdge) em todo trecho, inclusive o plano —
      // trecho plano sem fechamento expunha a borda onde a
      // malha do gramado mergulha sob o bilinear, e a saia
      // vertical lia como vão escuro (ver bankEdge).
      const cornerY = corners.map(([x, z]) => groundAt(x, z) - 0.012);
      const relief = Math.max(...cornerY) - Math.min(...cornerY);
      const deviation = Math.abs(
        groundAt(mx, mz) - 0.012 -
        cornerY.reduce((s, y) => s + y, 0) / 4);
      if (relief <= 0.45 && deviation <= 0.14) {
        mid.quad(
          [corners[0][0], cornerY[0], corners[0][1]],
          [corners[1][0], cornerY[1], corners[1][1]],
          [corners[2][0], cornerY[2], corners[2][1]],
          [corners[3][0], cornerY[3], corners[3][1]],
          C.path,
        );
        bankEdge(
          [corners[0][0], cornerY[0], corners[0][1]],
          [corners[3][0], cornerY[3], corners[3][1]],
          [-tangent[0], -tangent[1]], [-tangent[0], -tangent[1]],
          [1.2, 0.8, 0.45],
        );
        bankEdge(
          [corners[1][0], cornerY[1], corners[1][1]],
          [corners[2][0], cornerY[2], corners[2][1]],
          tangent, tangent,
          [1.2, 0.8, 0.45],
        );
        endEdge = [
          [corners[3][0], cornerY[3], corners[3][1]],
          [corners[2][0], cornerY[2], corners[2][1]],
        ];
      } else {
        const gridPoint = (u: number, v: number):
          [number, number, number] => {
          // u ao longo (from→to), v transversal (corners 0→1)
          const x = center[0] + dir[0] * (from + (to - from) * u) +
            tangent[0] * pathWidth * (v - 0.5);
          const z = center[1] + dir[1] * (from + (to - from) * u) +
            tangent[1] * pathWidth * (v - 0.5);
          return [x, groundAt(x, z) - 0.012, z];
        };
        for (let iu = 0; iu < 2; iu++)
          for (let iv = 0; iv < 2; iv++)
            mid.quad(
              gridPoint(iu / 2, iv / 2), gridPoint(iu / 2, (iv + 1) / 2),
              gridPoint((iu + 1) / 2, (iv + 1) / 2),
              gridPoint((iu + 1) / 2, iv / 2), C.path,
            );
        for (const v of [0, 1])
          for (let iu = 0; iu < 2; iu++) {
            const out: Vec2 = v === 0
              ? [-tangent[0], -tangent[1]] : tangent;
            bankEdge(
              gridPoint(iu / 2, v), gridPoint((iu + 1) / 2, v),
              out, out, [1.2, 0.8, 0.45],
            );
          }
        endEdge = [gridPoint(1, 0), gridPoint(1, 0.5), gridPoint(1, 1)];
      }
      travelled = to;
      lastPoint = [mx, mz];
    }
    // Refino 58: ponta do caminho sem fechamento de topo era a
    // cunha terminando sobre o gramado (ponta leste do adro:
    // aresta livre com vão de 0,43 m sobre a malha). A ponta
    // ganha o mesmo talude gramado p/ a frente; sem espaço,
    // parede caiada fecha a cunha.
    if (lastPoint && endEdge) {
      for (let i = 0; i < endEdge.length - 1; i++) {
        bankEdge(
          endEdge[i], endEdge[i + 1], dir, dir, [1.6, 1.1, 0.6],
        );
      }
    }
    if (lastPoint && travelled > plaza + 5) openings.push(lastPoint);
  }

  // Bancos e luminárias ao redor da praça/caminhos, com folga.
  const furniture = clamp(Math.round(Math.sqrt(info.area) / 11), 3, 8);
  for (let i = 0; i < furniture; i++) {
    const angle = (i / furniture) * Math.PI * 2 + 0.4;
    const baseRadius = plaza > 0 ? plaza + 2.1 : clamp(edgeDist * 0.55, 4, 13);
    let x = center[0];
    let z = center[1];
    let placed = false;
    for (const radius of [baseRadius, baseRadius * 0.62, 2.6]) {
      x = center[0] + Math.cos(angle) * radius;
      z = center[1] + Math.sin(angle) * radius;
      if (pointInPolygon(x, z, area.polygon) &&
          !ctx.roadClearanceBelow(x, z, 1.25) &&
          !ctx.buildingClearanceBelow(x, z, 1.1)) {
        placed = true;
        break;
      }
    }
    if (!placed) continue;
    const towardCenter: Vec2 = [-Math.cos(angle), -Math.sin(angle)];
    if (i % 2 === 0) {
      bench(detail, ctx, x, z, ctx.heightAt(x, z) + 0.32, towardCenter);
    } else {
      lamp(detail, ctx, x, z, ctx.heightAt(x, z) + 0.3, towardCenter);
    }
  }

  // Gradil/mureta recuados 0,55 m da borda do polígono, com
  // aberturas onde os caminhos chegam; trecho sobre via/prédio
  // simplesmente não nasce.
  if (info.area >= 260) {
    const perimeter = info.edges.reduce((sum, edge) => sum + edge.length, 0);
    const maxSegments = large ? 72 : 52;
    const stepLen = Math.max(3.2, perimeter / maxSegments);
    let segments = 0;
    for (const edge of info.edges) {
      const pieces = Math.max(1, Math.round(edge.length / stepLen));
      for (let i = 0; i < pieces && segments < maxSegments; i++) {
        const from = (edge.length * i) / pieces;
        const to = (edge.length * (i + 1)) / pieces;
        const insetNormal: Vec2 = [-edge.normal[0], -edge.normal[1]];
        // Recuo de 0,55 m; se a via nominal ainda cobre o trecho,
        // recua 1,2 m para dentro do polígono antes de desistir.
        let a: Vec2 | null = null;
        let b: Vec2 | null = null;
        for (const inset of [0.55, 1.2]) {
          const candidateA: Vec2 = [
            edge.a[0] + edge.tangent[0] * from + insetNormal[0] * inset,
            edge.a[1] + edge.tangent[1] * from + insetNormal[1] * inset,
          ];
          const candidateB: Vec2 = [
            edge.a[0] + edge.tangent[0] * to + insetNormal[0] * inset,
            edge.a[1] + edge.tangent[1] * to + insetNormal[1] * inset,
          ];
          const mx = (candidateA[0] + candidateB[0]) / 2;
          const mz = (candidateA[1] + candidateB[1]) / 2;
          // Meio E extremos: trecho longo de parque grande pode
          // cruzar uma via transversal com o meio ainda limpo.
          const clearPoint = ([x, z]: Vec2): boolean =>
            // Extremo em quina côncava pode cair até 0,55 m fora
            // do polígono pelo recuo; mais que isso não nasce.
            polygonDistance(x, z, area.polygon) <= 0.55 &&
            !ctx.roadClearanceBelow(x, z, 0.4) &&
            !ctx.buildingClearanceBelow(x, z, 0.8);
          if (clearPoint([mx, mz]) && clearPoint(candidateA) &&
              clearPoint(candidateB)) {
            a = candidateA;
            b = candidateB;
            break;
          }
        }
        if (!a || !b) continue;
        const mx = (a[0] + b[0]) / 2;
        const mz = (a[1] + b[1]) / 2;
        if (openings.some(([ox, oz]) =>
          Math.hypot(mx - ox, mz - oz) < 4.6)) {
          continue;
        }
        const groundA = ctx.heightAt(a[0], a[1]) + 0.3;
        const groundB = ctx.heightAt(b[0], b[1]) + 0.3;
        // Mureta (faixa vertical dupla face) + trilho + poste
        // esparso. Refino 58: pé enterrado a heightAt−0,28
        // (ground−0,58); a heightAt+0,05 o fundo ficava até
        // 0,24 m acima da malha do gramado no meio do trecho.
        detail.quad(
          [a[0], groundA - 0.58, a[1]], [b[0], groundB - 0.58, b[1]],
          [b[0], groundB + 0.42, b[1]], [a[0], groundA + 0.42, a[1]],
          C.wallLow,
        );
        ctx.colliders.push({
          id: `praca-gradil:${a[0].toFixed(1)},${a[1].toFixed(1)}-${b[0].toFixed(1)},${b[1].toFixed(1)}`,
          shape: "segment", kind: "grade", x: a[0], z: a[1],
          bx: b[0], bz: b[1], radius: 0.07,
          minY: Math.min(groundA, groundB) - 0.58,
          maxY: Math.max(groundA, groundB) + 1.1, restitution: 0.04,
        });
        detail.quad(
          [a[0], groundA + 1.02, a[1]], [b[0], groundB + 1.02, b[1]],
          [b[0], groundB + 1.1, b[1]], [a[0], groundA + 1.1, a[1]],
          C.metal,
        );
        if (segments % 2 === 0) {
          detail.box(a, edge.tangent, edge.normal, 0.09, 0.09,
            groundA - 0.1, groundA + 1.12, C.metal);
        }
        segments++;
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Planejamento: associação POI ↔ planta/área, dedupe, lotes por tile
// ---------------------------------------------------------------------------

const KIND_RANK: Record<LandmarkKind, number> = {
  stadium: 0, worship: 1, hospital: 2, school: 3, club: 4, park: 5,
};

export function createLandmarkPlanner(
  world: LandmarkWorld,
  heightAt: HeightAt,
  focus: Vec2,
): LandmarkPlanner {
  const stats: LandmarkStats = {
    planned: emptyCounts(),
    built: emptyCounts(),
    skipped: {},
    dedupedPois: 0,
    dedupedBuildings: 0,
    batchesPlanned: 0,
    batchesBuilt: 0,
    estimatedTriangles: 0,
    midTriangles: 0,
    detailTriangles: 0,
    estimatedDraws: 0,
    caps: LANDMARK_CAPS,
  };
  let planned = false;

  const skip = (reason: string): void => {
    stats.skipped[reason] = (stats.skipped[reason] ?? 0) + 1;
  };

  const plan = (): LandmarkJob[] => {
    if (planned) return [];
    planned = true;
    const ctx = new Context(world, heightAt);
    const marks: Landmark[] = [];
    const usedBuildings = new Map<number, LandmarkKind>();

    const relevant = world.pois.filter((poi) =>
      ["stadium", "sports_centre", "place_of_worship",
       "school", "college", "hospital", "park"].includes(poi.category ?? ""));

    // Dedupe de POI: mesmo nome normalizado perto um do outro
    // (ex.: Largo da Encruzilhada e praças duplicadas no OSM).
    const deduped: LandmarkPlace[] = [];
    for (const poi of relevant) {
      const name = normalizeName(poi.name);
      const duplicate = deduped.some((other) =>
        other.category === poi.category &&
        normalizeName(other.name) === name &&
        Math.hypot(other.x - poi.x, other.z - poi.z) < 95);
      if (duplicate) {
        stats.dedupedPois++;
        continue;
      }
      deduped.push(poi);
    }

    const addBuildingMark = (
      kind: LandmarkKind, building: Building, poi: LandmarkPlace | null,
    ): boolean => {
      if (stats.planned[kind] >= LANDMARK_CAPS.perKind[kind]) {
        skip(`${kind}Cap`);
        return false;
      }
      const existing = usedBuildings.get(building.id);
      if (existing) {
        // Mesmo prédio, dois POIs (ex.: clube + estádio, duas
        // escolas no mesmo bloco): um marco só, o de maior rank.
        stats.dedupedBuildings++;
        if (KIND_RANK[kind] < KIND_RANK[existing]) {
          const index = marks.findIndex(
            (mark) => mark.building?.id === building.id,
          );
          if (index >= 0) {
            stats.planned[marks[index].kind]--;
            marks.splice(index, 1);
            usedBuildings.delete(building.id);
          } else {
            return false;
          }
        } else {
          return false;
        }
      }
      usedBuildings.set(building.id, kind);
      stats.planned[kind]++;
      marks.push({
        kind,
        anchor: ctx.info(building.polygon).centroid,
        building,
        area: null,
        poi,
        named: Boolean(poi?.name ?? building.name),
      });
      return true;
    };

    // POIs de prédio: associação forte ou nada — colar entrada de
    // escola na casa vizinha porque o POI caiu a 50 m dela seria
    // inventar fachada no imóvel errado.
    for (const poi of deduped) {
      const category = poi.category ?? "";
      if (category === "park") continue;
      const near = ctx.nearestBuilding(poi.x, poi.z, 80);
      const building = near?.building ?? null;
      const dist = near?.dist ?? Infinity;
      const area = building ? ctx.info(building.polygon).area : 0;
      const typed = building !== null && [
        "school", "hospital", "public", "university", "college", "stadium",
      ].includes(building.kind);

      if (category === "stadium" || category === "sports_centre") {
        if (!building || dist > 15 || area < 160) {
          skip("sportsNoPlant");
          continue;
        }
        const kind: LandmarkKind =
          building.kind === "stadium" || area >= 3000 ? "stadium" : "club";
        addBuildingMark(kind, building, poi);
        continue;
      }
      if (category === "place_of_worship") {
        if (!building ||
            !(dist === 0 || (dist <= 15 && area >= 250) ||
              (dist <= 8 && area >= 100))) {
          skip("worshipNoPlant");
          continue;
        }
        if (building.kind === "church") {
          // Igreja kind=church já recebe torre/portal em buildings.ts.
          skip("worshipChurchKind");
          continue;
        }
        addBuildingMark("worship", building, poi);
        continue;
      }
      // school / college / hospital
      const kind: LandmarkKind = category === "hospital" ? "hospital" : "school";
      const strong = building !== null && (
        dist === 0 ||
        (dist <= 15 && area >= 250) ||
        (dist <= 35 && typed) ||
        (dist <= 10 && area >= 180)
      );
      if (!strong || !building) {
        skip(`${kind}NoPlant`);
        continue;
      }
      addBuildingMark(kind, building, poi);
    }

    // Prédios tipados escola/hospital sem POI: um marco por
    // conjunto (cluster de alas), na ala voltada à rua — não uma
    // entrada por ala do mesmo campus.
    for (const kind of ["school", "hospital"] as const) {
      const typedBuildings = world.buildings.filter((building) =>
        building.kind === kind &&
        ctx.info(building.polygon).area >= 250);
      const parent = new Map<number, number>();
      const find = (id: number): number => {
        let root = id;
        while (parent.get(root) !== root) root = parent.get(root)!;
        return root;
      };
      for (const building of typedBuildings) parent.set(building.id, building.id);
      for (let i = 0; i < typedBuildings.length; i++) {
        for (let j = i + 1; j < typedBuildings.length; j++) {
          const a = ctx.info(typedBuildings[i].polygon).centroid;
          const b = ctx.info(typedBuildings[j].polygon).centroid;
          if (Math.hypot(a[0] - b[0], a[1] - b[1]) <= 78) {
            parent.set(find(typedBuildings[i].id), find(typedBuildings[j].id));
          }
        }
      }
      const clusters = new Map<number, Building[]>();
      for (const building of typedBuildings) {
        const root = find(building.id);
        const list = clusters.get(root) ?? [];
        list.push(building);
        clusters.set(root, list);
      }
      for (const cluster of clusters.values()) {
        if (cluster.some((building) => usedBuildings.has(building.id))) {
          continue;
        }
        const candidate = [...cluster].sort((a, b) => {
          const frontA = frontEdge(ctx, a);
          const frontB = frontEdge(ctx, b);
          const clearA = frontA
            ? ctx.roadClearance(frontA.mid[0], frontA.mid[1]) : 99;
          const clearB = frontB
            ? ctx.roadClearance(frontB.mid[0], frontB.mid[1]) : 99;
          return clearA - clearB ||
            ctx.info(b.polygon).area - ctx.info(a.polygon).area;
        })[0];
        if (candidate && addBuildingMark(kind, candidate, null)) {
          stats.skipped[`${kind}BuildingKindOnly`] =
            (stats.skipped[`${kind}BuildingKindOnly`] ?? 0) + 1;
        }
      }
    }

    // Praças/parques: polígono de área manda; POI de praça só
    // confirma nome/prioridade e é deduplicado acima. POI sem
    // polígono não vira praça inventada.
    const parkPois = deduped.filter((poi) => poi.category === "park");
    const namedAreas = new Set<LandmarkArea>();
    for (const poi of parkPois) {
      const near = ctx.nearestParkArea(poi.x, poi.z, 24);
      if (near) namedAreas.add(near.area);
      else skip("parkPoiNoPolygon");
    }
    for (const area of world.areas) {
      if (area.kind !== "park" && area.kind !== "garden") continue;
      const info = ctx.info(area.polygon);
      const width = info.bbox[2] - info.bbox[0];
      const depth = info.bbox[3] - info.bbox[1];
      if (info.area < 180 || Math.min(width, depth) < 5) {
        skip("parkTooSmall");
        continue;
      }
      if (stats.planned.park >= LANDMARK_CAPS.perKind.park) {
        skip("parkCap");
        continue;
      }
      stats.planned.park++;
      marks.push({
        kind: "park",
        anchor: info.centroid,
        building: null,
        area,
        poi: null,
        named: Boolean(area.name) || namedAreas.has(area),
      });
    }

    // Lotes por tile de 256 m, ordenados pela distância ao foco.
    const batches = new Map<string, Landmark[]>();
    for (const mark of marks) {
      const key = `${Math.floor(mark.anchor[0] / TILE)},${Math.floor(mark.anchor[1] / TILE)}`;
      const list = batches.get(key) ?? [];
      list.push(mark);
      batches.set(key, list);
    }
    stats.batchesPlanned = batches.size;

    const jobs: LandmarkJob[] = [];
    for (const list of batches.values()) {
      const sorted = [...list].sort(
        (a, b) => KIND_RANK[a.kind] - KIND_RANK[b.kind],
      );
      const distance = Math.min(...sorted.map((mark) =>
        Math.hypot(mark.anchor[0] - focus[0], mark.anchor[1] - focus[1])));
      const counts = emptyCounts();
      for (const mark of sorted) counts[mark.kind]++;
      let built = false;
      jobs.push({
        distance,
        anchor: sorted[0].anchor,
        counts,
        build: (): THREE.Group => {
          const group = new THREE.Group();
          group.name = "landmarks";
          if (built) return group;
          built = true;
          const mid = new GeoBuilder();
          const detail = new GeoBuilder();
          ctx.colliders = [];
          const batchCounts = emptyCounts();
          for (const mark of sorted) {
            if (stats.estimatedTriangles >= LANDMARK_CAPS.globalTris) {
              skip("globalCap");
              continue;
            }
            if (mid.triangles + detail.triangles >=
                LANDMARK_CAPS.perBatchTris) {
              skip("batchCap");
              continue;
            }
            const midSnap = mid.snapshot();
            const detailSnap = detail.snapshot();
            const colliderSnap = ctx.colliders.length;
            const before = mid.triangles + detail.triangles;
            try {
              if (mark.kind === "stadium") buildStadium(mid, detail, ctx, mark);
              else if (mark.kind === "worship") buildWorship(mid, detail, ctx, mark);
              else if (mark.kind === "park") buildPark(mid, detail, ctx, mark);
              else buildInstitutional(mid, detail, ctx, mark);
            } catch {
              mid.rollback(midSnap);
              detail.rollback(detailSnap);
              ctx.colliders.length = colliderSnap;
              skip("buildError");
              continue;
            }
            const used = mid.triangles + detail.triangles - before;
            if (used > LANDMARK_CAPS.perLandmarkTris[mark.kind]) {
              // Teto por marco é rígido: estourar descarta o marco
              // inteiro em vez de deixar geometria pela metade.
              mid.rollback(midSnap);
              detail.rollback(detailSnap);
              ctx.colliders.length = colliderSnap;
              skip("landmarkCap");
              continue;
            }
            if (used === 0) {
              skip("emptyGeometry");
              continue;
            }
            batchCounts[mark.kind]++;
            stats.built[mark.kind]++;
          }
          const midTris = mid.triangles;
          const detailTris = detail.triangles;
          const midMesh = mid.build(new THREE.MeshStandardMaterial({
            vertexColors: true, roughness: 0.82,
            side: THREE.DoubleSide, envMapIntensity: 0.35,
          }), "landmarks-mid");
          const detailMesh = detail.build(new THREE.MeshStandardMaterial({
            vertexColors: true, roughness: 0.88,
            side: THREE.DoubleSide, envMapIntensity: 0.3,
          }), "landmarks-detail");
          if (midMesh) {
            midMesh.castShadow = true;
            group.add(midMesh);
          }
          if (detailMesh) group.add(detailMesh);
          const batchStats = {
            counts: batchCounts,
            midTriangles: midTris,
            detailTriangles: detailTris,
            estimatedTriangles: midTris + detailTris,
            estimatedDraws: group.children.length,
          };
          group.userData.landmarkStats = batchStats;
          group.userData.physicsColliders = ctx.colliders;
          for (const child of group.children) {
            child.userData.landmarkStats = batchStats;
          }
          stats.batchesBuilt++;
          stats.midTriangles += midTris;
          stats.detailTriangles += detailTris;
          stats.estimatedTriangles += midTris + detailTris;
          stats.estimatedDraws += group.children.length;
          return group;
        },
      });
    }
    jobs.sort((a, b) => a.distance - b.distance);
    return jobs;
  };

  return { stats, plan };
}
