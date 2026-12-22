import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Building, Road, Vec2 } from "./buildings";

/**
 * Fase 3 — entrar na cidade.
 * Avatar em terceira pessoa, colisão com os prédios reais, portas
 * interagíveis nos POIs/comércios com interior gerado sob demanda e
 * um veículo dirigível. Tudo com primitivas e materiais reaproveitados
 * para continuar leve no celular.
 */

export interface PlaceLike {
  id?: string;
  name: string;
  category?: string;
  group?: string;
  x: number;
  y: number;
  z: number;
  lat?: number;
  lon?: number;
  phone?: string;
  website?: string;
  openingHours?: string;
  address?: string;
  brand?: string;
  operator?: string;
  unnamed?: boolean;
}

export type InteriorKind = "loja" | "restaurante" | "igreja" | "mercado" | "publico" | "generico";

export interface Enterable {
  place: PlaceLike;
  building: Building | null;
  polygon: Vec2[];
  base: number;
  height: number;
  door: THREE.Vector3;
  outward: Vec2;
  kind: InteriorKind;
}

// Todos os pontos comerciais/públicos têm porta e interior; ficam de
// fora só espaços abertos sem atendimento (praça, mirante, monumento).
const ENTERABLE_CATEGORIES = new Set([
  "restaurant", "cafe", "pub", "bar", "fast_food", "bakery", "ice_cream",
  "food_court", "seafood", "nightclub", "bbq", "outdoor_seating",
  "supermarket", "clothes", "furniture", "hardware", "department_store",
  "gift", "books", "hairdresser", "lottery", "post_office", "bank",
  "kiosk", "watches", "pet", "handicraft", "fishing", "dry_cleaning",
  "bicycle_rental", "yes", "craft", "lawyer", "fuel",
  "place_of_worship", "museum", "arts_centre", "gallery", "theatre",
  "cinema", "dance", "attraction", "castle", "coworking_space",
  "hotel", "hostel", "guest_house",
  "townhall", "police", "fire_station", "clinic", "hospital", "pharmacy",
  "school", "library", "courthouse", "government", "diplomatic",
  "district", "information", "community_centre", "social_facility",
  "bus_station", "building",
]);

export function interiorKind(place: PlaceLike): InteriorKind {
  const name = place.name.toLowerCase();
  const cat = place.category ?? "";
  if (cat === "place_of_worship" || /igreja|catedral|convento|mosteiro|capela|santuário/.test(name)) return "igreja";
  if (/mercado|supermercado/.test(name) || cat === "supermarket") return "mercado";
  if (["restaurant", "cafe", "pub", "bar", "fast_food", "bakery", "ice_cream"].includes(cat)) return "restaurante";
  if (["clothes", "furniture", "hardware", "department_store", "gift", "books", "hairdresser", "kiosk", "watches", "pet", "handicraft", "fishing", "dry_cleaning", "yes"].includes(cat)) return "loja";
  if (place.group === "publico" || place.group === "saude" ||
      ["townhall", "police", "fire_station", "post_office", "library",
       "courthouse", "government", "school", "clinic", "information",
       "community_centre", "social_facility", "lottery"].includes(cat)) return "publico";
  return "generico";
}

