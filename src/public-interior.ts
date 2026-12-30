import * as THREE from "three";
import {
  PhysicsWorld, type DoorPhysics, type StaticCollider,
} from "./physics";
import { initialPresence } from "./urban-core";

/**
 * Refino 15 — interiores detalhados de repartições públicas por
 * tipologia real associável (escola, saúde, repartição/atendimento,
 * cultura/biblioteca/museu genérico).
 *
 * Honestidade do dado: o OSM local traz POI + categoria + planta do
 * prédio, nunca a planta interna. Sem planta interna real, o
 * interior é TIPOLOGIA DECLARADA dentro da planta existente —
 * recepção/espera/balcão/corredor/salas/banheiros genéricos por
 * tipo, sem nome de órgão, sem marca/logotipo/escudo e sem afirmar
 * que o layout é o do lugar. Só nasce onde o gancho do Refino 14
 * comprova POI associado à planta, porta voltada à rua e soleira
 * transponível (assessPublicInterior); fora disso fica o interior
 * genérico anterior, sem porta/interior inventados.
 *
 * Custo A56: constrói só ao entrar, descarrega ao sair
 * (disposeGroup do main), geometria fundida com cor por vértice
 * (opaco/vidro/emissivo/placas = 4 draws + piso/forro), NPCs
 * visitantes fundidos na mesma malha e tetos duros abaixo.
 * Colisão interna completa no PhysicsWorld do Refino 14
 * (divisórias, balcão, móveis, NPCs), corredor central sempre
 * livre da porta ao fundo — entrar/sair sem prender.
 */

export type PublicInteriorType =
  | "escola" | "saude" | "reparticao" | "cultura";

export const PUBLIC_INTERIOR_CAPS = {
  /** Tris do interior detalhado (sem o atendente GLB/procedural). */
  triangles: 9500,
  /** Draws do interior sem o atendente (piso/forro/4 fundidas). */
  draws: 8,
  colliders: 240,
  /** Atendente + visitantes/paciente/aluno genéricos. */
  npcs: 4,
  lights: 2,
} as const;

const CATEGORY_TYPE: Record<string, PublicInteriorType> = {
  school: "escola", college: "escola", university: "escola",
  kindergarten: "escola",
  hospital: "saude", clinic: "saude", doctors: "saude",
  government: "reparticao", townhall: "reparticao",
  courthouse: "reparticao", police: "reparticao",
  fire_station: "reparticao", post_office: "reparticao",
  community_centre: "reparticao", social_facility: "reparticao",
  district: "reparticao", diplomatic: "reparticao",
  library: "cultura", museum: "cultura", arts_centre: "cultura",
  gallery: "cultura", theatre: "cultura", cinema: "cultura",
};

/** Tipo público só pela categoria OSM real do POI (nunca pelo nome). */
export function publicInteriorType(
  place: { category?: string },
): PublicInteriorType | null {
  return place.category ? CATEGORY_TYPE[place.category] ?? null : null;
}

export interface PublicInteriorAssessment {
  type: PublicInteriorType;
  /** true = interior detalhado do Refino 15 pode nascer aqui. */
  eligible: boolean;
  /** Motivos de recusa (vazio quando elegível), p/ auditoria. */
  reasons: string[];
  area: number;
  /** Distância POI→planta (0 = POI dentro do footprint). */
  poiDistance: number;
  /** Profundidade da planta a partir da fachada da porta (m). */
  depth: number;
  /** Largura da planta no eixo lateral da porta (m). */
  width: number;
  roadDistance: number;
  roadFacing: number;
}

type Vec2 = [number, number];

function polygonArea(polygon: Vec2[]): number {
  let twice = 0;
  for (let i = 0; i < polygon.length; i++) {
    const [x, z] = polygon[i];
    const [x2, z2] = polygon[(i + 1) % polygon.length];
    twice += x * z2 - x2 * z;
  }
  return Math.abs(twice) / 2;
}

