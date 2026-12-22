/**
 * Modelos 3D reais (GLB) do avatar e do carro, conforme as referências
 * aprovadas em docs/concepts/. Base CC0 da Mint (ver LICENSES.md),
 * customizada por tools/customize_models.py (jeans azul, tênis branco,
 * pele morena, barba, tatuagem; carro vermelho). O avatar vem estático:
 * aqui ele ganha esqueleto e pesos de pele por região do corpo, com
 * animação procedural de andar/correr/pular. Se o GLB falhar, o modelo
 * procedural de gameplay.ts continua como fallback.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { buildCockpit, type Avatar, type Car } from "./gameplay";

const smooth = (a: number, b: number, v: number): number => {
  const t = THREE.MathUtils.clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

interface Rig {
  root: THREE.Bone;
  bones: Record<string, THREE.Bone>;
  mesh: THREE.SkinnedMesh;
}

/** Esqueleto humanoide nas proporções do modelo (1,75 m, frente +z). */
function buildRig(geometry: THREE.BufferGeometry, material: THREE.Material): Rig {
  const defs: Record<string, { pos: [number, number, number]; parent?: string }> = {
    hips: { pos: [0, 0.96, 0] },
    spine: { pos: [0, 0.20, 0], parent: "hips" },
    head: { pos: [0, 0.34, 0], parent: "spine" },
    upperArmL: { pos: [0.21, 0.28, 0], parent: "spine" },
    forearmL: { pos: [0.06, -0.27, 0], parent: "upperArmL" },
    upperArmR: { pos: [-0.21, 0.28, 0], parent: "spine" },
    forearmR: { pos: [-0.06, -0.27, 0], parent: "upperArmR" },
    thighL: { pos: [0.10, -0.02, 0], parent: "hips" },
    shinL: { pos: [0.01, -0.45, 0], parent: "thighL" },
    thighR: { pos: [-0.10, -0.02, 0], parent: "hips" },
    shinR: { pos: [-0.01, -0.45, 0], parent: "thighR" },
  };
  const bones: Record<string, THREE.Bone> = {};
  for (const [name, def] of Object.entries(defs)) {
    const bone = new THREE.Bone();
    bone.name = name;
    bone.position.set(...def.pos);
    bones[name] = bone;
    if (def.parent) bones[def.parent].add(bone);
  }
  const order = Object.keys(defs);
  const index = (name: string) => order.indexOf(name);

  const pos = geometry.getAttribute("position");
  const skinIndex = new Uint16Array(pos.count * 4);
  const skinWeight = new Float32Array(pos.count * 4);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i);
    const side = x >= 0 ? "L" : "R";
    const weights = new Map<string, number>();
    const add = (name: string, w: number) => {
      if (w > 0.001) weights.set(name, (weights.get(name) ?? 0) + w);
    };
    if (y > 1.44) {
      // Cabeça/pescoço.
      const w = smooth(1.44, 1.54, y);
      add("head", w);
      add("spine", 1 - w);
    } else if (Math.abs(x) > 0.175 && y < 1.50) {
      // Braços: ombro -> cotovelo -> mão.
      const elbow = smooth(1.24, 1.10, y); // 0 acima, 1 abaixo do cotovelo
      const shoulderBlend = smooth(0.175, 0.235, Math.abs(x))
        * smooth(1.52, 1.42, y);
      add(`upperArm${side}`, shoulderBlend * (1 - elbow));
      add(`forearm${side}`, shoulderBlend * elbow);
      add("spine", 1 - shoulderBlend);
    } else if (y < 1.00) {
      // Pernas e quadril.
      const leg = smooth(1.00, 0.90, y);
      const knee = smooth(0.58, 0.44, y);
      add(`thigh${side}`, leg * (1 - knee));
      add(`shin${side}`, leg * knee);
      add("hips", 1 - leg);
    } else {
      const w = smooth(1.00, 1.18, y);
      add("spine", w);
      add("hips", 1 - w);
    }
    const sorted = [...weights.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const total = sorted.reduce((s, [, w]) => s + w, 0) || 1;
    sorted.forEach(([name, w], k) => {
      skinIndex[i * 4 + k] = index(name);
      skinWeight[i * 4 + k] = w / total;
    });
  }
  geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(skinIndex, 4));
  geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(skinWeight, 4));

  const mesh = new THREE.SkinnedMesh(geometry, material);
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  mesh.add(bones.hips);
  mesh.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(order.map((n) => bones[n])));
  return { root: bones.hips, bones, mesh };
}