export function pointInPolygon(x: number, z: number, polygon: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, zi] = polygon[i];
    const [xj, zj] = polygon[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function closestOnSegment(
  px: number, pz: number, ax: number, az: number, bx: number, bz: number,
): { x: number; z: number; d2: number } {
  const dx = bx - ax, dz = bz - az;
  const len2 = dx * dx + dz * dz || 1;
  const t = THREE.MathUtils.clamp(((px - ax) * dx + (pz - az) * dz) / len2, 0, 1);
  const x = ax + dx * t, z = az + dz * t;
  return { x, z, d2: (px - x) ** 2 + (pz - z) ** 2 };
}

function centroid(polygon: Vec2[]): Vec2 {
  let x = 0, z = 0;
  for (const p of polygon) { x += p[0]; z += p[1]; }
  return [x / polygon.length, z / polygon.length];
}

/** Colisão 2D círculo × footprints reais, com grade espacial. */
export class CollisionWorld {
  private grid = new Map<string, number[]>();
  private cell = 26;

  constructor(private buildings: Building[]) {
    buildings.forEach((building, index) => {
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (const [x, z] of building.polygon) {
        minX = Math.min(minX, x); maxX = Math.max(maxX, x);
        minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
      }
      const pad = 3;
      for (let cx = Math.floor((minX - pad) / this.cell); cx <= Math.floor((maxX + pad) / this.cell); cx++) {
        for (let cz = Math.floor((minZ - pad) / this.cell); cz <= Math.floor((maxZ + pad) / this.cell); cz++) {
          const key = `${cx},${cz}`;
          const list = this.grid.get(key) ?? [];
          list.push(index);
          this.grid.set(key, list);
        }
      }
    });
  }

  private candidates(x: number, z: number): number[] {
    return this.grid.get(`${Math.floor(x / this.cell)},${Math.floor(z / this.cell)}`) ?? [];
  }

  buildingAt(x: number, z: number): Building | null {
    for (const index of this.candidates(x, z)) {
      const building = this.buildings[index];
      if (pointInPolygon(x, z, building.polygon)) return building;
    }
    return null;
  }

  nearestBuilding(x: number, z: number, maxDist: number): Building | null {
    let best: Building | null = null;
    let bestD2 = maxDist * maxDist;
    // Varre as células vizinhas cobrindo maxDist.
    const span = Math.ceil(maxDist / this.cell);
    const cx0 = Math.floor(x / this.cell), cz0 = Math.floor(z / this.cell);
    const seen = new Set<number>();
    for (let cx = cx0 - span; cx <= cx0 + span; cx++) {
      for (let cz = cz0 - span; cz <= cz0 + span; cz++) {
        for (const index of this.grid.get(`${cx},${cz}`) ?? []) {
          if (seen.has(index)) continue;
          seen.add(index);
          const building = this.buildings[index];
          if (pointInPolygon(x, z, building.polygon)) return building;
          for (let i = 0; i < building.polygon.length; i++) {
            const a = building.polygon[i];
            const b = building.polygon[(i + 1) % building.polygon.length];
            const c = closestOnSegment(x, z, a[0], a[1], b[0], b[1]);
            if (c.d2 < bestD2) { bestD2 = c.d2; best = building; }
          }
        }
      }
    }
    return best;
  }

  /**
   * Empurra o círculo para fora dos prédios (deslizando ao longo da
   * parede). Retorna true se houve contato.
   */
  resolve(pos: THREE.Vector3, radius: number, ignoreId?: number): boolean {
    let hit = false;
    for (let pass = 0; pass < 3; pass++) {
      let moved = false;
      for (const index of this.candidates(pos.x, pos.z)) {
        const building = this.buildings[index];
        if (building.id === ignoreId) continue;
        const poly = building.polygon;
        let closest = { x: 0, z: 0, d2: Infinity };
        for (let i = 0; i < poly.length; i++) {
          const a = poly[i], b = poly[(i + 1) % poly.length];
          const c = closestOnSegment(pos.x, pos.z, a[0], a[1], b[0], b[1]);
          if (c.d2 < closest.d2) closest = c;
        }
        const inside = pointInPolygon(pos.x, pos.z, poly);
        const dist = Math.sqrt(closest.d2);
        if (inside) {
          // Sai pela parede mais próxima, para fora dela.
          let dx = closest.x - pos.x, dz = closest.z - pos.z;
          const len = Math.hypot(dx, dz) || 1;
          dx /= len; dz /= len;
          pos.x = closest.x + dx * (radius + 0.02);
          pos.z = closest.z + dz * (radius + 0.02);
          hit = moved = true;
        } else if (dist < radius) {
          let dx = pos.x - closest.x, dz = pos.z - closest.z;
          const len = Math.hypot(dx, dz) || 1;
          dx /= len; dz /= len;
          pos.x = closest.x + dx * (radius + 0.02);
          pos.z = closest.z + dz * (radius + 0.02);
          hit = moved = true;
        }
      }
      if (!moved) break;
    }
    return hit;
  }

  /** Mantém o avatar dentro do interior (polígono com margem). */
  resolveInside(pos: THREE.Vector3, polygon: Vec2[], margin: number): void {
    let closest = { x: 0, z: 0, d2: Infinity };
    for (let i = 0; i < polygon.length; i++) {
      const a = polygon[i], b = polygon[(i + 1) % polygon.length];
      const c = closestOnSegment(pos.x, pos.z, a[0], a[1], b[0], b[1]);
      if (c.d2 < closest.d2) closest = c;
    }
    const [cx, cz] = centroid(polygon);
    const inside = pointInPolygon(pos.x, pos.z, polygon);
    const dist = Math.sqrt(closest.d2);
    if (!inside || dist < margin) {
      let dx = cx - closest.x, dz = cz - closest.z;
      const len = Math.hypot(dx, dz) || 1;
      dx /= len; dz /= len;
      pos.x = closest.x + dx * margin;
      pos.z = closest.z + dz * margin;
    }
  }
}

/** Associa POIs/landmarks a prédios e calcula a porta voltada para a rua. */
export function buildEnterables(
  places: PlaceLike[],
  collision: CollisionWorld,
  roads: Road[],
  heightAt: (x: number, z: number) => number,
): Enterable[] {
  const roadPoints = roads.flatMap((r) => r.points);
  const result: Enterable[] = [];
  const usedBuildings = new Set<number>();
  for (const place of places) {
    if (place.category && !ENTERABLE_CATEGORIES.has(place.category)) continue;
    const building = collision.nearestBuilding(place.x, place.z, 42);
    if (building && usedBuildings.has(building.id)) continue;
    if (building) usedBuildings.add(building.id);

    let polygon: Vec2[];
    let base: number;
    let height: number;
    if (building) {
      polygon = building.polygon;
      base = building.base;
      height = building.height;
    } else {
      // Sem footprint próximo: interior genérico 10×8 m no ponto real.
      polygon = [
        [place.x - 5, place.z - 4], [place.x + 5, place.z - 4],
        [place.x + 5, place.z + 4], [place.x - 5, place.z + 4],
      ];
      base = heightAt(place.x, place.z);
      height = 4;
    }
    const [cx, cz] = centroid(polygon);
    // Ponto de rua mais próximo do centro do prédio.
    let roadX = cx + 10, roadZ = cz, bestD2 = Infinity;
    for (const p of roadPoints) {
      const d2 = (p[0] - cx) ** 2 + (p[2] - cz) ** 2;
      if (d2 < bestD2) { bestD2 = d2; roadX = p[0]; roadZ = p[2]; }
    }
    // Aresta do footprint mais próxima da rua: é a fachada da porta.
    let doorX = cx, doorZ = cz, bestEdgeD2 = Infinity;
    for (let i = 0; i < polygon.length; i++) {
      const a = polygon[i], b = polygon[(i + 1) % polygon.length];
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1.6) continue;
      const c = closestOnSegment(roadX, roadZ, a[0], a[1], b[0], b[1]);
      if (c.d2 < bestEdgeD2) { bestEdgeD2 = c.d2; doorX = c.x; doorZ = c.z; }
    }
    let ox = doorX - cx, oz = doorZ - cz;
    const olen = Math.hypot(ox, oz) || 1;
    ox /= olen; oz /= olen;
    // Footprint fragmentado/pequeno (ex.: bancas de mercado no OSM):
    // interior mínimo jogável ao redor do centro, orientado pela porta.
    let area = 0;
    for (let i = 0; i < polygon.length; i++) {
      const a = polygon[i], b = polygon[(i + 1) % polygon.length];
      area += a[0] * b[1] - b[0] * a[1];
    }
    if (Math.abs(area / 2) < 70) {
      const vx = -oz, vz = ox;
      const rect: Vec2[] = [];
      for (const [du, dv] of [[-6.5, -4.75], [6.5, -4.75], [6.5, 4.75], [-6.5, 4.75]] as const) {
        rect.push([cx - ox * du + vx * dv, cz - oz * du + vz * dv]);
      }
      polygon = rect;
    }
    result.push({
      place, building, polygon, base, height,
      door: new THREE.Vector3(doorX + ox * 0.7, base, doorZ + oz * 0.7),
      outward: [ox, oz],
      kind: interiorKind(place),
    });
  }
  return result;
}