function pointInPoly(x: number, z: number, polygon: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, zi] = polygon[i];
    const [xj, zj] = polygon[j];
    if (zi > z !== zj > z &&
        x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function distToPoly(x: number, z: number, polygon: Vec2[]): number {
  if (pointInPoly(x, z, polygon)) return 0;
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
}

/**
 * Elegibilidade do interior detalhado. Critérios declarados:
 * categoria pública real, planta ≥ 60 m² com profundidade ≥ 6,5 m
 * e largura ≥ 5,5 m no eixo da porta, associação forte POI↔planta
 * (dentro ou ≤ 8 m; ≤ 15 m só em planta grande ≥ 250 m², mesmo
 * espírito do marco P1 do Refino 12), porta com rua comprovada à
 * frente (≤ 40 m, normal voltada à rua) e soleira transponível
 * pelo gancho físico do Refino 14.
 */
export function assessPublicInterior(args: {
  place: { category?: string; x: number; z: number };
  polygon: Vec2[];
  facade: Vec2;
  outward: Vec2;
  roadDistance: number;
  roadFacing: number;
  physics: DoorPhysics;
}): PublicInteriorAssessment | null {
  const type = publicInteriorType(args.place);
  if (!type) return null;
  const area = polygonArea(args.polygon);
  const poiDistance = distToPoly(args.place.x, args.place.z, args.polygon);
  const ux = -args.outward[0], uz = -args.outward[1];
  const vx = -uz, vz = ux;
  let depth = 0, vMin = Infinity, vMax = -Infinity;
  for (const [x, z] of args.polygon) {
    const du = (x - args.facade[0]) * ux + (z - args.facade[1]) * uz;
    const dv = (x - args.facade[0]) * vx + (z - args.facade[1]) * vz;
    depth = Math.max(depth, du);
    vMin = Math.min(vMin, dv);
    vMax = Math.max(vMax, dv);
  }
  const width = vMax - vMin;
  const reasons: string[] = [];
  if (area < 60) reasons.push("planta<60m2");
  if (depth < 6.5) reasons.push("profundidade<6.5m");
  if (width < 5.5) reasons.push("largura<5.5m");
  const strong = poiDistance === 0 || poiDistance <= 8 ||
    (poiDistance <= 15 && area >= 250);
  if (!strong) reasons.push("poi-sem-planta-forte");
  if (!Number.isFinite(args.roadDistance) || args.roadDistance > 40) {
    reasons.push("rua-nao-comprovada");
  }
  if (args.roadFacing < 0.02) reasons.push("porta-sem-frente-pra-rua");
  if (!args.physics.steppable) reasons.push("soleira-nao-transponivel");
  if (!args.physics.interiorReady) reasons.push("sem-interior-associavel");
  return {
    type, eligible: reasons.length === 0, reasons,
    area, poiDistance, depth, width,
    roadDistance: args.roadDistance, roadFacing: args.roadFacing,
  };
}

// ---------------------------------------------------------------------------
// Construção fundida (cor por vértice) no referencial da porta:
// u entra pela porta, v é lateral, origem no ponto da fachada.
// ---------------------------------------------------------------------------

export interface PublicInteriorStats {
  type: PublicInteriorType;
  triangles: number;
  draws: number;
  colliders: number;
  npcs: number;
  rooms: number;
  zones: string[];
  signs: string[];
  caps: typeof PUBLIC_INTERIOR_CAPS;
}

interface AttendantLike {
  group: THREE.Group;
  updateIdle: (dt: number) => void;
}

const SIGN_LABELS = [
  "Recepção", "Espera", "Atendimento", "Salas",
  "Banheiros", "Saída", "Senha", "Arquivo",
  "Copa", "Depósito", "Leitura", "Consultórios",
  "Salas de aula", "Triagem", "Secretaria", "Exposição",
] as const;

function signAtlas(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext("2d")!;
  SIGN_LABELS.forEach((label, i) => {
    const cx = (i % 4) * 256, cy = Math.floor(i / 4) * 128;
    ctx.fillStyle = label === "Saída" ? "#1d7a3a"
      : label === "Banheiros" ? "#24507e"
      : label === "Senha" ? "#17365d" : "#2e4a5e";
    ctx.fillRect(cx + 4, cy + 22, 248, 84);
    ctx.fillStyle = "#ffffff";
    ctx.font = "700 40px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, cx + 128, cy + 65);
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function floorTexture(accent: string): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#d8d2c4";
  ctx.fillRect(0, 0, 256, 256);
  for (let ty = 0; ty < 2; ty++) {
    for (let tx = 0; tx < 2; tx++) {
      ctx.fillStyle = (tx + ty) % 2 ? "#cfc8b8" : "#ddd6c8";
      ctx.fillRect(tx * 128 + 2, ty * 128 + 2, 124, 124);
    }
  }
  ctx.fillStyle = accent;
  ctx.fillRect(0, 124, 256, 8);
  ctx.fillRect(124, 0, 8, 256);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(0.5, 0.5);
  texture.colorSpace = THREE.SRGBColorSpace;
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
    for (let i = 0; i < 6; i++) this.indices.push(this.vertex + i);
    this.vertex += 6;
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

const PALETTES: Record<PublicInteriorType, {
  accent: number; accentCss: string; chair: number; counter: number;
}> = {
  escola: { accent: 0x2e7d6b, accentCss: "#2e7d6b", chair: 0x3e7cb1, counter: 0x8a5a33 },
  saude: { accent: 0x2b7f8f, accentCss: "#2b7f8f", chair: 0x39a7a5, counter: 0xdfe7ea },
  reparticao: { accent: 0x24507e, accentCss: "#24507e", chair: 0x39a7a5, counter: 0x24507e },
  cultura: { accent: 0x7a4a6b, accentCss: "#7a4a6b", chair: 0x8a5a33, counter: 0x6b4226 },
};

const ROOM_SIGN: Record<PublicInteriorType, string> = {
  escola: "Salas de aula", saude: "Consultórios",
  reparticao: "Atendimento", cultura: "Leitura",
};

export function buildPublicInterior(
  input: {
    type: PublicInteriorType;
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
  let seedState = Math.abs(Math.floor(input.seed)) % 100000 + 17;
  const rand = (): number => {
    seedState = (seedState * 16807) % 2147483647;
    return seedState / 2147483647;
  };

  // Extensão real da planta no referencial da porta.
  let depth = 0, vMin = Infinity, vMax = -Infinity;
  for (const [x, z] of polygon) {
    const du = (x - fx) * ux + (z - fz) * uz;
    const dv = (x - fx) * vx + (z - fz) * vz;
    depth = Math.max(depth, du);
    vMin = Math.min(vMin, dv);
    vMax = Math.max(vMax, dv);
  }
  // Layout detalhado contido perto da porta: em planta gigante
  // (hospital/campus de 90 m) detalhar tudo estouraria o teto do
  // A56 e inventaria pavimentos; além de 23 m fica a casca da
  // planta real, sem tipologia fingida.
  const D = Math.min(23, Math.max(6.5, depth - 0.35));
  const sideL = Math.min(9.5, Math.max(0, -vMin - 0.3));
  const sideR = Math.min(9.5, Math.max(0, vMax - 0.3));

  const toWorld = (u: number, v: number): [number, number] =>
    [fx + ux * u + vx * v, fz + uz * u + vz * v];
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
  /** Cantos dentro da planta real com margem da borda. */
  const fits = (
    u: number, v: number, halfU: number, halfV: number, margin = 0.16,
  ): boolean => {
    for (const su of [-1, 1]) {
      for (const sv of [-1, 1]) {
        const [x, z] = toWorld(u + su * halfU, v + sv * halfV);
        if (!pointInPoly(x, z, polygon) || distEdge(x, z) < margin) {
          return false;
        }
      }
    }
    return true;
  };
  const pointFits = (u: number, v: number, margin = 0.1): boolean => {
    const [x, z] = toWorld(u, v);
    return pointInPoly(x, z, polygon) && distEdge(x, z) >= margin;
  };

  const opaque = new Fused();
  const glass = new Fused();
  const emissive = new Fused();
  const colliders: StaticCollider[] = [];
  let colliderSeq = 0;
  const zones = new Set<string>();
  const doorGapCenters: number[] = [];
  const signsUsed = new Set<string>();
  const totalTris = (): number =>
    opaque.triangles + glass.triangles + emissive.triangles;
  const overBudget = (optional: boolean): boolean =>
    optional && totalTris() > PUBLIC_INTERIOR_CAPS.triangles - 600;

  const addCollider = (c: Omit<StaticCollider, "id">): void => {
    if (colliders.length >= PUBLIC_INTERIOR_CAPS.colliders) return;
    colliders.push({ ...c, id: `publico-${colliderSeq++}` });
  };
  const collideBox = (
    u: number, v: number, sizeU: number, sizeV: number,
    y0: number, y1: number,
  ): void => {
    const [x, z] = toWorld(u, v);
    addCollider({
      shape: "obb", kind: "movel", x, z, radius: 0,
      halfU: sizeU / 2, halfV: sizeV / 2, yaw,
      minY: floorY + y0, maxY: floorY + y1,
    });
  };

  /**
   * Caixa fundida no referencial da porta. Corredor central
   * (|v| < 0,85) e saguão da porta ficam livres de peça sólida
   * baixa — é a rota de entrada/saída sem prender.
   */
  const box = (
    u: number, v: number, sizeU: number, sizeV: number,
    y0: number, y1: number, color: number,
    opts: {
      collide?: boolean; optional?: boolean; layer?: Fused;
      margin?: number; allowCorridor?: boolean;
    } = {},
  ): boolean => {
    if (overBudget(opts.optional ?? false)) return false;
    if (!fits(u, v, sizeU / 2, sizeV / 2, opts.margin ?? 0.14)) {
      return false;
    }
    const solid = (opts.collide ?? false) && y0 < 2.05;
    if (solid && !opts.allowCorridor) {
      const inCorridor = Math.abs(v) - sizeV / 2 < 0.85 && u > -0.2;
      const inApron = u - sizeU / 2 < 1.9 && Math.abs(v) < 1.25;
      if (inCorridor || inApron) return false;
      // Vão de porta de sala: móvel não bloqueia a entrada da sala.
      if (Math.abs(Math.abs(v) - 1.05) < 0.85 &&
          doorGapCenters.some((c) => Math.abs(u - c) < 0.85)) {
        return false;
      }
    }
    const layer = opts.layer ?? opaque;
    const col = new THREE.Color(color);
    const corner = (du: number, dv: number, y: number):
      [number, number, number] => {
      const [x, z] = toWorld(u + du, v + dv);
      return [x, floorY + y, z];
    };
    const hu = sizeU / 2, hv = sizeV / 2;
    // 5 faces (sem fundo): frente/trás/laterais/topo.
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
    if (opts.collide) collideBox(u, v, sizeU, sizeV, y0, y1);
    return true;
  };

  // Placas genéricas fundidas num atlas (1 draw, sem marca/órgão).
  const signGeo = {
    positions: [] as number[], uvs: [] as number[],
    indices: [] as number[], vertex: 0,
  };
  const sign = (
    u: number, v: number, y: number, label: string,
    facing: "entry" | "corridorL" | "corridorR" | "back",
    width = 1.25,
  ): boolean => {
    const index = SIGN_LABELS.indexOf(label as typeof SIGN_LABELS[number]);
    if (index < 0 || !pointFits(u, v, 0.05)) return false;
    signsUsed.add(label);
    const h = width * 0.27;
    // Normal da placa e tangente no plano da planta.
    const n: Vec2 = facing === "entry" ? [1, 0]
      : facing === "back" ? [-1, 0]
      : facing === "corridorL" ? [0, 1] : [0, -1];
    const t: Vec2 = [n[1], -n[0]];
    const uvX = (index % 4) / 4, uvY = 1 - (Math.floor(index / 4) + 1) / 4;
    const corners: [number, number, number, number][] = [
      [-width / 2, -h / 2, uvX, uvY],
      [width / 2, -h / 2, uvX + 0.25, uvY],
      [width / 2, h / 2, uvX + 0.25, uvY + 0.25],
      [-width / 2, h / 2, uvX, uvY + 0.25],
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

  /** Placa com posições alternativas (planta irregular não perde
   *  a sinalização central: Recepção/Senha/Saída). */
  const signAny = (
    spots: [number, number][], y: number, label: string,
    facing: "entry" | "corridorL" | "corridorR" | "back",
    width = 1.25,
  ): boolean => spots.some(([u, v]) => sign(u, v, y, label, facing, width));

  // --- Casca: piso de lajota, forro, paredes externas, janelas ---
  const shape = new THREE.Shape();
  polygon.forEach(([x, z], i) => {
    if (i === 0) shape.moveTo(x, -z);
    else shape.lineTo(x, -z);
  });
  shape.closePath();
  const floorGeo = new THREE.ShapeGeometry(shape);
  floorGeo.rotateX(-Math.PI / 2);
  const floor = new THREE.Mesh(floorGeo, new THREE.MeshStandardMaterial({
    map: floorTexture(palette.accentCss), roughness: 0.55,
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

  const edgeOutward = (i: number): Vec2 => {
    const a = polygon[i], b = polygon[(i + 1) % polygon.length];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const len = Math.hypot(dx, dz) || 1;
    let twice = 0;
    for (let k = 0; k < polygon.length; k++) {
      const [x, z] = polygon[k];
      const [x2, z2] = polygon[(k + 1) % polygon.length];
      twice += x * z2 - x2 * z;
    }
    const s = twice >= 0 ? 1 : -1;
    return [(s * dz) / len, (-s * dx) / len];
  };
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i], b = polygon[(i + 1) % polygon.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 0.4) continue;
    const [ox, oz] = edgeOutward(i);
    // Parede externa fundida na malha opaca (0 draw por aresta),
    // normal voltada ao interior conforme o sentido do polígono.
    let twice = 0;
    for (let k = 0; k < polygon.length; k++) {
      const [x, z] = polygon[k];
      const [x2, z2] = polygon[(k + 1) % polygon.length];
      twice += x * z2 - x2 * z;
    }
    const pA: [number, number] = [a[0] - ox * 0.28, a[1] - oz * 0.28];
    const pB: [number, number] = [b[0] - ox * 0.28, b[1] - oz * 0.28];
    const [first, second] = twice >= 0 ? [pA, pB] : [pB, pA];
    opaque.quad(
      [first[0], floorY, first[1]], [second[0], floorY, second[1]],
      [second[0], floorY + wallH, second[1]],
      [first[0], floorY + wallH, first[1]],
      new THREE.Color(0xf3ead8),
    );
    // Faixa inferior de parede (rodapé alto) na cor do tipo.
    opaque.quad(
      [first[0] - ox * 0.02, floorY, first[1] - oz * 0.02],
      [second[0] - ox * 0.02, floorY, second[1] - oz * 0.02],
      [second[0] - ox * 0.02, floorY + 0.92, second[1] - oz * 0.02],
      [first[0] - ox * 0.02, floorY + 0.92, first[1] - oz * 0.02],
      new THREE.Color(palette.accent),
    );
    // Rodapé/faixa de parede + janelas com caixilho e persiana
    // parcial, recuadas da parede, longe do vão da porta.
    const steps = Math.floor(len / 2.4);
    for (let sIdx = 0; sIdx < steps; sIdx++) {
      const t = (sIdx + 0.5) / steps;
      const px = a[0] + (b[0] - a[0]) * t - ox * 0.34;
      const pz = a[1] + (b[1] - a[1]) * t - oz * 0.34;
      if (Math.hypot(px - fx, pz - fz) < 1.7) continue;
      const pu = (px - fx) * ux + (pz - fz) * uz;
      const pv = (px - fx) * vx + (pz - fz) * vz;
      const alongU = Math.abs((b[0] - a[0]) * ux + (b[1] - a[1]) * uz) >
        Math.abs((b[0] - a[0]) * vx + (b[1] - a[1]) * vz);
      const winU = alongU ? 1.7 : 0.08;
      const winV = alongU ? 0.08 : 1.7;
      box(pu, pv, winU, winV, 1.05, 2.35, 0xbfe0ea,
        { layer: glass, optional: true, margin: 0.02 });
      box(pu, pv, alongU ? 1.78 : 0.1, alongU ? 0.1 : 1.78,
        2.32, 2.42, 0xe8e2d4, { optional: true, margin: 0.02 });
      box(pu, pv, alongU ? 1.7 : 0.06, alongU ? 0.06 : 1.7,
        1.95, 2.32, 0xe4ddcc, { optional: true, margin: 0.02 });
    }
  }

  // Forro: vigas/grelha + luminárias emissivas sobre as zonas.
  for (let u = 1.6; u < D; u += 2.6) {
    for (const v of [-2.2, 0, 2.2]) {
      box(u, v, 1.5, 0.42, wallH - 0.1, wallH - 0.03, 0xfff3d8,
        { layer: emissive, optional: true, margin: 0.05 });
    }
    box(u, 0, 0.12, Math.min(sideL + sideR, 12), wallH - 0.14,
      wallH - 0.08, 0xd9d2c0, { optional: true, margin: 0.02 });
  }

  // Tapete/runner do corredor e giro livre acessível na recepção
  // (planos rentes ao piso, sem colisor: transponíveis).
  box(D / 2 + 0.4, 0, Math.max(2, D - 1.2), 1.5, 0.005, 0.025,
    palette.accent, { optional: true, margin: 0.05 });
  box(1.55, 0, 1.7, 1.7, 0.026, 0.04, 0xe8e2d4,
    { optional: true, margin: 0.05 });
  // Piso tátil da soleira + placa da soleira (acessibilidade).
  for (let i = -2; i <= 2; i++) {
    box(0.55, i * 0.22, 0.16, 0.16, 0.03, 0.055, 0xf2c230,
      { optional: true, margin: 0.02 });
  }
  box(0.18, 0, 0.36, 1.3, 0.01, 0.045, 0x9aa0a6,
    { optional: true, margin: 0.02 });

  // --- Zonas: recepção/espera na entrada, balcão, corredor, salas ---
  const counterU = Math.min(3.6, Math.max(2.7, D * 0.26));
  const roomsStart = counterU + 1.15;
  zones.add("recepcao");
  zones.add("espera");
  zones.add("corredor");

  // Balcão/guichês dos dois lados do corredor, com tampo, vidro
  // parcial, divisórias de guichê e trecho acessível rebaixado.
  const counterSide = (signV: 1 | -1, side: number): void => {
    if (side < 1.7) return;
    const v0 = signV * 0.98;
    const v1 = signV * Math.min(side - 0.25, 4.6);
    const vC = (v0 + v1) / 2;
    const lenV = Math.abs(v1 - v0);
    box(counterU, vC, 0.68, lenV, 0, 1.08, palette.counter,
      { collide: true });
    box(counterU, vC, 0.82, lenV + 0.08, 1.08, 1.14, 0xf0e9da,
      { optional: true });
    // Trecho acessível (0,80 m) junto à passagem do corredor.
    box(counterU - 0.55, signV * 1.35, 0.5, 0.85, 0, 0.8,
      palette.counter, { collide: true, optional: true });
    for (let gv = 1.7; gv < Math.abs(v1) - 0.4; gv += 1.35) {
      box(counterU, signV * gv, 0.06, 0.06, 1.14, 1.95, 0x8a929a,
        { optional: true });
      box(counterU + 0.1, signV * (gv + 0.62), 0.04, 1.15,
        1.2, 1.85, 0xcfe4ec, { layer: glass, optional: true });
      // Monitor/teclado genéricos sobre o balcão (sem marca).
      box(counterU + 0.18, signV * (gv + 0.3), 0.06, 0.52,
        1.18, 1.52, 0x22282e, { optional: true });
      box(counterU - 0.08, signV * (gv + 0.3), 0.3, 0.44,
        1.14, 1.17, 0x3a424a, { optional: true });
    }
  };
  counterSide(-1, sideL);
  counterSide(1, sideR);
  signAny([[counterU - 0.45, -1.9], [counterU - 0.45, 1.9],
    [counterU - 0.45, -1.35], [counterU - 0.45, 1.35],
    [1.8, -1.6], [1.8, 1.6], [1.2, 0]], 2.25, "Recepção", "back");
  signAny([[counterU - 0.45, 1.9], [counterU - 0.45, -1.9],
    [counterU - 0.45, 1.35], [counterU - 0.45, -1.35]], 2.25,
    type === "escola" ? "Secretaria" : type === "saude" ? "Triagem"
      : "Atendimento", "back");

  // Senha genérica: totem perto da porta + painel sobre o balcão.
  const totemV = sideR >= sideL ? 1.55 : -1.55;
  if (box(1.15, totemV, 0.45, 0.55, 0, 1.45, 0x17365d,
    { collide: true })) {
    box(0.95, totemV, 0.06, 0.42, 0.95, 1.32, 0xbfe8ff,
      { layer: emissive, optional: true });
    zones.add("senha");
  }
  box(counterU + 0.55, 0, 0.1, 1.7, 2.0, 2.55, 0x17365d,
    { optional: true, allowCorridor: true });
  box(counterU + 0.48, 0, 0.06, 1.45, 2.12, 2.43, 0xbfe8ff,
    { layer: emissive, optional: true, allowCorridor: true });
  signAny([[counterU + 0.42, 0], [counterU - 0.45, 0],
    [2.2, 0], [1.4, 0]], 2.72, "Senha", "back", 0.95);

  // Fila: postes com fita lateral, fora do corredor de passagem.
  const queueV = totemV > 0 ? 1.95 : -1.95;
  for (const qu of [1.5, 2.15]) {
    box(qu, queueV, 0.09, 0.09, 0, 0.92, 0x8a929a,
      { collide: true, optional: true });
  }
  box(1.82, queueV, 0.72, 0.04, 0.78, 0.9, palette.accent,
    { optional: true });

  // Espera: fileiras de cadeiras junto às paredes laterais.
  const chairRow = (
    u: number, v: number, count: number, facing: 1 | -1,
  ): number => {
    let placed = 0;
    for (let i = 0; i < count; i++) {
      const cv = v + facing * 0;
      const cu = u + i * 0.62;
      const ok = box(cu, cv, 0.52, 0.5, 0.42, 0.5, palette.chair,
        { optional: true });
      if (!ok) continue;
      box(cu, cv + facing * 0.24, 0.52, 0.07, 0.5, 0.92,
        palette.chair, { optional: true });
      box(cu - 0.2, cv - 0.18, 0.06, 0.06, 0, 0.42, 0x555c63,
        { optional: true });
      box(cu + 0.2, cv + 0.18, 0.06, 0.06, 0, 0.42, 0x555c63,
        { optional: true });
      placed++;
    }
    if (placed) {
      collideBox(u + ((placed - 1) * 0.62) / 2, v,
        placed * 0.62, 0.55, 0, 0.92);
    }
    return placed;
  };
  const waitSeats: [number, number, 1 | -1][] = [];
  if (sideL > 2.2) {
    const n = chairRow(0.85, -(sideL - 0.55), 3, 1);
    if (n) waitSeats.push([1.45, -(sideL - 0.55), 1]);
    sign(1.4, -(sideL - 0.35), 2.1, "Espera", "corridorL");
  }
  if (sideR > 2.2) {
    const n = chairRow(0.85, sideR - 0.55, 3, -1);
    if (n) waitSeats.push([1.45, sideR - 0.55, -1]);
    sign(1.4, sideR - 0.35, 2.1, "Espera", "corridorR");
  }
  // Bebedouro e planta contidos na espera (genéricos).
  box(0.7, sideL > sideR ? -(sideL - 0.5) : sideR - 0.5,
    0.42, 0.42, 0, 1.05, 0xdfe7ea, { collide: true, optional: true });
  box(counterU - 0.8, sideR > 2.4 ? sideR - 0.5 : -(sideL - 0.5),
    0.5, 0.5, 0, 0.45, 0x8a5a33, { collide: true, optional: true });
  // Refino 54: planta de vaso pequena, não "árvore na sala".
  box(counterU - 0.8, sideR > 2.4 ? sideR - 0.5 : -(sideL - 0.5),
    0.34, 0.34, 0.45, 0.82, 0x3e7d4f, { optional: true });

  // Extintor + saída sinalizada junto à porta (genéricos).
  const extV = sideL > 1.6 ? -1.35 : 1.35;
  if (box(0.45, extV, 0.2, 0.2, 0.25, 0.85, 0xc23b2e,
    { optional: true })) {
    box(0.45, extV, 0.1, 0.1, 0.85, 0.98, 0x22282e, { optional: true });
    zones.add("extintor");
  }
  signAny([[0.42, 0], [0.8, 0], [1.2, 0], [0.42, 0.8], [0.42, -0.8]],
    2.52, "Saída", "entry", 1.0);
  box(0.3, 0.75, 0.22, 0.34, 2.38, 2.52, 0xd8ffd8,
    { layer: emissive, optional: true, allowCorridor: true });

  // --- Salas laterais: divisórias com vãos, corredor livre ---
  const roomDepth = Math.max(2.6, D - roomsStart);
  const bands = roomDepth > 9.5 ? 3 : roomDepth > 5.2 ? 2 : 1;
  const bandLen = roomDepth / bands;
  let rooms = 0;
  const roomCenters: { u: number; v: number; side: 1 | -1; band: number }[] = [];

  const partition = (
    u0: number, v0: number, u1: number, v1: number,
    gaps: [number, number][] = [],
  ): void => {
    // Segmentos de ~0,8 m conferidos na planta: parede nunca sai
    // do footprint; vão de porta fica livre com verga acima.
    // Colisor é um segmento por trecho contínuo (não por pedaço),
    // para divisória longa não estourar o teto de colisores.
    const len = Math.hypot(u1 - u0, v1 - v0);
    const steps = Math.max(1, Math.ceil(len / 0.8));
    let runStart: [number, number] | null = null;
    let runEnd: [number, number] = [u0, v0];
    const flushRun = (): void => {
      if (!runStart) return;
      const [ax, az] = toWorld(runStart[0], runStart[1]);
      const [bx, bz] = toWorld(runEnd[0], runEnd[1]);
      addCollider({
        shape: "segment", kind: "muro", x: ax, z: az, bx, bz,
        radius: 0.07, minY: floorY, maxY: floorY + wallH - 0.02,
      });
      runStart = null;
    };
    for (let i = 0; i < steps; i++) {
      const t0 = i / steps, t1 = (i + 1) / steps;
      const tm = (t0 + t1) / 2;
      const mu = u0 + (u1 - u0) * tm;
      const mv = v0 + (v1 - v0) * tm;
      const along = tm * len;
      const inGap = gaps.some(([g0, g1]) => along >= g0 && along <= g1);
      const segU = Math.abs(u1 - u0) / steps + 0.04;
      const segV = Math.abs(v1 - v0) / steps + 0.04;
      const sizeU = Math.max(segU, 0.12);
      const sizeV = Math.max(segV, 0.12);
      if (inGap) {
        flushRun();
        box(mu, mv, sizeU, sizeV, 2.12, wallH - 0.02, 0xe9e0cc,
          { margin: 0.03, allowCorridor: true });
        continue;
      }
      if (box(mu, mv, sizeU, sizeV, 0, wallH - 0.02, 0xe9e0cc,
        { margin: 0.03, allowCorridor: true })) {
        if (!runStart) {
          runStart = [u0 + (u1 - u0) * t0, v0 + (v1 - v0) * t0];
        }
        runEnd = [u0 + (u1 - u0) * t1, v0 + (v1 - v0) * t1];
      } else {
        flushRun();
      }
    }
    flushRun();
  };

  const shelf = (
    u: number, v: number, lenU: number, books: boolean, side: 1 | -1,
  ): void => {
    // Estante encostada na parede lateral: comprimento ao longo de
    // u, frente voltada ao centro da sala (-side em v).
    if (!box(u, v, lenU, 0.42, 0, 2.05, 0x8a5a33,
      { collide: true, optional: true })) return;
    for (const shelfY of [0.45, 0.95, 1.45]) {
      box(u, v - side * 0.24, lenU - 0.1, 0.05, shelfY, shelfY + 0.05,
        0x6b4226, { optional: true });
      if (!books) continue;
      const spineColors = [0xb84a3a, 0x3e7cb1, 0x4e9a51, 0xe8a13a, 0x7a4a6b];
      for (let bu = -lenU / 2 + 0.18; bu < lenU / 2 - 0.15; bu += 0.16) {
        if (rand() < 0.18) continue;
        box(u + bu, v - side * 0.26, 0.11, 0.16, shelfY + 0.05,
          shelfY + 0.38, spineColors[Math.floor(rand() * 5)],
          { optional: true });
      }
    }
  };

  const desk = (u: number, v: number, lenV = 1.5): boolean => {
    if (!box(u, v, 0.75, lenV, 0.68, 0.75, 0xb08954,
      { optional: true })) return false;
    box(u, v - lenV / 2 + 0.3, 0.65, 0.5, 0, 0.68, 0x8a929a,
      { optional: true });
    box(u, v + lenV / 2 - 0.3, 0.65, 0.5, 0, 0.68, 0x8a929a,
      { optional: true });
    collideBox(u, v, 0.75, lenV, 0, 0.75);
    box(u + 0.18, v, 0.05, 0.5, 0.8, 1.12, 0x22282e, { optional: true });
    return true;
  };

  const figure = (
    u: number, v: number, seated: boolean, facing: 1 | -1,
    shirt: number, pants: number, skin: number,
  ): boolean => {
    if (!pointFits(u, v, 0.25)) return false;
    // Figura genérica fundida (sem pessoa real, sem marca).
    if (seated) {
      box(u, v, 0.42, 0.4, 0.45, 0.95, shirt, { optional: true });
      box(u - 0.11, v - facing * 0.28, 0.13, 0.42, 0.4, 0.52, pants,
        { optional: true });
      box(u + 0.11, v - facing * 0.28, 0.13, 0.42, 0.4, 0.52, pants,
        { optional: true });
      box(u - 0.11, v - facing * 0.46, 0.12, 0.12, 0, 0.42, pants,
        { optional: true });
      box(u + 0.11, v - facing * 0.46, 0.12, 0.12, 0, 0.42, pants,
        { optional: true });
      box(u, v, 0.24, 0.24, 1.02, 1.3, skin, { optional: true });
      box(u, v, 0.26, 0.26, 1.24, 1.36, 0x241a12, { optional: true });
    } else {
      box(u, v - 0.1, 0.16, 0.15, 0, 0.82, pants, { optional: true });
      box(u, v + 0.1, 0.16, 0.15, 0, 0.82, pants, { optional: true });
      box(u, v, 0.34, 0.44, 0.82, 1.42, shirt, { optional: true });
      box(u, v - 0.3, 0.13, 0.12, 0.82, 1.36, shirt, { optional: true });
      box(u, v + 0.3, 0.13, 0.12, 0.82, 1.36, shirt, { optional: true });
      box(u, v, 0.25, 0.25, 1.48, 1.76, skin, { optional: true });
      box(u, v, 0.27, 0.27, 1.7, 1.82, 0x241a12, { optional: true });
    }
    const [x, z] = toWorld(u, v);
    addCollider({
      shape: "circle", kind: "generico", x, z, radius: 0.3,
      minY: floorY, maxY: floorY + (seated ? 1.36 : 1.82),
    });
    return true;
  };

  const furnishRoom = (
    centerU: number, side: 1 | -1, sideWidth: number, band: number,
    kind: "sala" | "banheiros" | "copa" | "arquivo",
  ): void => {
    const roomV = side * (1.05 + sideWidth / 2);
    const innerV = side * 1.45;
    const outerV = side * (1.05 + sideWidth - 0.55);
    if (kind === "banheiros") {
      zones.add("banheiros");
      // Cabines, vasos genéricos, bancada com pias e espelho,
      // barras de apoio (acessibilidade) — sem símbolo de marca.
      for (let i = 0; i < 2; i++) {
        const cu = centerU - bandLen / 2 + 0.85 + i * 1.25;
        box(cu, outerV, 0.95, 0.75, 0, 0.42, 0xf4f6f7,
          { collide: true, optional: true });
        box(cu, outerV + side * 0.32, 0.95, 0.18, 0.42, 0.78,
          0xe4eaec, { optional: true });
        box(cu + 0.62, side * (1.05 + sideWidth / 2), 0.06,
          sideWidth - 0.5, 0.25, 1.9, 0xc8d2d6, { optional: true });
      }
      box(centerU + bandLen / 2 - 0.55, roomV, 0.65,
        Math.min(2.2, sideWidth - 0.6), 0.78, 0.86, 0xe4eaec,
        { collide: true, optional: true });
      box(centerU + bandLen / 2 - 0.25, roomV, 0.05,
        Math.min(2.0, sideWidth - 0.8), 1.05, 1.85, 0xbfe0ea,
        { layer: glass, optional: true });
      box(centerU - bandLen / 2 + 0.85, outerV - side * 0.55,
        0.85, 0.06, 0.72, 0.78, 0x8a929a, { optional: true });
      return;
    }
    if (kind === "copa") {
      zones.add("copa");
      box(centerU, outerV, bandLen - 0.8, 0.62, 0, 0.9, 0xdfe7ea,
        { collide: true, optional: true });
      box(centerU, outerV, bandLen - 0.8, 0.68, 0.9, 0.96, 0x9aa0a6,
        { optional: true });
      box(centerU - 0.7, outerV - side * 0.1, 0.7, 0.5, 0.96, 1.35,
        0xf4f6f7, { optional: true });
      box(centerU + bandLen / 2 - 0.55, roomV, 0.7, 0.7, 0, 0.75, 0xb08954,
        { collide: true, optional: true });
      return;
    }
    if (kind === "arquivo") {
      zones.add("arquivo");
      shelf(centerU, outerV, Math.max(1.2, bandLen - 0.7),
        type === "cultura", side);
      box(centerU, innerV + side * 0.5, 0.8, 1.1, 0, 1.15, 0x8a929a,
        { collide: true, optional: true });
      return;
    }
    rooms++;
    zones.add("salas");
    if (type === "escola") {
      // Sala de aula: quadro, mesa do professor, carteiras em fileiras.
      box(centerU + bandLen / 2 - 0.18, roomV, 0.08,
        Math.min(2.8, sideWidth - 0.4), 1.05, 2.25, 0x2e4a3e,
        { optional: true });
      desk(centerU + bandLen / 2 - 0.85, roomV, 1.3);
      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 2; col++) {
          const du = centerU - bandLen / 2 + 0.75 + row * 0.95;
          const dv = roomV + (col === 0 ? -0.75 : 0.75) *
            Math.min(1, sideWidth / 3.4);
          if (box(du, dv, 0.55, 0.62, 0.62, 0.7, 0xd8c9a8,
            { collide: true, optional: true })) {
            box(du - 0.42, dv, 0.45, 0.45, 0.42, 0.5, palette.chair,
              { optional: true });
          }
        }
      }
    } else if (type === "saude") {
      // Consultório: maca, mesa, cadeira, armário, biombo.
      box(centerU, outerV, 1.95, 0.72, 0.55, 0.72, 0xf4f6f7,
        { collide: true, optional: true });
      box(centerU - 0.75, outerV, 0.45, 0.6, 0.72, 0.84, 0xffffff,
        { optional: true });
      box(centerU, outerV, 1.95, 0.72, 0, 0.55, 0xc8d2d6,
        { optional: true });
      desk(centerU + bandLen / 2 - 0.75, innerV + side * 0.55, 1.35);
      box(centerU - bandLen / 2 + 0.45, innerV + side * 0.45,
        0.55, 0.9, 0, 1.9, 0xdfe7ea, { collide: true, optional: true });
      box(centerU + 0.4, roomV, 0.05, 1.5, 0.15, 1.75, 0xbfe0ea,
        { layer: glass, optional: true });
    } else if (type === "cultura") {
      // Leitura/exposição: estantes com lombadas, mesas de leitura,
      // painel de exposição genérico sem obra/marca.
      shelf(centerU, outerV, Math.max(1.2, bandLen - 0.7), true, side);
      desk(centerU + 0.35, roomV, Math.min(2.0, sideWidth - 0.5));
      box(centerU + bandLen / 2 - 0.2, roomV, 0.08,
        Math.min(2.4, sideWidth - 0.4), 0.9, 2.2, 0xe9e0cc,
        { optional: true });
      box(centerU + bandLen / 2 - 0.28, roomV - 0.55, 0.05, 0.85,
        1.15, 1.95, palette.accent, { optional: true });
      box(centerU + bandLen / 2 - 0.28, roomV + 0.55, 0.05, 0.85,
        1.15, 1.95, 0xe8a13a, { optional: true });
    } else {
      // Atendimento: mesas/guichês internos, arquivo, reunião.
      desk(centerU - bandLen / 4, roomV, Math.min(1.9, sideWidth - 0.4));
      desk(centerU + bandLen / 4, roomV, Math.min(1.9, sideWidth - 0.4));
      shelf(centerU, outerV, Math.max(1.2, bandLen - 0.7), false, side);
      box(centerU, innerV + side * 0.35, 0.5, 0.5, 0.42, 0.5,
        palette.chair, { optional: true });
    }
    void band;
  };

  const leftBuilds = sideL - 1.05 >= 1.55;
  const rightBuilds = sideR - 1.05 >= 1.55;
  const buildSide = (side: 1 | -1, sideWidthTotal: number): void => {
    const sideWidth = sideWidthTotal - 1.05;
    if (sideWidth < 1.55) {
      // Lado estreito: sem divisória inventada, só arquivo/espera
      // encostado na parede externa, corredor continua livre.
      shelf(roomsStart + 1.2, side * (sideWidthTotal - 0.45), 2.0,
        type === "cultura", side);
      return;
    }
    const gaps: [number, number][] = [];
    for (let band = 0; band < bands; band++) {
      const centerU = roomsStart + bandLen * (band + 0.5);
      gaps.push([centerU - roomsStart + 0.05, centerU - roomsStart + 1.15]);
      doorGapCenters.push(centerU);
      roomCenters.push({
        u: centerU, v: side * (1.05 + sideWidth / 2), side, band,
      });
    }
    partition(roomsStart - 0.6, side * 1.05, D - 0.25, side * 1.05, gaps);
    for (let band = 1; band < bands; band++) {
      const u = roomsStart + bandLen * band;
      partition(u, side * 1.05, u, side * (1.05 + sideWidth + 0.25));
    }
    // Placa da sala junto a cada vão, voltada ao corredor.
    for (let band = 0; band < bands; band++) {
      const centerU = roomsStart + bandLen * (band + 0.5);
      const isLast = band === bands - 1;
      const label = isLast && side < 0 ? "Banheiros"
        : isLast && side > 0 ? (bands > 1 ? "Copa" : ROOM_SIGN[type])
        : ROOM_SIGN[type];
      sign(centerU + 0.85, side * 1.18, 2.28, label,
        side < 0 ? "corridorL" : "corridorR", 1.05);
    }
    for (let band = 0; band < bands; band++) {
      const centerU = roomsStart + bandLen * (band + 0.5);
      const isLast = band === bands - 1;
      const kind = isLast && side < 0 && (rightBuilds || bands > 1)
        ? "banheiros"
        : isLast && side > 0 && bands > 1 ? "copa"
        : band === 0 && bands === 3 && side > 0 ? "arquivo"
        : "sala";
      furnishRoom(centerU, side, sideWidth, band, kind);
    }
  };
  buildSide(-1, sideL);
  buildSide(1, sideR);
  if (!zones.has("banheiros")) {
    // Sem lado p/ banheiros mobiliado, placa genérica no corredor
    // indica a direção sem inventar cômodo fora da planta.
    sign(D - 0.8, rightBuilds ? 1.18 : -1.18, 2.28, "Banheiros",
      rightBuilds ? "corridorR" : "corridorL", 1.05);
  }
  sign(roomsStart - 0.35, 0, 2.62, "Salas", "back", 0.95);
  sign(counterU + 0.7, -1.18, 2.28, "Arquivo", "corridorL", 0.95);

  // --- NPCs genéricos com orçamento (atendente + até 3) ---
  let npcs = 0;
  const attendantSide: 1 | -1 = sideR >= sideL ? 1 : -1;
  if (makeAttendant) {
    const attendant = makeAttendant();
    const [ax, az] = toWorld(counterU + 0.95, attendantSide * 1.95);
    attendant.group.position.set(ax, floorY, az);
    attendant.group.rotation.y = Math.atan2(-ux, -uz);
    group.add(attendant.group);
    group.userData.attendant = attendant;
    addCollider({
      shape: "circle", kind: "generico", x: ax, z: az, radius: 0.32,
      minY: floorY, maxY: floorY + 1.75,
    });
    npcs++;
  }
  const skins = [0x8d5524, 0xb07a4f, 0x6b4226, 0xc68863];
  if (waitSeats.length && npcs < PUBLIC_INTERIOR_CAPS.npcs) {
    const [su, sv, facing] = waitSeats[0];
    if (figure(su, sv, true, facing, 0x4e9a51, 0x2c4a73, skins[0])) npcs++;
  }
  if (npcs < PUBLIC_INTERIOR_CAPS.npcs) {
    if (figure(2.2, queueV - (queueV > 0 ? 0.55 : -0.55), false, 1,
      0xe8a13a, 0x333a44, skins[1])) npcs++;
  }
  const firstRoom = roomCenters.find((r) => r.band === 0);
  if (firstRoom && npcs < PUBLIC_INTERIOR_CAPS.npcs) {
    const shirt = type === "saude" ? 0xe8edf2
      : type === "escola" ? 0x3e7cb1 : 0x7a4a6b;
    if (figure(firstRoom.u - 0.6, firstRoom.v, type !== "reparticao",
      firstRoom.side, shirt, 0x2c3138, skins[2])) npcs++;
  }

  // --- Fundir e expor colisão/estatísticas p/ main e auditoria ---
  const opaqueMesh = opaque.build(new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.82,
  }), "public-interior-opaque");
  const glassMesh = glass.build(new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.18, transparent: true,
    opacity: 0.55, side: THREE.DoubleSide,
  }), "public-interior-glass");
  const emissiveMesh = emissive.build(new THREE.MeshBasicMaterial({
    vertexColors: true,
  }), "public-interior-emissive");
  for (const mesh of [opaqueMesh, glassMesh, emissiveMesh]) {
    if (mesh) group.add(mesh);
  }
  if (signGeo.indices.length) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position",
      new THREE.Float32BufferAttribute(signGeo.positions, 3));
    geometry.setAttribute("uv",
      new THREE.Float32BufferAttribute(signGeo.uvs, 2));
    geometry.setIndex(signGeo.indices);
    const signs = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
      map: signAtlas(), side: THREE.DoubleSide,
    }));
    signs.name = "public-interior-signs";
    group.add(signs);
  }
  // Luz contida: 2 pontos (recepção + salas), sem estourar o A56.
  const lightA = new THREE.PointLight(0xfff1d8, 42, 26, 1.7);
  const [lax, laz] = toWorld(Math.min(2.4, D * 0.3), 0);
  lightA.position.set(lax, floorY + wallH - 0.45, laz);
  const lightB = new THREE.PointLight(0xffffff, 34, 26, 1.7);
  const [lbx, lbz] = toWorld(Math.min(D - 1.2, roomsStart + bandLen), 0);
  lightB.position.set(lbx, floorY + wallH - 0.45, lbz);
  group.add(lightA, lightB);

  const physics = new PhysicsWorld();
  physics.addColliders(colliders);
  const [spawnX, spawnZ] = toWorld(1.35, 0);
  let draws = 0;
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh && !group.userData.attendant) draws++;
    else if (obj instanceof THREE.Mesh) {
      // Atendente conta à parte: draws do interior são os da casca.
      let node: THREE.Object3D | null = obj;
      let inAttendant = false;
      const attendantGroup =
        (group.userData.attendant as AttendantLike).group;
      while (node) {
        if (node === attendantGroup) { inAttendant = true; break; }
        node = node.parent;
      }
      if (!inAttendant) draws++;
    }
  });
  const stats: PublicInteriorStats = {
    type,
    triangles: totalTris() + signGeo.indices.length / 3,
    draws,
    colliders: colliders.length,
    npcs,
    rooms,
    zones: [...zones],
    signs: [...signsUsed],
    caps: PUBLIC_INTERIOR_CAPS,
  };
  group.userData.obstacles = [];
  group.userData.furnitureAABBs = [];
  group.userData.obstacleRects = [];
  group.userData.physicsColliders = colliders;
  group.userData.interiorPhysics = physics;
  group.userData.floorY = floorY;
  group.userData.wallHeight = wallH;
  group.userData.publicInterior = stats;
  group.userData.spawn = { x: spawnX, z: spawnZ };
  group.userData.doorFacade = { x: fx, z: fz };
  // Refino 16: ponto de presença no balcão (setor/atendente
  // genéricos). Repartição nasce desativada/sem vínculo oficial;
  // fluxo informação/protocolo/agendamento é demonstrativo.
  const [presenceX, presenceZ] = toWorld(counterU - 0.9, 0);
  group.userData.presence = initialPresence("reparticao");
  group.userData.presencePoint = {
    x: presenceX, z: presenceZ, radius: 2.9,
  };
  return group;
}
