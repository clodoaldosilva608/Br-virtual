import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Building, Road, Vec2 } from "./buildings";

/**
 * Sombra de contato (blob radial) do avatar/carro procedural.
 * Refino 3: antes so o GLB tinha blob — no fallback e nos
 * primeiros segundos o avatar flutuava sem sombra legivel no
 * celular (mapa de sombra de 768 px). O GLB substitui o grupo
 * inteiro com o blob dele (models.ts), sem duplicar.
 */
let contactShadowTexture: THREE.CanvasTexture | null = null;
export function contactShadow(
  width: number, depth: number, opacity: number,
): THREE.Mesh {
  if (!contactShadowTexture) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext("2d")!;
    const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
    grad.addColorStop(0, "rgba(10,12,14,0.88)");
    grad.addColorStop(0.55, "rgba(10,12,14,0.48)");
    grad.addColorStop(1, "rgba(10,12,14,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    contactShadowTexture = new THREE.CanvasTexture(canvas);
  }
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(width, depth),
    new THREE.MeshBasicMaterial({
      map: contactShadowTexture, transparent: true, opacity,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
    }),
  );
  mesh.name = "contact-shadow";
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.03;
  mesh.renderOrder = 2;
  return mesh;
}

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
  /** Marca opcional de landmark: tem prioridade na associação a prédio. */
  landmark?: boolean;
  /** Y absoluto do telhado (opcional): o pino fica acima dele. */
  roofY?: number;
  /** Posição opcional do pino (ex.: sobre a porta), se o chamador souber. */
  pinX?: number;
  pinY?: number;
  pinZ?: number;
}

export type InteriorKind = "loja" | "restaurante" | "igreja" | "mercado" | "publico" | "generico";

export interface Enterable {
  place: PlaceLike;
  building: Building | null;
  polygon: Vec2[];
  base: number;
  height: number;
  /** Ponto de interação, 0,7 m para fora da fachada. */
  door: THREE.Vector3;
  /** Ponto exato da porta sobre a aresta da fachada (XZ). */
  facade?: Vec2;
  outward: Vec2;
  kind: InteriorKind;
}

/** Retângulo orientado de um móvel (eixos u = entra, v = lateral). */
export interface InteriorObstacleRect {
  centerX: number;
  centerZ: number;
  /** Meia-extensão ao longo de u (profundidade/2). */
  halfU: number;
  /** Meia-extensão ao longo de v (largura/2). */
  halfV: number;
  ux: number;
  uz: number;
  vx: number;
  vz: number;
  minY: number;
  maxY: number;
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
): { x: number; z: number; d2: number; t: number } {
  const dx = bx - ax, dz = bz - az;
  const len2 = dx * dx + dz * dz || 1;
  const t = THREE.MathUtils.clamp(((px - ax) * dx + (pz - az) * dz) / len2, 0, 1);
  const x = ax + dx * t, z = az + dz * t;
  return { x, z, d2: (px - x) ** 2 + (pz - z) ** 2, t };
}

function centroid(polygon: Vec2[]): Vec2 {
  let x = 0, z = 0;
  for (const p of polygon) { x += p[0]; z += p[1]; }
  return [x / polygon.length, z / polygon.length];
}

/** Área com sinal (×2) no plano XZ; o sinal dá o sentido do polígono. */
function signedArea2(polygon: Vec2[]): number {
  let area = 0;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i], b = polygon[(i + 1) % polygon.length];
    area += a[0] * b[1] - b[0] * a[1];
  }
  return area;
}

/**
 * Normal externa unitária da aresta i (a→b), pelo sentido do polígono —
 * nunca pela direção ao centroide (que entorta em planta irregular).
 */
function edgeOutward(polygon: Vec2[], i: number): Vec2 {
  const a = polygon[i], b = polygon[(i + 1) % polygon.length];
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const len = Math.hypot(dx, dz) || 1;
  // CCW no plano (x,z): externa = (dz,-dx); CW: o oposto.
  const s = signedArea2(polygon) >= 0 ? 1 : -1;
  return [(s * dz) / len, (-s * dx) / len];
}

/** Distância do ponto à borda do polígono (0 sobre a aresta). */
function distToPolygon(x: number, z: number, polygon: Vec2[]): number {
  let best = Infinity;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i], b = polygon[(i + 1) % polygon.length];
    const c = closestOnSegment(x, z, a[0], a[1], b[0], b[1]);
    if (c.d2 < best) best = c.d2;
  }
  return Math.sqrt(best);
}

/** Par de pontos mais próximos entre dois segmentos 2D (XZ). */
function segmentSegmentClosest(
  ax: number, az: number, bx: number, bz: number,
  cx: number, cz: number, dx: number, dz: number,
): { px: number; pz: number; qx: number; qz: number; d2: number } {
  // Candidatos: projeções dos extremos de cada segmento no outro
  // (o par ótimo de segmentos que não se cruzam é um deles).
  const candidates: { px: number; pz: number; qx: number; qz: number; d2: number }[] = [];
  for (const [px, pz] of [[ax, az], [bx, bz]] as const) {
    const q = closestOnSegment(px, pz, cx, cz, dx, dz);
    candidates.push({ px, pz, qx: q.x, qz: q.z, d2: q.d2 });
  }
  for (const [qx, qz] of [[cx, cz], [dx, dz]] as const) {
    const p = closestOnSegment(qx, qz, ax, az, bx, bz);
    candidates.push({ px: p.x, pz: p.z, qx, qz, d2: p.d2 });
  }
  // Cruzamento: distância zero no ponto de interseção.
  const rX = bx - ax, rZ = bz - az, sX = dx - cx, sZ = dz - cz;
  const denom = rX * sZ - rZ * sX;
  if (Math.abs(denom) > 1e-9) {
    const t = ((cx - ax) * sZ - (cz - az) * sX) / denom;
    const u = ((cx - ax) * rZ - (cz - az) * rX) / denom;
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
      const px = ax + rX * t, pz = az + rZ * t;
      candidates.push({ px, pz, qx: px, qz: pz, d2: 0 });
    }
  }
  return candidates.reduce((best, c) => (c.d2 < best.d2 ? c : best));
}

/**
 * Refino 2 — corredores publicos de passagem.
 *
 * "Locais que nao da para entrar": derivado nDSM (planta inferida do
 * LiDAR) caindo sobre rua/beco/praca virava parede invisivel no meio
 * da passagem publica, e footprint OSM cruzando beco de pedestre
 * (footway/path/steps/pedestrian/cycleway) fechava o beco real.
 * Regra: dentro do corredor da via (eixo +- meia-pista, +calcada
 * para derivado), a colisao do derivado e ignorada em qualquer via
 * e a do OSM so em via de pedestre. Fora do corredor a parede
 * continua valendo — casa real cruzada por via comum do OSM nao
 * vira passagem de carro.
 */
const PEDESTRIAN_KINDS = new Set([
  "footway", "path", "steps", "pedestrian", "cycleway",
]);
interface Corridor {
  ax: number; az: number; bx: number; bz: number;
  reach: number; pedestrian: boolean;
}

/** Colisão 2D círculo × footprints reais, com grade espacial. */
export class CollisionWorld {
  private grid = new Map<string, number[]>();
  private cell = 26;
  private corridors: Corridor[] = [];
  private corridorGrid = new Map<string, number[]>();

  constructor(private buildings: Building[], roads: Road[] = []) {
    buildings.forEach((building, index) => this.indexBuilding(building, index));
    for (const road of roads) {
      const pedestrian = PEDESTRIAN_KINDS.has(road.kind);
      // Derivado libera pista+calcada; OSM em beco libera o beco.
      const reach = road.width / 2 + (pedestrian ? 0.3 : 1.5);
      for (let i = 0; i < road.points.length - 1; i++) {
        const a = road.points[i];
        const b = road.points[i + 1];
        const index = this.corridors.length;
        this.corridors.push({
          ax: a[0], az: a[2], bx: b[0], bz: b[2], reach, pedestrian,
        });
        const c = this.cell;
        for (let cx = Math.floor((Math.min(a[0], b[0]) - reach) / c);
             cx <= Math.floor((Math.max(a[0], b[0]) + reach) / c); cx++) {
          for (let cz = Math.floor((Math.min(a[2], b[2]) - reach) / c);
               cz <= Math.floor((Math.max(a[2], b[2]) + reach) / c); cz++) {
            const key = `${cx},${cz}`;
            const list = this.corridorGrid.get(key) ?? [];
            list.push(index);
            this.corridorGrid.set(key, list);
          }
        }
      }
    }
  }

  /** true se o ponto esta num corredor publico que libera este predio. */
  private inPublicCorridor(x: number, z: number, building: Building): boolean {
    if (!this.corridors.length) return false;
    const derived = building.id < 0 ||
      (building.hSrc ?? "").includes("derivado") ||
      building.src === "pe3d-ndsm";
    const key = `${Math.floor(x / this.cell)},${Math.floor(z / this.cell)}`;
    for (const index of this.corridorGrid.get(key) ?? []) {
      const c = this.corridors[index];
      if (!derived && !c.pedestrian) continue;
      const dx = c.bx - c.ax;
      const dz = c.bz - c.az;
      const len2 = dx * dx + dz * dz || 1;
      const tt = Math.max(0, Math.min(1,
        ((x - c.ax) * dx + (z - c.az) * dz) / len2));
      const d2 = (x - c.ax - dx * tt) ** 2 + (z - c.az - dz * tt) ** 2;
      if (d2 <= c.reach * c.reach) return true;
    }
    return false;
  }

  /**
   * Indexa prédios que chegaram depois da construção (streaming dos
   * derivados PE3D): eles já devem ter sido acrescentados ao mesmo
   * array `buildings` passado no construtor.
   */
  addBuildings(added: Building[]): void {
    const start = this.buildings.length - added.length;
    added.forEach((building, i) => this.indexBuilding(building, start + i));
  }

  private indexBuilding(building: Building, index: number): void {
    {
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
    }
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
        // Passagem publica liberada (Refino 2): derivado sobre via e
        // footprint sobre beco nao empurram quem esta no corredor.
        if (this.inPublicCorridor(pos.x, pos.z, building)) continue;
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

  // Ponto interior mais folgado de cada planta (cache por referência):
  // limita a margem em planta estreita e serve de pouso seguro.
  private interiorCache = new WeakMap<Vec2[], { x: number; z: number; r: number }>();

  private interiorPoint(polygon: Vec2[]): { x: number; z: number; r: number } {
    const cached = this.interiorCache.get(polygon);
    if (cached) return cached;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const [x, z] of polygon) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    }
    const [cx, cz] = centroid(polygon);
    let best = { x: cx, z: cz, r: pointInPolygon(cx, cz, polygon) ? distToPolygon(cx, cz, polygon) : -1 };
    const step = Math.max(0.2, Math.max(maxX - minX, maxZ - minZ) / 48);
    for (let x = minX + step / 2; x < maxX; x += step) {
      for (let z = minZ + step / 2; z < maxZ; z += step) {
        if (!pointInPolygon(x, z, polygon)) continue;
        const r = distToPolygon(x, z, polygon);
        if (r > best.r) best = { x, z, r };
      }
    }
    if (best.r < 0) best = { x: cx, z: cz, r: 0 };
    this.interiorCache.set(polygon, best);
    return best;
  }

  /** Mantém o avatar dentro do interior (polígono com margem). */
  resolveInside(pos: THREE.Vector3, polygon: Vec2[], margin: number): void {
    const room = this.interiorPoint(polygon);
    // Planta estreita (< 2×margem): margem efetiva cabe na planta real,
    // sem empurrar o avatar para fora da parede oposta.
    const eff = Math.min(margin, Math.max(0.05, room.r * 0.92));
    const inside = pointInPolygon(pos.x, pos.z, polygon);
    if (inside && distToPolygon(pos.x, pos.z, polygon) >= eff) return;
    // Empurra ao longo da normal interna da aresta mais próxima
    // (paralela à parede), não em direção ao centroide.
    let closest = { x: 0, z: 0, d2: Infinity };
    let edge = 0;
    for (let i = 0; i < polygon.length; i++) {
      const a = polygon[i], b = polygon[(i + 1) % polygon.length];
      const c = closestOnSegment(pos.x, pos.z, a[0], a[1], b[0], b[1]);
      if (c.d2 < closest.d2) { closest = c; edge = i; }
    }
    const [ox, oz] = edgeOutward(polygon, edge);
    const nx = closest.x - ox * eff;
    const nz = closest.z - oz * eff;
    if (pointInPolygon(nx, nz, polygon) &&
        distToPolygon(nx, nz, polygon) >= eff * 0.75) {
      pos.x = nx;
      pos.z = nz;
    } else {
      // Planta côncava/estreita onde o empurrão cai fora: pousa no
      // ponto interior mais folgado em vez de atravessar a parede.
      pos.x = room.x;
      pos.z = room.z;
    }
  }

  /**
   * Refino 9 — folga assinada até a parede mais próxima (m):
   * positiva fora, negativa dentro de footprint, limitada a
   * `maxDist`. Corredor público liberado não conta como parede
   * (mesma regra do resolve). É a medida que faltava para não
   * nascer/sair espremido entre parede e carro: resolve() só
   * empurra para fora de um prédio por vez e o empurrão seguinte
   * (carro) devolvia o avatar para dentro da parede.
   */
  pointClearance(x: number, z: number, maxDist = 4): number {
    let best = maxDist;
    const seen = new Set<number>();
    const cx = Math.floor(x / this.cell);
    const cz = Math.floor(z / this.cell);
    // Células vizinhas: footprint a até ~3 m pode não estar
    // indexado na célula do ponto (pad de indexação é 3 m).
    for (let gx = cx - 1; gx <= cx + 1; gx++) {
      for (let gz = cz - 1; gz <= cz + 1; gz++) {
        for (const index of this.grid.get(`${gx},${gz}`) ?? []) {
          if (seen.has(index)) continue;
          seen.add(index);
          const building = this.buildings[index];
          if (this.inPublicCorridor(x, z, building)) continue;
          const poly = building.polygon;
          let d2 = Infinity;
          for (let i = 0; i < poly.length; i++) {
            const a = poly[i], b = poly[(i + 1) % poly.length];
            const c = closestOnSegment(x, z, a[0], a[1], b[0], b[1]);
            if (c.d2 < d2) d2 = c.d2;
          }
          const dist = Math.sqrt(d2);
          const signed = pointInPolygon(x, z, poly) ? -dist : dist;
          if (signed < best) best = signed;
        }
      }
    }
    return best;
  }

  /**
   * Folga do footprint inteiro do carro (OBB amostrado no
   * perímetro, passo ~0,35 m) até a parede mais próxima.
   * Os dois círculos de colisão do main (r=0,85 em z=±0,95)
   * alcançam só z=±1,80: o canto traseiro (z=-1,99, x=±0,88)
   * penetrava a parede com os círculos livres — o carro
   * nascia diagonal com a traseira na parede.
   */
  carFootprintClearance(
    x: number, z: number, yaw: number,
    halfWidth = CAR_HALF_WIDTH, halfLength = CAR_HALF_LENGTH,
  ): number {
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const rx = Math.cos(yaw), rz = -Math.sin(yaw); // eixo local +x
    let best = Infinity;
    const sample = (lx: number, lz: number): void => {
      const c = this.pointClearance(
        x + rx * lx + fx * lz, z + rz * lx + fz * lz, 3,
      );
      if (c < best) best = c;
    };
    const stepL = 0.35, stepW = 0.35;
    for (let lz = -halfLength; lz <= halfLength + 0.001; lz += stepL) {
      sample(-halfWidth, Math.min(lz, halfLength));
      sample(halfWidth, Math.min(lz, halfLength));
    }
    for (let lx = -halfWidth; lx <= halfWidth + 0.001; lx += stepW) {
      sample(Math.min(lx, halfWidth), -halfLength);
      sample(Math.min(lx, halfWidth), halfLength);
    }
    sample(0, 0);
    return best;
  }
}

