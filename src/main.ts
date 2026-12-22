import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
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
renderer.toneMappingExposure = 0.99;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xc3d9e2);
// Ambiente neutro via PMREM só para reflexos (vidros, pintura, cromados):
// intensidade baixa para não lavar a luz do sol nem a cidade.
{
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.30;
  pmrem.dispose();
}
// Névoa de maresia: horizonte levemente quente, começa mais perto.
scene.fog = new THREE.Fog(0xdfe7dd, 850, 4200);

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

scene.add(new THREE.HemisphereLight(0xcfe2ec, 0x7d7a63, 1.25));
// Sol da manhã vindo do mar (leste), como em Olinda.
const SUN_DIRECTION = new THREE.Vector3(0.62, 0.95, -0.35).normalize();
scene.add(createSky(SUN_DIRECTION));
const sun = new THREE.DirectionalLight(0xfff0d4, 3.10);
sun.castShadow = true;
// Sombra nítida só ao redor da câmera: a caixa de sombra acompanha o
// alvo (ver animate) em vez de cobrir o mapa inteiro borrada.
const shadowSize = coarsePointer ? 1024 : 2048;
sun.shadow.mapSize.set(shadowSize, shadowSize);
sun.shadow.camera.left = -300; sun.shadow.camera.right = 300;
sun.shadow.camera.top = 300; sun.shadow.camera.bottom = -300;
sun.shadow.camera.near = 50;
sun.shadow.camera.far = 1800;
sun.shadow.bias = -0.0002;
sun.shadow.normalBias = 0.45;
scene.add(sun);
scene.add(sun.target);

