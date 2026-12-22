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
  /** Personagem principal conforme a referência aprovada (docs/concepts). */
  hero?: boolean;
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

/** Denim azul médio com trama, desbotado central e costura laranja. */
function denimTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  const grad = ctx.createLinearGradient(0, 0, 256, 0);
  grad.addColorStop(0, "#3d5f86");
  grad.addColorStop(0.5, "#5d82ab");
  grad.addColorStop(1, "#3d5f86");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  let seed = 4242;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 9000; i++) {
    const light = random() > 0.5;
    ctx.fillStyle = light ? "rgba(200,220,245,0.13)" : "rgba(18,34,58,0.16)";
    ctx.fillRect(random() * 256, random() * 256, 2.2, 1);
  }
  ctx.strokeStyle = "rgba(216,164,92,0.5)";
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 4]);
  ctx.beginPath(); ctx.moveTo(0, 250); ctx.lineTo(256, 250); ctx.stroke();
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Pele com tatuagem escura (traços e escrita) para o braço direito. */
function tattooTexture(skin: string): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = skin;
  ctx.fillRect(0, 0, 256, 256);
  let seed = 1313;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  ctx.strokeStyle = "rgba(28,24,30,0.88)";
  for (let i = 0; i < 46; i++) {
    ctx.lineWidth = 1.4 + random() * 2.6;
    ctx.beginPath();
    const x = random() * 256, y = random() * 256;
    ctx.moveTo(x, y);
    ctx.bezierCurveTo(
      x + (random() - 0.5) * 90, y + (random() - 0.5) * 60,
      x + (random() - 0.5) * 90, y + (random() - 0.5) * 60,
      x + (random() - 0.5) * 110, y + (random() - 0.5) * 80,
    );
    ctx.stroke();
  }
  ctx.fillStyle = "rgba(28,24,30,0.85)";
  ctx.font = "italic 700 17px Georgia, serif";
  for (let i = 0; i < 7; i++) {
    ctx.save();
    ctx.translate(random() * 200, 24 + random() * 220);
    ctx.rotate((random() - 0.5) * 0.7);
    ctx.fillText("fé · família", 0, 0);
    ctx.restore();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Bolso traseiro do jeans com costura, desenhado em canvas. */
function pocketTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, 128, 128);
  ctx.fillStyle = "#46698f";
  ctx.beginPath();
  ctx.moveTo(14, 10); ctx.lineTo(114, 10); ctx.lineTo(108, 92);
  ctx.lineTo(64, 120); ctx.lineTo(20, 92); ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = "rgba(216,164,92,0.95)";
  ctx.lineWidth = 3;
  ctx.setLineDash([6, 4]);
  ctx.stroke();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * Personagem principal conforme a referência aprovada em
 * docs/concepts/avatar-referencia.webp: homem brasileiro ~1,75 m, pele
 * morena, cabelo curto cacheado com degradê, barba curta desenhada,
 * camiseta off-white lisa, jeans azul slim com barra dobrada, tênis
 * branco, tatuagem no braço direito, cordão prateado com cruz, relógio
 * preto no pulso esquerdo e pulseira no direito. Atendentes usam o
 * mesmo corpo com uniforme (sem os acessórios do personagem).
 * Frente = +z (braço direito em +x).
 */
