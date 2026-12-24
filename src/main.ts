import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import "./style.css";
import { buildBuildings, type Building, type Road } from "./buildings";
import {
  buildStreets, buildVegetation, buildStreetLights, createSky,
} from "./streets";
import {
  CollisionWorld, buildEnterables, buildDoorMarkers, buildInterior,
  buildPins, createAvatar, createCar, createSign, disposeGroup,
  pointInPolygon, GROUP_COLORS, GROUP_LABELS,
  type Avatar, type Enterable,
} from "./gameplay";
import { loadCarModel, loadHeroModel } from "./models";

type Vec2 = [number, number];
type Vec3 = [number, number, number];

interface Area { name: string | null; kind: string; base: number; polygon: Vec2[] }
interface Place {
  id?: string; name: string; category?: string; group?: string;
  x: number; y: number; z: number; lat: number; lon: number;
  phone?: string; website?: string; openingHours?: string;
  address?: string; brand?: string; operator?: string; unnamed?: boolean;
}
interface World {
  meta: {
    title: string; bbox: number[];
    origin: { lat: number; lon: number };
    attribution: string[];
    stats: { buildings: number; roads: number; areas: number; pois: number; namedRoads: number };
  };
  terrain: {
    grid: number; minX: number; maxX: number; minZ: number; maxZ: number;
    heights: number[];
  };
  buildings: Building[]; roads: Road[]; areas: Area[];
  pois: Place[]; landmarks: Place[];
}

const canvas = document.querySelector<HTMLCanvasElement>("#scene")!;
const labelsEl = document.querySelector<HTMLDivElement>("#labels")!;
const loadingEl = document.querySelector<HTMLDivElement>("#loading")!;
const statsEl = document.querySelector<HTMLParagraphElement>("#stats")!;
const streetEl = document.querySelector<HTMLElement>("#street")!;
const coordsEl = document.querySelector<HTMLSpanElement>("#coords")!;
const attributionEl = document.querySelector<HTMLElement>("#attribution")!;

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
const coarsePointer = window.matchMedia("(pointer: coarse)").matches;
const shotMode = new URLSearchParams(window.location.search).has("shot");
renderer.setPixelRatio(shotMode ? 0.65 : Math.min(window.devicePixelRatio, coarsePointer ? 1.5 : 1.75));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = !shotMode;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.04;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xcfeaf2);
// Ambiente neutro via PMREM só para reflexos (vidros, pintura, cromados):
// intensidade baixa para não lavar a luz do sol nem a cidade.
{
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.18;
  pmrem.dispose();
}
// Haze litoral leve (dossiê): ar limpo no sítio, azulado só na
// distância (Recife/horizonte), casado com o horizonte do céu.
scene.fog = new THREE.Fog(0xc7dee8, 400, 2800);

const camera = new THREE.PerspectiveCamera(
  55, window.innerWidth / window.innerHeight, 0.5, 8000,
);
camera.position.set(-260, 260, 420);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.maxPolarAngle = Math.PI * 0.495;
controls.minDistance = 8;
controls.maxDistance = 2600;
controls.target.set(0, 35, 80);

// Hemisfério contido: sombra azulada sem lavar o contraste do sol.
scene.add(new THREE.HemisphereLight(0xbfe3f2, 0x8a7a63, 0.75));
// Sol da manhã vindo do mar (leste), como em Olinda.
const SUN_DIRECTION = new THREE.Vector3(0.78, 0.82, -0.38).normalize();
scene.add(createSky(SUN_DIRECTION));
const sun = new THREE.DirectionalLight(0xfff1d6, 3.35);
sun.castShadow = true;
// Sombra nítida só ao redor da câmera: a caixa de sombra acompanha o
// alvo (ver animate) em vez de cobrir o mapa inteiro borrada.
const shadowSize = coarsePointer ? 1024 : 2048;
sun.shadow.mapSize.set(shadowSize, shadowSize);
// Caixa de ~220 m seguindo o jogador: texel ~4x menor que os
// 600 m antigos, sombra dura de ladeira sem custo extra.
sun.shadow.camera.left = -110; sun.shadow.camera.right = 110;
sun.shadow.camera.top = 110; sun.shadow.camera.bottom = -110;
sun.shadow.camera.near = 50;
sun.shadow.camera.far = 1800;
sun.shadow.bias = -0.0002;
sun.shadow.normalBias = 0.12;
scene.add(sun);
scene.add(sun.target);

function buildTerrain(world: World): THREE.Mesh {
  const t = world.terrain;
  const width = t.maxX - t.minX;
  const depth = t.maxZ - t.minZ;
  const geometry = new THREE.PlaneGeometry(width, depth, t.grid - 1, t.grid - 1);
  geometry.rotateX(-Math.PI / 2);
  const position = geometry.attributes.position;
  const colors = new Float32Array(position.count * 3);
  const sand = new THREE.Color(0xdcc9a0);
  const grass = new THREE.Color(0x7f9a5e);
  const urban = new THREE.Color(0xb3a892);
  const hill = new THREE.Color(0x6f8f57);
  const centerX = (t.minX + t.maxX) / 2;
  const centerZ = (t.minZ + t.maxZ) / 2;

  for (let i = 0; i < position.count; i++) {
    const h = t.heights[i];
    position.setXYZ(
      i,
      position.getX(i) + centerX,
      h,
      position.getZ(i) + centerZ,
    );
    let color: THREE.Color;
    if (h < 1.2) color = sand;
    else if (h > 38) color = hill.clone().lerp(grass, 0.35);
    else color = urban.clone().lerp(grass, Math.min(0.38, h / 65));
    colors.set([color.r, color.g, color.b], i * 3);
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const grain = groundGrainTexture();
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 1,
      map: grain.map, bumpMap: grain.bump, bumpScale: 0.3,
    }),
  );
  mesh.receiveShadow = true;
  return mesh;
}

/** Grão de terra/grama procedural sobre o terreno e as áreas. */
function groundGrainTexture(): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#efede8";
  ctx.fillRect(0, 0, size, size);
  let seed = 4242;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 30; i++) {
    const x = random() * size, y = random() * size, r = 26 + random() * 110;
    const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, i % 2 ? "rgba(140,132,104,0.20)" : "rgba(255,255,248,0.16)");
    grad.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  for (let i = 0; i < 16000; i++) {
    const shade = 185 + Math.floor(random() * 65);
    ctx.fillStyle = `rgba(${shade},${shade - 4},${shade - 16},0.6)`;
    ctx.fillRect(random() * size, random() * size, 2, 2);
  }
  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(240, 240);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const bump = new THREE.CanvasTexture(canvas);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(240, 240);
  return { map, bump };
}

/**
 * Áreas (parques, mata, praia, quadras...) subdivididas em grade de
 * 6 m recortada pelo polígono real, seguindo o terreno a +0,28 m.
 * Antes era uma ShapeGeometry só com altura nos vértices do OSM:
 * numa ladeira a placa cortava o morro e afundava/flutuava metros.
 * Cada tipo tem um deslocamento de milímetros (0,26–0,30 m) para
 * áreas sobrepostas (quadra dentro do parque, piscina no jardim)
 * não brigarem em z-fighting; água é plano na base da área.
 */
function buildAreas(
  world: World,
  heightAt: (x: number, z: number) => number,
): THREE.Group {
  const group = new THREE.Group();
  const palette: Record<string, THREE.Color> = {
    park: new THREE.Color(0x5f8a4c), garden: new THREE.Color(0x6c9857),
    wood: new THREE.Color(0x496f42), forest: new THREE.Color(0x496f42),
    grass: new THREE.Color(0x7fa35f), beach: new THREE.Color(0xe2d0a2),
    water: new THREE.Color(0x4d8fae), pitch: new THREE.Color(0x5d9455),
    cemetery: new THREE.Color(0x7d9470), swimming_pool: new THREE.Color(0x4f9dbd),
    nature_reserve: new THREE.Color(0x4a7a45),
    tree_row: new THREE.Color(0x5d8a4e),
  };
  // Ordem de empilhamento: o mais específico fica por cima.
  const stackRank: Record<string, number> = {
    wood: 0, forest: 0, nature_reserve: 1, grass: 2, park: 3,
    cemetery: 4, beach: 5, garden: 6, tree_row: 7, pitch: 8,
    swimming_pool: 9,
  };
  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (const area of world.areas) {
    const color = palette[area.kind];
    if (!color || area.polygon.length < 3) continue;
    const lift = 0.26 + (stackRank[area.kind] ?? 3) * 0.004;
    // Vértices compartilhados dentro da área (normais suaves).
    const cache = new Map<string, number>();
    const vertexAt = (x: number, z: number, y: number): number => {
      const key = `${x.toFixed(3)},${z.toFixed(3)}`;
      let index = cache.get(key);
      if (index === undefined) {
        index = positions.length / 3;
        cache.set(key, index);
        positions.push(x, y, z);
        colors.push(color.r, color.g, color.b);
        uvs.push(x, z);
      }
      return index;
    };
    // Leque de triângulos com normal para cima (+y): no plano xz
    // isso pede área assinada negativa; inverte se vier ao contrário.
    const addFan = (points: Vec2[], yAt: (x: number, z: number) => number): void => {
      if (points.length < 3) return;
      let twiceArea = 0;
      for (let i = 0; i < points.length; i++) {
        const p = points[i];
        const q = points[(i + 1) % points.length];
        twiceArea += p[0] * q[1] - q[0] * p[1];
      }
      const ordered = twiceArea > 0 ? [...points].reverse() : points;
      const ids = ordered.map(([x, z]) => vertexAt(x, z, yAt(x, z)));
      for (let i = 1; i < ids.length - 1; i++) {
        indices.push(ids[0], ids[i], ids[i + 1]);
      }
    };

    if (area.kind === "water") {
      // Água é plano na base da área, não acompanha a ladeira.
      const contour = area.polygon.map(([x, z]) => new THREE.Vector2(x, z));
      const faces = THREE.ShapeUtils.triangulateShape(contour, []);
      let twiceArea = 0;
      for (let i = 0; i < area.polygon.length; i++) {
        const p = area.polygon[i];
        const q = area.polygon[(i + 1) % area.polygon.length];
        twiceArea += p[0] * q[1] - q[0] * p[1];
      }
      for (const face of faces) {
        const ids = face.map((i) => {
          const [x, z] = area.polygon[i];
          return vertexAt(x, z, area.base + 0.02);
        });
        if (twiceArea > 0) indices.push(ids[0], ids[2], ids[1]);
        else indices.push(ids[0], ids[1], ids[2]);
      }
      continue;
    }

    const cell = 6;
    const xs = area.polygon.map((p) => p[0]);
    const zs = area.polygon.map((p) => p[1]);
    const minX = Math.floor(Math.min(...xs) / cell) * cell;
    const maxX = Math.max(...xs);
    const minZ = Math.floor(Math.min(...zs) / cell) * cell;
    const maxZ = Math.max(...zs);
    const edges: [Vec2, Vec2][] = area.polygon.map((p, i) => [
      p, area.polygon[(i + 1) % area.polygon.length],
    ]);
    const yAt = (x: number, z: number): number => heightAt(x, z) + lift;
    // Recorte de Sutherland–Hodgman do polígono contra a célula.
    const clipToCell = (x0: number, z0: number): Vec2[] => {
      let poly = area.polygon;
      const clips: [(p: Vec2) => boolean, (a: Vec2, b: Vec2) => Vec2][] = [
        [(p) => p[0] >= x0, (a, b) => {
          const t = (x0 - a[0]) / (b[0] - a[0] || 1);
          return [x0, a[1] + (b[1] - a[1]) * t];
        }],
        [(p) => p[0] <= x0 + cell, (a, b) => {
          const t = (x0 + cell - a[0]) / (b[0] - a[0] || 1);
          return [x0 + cell, a[1] + (b[1] - a[1]) * t];
        }],
        [(p) => p[1] >= z0, (a, b) => {
          const t = (z0 - a[1]) / (b[1] - a[1] || 1);
          return [a[0] + (b[0] - a[0]) * t, z0];
        }],
        [(p) => p[1] <= z0 + cell, (a, b) => {
          const t = (z0 + cell - a[1]) / (b[1] - a[1] || 1);
          return [a[0] + (b[0] - a[0]) * t, z0 + cell];
        }],
      ];
      for (const [inside, intersect] of clips) {
        const next: Vec2[] = [];
        for (let i = 0; i < poly.length; i++) {
          const current = poly[i];
          const previous = poly[(i + poly.length - 1) % poly.length];
          const currentIn = inside(current);
          const previousIn = inside(previous);
          if (currentIn && !previousIn) next.push(intersect(previous, current));
          if (currentIn) next.push(current);
          else if (previousIn) next.push(intersect(previous, current));
        }
        poly = next;
        if (!poly.length) break;
      }
      return poly;
    };

    for (let z0 = minZ; z0 < maxZ; z0 += cell) {
      // Arestas que podem cruzar esta faixa de células.
      const rowEdges = edges.filter(([a, b]) =>
        Math.min(a[1], b[1]) <= z0 + cell && Math.max(a[1], b[1]) >= z0);
      for (let x0 = minX; x0 < maxX; x0 += cell) {
        const boundary = rowEdges.some(([a, b]) =>
          Math.min(a[0], b[0]) <= x0 + cell && Math.max(a[0], b[0]) >= x0);
        if (boundary) {
          addFan(clipToCell(x0, z0), yAt);
        } else if (pointInPolygon(x0 + cell / 2, z0 + cell / 2, area.polygon)) {
          addFan(
            [[x0, z0], [x0 + cell, z0], [x0 + cell, z0 + cell], [x0, z0 + cell]],
            yAt,
          );
        }
      }
    }
  }

  if (indices.length) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const grain = groundGrainTexture();
    grain.map.repeat.set(0.14, 0.14);
    grain.bump.repeat.set(0.14, 0.14);
    const mesh = new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({
        vertexColors: true, roughness: 1,
        map: grain.map, bumpMap: grain.bump, bumpScale: 0.25,
      }),
    );
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  // Mar a leste. O relevo real define onde a terra termina.
  const ocean = new THREE.Mesh(
    new THREE.PlaneGeometry(7000, 7000),
    new THREE.MeshStandardMaterial({
      color: 0x2a7ea6, transparent: true, opacity: 0.9,
      roughness: 0.12, metalness: 0.05,
    }),
  );
  ocean.rotation.x = -Math.PI / 2;
  ocean.position.set(1800, 0.25, 0);
  group.add(ocean);
  return group;
}