/** Acessórios da referência: cordão com cruz, relógio e pulseira. */
function addAccessories(rig: Rig): void {
  const silver = new THREE.MeshStandardMaterial({
    color: 0xc9ced4, roughness: 0.25, metalness: 0.92,
  });
  const chain = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.006, 8, 28), silver);
  chain.position.set(0, 0.30, 0.045);
  chain.rotation.x = 1.15;
  const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.055, 0.006), silver);
  crossV.position.set(0, 0.185, 0.145);
  const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.011, 0.006), silver);
  crossH.position.set(0, 0.198, 0.145);
  rig.bones.spine.add(chain, crossV, crossH);

  const black = new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.45 });
  const watch = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.016, 8, 20), black);
  watch.position.set(0.02, -0.24, 0);
  watch.rotation.z = 0.22;
  const watchFace = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.014, 16), black);
  watchFace.position.set(0.045, -0.24, 0);
  watchFace.rotation.z = Math.PI / 2;
  rig.bones.forearmL.add(watch, watchFace);
  const bracelet = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.008, 8, 20), black);
  bracelet.position.set(-0.02, -0.25, 0);
  bracelet.rotation.z = -0.22;
  rig.bones.forearmR.add(bracelet);
}

function animateRig(rig: Rig, phase: number, amp: number, grounded: boolean): void {
  const b = rig.bones;
  const swing = Math.sin(phase) * amp;
  b.thighL.rotation.x = swing;
  b.thighR.rotation.x = -swing;
  b.shinL.rotation.x = Math.max(0, -Math.sin(phase - 0.6)) * amp * 1.15 + (grounded ? 0 : 0.5);
  b.shinR.rotation.x = Math.max(0, Math.sin(phase - 0.6)) * amp * 1.15 + (grounded ? 0 : 0.25);
  b.upperArmL.rotation.x = -swing * 0.82;
  b.upperArmR.rotation.x = swing * 0.82;
  b.forearmL.rotation.x = -0.18 - Math.max(0, swing) * 0.55;
  b.forearmR.rotation.x = -0.18 - Math.max(0, -swing) * 0.55;
  b.spine.rotation.x = amp * 0.16;
  b.spine.rotation.y = Math.sin(phase) * amp * 0.14;
  b.head.rotation.x = -amp * 0.10;
  rig.mesh.position.y = Math.abs(Math.cos(phase)) * amp * 0.045;
}

async function loadFirstMesh(url: string): Promise<THREE.Mesh> {
  // Os GLB viajam em base64 (.b64) porque o push do repositório só
  // aceita UTF-8; decodifica e entrega o binário ao GLTFLoader.
  const text = await (await fetch(`${url}.b64`)).text();
  const binary = atob(text.replace(/\s/g, ""));
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const gltf = await new GLTFLoader().parseAsync(buffer, "");
  let found: THREE.Mesh | null = null;
  gltf.scene.traverse((obj) => {
    if (!found && obj instanceof THREE.Mesh) found = obj;
  });
  if (!found) throw new Error(`sem malha em ${url}`);
  return found;
}

