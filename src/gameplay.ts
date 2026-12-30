import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Building, Road, Vec2 } from "./buildings";
import {
  PhysicsWorld, doorPhysics, AVATAR_HEIGHT, AVATAR_STEP_MAX,
  type Contact, type DoorPhysics, type StaticCollider,
} from "./physics";
import {
  assessPublicInterior, buildPublicInterior, publicInteriorType,
  type PublicInteriorAssessment, type PublicInteriorType,
} from "./public-interior";

export type { PublicInteriorAssessment, PublicInteriorType };
import {
  assessCommerceInterior, initialPresence,
  type CommerceAssessment, type PresenceKind,
} from "./urban-core";
import {
  assessHistoricInterior, classifyHistoricPlace,
  type HistoricInteriorAssessment, type HistoricNodeKind,
} from "./historic-core";
export type { HistoricInteriorAssessment, HistoricNodeKind };
import { buildCommerceInterior } from "./commerce-interior";
import {
  attendantStyle51, COCKPIT51, interiorFrameScore51,
} from "./refino51";
export type { CommerceAssessment };

export type { Contact, DoorPhysics, StaticCollider };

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
  /**
   * Refino 14: gancho físico da soleira p/ o Refino 15. Só
   * existe porque este Enterable já associa POI real a planta
   * real — fachada sem marco/interior não ganha porta inventada.
   */
  physics: DoorPhysics;
  /**
   * Refino 15: avaliação do interior público detalhado (null se a
   * categoria não é escola/saúde/repartição/cultura). Só
   * `eligible` ganha o interior por tipologia; o resto mantém o
   * interior genérico, sem inventar planta interna.
   */
  publicInterior: PublicInteriorAssessment | null;
  /**
   * Refino 16: interior comercial genérico detalhado + presença
   * desativada (null se categoria não é loja/mercado/restaurante/
   * serviço). Só eligible ganha tipologia; presença só ativa com
   * aceite externo — sem catálogo/preço/pedido inventados.
   */
  commerceInterior: CommerceAssessment | null;
  /**
   * Refino 19: nó do Centro Histórico associado pelo nome real
   * do POI/landmark (null fora do slice). Interior histórico
   * genérico só quando a avaliação é elegível; presença nasce
   * desativada, sem vínculo/catálogo/preço inventados.
   */
  historic: HistoricInteriorAssessment | null;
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
  "supermarket", "marketplace", "clothes", "furniture", "hardware", "department_store",
  "gift", "books", "hairdresser", "lottery", "post_office", "bank",
  "kiosk", "watches", "pet", "handicraft", "fishing", "dry_cleaning",
  "bicycle_rental", "yes", "craft", "lawyer", "fuel",
  "place_of_worship", "museum", "arts_centre", "gallery", "theatre",
  "cinema", "dance", "attraction", "castle", "coworking_space",
  "hotel", "hostel", "guest_house",
  "townhall", "police", "fire_station", "clinic", "hospital", "pharmacy",
  "school", "college", "university", "kindergarten", "doctors",
  "library", "courthouse", "government", "diplomatic",
  "district", "community_centre", "social_facility",
  "bus_station", "building",
]);

