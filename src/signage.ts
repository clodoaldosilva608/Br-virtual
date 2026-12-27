import * as THREE from "three";
import type { Road } from "./buildings";
import type { StaticCollider } from "./physics";

/**
 * Refino 6 — sinalização perto do jogador.
 *
 * Nome de placa vem somente de `road.name` (OSM). O recorte local
 * não traz `traffic_signals`, `oneway` nem `maxspeed`: semáforo,
 * PARE e dê-a-preferência são inferidos pela hierarquia da via e
 * declarados como inferência no docs/REFINO-6.md — nunca como
 * inventário real. Pools dinâmicos instanciados evitam atlas com
 * todos os nomes da cidade e mantêm o custo do A56 sob teto.
 */

type HeightAt = (x: number, z: number) => number;
type Blocked = (x: number, z: number) => boolean;
export type SignalState = "green" | "yellow" | "red";

const PEDESTRIAN = new Set(["footway", "path", "steps", "pedestrian", "cycleway"]);
const RANK: Record<string, number> = {
  trunk: 7, trunk_link: 6, primary: 6, primary_link: 5,
  secondary: 5, secondary_link: 4, tertiary: 4, tertiary_link: 3,
  unclassified: 3, residential: 2, living_street: 1, service: 0,
};

export const SIGNAGE_CAPS = {
  nameIntersections: 32,
  namePlates: 64,
  signalIntersections: 20,
  signalHeads: 100,
  stopSigns: 48,
  yieldSigns: 24,
  crossingSigns: 24,
  atlasWidth: 1024,
  atlasHeight: 1024,
  atlasCellWidth: 256,
  atlasCellHeight: 64,
} as const;

export function intersectionKey(x: number, z: number): string {
  return `${Math.round(x / 2)},${Math.round(z / 2)}`;
}

interface Arm {
  road: Road;
  dirX: number;
  dirZ: number;
  angle: number;
  rank: number;
}

interface Intersection {
  key: string;
  x: number;
  z: number;
  arms: Arm[];
  names: { name: string; angle: number; rank: number }[];
  priority: number;
  signal: boolean;
  axisAngle: number;
  phaseOffset: number;
}

interface GenericSpot {
  x: number;
  z: number;
  yaw: number;
  priority: number;
  kind: "stop" | "yield" | "crossing";
}

function seeded(id: number, salt = 0): number {
  const x = Math.sin((id + salt * 7919) * 127.1) * 43758.5453;
  return x - Math.floor(x);
}