/** Substitui o avatar procedural pelo modelo GLB rigado (hero). */
export async function loadHeroModel(avatar: Avatar): Promise<void> {
  const source = await loadFirstMesh("models/avatar.glb");
  const geometry = (source.geometry as THREE.BufferGeometry).clone();
  geometry.computeBoundingBox();
  const box = geometry.boundingBox!;
  const height = box.max.y - box.min.y;
  const scale = 1.75 / height;
  geometry.scale(scale, scale, scale);
  geometry.translate(0, -box.min.y * scale, 0);
  const material = (source.material as THREE.MeshStandardMaterial).clone();
  material.roughness = 0.82;
  material.metalness = 0;
  const rig = buildRig(geometry, material);
  addAccessories(rig);

  avatar.group.clear();
  avatar.group.add(rig.mesh);
  let phase = 0;
  let idle = 0;
  avatar.update = (dt, speed, grounded) => {
    const moving = speed > 0.15;
    phase += dt * (2.2 + speed * 1.55);
    const amp = moving ? Math.min(0.42 + speed * 0.075, 0.92) : 0;
    animateRig(rig, phase, amp, grounded);
    if (!moving) {
      idle += dt;
      rig.bones.spine.rotation.x = Math.sin(idle * 1.6) * 0.012;
      rig.bones.head.rotation.y = Math.sin(idle * 0.45) * 0.22;
    } else {
      rig.bones.head.rotation.y = 0;
    }
  };
  avatar.updateIdle = (dt) => {
    idle += dt;
    animateRig(rig, 0, 0, true);
    rig.bones.spine.rotation.x = Math.sin(idle * 1.6) * 0.014;
    rig.bones.head.rotation.y = Math.sin(idle * 0.45) * 0.28;
    rig.bones.upperArmL.rotation.x = -0.35;
    rig.bones.upperArmR.rotation.x = -0.35;
    rig.bones.forearmL.rotation.x = -0.85;
    rig.bones.forearmR.rotation.x = -0.85;
  };
}

/** Rodas de liga multirraios que giram/viram sobre o modelo do carro. */
function buildWheel(): THREE.Mesh {
  const tireGeo = new THREE.TorusGeometry(0.235, 0.098, 14, 32);
  tireGeo.rotateY(Math.PI / 2);
  const wheel = new THREE.Mesh(
    tireGeo, new THREE.MeshStandardMaterial({ color: 0x141518, roughness: 0.94 }),
  );
  const chrome = new THREE.MeshStandardMaterial({
    color: 0xd3d9df, roughness: 0.22, metalness: 0.9,
  });
  const lipGeo = new THREE.TorusGeometry(0.19, 0.024, 10, 30);
  lipGeo.rotateY(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.07, 16);
  hubGeo.rotateZ(Math.PI / 2);
  const spokeGeo = new THREE.BoxGeometry(0.05, 0.19, 0.045);
  spokeGeo.translate(0, 0.105, 0);
  for (const side of [-1, 1]) {
    const lip = new THREE.Mesh(lipGeo, chrome);
    lip.position.x = side * 0.062;
    const hub = new THREE.Mesh(hubGeo, chrome);
    hub.position.x = side * 0.062;
    wheel.add(lip, hub);
    for (let i = 0; i < 10; i++) {
      const spoke = new THREE.Mesh(spokeGeo, chrome);
      spoke.position.x = side * 0.062;
      spoke.rotation.x = (i / 10) * Math.PI * 2;
      wheel.add(spoke);
    }
  }
  wheel.castShadow = true;
  return wheel;
}

/**
 * Detalhes da referência em volume sobre o GLB: faróis grandes
 * angulares com refletores, grade preta horizontal, entrada de ar
 * com neblina, lanternas abraçando os cantos, vidros transparentes
 * (o GLB vem com vidro recortado no alpha) e caixas de roda escuras
 * atrás das rodas novas (as originais foram removidas da malha).
 * Frente = +z, medidas do carro já escalado (3,82 x 1,66 x 1,54).
 */