/** Meia-largura/comprimento reais do hatch (1,76 x 3,98 m). */
export const CAR_HALF_WIDTH = 0.88;
export const CAR_HALF_LENGTH = 1.99;
/** Folga mínima do centro do avatar até parede/carro ao sair. */
export const SAFE_EXIT_CLEARANCE = 0.62;

export interface SafePoint {
  x: number;
  z: number;
  /** Folga até a parede mais próxima no ponto escolhido. */
  clearance: number;
  /** true se clearance >= SAFE_EXIT_CLEARANCE (sem clipping). */
  safe: boolean;
}

/**
 * Ponto livre mais perto de (x,z) com folga de verdade:
 * amostra anéis ao redor e só aceita ponto com
 * clearance >= minClearance e fora dos círculos `avoid`
 * (raio já incluindo a margem do avatar). Sem ponto seguro no
 * raio, devolve o de maior folga (safe=false) em vez de um
 * ponto dentro da parede.
 */
export function findSafePointNear(
  collision: CollisionWorld, x: number, z: number,
  options: {
    minClearance?: number;
    searchRadius?: number;
    avoid?: { x: number; z: number; radius: number }[];
  } = {},
): SafePoint {
  const minClearance = options.minClearance ?? SAFE_EXIT_CLEARANCE;
  const searchRadius = options.searchRadius ?? 9;
  const avoid = options.avoid ?? [];
  let bestSafe: (SafePoint & { score: number }) | null = null;
  let bestAny: (SafePoint & { score: number }) | null = null;
  const consider = (px: number, pz: number): void => {
    for (const a of avoid) {
      if (Math.hypot(px - a.x, pz - a.z) < a.radius) return;
    }
    const clearance = collision.pointClearance(px, pz);
    const dist = Math.hypot(px - x, pz - z);
    const score = dist - Math.min(clearance, 1.4) * 0.3;
    if (!bestAny || clearance > bestAny.clearance + 0.05 ||
        (clearance >= bestAny.clearance - 0.05 && score < bestAny.score)) {
      bestAny = { x: px, z: pz, clearance, safe: clearance >= minClearance, score };
    }
    if (clearance >= minClearance &&
        (!bestSafe || score < bestSafe.score)) {
      bestSafe = { x: px, z: pz, clearance, safe: true, score };
    }
  };
  consider(x, z);
  for (let r = 0.5; r <= searchRadius; r += 0.5) {
    const steps = Math.max(12, Math.round(r * 8));
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      consider(x + Math.cos(a) * r, z + Math.sin(a) * r);
    }
    // Achou seguro perto: anéis seguintes só pioram a distância.
    const found = bestSafe as (SafePoint & { score: number }) | null;
    if (found && r > Math.hypot(found.x - x, found.z - z) + 1) break;
  }
  const chosen = bestSafe ?? bestAny ?? { x, z, clearance: -Infinity, safe: false };
  return { x: chosen.x, z: chosen.z, clearance: chosen.clearance, safe: chosen.safe };
}

/**
 * Ponto de saída do carro: prefere a lateral do motorista
 * (+x local), depois a outra lateral, frente e traseira —
 * sempre fora do footprint expandido e com folga >= 0,62 m
 * até a parede. Substitui o "2,2 m para o lado + resolve"
 * que espremia o avatar entre parede e lataria.
 */
export function findCarExitPoint(
  collision: CollisionWorld, carX: number, carZ: number, yaw: number,
): SafePoint {
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  const rx = Math.cos(yaw), rz = -Math.sin(yaw);
  let bestSafe: (SafePoint & { score: number }) | null = null;
  let bestAny: (SafePoint & { score: number }) | null = null;
  const consider = (lx: number, lz: number, preference: number): void => {
    const px = carX + rx * lx + fx * lz;
    const pz = carZ + rz * lx + fz * lz;
    const clearance = collision.pointClearance(px, pz);
    const score = preference - Math.min(clearance, 1.4) * 0.35;
    if (!bestAny || clearance > bestAny.clearance + 0.05 ||
        (clearance >= bestAny.clearance - 0.05 && score < bestAny.score)) {
      bestAny = {
        x: px, z: pz, clearance,
        safe: clearance >= SAFE_EXIT_CLEARANCE, score,
      };
    }
    if (clearance >= SAFE_EXIT_CLEARANCE &&
        (!bestSafe || score < bestSafe.score)) {
      bestSafe = { x: px, z: pz, clearance, safe: true, score };
    }
  };
  for (const side of [1, -1]) {
    for (const lateral of [1.45, 1.7, 2.0, 2.35, 2.75, 3.2]) {
      for (const lz of [-1.6, -1.1, -0.55, 0, 0.55, 1.1, 1.6]) {
        consider(
          side * lateral, lz,
          (side > 0 ? 0 : 1.2) + (lateral - 1.45) * 0.8 + Math.abs(lz) * 0.12,
        );
      }
    }
  }
  for (const end of [1, -1]) {
    for (const longitudinal of [2.55, 2.95, 3.4]) {
      for (const lx of [-0.7, 0, 0.7]) {
        consider(
          lx, end * longitudinal,
          2.4 + (longitudinal - 2.55) * 0.8 + Math.abs(lx) * 0.2,
        );
      }
    }
  }
  const chosen = bestSafe ?? bestAny!;
  return { x: chosen.x, z: chosen.z, clearance: chosen.clearance, safe: chosen.safe };
}

/** Segmento de via para o spawn do carro (forma do main). */
export interface CarSpawnSegment {
  ax: number; az: number; bx: number; bz: number;
  /** Meia-largura da via. */
  half: number;
  pedestrian?: boolean;
}

export interface CarSpawnPose {
  x: number;
  z: number;
  yaw: number;
  /** Folga do footprint inteiro até a parede mais próxima. */
  footprintClearance: number;
  /** Ponto de saída seguro junto a esta pose. */
  exit: SafePoint;
  /** true se footprint >= 0,35 m e saída segura existem. */
  safe: boolean;
}

/**
 * Pose de spawn do carro íntegra: testa segmentos de via perto
 * do alvo (projeção, deslocamentos ao longo da rua, faixas e
 * os dois sentidos) e só aceita pose com o footprint inteiro
 * a >= 0,35 m de qualquer parede E ponto de saída seguro.
 * Sem pose segura, devolve a de maior folga (safe=false) para
 * o main aplicar o resolve de círculos como último recurso —
 * nunca a primeira pose diagonal com a traseira na parede.
 */
export function findSafeCarSpawn(
  collision: CollisionWorld,
  segments: CarSpawnSegment[],
  targetX: number, targetZ: number,
  faceX: number, faceZ: number,
): CarSpawnPose | null {
  const usable = segments
    .filter((s) => !s.pedestrian &&
      Math.hypot(s.bx - s.ax, s.bz - s.az) >= 8)
    .map((s) => {
      const dx = s.bx - s.ax, dz = s.bz - s.az;
      const len2 = dx * dx + dz * dz || 1;
      const t = THREE.MathUtils.clamp(
        ((targetX - s.ax) * dx + (targetZ - s.az) * dz) / len2, 0, 1,
      );
      const px = s.ax + dx * t, pz = s.az + dz * t;
      return { s, t, dist: Math.hypot(px - targetX, pz - targetZ) };
    })
    .sort((a, b) => a.dist - b.dist)
    .slice(0, 10);
  let bestSafe: (CarSpawnPose & { score: number }) | null = null;
  let bestAny: (CarSpawnPose & { score: number }) | null = null;
  for (const { s, t: t0 } of usable) {
    const ux = (s.bx - s.ax) / (Math.hypot(s.bx - s.ax, s.bz - s.az) || 1);
    const uz = (s.bz - s.az) / (Math.hypot(s.bx - s.ax, s.bz - s.az) || 1);
    const len = Math.hypot(s.bx - s.ax, s.bz - s.az) || 1;
    const projX = s.ax + ux * len * t0;
    const projZ = s.az + uz * len * t0;
    // Sentido preferido: frente voltada para o ponto de referência.
    const facing = ux * (faceX - projX) + uz * (faceZ - projZ) < 0 ? -1 : 1;
    const dirX = ux * facing, dirZ = uz * facing;
    const lanePref = Math.min(s.half * 0.45, 1.7, Math.max(0, s.half - 0.95));
    // Direita do sentido de marcha (frente +z local, direita = -x).
    const rightX = -dirZ, rightZ = dirX;
    for (const flip of [false, true]) {
      const yaw = Math.atan2(dirX, dirZ) + (flip ? Math.PI : 0);
      const laneSign = flip ? -1 : 1;
      for (const offset of [0, 2.5, -2.5, 5, -5, 8.5, -8.5]) {
        const baseX = projX + dirX * offset;
        const baseZ = projZ + dirZ * offset;
        const along = (baseX - s.ax) * ux + (baseZ - s.az) * uz;
        if (along < 2.3 || along > len - 2.3) continue;
        for (const lane of [lanePref, lanePref * 0.55, 0, -lanePref * 0.55]) {
          const x = baseX + rightX * lane * laneSign;
          const z = baseZ + rightZ * lane * laneSign;
          const footprintClearance = collision.carFootprintClearance(x, z, yaw);
          const score = Math.hypot(x - targetX, z - targetZ) +
            Math.abs(lane - lanePref) * 1.5 + (flip ? 6 : 0) +
            Math.abs(offset) * 0.15 -
            Math.min(footprintClearance, 1.2) * 0.4;
          if (footprintClearance >= 0.35) {
            const exit = findCarExitPoint(collision, x, z, yaw);
            if (exit.safe && (!bestSafe || score < bestSafe.score)) {
              bestSafe = {
                x, z, yaw, footprintClearance, exit, safe: true, score,
              };
            }
          }
          if (!bestAny || footprintClearance > bestAny.footprintClearance + 0.05 ||
              (footprintClearance >= bestAny.footprintClearance - 0.05 &&
               score < bestAny.score)) {
            bestAny = {
              x, z, yaw, footprintClearance,
              exit: findCarExitPoint(collision, x, z, yaw),
              safe: false, score,
            };
          }
        }
      }
    }
  }
  const chosen = bestSafe ?? bestAny;
  if (!chosen) return null;
  const { score: _score, ...pose } = chosen;
  void _score;
  return pose;
}

