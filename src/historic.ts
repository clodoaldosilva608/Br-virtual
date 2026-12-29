import * as THREE from "three";
import type { Building, Road, Vec2 } from "./buildings";
import type { StaticCollider } from "./physics";
import {
  findHistoricNodes, planHistoricDressing, REFINO19_CAPS,
  type HistoricNode, type HistoricNodeKind,
} from "./historic-core";

/**
 * Refino 19 — adaptador THREE do Centro Histórico (vertical slice).
 * O plano é do núcleo puro (historic-core): nó só onde POI/
 * landmark/via nomeados associam, peça só com recuo comprovado
 * fora de pista e de planta (amostragem ponto a ponto aqui).
 * Tipologia declarada do dossiê do Sítio Histórico: adro/mureta,
 * banca genérica de toldo colorido, placa turística marrom lisa
 * (sem texto inventado), floreira com bougainvillea, palmeira,
 * colunata genérica do mercado, corrimão de ladeira íngreme.
 * Sem marca/logotipo, sem figura copiada, sem cor/fachada real
 * afirmada por imóvel. 2 draws fundidos p/ o slice inteiro,
 * construído em segundo plano (não bloqueia o carregamento cedo).
 */

const C = {
  white: new THREE.Color(0xf2eddf),
  stone: new THREE.Color(0xc9a35c),
  concrete: new THREE.Color(0x9a958a),
  darkStone: new THREE.Color(0x55565a),
  wood: new THREE.Color(0x6b4a33),
  terracotta: new THREE.Color(0xa63d2e),
  bougainvillea: new THREE.Color(0xc94f7c),
  green: new THREE.Color(0x2e5d33),
  greenLight: new THREE.Color(0x4a7a3a),
  trunk: new THREE.Color(0x9a938a),
  signBrown: new THREE.Color(0x5b3a24),
  metal: new THREE.Color(0x3a3f42),
  stallTops: [0x2e6da4, 0x2f7d5b, 0xb84a39, 0xe3a82b]
    .map((hex) => new THREE.Color(hex)),
};

class Fused {
  positions: number[] = [];
  colors: number[] = [];
  indices: number[] = [];
  private vertex = 0;
  get triangles(): number { return this.indices.length / 3; }
  snapshot(): [number, number, number, number] {
    return [this.positions.length, this.colors.length,
      this.indices.length, this.vertex];
  }
  rollback(snap: [number, number, number, number]): void {
    this.positions.length = snap[0];
    this.colors.length = snap[1];
    this.indices.length = snap[2];
    this.vertex = snap[3];
  }
  tri(a: number[], b: number[], c: number[], color: THREE.Color): void {
    for (const p of [a, b, c]) {
      this.positions.push(p[0], p[1], p[2]);
      this.colors.push(color.r, color.g, color.b);
    }
    this.indices.push(this.vertex, this.vertex + 1, this.vertex + 2);
    this.vertex += 3;
  }
  quad(a: number[], b: number[], c: number[], d: number[],
    color: THREE.Color): void {
    this.tri(a, b, c, color);
    this.tri(a, c, d, color);
  }
  /** Caixa orientada (yaw), sem fundo: 10 tris. */
  box(x: number, z: number, yaw: number, halfU: number, halfV: number,
    y0: number, y1: number, color: THREE.Color): void {
    const ux = Math.sin(yaw), uz = Math.cos(yaw);
    const vx = Math.cos(yaw), vz = -Math.sin(yaw);
    const corner = (su: number, sv: number, y: number): number[] => [
      x + ux * su * halfU + vx * sv * halfV, y,
      z + uz * su * halfU + vz * sv * halfV,
    ];
    const f = [corner(-1, 1, y0), corner(1, 1, y0),
      corner(1, 1, y1), corner(-1, 1, y1)];
    const bk = [corner(1, -1, y0), corner(-1, -1, y0),
      corner(-1, -1, y1), corner(1, -1, y1)];
    this.quad(f[0], f[1], f[2], f[3], color);
    this.quad(bk[0], bk[1], bk[2], bk[3], color);
    this.quad(bk[1], f[0], f[3], bk[2], color);
    this.quad(f[1], bk[0], bk[3], f[2], color);
    this.quad(f[3], f[2], bk[3], bk[2], color);
  }
  cylinder(x: number, z: number, radius: number, y0: number,
    y1: number, sides: number, color: THREE.Color): void {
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
  cone(x: number, z: number, radius: number, y0: number, y1: number,
    sides: number, color: THREE.Color): void {
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2;
      const a1 = ((i + 1) / sides) * Math.PI * 2;
      this.tri(
        [x + Math.cos(a0) * radius, y0, z + Math.sin(a0) * radius],
        [x + Math.cos(a1) * radius, y0, z + Math.sin(a1) * radius],
        [x, y1, z], color,
      );
    }
  }
  build(material: THREE.Material, name: string): THREE.Mesh | null {
    if (!this.indices.length) return null;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position",
      new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute("color",
      new THREE.Float32BufferAttribute(this.colors, 3));
    geometry.setIndex(this.indices);
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }
}