function buildCarDetails(): THREE.Group {
  const group = new THREE.Group();
  const trim = new THREE.MeshStandardMaterial({ color: 0x17191c, roughness: 0.6 });
  const chrome = new THREE.MeshStandardMaterial({
    color: 0xd7dde3, roughness: 0.2, metalness: 0.92,
  });
  const lens = new THREE.MeshStandardMaterial({
    color: 0xdfe9ee, emissive: 0xfff3c4, emissiveIntensity: 0.35,
    roughness: 0.16, metalness: 0.35,
  });
  const tailMat = new THREE.MeshStandardMaterial({
    color: 0x8c1610, emissive: 0xb01e16, emissiveIntensity: 0.55, roughness: 0.25,
  });
  const box = (w: number, h: number, d: number, m: THREE.Material) =>
    new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);

  // Grade preta horizontal entre os faróis, com filetes.
  const grille = box(0.64, 0.095, 0.05, trim);
  grille.position.set(0, 0.775, 1.70);
  grille.rotation.x = -0.18;
  group.add(grille);
  for (let i = 0; i < 3; i++) {
    const slat = box(0.62, 0.013, 0.014, chrome);
    slat.position.set(0, 0.745 + i * 0.03, 1.727 - i * 0.006);
    slat.rotation.x = -0.18;
    group.add(slat);
  }
  // Entrada de ar inferior larga.
  const intake = box(0.84, 0.16, 0.05, trim);
  intake.position.set(0, 0.415, 1.865);
  group.add(intake);
  for (let i = 0; i < 3; i++) {
    const slat = box(0.80, 0.015, 0.014, new THREE.MeshStandardMaterial({
      color: 0x33383f, roughness: 0.5,
    }));
    slat.position.set(0, 0.37 + i * 0.045, 1.892);
    group.add(slat);
  }

  for (const side of [-1, 1]) {
    // Farol angular abraçando o canto: carcaça, lente e refletores.
    const housing = box(0.47, 0.145, 0.10, trim);
    housing.position.set(side * 0.565, 0.80, 1.655);
    housing.rotation.y = side * 0.34;
    housing.rotation.x = -0.14;
    const headLens = box(0.44, 0.125, 0.05, lens);
    headLens.position.set(side * 0.565, 0.80, 1.695);
    headLens.rotation.y = side * 0.34;
    headLens.rotation.x = -0.14;
    group.add(housing, headLens);
    for (const [dx, rad] of [[-0.11, 0.058], [0.10, 0.044]] as const) {
      const lamp = new THREE.Mesh(
        new THREE.CylinderGeometry(rad, rad * 0.8, 0.035, 18).rotateX(Math.PI / 2),
        chrome,
      );
      lamp.position.set(
        side * 0.565 + dx, 0.805, 1.728 - Math.abs(dx) * 0.30,
      );
      lamp.rotation.y = side * 0.34;
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(rad * 0.45, 12, 8), lens);
      bulb.position.set(lamp.position.x, 0.805, lamp.position.z + 0.018);
      group.add(lamp, bulb);
    }
    const indicator = box(0.15, 0.04, 0.03, new THREE.MeshStandardMaterial({
      color: 0xd98a2b, emissive: 0xb96a14, emissiveIntensity: 0.4, roughness: 0.3,
    }));
    indicator.position.set(side * 0.735, 0.755, 1.665);
    indicator.rotation.y = side * 0.5;
    group.add(indicator);
    // Neblina redondo em moldura preta no para-choque.
    const fogHousing = box(0.32, 0.16, 0.05, trim);
    fogHousing.position.set(side * 0.60, 0.42, 1.865);
    fogHousing.rotation.y = side * 0.2;
    const fog = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.05, 0.04, 16).rotateX(Math.PI / 2), lens,
    );
    fog.position.set(side * 0.60, 0.42, 1.895);
    group.add(fogHousing, fog);
    // Lanterna traseira abraçando o canto (traseira + lateral) com ré.
    const tail = box(0.34, 0.19, 0.07, tailMat);
    tail.position.set(side * 0.55, 0.955, -1.83);
    tail.rotation.y = side * 0.24;
    const tailSide = box(0.04, 0.16, 0.30, tailMat);
    tailSide.position.set(side * 0.795, 0.955, -1.68);
    const reverse = box(0.16, 0.05, 0.03, lens);
    reverse.position.set(side * 0.52, 0.955, -1.87);
    reverse.rotation.y = side * 0.24;
    const reflector = box(0.28, 0.04, 0.03, tailMat);
    reflector.position.set(side * 0.56, 0.44, -1.90);
    group.add(tail, tailSide, reverse, reflector);
    // Caixas de roda escuras (fecham o recorte das rodas originais).
    for (const z of [1.10, -1.35]) {
      const arch = new THREE.Mesh(new THREE.CircleGeometry(0.405, 28),
        new THREE.MeshStandardMaterial({ color: 0x101114, roughness: 0.95 }));
      arch.position.set(side * 0.66, 0.335, z);
      arch.rotation.y = side * Math.PI / 2;
      const tub = new THREE.Mesh(
        new THREE.CylinderGeometry(0.40, 0.40, 0.30, 24, 1, true).rotateZ(Math.PI / 2),
        new THREE.MeshStandardMaterial({
          color: 0x141518, roughness: 0.95, side: THREE.DoubleSide,
        }),
      );
      tub.position.set(side * 0.60, 0.335, z);
      group.add(arch, tub);
    }
  }

  // Vidros transparentes sobre o recorte do GLB.
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x24384a, roughness: 0.06, metalness: 0.1,
    transparent: true, opacity: 0.34, depthWrite: false,
    side: THREE.DoubleSide, clearcoat: 1,
  });
  const windshield = new THREE.Mesh(new THREE.PlaneGeometry(1.30, 0.98), glassMat);
  windshield.position.set(0, 1.29, 0.47);
  windshield.rotation.x = -1.02;
  const rearGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.24, 0.62), glassMat);
  rearGlass.position.set(0, 1.27, -1.52);
  rearGlass.rotation.x = 0.72;
  group.add(windshield, rearGlass);
  for (const side of [-1, 1]) {
    const sideGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.95, 0.46), glassMat);
    sideGlass.position.set(side * 0.735, 1.26, -0.38);
    sideGlass.rotation.y = side * Math.PI / 2;
    sideGlass.rotation.x = 0.04;
    group.add(sideGlass);
  }
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) obj.castShadow = true;
  });
  return group;
}