async function main(): Promise<void> {
  const response = await fetch("/data/olinda-sitio-historico.json");
  if (!response.ok) throw new Error(`Dados do mundo: HTTP ${response.status}`);
  const world = (await response.json()) as World;
  const t = world.terrain;

  const heightAt = (x: number, z: number): number => {
    const fx = THREE.MathUtils.clamp((x - t.minX) / (t.maxX - t.minX), 0, 1) * (t.grid - 1);
    const fy = THREE.MathUtils.clamp((z - t.minZ) / (t.maxZ - t.minZ), 0, 1) * (t.grid - 1);
    const x0 = Math.min(t.grid - 2, Math.floor(fx));
    const y0 = Math.min(t.grid - 2, Math.floor(fy));
    const dx = fx - x0, dy = fy - y0;
    const i = y0 * t.grid + x0;
    return (
      t.heights[i] * (1 - dx) * (1 - dy) + t.heights[i + 1] * dx * (1 - dy) +
      t.heights[i + t.grid] * (1 - dx) * dy + t.heights[i + t.grid + 1] * dx * dy
    );
  };

  // Superfície pisável: o terreno cru fica 0,34 m abaixo da pista,
  // 0,48 m abaixo da calçada e 0,28 m abaixo das áreas — sem isso
  // pés e rodas afundam nessas alturas. A classificação aproxima a
  // fita real de streets.ts pela distância ao eixo da via (meia-pista
  // e calçada nominais por classe) e pelo polígono das áreas; vale a
  // superfície mais alta desenhada no ponto (calçada > pista > área).
  const PEDESTRIAN_KINDS = new Set(["footway", "path", "steps", "pedestrian", "cycleway"]);
  const MAJOR_KINDS = new Set([
    "primary", "primary_link", "secondary", "secondary_link",
    "tertiary", "trunk", "trunk_link", "busway",
  ]);
  interface SurfaceSegment {
    ax: number; az: number; bx: number; bz: number;
    half: number; walk: number; name: string | null; pedestrian: boolean;
  }
  const surfaceSegments: SurfaceSegment[] = [];
  const surfaceGrid = new Map<string, number[]>();
  const SURFACE_CELL = 24;
  for (const road of world.roads) {
    const half = road.width / 2;
    const walk = PEDESTRIAN_KINDS.has(road.kind) || road.kind === "service"
      ? 0
      : MAJOR_KINDS.has(road.kind) ? 2.3 : 1.5;
    for (let i = 0; i < road.points.length - 1; i++) {
      const a = road.points[i];
      const b = road.points[i + 1];
      const index = surfaceSegments.length;
      surfaceSegments.push({
        ax: a[0], az: a[2], bx: b[0], bz: b[2], half, walk,
        name: road.name, pedestrian: PEDESTRIAN_KINDS.has(road.kind),
      });
      const pad = half + walk + 0.5;
      for (let cx = Math.floor((Math.min(a[0], b[0]) - pad) / SURFACE_CELL);
           cx <= Math.floor((Math.max(a[0], b[0]) + pad) / SURFACE_CELL); cx++) {
        for (let cz = Math.floor((Math.min(a[2], b[2]) - pad) / SURFACE_CELL);
             cz <= Math.floor((Math.max(a[2], b[2]) + pad) / SURFACE_CELL); cz++) {
          const key = `${cx},${cz}`;
          const list = surfaceGrid.get(key) ?? [];
          list.push(index);
          surfaceGrid.set(key, list);
        }
      }
    }
  }
  const AREA_KINDS = new Set([
    "park", "garden", "wood", "forest", "grass", "beach", "water",
    "pitch", "cemetery", "swimming_pool", "nature_reserve", "tree_row",
  ]);
  const surfaceAreas = world.areas
    .filter((area) => AREA_KINDS.has(area.kind))
    .map((area) => ({
      area,
      minX: Math.min(...area.polygon.map((p) => p[0])),
      maxX: Math.max(...area.polygon.map((p) => p[0])),
      minZ: Math.min(...area.polygon.map((p) => p[1])),
      maxZ: Math.max(...area.polygon.map((p) => p[1])),
    }));
  const segmentDistance2 = (
    x: number, z: number, s: SurfaceSegment,
  ): number => {
    const dx = s.bx - s.ax;
    const dz = s.bz - s.az;
    const len2 = dx * dx + dz * dz || 1;
    const tt = THREE.MathUtils.clamp(((x - s.ax) * dx + (z - s.az) * dz) / len2, 0, 1);
    return (x - (s.ax + dx * tt)) ** 2 + (z - (s.az + dz * tt)) ** 2;
  };
  const surfaceY = (x: number, z: number): number => {
    const ground = heightAt(x, z);
    let lift = 0;
    const key = `${Math.floor(x / SURFACE_CELL)},${Math.floor(z / SURFACE_CELL)}`;
    for (const index of surfaceGrid.get(key) ?? []) {
      const s = surfaceSegments[index];
      const reach = s.half + s.walk;
      const d2 = segmentDistance2(x, z, s);
      if (d2 <= s.half * s.half) lift = Math.max(lift, 0.34);
      else if (s.walk > 0 && d2 <= reach * reach) lift = Math.max(lift, 0.48);
      if (lift >= 0.48) return ground + lift;
    }
    if (lift > 0) return ground + lift;
    for (const { area, minX, maxX, minZ, maxZ } of surfaceAreas) {
      if (x < minX || x > maxX || z < minZ || z > maxZ) continue;
      if (!pointInPolygon(x, z, area.polygon)) continue;
      if (area.kind === "water") return area.base + 0.02;
      lift = Math.max(lift, 0.28);
    }
    return ground + lift;
  };

  scene.add(buildTerrain(world));
  scene.add(buildAreas(world, heightAt));
  scene.add(buildStreets(world.roads, heightAt, world.buildings));
  scene.add(buildBuildings(world.buildings, world.roads, heightAt));
  scene.add(buildVegetation(world.areas, heightAt, world.buildings, world.roads));
  scene.add(buildStreetLights(world.roads, heightAt, world.buildings));

  // Fase 3: avatar, colisão com prédios reais, portas e veículo.
  const start = world.landmarks.find((p) => p.name === "Quatro Cantos") ?? world.landmarks[0];
  const collision = new CollisionWorld(world.buildings);
  const enterables = buildEnterables(
    [...world.pois, ...world.landmarks.map((l) => ({ ...l, landmark: true }))], collision, world.roads, heightAt,
  );
  scene.add(buildDoorMarkers(enterables));

  // Fase 4: pinos de todos os pontos comerciais/públicos por grupo.
  const pins = buildPins(world.pois, { enterables });
  scene.add(pins.mesh);
  let showPins = true;
  let pinsVisible = 0;

  const avatar = createAvatar({ hero: true });
  const player = avatar.group;
  scene.add(player);

  const car = createCar();
  // Yaw primeiro, depois pitch/roll da ladeira: sem YXZ a inclinação
  // gira junto com a direção e o carro entorta nas curvas em morro.
  car.group.rotation.order = "YXZ";

  // Colisão do carro como OBB aproximada por dois círculos r=0,85 m
  // em z=±0,95 m locais. O círculo único r=1,65 de antes deixava a
  // frente penetrar 0,24 m na parede e criava parede invisível de
  // 0,84 m nas laterais.
  const carCircle = new THREE.Vector3();
  const resolveCarCollision = (): boolean => {
    const yaw = car.group.rotation.y;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    let hit = false;
    for (let pass = 0; pass < 3; pass++) {
      let moved = false;
      for (const localZ of [0.95, -0.95]) {
        carCircle.set(
          car.group.position.x + fx * localZ,
          car.group.position.y,
          car.group.position.z + fz * localZ,
        );
        const beforeX = carCircle.x;
        const beforeZ = carCircle.z;
        if (collision.resolve(carCircle, 0.85)) {
          car.group.position.x += carCircle.x - beforeX;
          car.group.position.z += carCircle.z - beforeZ;
          hit = moved = true;
        }
      }
      if (!moved) break;
    }
    return hit;
  };

  // Assenta o carro nas quatro rodas: altura, pitch e roll plenos a
  // partir da superfície nos contatos (eixos do modelo: frente
  // z=+1,10, traseira z=-1,35, bitola 1,31 m). Sem os fatores de
  // atenuação antigos (0,85/0,7), que deixavam roda flutuando.
  const settleCarOnWheels = (snap: boolean, dt = 0): void => {
    const yaw = car.group.rotation.y;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const rx = fz, rz = -fx; // eixo local +x (esquerda) no mundo
    const contact = (localX: number, localZ: number): number => surfaceY(
      car.group.position.x + rx * localX + fx * localZ,
      car.group.position.z + rz * localX + fz * localZ,
    );
    const frontLeft = contact(0.655, 1.10);
    const frontRight = contact(-0.655, 1.10);
    const rearLeft = contact(0.655, -1.35);
    const rearRight = contact(-0.655, -1.35);
    const front = (frontLeft + frontRight) / 2;
    const rear = (rearLeft + rearRight) / 2;
    const left = (frontLeft + rearLeft) / 2;
    const right = (frontRight + rearRight) / 2;
    const targetY = rear + (front - rear) * (1.35 / 2.45);
    const targetPitch = -Math.atan2(front - rear, 2.45);
    const targetRoll = Math.atan2(left - right, 1.31);
    if (snap) {
      car.group.position.y = targetY;
      car.group.rotation.x = targetPitch;
      car.group.rotation.z = targetRoll;
    } else {
      const k = Math.min(1, dt * 10);
      car.group.position.y += (targetY - car.group.position.y) * k;
      car.group.rotation.x += (targetPitch - car.group.rotation.x) * k;
      car.group.rotation.z += (targetRoll - car.group.rotation.z) * k;
    }
  };

  // Avatar andando também colide com o carro estacionado (mesmos
  // dois círculos + raio do avatar), em vez de atravessar a lataria.
  const resolvePlayerVsCar = (): void => {
    const yaw = car.group.rotation.y;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    for (const localZ of [0.95, -0.95]) {
      const cx = car.group.position.x + fx * localZ;
      const cz = car.group.position.z + fz * localZ;
      let dx = player.position.x - cx;
      let dz = player.position.z - cz;
      const dist = Math.hypot(dx, dz);
      const minDist = 0.85 + 0.45;
      if (dist >= minDist) continue;
      if (dist < 0.001) { dx = fz; dz = -fx; }
      else { dx /= dist; dz /= dist; }
      player.position.x = cx + dx * minDist;
      player.position.z = cz + dz * minDist;
    }
  };

  // Carro estacionado perto dos Quatro Cantos: segmento de via de
  // veículos mais próximo do ponto-alvo, yaw alinhado à rua e
  // deslocado para a faixa da direita do sentido de marcha.
  {
    const targetX = start.x + 16;
    const targetZ = start.z + 12;
    let best: SurfaceSegment | null = null;
    let bestD2 = Infinity;
    let projX = targetX, projZ = targetZ;
    for (const s of surfaceSegments) {
      if (s.pedestrian) continue;
      const dx = s.bx - s.ax;
      const dz = s.bz - s.az;
      if (dx * dx + dz * dz < 64) continue; // segmento curto demais p/ alinhar
      const d2 = segmentDistance2(targetX, targetZ, s);
      if (d2 >= bestD2) continue;
      const len2 = dx * dx + dz * dz || 1;
      const tt = THREE.MathUtils.clamp(
        ((targetX - s.ax) * dx + (targetZ - s.az) * dz) / len2, 0, 1,
      );
      best = s;
      bestD2 = d2;
      projX = s.ax + dx * tt;
      projZ = s.az + dz * tt;
    }
    if (best) {
      let dirX = best.bx - best.ax;
      let dirZ = best.bz - best.az;
      const len = Math.hypot(dirX, dirZ) || 1;
      dirX /= len; dirZ /= len;
      // Frente voltada para o lado dos Quatro Cantos ao longo da rua.
      if (dirX * (start.x - projX) + dirZ * (start.z - projZ) < 0) {
        dirX = -dirX; dirZ = -dirZ;
      }
      const lane = Math.min(best.half * 0.45, 1.7, Math.max(0, best.half - 0.95));
      // Direita do sentido de marcha (frente +z local, direita = -x).
      const rightX = -dirZ;
      const rightZ = dirX;
      car.group.position.set(projX + rightX * lane, 0, projZ + rightZ * lane);
      car.group.rotation.y = Math.atan2(dirX, dirZ);
    } else {
      car.group.position.set(start.x + 14, 0, start.z + 10);
    }
    resolveCarCollision();
    settleCarOnWheels(true);
  }
  scene.add(car.group);

  player.position.set(start.x, surfaceY(start.x, start.z), start.z);
  collision.resolve(player.position, 0.45);
  resolvePlayerVsCar();
  player.position.y = surfaceY(player.position.x, player.position.z);
  // Modelos 3D reais (GLB CC0 customizados); procedural é o fallback.
  loadHeroModel(avatar).catch((error: unknown) => {
    console.warn("[Olinda] GLB do avatar falhou; mantendo o procedural.", error);
  });
  loadCarModel(car).catch((error: unknown) => {
    console.warn("[Olinda] GLB do carro falhou; mantendo o procedural.", error);
  });
  const carSign = createSign("🚗 Seu carro");
  carSign.scale.setScalar(0.72);
  // Placa sempre legível: não é ocluída por casarão/morro (o chip
  // do HUD cobre o caso fora do quadro). renderOrder alto p/
  // desenhar por cima de vidros/pinos transparentes.
  const carSignMat = carSign.material as THREE.MeshBasicMaterial;
  carSignMat.depthTest = false;
  carSignMat.depthWrite = false;
  carSign.renderOrder = 999;
  carSign.frustumCulled = false;
  scene.add(carSign);
  // Chip do HUD com distância/direção do carro (criado aqui p/
  // não mexer no index.html; estilo em style.css #car-chip).
  const carChip = document.createElement("div");
  carChip.id = "car-chip";
  carChip.setAttribute("role", "status");
  const carChipArrow = document.createElement("span");
  carChipArrow.id = "car-chip-arrow";
  carChipArrow.textContent = "↑";
  const carChipText = document.createElement("span");
  carChip.append(carChipArrow, carChipText);
  document.body.appendChild(carChip);
  let lastCarChipUpdate = 0;

  const stats = world.meta.stats;
  statsEl.textContent =
    `${stats.buildings.toLocaleString("pt-BR")} construções · ` +
    `${stats.roads.toLocaleString("pt-BR")} trechos de via · ` +
    `${stats.namedRoads} ruas nomeadas · ${stats.pois} pontos reais`;
  // Atribuição completa no desktop; no mobile, versão curta legível
  // (texto completo continua no title).
  const fullAttribution = world.meta.attribution.join(" · ")
    + " · Modelos do avatar e do carro: Mint (CC0), customizados";
  attributionEl.title = fullAttribution;
  const attributionQuery = window.matchMedia("(max-width: 760px)");
  const applyAttribution = (): void => {
    attributionEl.textContent = attributionQuery.matches
      ? "© OpenStreetMap contributors (ODbL) · PE3D/APAC — LiDAR (MDT e MDE-MDT) · Terrain Tiles (SRTM/GMTED2010/ETOPO1)"
      : fullAttribution;
  };
  applyAttribution();
  attributionQuery.addEventListener("change", applyAttribution);

  // Rótulos dos pontos de referência, logo acima do telhado
  // aproximado do prédio do ponto (antes era place.y+18 fixo: alto
  // demais nos mercados, dentro da torre nas igrejas).
  let showLabels = true;
  const labelItems = world.landmarks.map((place) => {
    const el = document.createElement("div");
    el.className = "label";
    el.textContent = place.name;
    labelsEl.appendChild(el);
    const building = collision.buildingAt(place.x, place.z) ??
      collision.nearestBuilding(place.x, place.z, 18);
    const roofY = building
      ? Math.max(place.y, building.base + building.height)
      : place.y + 9;
    return { place, el, labelY: roofY + 2.5 };
  });

  // Estado de jogo (Fase 3).
  type Mode = "andar" | "voar" | "carro";
  let mode: Mode = "andar";
  let camYaw = Math.PI * 0.75;
  let camPitch = 0.32;
  let camDist = 11;
  let velY = 0;
  let grounded = true;
  let carSpeed = 0;
  let carSteer = 0;
  // Visão do carro: externa (terceira pessoa) ou interior (primeira
  // pessoa no banco do motorista), alternada com C ou botão Câmera.
  let carCam: "externa" | "interior" = "externa";
  let lookYaw = 0;
  let lookPitch = 0;
  let inside: Enterable | null = null;
  let interiorGroup: THREE.Group | null = null;
  let attendant: Avatar | null = null;
  let runToggle = false;

  const modeButton = document.querySelector<HTMLButtonElement>("#mode")!;
  const promptEl = document.querySelector<HTMLDivElement>("#prompt")!;
  const speedEl = document.querySelector<HTMLDivElement>("#speed")!;
  const interactButton = document.querySelector<HTMLButtonElement>("#btn-interact")!;
  const cameraButton = document.querySelector<HTMLButtonElement>("#btn-camera")!;
  const cameraPanelButton = document.querySelector<HTMLButtonElement>("#camera-toggle")!;
  const updateCameraButtons = (): void => {
    const label = carCam === "interior" ? "Câmera: interior" : "Câmera: externa";
    cameraButton.textContent = carCam === "interior" ? "Interior" : "Câmera";
    cameraButton.classList.toggle("active", carCam === "interior");
    cameraPanelButton.textContent = label;
    if (mode === "carro") {
      modeButton.textContent = `Modo: carro · ${carCam}`;
    }
  };
  // Braços do cockpit (no volante) só fazem sentido na câmera
  // interior: de fora viram braços flutuando num carro vazio. São
  // localizados por userData/nome quando o modelo os expõe; o cache
  // é refeito quando o GLB substitui o cockpit procedural.
  let cockpitArmCache: { root: THREE.Object3D; arms: THREE.Object3D[] } | null = null;
  const updateCockpitArms = (): void => {
    if (!cockpitArmCache || cockpitArmCache.root !== car.cockpit) {
      const arms: THREE.Object3D[] = [];
      const hands = (car as { cockpitHands?: THREE.Object3D }).cockpitHands;
      // Só aceita se ainda estiver na árvore do carro (o GLB troca o
      // cockpit e a referência antiga fica órfã).
      if (hands) {
        let node: THREE.Object3D | null = hands;
        while (node && node !== car.group) node = node.parent;
        if (node === car.group) arms.push(hands);
      }
      // Grupo das mãos é filho do volante em buildCockpit.
      for (const child of car.steeringWheel.children) {
        if (child instanceof THREE.Group && !arms.includes(child)) {
          arms.push(child);
        }
      }
      const declared = (car.cockpit.userData as { arms?: unknown }).arms;
      if (Array.isArray(declared)) {
        for (const item of declared) {
          if (item instanceof THREE.Object3D) arms.push(item);
        }
      }
      car.cockpit.traverse((obj) => {
        const data = obj.userData as Record<string, unknown>;
        if (
          (data.cockpitArm || data.arm || data.isArm || data.driverArm ||
            /(cockpit.*arm|driver.*arm|bra[cç]o|\barm\b|hand|m[aã]o)/i.test(obj.name)) &&
          !arms.includes(obj)
        ) {
          arms.push(obj);
        }
      });
      cockpitArmCache = { root: car.cockpit, arms };
    }
    const visible = mode === "carro" && carCam === "interior";
    // Cockpit inteiro só na câmera interior: de fora (andar ou
    // terceira pessoa) painel/bancos/braços não vazam pelo vidro.
    car.cockpit.visible = visible;
    for (const arm of cockpitArmCache.arms) arm.visible = visible;
  };
  // FOV do interior mais aberto (62° desktop, 70° retrato):
  // com 55° o volante/mãos caíam na borda inferior, atrás dos
  // chips do HUD, e os mostradores não cabiam na abertura do aro.
  const applyCarCamProjection = (): void => {
    camera.near = carCam === "interior" ? 0.08 : 0.5;
    camera.fov = carCam === "interior"
      ? (camera.aspect < 1 ? 70 : 62)
      : 55;
    camera.updateProjectionMatrix();
  };
  const toggleCarCam = (): void => {
    if (mode !== "carro") return;
    carCam = carCam === "interior" ? "externa" : "interior";
    // Painel/volante ficam a menos de 0,5 m do olho do motorista.
    applyCarCamProjection();
    lookYaw = 0;
    lookPitch = 0;
    updateCameraButtons();
    updateCockpitArms();
  };
  cameraButton.addEventListener("click", () => toggleCarCam());
  cameraPanelButton.addEventListener("click", () => toggleCarCam());

  // HUD mobile: painel de busca/opções recolhível (desktop sempre visível via CSS).
  const panelToggle = document.querySelector<HTMLButtonElement>("#panel-toggle")!;
  const helpDetails = document.querySelector<HTMLDetailsElement>("#help-details")!;
  const smallScreen = window.matchMedia("(max-width: 760px)");
  const setPanelOpen = (open: boolean): void => {
    document.body.classList.toggle("panel-open", open);
    panelToggle.setAttribute("aria-expanded", String(open));
  };
  panelToggle.addEventListener("click", () => {
    const open = !document.body.classList.contains("panel-open");
    setPanelOpen(open);
    if (open) document.querySelector<HTMLInputElement>("#search")!.focus();
  });
  document.querySelector<HTMLButtonElement>("#panel-close")!
    .addEventListener("click", () => setPanelOpen(false));
  const applyHelpDefault = (): void => { helpDetails.open = !smallScreen.matches; };
  applyHelpDefault();
  smallScreen.addEventListener("change", () => {
    applyHelpDefault();
    if (!smallScreen.matches) setPanelOpen(false);
  });

  // Enterable correspondente a um ponto (por id, ou mesmo nome/
  // coordenada): o teleporte pousa na porta, não dentro do prédio.
  const enterableForPlace = (place: Place): Enterable | null => {
    const normalize = (name: string): string =>
      name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const candidate = (place.id
      ? enterables.find((e) => e.place.id === place.id)
      : undefined) ?? enterables.find((e) =>
      Math.hypot(e.place.x - place.x, e.place.z - place.z) < 1.5 &&
      (e.place.name === place.name || place.name.startsWith(e.place.name)),
    );
    if (!candidate) return null;
    // POI com categoria é um ponto atendido: pousa na porta.
    // Landmark sem categoria só pousa na porta se o prédio associado
    // for ele mesmo (Igreja do Carmo, mercados...); praça/mirante
    // (Quatro Cantos, Alto da Sé) pousa no próprio ponto.
    if (place.category) return candidate;
    const buildingName = candidate.building?.name;
    if (!buildingName) return null;
    const a = normalize(place.name);
    const b = normalize(buildingName);
    return a.includes(b) || b.includes(a) ? candidate : null;
  };

  // Distância segura da câmera de terceira pessoa: maior distância
  // (até `wanted`) em que o segmento foco→câmera não atravessa
  // prédio/telhado nem terreno. Amostragem fina (0,35 m) com margem
  // lateral de 0,45 m, para o frustum não raspar a parede — a
  // amostragem grossa anterior (1,5 m a partir de d=2) deixava a
  // câmera nascer dentro do telhado no spawn/teleporte.
  const safeCameraDist = (
    focus: THREE.Vector3, dir: THREE.Vector3, wanted: number,
    margin = 0.9,
  ): number => {
    const step = 0.35;
    const sideX = -dir.z, sideZ = dir.x;
    const sideLen = Math.hypot(sideX, sideZ) || 1;
    for (let d = step; d <= wanted; d += step) {
      const px = focus.x + dir.x * d;
      const py = focus.y + dir.y * d;
      const pz = focus.z + dir.z * d;
      if (py < surfaceY(px, pz) + 0.45) {
        return Math.max(1.1, d - step - 0.3);
      }
      // Margem lateral padrão 0,9 m (era 0,45): com 0,45 o eixo
      // passava livre mas a parede da esquina, colada ao frustum,
      // ocupava o terço esquerdo da tela no spawn.
      for (const lateral of [0, -margin / 2, margin / 2, -margin, margin]) {
        const hit = collision.buildingAt(
          px + (sideX / sideLen) * lateral,
          pz + (sideZ / sideLen) * lateral,
        );
        // Margem de 0,6 m acima do topo: telhado inclinado passa
        // da altura nominal do footprint.
        if (hit && py < hit.base + hit.height + 0.6) {
          return Math.max(1.1, d - step - 0.3);
        }
      }
    }
    return wanted;
  };

  const flyTo = (place: Place, distance = 16, _height = 0, yawDegrees?: number): void => {
    if (inside) exitInterior();
    if (mode === "carro") exitCar();
    mode = "andar";
    modeButton.textContent = "Modo: andar";
    controls.enabled = false;
    const enterable = enterableForPlace(place);
    if (enterable) {
      // Na calçada, de frente para a porta; câmera atrás, para fora.
      player.position.set(
        enterable.door.x + enterable.outward[0] * 2.2, 0,
        enterable.door.z + enterable.outward[1] * 2.2,
      );
      if (yawDegrees === undefined) {
        camYaw = Math.atan2(enterable.outward[0], enterable.outward[1]);
      }
      camDist = THREE.MathUtils.clamp(Math.min(distance, 20), 5, 60);
    } else {
      player.position.set(place.x, 0, place.z);
      camDist = THREE.MathUtils.clamp(distance, 5, 60);
    }
    collision.resolve(player.position, 0.45);
    resolvePlayerVsCar();
    player.position.y = surfaceY(player.position.x, player.position.z);
    velY = 0;
    grounded = true;
    if (yawDegrees !== undefined) camYaw = THREE.MathUtils.degToRad(yawDegrees);
    player.rotation.y = Math.atan2(-Math.sin(camYaw), -Math.cos(camYaw));
    // Teleporte: câmera já nasce atrás do avatar (sem voo de
    // convergência) e fora de prédio/telhado: encurta a distância
    // até o segmento foco→câmera ficar livre.
    const focus = player.position.clone();
    focus.y += 1.75;
    const dir = new THREE.Vector3(
      Math.sin(camYaw) * Math.cos(camPitch),
      Math.sin(camPitch),
      Math.cos(camYaw) * Math.cos(camPitch),
    );
    camera.position.copy(focus)
      .addScaledVector(dir, safeCameraDist(focus, dir, camDist));
    const cameraFloor = surfaceY(camera.position.x, camera.position.z) + 0.7;
    if (camera.position.y < cameraFloor) camera.position.y = cameraFloor;
    camera.lookAt(player.position.x, player.position.y + 1.75, player.position.z);
    streetEl.textContent = place.name;
  };

  const nav = document.querySelector<HTMLElement>("#landmarks")!;
  for (const place of world.landmarks) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = place.name;
    button.addEventListener("click", () => flyTo(place));
    nav.appendChild(button);
  }

  // Busca por pontos reais e ruas nomeadas.
  const searchable = new Map<string, Place>();
  for (const poi of world.pois) {
    // Sem nome no OSM se repete ("Restaurante (sem nome…)"): a busca
    // desambigua pelo endereço/coordenada em vez de sobrescrever.
    let label = poi.name;
    if (searchable.has(label.toLowerCase())) {
      label = `${poi.name} — ${poi.address ?? `${poi.lat.toFixed(4)}, ${poi.lon.toFixed(4)}`}`;
    }
    searchable.set(label.toLowerCase(), { ...poi, name: label });
  }
  for (const road of world.roads) {
    if (!road.name || searchable.has(road.name.toLowerCase())) continue;
    const mid = road.points[Math.floor(road.points.length / 2)];
    searchable.set(road.name.toLowerCase(), {
      name: road.name, x: mid[0], y: mid[1], z: mid[2], lat: 0, lon: 0,
    });
  }
  const datalist = document.querySelector<HTMLDataListElement>("#places")!;
  [...searchable.values()]
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"))
    .forEach((place) => {
      const option = document.createElement("option");
      option.value = place.name;
      datalist.appendChild(option);
    });
  const search = document.querySelector<HTMLInputElement>("#search")!;
  search.addEventListener("change", () => {
    const place = searchable.get(search.value.trim().toLowerCase());
    if (place) {
      flyTo(place, 110, 70);
      if (smallScreen.matches) setPanelOpen(false);
    }
  });

  modeButton.addEventListener("click", () => toggleFly());
  document.querySelector<HTMLButtonElement>("#top")!
    .addEventListener("click", () => {
      if (mode !== "voar") toggleFly();
      controls.target.copy(player.position);
      camera.position.set(player.position.x, player.position.y + 900, player.position.z + 1);
    });
  const labelsButton = document.querySelector<HTMLButtonElement>("#labels-toggle")!;
  labelsButton.addEventListener("click", () => {
    showLabels = !showLabels;
    labelsButton.textContent = `Rótulos: ${showLabels ? "sim" : "não"}`;
    labelsEl.style.display = showLabels ? "block" : "none";
  });


  const legendEl = document.querySelector<HTMLDivElement>("#pins-legend")!;
  for (const [group, label] of Object.entries(GROUP_LABELS)) {
    const count = world.pois.filter((poi) => poi.group === group).length;
    if (!count) continue;
    const item = document.createElement("span");
    const dot = document.createElement("i");
    dot.style.background = `#${(GROUP_COLORS[group] ?? 0x5b6a80).toString(16).padStart(6, "0")}`;
    item.append(dot, document.createTextNode(`${label} ${count}`));
    legendEl.appendChild(item);
  }
  const pinsButton = document.querySelector<HTMLButtonElement>("#pins-toggle")!;
  pinsButton.addEventListener("click", () => {
    showPins = !showPins;
    pinsButton.textContent = `Pontos: ${showPins ? "sim" : "não"}`;
    legendEl.style.display = showPins ? "flex" : "none";
  });

  // Painel do ponto: status de ativação e contato público do OSM.
  const pointPanel = document.querySelector<HTMLElement>("#point-panel")!;
  const pointNote = document.querySelector<HTMLParagraphElement>("#point-note")!;
  document.querySelector<HTMLButtonElement>("#point-close")!
    .addEventListener("click", () => { pointPanel.hidden = true; });
  document.querySelector<HTMLButtonElement>("#point-activate")!
    .addEventListener("click", () => {
      // Placeholder documentado (docs/PARCEIROS.md): nada é enviado.
      pointNote.hidden = false;
      pointNote.textContent =
        "O cadastro de parceiros abre em breve. Quando abrir, o " +
        "responsável pelo ponto ativa aqui, cadastra catálogo/serviços " +
        "e escolhe o atendente: agente de IA ou humano em home office. " +
        "Nenhum dado foi enviado agora.";
    });
  const showPointPanel = (place: Place): void => {
    document.querySelector<HTMLElement>("#point-group")!.textContent =
      GROUP_LABELS[place.group ?? ""] ?? "Ponto";
    document.querySelector<HTMLElement>("#point-name")!.textContent = place.name;
    document.querySelector<HTMLElement>("#point-status")!.textContent =
      "● Ainda não ativado";
    const details = document.querySelector<HTMLUListElement>("#point-details")!;
    details.replaceChildren();
    const rows: [string, string | undefined][] = [
      ["Endereço", place.address],
      ["Telefone (público no mapa)", place.phone],
      ["Site", place.website],
      ["Horário", place.openingHours],
      ["Operador", place.operator],
    ];
    for (const [label, value] of rows) {
      if (!value) continue;
      const li = document.createElement("li");
      li.textContent = `${label}: ${value}`;
      details.appendChild(li);
    }
    if (place.unnamed) {
      const li = document.createElement("li");
      li.textContent = "Sem nome no mapa aberto — identificar em campo.";
      details.appendChild(li);
    }
    document.querySelector<HTMLElement>("#point-attendant")!.textContent =
      "O atendente virtual já está no balcão. Ao ativar o ponto, ele " +
      "passa a atender de verdade: agente de IA ou humano em home office.";
    pointNote.hidden = true;
    pointPanel.hidden = false;
  };

  // --- Interações: entrar/sair de prédios e do carro ---
  // Linha de vista até a porta/carro: sem ela o prompt de entrar
  // aparecia através da parede, do outro lado do prédio. Usa método
  // do CollisionWorld se ele existir; senão amostra buildingAt ao
  // longo do segmento (ignorando as pontas junto ao avatar/porta).
  const hasLineOfSight = (
    x1: number, z1: number, x2: number, z2: number,
  ): boolean => {
    const api = collision as unknown as Record<string, unknown>;
    for (const name of ["hasLineOfSight", "lineOfSight", "isVisible", "canSee"]) {
      const fn = api[name];
      if (typeof fn !== "function") continue;
      try {
        const result = (fn as (...args: number[]) => unknown)
          .call(collision, x1, z1, x2, z2);
        if (typeof result === "boolean") return result;
      } catch { /* cai para a amostragem */ }
    }
    for (const name of ["segmentBlocked", "isBlocked", "raycastBlocked"]) {
      const fn = api[name];
      if (typeof fn !== "function") continue;
      try {
        const result = (fn as (...args: number[]) => unknown)
          .call(collision, x1, z1, x2, z2);
        if (typeof result === "boolean") return !result;
      } catch { /* cai para a amostragem */ }
    }
    const dist = Math.hypot(x2 - x1, z2 - z1);
    const steps = Math.max(1, Math.ceil(dist / 0.6));
    for (let i = 1; i < steps; i++) {
      const tt = i / steps;
      if (dist * tt < 0.5 || dist * (1 - tt) < 0.8) continue;
      if (collision.buildingAt(x1 + (x2 - x1) * tt, z1 + (z2 - z1) * tt)) {
        return false;
      }
    }
    return true;
  };
  const nearestEnterable = (): Enterable | null => {
    let best: Enterable | null = null;
    let bestD = 4.2;
    for (const e of enterables) {
      const d = Math.hypot(e.door.x - player.position.x, e.door.z - player.position.z);
      if (d >= bestD) continue;
      if (!hasLineOfSight(player.position.x, player.position.z, e.door.x, e.door.z)) {
        continue;
      }
      bestD = d;
      best = e;
    }
    return best;
  };
  const nearCar = (): boolean =>
    Math.hypot(car.group.position.x - player.position.x,
      car.group.position.z - player.position.z) < 4.5 &&
    hasLineOfSight(
      player.position.x, player.position.z,
      car.group.position.x, car.group.position.z,
    );

  // Colisão com os móveis do interior, se o grupo expuser os
  // obstáculos (userData.obstacleRects orientados, ou AABBs em
  // userData.aabbs/obstacles/furnitureAABBs). Círculo do avatar
  // r=0,45 m empurrado para fora de cada retângulo.
  const resolveInteriorFurniture = (): void => {
    if (!interiorGroup) return;
    const data = interiorGroup.userData as Record<string, unknown>;
    const radius = 0.45;
    const rects = data.obstacleRects;
    if (Array.isArray(rects) && rects.length) {
      for (const item of rects) {
        const r = item as {
          centerX: number; centerZ: number; halfU: number; halfV: number;
          ux: number; uz: number; vx: number; vz: number;
          minY?: number; maxY?: number;
        };
        if (r.maxY !== undefined && player.position.y > r.maxY - 0.05) continue;
        if (r.minY !== undefined && r.minY > player.position.y + 1.7) continue;
        const relX = player.position.x - r.centerX;
        const relZ = player.position.z - r.centerZ;
        const du = relX * r.ux + relZ * r.uz;
        const dv = relX * r.vx + relZ * r.vz;
        const cu = THREE.MathUtils.clamp(du, -r.halfU, r.halfU);
        const cv = THREE.MathUtils.clamp(dv, -r.halfV, r.halfV);
        if (cu === du && cv === dv) {
          // Centro dentro do móvel: sai pelo lado mais próximo.
          const penU = r.halfU - Math.abs(du);
          const penV = r.halfV - Math.abs(dv);
          if (penU < penV) {
            const push = (penU + radius) * (du >= 0 ? 1 : -1);
            player.position.x += r.ux * push;
            player.position.z += r.uz * push;
          } else {
            const push = (penV + radius) * (dv >= 0 ? 1 : -1);
            player.position.x += r.vx * push;
            player.position.z += r.vz * push;
          }
          continue;
        }
        const closestX = r.centerX + r.ux * cu + r.vx * cv;
        const closestZ = r.centerZ + r.uz * cu + r.vz * cv;
        let dx = player.position.x - closestX;
        let dz = player.position.z - closestZ;
        const dist = Math.hypot(dx, dz);
        if (dist >= radius || dist < 0.0001) continue;
        dx /= dist; dz /= dist;
        player.position.x = closestX + dx * radius;
        player.position.z = closestZ + dz * radius;
      }
      return;
    }
    const aabbs = data.aabbs ?? data.obstacles ?? data.furnitureAABBs;
    if (!Array.isArray(aabbs)) return;
    for (const item of aabbs) {
      let minX = NaN, maxX = NaN, minZ = NaN, maxZ = NaN;
      let minY: number | undefined;
      let maxY: number | undefined;
      if (Array.isArray(item) && item.length >= 4) {
        [minX, minZ, maxX, maxZ] = item as number[];
      } else if (item && typeof item === "object") {
        const box = item as {
          min?: { x: number; y?: number; z: number };
          max?: { x: number; y?: number; z: number };
          minX?: number; maxX?: number; minZ?: number; maxZ?: number;
          minY?: number; maxY?: number;
        };
        if (box.min && box.max) {
          minX = box.min.x; maxX = box.max.x;
          minZ = box.min.z; maxZ = box.max.z;
          minY = box.min.y; maxY = box.max.y;
        } else {
          minX = box.minX ?? NaN; maxX = box.maxX ?? NaN;
          minZ = box.minZ ?? NaN; maxZ = box.maxZ ?? NaN;
          minY = box.minY; maxY = box.maxY;
        }
      }
      if (![minX, maxX, minZ, maxZ].every(Number.isFinite)) continue;
      if (maxY !== undefined && player.position.y > maxY - 0.05) continue;
      if (minY !== undefined && minY > player.position.y + 1.7) continue;
      const closestX = THREE.MathUtils.clamp(player.position.x, minX, maxX);
      const closestZ = THREE.MathUtils.clamp(player.position.z, minZ, maxZ);
      let dx = player.position.x - closestX;
      let dz = player.position.z - closestZ;
      const dist = Math.hypot(dx, dz);
      if (dist >= radius) continue;
      if (dist < 0.0001) {
        // Dentro da caixa: sai pelo lado de menor penetração.
        const pens: [number, number, number][] = [
          [player.position.x - minX, -1, 0],
          [maxX - player.position.x, 1, 0],
          [player.position.z - minZ, 0, -1],
          [maxZ - player.position.z, 0, 1],
        ];
        pens.sort((a, b) => a[0] - b[0]);
        player.position.x += pens[0][1] * (pens[0][0] + radius);
        player.position.z += pens[0][2] * (pens[0][0] + radius);
        continue;
      }
      dx /= dist; dz /= dist;
      player.position.x = closestX + dx * radius;
      player.position.z = closestZ + dz * radius;
    }
  };

  function enterInterior(e: Enterable): void {
    inside = e;
    interiorGroup = buildInterior(e);
    attendant = (interiorGroup.userData.attendant as Avatar | undefined) ?? null;
    scene.add(interiorGroup);
    showPointPanel(e.place as Place);
    const [ox, oz] = e.outward;
    player.position.set(
      e.door.x - ox * 6.5, e.base + 0.16, e.door.z - oz * 6.5,
    );
    collision.resolveInside(player.position, e.polygon, 0.9);
    player.rotation.y = Math.atan2(-ox, -oz);
    camYaw = Math.atan2(ox, oz);
    camDist = 6; camPitch = 0.22;
    // Interior: parede/móvel a menos de 0,5 m da câmera não pode sumir.
    camera.near = 0.08;
    camera.updateProjectionMatrix();
    velY = 0;
    streetEl.textContent = e.place.name;
  }
  function exitInterior(): void {
    if (!inside) return;
    const e = inside;
    inside = null;
    attendant = null;
    pointPanel.hidden = true;
    if (interiorGroup) { scene.remove(interiorGroup); disposeGroup(interiorGroup); interiorGroup = null; }
    player.position.set(
      e.door.x + e.outward[0] * 1.6, 0, e.door.z + e.outward[1] * 1.6,
    );
    collision.resolve(player.position, 0.45, e.building?.id);
    resolvePlayerVsCar();
    player.position.y = surfaceY(player.position.x, player.position.z);
    // Câmera para fora do prédio (offset no sentido da porta), em
    // vez de nascer dentro da parede atrás do avatar.
    camYaw = Math.atan2(e.outward[0], e.outward[1]);
    camDist = Math.max(camDist, 7);
    player.rotation.y = Math.atan2(e.outward[0], e.outward[1]);
    camera.near = 0.5;
    camera.updateProjectionMatrix();
  }
  function enterCar(): void {
    mode = "carro";
    player.visible = false;
    carSpeed = 0;
    camDist = Math.max(camDist, 13);
    speedEl.style.display = "block";
    updateCameraButtons();
    updateCockpitArms();
  }
  function exitCar(): void {
    mode = "andar";
    const side = new THREE.Vector3(1, 0, 0)
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), car.group.rotation.y);
    player.position.copy(car.group.position).addScaledVector(side, 2.2);
    collision.resolve(player.position, 0.45);
    resolvePlayerVsCar();
    player.position.y = surfaceY(player.position.x, player.position.z);
    player.visible = true;
    carSpeed = 0;
    carCam = "externa";
    applyCarCamProjection(); // restaura near e FOV externos
    modeButton.textContent = "Modo: andar";
    speedEl.style.display = "none";
    updateCameraButtons();
    updateCockpitArms();
  }
  function toggleFly(): void {
    if (mode === "voar") {
      mode = "andar";
      controls.enabled = false;
      modeButton.textContent = "Modo: andar";
    } else {
      if (mode === "carro") exitCar();
      mode = "voar";
      controls.enabled = true;
      controls.target.copy(player.position).y += 3;
      modeButton.textContent = "Modo: voar";
    }
  }
  function interact(): void {
    if (mode === "carro") { exitCar(); return; }
    if (mode !== "andar") return;
    if (inside) {
      const d = Math.hypot(inside.door.x - player.position.x,
        inside.door.z - player.position.z);
      if (d < 4.5) exitInterior();
      return;
    }
    const e = nearestEnterable();
    if (e && (!nearCar() ||
        Math.hypot(e.door.x - player.position.x, e.door.z - player.position.z) <
        Math.hypot(car.group.position.x - player.position.x,
          car.group.position.z - player.position.z))) {
      enterInterior(e);
    } else if (nearCar()) {
      enterCar();
    }
  }

  // Câmera de terceira pessoa: arrastar gira, roda/pinça aproxima.
  const camPointers = new Map<number, { x: number; y: number }>();
  let pinchDist = 0;
  renderer.domElement.addEventListener("pointerdown", (event) => {
    if (mode === "voar") return;
    camPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  });
  renderer.domElement.addEventListener("pointermove", (event) => {
    const prev = camPointers.get(event.pointerId);
    if (!prev || mode === "voar") return;
    camPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (camPointers.size === 2) {
      const [a, b] = [...camPointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchDist > 0) {
        camDist = THREE.MathUtils.clamp(camDist * (pinchDist / d), 3.5, 60);
      }
      pinchDist = d;
      return;
    }
    if (mode === "carro" && carCam === "interior") {
      lookYaw = THREE.MathUtils.clamp(
        lookYaw - (event.clientX - prev.x) * 0.004, -1.15, 1.15,
      );
      lookPitch = THREE.MathUtils.clamp(
        lookPitch - (event.clientY - prev.y) * 0.003, -0.42, 0.38,
      );
      return;
    }
    camYaw -= (event.clientX - prev.x) * 0.0052;
    camPitch = THREE.MathUtils.clamp(
      camPitch + (event.clientY - prev.y) * 0.004, -0.08, 1.25,
    );
  });
  const endCamPointer = (event: PointerEvent): void => {
    camPointers.delete(event.pointerId);
    if (camPointers.size < 2) pinchDist = 0;
  };
  renderer.domElement.addEventListener("pointerup", endCamPointer);
  renderer.domElement.addEventListener("pointercancel", endCamPointer);
  renderer.domElement.addEventListener("wheel", (event) => {
    if (mode === "voar") return;
    event.preventDefault();
    camDist = THREE.MathUtils.clamp(camDist * (1 + Math.sign(event.deltaY) * 0.1), 3.5, 60);
  }, { passive: false });

  // Botões de toque.
  const jumpButton = document.querySelector<HTMLButtonElement>("#btn-jump")!;
  const runButton = document.querySelector<HTMLButtonElement>("#btn-run")!;
  let jumpQueued = false;
  jumpButton.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    jumpQueued = true;
  });
  runButton.addEventListener("click", () => {
    runToggle = !runToggle;
    runButton.classList.toggle("active", runToggle);
  });
  interactButton.addEventListener("click", () => interact());

  drawMinimap(world, player, car.group, showPins);
  const minimap = document.querySelector<HTMLCanvasElement>("#minimap")!;
  minimap.addEventListener("click", (event) => {
    // Inverso exato do desenho (escala uniforme + letterbox),
    // convertendo o clique CSS para pixels do canvas.
    const rect = minimap.getBoundingClientRect();
    const px = (event.clientX - rect.left) * (minimap.width / rect.width);
    const py = (event.clientY - rect.top) * (minimap.height / rect.height);
    const { scale, offsetX, offsetY } = minimapTransform(world, minimap);
    const x = THREE.MathUtils.clamp(
      t.minX + (px - offsetX) / scale, t.minX + 6, t.maxX - 6,
    );
    const z = THREE.MathUtils.clamp(
      t.minZ + (py - offsetY) / scale, t.minZ + 6, t.maxZ - 6,
    );
    flyTo({ name: "Ponto no mapa", x, y: heightAt(x, z), z, lat: 0, lon: 0 }, 220, 150);
  });

  const keys = new Set<string>();
  window.addEventListener("keydown", (event) => {
    if ((event.target as HTMLElement).tagName === "INPUT") return;
    const key = event.key.toLowerCase();
    if (key === " ") { event.preventDefault(); jumpQueued = true; }
    if (key === "e" && !event.repeat) interact();
    if (key === "f" && !event.repeat) toggleFly();
    if (key === "c" && !event.repeat) toggleCarCam();
    keys.add(key);
  });
  window.addEventListener("keyup", (event) => keys.delete(event.key.toLowerCase()));

  // Joystick de toque para andar no celular.
  const joystick = { x: 0, y: 0 };
  const joystickEl = document.querySelector<HTMLElement>("#joystick")!;
  const knobEl = document.querySelector<HTMLElement>("#joystick-knob")!;
  let joystickPointer: number | null = null;
  const setKnob = (dx: number, dy: number): void => {
    knobEl.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
  };
  joystickEl.addEventListener("pointerdown", (event) => {
    joystickPointer = event.pointerId;
    joystickEl.setPointerCapture(event.pointerId);
  });
  joystickEl.addEventListener("pointermove", (event) => {
    if (event.pointerId !== joystickPointer) return;
    const rect = joystickEl.getBoundingClientRect();
    let dx = event.clientX - (rect.left + rect.width / 2);
    let dy = event.clientY - (rect.top + rect.height / 2);
    const max = rect.width / 2 - 8;
    const len = Math.hypot(dx, dy);
    if (len > max) { dx = (dx / len) * max; dy = (dy / len) * max; }
    joystick.x = dx / max;
    joystick.y = dy / max;
    setKnob(dx, dy);
  });
  const endJoystick = (event: PointerEvent): void => {
    if (event.pointerId !== joystickPointer) return;
    joystickPointer = null;
    joystick.x = 0;
    joystick.y = 0;
    setKnob(0, 0);
  };
  joystickEl.addEventListener("pointerup", endJoystick);
  joystickEl.addEventListener("pointercancel", endJoystick);

  // Rua nomeada mais próxima do avatar, por distância ao segmento
  // (não ao vértice: no meio de um trecho longo o vértice mais
  // próximo pode ser de outra rua). Limiar de 35 m: além disso o
  // rótulo volta ao nome do sítio em vez de inventar uma rua.
  const namedSegments = surfaceSegments.filter((s) => s.name);
  let lastStreetCheck = 0;
  const updateStreet = (now: number): void => {
    if (now - lastStreetCheck < 350) return;
    lastStreetCheck = now;
    let best = "";
    let bestDistance2 = Infinity;
    for (const segment of namedSegments) {
      const d2 = segmentDistance2(player.position.x, player.position.z, segment);
      if (d2 < bestDistance2) { bestDistance2 = d2; best = segment.name!; }
    }
    if (!inside) {
      streetEl.textContent = best && bestDistance2 <= 35 ** 2
        ? best
        : "Sítio Histórico";
    }
    const lat = world.meta.origin.lat - player.position.z / 110574;
    const lon = world.meta.origin.lon +
      player.position.x / (111320 * Math.cos(world.meta.origin.lat * Math.PI / 180));
    coordsEl.textContent =
      `${lat.toFixed(5)}, ${lon.toFixed(5)} · altitude ${player.position.y.toFixed(0)} m`;
    drawMinimap(world, player, car.group, showPins);
  };

  // Deep-links de conferência visual:
  // ?place=Igreja do Carmo&dist=16&yaw=135 · &mode=car · &mode=inside · &mode=fly
  const params = new URLSearchParams(window.location.search);
  const wanted = params.get("place")?.toLowerCase();
  const initial = wanted
    ? [...world.landmarks, ...world.pois].find(
        (p) => p.name.toLowerCase() === wanted,
      ) ?? start
    : start;
  // Spawn sem deep-link: câmera já nasce olhando para o carro
  // (antes camYaw fixo de 135° deixava o carro ~63° fora do
  // quadro). Frente da câmera = (-sin yaw, -cos yaw); +0,10 rad
  // tira o carro de trás do avatar sem sair do quadro mobile.
  if (!params.has("yaw") && !params.has("place")) {
    const dx = car.group.position.x - player.position.x;
    const dz = car.group.position.z - player.position.z;
    if (Math.hypot(dx, dz) > 1) camYaw = Math.atan2(-dx, -dz) + 0.10;
  }
  flyTo(
    initial,
    Number(params.get("dist")) || 13,
    0,
    params.get("yaw") ? Number(params.get("yaw")) : undefined,
  );
  // Enquadramento do spawn: o yaw alinhado ao carro punha a
  // câmera colada à esquina de um prédio e a parede ocupava o
  // terço esquerdo. Busca yaw/pitch/distância próximos que
  // mantenham avatar+carro no quadro (limite menor no retrato,
  // FOV horizontal estreito) maximizando a folga da câmera e do
  // segmento até prédios; o resultado vira camYaw/camPitch/
  // camDist para a câmera de terceira pessoa continuar dali.
  if (!params.has("place") && !params.has("yaw") && !params.has("mode")) {
    const focus = player.position.clone();
    focus.y += 1.75;
    const maxCarAngle = camera.aspect < 1 ? 0.20 : 0.55;
    const clearanceAt = (pos: THREE.Vector3): number => {
      for (let r = 0.5; r <= 3.01; r += 0.5) {
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2;
          const hit = collision.buildingAt(
            pos.x + Math.cos(a) * r, pos.z + Math.sin(a) * r,
          );
          if (hit && pos.y < hit.base + hit.height + 0.6) return r - 0.5;
        }
      }
      return 3;
    };
    let best: { yaw: number; pitch: number; dist: number; score: number } | null = null;
    for (const yawOff of [0, -0.12, 0.12, -0.24, 0.24, -0.36, 0.36, -0.5, 0.5]) {
      for (const pitch of [0.34, 0.44, 0.54]) {
        for (const wanted of [13, 16, 19]) {
          const yaw = camYaw + yawOff;
          const dir = new THREE.Vector3(
            Math.sin(yaw) * Math.cos(pitch),
            Math.sin(pitch),
            Math.cos(yaw) * Math.cos(pitch),
          );
          const dist = safeCameraDist(focus, dir, wanted, 1.3);
          if (dist < 7) continue;
          const pos = focus.clone().addScaledVector(dir, dist);
          const toAvatar = player.position.clone().sub(pos);
          const toCar = car.group.position.clone().sub(pos);
          toAvatar.y = 0; toCar.y = 0;
          if (toAvatar.angleTo(toCar) > maxCarAngle) continue;
          const score = clearanceAt(pos) * 2
            + Math.min(dist, 16) * 0.25
            - Math.abs(yawOff) * 3 - pitch * 1.5
            - (dist < wanted ? 1.5 : 0);
          if (!best || score > best.score) {
            best = { yaw, pitch, dist, score };
          }
        }
      }
    }
    if (best) {
      camYaw = best.yaw;
      camPitch = best.pitch;
      camDist = best.dist;
      const dir = new THREE.Vector3(
        Math.sin(camYaw) * Math.cos(camPitch),
        Math.sin(camPitch),
        Math.cos(camYaw) * Math.cos(camPitch),
      );
      camera.position.copy(focus).addScaledVector(dir, camDist);
      const floor = surfaceY(camera.position.x, camera.position.z) + 0.7;
      if (camera.position.y < floor) camera.position.y = floor;
      camera.lookAt(focus);
      player.rotation.y = Math.atan2(-Math.sin(camYaw), -Math.cos(camYaw));
    }
  }
  const wantedMode = params.get("mode");
  if (wantedMode === "fly") {
    toggleFly();
    const dist = Number(params.get("dist")) || 230;
    const height = Number(params.get("height")) || 150;
    const yaw = THREE.MathUtils.degToRad(Number(params.get("yaw")) || 135);
    controls.target.set(initial.x, initial.y + 4, initial.z);
    camera.position.set(
      initial.x + Math.cos(yaw) * dist, initial.y + height,
      initial.z + Math.sin(yaw) * dist,
    );
  } else if (wantedMode === "car") {
    player.position.copy(car.group.position);
    enterCar();
    if (params.get("cam") === "interior") {
      carCam = "interior";
      applyCarCamProjection();
      updateCameraButtons();
      updateCockpitArms();
    }
    carSpeed = Number(params.get("speed")) || 0;
  } else if (wantedMode === "inside") {
    const target = enterables.find(
      (e) => e.place.name.toLowerCase() === initial.name.toLowerCase(),
    ) ?? [...enterables].sort((a, b) =>
      Math.hypot(a.place.x - initial.x, a.place.z - initial.z) -
      Math.hypot(b.place.x - initial.x, b.place.z - initial.z))[0];
    if (target) enterInterior(target);
  }
  loadingEl.classList.add("done");

  const clock = new THREE.Clock();
  const forward = new THREE.Vector3();
  const right = new THREE.Vector3();
  const movement = new THREE.Vector3();

  const animate = (): void => {
    requestAnimationFrame(animate);
    const dt = Math.min(clock.getDelta(), 0.05);

    // Entrada: teclado + joystick, relativo à câmera.
    let inputX = 0, inputY = 0;
    if (keys.has("w") || keys.has("arrowup")) inputY += 1;
    if (keys.has("s") || keys.has("arrowdown")) inputY -= 1;
    if (keys.has("a") || keys.has("arrowleft")) inputX -= 1;
    if (keys.has("d") || keys.has("arrowright")) inputX += 1;
    inputX += joystick.x;
    inputY += -joystick.y;
    const inputLen = Math.hypot(inputX, inputY);
    if (inputLen > 1) { inputX /= inputLen; inputY /= inputLen; }
    const running = keys.has("shift") || runToggle;

    if (mode === "voar") {
      const speed = (running ? 150 : 55) * dt;
      camera.getWorldDirection(forward);
      forward.y = 0;
      forward.normalize();
      right.crossVectors(forward, new THREE.Vector3(0, 1, 0)).negate();
      movement.set(0, 0, 0)
        .addScaledVector(forward, inputY)
        .addScaledVector(right, inputX);
      if (movement.lengthSq() > 0) {
        movement.normalize().multiplyScalar(speed);
        camera.position.add(movement);
        controls.target.add(movement);
      }
      if (keys.has("q") || keys.has("e")) {
        const dy = (keys.has("e") ? speed : -speed);
        camera.position.y += dy;
        controls.target.y += dy;
      }
      controls.update();
    } else if (mode === "carro") {
      // Dirigir: modelo bicicleta com entre-eixos real de 2,45 m.
      // Arrasto coerente com o teto: aceleração/arrasto = velocidade
      // terminal (7,5/0,35 ≈ 21 m/s normal; 10,5/0,35 = 30 m/s com
      // Shift). Antes o arrasto travava em ~20 m/s e o teto de
      // 30 m/s do Shift era inalcançável.
      const throttle = inputY;
      const accel = throttle > 0
        ? (running ? 10.5 : 7.5) * throttle
        : throttle < 0 ? (carSpeed > 0.5 ? -22 : -7) : 0;
      carSpeed += accel * dt;
      carSpeed -= carSpeed * 0.35 * dt; // arrasto
      if (!throttle && Math.abs(carSpeed) < 0.4) carSpeed = 0;
      carSpeed = THREE.MathUtils.clamp(carSpeed, -9, running ? 30 : 21);
      // Esterço máximo ~0,42 rad em baixa, caindo com a velocidade
      // (sem o degrau antigo de 0,62 acima de 14 m/s).
      const steerMax = 0.42 / (1 + (Math.abs(carSpeed) / 14) ** 2);
      const steerTarget = -inputX * steerMax;
      carSteer += (steerTarget - carSteer) * Math.min(1, dt * 8);
      if (Math.abs(carSpeed) > 0.05) {
        car.group.rotation.y += (carSpeed / 2.45) * Math.tan(carSteer) * dt;
      }
      const heading = car.group.rotation.y;
      car.group.position.x += Math.sin(heading) * carSpeed * dt;
      car.group.position.z += Math.cos(heading) * carSpeed * dt;
      car.group.position.x = THREE.MathUtils.clamp(car.group.position.x, t.minX + 6, t.maxX - 6);
      car.group.position.z = THREE.MathUtils.clamp(car.group.position.z, t.minZ + 6, t.maxZ - 6);
      if (resolveCarCollision()) carSpeed *= 0.35;
      settleCarOnWheels(false, dt);
      for (const wheel of car.wheels) wheel.rotation.x += (carSpeed / 0.333) * dt;
      // Ackermann: a roda interna esterça mais que a externa.
      const track = car.frontPivots.length >= 2
        ? Math.abs(car.frontPivots[0].position.x - car.frontPivots[1].position.x) || 1.31
        : 1.31;
      for (const pivot of car.frontPivots) {
        if (Math.abs(carSteer) < 0.001) {
          pivot.rotation.y = carSteer;
          continue;
        }
        const turnRadius = 2.45 / Math.tan(Math.abs(carSteer));
        const inner = Math.sign(pivot.position.x) === Math.sign(carSteer);
        const radius = Math.max(0.6, turnRadius + (inner ? -track / 2 : track / 2));
        pivot.rotation.y = Math.sign(carSteer) * Math.atan2(2.45, radius);
      }
      car.steeringWheel.rotation.z = -carSteer * 2.8;
      player.position.copy(car.group.position);
      speedEl.innerHTML =
        `<b>${Math.abs(Math.round(carSpeed * 3.6))}</b><span>km/h</span>`;
      // Câmera atrás do carro, seguindo a direção com suavização.
      const desiredYaw = heading + Math.PI;
      let yawDiff = desiredYaw - camYaw;
      while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
      while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
      if (camPointers.size === 0) camYaw += yawDiff * Math.min(1, dt * 2.2);
    } else {
      // Andar/correr com gravidade, pulo e colisão.
      const maxSpeed = running ? 8.5 : 4.2;
      const sin = Math.sin(camYaw), cos = Math.cos(camYaw);
      // Frente da câmera no plano: de trás do avatar para onde ele olha.
      const fx = -sin, fz = -cos;
      const rx = -fz, rz = fx;
      const moveX = fx * inputY + rx * inputX;
      const moveZ = fz * inputY + rz * inputX;
      const moveLen = Math.hypot(moveX, moveZ);
      const speedNow = Math.min(moveLen, 1) * maxSpeed;
      if (moveLen > 0.05) {
        player.position.x += (moveX / (moveLen || 1)) * speedNow * dt;
        player.position.z += (moveZ / (moveLen || 1)) * speedNow * dt;
        const targetYaw = Math.atan2(moveX, moveZ);
        let diff = targetYaw - player.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        player.rotation.y += diff * Math.min(1, dt * 12);
      }
      player.position.x = THREE.MathUtils.clamp(player.position.x, t.minX + 4, t.maxX - 4);
      player.position.z = THREE.MathUtils.clamp(player.position.z, t.minZ + 4, t.maxZ - 4);
      if (inside) {
        collision.resolveInside(player.position, inside.polygon, 0.85);
        resolveInteriorFurniture();
        collision.resolveInside(player.position, inside.polygon, 0.85);
      } else {
        collision.resolve(player.position, 0.45);
        resolvePlayerVsCar();
      }
      const floorY = inside
        ? inside.base + 0.16
        : surfaceY(player.position.x, player.position.z);
      if (jumpQueued && grounded) {
        velY = 5.6;
        grounded = false;
      }
      jumpQueued = false;
      if (!grounded || player.position.y > floorY + 0.02) {
        velY -= 16 * dt;
        player.position.y += velY * dt;
        if (player.position.y <= floorY) {
          player.position.y = floorY;
          velY = 0;
          grounded = true;
        }
      } else {
        // Segue a ladeira suavemente ao subir/descer.
        player.position.y += (floorY - player.position.y) * Math.min(1, dt * 16);
        grounded = true;
      }
      avatar.update(dt, speedNow, grounded);
    }
    if (mode !== "andar") jumpQueued = false;

    // Câmera interior: primeira pessoa no banco do motorista, com
    // painel/volante/capô no quadro e olhar arrastando.
    // GLB pode ter substituído o cockpit: re-localiza os braços.
    if (!cockpitArmCache || cockpitArmCache.root !== car.cockpit) {
      updateCockpitArms();
    }

    if (mode === "carro" && carCam === "interior") {
      // Resize pode cruzar o limiar retrato/paisagem do FOV.
      const wantedFov = camera.aspect < 1 ? 70 : 62;
      if (camera.fov !== wantedFov) {
        camera.fov = wantedFov;
        camera.updateProjectionMatrix();
      }
      car.group.updateMatrixWorld();
      // Olho recuado (z=-0,30) e olhar ~7° para baixo, casados
      // com cluster/volante de buildCockpit (contando o offset
      // -0,038 do cockpit no GLB): velocímetro e conta-giros
      // inteiros pela abertura do aro, mãos dentro do quadro
      // acima dos chips do HUD e rua visível sobre a capela.
      const eye = car.group.localToWorld(new THREE.Vector3(0.38, 1.29, -0.30));
      // Sinal do lookYaw: arrastar para a direita olha para a
      // direita (-x local; motorista fica em +x). Com -sin o olhar
      // ia para o lado contrário do arrasto.
      const target = car.group.localToWorld(new THREE.Vector3(
        0.38 + Math.sin(lookYaw) * 9,
        1.29 + Math.tan(lookPitch) * 9 - 1.15,
        -0.30 + Math.cos(lookYaw) * 9,
      ));
      camera.position.copy(eye);
      camera.lookAt(target);
      controls.target.copy(target);
    } else if (mode !== "voar") {
      // Câmera de terceira pessoa (andar/carro), sem ficar presa na parede.
      const focus = (mode === "carro" ? car.group.position : player.position).clone();
      focus.y += mode === "carro" ? 1.7 : 1.75;
      let dist = camDist;
      const dir = new THREE.Vector3(
        Math.sin(camYaw) * Math.cos(camPitch),
        Math.sin(camPitch),
        Math.cos(camYaw) * Math.cos(camPitch),
      );
      if (!inside) {
        // Encurta a câmera se houver prédio/telhado/terreno entre
        // ela e o avatar (mesma checagem fina do teleporte).
        dist = safeCameraDist(focus, dir, dist);
      } else {
        dist = Math.min(dist, 6);
        // Câmera sempre dentro do footprint: encurta até caber.
        while (dist > 1.8 &&
            !pointInPolygon(focus.x + dir.x * dist, focus.z + dir.z * dist, inside.polygon)) {
          dist *= 0.72;
        }
      }
      const desired = focus.clone().addScaledVector(dir, dist);
      if (inside) {
        // Câmera do interior nunca atravessa o teto: teto a
        // wallH-0,3 m do piso (altura exposta pelo grupo do
        // interior, ou a mesma fórmula de buildInterior).
        const data = interiorGroup?.userData as
          { wallHeight?: number; wallH?: number; floorY?: number } | undefined;
        const wallH = data?.wallHeight ?? data?.wallH ?? (inside.kind === "igreja"
          ? Math.min(Math.max(inside.height - 1, 5), 11)
          : Math.min(Math.max(inside.height - 0.6, 3), 4.6));
        const floorY = data?.floorY ?? inside.base + 0.16;
        desired.y = THREE.MathUtils.clamp(
          desired.y, floorY + 0.5, floorY + wallH - 0.3,
        );
        camera.position.lerp(desired, Math.min(1, dt * 9));
        camera.position.y = THREE.MathUtils.clamp(
          camera.position.y, floorY + 0.4, floorY + wallH - 0.3,
        );
      } else {
        const minY = surfaceY(desired.x, desired.z) + 0.7;
        if (desired.y < minY) desired.y = minY;
        // Se a câmera já está dentro de prédio/telhado (spawn,
        // teleporte, giro brusco), salta direto para o ponto
        // seguro em vez de atravessar a parede no lerp.
        const currentHit = collision.buildingAt(
          camera.position.x, camera.position.z,
        );
        if (currentHit &&
            camera.position.y < currentHit.base + currentHit.height + 0.6) {
          camera.position.copy(desired);
        } else {
          camera.position.lerp(desired, Math.min(1, dt * 9));
        }
      }
      camera.lookAt(focus);
      controls.target.copy(focus);
    }

    // Prompt de interação + placa do carro.
    let prompt = "";
    if (mode === "carro") {
      prompt = carCam === "interior"
        ? "Visão interior · C ou botão Câmera: externa · E: sair"
        : "C ou botão Câmera: visão interior · E: sair do carro";
      interactButton.textContent = "Sair";
    } else if (mode === "andar") {
      if (inside) {
        const d = Math.hypot(inside.door.x - player.position.x,
          inside.door.z - player.position.z);
        if (d < 4.5) prompt = `E ou botão: sair de ${inside.place.name}`;
        interactButton.textContent = "Sair";
      } else {
        const e = nearestEnterable();
        if (e) prompt = `E ou botão: entrar em ${e.place.name}`;
        else if (nearCar()) prompt = "E ou botão: entrar no carro 🚗";
        interactButton.textContent = "Entrar";
      }
    }
    promptEl.textContent = prompt;
    promptEl.style.display = prompt ? "block" : "none";
    carSign.position.copy(car.group.position).y += 3.1;
    const carDist = Math.hypot(
      car.group.position.x - player.position.x,
      car.group.position.z - player.position.z,
    );
    carSign.visible = mode !== "carro" && carDist < 200;
    if (carSign.visible) {
      carSign.lookAt(camera.position.x, carSign.position.y, camera.position.z);
      // Pulso suave + escala com a distância (legível até ~200 m).
      const pulse = 1 + Math.sin(performance.now() * 0.0032) * 0.07;
      const distScale = THREE.MathUtils.clamp(carDist / 45, 1, 2.2);
      carSign.scale.setScalar(0.72 * distScale * pulse);
    }
    // Chip do carro (throttle ~8x/s): some dentro do carro e
    // colado nele (<6 m a placa/prompt já resolvem).
    const chipNow = performance.now();
    if (chipNow - lastCarChipUpdate > 120) {
      lastCarChipUpdate = chipNow;
      const showChip = mode !== "carro" && carDist >= 6;
      carChip.style.display = showChip ? "flex" : "none";
      if (showChip) {
        carChipText.textContent = `🚗 Seu carro · ${Math.round(carDist)} m`;
        // Direção relativa à câmera: 0 = à frente, + = à direita.
        let fx: number, fz: number;
        if (mode === "voar") {
          camera.getWorldDirection(forward);
          const len = Math.hypot(forward.x, forward.z) || 1;
          fx = forward.x / len; fz = forward.z / len;
        } else {
          fx = -Math.sin(camYaw); fz = -Math.cos(camYaw);
        }
        const tx = (car.group.position.x - player.position.x) / (carDist || 1);
        const tz = (car.group.position.z - player.position.z) / (carDist || 1);
        const rel = Math.atan2(tx * -fz + tz * fx, tx * fx + tz * fz);
        carChipArrow.style.transform = `rotate(${rel}rad)`;
      }
    }

    // Caixa de sombra acompanha o alvo, encaixada numa grade de 16 m
    // para a sombra não tremer enquanto anda.
    const snap = (v: number) => Math.round(v / 16) * 16;
    sun.target.position.set(
      snap(controls.target.x), controls.target.y, snap(controls.target.z),
    );
    sun.position.copy(sun.target.position)
      .addScaledVector(SUN_DIRECTION, 900);

    if (showLabels) {
      for (const { place, el, labelY } of labelItems) {
        const vector = new THREE.Vector3(place.x, labelY, place.z).project(camera);
        // Fade por distância: cheio até 260 m, some aos 950 m.
        const dist = camera.position.distanceTo(
          new THREE.Vector3(place.x, labelY, place.z),
        );
        const opacity = THREE.MathUtils.clamp((950 - dist) / (950 - 260), 0, 1);
        const visible = opacity > 0.02 && vector.z < 1 &&
          Math.abs(vector.x) < 1.05 && Math.abs(vector.y) < 1.05;
        el.style.display = visible ? "block" : "none";
        if (visible) {
          el.style.opacity = opacity.toFixed(2);
          el.style.left = `${(vector.x * 0.5 + 0.5) * window.innerWidth}px`;
          el.style.top = `${(-vector.y * 0.5 + 0.5) * window.innerHeight}px`;
        }
      }
    }

    if (attendant) attendant.updateIdle(dt);
    pins.mesh.visible = showPins && !inside;
    if (pins.mesh.visible) {
      pinsVisible = pins.update(
        mode === "carro" ? car.group.position : player.position, camera,
      );
    } else {
      pinsVisible = 0;
    }

    updateStreet(performance.now());
    renderer.render(scene, camera);
    (window as unknown as { __olindaStats?: object }).__olindaStats = {
      triangles: renderer.info.render.triangles,
      calls: renderer.info.render.calls,
      mode,
      enterables: enterables.length,
      pois: world.pois.length,
      pinsVisible,
      inside: inside?.place.name ?? null,
      player: [player.position.x, player.position.y, player.position.z],
      car: [car.group.position.x, car.group.position.y, car.group.position.z],
      carSpeedKmh: Math.round(Math.abs(carSpeed * 3.6)),
      carCam,
    };
  };
  animate();
}

