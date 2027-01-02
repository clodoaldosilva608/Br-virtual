import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Road } from "./buildings";
import {
  FREVO_CAPS59, frevoLevel59, frevoWindow59,
} from "./refino59";

/**
 * Refino 59 — bloco de frevo genérico do Sítio Histórico.
 *
 * Percurso curto sobre uma via real perto da âncora (Quatro
 * Cantos): o bloco desce e volta pela mesma rua (ida e volta,
 * como bloco de bairro), bonecos gigantes genéricos na frente,
 * orquestra e foliões com sombrinha atrás, dançando no passo.
 * Sem personagem, marca ou asset de terceiro: geometria
 * instanciada gerada aqui, 4 draw calls, só com o evento ativo
 * (janela 16h–19h ou acionamento no painel) e foco perto.
 */

type SurfaceAt = (x: number, z: number) => number;

export interface Frevo {
  group: THREE.Group;
  /** Acionamento manual do painel (null = segue a janela). */
  setForced: (forced: boolean | null) => void;
  readonly forced: boolean | null;
  update: (
    dt: number, hour: number, elapsed: number,
    focusX: number, focusZ: number,
  ) => {
    active: boolean;
    /** Centro do bloco (p/ som direcional no chamador). */
    centerX: number; centerZ: number;
    distance: number;
    /** 0..1 pela distância (refino59.frevoLevel59). */
    level: number;
  };
  /** Contagens p/ auditoria em runtime. */
  counts: { folioes: number; bonecos: number; routeLength: number };
}

const FOLIAO_COLORS = [
  0xd9382b, 0xf2b01e, 0x1e7a4f, 0x2456a6, 0xe86aa8,
  0xf2ede2, 0x7a3fa0, 0x18a0a8, 0xf2762e, 0x3f9e2b,
];
const SKIN = [0x8a5638, 0x6f4229, 0xa9744f, 0xc08a5e, 0x5d3822];
const BONECO_COLORS = [0xd9382b, 0x2456a6, 0xf2b01e];

function seeded(id: number, salt = 0): number {
  const x = Math.sin((id + salt * 7919) * 127.1) * 43758.5453;
  return x - Math.floor(x);
}

interface PathPoint { x: number; z: number; yaw: number }

/** Polilinha da via com comprimento acumulado, p/ andar por s. */
class ParadePath {
  readonly length: number;
  private readonly pts: { x: number; z: number }[];
  private readonly cum: number[];

  constructor(points: { x: number; z: number }[]) {
    this.pts = points;
    this.cum = [0];
    for (let i = 1; i < points.length; i++) {
      this.cum.push(this.cum[i - 1] + Math.hypot(
        points[i].x - points[i - 1].x, points[i].z - points[i - 1].z,
      ));
    }
    this.length = this.cum[this.cum.length - 1];
  }

  at(s: number, lateral: number, out: PathPoint): PathPoint {
    const clamped = Math.max(0, Math.min(this.length, s));
    let i = 1;
    while (i < this.cum.length - 1 && this.cum[i] < clamped) i++;
    const seg = Math.max(0.001, this.cum[i] - this.cum[i - 1]);
    const t = (clamped - this.cum[i - 1]) / seg;
    const a = this.pts[i - 1];
    const b = this.pts[i];
    const hx = (b.x - a.x) / seg;
    const hz = (b.z - a.z) / seg;
    out.x = a.x + (b.x - a.x) * t - hz * lateral;
    out.z = a.z + (b.z - a.z) * t + hx * lateral;
    out.yaw = Math.atan2(hx, hz);
    return out;
  }
}

/**
 * Via real do percurso: a mais longa perto da âncora com largura
 * de rua de bloco (não viela nem avenida do eixo), recortada a
 * um trecho curto em volta do ponto mais próximo da âncora.
 */
function pickRoute(
  roads: Road[], anchor: { x: number; z: number },
): ParadePath | null {
  let best: { path: ParadePath; score: number } | null = null;
  for (const road of roads) {
    if (road.width < 4.5 || road.points.length < 2) continue;
    const pts = road.points.map(([x, , z]) => ({ x, z }));
    const full = new ParadePath(pts);
    if (full.length < 70) continue;
    let nearest = Infinity;
    for (const p of pts) {
      nearest = Math.min(nearest,
        Math.hypot(p.x - anchor.x, p.z - anchor.z));
    }
    if (nearest > 130) continue;
    // Trecho de ~110 m centrado no ponto mais próximo da âncora.
    let sNear = 0;
    let dNear = Infinity;
    for (let s = 0; s <= full.length; s += 2) {
      const p = full.at(s, 0, { x: 0, z: 0, yaw: 0 });
      const d = Math.hypot(p.x - anchor.x, p.z - anchor.z);
      if (d < dNear) { dNear = d; sNear = s; }
    }
    const half = 55;
    const s0 = Math.max(0, Math.min(full.length - half * 2, sNear - half));
    const slice: { x: number; z: number }[] = [];
    for (let s = s0; s <= s0 + half * 2; s += 4) {
      const p = full.at(s, 0, { x: 0, z: 0, yaw: 0 });
      slice.push({ x: p.x, z: p.z });
    }
    const path = new ParadePath(slice);
    const score = path.length - nearest * 0.6;
    if (!best || score > best.score) best = { path, score };
  }
  return best?.path ?? null;
}