/**
 * Associa POIs/landmarks a prédios e calcula a porta voltada para a rua.
 *
 * - Associação: contenção no footprint ou prédio a ≤ 15 m do ponto;
 *   sem prédio, sem enterable (nada de interior flutuante genérico).
 * - Vários POIs podem compartilhar o mesmo prédio (mercado, galeria);
 *   landmarks marcados com `place.landmark` vêm primeiro na lista.
 *   (A chamada atual do main passa [...pois, ...landmarks] sem a marca;
 *   como múltiplos POIs por prédio são permitidos, a prioridade só
 *   afeta a ordem — para marcá-la, o main pode passar
 *   landmarks.map(p => ({ ...p, landmark: true })).
 * - Porta: projeção sobre SEGMENTOS de rua (não vértices), na aresta
 *   cuja normal externa aponta para a rua, com o ponto da porta
 *   clampado a ≥ 0,85 m dos cantos da aresta; `outward` é a normal
 *   externa exata dessa aresta e `facade` é o ponto sobre ela.
 * - A planta é sempre a real do footprint, mesmo < 70 m² (o interior
 *   compacto é escalado à planta em buildInterior).
 * `heightAt` é mantido na assinatura por compatibilidade.
 */
export function buildEnterables(
  places: PlaceLike[],
  collision: CollisionWorld,
  roads: Road[],
  heightAt: (x: number, z: number) => number,
): Enterable[] {
  void heightAt;
  // Grade espacial dos segmentos de rua (célula 40 m) para consultar só
  // os trechos perto de cada prédio.
  const CELL = 40;
  const roadGrid = new Map<string, [number, number, number, number][]>();
  for (const road of roads) {
    for (let i = 0; i + 1 < road.points.length; i++) {
      const a = road.points[i], b = road.points[i + 1];
      const seg: [number, number, number, number] = [a[0], a[2], b[0], b[2]];
      const minCx = Math.floor(Math.min(a[0], b[0]) / CELL);
      const maxCx = Math.floor(Math.max(a[0], b[0]) / CELL);
      const minCz = Math.floor(Math.min(a[2], b[2]) / CELL);
      const maxCz = Math.floor(Math.max(a[2], b[2]) / CELL);
      for (let cx = minCx; cx <= maxCx; cx++) {
        for (let cz = minCz; cz <= maxCz; cz++) {
          const key = `${cx},${cz}`;
          const list = roadGrid.get(key) ?? [];
          list.push(seg);
          roadGrid.set(key, list);
        }
      }
    }
  }
  const roadSegmentsNear = (
    minX: number, maxX: number, minZ: number, maxZ: number,
  ): [number, number, number, number][] => {
    const seen = new Set<[number, number, number, number]>();
    const out: [number, number, number, number][] = [];
    for (let cx = Math.floor(minX / CELL); cx <= Math.floor(maxX / CELL); cx++) {
      for (let cz = Math.floor(minZ / CELL); cz <= Math.floor(maxZ / CELL); cz++) {
        for (const seg of roadGrid.get(`${cx},${cz}`) ?? []) {
          if (seen.has(seg)) continue;
          seen.add(seg);
          out.push(seg);
        }
      }
    }
    return out;
  };

  // Landmarks primeiro (ordenação estável), sem descartar os demais.
  const ordered = [...places].sort(
    (a, b) => Number(b.landmark ?? false) - Number(a.landmark ?? false),
  );
  const result: Enterable[] = [];
  for (const place of ordered) {
    if (place.category && !ENTERABLE_CATEGORIES.has(place.category)) continue;
    // Contenção ou ≤ 15 m; sem prédio não há porta nem interior.
    const building = collision.nearestBuilding(place.x, place.z, 15);
    if (!building) continue;
    const polygon = building.polygon;
    const base = building.base;
    const height = building.height;

    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const [x, z] of polygon) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    }
    const segments = roadSegmentsNear(minX - 55, maxX + 55, minZ - 55, maxZ + 55);

    interface DoorCandidate {
      x: number; z: number; ox: number; oz: number;
      roadDist: number; facing: number; score: number;
    }
    let best: DoorCandidate | null = null;
    // Limiar de "normal voltada à rua" relaxado em passadas: primeiro
    // fachada de verdade, depois qualquer aresta com rua do lado de fora,
    // por fim a aresta mais próxima de um segmento de rua.
    for (const minFacing of [0.3, 0.02, -Infinity]) {
      best = null;
      for (let i = 0; i < polygon.length; i++) {
        const a = polygon[i], b = polygon[(i + 1) % polygon.length];
        const edgeLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (edgeLen < 1.7) continue; // porta de 1,5 m + folga dos cantos
        const [ox, oz] = edgeOutward(polygon, i);
        // t (em metros ao longo da aresta) clampado a ≥ 0,85 m dos cantos.
        const clampDoor = (px: number, pz: number): [number, number] => {
          const c = closestOnSegment(px, pz, a[0], a[1], b[0], b[1]);
          const along = THREE.MathUtils.clamp(c.t * edgeLen, 0.85, edgeLen - 0.85);
          const t = along / edgeLen;
          return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        };
        for (const [rx1, rz1, rx2, rz2] of segments) {
          // Pontos candidatos sobre a aresta: par mais próximo
          // segmento×segmento e a projeção do próprio POI (espalha
          // portas de POIs do mesmo prédio ao longo da fachada).
          const pair = segmentSegmentClosest(a[0], a[1], b[0], b[1], rx1, rz1, rx2, rz2);
          // Nenhum candidato deste trecho pode bater o melhor atual:
          // score ≥ distância à rua ≥ distância segmento×segmento.
          if (best && Math.sqrt(pair.d2) > best.score) continue;
          const seeds: [number, number][] = [
            [pair.px, pair.pz], [place.x, place.z],
          ];
          for (const [sx, sz] of seeds) {
            const [doorX, doorZ] = clampDoor(sx, sz);
            const q = closestOnSegment(doorX, doorZ, rx1, rz1, rx2, rz2);
            const roadDist = Math.sqrt(q.d2);
            if (roadDist > 60) continue;
            // A rua tem de estar do lado de fora, na direção da normal.
            const facing = roadDist > 0.01
              ? ((q.x - doorX) * ox + (q.z - doorZ) * oz) / roadDist
              : 1;
            if (facing < minFacing) continue;
            const placeDist = Math.hypot(doorX - place.x, doorZ - place.z);
            const score = roadDist + placeDist * 0.04;
            if (!best || score < best.score) {
              best = { x: doorX, z: doorZ, ox, oz, roadDist, facing, score };
            }
          }
        }
      }
      if (best) break;
    }
    if (!best) {
      // Sem segmento de rua por perto: porta no meio da aresta mais
      // longa, com a normal externa dela (nunca direção ao centroide).
      let edge = 0, edgeLen = -1;
      for (let i = 0; i < polygon.length; i++) {
        const a = polygon[i], b = polygon[(i + 1) % polygon.length];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (len > edgeLen) { edgeLen = len; edge = i; }
      }
      const a = polygon[edge], b = polygon[(edge + 1) % polygon.length];
      const [ox, oz] = edgeOutward(polygon, edge);
      best = {
        x: (a[0] + b[0]) / 2, z: (a[1] + b[1]) / 2, ox, oz,
        roadDist: Infinity, facing: 0, score: Infinity,
      };
    }
    result.push({
      place, building, polygon, base, height,
      door: new THREE.Vector3(best.x + best.ox * 0.7, base, best.z + best.oz * 0.7),
      facade: [best.x, best.z],
      outward: [best.ox, best.oz],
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
  const placed = new Set<string>();
  for (const e of enterables) {
    if (!e.building) continue;
    // Marcador centrado no ponto da fachada, só 0,02 m para fora dela
    // (embutido na parede, sem flutuar nem afundar). `door` fica 0,7 m
    // fora; sem `facade`, recua 0,68 m a partir dele.
    const fx = e.facade ? e.facade[0] : e.door.x - e.outward[0] * 0.7;
    const fz = e.facade ? e.facade[1] : e.door.z - e.outward[1] * 0.7;
    // Vários POIs no mesmo prédio/porta: um marcador só (sem z-fighting).
    const key = `${fx.toFixed(2)},${fz.toFixed(2)},${e.outward[0].toFixed(2)},${e.outward[1].toFixed(2)}`;
    if (placed.has(key)) continue;
    placed.add(key);
    const cx = fx + e.outward[0] * 0.02;
    const cz = fz + e.outward[1] * 0.02;
    const yaw = Math.atan2(e.outward[0], e.outward[1]);
    quat.setFromAxisAngle(up, yaw);
    const frame = new THREE.BoxGeometry(1.5, 2.5, 0.18);
    matrix.compose(
      new THREE.Vector3(cx, e.base + 1.25, cz),
      quat, new THREE.Vector3(1, 1, 1),
    );
    frame.applyMatrix4(matrix);
    frames.push(frame);
    const panel = new THREE.BoxGeometry(1.15, 2.25, 0.22);
    matrix.compose(
      new THREE.Vector3(cx, e.base + 1.13, cz),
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

/**
 * Placa com o nome real do lugar (canvas, uma por vez).
 * Nome curto: uma linha grande. Nome longo: quebra em duas linhas
 * equilibradas antes de encolher a fonte (mínimo 15 px, com reticências
 * só se nem assim couber) — placa de duas linhas é mais alta.
 */
export function createSign(name: string): THREE.Mesh {
  const MAX_W = 470;
  const MIN_SIZE = 15;
  const measure = document.createElement("canvas").getContext("2d")!;
  const fits = (lines: string[], size: number): boolean => {
    measure.font = `800 ${size}px system-ui, sans-serif`;
    return lines.every((line) => measure.measureText(line).width <= MAX_W);
  };
  const largestSize = (lines: string[], from: number): number => {
    let size = from;
    while (size > MIN_SIZE && !fits(lines, size)) size -= 1;
    return size;
  };
  // Quebra em duas linhas o mais equilibradas possível (por palavras;
  // palavra única gigante é cortada no meio).
  const wrapTwo = (text: string): string[] => {
    const words = text.split(/\s+/).filter(Boolean);
    if (words.length < 2) {
      const mid = Math.ceil(text.length / 2);
      return [text.slice(0, mid), text.slice(mid)];
    }
    let best: string[] = [words[0], words.slice(1).join(" ")];
    let bestDiff = Infinity;
    measure.font = "800 32px system-ui, sans-serif";
    for (let i = 1; i < words.length; i++) {
      const a = words.slice(0, i).join(" ");
      const b = words.slice(i).join(" ");
      const diff = Math.abs(measure.measureText(a).width - measure.measureText(b).width);
      if (diff < bestDiff) { bestDiff = diff; best = [a, b]; }
    }
    return best;
  };
  const ellipsize = (line: string, size: number): string => {
    measure.font = `800 ${size}px system-ui, sans-serif`;
    let out = line;
    while (out.length > 1 && measure.measureText(`${out}…`).width > MAX_W) {
      out = out.slice(0, -1);
    }
    return `${out.trimEnd()}…`;
  };

  let lines = [name];
  let size = largestSize(lines, 44);
  if (size < 30) {
    // Antes de fonte miúda numa linha só, tenta duas linhas maiores.
    const two = wrapTwo(name);
    const twoSize = largestSize(two, 40);
    if (twoSize >= size) { lines = two; size = twoSize; }
  }
  if (!fits(lines, size)) lines = lines.map((line) => ellipsize(line, size));

  const twoLines = lines.length > 1;
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = twoLines ? 140 : 96;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#17365d";
  ctx.beginPath();
  ctx.roundRect(2, 2, 508, canvas.height - 4, 18);
  ctx.fill();
  ctx.strokeStyle = "#f2c230";
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `800 ${size}px system-ui, sans-serif`;
  if (twoLines) {
    const gap = size * 0.62;
    ctx.fillText(lines[0], 256, canvas.height / 2 - gap);
    ctx.fillText(lines[1], 256, canvas.height / 2 + gap);
  } else {
    ctx.fillText(lines[0], 256, canvas.height / 2 + 2);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(3.4, twoLines ? 0.93 : 0.64),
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
  group.add(contactShadow(1.18, 1.18, 0.58));
  const skinColor = style.skin ?? 0x8a5638;
  const shirtColor = style.shirt ?? 0xefe9dd;
  const pantsColor = style.pants ?? 0x4a6f96;
  const skin = new THREE.MeshStandardMaterial({ color: skinColor, roughness: 0.62, envMapIntensity: 0.45 });
  const tattooSkin = new THREE.MeshStandardMaterial({
    map: tattooTexture(hex(skinColor)), roughness: 0.62, envMapIntensity: 0.45,
  });
  const shirt = new THREE.MeshStandardMaterial({
    map: fabricTexture(hex(shirtColor), "rgba(0,0,0,0)"), roughness: 0.92, envMapIntensity: 0.35,
  });
  const pants = hero
    ? new THREE.MeshStandardMaterial({ map: denimTexture(), roughness: 0.93, envMapIntensity: 0.35 })
    : new THREE.MeshStandardMaterial({
        map: fabricTexture(hex(pantsColor), "rgba(240,200,120,0.55)"), roughness: 0.95,
      });
  const shoes = mat(style.shoes ?? 0xf2f0ec, 0.5);
  const hairMat = mat(style.hair ?? 0x17110d, 0.92);
  const dark = mat(0x17110c, 0.45);
  const silver = new THREE.MeshStandardMaterial({
    color: 0xd6dbe1, roughness: 0.22, metalness: 0.92, envMapIntensity: 2.8,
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
    earring.position.set(0.104, 0.104, 0.004);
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
    // Frente +z, sistema destro: direita anatômica = -x (igual ao
    // GLB em models.ts e ao cockpit). Antes side>0 punha tatuagem
    // no braço esquerdo e relógio/anel no direito.
    const isRight = side < 0;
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
    // Joelho a 0,44 m do chão: a sola (centro -0,423, meia-altura 0,017)
    // termina exatamente em y=0 do grupo — antes ficava 7 cm enterrada.
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.100, 0.068, 0.27), shoes);
    shoe.position.set(0, -0.382, 0.048);
    const toe = new THREE.Mesh(new THREE.SphereGeometry(0.047, 14, 10), shoes);
    toe.position.set(0, -0.388, 0.168);
    toe.scale.set(0.98, 0.62, 1.05);
    const heel = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.085, 0.07), shoes);
    heel.position.set(0, -0.372, -0.055);
    const sole = new THREE.Mesh(
      new THREE.BoxGeometry(0.098, 0.034, 0.28), mat(0xe9e6df, 0.65),
    );
    sole.position.set(0, -0.423, 0.05);
    knee.add(shoe, toe, heel, sole);
    if (hero) {
      // Costura neutra, sem faixa/logotipo de marca (conceito do dono).
      const stripe = new THREE.Mesh(
        new THREE.BoxGeometry(0.006, 0.008, 0.13), mat(0xcac4b8, 0.8),
      );
      stripe.position.set(side * 0.048, -0.365, 0.03);
      const laces = new THREE.Mesh(
        new THREE.BoxGeometry(0.055, 0.012, 0.11), mat(0xdcd8d0, 0.8),
      );
      laces.position.set(0, -0.348, 0.085);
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
    const moving = speed > 0.25;
    // Cadência amarrada ao comprimento do passo (como no GLB):
    // fase avança π·v/passo, sem patinar nas velocidades novas
    // (andar 2,2 m/s, correr 5,5 m/s).
    const stride = Math.min(1.9, Math.max(0.6, 0.5 + speed * 0.22));
    if (moving && grounded) phase += dt * Math.PI * speed / stride;
    const amp = moving ? Math.min(0.75, 0.25 + speed * 0.09) : 0;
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
  /** Mãos/antebraços presos ao volante (giram junto com ele). */
  cockpitHands?: THREE.Group;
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

/**
 * Quadro de instrumentos: velocímetro e conta-giros com agulhas.
 * Refino 8: textura 1024x384 para o plano do cluster na mesma
 * proporção 2,667 — sem esticar. Refino 9: números sobrepostos
 * corrigidos na causa — antes fonte 46 px num raio de 70 px,
 * onde "200" (~80 px) não cabia na corda de 63 px entre marcas
 * vizinhas (54°). Agora números a 78 px do centro com fonte
 * 38 px ("200" ≈ 64 px < corda de 71 px), traços fora do anel
 * dos números, mostradores afastados (centros 240/784) para o
 * odômetro central não invadir os aros. Valores os mesmos de
 * antes (nada inventado).
 */
function clusterTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 1024; canvas.height = 384;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#0c0f13";
  ctx.fillRect(0, 0, 1024, 384);
  const dial = (
    cx: number, max: number, step: number, value: number,
    label: string, redFrom: number,
  ) => {
    const cy = 192, r = 158;
    ctx.strokeStyle = "#46525f";
    ctx.lineWidth = 8;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
    const angle = (v: number) => Math.PI * 0.75 + (v / max) * Math.PI * 1.5;
    // Arco vermelho da faixa final, fora do anel dos números.
    ctx.strokeStyle = "#c02418";
    ctx.lineWidth = 10;
    ctx.beginPath(); ctx.arc(cx, cy, r - 34, angle(redFrom), angle(max)); ctx.stroke();
    ctx.fillStyle = "#f2f6f9";
    ctx.font = "700 38px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (let v = 0; v <= max; v += step) {
      const a = angle(v);
      const x1 = cx + Math.cos(a) * (r - 14), y1 = cy + Math.sin(a) * (r - 14);
      const x2 = cx + Math.cos(a) * (r - 38), y2 = cy + Math.sin(a) * (r - 38);
      ctx.strokeStyle = "#d7e1e8";
      ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      ctx.fillText(String(v), cx + Math.cos(a) * (r - 80), cy + Math.sin(a) * (r - 80));
    }
    // Agulha.
    const a = angle(value);
    ctx.strokeStyle = "#ffb03a";
    ctx.lineWidth = 11;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(cx - Math.cos(a) * 28, cy - Math.sin(a) * 28);
    ctx.lineTo(cx + Math.cos(a) * (r - 52), cy + Math.sin(a) * (r - 52));
    ctx.stroke();
    ctx.fillStyle = "#232a33";
    ctx.beginPath(); ctx.arc(cx, cy, 24, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#a9bcc9";
    ctx.font = "600 32px system-ui, sans-serif";
    ctx.fillText(label, cx, cy + 98);
  };
  dial(240, 200, 40, 38, "km/h", 170);
  dial(784, 8, 2, 2.4, "x1000 rpm", 6);
  // Luzes de aviso e odômetro no centro, sem invadir os aros
  // (aros terminam em x=398/626; odômetro ocupa ~412-612).
  ctx.fillStyle = "#7ee2a0";
  ctx.font = "700 36px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("◀ ▶", 512, 100);
  ctx.fillStyle = "#ffb03a";
  ctx.fillText("⛽", 512, 172);
  ctx.fillStyle = "#eef4f8";
  ctx.font = "700 38px system-ui, sans-serif";
  ctx.fillText("42 318 km", 512, 264);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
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
 * Interior do hatch para o modo de visão interna (tecla C),
 * refeito por partes no Refino 8 a partir do screenshot do A56
 * (teto/pilar bloqueando a metade superior, cluster esticado e
 * ilegível atrás do aro, vista estreita).
 *
 * Regra da refeitura: NADA acima da linha do olho no centro do
 * quadro. Olho do main em (0,38; 1,33; -0,12), FOV vertical de
 * 64° no retrato (topo do quadro a +27°, base a -37°). Saíram
 * forro, longarinas, colunas B/C, quebra-sóis, retrovisor
 * interno, alças, luz de teto, encostos, apoios de cabeça,
 * banco traseiro, cintos, triângulos de retrovisor e apoios de
 * braço. Ficou só a moldura fina do para-brisa nas bordas:
 * pilares A finos em x=±0,62..0,68 (fora dos ~±16° horizontais
 * do retrato) e travessa fina a 92% da altura do quadro.
 * Painel baixo (tampo a ~0,94 m), cluster afastado e virado
 * para o olho ocupando 26-41% da altura do quadro (acima da
 * zona dos pedais do HUD), volante menor (R=0,15) e mais baixo
 * (centro a 0,99 m; só o arco superior e as mãos a 10h/14h
 * entram no quadro) e console contido (topo a 0,79 m).
 *
 * Peças estáticas do mesmo material são fundidas numa geometria
 * só (mergeGeometries): o cockpit antigo tinha 228 meshes
 * (costura do aro sozinha eram 44 draws). API inalterada:
 * { group, steeringWheel, hands }, mãos filhas do volante.
 * Coordenadas locais do carro: frente +z, motorista em x>0.
 * No GLB (models.ts) o grupo desce 0,038 m; as folgas acima
 * contam com isso.
 */
export function buildCockpit(): {
  group: THREE.Group;
  steeringWheel: THREE.Group;
  /** Mãos/antebraços filhos do volante: acompanham steeringWheel.rotation.z. */
  hands: THREE.Group;
} {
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
  const trimMat = mat(0x454b54, 0.6);
  const eye = new THREE.Vector3(0.38, 1.33, -0.12);

  // Acumuladores de geometria por material: cada lista vira UM
  // mesh no fim da construção (draw calls contados no relatório).
  const geoDash: THREE.BufferGeometry[] = [];
  const geoDashTop: THREE.BufferGeometry[] = [];
  const geoFabricDark: THREE.BufferGeometry[] = [];
  const geoFabric: THREE.BufferGeometry[] = [];
  const geoChrome: THREE.BufferGeometry[] = [];
  const geoTrim: THREE.BufferGeometry[] = [];
  const place = (
    geo: THREE.BufferGeometry, x: number, y: number, z: number,
    rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1,
  ): THREE.BufferGeometry => {
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
      new THREE.Vector3(sx, sy, sz),
    );
    geo.applyMatrix4(m);
    return geo;
  };
  const pushBox = (
    list: THREE.BufferGeometry[],
    w: number, h: number, d: number, x: number, y: number, z: number,
    rx = 0, ry = 0, rz = 0,
  ): void => {
    list.push(place(new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz));
  };
  /** Cilindro entre dois pontos como geometria fundível. */
  const cylGeo = (
    from: THREE.Vector3, to: THREE.Vector3, radius: number, seg = 10,
  ): THREE.BufferGeometry => {
    const dir = to.clone().sub(from);
    const geo = new THREE.CylinderGeometry(radius, radius * 0.9, dir.length(), seg);
    const quat = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0), dir.clone().normalize(),
    );
    const mid = from.clone().addScaledVector(dir, 0.5);
    geo.applyMatrix4(new THREE.Matrix4().compose(
      mid, quat, new THREE.Vector3(1, 1, 1),
    ));
    return geo;
  };
  /** Viga fina orientada entre dois pontos (pilares A). */
  const beamGeo = (
    from: THREE.Vector3, to: THREE.Vector3, w: number, d: number,
  ): THREE.BufferGeometry => {
    const dir = to.clone().sub(from);
    const geo = new THREE.BoxGeometry(w, dir.length(), d);
    const quat = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0), dir.clone().normalize(),
    );
    const mid = from.clone().addScaledVector(dir, 0.5);
    geo.applyMatrix4(new THREE.Matrix4().compose(
      mid, quat, new THREE.Vector3(1, 1, 1),
    ));
    return geo;
  };
  const flush = (
    list: THREE.BufferGeometry[], material: THREE.Material,
    parent: THREE.Object3D = group,
  ): void => {
    if (!list.length) return;
    parent.add(new THREE.Mesh(mergeGeometries(list, false)!, material));
    list.length = 0;
  };

  // ---- Assoalho, tapetes e pedais (tudo abaixo de 0,72 m) ----
  pushBox(geoFabricDark, 1.30, 0.05, 2.10, 0, 0.46, -0.25);
  for (const mx of [-0.38, 0.38]) {
    pushBox(geoTrim, 0.44, 0.016, 0.58, mx, 0.49, 0.16);
  }
  for (const [px, pw] of [[0.29, 0.07], [0.41, 0.10], [0.53, 0.055]] as const) {
    geoDash.push(cylGeo(
      new THREE.Vector3(px, 0.68, 0.58), new THREE.Vector3(px, 0.55, 0.50), 0.011,
    ));
    pushBox(geoTrim, pw, 0.10, 0.018, px, 0.535, 0.495, -0.5);
  }

  // ---- Console central contido: topo a 0,79 m, sem apoio de
  // braço alto; câmbio, freio de mão e porta-copos baixos. ----
  pushBox(geoDash, 0.28, 0.30, 0.95, 0, 0.63, -0.02);
  pushBox(geoDashTop, 0.24, 0.03, 0.82, 0, 0.79, -0.06);
  geoFabricDark.push(place(
    new THREE.CylinderGeometry(0.032, 0.068, 0.10, 12), 0, 0.845, 0.22,
  ));
  geoChrome.push(cylGeo(
    new THREE.Vector3(0, 0.87, 0.22), new THREE.Vector3(0, 0.955, 0.185), 0.013,
  ));
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.034, 14, 10), dashTop);
  knob.position.set(0, 0.965, 0.18);
  knob.scale.set(0.9, 1.15, 0.9);
  group.add(knob);
  geoDash.push(cylGeo(
    new THREE.Vector3(0, 0.79, -0.10), new THREE.Vector3(0, 0.865, -0.26), 0.019,
  ));
  geoFabricDark.push(cylGeo(
    new THREE.Vector3(0, 0.85, -0.21), new THREE.Vector3(0, 0.87, -0.28), 0.024,
  ));
  for (const cz of [-0.36, -0.48]) {
    geoDashTop.push(place(
      new THREE.TorusGeometry(0.040, 0.006, 6, 18), 0, 0.805, cz, Math.PI / 2,
    ));
  }

  // ---- Painel baixo: corpo até 0,92 m, tampo a ~0,94 m e calha
  // do para-brisa a 0,97 m (20% da altura do quadro no retrato).
  // Saídas de ar, porta-luvas e comandos fundidos por material. ----
  pushBox(geoDash, 1.34, 0.26, 0.34, 0, 0.79, 0.62);
  pushBox(geoDashTop, 1.36, 0.045, 0.40, 0, 0.935, 0.66, 0.10);
  pushBox(geoDashTop, 1.34, 0.03, 0.18, 0, 0.97, 0.84, 0.30); // calha
  pushBox(geoTrim, 1.26, 0.007, 0.010, 0, 0.925, 0.475, 0.10); // costura
  for (const vx of [-0.56, -0.23, 0.23, 0.56]) {
    pushBox(geoFabricDark, 0.17, 0.06, 0.022, vx, 0.875, 0.445, -0.1);
    for (let i = 0; i < 3; i++) {
      pushBox(geoTrim, 0.15, 0.009, 0.010, vx, 0.858 + i * 0.017, 0.432, -0.45);
    }
  }
  pushBox(geoDashTop, 0.46, 0.18, 0.018, -0.40, 0.75, 0.445); // porta-luvas
  pushBox(geoChrome, 0.15, 0.02, 0.018, -0.40, 0.815, 0.438);
  const hazard = new THREE.Mesh(
    new THREE.BoxGeometry(0.042, 0.028, 0.016),
    new THREE.MeshStandardMaterial({
      color: 0xb02018, emissive: 0x7c130d, emissiveIntensity: 0.5, roughness: 0.4,
    }),
  );
  hazard.position.set(0, 0.875, 0.442);
  group.add(hazard);
  // Comandos do ar: três botões giratórios e fileira de teclas.
  for (const kx of [-0.11, 0, 0.11]) {
    geoDashTop.push(place(
      new THREE.CylinderGeometry(0.030, 0.030, 0.030, 16),
      kx, 0.72, 0.445, Math.PI / 2,
    ));
    geoChrome.push(place(
      new THREE.TorusGeometry(0.030, 0.004, 6, 18), kx, 0.72, 0.43,
    ));
    pushBox(geoTrim, 0.006, 0.018, 0.008, kx, 0.738, 0.428);
  }
  for (let i = 0; i < 5; i++) {
    pushBox(geoFabricDark, 0.042, 0.020, 0.012, -0.115 + i * 0.058, 0.655, 0.445);
  }

  // ---- Tela central compacta e baixa (topo a ~1,11 m, fora do
  // quadro no retrato, visível na paisagem), virada para o olho
  // e com pescoço até o painel. Plano 0,24x0,15 = proporção da
  // textura 512x320, sem esticar. ----
  pushBox(geoDash, 0.09, 0.12, 0.06, -0.02, 0.93, 0.55); // pescoço
  const screenGroup = new THREE.Group();
  screenGroup.position.set(-0.02, 1.02, 0.58);
  group.add(screenGroup);
  screenGroup.lookAt(0.30, 1.28, -0.12);
  const screenFrame = new THREE.Mesh(new THREE.BoxGeometry(0.265, 0.175, 0.024), fabricDark);
  screenFrame.position.z = -0.014;
  const screenTex = screenTexture();
  const screen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.24, 0.15),
    new THREE.MeshStandardMaterial({
      map: screenTex, emissive: 0xffffff, emissiveMap: screenTex,
      emissiveIntensity: 0.7, roughness: 0.25, toneMapped: false,
    }),
  );
  screen.position.z = 0.001;
  screenGroup.add(screenFrame, screen);

  // ---- Cluster (Refino 9): centro a 1,16 m, z=0,64, plano
  // 0,34x0,128. Projetado do olho do main (0,38; 1,31; -0,06,
  // cockpit GLB -0,038): centro a -15,0°, base a -20,2°, bordas
  // a ±13,7° horizontais — inteiro dentro do retrato (meio-campo
  // horizontal 18,1°) e acima do topo do volante novo (-20,4°),
  // sem a coluna de direção sobre o mostrador esquerdo.
  // Capela fina por cima, laterais e apoio até o tampo do
  // painel — nada flutuando, nada sobre os mostradores.
  pushBox(geoDash, 0.30, 0.22, 0.10, 0.38, 1.03, 0.62, -0.18); // apoio
  const clusterGroup = new THREE.Group();
  clusterGroup.position.set(0.38, 1.16, 0.64);
  group.add(clusterGroup);
  clusterGroup.lookAt(eye);
  const clusterHousing = new THREE.Mesh(
    new THREE.BoxGeometry(0.36, 0.15, 0.05), fabricDark,
  );
  clusterHousing.position.z = -0.028;
  const clusterTex = clusterTexture();
  const clusterFace = new THREE.Mesh(
    new THREE.PlaneGeometry(0.34, 0.128),
    new THREE.MeshStandardMaterial({
      map: clusterTex, emissive: 0xffffff, emissiveMap: clusterTex,
      emissiveIntensity: 0.85, roughness: 0.35, toneMapped: false,
    }),
  );
  clusterFace.position.z = 0.001;
  const clusterTrim: THREE.BufferGeometry[] = [];
  pushBox(clusterTrim, 0.38, 0.018, 0.17, 0, 0.088, 0.005); // capela fina
  for (const side of [-1, 1]) {
    pushBox(clusterTrim, 0.018, 0.15, 0.15, side * 0.185, 0, -0.01);
  }
  clusterGroup.add(clusterHousing, clusterFace);
  flush(clusterTrim, dashTop, clusterGroup);

  // ---- Volante inteiro no quadro (Refino 9): centro
  // (0,38; 1,03; 0,50), R=0,132. Antes (0,99; 0,32, R=0,15) as
  // laterais caíam a ±23,7° — fora do meio-campo horizontal do
  // retrato (18,1°) — e a base a -49,5°, abaixo do quadro nos
  // dois formatos: volante cortado dos três lados. Agora
  // laterais a ±14,9° (x 8,8-91,2% no retrato 360), topo a
  // -20,4° (logo abaixo da base do cluster, -20,2°) e base a
  // -36,4°, dentro do retrato (-43°) e da paisagem (-38°).
  // Costura/botões fundidos num mesh cada. ----
  const steeringWheel = new THREE.Group();
  steeringWheel.position.set(0.38, 1.03, 0.50);
  steeringWheel.rotation.x = -0.32;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.132, 0.016, 12, 36), dashMat);
  steeringWheel.add(rim);
  const stitchGeos: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    pushBox(
      stitchGeos, 0.013, 0.004, 0.004,
      Math.cos(a) * 0.120, Math.sin(a) * 0.120, -0.009, 0, 0, a + Math.PI / 2,
    );
  }
  flush(stitchGeos, mat(0xc9a876, 0.8), steeringWheel);
  const spokeGeos: THREE.BufferGeometry[] = [];
  pushBox(spokeGeos, 0.24, 0.030, 0.026, 0, -0.008, 0);
  pushBox(spokeGeos, 0.030, 0.12, 0.026, 0, -0.065, 0);
  flush(spokeGeos, dashTop, steeringWheel);
  const padGeos: THREE.BufferGeometry[] = [];
  const buttonGeos: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    pushBox(padGeos, 0.068, 0.046, 0.015, side * 0.082, -0.006, -0.019);
    for (let i = 0; i < 4; i++) {
      pushBox(
        buttonGeos, 0.022, 0.013, 0.009,
        side * 0.082 + (i % 2 === 0 ? -0.016 : 0.016),
        -0.006 + (i < 2 ? 0.011 : -0.011), -0.029,
      );
    }
  }
  flush(padGeos, fabricDark, steeringWheel);
  flush(buttonGeos, trimMat, steeringWheel);
  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(0.052, 0.052, 0.05, 18).rotateX(Math.PI / 2),
    dashTop,
  );
  const hubBadge = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022, 0.022, 0.010, 16).rotateX(Math.PI / 2), chrome,
  );
  hubBadge.position.z = -0.028;
  steeringWheel.add(hub, hubBadge);
  group.add(steeringWheel);
  // Coluna estreita e baixa até o painel (Refino 9: era capa
  // de 0,12 m subindo sobre o mostrador esquerdo do cluster) e
  // alavancas finas curtas, tudo abaixo de -28° do olho.
  pushBox(geoDash, 0.09, 0.07, 0.20, 0.38, 0.96, 0.56, -0.32);
  geoDash.push(cylGeo(
    new THREE.Vector3(0.38, 0.93, 0.62), new THREE.Vector3(0.38, 1.015, 0.515), 0.021,
  ));
  geoDash.push(cylGeo(
    new THREE.Vector3(0.44, 1.00, 0.52), new THREE.Vector3(0.54, 1.03, 0.49), 0.009,
  ));
  geoDash.push(cylGeo(
    new THREE.Vector3(0.32, 1.00, 0.52), new THREE.Vector3(0.22, 1.03, 0.49), 0.009,
  ));

  // ---- Braços/mãos do avatar (Refino 9): manga off-white,
  // antebraço direito tatuado, mãos a 10h/14h AGARRANDO o aro —
  // palma achatada atrás do aro, quatro dedos em cápsula
  // enrolando por cima até a frente e polegar na face interna.
  // Antes eram esferas de 0,044 m ("blocos marrons") sobre o
  // aro. Mãos + trecho do antebraço são FILHOS do volante
  // (grupo `hands`) e acompanham o giro; raiz da manga atrás
  // do olho (z=-0,30), nada cruzando a frente do olho. ----
  const skin = new THREE.MeshStandardMaterial({
    color: 0x8a5638, roughness: 0.55, envMapIntensity: 0.6,
  });
  const tattooSkin = new THREE.MeshStandardMaterial({
    map: tattooTexture("#8a5638"), roughness: 0.52, envMapIntensity: 0.6,
  });
  const sleeve = new THREE.MeshStandardMaterial({ color: 0xefe9dd, roughness: 0.94 });
  // Centros das mãos sobre o aro novo (R=0,132, 60° do topo).
  const handL = new THREE.Vector3(0.494, 1.096, 0.479);
  const handR = new THREE.Vector3(0.266, 1.096, 0.479);
  const elbowL = new THREE.Vector3(0.64, 0.82, 0.02);
  const elbowR = new THREE.Vector3(0.12, 0.82, 0.02);
  const jointL = elbowL.clone().lerp(handL, 0.55);
  const jointR = elbowR.clone().lerp(handR, 0.55);
  const sleeveGeos = [
    cylGeo(new THREE.Vector3(0.68, 0.80, -0.30), elbowL, 0.048, 12),
    cylGeo(new THREE.Vector3(0.08, 0.80, -0.30), elbowR, 0.048, 12),
    // Punho da manga no cotovelo (esfera achatada, sem bola solta).
    place(new THREE.SphereGeometry(0.052, 12, 10),
      elbowL.x, elbowL.y, elbowL.z, 0, 0, 0, 1, 0.82, 1),
    place(new THREE.SphereGeometry(0.052, 12, 10),
      elbowR.x, elbowR.y, elbowR.z, 0, 0, 0, 1, 0.82, 1),
  ];
  flush(sleeveGeos, sleeve);
  group.add(limb(elbowL, jointL, 0.035, skin));
  group.add(limb(elbowR, jointR, 0.035, tattooSkin));
  const jointGeos = [jointL, jointR].map((joint) => place(
    new THREE.SphereGeometry(0.036, 12, 10), joint.x, joint.y, joint.z,
  ));
  flush(jointGeos, skin);
  const hands = new THREE.Group();
  hands.name = "hands";
  steeringWheel.add(hands);
  // Converte os pontos do cockpit para o espaço local do volante.
  group.updateMatrixWorld(true);
  const toWheel = (p: THREE.Vector3): THREE.Vector3 =>
    steeringWheel.worldToLocal(p.clone());
  hands.add(limb(toWheel(jointL), toWheel(handL), 0.034, skin));
  hands.add(limb(toWheel(jointR), toWheel(handR), 0.034, tattooSkin));
  // Mão agarrando: geometrias fundidas num mesh só (palma +
  // 4 dedos + polegar de cada mão, no espaço local do volante).
  const capsuleBetween = (
    from: THREE.Vector3, to: THREE.Vector3, radius: number,
  ): THREE.BufferGeometry => {
    const dir = to.clone().sub(from);
    const len = Math.max(0.01, dir.length() - radius * 2);
    const geo = new THREE.CapsuleGeometry(radius, len, 4, 10);
    const quat = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0), dir.normalize(),
    );
    geo.applyMatrix4(new THREE.Matrix4().compose(
      from.clone().add(to).multiplyScalar(0.5), quat,
      new THREE.Vector3(1, 1, 1),
    ));
    return geo;
  };
  const handGeos: THREE.BufferGeometry[] = [];
  for (const side of [1, -1]) {
    // Centro no aro, radial para fora, tangente ao longo do aro.
    const center = new THREE.Vector3(side * 0.114, 0.066, 0);
    const radial = center.clone().setZ(0).normalize();
    const tangent = new THREE.Vector3(-radial.y, radial.x, 0);
    // Palma achatada atrás do aro (lado do painel, +z local),
    // eixo longo ao longo da tangente.
    const palm = new THREE.SphereGeometry(0.045, 14, 10);
    const palmPos = center.clone()
      .addScaledVector(radial, 0.010).add(new THREE.Vector3(0, 0, 0.020));
    palm.applyMatrix4(new THREE.Matrix4().compose(
      palmPos,
      new THREE.Quaternion().setFromEuler(
        new THREE.Euler(0, 0, Math.atan2(tangent.y, tangent.x) - Math.PI / 2),
      ),
      new THREE.Vector3(0.78, 1.08, 0.52),
    ));
    handGeos.push(palm);
    // Quatro dedos enrolando: nascem atrás/fora do aro e
    // terminam na face do motorista (-z local), pontas para
    // dentro. Comprimentos variados (médio mais longo).
    const fingerLens = [0.92, 1.08, 1.0, 0.8];
    for (let i = 0; i < 4; i++) {
      const off = (i - 1.5) * 0.0195 * side;
      const start = center.clone()
        .addScaledVector(tangent, off)
        .addScaledVector(radial, 0.020)
        .add(new THREE.Vector3(0, 0, 0.024));
      const end = center.clone()
        .addScaledVector(tangent, off * 0.92)
        .addScaledVector(radial, -0.012 * fingerLens[i])
        .add(new THREE.Vector3(0, 0, -0.028));
      handGeos.push(capsuleBetween(start, end, 0.0092));
    }
    // Polegar na face do motorista, apontando para o cubo.
    const thumbStart = center.clone()
      .addScaledVector(tangent, -side * 0.034)
      .addScaledVector(radial, -0.006)
      .add(new THREE.Vector3(0, 0, -0.014));
    const thumbEnd = center.clone()
      .addScaledVector(tangent, -side * 0.010)
      .addScaledVector(radial, -0.052)
      .add(new THREE.Vector3(0, 0, -0.024));
    handGeos.push(capsuleBetween(thumbStart, thumbEnd, 0.0102));
  }
  flush(handGeos, skin, hands);
  const watch = new THREE.Mesh(new THREE.TorusGeometry(0.038, 0.012, 8, 18),
    mat(0x141518, 0.5));
  watch.position.copy(toWheel(new THREE.Vector3(0.512, 1.069, 0.433)));
  watch.rotation.set(0.9, 0.3, 0);
  hands.add(watch);

  // ---- Moldura fina do para-brisa, só nas bordas: pilares A
  // finos dos cantos do painel até a travessa fina no topo do
  // quadro. Sem forro, sem colunas B/C, sem quebra-sol e sem
  // retrovisor: o centro e a metade superior ficam livres. ----
  const frameGeos: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    frameGeos.push(beamGeo(
      new THREE.Vector3(side * 0.68, 0.96, 0.80),
      new THREE.Vector3(side * 0.60, 1.60, 0.46),
      0.035, 0.030,
    ));
  }
  pushBox(frameGeos, 1.24, 0.035, 0.040, 0, 1.60, 0.46); // travessa fina
  flush(frameGeos, mat(0x3a3f46, 0.9));

  // ---- Bancos só com assento baixo (sem encosto/apoio de
  // cabeça): nada atrás do olho para vazar no quadro ao olhar
  // para o lado, e trilhos fundidos. ----
  for (const sx of [-0.38, 0.38]) {
    pushBox(geoFabric, 0.46, 0.12, 0.50, sx, 0.58, -0.30);
    for (const side of [-1, 1]) {
      pushBox(geoFabric, 0.08, 0.15, 0.44, sx + side * 0.20, 0.61, -0.30, 0, 0, -side * 0.18);
      pushBox(geoDash, 0.04, 0.03, 0.52, sx + side * 0.17, 0.505, -0.30);
    }
  }

  // ---- Portas baixas: painel até 0,96 m, trilho superior a
  // 0,99 m, maçaneta, comandos e alto-falante baixo. Sem
  // triângulo de retrovisor e sem apoio de braço saliente. ----
  for (const side of [-1, 1]) {
    pushBox(geoDashTop, 0.04, 0.48, 1.45, side * 0.67, 0.72, -0.05);
    pushBox(geoDashTop, 0.10, 0.03, 1.50, side * 0.64, 0.975, -0.05);
    pushBox(geoFabricDark, 0.03, 0.16, 0.80, side * 0.645, 0.58, -0.18);
    pushBox(geoChrome, 0.024, 0.028, 0.18, side * 0.638, 0.90, -0.42);
    pushBox(geoFabricDark, 0.026, 0.045, 0.15, side * 0.638, 0.845, 0.10);
    for (let i = 0; i < 2; i++) {
      pushBox(geoTrim, 0.014, 0.016, 0.045, side * 0.622, 0.852, 0.07 + i * 0.065);
    }
    geoFabricDark.push(place(
      new THREE.CylinderGeometry(0.095, 0.095, 0.022, 20),
      side * 0.642, 0.62, 0.36, 0, 0, Math.PI / 2,
    ));
    geoChrome.push(place(
      new THREE.TorusGeometry(0.095, 0.008, 6, 20),
      side * 0.632, 0.62, 0.36, 0, Math.PI / 2,
    ));
  }

  // Fecha os acumuladores: um mesh por material.
  flush(geoDash, dashMat);
  flush(geoDashTop, dashTop);
  flush(geoFabricDark, fabricDark);
  flush(geoFabric, fabric);
  flush(geoChrome, chrome);
  flush(geoTrim, trimMat);

  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) { obj.castShadow = false; obj.receiveShadow = true; }
  });
  return { group, steeringWheel, hands };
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
  // placa em branco (conceito do dono, sem número inventado)
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/**
 * Hatch compacto alto conforme a referência aprovada em
 * docs/concepts/carro-referencia.webp (formato tipo Fox, sem marca):
 * 3,82 m de comprimento, 1,66 m de largura, 1,50 m de altura, capô
 * curto inclinado, teto reto, traseira vertical com aerofólio, grade
 * preta horizontal, faróis grandes angulares, farol de neblina,
 * lanternas nas laterais da traseira, rodas de liga multirraios.
 * Frente = +z.
 */