/** Portas visíveis em todas as fachadas interagíveis (geometria fundida). */
export function buildDoorMarkers(enterables: Enterable[]): THREE.Group {
  const frames: THREE.BufferGeometry[] = [];
  const panels: THREE.BufferGeometry[] = [];
  const matrix = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  for (const e of enterables) {
    if (!e.building) continue;
    const yaw = Math.atan2(e.outward[0], e.outward[1]);
    quat.setFromAxisAngle(up, yaw);
    const frame = new THREE.BoxGeometry(1.5, 2.5, 0.18);
    matrix.compose(
      new THREE.Vector3(e.door.x - e.outward[0] * 0.55, e.base + 1.25, e.door.z - e.outward[1] * 0.55),
      quat, new THREE.Vector3(1, 1, 1),
    );
    frame.applyMatrix4(matrix);
    frames.push(frame);
    const panel = new THREE.BoxGeometry(1.15, 2.25, 0.22);
    matrix.compose(
      new THREE.Vector3(e.door.x - e.outward[0] * 0.5, e.base + 1.13, e.door.z - e.outward[1] * 0.5),
      quat, new THREE.Vector3(1, 1, 1),
    );
    panel.applyMatrix4(matrix);
    panels.push(panel);
  }
  const group = new THREE.Group();
  if (frames.length) {
    group.add(new THREE.Mesh(
      mergeGeometries(frames, false)!,
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 }),
    ));
    group.add(new THREE.Mesh(
      mergeGeometries(panels, false)!,
      new THREE.MeshStandardMaterial({ color: 0x5b3a24, roughness: 0.8 }),
    ));
  }
  return group;
}

/** Placa com o nome real do lugar (canvas, uma por vez). */
export function createSign(name: string): THREE.Mesh {
  const canvas = document.createElement("canvas");
  canvas.width = 512; canvas.height = 96;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#17365d";
  ctx.beginPath();
  ctx.roundRect(2, 2, 508, 92, 18);
  ctx.fill();
  ctx.strokeStyle = "#f2c230";
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  let size = 44;
  ctx.font = `800 ${size}px system-ui, sans-serif`;
  while (ctx.measureText(name).width > 470 && size > 18) {
    size -= 2;
    ctx.font = `800 ${size}px system-ui, sans-serif`;
  }
  ctx.fillText(name, 256, 50);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(3.4, 0.64),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true, side: THREE.DoubleSide }),
  );
  return mesh;
}

const mat = (color: number, roughness = 0.8) =>
  new THREE.MeshStandardMaterial({ color, roughness });

export interface Avatar {
  group: THREE.Group;
  update: (dt: number, speed: number, grounded: boolean) => void;
  /** Idle do atendente: respiração e balanço leve atrás do balcão. */
  updateIdle: (dt: number) => void;
}

export interface AvatarStyle {
  skin?: number;
  shirt?: number;
  pants?: number;
  hair?: number;
  shoes?: number;
}

/** Tecido procedural (ruído fino + costura) para não parecer plástico. */
function fabricTexture(base: string, seam: string): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 128, 128);
  let seed = 777;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 5200; i++) {
    const v = 118 + Math.floor(random() * 40);
    ctx.fillStyle = `rgba(${v},${v},${v},0.16)`;
    ctx.fillRect(random() * 128, random() * 128, 1.6, 1.6);
  }
  ctx.strokeStyle = seam;
  ctx.lineWidth = 2;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.moveTo(6, 0); ctx.lineTo(6, 128);
  ctx.moveTo(122, 0); ctx.lineTo(122, 128);
  ctx.stroke();
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

const hex = (color: number): string =>
  `#${color.toString(16).padStart(6, "0")}`;

/**
 * Personagem conforme o conceito aprovado: proporções humanas reais
 * (~1,75 m, cabeça de ~24 cm), camiseta, jeans e tênis, rosto simples
 * mas realista (olhos, nariz, boca, orelhas, cabelo curto), membros
 * com cotovelo/joelho animados proceduralmente. Sem assets externos.
 * Frente = +z.
 */