/** Substitui o carro procedural pelo hatch GLB vermelho. */
export async function loadCarModel(car: Car): Promise<void> {
  const source = await loadFirstMesh("models/carro.glb");
  const geometry = (source.geometry as THREE.BufferGeometry).clone();
  geometry.computeBoundingBox();
  const box = geometry.boundingBox!;
  const size = new THREE.Vector3();
  box.getSize(size);
  // 3,82 m de comprimento, 1,66 m de largura, ~1,54 m de altura.
  geometry.scale(1.66 / size.x, 1.54 / size.y, 3.82 / size.z);
  geometry.translate(0, -box.min.y * (1.54 / size.y), 0);
  const material = (source.material as THREE.MeshStandardMaterial).clone();
  material.roughness = 0.38;
  material.metalness = 0.12;
  material.alphaTest = 0.5; // vidros recortados no alpha da textura
  const body = new THREE.Mesh(geometry, material);
  body.castShadow = true;

  car.group.clear();
  car.group.add(body);
  car.group.add(buildCarDetails());
  const cockpit = buildCockpit();
  car.group.add(cockpit.group);
  car.cockpit = cockpit.group;
  car.steeringWheel = cockpit.steeringWheel;
  car.wheels.length = 0;
  car.frontPivots.length = 0;
  // Eixos reais do modelo (rodas originais removidas da malha):
  // frente z=1,10 e traseira z=-1,35 já na escala do jogo.
  for (const [x, z, front] of [
    [-0.72, 1.10, true], [0.72, 1.10, true],
    [-0.72, -1.35, false], [0.72, -1.35, false],
  ] as const) {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.333, z);
    const wheel = buildWheel();
    pivot.add(wheel);
    car.group.add(pivot);
    car.wheels.push(wheel);
    if (front) car.frontPivots.push(pivot);
  }
  // Placa branca genérica frente/traseira.
  const plateMat = new THREE.MeshStandardMaterial({ color: 0xf2f4f6, roughness: 0.45 });
  for (const z of [1.915, -1.915]) {
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.14, 0.02), plateMat);
    plate.position.set(0, 0.52, z);
    car.group.add(plate);
  }
}