export function createCar(): Car {
  const group = new THREE.Group();
  // Yaw (direção) primeiro, depois pitch/roll da ladeira: com a ordem
  // padrão XYZ o carro torcia ao inclinar virado. O grupo é o mesmo
  // quando o GLB substitui a carroceria, então a ordem persiste.
  group.rotation.order = "YXZ";
  // Blob de contato mais justo e firme (Refino 8): 2,15x4,35 m
  // com opacidade 0,68 ancora o carro sem a mancha larga que
  // 2,35x4,6 m espalhava além da carroceria (1,66x3,82 m).
  group.add(contactShadow(2.15, 4.35, 0.68));
  const paint = new THREE.MeshPhysicalMaterial({
    color: 0xc91820, roughness: 0.30, metalness: 0.28,
    clearcoat: 1, clearcoatRoughness: 0.14,
  });
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x1a2836, roughness: 0.07, metalness: 0.15,
    clearcoat: 1, clearcoatRoughness: 0.05,
    transparent: true, opacity: 0.55, depthWrite: false,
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

  // Medidas alinhadas ao GLB (models.ts): 3,82 m de comprimento
  // (z ±1,91 com o bevel), lateral da carroceria em x ±0,74 (largura
  // total 1,66 m contando os retrovisores em ±0,84), teto a 1,50 m,
  // eixos em z=1,10 / z=-1,35 com rodas R=0,333 em x ±0,655.
  // Carroceria baixa: para-choques, capô curto inclinado, cintura alta,
  // traseira quase vertical (hatch alto).
  profile([
    [1.82, 0.30], [1.87, 0.52], [1.84, 0.72], [1.64, 0.84],
    [1.08, 0.95], [0.80, 1.00], [-1.68, 1.04], [-1.84, 0.98],
    [-1.87, 0.62], [-1.84, 0.34], [-1.45, 0.24], [1.42, 0.24],
  ], 1.40, paint);
  // Cabine envidraçada alta: para-brisa inclinado, teto reto, vigia
  // traseiro inclinado até a tampa vertical.
  profile([
    [0.86, 0.98], [0.22, 1.44], [-1.02, 1.465], [-1.68, 1.06],
    [-1.72, 0.99], [0.82, 0.96],
  ], 1.24, glass, 0.035);
  // Núcleo escuro da cabine (Refino 9): sem ele, pelo vidro
  // via-se a cabine oca de um lado ao outro (e o vão traseiro
  // expunha o interior/estepe). Silhueta recuada ~6 cm do
  // vidro; some na câmera interior junto da casca externa
  // (main oculta tudo que não é cockpit/contact-shadow).
  const cabinCore = profile([
    [0.80, 0.98], [0.24, 1.40], [-1.00, 1.42], [-1.60, 1.02],
    [-1.64, 0.58], [0.80, 0.58],
  ], 1.08, mat(0x14171c, 0.95), 0.02);
  cabinCore.name = "cabin-core";
  // Teto pintado reto sobre a cabine.
  profile([
    [0.14, 1.375], [-1.16, 1.405], [-1.04, 1.47], [0.26, 1.44],
  ], 1.28, new THREE.MeshStandardMaterial({ color: 0xc91820, roughness: 0.42, metalness: 0.2 }), 0.03);
  // Aerofólio pequeno sobre a vigia traseira.
  const spoiler = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.04, 0.26), paint);
  spoiler.position.set(0, 1.47, -1.22);
  spoiler.rotation.x = 0.16;
  const brakeLight = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.035, 0.02),
    new THREE.MeshStandardMaterial({
      color: 0x8c1610, emissive: 0xc01e14, emissiveIntensity: 0.7, roughness: 0.3,
    }),
  );
  brakeLight.position.set(0, 1.47, -1.345);
  brakeLight.rotation.x = 0.16;
  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.010, 0.11, 8), trim);
  antenna.position.set(0, 1.53, -0.92);
  antenna.rotation.x = 0.35;
  group.add(spoiler, brakeLight, antenna);

  // Laterais: colunas, friso de porta, maçanetas na cor, retrovisores,
  // vincos das portas e caixas de roda.
  for (const side of [-1, 1]) {
    const pillarB = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.52, 0.075), trim);
    pillarB.position.set(side * 0.66, 1.25, -0.28);
    const windowTrim = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.035, 1.75), trim);
    windowTrim.position.set(side * 0.688, 1.015, -0.25);
    const crease = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.035, 1.75), paint);
    crease.position.set(side * 0.745, 0.64, -0.12);
    const rocker = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.09, 1.55), trim);
    rocker.position.set(side * 0.735, 0.27, -0.12);
    group.add(pillarB, windowTrim, crease, rocker);
    for (const z of [0.58, -0.28, -1.06]) {
      const seam = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.68, 0.016), trim);
      seam.position.set(side * 0.742, 0.68, z);
      group.add(seam);
    }
    for (const z of [-0.14, -0.92]) {
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.04, 0.19), paint);
      handle.position.set(side * 0.75, 0.886, z);
      group.add(handle);
    }
    const mirrorBase = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.09, 0.10), trim);
    mirrorBase.position.set(side * 0.72, 1.04, 0.58);
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 0.20), paint);
    mirror.position.set(side * 0.80, 1.07, 0.58);
    const mirrorGlass = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.115, 0.17), chrome);
    mirrorGlass.position.set(side * 0.80, 1.07, 0.472);
    group.add(mirrorBase, mirror, mirrorGlass);
    // Caixa de roda escura + arco do para-lama nos eixos do GLB.
    for (const z of [1.10, -1.35]) {
      const arch = new THREE.Mesh(new THREE.CircleGeometry(0.37, 24), trim);
      arch.position.set(side * 0.675, 0.342, z);
      arch.rotation.y = side * Math.PI / 2;
      const archLip = new THREE.Mesh(
        new THREE.TorusGeometry(0.37, 0.022, 8, 24, Math.PI), paint,
      );
      archLip.position.set(side * 0.722, 0.342, z);
      archLip.rotation.y = Math.PI / 2;
      group.add(arch, archLip);
    }
  }

  // Frente: grade preta horizontal entre faróis grandes angulares,
  // entrada de ar inferior larga e faróis de neblina nos cantos.
  const grille = new THREE.Mesh(new THREE.BoxGeometry(0.80, 0.10, 0.05), trim);
  grille.position.set(0, 0.745, 1.865);
  grille.rotation.x = -0.10;
  group.add(grille);
  for (let i = 0; i < 3; i++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.014, 0.012), mat(0x33383f, 0.5));
    slat.position.set(0, 0.715 + i * 0.032, 1.892);
    slat.rotation.x = -0.10;
    group.add(slat);
  }
  const intake = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.17, 0.05), trim);
  intake.position.set(0, 0.40, 1.855);
  intake.rotation.x = 0.06;
  group.add(intake);
  for (let i = 0; i < 3; i++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(1.14, 0.016, 0.012), mat(0x33383f, 0.5));
    slat.position.set(0, 0.355 + i * 0.045, 1.882);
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
    head.position.set(side * 0.50, 0.76, 1.78);
    head.rotation.y = -side * 0.30;
    head.rotation.x = -0.08;
    group.add(head);
    for (const [dx, r] of [[-0.10, 0.062], [0.11, 0.048]] as const) {
      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.03, 18), headLens);
      lamp.rotation.x = Math.PI / 2;
      lamp.rotation.y = -side * 0.30;
      lamp.position.set(side * 0.50 + dx, 0.765, 1.825 - Math.abs(dx) * 0.28);
      group.add(lamp);
    }
    const indicator = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.045, 0.02),
      new THREE.MeshStandardMaterial({
        color: 0xd98a2b, emissive: 0xb96a14, emissiveIntensity: 0.4, roughness: 0.3,
      }),
    );
    indicator.position.set(side * 0.60, 0.705, 1.80);
    indicator.rotation.y = -side * 0.30;
    group.add(indicator);
    // Neblina redondo em moldura preta no para-choque.
    const fogHousing = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.17, 0.05), trim);
    fogHousing.position.set(side * 0.55, 0.405, 1.845);
    fogHousing.rotation.y = -side * 0.18;
    const fog = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.035, 16), headLens);
    fog.rotation.x = Math.PI / 2;
    fog.position.set(side * 0.55, 0.405, 1.87);
    group.add(fogHousing, fog);
    // Lanterna traseira nas laterais, abraçando o canto.
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.20, 0.07), tailMat);
    tail.position.set(side * 0.52, 0.93, -1.815);
    tail.rotation.y = side * 0.22;
    const tailSide = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.17, 0.28), tailMat);
    tailSide.position.set(side * 0.735, 0.93, -1.76);
    const reflector = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.045, 0.03), tailMat);
    reflector.position.set(side * 0.50, 0.42, -1.87);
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
  plateF.position.set(0, 0.565, 1.90);
  const plateR = plateF.clone();
  plateR.position.set(0, 0.60, -1.90);
  plateR.rotation.y = Math.PI;
  const rearValance = new THREE.Mesh(new THREE.BoxGeometry(1.30, 0.14, 0.05), trim);
  rearValance.position.set(0, 0.335, -1.86);
  const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.14, 12), chrome);
  exhaust.rotation.x = Math.PI / 2;
  exhaust.position.set(0.52, 0.26, -1.84);
  group.add(plateF, plateR, rearValance, exhaust);

  // Rodas de liga prateadas multirraios (10 raios) com pneu, nas
  // medidas do GLB: R = 0,252 + 0,081 = 0,333 m, eixos z=1,10/-1,35,
  // bitola x ±0,655 (face externa do pneu em ±0,736, rente à lateral).
  const tireGeo = new THREE.TorusGeometry(0.252, 0.081, 14, 30);
  tireGeo.rotateY(Math.PI / 2);
  const rimLipGeo = new THREE.TorusGeometry(0.205, 0.020, 10, 28);
  rimLipGeo.rotateY(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.07, 16);
  hubGeo.rotateZ(Math.PI / 2);
  const spokeGeo = new THREE.BoxGeometry(0.042, 0.205, 0.034);
  spokeGeo.translate(0, 0.112, 0);
  const wheels: THREE.Mesh[] = [];
  const frontPivots: THREE.Group[] = [];
  for (const [x, z, front] of [[-0.655, 1.10, true], [0.655, 1.10, true], [-0.655, -1.35, false], [0.655, -1.35, false]] as const) {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.333, z);
    const wheel = new THREE.Mesh(tireGeo, mat(0x151618, 0.94));
    const outboard = Math.sign(x) * 0.062;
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
  return {
    group, wheels, frontPivots,
    cockpit: cockpit.group, steeringWheel: cockpit.steeringWheel,
    cockpitHands: cockpit.hands,
  };
}