function pointInPolygon(x: number, z: number, polygon: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, zi] = polygon[i];
    const [xj, zj] = polygon[j];
    if (zi > z !== zj > z &&
        x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function distToSegment(
  x: number, z: number, ax: number, az: number, bx: number, bz: number,
): number {
  const dx = bx - ax, dz = bz - az;
  const len2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1,
    ((x - ax) * dx + (z - az) * dz) / len2));
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
}

export interface HistoricPieceRecord {
  node: HistoricNodeKind;
  kind: string;
  x: number;
  z: number;
}

export interface HistoricStats19 {
  nodes: { kind: HistoricNodeKind; name: string; source: string;
    slopePct: number | null; plannedTris: number; placed: number }[];
  tris: number;
  draws: number;
  colliders: number;
  pieces: HistoricPieceRecord[];
  skipped: Record<string, number>;
}

export function buildHistoric19(
  world: {
    buildings: Building[];
    roads: Road[];
    pois: { name: string; category?: string; x: number; z: number }[];
    landmarks: { name: string; x: number; z: number }[];
  },
  heightAt: (x: number, z: number) => number,
): THREE.Group {
  const group = new THREE.Group();
  group.name = "historic19";
  const nodes = findHistoricNodes(
    [...world.landmarks.map((l) => ({ ...l, landmark: true })),
      ...world.pois],
    world.roads,
  );
  const mid = new Fused();
  const detail = new Fused();
  const colliders: StaticCollider[] = [];
  const pieces: HistoricPieceRecord[] = [];
  const stats: HistoricStats19 = {
    nodes: [], tris: 0, draws: 0, colliders: 0, pieces, skipped: {},
  };
  const skip = (reason: string): void => {
    stats.skipped[reason] = (stats.skipped[reason] ?? 0) + 1;
  };

  for (const node of nodes) {
    if (mid.triangles + detail.triangles >= REFINO19_CAPS.globalTris) {
      skip("globalCap");
      continue;
    }
    // Entorno real do nó: prédios e vias a até 90 m.
    const nearBuildings = world.buildings.filter((b) =>
      b.polygon.some(([x, z]) =>
        Math.hypot(x - node.x, z - node.z) < 90));
    const nearRoads = world.roads.filter((r) =>
      r.points.some((p) => Math.hypot(p[0] - node.x, p[2] - node.z) < 90));
    const roadEdgeDist = (x: number, z: number): number => {
      let best = Infinity;
      for (const road of nearRoads) {
        for (let i = 0; i + 1 < road.points.length; i++) {
          const a = road.points[i], b = road.points[i + 1];
          best = Math.min(best,
            distToSegment(x, z, a[0], a[2], b[0], b[2]) - road.width / 2);
        }
      }
      return best;
    };
    const buildingDist = (x: number, z: number): number => {
      let best = Infinity;
      for (const b of nearBuildings) {
        if (pointInPolygon(x, z, b.polygon)) return -1;
        for (let i = 0; i < b.polygon.length; i++) {
          const a = b.polygon[i];
          const c = b.polygon[(i + 1) % b.polygon.length];
          best = Math.min(best, distToSegment(x, z, a[0], a[1], c[0], c[1]));
        }
      }
      return best;
    };
    // Frente associável: maior aresta do prédio que contém/encosta
    // no nó; nó aberto usa 24 m de frente de praça/cruzamento.
    let frontageM = 24;
    const host = nearBuildings.find((b) =>
      pointInPolygon(node.x, node.z, b.polygon)) ??
      nearBuildings
        .map((b) => ({ b, d: buildingDist(node.x, node.z) }))
        .filter((row) => row.d >= 0 && row.d <= 25)
        .sort((a, b2) => a.d - b2.d)[0]?.b;
    if (host) {
      frontageM = 0;
      for (let i = 0; i < host.polygon.length; i++) {
        const a = host.polygon[i];
        const c = host.polygon[(i + 1) % host.polygon.length];
        frontageM = Math.max(frontageM, Math.hypot(c[0] - a[0], c[1] - a[1]));
      }
    }
    // Recuo comprovado: melhor folga livre num anel de amostras.
    let clearanceM = 0;
    const samples: { x: number; z: number; clear: number }[] = [];
    for (let ring = 4; ring <= 34; ring += 3) {
      const steps = Math.max(12, Math.floor(ring * 1.6));
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        const x = node.x + Math.cos(a) * ring;
        const z = node.z + Math.sin(a) * ring;
        const clear = Math.min(roadEdgeDist(x, z), buildingDist(x, z));
        samples.push({ x, z, clear });
        clearanceM = Math.max(clearanceM, Math.min(clear, 6));
      }
    }
    const slopePct = node.slope?.maxGradePct ?? 0;
    const plan = planHistoricDressing({
      kind: node.kind, frontageM, clearanceM, slopePct,
    });
    for (const reason of plan.reasons) skip(`${node.kind}:${reason}`);

    const midSnap = mid.snapshot();
    const detailSnap = detail.snapshot();
    const colliderSnap = colliders.length;
    const pieceSnap = pieces.length;
    const before = mid.triangles + detail.triangles;
    const placedAt: { x: number; z: number }[] = [];
    let placed = 0;

    // Ponto provado: fora de pista/planta com a folga da peça,
    // longe das peças já postas e sem barranco sob a base.
    const findSpot = (radius: number, minClear: number):
      { x: number; z: number; yaw: number } | null => {
      const sorted = [...samples]
        .filter((s) => s.clear >= minClear)
        .sort((a, b) =>
          Math.hypot(a.x - node.x, a.z - node.z) -
          Math.hypot(b.x - node.x, b.z - node.z));
      for (const s of sorted) {
        if (placedAt.some((p) =>
          Math.hypot(p.x - s.x, p.z - s.z) < radius * 2 + 1.6)) continue;
        const y = heightAt(s.x, s.z);
        const tilt = Math.max(
          Math.abs(heightAt(s.x + radius, s.z) - y),
          Math.abs(heightAt(s.x - radius, s.z) - y),
          Math.abs(heightAt(s.x, s.z + radius) - y),
          Math.abs(heightAt(s.x, s.z - radius) - y),
        );
        if (tilt > 1.1) continue;
        placedAt.push({ x: s.x, z: s.z });
        return {
          x: s.x, z: s.z,
          yaw: Math.atan2(node.x - s.x, node.z - s.z),
        };
      }
      return null;
    };
    const addCollider = (
      kind: string, x: number, z: number, radius: number,
      y0: number, y1: number, soft = false,
    ): void => {
      colliders.push({
        id: `r19:${node.kind}:${kind}:${x.toFixed(1)}:${z.toFixed(1)}`,
        shape: "circle", kind: kind === "palmeira" ? "arvore" : "generico",
        x, z, radius, minY: y0, maxY: y1, soft: soft || undefined,
      });
    };
    const record = (kind: string, x: number, z: number): void => {
      pieces.push({ node: node.kind, kind, x, z });
      placed++;
    };

    // Placa turística marrom lisa (sem texto) + faixa branca.
    for (let i = 0; i < plan.signs; i++) {
      const spot = findSpot(0.5, 0.7);
      if (!spot) { skip(`${node.kind}:placa-sem-ponto`); continue; }
      const y = heightAt(spot.x, spot.z);
      detail.cylinder(spot.x, spot.z, 0.06, y, y + 2.3, 6, C.metal);
      detail.box(spot.x, spot.z, spot.yaw, 0.75, 0.05,
        y + 1.55, y + 2.3, C.signBrown);
      detail.box(spot.x, spot.z, spot.yaw, 0.75, 0.06,
        y + 2.12, y + 2.3, C.white);
      addCollider("placa", spot.x, spot.z, 0.14, y, y + 2.3);
      record("placa-turistica", spot.x, spot.z);
    }
    // Bancos de madeira/pedra.
    for (let i = 0; i < plan.benches; i++) {
      const spot = findSpot(1.0, 1.0);
      if (!spot) { skip(`${node.kind}:banco-sem-ponto`); continue; }
      const y = heightAt(spot.x, spot.z);
      detail.box(spot.x, spot.z, spot.yaw, 0.95, 0.28,
        y + 0.42, y + 0.52, C.wood);
      detail.box(spot.x, spot.z, spot.yaw, 0.95, 0.07,
        y + 0.52, y + 0.92, C.wood);
      for (const side of [-0.75, 0.75]) {
        const lx = spot.x + Math.cos(spot.yaw) * side;
        const lz = spot.z - Math.sin(spot.yaw) * side;
        detail.box(lx, lz, spot.yaw, 0.09, 0.26, y, y + 0.42, C.concrete);
      }
      addCollider("banco", spot.x, spot.z, 0.55, y, y + 0.92);
      record("banco", spot.x, spot.z);
    }
    // Floreiras com bougainvillea (vegetação do dossiê).
    for (let i = 0; i < plan.planters; i++) {
      const spot = findSpot(0.8, 0.9);
      if (!spot) { skip(`${node.kind}:floreira-sem-ponto`); continue; }
      const y = heightAt(spot.x, spot.z);
      detail.cylinder(spot.x, spot.z, 0.62, y, y + 0.55, 8, C.terracotta);
      detail.cone(spot.x, spot.z, 0.78, y + 0.5, y + 1.35, 8, C.green);
      detail.cone(spot.x, spot.z, 0.55, y + 0.95, y + 1.6, 7,
        C.bougainvillea);
      addCollider("floreira", spot.x, spot.z, 0.62, y, y + 1.1, true);
      record("floreira-bougainvillea", spot.x, spot.z);
    }
    // Bancas genéricas de toldo colorido, sem produto/preço/marca.
    for (let i = 0; i < plan.stalls; i++) {
      const spot = findSpot(1.5, 1.7);
      if (!spot) { skip(`${node.kind}:banca-sem-ponto`); continue; }
      const y = heightAt(spot.x, spot.z);
      const top = C.stallTops[i % C.stallTops.length];
      detail.box(spot.x, spot.z, spot.yaw, 1.25, 0.75,
        y, y + 0.95, C.wood);
      detail.box(spot.x, spot.z, spot.yaw, 1.45, 0.95,
        y + 2.05, y + 2.22, top);
      for (const [su, sv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const px = spot.x + Math.sin(spot.yaw) * su * 1.3 +
          Math.cos(spot.yaw) * sv * 0.85;
        const pz = spot.z + Math.cos(spot.yaw) * su * 1.3 -
          Math.sin(spot.yaw) * sv * 0.85;
        detail.cylinder(px, pz, 0.045, y, y + 2.05, 5, C.metal);
      }
      addCollider("banca", spot.x, spot.z, 1.05, y, y + 2.2);
      record("banca-generica", spot.x, spot.z);
    }
    // Palmeiras genéricas do adro (tronco fino + copa em leque).
    for (let i = 0; i < plan.palms; i++) {
      const spot = findSpot(1.2, 1.2);
      if (!spot) { skip(`${node.kind}:palmeira-sem-ponto`); continue; }
      const y = heightAt(spot.x, spot.z);
      const lean = 0.35;
      detail.cylinder(spot.x, spot.z, 0.16, y, y + 5.6, 7, C.trunk);
      const topX = spot.x + Math.sin(spot.yaw) * lean;
      const topZ = spot.z + Math.cos(spot.yaw) * lean;
      detail.cone(topX, topZ, 1.9, y + 5.4, y + 6.7, 9, C.green);
      detail.cone(topX, topZ, 1.35, y + 6.1, y + 7.3, 8, C.greenLight);
      addCollider("palmeira", spot.x, spot.z, 0.24, y, y + 5.6);
      record("palmeira", spot.x, spot.z);
    }
    // Mureta branca do adro, em segmentos com vão (não fecha a
    // passagem: cada segmento é peça provada e espaçada).
    for (let i = 0; i < plan.muretaSegments; i++) {
      const spot = findSpot(1.6, 1.1);
      if (!spot) { skip(`${node.kind}:mureta-sem-ponto`); continue; }
      const y = heightAt(spot.x, spot.z);
      mid.box(spot.x, spot.z, spot.yaw + Math.PI / 2, 1.7, 0.22,
        y, y + 0.72, C.white);
      mid.box(spot.x, spot.z, spot.yaw + Math.PI / 2, 1.78, 0.3,
        y + 0.72, y + 0.86, C.stone);
      addCollider("mureta", spot.x, spot.z, 0.85, y, y + 0.86);
      record("mureta-adro", spot.x, spot.z);
    }
    // Colunata genérica do mercado + plataforma tipológica: só
    // na frente comprovada, colunas espaçadas sem fechar a porta.
    if (plan.columns > 0) {
      for (let i = 0; i < plan.columns; i++) {
        const spot = findSpot(0.7, 1.0);
        if (!spot) { skip(`${node.kind}:coluna-sem-ponto`); continue; }
        const y = heightAt(spot.x, spot.z);
        mid.cylinder(spot.x, spot.z, 0.21, y, y + 3.1, 8, C.white);
        mid.box(spot.x, spot.z, spot.yaw, 0.34, 0.34,
          y + 3.1, y + 3.34, C.stone);
        addCollider("coluna", spot.x, spot.z, 0.26, y, y + 3.34);
        record("coluna-mercado", spot.x, spot.z);
      }
      const spot = findSpot(2.6, 1.4);
      if (spot) {
        const y = heightAt(spot.x, spot.z);
        mid.box(spot.x, spot.z, spot.yaw, 3.4, 1.6,
          y - 0.06, y + 0.1, C.terracotta);
        record("plataforma-mercado", spot.x, spot.z);
      }
    }
    // Corrimão de ladeira íngreme, fora da pista.
    for (let i = 0; i < plan.handrailSegments; i++) {
      const spot = findSpot(1.8, 0.8);
      if (!spot) { skip(`${node.kind}:corrimao-sem-ponto`); continue; }
      const y = heightAt(spot.x, spot.z);
      const yaw = spot.yaw + Math.PI / 2;
      for (const side of [-1.6, 0, 1.6]) {
        const px = spot.x + Math.sin(yaw) * side;
        const pz = spot.z + Math.cos(yaw) * side;
        detail.cylinder(px, pz, 0.05, heightAt(px, pz),
          heightAt(px, pz) + 0.95, 5, C.metal);
      }
      detail.box(spot.x, spot.z, yaw, 1.85, 0.05,
        y + 0.88, y + 0.98, C.metal);
      addCollider("corrimao", spot.x, spot.z, 0.5, y, y + 0.98);
      record("corrimao-ladeira", spot.x, spot.z);
    }

    const used = mid.triangles + detail.triangles - before;
    const nodeColliders = colliders.length - colliderSnap;
    if (used > REFINO19_CAPS.perNodeTris ||
        nodeColliders > REFINO19_CAPS.perNodeColliders) {
      // Teto rígido: nó inteiro volta atrás, sem peça pela metade.
      mid.rollback(midSnap);
      detail.rollback(detailSnap);
      colliders.length = colliderSnap;
      pieces.length = pieceSnap;
      skip(`${node.kind}:teto`);
      continue;
    }
    stats.nodes.push({
      kind: node.kind, name: node.name, source: node.source,
      slopePct: node.slope ? Math.round(node.slope.maxGradePct * 10) / 10
        : null,
      plannedTris: plan.tris, placed,
    });
  }

  const midMesh = mid.build(new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.85, side: THREE.DoubleSide,
  }), "historic19-mid");
  const detailMesh = detail.build(new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.9, side: THREE.DoubleSide,
  }), "historic19-detail");
  if (midMesh) group.add(midMesh);
  if (detailMesh) group.add(detailMesh);
  stats.tris = mid.triangles + detail.triangles;
  stats.draws = group.children.length;
  stats.colliders = colliders.length;
  group.userData.physicsColliders = colliders;
  group.userData.refino19 = stats;
  group.userData.historicNodes = nodes;
  return group;
}