function translated(
  geo: THREE.BufferGeometry, x: number, y: number, z: number,
): THREE.BufferGeometry {
  geo.translate(x, y, z);
  return geo;
}

/** Corpo de folião: pernas, tronco e braço da sombrinha. */
function foliaoBody(): THREE.BufferGeometry {
  const parts = [
    translated(new THREE.BoxGeometry(0.16, 0.78, 0.2), -0.11, 0.39, 0),
    translated(new THREE.BoxGeometry(0.16, 0.78, 0.2), 0.11, 0.39, 0),
    translated(new THREE.BoxGeometry(0.44, 0.62, 0.26), 0, 1.09, 0),
    translated(new THREE.BoxGeometry(0.11, 0.52, 0.13), -0.3, 1.08, 0),
    // Braço erguido segurando a sombrinha.
    translated(new THREE.BoxGeometry(0.11, 0.55, 0.13), 0.34, 1.42, 0),
  ];
  return mergeGeometries(parts)!;
}

/** Sombrinha de frevo: cone colorido + cabo, origem na mão. */
function sombrinha(): THREE.BufferGeometry {
  const cone = new THREE.ConeGeometry(0.42, 0.22, 10, 1, true);
  cone.translate(0, 0.34, 0);
  const stick = new THREE.CylinderGeometry(0.016, 0.016, 0.42, 5);
  stick.translate(0, 0.12, 0);
  return mergeGeometries([cone, stick])!;
}

/** Boneco gigante genérico: saia, tronco, braços e cabeça. */
function boneco(): THREE.BufferGeometry {
  const skirt = new THREE.CylinderGeometry(0.55, 0.95, 1.7, 10);
  skirt.translate(0, 0.85, 0);
  const torso = new THREE.BoxGeometry(0.95, 1.15, 0.55);
  torso.translate(0, 2.25, 0);
  const armL = new THREE.BoxGeometry(0.24, 1.25, 0.28);
  armL.translate(-0.68, 2.35, 0);
  const armR = new THREE.BoxGeometry(0.24, 1.25, 0.28);
  armR.translate(0.68, 2.35, 0);
  const head = new THREE.SphereGeometry(0.42, 10, 8);
  head.translate(0, 3.3, 0);
  const hat = new THREE.CylinderGeometry(0.46, 0.46, 0.1, 10);
  hat.translate(0, 3.62, 0);
  return mergeGeometries([skirt, torso, armL, armR, head, hat])!;
}

