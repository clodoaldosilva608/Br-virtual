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
  name: string;
  category?: string;
  x: number;
  y: number;
  z: number;
}

export type InteriorKind = "loja" | "restaurante" | "igreja" | "mercado" | "generico";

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

const ENTERABLE_CATEGORIES = new Set([
  "restaurant", "cafe", "pub", "bar", "fast_food", "bakery", "ice_cream",
  "supermarket", "clothes", "furniture", "hardware", "department_store",
  "gift", "books", "hairdresser", "lottery", "post_office", "bank",
  "place_of_worship", "museum", "arts_centre", "gallery", "theatre",
  "cinema", "hotel", "hostel", "guest_house", "townhall", "police",
  "fire_station", "clinic", "kiosk", "building", "attraction", "castle",
  "social_facility", "coworking_space", "fuel", "bus_station",
]);

export function interiorKind(place: PlaceLike): InteriorKind {
  const name = place.name.toLowerCase();
  const cat = place.category ?? "";
  if (cat === "place_of_worship" || /igreja|catedral|convento|mosteiro|capela|santuário/.test(name)) return "igreja";
  if (/mercado|supermercado/.test(name) || cat === "supermarket") return "mercado";
  if (["restaurant", "cafe", "pub", "bar", "fast_food", "bakery", "ice_cream"].includes(cat)) return "restaurante";
  if (["clothes", "furniture", "hardware", "department_store", "gift", "books", "hairdresser", "kiosk"].includes(cat)) return "loja";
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
}

/** Personagem em terceira pessoa com membros animados proceduralmente. */
export function createAvatar(): Avatar {
  const group = new THREE.Group();
  const skin = mat(0x8d5524, 0.75);
  const shirt = mat(0xe4572e, 0.7);
  const pants = mat(0x24507e, 0.85);
  const shoes = mat(0xf5f5f5, 0.6);
  const hair = mat(0x241a12, 0.9);

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.30, 0.52, 6, 14), shirt);
  torso.position.y = 1.28;
  torso.scale.set(1.15, 1, 0.78);
  const hips = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.30, 0.30), pants);
  hips.position.y = 0.92;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 20, 16), skin);
  head.position.y = 1.86;
  const hairCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.255, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), hair,
  );
  hairCap.position.y = 1.90;
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 8), skin);
  nose.position.set(0, 1.84, 0.24);
  group.add(torso, hips, head, hairCap, nose);

  const makeLimb = (
    x: number, y: number, upperLen: number, radius: number,
    upperMat: THREE.Material, lowerMat: THREE.Material,
  ) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, 0);
    const limb = new THREE.Mesh(
      new THREE.CapsuleGeometry(radius, upperLen, 4, 10), upperMat,
    );
    limb.position.y = -upperLen / 2 - radius * 0.4;
    pivot.add(limb);
    const end = new THREE.Mesh(new THREE.SphereGeometry(radius * 1.05, 10, 8), lowerMat);
    end.position.y = -upperLen - radius * 1.1;
    pivot.add(end);
    group.add(pivot);
    return pivot;
  };
  const armL = makeLimb(-0.42, 1.52, 0.52, 0.095, shirt, skin);
  const armR = makeLimb(0.42, 1.52, 0.52, 0.095, shirt, skin);
  const legL = makeLimb(-0.16, 0.88, 0.66, 0.125, pants, shoes);
  const legR = makeLimb(0.16, 0.88, 0.66, 0.125, pants, shoes);
  // Pés apontando para frente (+z é a frente do avatar).
  for (const leg of [legL, legR]) {
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.09, 0.30), shoes);
    foot.position.set(0, -0.84, 0.07);
    leg.add(foot);
  }
  group.traverse((obj) => { if (obj instanceof THREE.Mesh) obj.castShadow = true; });

  let phase = 0;
  const update = (dt: number, speed: number, grounded: boolean): void => {
    const moving = speed > 0.4;
    if (moving && grounded) phase += dt * (4.2 + speed * 1.15);
    const amp = moving ? Math.min(0.85, 0.35 + speed * 0.07) : 0;
    const swing = Math.sin(phase) * amp;
    const target = grounded ? swing : 0.45;
    const lerp = Math.min(1, dt * 14);
    legL.rotation.x += (target - legL.rotation.x) * lerp;
    legR.rotation.x += (-target - legR.rotation.x) * lerp;
    armL.rotation.x += (-target * 0.8 - armL.rotation.x) * lerp;
    armR.rotation.x += (target * 0.8 - armR.rotation.x) * lerp;
    armL.rotation.z = 0.10;
    armR.rotation.z = -0.10;
    torso.position.y = 1.28 + (moving && grounded ? Math.abs(Math.sin(phase)) * 0.045 : 0);
    group.rotation.z = moving ? Math.sin(phase) * 0.03 : 0;
  };
  return { group, update };
}

