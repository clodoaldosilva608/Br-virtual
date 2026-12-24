import * as THREE from "three";
import type { Road } from "./buildings";

/**
 * Etapa 2 — rua viva do piloto (Quatro Cantos e entorno).
 *
 * Pedestres e carros estacionados genéricos, tudo instanciado:
 * 6 draw calls para todos os NPCs (tronco, cabeça, 2 pernas,
 * 2 braços) e 4 para todos os carros parados (carroceria, cabine,
 * vidros, rodas). Sem marca, sem placa legível, sem asset externo.
 * Posições vêm do traçado real das vias (OSM), deslocadas para a
 * calçada/faixa de estacionamento e rejeitadas dentro de prédio.
 */

type HeightAt = (x: number, z: number) => number;
type Blocked = (x: number, z: number) => boolean;

const CENTER = { x: -33, z: 78 }; // Quatro Cantos (mesmo centro do piloto)
const PILOT_RADIUS = 260;

function seeded(id: number, salt = 0): number {
  const x = Math.sin((id + salt * 7919) * 127.1) * 43758.5453;
  return x - Math.floor(x);
}

interface Segment {
  ax: number; az: number; bx: number; bz: number;
  length: number; angle: number;
}

function pilotSegments(roads: Road[]): Segment[] {
  const segments: Segment[] = [];
  for (const road of roads) {
    if (["footway", "path", "steps", "cycleway"].includes(road.kind)) continue;
    for (let i = 0; i + 1 < road.points.length; i++) {
      const [ax, , az] = road.points[i];
      const [bx, , bz] = road.points[i + 1];
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      if (Math.hypot(mx - CENTER.x, mz - CENTER.z) > PILOT_RADIUS) continue;
      const length = Math.hypot(bx - ax, bz - az);
      if (length < 14) continue;
      segments.push({ ax, az, bx, bz, length, angle: Math.atan2(bx - ax, bz - az) });
    }
  }
  return segments;
}

const SKIN = [0x8a5638, 0x6f4229, 0xa9744f, 0xc08a5e, 0x5d3822, 0xb98a68];
const SHIRTS = [0xf2ede2, 0x2e6da4, 0xc94f4f, 0x3f7d5b, 0xe3a82b, 0x7456a8, 0x2b2f36, 0xe58aa5, 0x35b5ac, 0xf0f0f0];
const PANTS = [0x33506e, 0x2b2f36, 0x6e6257, 0x8a8378, 0x4a3b2c, 0x26547c];

interface Npc {
  seg: Segment; side: number; t: number; dir: number;
  speed: number; phase: number; scale: number;
}

export interface Life {
  group: THREE.Group;
  update: (dt: number, playerX: number, playerZ: number) => void;
  counts: { npcs: number; parkedCars: number };
}