export function interiorKind(place: PlaceLike): InteriorKind {
  const name = place.name.toLowerCase();
  const cat = place.category ?? "";
  if (cat === "place_of_worship" || /igreja|catedral|convento|mosteiro|capela|santuário|alto da sé/.test(name)) return "igreja";
  if (/mercado|supermercado/.test(name) || cat === "supermarket") return "mercado";
  if (["restaurant", "cafe", "pub", "bar", "fast_food", "bakery", "ice_cream"].includes(cat)) return "restaurante";
  if (["clothes", "furniture", "hardware", "department_store", "gift", "books", "hairdresser", "kiosk", "watches", "pet", "handicraft", "fishing", "dry_cleaning", "yes"].includes(cat)) return "loja";
  if (publicInteriorType(place) !== null) return "publico";
  if (place.group === "publico" || place.group === "saude" ||
      ["lottery"].includes(cat)) return "publico";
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

/** Faixa vertical do agente p/ colisão com altura (Refino 14). */
export interface AgentBody {
  feetY: number;
  height: number;
  stepMax: number;
}

export const AVATAR_BODY = (feetY: number): AgentBody => ({
  feetY, height: AVATAR_HEIGHT, stepMax: AVATAR_STEP_MAX,
});

/** Colisão 2D círculo × footprints reais, com grade espacial. */
export class CollisionWorld {
  private grid = new Map<string, number[]>();
  private cell = 26;
  // Refino 13: caixa envolvente por prédio (minX, minZ, maxX, maxZ),
  // preenchida na indexação. resolve/pointClearance/buildingAt
  // testavam todos os vértices de todos os candidatos da célula a
  // cada frame (o carro faz 2 círculos × até 3 passadas); com a
  // caixa, candidato longe da parede sai em 4 comparações, sem
  // mudar nenhum resultado (a caixa contém o footprint inteiro).
  private boxes: number[] = [];
  private corridors: Corridor[] = [];
  private corridorGrid = new Map<string, number[]>();
  /**
   * Refino 14: colisores estáticos sólidos das peças desenhadas
   * (árvore/poste/placa/abrigo/mobiliário/muro/grade), registrados
   * pelos builders conforme os lotes nascem. Prédio continua aqui;
   * o resto do mundo sólido mora no PhysicsWorld (grade 8 m).
   */
  readonly physics = new PhysicsWorld();

  addStaticColliders(list: StaticCollider[] | undefined | null): number {
    return this.physics.addColliders(list);
  }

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
      this.boxes[index * 4] = minX;
      this.boxes[index * 4 + 1] = minZ;
      this.boxes[index * 4 + 2] = maxX;
      this.boxes[index * 4 + 3] = maxZ;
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

  /** Distância do ponto à caixa do prédio (0 se dentro dela). */
  private boxDist(index: number, x: number, z: number): number {
    const o = index * 4;
    const dx = Math.max(this.boxes[o] - x, 0, x - this.boxes[o + 2]);
    const dz = Math.max(this.boxes[o + 1] - z, 0, z - this.boxes[o + 3]);
    return Math.hypot(dx, dz);
  }

  buildingAt(x: number, z: number): Building | null {
    for (const index of this.candidates(x, z)) {
      if (this.boxDist(index, x, z) > 0) continue;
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
   * parede). Retorna true só em impacto de verdade (penetração
   * acima da pele de contato): raspar a parede de lado empurra de
   * volta sem reportar batida — antes todo frame de raspão
   * retornava true e o main cortava a velocidade do carro a 30%
   * por frame, colando o carro na parede em vez de deslizar.
   */
  resolve(
    pos: THREE.Vector3, radius: number, ignoreId?: number,
    body?: AgentBody,
  ): boolean {
    return this.resolveDetailed(pos, radius, ignoreId, body).hit;
  }

  /**
   * Como resolve(), mas devolve a normal e a profundidade do
   * impacto mais fundo, para a resposta de velocidade deslizar
   * (remover só a componente normal) em vez de zerar tudo.
   * `hit` = penetração > 5 cm num passo (batida); contato raso
   * (raspão/manobra encostada) corrige a posição com hit=false.
   */
  resolveDetailed(
    pos: THREE.Vector3, radius: number, ignoreId?: number,
    body?: AgentBody,
  ): Contact {
    let depth = 0;
    let nx = 0, nz = 0;
    let kind: Contact["kind"] = null;
    let topY = NaN;
    let steppable = false;
    const agent = body ?? AVATAR_BODY(pos.y);
    // Refino 14: prédio e peça sólida alternam na mesma solução
    // iterativa — canto parede×poste/banco resolve sem prender
    // nem empurrar de volta para dentro do outro obstáculo.
    for (let pass = 0; pass < 4; pass++) {
      let moved = false;
      for (const index of this.candidates(pos.x, pos.z)) {
        const building = this.buildings[index];
        if (building.id === ignoreId) continue;
        // Caixa longe: nem dentro nem encostando (resultado igual,
        // sem varrer os vértices do footprint).
        if (this.boxDist(index, pos.x, pos.z) > radius + 0.02) continue;
        // Passagem publica liberada (Refino 2): derivado sobre via e
        // footprint sobre beco nao empurram quem esta no corredor.
        if (this.inPublicCorridor(pos.x, pos.z, building)) continue;
        const poly = building.polygon;
        let closest = { x: 0, z: 0, d2: Infinity };
        let edge = 0;
        for (let i = 0; i < poly.length; i++) {
          const a = poly[i], b = poly[(i + 1) % poly.length];
          const c = closestOnSegment(pos.x, pos.z, a[0], a[1], b[0], b[1]);
          if (c.d2 < closest.d2) { closest = c; edge = i; }
        }
        const inside = pointInPolygon(pos.x, pos.z, poly);
        const dist = Math.sqrt(closest.d2);
        if (!inside && dist >= radius) continue;
        // Normal para fora da parede. Centro exatamente sobre a
        // aresta (dist ~0) usava direção zero e ficava preso nela;
        // agora sai pela normal externa da aresta mais próxima.
        let dx: number, dz: number;
        if (dist < 1e-4) {
          [dx, dz] = edgeOutward(poly, edge);
        } else if (inside) {
          dx = (closest.x - pos.x) / dist;
          dz = (closest.z - pos.z) / dist;
        } else {
          dx = (pos.x - closest.x) / dist;
          dz = (pos.z - closest.z) / dist;
        }
        const pen = inside ? dist + radius : radius - dist;
        pos.x = closest.x + dx * (radius + 0.02);
        pos.z = closest.z + dz * (radius + 0.02);
        if (pen > depth) {
          depth = pen; nx = dx; nz = dz; kind = "predio";
          topY = building.base + building.height;
        }
        moved = true;
      }
      const statik = this.physics.resolveCircle(
        pos, radius, agent.feetY, agent.height, agent.stepMax);
      if (statik.steppable) steppable = true;
      if (statik.depth > 0) {
        moved = true;
        if (statik.depth > depth) {
          depth = statik.depth; nx = statik.nx; nz = statik.nz;
          kind = statik.kind; topY = statik.topY;
        }
      }
      if (!moved) break;
    }
    return {
      hit: depth > 0.05, nx, nz, depth, kind, topY, steppable,
    };
  }

  /**
   * resolve() varrido ao longo do passo (prev -> pos) em
   * subpassos de no máximo 0,35 m: a 21,5 m/s com dt de 50 ms o
   * carro anda 1,08 m por frame e um prédio fino (< ~2 m) era
   * atravessado sem contato (túnel) ou o empurrão saía pelo lado
   * errado. Devolve o impacto mais fundo do caminho; a posição
   * final fica fora da parede, do lado de onde veio.
   */
  resolveSwept(
    pos: THREE.Vector3, prevX: number, prevZ: number,
    radius: number, ignoreId?: number, body?: AgentBody,
  ): Contact {
    const totalX = pos.x - prevX, totalZ = pos.z - prevZ;
    const travel = Math.hypot(totalX, totalZ);
    // Refino 14: subpasso <= 0,22 m (poste/placa finos também
    // não viram túnel a 21,5 m/s com dt de 50 ms = 1,08 m/frame).
    const steps = Math.min(16, Math.max(1, Math.ceil(travel / 0.22)));
    if (steps === 1) {
      return this.resolveDetailed(pos, radius, ignoreId, body);
    }
    let worst: Contact = {
      hit: false, nx: 0, nz: 0, depth: 0, kind: null,
      topY: NaN, steppable: false,
    };
    const endX = pos.x, endZ = pos.z;
    for (let i = 1; i <= steps; i++) {
      pos.x = prevX + (totalX * i) / steps;
      pos.z = prevZ + (totalZ * i) / steps;
      const r = this.resolveDetailed(pos, radius, ignoreId, body);
      if (r.depth > worst.depth) worst = r;
      // Encostou fundo: não continua atravessando o resto do
      // passo por dentro da parede; desliza a partir daqui.
      if (r.depth > 0.05 && i < steps) {
        const restX = endX - pos.x, restZ = endZ - pos.z;
        const along = restX * r.nx + restZ * r.nz;
        if (along < 0) {
          pos.x += restX - along * r.nx;
          pos.z += restZ - along * r.nz;
          const again = this.resolveDetailed(pos, radius, ignoreId, body);
          if (again.depth > worst.depth) worst = again;
        }
        break;
      }
    }
    worst.hit = worst.depth > 0.05;
    return worst;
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
    const dist = distToPolygon(pos.x, pos.z, polygon);
    if (inside && dist >= eff) return;
    let closest = { x: 0, z: 0, d2: Infinity };
    let edge = 0;
    for (let i = 0; i < polygon.length; i++) {
      const a = polygon[i], b = polygon[(i + 1) % polygon.length];
      const c = closestOnSegment(pos.x, pos.z, a[0], a[1], b[0], b[1]);
      if (c.d2 < closest.d2) { closest = c; edge = i; }
    }
    const [ox, oz] = edgeOutward(polygon, edge);
    const valid = (x: number, z: number, minClear: number): boolean =>
      pointInPolygon(x, z, polygon) &&
      distToPolygon(x, z, polygon) >= minClear;
    if (inside) {
      // Refino 13: empurra só o que falta ao longo da normal
      // interna, a partir da posição atual. Antes a posição era
      // reescrita para o ponto mais próximo da aresta + margem:
      // num canto côncavo o ponto mais próximo saltava de parede
      // e o avatar teleportava de lado ao raspar o canto.
      let dx = pos.x - closest.x, dz = pos.z - closest.z;
      const len = Math.hypot(dx, dz);
      if (len < 1e-4) { dx = -ox; dz = -oz; }
      else { dx /= len; dz /= len; }
      const push = eff - dist;
      const nx = pos.x + dx * push, nz = pos.z + dz * push;
      if (valid(nx, nz, eff * 0.75)) { pos.x = nx; pos.z = nz; return; }
      // Canto apertado: tenta margens menores antes de desistir.
      for (const frac of [0.7, 0.45, 0.25]) {
        const tx = pos.x + dx * push * frac;
        const tz = pos.z + dz * push * frac;
        if (valid(tx, tz, eff * frac * 0.7)) { pos.x = tx; pos.z = tz; return; }
      }
      // Último recurso sem salto: anda em direção ao ponto mais
      // folgado só até caber (não pula direto para o centro).
      for (const frac of [0.25, 0.5, 0.75, 1]) {
        const tx = pos.x + (room.x - pos.x) * frac;
        const tz = pos.z + (room.z - pos.z) * frac;
        if (valid(tx, tz, eff * 0.6)) { pos.x = tx; pos.z = tz; return; }
      }
      pos.x = room.x;
      pos.z = room.z;
      return;
    }
    // Fora da planta (passo atravessou a parede): volta para
    // dentro pela aresta mais próxima, com a margem efetiva.
    const nx = closest.x - ox * eff;
    const nz = closest.z - oz * eff;
    if (valid(nx, nz, eff * 0.75)) {
      pos.x = nx;
      pos.z = nz;
    } else {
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
          // Caixa já mais longe que a melhor folga: o footprint
          // inteiro está ainda mais longe (ou o ponto está dentro
          // da caixa, distância 0, e aí mede de verdade).
          if (best > 0 && this.boxDist(index, x, z) >= best) continue;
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
    // Refino 14: peça sólida (poste/banco/abrigo/muro) também
    // conta na folga de spawn/saída — nascer dentro do banco
    // era o mesmo defeito de nascer dentro da parede.
    if (best > 0) {
      const statik = this.physics.clearance(
        x, z, NaN, 0, 0, Math.min(best, maxDist));
      // feetY NaN: toda peça conta (spawn é no chão).
      if (statik < best) best = statik;
    }
    return best;
  }

  /**
   * Linha de vista física: prédio ou peça sólida alta no caminho
   * bloqueia (prompt de porta não aparece através de muro/abrigo).
   */
  hasLineOfSight(
    x1: number, z1: number, x2: number, z2: number,
  ): boolean {
    const dist = Math.hypot(x2 - x1, z2 - z1);
    const steps = Math.max(1, Math.ceil(dist / 0.6));
    for (let i = 1; i < steps; i++) {
      const tt = i / steps;
      if (dist * tt < 0.5 || dist * (1 - tt) < 0.8) continue;
      if (this.buildingAt(x1 + (x2 - x1) * tt, z1 + (z2 - z1) * tt)) {
        return false;
      }
    }
    return !this.physics.segmentBlocked(
      x1, z1, x2, z2, NaN, 0, 0, 0.25);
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

/**
 * Refino 13 — dinâmica do carro e suavização de câmera como
 * funções puras (sem alocação por frame), para o main adotar
 * sem reescrever o laço. O modelo atual do main é o mesmo
 * bicicleta + aderência lateral; o que muda aqui é a credibilidade
 * do comando:
 * - pedal com curso: teclado/botão binário vira rampa de
 *   aceleração (~0,16 s até o fundo, solta em ~0,09 s) em vez de
 *   salto 0 -> 7 m/s² num frame (tranco na saída e no cluster);
 * - freio com rampa rápida e ré com engate: S freia até parar,
 *   segura ~0,22 s parado e só então a ré traciona (antes a ré
 *   entrava a 0,4 m/s ainda andando para a frente);
 * - arrasto aerodinâmico + resistência ao rolamento separados do
 *   freio-motor, teto pela curva de potência (sem parede dura);
 * - esterço com velocidade de volante limitada e retorno mais
 *   rápido que a entrada, teto caindo com a velocidade;
 * - ladeira opcional (grade = subida ao longo da frente, em
 *   fração): o carro segura no freio, desce solto devagar e
 *   precisa de mais acelerador subindo — sem inventar dado, quem
 *   chama passa a inclinação que já mede nas rodas.
 * Integração pendente no main (arquivo fora do escopo desta
 * frente): trocar o bloco de aceleração/esterço por
 * stepCarDynamics e a resposta de colisão por resolveSwept +
 * slideVelocity; até lá estes helpers são exercitados só pela
 * auditoria numérica, sem efeito no jogo.
 */
export interface CarDynamicsState {
  /** Velocidade ao longo da frente (m/s; negativa = ré). */
  fwdSpeed: number;
  /** Velocidade lateral (m/s), amortecida pela aderência. */
  latSpeed: number;
  /** Ângulo das rodas dianteiras (rad). */
  steer: number;
  /** Curso atual dos pedais (0..1), já com rampa. */
  gasPedal: number;
  brakePedal: number;
  /** Tempo parado com freio pressionado, p/ engate da ré (s). */
  reverseDwell: number;
  /** Aceleração longitudinal do último passo (m/s²), p/ peso. */
  accel: number;
  /** Dano visual contido acumulado 0..1 (sem gore). */
  damage: number;
}

export interface CarDynamicsInput {
  /** 0..1 (teclado/botão = 1, joystick analógico = parcial). */
  gas: number;
  brake: number;
  /** -1 esquerda .. 1 direita. */
  steer: number;
  handbrake: boolean;
  /** Subida ao longo da frente (0,1 = 10%); 0 = plano. */
  grade?: number;
  /** Atrito da superfície sob as rodas (Refino 14). */
  surfaceMu?: number;
  /** Resistência ao rolamento da superfície (fração de g). */
  rolling?: number;
}

export function createCarDynamicsState(): CarDynamicsState {
  return {
    fwdSpeed: 0, latSpeed: 0, steer: 0,
    gasPedal: 0, brakePedal: 0, reverseDwell: 0, accel: 0, damage: 0,
  };
}

const clampNum = (v: number, lo: number, hi: number): number =>
  Math.max(lo, Math.min(hi, v));

/** Avança um passo; devolve a taxa de giro do carro (rad/s). */
export function stepCarDynamics(
  state: CarDynamicsState, input: CarDynamicsInput, dtRaw: number,
): number {
  const dt = clampNum(dtRaw, 0, 0.05);
  if (dt <= 0) return 0;
  const gasIn = clampNum(input.gas, 0, 1);
  const brakeIn = clampNum(input.brake, 0, 1);
  // Curso do pedal: pisar é mais lento que soltar no acelerador;
  // no freio os dois são rápidos (emergência não espera rampa).
  const ramp = (cur: number, target: number, up: number, down: number) =>
    cur + clampNum(target - cur, -down * dt, up * dt);
  state.gasPedal = ramp(state.gasPedal, gasIn, 6.2, 11);
  state.brakePedal = ramp(state.brakePedal, brakeIn, 14, 16);
  const grade = clampNum(input.grade ?? 0, -0.35, 0.35);
  // Refino 14: o pneu só entrega o atrito que a superfície tem.
  // Freio/aceleração/curva saturam em mu*g: na lama/areia o
  // carro escorrega e a frenagem alonga, no asfalto morde.
  const mu = clampNum(input.surfaceMu ?? 0.75, 0.12, 0.95);
  const gripAccel = mu * 9.81;
  const prevSpeed = state.fwdSpeed;
  const gravityAlong = -9.81 * grade / Math.sqrt(1 + grade * grade);
  let v = state.fwdSpeed;
  if (input.handbrake) {
    const decel = Math.min(12.5, gripAccel * 1.25) * dt;
    v = Math.abs(v) <= decel ? 0 : v - Math.sign(v) * decel;
    state.reverseDwell = 0;
  } else if (state.brakePedal > 0.03 && v > 0.35) {
    // Freio de serviço: forte, sem travar de uma vez.
    v = Math.max(0, v - Math.min(
      10.5 * state.brakePedal + 0.4, gripAccel) * dt);
    state.reverseDwell = 0;
  } else if (state.brakePedal > 0.03) {
    // Parado (ou quase) com freio: primeiro segura, depois ré.
    if (v > 0) v = Math.max(0, v - 6 * dt);
    state.reverseDwell += dt;
    if (state.reverseDwell > 0.22) {
      const reverseAccel = 3.6 * state.brakePedal *
        Math.max(0.25, 1 - Math.abs(v) / 7.5);
      v = Math.max(-6.5, v - reverseAccel * dt);
    } else if (Math.abs(v) < 0.05) {
      v = 0; // segurado pelo freio, nem a ladeira arrasta
    }
  } else {
    state.reverseDwell = 0;
    if (state.gasPedal > 0.02) {
      // Curva de potência do hatch: forte na saída, murcha no
      // topo; teto prático ~21 m/s pelo equilíbrio com o arrasto.
      const engine = Math.min(
        7.4 * state.gasPedal *
          Math.max(0.18, 1 - Math.max(0, v) / 30),
        gripAccel * 0.92);
      v += engine * dt;
    }
    // Freio-motor + rolamento + arrasto ao soltar tudo; com
    // acelerador, só rolamento/arrasto (sem freio-motor junto).
    // Freio-motor some perto de parado (embreagem/creep): sem
    // isso o carro solto numa ladeira ficava pregado a -0,4 m/s.
    const engineBrake = state.gasPedal > 0.02 ? 0
      : 0.85 * Math.min(1, Math.abs(v) / 1.5);
    const drag = engineBrake +
      (input.rolling ?? 0.012) * 9.81 + 0.0048 * v * Math.abs(v);
    const decel = drag * dt;
    v = Math.abs(v) <= decel && state.gasPedal <= 0.02 && grade === 0
      ? 0 : v - Math.sign(v) * Math.min(Math.abs(v), decel);
  }
  // Ladeira age sempre, menos com o freio segurando parado.
  const heldByBrake = state.brakePedal > 0.3 && Math.abs(v) < 0.05 &&
    state.reverseDwell <= 0.22;
  if (!heldByBrake && !input.handbrake) v += gravityAlong * dt;
  if (state.gasPedal <= 0.02 && state.brakePedal <= 0.03 &&
      Math.abs(v) < 0.04 && Math.abs(grade) < 0.01) v = 0;
  state.fwdSpeed = clampNum(v, -6.5, 21.5);
  state.accel = (state.fwdSpeed - prevSpeed) / dt;
  // Esterço: teto cai com a velocidade; volante gira a no máximo
  // ~2,6 rad/s de roda e autocentra mais rápido que entra.
  const steerMax = 0.55 / (1 + (Math.abs(state.fwdSpeed) / 9) ** 2);
  const steerTarget = -clampNum(input.steer, -1, 1) * steerMax;
  const returning = Math.abs(steerTarget) < Math.abs(state.steer) ||
    Math.sign(steerTarget) !== Math.sign(state.steer);
  const rate = returning ? 11 : 6.5;
  const wanted = state.steer +
    (steerTarget - state.steer) * (1 - Math.exp(-dt * rate));
  state.steer += clampNum(wanted - state.steer, -2.6 * dt, 2.6 * dt);
  // Aderência lateral proporcional ao atrito: superfície solta
  // segura menos a traseira (desliza), freio de mão solta mais.
  const latGrip = input.handbrake ? 2.0 : 3.2 + mu * 7.1;
  state.latSpeed *= Math.exp(-dt * latGrip);
  if (Math.abs(state.fwdSpeed) <= 0.05) return 0;
  let yawRate = (state.fwdSpeed / 2.45) * Math.tan(state.steer) *
    (input.handbrake ? 1.45 : 1);
  // Teto de aceleração lateral do pneu (mu*g): curva rápida em
  // piso solto abre a trajetória em vez de girar como trilho.
  const latAccelCap = gripAccel * (input.handbrake ? 0.75 : 1);
  const maxYaw = latAccelCap / Math.max(Math.abs(state.fwdSpeed), 1);
  yawRate = clampNum(yawRate, -maxYaw, maxYaw);
  return yawRate;
}

/**
 * Resposta de velocidade ao bater: remove só a componente que
 * entra na parede (desliza ao longo dela) e amortece o resto
 * conforme a profundidade — em vez de multiplicar tudo por 0,3,
 * que parava o carro até raspando de leve numa esquina.
 */
export function slideVelocity(
  vel: { x: number; z: number },
  nx: number, nz: number, depth: number,
): number {
  // Refino 14 (correção de sinal): a normal aponta para FORA da
  // parede, então entrar nela é dot < 0. A versão anterior testava
  // dot > 0 e nunca removia a componente normal — o carro seguia
  // empurrando a parede a cada frame. Devolve a velocidade de
  // impacto normal p/ dano/sacudida contidos.
  const into = -(vel.x * nx + vel.z * nz);
  if (into <= 0) return 0;
  const keep = clampNum(1 - depth * 0.5 - into * 0.012, 0.3, 0.98);
  const tx = vel.x + into * nx, tz = vel.z + into * nz;
  const bounce = into > 3.5 ? into * 0.08 : 0;
  vel.x = tx * keep + nx * bounce;
  vel.z = tz * keep + nz * bounce;
  return into;
}

/**
 * Transferência de peso contida (Refino 14): pitch de
 * aceleração/freio e roll de curva, em rad, tetos pequenos —
 * a carroceria mergulha/rola sem capotar nem virar desenho.
 */
export function weightTransfer(
  accel: number, latAccel: number,
): { pitch: number; roll: number } {
  return {
    pitch: clampNum(accel * 0.0045, -0.035, 0.045),
    roll: clampNum(latAccel * 0.005, -0.04, 0.04),
  };
}

/**
 * Refino 55 — assentamento do carro robusto a roda única em
 * degrau (meio-fio, terreno furando a fita na ladeira, greide da
 * via cruzada no cruzamento do Alto da Sé: diferença de até
 * 0,75 m entre rodas na auditoria, roll cru de 30° que o clamp
 * do Refino 54 só continha em 8° — carro visivelmente torto).
 * Ajusta o plano às 4 rodas, limita o resíduo de cada contato a
 * ±0,16 m (suspensão absorve o degrau de uma roda) e reajusta;
 * roll final contido a ~5,2° (camber real de rua é 2–3°).
 * Contatos: FL/FR/RL/RR nas cotas da superfície.
 */
export function carSettle55(contacts: {
  frontLeft: number; frontRight: number;
  rearLeft: number; rearRight: number;
}): { y: number; pitch: number; roll: number } {
  // Posições locais das rodas (frente z=+1,10, traseira -1,35,
  // bitola 1,31) — mesmas do settleCarOnWheels do main.
  const wheels = [
    { x: 0.655, z: 1.10, h: contacts.frontLeft },
    { x: -0.655, z: 1.10, h: contacts.frontRight },
    { x: 0.655, z: -1.35, h: contacts.rearLeft },
    { x: -0.655, z: -1.35, h: contacts.rearRight },
  ];
  const fit = (hs: number[]): { y: number; pitch: number; roll: number } => {
    const front = (hs[0] + hs[1]) / 2;
    const rear = (hs[2] + hs[3]) / 2;
    const left = (hs[0] + hs[2]) / 2;
    const right = (hs[1] + hs[3]) / 2;
    return {
      y: rear + (front - rear) * (1.35 / 2.45),
      pitch: -Math.atan2(front - rear, 2.45),
      roll: Math.atan2(left - right, 1.31),
    };
  };
  let hs = wheels.map((w) => w.h);
  for (let pass = 0; pass < 2; pass++) {
    const plane = fit(hs);
    // Cota do plano ajustado em cada roda (origem no centro do
    // carro, y já referido ao entre-eixos como no main).
    const slopeZ = -Math.tan(plane.pitch);
    const slopeX = Math.tan(plane.roll);
    hs = wheels.map((w) => {
      const planeY = plane.y + slopeX * w.x + slopeZ * w.z;
      return planeY + clampNum(w.h - planeY, -0.16, 0.16);
    });
  }
  const settled = fit(hs);
  return {
    y: settled.y,
    pitch: clampNum(settled.pitch, -0.20, 0.20),
    roll: clampNum(settled.roll, -0.09, 0.09),
  };
}

/**
 * Distância da câmera sem salto nem clipping: encurtar (parede
 * entrou no caminho) é rápido para nunca atravessar a parede;
 * alongar de volta é lento para a câmera não "pular para trás"
 * quando a esquina libera. O lerp simétrico atual (dt*9 nos dois
 * sentidos) faz os dois mal: demora a sair da parede e salta ao
 * liberar. Sem overshoot em nenhum dt (fator exponencial).
 */
export function smoothCameraDistance(
  current: number, target: number, dtRaw: number,
): number {
  const dt = clampNum(dtRaw, 0, 0.05);
  const rate = target < current ? 22 : 2.8;
  return current + (target - current) * (1 - Math.exp(-dt * rate));
}

/**
 * Posição da câmera com a mesma assimetria por eixo de distância
 * ao foco: aproxima do ponto seguro rápido quando o ponto atual
 * está dentro de geometria (unsafe=true), senão desliza macio.
 * Devolve a posição nova sem alocar (escreve em `out`).
 */
export function smoothCameraPosition(
  out: THREE.Vector3, current: THREE.Vector3,
  desired: THREE.Vector3, dtRaw: number, unsafe: boolean,
): THREE.Vector3 {
  const dt = clampNum(dtRaw, 0, 0.05);
  if (unsafe) return out.copy(desired);
  const k = 1 - Math.exp(-dt * 7.5);
  out.set(
    current.x + (desired.x - current.x) * k,
    current.y + (desired.y - current.y) * k,
    current.z + (desired.z - current.z) * k,
  );
  return out;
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
  /**
   * Refino 16 (P0): folga do corredor de saída — footprint
   * deslocado ±2,8/±5,2 m ao longo do yaw. Pose "segura" sem
   * corredor era o carro diagonal preso: ré/frente batiam na
   * parede/calçada mesmo com o footprint parado livre.
   */
  driveClearance: number;
  /** Folga à frente (interior nasce olhando p/ rua, não parede). */
  forwardClearance: number;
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
  // Refino 55: superfície sob cada roda entra na escolha da vaga
  // (restante honesto do Refino 54) — pose com roll cru >7° não
  // é "segura" e o score penaliza inclinação lateral.
  surfaceY?: (x: number, z: number) => number,
): CarSpawnPose | null {
  const usable = segments
    // Refino 37: surfaceSegments são subdivididos a cada ≤6 m
    // (roadGradePoints); exigir segmento ≥14 m zerava TODAS as
    // poses e o carro nunca vinha no teleporte (4.882 m na
    // Encruzilhada). Basta o footprint caber no trecho (≥5 m);
    // corredor/saída são medidos além do segmento.
    .filter((s) => !s.pedestrian && s.half >= 2.1 &&
      Math.hypot(s.bx - s.ax, s.bz - s.az) >= 5)
    .map((s) => {
      const dx = s.bx - s.ax, dz = s.bz - s.az;
      const len2 = dx * dx + dz * dz || 1;
      const t = THREE.MathUtils.clamp(
        ((targetX - s.ax) * dx + (targetZ - s.az) * dz) / len2, 0, 1,
      );
      const px = s.ax + dx * t, pz = s.az + dz * t;
      return { s, t, dist: Math.hypot(px - targetX, pz - targetZ) };
    })
    // Via larga e longa ganha do beco diagonal do cruzamento:
    // ordenar só por distância escolhia o segmento curto torto
    // dos Quatro Cantos (carro diagonal entre parede/calçada).
    .sort((a, b) => (a.dist - Math.min(a.s.half, 5) * 2.2) -
      (b.dist - Math.min(b.s.half, 5) * 2.2))
    .slice(0, 14);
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
          // Footprint inteiro dentro da pista (nunca sobre a
          // calçada): |faixa| + meia-largura do carro <= meia-via.
          if (Math.abs(lane) + 0.95 > s.half + 0.05) continue;
          const x = baseX + rightX * lane * laneSign;
          const z = baseZ + rightZ * lane * laneSign;
          const footprintClearance = collision.carFootprintClearance(x, z, yaw);
          if (footprintClearance < 0.12) continue;
          // Corredor de saída frente/ré + frente livre p/ o
          // interior não nascer de frente p/ parede.
          const fx = Math.sin(yaw), fz = Math.cos(yaw);
          let driveClearance = footprintClearance;
          let forwardClearance = Infinity;
          for (const shift of [2.8, 5.2, -2.8, -5.2]) {
            const c = collision.carFootprintClearance(
              x + fx * shift, z + fz * shift, yaw);
            driveClearance = Math.min(driveClearance, c);
            if (shift > 0) forwardClearance = Math.min(forwardClearance, c);
          }
          // Refino 55: roll cru da pose (rodas na superfície).
          let rollDeg = 0;
          if (surfaceY) {
            const rx = fz, rz = -fx;
            const contact = (lx: number, lz: number): number =>
              surfaceY(x + rx * lx + fx * lz, z + rz * lx + fz * lz);
            const left = (contact(0.655, 1.10) +
              contact(0.655, -1.35)) / 2;
            const right = (contact(-0.655, 1.10) +
              contact(-0.655, -1.35)) / 2;
            rollDeg = Math.abs(
              Math.atan2(left - right, 1.31) * 180 / Math.PI);
          }
          const score = Math.hypot(x - targetX, z - targetZ) +
            Math.abs(lane - lanePref) * 1.5 + (flip ? 6 : 0) +
            Math.abs(offset) * 0.15 -
            Math.min(footprintClearance, 1.2) * 0.4 -
            Math.min(driveClearance, 1) * 2.5 -
            Math.min(s.half, 5) * 0.8 +
            Math.max(0, rollDeg - 3.5) * 2.2;
          if (footprintClearance >= 0.35 && driveClearance >= 0.22 &&
              forwardClearance >= 0.3 && rollDeg <= 7) {
            const exit = findCarExitPoint(collision, x, z, yaw);
            if (exit.safe && (!bestSafe || score < bestSafe.score)) {
              bestSafe = {
                x, z, yaw, footprintClearance, exit, safe: true, score,
                driveClearance, forwardClearance,
              };
            }
          }
          const anyScore = score - driveClearance * 6;
          if (!bestAny || anyScore < bestAny.score) {
            bestAny = {
              x, z, yaw, footprintClearance,
              exit: findCarExitPoint(collision, x, z, yaw),
              safe: false, score: anyScore,
              driveClearance, forwardClearance,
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
    // Soleira = piso do interior (base+0,16, mesmo do
    // buildInterior); rua medida 0,7 m fora da fachada.
    const physics = doorPhysics(
      base + 0.16,
      heightAt(best.x + best.ox * 0.7, best.z + best.oz * 0.7) + 0.42,
      true,
    );
    result.push({
      place, building, polygon, base, height,
      door: new THREE.Vector3(best.x + best.ox * 0.7, base, best.z + best.oz * 0.7),
      facade: [best.x, best.z],
      outward: [best.ox, best.oz],
      kind: interiorKind(place),
      physics,
      // Refino 15: tipologia pública só com POI+planta fortes,
      // porta voltada à rua comprovada e soleira transponível.
      publicInterior: assessPublicInterior({
        place, polygon,
        facade: [best.x, best.z],
        outward: [best.ox, best.oz],
        roadDistance: best.roadDist,
        roadFacing: best.facing,
        physics,
      }),
      commerceInterior: assessCommerceInterior({
        place, polygon,
        facade: [best.x, best.z],
        outward: [best.ox, best.oz],
        roadDistance: best.roadDist,
        roadFacing: best.facing,
        steppable: physics.steppable,
      }),
      historic: ((): HistoricInteriorAssessment | null => {
        const kind = classifyHistoricPlace(place);
        if (!kind) return null;
        let twice = 0;
        for (let i = 0; i < polygon.length; i++) {
          const [x, z] = polygon[i];
          const [x2, z2] = polygon[(i + 1) % polygon.length];
          twice += x * z2 - x2 * z;
        }
        const ux = -best.ox, uz = -best.oz;
        const vx = -uz, vz = ux;
        let depth = 0, vMin = Infinity, vMax = -Infinity;
        for (const [x, z] of polygon) {
          const du = (x - best.x) * ux + (z - best.z) * uz;
          const dv = (x - best.x) * vx + (z - best.z) * vz;
          depth = Math.max(depth, du);
          vMin = Math.min(vMin, dv);
          vMax = Math.max(vMax, dv);
        }
        return assessHistoricInterior({
          kind,
          areaM2: Math.abs(twice) / 2,
          depthM: depth,
          widthM: vMax - vMin,
          poiDistanceM: pointInPolygon(place.x, place.z, polygon)
            ? 0
            : Math.hypot(place.x - best.x, place.z - best.z),
          roadFacing: best.facing,
          steppable: physics.steppable,
        });
      })(),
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
    const cx = fx + e.outward[0] * 0.14; // Refino 54: marcador fora da fachada, não corta o interior
    const cz = fz + e.outward[1] * 0.14;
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
  // Refino 50: DoubleSide espelhava o letreiro visto de trás
  // (Mercado de dentro). Duas faces FrontSide costas com costas:
  // legível dos dois lados, nunca espelhado.
  const signMat = new THREE.MeshBasicMaterial({
    map: texture, transparent: true, side: THREE.FrontSide });
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(3.4, twoLines ? 0.93 : 0.64), signMat);
  const back = new THREE.Mesh(mesh.geometry, signMat);
  back.rotation.y = Math.PI;
  back.position.z = -0.02;
  mesh.add(back);
  return mesh;
}

const mat = (color: number, roughness = 0.8) =>
  new THREE.MeshStandardMaterial({ color, roughness });

/**
 * Refino 12 (partes separadas): posiciona uma geometria para
 * fusão e funde peças estáticas do mesmo material num mesh só
 * (detalhe novo sem explodir draw calls; rodas/volante/mãos
 * continuam separados porque giram).
 */
function placedGeo(
  geo: THREE.BufferGeometry, x: number, y: number, z: number,
  rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1,
): THREE.BufferGeometry {
  geo.applyMatrix4(new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(sx, sy, sz),
  ));
  return geo;
}

function fusedMesh(
  geos: THREE.BufferGeometry[], material: THREE.Material,
): THREE.Mesh {
  // Normaliza indexado/não-indexado (mergeGeometries exige
  // consistência; ExtrudeGeometry é não-indexada).
  const normalized = geos.some((g) => !g.index)
    ? geos.map((g) => (g.index ? g.toNonIndexed() : g))
    : geos;
  return new THREE.Mesh(mergeGeometries(normalized, false)!, material);
}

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
  group.add(contactShadow(1.02, 1.10, 0.78)); // Refino 17: núcleo menor e mais presente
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
  // Refino 12: costura aparente na barra da camiseta.
  const hemStitch = new THREE.Mesh(
    new THREE.TorusGeometry(0.176, 0.0035, 6, 28),
    mat(0xc9bda6, 0.9),
  );
  hemStitch.position.y = 0.992;
  hemStitch.rotation.x = Math.PI / 2;
  hemStitch.scale.set(1.16, 0.70, 1);
  group.add(hemStitch);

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
    // Refino 12: costura na barra da manga.
    // Refino 41: costura rente, sem anel saliente no braço.
    const sleeveStitch = new THREE.Mesh(
      new THREE.CylinderGeometry(0.061, 0.061, 0.004, 14, 1, true),
      mat(0xc9bda6, 0.9),
    );
    sleeveStitch.position.y = -0.186;
    shoulder.add(deltoid, upper, sleeve, sleeveHem, sleeveStitch);
    const elbow = new THREE.Group();
    elbow.position.y = -0.29;
    const forearm = new THREE.Mesh(
      new THREE.CylinderGeometry(0.044, 0.036, 0.25, 14), armSkin,
    );
    forearm.position.y = -0.125;
    // Refino 12: mão por partes fundida num mesh só (antes
    // dois blocos): punho afunilado, palma arredondada, quatro
    // dedos em cápsula levemente curvados e polegar lateral.
    const handGeos: THREE.BufferGeometry[] = [
      placedGeo(
        new THREE.CylinderGeometry(0.034, 0.030, 0.045, 12), 0, -0.258, 0,
      ),
      placedGeo(
        new THREE.SphereGeometry(1, 14, 10), 0, -0.305, 0,
        0, 0, 0, 0.030, 0.048, 0.016,
      ),
    ];
    const fingerLens = [0.034, 0.042, 0.038, 0.028];
    fingerLens.forEach((len, i) => {
      handGeos.push(placedGeo(
        new THREE.CapsuleGeometry(0.0085, len, 3, 8),
        -0.018 + i * 0.012, -0.362, 0.004, 0.28,
      ));
    });
    handGeos.push(placedGeo(
      new THREE.CapsuleGeometry(0.0095, 0.034, 3, 8),
      -side * 0.030, -0.322, 0.010, 0.35, 0, side * 0.55,
    ));
    elbow.add(forearm, fusedMesh(handGeos, skin));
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
      // Refino 12: costura dupla da barra dobrada.
      const cuffStitch = fusedMesh([
        placedGeo(new THREE.TorusGeometry(0.0545, 0.0028, 5, 18),
          0, -0.314, 0, Math.PI / 2),
        placedGeo(new THREE.TorusGeometry(0.0555, 0.0028, 5, 18),
          0, -0.372, 0, Math.PI / 2),
      ], mat(0xc9a876, 0.9));
      knee.add(cuff, ankle, cuffStitch);
    } else {
      // Barra da calça do uniforme com costura (coerente com
      // a barra dobrada do herói, sem o avesso claro).
      const pantsHem = new THREE.Mesh(
        new THREE.CylinderGeometry(0.051, 0.053, 0.035, 16), pants,
      );
      pantsHem.position.y = -0.352;
      const pantsStitch = new THREE.Mesh(
        new THREE.TorusGeometry(0.0535, 0.0028, 5, 18), mat(0xc9bda6, 0.9),
      );
      pantsStitch.position.y = -0.366;
      pantsStitch.rotation.x = Math.PI / 2;
      knee.add(pantsHem, pantsStitch);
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
    // Refino 12: tênis por partes (herói e atendentes, sem
    // marca), fundido por material — 2 meshes por pé.
    // Cinza: entressola, biqueira, contraforte, língua,
    // cadarço genérico (4 travessas + ilhós) e costura lateral.
    const shoeGrey = mat(0xd8d3c8, 0.8);
    const greyGeos: THREE.BufferGeometry[] = [
      placedGeo(new THREE.BoxGeometry(0.102, 0.014, 0.285), 0, -0.408, 0.05),
      placedGeo(new THREE.SphereGeometry(1, 14, 10), 0, -0.394, 0.172,
        0, 0, 0, 0.050, 0.030, 0.042), // biqueira
      placedGeo(new THREE.BoxGeometry(0.094, 0.062, 0.020), 0, -0.376, -0.084),
      placedGeo(new THREE.BoxGeometry(0.050, 0.010, 0.085), 0, -0.352, 0.075, 0.30),
    ];
    for (let i = 0; i < 4; i++) {
      greyGeos.push(placedGeo(
        new THREE.BoxGeometry(0.056, 0.007, 0.013),
        0, -0.340 - i * 0.008, 0.045 + i * 0.022,
        0.30, i % 2 === 0 ? 0.16 : -0.16,
      ));
    }
    for (const lx of [-0.032, 0.032]) {
      greyGeos.push(placedGeo(
        new THREE.BoxGeometry(0.012, 0.006, 0.095), lx, -0.354, 0.078, 0.30,
      ));
      greyGeos.push(placedGeo(
        new THREE.BoxGeometry(0.003, 0.004, 0.230),
        Math.sign(lx) * 0.0515, -0.398, 0.045,
      ));
    }
    knee.add(fusedMesh(greyGeos, shoeGrey));
    // Sola com relevo: lugs rentes ao plano da sola (fundo em
    // y local -0,44 = chão, sem afundar na marcha).
    const lugGeos: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 9; i++) {
      for (const lx of [-0.025, 0.025]) {
        lugGeos.push(placedGeo(
          new THREE.BoxGeometry(0.038, 0.007, 0.016),
          lx, -0.4365, -0.070 + i * 0.028,
        ));
      }
    }
    knee.add(fusedMesh(lugGeos, mat(0xcfccc2, 0.7)));
    hip.add(knee);
    group.add(hip);
    return { hip, knee };
  };
  const armL = makeArm(-1), armR = makeArm(1);
  const legL = makeLeg(-1), legR = makeLeg(1);
  group.traverse((obj) => { if (obj instanceof THREE.Mesh) obj.castShadow = true; });

  let phase = 0;
  let idlePhase = Math.random() * Math.PI * 2;
  // Refino 13: amplitude/inclinação suavizadas. Antes `moving`
  // ligava/desligava a amplitude de uma vez ao cruzar 0,25 m/s
  // (pop de braço/perna na saída e na parada) e o corpo não
  // reagia a acelerar/frear/virar. Agora a amplitude persegue o
  // alvo com amortecimento, a inclinação para a frente soma a
  // aceleração medida e o balanço lateral soma a taxa de giro —
  // sem mudar cadência nem assentamento dos pés.
  let ampSmooth = 0;
  let prevSpeed = 0;
  let prevYaw = group.rotation.y;
  let leanSmooth = 0;
  let rollSmooth = 0;
  const update = (dtRaw: number, speed: number, grounded: boolean): void => {
    const dt = Math.min(Math.max(dtRaw, 0), 0.05);
    const moving = speed > 0.25;
    // Cadência amarrada ao comprimento do passo (como no GLB):
    // fase avança π·v/passo, sem patinar nas velocidades novas
    // (andar 2,2 m/s, correr 5,5 m/s).
    const stride = Math.min(1.9, Math.max(0.6, 0.5 + speed * 0.22));
    if (moving && grounded) phase += dt * Math.PI * speed / stride;
    const ampTarget = moving ? Math.min(0.75, 0.25 + speed * 0.09) : 0;
    ampSmooth += (ampTarget - ampSmooth) * (1 - Math.exp(-dt * 9));
    const amp = ampSmooth;
    const swing = Math.sin(phase) * amp;
    const lerp = 1 - Math.exp(-dt * 14);
    const accel = dt > 0 ? (speed - prevSpeed) / dt : 0;
    prevSpeed = speed;
    let yawDelta = group.rotation.y - prevYaw;
    while (yawDelta > Math.PI) yawDelta -= Math.PI * 2;
    while (yawDelta < -Math.PI) yawDelta += Math.PI * 2;
    prevYaw = group.rotation.y;
    const yawRate = dt > 0 ? yawDelta / dt : 0;
    const leanTarget = moving
      ? Math.min(0.16, speed * 0.016) +
        Math.max(-0.06, Math.min(0.07, accel * 0.012))
      : 0;
    leanSmooth += (leanTarget - leanSmooth) * (1 - Math.exp(-dt * 6));
    const rollTarget = moving
      ? Math.max(-0.09, Math.min(0.09, -yawRate * speed * 0.012))
      : 0;
    rollSmooth += (rollTarget - rollSmooth) * (1 - Math.exp(-dt * 6));
    const bend = (offset: number): number =>
      grounded ? Math.max(0, -Math.sin(phase + offset)) * amp * 1.15 : 0.5;
    legL.hip.rotation.x += ((grounded ? swing : 0.5) - legL.hip.rotation.x) * lerp;
    legR.hip.rotation.x += ((grounded ? -swing : -0.35) - legR.hip.rotation.x) * lerp;
    legL.knee.rotation.x += (bend(0) - legL.knee.rotation.x) * lerp;
    legR.knee.rotation.x += (bend(Math.PI) - legR.knee.rotation.x) * lerp;
    // Refino 17: braço/cotovelo defasados da perna (antes tudo
    // no mesmo seno = rígido) e cotovelo assimétrico por fase.
    const armSwing = Math.sin(phase - 0.55) * amp;
    armL.shoulder.rotation.x += (-armSwing * 0.75 - armL.shoulder.rotation.x) * lerp;
    armR.shoulder.rotation.x += (armSwing * 0.75 - armR.shoulder.rotation.x) * lerp;
    armL.shoulder.rotation.z = 0.07 + Math.cos(phase - 0.4) * amp * 0.08;
    armR.shoulder.rotation.z = -0.07 - Math.cos(phase - 0.4) * amp * 0.08;
    const elbowBase = moving ? -0.45 - amp * 0.35 : -0.12;
    const elbowLag = Math.sin(phase - 1.05) * amp * 0.3;
    armL.elbow.rotation.x +=
      (elbowBase - Math.max(0, elbowLag) - armL.elbow.rotation.x) * lerp;
    armR.elbow.rotation.x +=
      (elbowBase - Math.max(0, -elbowLag) - armR.elbow.rotation.x) * lerp;
    const bob = grounded ? Math.abs(Math.sin(phase)) * 0.04 *
      Math.min(1, amp / 0.4) : 0;
    torso.position.y = 1.23 + bob;
    chest.position.y = 1.47 + bob;
    headGroup.position.y = 1.545 + bob;
    headGroup.rotation.y = Math.sin(phase - 1.05) * 0.06 *
      Math.min(1, amp / 0.4);
    headGroup.rotation.z = Math.cos(phase - 0.35) * 0.04 *
      Math.min(1, amp / 0.4);
    group.rotation.z = Math.sin(phase) * 0.025 *
      Math.min(1, amp / 0.4) + rollSmooth;
    group.rotation.x = leanSmooth;
  };
  const updateIdle = (dtRaw: number): void => {
    const dt = Math.min(Math.max(dtRaw, 0), 0.05);
    idlePhase += dt;
    const breath = Math.sin(idlePhase * 1.6) * 0.012;
    chest.position.y = 1.47 + breath;
    chest.scale.y = 0.60 + breath * 0.7;
    headGroup.position.y = 1.545 + breath * 0.6;
    // Refino 20: mesmo olhar ocasional do hero GLB no procedural
    // (atendente/fallback), antebraço respirando fora de fase.
    headGroup.rotation.y = Math.sin(idlePhase * 0.45) * 0.28 +
      Math.sin(idlePhase * 0.13 + 1.7) * 0.14;
    headGroup.rotation.x = Math.sin(idlePhase * 0.31 + 0.6) * 0.05;
    armL.shoulder.rotation.x = Math.sin(idlePhase * 1.6) * 0.03 - 0.08;
    armR.shoulder.rotation.x = -Math.sin(idlePhase * 1.6) * 0.03 - 0.08;
    armL.elbow.rotation.x = -0.55 + Math.sin(idlePhase * 0.9 + 0.8) * 0.045;
    armR.elbow.rotation.x = -0.55 + Math.sin(idlePhase * 0.9 + 2.4) * 0.045;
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
  /** Refino 44: agulha do cluster = mesma velocidade do HUD. */
  setSpeedKmh?: (kmh: number) => void;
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
  dial(240, 200, 40, 0, "km/h", 170); // agulha viva por cima (Refino 44)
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
 * forro, longarinas, colunas B/C, alças, luz de teto,
 * encostos, apoios de cabeça, banco traseiro, triângulos de
 * retrovisor. Ficou só a moldura fina do para-brisa nas bordas:
 * (Refino 12 devolveu retrovisor interno, quebra-sóis
 * recolhidos, cinto de colo ancorado no assento e apoios de
 * braço baixos, todos contidos fora da linha de vista.)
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
  setSpeedKmh: (kmh: number) => void;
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
  // Refino 12: costura aparente (painel/portas/bancos) num
  // mesh só, fundida no fechamento dos acumuladores.
  const geoStitch: THREE.BufferGeometry[] = [];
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
    // Refino 12: nervuras de borracha na face do pedal.
    for (let i = 0; i < 3; i++) {
      pushBox(
        geoFabricDark, pw * 0.8, 0.012, 0.006,
        px, 0.503 + i * 0.032, 0.478 + i * 0.015, -0.5,
      );
    }
  }
  // Descanso de pé esquerdo com nervuras.
  pushBox(geoTrim, 0.09, 0.16, 0.016, 0.615, 0.54, 0.50, -0.5);
  for (let i = 0; i < 4; i++) {
    pushBox(geoFabricDark, 0.07, 0.012, 0.006, 0.615, 0.485 + i * 0.037, 0.472 + i * 0.018, -0.5);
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
  // Refino 12: anel cromado da manopla, costura da coifa do
  // câmbio e botão cromado na ponta do freio de mão.
  geoChrome.push(place(
    new THREE.TorusGeometry(0.030, 0.004, 6, 18), 0, 0.945, 0.187, Math.PI / 2 - 0.35,
  ));
  geoStitch.push(place(
    new THREE.TorusGeometry(0.052, 0.003, 5, 18), 0, 0.818, 0.22, Math.PI / 2,
  ));
  geoChrome.push(cylGeo(
    new THREE.Vector3(0, 0.862, -0.265), new THREE.Vector3(0, 0.872, -0.298), 0.012,
  ));
  // Cinto de colo sobre o banco do passageiro + fivelas dos
  // dois lados: diagonal suspensa cliparia no olho/câmera e
  // flutuaria sem coluna B/encosto (removidos no Refino 8),
  // então o cinto fica ancorado no assento, abaixo da vista.
  pushBox(geoFabricDark, 0.44, 0.010, 0.055, -0.38, 0.655, -0.16);
  for (const bx of [-0.60, -0.16, 0.16]) {
    pushBox(geoChrome, 0.045, 0.024, 0.065, bx, 0.658, -0.16);
  }

  // ---- Painel baixo: corpo até 0,92 m, tampo a ~0,94 m e calha
  // do para-brisa a 0,97 m (20% da altura do quadro no retrato).
  // Saídas de ar, porta-luvas e comandos fundidos por material. ----
  pushBox(geoDash, 1.34, 0.26, 0.34, 0, 0.79, 0.62);
  pushBox(geoDashTop, 1.36, 0.045, 0.40, 0, 0.935, 0.66, 0.10);
  pushBox(geoDashTop, 1.34, 0.03, 0.18, 0, 0.97, 0.84, 0.30); // calha
  pushBox(geoTrim, 1.26, 0.007, 0.010, 0, 0.925, 0.475, 0.10); // costura
  // Refino 12: pontos de costura aparentes sobre a linha do
  // painel (tracejado fundido, sem draw novo por ponto).
  for (let i = 0; i < 21; i++) {
    pushBox(geoStitch, 0.020, 0.003, 0.003, -0.60 + i * 0.06, 0.933, 0.472, 0.10);
  }
  for (const vx of [-0.56, -0.23, 0.23, 0.56]) {
    pushBox(geoFabricDark, 0.17, 0.06, 0.022, vx, 0.875, 0.445, -0.1);
    for (let i = 0; i < 3; i++) {
      pushBox(geoTrim, 0.15, 0.009, 0.010, vx, 0.858 + i * 0.017, 0.432, -0.45);
    }
  }
  pushBox(geoDashTop, 0.46, 0.18, 0.018, -0.40, 0.75, 0.445); // porta-luvas
  pushBox(geoChrome, 0.15, 0.02, 0.018, -0.40, 0.815, 0.438);
  // Alerta + botões vermelhos das fivelas do cinto fundidos
  // num mesh só (mesmo material, Refino 12).
  const hazard = fusedMesh([
    placedGeo(new THREE.BoxGeometry(0.042, 0.028, 0.016), 0, 0.875, 0.442),
    placedGeo(new THREE.BoxGeometry(0.028, 0.010, 0.038), -0.16, 0.674, -0.16),
    placedGeo(new THREE.BoxGeometry(0.028, 0.010, 0.038), 0.16, 0.674, -0.16),
  ], new THREE.MeshStandardMaterial({
    color: 0xb02018, emissive: 0x7c130d, emissiveIntensity: 0.5, roughness: 0.4,
  }));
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
  pushBox(geoDash, 0.30, 0.20, 0.08, -0.02, 0.90, 0.54, -0.12); // berço da tela no painel Refino 51
  const screenGroup = new THREE.Group();
  screenGroup.position.set(-0.02, COCKPIT51.screenYM, 0.56); // Refino 51: integrada ao painel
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
  // Refino 12: teclas físicas sob a tela central.
  for (let i = 0; i < 4; i++) {
    pushBox(geoTrim, 0.034, 0.012, 0.010, -0.095 + i * 0.05, 0.928, 0.505);
  }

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
  // Refino 44: agulha viva sobre o mostrador (antes textura
  // fixa em 38 km/h divergia do HUD).
  const speedNeedle = new THREE.Group();
  speedNeedle.position.set(-0.090, 0, 0.004);
  const needleMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.046, 0.004, 0.002),
    new THREE.MeshBasicMaterial({ color: 0xffb03a }),
  );
  needleMesh.position.x = 0.018;
  speedNeedle.add(needleMesh);
  clusterGroup.add(speedNeedle);
  const setSpeedKmh = (kmh: number): void => {
    const v = Math.min(200, Math.max(0, Math.abs(kmh)));
    speedNeedle.rotation.z =
      -(Math.PI * 0.75 + (v / 200) * Math.PI * 1.5);
  };
  setSpeedKmh(0);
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
  const elbowL = new THREE.Vector3(0.60, 0.76, 0.08); // Refino 51: braço proporcional
  const elbowR = new THREE.Vector3(0.16, 0.76, 0.08);
  const jointL = elbowL.clone().lerp(handL, 0.55);
  const jointR = elbowR.clone().lerp(handR, 0.55);
  const sleeveGeos = [
    cylGeo(new THREE.Vector3(0.64, 0.74, -0.16), elbowL, 0.028, 12),
    cylGeo(new THREE.Vector3(0.12, 0.74, -0.16), elbowR, 0.028, 12),
    // Punho da manga no cotovelo (esfera achatada, sem bola solta).
    place(new THREE.SphereGeometry(0.038, 12, 10),
      elbowL.x, elbowL.y, elbowL.z, 0, 0, 0, 1, 0.82, 1),
    place(new THREE.SphereGeometry(0.038, 12, 10),
      elbowR.x, elbowR.y, elbowR.z, 0, 0, 0, 1, 0.82, 1),
  ];
  flush(sleeveGeos, sleeve);
  group.add(limb(elbowL, jointL, COCKPIT51.armRadiusM, skin));
  group.add(limb(elbowR, jointR, COCKPIT51.armRadiusM, tattooSkin));
  const jointGeos = [jointL, jointR].map((joint) => place(
    new THREE.SphereGeometry(0.028, 12, 10), joint.x, joint.y, joint.z,
  ));
  flush(jointGeos, skin);
  const hands = new THREE.Group();
  hands.name = "hands";
  steeringWheel.add(hands);
  // Converte os pontos do cockpit para o espaço local do volante.
  group.updateMatrixWorld(true);
  const toWheel = (p: THREE.Vector3): THREE.Vector3 =>
    steeringWheel.worldToLocal(p.clone());
  hands.add(limb(toWheel(jointL), toWheel(handL), COCKPIT51.armRadiusM, skin));
  hands.add(limb(toWheel(jointR), toWheel(handR), COCKPIT51.armRadiusM, tattooSkin));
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
    // Refino 51: pilar fino na borda extrema do quadro.
    frameGeos.push(beamGeo(
      new THREE.Vector3(side * COCKPIT51.pillarXM, 0.96, 0.82),
      new THREE.Vector3(side * 0.68, COCKPIT51.headerYM, 0.46),
      COCKPIT51.pillarWidthM, 0.022,
    ));
  }
  pushBox(frameGeos, 1.36, 0.022, 0.030, 0, COCKPIT51.headerYM, 0.46); // travessa fina Refino 51
  // Refino 12: retrovisor interno contido e quebra-sóis
  // recolhidos contra a travessa. Do olho (0,38; 1,33; -0,12)
  // o espelho (centro 0,10; 1,525; 0,445) fica a ~19° acima e
  // ~27° à esquerda — fora do retrato, canto superior na
  // paisagem, sem tocar cluster/volante; os quebra-sóis são
  // só a borda fina junto à travessa (y 1,605), acima da
  // linha de vista. Vidro do espelho vai no acumulador
  // cromado; carcaça/haste/quebra-sóis, no da moldura.
  frameGeos.push(beamGeo(
    new THREE.Vector3(0.10, 1.60, 0.46),
    new THREE.Vector3(0.10, 1.552, 0.448),
    0.024, 0.018,
  ));
  pushBox(frameGeos, 0.26, 0.075, 0.022, 0.10, 1.525, 0.445);
  pushBox(geoChrome, 0.235, 0.058, 0.006, 0.10, 1.525, 0.432);
  for (const vx of [-0.34, 0.40]) {
    pushBox(frameGeos, 0.36, 0.014, 0.11, vx, 1.605, 0.445, 0.10);
  }
  // Espelho de cortesia no quebra-sol do passageiro.
  pushBox(geoChrome, 0.14, 0.006, 0.07, -0.34, 1.596, 0.445, 0.10);
  flush(frameGeos, mat(0x3a3f46, 0.9));

  // ---- Bancos só com assento baixo (sem encosto/apoio de
  // cabeça): nada atrás do olho para vazar no quadro ao olhar
  // para o lado, e trilhos fundidos. ----
  for (const sx of [-0.38, 0.38]) {
    pushBox(geoFabric, 0.46, 0.12, 0.50, sx, 0.58, -0.30);
    for (const side of [-1, 1]) {
      pushBox(geoFabric, 0.08, 0.15, 0.44, sx + side * 0.20, 0.61, -0.30, 0, 0, -side * 0.18);
      pushBox(geoDash, 0.04, 0.03, 0.52, sx + side * 0.17, 0.505, -0.30);
      // Refino 12: costura aparente do assento.
      for (let i = 0; i < 7; i++) {
        pushBox(geoStitch, 0.003, 0.003, 0.020, sx + side * 0.14, 0.643, -0.48 + i * 0.06);
      }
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
    // Refino 12: apoio de braço baixo, recesso da maçaneta
    // interna e costura do painel da porta — tudo abaixo de
    // 0,96 m, fora da linha de vista.
    pushBox(geoFabricDark, 0.07, 0.035, 0.52, side * 0.625, 0.815, -0.12);
    pushBox(geoFabricDark, 0.02, 0.05, 0.22, side * 0.642, 0.925, -0.42);
    for (let i = 0; i < 15; i++) {
      pushBox(geoStitch, 0.003, 0.003, 0.020, side * 0.643, 0.875, -0.62 + i * 0.06);
    }
  }

  // Fecha os acumuladores: um mesh por material.
  flush(geoDash, dashMat);
  flush(geoDashTop, dashTop);
  flush(geoFabricDark, fabricDark);
  flush(geoFabric, fabric);
  flush(geoChrome, chrome);
  flush(geoTrim, trimMat);
  flush(geoStitch, mat(0xc9a876, 0.85));

  // Refino 28: gotas/embaçamento só no plano do para-brisa do
  // cockpit. A casca externa some na câmera interior; este plano
  // transparente devolve o vidro molhado sem teto/pilar e sem
  // cobrir cluster/volante/mãos. Alpha tem teto baixo, bordas
  // mais molhadas e setor central limpo pelo limpador simulado.
  const windshieldRainMaterial = new THREE.ShaderMaterial({
    name: "windshield-rain28",
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uDroplet: { value: 0 },
      uFog: { value: 0 },
      uClear: { value: 0.72 },
      uWiperPhase: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uDroplet;
      uniform float uFog;
      uniform float uClear;
      uniform float uWiperPhase;
      varying vec2 vUv;
      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      void main() {
        vec2 p = vUv;
        float edge = smoothstep(0.18, 0.52, abs(p.x - 0.5)) * 0.72
          + smoothstep(0.34, 0.52, abs(p.y - 0.52)) * 0.28;
        vec2 grid = vec2(p.x * 34.0, p.y * 22.0 - uTime * 0.55);
        vec2 cell = floor(grid);
        vec2 local = fract(grid) - 0.5;
        float seed = hash(cell);
        float drop = smoothstep(0.34, 0.05, length(local))
          * step(0.58, seed);
        float streak = smoothstep(0.10, 0.0, abs(local.x))
          * smoothstep(0.48, 0.05, abs(local.y))
          * step(0.82, hash(cell + 19.0));
        float sweep = 0.5 + 0.42 * sin(uWiperPhase * 6.2831853);
        float cleared = smoothstep(0.34, 0.08, abs(p.x - sweep))
          * smoothstep(0.04, 0.28, p.y)
          * smoothstep(0.98, 0.72, p.y) * uClear;
        float alpha = uDroplet * (0.035 + edge * 0.16)
          + uDroplet * (drop * 0.20 + streak * 0.13)
          + uFog * (0.05 + edge * 0.16);
        alpha *= 1.0 - cleared * 0.86;
        alpha = min(alpha, 0.30);
        if (alpha < 0.003) discard;
        gl_FragColor = vec4(vec3(0.78, 0.88, 0.94), alpha);
        #include <colorspace_fragment>
      }
    `,
  });
  const windshieldRain = new THREE.Mesh(
    new THREE.PlaneGeometry(1.16, 0.72),
    windshieldRainMaterial,
  );
  windshieldRain.name = "windshield-rain28";
  windshieldRain.position.set(0, 1.28, 0.63);
  windshieldRain.rotation.x = -0.49;
  windshieldRain.renderOrder = 8;
  windshieldRain.frustumCulled = false;
  group.add(windshieldRain);

  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) { obj.castShadow = false; obj.receiveShadow = true; }
  });
  return { group, steeringWheel, hands, setSpeedKmh };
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
    name: "car-glass28",
    color: 0x1a2836, roughness: 0.07, metalness: 0.15,
    clearcoat: 1, clearcoatRoughness: 0.05,
    transparent: true, opacity: 0.55, depthWrite: false,
    side: THREE.DoubleSide,
  });
  const trim = mat(0x17191c, 0.6);
  const chrome = new THREE.MeshStandardMaterial({
    color: 0xd7dde3, roughness: 0.2, metalness: 0.92,
  });
  // Refino 12: detalhes estáticos novos acumulados por
  // material e fundidos antes das rodas (projetor/DRL,
  // setas, recessos, costuras, lábio/difusor, limpadores,
  // moldura/parafusos da placa) — 6 meshes no total.
  const trimGeos: THREE.BufferGeometry[] = [];
  const chromeGeos: THREE.BufferGeometry[] = [];
  const seamGeos: THREE.BufferGeometry[] = [];
  const paintGeos: THREE.BufferGeometry[] = [];
  const amberGeos: THREE.BufferGeometry[] = [];
  const lensGeos: THREE.BufferGeometry[] = [];
  const drlMat = new THREE.MeshStandardMaterial({
    color: 0xdfe9ee, emissive: 0xbfe2ff, emissiveIntensity: 0.7, roughness: 0.3,
  });
  const amberMat = new THREE.MeshStandardMaterial({
    color: 0xd98a2b, emissive: 0xb96a14, emissiveIntensity: 0.4, roughness: 0.3,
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
  const cabinGlass = profile([
    [0.86, 0.98], [0.22, 1.44], [-1.02, 1.465], [-1.68, 1.06],
    [-1.72, 0.99], [0.82, 0.96],
  ], 1.24, glass, 0.035);
  cabinGlass.name = "windshield-glass28";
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
  group.add(spoiler, brakeLight);
  // Refino 12: antena shark na cor da carroceria (antes
  // vareta) com junta escura na base, como no GLB.
  profile([
    [-0.80, 1.462], [-0.93, 1.528], [-1.05, 1.462],
  ], 0.030, paint, 0.008);
  trimGeos.push(placedGeo(
    new THREE.BoxGeometry(0.05, 0.012, 0.26), 0, 1.462, -0.925,
  ));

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
      // Refino 12: recesso escuro atrás da maçaneta e
      // fechadura na dianteira, como no GLB.
      trimGeos.push(placedGeo(
        new THREE.BoxGeometry(0.02, 0.052, 0.21), side * 0.740, 0.886, z,
      ));
      if (z === -0.14) {
        trimGeos.push(placedGeo(
          new THREE.CylinderGeometry(0.0075, 0.0075, 0.012, 10)
            .rotateZ(Math.PI / 2),
          side * 0.770, 0.886, z - 0.062,
        ));
      }
    }
    // Costura inferior das portas e saia pintada sobre a
    // soleira (Refino 12).
    seamGeos.push(placedGeo(
      new THREE.BoxGeometry(0.012, 0.012, 1.62), side * 0.744, 0.375, -0.24,
    ));
    paintGeos.push(placedGeo(
      new THREE.BoxGeometry(0.02, 0.03, 1.55), side * 0.740, 0.325, -0.12,
    ));
    const mirrorBase = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.09, 0.10), trim);
    mirrorBase.position.set(side * 0.72, 1.04, 0.58);
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 0.20), paint);
    mirror.position.set(side * 0.80, 1.07, 0.58);
    const mirrorGlass = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.115, 0.17), chrome);
    mirrorGlass.position.set(side * 0.80, 1.07, 0.472);
    group.add(mirrorBase, mirror, mirrorGlass);
    // Refino 12: seta genérica na face frontal e moldura
    // escura atrás do vidro do retrovisor.
    amberGeos.push(placedGeo(
      new THREE.BoxGeometry(0.07, 0.016, 0.012), side * 0.80, 1.03, 0.682,
    ));
    trimGeos.push(placedGeo(
      new THREE.BoxGeometry(0.085, 0.128, 0.010), side * 0.80, 1.07, 0.480,
    ));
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
    // Refino 12: projetor + refletor com anéis cromados,
    // lentes convexas e DRL segmentado, como no GLB.
    for (const [dx, r] of [[-0.10, 0.062], [0.11, 0.048]] as const) {
      const lx = side * 0.50 + dx;
      const lz = 1.828 - Math.abs(dx) * 0.28;
      chromeGeos.push(placedGeo(
        new THREE.TorusGeometry(r * 0.82, 0.008, 6, 20),
        lx, 0.765, lz, 0, -side * 0.30,
      ));
      chromeGeos.push(placedGeo(
        new THREE.CylinderGeometry(r * 0.45, r * 0.85, 0.04, 18, 1, true)
          .rotateX(Math.PI / 2),
        lx, 0.765, lz - 0.018, 0, -side * 0.30,
      ));
      lensGeos.push(placedGeo(
        new THREE.SphereGeometry(r * 0.62, 14, 10),
        lx, 0.765, lz + 0.004, 0, -side * 0.30, 0, 1, 1, 0.55,
      ));
    }
    for (let i = 0; i < 5; i++) {
      lensGeos.push(placedGeo(
        new THREE.BoxGeometry(0.068, 0.016, 0.014),
        side * 0.50 + (i - 2) * 0.082, 0.700, 1.815 - Math.abs(i - 2) * 0.012,
        0, -side * 0.30,
      ));
    }
    amberGeos.push(placedGeo(
      new THREE.BoxGeometry(0.16, 0.045, 0.02),
      side * 0.60, 0.705, 1.80, 0, -side * 0.30,
    ));
    // Neblina redondo em moldura preta no para-choque.
    const fogHousing = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.17, 0.05), trim);
    fogHousing.position.set(side * 0.55, 0.405, 1.845);
    fogHousing.rotation.y = -side * 0.18;
    const fog = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.035, 16), headLens);
    fog.rotation.x = Math.PI / 2;
    fog.position.set(side * 0.55, 0.405, 1.87);
    group.add(fogHousing, fog);
    chromeGeos.push(placedGeo(
      new THREE.TorusGeometry(0.052, 0.008, 6, 20), side * 0.55, 0.405, 1.888,
    ));
    // Lanterna traseira nas laterais, abraçando o canto.
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.20, 0.07), tailMat);
    tail.position.set(side * 0.52, 0.93, -1.815);
    tail.rotation.y = side * 0.22;
    const tailSide = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.17, 0.28), tailMat);
    tailSide.position.set(side * 0.735, 0.93, -1.76);
    const reflector = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.045, 0.03), tailMat);
    reflector.position.set(side * 0.50, 0.42, -1.87);
    group.add(tail, tailSide, reflector);
    // Refino 12: segmento de ré claro e filete cromado
    // interno da lanterna, como no GLB.
    lensGeos.push(placedGeo(
      new THREE.BoxGeometry(0.12, 0.07, 0.02),
      side * 0.42, 0.93, -1.852, 0, side * 0.22,
    ));
    chromeGeos.push(placedGeo(
      new THREE.BoxGeometry(0.40, 0.014, 0.015),
      side * 0.52, 1.008, -1.842, 0, side * 0.22,
    ));
    chromeGeos.push(placedGeo(
      new THREE.BoxGeometry(0.40, 0.010, 0.015),
      side * 0.52, 0.855, -1.842, 0, side * 0.22,
    ));
  }
  // Limpadores do para-brisa e da vigia traseira.
  for (const side of [-1, 1]) {
    const wiper = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.012, 0.52), trim);
    wiper.name = "wiper28";
    wiper.position.set(side * 0.34, 1.015, 0.83);
    wiper.rotation.set(0.72, side * 0.5, 0);
    group.add(wiper);
  }
  const rearWiper = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.012, 0.42), trim);
  rearWiper.position.set(0.22, 1.13, -1.70);
  rearWiper.rotation.set(-0.72, 0.9, 0);
  group.add(rearWiper);
  // Refino 12: pivôs e borrachas dos limpadores, costuras do
  // capô/tampa, tampa do tanque, lábio do para-choque e
  // aletas do difusor — fundidos nos acumuladores.
  for (const side of [-1, 1]) {
    trimGeos.push(placedGeo(
      new THREE.CylinderGeometry(0.016, 0.018, 0.022, 10),
      side * 0.34, 1.005, 0.845, 0.72,
    ));
    seamGeos.push(placedGeo(
      new THREE.BoxGeometry(0.012, 0.008, 0.86),
      side * 0.60, 0.925, 1.22, 0.188,
    ));
    seamGeos.push(placedGeo(
      new THREE.BoxGeometry(0.012, 0.008, 0.78),
      side * 0.58, 1.26, -1.35, -0.55,
    ));
  }
  trimGeos.push(placedGeo(
    new THREE.CylinderGeometry(0.015, 0.017, 0.020, 10),
    0.22, 1.12, -1.715, -0.72,
  ));
  seamGeos.push(placedGeo(
    new THREE.TorusGeometry(0.055, 0.006, 6, 20),
    0.745, 0.88, -1.28, 0, Math.PI / 2,
  ));
  trimGeos.push(placedGeo(
    new THREE.BoxGeometry(1.15, 0.04, 0.06), 0, 0.26, 1.83, 0.15,
  ));
  for (let i = 0; i < 4; i++) {
    trimGeos.push(placedGeo(
      new THREE.BoxGeometry(0.014, 0.09, 0.07),
      -0.30 + i * 0.20, 0.27, -1.875, -0.15,
    ));
  }

  const plateMat = new THREE.MeshStandardMaterial({ map: plateTexture(), roughness: 0.45 });
  const plateF = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.145, 0.02), plateMat);
  plateF.position.set(0, 0.565, 1.90);
  const plateR = plateF.clone();
  plateR.position.set(0, 0.60, -1.90);
  plateR.rotation.y = Math.PI;
  // Refino 12: moldura, parafusos e luz da placa traseira
  // (placa branca sem texto, como no GLB).
  for (const [py, pz] of [[0.565, 1.90], [0.60, -1.90]] as const) {
    trimGeos.push(placedGeo(
      new THREE.BoxGeometry(0.47, 0.165, 0.015), 0, py, pz - Math.sign(pz) * 0.008,
    ));
    for (const sx of [-0.17, 0.17]) {
      chromeGeos.push(placedGeo(
        new THREE.CylinderGeometry(0.008, 0.008, 0.010, 10).rotateX(Math.PI / 2),
        sx, py + 0.045, pz + Math.sign(pz) * 0.012,
      ));
    }
  }
  trimGeos.push(placedGeo(
    new THREE.BoxGeometry(0.16, 0.025, 0.02), 0, 0.705, -1.885,
  ));
  // Fecha os acumuladores do Refino 12: um mesh por material.
  group.add(
    fusedMesh(trimGeos, trim),
    fusedMesh(chromeGeos, chrome),
    fusedMesh(seamGeos, mat(0x5d0d10, 0.6)),
    fusedMesh(paintGeos, paint),
    fusedMesh(amberGeos, amberMat),
    fusedMesh(lensGeos, drlMat),
  );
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
    // Refino 12: porcas + tampa central cromados fundidos e
    // banda de rodagem com relevo + anel lateral + válvula
    // escuros fundidos — giram com a roda (filhos dela).
    // Blocos rentes ao raio externo (0,333): sem afundar.
    const nutGeos: THREE.BufferGeometry[] = [
      placedGeo(
        new THREE.CylinderGeometry(0.028, 0.028, 0.012, 16).rotateZ(Math.PI / 2),
        Math.sign(x) * 0.098, 0, 0,
      ),
    ];
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      nutGeos.push(placedGeo(
        new THREE.CylinderGeometry(0.011, 0.011, 0.02, 6).rotateZ(Math.PI / 2),
        Math.sign(x) * 0.098, Math.cos(a) * 0.032, Math.sin(a) * 0.032,
      ));
    }
    wheel.add(fusedMesh(nutGeos, chrome));
    const treadGeos: THREE.BufferGeometry[] = [
      placedGeo(
        new THREE.TorusGeometry(0.27, 0.006, 5, 24).rotateY(Math.PI / 2),
        Math.sign(x) * 0.078, 0, 0,
      ),
      placedGeo(
        new THREE.CylinderGeometry(0.0055, 0.0065, 0.034, 8),
        Math.sign(x) * 0.078, 0.188, 0.078, 0.4, 0, Math.sign(x) * 0.55,
      ),
    ];
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2;
      treadGeos.push(placedGeo(
        new THREE.BoxGeometry(0.13, 0.018, 0.055),
        0, Math.cos(a) * 0.324, Math.sin(a) * 0.324, a,
      ));
    }
    wheel.add(fusedMesh(treadGeos, mat(0x1d1f22, 0.95)));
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
    cockpitHands: cockpit.hands, setSpeedKmh: cockpit.setSpeedKmh,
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
let interactGuideEl: HTMLDivElement | null = null;
let interactGuideTimer = 0;
let lastInteractGuideAt = 0;
let lastInteractGuideText = "";
/**
 * Refino 11: guia chamavel direto pelo main (tecla E e botao).
 * Antes o feedback dependia de ler #prompt/#car-chip do DOM e
 * sumia quando o prompt estava visivel mas a acao nao acontecia
 * (desktop: E longe sem nenhuma resposta). Dedupe por texto/tempo
 * para main + listener antigo nao piscarem duas vezes.
 */
export function showInteractGuide(message: string): void {
  if (typeof document === "undefined") return;
  const now = performance.now();
  if (message === lastInteractGuideText && now - lastInteractGuideAt < 1200) {
    return;
  }
  lastInteractGuideText = message;
  lastInteractGuideAt = now;
  if (!interactGuideEl) {
    interactGuideEl = document.createElement("div");
    interactGuideEl.id = "interact-guide";
    interactGuideEl.setAttribute("role", "status");
    interactGuideEl.setAttribute("aria-live", "polite");
    interactGuideEl.setAttribute("aria-atomic", "true");
    interactGuideEl.hidden = true;
    document.body.appendChild(interactGuideEl);
  }
  interactGuideEl.textContent = message;
  interactGuideEl.hidden = false;
  window.clearTimeout(interactGuideTimer);
  interactGuideTimer = window.setTimeout(() => {
    if (interactGuideEl) interactGuideEl.hidden = true;
  }, 5200);
  const chip = document.querySelector<HTMLElement>("#car-chip");
  if (chip && chip.style.display !== "none") {
    chip.classList.add("guide-flash");
    window.setTimeout(() => chip.classList.remove("guide-flash"), 1700);
  }
}
export function installInteractGuidance(): void {
  if (interactGuidanceInstalled || typeof document === "undefined") return;
  const button = document.querySelector<HTMLButtonElement>("#btn-interact");
  if (!button) return;
  interactGuidanceInstalled = true;
  const show = showInteractGuide;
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
  // Acessibilidade barata: anuncia o atalho no próprio botão e
  // deixa fechar o guia com Esc (ele é só leitura, sem foco).
  button.setAttribute("aria-keyshortcuts", "E");
  button.addEventListener("click", maybeGuide);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && interactGuideEl &&
        !interactGuideEl.hidden) {
      interactGuideEl.hidden = true;
      window.clearTimeout(interactGuideTimer);
      return;
    }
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
 * Refino 55: saída de interior sinalizada e previsível. O prompt
 * sempre diz a tecla E e a distância real até a porta; E sai de
 * qualquer ponto, exceto junto ao balcão, onde o prompt diz que E
 * fala no balcão (e ainda mostra a distância da porta). Antes, longe
 * da porta o prompt não citava E e o botão "Sair · Nm" não saía.
 */
export function interiorExit55(
  doorDistM: number, atCounter: boolean, placeName: string,
): { prompt: string; button: string; action: "sair" | "balcao" } {
  const d = Math.max(1, Math.round(doorDistM));
  if (doorDistM < 4.5) {
    return {
      prompt: `E — sair de ${placeName} (porta a ${d} m)`,
      button: "Sair", action: "sair",
    };
  }
  if (atCounter) {
    return {
      prompt: `E — falar no balcão · porta de saída a ${d} m`,
      button: "Balcão", action: "balcao",
    };
  }
  return {
    prompt: `E — sair pela porta (faltam ${d} m)`,
    button: `Sair · ${d}m`, action: "sair",
  };
}

/**
 * Refino 55: ponto de câmera ao entrar, sempre DENTRO da planta.
 * Primeira passada é a busca do Refino 49/51 (anel 4,2–6,6 m,
 * atrás do avatar em relação ao foco); foco degenerado (atendente
 * em cima do spawn, Ribeira) usa foco efetivo para dentro da sala
 * em vez de vetar tudo. Sem candidato, segunda passada relaxada
 * (anel curto, folga menor, sem veto atrás/foco) — nunca o antigo
 * fallback fora da planta, atrás da parede da porta, que fazia a
 * porta cortar ~1/3 da tela.
 */
export function interiorCamera55(args: {
  polygon: Vec2[];
  player: { x: number; z: number };
  focal: { x: number; z: number };
  outward: Vec2;
  obstacleRects: InteriorObstacleRect[];
}): { x: number; z: number; dist: number; relaxed: boolean } | null {
  const { polygon, player, outward, obstacleRects } = args;
  const focal = Math.hypot(args.focal.x - player.x,
    args.focal.z - player.z) >= 2
    ? args.focal
    : { x: player.x - outward[0] * 4, z: player.z - outward[1] * 4 };
  const polyDist = (x: number, z: number): number => {
    let d = Infinity;
    for (let i = 0; i < polygon.length; i++) {
      const a = polygon[i], b = polygon[(i + 1) % polygon.length];
      const c = closestOnSegment(x, z, a[0], a[1], b[0], b[1]);
      d = Math.min(d, Math.sqrt(c.d2));
    }
    return d;
  };
  const segmentClear = (cx: number, cz: number, minClear: number) => {
    for (let ti = 1; ti < 10; ti++) {
      const tt = ti / 10;
      const sx = cx + (player.x - cx) * tt;
      const sz = cz + (player.z - cz) * tt;
      if (!pointInPolygon(sx, sz, polygon) ||
          polyDist(sx, sz) < minClear) return false;
    }
    return true;
  };
  const inObstacle = (cx: number, cz: number, pad: number) =>
    obstacleRects.some((r) => {
      const rx = cx - r.centerX, rz = cz - r.centerZ;
      return Math.abs(rx * r.ux + rz * r.uz) < r.halfU + pad &&
        Math.abs(rx * r.vx + rz * r.vz) < r.halfV + pad;
    });
  let best: { x: number; z: number; dist: number; score: number } | null =
    null;
  for (let ai = 0; ai < 24; ai++) {
    const ang = ai / 24 * Math.PI * 2;
    const dx = Math.sin(ang), dz = Math.cos(ang);
    for (const dist of [4.2, 4.8, 5.4, 6, 6.6]) {
      const cx = player.x + dx * dist, cz = player.z + dz * dist;
      if (!pointInPolygon(cx, cz, polygon)) continue;
      const clear = polyDist(cx, cz);
      const blocked = !segmentClear(cx, cz, 0.28) ||
        inObstacle(cx, cz, 0.35);
      const vx = focal.x - cx, vz = focal.z - cz;
      const vl = Math.hypot(vx, vz) || 1;
      const focalAlign = ((player.x - cx) / dist) * (vx / vl) +
        ((player.z - cz) / dist) * (vz / vl);
      const px = player.x - focal.x, pz = player.z - focal.z;
      const pl = Math.hypot(px, pz) || 1;
      const behind = dx * (px / pl) + dz * (pz / pl);
      const score = interiorFrameScore51({
        distM: dist, clearM: clear, focalAlign01: focalAlign,
        behindAlign01: behind, focalDistM: vl, blocked,
      });
      if (Number.isFinite(score) && (!best || score > best.score)) {
        best = { x: cx, z: cz, dist, score };
      }
    }
  }
  if (best) return { ...best, relaxed: false };
  // Planta pequena: anel curto dentro da planta, sem veto atrás.
  for (let ai = 0; ai < 24; ai++) {
    const ang = ai / 24 * Math.PI * 2;
    const dx = Math.sin(ang), dz = Math.cos(ang);
    for (const dist of [3.8, 3.2, 2.6, 2.0, 1.6]) {
      const cx = player.x + dx * dist, cz = player.z + dz * dist;
      if (!pointInPolygon(cx, cz, polygon)) continue;
      const clear = polyDist(cx, cz);
      if (clear < 0.35) continue;
      if (!segmentClear(cx, cz, 0.22) || inObstacle(cx, cz, 0.2)) {
        continue;
      }
      const vx = focal.x - cx, vz = focal.z - cz;
      const vl = Math.hypot(vx, vz) || 1;
      const focalAlign = ((player.x - cx) / dist) * (vx / vl) +
        ((player.z - cz) / dist) * (vz / vl);
      const score = dist * 10 + Math.min(clear, 2) * 20 +
        focalAlign * 30;
      if (!best || score > best.score) {
        best = { x: cx, z: cz, dist, score };
      }
    }
  }
  return best ? { ...best, relaxed: true } : null;
}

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
  // Refino 15: repartição pública elegível ganha interior
  // detalhado por tipologia (sem nome/marca de órgão) dentro da
  // planta real; o atendente genérico é o mesmo de antes.
  if (e.commerceInterior?.eligible && e.facade) {
    return buildCommerceInterior({
      type: e.commerceInterior.type,
      polygon: e.polygon,
      base: e.base,
      height: e.height,
      facade: e.facade,
      outward: e.outward,
      physics: e.physics,
      seed: e.building?.id ?? Math.round(e.facade[0] * 10 + e.facade[1]),
    }, () => createAvatar(attendantStyle51("publico"))); // Refino 51: nunca clone
  }
  if (e.publicInterior?.eligible && e.facade) {
    return buildPublicInterior({
      type: e.publicInterior.type,
      polygon: e.polygon,
      base: e.base,
      height: e.height,
      facade: e.facade,
      outward: e.outward,
      physics: e.physics,
      seed: e.building?.id ?? Math.round(e.facade[0] * 10 + e.facade[1]),
    }, () => createAvatar(attendantStyle51("publico"))); // Refino 51: nunca clone
  }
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

  const historicKind = e.historic?.eligible ? e.historic.kind : null;
  if (historicKind === "mercado-ribeira") {
    // Refino 19: bancas de artesanato genéricas (volumes coloridos
    // sem rótulo/produto/preço) + balcão de atendimento desativado.
    // Tipologia declarada dentro da planta real, sem banca real.
    const stallColors = [0xc94f7c, 0x2e9cca, 0xe3a82b, 0x5fa86b, 0xe07b39, 0x8e6bb8];
    let stallIndex = 0;
    for (const du of [-3.2, -0.4, 2.4]) {
      for (const dv of [-2.7, 2.7]) {
        box(du, dv, 1.5, 1.0, 2.2, 0x8a5a33); // banca
        box(du, dv, 1.3, 0.38, 2.0,
          stallColors[stallIndex++ % stallColors.length],
          floorY + 1.0); // volumes genéricos sem rótulo
        box(du, dv, 1.9, 0.1, 2.6,
          stallColors[stallIndex % stallColors.length],
          floorY + 2.15); // toldo genérico
      }
    }
    box(4.6, 0, 3.6, 1.08, 0.9, 0x6b4226); // balcão de atendimento
    box(4.6, 0, 3.6, 0.08, 1.0, 0xc9a35c, floorY + 1.08);
  } else if (historicKind === "amparo") {
    // Ateliê genérico: cavaletes lisos (sem obra/marca) + balcão.
    for (const [du, dv] of [[-2.8, -2.4], [-2.8, 2.4], [0, -2.6], [0, 2.6], [2.6, -2.4]] as const) {
      box(du, dv, 0.9, 1.5, 0.12, 0xf4efe3);
      box(du, dv, 0.12, 1.1, 0.7, 0x8a5a33);
    }
    box(4.4, 0, 3.2, 1.05, 0.9, 0x6b4226); // balcão
  } else if (e.kind === "igreja") {
    box(4.5, 0, 3.2, 1.15, 1.1, 0xffffff); // altar
    box(5.6, 0, 0.18, 2.6, 0.18, 0xe9b949); // cruz (haste)
    box(5.6, 0, 1.1, 0.18, 0.18, 0xe9b949, floorY + 1.7);
    for (const du of [-3.4, -1.6, 0.2, 2.0]) {
      box(du, -1.9, 2.6, 0.55, 0.55, 0x7a4a28); // bancos
      box(du, 1.9, 2.6, 0.55, 0.55, 0x7a4a28);
    }
    if (historicKind === "sao-bento" ||
        historicKind === "sao-francisco" ||
        historicKind === "alto-da-se") {
      // Balcão de atendimento ao visitante genérico perto da
      // porta, fora do corredor central da nave.
      box(-4.4, 2.9, 1.8, 1.05, 0.7, 0x6b4226);
      box(-4.4, 2.9, 1.8, 0.08, 0.8, 0xc9a35c, floorY + 1.05);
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
      box(du, dv, 0.52, 0.10, 0.52, 0x8a5a33, floorY + 0.42); // assento madeira Refino 51
      box(du - 0.28, dv, 0.52, 0.55, 0.08, 0x6b4226, floorY + 0.45); // encosto madeira
    }
  } else {
    // Refino 44: genérico não é caixa bege vazia — tapete,
    // balcão com tampo, espera, fila e estantes. (Refino 55:
    // sem planta de vaso — lia como defeito na sala.)
    box(0, 0, 4.6, 0.03, 6.4, 0x7a8aa0, floorY + 0.01);
    box(3.8, 0, 3.6, 1.05, 0.9, 0x5b6a80); // balcão de atendimento
    box(3.8, 0, 3.7, 0.08, 1.0, 0xc9a35c, floorY + 1.05);
    for (const [du, dv] of [[-2.6, -2], [-2.6, 2], [0.2, -2.4], [0.2, 2.4]] as const) {
      box(du, dv, 0.55, 0.10, 0.55, 0x8a5a33, floorY + 0.42); // assento madeira Refino 51
      box(du - 0.3, dv, 0.55, 0.55, 0.08, 0x6b4226, floorY + 0.45);
    }
    for (const dv of [-1.1, 1.1]) {
      box(1.8, dv, 0.09, 0.95, 0.09, 0x8a97a8); // poste de fila
    }
    box(5.2, -2.4, 1.8, 2.0, 0.45, 0x8a5a33);
    box(5.2, 2.4, 1.8, 2.0, 0.45, 0x8a5a33);
    // Refino 55: planta de vaso removida de vez do interior
    // (Prefeitura: vaso+esferas verdes a ~2,8 m do spawn, à
    // direita da sala, liam como defeito — não reduzir, tirar).
  }
  if (obstacles.length < 4) {
    // Refino 49: interior nunca vazio (Prefeitura/São Francisco/
    // Misericórdia) — balcão+espera compactos no centro útil,
    // margem fina, tipologia genérica sem marca/vínculo oficial.
    box(1.6, 0, 2.6, 1.05, 0.8, 0x24507e, floorY, 0.05);
    box(1.6, 0, 2.7, 0.08, 0.9, 0xc9a35c, floorY + 1.05, 0.05);
    box(-1.4, -1.4, 0.55, 0.10, 0.55, 0x8a5a33, floorY + 0.42, 0.05);
    box(-1.4, 1.4, 0.55, 0.10, 0.55, 0x8a5a33, floorY + 0.42, 0.05);
    box(-0.2, 0, 3.2, 0.03, 2.2, 0x7a8aa0, floorY + 0.01, 0.05);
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
  // Refino 51: uniforme saturado distinto do avatar (off-white/
  // cordão/barba são só do personagem principal).
  const attendantStyles: Record<InteriorKind, AvatarStyle> = {
    restaurante: attendantStyle51("restaurante"),
    loja: attendantStyle51("loja"),
    mercado: attendantStyle51("mercado"),
    publico: attendantStyle51("publico"),
    igreja: attendantStyle51("igreja"),
    generico: attendantStyle51("generico"),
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
  // Refino 19: todo interior genérico/histórico tem ponto de
  // interação no balcão/atendente (antes só comércio/repartição
  // elegíveis tinham; igreja/mercado genérico era clique morto).
  // Presença nasce DESATIVADA: sem aceite não há catálogo, preço,
  // pedido, ingresso, horário nem vínculo oficial afirmados.
  {
    const presenceKind: PresenceKind =
      historicKind === "sao-bento" || historicKind === "sao-francisco" ||
      historicKind === "alto-da-se" || e.kind === "igreja"
        ? "cultura"
        : historicKind === "amparo" ||
          historicKind === "mercado-ribeira" ? "comercio"
        : e.kind === "publico" ? "reparticao"
        : e.kind === "generico" ? "servico" : "comercio";
    const attendantGroup = (group.userData.attendant as
      Avatar | undefined)?.group;
    const [px, pz] = attendantGroup
      ? [attendantGroup.position.x, attendantGroup.position.z]
      : at(0, 0);
    group.userData.presence = initialPresence(presenceKind);
    group.userData.presencePoint = { x: px, z: pz, radius: 3.0 };
    group.userData.historicInterior = e.historic;
  }

  // Refino 50: foco do enquadramento (balcão/atendente) e spawn
  // junto à porta mirando o foco — câmera nasce vendo mobiliário,
  // não parede bege. Painéis coloridos genéricos na parede do
  // fundo (sem marca/texto) p/ nenhum interior ler vazio.
  {
    const att = (group.userData.attendant as Avatar | undefined)?.group;
    const [fx, fz] = att ? [att.position.x, att.position.z] : at(3.6, 0);
    group.userData.focalPoint = { x: fx, z: fz };
    // Refino 55: spawn nunca em cima do atendente/foco. Na planta
    // pequena da Ribeira (27,6 m²) o spawn escalado caía a 0,21 m
    // do atendente; o foco degenerado vetava toda câmera interna
    // (veto "atrás" do Refino 51) e o fallback punha a câmera fora
    // da planta, atrás da porta. Primeira passada exige ≥2 m do
    // foco; sem candidato, vale a ordem antiga junto à porta.
    // Candidatos fundos incluídos: âncora deslocada + escala
    // mínima (sU=0,28) comprimem o layout numa metade da planta
    // pequena, e só du≥3,2 afasta o spawn do atendente.
    const spawnCands = [[-4.6, 0], [-3.8, 0], [-3, 0], [-2.2, 0],
      [-1.2, 0], [0, 0], [1.2, 0], [2.2, 0], [3.2, 0],
      [4.2, 0]] as const;
    for (const minFocal of [2.0, 0]) {
      let placedSpawn = false;
      for (const [du, dv] of spawnCands) {
        if (!inside(du, dv, 0.3, 0.3, 0.2)) continue;
        const [sx2, sz2] = at(du, dv);
        if (Math.hypot(sx2 - fx, sz2 - fz) < minFocal) continue;
        group.userData.spawn = { x: sx2, z: sz2 };
        placedSpawn = true;
        break;
      }
      if (placedSpawn) break;
    }
    // Refino 51: quadros emoldurados contidos, não painéis
    // chapados gigantes (A56). Refino 56: quadros e letreiro
    // rentes à parede do fundo REAL (aresta da planta), nunca na
    // coordenada comprimida do layout: na planta pequena da
    // Ribeira a âncora deslocada + sU=0,28 punham du=5,58 no meio
    // da sala, entre a câmera de entrada e o avatar — os três
    // quadros escuros + letreiro cortavam 30–41% da tela no
    // retrato (raycast da frustum, tools/refino56_probe_c.ts).
    // Parede do fundo = aresta cujo meio avança mais em +u
    // (para dentro, longe da porta) com os cantos do conjunto
    // dentro da planta; sem aresta válida, sem quadro flutuando.
    const spawn56 = group.userData.spawn as
      { x: number; z: number } | undefined;
    interface DecorWall56 {
      mx: number; mz: number; tx: number; tz: number;
      ix: number; iz: number; len: number;
    }
    let decorWall: DecorWall56 | null = null;
    const wallCands: (DecorWall56 & { u: number })[] = [];
    for (let i = 0; i < e.polygon.length; i++) {
      const a = e.polygon[i], b = e.polygon[(i + 1) % e.polygon.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 1.4) continue;
      const [ox2, oz2] = edgeOutward(e.polygon, i);
      const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
      wallCands.push({
        mx, mz, tx: (b[0] - a[0]) / len, tz: (b[1] - a[1]) / len,
        ix: -ox2, iz: -oz2, len,
        u: (mx - cx) * ux + (mz - cz) * uz,
      });
    }
    wallCands.sort((p, q) => q.u - p.u || q.len - p.len);
    for (const cand of wallCands) {
      // Centro do conjunto a 0,34 m da aresta (parede interna a
      // 0,28 m): rente à parede, dentro da planta, cantos idem.
      const px = cand.mx + cand.ix * 0.34;
      const pz = cand.mz + cand.iz * 0.34;
      const half = Math.min(cand.len / 2 - 0.35, 2.2);
      if (half < 0.5) continue;
      const cornersOk = [-half, half].every((off) =>
        pointInPolygon(px + cand.tx * off, pz + cand.tz * off,
          e.polygon));
      if (!pointInPolygon(px, pz, e.polygon) || !cornersOk) continue;
      decorWall = cand;
      break;
    }
    group.userData.decorWall = decorWall;
    if (decorWall) {
      const w = decorWall;
      const yawWall = Math.atan2(w.ix, w.iz);
      const panelW = THREE.MathUtils.clamp(
        (w.len - 1.4) / 3, 0.45, 1.24);
      const gap = Math.max(0.18,
        Math.min(0.86, (w.len - 0.7 - 3 * panelW) / 2));
      const panelH = 0.92 * Math.min(1, panelW / 1.1);
      const panelColors = [0x7a8a6b, 0xb08a5a, 0x5a6e8a];
      panelColors.forEach((color, i) => {
        const off = (i - 1) * (panelW + gap);
        const px = w.mx + w.ix * 0.34 + w.tx * off;
        const pz = w.mz + w.iz * 0.34 + w.tz * off;
        // Quadro nunca colado no spawn (atrás do avatar, na
        // frente da câmera de entrada).
        if (spawn56 && Math.hypot(px - spawn56.x, pz - spawn56.z) < 1.1) {
          return;
        }
        const frame = new THREE.Mesh(
          new THREE.BoxGeometry(panelW, panelH, 0.06),
          mat(0x4a3a28, 0.85)); // moldura madeira
        frame.position.set(px, floorY + 1.42 + panelH / 2, pz);
        frame.rotation.y = yawWall;
        frame.receiveShadow = true;
        const inner = new THREE.Mesh(
          new THREE.BoxGeometry(panelW - 0.16, panelH - 0.14, 0.06),
          mat(color, 0.85));
        inner.position.set(px + w.ix * 0.045,
          floorY + 1.42 + panelH / 2, pz + w.iz * 0.045);
        inner.rotation.y = yawWall;
        inner.receiveShadow = true;
        group.add(frame, inner);
      });
      // Letreiro na mesma parede, acima dos quadros, rente a ela
      // e dimensionado pela aresta real.
      // Refino 51: letreiro mais baixo/menor, inteiro no quadro.
      const sign = createSign(e.place.name);
      let signScale = Math.min(
        0.82 * THREE.MathUtils.clamp(sV, 0.5, 1),
        (w.len - 0.6) / 3.4);
      if (wallH < 3.4) signScale *= 0.8;
      signScale = Math.max(signScale, 0.22);
      sign.scale.setScalar(signScale);
      sign.position.set(
        w.mx + w.ix * 0.36,
        floorY + Math.min(
          Math.max(wallH - 0.55, 2.62), wallH - 0.42, 2.95),
        w.mz + w.iz * 0.36);
      sign.rotation.y = yawWall;
      group.add(sign);
    }
    box(0, 0, 4.8, 0.03, 6.6, 0x51657e, floorY + 0.012, 0.05);
  }

  const [ccx, ccz] = at(0, 0);
  const lightX = pointInPolygon(ccx, ccz, e.polygon) ? ccx : cx;
  const lightZ = pointInPolygon(ccx, ccz, e.polygon) ? ccz : cz;
  const light = new THREE.PointLight(0xffe6b8, 85, 38, 1.6) // Refino 49: interior legível;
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
    // Refino 44: raio/escala contidos (cone gigante na via).
    const radius = THREE.MathUtils.clamp(camDist * 1.4, 170, 720);
    anchors.forEach((anchor, i) => {
      const d = Math.hypot(anchor.x - focus.x, anchor.z - focus.z);
      if (d > radius) {
        mesh.setMatrixAt(i, hidden);
        return;
      }
      visible++;
      const camD = Math.hypot(anchor.x - camera.position.x,
        anchor.z - camera.position.z);
      if (camD < 7) { mesh.setMatrixAt(i, hidden); return; }
      const s = THREE.MathUtils.clamp(camDist / 90, 0.26, 1.5) *
        THREE.MathUtils.clamp(d / 300, 0.7, 1.15);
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