export interface Car {
  group: THREE.Group;
  wheels: THREE.Mesh[];
  frontPivots: THREE.Group[];
}

/** Hatch simples, bem proporcionado, rodas que giram e viram. Frente = +z. */
export function createCar(): Car {
  const group = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color: 0xd63a2f, roughness: 0.32, metalness: 0.25 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x1d2b3a, roughness: 0.12, metalness: 0.4 });
  const trim = mat(0x22262b, 0.7);

  const body = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.62, 4.15), paint);
  body.position.y = 0.62;
  const nose = new THREE.Mesh(new THREE.BoxGeometry(1.70, 0.34, 0.55), paint);
  nose.position.set(0, 0.52, 2.05);
  nose.rotation.x = 0.18;
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.58, 2.05), glass);
  cabin.position.set(0, 1.18, -0.18);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.09, 1.95), paint);
  roof.position.set(0, 1.50, -0.18);
  const bumperF = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.24, 0.28), trim);
  bumperF.position.set(0, 0.38, 2.12);
  const bumperR = bumperF.clone();
  bumperR.position.z = -2.12;
  group.add(body, nose, cabin, roof, bumperF, bumperR);

  const lightMat = new THREE.MeshStandardMaterial({ color: 0xfff3b0, emissive: 0xffe98a, emissiveIntensity: 0.7 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x8c1d18, emissive: 0xc0271d, emissiveIntensity: 0.5 });
  for (const side of [-0.58, 0.58]) {
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.06), lightMat);
    head.position.set(side, 0.72, 2.30);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.15, 0.06), tailMat);
    tail.position.set(side, 0.74, -2.09);
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.14, 0.22), paint);
    mirror.position.set(side * 1.55, 1.12, 0.72);
    group.add(head, tail, mirror);
  }
  const plate = new THREE.Mesh(
    new THREE.BoxGeometry(0.62, 0.20, 0.04),
    mat(0xf4f6f8, 0.5),
  );
  plate.position.set(0, 0.52, -2.27);
  group.add(plate);

  const wheelGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 20);
  wheelGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.17, 0.17, 0.26, 12);
  hubGeo.rotateZ(Math.PI / 2);
  const wheels: THREE.Mesh[] = [];
  const frontPivots: THREE.Group[] = [];
  for (const [x, z, front] of [[-0.82, 1.38, true], [0.82, 1.38, true], [-0.82, -1.38, false], [0.82, -1.38, false]] as const) {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.34, z);
    const wheel = new THREE.Mesh(wheelGeo, trim);
    const hub = new THREE.Mesh(hubGeo, mat(0xc9ced4, 0.35));
    wheel.add(hub);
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
  } else {
    box(3.8, 0, 3.6, 1.05, 0.9, 0x5b6a80); // balcão de atendimento
    for (const [du, dv] of [[-2.6, -2], [-2.6, 2], [0.2, -2.4], [0.2, 2.4]] as const) {
      box(du, dv, 0.55, 0.55, 0.55, 0x39a7a5); // cadeiras
    }
    box(5.2, -2.4, 1.8, 2.0, 0.45, 0x8a5a33);
    box(5.2, 2.4, 1.8, 2.0, 0.45, 0x8a5a33);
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