function angleDiff(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function axisDiff(a: number, b: number): number {
  // Eixo viário não tem sentido: 0 e PI são o mesmo eixo.
  let d = Math.abs(angleDiff(a, b)) % Math.PI;
  if (d > Math.PI / 2) d = Math.PI - d;
  return d;
}

function buildIntersections(roads: Road[]): Intersection[] {
  const nodes = new Map<string, { xs: number[]; zs: number[]; arms: Arm[] }>();
  for (const road of roads) {
    if (PEDESTRIAN.has(road.kind) || road.points.length < 2) continue;
    const ends: [number[], number[]][] = [
      [road.points[0], road.points[1]],
      [road.points[road.points.length - 1],
       road.points[road.points.length - 2]],
    ];
    for (const [end, neighbour] of ends) {
      const dx = neighbour[0] - end[0];
      const dz = neighbour[2] - end[2];
      const len = Math.hypot(dx, dz);
      if (len < 0.5) continue;
      const key = intersectionKey(end[0], end[2]);
      let node = nodes.get(key);
      if (!node) {
        node = { xs: [], zs: [], arms: [] };
        nodes.set(key, node);
      }
      node.xs.push(end[0]);
      node.zs.push(end[2]);
      node.arms.push({
        road,
        dirX: dx / len,
        dirZ: dz / len,
        angle: Math.atan2(dx / len, dz / len),
        rank: RANK[road.kind] ?? 2,
      });
    }
  }

  const intersections: Intersection[] = [];
  for (const [key, node] of nodes) {
    if (node.arms.length < 3) continue;
    // Braços duplicados da mesma via/sentido (pistas divididas e
    // endpoints próximos) não viram duas aproximações.
    const arms: Arm[] = [];
    for (const arm of [...node.arms].sort((a, b) => b.rank - a.rank)) {
      const duplicate = arms.some((other) =>
        Math.abs(angleDiff(other.angle, arm.angle)) < 0.22 &&
        (other.road.id === arm.road.id ||
          (other.road.name && other.road.name === arm.road.name)));
      if (!duplicate) arms.push(arm);
    }
    if (arms.length < 3) continue;

    const byName = new Map<string, { name: string; angle: number; rank: number }>();
    for (const arm of arms) {
      const name = arm.road.name?.trim();
      if (!name) continue;
      const old = byName.get(name);
      if (!old || arm.rank > old.rank) {
        byName.set(name, { name, angle: arm.angle, rank: arm.rank });
      }
    }
    const names = [...byName.values()].sort((a, b) => b.rank - a.rank);
    const majorArms = arms.filter((arm) => arm.rank >= 4).length;
    const strongArms = arms.filter((arm) => arm.rank >= 5).length;
    const signal = majorArms >= 3 || (strongArms >= 2 && arms.length >= 4);
    const mainArm = [...arms].sort((a, b) => b.rank - a.rank)[0];
    const hash = [...key].reduce((sum, ch) => sum + ch.charCodeAt(0) * 31, 0);
    intersections.push({
      key,
      x: node.xs.reduce((a, b) => a + b, 0) / node.xs.length,
      z: node.zs.reduce((a, b) => a + b, 0) / node.zs.length,
      arms,
      names,
      priority: arms.reduce((sum, arm) => sum + arm.rank, 0) +
        names.length * 2 + arms.length,
      signal,
      axisAngle: mainArm.angle,
      phaseOffset: seeded(hash, 61) * 44,
    });
  }
  return intersections;
}

function genericSpots(intersections: Intersection[]): GenericSpot[] {
  const spots: GenericSpot[] = [];
  for (const node of intersections) {
    const maxRank = Math.max(...node.arms.map((arm) => arm.rank));
    for (const arm of node.arms) {
      // Aproximação: tráfego vem do braço em direção ao nó; placa
      // fica à direita de quem chega, antes da faixa de pedestres.
      const rightX = arm.dirZ;
      const rightZ = -arm.dirX;
      const along = Math.max(10.8, arm.road.width * 0.85);
      const side = arm.road.width / 2 + 1.05;
      const spot = {
        x: node.x + arm.dirX * along + rightX * side,
        z: node.z + arm.dirZ * along + rightZ * side,
        yaw: Math.atan2(arm.dirX, arm.dirZ),
        priority: node.priority + arm.rank,
      };
      if (!node.signal && arm.rank <= 2 && maxRank >= 4) {
        spots.push({ ...spot, kind: "stop" });
      } else if (!node.signal && arm.rank === 4 && maxRank >= 6) {
        spots.push({ ...spot, kind: "yield" });
      }
      if ((node.signal || maxRank >= 5) && arm.rank >= 4) {
        spots.push({
          ...spot,
          x: node.x + arm.dirX * (along + 2.2) + rightX * side,
          z: node.z + arm.dirZ * (along + 2.2) + rightZ * side,
          kind: "crossing",
        });
      }
    }
  }
  return spots;
}

function signTexture(kind: GenericSpot["kind"]): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, 256, 256);
  ctx.lineJoin = "round";
  if (kind === "stop") {
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = Math.PI / 8 + i * Math.PI / 4;
      const x = 128 + Math.cos(a) * 118;
      const y = 128 + Math.sin(a) * 118;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = "#c1272d";
    ctx.fill();
    ctx.lineWidth = 10;
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();
    ctx.fillStyle = "#ffffff";
    ctx.font = "800 66px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("PARE", 128, 132);
  } else if (kind === "yield") {
    ctx.beginPath();
    ctx.moveTo(128, 228);
    ctx.lineTo(18, 34);
    ctx.lineTo(238, 34);
    ctx.closePath();
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.lineWidth = 30;
    ctx.strokeStyle = "#c1272d";
    ctx.stroke();
  } else {
    ctx.fillStyle = "#155e9c";
    ctx.beginPath();
    ctx.roundRect(12, 12, 232, 232, 18);
    ctx.fill();
    ctx.lineWidth = 8;
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(128, 34);
    ctx.lineTo(224, 196);
    ctx.lineTo(32, 196);
    ctx.closePath();
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    // Pedestre e zebra simplificados, sem marca/texto inventado.
    ctx.strokeStyle = "#17365d";
    ctx.lineWidth = 11;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(128, 92, 13, 0, Math.PI * 2);
    ctx.fillStyle = "#17365d";
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(128, 108); ctx.lineTo(118, 142);
    ctx.moveTo(128, 116); ctx.lineTo(104, 132);
    ctx.moveTo(128, 116); ctx.lineTo(150, 104);
    ctx.moveTo(118, 142); ctx.lineTo(102, 174);
    ctx.moveTo(118, 142); ctx.lineTo(142, 158); ctx.lineTo(146, 178);
    ctx.stroke();
    ctx.fillStyle = "#17365d";
    for (let i = 0; i < 4; i++) ctx.fillRect(58 + i * 38, 204, 22, 24);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export interface Signage {
  group: THREE.Group;
  update: (dt: number, focusX: number, focusZ: number, elapsed: number) => void;
  signalState: (nodeKey: string, headingAngle: number, elapsed: number) =>
    SignalState | null;
  counts: {
    intersections: number;
    namedIntersections: number;
    inferredSignals: number;
    genericSpots: number;
  };
  active: { nameSigns: number; signals: number; genericSigns: number };
  /**
   * Refino 14: postes sólidos do pool dinâmico (placa de nome,
   * semáforo, genérica), reconstruídos a cada seleção — o main
   * consulta a lista viva, nunca uma posição velha registrada.
   */
  colliders: StaticCollider[];
}

export function buildSignage(
  roads: Road[], heightAt: HeightAt, blocked: Blocked,
): Signage {
  const group = new THREE.Group();
  group.name = "signage-refino6";
  const intersections = buildIntersections(roads);
  const byKey = new Map(intersections.map((node) => [node.key, node]));
  const named = intersections.filter((node) =>
    node.names.length >= 2 ||
    (node.names.length >= 1 && node.arms.some((arm) => arm.rank >= 4)));
  const signals = intersections.filter((node) => node.signal);
  const generic = genericSpots(intersections);

  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3(1, 1, 1);
  const setInstance = (
    mesh: THREE.InstancedMesh, index: number,
    x: number, y: number, z: number, yaw: number,
    scaleX = 1, scaleY = 1, scaleZ = 1,
  ): void => {
    euler.set(0, yaw, 0);
    quaternion.setFromEuler(euler);
    pos.set(x, y, z);
    scl.set(scaleX, scaleY, scaleZ);
    matrix.compose(pos, quaternion, scl);
    mesh.setMatrixAt(index, matrix);
  };
  const instanced = (
    name: string, geo: THREE.BufferGeometry, mat: THREE.Material,
    capacity: number,
  ): THREE.InstancedMesh => {
    const mesh = new THREE.InstancedMesh(geo, mat, capacity);
    mesh.name = name;
    mesh.count = 0;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    group.add(mesh);
    return mesh;
  };

  const metal = new THREE.MeshStandardMaterial({
    color: 0x596066, roughness: 0.46, metalness: 0.72,
    envMapIntensity: 0.7,
  });
  const darkMetal = new THREE.MeshStandardMaterial({
    color: 0x24282d, roughness: 0.52, metalness: 0.55,
    envMapIntensity: 0.55,
  });

  // ---- Placas de nome: atlas dinâmico LRU -------------------------
  const atlasCanvas = document.createElement("canvas");
  atlasCanvas.width = SIGNAGE_CAPS.atlasWidth;
  atlasCanvas.height = SIGNAGE_CAPS.atlasHeight;
  const atlasCtx = atlasCanvas.getContext("2d")!;
  const atlas = new THREE.CanvasTexture(atlasCanvas);
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.anisotropy = 8;
  atlas.generateMipmaps = true;
  atlas.minFilter = THREE.LinearMipmapLinearFilter;
  const atlasCols = SIGNAGE_CAPS.atlasWidth / SIGNAGE_CAPS.atlasCellWidth;
  const slotByName = new Map<string, number>();
  const drawName = (name: string, slot: number): void => {
    const x = (slot % atlasCols) * SIGNAGE_CAPS.atlasCellWidth;
    const y = Math.floor(slot / atlasCols) * SIGNAGE_CAPS.atlasCellHeight;
    const w = SIGNAGE_CAPS.atlasCellWidth;
    const h = SIGNAGE_CAPS.atlasCellHeight;
    // Azul mais fechado + borda grossa: contraste alto mesmo com
    // o sombreamento do shader e o fog (Refino 9).
    atlasCtx.fillStyle = "#0d3d6e";
    atlasCtx.fillRect(x, y, w, h);
    atlasCtx.strokeStyle = "#ffffff";
    atlasCtx.lineWidth = 6;
    atlasCtx.strokeRect(x + 4, y + 4, w - 8, h - 8);
    atlasCtx.fillStyle = "#ffffff";
    atlasCtx.textAlign = "center";
    atlasCtx.textBaseline = "middle";
    const fitSize = (text: string, start: number): number => {
      let size = start;
      atlasCtx.font = `800 ${size}px Arial, sans-serif`;
      while (atlasCtx.measureText(text).width > w - 30 && size > 17) {
        size -= 1;
        atlasCtx.font = `800 ${size}px Arial, sans-serif`;
      }
      return size;
    };
    // Nome longo quebra em duas linhas equilibradas em vez de
    // encolher/espremer numa linha só ilegível. O nome continua
    // sendo exatamente o do OSM, só muda a quebra.
    atlasCtx.font = "800 32px Arial, sans-serif";
    if (atlasCtx.measureText(name).width > w - 30 && name.includes(" ")) {
      const words = name.split(" ");
      let split = 1;
      let bestBalance = Infinity;
      for (let i = 1; i < words.length; i++) {
        const balance = Math.abs(
          words.slice(0, i).join(" ").length -
          words.slice(i).join(" ").length,
        );
        if (balance < bestBalance) { bestBalance = balance; split = i; }
      }
      const lineA = words.slice(0, split).join(" ");
      const lineB = words.slice(split).join(" ");
      const size = Math.min(fitSize(lineA, 27), fitSize(lineB, 27));
      atlasCtx.font = `800 ${size}px Arial, sans-serif`;
      atlasCtx.fillText(lineA, x + w / 2, y + h / 2 - size * 0.56);
      atlasCtx.fillText(lineB, x + w / 2, y + h / 2 + size * 0.56);
    } else {
      const size = fitSize(name, 34);
      atlasCtx.font = `800 ${size}px Arial, sans-serif`;
      atlasCtx.fillText(name, x + w / 2, y + h / 2 + 1);
    }
  };
  const uvRects = new THREE.InstancedBufferAttribute(
    new Float32Array(SIGNAGE_CAPS.namePlates * 2 * 4), 4,
  );
  uvRects.setUsage(THREE.DynamicDrawUsage);
  // Lâmina 0,42 m de altura (antes 0,30): letra ~40% maior na
  // mesma distância, sem draw/triângulo novo.
  const plateGeo = new THREE.PlaneGeometry(1, 0.42);
  plateGeo.setAttribute("uvRect", uvRects);
  const plateMaterial = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      { map: { value: atlas } },
    ]),
    fog: true,
    vertexShader: `
      attribute vec4 uvRect;
      varying vec2 vUv;
      varying float vShade;
      #include <fog_pars_vertex>
      void main() {
        vUv = uvRect.xy + uv * uvRect.zw;
        vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        vec3 normalW = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        vShade = 0.88 + 0.12 * clamp(normalW.x * 0.45 - normalW.z * 0.25 + 0.55, 0.0, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: `
      uniform sampler2D map;
      varying vec2 vUv;
      varying float vShade;
      #include <fog_pars_fragment>
      void main() {
        vec4 color = texture2D(map, vUv);
        gl_FragColor = vec4(color.rgb * vShade, 1.0);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });
  // UniformsUtils.merge clona a textura; religa o atlas vivo.
  plateMaterial.uniforms.map.value = atlas;
  const namePlates = instanced(
    "street-name-plates", plateGeo, plateMaterial,
    SIGNAGE_CAPS.namePlates * 2,
  );
  const namePostGeo = new THREE.CylinderGeometry(0.04, 0.05, 3.05, 7);
  namePostGeo.translate(0, 1.52, 0);
  const namePosts = instanced(
    "street-name-posts", namePostGeo, metal,
    SIGNAGE_CAPS.nameIntersections,
  );

  // ---- Semáforos inferidos ---------------------------------------
  const signalPostGeo = new THREE.CylinderGeometry(0.055, 0.07, 3.75, 8);
  signalPostGeo.translate(0, 1.87, 0);
  const signalPosts = instanced(
    "signal-posts", signalPostGeo, darkMetal, SIGNAGE_CAPS.signalHeads,
  );
  const signalBoxGeo = new THREE.BoxGeometry(0.36, 0.96, 0.30);
  signalBoxGeo.translate(0, 3.22, 0);
  const signalBoxes = instanced(
    "signal-boxes", signalBoxGeo, darkMetal, SIGNAGE_CAPS.signalHeads,
  );
  const lampGeo = new THREE.CircleGeometry(0.115, 18);
  const lampMaterial = new THREE.MeshBasicMaterial({ toneMapped: false });
  const signalLamps = instanced(
    "signal-lamps", lampGeo, lampMaterial, SIGNAGE_CAPS.signalHeads * 3,
  );
  interface ActiveHead { node: Intersection; arm: Arm }
  let activeHeads: ActiveHead[] = [];

  // ---- Placas genéricas ------------------------------------------
  const genericPostGeo = new THREE.CylinderGeometry(0.035, 0.045, 2.95, 7);
  genericPostGeo.translate(0, 1.47, 0);
  const genericPosts = instanced(
    "generic-sign-posts", genericPostGeo, metal,
    SIGNAGE_CAPS.stopSigns + SIGNAGE_CAPS.yieldSigns +
      SIGNAGE_CAPS.crossingSigns,
  );
  // Placa genérica 0,90 m (antes 0,76): leitura a distância de
  // aproximação sem custo novo de geometria.
  const genericPlateGeo = new THREE.PlaneGeometry(0.9, 0.9);
  genericPlateGeo.translate(0, 2.52, 0.025);
  const genericMeshes = {
    stop: instanced("stop-signs", genericPlateGeo,
      new THREE.MeshBasicMaterial({
        map: signTexture("stop"), transparent: true, alphaTest: 0.35, toneMapped: false,
        side: THREE.DoubleSide,
      }), SIGNAGE_CAPS.stopSigns * 2),
    yield: instanced("yield-signs", genericPlateGeo,
      new THREE.MeshBasicMaterial({
        map: signTexture("yield"), transparent: true, alphaTest: 0.35, toneMapped: false,
        side: THREE.DoubleSide,
      }), SIGNAGE_CAPS.yieldSigns * 2),
    crossing: instanced("crossing-signs", genericPlateGeo,
      new THREE.MeshBasicMaterial({
        map: signTexture("crossing"), transparent: true, alphaTest: 0.35, toneMapped: false,
        side: THREE.DoubleSide,
      }), SIGNAGE_CAPS.crossingSigns * 2),
  };

  const cornerFor = (node: Intersection): { x: number; z: number } | null => {
    const maxHalf = Math.max(...node.arms.map((arm) => arm.road.width / 2));
    const base = node.axisAngle + Math.PI / 4;
    for (let i = 0; i < 4; i++) {
      const a = base + i * Math.PI / 2;
      const dist = maxHalf + 2.15;
      const x = node.x + Math.sin(a) * dist;
      const z = node.z + Math.cos(a) * dist;
      if (blocked(x, z)) continue;
      const onArm = node.arms.some((arm) => {
        const relX = x - node.x;
        const relZ = z - node.z;
        const along = relX * arm.dirX + relZ * arm.dirZ;
        const across = Math.abs(relX * arm.dirZ - relZ * arm.dirX);
        return along > -1 && across < arm.road.width / 2 + 0.55;
      });
      if (!onArm) return { x, z };
    }
    return null;
  };

  const signalState = (
    nodeKey: string, headingAngle: number, elapsed: number,
  ): SignalState | null => {
    const node = byKey.get(nodeKey);
    if (!node?.signal) return null;
    const phase = (elapsed + node.phaseOffset) % 44;
    const mainAxis = axisDiff(headingAngle, node.axisAngle) < Math.PI / 4;
    if (mainAxis) {
      if (phase < 18) return "green";
      if (phase < 21) return "yellow";
      return "red";
    }
    if (phase >= 22 && phase < 40) return "green";
    if (phase >= 40 && phase < 43) return "yellow";
    return "red";
  };

  const active = { nameSigns: 0, signals: 0, genericSigns: 0 };
  const colliders: StaticCollider[] = [];
  let lastFocusX = Infinity;
  let lastFocusZ = Infinity;
  let selectionTimer = 99;

  const refreshSelection = (focusX: number, focusZ: number): void => {
    lastFocusX = focusX;
    lastFocusZ = focusZ;
    colliders.length = 0;
    const near = <T extends { x: number; z: number; priority: number }>(
      items: T[], radius: number, cap: number,
    ): T[] => items
      .map((item) => ({
        item,
        // Peso de prioridade menor (Refino 9): placa perto do
        // jogador ganha da placa importante longe — legibilidade
        // é onde ele está, não no cruzamento a 300 m.
        score: Math.hypot(item.x - focusX, item.z - focusZ) -
          item.priority * 0.8,
        dist: Math.hypot(item.x - focusX, item.z - focusZ),
      }))
      .filter((entry) => entry.dist <= radius)
      .sort((a, b) => a.score - b.score)
      .slice(0, cap)
      .map((entry) => entry.item);

    // Nomes reais: duas lâminas por esquina, frente e verso legíveis.
    const chosenNames = near(
      named, 320, SIGNAGE_CAPS.nameIntersections,
    ).flatMap((node) => {
      const corner = cornerFor(node);
      return corner ? [{ node, corner }] : [];
    });
    const wantedNames = new Set<string>();
    for (const { node } of chosenNames) {
      for (const item of node.names.slice(0, 2)) wantedNames.add(item.name);
    }
    for (const [name, slot] of [...slotByName]) {
      if (!wantedNames.has(name)) slotByName.delete(name);
      void slot;
    }
    const usedSlots = new Set(slotByName.values());
    let atlasDirty = false;
    for (const name of wantedNames) {
      if (slotByName.has(name)) continue;
      let slot = 0;
      while (usedSlots.has(slot)) slot++;
      if (slot >= SIGNAGE_CAPS.namePlates) break;
      slotByName.set(name, slot);
      usedSlots.add(slot);
      drawName(name, slot);
      atlasDirty = true;
    }
    if (atlasDirty) atlas.needsUpdate = true;

    let postIndex = 0;
    let plateIndex = 0;
    for (const { node, corner } of chosenNames) {
      const groundY = heightAt(corner.x, corner.z) + 0.46;
      setInstance(namePosts, postIndex++, corner.x, groundY, corner.z, 0);
      colliders.push({
        id: `placa-nome:${corner.x.toFixed(1)},${corner.z.toFixed(1)}`,
        shape: "circle", kind: "placa", x: corner.x, z: corner.z,
        radius: 0.06, minY: groundY - 0.2, maxY: groundY + 3.05,
        restitution: 0.05,
      });
      node.names.slice(0, 2).forEach((item, level) => {
        const slot = slotByName.get(item.name);
        if (slot === undefined) return;
        const length = THREE.MathUtils.clamp(
          1.8 + item.name.length * 0.07, 2.2, 3.6,
        );
        const y = groundY + 2.78 - level * 0.48;
        const col = slot % atlasCols;
        const row = Math.floor(slot / atlasCols);
        const u = col / atlasCols;
        const v = 1 - (row + 1) / (SIGNAGE_CAPS.atlasHeight /
          SIGNAGE_CAPS.atlasCellHeight);
        const du = 1 / atlasCols;
        const dv = SIGNAGE_CAPS.atlasCellHeight / SIGNAGE_CAPS.atlasHeight;
        for (const face of [0, Math.PI]) {
          const yaw = item.angle + Math.PI / 2 + face;
          const off = face === 0 ? 0.025 : -0.025;
          setInstance(
            namePlates, plateIndex,
            corner.x + Math.sin(item.angle + Math.PI / 2) * off,
            y,
            corner.z + Math.cos(item.angle + Math.PI / 2) * off,
            yaw, length, 1.38, 1,
          );
          uvRects.setXYZW(plateIndex, u, v, du, dv);
          plateIndex++;
        }
      });
    }
    namePosts.count = postIndex;
    namePlates.count = plateIndex;
    namePosts.instanceMatrix.needsUpdate = true;
    namePlates.instanceMatrix.needsUpdate = true;
    uvRects.needsUpdate = true;
    active.nameSigns = postIndex;

    // Semáforos: uma cabeça por aproximação, teto rígido.
    const chosenSignals = near(signals, 360, SIGNAGE_CAPS.signalIntersections);
    activeHeads = [];
    let headIndex = 0;
    for (const node of chosenSignals) {
      for (const arm of node.arms) {
        if (headIndex >= SIGNAGE_CAPS.signalHeads) break;
        const rightX = arm.dirZ;
        const rightZ = -arm.dirX;
        const along = Math.max(...node.arms.map((a) => a.road.width / 2)) + 1.7;
        const side = arm.road.width / 2 + 1.0;
        const x = node.x + arm.dirX * along + rightX * side;
        const z = node.z + arm.dirZ * along + rightZ * side;
        if (blocked(x, z)) continue;
        const y = heightAt(x, z) + 0.46;
        const yaw = Math.atan2(arm.dirX, arm.dirZ);
        setInstance(signalPosts, headIndex, x, y, z, yaw);
        colliders.push({
          id: `semaforo:${x.toFixed(1)},${z.toFixed(1)}`,
          shape: "circle", kind: "semaforo", x, z, radius: 0.08,
          minY: y - 0.2, maxY: y + 3.75, restitution: 0.05,
        });
        setInstance(signalBoxes, headIndex, x, y, z, yaw);
        [3.54, 3.22, 2.90].forEach((lampY, lamp) => {
          setInstance(
            signalLamps, headIndex * 3 + lamp,
            x + arm.dirX * 0.16, y + lampY, z + arm.dirZ * 0.16, yaw,
          );
        });
        activeHeads.push({ node, arm });
        headIndex++;
      }
    }
    signalPosts.count = headIndex;
    signalBoxes.count = headIndex;
    signalLamps.count = headIndex * 3;
    signalPosts.instanceMatrix.needsUpdate = true;
    signalBoxes.instanceMatrix.needsUpdate = true;
    signalLamps.instanceMatrix.needsUpdate = true;
    active.signals = chosenSignals.length;

    // Genéricas por hierarquia, sem texto além de PARE.
    let genericPostIndex = 0;
    const genericCounts = { stop: 0, yield: 0, crossing: 0 };
    const caps = {
      stop: SIGNAGE_CAPS.stopSigns,
      yield: SIGNAGE_CAPS.yieldSigns,
      crossing: SIGNAGE_CAPS.crossingSigns,
    };
    for (const kind of ["stop", "yield", "crossing"] as const) {
      const chosen = near(
        generic.filter((spot) => spot.kind === kind), 320, caps[kind],
      );
      for (const spot of chosen) {
        if (blocked(spot.x, spot.z)) continue;
        const y = heightAt(spot.x, spot.z) + 0.46;
        setInstance(genericPosts, genericPostIndex++, spot.x, y, spot.z, spot.yaw);
        colliders.push({
          id: `placa-generica:${spot.x.toFixed(1)},${spot.z.toFixed(1)}`,
          shape: "circle", kind: "placa", x: spot.x, z: spot.z,
          radius: 0.055, minY: y - 0.2, maxY: y + 2.95,
          restitution: 0.05,
        });
        // Frente e verso como instâncias opostas: texto nunca espelha.
        for (const face of [0, Math.PI]) {
          const off = face === 0 ? 0.025 : -0.025;
          setInstance(
            genericMeshes[kind], genericCounts[kind]++,
            spot.x + Math.sin(spot.yaw) * off, y,
            spot.z + Math.cos(spot.yaw) * off, spot.yaw + face,
          );
        }
      }
      genericMeshes[kind].count = genericCounts[kind];
      genericMeshes[kind].instanceMatrix.needsUpdate = true;
    }
    genericPosts.count = genericPostIndex;
    genericPosts.instanceMatrix.needsUpdate = true;
    active.genericSigns = genericPostIndex;
  };

  const lampColor = new THREE.Color();
  const updateLamps = (elapsed: number): void => {
    activeHeads.forEach(({ node, arm }, head) => {
      // Quem chega pelo braço viaja no sentido -arm.dir.
      const state = signalState(
        node.key, Math.atan2(-arm.dirX, -arm.dirZ), elapsed,
      );
      const colors = [
        state === "red" ? 0xff2a1e : 0x3a0d0b,
        state === "yellow" ? 0xffc21c : 0x3a2c08,
        state === "green" ? 0x20e070 : 0x0b2e1a,
      ];
      colors.forEach((hex, lamp) => {
        signalLamps.setColorAt(head * 3 + lamp, lampColor.setHex(hex));
      });
    });
    if (signalLamps.instanceColor) {
      signalLamps.instanceColor.needsUpdate = true;
    }
  };

  const update = (
    dt: number, focusX: number, focusZ: number, elapsed: number,
  ): void => {
    selectionTimer += dt;
    if (selectionTimer > 1.5 ||
        Math.hypot(focusX - lastFocusX, focusZ - lastFocusZ) > 35) {
      selectionTimer = 0;
      refreshSelection(focusX, focusZ);
    }
    updateLamps(elapsed);
  };

  return {
    group,
    update,
    signalState,
    counts: {
      intersections: intersections.length,
      namedIntersections: named.length,
      inferredSignals: signals.length,
      genericSpots: generic.length,
    },
    active,
    colliders,
  };
}