export function createAvatar(style: AvatarStyle = {}): Avatar {
  const hero = style.hero ?? false;
  const group = new THREE.Group();
  const skinColor = style.skin ?? 0x8a5638;
  const shirtColor = style.shirt ?? 0xefe9dd;
  const pantsColor = style.pants ?? 0x4a6f96;
  const skin = new THREE.MeshStandardMaterial({ color: skinColor, roughness: 0.58 });
  const tattooSkin = new THREE.MeshStandardMaterial({
    map: tattooTexture(hex(skinColor)), roughness: 0.58,
  });
  const shirt = new THREE.MeshStandardMaterial({
    map: fabricTexture(hex(shirtColor), "rgba(0,0,0,0)"), roughness: 0.94,
  });
  const pants = hero
    ? new THREE.MeshStandardMaterial({ map: denimTexture(), roughness: 0.95 })
    : new THREE.MeshStandardMaterial({
        map: fabricTexture(hex(pantsColor), "rgba(240,200,120,0.55)"), roughness: 0.95,
      });
  const shoes = mat(style.shoes ?? 0xf2f0ec, 0.5);
  const hairMat = mat(style.hair ?? 0x17110d, 0.92);
  const dark = mat(0x17110c, 0.45);
  const silver = new THREE.MeshStandardMaterial({
    color: 0xc9ced4, roughness: 0.28, metalness: 0.9,
  });

  // Tronco: camiseta solta, ombros, barra na altura do quadril.
  const torso = new THREE.Mesh(
    new THREE.CylinderGeometry(0.20, 0.165, 0.54, 20), shirt,
  );
  torso.position.y = 1.23;
  torso.scale.set(1.16, 1, 0.70);
  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.205, 20, 14), shirt);
  chest.position.y = 1.47;
  chest.scale.set(1.20, 0.60, 0.72);
  const hem = new THREE.Mesh(new THREE.CylinderGeometry(0.172, 0.176, 0.055, 20), shirt);
  hem.position.y = 0.975;
  hem.scale.set(1.16, 1, 0.70);
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.078, 0.018, 8, 20), shirt);
  collar.position.y = 1.545;
  collar.rotation.x = Math.PI / 2;
  collar.scale.set(1, 0.85, 1);
  const hips = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.15, 0.26, 18), pants);
  hips.position.y = 0.90;
  hips.scale.set(1.10, 1, 0.74);
  const belt = new THREE.Mesh(
    new THREE.CylinderGeometry(0.160, 0.160, 0.04, 18), mat(0x191919, 0.55),
  );
  belt.position.y = 1.005;
  belt.scale.set(1.10, 1, 0.74);
  group.add(torso, chest, hem, collar, hips, belt);

  if (hero) {
    // Bolsos traseiros do jeans + braguilha/botão na frente.
    const pocketMat = new THREE.MeshStandardMaterial({
      map: pocketTexture(), transparent: true, roughness: 0.95,
      polygonOffset: true, polygonOffsetFactor: -1,
    });
    for (const side of [-1, 1]) {
      const pocket = new THREE.Mesh(new THREE.PlaneGeometry(0.125, 0.14), pocketMat);
      pocket.position.set(side * 0.088, 0.905, -0.126);
      pocket.rotation.y = Math.PI;
      pocket.rotation.x = 0.10;
      group.add(pocket);

    }
    const button = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.01, 12), silver);
    button.rotation.x = Math.PI / 2;
    button.position.set(0, 0.985, 0.126);
    group.add(button);

    // Cordão prateado com cruz sobre o peito.
    const chain = new THREE.Mesh(new THREE.TorusGeometry(0.10, 0.0085, 6, 28), silver);
    chain.position.set(0, 1.43, 0.105);
    chain.rotation.x = 1.08;
    chain.scale.set(0.92, 1.25, 1);
    const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.064, 0.008), silver);
    crossV.position.set(0, 1.30, 0.168);
    const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.014, 0.008), silver);
    crossH.position.set(0, 1.313, 0.168);
    group.add(chain, crossV, crossH);
  }

  // Cabeça: rosto, barba desenhada, cabelo cacheado com degradê.
  const headGroup = new THREE.Group();
  headGroup.position.y = 1.545;
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.058, 0.12, 14), skin);
  neck.position.y = 0.01;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.113, 26, 20), skin);
  head.position.y = 0.135;
  head.scale.set(0.90, 1.10, 0.97);
  const jaw = new THREE.Mesh(new THREE.SphereGeometry(0.092, 20, 14), skin);
  jaw.position.set(0, 0.052, 0.016);
  jaw.scale.set(0.88, 0.85, 0.90);
  headGroup.add(neck, head, jaw);
  for (const side of [-1, 1]) {
    const eyeWhite = new THREE.Mesh(
      new THREE.SphereGeometry(0.011, 12, 10), mat(0xe8ded2, 0.35),
    );
    eyeWhite.position.set(side * 0.040, 0.150, 0.098);
    eyeWhite.scale.set(1.25, 0.62, 0.45);
    const iris = new THREE.Mesh(new THREE.SphereGeometry(0.0068, 10, 8), dark);
    iris.position.set(side * 0.040, 0.150, 0.104);
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.010, 0.012), hairMat);
    brow.position.set(side * 0.041, 0.182, 0.104);
    brow.rotation.z = -side * 0.10;
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.027, 12, 10), skin);
    ear.position.set(side * 0.102, 0.132, 0.004);
    ear.scale.set(0.42, 0.85, 0.62);
    headGroup.add(eyeWhite, iris, brow, ear);
  }
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.019, 0.052, 12), skin);
  nose.position.set(0, 0.112, 0.116);
  nose.rotation.x = Math.PI / 2.3;
  const lips = new THREE.Mesh(
    new THREE.SphereGeometry(0.024, 14, 10), mat(0x8a5748, 0.6),
  );
  lips.position.set(0, 0.064, 0.098);
  lips.scale.set(1.05, 0.42, 0.5);
  headGroup.add(nose, lips);

  if (hero) {
    // Barba curta: volume na mandíbula/queixo + bigode, boca livre.
    const beard = new THREE.Mesh(new THREE.SphereGeometry(0.092, 22, 16), hairMat);
    beard.position.set(0, 0.042, 0.038);
    beard.scale.set(0.88, 0.72, 0.78);
    const beardCut = new THREE.Mesh(new THREE.SphereGeometry(0.086, 20, 14), skin);
    beardCut.position.set(0, 0.098, 0.040);
    beardCut.scale.set(0.84, 0.74, 0.86);
    const mustache = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.014, 0.016), hairMat);
    mustache.position.set(0, 0.082, 0.104);
    const earring = new THREE.Mesh(new THREE.TorusGeometry(0.011, 0.0035, 6, 14), silver);
    earring.position.set(-0.104, 0.104, 0.004);
    earring.rotation.y = Math.PI / 2;
    headGroup.add(beard, beardCut, mustache, earring);
    headGroup.add(lips); // lábios por cima da barba
  }

  // Cabelo: base curta (degradê nas laterais) + cachos no topo.
  const hairBase = new THREE.Mesh(
    new THREE.SphereGeometry(0.118, 26, 18, 0, Math.PI * 2, 0, Math.PI * 0.62),
    hairMat,
  );
  hairBase.position.set(0, 0.142, -0.010);
  hairBase.scale.set(0.93, 1.06, 0.99);
  hairBase.rotation.x = -0.14;
  headGroup.add(hairBase);
  if (hero) {
    let seed = 99;
    const random = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const curlGeo = new THREE.SphereGeometry(0.021, 8, 6);
    for (let i = 0; i < 64; i++) {
      const angle = random() * Math.PI * 2;
      const radius = Math.sqrt(random()) * 0.082;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius * 1.05 - 0.012;
      const y = 0.238 - radius * radius * 2.4 + random() * 0.012;
      const curl = new THREE.Mesh(curlGeo, hairMat);
      curl.position.set(x, y, z);
      curl.scale.setScalar(0.8 + random() * 0.55);
      headGroup.add(curl);
    }
  }
  group.add(headGroup);

  // Membro em dois segmentos (ombro/cotovelo, quadril/joelho).
  const makeArm = (side: number) => {
    const isRight = side > 0;
    const armSkin = hero && isRight ? tattooSkin : skin;
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.238, 1.455, 0);
    const deltoid = new THREE.Mesh(new THREE.SphereGeometry(0.068, 14, 12), shirt);
    deltoid.position.y = -0.02;
    deltoid.scale.set(0.9, 1.05, 0.95);
    const upper = new THREE.Mesh(
      new THREE.CylinderGeometry(0.054, 0.046, 0.27, 14), armSkin,
    );
    upper.position.y = -0.155;
    // Manga curta da camiseta até o meio do braço.
    const sleeve = new THREE.Mesh(
      new THREE.CylinderGeometry(0.066, 0.060, 0.17, 14), shirt,
    );
    sleeve.position.y = -0.095;
    const sleeveHem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.062, 0.062, 0.025, 14), shirt,
    );
    sleeveHem.position.y = -0.175;
    shoulder.add(deltoid, upper, sleeve, sleeveHem);
    const elbow = new THREE.Group();
    elbow.position.y = -0.29;
    const forearm = new THREE.Mesh(
      new THREE.CylinderGeometry(0.044, 0.036, 0.25, 14), armSkin,
    );
    forearm.position.y = -0.125;
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.105, 0.026), skin);
    hand.position.y = -0.30;
    const fingers = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.05, 0.024), skin);
    fingers.position.y = -0.365;
    elbow.add(forearm, hand, fingers);
    if (hero && !isRight) {
      // Relógio preto no pulso esquerdo + anel prateado.
      const strap = new THREE.Mesh(
        new THREE.CylinderGeometry(0.043, 0.043, 0.035, 14), mat(0x141518, 0.6),
      );
      strap.position.y = -0.235;
      const watchFace = new THREE.Mesh(
        new THREE.BoxGeometry(0.045, 0.02, 0.05), mat(0x23262b, 0.35),
      );
      watchFace.position.set(0, -0.235, 0.038);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.013, 0.004, 6, 14), silver);
      ring.position.set(0.012, -0.345, 0);
      ring.rotation.x = Math.PI / 2;
      elbow.add(strap, watchFace, ring);
    }
    if (hero && isRight) {
      // Pulseira escura no pulso direito.
      for (const dy of [-0.228, -0.248]) {
        const bracelet = new THREE.Mesh(
          new THREE.TorusGeometry(0.040, 0.006, 6, 18), mat(0x2a2320, 0.7),
        );
        bracelet.position.y = dy;
        bracelet.rotation.x = Math.PI / 2;
        elbow.add(bracelet);
      }
    }
    shoulder.add(elbow);
    shoulder.rotation.z = side * 0.085;
    group.add(shoulder);
    return { shoulder, elbow };
  };
  const makeLeg = (side: number) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.093, 0.86, 0);
    const thigh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.088, 0.066, 0.40, 16), pants,
    );
    thigh.position.y = -0.20;
    hip.add(thigh);
    const knee = new THREE.Group();
    knee.position.y = -0.42;
    const shin = new THREE.Mesh(
      new THREE.CylinderGeometry(0.062, 0.048, 0.40, 16), pants,
    );
    shin.position.y = -0.16;
    knee.add(shin);
    if (hero) {
      // Barra dobrada do jeans no tornozelo (lado claro do tecido).
      const cuff = new THREE.Mesh(
        new THREE.CylinderGeometry(0.052, 0.054, 0.075, 16),
        new THREE.MeshStandardMaterial({ color: 0x7d9cbd, roughness: 0.95 }),
      );
      cuff.position.y = -0.345;
      const ankle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.034, 0.032, 0.05, 12), skin,
      );
      ankle.position.y = -0.40;
      knee.add(cuff, ankle);
    }
    // Tênis branco de cano baixo com sola grossa e faixa lateral escura.
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.100, 0.068, 0.27), shoes);
    shoe.position.set(0, -0.452, 0.048);
    const toe = new THREE.Mesh(new THREE.SphereGeometry(0.047, 14, 10), shoes);
    toe.position.set(0, -0.458, 0.168);
    toe.scale.set(0.98, 0.62, 1.05);
    const heel = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.085, 0.07), shoes);
    heel.position.set(0, -0.442, -0.055);
    const sole = new THREE.Mesh(
      new THREE.BoxGeometry(0.098, 0.034, 0.28), mat(0xe9e6df, 0.65),
    );
    sole.position.set(0, -0.493, 0.05);
    knee.add(shoe, toe, heel, sole);
    if (hero) {
      const stripe = new THREE.Mesh(
        new THREE.BoxGeometry(0.006, 0.028, 0.13), mat(0x22242a, 0.6),
      );
      stripe.position.set(side * 0.048, -0.452, 0.03);
      stripe.rotation.x = -0.25;
      const laces = new THREE.Mesh(
        new THREE.BoxGeometry(0.055, 0.012, 0.11), mat(0xdcd8d0, 0.8),
      );
      laces.position.set(0, -0.418, 0.085);
      laces.rotation.x = 0.18;
      knee.add(stripe, laces);
    }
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
    torso.position.y = 1.23 + bob;
    chest.position.y = 1.47 + bob;
    headGroup.position.y = 1.545 + bob;
    headGroup.rotation.y = moving ? Math.sin(phase) * 0.06 : 0;
    group.rotation.z = moving ? Math.sin(phase) * 0.025 : 0;
    group.rotation.x = moving ? Math.min(0.14, speed * 0.016) : 0;
  };
  const updateIdle = (dt: number): void => {
    idlePhase += dt;
    const breath = Math.sin(idlePhase * 1.6) * 0.012;
    chest.position.y = 1.47 + breath;
    chest.scale.y = 0.60 + breath * 0.7;
    headGroup.position.y = 1.545 + breath * 0.6;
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
  /** Interior (painel/volante/bancos) p/ câmera em primeira pessoa. */
  cockpit: THREE.Group;
  steeringWheel: THREE.Group;
}

