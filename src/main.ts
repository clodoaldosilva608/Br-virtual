import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import "./style.css";
import { buildBuildings, type Building, type Road } from "./buildings";
import {
  buildStreets, buildVegetation, buildStreetLights, createSky,
} from "./streets";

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
renderer.setPixelRatio(Math.min(window.devicePixelRatio, coarsePointer ? 1.5 : 1.75));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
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

  // Avatar provisório: nasce nos Quatro Cantos.
  const start = world.landmarks.find((p) => p.name === "Quatro Cantos") ?? world.landmarks[0];
  const player = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.42, 1.05, 6, 12),
    new THREE.MeshStandardMaterial({ color: 0xe4572e, roughness: 0.7 }),
  );
  body.position.y = 1.05;
  body.castShadow = true;
  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.34, 20, 14),
    new THREE.MeshStandardMaterial({ color: 0x8d5524, roughness: 0.8 }),
  );
  head.position.y = 2.05;
  head.castShadow = true;
  player.add(body, head);
  player.position.set(start.x, heightAt(start.x, start.z), start.z);
  scene.add(player);

  const stats = world.meta.stats;
  statsEl.textContent =
    `${stats.buildings.toLocaleString("pt-BR")} construções · ` +
    `${stats.roads.toLocaleString("pt-BR")} trechos de via · ` +
    `${stats.namedRoads} ruas nomeadas · ${stats.pois} pontos reais`;
  attributionEl.textContent = world.meta.attribution.join(" · ");

  // Rótulos dos pontos de referência.
  let showLabels = true;
  const labelItems = world.landmarks.map((place) => {
    const el = document.createElement("div");
    el.className = "label";
    el.textContent = place.name;
    labelsEl.appendChild(el);
    return { place, el };
  });

  const flyTo = (place: Place, distance = 150, height = 95, yawDegrees = 135): void => {
    const target = new THREE.Vector3(place.x, place.y + 4, place.z);
    controls.target.copy(target);
    const yaw = THREE.MathUtils.degToRad(yawDegrees);
    camera.position.set(
      place.x + Math.cos(yaw) * distance,
      place.y + height,
      place.z + Math.sin(yaw) * distance,
    );
    player.position.set(place.x, heightAt(place.x, place.z), place.z);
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
    if (place) flyTo(place, 110, 70);
  });

  let walkMode = true;
  const modeButton = document.querySelector<HTMLButtonElement>("#mode")!;
  modeButton.addEventListener("click", () => {
    walkMode = !walkMode;
    modeButton.textContent = walkMode ? "Modo: andar" : "Modo: voar";
  });
  document.querySelector<HTMLButtonElement>("#top")!
    .addEventListener("click", () => {
      controls.target.copy(player.position);
      camera.position.set(player.position.x, player.position.y + 900, player.position.z + 1);
    });
  const labelsButton = document.querySelector<HTMLButtonElement>("#labels-toggle")!;
  labelsButton.addEventListener("click", () => {
    showLabels = !showLabels;
    labelsButton.textContent = `Rótulos: ${showLabels ? "sim" : "não"}`;
    labelsEl.style.display = showLabels ? "block" : "none";
  });

  drawMinimap(world, player);
  const minimap = document.querySelector<HTMLCanvasElement>("#minimap")!;
  minimap.addEventListener("click", (event) => {
    const rect = minimap.getBoundingClientRect();
    const x = t.minX + ((event.clientX - rect.left) / rect.width) * (t.maxX - t.minX);
    const z = t.minZ + ((event.clientY - rect.top) / rect.height) * (t.maxZ - t.minZ);
    flyTo({ name: "Ponto no mapa", x, y: heightAt(x, z), z, lat: 0, lon: 0 }, 220, 150);
  });

  const keys = new Set<string>();
  window.addEventListener("keydown", (event) => {
    if ((event.target as HTMLElement).tagName !== "INPUT") keys.add(event.key.toLowerCase());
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
    if (best && bestDistance < 90 ** 2) streetEl.textContent = best;
    const lat = world.meta.origin.lat - player.position.z / 110574;
    const lon = world.meta.origin.lon +
      player.position.x / (111320 * Math.cos(world.meta.origin.lat * Math.PI / 180));
    coordsEl.textContent =
      `${lat.toFixed(5)}, ${lon.toFixed(5)} · altitude ${player.position.y.toFixed(0)} m`;
    drawMinimap(world, player);
  };

  // Deep-link para conferência visual: ?place=Igreja do Carmo&dist=90&height=35
  const params = new URLSearchParams(window.location.search);
  const wanted = params.get("place")?.toLowerCase();
  const initial = wanted
    ? [...world.landmarks, ...world.pois].find(
        (p) => p.name.toLowerCase() === wanted,
      ) ?? start
    : start;
  flyTo(
    initial,
    Number(params.get("dist")) || 230,
    Number(params.get("height")) || 150,
    Number(params.get("yaw")) || 135,
  );
  loadingEl.classList.add("done");

  const clock = new THREE.Clock();
  const forward = new THREE.Vector3();
  const right = new THREE.Vector3();
  const movement = new THREE.Vector3();

  const animate = (): void => {
    requestAnimationFrame(animate);
    const dt = Math.min(clock.getDelta(), 0.05);
    const speed = (keys.has("shift") ? 95 : 28) * dt;

    camera.getWorldDirection(forward);
    forward.y = 0;
    forward.normalize();
    right.crossVectors(forward, new THREE.Vector3(0, 1, 0)).negate();
    movement.set(0, 0, 0);
    if (keys.has("w") || keys.has("arrowup")) movement.add(forward);
    if (keys.has("s") || keys.has("arrowdown")) movement.sub(forward);
    if (keys.has("a") || keys.has("arrowleft")) movement.sub(right);
    if (keys.has("d") || keys.has("arrowright")) movement.add(right);
    if (joystick.x || joystick.y) {
      movement.addScaledVector(forward, -joystick.y);
      movement.addScaledVector(right, joystick.x);
    }

    if (movement.lengthSq() > 0) {
      movement.normalize().multiplyScalar(speed);
      if (walkMode) {
        player.position.add(movement);
        player.position.y = heightAt(player.position.x, player.position.z);
        player.rotation.y = Math.atan2(movement.x, movement.z);
        camera.position.add(movement);
        controls.target.copy(player.position).y += 3;
      } else {
        camera.position.add(movement);
        controls.target.add(movement);
      }
    }
    if (!walkMode && (keys.has("q") || keys.has("e"))) {
      const dy = (keys.has("e") ? speed : -speed);
      camera.position.y += dy;
      controls.target.y += dy;
    }

    controls.update();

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
    };
  };
  animate();
}

function drawMinimap(world: World, player: THREE.Group): void {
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