function paintGeometry(
  geometry: THREE.BufferGeometry,
  wall: THREE.Color,
  roof: THREE.Color,
): THREE.BufferGeometry {
  const normal = geometry.attributes.normal;
  const colors = new Float32Array(normal.count * 3);
  for (let i = 0; i < normal.count; i++) {
    const color = normal.getY(i) > 0.65 ? roof : wall;
    colors.set([color.r, color.g, color.b], i * 3);
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return geometry;
}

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

function buildAreas(
  world: World,
  heightAt: (x: number, z: number) => number,
): THREE.Group {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const palette: Record<string, THREE.Color> = {
    park: new THREE.Color(0x5f8a4c), garden: new THREE.Color(0x6c9857),
    wood: new THREE.Color(0x496f42), forest: new THREE.Color(0x496f42),
    grass: new THREE.Color(0x7fa35f), beach: new THREE.Color(0xe2d0a2),
    water: new THREE.Color(0x4d8fae), pitch: new THREE.Color(0x5d9455),
    cemetery: new THREE.Color(0x7d9470), swimming_pool: new THREE.Color(0x4f9dbd),
  };
  for (const area of world.areas) {
    const color = palette[area.kind];
    if (!color) continue;
    const shape = new THREE.Shape();
    area.polygon.forEach(([x, z], index) => {
      if (index === 0) shape.moveTo(x, -z);
      else shape.lineTo(x, -z);
    });
    shape.closePath();
    try {
      const geometry = new THREE.ShapeGeometry(shape);
      geometry.rotateX(-Math.PI / 2);
      // A área acompanha a ladeira em vez de virar uma placa plana.
      const position = geometry.attributes.position;
      for (let i = 0; i < position.count; i++) {
        position.setY(i, heightAt(position.getX(i), position.getZ(i)) + 0.28);
      }
      geometry.computeVertexNormals();
      geometries.push(paintGeometry(geometry, color, color));
    } catch { /* ignora polígono inválido */ }
  }
  if (geometries.length) {
    const grain = groundGrainTexture();
    grain.map.repeat.set(0.14, 0.14);
    grain.bump.repeat.set(0.14, 0.14);
    const mesh = new THREE.Mesh(
      mergeGeometries(geometries, false)!,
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

  scene.add(buildTerrain(world));
  scene.add(buildAreas(world, heightAt));
  scene.add(buildStreets(world.roads, heightAt, world.buildings));
  scene.add(buildBuildings(world.buildings, world.roads, heightAt));
  scene.add(buildVegetation(world.areas, heightAt, world.buildings));
  scene.add(buildStreetLights(world.roads, heightAt, world.buildings));

  // Fase 3: avatar, colisão com prédios reais, portas e veículo.
  const start = world.landmarks.find((p) => p.name === "Quatro Cantos") ?? world.landmarks[0];
  const collision = new CollisionWorld(world.buildings);
  const enterables = buildEnterables(
    [...world.pois, ...world.landmarks], collision, world.roads, heightAt,
  );
  scene.add(buildDoorMarkers(enterables));

  // Fase 4: pinos de todos os pontos comerciais/públicos por grupo.
  const pins = buildPins(world.pois);
  scene.add(pins.mesh);
  let showPins = true;
  let pinsVisible = 0;

  const avatar = createAvatar({ hero: true });
  const player = avatar.group;
  player.position.set(start.x, heightAt(start.x, start.z), start.z);
  collision.resolve(player.position, 0.45);
  player.position.y = heightAt(player.position.x, player.position.z);
  scene.add(player);

  const car = createCar();
  // Carro estacionado perto dos Quatro Cantos, sobre a rua mais próxima.
  {
    let bx = start.x + 14, bz = start.z + 10, best = Infinity;
    for (const road of world.roads) {
      for (const p of road.points) {
        const d = (p[0] - (start.x + 16)) ** 2 + (p[2] - (start.z + 12)) ** 2;
        if (d < best) { best = d; bx = p[0]; bz = p[2]; }
      }
    }
    car.group.position.set(bx, heightAt(bx, bz), bz);
    collision.resolve(car.group.position, 1.7);
    car.group.position.y = heightAt(car.group.position.x, car.group.position.z);
    car.group.rotation.y = Math.atan2(start.x - bx, start.z - bz) + Math.PI / 2;
  }
  scene.add(car.group);
  // Modelos 3D reais (GLB CC0 customizados); procedural é o fallback.
  loadHeroModel(avatar).catch(() => undefined);
  loadCarModel(car).catch(() => undefined);
  const carSign = createSign("🚗 Seu carro");
  carSign.scale.setScalar(0.72);
  scene.add(carSign);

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

  // Rótulos dos pontos de referência.
  let showLabels = true;
  const labelItems = world.landmarks.map((place) => {
    const el = document.createElement("div");
    el.className = "label";
    el.textContent = place.name;
    labelsEl.appendChild(el);
    return { place, el };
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
  const toggleCarCam = (): void => {
    if (mode !== "carro") return;
    carCam = carCam === "interior" ? "externa" : "interior";
    // Painel/volante ficam a menos de 0,5 m do olho do motorista.
    camera.near = carCam === "interior" ? 0.05 : 0.5;
    camera.updateProjectionMatrix();
    lookYaw = 0;
    lookPitch = 0;
    updateCameraButtons();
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

  const flyTo = (place: Place, distance = 16, _height = 0, yawDegrees?: number): void => {
    if (inside) exitInterior();
    if (mode === "carro") exitCar();
    mode = "andar";
    modeButton.textContent = "Modo: andar";
    controls.enabled = false;
    player.position.set(place.x, heightAt(place.x, place.z), place.z);
    collision.resolve(player.position, 0.45);
    player.position.y = heightAt(player.position.x, player.position.z);
    velY = 0;
    camDist = THREE.MathUtils.clamp(distance, 5, 60);
    if (yawDegrees !== undefined) camYaw = THREE.MathUtils.degToRad(yawDegrees);
    player.rotation.y = Math.atan2(-Math.sin(camYaw), -Math.cos(camYaw));
    // Teleporte: câmera já nasce atrás do avatar (sem voo de convergência).
    camera.position.set(
      player.position.x + Math.sin(camYaw) * Math.cos(camPitch) * camDist,
      player.position.y + 1.75 + Math.sin(camPitch) * camDist,
      player.position.z + Math.cos(camYaw) * Math.cos(camPitch) * camDist,
    );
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
  const nearestEnterable = (): Enterable | null => {
    let best: Enterable | null = null;
    let bestD = 4.2;
    for (const e of enterables) {
      const d = Math.hypot(e.door.x - player.position.x, e.door.z - player.position.z);
      if (d < bestD) { bestD = d; best = e; }
    }
    return best;
  };
  const nearCar = (): boolean =>
    Math.hypot(car.group.position.x - player.position.x,
      car.group.position.z - player.position.z) < 4.5;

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
    player.position.y = heightAt(player.position.x, player.position.z);
    camYaw = Math.atan2(-e.outward[0], -e.outward[1]);
  }
  function enterCar(): void {
    mode = "carro";
    player.visible = false;
    carSpeed = 0;
    camDist = Math.max(camDist, 13);
    speedEl.style.display = "block";
    updateCameraButtons();
  }
  function exitCar(): void {
    mode = "andar";
    const side = new THREE.Vector3(1, 0, 0)
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), car.group.rotation.y);
    player.position.copy(car.group.position).addScaledVector(side, 2.2);
    collision.resolve(player.position, 0.45);
    player.position.y = heightAt(player.position.x, player.position.z);
    player.visible = true;
    carSpeed = 0;
    carCam = "externa";
    camera.near = 0.5;
    camera.updateProjectionMatrix();
    modeButton.textContent = "Modo: andar";
    speedEl.style.display = "none";
    updateCameraButtons();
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
    const rect = minimap.getBoundingClientRect();
    const x = t.minX + ((event.clientX - rect.left) / rect.width) * (t.maxX - t.minX);
    const z = t.minZ + ((event.clientY - rect.top) / rect.height) * (t.maxZ - t.minZ);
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

  // Rua nomeada mais próxima do avatar.
  const namedPoints = world.roads
    .filter((road) => road.name)
    .flatMap((road) => road.points.map((p) => ({ name: road.name!, x: p[0], z: p[2] })));
  let lastStreetCheck = 0;
  const updateStreet = (now: number): void => {
    if (now - lastStreetCheck < 350) return;
    lastStreetCheck = now;
    let best = "";
    let bestDistance = Infinity;
    for (const point of namedPoints) {
      const d = (point.x - player.position.x) ** 2 + (point.z - player.position.z) ** 2;
      if (d < bestDistance) { bestDistance = d; best = point.name; }
    }
    if (!inside && best && bestDistance < 90 ** 2) streetEl.textContent = best;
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
  flyTo(
    initial,
    Number(params.get("dist")) || 13,
    0,
    params.get("yaw") ? Number(params.get("yaw")) : undefined,
  );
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
      camera.near = 0.05;
      camera.updateProjectionMatrix();
      updateCameraButtons();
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
      // Dirigir: acelerar/frear/ré + direção proporcional à velocidade.
      const throttle = inputY;
      const accel = throttle > 0 ? 11 : throttle < 0 ? (carSpeed > 0.5 ? -22 : -7) : 0;
      carSpeed += accel * dt;
      carSpeed -= carSpeed * 0.55 * dt; // arrasto
      if (!throttle && Math.abs(carSpeed) < 0.4) carSpeed = 0;
      carSpeed = THREE.MathUtils.clamp(carSpeed, -9, running ? 30 : 21);
      const steerTarget = -inputX * 0.55;
      carSteer += (steerTarget - carSteer) * Math.min(1, dt * 8);
      if (Math.abs(carSpeed) > 0.05) {
        car.group.rotation.y +=
          (carSpeed / 2.75) * Math.tan(carSteer) * dt *
          (Math.abs(carSpeed) > 14 ? 0.62 : 1);
      }
      const heading = car.group.rotation.y;
      car.group.position.x += Math.sin(heading) * carSpeed * dt;
      car.group.position.z += Math.cos(heading) * carSpeed * dt;
      car.group.position.x = THREE.MathUtils.clamp(car.group.position.x, t.minX + 6, t.maxX - 6);
      car.group.position.z = THREE.MathUtils.clamp(car.group.position.z, t.minZ + 6, t.maxZ - 6);
      if (collision.resolve(car.group.position, 1.65)) carSpeed *= 0.35;
      const groundY = heightAt(car.group.position.x, car.group.position.z);
      car.group.position.y += (groundY - car.group.position.y) * Math.min(1, dt * 10);
      // Inclinação seguindo a ladeira.
      const fx = Math.sin(heading), fz = Math.cos(heading);
      const hFront = heightAt(car.group.position.x + fx * 2, car.group.position.z + fz * 2);
      const hBack = heightAt(car.group.position.x - fx * 2, car.group.position.z - fz * 2);
      const hLeft = heightAt(car.group.position.x - fz * 1.2, car.group.position.z + fx * 1.2);
      const hRight = heightAt(car.group.position.x + fz * 1.2, car.group.position.z - fx * 1.2);
      car.group.rotation.x = -Math.atan2(hFront - hBack, 4) * 0.85;
      car.group.rotation.z = Math.atan2(hRight - hLeft, 2.4) * 0.7;
      for (const wheel of car.wheels) wheel.rotation.x += (carSpeed / 0.34) * dt;
      for (const pivot of car.frontPivots) pivot.rotation.y = carSteer;
      car.steeringWheel.rotation.z = -carSteer * 2.4;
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
      } else {
        collision.resolve(player.position, 0.45);
      }
      const floorY = inside
        ? inside.base + 0.16
        : heightAt(player.position.x, player.position.z);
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
    if (mode === "carro" && carCam === "interior") {
      car.group.updateMatrixWorld();
      const eye = car.group.localToWorld(new THREE.Vector3(0.38, 1.28, -0.20));
      const target = car.group.localToWorld(new THREE.Vector3(
        0.38 - Math.sin(lookYaw) * 9,
        1.28 + Math.tan(lookPitch) * 9 - 0.38,
        -0.20 + Math.cos(lookYaw) * 9,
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
        // Encurta a câmera se houver prédio entre ela e o avatar.
        for (let d = 2; d <= dist; d += 1.5) {
          const px = focus.x + dir.x * d, pz = focus.z + dir.z * d;
          const py = focus.y + dir.y * d;
          const hit = collision.buildingAt(px, pz);
          if (hit && py < hit.base + hit.height) { dist = Math.max(2.2, d - 1.2); break; }
        }
      } else {
        dist = Math.min(dist, 6);
        // Câmera sempre dentro do footprint: encurta até caber.
        while (dist > 1.8 &&
            !pointInPolygon(focus.x + dir.x * dist, focus.z + dir.z * dist, inside.polygon)) {
          dist *= 0.72;
        }
      }
      const desired = focus.clone().addScaledVector(dir, dist);
      const minY = heightAt(desired.x, desired.z) + 0.7;
      if (!inside && desired.y < minY) desired.y = minY;
      camera.position.lerp(desired, Math.min(1, dt * 9));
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
    carSign.visible = mode !== "carro" &&
      car.group.position.distanceTo(player.position) < 130;
    if (carSign.visible) carSign.lookAt(camera.position.x, carSign.position.y, camera.position.z);

    // Caixa de sombra acompanha o alvo, encaixada numa grade de 16 m
    // para a sombra não tremer enquanto anda.
    const snap = (v: number) => Math.round(v / 16) * 16;
    sun.target.position.set(
      snap(controls.target.x), controls.target.y, snap(controls.target.z),
    );
    sun.position.copy(sun.target.position)
      .addScaledVector(SUN_DIRECTION, 900);

    if (showLabels) {
      for (const { place, el } of labelItems) {
        const vector = new THREE.Vector3(place.x, place.y + 18, place.z).project(camera);
        const visible = vector.z < 1 && Math.abs(vector.x) < 1.05 && Math.abs(vector.y) < 1.05;
        el.style.display = visible ? "block" : "none";
        if (visible) {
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

function drawMinimap(
  world: World, player: THREE.Group, carGroup?: THREE.Group, showPins = true,
): void {
  const canvasEl = document.querySelector<HTMLCanvasElement>("#minimap");
  if (!canvasEl) return;
  const ctx = canvasEl.getContext("2d")!;
  const t = world.terrain;
  const sx = (x: number) => ((x - t.minX) / (t.maxX - t.minX)) * canvasEl.width;
  const sz = (z: number) => ((z - t.minZ) / (t.maxZ - t.minZ)) * canvasEl.height;
  ctx.fillStyle = "#dcead7";
  ctx.fillRect(0, 0, canvasEl.width, canvasEl.height);
  // Mar desenhado da própria grade de elevação (altitude <= 0,5 m).
  ctx.fillStyle = "#9fd0e8";
  const cellW = canvasEl.width / t.grid;
  const cellH = canvasEl.height / t.grid;
  for (let row = 0; row < t.grid; row++) {
    for (let col = 0; col < t.grid; col++) {
      if (t.heights[row * t.grid + col] <= 0.5) {
        ctx.fillRect(col * cellW, row * cellH, cellW + 1, cellH + 1);
      }
    }
  }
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
    ctx.fillStyle = "#24507e";
    ctx.fillRect(sx(carGroup.position.x) - 4, sz(carGroup.position.z) - 4, 8, 8);
    ctx.strokeStyle = "white";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(sx(carGroup.position.x) - 4, sz(carGroup.position.z) - 4, 8, 8);
  }
  ctx.fillStyle = "#e4572e";
  ctx.beginPath();
  ctx.arc(sx(player.position.x), sz(player.position.z), 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "white";
  ctx.lineWidth = 2;
  ctx.stroke();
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