export function buildLife(
  roads: Road[], heightAt: HeightAt, blocked: Blocked,
): Life {
  const group = new THREE.Group();
  const segments = pilotSegments(roads);

  // ---- Pedestres -------------------------------------------------
  const npcs: Npc[] = [];
  for (let i = 0; i < 400 && npcs.length < 30 && segments.length; i++) {
    const seg = segments[Math.floor(seeded(i, 71) * segments.length)];
    const side = seeded(i, 72) > 0.5 ? 1 : -1;
    const t = 0.15 + seeded(i, 73) * 0.7;
    const x = seg.ax + (seg.bx - seg.ax) * t + Math.cos(seg.angle) * side * 3.1;
    const z = seg.az + (seg.bz - seg.az) * t - Math.sin(seg.angle) * side * 3.1;
    if (blocked(x, z)) continue;
    npcs.push({
      seg, side, t, dir: seeded(i, 74) > 0.5 ? 1 : -1,
      speed: 0.9 + seeded(i, 75) * 0.7,
      phase: seeded(i, 76) * Math.PI * 2,
      scale: 0.92 + seeded(i, 77) * 0.14,
    });
  }

  const part = (
    geo: THREE.BufferGeometry, count: number,
  ): THREE.InstancedMesh => {
    const mesh = new THREE.InstancedMesh(
      geo,
      new THREE.MeshStandardMaterial({ roughness: 0.9 }),
      Math.max(count, 1),
    );
    mesh.castShadow = true;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(mesh);
    return mesh;
  };
  const torsoGeo = new THREE.CapsuleGeometry(0.21, 0.52, 3, 10);
  torsoGeo.translate(0, 1.08, 0); torsoGeo.scale(1, 1, 0.72);
  const headGeo = new THREE.SphereGeometry(0.145, 14, 11);
  headGeo.translate(0, 1.63, 0); headGeo.scale(0.92, 1.08, 0.98);
  const hairGeo = new THREE.SphereGeometry(0.152, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
  hairGeo.translate(0, 1.66, -0.012); hairGeo.scale(0.94, 1.05, 1);
  const legGeo = new THREE.CapsuleGeometry(0.085, 0.62, 3, 8);
  legGeo.translate(0, -0.42, 0);
  const armGeo = new THREE.CapsuleGeometry(0.062, 0.5, 3, 8);
  armGeo.translate(0, -0.34, 0);

  const torsos = part(torsoGeo, npcs.length);
  const heads = part(headGeo, npcs.length);
  const hairs = part(hairGeo, npcs.length);
  const legL = part(legGeo, npcs.length);
  const legR = part(legGeo, npcs.length);
  const armL = part(armGeo, npcs.length);
  const armR = part(armGeo, npcs.length);
  const color = new THREE.Color();
  npcs.forEach((_, i) => {
    torsos.setColorAt(i, color.setHex(SHIRTS[Math.floor(seeded(i, 81) * SHIRTS.length)]));
    heads.setColorAt(i, color.setHex(SKIN[Math.floor(seeded(i, 82) * SKIN.length)]));
    hairs.setColorAt(i, color.setHex([0x241c16, 0x3a2a1c, 0x14100c, 0x5d4633][Math.floor(seeded(i, 83) * 4)]));
    const pants = PANTS[Math.floor(seeded(i, 84) * PANTS.length)];
    legL.setColorAt(i, color.setHex(pants));
    legR.setColorAt(i, color.setHex(pants));
    const skin = SKIN[Math.floor(seeded(i, 82) * SKIN.length)];
    armL.setColorAt(i, color.setHex(skin));
    armR.setColorAt(i, color.setHex(skin));
  });

  // ---- Carros estacionados genéricos -----------------------------
  interface Parked { x: number; z: number; yaw: number; color: number; scale: number }
  const parked: Parked[] = [];
  const CAR_COLORS = [0xf0f0ee, 0xc8ccd2, 0x8b9096, 0x2b2f36, 0xb4141c, 0x26547c, 0x3f7d5b, 0xe3a82b, 0x6e6257, 0x7456a8];
  for (let i = 0; i < 600 && parked.length < 34 && segments.length; i++) {
    const seg = segments[Math.floor(seeded(i, 91) * segments.length)];
    const side = seeded(i, 92) > 0.5 ? 1 : -1;
    const t = 0.1 + seeded(i, 93) * 0.8;
    const x = seg.ax + (seg.bx - seg.ax) * t + Math.cos(seg.angle) * side * 2.45;
    const z = seg.az + (seg.bz - seg.az) * t - Math.sin(seg.angle) * side * 2.45;
    if (blocked(x, z)) continue;
    if (parked.some((p) => Math.hypot(p.x - x, p.z - z) < 7)) continue;
    parked.push({
      x, z,
      yaw: seg.angle + (side > 0 ? 0 : Math.PI),
      color: CAR_COLORS[Math.floor(seeded(i, 94) * CAR_COLORS.length)],
      scale: 0.94 + seeded(i, 95) * 0.14,
    });
  }
  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  if (parked.length) {
    const bodyGeo = new THREE.BoxGeometry(1.72, 0.62, 4.05, 1, 1, 4);
    { // afina frente/traseira e baixa o capô (silhueta de hatch/sedã)
      const p = bodyGeo.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const z = p.getZ(i), y = p.getY(i);
        const taper = 1 - Math.max(0, Math.abs(z) - 1.45) * 0.16;
        p.setX(i, p.getX(i) * taper);
        if (y > 0 && z > 1.1) p.setY(i, y - (z - 1.1) * 0.16);
        if (y > 0 && z < -1.5) p.setY(i, y - (-z - 1.5) * 0.1);
      }
      bodyGeo.computeVertexNormals();
      bodyGeo.translate(0, 0.58, 0);
    }
    const cabinGeo = new THREE.BoxGeometry(1.5, 0.52, 2.0, 1, 1, 3);
    {
      const p = cabinGeo.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const z = p.getZ(i), y = p.getY(i);
        if (y > 0) {
          p.setX(i, p.getX(i) * 0.86);
          if (z > 0.55) p.setY(i, y - (z - 0.55) * 0.42);
          if (z < -0.6) p.setY(i, y - (-z - 0.6) * 0.3);
        }
      }
      cabinGeo.computeVertexNormals();
      cabinGeo.translate(0, 1.12, -0.18);
    }
    const bodies = new THREE.InstancedMesh(
      bodyGeo,
      new THREE.MeshPhysicalMaterial({
        roughness: 0.32, metalness: 0.08, clearcoat: 0.9,
        clearcoatRoughness: 0.22, envMapIntensity: 0.9,
      }),
      parked.length,
    );
    const cabins = new THREE.InstancedMesh(
      cabinGeo,
      new THREE.MeshPhysicalMaterial({
        color: 0x1e303e, roughness: 0.08, metalness: 0,
        clearcoat: 1, envMapIntensity: 1.3,
      }),
      parked.length,
    );
    const wheelGeo = new THREE.CylinderGeometry(0.33, 0.33, 0.22, 18);
    wheelGeo.rotateZ(Math.PI / 2);
    const wheels = new THREE.InstancedMesh(
      wheelGeo,
      new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: 0.92 }),
      parked.length * 4,
    );
    const hubGeo = new THREE.CylinderGeometry(0.17, 0.17, 0.235, 12);
    hubGeo.rotateZ(Math.PI / 2);
    const hubs = new THREE.InstancedMesh(
      hubGeo,
      new THREE.MeshStandardMaterial({ color: 0xb7bec6, roughness: 0.35, metalness: 0.85 }),
      parked.length * 4,
    );
    let wi = 0;
    parked.forEach((car, i) => {
      const y = heightAt(car.x, car.z) + 0.34;
      euler.set(0, car.yaw, 0);
      quaternion.setFromEuler(euler);
      pos.set(car.x, y, car.z);
      scl.set(car.scale, car.scale, car.scale);
      matrix.compose(pos, quaternion, scl);
      bodies.setMatrixAt(i, matrix);
      cabins.setMatrixAt(i, matrix);
      bodies.setColorAt(i, color.setHex(car.color));
      const sin = Math.sin(car.yaw), cos = Math.cos(car.yaw);
      for (const [lx, lz] of [[-0.78, 1.28], [0.78, 1.28], [-0.78, -1.28], [0.78, -1.28]] as const) {
        pos.set(
          car.x + (lx * cos + lz * sin) * car.scale,
          y + 0.33 * car.scale,
          car.z + (-lx * sin + lz * cos) * car.scale,
        );
        matrix.compose(pos, quaternion, scl);
        wheels.setMatrixAt(wi, matrix);
        hubs.setMatrixAt(wi, matrix);
        wi++;
      }
    });
    bodies.castShadow = cabins.castShadow = true;
    group.add(bodies, cabins, wheels, hubs);
  }

  // ---- Animação dos pedestres ------------------------------------
  const limbMatrix = (
    mesh: THREE.InstancedMesh, i: number,
    base: THREE.Matrix4, offsetX: number, offsetY: number, swing: number,
  ): void => {
    const local = new THREE.Matrix4()
      .makeRotationX(swing)
      .setPosition(offsetX, offsetY, 0);
    mesh.setMatrixAt(i, new THREE.Matrix4().multiplyMatrices(base, local));
  };
  const update = (dt: number, playerX: number, playerZ: number): void => {
    npcs.forEach((npc, i) => {
      npc.t += (npc.dir * npc.speed * dt) / npc.seg.length;
      if (npc.t > 0.94) { npc.t = 0.94; npc.dir = -1; }
      if (npc.t < 0.06) { npc.t = 0.06; npc.dir = 1; }
      npc.phase += dt * npc.speed * 3.4;
      const { seg } = npc;
      const x = seg.ax + (seg.bx - seg.ax) * npc.t
        + Math.cos(seg.angle) * npc.side * 3.1;
      const z = seg.az + (seg.bz - seg.az) * npc.t
        - Math.sin(seg.angle) * npc.side * 3.1;
      // Longe do jogador: congela a matriz (sem custo de animação).
      const near = Math.hypot(x - playerX, z - playerZ) < 190;
      const bob = near ? Math.abs(Math.sin(npc.phase)) * 0.045 : 0;
      const yaw = seg.angle + (npc.dir > 0 ? 0 : Math.PI);
      euler.set(0, yaw, 0);
      quaternion.setFromEuler(euler);
      pos.set(x, heightAt(x, z) + 0.48 + bob, z);
      scl.set(npc.scale, npc.scale, npc.scale);
      matrix.compose(pos, quaternion, scl);
      torsos.setMatrixAt(i, matrix);
      heads.setMatrixAt(i, matrix);
      hairs.setMatrixAt(i, matrix);
      const swing = near ? Math.sin(npc.phase) * 0.55 : 0;
      limbMatrix(legL, i, matrix, -0.11, 0.86, swing);
      limbMatrix(legR, i, matrix, 0.11, 0.86, -swing);
      limbMatrix(armL, i, matrix, -0.27, 1.34, -swing * 0.7);
      limbMatrix(armR, i, matrix, 0.27, 1.34, swing * 0.7);
    });
    for (const mesh of [torsos, heads, hairs, legL, legR, armL, armR]) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.count = npcs.length;
    }
  };
  update(0, CENTER.x, CENTER.z);

  return {
    group, update,
    counts: { npcs: npcs.length, parkedCars: parked.length },
  };
}