/** Cilindro entre dois pontos (braços, colunas, alavancas). */
function limb(
  from: THREE.Vector3, to: THREE.Vector3, radius: number,
  material: THREE.Material,
): THREE.Mesh {
  const dir = to.clone().sub(from);
  const len = dir.length();
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius * 0.88, len, 12), material,
  );
  mesh.position.copy(from).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(
    new THREE.Vector3(0, 1, 0), dir.normalize(),
  );
  return mesh;
}

/** Tela central: mapa de Olinda + rádio, desenhados em canvas. */
function screenTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512; canvas.height = 320;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#0d1b26";
  ctx.fillRect(0, 0, 512, 320);
  // Mapa estilizado: mar à direita, ruas e rota.
  ctx.fillStyle = "#123a4d";
  ctx.fillRect(372, 0, 140, 320);
  ctx.strokeStyle = "rgba(190,215,230,0.5)";
  ctx.lineWidth = 2;
  for (let i = 0; i < 7; i++) {
    ctx.beginPath();
    ctx.moveTo(0, 34 + i * 44);
    ctx.bezierCurveTo(130, 20 + i * 46, 250, 58 + i * 40, 386, 30 + i * 44);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(36 + i * 52, 0);
    ctx.lineTo(10 + i * 58, 320);
    ctx.stroke();
  }
  ctx.strokeStyle = "#ffb03a";
  ctx.lineWidth = 7;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(58, 286);
  ctx.bezierCurveTo(150, 220, 196, 196, 262, 140);
  ctx.lineTo(330, 78);
  ctx.stroke();
  ctx.fillStyle = "#ffffff";
  ctx.beginPath(); ctx.arc(58, 286, 10, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#e5483c";
  ctx.beginPath(); ctx.arc(330, 78, 11, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.beginPath(); ctx.arc(330, 78, 4.5, 0, Math.PI * 2); ctx.fill();
  ctx.font = "700 25px system-ui, sans-serif";
  ctx.fillText("Sítio Histórico · Olinda", 26, 42);
  ctx.font = "500 20px system-ui, sans-serif";
  ctx.fillStyle = "#a9c6d4";
  ctx.fillText("1,2 km · 4 min", 26, 72);
  // Barra inferior: rádio e relógio.
  ctx.fillStyle = "rgba(6,14,20,0.92)";
  ctx.fillRect(0, 262, 512, 58);
  ctx.fillStyle = "#ffb03a";
  ctx.font = "800 24px system-ui, sans-serif";
  ctx.fillText("FM 98,5", 26, 300);
  ctx.fillStyle = "#d7e6ee";
  ctx.font = "500 19px system-ui, sans-serif";
  ctx.fillText("Rádio Olinda", 140, 300);
  ctx.textAlign = "right";
  ctx.font = "700 24px system-ui, sans-serif";
  ctx.fillText("09:41", 486, 300);
  ctx.textAlign = "left";
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** Quadro de instrumentos: velocímetro e conta-giros com agulhas. */
function clusterTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512; canvas.height = 208;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#0c0f13";
  ctx.fillRect(0, 0, 512, 208);
  const dial = (
    cx: number, max: number, step: number, value: number,
    label: string, redFrom: number,
  ) => {
    const cy = 104, r = 88;
    ctx.strokeStyle = "#3c4652";
    ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
    const angle = (v: number) => Math.PI * 0.75 + (v / max) * Math.PI * 1.5;
    // Arco vermelho da faixa final.
    ctx.strokeStyle = "#c02418";
    ctx.lineWidth = 7;
    ctx.beginPath(); ctx.arc(cx, cy, r - 9, angle(redFrom), angle(max)); ctx.stroke();
    ctx.fillStyle = "#e8eef2";
    ctx.font = "700 21px system-ui, sans-serif";
    ctx.textAlign = "center";
    for (let v = 0; v <= max; v += step) {
      const a = angle(v);
      const x1 = cx + Math.cos(a) * (r - 18), y1 = cy + Math.sin(a) * (r - 18);
      const x2 = cx + Math.cos(a) * (r - 30), y2 = cy + Math.sin(a) * (r - 30);
      ctx.strokeStyle = "#cfd8df";
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      ctx.fillText(String(v), cx + Math.cos(a) * (r - 50), cy + Math.sin(a) * (r - 50) + 7);
    }
    // Agulha.
    const a = angle(value);
    ctx.strokeStyle = "#ffb03a";
    ctx.lineWidth = 6;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(cx - Math.cos(a) * 16, cy - Math.sin(a) * 16);
    ctx.lineTo(cx + Math.cos(a) * (r - 26), cy + Math.sin(a) * (r - 26));
    ctx.stroke();
    ctx.fillStyle = "#232a33";
    ctx.beginPath(); ctx.arc(cx, cy, 13, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#8fa3b0";
    ctx.font = "600 16px system-ui, sans-serif";
    ctx.fillText(label, cx, cy + 48);
  };
  dial(128, 200, 20, 38, "km/h", 170);
  dial(384, 8, 1, 2.4, "x1000 rpm", 6);
  // Luzes de aviso e odômetro no centro.
  ctx.fillStyle = "#7ee2a0";
  ctx.font = "700 19px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("◀ ▶", 256, 66);
  ctx.fillStyle = "#ffb03a";
  ctx.fillText("⛽", 256, 100);
  ctx.fillStyle = "#d7e6ee";
  ctx.font = "600 20px system-ui, sans-serif";
  ctx.fillText("42 318 km", 256, 150);
  ctx.fillStyle = "#8fa3b0";
  ctx.font = "500 16px system-ui, sans-serif";
  ctx.fillText("OLV·2026", 256, 178);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** Tecido dos bancos com costura aparente (mapa repetido). */
function seatTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#3a3f47";
  ctx.fillRect(0, 0, 256, 256);
  let seed = 99;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 7000; i++) {
    const v = 46 + Math.floor(random() * 34);
    ctx.fillStyle = `rgba(${v},${v + 4},${v + 10},0.5)`;
    ctx.fillRect(random() * 256, random() * 256, 2, 1.2);
  }
  ctx.strokeStyle = "rgba(216,190,150,0.85)";
  ctx.lineWidth = 2.4;
  ctx.setLineDash([7, 5]);
  for (const x of [22, 128, 234]) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 256); ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * Interior do hatch para o modo de visão interna (tecla C): painel
 * detalhado com tela central (mapa/rádio em canvas), quadro de
 * instrumentos com agulhas, volante com botões e costura, saídas de
 * ar com aletas, console com câmbio/freio de mão/porta-copos,
 * bancos com costura e apoios com hastes, painéis de porta com
 * alto-falante e maçaneta, pedais, retrovisor e quebra-sóis, além
 * dos braços do avatar no volante (direito tatuado).
 * Coordenadas locais do carro: frente +z, motorista à esquerda (x>0).
 */
export function buildCockpit(): { group: THREE.Group; steeringWheel: THREE.Group } {
  const group = new THREE.Group();
  const dashMat = mat(0x24262b, 0.82);
  const dashTop = mat(0x2e3138, 0.9);
  const fabricDark = mat(0x2c3037, 0.98);
  const fabric = new THREE.MeshStandardMaterial({
    map: seatTexture(), roughness: 0.98,
  });
  const chrome = new THREE.MeshStandardMaterial({
    color: 0xd7dde3, roughness: 0.25, metalness: 0.9, envMapIntensity: 1.1,
  });
  const add = (mesh: THREE.Mesh, x: number, y: number, z: number): THREE.Mesh => {
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  };
  const box = (w: number, h: number, d: number, material: THREE.Material) =>
    new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);

  // Assoalho, tapetes e pedais.
  add(box(1.30, 0.06, 2.3, fabricDark), 0, 0.47, -0.25);
  for (const mx of [-0.38, 0.38]) {
    add(box(0.46, 0.018, 0.62, mat(0x1d1f24, 1)), mx, 0.505, 0.18);
  }
  for (const [px, pw] of [[0.30, 0.075], [0.43, 0.11], [0.56, 0.06]] as const) {
    const pedalArm = limb(
      new THREE.Vector3(px, 0.72, 0.62), new THREE.Vector3(px, 0.56, 0.52),
      0.012, dashMat,
    );
    const pedal = add(box(pw, 0.11, 0.02, mat(0x15161a, 0.7)), px, 0.545, 0.51);
    pedal.rotation.x = -0.5;
    group.add(pedalArm);
  }

  // Console central: câmbio com coifa, freio de mão, porta-copos,
  // botões e apoio de braço.
  add(box(0.30, 0.34, 1.05, dashMat), 0, 0.66, 0.02);
  add(box(0.26, 0.035, 0.42, dashTop), 0, 0.845, -0.34); // apoio de braço
  const boot = new THREE.Mesh(
    new THREE.CylinderGeometry(0.035, 0.075, 0.11, 14), fabricDark,
  );
  boot.position.set(0, 0.845, 0.20);
  group.add(boot);
  const lever = limb(
    new THREE.Vector3(0, 0.865, 0.20), new THREE.Vector3(0, 0.97, 0.155),
    0.014, chrome,
  );
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.038, 16, 12), dashTop);
  knob.position.set(0, 0.98, 0.15);
  knob.scale.set(0.9, 1.15, 0.9);
  const knobCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.024, 0.024, 0.012, 14), chrome,
  );
  knobCap.position.set(0, 1.015, 0.145);
  knobCap.rotation.x = 0.35;
  group.add(lever, knob, knobCap);
  // Freio de mão entre câmbio e porta-copos.
  const handbrake = limb(
    new THREE.Vector3(0, 0.80, -0.02), new THREE.Vector3(0, 0.90, -0.20),
    0.021, dashMat,
  );
  const handbrakeGrip = limb(
    new THREE.Vector3(0, 0.885, -0.16), new THREE.Vector3(0, 0.905, -0.23),
    0.026, fabricDark,
  );
  const handbrakeButton = new THREE.Mesh(
    new THREE.CylinderGeometry(0.013, 0.013, 0.025, 10).rotateX(1.1), chrome,
  );
  handbrakeButton.position.set(0, 0.91, -0.24);
  group.add(handbrake, handbrakeGrip, handbrakeButton);
  for (const cz of [-0.30, -0.44]) {
    const cup = new THREE.Mesh(
      new THREE.CylinderGeometry(0.042, 0.036, 0.05, 18, 1, true),
      new THREE.MeshStandardMaterial({
        color: 0x17191d, roughness: 0.9, side: THREE.DoubleSide,
      }),
    );
    cup.position.set(0, 0.825, cz);
    const cupRim = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.006, 8, 20), dashTop);
    cupRim.position.set(0, 0.85, cz);
    cupRim.rotation.x = Math.PI / 2;
    group.add(cup, cupRim);
  }

  // Painel: corpo, tampo inclinado com costura, saídas de ar com
  // aletas, porta-luvas com maçaneta e botão de alerta.
  add(box(1.32, 0.27, 0.36, dashMat), 0, 0.895, 0.58);
  const pad = add(box(1.34, 0.052, 0.34, dashTop), 0, 1.025, 0.60);
  pad.rotation.x = 0.16;
  const dashStitch = add(box(1.28, 0.008, 0.012, mat(0x9a7c55, 0.8)), 0, 1.008, 0.405);
  dashStitch.rotation.x = 0.16;
  const vent = (vx: number, vy: number, vz: number) => {
    const frame = add(box(0.18, 0.065, 0.025, fabricDark), vx, vy, vz);
    frame.rotation.x = -0.1;
    for (let i = 0; i < 3; i++) {
      const slat = add(box(0.16, 0.010, 0.012, mat(0x454b54, 0.6)),
        vx, vy - 0.018 + i * 0.018, vz - 0.014);
      slat.rotation.x = -0.45;
    }
    const tab = add(box(0.03, 0.02, 0.014, chrome), vx, vy, vz - 0.018);
    void tab;
  };
  for (const vx of [-0.56, -0.155, 0.155, 0.56]) vent(vx, 0.985, 0.405);
  add(box(0.48, 0.19, 0.02, dashTop), -0.40, 0.825, 0.405); // porta-luvas (passageiro)
  add(box(0.16, 0.022, 0.02, chrome), -0.40, 0.895, 0.398);
  const hazard = add(box(0.045, 0.03, 0.018, new THREE.MeshStandardMaterial({
    color: 0xb02018, emissive: 0x7c130d, emissiveIntensity: 0.5, roughness: 0.4,
  })), 0, 0.945, 0.402);
  void hazard;

  // Tela central com UI em canvas (mapa/rádio) e comandos do ar.
  const screenTex = screenTexture();
  const screenFrame = add(box(0.35, 0.24, 0.035, fabricDark), 0, 1.07, 0.425);
  screenFrame.rotation.x = 0.12;
  const screen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.315, 0.20),
    new THREE.MeshStandardMaterial({
      map: screenTex, emissive: 0xffffff, emissiveMap: screenTex,
      emissiveIntensity: 0.55, roughness: 0.25,
    }),
  );
  screen.position.set(0, 1.07, 0.405);
  screen.rotation.y = Math.PI;
  screen.rotation.x = 0.12;
  group.add(screen);
  for (const kx of [-0.115, 0, 0.115]) {
    const dial = new THREE.Mesh(
      new THREE.CylinderGeometry(0.033, 0.033, 0.032, 20).rotateX(Math.PI / 2),
      dashTop,
    );
    dial.position.set(kx, 0.855, 0.405);
    const dialRing = new THREE.Mesh(new THREE.TorusGeometry(0.033, 0.005, 8, 20), chrome);
    dialRing.position.set(kx, 0.855, 0.39);
    const dialMark = box(0.006, 0.02, 0.008, mat(0xe8eef2, 0.5));
    dialMark.position.set(kx, 0.875, 0.387);
    group.add(dial, dialRing, dialMark);
  }
  for (let i = 0; i < 5; i++) {
    add(box(0.045, 0.022, 0.014, fabricDark), -0.12 + i * 0.06, 0.795, 0.405);
  }

  // Quadro de instrumentos com mostradores e agulhas em canvas.
  const cluster = add(box(0.42, 0.185, 0.05, fabricDark), 0.38, 1.075, 0.50);
  cluster.rotation.x = -0.28;
  const clusterTex = clusterTexture();
  const clusterFace = new THREE.Mesh(
    new THREE.PlaneGeometry(0.395, 0.16),
    new THREE.MeshStandardMaterial({
      map: clusterTex, emissive: 0xffffff, emissiveMap: clusterTex,
      emissiveIntensity: 0.5, roughness: 0.35,
    }),
  );
  clusterFace.position.set(0.38, 1.083, 0.472);
  clusterFace.rotation.y = Math.PI;
  clusterFace.rotation.x = 0.28;
  group.add(clusterFace);
  const clusterHood = add(box(0.44, 0.03, 0.15, dashTop), 0.38, 1.17, 0.47);
  clusterHood.rotation.x = -0.28;

  // Volante: aro com costura, raios, botões, cubo e coluna;
  // gira com a direção (API inalterada).
  const steeringWheel = new THREE.Group();
  steeringWheel.position.set(0.38, 1.03, 0.375);
  steeringWheel.rotation.x = -0.42;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.185, 0.021, 14, 40), dashMat);
  steeringWheel.add(rim);
  // Costura do aro: pontos claros ao redor da parte interna.
  const stitchMat = mat(0xc9a876, 0.8);
  for (let i = 0; i < 44; i++) {
    const a = (i / 44) * Math.PI * 2;
    const stitch = box(0.016, 0.005, 0.005, stitchMat);
    stitch.position.set(Math.cos(a) * 0.168, Math.sin(a) * 0.168, -0.012);
    stitch.rotation.z = a + Math.PI / 2;
    steeringWheel.add(stitch);
  }
  for (const [w, h, x, y] of [
    [0.34, 0.038, 0, -0.01], [0.038, 0.17, 0, -0.09],
  ] as const) {
    const spoke = box(w, h, 0.032, dashTop);
    spoke.position.set(x, y, 0);
    steeringWheel.add(spoke);
  }
  // Botões nos raios (volume/telefone à esquerda, piloto à direita).
  for (const side of [-1, 1]) {
    const padButtons = box(0.085, 0.055, 0.018, fabricDark);
    padButtons.position.set(side * 0.115, -0.008, -0.022);
    steeringWheel.add(padButtons);
    for (let i = 0; i < 4; i++) {
      const btn = box(0.028, 0.016, 0.010, mat(0x3d434c, 0.55));
      btn.position.set(
        side * 0.115 + (i % 2 === 0 ? -0.02 : 0.02),
        -0.008 + (i < 2 ? 0.013 : -0.013), -0.034,
      );
      steeringWheel.add(btn);
    }
  }
  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(0.064, 0.064, 0.058, 20).rotateX(Math.PI / 2),
    dashTop,
  );
  const hubBadge = new THREE.Mesh(
    new THREE.CylinderGeometry(0.026, 0.026, 0.012, 18).rotateX(Math.PI / 2), chrome,
  );
  hubBadge.position.z = -0.032;
  steeringWheel.add(hub, hubBadge);
  group.add(steeringWheel);
  group.add(limb(
    new THREE.Vector3(0.38, 0.95, 0.52), new THREE.Vector3(0.38, 1.02, 0.39),
    0.034, dashMat,
  ));
  // Alavancas de seta (esquerda) e limpador (direita) na coluna.
  group.add(limb(
    new THREE.Vector3(0.47, 1.01, 0.43), new THREE.Vector3(0.60, 1.05, 0.39),
    0.011, dashMat,
  ));
  group.add(limb(
    new THREE.Vector3(0.29, 1.01, 0.43), new THREE.Vector3(0.17, 1.04, 0.39),
    0.011, dashMat,
  ));

  // Braços do avatar no volante: manga off-white, antebraço direito
  // tatuado e mãos segurando o aro (seguem o giro do volante).
  const skin = new THREE.MeshStandardMaterial({ color: 0x8a5638, roughness: 0.58 });
  const tattooSkin = new THREE.MeshStandardMaterial({
    map: tattooTexture("#8a5638"), roughness: 0.58,
  });
  const sleeve = new THREE.MeshStandardMaterial({ color: 0xefe9dd, roughness: 0.94 });
  const handL = new THREE.Vector3(0.55, 1.065, 0.37);
  const handR = new THREE.Vector3(0.21, 1.065, 0.37);
  group.add(limb(new THREE.Vector3(0.64, 0.92, 0.02),
    new THREE.Vector3(0.60, 0.98, 0.20), 0.052, sleeve));
  group.add(limb(new THREE.Vector3(0.60, 0.99, 0.22), handL, 0.042, skin));
  group.add(limb(new THREE.Vector3(0.12, 0.92, 0.02),
    new THREE.Vector3(0.16, 0.98, 0.20), 0.052, sleeve));
  group.add(limb(new THREE.Vector3(0.16, 0.99, 0.22), handR, 0.042, tattooSkin));
  for (const hand of [handL, handR]) {
    const fist = new THREE.Mesh(new THREE.SphereGeometry(0.047, 14, 10), skin);
    fist.position.copy(hand);
    fist.scale.set(0.85, 1.05, 1.15);
    group.add(fist);
  }
  const watch = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.015, 8, 18),
    mat(0x141518, 0.5));
  watch.position.set(0.58, 1.035, 0.30);
  watch.rotation.set(0.9, 0.3, 0);
  group.add(watch);

  // Colunas A, travessa do teto, retrovisor interno e quebra-sóis
  // com espelho de cortesia.
  for (const side of [-1, 1]) {
    group.add(limb(
      new THREE.Vector3(side * 0.62, 1.02, 0.62),
      new THREE.Vector3(side * 0.52, 1.44, 0.24), 0.024, dashTop,
    ));
    const visor = add(box(0.36, 0.015, 0.11, fabric), side * 0.29, 1.465, 0.16);
    visor.rotation.x = 0.35;
    const vanity = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 0.08), chrome);
    vanity.position.set(side * 0.29, 1.455, 0.152);
    vanity.rotation.x = Math.PI / 2 + 0.35;
    group.add(vanity);
  }
  add(box(0.92, 0.038, 0.07, dashTop), 0, 1.48, 0.18);
  const domeLight = add(box(0.20, 0.025, 0.11, new THREE.MeshStandardMaterial({
    color: 0xf2ead8, emissive: 0xffe9bb, emissiveIntensity: 0.35, roughness: 0.4,
  })), 0, 1.465, -0.18);
  void domeLight;
  group.add(limb(
    new THREE.Vector3(0, 1.462, 0.26), new THREE.Vector3(0, 1.43, 0.34),
    0.012, dashMat,
  ));
  const mirrorBody = add(box(0.25, 0.082, 0.026, dashMat), 0, 1.40, 0.35);
  mirrorBody.rotation.x = -0.08;
  const mirrorGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.23, 0.068),
    new THREE.MeshStandardMaterial({
      color: 0xcfe0ea, roughness: 0.05, metalness: 0.95, envMapIntensity: 1.5,
    }));
  mirrorGlass.position.set(0, 1.40, 0.335);
  mirrorGlass.rotation.y = Math.PI;
  mirrorGlass.rotation.x = 0.08;
  group.add(mirrorGlass);

  // Bancos dianteiros com costura, abas laterais e apoios de cabeça
  // com hastes cromadas; banco traseiro com apoios.
  for (const sx of [-0.38, 0.38]) {
    add(box(0.48, 0.13, 0.52, fabric), sx, 0.60, -0.28);
    for (const side of [-1, 1]) {
      const bolster = add(box(0.09, 0.16, 0.46, fabric), sx + side * 0.215, 0.63, -0.28);
      bolster.rotation.z = -side * 0.18;
      const backBolster = add(box(0.09, 0.54, 0.14, fabric), sx + side * 0.215, 0.94, -0.54);
      backBolster.rotation.x = -0.16;
      backBolster.rotation.z = -side * 0.10;
    }
    const back = add(box(0.48, 0.62, 0.13, fabric), sx, 0.94, -0.56);
    back.rotation.x = -0.16;
    for (const hx of [-0.07, 0.07]) {
      group.add(limb(
        new THREE.Vector3(sx + hx, 1.23, -0.60),
        new THREE.Vector3(sx + hx, 1.31, -0.615), 0.009, chrome,
      ));
    }
    const headrest = add(box(0.24, 0.16, 0.10, fabric), sx, 1.385, -0.63);
    headrest.rotation.x = -0.10;
    // Trilhos do banco.
    for (const side of [-1, 1]) {
      add(box(0.045, 0.035, 0.55, dashMat), sx + side * 0.19, 0.52, -0.28);
    }
    // Cinto de segurança sobre o encosto.
    const belt = add(box(0.055, 0.58, 0.012, mat(0x1a1c20, 0.95)), sx + 0.16, 0.96, -0.485);
    belt.rotation.x = -0.16;
    belt.rotation.z = 0.22;
  }
  add(box(1.24, 0.13, 0.48, fabric), 0, 0.62, -1.02);
  const benchBack = add(box(1.24, 0.56, 0.12, fabric), 0, 0.93, -1.30);
  benchBack.rotation.x = -0.18;
  for (const hx of [-0.38, 0, 0.38]) {
    const headrest = add(box(0.23, 0.13, 0.09, fabricDark), hx, 1.24, -1.36);
    headrest.rotation.x = -0.12;
  }

  // Painéis de porta: apoio de braço, maçaneta cromada, comandos do
  // vidro, alto-falante com grade e tweeter.
  for (const side of [-1, 1]) {
    add(box(0.045, 0.52, 1.55, dashTop), side * 0.665, 0.78, -0.12);
    add(box(0.04, 0.10, 1.50, fabricDark), side * 0.66, 0.99, -0.12);
    add(box(0.07, 0.065, 0.66, dashMat), side * 0.64, 0.845, -0.05);
    const handle = add(box(0.028, 0.032, 0.20, chrome), side * 0.633, 0.955, -0.44);
    void handle;
    add(box(0.03, 0.05, 0.16, fabricDark), side * 0.63, 0.885, 0.12);
    for (let i = 0; i < 2; i++) {
      add(box(0.016, 0.018, 0.05, mat(0x454b54, 0.55)),
        side * 0.613, 0.892, 0.085 + i * 0.07);
    }
    const speaker = new THREE.Mesh(
      new THREE.CylinderGeometry(0.105, 0.105, 0.025, 24).rotateZ(Math.PI / 2),
      fabricDark,
    );
    speaker.position.set(side * 0.637, 0.63, 0.38);
    const speakerRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.105, 0.009, 8, 24), chrome,
    );
    speakerRing.position.set(side * 0.625, 0.63, 0.38);
    speakerRing.rotation.y = Math.PI / 2;
    const speakerCone = new THREE.Mesh(
      new THREE.CylinderGeometry(0.035, 0.075, 0.03, 20).rotateZ(Math.PI / 2),
      mat(0x22252b, 0.8),
    );
    speakerCone.position.set(side * 0.627, 0.63, 0.38);
    group.add(speaker, speakerRing, speakerCone);
    const tweeter = new THREE.Mesh(
      new THREE.CylinderGeometry(0.028, 0.028, 0.02, 16).rotateZ(Math.PI / 2),
      fabricDark,
    );
    tweeter.position.set(side * 0.63, 0.97, 0.52);
    group.add(tweeter);
    // Coluna B interna e alça de teto.
    add(box(0.04, 0.48, 0.09, dashTop), side * 0.555, 1.24, -0.28);
    group.add(limb(
      new THREE.Vector3(side * 0.50, 1.44, -0.02),
      new THREE.Vector3(side * 0.50, 1.44, -0.30), 0.012, dashMat,
    ));
  }
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) { obj.castShadow = false; obj.receiveShadow = true; }
  });
  return { group, steeringWheel };
}

