import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import "./style.css";
import { buildBuildings, type Building, type Road } from "./buildings";
import {
  buildStreets, buildVegetation, buildStreetLights, createSky,
} from "./streets";
import {
  CollisionWorld, buildEnterables, buildDoorMarkers, buildInterior,
  createAvatar, createCar, createSign, disposeGroup, pointInPolygon,
  type Enterable,
} from "./gameplay";

type Vec2 = [number, number];
type Vec3 = [number, number, number];

interface Area { name: string | null; kind: string; base: number; polygon: Vec2[] }
interface Place {
  name: string; category?: string;
  x: number; y: number; z: number; lat: number; lon: number;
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
renderer.toneMappingExposure = 1.08;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xbfe0ee);
scene.fog = new THREE.Fog(0xd7ecf3, 1100, 4600);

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

scene.add(new THREE.HemisphereLight(0xd9f2ff, 0x8a9a6a, 1.75));
// Sol da manhã vindo do mar (leste), como em Olinda.
const SUN_DIRECTION = new THREE.Vector3(0.62, 0.95, -0.35).normalize();
scene.add(createSky(SUN_DIRECTION));
const sun = new THREE.DirectionalLight(0xfff2d8, 3.1);
sun.castShadow = true;
// Sombra nítida só ao redor da câmera: a caixa de sombra acompanha o
// alvo (ver animate) em vez de cobrir o mapa inteiro borrada.
const shadowSize = coarsePointer ? 1024 : 2048;
sun.shadow.mapSize.set(shadowSize, shadowSize);
sun.shadow.camera.left = -340; sun.shadow.camera.right = 340;
sun.shadow.camera.top = 340; sun.shadow.camera.bottom = -340;
sun.shadow.camera.near = 50;
sun.shadow.camera.far = 1800;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.6;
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
  const sand = new THREE.Color(0xe8d9a8);
  const grass = new THREE.Color(0x93ad6d);
  const urban = new THREE.Color(0xc7bda6);
  const hill = new THREE.Color(0x7fa15f);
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
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }),
  );
  mesh.receiveShadow = true;
  return mesh;
}

function buildAreas(
  world: World,
  heightAt: (x: number, z: number) => number,
): THREE.Group {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const palette: Record<string, THREE.Color> = {
    park: new THREE.Color(0x6fa356), garden: new THREE.Color(0x7db063),
    wood: new THREE.Color(0x4e7d43), forest: new THREE.Color(0x4e7d43),
    grass: new THREE.Color(0x91b96d), beach: new THREE.Color(0xecd9a3),
    water: new THREE.Color(0x4d9fc4), pitch: new THREE.Color(0x69a85b),
    cemetery: new THREE.Color(0x8aa37a), swimming_pool: new THREE.Color(0x55b6d9),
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
    const mesh = new THREE.Mesh(
      mergeGeometries(geometries, false)!,
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }),
    );
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  // Mar a leste. O relevo real define onde a terra termina.
  const ocean = new THREE.Mesh(
    new THREE.PlaneGeometry(7000, 7000),
    new THREE.MeshStandardMaterial({
      color: 0x2e8fb8, transparent: true, opacity: 0.88,
      roughness: 0.16, metalness: 0.08,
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
  scene.add(buildStreets(world.roads, heightAt));
  scene.add(buildBuildings(world.buildings, world.roads));
  scene.add(buildVegetation(world.areas, heightAt));
  scene.add(buildStreetLights(world.roads, heightAt));

  // Fase 3: avatar, colisão com prédios reais, portas e veículo.
  const start = world.landmarks.find((p) => p.name === "Quatro Cantos") ?? world.landmarks[0];
  const collision = new CollisionWorld(world.buildings);
  const enterables = buildEnterables(
    [...world.landmarks, ...world.pois], collision, world.roads, heightAt,
  );
  scene.add(buildDoorMarkers(enterables));

  const avatar = createAvatar();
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
  const fullAttribution = world.meta.attribution.join(" · ");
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
  let inside: Enterable | null = null;
  let interiorGroup: THREE.Group | null = null;
  let runToggle = false;

  const modeButton = document.querySelector<HTMLButtonElement>("#mode")!;
  const promptEl = document.querySelector<HTMLDivElement>("#prompt")!;
  const speedEl = document.querySelector<HTMLDivElement>("#speed")!;
  const interactButton = document.querySelector<HTMLButtonElement>("#btn-interact")!;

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
  for (const poi of world.pois) searchable.set(poi.name.toLowerCase(), poi);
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
    scene.add(interiorGroup);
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
    modeButton.textContent = "Modo: carro";
    speedEl.style.display = "block";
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
    modeButton.textContent = "Modo: andar";
    speedEl.style.display = "none";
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

  drawMinimap(world, player, car.group);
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
    drawMinimap(world, player, car.group);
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
    carSpeed = Number(params.get("speed")) || 0;
  } else if (wantedMode === "inside") {
    const target = enterables.find(
      (e) => e.place.name.toLowerCase() === initial.name.toLowerCase(),
    ) ?? enterables[0];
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

    // Câmera de terceira pessoa (andar/carro), sem ficar presa na parede.
    if (mode !== "voar") {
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
      prompt = "E ou botão Entrar: sair do carro";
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

    updateStreet(performance.now());
    renderer.render(scene, camera);
    (window as unknown as { __olindaStats?: object }).__olindaStats = {
      triangles: renderer.info.render.triangles,
      calls: renderer.info.render.calls,
      mode,
      enterables: enterables.length,
      inside: inside?.place.name ?? null,
      player: [player.position.x, player.position.y, player.position.z],
      car: [car.group.position.x, car.group.position.y, car.group.position.z],
      carSpeedKmh: Math.round(Math.abs(carSpeed * 3.6)),
    };
  };
  animate();
}

function drawMinimap(world: World, player: THREE.Group, carGroup?: THREE.Group): void {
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
