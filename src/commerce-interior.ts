import * as THREE from "three";
import {
  PhysicsWorld, type DoorPhysics, type StaticCollider,
} from "./physics";
import {
  initialPresence, REFINO16_CAPS,
  type CommerceInteriorType, type Presence,
} from "./urban-core";

/**
 * Refino 16 — interior comercial genérico detalhado por tipologia
 * (loja/mercado/restaurante/serviço), só onde POI+planta reais
 * associam (assessCommerceInterior no núcleo puro). Planta interna
 * real não existe no dado: layout é tipologia declarada dentro da
 * planta existente, sem nome/marca/catálogo/preço/produto.
 * Prateleira leva volume genérico sem rótulo; caixa nasce VAZIO e
 * DESATIVADO — presença só ativa com aceite de quem responde pelo
 * estabelecimento (urban-core.transitionPresence), nunca por padrão.
 * Constrói só ao entrar, descarta ao sair; colisão completa no
 * PhysicsWorld, corredor da porta livre.
 */

type Vec2 = [number, number];

const SIGN_LABELS = [
  "Entrada", "Atendimento", "Caixa desativado", "Saída",
  "Mesas", "Prateleiras", "Espera", "Balcão",
] as const;

function signAtlas(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  SIGN_LABELS.forEach((label, i) => {
    const cx = (i % 4) * 256, cy = Math.floor(i / 4) * 128;
    ctx.fillStyle = label === "Saída" ? "#1d7a3a"
      : label === "Caixa desativado" ? "#6e6257" : "#2e4a5e";
    ctx.fillRect(cx + 4, cy + 22, 248, 84);
    ctx.fillStyle = "#ffffff";
    ctx.font = `700 ${label.length > 12 ? 30 : 40}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, cx + 128, cy + 65);
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

class Fused {
  positions: number[] = [];
  colors: number[] = [];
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
    }
    for (let i = 0; i < 6; i++) this.indices.push(this.vertex++);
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
    mesh.receiveShadow = true;
    return mesh;
  }
}

const PALETTES: Record<CommerceInteriorType, {
  accent: number; shelf: number; counter: number;
}> = {
  loja: { accent: 0x7a5a8f, shelf: 0xd8d2c4, counter: 0x8a5a33 },
  mercado: { accent: 0x2e7d6b, shelf: 0xe4e8ea, counter: 0x24507e },
  restaurante: { accent: 0xa85a32, shelf: 0x8a5a33, counter: 0x6b4226 },
  servico: { accent: 0x24507e, shelf: 0xdfe7ea, counter: 0x2e4a5e },
};

interface AttendantLike {
  group: THREE.Group;
  updateIdle: (dt: number) => void;
}

export function buildCommerceInterior(
  input: {
    type: CommerceInteriorType;
    polygon: Vec2[];
    base: number;
    height: number;
    facade: Vec2;
    outward: Vec2;
    physics: DoorPhysics;
    seed: number;
  },
  makeAttendant?: () => AttendantLike,
): THREE.Group {
  const group = new THREE.Group();
  const { polygon, type } = input;
  const palette = PALETTES[type];
  const floorY = input.physics.thresholdY;
  const wallH = Math.min(Math.max(input.height - 0.6, 3), 3.6);
  const ux = -input.outward[0], uz = -input.outward[1];
  const vx = -uz, vz = ux;
  const [fx, fz] = input.facade;
  const yaw = Math.atan2(ux, uz);
  let seedState = Math.abs(Math.floor(input.seed)) % 100000 + 31;
  const rand = (): number => {
    seedState = (seedState * 16807) % 2147483647;
    return seedState / 2147483647;
  };
  let depth = 0, vMin = Infinity, vMax = -Infinity;
  for (const [x, z] of polygon) {
    const du = (x - fx) * ux + (z - fz) * uz;
    const dv = (x - fx) * vx + (z - fz) * vz;
    depth = Math.max(depth, du);
    vMin = Math.min(vMin, dv);
    vMax = Math.max(vMax, dv);
  }
  const D = Math.min(20, Math.max(5, depth - 0.35));
  const sideL = Math.min(8.5, Math.max(0, -vMin - 0.3));
  const sideR = Math.min(8.5, Math.max(0, vMax - 0.3));
  const toWorld = (u: number, v: number): [number, number] =>
    [fx + ux * u + vx * v, fz + uz * u + vz * v];
  const pointInPoly = (x: number, z: number): boolean => {
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const [xi, zi] = polygon[i];
      const [xj, zj] = polygon[j];
      if (zi > z !== zj > z &&
          x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
    }
    return inside;
  };
  const distEdge = (x: number, z: number): number => {
    let best = Infinity;
    for (let i = 0; i < polygon.length; i++) {
      const [ax, az] = polygon[i];
      const [bx, bz] = polygon[(i + 1) % polygon.length];
      const dx = bx - ax, dz = bz - az;
      const len2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1,
        ((x - ax) * dx + (z - az) * dz) / len2));
      best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
    }
    return best;
  };
  const fits = (
    u: number, v: number, halfU: number, halfV: number, margin = 0.14,
  ): boolean => {
    for (const su of [-1, 1]) {
      for (const sv of [-1, 1]) {
        const [x, z] = toWorld(u + su * halfU, v + sv * halfV);
        if (!pointInPoly(x, z) || distEdge(x, z) < margin) return false;
      }
    }
    return true;
  };

  const opaque = new Fused();
  const glass = new Fused();
  const emissive = new Fused();
  const colliders: StaticCollider[] = [];
  let seq = 0;
  const zones = new Set<string>();
  const signsUsed = new Set<string>();
  const totalTris = (): number =>
    opaque.triangles + glass.triangles + emissive.triangles;

  const box = (
    u: number, v: number, sizeU: number, sizeV: number,
    y0: number, y1: number, color: number,
    opts: { collide?: boolean; optional?: boolean; layer?: Fused;
      margin?: number } = {},
  ): boolean => {
    if (opts.optional &&
        totalTris() > REFINO16_CAPS.commerceTriangles - 500) return false;
    if (!fits(u, v, sizeU / 2, sizeV / 2, opts.margin ?? 0.14)) {
      return false;
    }
    // Corredor central e saguão da porta livres de peça sólida.
    if (opts.collide && y0 < 2.05) {
      if (Math.abs(v) - sizeV / 2 < 0.85 && u > -0.2) return false;
      if (u - sizeU / 2 < 1.9 && Math.abs(v) < 1.25) return false;
    }
    const layer = opts.layer ?? opaque;
    const col = new THREE.Color(color);
    const corner = (du: number, dv: number, y: number):
      [number, number, number] => {
      const [x, z] = toWorld(u + du, v + dv);
      return [x, floorY + y, z];
    };
    const hu = sizeU / 2, hv = sizeV / 2;
    layer.quad(corner(-hu, -hv, y0), corner(-hu, hv, y0),
      corner(-hu, hv, y1), corner(-hu, -hv, y1), col);
    layer.quad(corner(hu, hv, y0), corner(hu, -hv, y0),
      corner(hu, -hv, y1), corner(hu, hv, y1), col);
    layer.quad(corner(-hu, hv, y0), corner(hu, hv, y0),
      corner(hu, hv, y1), corner(-hu, hv, y1), col);
    layer.quad(corner(hu, -hv, y0), corner(-hu, -hv, y0),
      corner(-hu, -hv, y1), corner(hu, -hv, y1), col);
    layer.quad(corner(-hu, -hv, y1), corner(-hu, hv, y1),
      corner(hu, hv, y1), corner(hu, -hv, y1), col);
    if (opts.collide &&
        colliders.length < REFINO16_CAPS.commerceColliders) {
      const [x, z] = toWorld(u, v);
      colliders.push({
        id: `comercio-${seq++}`, shape: "obb", kind: "movel", x, z,
        radius: 0, halfU: sizeU / 2, halfV: sizeV / 2, yaw,
        minY: floorY + y0, maxY: floorY + y1,
      });
    }
    return true;
  };

  const signGeo = {
    positions: [] as number[], uvs: [] as number[],
    indices: [] as number[], vertex: 0,
  };
  const sign = (
    u: number, v: number, y: number, label: string,
    facing: "entry" | "back" | "left" | "right", width = 1.35,
  ): boolean => {
    const index = SIGN_LABELS.indexOf(label as typeof SIGN_LABELS[number]);
    const [px, pz] = toWorld(u, v);
    if (index < 0 || !pointInPoly(px, pz)) return false;
    signsUsed.add(label);
    const h = width * 0.27;
    const n: Vec2 = facing === "entry" ? [1, 0]
      : facing === "back" ? [-1, 0]
      : facing === "left" ? [0, 1] : [0, -1];
    const t: Vec2 = [n[1], -n[0]];
    const uvX = (index % 4) / 4;
    const uvY = 1 - (Math.floor(index / 4) + 1) / 2;
    const corners: [number, number, number, number][] = [
      [-width / 2, -h / 2, uvX, uvY],
      [width / 2, -h / 2, uvX + 0.25, uvY],
      [width / 2, h / 2, uvX + 0.25, uvY + 0.5],
      [-width / 2, h / 2, uvX, uvY + 0.5],
    ];
    for (const [along, up, uu, vv] of corners) {
      const [x, z] = toWorld(u + t[0] * along, v + t[1] * along);
      signGeo.positions.push(x, floorY + y + up, z);
      signGeo.uvs.push(uu, vv);
    }
    const b = signGeo.vertex;
    signGeo.indices.push(b, b + 1, b + 2, b, b + 2, b + 3);
    signGeo.vertex += 4;
    return true;
  };
  const signAny = (
    spots: [number, number][], y: number, label: string,
    facing: "entry" | "back" | "left" | "right", width = 1.35,
  ): boolean => spots.some(([u, v]) => sign(u, v, y, label, facing, width));

  // Casca: piso, forro, paredes com faixa do tipo, janelas.
  const shape = new THREE.Shape();
  polygon.forEach(([x, z], i) => {
    if (i === 0) shape.moveTo(x, -z);
    else shape.lineTo(x, -z);
  });
  shape.closePath();
  const floorGeo = new THREE.ShapeGeometry(shape);
  floorGeo.rotateX(-Math.PI / 2);
  const floor = new THREE.Mesh(floorGeo, new THREE.MeshStandardMaterial({
    color: 0xd8d2c4, roughness: 0.55,
  }));
  floor.position.y = floorY;
  floor.receiveShadow = true;
  const ceilGeo = new THREE.ShapeGeometry(shape);
  ceilGeo.rotateX(-Math.PI / 2);
  const ceil = new THREE.Mesh(ceilGeo, new THREE.MeshStandardMaterial({
    color: 0xf4f1e8, roughness: 1, side: THREE.BackSide,
  }));
  ceil.position.y = floorY + wallH;
  group.add(floor, ceil);
  let twice = 0;
  for (let k = 0; k < polygon.length; k++) {
    const [x, z] = polygon[k];
    const [x2, z2] = polygon[(k + 1) % polygon.length];
    twice += x * z2 - x2 * z;
  }
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i], b = polygon[(i + 1) % polygon.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 0.4) continue;
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const s = twice >= 0 ? 1 : -1;
    const ox = (s * dz) / len, oz = (-s * dx) / len;
    const pA: Vec2 = [a[0] - ox * 0.28, a[1] - oz * 0.28];
    const pB: Vec2 = [b[0] - ox * 0.28, b[1] - oz * 0.28];
    const [first, second] = twice >= 0 ? [pA, pB] : [pB, pA];
    opaque.quad(
      [first[0], floorY, first[1]], [second[0], floorY, second[1]],
      [second[0], floorY + wallH, second[1]],
      [first[0], floorY + wallH, first[1]],
      new THREE.Color(0xf3ead8));
    opaque.quad(
      [first[0] - ox * 0.02, floorY, first[1] - oz * 0.02],
      [second[0] - ox * 0.02, floorY, second[1] - oz * 0.02],
      [second[0] - ox * 0.02, floorY + 0.92, second[1] - oz * 0.02],
      [first[0] - ox * 0.02, floorY + 0.92, first[1] - oz * 0.02],
      new THREE.Color(palette.accent));
  }
  for (let u = 1.8; u < D; u += 2.8) {
    for (const v of [-2.1, 0, 2.1]) {
      box(u, v, 1.5, 0.42, wallH - 0.1, wallH - 0.03, 0xfff3d8,
        { layer: emissive, optional: true, margin: 0.05 });
    }
  }
  // Runner do corredor + giro livre + piso tátil da soleira.
  box(D / 2 + 0.4, 0, Math.max(2, D - 1.2), 1.5, 0.005, 0.025,
    palette.accent, { optional: true, margin: 0.05 });
  box(1.55, 0, 1.7, 1.7, 0.026, 0.04, 0xe8e2d4,
    { optional: true, margin: 0.05 });
  for (let i = -2; i <= 2; i++) {
    box(0.55, i * 0.22, 0.16, 0.16, 0.03, 0.055, 0xf2c230,
      { optional: true, margin: 0.02 });
  }
  zones.add("entrada");
  zones.add("corredor");

  // Balcão/caixa de um lado (ponto de presença), espera do outro.
  const counterU = Math.min(3.8, Math.max(2.8, D * 0.28));
  const counterSide: 1 | -1 = sideR >= sideL ? 1 : -1;
  const counterV = counterSide * 1.85;
  zones.add("balcao");
  zones.add("caixa-desativado");
  box(counterU, counterV, 0.75, 2.5, 0, 1.08, palette.counter,
    { collide: true });
  box(counterU, counterV, 0.92, 2.66, 1.08, 1.16, 0xe8e2d4,
    { collide: true });
  // Caixa vazio/desativado: tela escura desligada, sem produto,
  // sem preço, sem catálogo — presença aguardando aceite.
  box(counterU + 0.1, counterV - counterSide * 0.65, 0.42, 0.55,
    1.16, 1.62, 0x22282c, { optional: true });
  box(counterU - 0.55, counterV + counterSide * 0.7, 0.5, 0.7,
    0.8, 0.86, 0x9aa0a6, { optional: true });
  signAny([[counterU - 0.55, counterV], [counterU - 0.55, 0]],
    2.25, "Caixa desativado", "back", 1.9);
  signAny([[counterU - 0.55, -counterV], [2.2, -counterV]],
    2.25, "Atendimento", "back", 1.6);
  signAny([[0.7, 1.15], [0.7, -1.15], [1.1, 0]], 2.35, "Saída",
    "entry", 1.1);
  signAny([[2.0, 0], [2.6, 0]], 2.5, "Entrada", "back", 1.3);

  // Espera: fileira de cadeiras + planta genérica.
  const waitV = -counterSide * 1.95;
  zones.add("espera");
  for (let i = 0; i < 4; i++) {
    box(2.3 + i * 0.62, waitV, 0.5, 0.5, 0.42, 0.5,
      palette.accent, { collide: true, optional: true });
    box(2.3 + i * 0.62, waitV - counterSide * -0.24, 0.5, 0.08,
      0.5, 0.95, palette.accent, { optional: true });
  }
  box(1.7, waitV, 0.5, 0.5, 0, 0.45, 0x8a8378,
    { collide: true, optional: true });
  box(1.7, waitV, 0.62, 0.62, 0.45, 1.25, 0x3d6038,
    { optional: true });

  // Fundo por tipologia, dos dois lados do corredor livre.
  const backStart = counterU + 1.5;
  const shelfRow = (u: number, v: number): void => {
    // Prateleira com volumes genéricos SEM rótulo/produto/preço.
    box(u, v, 0.55, 2.6, 0, 1.85, palette.shelf, { collide: true });
    for (const y of [0.45, 0.95, 1.45]) {
      for (let i = 0; i < 5; i++) {
        if (rand() < 0.22) continue; // vão vazio: sem fingir estoque
        const tone = [0xc8bfa8, 0xa8b8a0, 0xb8a888, 0x9fb4c0][
          Math.floor(rand() * 4)];
        box(u - 0.34, v - 1.05 + i * 0.52, 0.3, 0.42,
          y, y + 0.38, tone, { optional: true });
      }
    }
  };
  const tableSet = (u: number, v: number): void => {
    box(u, v, 0.95, 0.95, 0.72, 0.78, 0xe8e2d4, { collide: true });
    box(u, v, 0.12, 0.12, 0, 0.72, 0x6b4a33, { optional: true });
    for (const dv of [-0.78, 0.78]) {
      box(u, v + dv, 0.48, 0.48, 0.44, 0.5, palette.accent,
        { collide: true, optional: true });
    }
  };
  const deskSet = (u: number, v: number): void => {
    box(u, v, 0.8, 1.7, 0, 0.78, palette.shelf, { collide: true });
    box(u - 0.15, v, 0.36, 0.55, 0.82, 1.22, 0x22282c,
      { optional: true }); // monitor genérico desligado, sem marca
    box(u - 0.85, v, 0.5, 0.5, 0.44, 0.5, palette.accent,
      { collide: true, optional: true });
  };
  let backPieces = 0;
  for (let u = backStart; u < D - 0.8; u += 2.15) {
    for (const sideSign of [1, -1] as const) {
      const side = sideSign > 0 ? sideR : sideL;
      if (side < 2.6) continue;
      const v = sideSign * Math.min(side - 0.75, 3.1);
      if (type === "restaurante") {
        tableSet(u, v);
        zones.add("mesas");
      } else if (type === "servico") {
        deskSet(u, v);
        zones.add("atendimento-fundo");
      } else {
        shelfRow(u, v);
        zones.add("prateleiras");
      }
      backPieces++;
    }
  }
  if (type === "restaurante") {
    signAny([[backStart - 0.6, 0], [backStart, 1.4]], 2.35,
      "Mesas", "back", 1.2);
  } else if (type !== "servico") {
    signAny([[backStart - 0.6, 0], [backStart, 1.4]], 2.35,
      "Prateleiras", "back", 1.6);
  }
  signAny([[2.3, waitV], [3.2, waitV]], 2.2, "Espera", "back", 1.1);
  signAny([[counterU - 0.55, counterV + counterSide * 1.5]],
    2.25, "Balcão", "back", 1.1);

  // NPCs genéricos fundidos (cliente sentado/na fila), sem pessoa
  // real; atendente é o avatar procedural atrás do balcão.
  let npcs = 0;
  const figure = (u: number, v: number, seated: boolean): void => {
    if (npcs >= REFINO16_CAPS.commerceNpcs - 1) return;
    const hipY = seated ? 0.52 : 0.92;
    const ok = box(u, v, 0.34, 0.42, hipY, hipY + 0.58,
      [0x7a8a9a, 0x9a7a6a, 0x6a8a7a][npcs % 3],
      { collide: true, optional: true });
    if (!ok) return;
    box(u, v, 0.26, 0.26, hipY + 0.62, hipY + 0.9, 0x9c6642,
      { optional: true });
    if (!seated) {
      box(u, v, 0.3, 0.36, 0, hipY, 0x3a4450, { optional: true });
    }
    npcs++;
  };
  figure(2.92, waitV, true);
  figure(counterU - 1.15, counterV - counterSide * 0.4, false);

  const opaqueMesh = opaque.build(new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.85,
  }), "commerce-interior");
  if (opaqueMesh) group.add(opaqueMesh);
  const glassMesh = glass.build(new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.12, transparent: true,
    opacity: 0.55,
  }), "commerce-glass");
  if (glassMesh) group.add(glassMesh);
  const emissiveMesh = emissive.build(new THREE.MeshStandardMaterial({
    vertexColors: true, emissive: 0xfff3d8, emissiveIntensity: 0.85,
    roughness: 0.6,
  }), "commerce-lights");
  if (emissiveMesh) group.add(emissiveMesh);
  if (signGeo.indices.length) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position",
      new THREE.Float32BufferAttribute(signGeo.positions, 3));
    geo.setAttribute("uv",
      new THREE.Float32BufferAttribute(signGeo.uvs, 2));
    geo.setIndex(signGeo.indices);
    const signs = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      map: signAtlas(), side: THREE.DoubleSide,
    }));
    signs.name = "commerce-signs";
    group.add(signs);
  }
  const light = new THREE.PointLight(0xfff1d6, 14, 16, 1.6);
  const [lx, lz] = toWorld(Math.min(D / 2, 6), 0);
  light.position.set(lx, floorY + wallH - 0.35, lz);
  group.add(light);

  // Atendente genérico atrás do balcão (ponto de presença).
  let attendant: AttendantLike | null = null;
  if (makeAttendant) {
    attendant = makeAttendant();
    const [ax, az] = toWorld(counterU + 0.85, counterV);
    attendant.group.position.set(ax, floorY, az);
    attendant.group.rotation.y = Math.atan2(-ux, -uz);
    group.add(attendant.group);
    npcs++;
    const [cx2, cz2] = toWorld(counterU + 0.85, counterV);
    colliders.push({
      id: "comercio-atendente", shape: "circle", kind: "movel",
      x: cx2, z: cz2, radius: 0.34,
      minY: floorY, maxY: floorY + 1.72,
    });
  }

  const physics = new PhysicsWorld();
  physics.addColliders(colliders);
  const [spawnX, spawnZ] = toWorld(1.35, 0);
  const [presenceX, presenceZ] = toWorld(counterU - 0.9, counterV);
  const presence: Presence = initialPresence(
    type === "servico" ? "servico" : "comercio");
  group.userData.interiorPhysics = physics;
  group.userData.floorY = floorY;
  group.userData.wallHeight = wallH;
  group.userData.spawn = { x: spawnX, z: spawnZ };
  group.userData.attendant = attendant ?? undefined;
  group.userData.presence = presence;
  group.userData.presencePoint = {
    x: presenceX, z: presenceZ, radius: 2.7,
  };
  group.userData.commerceInterior = {
    type,
    triangles: totalTris(),
    draws: group.children.filter(
      (c) => (c as THREE.Mesh).isMesh).length,
    colliders: colliders.length,
    npcs,
    backPieces,
    zones: [...zones],
    signs: [...signsUsed],
    presenceState: presence.state,
    caps: REFINO16_CAPS,
  };
  return group;
}