export function createAvatar(style: AvatarStyle = {}): Avatar {
  const group = new THREE.Group();
  const skinColor = style.skin ?? 0x9c6642;
  const shirtColor = style.shirt ?? 0xd95f33;
  const pantsColor = style.pants ?? 0x2c4a73;
  const skin = new THREE.MeshStandardMaterial({ color: skinColor, roughness: 0.62 });
  const shirt = new THREE.MeshStandardMaterial({
    map: fabricTexture(hex(shirtColor), "rgba(0,0,0,0.35)"), roughness: 0.92,
  });
  const pants = new THREE.MeshStandardMaterial({
    map: fabricTexture(hex(pantsColor), "rgba(240,200,120,0.55)"), roughness: 0.95,
  });
  const shoes = mat(style.shoes ?? 0xe8e6e1, 0.55);
  const sole = mat(0x2b2b2e, 0.8);
  const hairMat = mat(style.hair ?? 0x1d150f, 0.88);
  const dark = mat(0x17110c, 0.5);

  // Tronco afunilado (ombros largos, cintura estreita) + quadril.
  const torso = new THREE.Mesh(
    new THREE.CylinderGeometry(0.205, 0.155, 0.58, 18), shirt,
  );
  torso.position.y = 1.24;
  torso.scale.set(1.18, 1, 0.72);
  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.21, 18, 12), shirt);
  chest.position.y = 1.50;
  chest.scale.set(1.22, 0.62, 0.74);
  const collar = new THREE.Mesh(
    new THREE.TorusGeometry(0.085, 0.022, 8, 18), shirt,
  );
  collar.position.y = 1.565;
  collar.rotation.x = Math.PI / 2;
  const hips = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.15, 0.24, 16), pants);
  hips.position.y = 0.93;
  hips.scale.set(1.12, 1, 0.76);
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.168, 0.168, 0.05, 16), mat(0x3a2a1c, 0.7));
  belt.position.y = 1.035;
  belt.scale.set(1.12, 1, 0.76);
  group.add(torso, chest, collar, hips, belt);

  // Cabeça com rosto: olhos, sobrancelhas, nariz, boca, orelhas, cabelo.
  const headGroup = new THREE.Group();
  headGroup.position.y = 1.60;
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.06, 0.11, 12), skin);
  neck.position.y = 0.0;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.118, 24, 18), skin);
  head.position.y = 0.135;
  head.scale.set(0.92, 1.08, 0.98);
  const jaw = new THREE.Mesh(new THREE.SphereGeometry(0.095, 18, 12), skin);
  jaw.position.set(0, 0.055, 0.018);
  jaw.scale.set(0.9, 0.82, 0.92);
  headGroup.add(neck, head, jaw);
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.0135, 10, 8), dark);
    eye.position.set(side * 0.042, 0.148, 0.108);
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.009, 0.01), hairMat);
    brow.position.set(side * 0.043, 0.178, 0.11);
    brow.rotation.z = -side * 0.12;
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.026, 10, 8), skin);
    ear.position.set(side * 0.108, 0.13, 0.005);
    ear.scale.set(0.45, 0.85, 0.65);
    headGroup.add(eye, brow, ear);
  }
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.055, 10), skin);
  nose.position.set(0, 0.112, 0.122);
  nose.rotation.x = Math.PI / 2.25;
  const mouth = new THREE.Mesh(
    new THREE.BoxGeometry(0.045, 0.009, 0.008), mat(0x7c4a3a, 0.7),
  );
  mouth.position.set(0, 0.062, 0.104);
  const hairCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.124, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.58),
    hairMat,
  );
  hairCap.position.set(0, 0.148, -0.008);
  hairCap.scale.set(0.95, 1.05, 1.0);
  hairCap.rotation.x = -0.16;
  const hairBack = new THREE.Mesh(new THREE.SphereGeometry(0.118, 20, 12), hairMat);
  hairBack.position.set(0, 0.145, -0.028);
  hairBack.scale.set(0.94, 1.0, 0.9);
  headGroup.add(nose, mouth, hairBack, hairCap);
  group.add(headGroup);

  // Membro em dois segmentos (ombro/cotovelo, quadril/joelho).
  const makeArm = (side: number) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.245, 1.50, 0);
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.056, 0.20, 4, 12), shirt);
    upper.position.y = -0.14;
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.062, 0.13, 12), shirt);
    sleeve.position.y = -0.07;
    shoulder.add(upper, sleeve);
    const elbow = new THREE.Group();
    elbow.position.y = -0.29;
    const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.046, 0.19, 4, 12), skin);
    forearm.position.y = -0.125;
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.11, 0.028), skin);
    hand.position.y = -0.30;
    elbow.add(forearm, hand);
    shoulder.add(elbow);
    shoulder.rotation.z = side * 0.09;
    group.add(shoulder);
    return { shoulder, elbow };
  };
  const makeLeg = (side: number) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.095, 0.88, 0);
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.078, 0.30, 4, 12), pants);
    thigh.position.y = -0.21;
    hip.add(thigh);
    const knee = new THREE.Group();
    knee.position.y = -0.44;
    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.058, 0.28, 4, 12), pants);
    shin.position.y = -0.19;
    knee.add(shin);
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.07, 0.27), shoes);
    shoe.position.set(0, -0.405, 0.055);
    const shoeSole = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.035, 0.29), sole);
    shoeSole.position.set(0, -0.442, 0.055);
    const toe = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 8), shoes);
    toe.position.set(0, -0.41, 0.185);
    toe.scale.set(0.95, 0.65, 1);
    knee.add(shoe, shoeSole, toe);
    hip.add(knee);
    group.add(hip);
    return { hip, knee };
  };
  const armL = makeArm(-1), armR = makeArm(1);
  const legL = makeLeg(-1), legR = makeLeg(1);
  group.traverse((obj) => { if (obj instanceof THREE.Mesh) obj.castShadow = true; });

  let phase = 0;
  let idlePhase = Math.random() * Math.PI * 2;
  const update = (dt: number, speed: number, grounded: boolean): void => {
    const moving = speed > 0.4;
    if (moving && grounded) phase += dt * (3.6 + speed * 1.05);
    const amp = moving ? Math.min(0.8, 0.3 + speed * 0.065) : 0;
    const swing = Math.sin(phase) * amp;
    const lerp = Math.min(1, dt * 14);
    const bend = (offset: number): number =>
      grounded ? Math.max(0, -Math.sin(phase + offset)) * amp * 1.15 : 0.5;
    legL.hip.rotation.x += ((grounded ? swing : 0.5) - legL.hip.rotation.x) * lerp;
    legR.hip.rotation.x += ((grounded ? -swing : -0.35) - legR.hip.rotation.x) * lerp;
    legL.knee.rotation.x += (bend(0) - legL.knee.rotation.x) * lerp;
    legR.knee.rotation.x += (bend(Math.PI) - legR.knee.rotation.x) * lerp;
    armL.shoulder.rotation.x += (-swing * 0.75 - armL.shoulder.rotation.x) * lerp;
    armR.shoulder.rotation.x += (swing * 0.75 - armR.shoulder.rotation.x) * lerp;
    const elbowBend = moving ? -0.45 - amp * 0.35 : -0.12;
    armL.elbow.rotation.x += (elbowBend - armL.elbow.rotation.x) * lerp;
    armR.elbow.rotation.x += (elbowBend - armR.elbow.rotation.x) * lerp;
    const bob = moving && grounded ? Math.abs(Math.sin(phase)) * 0.04 : 0;
    torso.position.y = 1.24 + bob;
    chest.position.y = 1.50 + bob;
    headGroup.position.y = 1.60 + bob;
    headGroup.rotation.y = moving ? Math.sin(phase) * 0.06 : 0;
    group.rotation.z = moving ? Math.sin(phase) * 0.025 : 0;
    group.rotation.x = moving ? Math.min(0.14, speed * 0.016) : 0;
  };
  const updateIdle = (dt: number): void => {
    idlePhase += dt;
    const breath = Math.sin(idlePhase * 1.6) * 0.012;
    chest.position.y = 1.50 + breath;
    chest.scale.y = 0.62 + breath * 0.7;
    headGroup.position.y = 1.60 + breath * 0.6;
    headGroup.rotation.y = Math.sin(idlePhase * 0.45) * 0.28;
    armL.shoulder.rotation.x = Math.sin(idlePhase * 1.6) * 0.03 - 0.08;
    armR.shoulder.rotation.x = -Math.sin(idlePhase * 1.6) * 0.03 - 0.08;
    armL.elbow.rotation.x = -0.55;
    armR.elbow.rotation.x = -0.55;
    group.rotation.z = Math.sin(idlePhase * 0.8) * 0.012;
  };
  return { group, update, updateIdle };
}