export function buildFrevo(
  roads: Road[], surfaceAt: SurfaceAt,
  anchor: { x: number; z: number },
): Frevo {
  const group = new THREE.Group();
  group.name = "frevo-refino59";
  group.visible = false;

  const path = pickRoute(roads, anchor);
  const folioes = FREVO_CAPS59.folioes;
  const bonecos = FREVO_CAPS59.bonecos;
  const material = new THREE.MeshLambertMaterial({ color: 0xffffff });

  const bodies = new THREE.InstancedMesh(foliaoBody(), material, folioes);
  const heads = new THREE.InstancedMesh(
    translated(new THREE.SphereGeometry(0.14, 8, 7), 0, 1.56, 0),
    material, folioes,
  );
  const umbrellas = new THREE.InstancedMesh(
    sombrinha(), material, folioes,
  );
  const giants = new THREE.InstancedMesh(boneco(), material, bonecos);
  for (const mesh of [bodies, heads, umbrellas, giants]) {
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    group.add(mesh);
  }
  const color = new THREE.Color();
  for (let i = 0; i < folioes; i++) {
    bodies.setColorAt(i, color.setHex(
      FOLIAO_COLORS[i % FOLIAO_COLORS.length]));
    heads.setColorAt(i, color.setHex(SKIN[i % SKIN.length]));
    umbrellas.setColorAt(i, color.setHex(
      FOLIAO_COLORS[(i * 3 + 1) % FOLIAO_COLORS.length]));
  }
  for (let i = 0; i < bonecos; i++) {
    giants.setColorAt(i, color.setHex(BONECO_COLORS[i % bonecos]));
  }

  // Formação: bonecos na frente, filas de 4 foliões atrás,
  // orquestra (primeira fila) com sombrinha mais alta.
  interface Agent {
    back: number; lateral: number; phase: number; scale: number;
  }
  const agents: Agent[] = [];
  for (let i = 0; i < folioes; i++) {
    const row = Math.floor(i / 4);
    const col = i % 4;
    agents.push({
      back: 5 + row * 1.7,
      lateral: (col - 1.5) * 1.05 + (seeded(i, 59) - 0.5) * 0.3,
      phase: seeded(i, 60) * Math.PI * 2,
      scale: 0.94 + seeded(i, 61) * 0.12,
    });
  }
  const giantAgents: Agent[] = [];
  for (let i = 0; i < bonecos; i++) {
    giantAgents.push({
      back: i * 2.6,
      lateral: (i - (bonecos - 1) / 2) * 1.9,
      phase: i * 1.7,
      scale: 1,
    });
  }

  let forced: boolean | null = null;
  let headS = path ? path.length * 0.55 : 0;
  let dir: 1 | -1 = 1;
  const point: PathPoint = { x: anchor.x, z: anchor.z, yaw: 0 };
  const matrix = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const result = {
    active: false, centerX: anchor.x, centerZ: anchor.z,
    distance: Infinity, level: 0,
  };

  const place = (
    mesh: THREE.InstancedMesh, index: number, agent: Agent,
    elapsed: number, lift: number, sway: number,
  ): void => {
    if (!path) return;
    const s = headS - dir * agent.back;
    path.at(s, agent.lateral + Math.sin(elapsed * 2.2 + agent.phase) * sway,
      point);
    const yaw = dir > 0 ? point.yaw : point.yaw + Math.PI;
    const bob = Math.abs(Math.sin(elapsed * 4.4 + agent.phase)) * lift;
    pos.set(point.x, surfaceAt(point.x, point.z) + bob, point.z);
    euler.set(0, yaw + Math.sin(elapsed * 2.2 + agent.phase) * 0.16, 0);
    quat.setFromEuler(euler);
    scl.setScalar(agent.scale);
    matrix.compose(pos, quat, scl);
    mesh.setMatrixAt(index, matrix);
  };

  return {
    group,
    get forced() { return forced; },
    setForced(value: boolean | null): void { forced = value; },
    counts: {
      folioes, bonecos, routeLength: path ? Math.round(path.length) : 0,
    },
    update(dt, hour, elapsed, focusX, focusZ) {
      const active = path !== null &&
        (forced ?? frevoWindow59(hour));
      result.active = active;
      if (!active || !path) {
        group.visible = false;
        result.level = 0;
        result.distance = Infinity;
        return result;
      }
      // Desce a rua e volta: vira nas pontas do trecho.
      headS += dir * 0.95 * Math.min(dt, 0.1);
      const tail = 5 + Math.ceil(folioes / 4) * 1.7;
      if (headS > path.length - 2) { headS = path.length - 2; dir = -1; }
      if (headS < tail + 2) { headS = tail + 2; dir = 1; }

      path.at(headS - dir * tail * 0.5, 0, point);
      result.centerX = point.x;
      result.centerZ = point.z;
      result.distance = Math.hypot(
        point.x - focusX, point.z - focusZ);
      result.level = frevoLevel59(result.distance);
      group.visible = result.distance < FREVO_CAPS59.visibleRadius;
      if (!group.visible) return result;

      for (let i = 0; i < folioes; i++) {
        place(bodies, i, agents[i], elapsed, 0.09, 0.14);
        place(heads, i, agents[i], elapsed, 0.09, 0.14);
        // Sombrinha na mão erguida, girando no passo do frevo.
        const agent = agents[i];
        const s = headS - dir * agent.back;
        path.at(s, agent.lateral, point);
        const yaw = dir > 0 ? point.yaw : point.yaw + Math.PI;
        const bob = Math.abs(Math.sin(elapsed * 4.4 + agent.phase)) * 0.09;
        pos.set(
          point.x + Math.cos(yaw) * 0.34,
          surfaceAt(point.x, point.z) + bob + 1.66,
          point.z - Math.sin(yaw) * 0.34,
        );
        euler.set(
          Math.sin(elapsed * 3.1 + agent.phase) * 0.22,
          elapsed * 2.6 + agent.phase,
          Math.cos(elapsed * 2.7 + agent.phase) * 0.22,
        );
        quat.setFromEuler(euler);
        scl.setScalar(agent.scale);
        matrix.compose(pos, quat, scl);
        umbrellas.setMatrixAt(i, matrix);
      }
      for (let i = 0; i < bonecos; i++) {
        // Boneco balança devagar, sem pular como folião.
        place(giants, i, giantAgents[i], elapsed * 0.45, 0.03, 0.2);
      }
      bodies.instanceMatrix.needsUpdate = true;
      heads.instanceMatrix.needsUpdate = true;
      umbrellas.instanceMatrix.needsUpdate = true;
      giants.instanceMatrix.needsUpdate = true;
      return result;
    },
  };
}