/**
 * Refino 9 — botão Entrar nunca é clique morto.
 *
 * O interact() do main só age perto da porta/carro (prompt
 * "E ou botão: ..." visível), dentro do carro (Sair) ou perto
 * da porta por dentro; fora disso retornava em silêncio e o
 * dono tocava sem nenhuma resposta. Este instalador lê só o
 * estado que o HUD já publica no DOM (#prompt, #car-chip com
 * distância/seta, classes do body) e, quando o clique NÃO vai
 * ter efeito, explica o porquê e orienta: distância e direção
 * do carro, contornar parede, voltar à porta ou sair da vista
 * aérea. Quando a ação vai acontecer, não interfere.
 * Instalado na importação do módulo (guard contra duplicar);
 * o main pode chamar installInteractGuidance() explicitamente
 * sem duplicar o listener.
 */
let interactGuidanceInstalled = false;
export function installInteractGuidance(): void {
  if (interactGuidanceInstalled || typeof document === "undefined") return;
  const button = document.querySelector<HTMLButtonElement>("#btn-interact");
  if (!button) return;
  interactGuidanceInstalled = true;
  const guide = document.createElement("div");
  guide.id = "interact-guide";
  guide.setAttribute("role", "status");
  guide.setAttribute("aria-live", "polite");
  guide.hidden = true;
  document.body.appendChild(guide);
  let hideTimer = 0;
  const show = (message: string): void => {
    guide.textContent = message;
    guide.hidden = false;
    window.clearTimeout(hideTimer);
    hideTimer = window.setTimeout(() => { guide.hidden = true; }, 5200);
    // Pisca o chip do carro: é ele que tem a seta para seguir.
    const chip = document.querySelector<HTMLElement>("#car-chip");
    if (chip && chip.style.display !== "none") {
      chip.classList.add("guide-flash");
      window.setTimeout(() => chip.classList.remove("guide-flash"), 1700);
    }
  };
  const maybeGuide = (): void => {
    const body = document.body;
    // Dentro do carro o botão é Sair e sempre funciona.
    if (body.classList.contains("car-mode")) return;
    if (body.classList.contains("aerial-mode")) {
      show("Você está na vista aérea: toque em “Descer aqui” ou " +
        "“Voltar ao avatar” e depois chegue junto ao carro ou a " +
        "uma porta para entrar.");
      return;
    }
    const prompt = document.querySelector<HTMLElement>("#prompt");
    const promptText = prompt?.textContent ?? "";
    const promptVisible = !!prompt && prompt.style.display !== "none" &&
      promptText.trim() !== "";
    // Prompt de interação visível = o clique vai funcionar.
    if (promptVisible && promptText.startsWith("E ou botão")) return;
    if ((button.textContent ?? "").trim() === "Sair") {
      // Dentro de um prédio, longe da porta.
      show("Para sair, volte até a porta deste ponto: o botão " +
        "Sair só funciona junto a ela (até 4 m).");
      return;
    }
    const chip = document.querySelector<HTMLElement>("#car-chip");
    const chipText = chip?.textContent ?? "";
    const distMatch = chipText.match(/(\d+)\s*m/);
    if (chip && chip.style.display !== "none" && distMatch) {
      const arrow = document.querySelector<HTMLElement>("#car-chip-arrow");
      const rotMatch = (arrow?.style.transform ?? "")
        .match(/rotate\((-?[\d.]+)rad\)/);
      const rel = rotMatch ? Number(rotMatch[1]) : 0;
      const direction = Math.abs(rel) < 0.6 ? "à frente"
        : Math.abs(rel) > 2.5 ? "atrás de você"
        : rel > 0 ? "à sua direita" : "à sua esquerda";
      show(`Ainda não dá para entrar: seu carro está a ` +
        `${distMatch[1]} m, ${direction}. Siga a seta do aviso ` +
        `🚗 e aproxime até aparecer “entrar no carro” (até 4 m). ` +
        `Para um prédio, chegue junto à porta do ponto.`);
      return;
    }
    // Chip oculto a pé = carro a menos de 6 m, mas fora do
    // alcance de 4,5 m ou sem linha de vista (parede no meio).
    show("Você está perto do carro (menos de 6 m), mas fora do " +
      "alcance ou com uma parede no caminho. Contorne até " +
      "aparecer “entrar no carro” — ou chegue junto à porta de " +
      "um ponto para entrar nele.");
  };
  button.addEventListener("click", maybeGuide);
  document.addEventListener("keydown", (event) => {
    if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key.toLowerCase() !== "e") return;
    const target = event.target as HTMLElement | null;
    if (target && (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" || target.tagName === "SELECT")) return;
    maybeGuide();
  });
}
installInteractGuidance();

/**
 * Interior simples gerado sob demanda dentro do footprint real.
 *
 * A planta nunca é expandida: em prédio pequeno (< 70 m²) o layout é
 * escalado compacto para caber na planta real (posições e tamanhos dos
 * móveis encolhem com os eixos u/v da planta). Cada móvel só entra se
 * os 4 cantos estiverem dentro do polígono com margem real da borda.
 *
 * Colisão dos móveis para o main: `group.userData.obstacles` (e o alias
 * `furnitureAABBs`) é um THREE.Box3[] em coordenadas do mundo, e
 * `group.userData.obstacleRects` traz os retângulos orientados
 * (InteriorObstacleRect) para colisão precisa círculo×OBB no plano XZ.
 * Só móveis de chão entram (nada de mercadoria sobre o balcão).
 */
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
  // Teto com a MESMA rotação do piso: rotateX(+PI/2) espelhava a planta
  // em Z. Com -PI/2 a normal aponta para cima, então o material é
  // BackSide para ser visto de dentro (e invisível de cima/fora).
  const ceilGeo = new THREE.ShapeGeometry(shape);
  ceilGeo.rotateX(-Math.PI / 2);
  const ceil = new THREE.Mesh(
    ceilGeo,
    new THREE.MeshStandardMaterial({
      color: 0xf7f1e3, roughness: 1, side: THREE.BackSide,
    }),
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
    // Parede paralela à fachada: recuo ao longo da normal externa da
    // aresta e orientação pela normal interna — sem lookAt(centroide),
    // que entortava a parede em planta irregular/côncava.
    const [ox, oz] = edgeOutward(e.polygon, i);
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(len, wallH), wallMat);
    wall.position.set(mx - ox * 0.28, floorY + wallH / 2, mz - oz * 0.28);
    wall.rotation.y = Math.atan2(-ox, -oz);
    wall.receiveShadow = true;
    group.add(wall);
  }

  // Eixos locais: u entra pela porta, v é lateral.
  const ux = -e.outward[0], uz = -e.outward[1];
  const vx = -uz, vz = ux;
  // Extensão real da planta nesses eixos (relativa ao centroide).
  let uMin = Infinity, uMax = -Infinity, vMin = Infinity, vMax = -Infinity;
  for (const [x, z] of e.polygon) {
    const du = (x - cx) * ux + (z - cz) * uz;
    const dv = (x - cx) * vx + (z - cz) * vz;
    uMin = Math.min(uMin, du); uMax = Math.max(uMax, du);
    vMin = Math.min(vMin, dv); vMax = Math.max(vMax, dv);
  }
  // Âncora do layout: ponto interior mais folgado da planta (não o
  // centroide nem o centro da bbox, que caem fora em planta côncava —
  // ex.: complexo de igreja). Amostragem em grade nos eixos u/v.
  let centerU = (uMin + uMax) / 2, centerV = (vMin + vMax) / 2;
  {
    let bestScore = -Infinity;
    const stepU = Math.max(0.4, (uMax - uMin) / 40);
    const stepV = Math.max(0.4, (vMax - vMin) / 40);
    for (let mu = uMin + stepU / 2; mu < uMax; mu += stepU) {
      for (let mv = vMin + stepV / 2; mv < vMax; mv += stepV) {
        const x = cx + ux * mu + vx * mv;
        const z = cz + uz * mu + vz * mv;
        if (!pointInPolygon(x, z, e.polygon)) continue;
        const score = distToPolygon(x, z, e.polygon) -
          0.02 * Math.hypot(mu - centerU, mv - centerV);
        if (score > bestScore) { bestScore = score; centerU = mu; centerV = mv; }
      }
    }
  }
  // Layout desenhado para ±5,9 m em u e ±3,9 m em v; em planta menor,
  // posições escalam para caber (com 0,35 m de respiro de cada lado) e
  // os móveis encolhem junto (mínimo 50% para continuar reconhecível).
  // A escala usa o vão útil ao redor da âncora, não a bbox inteira.
  const spanU = 2 * Math.min(centerU - uMin, uMax - centerU);
  const spanV = 2 * Math.min(centerV - vMin, vMax - centerV);
  const sU = THREE.MathUtils.clamp((spanU - 0.7) / 11.8, 0.28, 1);
  const sV = THREE.MathUtils.clamp((spanV - 0.7) / 7.8, 0.28, 1);
  const sizeU = THREE.MathUtils.clamp(sU, 0.5, 1);
  const sizeV = THREE.MathUtils.clamp(sV, 0.5, 1);
  const mapU = (du: number): number => centerU + du * sU;
  const mapV = (dv: number): number => centerV + dv * sV;
  const at = (du: number, dv: number): [number, number] => {
    const mu = mapU(du), mv = mapV(dv);
    return [cx + ux * mu + vx * mv, cz + uz * mu + vz * mv];
  };
  const worldAt = (mu: number, mv: number): [number, number] =>
    [cx + ux * mu + vx * mv, cz + uz * mu + vz * mv];
  /**
   * Os 4 cantos (meias-extensões reais em metros, nos eixos u/v) dentro
   * da planta e a pelo menos `margin` da borda real do polígono.
   */
  const inside = (
    du: number, dv: number, halfU = 0, halfV = 0, margin = 0.30,
  ): boolean => {
    const mu = mapU(du), mv = mapV(dv);
    for (const su of [-1, 1]) {
      for (const sv of [-1, 1]) {
        const [x, z] = worldAt(mu + su * halfU, mv + sv * halfV);
        if (!pointInPolygon(x, z, e.polygon)) return false;
        if (distToPolygon(x, z, e.polygon) < margin) return false;
      }
    }
    return true;
  };
  const yaw = Math.atan2(ux, uz);

  // Obstáculos de colisão (AABB do mundo + retângulo orientado).
  const obstacles: THREE.Box3[] = [];
  const obstacleRects: InteriorObstacleRect[] = [];
  const placedRects: { mu: number; mv: number; halfU: number; halfV: number }[] = [];
  const addObstacle = (
    du: number, dv: number, halfU: number, halfV: number,
    minY: number, maxY: number,
  ): void => {
    const mu = mapU(du), mv = mapV(dv);
    const [centerX, centerZ] = worldAt(mu, mv);
    const box3 = new THREE.Box3(
      new THREE.Vector3(Infinity, minY, Infinity),
      new THREE.Vector3(-Infinity, maxY, -Infinity),
    );
    for (const su of [-1, 1]) {
      for (const sv of [-1, 1]) {
        const [x, z] = worldAt(mu + su * halfU, mv + sv * halfV);
        box3.min.x = Math.min(box3.min.x, x);
        box3.max.x = Math.max(box3.max.x, x);
        box3.min.z = Math.min(box3.min.z, z);
        box3.max.z = Math.max(box3.max.z, z);
      }
    }
    obstacles.push(box3);
    obstacleRects.push({
      centerX, centerZ, halfU, halfV, ux, uz, vx, vz, minY, maxY,
    });
    placedRects.push({ mu, mv, halfU, halfV });
  };

  const box = (
    du: number, dv: number, w: number, h: number, d: number,
    color: number, yBase = floorY, margin = 0.30,
  ): boolean => {
    const w2 = w * sizeV, d2 = d * sizeU;
    if (!inside(du, dv, d2 / 2, w2 / 2, margin)) return false;
    const [x, z] = at(du, dv);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w2, h, d2), mat(color, 0.85));
    mesh.position.set(x, yBase + h / 2, z);
    mesh.rotation.y = yaw;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    // Só móvel de chão e com corpo vira obstáculo (mercadoria sobre o
    // balcão, tampo e encosto fino de cadeira ficam de fora).
    if (yBase <= floorY + 0.01 && h >= 0.45 && w >= 0.2 && d >= 0.2) {
      addObstacle(du, dv, d2 / 2, w2 / 2, floorY, yBase + h);
    }
    return true;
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
      // Gôndolas longas ao longo de u (corredor no meio), não atravessadas.
      box(du, -2.6, 1.1, 1.0, 2.4, 0x3e7cb1);
      box(du, 2.6, 1.1, 1.0, 2.4, 0xe8a13a);
      box(du, -2.6, 0.9, 0.35, 2.2, 0x4e9a51, floorY + 1.0); // mercadoria
      box(du, 2.6, 0.9, 0.35, 2.2, 0xd64541, floorY + 1.0);
    }
    box(-5, 0, 3.4, 1.05, 0.9, 0x8a5a33); // caixa (perto da porta)
  } else if (e.kind === "restaurante") {
    // Balcão e prateleira afastados para caber o atendente entre eles
    // com folga dos dois lados (≈0,45 m de cada um no layout cheio).
    box(3.9, 0, 4.2, 1.1, 0.9, 0x6b4226); // balcão
    box(5.5, 0, 4.2, 1.9, 0.45, 0x8a5a33); // prateleira de fundo
    for (const [du, dv] of [[-3, -2.2], [-3, 2.2], [-0.4, -2.2], [-0.4, 2.2], [2, -2.4], [2, 2.4]] as const) {
      const r = 0.55 * Math.min(sizeU, sizeV);
      if (!inside(du, dv, r, r)) continue;
      const [x, z] = at(du, dv);
      const top = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.07, 18), mat(0xf7f1e3, 0.6));
      top.position.set(x, floorY + 0.76, z);
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.74, 8), mat(0x444444, 0.6));
      leg.position.set(x, floorY + 0.37, z);
      top.castShadow = true;
      group.add(top, leg);
      addObstacle(du, dv, r, r, floorY, floorY + 0.8);
      box(du - 0.85, dv, 0.42, 0.5, 0.42, 0x3e7cb1);
      box(du + 0.85, dv, 0.42, 0.5, 0.42, 0xe4572e);
    }
  } else if (e.kind === "loja") {
    box(3.6, 0, 3.2, 1.05, 0.9, 0x24507e); // balcão/caixa
    for (const dv of [-3.2, 3.2]) {
      for (const du of [-3.4, -0.6, 2.2]) {
        // Estante longa ao longo da parede lateral (u), fina em v.
        box(du, dv, 0.5, 1.9, 2.2, 0x8a5a33); // estante
        box(du, dv * 0.94, 0.42, 0.4, 2.0, 0xf2c230, floorY + 1.15);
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
      box(du - 0.28, dv, 0.52, 0.95, 0.08, 0x2b7f7d); // encosto
    }
  } else {
    box(3.8, 0, 3.6, 1.05, 0.9, 0x5b6a80); // balcão de atendimento
    for (const [du, dv] of [[-2.6, -2], [-2.6, 2], [0.2, -2.4], [0.2, 2.4]] as const) {
      box(du, dv, 0.55, 0.55, 0.55, 0x39a7a5); // cadeiras
    }
    box(5.2, -2.4, 1.8, 2.0, 0.45, 0x8a5a33);
    box(5.2, 2.4, 1.8, 2.0, 0.45, 0x8a5a33);
  }
  if (obstacles.length === 0) {
    // Planta tão estreita/irregular que nada do layout coube: pelo
    // menos um balcão compacto no centro útil, com margem reduzida.
    for (const [w, d] of [[2.4, 0.7], [1.8, 0.6], [1.2, 0.5], [0.8, 0.45]] as const) {
      if (box(0, 0, w, 1.0, d, 0x5b6a80, floorY, 0.12)) break;
    }
  }
  group.userData.obstacles = obstacles;
  group.userData.furnitureAABBs = obstacles;
  group.userData.obstacleRects = obstacleRects;
  group.userData.floorY = floorY;
  group.userData.wallHeight = wallH;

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
  // Ordem importa: mercado fica perto do caixa (du=-5, junto à porta),
  // restaurante entre balcão e prateleira com folga; os últimos pontos
  // são o corredor central, para planta pequena não ficar sem atendente.
  const attendantSpots: [number, number][] = [
    ...(e.kind === "mercado"
      ? [[-3.85, 0], [-3.85, 1.4], [-3.85, -1.4], [-3.2, 0]] as [number, number][]
      : e.kind === "igreja"
        ? [[3.4, 2.6], [3.4, -2.6], [1.8, 2.8]] as [number, number][]
        : e.kind === "restaurante"
          ? [[4.82, 0], [4.82, 1.2], [4.82, -1.2], [4.82, 2.6]] as [number, number][]
          : [[4.85, 0], [4.7, 1.1], [4.7, -1.1], [4.2, 0]] as [number, number][]),
    [0, 0], [-2, 0], [2, 0],
  ];
  const clearOfFurniture = (du: number, dv: number): boolean => {
    const mu = mapU(du), mv = mapV(dv);
    return placedRects.every((r) => {
      const duOut = Math.max(0, Math.abs(mu - r.mu) - r.halfU);
      const dvOut = Math.max(0, Math.abs(mv - r.mv) - r.halfV);
      return Math.hypot(duOut, dvOut) >= 0.34;
    });
  };
  const placeAttendant = (du: number, dv: number): boolean => {
    if (!inside(du, dv, 0.2, 0.2, 0.15)) return false;
    if (!clearOfFurniture(du, dv)) return false;
    const attendant = createAvatar(attendantStyles[e.kind]);
    const [ax2, az2] = at(du, dv);
    attendant.group.position.set(ax2, floorY, az2);
    // Olha para a porta (quem entra), de frente para o balcão.
    attendant.group.rotation.y = Math.atan2(-ux, -uz);
    group.add(attendant.group);
    group.userData.attendant = attendant;
    return true;
  };
  let attendantPlaced = attendantSpots.some(([du, dv]) => placeAttendant(du, dv));
  if (!attendantPlaced) {
    // Busca em grade perto do ponto preferido (planta pequena/irregular
    // onde os pontos fixos caem em cima de móvel ou fora da planta).
    const [prefU, prefV] = attendantSpots[0];
    const candidates: [number, number][] = [];
    for (let du = -5; du <= 5; du += 0.8) {
      for (let dv = -3.2; dv <= 3.2; dv += 0.8) candidates.push([du, dv]);
    }
    candidates.sort((a, b) =>
      Math.hypot(a[0] - prefU, a[1] - prefV) - Math.hypot(b[0] - prefU, b[1] - prefV));
    attendantPlaced = candidates.some(([du, dv]) => placeAttendant(du, dv));
  }
  void attendantPlaced;

  // Placa clampada dentro da planta: encolhe com a largura e recua
  // do fundo até os cantos caberem com margem; nunca fora da parede.
  const sign = createSign(e.place.name);
  const baseSignScale = THREE.MathUtils.clamp(sV, 0.5, 1);
  let signPlaced = false;
  for (const scale of [baseSignScale, baseSignScale * 0.8, 0.4]) {
    for (let du = 4.8; du >= -4.8 && !signPlaced; du -= 0.4) {
      if (!inside(du, 0, 0.03, 1.7 * scale, 0.30)) continue;
      const [sx, sz] = at(du, 0);
      sign.position.set(sx, 0, sz);
      sign.scale.setScalar(scale);
      signPlaced = true;
    }
    if (signPlaced) break;
  }
  if (!signPlaced) {
    // Último recurso: grade em du/dv com placa menor e margem fina,
    // para a placa nunca ficar fora da planta (côncava/estreita).
    outer: for (const scale of [0.4, 0.3]) {
      for (let du = 4.8; du >= -4.8; du -= 0.8) {
        for (const dv of [0, 0.8, -0.8, 1.6, -1.6, 2.4, -2.4]) {
          if (!inside(du, dv, 0.03, 1.7 * scale, 0.05)) continue;
          const [sx, sz] = at(du, dv);
          sign.position.set(sx, 0, sz);
          sign.scale.setScalar(scale);
          signPlaced = true;
          break outer;
        }
      }
    }
  }
  if (!signPlaced) {
    const [sx, sz] = at(0, 0);
    sign.position.set(sx, 0, sz);
    sign.scale.setScalar(0.3);
  }
  sign.position.y = floorY + Math.max(
    1.6,
    Math.min(wallH - 0.55, 3.1, wallH - 0.45 * sign.scale.x - 0.05),
  );
  sign.rotation.y = Math.atan2(-ux, -uz);
  group.add(sign);

  const [ccx, ccz] = at(0, 0);
  const lightX = pointInPolygon(ccx, ccz, e.polygon) ? ccx : cx;
  const lightZ = pointInPolygon(ccx, ccz, e.polygon) ? ccz : cz;
  const light = new THREE.PointLight(0xffe6b8, 55, 34, 1.7);
  light.position.set(lightX, floorY + wallH - 0.5, lightZ);
  group.add(light);
  const ambient = new THREE.PointLight(0xffffff, 14, 22, 1.8);
  const [ax, az] = at(-3, 0);
  ambient.position.set(
    pointInPolygon(ax, az, e.polygon) ? ax : lightX,
    floorY + wallH - 0.6,
    pointInPolygon(ax, az, e.polygon) ? az : lightZ,
  );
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

export interface PinsOptions {
  /**
   * Enterables já associados: o pino do POI vai para sobre a porta
   * dele, com a ponta acima do teto (base + altura do prédio).
   * É o que o main deve passar: buildPins(world.pois, { enterables }).
   */
  enterables?: Enterable[];
  /**
   * Alternativa: Y absoluto do teto de cada ponto (undefined = sem
   * prédio conhecido). A ponta do pino fica acima desse Y.
   */
  heightFor?: (place: PlaceLike, index: number) => number | undefined;
}

/**
 * Pinos de todos os pontos comerciais/públicos, instanciados (1 draw
 * call para os 239). Sem poluir: só aparecem num raio do jogador,
 * encolhem de perto e somem dentro de interior (controle no main).
 *
 * Altura: com `options.enterables` (recomendado) ou `heightFor`, a
 * ponta do pino fica acima do teto do prédio — antes era place.y+5,4,
 * dentro do telhado de igreja/prédio alto. Sem opções, usa os campos
 * opcionais place.pinX/pinY/pinZ/roofY se existirem, senão o padrão
 * antigo. A chamada atual buildPins(world.pois) continua válida.
 */
export function buildPins(places: PlaceLike[], options: PinsOptions = {}): Pins {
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

  // Âncora de cada pino: XZ (porta, se houver enterable) e Y da ponta
  // (acima do teto). Casamento enterable×place por identidade, id ou
  // nome+posição.
  const byPlace = new Map<PlaceLike, Enterable>();
  const byKey = new Map<string, Enterable>();
  for (const e of options.enterables ?? []) {
    byPlace.set(e.place, e);
    const key = e.place.id ?? `${e.place.name}@${e.place.x.toFixed(1)},${e.place.z.toFixed(1)}`;
    if (!byKey.has(key)) byKey.set(key, e);
  }
  const anchors = places.map((place, i): { x: number; y: number; z: number } => {
    const key = place.id ?? `${place.name}@${place.x.toFixed(1)},${place.z.toFixed(1)}`;
    const enterable = byPlace.get(place) ?? byKey.get(key);
    if (enterable) {
      return {
        x: enterable.door.x,
        // Ponta 0,9 m acima do teto do prédio da porta.
        y: enterable.base + enterable.height + 0.9,
        z: enterable.door.z,
      };
    }
    const roofY = options.heightFor?.(place, i) ?? place.roofY;
    return {
      x: place.pinX ?? place.x,
      y: place.pinY ?? (roofY !== undefined ? roofY + 0.9 : place.y + 5.4),
      z: place.pinZ ?? place.z,
    };
  });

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
    anchors.forEach((anchor, i) => {
      const d = Math.hypot(anchor.x - focus.x, anchor.z - focus.z);
      if (d > radius) {
        mesh.setMatrixAt(i, hidden);
        return;
      }
      visible++;
      const s = THREE.MathUtils.clamp(camDist / 55, 0.38, 9) *
        THREE.MathUtils.clamp(d / 300, 0.7, 1.6);
      // A ponta da geometria fica ~0,11·s abaixo da origem: compensa
      // para a ponta (com o balanço) nunca mergulhar no teto.
      pos.set(
        anchor.x,
        anchor.y + 0.11 * s + 0.18 +
          Math.sin(performance.now() / 700 + i) * 0.18,
        anchor.z,
      );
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