export interface Car {
  group: THREE.Group;
  wheels: THREE.Mesh[];
  frontPivots: THREE.Group[];
}

/** Placa genérica (sem número real) desenhada em canvas. */
function plateTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256; canvas.height = 84;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#f4f6f8";
  ctx.fillRect(0, 0, 256, 84);
  ctx.fillStyle = "#17365d";
  ctx.fillRect(0, 0, 256, 20);
  ctx.fillStyle = "#ffffff";
  ctx.font = "700 13px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("OLINDA · PE", 128, 15);
  ctx.fillStyle = "#111418";
  ctx.font = "800 40px system-ui, sans-serif";
  ctx.fillText("OLV·2026", 128, 62);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/**
 * Hatch conforme o conceito aprovado: silhueta extrudada do perfil
 * lateral real de um compacto, pintura vermelha metálica com verniz
 * (clearcoat), vidros com reflexo, faróis/lanternas, grade, maçanetas,
 * retrovisores, rodas com pneu e aro de liga, placa genérica.
 * Frente = +z. Sem marca nem asset externo.
 */
export function createCar(): Car {
  const group = new THREE.Group();
  const paint = new THREE.MeshPhysicalMaterial({
    color: 0xc1271f, roughness: 0.34, metalness: 0.55,
    clearcoat: 0.85, clearcoatRoughness: 0.22,
  });
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x16222e, roughness: 0.08, metalness: 0.1,
    clearcoat: 1, clearcoatRoughness: 0.06,
  });
  const trim = mat(0x1d2024, 0.65);
  const chrome = new THREE.MeshStandardMaterial({
    color: 0xd7dde3, roughness: 0.22, metalness: 0.9,
  });

  // Perfil lateral (z = comprimento, y = altura), extrudado na largura.
  const profile = (
    points: [number, number][], width: number, material: THREE.Material,
  ): THREE.Mesh => {
    const shape = new THREE.Shape();
    points.forEach(([z, y], i) => {
      if (i === 0) shape.moveTo(z, y);
      else shape.lineTo(z, y);
    });
    shape.closePath();
    const geometry = new THREE.ExtrudeGeometry(shape, {
      depth: width, bevelEnabled: true,
      bevelThickness: 0.045, bevelSize: 0.045, bevelSegments: 2,
      steps: 1,
    });
    // Extrusão sai em +z do shape: gira para largura em x, frente em +z.
    geometry.rotateY(-Math.PI / 2);
    geometry.translate(width / 2, 0, 0);
    const mesh = new THREE.Mesh(geometry, material);
    group.add(mesh);
    return mesh;
  };

  // Carroceria: para-choque, capô inclinado, cintura, traseira hatch.
  profile([
    [2.08, 0.30], [2.14, 0.52], [2.02, 0.72], [1.55, 0.86],
    [0.95, 0.94], [-1.55, 0.98], [-2.02, 0.94], [-2.12, 0.66],
    [-2.10, 0.34], [-1.55, 0.24], [1.45, 0.24],
  ], 1.66, paint);
  // Cabine envidraçada: para-brisa, teto e vigia traseiro inclinados.
  profile([
    [0.98, 0.92], [0.38, 1.42], [-0.78, 1.46], [-1.52, 1.02],
    [-1.58, 0.94], [0.92, 0.90],
  ], 1.46, glass);
  // Teto pintado sobre a cabine.
  profile([
    [0.42, 1.435], [-0.80, 1.475], [-0.95, 1.40], [0.30, 1.37],
  ], 1.50, paint);
  // Colunas A/C pintadas nas laterais da cabine.
  for (const side of [-1, 1]) {
    const pillarA = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.62, 0.10), paint);
    pillarA.position.set(side * 0.755, 1.18, 0.68);
    pillarA.rotation.x = 0.72;
    const pillarC = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.58, 0.16), paint);
    pillarC.position.set(side * 0.755, 1.20, -1.18);
    pillarC.rotation.x = -0.85;
    const pillarB = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.5, 0.07), trim);
    pillarB.position.set(side * 0.76, 1.18, -0.22);
    // Maçanetas e friso lateral.
    const handleF = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.035, 0.20), chrome);
    handleF.position.set(side * 0.885, 0.86, 0.28);
    const handleR = handleF.clone();
    handleR.position.z = -0.72;
    const sideTrim = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.07, 2.5), trim);
    sideTrim.position.set(side * 0.88, 0.52, -0.1);
    const mirrorArm = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.04, 0.05), trim);
    mirrorArm.position.set(side * 0.86, 1.06, 0.72);
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.15, 0.24), paint);
    mirror.position.set(side * 0.97, 1.08, 0.72);
    const mirrorGlass = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.12, 0.20), chrome);
    mirrorGlass.position.set(side * 0.97, 1.08, 0.585);
    group.add(pillarA, pillarC, pillarB, handleF, handleR, sideTrim,
      mirrorArm, mirror, mirrorGlass);
  }

  // Frente: grade, faróis, entrada de ar; traseira: lanternas.
  const grille = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.17, 0.06), trim);
  grille.position.set(0, 0.63, 2.13);
  grille.rotation.x = -0.12;
  const grilleBar = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.035, 0.02), chrome);
  grilleBar.position.set(0, 0.66, 2.165);
  const intake = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.16, 0.05), trim);
  intake.position.set(0, 0.36, 2.12);
  group.add(grille, grilleBar, intake);
  const lightMat = new THREE.MeshStandardMaterial({
    color: 0xf5f2df, emissive: 0xfff0b3, emissiveIntensity: 0.85, roughness: 0.25,
  });
  const tailMat = new THREE.MeshStandardMaterial({
    color: 0x7e1712, emissive: 0xb01e16, emissiveIntensity: 0.65, roughness: 0.3,
  });
  for (const side of [-1, 1]) {
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.15, 0.07), lightMat);
    head.position.set(side * 0.60, 0.70, 2.10);
    head.rotation.y = -side * 0.22;
    head.rotation.x = -0.1;
    const fog = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.04, 14), lightMat);
    fog.rotation.x = Math.PI / 2;
    fog.position.set(side * 0.68, 0.38, 2.13);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.16, 0.06), tailMat);
    tail.position.set(side * 0.58, 0.82, -2.10);
    tail.rotation.y = side * 0.15;
    group.add(head, fog, tail);
  }
  const plateMat = new THREE.MeshStandardMaterial({ map: plateTexture(), roughness: 0.5 });
  const plateF = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.15, 0.025), plateMat);
  plateF.position.set(0, 0.47, 2.16);
  const plateR = plateF.clone();
  plateR.position.set(0, 0.58, -2.14);
  plateR.rotation.y = Math.PI;
  const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.16, 12), chrome);
  exhaust.rotation.x = Math.PI / 2;
  exhaust.position.set(0.55, 0.24, -2.14);
  group.add(plateF, plateR, exhaust);

  // Rodas: pneu com sulco, aro de liga com raios, caixa de roda escura.
  const tireGeo = new THREE.TorusGeometry(0.245, 0.095, 12, 26);
  tireGeo.rotateY(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.20, 0.20, 0.10, 20);
  rimGeo.rotateZ(Math.PI / 2);
  const spokeGeo = new THREE.BoxGeometry(0.115, 0.34, 0.055);
  const archGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.1, 20, 1, false, 0, Math.PI);
  archGeo.rotateZ(Math.PI / 2);
  archGeo.rotateY(Math.PI / 2);
  const wheels: THREE.Mesh[] = [];
  const frontPivots: THREE.Group[] = [];
  for (const [x, z, front] of [[-0.80, 1.38, true], [0.80, 1.38, true], [-0.80, -1.38, false], [0.80, -1.38, false]] as const) {
    const arch = new THREE.Mesh(archGeo, trim);
    arch.position.set(x * 1.04, 0.36, z);
    group.add(arch);
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.34, z);
    const wheel = new THREE.Mesh(tireGeo, mat(0x17181a, 0.92));
    const rim = new THREE.Mesh(rimGeo, chrome);
    wheel.add(rim);
    for (let i = 0; i < 5; i++) {
      const spoke = new THREE.Mesh(spokeGeo, chrome);
      spoke.rotation.x = (i / 5) * Math.PI;
      wheel.add(spoke);
    }
    pivot.add(wheel);
    group.add(pivot);
    wheels.push(wheel);
    if (front) frontPivots.push(pivot);
  }
  group.traverse((obj) => { if (obj instanceof THREE.Mesh) obj.castShadow = true; });
  return { group, wheels, frontPivots };
}