/** Placa genérica branca (sem número real) desenhada em canvas. */
function plateTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256; canvas.height = 84;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#f4f6f8";
  ctx.fillRect(0, 0, 256, 84);
  ctx.strokeStyle = "#9aa3ab";
  ctx.lineWidth = 4;
  ctx.strokeRect(3, 3, 250, 78);
  ctx.fillStyle = "#3c4652";
  ctx.font = "800 42px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("OLV·2026", 128, 58);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/**
 * Hatch compacto alto conforme a referência aprovada em
 * docs/concepts/carro-referencia.webp (formato tipo Fox, sem marca):
 * 3,82 m de comprimento, 1,66 m de largura, 1,54 m de altura, capô
 * curto inclinado, teto reto, traseira vertical com aerofólio, grade
 * preta horizontal, faróis grandes angulares, farol de neblina,
 * lanternas nas laterais da traseira, rodas de liga multirraios.
 * Frente = +z.
 */
export function createCar(): Car {
  const group = new THREE.Group();
  const paint = new THREE.MeshPhysicalMaterial({
    color: 0xc91820, roughness: 0.30, metalness: 0.28,
    clearcoat: 1, clearcoatRoughness: 0.14,
  });
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x1a2836, roughness: 0.07, metalness: 0.15,
    clearcoat: 1, clearcoatRoughness: 0.05,
    transparent: true, opacity: 0.42, depthWrite: false,
    side: THREE.DoubleSide,
  });
  const trim = mat(0x17191c, 0.6);
  const chrome = new THREE.MeshStandardMaterial({
    color: 0xd7dde3, roughness: 0.2, metalness: 0.92,
  });

  // Perfil lateral (z = comprimento, y = altura), extrudado na largura.
  const profile = (
    points: [number, number][], width: number, material: THREE.Material,
    bevel = 0.04,
  ): THREE.Mesh => {
    const shape = new THREE.Shape();
    points.forEach(([z, y], i) => {
      if (i === 0) shape.moveTo(z, y);
      else shape.lineTo(z, y);
    });
    shape.closePath();
    const geometry = new THREE.ExtrudeGeometry(shape, {
      depth: width, bevelEnabled: true,
      bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3,
      steps: 1,
    });
    geometry.rotateY(-Math.PI / 2);
    geometry.translate(width / 2, 0, 0);
    const mesh = new THREE.Mesh(geometry, material);
    group.add(mesh);
    return mesh;
  };

  // Carroceria baixa: para-choques, capô curto inclinado, cintura alta,
  // traseira quase vertical (hatch alto).
  profile([
    [1.88, 0.30], [1.93, 0.52], [1.90, 0.72], [1.68, 0.84],
    [1.10, 0.95], [0.80, 1.00], [-1.70, 1.04], [-1.90, 0.98],
    [-1.93, 0.62], [-1.90, 0.34], [-1.45, 0.24], [1.42, 0.24],
  ], 1.58, paint);
  // Cabine envidraçada alta: para-brisa inclinado, teto reto, vigia
  // traseiro inclinado até a tampa vertical.
  profile([
    [0.86, 0.98], [0.22, 1.47], [-1.02, 1.50], [-1.68, 1.06],
    [-1.72, 0.99], [0.82, 0.96],
  ], 1.42, glass, 0.035);
  // Teto pintado reto sobre a cabine.
  profile([
    [0.14, 1.40], [-1.16, 1.43], [-1.04, 1.50], [0.26, 1.465],
  ], 1.46, new THREE.MeshStandardMaterial({ color: 0xc91820, roughness: 0.42, metalness: 0.2 }), 0.03);
  // Aerofólio pequeno sobre a vigia traseira.
  const spoiler = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.04, 0.26), paint);
  spoiler.position.set(0, 1.50, -1.18);
  spoiler.rotation.x = 0.16;
  const brakeLight = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.035, 0.02),
    new THREE.MeshStandardMaterial({
      color: 0x8c1610, emissive: 0xc01e14, emissiveIntensity: 0.7, roughness: 0.3,
    }),
  );
  brakeLight.position.set(0, 1.50, -1.365);
  brakeLight.rotation.x = 0.16;
  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.010, 0.11, 8), trim);
  antenna.position.set(0, 1.565, -0.92);
  antenna.rotation.x = 0.35;
  group.add(spoiler, brakeLight, antenna);

  // Laterais: colunas, friso de porta, maçanetas na cor, retrovisores,
  // vincos das portas e caixas de roda.
  for (const side of [-1, 1]) {
    const pillarB = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.52, 0.075), trim);
    pillarB.position.set(side * 0.745, 1.25, -0.28);
    const windowTrim = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.035, 2.05), trim);
    windowTrim.position.set(side * 0.79, 1.015, -0.42);
    const crease = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.035, 2.55), paint);
    crease.position.set(side * 0.835, 0.60, -0.18);
    const rocker = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.09, 1.95), trim);
    rocker.position.set(side * 0.80, 0.27, -0.02);
    group.add(pillarB, windowTrim, crease, rocker);
    for (const z of [0.62, -0.58, -1.30]) {
      const seam = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.68, 0.016), trim);
      seam.position.set(side * 0.828, 0.68, z);
      group.add(seam);
    }
    for (const z of [0.34, -0.86]) {
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.04, 0.19), paint);
      handle.position.set(side * 0.845, 0.92, z);
      group.add(handle);
    }
    const mirrorBase = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.09, 0.10), trim);
    mirrorBase.position.set(side * 0.80, 1.06, 0.68);
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.15, 0.23), paint);
    mirror.position.set(side * 0.90, 1.09, 0.68);
    const mirrorGlass = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.125, 0.19), chrome);
    mirrorGlass.position.set(side * 0.90, 1.09, 0.558);
    group.add(mirrorBase, mirror, mirrorGlass);
    // Caixa de roda escura atrás da roda.
    for (const z of [1.23, -1.23]) {
      const arch = new THREE.Mesh(new THREE.CircleGeometry(0.39, 24), trim);
      arch.position.set(side * 0.815, 0.335, z);
      arch.rotation.y = side * Math.PI / 2;
      group.add(arch);
    }
  }

  // Frente: grade preta horizontal entre faróis grandes angulares,
  // entrada de ar inferior larga e faróis de neblina nos cantos.
  const grille = new THREE.Mesh(new THREE.BoxGeometry(0.80, 0.10, 0.05), trim);
  grille.position.set(0, 0.745, 1.925);
  grille.rotation.x = -0.10;
  group.add(grille);
  for (let i = 0; i < 3; i++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.014, 0.012), mat(0x33383f, 0.5));
    slat.position.set(0, 0.715 + i * 0.032, 1.952);
    slat.rotation.x = -0.10;
    group.add(slat);
  }
  const intake = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.17, 0.05), trim);
  intake.position.set(0, 0.40, 1.915);
  intake.rotation.x = 0.06;
  group.add(intake);
  for (let i = 0; i < 3; i++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(1.14, 0.016, 0.012), mat(0x33383f, 0.5));
    slat.position.set(0, 0.355 + i * 0.045, 1.942);
    group.add(slat);
  }
  const headHousing = mat(0x22262c, 0.35);
  const headLens = new THREE.MeshStandardMaterial({
    color: 0xe9eef2, emissive: 0xfff3c4, emissiveIntensity: 0.55, roughness: 0.18,
    metalness: 0.3,
  });
  const tailMat = new THREE.MeshStandardMaterial({
    color: 0x8c1610, emissive: 0xb01e16, emissiveIntensity: 0.6, roughness: 0.25,
  });
  for (const side of [-1, 1]) {
    // Farol angular que abraça o canto (frente + lateral).
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.135, 0.09), headLens);
    head.position.set(side * 0.565, 0.76, 1.885);
    head.rotation.y = -side * 0.30;
    head.rotation.x = -0.08;
    group.add(head);
    for (const [dx, r] of [[-0.10, 0.062], [0.11, 0.048]] as const) {
      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.03, 18), headLens);
      lamp.rotation.x = Math.PI / 2;
      lamp.rotation.y = -side * 0.30;
      lamp.position.set(side * 0.565 + dx, 0.765, 1.932 - Math.abs(dx) * 0.28);
      group.add(lamp);
    }
    const indicator = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.045, 0.02),
      new THREE.MeshStandardMaterial({
        color: 0xd98a2b, emissive: 0xb96a14, emissiveIntensity: 0.4, roughness: 0.3,
      }),
    );
    indicator.position.set(side * 0.70, 0.705, 1.895);
    indicator.rotation.y = -side * 0.30;
    group.add(indicator);
    // Neblina redondo em moldura preta no para-choque.
    const fogHousing = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.17, 0.05), trim);
    fogHousing.position.set(side * 0.63, 0.405, 1.90);
    fogHousing.rotation.y = -side * 0.18;
    const fog = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.035, 16), headLens);
    fog.rotation.x = Math.PI / 2;
    fog.position.set(side * 0.63, 0.405, 1.928);
    group.add(fogHousing, fog);
    // Lanterna traseira nas laterais, abraçando o canto.
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.20, 0.07), tailMat);
    tail.position.set(side * 0.60, 0.93, -1.915);
    tail.rotation.y = side * 0.22;
    const tailSide = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.17, 0.28), tailMat);
    tailSide.position.set(side * 0.805, 0.93, -1.80);
    const reflector = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.045, 0.03), tailMat);
    reflector.position.set(side * 0.58, 0.42, -1.925);
    group.add(tail, tailSide, reflector);
  }
  // Limpadores do para-brisa e da vigia traseira.
  for (const side of [-1, 1]) {
    const wiper = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.012, 0.52), trim);
    wiper.position.set(side * 0.34, 1.015, 0.83);
    wiper.rotation.set(0.72, side * 0.5, 0);
    group.add(wiper);
  }
  const rearWiper = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.012, 0.42), trim);
  rearWiper.position.set(0.22, 1.13, -1.70);
  rearWiper.rotation.set(-0.72, 0.9, 0);
  group.add(rearWiper);

  const plateMat = new THREE.MeshStandardMaterial({ map: plateTexture(), roughness: 0.45 });
  const plateF = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.145, 0.02), plateMat);
  plateF.position.set(0, 0.565, 1.96);
  const plateR = plateF.clone();
  plateR.position.set(0, 0.60, -1.96);
  plateR.rotation.y = Math.PI;
  const rearValance = new THREE.Mesh(new THREE.BoxGeometry(1.30, 0.14, 0.05), trim);
  rearValance.position.set(0, 0.335, -1.915);
  const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.14, 12), chrome);
  exhaust.rotation.x = Math.PI / 2;
  exhaust.position.set(0.52, 0.26, -1.93);
  group.add(plateF, plateR, rearValance, exhaust);

  // Rodas de liga prateadas multirraios (10 raios) com pneu.
  const tireGeo = new THREE.TorusGeometry(0.24, 0.095, 14, 30);
  tireGeo.rotateY(Math.PI / 2);
  const rimLipGeo = new THREE.TorusGeometry(0.195, 0.022, 10, 28);
  rimLipGeo.rotateY(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.06, 16);
  hubGeo.rotateZ(Math.PI / 2);
  const spokeGeo = new THREE.BoxGeometry(0.045, 0.185, 0.042);
  spokeGeo.translate(0, 0.105, 0);
  const wheels: THREE.Mesh[] = [];
  const frontPivots: THREE.Group[] = [];
  for (const [x, z, front] of [[-0.77, 1.23, true], [0.77, 1.23, true], [-0.77, -1.23, false], [0.77, -1.23, false]] as const) {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.335, z);
    const wheel = new THREE.Mesh(tireGeo, mat(0x151618, 0.94));
    const outboard = Math.sign(x) * 0.055;
    const lip = new THREE.Mesh(rimLipGeo, chrome);
    lip.position.x = outboard;
    const hub = new THREE.Mesh(hubGeo, chrome);
    hub.position.x = outboard;
    wheel.add(lip, hub);
    for (let i = 0; i < 10; i++) {
      const spoke = new THREE.Mesh(spokeGeo, chrome);
      spoke.position.x = outboard;
      spoke.rotation.x = (i / 10) * Math.PI * 2;
      wheel.add(spoke);
    }
    const brake = new THREE.Mesh(
      new THREE.CylinderGeometry(0.13, 0.13, 0.03, 20).rotateZ(Math.PI / 2),
      mat(0x6d7278, 0.45),
    );
    wheel.add(brake);
    pivot.add(wheel);
    group.add(pivot);
    wheels.push(wheel);
    if (front) frontPivots.push(pivot);
  }
  group.traverse((obj) => { if (obj instanceof THREE.Mesh) obj.castShadow = true; });
  const cockpit = buildCockpit();
  group.add(cockpit.group);
  return { group, wheels, frontPivots, cockpit: cockpit.group, steeringWheel: cockpit.steeringWheel };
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