/**
 * Transformação mundo→minimapa com escala uniforme (mesmos px/m em
 * x e z) e letterbox: o terreno é retangular e o canvas quadrado,
 * então esticar cada eixo distorcia a cidade. Desenho e clique usam
 * esta mesma transformação (clique é o inverso exato).
 */
function minimapTransform(
  world: World, canvasEl: HTMLCanvasElement,
): { scale: number; offsetX: number; offsetY: number } {
  const t = world.terrain;
  const scale = Math.min(
    canvasEl.width / (t.maxX - t.minX),
    canvasEl.height / (t.maxZ - t.minZ),
  );
  return {
    scale,
    offsetX: (canvasEl.width - (t.maxX - t.minX) * scale) / 2,
    offsetY: (canvasEl.height - (t.maxZ - t.minZ) * scale) / 2,
  };
}

function drawMinimap(
  world: World, player: THREE.Group, carGroup?: THREE.Group, showPins = true,
): void {
  const canvasEl = document.querySelector<HTMLCanvasElement>("#minimap");
  if (!canvasEl) return;
  const ctx = canvasEl.getContext("2d")!;
  const t = world.terrain;
  const { scale, offsetX, offsetY } = minimapTransform(world, canvasEl);
  const sx = (x: number) => offsetX + (x - t.minX) * scale;
  const sz = (z: number) => offsetY + (z - t.minZ) * scale;
  // Fundo do letterbox + retângulo do terreno.
  ctx.fillStyle = "#c8d8c2";
  ctx.fillRect(0, 0, canvasEl.width, canvasEl.height);
  ctx.fillStyle = "#dcead7";
  ctx.fillRect(
    offsetX, offsetY, (t.maxX - t.minX) * scale, (t.maxZ - t.minZ) * scale,
  );
  // Mar desenhado da própria grade de elevação (altitude <= 0,5 m).
  // Cada ponto da grade cai em minX+col*dx (dx = largura/(grid-1)):
  // usar canvas/grid deslocava o mar para oeste conforme a coluna.
  ctx.fillStyle = "#9fd0e8";
  const dxWorld = (t.maxX - t.minX) / (t.grid - 1);
  const dzWorld = (t.maxZ - t.minZ) / (t.grid - 1);
  const cellW = dxWorld * scale;
  const cellH = dzWorld * scale;
  ctx.save();
  ctx.beginPath();
  ctx.rect(
    offsetX, offsetY, (t.maxX - t.minX) * scale, (t.maxZ - t.minZ) * scale,
  );
  ctx.clip();
  for (let row = 0; row < t.grid; row++) {
    for (let col = 0; col < t.grid; col++) {
      if (t.heights[row * t.grid + col] <= 0.5) {
        ctx.fillRect(
          sx(t.minX + col * dxWorld) - cellW / 2,
          sz(t.minZ + row * dzWorld) - cellH / 2,
          cellW + 1, cellH + 1,
        );
      }
    }
  }
  ctx.restore();
  ctx.strokeStyle = "rgba(90,90,90,.55)";
  ctx.lineWidth = 1;
  for (const road of world.roads) {
    ctx.beginPath();
    road.points.forEach((p, i) => {
      if (i === 0) ctx.moveTo(sx(p[0]), sz(p[2]));
      else ctx.lineTo(sx(p[0]), sz(p[2]));
    });
    ctx.stroke();
  }
  if (showPins) {
    for (const poi of world.pois) {
      ctx.fillStyle = `#${(GROUP_COLORS[poi.group ?? "servicos"] ?? 0x5b6a80).toString(16).padStart(6, "0")}`;
      ctx.beginPath();
      ctx.arc(sx(poi.x), sz(poi.z), 2.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (carGroup) {
    // Carro bem visível: quadrado vermelho grande com borda
    // branca grossa + halo (antes era um quadradinho azul que
    // sumia entre os pinos, sobretudo no mobile).
    const cx = sx(carGroup.position.x), cz = sz(carGroup.position.z);
    ctx.beginPath();
    ctx.arc(cx, cz, 10, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(217,43,32,.28)";
    ctx.fill();
    ctx.fillStyle = "#d92b20";
    ctx.beginPath();
    ctx.roundRect(cx - 7, cz - 7, 14, 14, 3.5);
    ctx.fill();
    ctx.strokeStyle = "white";
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.fillStyle = "white";
    ctx.beginPath();
    ctx.arc(cx, cz, 2.4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = "#e4572e";
  ctx.beginPath();
  ctx.arc(sx(player.position.x), sz(player.position.z), 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "white";
  ctx.lineWidth = 2;
  ctx.stroke();
  // Legenda mínima do minimapa (carro x você).
  const legendY = canvasEl.height - 21;
  ctx.fillStyle = "rgba(255,255,255,.88)";
  ctx.beginPath();
  ctx.roundRect(6, legendY - 4, carGroup ? 118 : 62, 19, 9);
  ctx.fill();
  ctx.font = "700 10px system-ui, sans-serif";
  ctx.textBaseline = "middle";
  let legendX = 13;
  if (carGroup) {
    ctx.fillStyle = "#d92b20";
    ctx.beginPath();
    ctx.roundRect(legendX, legendY, 11, 11, 2.5);
    ctx.fill();
    ctx.strokeStyle = "white";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = "#33465f";
    ctx.fillText("carro", legendX + 15, legendY + 6);
    legendX += 58;
  }
  ctx.fillStyle = "#e4572e";
  ctx.beginPath();
  ctx.arc(legendX + 5, legendY + 5.5, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "white";
  ctx.stroke();
  ctx.fillStyle = "#33465f";
  ctx.fillText("você", legendX + 14, legendY + 6);
}

window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

main().catch((error) => {
  console.error(error);
  loadingEl.textContent =
    "Não consegui carregar os dados do mundo. Rode npm run data e recarregue a página.";
});