/** Interior simples gerado sob demanda dentro do footprint real. */
export function buildInterior(e: Enterable): THREE.Group {
  const group = new THREE.Group();
  const [cx, cz] = centroid(e.polygon);
  const wallH = e.kind === "igreja"
    ? Math.min(Math.max(e.height - 1, 5), 11)
    : Math.min(Math.max(e.height - 0.6, 3), 4.6);
  const floorY = e.base + 0.16;

  const shape = new THREE.Shape();
  e.polygon.forEach(([x, z], i) => {
    if (i === 0) shape.moveTo(x, -z);
    else shape.lineTo(x, -z);
  });
  shape.closePath();
  const floorGeo = new THREE.ShapeGeometry(shape);
  floorGeo.rotateX(-Math.PI / 2);
  const floor = new THREE.Mesh(
    floorGeo,
    mat(e.kind === "igreja" ? 0xb8a888 : 0xcbb693, 0.95),
  );
  floor.position.y = floorY;
  floor.receiveShadow = true;
  const ceilGeo = new THREE.ShapeGeometry(shape);
  ceilGeo.rotateX(Math.PI / 2);
  const ceil = new THREE.Mesh(
    ceilGeo,
    new THREE.MeshStandardMaterial({ color: 0xf7f1e3, roughness: 1 }),
  );
  ceil.position.y = floorY + wallH;
  group.add(floor, ceil);

  const wallMat = new THREE.MeshStandardMaterial({
    color: e.kind === "igreja" ? 0xfdfaf2 : 0xf3e5c3,
    roughness: 0.95, // FrontSide: visível de dentro, não bloqueia a câmera fora
  });
  for (let i = 0; i < e.polygon.length; i++) {
    const a = e.polygon[i], b = e.polygon[(i + 1) % e.polygon.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 0.4) continue;
    const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
    let ix = cx - mx, iz = cz - mz;
    const il = Math.hypot(ix, iz) || 1;
    ix /= il; iz /= il;
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(len, wallH), wallMat);
    wall.position.set(mx + ix * 0.28, floorY + wallH / 2, mz + iz * 0.28);
    wall.lookAt(cx, floorY + wallH / 2, cz);
    wall.receiveShadow = true;
    group.add(wall);
  }

  // Eixos locais: u entra pela porta, v é lateral.
  const ux = -e.outward[0], uz = -e.outward[1];
  const vx = -uz, vz = ux;
  const at = (du: number, dv: number): [number, number] =>
    [cx + ux * du + vx * dv, cz + uz * du + vz * dv];
  const inside = (du: number, dv: number, margin = 1.1): boolean => {
    const [x, z] = at(du, dv);
    return pointInPolygon(x, z, e.polygon) &&
      Math.hypot(x - cx, z - cz) > 0; // margem fina tratada pelo chamador
    void margin;
  };
  const yaw = Math.atan2(ux, uz);
  const box = (
    du: number, dv: number, w: number, h: number, d: number,
    color: number, yBase = floorY,
  ): void => {
    if (!inside(du, dv)) return;
    const [x, z] = at(du, dv);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color, 0.85));
    mesh.position.set(x, yBase + h / 2, z);
    mesh.rotation.y = yaw;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  };

  if (e.kind === "igreja") {
    box(4.5, 0, 3.2, 1.15, 1.1, 0xffffff); // altar
    box(5.6, 0, 0.18, 2.6, 0.18, 0xe9b949); // cruz (haste)
    box(5.6, 0, 1.1, 0.18, 0.18, 0xe9b949, floorY + 1.7);
    for (const du of [-3.4, -1.6, 0.2, 2.0]) {
      box(du, -1.9, 2.6, 0.55, 0.55, 0x7a4a28); // bancos
      box(du, 1.9, 2.6, 0.55, 0.55, 0x7a4a28);
    }
  } else if (e.kind === "mercado") {
    for (const du of [-3, 0, 3]) {
      box(du, -2.6, 2.4, 1.0, 1.1, 0x3e7cb1);
      box(du, 2.6, 2.4, 1.0, 1.1, 0xe8a13a);
      box(du, -2.6, 2.2, 0.35, 0.9, 0x4e9a51, floorY + 1.0); // mercadoria
      box(du, 2.6, 2.2, 0.35, 0.9, 0xd64541, floorY + 1.0);
    }
    box(-5, 0, 3.4, 1.05, 0.9, 0x8a5a33); // caixa
  } else if (e.kind === "restaurante") {
    box(4.2, 0, 4.2, 1.1, 0.9, 0x6b4226); // balcão
    box(5.2, 0, 4.2, 1.9, 0.45, 0x8a5a33); // prateleira de fundo
    for (const [du, dv] of [[-3, -2.2], [-3, 2.2], [-0.4, -2.2], [-0.4, 2.2], [2, -2.4], [2, 2.4]] as const) {
      if (!inside(du, dv)) continue;
      const [x, z] = at(du, dv);
      const top = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.07, 18), mat(0xf7f1e3, 0.6));
      top.position.set(x, floorY + 0.76, z);
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.74, 8), mat(0x444444, 0.6));
      leg.position.set(x, floorY + 0.37, z);
      top.castShadow = true;
      group.add(top, leg);
      box(du - 0.85, dv, 0.42, 0.5, 0.42, 0x3e7cb1);
      box(du + 0.85, dv, 0.42, 0.5, 0.42, 0xe4572e);
    }
  } else if (e.kind === "loja") {
    box(3.6, 0, 3.2, 1.05, 0.9, 0x24507e); // balcão/caixa
    for (const dv of [-3.2, 3.2]) {
      for (const du of [-3.4, -0.6, 2.2]) {
        box(du, dv, 2.2, 1.9, 0.5, 0x8a5a33); // estante
        box(du, dv * 0.92, 2.0, 0.4, 0.42, 0xf2c230, floorY + 1.15);
      }
    }
    box(-1.5, 0, 1.6, 0.9, 1.0, 0xe58bb1); // expositor central
  } else if (e.kind === "publico") {
    // Órgão público / saúde / lotérica: balcão, senha, espera, guichês.
    box(3.8, 0, 4.4, 1.08, 0.9, 0x24507e); // balcão de atendimento
    box(3.8, 0, 4.4, 0.08, 1.0, 0xf2c230, floorY + 1.08); // tampo
    box(5.4, -2.6, 1.7, 2.1, 0.45, 0x8a5a33); // arquivo
    box(5.4, 2.6, 1.7, 2.1, 0.45, 0x8a5a33);
    box(-4.6, 3.1, 0.55, 1.5, 0.45, 0x17365d); // totem de senha
    for (const [du, dv] of [[-2.8, -2.1], [-2.8, -1.2], [-2.8, 1.2], [-2.8, 2.1],
                            [-0.6, -2.3], [-0.6, 2.3], [1.4, -2.5], [1.4, 2.5]] as const) {
      box(du, dv, 0.52, 0.52, 0.52, 0x39a7a5); // cadeiras de espera
      box(du - 0.28, dv, 0.08, 0.95, 0.52, 0x2b7f7d);
    }
  } else {
    box(3.8, 0, 3.6, 1.05, 0.9, 0x5b6a80); // balcão de atendimento
    for (const [du, dv] of [[-2.6, -2], [-2.6, 2], [0.2, -2.4], [0.2, 2.4]] as const) {
      box(du, dv, 0.55, 0.55, 0.55, 0x39a7a5); // cadeiras
    }
    box(5.2, -2.4, 1.8, 2.0, 0.45, 0x8a5a33);
    box(5.2, 2.4, 1.8, 2.0, 0.45, 0x8a5a33);
  }

  // Atendente virtual atrás do balcão (futuro agente de IA ou humano
  // em home office — ver docs/PARCEIROS.md). Uniforme por tipo de ponto.
  const attendantStyles: Record<InteriorKind, AvatarStyle> = {
    restaurante: { shirt: 0xf3ead8, pants: 0x333a44, skin: 0x7a4a2b },
    loja: { shirt: 0x24507e, pants: 0x2c3138, skin: 0xb07a4f },
    mercado: { shirt: 0x2e7d4f, pants: 0x2c4a73, skin: 0x8d5524 },
    publico: { shirt: 0xe8edf2, pants: 0x24344d, skin: 0x9c6642 },
    igreja: { shirt: 0xf7f3e8, pants: 0x4a4238, skin: 0xa06a42 },
    generico: { shirt: 0x5b6a80, pants: 0x2c3138, skin: 0x8d5524 },
  };
  const attendantSpots: [number, number][] =
    e.kind === "mercado" ? [[4.6, 0], [4.6, 1.6], [-3.9, 0]]
    : e.kind === "igreja" ? [[3.4, 2.6], [3.4, -2.6], [1.8, 2.8]]
    : [[4.85, 0], [4.7, 1.1], [4.7, -1.1], [4.2, 0]];
  for (const [du, dv] of attendantSpots) {
    if (!inside(du, dv)) continue;
    const attendant = createAvatar(attendantStyles[e.kind]);
    const [ax2, az2] = at(du, dv);
    attendant.group.position.set(ax2, floorY, az2);
    // Olha para a porta (quem entra), de frente para o balcão.
    attendant.group.rotation.y = Math.atan2(-ux, -uz);
    group.add(attendant.group);
    group.userData.attendant = attendant;
    break;
  }

  const sign = createSign(e.place.name);
  const [sx, sz] = at(4.8, 0);
  sign.position.set(sx, floorY + Math.min(wallH - 0.7, 3.1), sz);
  sign.rotation.y = Math.atan2(-ux, -uz);
  group.add(sign);

  const light = new THREE.PointLight(0xffe6b8, 55, 34, 1.7);
  light.position.set(cx, floorY + wallH - 0.5, cz);
  group.add(light);
  const ambient = new THREE.PointLight(0xffffff, 14, 22, 1.8);
  const [ax, az] = at(-3, 0);
  ambient.position.set(ax, floorY + wallH - 0.6, az);
  group.add(ambient);
  return group;
}


/** Cor do pino por grupo de ponto (legenda no HUD). */
export const GROUP_COLORS: Record<string, number> = {
  alimentacao: 0xe4572e,
  comercio: 0xf2a007,
  hospedagem: 0x8e5bb5,
  publico: 0x24507e,
  saude: 0xd64541,
  cultura_turismo: 0x1b9aaa,
  lazer: 0x4e9a51,
  religiao: 0xc9a227,
  servicos: 0x5b6a80,
};

export const GROUP_LABELS: Record<string, string> = {
  alimentacao: "Alimentação",
  comercio: "Comércio",
  hospedagem: "Hospedagem",
  publico: "Público",
  saude: "Saúde",
  cultura_turismo: "Cultura e turismo",
  lazer: "Lazer",
  religiao: "Religião",
  servicos: "Serviços",
};

export interface Pins {
  mesh: THREE.InstancedMesh;
  /** Mostra só pinos num raio do jogador e escala pela distância. */
  update: (focus: THREE.Vector3, camera: THREE.Camera) => number;
}

/**
 * Pinos de todos os pontos comerciais/públicos, instanciados (1 draw
 * call para os 239). Sem poluir: só aparecem num raio do jogador,
 * encolhem de perto e somem dentro de interior (controle no main).
 */
export function buildPins(places: PlaceLike[]): Pins {
  const head = new THREE.SphereGeometry(0.42, 14, 10);
  head.translate(0, 1.05, 0);
  const tip = new THREE.ConeGeometry(0.30, 1.05, 14);
  tip.rotateX(Math.PI);
  tip.translate(0, 0.42, 0);
  const geometry = mergeGeometries([head, tip], false)!;
  const material = new THREE.MeshStandardMaterial({
    roughness: 0.45, emissive: 0x222222, emissiveIntensity: 0.35,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, places.length);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  const color = new THREE.Color();
  places.forEach((place, i) => {
    color.setHex(GROUP_COLORS[place.group ?? "servicos"] ?? 0x5b6a80);
    mesh.setColorAt(i, color);
  });
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

  const matrix = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  const update = (focus: THREE.Vector3, camera: THREE.Camera): number => {
    let visible = 0;
    const camDist = camera.position.distanceTo(focus);
    // Vista de cima/longe: raio maior; andando: só o entorno.
    const radius = THREE.MathUtils.clamp(camDist * 2.6, 260, 2400);
    places.forEach((place, i) => {
      const d = Math.hypot(place.x - focus.x, place.z - focus.z);
      if (d > radius) {
        mesh.setMatrixAt(i, hidden);
        return;
      }
      visible++;
      const s = THREE.MathUtils.clamp(camDist / 55, 0.38, 9) *
        THREE.MathUtils.clamp(d / 300, 0.7, 1.6);
      pos.set(place.x, place.y + 5.4 + Math.sin(performance.now() / 700 + i) * 0.18, place.z);
      scale.setScalar(s);
      matrix.compose(pos, quat, scale);
      mesh.setMatrixAt(i, matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    return visible;
  };
  return { mesh, update };
}

export function disposeGroup(group: THREE.Group): void {
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      const material = obj.material as THREE.Material & { map?: THREE.Texture };
      material.map?.dispose();
      material.dispose();
    }
  });
}
